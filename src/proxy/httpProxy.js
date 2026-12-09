import http from 'http';
import https from 'https';
import net from 'net';
import tls from 'tls';
import { randomBytes } from 'crypto';
import { applyHeaderOverrides, parseHostPort, rewritePath, toPathWithQuery } from './requestUtils.js';
import { compileMockRules, findMock } from './mockMatcher.js';
import { serveMock } from './mockResponder.js';
import { isValidMappingDomain } from '../domains.js';

// Cap on how much of a request/response body is captured for the request
// log, to bound memory use for large uploads/downloads.
const MAX_BODY_CAPTURE_BYTES = 64 * 1024;

// Cap on how much of a request body is buffered for mock body-condition
// matching. Bodies larger than this are treated as "no body" for matching
// (body conditions fail) and are streamed to the backend instead of being
// buffered whole.
const MAX_MOCK_BODY_MATCH_BYTES = 1024 * 1024;

const LOOP_DETECTED_MESSAGE = 'Saeng: request loop detected';
const BAD_TARGET_MESSAGE = 'Saeng: invalid host or port';

// Raw response for a socket-level request (CONNECT or WebSocket upgrade)
// that has no ServerResponse to write to.
function rawResponse(status, reason, body) {
  return `HTTP/1.1 ${status} ${reason}\r\n`
    + 'Content-Type: text/plain\r\n'
    + `Content-Length: ${Buffer.byteLength(body)}\r\n`
    + 'Connection: close\r\n\r\n'
    + body;
}

// True when a comma-separated Via header value (Node joins repeated Via
// headers with ', ') contains `token` as one of its entries.
function viaContains(via, token) {
  return typeof via === 'string' && via.split(',').some((entry) => entry.trim() === token);
}

class HttpProxy {
  constructor(certManager, requestLog = null) {
    this.certManager = certManager;
    this.requestLog = requestLog;
    // Added to the Via header of every request this proxy forwards, and
    // unique to this instance. A request that arrives already carrying it
    // has come back around to us (e.g. a Host header naming the proxy's own
    // address, or a mapping whose backend is the proxy itself), so it's
    // refused instead of being forwarded again, which would loop forever.
    this.viaToken = `1.1 saeng-${randomBytes(6).toString('hex')}`;
    this.mappings = new Map();
    this.wildcards = [];
    this.mocks = new Map();
    this.mocksNeedBody = new Set();
    // Sockets belonging to CONNECT tunnels and WebSocket upgrades. Node
    // detaches these from the HTTP server when the 'connect'/'upgrade'
    // event fires, so server.closeAllConnections() doesn't cover them —
    // stop() destroys them explicitly.
    this.tunnelSockets = new Set();
    this.httpServer = null;
    this.internalHttpsServer = null;
    this.internalHttpsPort = null;
    this.httpsEnabled = false;
  }

  updateMappings(mappings) {
    // Normalize host once here so the request/tunnel/upgrade handlers don't
    // each need a `|| '127.0.0.1'` fallback.
    // Malformed or non-development domains (only possible via a hand-edited
    // or legacy config.json — the store refuses them) are never routed.
    const enabled = mappings
      .filter((m) => m.enabled && isValidMappingDomain(m.domain))
      .map((m) => (m.host ? m : { ...m, host: '127.0.0.1' }));
    this.mappings = new Map(
      enabled.filter((m) => !m.domain.startsWith('*.')).map((m) => [m.domain, m])
    );
    this.wildcards = enabled
      .filter((m) => m.domain.startsWith('*.'))
      .map((m) => ({ base: m.domain.slice(2), mapping: m }))
      .sort((a, b) => b.base.length - a.base.length);
  }

  _trackTunnelSockets(...sockets) {
    for (const socket of sockets) {
      this.tunnelSockets.add(socket);
      socket.on('close', () => this.tunnelSockets.delete(socket));
    }
  }

  findMapping(hostname) {
    const lower = hostname.toLowerCase();

    const exact = this.mappings.get(lower);
    if (exact) return exact;

    const wildcard = this.wildcards.find(
      ({ base }) => lower !== base && lower.endsWith(`.${base}`)
    );
    return wildcard?.mapping;
  }

  // Compiles the enabled mock rules and tracks which mappings need their
  // request body buffered before a mock-match decision can be made. See
  // mockMatcher.js for details.
  updateMocks(mocks) {
    const { byMapping, needsBody } = compileMockRules(mocks);
    this.mocks = byMapping;
    this.mocksNeedBody = needsBody;
  }

  async start(mappings, settings) {
    this.updateMappings(mappings);
    this.httpsEnabled = settings.httpsEnabled;

    if (this.httpsEnabled) {
      await this._startInternalHttpsServer();
    }

    await this._startHttpServer(settings.proxyPort);
    return this.httpServer.address().port;
  }

  async _startInternalHttpsServer() {
    // Generate a placeholder cert so https.createServer can start;
    // SNICallback overrides the cert for each actual connection.
    const defaultCert = await this.certManager.getCert('saeng.internal');

    this.internalHttpsServer = https.createServer(
      {
        cert: defaultCert.cert,
        key: defaultCert.key,
        SNICallback: (servername, cb) => {
          // Only issue certs for names Saeng is actually serving. Any other
          // name a client asks for gets the default (saeng.internal) cert,
          // which no client will accept for it, rather than a freshly
          // CA-signed cert for an arbitrary site (and a new RSA keygen per
          // made-up name).
          const hostname = servername.toLowerCase();
          if (!this.findMapping(hostname)) {
            cb(null, undefined);
            return;
          }
          this.certManager.getCert(hostname)
            .then((certData) =>
              cb(null, tls.createSecureContext({ cert: certData.cert, key: certData.key }))
            )
            .catch((err) => {
              console.error(`Failed to get cert for ${hostname}:`, err);
              cb(err);
            });
        },
      },
      (req, res) => this._guardRequest(req, res, () => this._handleDecryptedRequest(req, res))
    );

    this.internalHttpsServer.on('upgrade', (req, socket, head) =>
      this._guardSocket('upgrade', socket, () => this._handleWebSocketUpgrade(req, socket, head))
    );

    return new Promise((resolve, reject) => {
      this.internalHttpsServer.listen(0, '127.0.0.1', () => {
        this.internalHttpsPort = this.internalHttpsServer.address().port;
        resolve();
      });
      this.internalHttpsServer.on('error', reject);
    });
  }

  // `port` defaults to 0 (OS-assigned) when not given, e.g. in tests that
  // don't care which port they land on.
  async _startHttpServer(port = 0) {
    this.httpServer = http.createServer((req, res) =>
      this._guardRequest(req, res, () => this._handleRequest(req, res))
    );

    this.httpServer.on('connect', (req, socket, head) =>
      this._guardSocket('CONNECT', socket, () => this._handleConnect(req, socket, head))
    );

    this.httpServer.on('upgrade', (req, socket, head) =>
      this._guardSocket('upgrade', socket, () => this._handleWebSocketUpgrade(req, socket, head))
    );

    return new Promise((resolve, reject) => {
      this.httpServer.listen(port, '127.0.0.1', () => resolve());
      this.httpServer.on('error', reject);
    });
  }

  getPort() {
    return this.httpServer ? this.httpServer.address().port : null;
  }

  // Captures up to MAX_BODY_CAPTURE_BYTES of a request/response body stream
  // into `record[key]`, alongside `record[`${key}Truncated`]` noting whether
  // the full body was larger than that.
  _captureBody(stream, record, key) {
    const chunks = [];
    let captured = 0;
    let total = 0;

    stream.on('data', (chunk) => {
      total += chunk.length;
      if (captured < MAX_BODY_CAPTURE_BYTES) {
        const remaining = MAX_BODY_CAPTURE_BYTES - captured;
        const piece = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
        chunks.push(piece);
        captured += piece.length;
      }
    });

    stream.on('end', () => {
      record[key] = Buffer.concat(chunks).toString('utf8');
      record[`${key}Truncated`] = total > captured;
    });
  }

  // Runs a server event handler, so that an unexpected synchronous error
  // (e.g. net.connect() rejecting an argument) fails only that request instead
  // of escaping the event emitter as an uncaught exception, which would take
  // down the main process. `onError` cleans up the request's connection.
  _guard(label, handler, onError) {
    try {
      handler();
    } catch (err) {
      console.error(`Saeng: ${label} failed:`, err);
      try {
        onError();
      } catch {
        // The connection may already be gone; nothing more to clean up.
      }
    }
  }

  _guardRequest(req, res, handler) {
    this._guard('request', handler, () => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('Saeng: internal proxy error');
      } else {
        res.destroy();
      }
    });
  }

  _guardSocket(label, socket, handler) {
    this._guard(label, handler, () => socket.destroy());
  }

  // True when `req` has already passed through this proxy (see viaToken).
  _isLoop(req) {
    return viaContains(req.headers.via, this.viaToken);
  }

  // Adds this proxy's Via entry to an outgoing header object, keeping any
  // entries from proxies earlier in the chain. Returns `headers`.
  _addVia(headers) {
    const existing = headers.via;
    headers.via = existing ? `${existing}, ${this.viaToken}` : this.viaToken;
    return headers;
  }

  _rejectBadTarget(res) {
    res.proxyError = 'invalid host or port';
    res.writeHead(400, { 'Content-Type': 'text/plain' });
    res.end(BAD_TARGET_MESSAGE);
  }

  _rejectLoop(res) {
    res.proxyError = 'request loop detected';
    res.writeHead(508, { 'Content-Type': 'text/plain' });
    res.end(LOOP_DETECTED_MESSAGE);
  }

  _rejectLoopedUpgrade(clientSocket) {
    clientSocket.end(rawResponse(508, 'Loop Detected', LOOP_DETECTED_MESSAGE));
  }

  // Records a completed request/response cycle to the request log (if enabled).
  // Hooked on 'finish' so it captures the real status code and total latency
  // without affecting how the response is streamed to the client. Returns a
  // record object the caller can populate with response headers/body as the
  // proxied response comes in.
  _recordRequest(req, res, hostname, https) {
    if (!this.requestLog) return null;

    const startedAt = Date.now();
    const { logHeaders, logBody } = this.requestLog;

    const record = {};
    if (logHeaders) record.requestHeaders = { ...req.headers };
    if (logBody) this._captureBody(req, record, 'requestBody');

    res.on('finish', () => {
      const reqPath = toPathWithQuery(req.url || '/');

      this.requestLog.add({
        timestamp: startedAt,
        method: req.method,
        hostname,
        path: reqPath,
        https,
        status: res.statusCode,
        latencyMs: Date.now() - startedAt,
        error: res.proxyError ?? null,
        mocked: record?.mocked ?? false,
        ...(logHeaders && {
          requestHeaders: record.requestHeaders,
          responseHeaders: record.responseHeaders,
        }),
        ...(logBody && {
          requestBody: record.requestBody,
          requestBodyTruncated: record.requestBodyTruncated,
          responseBody: record.responseBody,
          responseBodyTruncated: record.responseBodyTruncated,
        }),
      });
    });

    return record;
  }

  _handleRequest(req, res) {
    const target = parseHostPort(req.headers.host, 80);
    const hostname = target?.hostname ?? '';
    const mapping = this.findMapping(hostname);
    const record = this._recordRequest(req, res, hostname, false);

    if (this._isLoop(req)) {
      this._rejectLoop(res);
      return;
    }

    if (!mapping) {
      if (!target) {
        this._rejectBadTarget(res);
        return;
      }
      this._relayDirect(req, res, target, record);
      return;
    }

    // For HTTP proxy requests the URL is absolute; extract just the path+query
    const reqPath = toPathWithQuery(req.url);

    this._dispatch(req, res, mapping, reqPath || '/', record, true);
  }

  // Relays a plain-HTTP request straight to its real destination when
  // there's no mapping for the host — the equivalent of the PAC file's
  // DIRECT fallback for browsers, but needed here too because a client
  // pointed at this proxy via http_proxy/https_proxy sends *all* of its
  // traffic through it, not just mapped domains.
  _relayDirect(req, res, { hostname, port }, record) {
    const reqPath = toPathWithQuery(req.url) || '/';

    const options = {
      hostname,
      port,
      method: req.method,
      path: reqPath,
      headers: this._addVia({ ...req.headers }),
    };
    delete options.headers['proxy-connection'];

    const proxyReq = http.request(options, (proxyRes) => {
      if (record && this.requestLog.logHeaders) record.responseHeaders = { ...proxyRes.headers };
      if (record && this.requestLog.logBody) this._captureBody(proxyRes, record, 'responseBody');
      res.writeHead(proxyRes.statusCode, proxyRes.headers);
      proxyRes.pipe(res);
    });

    proxyReq.on('error', (err) => {
      res.proxyError = err.message;
      if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'text/plain' });
        res.end(`Saeng: upstream error - ${err.message}`);
      }
    });

    req.pipe(proxyReq);
  }

  // Handles decrypted HTTPS requests forwarded from the internal TLS server
  _handleDecryptedRequest(req, res) {
    const hostname = parseHostPort(req.headers.host, 443)?.hostname ?? '';
    const mapping = this.findMapping(hostname);
    const record = this._recordRequest(req, res, hostname, true);

    if (this._isLoop(req)) {
      this._rejectLoop(res);
      return;
    }

    if (!mapping) {
      res.writeHead(502, { 'Content-Type': 'text/plain' });
      res.end(`Saeng: no mapping for ${hostname}`);
      return;
    }

    this._dispatch(req, res, mapping, req.url || '/', record, false);
  }

  // Reads the request body into a Buffer for mock body-condition matching,
  // up to MAX_MOCK_BODY_MATCH_BYTES. Resolves { body, complete }: when the
  // cap is hit the stream is paused with `complete: false`, so the caller
  // can replay the buffered part and pipe the rest to the backend (a
  // request stream can only be consumed once).
  _readBodyForMatching(req) {
    return new Promise((resolve) => {
      const chunks = [];
      let total = 0;
      const onData = (chunk) => {
        chunks.push(chunk);
        total += chunk.length;
        if (total >= MAX_MOCK_BODY_MATCH_BYTES) {
          req.pause();
          req.off('data', onData);
          req.off('end', onEnd);
          resolve({ body: Buffer.concat(chunks), complete: false });
        }
      };
      const onEnd = () => resolve({ body: Buffer.concat(chunks), complete: true });
      req.on('data', onData);
      req.on('end', onEnd);
    });
  }

  // Buffers the request body first when the mapping has a mock with a body
  // condition (needed for both matching and replaying to the backend);
  // otherwise continues immediately, preserving today's streaming fast path.
  _dispatch(req, res, mapping, pathWithQuery, record, stripProxyConnectionHeader) {
    if (mapping.mocksEnabled && this.mocksNeedBody.has(mapping.id)) {
      this._readBodyForMatching(req).then((buffered) => {
        this._continueRequest(req, res, mapping, pathWithQuery, record, stripProxyConnectionHeader, buffered);
      });
      return;
    }
    this._continueRequest(req, res, mapping, pathWithQuery, record, stripProxyConnectionHeader, null);
  }

  // Shared tail of _handleRequest/_handleDecryptedRequest: finds a matching
  // mock (using headers/query/body available at this point) or forwards to
  // the real backend. `buffered` ({ body, complete }), when provided, is the
  // request body already read by `_readBodyForMatching` — replayed to the
  // mock/backend instead of re-reading `req` (a stream can only be consumed
  // once). An incomplete buffer (body larger than the matching cap) is
  // treated as "no body" for matching, so body conditions fail.
  _continueRequest(req, res, mapping, pathWithQuery, record, stripProxyConnectionHeader, buffered) {
    const input = pathWithQuery || '/';
    const qIndex = input.indexOf('?');
    const pathname = qIndex === -1 ? input : input.slice(0, qIndex);
    const query = new URLSearchParams(qIndex === -1 ? '' : input.slice(qIndex + 1));
    const extra = {
      query,
      headers: req.headers,
      body: buffered?.complete ? buffered.body.toString('utf8') : undefined,
    };

    const found = findMock(this.mocks, mapping, req.method, pathname, extra);
    if (found) {
      if (buffered && !buffered.complete) {
        // A non-body-conditioned mock matched mid-buffer: discard the rest
        // of the oversized upload (templates see the truncated portion).
        req.resume();
      }
      serveMock(found.mock, req, res, record, found.match, this.requestLog, buffered ? buffered.body : null);
      return;
    }

    const backendPath = rewritePath(mapping, pathWithQuery || '/');

    const backendProto = mapping.https ? https : http;
    const options = {
      hostname: mapping.host,
      port: mapping.port,
      method: req.method,
      path: backendPath,
      headers: { ...req.headers },
      ...(mapping.https && { rejectUnauthorized: false }),
    };
    if (stripProxyConnectionHeader) delete options.headers['proxy-connection'];
    applyHeaderOverrides(options.headers, mapping.requestHeaders);
    // After the overrides, so a mapping's custom headers can't drop it.
    this._addVia(options.headers);

    const proxyReq = backendProto.request(options, (proxyRes) => {
      const headers = applyHeaderOverrides({ ...proxyRes.headers }, mapping.responseHeaders);
      if (record && this.requestLog.logHeaders) record.responseHeaders = { ...headers };
      if (record && this.requestLog.logBody) this._captureBody(proxyRes, record, 'responseBody');
      res.writeHead(proxyRes.statusCode, headers);
      proxyRes.pipe(res);
    });

    proxyReq.on('error', (err) => {
      res.proxyError = err.message;
      if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'text/plain' });
        res.end(`Saeng: backend error - ${err.message}`);
      }
    });

    if (buffered !== null) {
      if (buffered.complete) {
        proxyReq.end(buffered.body);
      } else {
        // Replay the buffered part, then stream the rest (the request was
        // paused when the matching cap was hit; pipe() resumes it).
        proxyReq.write(buffered.body);
        req.pipe(proxyReq);
      }
    } else {
      req.pipe(proxyReq);
    }
  }

  _handleConnect(req, clientSocket, head) {
    const target = parseHostPort(req.url, 443);
    if (!target) {
      clientSocket.end(rawResponse(400, 'Bad Request', BAD_TARGET_MESSAGE));
      return;
    }
    const mapping = this.findMapping(target.hostname);

    if (!mapping) {
      // No mapping for this host — tunnel raw TCP straight to the real
      // destination instead of rejecting (see _relayDirect). No MITM here:
      // Saeng has no business decrypting traffic it isn't managing.
      this._tunnelRaw(clientSocket, head, target.port, target.hostname);
      return;
    }

    if (!this.httpsEnabled || !this.internalHttpsPort) {
      // HTTPS not enabled — tunnel raw TCP to the backend (no SSL termination)
      this._tunnelRaw(clientSocket, head, mapping.port, mapping.host);
      return;
    }

    // HTTPS MITM: pipe the client socket through our internal TLS server
    clientSocket.write('HTTP/1.1 200 Connection Established\r\nProxy-agent: Saeng\r\n\r\n');

    const tunnelSocket = net.connect(this.internalHttpsPort, '127.0.0.1', () => {
      if (head && head.length > 0) tunnelSocket.write(head);
      tunnelSocket.pipe(clientSocket);
      clientSocket.pipe(tunnelSocket);
    });
    this._trackTunnelSockets(clientSocket, tunnelSocket);

    tunnelSocket.on('error', () => clientSocket.destroy());
    clientSocket.on('error', () => tunnelSocket.destroy());
  }

  _tunnelRaw(clientSocket, head, targetPort, targetHost = '127.0.0.1') {
    clientSocket.write('HTTP/1.1 200 Connection Established\r\nProxy-agent: Saeng\r\n\r\n');

    const serverSocket = net.connect(targetPort, targetHost, () => {
      if (head && head.length > 0) serverSocket.write(head);
      serverSocket.pipe(clientSocket);
      clientSocket.pipe(serverSocket);
    });
    this._trackTunnelSockets(clientSocket, serverSocket);

    serverSocket.on('error', () => clientSocket.destroy());
    clientSocket.on('error', () => serverSocket.destroy());
  }

  _handleWebSocketUpgrade(req, clientSocket, head) {
    if (this._isLoop(req)) {
      this._rejectLoopedUpgrade(clientSocket);
      return;
    }

    const target = parseHostPort(req.headers.host, 80);
    const mapping = this.findMapping(target?.hostname ?? '');

    if (!mapping) {
      if (!target) {
        clientSocket.end(rawResponse(400, 'Bad Request', BAD_TARGET_MESSAGE));
        return;
      }
      this._relayWebSocketUpgrade(req, clientSocket, head, target);
      return;
    }

    const serverSocket = net.connect(mapping.port, mapping.host, () => {
      const headers = this._addVia(applyHeaderOverrides({ ...req.headers }, mapping.requestHeaders));
      const backendPath = rewritePath(mapping, req.url || '/');
      this._replayUpgrade(serverSocket, clientSocket, req, headers, backendPath, head);
    });
    this._trackTunnelSockets(clientSocket, serverSocket);

    serverSocket.on('error', () => clientSocket.destroy());
    clientSocket.on('error', () => serverSocket.destroy());
  }

  // Relays a WebSocket upgrade straight to its real destination when
  // there's no mapping for the host, mirroring _relayDirect for plain HTTP.
  _relayWebSocketUpgrade(req, clientSocket, head, { hostname, port }) {
    const serverSocket = net.connect(port, hostname, () => {
      this._replayUpgrade(serverSocket, clientSocket, req, this._addVia({ ...req.headers }), req.url || '/', head);
    });
    this._trackTunnelSockets(clientSocket, serverSocket);

    serverSocket.on('error', () => clientSocket.destroy());
    clientSocket.on('error', () => serverSocket.destroy());
  }

  // Writes the upgrade request line + headers to `serverSocket` and pipes
  // the connection through. Shared by the mapped and passthrough WebSocket
  // paths, which differ only in the headers/path/target they've resolved.
  _replayUpgrade(serverSocket, clientSocket, req, headers, path, head) {
    const requestLine = `${req.method} ${path} HTTP/${req.httpVersion}\r\n`;
    serverSocket.write(requestLine);
    Object.entries(headers).forEach(([k, v]) => {
      // Multi-value headers arrive as arrays — write one line per value
      // instead of comma-joining them.
      for (const value of Array.isArray(v) ? v : [v]) {
        serverSocket.write(`${k}: ${value}\r\n`);
      }
    });
    serverSocket.write('\r\n');
    if (head && head.length > 0) serverSocket.write(head);

    serverSocket.pipe(clientSocket);
    clientSocket.pipe(serverSocket);
  }

  stop() {
    // Destroy open tunnel sockets (CONNECT tunnels, WebSocket upgrades) —
    // these are detached from the HTTP server, so closeAllConnections()
    // below doesn't reach them and close() would wait on them forever.
    for (const socket of this.tunnelSockets) {
      socket.destroy();
    }
    this.tunnelSockets.clear();

    const closeServer = (server) =>
      new Promise((resolve) => {
        if (server) {
          // Destroy remaining request sockets (e.g. keep-alive connections)
          // so close() resolves immediately instead of waiting for clients
          // to hang up.
          server.closeAllConnections();
          server.close(() => resolve());
        } else {
          resolve();
        }
      });

    return Promise.all([
      closeServer(this.httpServer),
      closeServer(this.internalHttpsServer),
    ]).then(() => {
      this.httpServer = null;
      this.internalHttpsServer = null;
      this.internalHttpsPort = null;
    });
  }
}

export { HttpProxy, MAX_BODY_CAPTURE_BYTES, MAX_MOCK_BODY_MATCH_BYTES };
