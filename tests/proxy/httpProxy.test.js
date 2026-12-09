import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from 'vitest';
import http from 'http';
import net from 'net';
import tls from 'tls';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { EventEmitter } from 'events';
import { HttpProxy, MAX_BODY_CAPTURE_BYTES, MAX_MOCK_BODY_MATCH_BYTES } from '../../src/proxy/httpProxy.js';
import { CertManager } from '../../src/proxy/certManager.js';

// Helper: build a minimal mock req/res pair for exercising _recordRequest()
// directly, without spinning up a real server. `res` is an EventEmitter so
// `res.on('finish', ...)` can be triggered with `res.emit('finish')`.
function makeMockReqRes({ method = 'GET', url = '/path', statusCode = 200, proxyError } = {}) {
  const req = { method, url, headers: {} };
  const res = new EventEmitter();
  res.statusCode = statusCode;
  if (proxyError !== undefined) res.proxyError = proxyError;
  return { req, res };
}

function startBackend(response = 'ok') {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => res.end(response));
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

// Backend that echoes the request headers it received as a JSON body, and
// sets its own response header so response-header overrides can be checked.
function startEchoBackend() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      res.setHeader('X-Original', 'original-value');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(req.headers));
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function stopBackend(server) {
  return new Promise((resolve) => server.close(resolve));
}

// Backend that responds with the request path (req.url) as its body, used
// to verify path-rewriting is applied to what's forwarded to the backend.
function startPathEchoBackend() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => res.end(req.url));
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

// Helper: make a plain HTTP request and return { statusCode, body }
function makeRequest(port, { method = 'GET', path = '/', host, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { hostname: '127.0.0.1', port, method, path, headers: { Host: host } },
      (res) => {
        let respBody = '';
        res.on('data', (chunk) => (respBody += chunk));
        res.on('end', () => resolve({ statusCode: res.statusCode, headers: res.headers, body: respBody }));
      }
    );
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

// Creates a minimal mock TCP socket suitable for _handleConnect and
// _handleWebSocketUpgrade tests. All methods are vi.fn() so they can be
// asserted against; _written collects everything passed to write().
function makeMockSocket() {
  const socket = new EventEmitter();
  const _written = [];
  socket.write = vi.fn((data) => { _written.push(data); return true; });
  socket.end = vi.fn();
  socket.destroy = vi.fn();
  socket.pipe = vi.fn();
  socket._written = _written;
  return socket;
}

// Joins all data written to a mock socket into a single string.
function writtenText(socket) {
  return socket._written.map((d) => (Buffer.isBuffer(d) ? d.toString() : String(d))).join('');
}

// Backend that responds with a fixed-size body, used to exercise body
// truncation in the request log.
function startSizedBackend(responseSize) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('y'.repeat(responseSize));
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

describe('HttpProxy.updateMappings()', () => {
  it('builds a Map containing only enabled mappings', () => {
    const proxy = new HttpProxy(null);
    proxy.updateMappings([
      { domain: 'myapp.local', port: 3000, enabled: true },
      { domain: 'disabled.local', port: 3001, enabled: false },
      { domain: 'api.local', port: 4000, enabled: true },
    ]);
    expect(proxy.mappings.size).toBe(2);
    expect(proxy.mappings.has('myapp.local')).toBe(true);
    expect(proxy.mappings.has('api.local')).toBe(true);
    expect(proxy.mappings.has('disabled.local')).toBe(false);
  });

  it('stores the full mapping object (port, https, host, etc.)', () => {
    const proxy = new HttpProxy(null);
    const mapping = { domain: 'myapp.local', port: 3000, https: true, host: '10.0.0.1', enabled: true };
    proxy.updateMappings([mapping]);
    expect(proxy.mappings.get('myapp.local')).toMatchObject({ port: 3000, https: true, host: '10.0.0.1' });
  });

  it('replaces the previous mapping set on each call', () => {
    const proxy = new HttpProxy(null);
    proxy.updateMappings([{ domain: 'old.local', port: 1, enabled: true }]);
    proxy.updateMappings([{ domain: 'new.local', port: 2, enabled: true }]);
    expect(proxy.mappings.has('old.local')).toBe(false);
    expect(proxy.mappings.has('new.local')).toBe(true);
  });

  it('normalizes a missing or empty host to 127.0.0.1', () => {
    const proxy = new HttpProxy(null);
    proxy.updateMappings([
      { domain: 'nohost.local', port: 3000, enabled: true },
      { domain: 'emptyhost.local', port: 3001, host: '', enabled: true },
      { domain: '*.wild.local', port: 3002, enabled: true },
    ]);
    expect(proxy.mappings.get('nohost.local').host).toBe('127.0.0.1');
    expect(proxy.mappings.get('emptyhost.local').host).toBe('127.0.0.1');
    expect(proxy.wildcards[0].mapping.host).toBe('127.0.0.1');
  });
});

// updateMocks()'s compiling logic (regex compilation, condition validation,
// mocksNeedBody tracking) and _findMock()'s matching logic (method/path/
// condition matching) now live in mockMatcher.js and are unit-tested there;
// see tests/proxy/mockMatcher.test.js. The "HttpProxy mocked responses —
// end to end" suite below covers updateMocks()/_findMock() wired together
// through a real request.

describe('HttpProxy.findMapping()', () => {
  it('returns the mapping for a known domain', () => {
    const proxy = new HttpProxy(null);
    proxy.updateMappings([{ domain: 'myapp.local', port: 3000, enabled: true }]);
    expect(proxy.findMapping('myapp.local')).toMatchObject({ port: 3000 });
  });

  it('returns undefined for an unknown domain', () => {
    const proxy = new HttpProxy(null);
    expect(proxy.findMapping('unknown.local')).toBeUndefined();
  });

  it('is case-insensitive', () => {
    const proxy = new HttpProxy(null);
    proxy.updateMappings([{ domain: 'myapp.local', port: 3000, enabled: true }]);
    expect(proxy.findMapping('MYAPP.LOCAL')).toBeDefined();
    expect(proxy.findMapping('MyApp.Local')).toBeDefined();
  });

  it('matches a subdomain against a wildcard mapping', () => {
    const proxy = new HttpProxy(null);
    proxy.updateMappings([{ domain: '*.myapp.local', port: 3000, enabled: true }]);
    expect(proxy.findMapping('api.myapp.local')).toMatchObject({ port: 3000 });
    expect(proxy.findMapping('a.b.myapp.local')).toMatchObject({ port: 3000 });
  });

  it('does not match the bare base domain against a wildcard mapping', () => {
    const proxy = new HttpProxy(null);
    proxy.updateMappings([{ domain: '*.myapp.local', port: 3000, enabled: true }]);
    expect(proxy.findMapping('myapp.local')).toBeUndefined();
  });

  it('prefers an exact mapping over an overlapping wildcard mapping', () => {
    const proxy = new HttpProxy(null);
    proxy.updateMappings([
      { domain: '*.myapp.local', port: 3000, enabled: true },
      { domain: 'api.myapp.local', port: 4000, enabled: true },
    ]);
    expect(proxy.findMapping('api.myapp.local')).toMatchObject({ port: 4000 });
    expect(proxy.findMapping('admin.myapp.local')).toMatchObject({ port: 3000 });
  });

  it('prefers the more specific wildcard when wildcards overlap', () => {
    const proxy = new HttpProxy(null);
    proxy.updateMappings([
      { domain: '*.myapp.local', port: 3000, enabled: true },
      { domain: '*.api.myapp.local', port: 5000, enabled: true },
    ]);
    expect(proxy.findMapping('v1.api.myapp.local')).toMatchObject({ port: 5000 });
    expect(proxy.findMapping('admin.myapp.local')).toMatchObject({ port: 3000 });
  });

  it('is case-insensitive for wildcard mappings', () => {
    const proxy = new HttpProxy(null);
    proxy.updateMappings([{ domain: '*.myapp.local', port: 3000, enabled: true }]);
    expect(proxy.findMapping('API.MYAPP.LOCAL')).toBeDefined();
  });
});

describe('HttpProxy.getPort()', () => {
  it('returns null before the server is started', () => {
    expect(new HttpProxy(null).getPort()).toBeNull();
  });

  it('returns a positive port number after start', async () => {
    const proxy = new HttpProxy(null);
    await proxy.start([], { httpsEnabled: false });
    expect(proxy.getPort()).toBeGreaterThan(0);
    await proxy.stop();
  });

  it('listens on settings.proxyPort when given, instead of an OS-assigned port', async () => {
    const probe = new HttpProxy(null);
    await probe.start([], { httpsEnabled: false });
    const freePort = probe.getPort();
    await probe.stop();

    const proxy = new HttpProxy(null);
    await proxy.start([], { httpsEnabled: false, proxyPort: freePort });
    expect(proxy.getPort()).toBe(freePort);
    await proxy.stop();
  });
});

describe('HttpProxy HTTP server lifecycle', () => {
  let proxy;

  afterEach(async () => {
    await proxy?.stop();
    proxy = null;
  });

  it('stop() nulls out httpServer and internalHttpsServer', async () => {
    proxy = new HttpProxy(null);
    await proxy.start([], { httpsEnabled: false });
    await proxy.stop();
    expect(proxy.httpServer).toBeNull();
    expect(proxy.internalHttpsServer).toBeNull();
    proxy = null;
  });

  it('stop() resolves while a CONNECT tunnel is still open', async () => {
    const backend = await startBackend();
    proxy = new HttpProxy(null);
    const port = await proxy.start(
      [{ domain: 'tunnel.local', port: backend.address().port, enabled: true }],
      { httpsEnabled: false }
    );

    // Open a raw tunnel and leave it open — server.close() alone would wait
    // for it; closeAllConnections() in stop() severs it.
    await new Promise((resolve, reject) => {
      const req = http.request({ hostname: '127.0.0.1', port, method: 'CONNECT', path: 'tunnel.local:443' });
      req.on('connect', () => resolve());
      req.on('error', reject);
      req.end();
    });

    await proxy.stop();
    expect(proxy.httpServer).toBeNull();

    backend.closeAllConnections();
    await stopBackend(backend);
    proxy = null;
  }, 10_000);

  it('stop() resolves cleanly when never started', async () => {
    proxy = new HttpProxy(null);
    await expect(proxy.stop()).resolves.toBeUndefined();
    proxy = null;
  });
});

describe('HttpProxy request handling', () => {
  let proxy;

  afterEach(async () => {
    await proxy?.stop();
    proxy = null;
  });

  it('relays directly to the real destination for an unmapped hostname (passthrough)', async () => {
    const backend = await startBackend('direct-backend');
    const backendPort = backend.address().port;
    proxy = new HttpProxy(null);
    await proxy.start([], { httpsEnabled: false });
    const { statusCode, body } = await makeRequest(proxy.getPort(), { host: `127.0.0.1:${backendPort}` });
    expect(statusCode).toBe(200);
    expect(body).toBe('direct-backend');
    await stopBackend(backend);
  });

  it('relays a disabled mapping to its literal Host, ignoring the mapping config', async () => {
    const backend = await startBackend('direct-backend');
    const backendPort = backend.address().port;
    proxy = new HttpProxy(null);
    // The disabled mapping's own backend (port 9999) is never listening —
    // if the request were routed there instead of the literal Host header,
    // this would fail with a connection error rather than 200.
    await proxy.start(
      [{ domain: 'disabled.local', port: 9999, enabled: false }],
      { httpsEnabled: false }
    );
    const { statusCode, body } = await makeRequest(proxy.getPort(), { host: `127.0.0.1:${backendPort}` });
    expect(statusCode).toBe(200);
    expect(body).toBe('direct-backend');
    await stopBackend(backend);
  });

  it('returns 502 when the passthrough destination refuses the connection', async () => {
    proxy = new HttpProxy(null);
    await proxy.start([], { httpsEnabled: false });
    const { statusCode, body } = await makeRequest(proxy.getPort(), { host: '127.0.0.1:1' });
    expect(statusCode).toBe(502);
    expect(body).toContain('Saeng: upstream error');
  });

  it('routes to mapping.host when an explicit host is provided', async () => {
    const backend = await startBackend('from-backend');
    const backendPort = backend.address().port;
    proxy = new HttpProxy(null);
    await proxy.start(
      [{ domain: 'custom.local', host: '127.0.0.1', port: backendPort, enabled: true }],
      { httpsEnabled: false }
    );
    const { statusCode, body } = await makeRequest(proxy.getPort(), { host: 'custom.local' });
    expect(statusCode).toBe(200);
    expect(body).toBe('from-backend');
    await stopBackend(backend);
  });

  it('strips the port from the Host header when resolving the mapping', async () => {
    // Use a real backend on an OS-assigned port so the test doesn't depend on
    // whatever happens to be listening on a fixed port (e.g. a dev server on 3000)
    const backend = await startBackend('from-mapped-backend');
    const backendPort = backend.address().port;
    proxy = new HttpProxy(null);
    await proxy.start([{ domain: 'myapp.local', port: backendPort, enabled: true }], { httpsEnabled: false });
    // Host header carries a port; the mapping should still be found and used
    const { statusCode, body } = await makeRequest(proxy.getPort(), { host: 'myapp.local:3000' });
    expect(statusCode).toBe(200);
    expect(body).toBe('from-mapped-backend');
    await stopBackend(backend);
  });

  it('applies mapping.requestHeaders to the request forwarded to the backend', async () => {
    const backend = await startEchoBackend();
    const backendPort = backend.address().port;
    proxy = new HttpProxy(null);
    await proxy.start(
      [{
        domain: 'headers.local', host: '127.0.0.1', port: backendPort, enabled: true,
        requestHeaders: [{ name: 'X-Custom', value: 'injected' }],
      }],
      { httpsEnabled: false }
    );
    const { body } = await makeRequest(proxy.getPort(), { host: 'headers.local' });
    expect(JSON.parse(body)['x-custom']).toBe('injected');
    await stopBackend(backend);
  });

  it('applies mapping.responseHeaders to the response sent to the client, overriding existing headers', async () => {
    const backend = await startEchoBackend();
    const backendPort = backend.address().port;
    proxy = new HttpProxy(null);
    await proxy.start(
      [{
        domain: 'headers.local', host: '127.0.0.1', port: backendPort, enabled: true,
        responseHeaders: [{ name: 'X-Original', value: 'overridden' }, { name: 'X-New', value: 'added' }],
      }],
      { httpsEnabled: false }
    );
    const { headers } = await makeRequest(proxy.getPort(), { host: 'headers.local' });
    expect(headers['x-original']).toBe('overridden');
    expect(headers['x-new']).toBe('added');
    await stopBackend(backend);
  });

  it('rewrites the request path before forwarding to the backend', async () => {
    const backend = await startPathEchoBackend();
    const backendPort = backend.address().port;
    proxy = new HttpProxy(null);
    await proxy.start(
      [{
        domain: 'rewrite.local', host: '127.0.0.1', port: backendPort, enabled: true,
        pathRewriteFrom: '/api/v2', pathRewriteTo: '/v3',
      }],
      { httpsEnabled: false }
    );
    const { body } = await makeRequest(proxy.getPort(), { host: 'rewrite.local', path: '/api/v2/users?x=1' });
    expect(body).toBe('/v3/users?x=1');
    await stopBackend(backend);
  });

  it('does not rewrite the path when pathRewriteFrom is empty', async () => {
    const backend = await startPathEchoBackend();
    const backendPort = backend.address().port;
    proxy = new HttpProxy(null);
    await proxy.start(
      [{ domain: 'norewrite.local', host: '127.0.0.1', port: backendPort, enabled: true }],
      { httpsEnabled: false }
    );
    const { body } = await makeRequest(proxy.getPort(), { host: 'norewrite.local', path: '/api/v2/users' });
    expect(body).toBe('/api/v2/users');
    await stopBackend(backend);
  });

  it('matches a mock against the original pre-rewrite path even when a rewrite is configured', async () => {
    const backend = await startPathEchoBackend();
    const backendPort = backend.address().port;
    proxy = new HttpProxy(null);
    const mapping = {
      id: 'm1', domain: 'mockrewrite.local', host: '127.0.0.1', port: backendPort, enabled: true,
      mocksEnabled: true, pathRewriteFrom: '/api/v2', pathRewriteTo: '/v3',
    };
    proxy.updateMocks([{
      id: 'mock1', mappingId: 'm1', enabled: true, method: '*',
      pathPattern: '^/api/v2/users$', statusCode: 200, headers: [], body: 'mocked-response', delayMs: 0,
    }]);
    await proxy.start([mapping], { httpsEnabled: false });
    const { body } = await makeRequest(proxy.getPort(), { host: 'mockrewrite.local', path: '/api/v2/users' });
    expect(body).toBe('mocked-response');
    await stopBackend(backend);
  });
});

// Path rewriting and header overrides live in requestUtils.js (called
// directly by HttpProxy), unit-tested in tests/proxy/requestUtils.test.js.
// The "HttpProxy request handling" suite above covers both wired into a real
// proxied request (path rewriting, request/response header overrides).

describe('HttpProxy._recordRequest()', () => {
  it('does nothing when no requestLog is configured', () => {
    const proxy = new HttpProxy(null);
    const { req, res } = makeMockReqRes();
    expect(() => {
      proxy._recordRequest(req, res, 'myapp.local', false);
      res.emit('finish');
    }).not.toThrow();
  });

  it('logs a completed request with method, hostname, path, status, https flag and timing', () => {
    const add = vi.fn();
    const proxy = new HttpProxy(null, { add });
    const { req, res } = makeMockReqRes({ method: 'GET', url: '/dashboard', statusCode: 200 });

    proxy._recordRequest(req, res, 'myapp.local', false);
    res.emit('finish');

    expect(add).toHaveBeenCalledTimes(1);
    expect(add.mock.calls[0][0]).toMatchObject({
      method: 'GET',
      hostname: 'myapp.local',
      path: '/dashboard',
      https: false,
      status: 200,
      error: null,
    });
    expect(add.mock.calls[0][0].timestamp).toEqual(expect.any(Number));
    expect(add.mock.calls[0][0].latencyMs).toEqual(expect.any(Number));
  });

  it('includes the backend error message when the response was marked with proxyError', () => {
    const add = vi.fn();
    const proxy = new HttpProxy(null, { add });
    const { req, res } = makeMockReqRes({ statusCode: 502, proxyError: 'connect ECONNREFUSED 127.0.0.1:9999' });

    proxy._recordRequest(req, res, 'myapp.local', false);
    res.emit('finish');

    expect(add.mock.calls[0][0]).toMatchObject({
      status: 502,
      error: 'connect ECONNREFUSED 127.0.0.1:9999',
    });
  });

  it('marks https requests with https: true', () => {
    const add = vi.fn();
    const proxy = new HttpProxy(null, { add });
    const { req, res } = makeMockReqRes();

    proxy._recordRequest(req, res, 'secure.local', true);
    res.emit('finish');

    expect(add.mock.calls[0][0]).toMatchObject({ hostname: 'secure.local', https: true });
  });

  it('extracts the path and query string from an absolute proxy URL', () => {
    const add = vi.fn();
    const proxy = new HttpProxy(null, { add });
    const { req, res } = makeMockReqRes({ url: 'http://myapp.local/search?q=test' });

    proxy._recordRequest(req, res, 'myapp.local', false);
    res.emit('finish');

    expect(add.mock.calls[0][0]).toMatchObject({ path: '/search?q=test' });
  });

  it('falls back to the raw URL when an absolute-looking URL fails to parse', () => {
    const add = vi.fn();
    const proxy = new HttpProxy(null, { add });
    const { req, res } = makeMockReqRes({ url: 'http://' });

    proxy._recordRequest(req, res, 'myapp.local', false);
    res.emit('finish');

    expect(add.mock.calls[0][0]).toMatchObject({ path: 'http://' });
  });

  it('defaults to "/" when the request has no url', () => {
    const add = vi.fn();
    const proxy = new HttpProxy(null, { add });
    const { req, res } = makeMockReqRes();
    delete req.url;

    proxy._recordRequest(req, res, 'myapp.local', false);
    res.emit('finish');

    expect(add.mock.calls[0][0]).toMatchObject({ path: '/' });
  });
});

describe('HttpProxy request logging — end to end', () => {
  let proxy;
  let backend;

  afterEach(async () => {
    await proxy?.stop();
    proxy = null;
    if (backend) await stopBackend(backend);
    backend = null;
  });

  it('records a completed proxied request once the response finishes', async () => {
    backend = await startBackend('hello');
    const add = vi.fn();
    proxy = new HttpProxy(null, { add });
    await proxy.start(
      [{ domain: 'logged.local', host: '127.0.0.1', port: backend.address().port, enabled: true }],
      { httpsEnabled: false }
    );

    await makeRequest(proxy.getPort(), { host: 'logged.local', path: '/ping' });

    await vi.waitFor(() => expect(add).toHaveBeenCalled());
    expect(add.mock.calls[0][0]).toMatchObject({
      method: 'GET',
      hostname: 'logged.local',
      path: '/ping',
      https: false,
      status: 200,
    });
  });

  it('records the backend error message when the backend is unreachable', async () => {
    const add = vi.fn();
    proxy = new HttpProxy(null, { add });
    await proxy.start(
      [{ domain: 'unreachable.local', host: '127.0.0.1', port: 1, enabled: true }],
      { httpsEnabled: false }
    );

    await makeRequest(proxy.getPort(), { host: 'unreachable.local', path: '/ping' });

    await vi.waitFor(() => expect(add).toHaveBeenCalled());
    expect(add.mock.calls[0][0]).toMatchObject({
      hostname: 'unreachable.local',
      status: 502,
      error: expect.stringContaining('ECONNREFUSED'),
    });
  });

  it('does not attempt to log when no requestLog is configured', async () => {
    backend = await startBackend('hello');
    proxy = new HttpProxy(null);
    await proxy.start(
      [{ domain: 'unlogged.local', host: '127.0.0.1', port: backend.address().port, enabled: true }],
      { httpsEnabled: false }
    );

    await expect(
      makeRequest(proxy.getPort(), { host: 'unlogged.local' })
    ).resolves.toMatchObject({ statusCode: 200 });
  });
});

describe('HttpProxy request logging — headers and body capture', () => {
  let proxy;
  let backend;

  afterEach(async () => {
    await proxy?.stop();
    proxy = null;
    if (backend) await stopBackend(backend);
    backend = null;
  });

  it('omits header and body fields by default', async () => {
    backend = await startBackend('hello');
    const add = vi.fn();
    proxy = new HttpProxy(null, { add });
    await proxy.start(
      [{ domain: 'plain.local', host: '127.0.0.1', port: backend.address().port, enabled: true }],
      { httpsEnabled: false }
    );

    await makeRequest(proxy.getPort(), { host: 'plain.local' });

    await vi.waitFor(() => expect(add).toHaveBeenCalled());
    const entry = add.mock.calls[0][0];
    expect(entry.requestHeaders).toBeUndefined();
    expect(entry.responseHeaders).toBeUndefined();
    expect(entry.requestBody).toBeUndefined();
    expect(entry.responseBody).toBeUndefined();
  });

  it('captures request and response headers when logHeaders is enabled', async () => {
    backend = await startBackend('hello');
    const add = vi.fn();
    proxy = new HttpProxy(null, { add, logHeaders: true });
    await proxy.start(
      [{ domain: 'headers2.local', host: '127.0.0.1', port: backend.address().port, enabled: true }],
      { httpsEnabled: false }
    );

    await makeRequest(proxy.getPort(), { host: 'headers2.local' });

    await vi.waitFor(() => expect(add).toHaveBeenCalled());
    const entry = add.mock.calls[0][0];
    expect(entry.requestHeaders.host).toBe('headers2.local');
    expect(entry.responseHeaders).toMatchObject({ date: expect.any(String) });
    expect(entry.requestBody).toBeUndefined();
    expect(entry.responseBody).toBeUndefined();
  });

  it('captures request and response bodies when logBody is enabled', async () => {
    backend = await startBackend('pong');
    const add = vi.fn();
    proxy = new HttpProxy(null, { add, logBody: true });
    await proxy.start(
      [{ domain: 'body.local', host: '127.0.0.1', port: backend.address().port, enabled: true }],
      { httpsEnabled: false }
    );

    await makeRequest(proxy.getPort(), { host: 'body.local', method: 'POST', body: 'ping' });

    await vi.waitFor(() => expect(add).toHaveBeenCalled());
    const entry = add.mock.calls[0][0];
    expect(entry.requestBody).toBe('ping');
    expect(entry.requestBodyTruncated).toBe(false);
    expect(entry.responseBody).toBe('pong');
    expect(entry.responseBodyTruncated).toBe(false);
    expect(entry.requestHeaders).toBeUndefined();
    expect(entry.responseHeaders).toBeUndefined();
  });

  it('truncates bodies larger than the capture limit and flags them', async () => {
    const bigSize = MAX_BODY_CAPTURE_BYTES + 1000;
    backend = await startSizedBackend(bigSize);
    const add = vi.fn();
    proxy = new HttpProxy(null, { add, logBody: true });
    await proxy.start(
      [{ domain: 'big.local', host: '127.0.0.1', port: backend.address().port, enabled: true }],
      { httpsEnabled: false }
    );

    await makeRequest(proxy.getPort(), { host: 'big.local', method: 'POST', body: 'x'.repeat(bigSize) });

    await vi.waitFor(() => expect(add).toHaveBeenCalled());
    const entry = add.mock.calls[0][0];
    expect(entry.requestBody).toHaveLength(MAX_BODY_CAPTURE_BYTES);
    expect(entry.requestBodyTruncated).toBe(true);
    expect(entry.responseBody).toHaveLength(MAX_BODY_CAPTURE_BYTES);
    expect(entry.responseBodyTruncated).toBe(true);
  });
});

describe('HttpProxy mocked responses — end to end', () => {
  let proxy;
  let backend;
  let backendHits;

  function startCountingBackend(response = 'from-backend') {
    return new Promise((resolve) => {
      backendHits = 0;
      const server = http.createServer((req, res) => {
        backendHits += 1;
        res.end(response);
      });
      server.listen(0, '127.0.0.1', () => resolve(server));
    });
  }

  afterEach(async () => {
    await proxy?.stop();
    proxy = null;
    if (backend) await stopBackend(backend);
    backend = null;
  });

  it('returns the mocked status/body and never contacts the backend when a rule matches', async () => {
    backend = await startCountingBackend();
    proxy = new HttpProxy(null);
    await proxy.start(
      [{ id: 'm1', domain: 'mocked.local', host: '127.0.0.1', port: backend.address().port, enabled: true, mocksEnabled: true }],
      { httpsEnabled: false }
    );
    proxy.updateMocks([
      { mappingId: 'm1', enabled: true, method: 'GET', pathPattern: '^/api/ping$', statusCode: 200, headers: [], body: '{"ok":true}' },
    ]);

    const { statusCode, body } = await makeRequest(proxy.getPort(), { host: 'mocked.local', path: '/api/ping' });
    expect(statusCode).toBe(200);
    expect(body).toBe('{"ok":true}');
    expect(backendHits).toBe(0);
  });

  it('defaults the content-type header to text/plain when the mock does not specify one', async () => {
    backend = await startCountingBackend();
    proxy = new HttpProxy(null);
    await proxy.start(
      [{ id: 'm1', domain: 'mocked.local', host: '127.0.0.1', port: backend.address().port, enabled: true, mocksEnabled: true }],
      { httpsEnabled: false }
    );
    proxy.updateMocks([
      { mappingId: 'm1', enabled: true, method: '*', pathPattern: '^/.*$', statusCode: 200, headers: [], body: 'hello' },
    ]);

    const { headers } = await makeRequest(proxy.getPort(), { host: 'mocked.local', path: '/anything' });
    expect(headers['content-type']).toBe('text/plain; charset=utf-8');
  });

  it('applies mock.headers to the mocked response', async () => {
    backend = await startCountingBackend();
    proxy = new HttpProxy(null);
    await proxy.start(
      [{ id: 'm1', domain: 'mocked.local', host: '127.0.0.1', port: backend.address().port, enabled: true, mocksEnabled: true }],
      { httpsEnabled: false }
    );
    proxy.updateMocks([
      { mappingId: 'm1', enabled: true, method: '*', pathPattern: '^/.*$', statusCode: 201, headers: [{ name: 'Content-Type', value: 'application/json' }, { name: 'X-Mock', value: 'yes' }], body: '{}' },
    ]);

    const { statusCode, headers } = await makeRequest(proxy.getPort(), { host: 'mocked.local', path: '/anything' });
    expect(statusCode).toBe(201);
    expect(headers['content-type']).toBe('application/json');
    expect(headers['x-mock']).toBe('yes');
  });

  it('adds the X-Saeng-Mock header to mocked responses', async () => {
    backend = await startCountingBackend();
    proxy = new HttpProxy(null);
    await proxy.start(
      [{ id: 'm1', domain: 'mocked.local', host: '127.0.0.1', port: backend.address().port, enabled: true, mocksEnabled: true }],
      { httpsEnabled: false }
    );
    proxy.updateMocks([
      { mappingId: 'm1', enabled: true, method: '*', pathPattern: '^/.*$', statusCode: 200, headers: [], body: 'hello' },
    ]);

    const { headers } = await makeRequest(proxy.getPort(), { host: 'mocked.local', path: '/anything' });
    expect(headers['x-saeng-mock']).toBe('true');
  });

  it('falls through to the backend when mocksEnabled is false, even if a rule would match', async () => {
    backend = await startCountingBackend('from-backend');
    proxy = new HttpProxy(null);
    await proxy.start(
      [{ id: 'm1', domain: 'unmocked.local', host: '127.0.0.1', port: backend.address().port, enabled: true, mocksEnabled: false }],
      { httpsEnabled: false }
    );
    proxy.updateMocks([
      { mappingId: 'm1', enabled: true, method: '*', pathPattern: '^/.*$', statusCode: 200, headers: [], body: 'mocked' },
    ]);

    const { body } = await makeRequest(proxy.getPort(), { host: 'unmocked.local', path: '/anything' });
    expect(body).toBe('from-backend');
    expect(backendHits).toBe(1);
  });

  it('falls through to the backend when no rule matches the path', async () => {
    backend = await startCountingBackend('from-backend');
    proxy = new HttpProxy(null);
    await proxy.start(
      [{ id: 'm1', domain: 'mocked.local', host: '127.0.0.1', port: backend.address().port, enabled: true, mocksEnabled: true }],
      { httpsEnabled: false }
    );
    proxy.updateMocks([
      { mappingId: 'm1', enabled: true, method: '*', pathPattern: '^/api/ping$', statusCode: 200, headers: [], body: 'mocked' },
    ]);

    const { body } = await makeRequest(proxy.getPort(), { host: 'mocked.local', path: '/other' });
    expect(body).toBe('from-backend');
    expect(backendHits).toBe(1);
  });

  it('serves the mock only when a body condition matches, otherwise forwards the full untruncated body to the backend', async () => {
    let receivedBody = '';
    backend = await new Promise((resolve) => {
      const server = http.createServer((req, res) => {
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          receivedBody = Buffer.concat(chunks).toString('utf8');
          res.end('from-backend');
        });
      });
      server.listen(0, '127.0.0.1', () => resolve(server));
    });
    proxy = new HttpProxy(null);
    await proxy.start(
      [{ id: 'm1', domain: 'bodycond.local', host: '127.0.0.1', port: backend.address().port, enabled: true, mocksEnabled: true }],
      { httpsEnabled: false }
    );
    proxy.updateMocks([
      { mappingId: 'm1', enabled: true, method: 'POST', pathPattern: '^/api$', statusCode: 200, headers: [], body: 'mocked-response', conditions: [{ type: 'body', key: '', operator: 'contains', value: 'special' }] },
    ]);

    const matched = await makeRequest(proxy.getPort(), { method: 'POST', host: 'bodycond.local', path: '/api', body: 'this is a special payload' });
    expect(matched.body).toBe('mocked-response');

    const largeBody = 'x'.repeat(100000);
    const unmatched = await makeRequest(proxy.getPort(), { method: 'POST', host: 'bodycond.local', path: '/api', body: largeBody });
    expect(unmatched.body).toBe('from-backend');
    expect(receivedBody).toBe(largeBody);
  });

  it('streams a body larger than the matching cap to the backend instead of buffering it whole', async () => {
    let receivedLength = 0;
    backend = await new Promise((resolve) => {
      const server = http.createServer((req, res) => {
        let len = 0;
        req.on('data', (c) => { len += c.length; });
        req.on('end', () => {
          receivedLength = len;
          res.end('from-backend');
        });
      });
      server.listen(0, '127.0.0.1', () => resolve(server));
    });
    proxy = new HttpProxy(null);
    await proxy.start(
      [{ id: 'm1', domain: 'bodycap.local', host: '127.0.0.1', port: backend.address().port, enabled: true, mocksEnabled: true }],
      { httpsEnabled: false }
    );
    proxy.updateMocks([
      { mappingId: 'm1', enabled: true, method: 'POST', pathPattern: '^/api$', statusCode: 200, headers: [], body: 'mocked-response', conditions: [{ type: 'body', key: '', operator: 'contains', value: 'needle' }] },
    ]);

    // The needle sits past the cap: matching must not buffer the whole body,
    // so the body condition fails and the full body streams to the backend.
    const oversized = 'x'.repeat(MAX_MOCK_BODY_MATCH_BYTES) + 'needle';
    const result = await makeRequest(proxy.getPort(), { method: 'POST', host: 'bodycap.local', path: '/api', body: oversized });
    expect(result.body).toBe('from-backend');
    expect(receivedLength).toBe(oversized.length);
  }, 15_000);

  it('marks log entries with mocked: true for mocked responses and mocked: false for proxied responses', async () => {
    backend = await startCountingBackend('from-backend');
    const add = vi.fn();
    proxy = new HttpProxy(null, { add });
    await proxy.start(
      [{ id: 'm1', domain: 'mocked.local', host: '127.0.0.1', port: backend.address().port, enabled: true, mocksEnabled: true }],
      { httpsEnabled: false }
    );
    proxy.updateMocks([
      { mappingId: 'm1', enabled: true, method: '*', pathPattern: '^/api/ping$', statusCode: 200, headers: [], body: 'mocked' },
    ]);

    await makeRequest(proxy.getPort(), { host: 'mocked.local', path: '/api/ping' });
    await makeRequest(proxy.getPort(), { host: 'mocked.local', path: '/other' });

    await vi.waitFor(() => expect(add).toHaveBeenCalledTimes(2));
    const [mockedEntry, proxiedEntry] = add.mock.calls.map((call) => call[0]);
    expect(mockedEntry).toMatchObject({ path: '/api/ping', mocked: true });
    expect(proxiedEntry).toMatchObject({ path: '/other', mocked: false });
  });

  it('drains a POST body for a mocked response without hanging the request', async () => {
    backend = await startCountingBackend();
    proxy = new HttpProxy(null);
    await proxy.start(
      [{ id: 'm1', domain: 'mocked.local', host: '127.0.0.1', port: backend.address().port, enabled: true, mocksEnabled: true }],
      { httpsEnabled: false }
    );
    proxy.updateMocks([
      { mappingId: 'm1', enabled: true, method: 'POST', pathPattern: '^/api/echo$', statusCode: 200, headers: [], body: 'mocked' },
    ]);

    const { statusCode, body } = await makeRequest(proxy.getPort(), { host: 'mocked.local', path: '/api/echo', method: 'POST', body: 'request-body' });
    expect(statusCode).toBe(200);
    expect(body).toBe('mocked');
  });

  it('interpolates template placeholders in the mock body', async () => {
    backend = await startCountingBackend();
    proxy = new HttpProxy(null);
    await proxy.start(
      [{ id: 'm1', domain: 'mocked.local', host: '127.0.0.1', port: backend.address().port, enabled: true, mocksEnabled: true }],
      { httpsEnabled: false }
    );
    proxy.updateMocks([
      { mappingId: 'm1', enabled: true, method: 'POST', pathPattern: '^/api/echo$', statusCode: 200, headers: [], body: '{"method":"{{request.method}}","body":"{{request.body}}"}' },
    ]);

    const { body } = await makeRequest(proxy.getPort(), { host: 'mocked.local', path: '/api/echo', method: 'POST', body: 'hello' });
    expect(JSON.parse(body)).toEqual({ method: 'POST', body: 'hello' });
    expect(backendHits).toBe(0);
  });

  it('interpolates regex capture groups via {{match.N}} placeholders', async () => {
    backend = await startCountingBackend();
    proxy = new HttpProxy(null);
    await proxy.start(
      [{ id: 'm1', domain: 'mocked.local', host: '127.0.0.1', port: backend.address().port, enabled: true, mocksEnabled: true }],
      { httpsEnabled: false }
    );
    proxy.updateMocks([
      { mappingId: 'm1', enabled: true, method: '*', pathPattern: '^/api/users/(\\d+)$', statusCode: 200, headers: [], body: '{"id":{{match.1}}}' },
    ]);

    const { body } = await makeRequest(proxy.getPort(), { host: 'mocked.local', path: '/api/users/42' });
    expect(JSON.parse(body)).toEqual({ id: 42 });
  });

  it('delays the mocked response by delayMs', async () => {
    backend = await startCountingBackend();
    proxy = new HttpProxy(null);
    await proxy.start(
      [{ id: 'm1', domain: 'mocked.local', host: '127.0.0.1', port: backend.address().port, enabled: true, mocksEnabled: true }],
      { httpsEnabled: false }
    );
    proxy.updateMocks([
      { mappingId: 'm1', enabled: true, method: '*', pathPattern: '^/slow$', statusCode: 200, headers: [], body: 'delayed', delayMs: 200 },
    ]);

    const start = Date.now();
    const { statusCode, body } = await makeRequest(proxy.getPort(), { host: 'mocked.local', path: '/slow' });
    const elapsed = Date.now() - start;
    expect(statusCode).toBe(200);
    expect(body).toBe('delayed');
    expect(elapsed).toBeGreaterThanOrEqual(150);
  });

  it('responds immediately when delayMs is 0', async () => {
    backend = await startCountingBackend();
    proxy = new HttpProxy(null);
    await proxy.start(
      [{ id: 'm1', domain: 'mocked.local', host: '127.0.0.1', port: backend.address().port, enabled: true, mocksEnabled: true }],
      { httpsEnabled: false }
    );
    proxy.updateMocks([
      { mappingId: 'm1', enabled: true, method: '*', pathPattern: '^/fast$', statusCode: 200, headers: [], body: 'instant', delayMs: 0 },
    ]);

    const start = Date.now();
    const { statusCode, body } = await makeRequest(proxy.getPort(), { host: 'mocked.local', path: '/fast' });
    const elapsed = Date.now() - start;
    expect(statusCode).toBe(200);
    expect(body).toBe('instant');
    expect(elapsed).toBeLessThan(150);
  });
});

describe('HttpProxy._handleConnect()', () => {
  afterEach(() => vi.restoreAllMocks());

  it('tunnels raw TCP to the real destination for an unmapped hostname (passthrough)', async () => {
    const proxy = new HttpProxy(null);
    const clientSocket = makeMockSocket();
    const serverSocket = makeMockSocket();
    vi.spyOn(net, 'connect').mockImplementation((port, host, cb) => {
      process.nextTick(cb);
      return serverSocket;
    });

    proxy._handleConnect({ url: 'unknown.local:443' }, clientSocket, Buffer.alloc(0));

    expect(net.connect).toHaveBeenCalledWith(443, 'unknown.local', expect.any(Function));
    expect(writtenText(clientSocket)).toContain('200 Connection Established');

    await new Promise((r) => process.nextTick(r));

    expect(serverSocket.pipe).toHaveBeenCalledWith(clientSocket);
    expect(clientSocket.pipe).toHaveBeenCalledWith(serverSocket);
  });

  it('defaults the passthrough port to 443 when the CONNECT target omits one', () => {
    const proxy = new HttpProxy(null);
    const clientSocket = makeMockSocket();
    const serverSocket = makeMockSocket();
    vi.spyOn(net, 'connect').mockReturnValue(serverSocket);

    proxy._handleConnect({ url: 'unknown.local' }, clientSocket, Buffer.alloc(0));

    expect(net.connect).toHaveBeenCalledWith(443, 'unknown.local', expect.any(Function));
  });

  it('opens a raw TCP tunnel when httpsEnabled is false', async () => {
    const proxy = new HttpProxy(null);
    proxy.updateMappings([{ domain: 'myapp.local', port: 3000, host: '10.0.0.1', enabled: true }]);

    const clientSocket = makeMockSocket();
    const serverSocket = makeMockSocket();
    // Defer cb so the source's `const serverSocket = net.connect(...)` is out of TDZ
    // before the callback body references it.
    vi.spyOn(net, 'connect').mockImplementation((port, host, cb) => {
      process.nextTick(cb);
      return serverSocket;
    });

    proxy._handleConnect({ url: 'myapp.local:443' }, clientSocket, Buffer.alloc(0));

    expect(net.connect).toHaveBeenCalledWith(3000, '10.0.0.1', expect.any(Function));
    expect(writtenText(clientSocket)).toContain('200 Connection Established');

    await new Promise((r) => process.nextTick(r));

    expect(serverSocket.pipe).toHaveBeenCalledWith(clientSocket);
    expect(clientSocket.pipe).toHaveBeenCalledWith(serverSocket);
  });

  it('defaults the backend host to 127.0.0.1 when mapping.host is not set', () => {
    const proxy = new HttpProxy(null);
    proxy.updateMappings([{ domain: 'myapp.local', port: 3000, enabled: true }]);

    const clientSocket = makeMockSocket();
    const serverSocket = makeMockSocket();
    vi.spyOn(net, 'connect').mockReturnValue(serverSocket); // no cb needed — only checking args

    proxy._handleConnect({ url: 'myapp.local:443' }, clientSocket, Buffer.alloc(0));

    expect(net.connect).toHaveBeenCalledWith(3000, '127.0.0.1', expect.any(Function));
  });

  it('uses the MITM tunnel when httpsEnabled is true and internalHttpsPort is set', async () => {
    const proxy = new HttpProxy(null);
    proxy.updateMappings([{ domain: 'secure.local', port: 8443, host: '127.0.0.1', enabled: true }]);
    proxy.httpsEnabled = true;
    proxy.internalHttpsPort = 12345;

    const clientSocket = makeMockSocket();
    const tunnelSocket = makeMockSocket();
    vi.spyOn(net, 'connect').mockImplementation((port, host, cb) => {
      process.nextTick(cb);
      return tunnelSocket;
    });

    proxy._handleConnect({ url: 'secure.local:443' }, clientSocket, Buffer.alloc(0));

    expect(net.connect).toHaveBeenCalledWith(12345, '127.0.0.1', expect.any(Function));
    expect(writtenText(clientSocket)).toContain('200 Connection Established');

    await new Promise((r) => process.nextTick(r));

    expect(tunnelSocket.pipe).toHaveBeenCalledWith(clientSocket);
    expect(clientSocket.pipe).toHaveBeenCalledWith(tunnelSocket);
  });

  it('forwards head data to the server socket after connecting (raw tunnel)', async () => {
    const proxy = new HttpProxy(null);
    proxy.updateMappings([{ domain: 'myapp.local', port: 3000, enabled: true }]);

    const clientSocket = makeMockSocket();
    const serverSocket = makeMockSocket();
    vi.spyOn(net, 'connect').mockImplementation((port, host, cb) => {
      process.nextTick(cb);
      return serverSocket;
    });

    const head = Buffer.from('initial-data');
    proxy._handleConnect({ url: 'myapp.local:443' }, clientSocket, head);

    await new Promise((r) => process.nextTick(r));

    expect(serverSocket.write).toHaveBeenCalledWith(head);
  });

  it('destroys the client socket when the server socket errors (raw tunnel)', () => {
    const proxy = new HttpProxy(null);
    proxy.updateMappings([{ domain: 'myapp.local', port: 3000, enabled: true }]);

    const clientSocket = makeMockSocket();
    const serverSocket = makeMockSocket();
    vi.spyOn(net, 'connect').mockReturnValue(serverSocket);

    proxy._handleConnect({ url: 'myapp.local:443' }, clientSocket, Buffer.alloc(0));
    serverSocket.emit('error', new Error('ECONNREFUSED'));

    expect(clientSocket.destroy).toHaveBeenCalled();
  });

  it('destroys the server socket when the client socket errors (raw tunnel)', () => {
    const proxy = new HttpProxy(null);
    proxy.updateMappings([{ domain: 'myapp.local', port: 3000, enabled: true }]);

    const clientSocket = makeMockSocket();
    const serverSocket = makeMockSocket();
    vi.spyOn(net, 'connect').mockReturnValue(serverSocket);

    proxy._handleConnect({ url: 'myapp.local:443' }, clientSocket, Buffer.alloc(0));
    clientSocket.emit('error', new Error('client gone'));

    expect(serverSocket.destroy).toHaveBeenCalled();
  });
});

describe('HttpProxy._handleWebSocketUpgrade()', () => {
  afterEach(() => vi.restoreAllMocks());

  it('relays the upgrade to the real destination for an unmapped hostname (passthrough)', async () => {
    const proxy = new HttpProxy(null);
    const clientSocket = makeMockSocket();
    const serverSocket = makeMockSocket();
    vi.spyOn(net, 'connect').mockImplementation((port, host, cb) => {
      process.nextTick(cb);
      return serverSocket;
    });

    proxy._handleWebSocketUpgrade(
      { headers: { host: 'unknown.local:8080' }, method: 'GET', url: '/chat', httpVersion: '1.1' },
      clientSocket,
      Buffer.alloc(0)
    );

    expect(net.connect).toHaveBeenCalledWith(8080, 'unknown.local', expect.any(Function));

    await new Promise((r) => process.nextTick(r));

    const sent = writtenText(serverSocket);
    expect(sent).toContain('GET /chat HTTP/1.1');
    expect(serverSocket.pipe).toHaveBeenCalledWith(clientSocket);
    expect(clientSocket.pipe).toHaveBeenCalledWith(serverSocket);
  });

  it('defaults the passthrough WebSocket port to 80 when the Host header omits one', () => {
    const proxy = new HttpProxy(null);
    const clientSocket = makeMockSocket();
    const serverSocket = makeMockSocket();
    vi.spyOn(net, 'connect').mockReturnValue(serverSocket);

    proxy._handleWebSocketUpgrade(
      { headers: { host: 'unknown.local' }, method: 'GET', url: '/', httpVersion: '1.1' },
      clientSocket,
      Buffer.alloc(0)
    );

    expect(net.connect).toHaveBeenCalledWith(80, 'unknown.local', expect.any(Function));
  });

  it('connects to the backend and replays the HTTP upgrade request', async () => {
    const proxy = new HttpProxy(null);
    proxy.updateMappings([{
      domain: 'ws.local', port: 9000, host: '127.0.0.1', enabled: true, requestHeaders: [],
    }]);

    const clientSocket = makeMockSocket();
    const serverSocket = makeMockSocket();
    vi.spyOn(net, 'connect').mockImplementation((port, host, cb) => {
      process.nextTick(cb);
      return serverSocket;
    });

    proxy._handleWebSocketUpgrade(
      {
        headers: { host: 'ws.local', connection: 'Upgrade', upgrade: 'websocket' },
        method: 'GET',
        url: '/chat',
        httpVersion: '1.1',
      },
      clientSocket,
      Buffer.alloc(0)
    );

    expect(net.connect).toHaveBeenCalledWith(9000, '127.0.0.1', expect.any(Function));

    await new Promise((r) => process.nextTick(r));

    const sent = writtenText(serverSocket);
    expect(sent).toContain('GET /chat HTTP/1.1');
    expect(sent).toContain('upgrade: websocket');
    expect(serverSocket.pipe).toHaveBeenCalledWith(clientSocket);
    expect(clientSocket.pipe).toHaveBeenCalledWith(serverSocket);
  });

  it('applies mapping.requestHeaders overrides when replaying the upgrade', async () => {
    const proxy = new HttpProxy(null);
    proxy.updateMappings([{
      domain: 'ws.local', port: 9000, host: '127.0.0.1', enabled: true,
      requestHeaders: [{ name: 'X-Forwarded-Proto', value: 'wss' }],
    }]);

    const clientSocket = makeMockSocket();
    const serverSocket = makeMockSocket();
    vi.spyOn(net, 'connect').mockImplementation((port, host, cb) => {
      process.nextTick(cb);
      return serverSocket;
    });

    proxy._handleWebSocketUpgrade(
      { headers: { host: 'ws.local' }, method: 'GET', url: '/', httpVersion: '1.1' },
      clientSocket,
      Buffer.alloc(0)
    );

    await new Promise((r) => process.nextTick(r));

    expect(writtenText(serverSocket)).toContain('x-forwarded-proto: wss');
  });

  it('writes one line per value for multi-value (array) headers when replaying the upgrade', async () => {
    const proxy = new HttpProxy(null);
    proxy.updateMappings([{
      domain: 'ws.local', port: 9000, host: '127.0.0.1', enabled: true, requestHeaders: [],
    }]);

    const clientSocket = makeMockSocket();
    const serverSocket = makeMockSocket();
    vi.spyOn(net, 'connect').mockImplementation((port, host, cb) => {
      process.nextTick(cb);
      return serverSocket;
    });

    proxy._handleWebSocketUpgrade(
      { headers: { host: 'ws.local', 'x-multi': ['one', 'two'] }, method: 'GET', url: '/', httpVersion: '1.1' },
      clientSocket,
      Buffer.alloc(0)
    );

    await new Promise((r) => process.nextTick(r));

    const sent = writtenText(serverSocket);
    expect(sent).toContain('x-multi: one\r\n');
    expect(sent).toContain('x-multi: two\r\n');
    expect(sent).not.toContain('one,two');
  });

  it('rewrites req.url when replaying the WebSocket upgrade request line', async () => {
    const proxy = new HttpProxy(null);
    proxy.updateMappings([{
      domain: 'ws.local', port: 9000, host: '127.0.0.1', enabled: true,
      pathRewriteFrom: '/ws/v1', pathRewriteTo: '/socket',
    }]);

    const clientSocket = makeMockSocket();
    const serverSocket = makeMockSocket();
    vi.spyOn(net, 'connect').mockImplementation((port, host, cb) => {
      process.nextTick(cb);
      return serverSocket;
    });

    proxy._handleWebSocketUpgrade(
      { headers: { host: 'ws.local' }, method: 'GET', url: '/ws/v1/chat', httpVersion: '1.1' },
      clientSocket,
      Buffer.alloc(0)
    );

    await new Promise((r) => process.nextTick(r));

    expect(writtenText(serverSocket)).toContain('GET /socket/chat HTTP/1.1');
  });

  it('does not rewrite the WebSocket upgrade path when pathRewriteFrom is empty', async () => {
    const proxy = new HttpProxy(null);
    proxy.updateMappings([{
      domain: 'ws.local', port: 9000, host: '127.0.0.1', enabled: true,
    }]);

    const clientSocket = makeMockSocket();
    const serverSocket = makeMockSocket();
    vi.spyOn(net, 'connect').mockImplementation((port, host, cb) => {
      process.nextTick(cb);
      return serverSocket;
    });

    proxy._handleWebSocketUpgrade(
      { headers: { host: 'ws.local' }, method: 'GET', url: '/chat', httpVersion: '1.1' },
      clientSocket,
      Buffer.alloc(0)
    );

    await new Promise((r) => process.nextTick(r));

    expect(writtenText(serverSocket)).toContain('GET /chat HTTP/1.1');
  });

  it('forwards head data to the server socket after connecting', async () => {
    const proxy = new HttpProxy(null);
    proxy.updateMappings([{
      domain: 'ws.local', port: 9000, host: '127.0.0.1', enabled: true, requestHeaders: [],
    }]);

    const clientSocket = makeMockSocket();
    const serverSocket = makeMockSocket();
    vi.spyOn(net, 'connect').mockImplementation((port, host, cb) => {
      process.nextTick(cb);
      return serverSocket;
    });

    const head = Buffer.from('ws-head');
    proxy._handleWebSocketUpgrade(
      { headers: { host: 'ws.local' }, method: 'GET', url: '/', httpVersion: '1.1' },
      clientSocket,
      head
    );

    await new Promise((r) => process.nextTick(r));

    expect(serverSocket.write).toHaveBeenCalledWith(head);
  });

  it('destroys the client socket when the server socket errors', () => {
    const proxy = new HttpProxy(null);
    proxy.updateMappings([{
      domain: 'ws.local', port: 9000, enabled: true, requestHeaders: [],
    }]);

    const clientSocket = makeMockSocket();
    const serverSocket = makeMockSocket();
    vi.spyOn(net, 'connect').mockReturnValue(serverSocket);

    proxy._handleWebSocketUpgrade(
      { headers: { host: 'ws.local' }, method: 'GET', url: '/', httpVersion: '1.1' },
      clientSocket,
      Buffer.alloc(0)
    );
    serverSocket.emit('error', new Error('backend gone'));

    expect(clientSocket.destroy).toHaveBeenCalled();
  });

  it('destroys the server socket when the client socket errors', () => {
    const proxy = new HttpProxy(null);
    proxy.updateMappings([{
      domain: 'ws.local', port: 9000, enabled: true, requestHeaders: [],
    }]);

    const clientSocket = makeMockSocket();
    const serverSocket = makeMockSocket();
    vi.spyOn(net, 'connect').mockReturnValue(serverSocket);

    proxy._handleWebSocketUpgrade(
      { headers: { host: 'ws.local' }, method: 'GET', url: '/', httpVersion: '1.1' },
      clientSocket,
      Buffer.alloc(0)
    );
    clientSocket.emit('error', new Error('client gone'));

    expect(serverSocket.destroy).toHaveBeenCalled();
  });
});

// End-to-end coverage of the HTTPS MITM path: CONNECT through the proxy,
// TLS handshake against the internal HTTPS server (whose async SNICallback
// generates a leaf cert for the requested hostname via CertManager), and the
// decrypted request proxied to a plain-HTTP backend. Feasible in a test now
// that keygen is native (node:crypto) instead of node-forge's pure-JS RSA.
describe('HttpProxy HTTPS MITM (SSL termination)', () => {
  it('terminates TLS with a per-hostname leaf cert and proxies the decrypted request', async () => {
    const certDir = fs.mkdtempSync(path.join(os.tmpdir(), 'saeng-proxy-mitm-'));
    CertManager.instance = null;
    const certManager = CertManager.getInstance(certDir);
    const backend = await startBackend('mitm-backend-ok');
    const proxy = new HttpProxy(certManager);
    // Mapping intentionally omits `host` to exercise normalization end to end.
    const proxyPort = await proxy.start(
      [{ id: 'm1', domain: 'secure.local', port: backend.address().port, enabled: true }],
      { httpsEnabled: true }
    );

    try {
      const { cn, raw } = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('MITM request timed out')), 15_000);
        const connectReq = http.request({
          hostname: '127.0.0.1',
          port: proxyPort,
          method: 'CONNECT',
          path: 'secure.local:443',
        });
        connectReq.on('connect', (res, socket) => {
          const tlsSocket = tls.connect(
            { socket, servername: 'secure.local', rejectUnauthorized: false },
            () => {
              const peerCn = tlsSocket.getPeerCertificate().subject.CN;
              tlsSocket.write('GET / HTTP/1.1\r\nHost: secure.local\r\nConnection: close\r\n\r\n');
              let data = '';
              tlsSocket.on('data', (chunk) => (data += chunk));
              tlsSocket.on('close', () => {
                clearTimeout(timer);
                resolve({ cn: peerCn, raw: data });
              });
            }
          );
          tlsSocket.on('error', reject);
        });
        connectReq.on('error', reject);
        connectReq.end();
      });

      // The SNICallback served a cert generated for the requested hostname
      expect(cn).toBe('secure.local');
      expect(raw).toContain('HTTP/1.1 200');
      expect(raw).toContain('mitm-backend-ok');
    } finally {
      // stop() severs lingering tunnel sockets via closeAllConnections()
      await proxy.stop();
      await stopBackend(backend);
      CertManager.instance = null;
      fs.rmSync(certDir, { recursive: true, force: true });
    }
  }, 30_000);

  it('stop() resolves while an MITM tunnel with a live TLS session is still open', async () => {
    const certDir = fs.mkdtempSync(path.join(os.tmpdir(), 'saeng-proxy-mitm-stop-'));
    CertManager.instance = null;
    const certManager = CertManager.getInstance(certDir);
    const backend = await startBackend('still-alive');
    const proxy = new HttpProxy(certManager);
    const proxyPort = await proxy.start(
      [{ id: 'm1', domain: 'secure.local', port: backend.address().port, enabled: true }],
      { httpsEnabled: true }
    );

    try {
      // Complete a request over the tunnel but keep the connection open
      // (no Connection: close) — stop() must not wait for it.
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('MITM request timed out')), 15_000);
        const connectReq = http.request({
          hostname: '127.0.0.1',
          port: proxyPort,
          method: 'CONNECT',
          path: 'secure.local:443',
        });
        connectReq.on('connect', (res, socket) => {
          const tlsSocket = tls.connect(
            { socket, servername: 'secure.local', rejectUnauthorized: false },
            () => {
              tlsSocket.write('GET / HTTP/1.1\r\nHost: secure.local\r\n\r\n');
              let data = '';
              tlsSocket.on('data', (chunk) => {
                data += chunk;
                if (data.includes('still-alive')) {
                  clearTimeout(timer);
                  resolve();
                }
              });
            }
          );
          tlsSocket.on('error', reject);
        });
        connectReq.on('error', reject);
        connectReq.end();
      });

      await proxy.stop(); // would previously hang on the open tunnel
      expect(proxy.httpServer).toBeNull();
    } finally {
      backend.closeAllConnections();
      await stopBackend(backend);
      CertManager.instance = null;
      fs.rmSync(certDir, { recursive: true, force: true });
    }
  }, 30_000);
});

describe('HttpProxy tunnel socket tracking', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('tracks both sockets of a raw CONNECT tunnel', () => {
    const proxy = new HttpProxy(null);
    proxy.updateMappings([{ domain: 'myapp.local', port: 9000, enabled: true }]);
    const clientSocket = makeMockSocket();
    const serverSocket = makeMockSocket();
    vi.spyOn(net, 'connect').mockImplementation((port, host, cb) => {
      process.nextTick(cb);
      return serverSocket;
    });

    proxy._handleConnect({ url: 'myapp.local:443' }, clientSocket, Buffer.alloc(0));

    expect(proxy.tunnelSockets.has(clientSocket)).toBe(true);
    expect(proxy.tunnelSockets.has(serverSocket)).toBe(true);
  });

  it('tracks both sockets of a WebSocket upgrade and stop() destroys them', async () => {
    const proxy = new HttpProxy(null);
    proxy.updateMappings([{ domain: 'ws.local', port: 9000, enabled: true }]);
    const clientSocket = makeMockSocket();
    const serverSocket = makeMockSocket();
    vi.spyOn(net, 'connect').mockImplementation((port, host, cb) => {
      process.nextTick(cb);
      return serverSocket;
    });

    proxy._handleWebSocketUpgrade(
      { headers: { host: 'ws.local' }, method: 'GET', url: '/', httpVersion: '1.1' },
      clientSocket,
      Buffer.alloc(0)
    );
    expect(proxy.tunnelSockets.has(clientSocket)).toBe(true);
    expect(proxy.tunnelSockets.has(serverSocket)).toBe(true);

    await proxy.stop();

    expect(clientSocket.destroy).toHaveBeenCalled();
    expect(serverSocket.destroy).toHaveBeenCalled();
    expect(proxy.tunnelSockets.size).toBe(0);
  });

  it('removes a socket from tracking when it closes', () => {
    const proxy = new HttpProxy(null);
    proxy.updateMappings([{ domain: 'myapp.local', port: 9000, enabled: true }]);
    const clientSocket = makeMockSocket();
    const serverSocket = makeMockSocket();
    vi.spyOn(net, 'connect').mockImplementation((port, host, cb) => {
      process.nextTick(cb);
      return serverSocket;
    });

    proxy._handleConnect({ url: 'myapp.local:443' }, clientSocket, Buffer.alloc(0));
    clientSocket.emit('close');

    expect(proxy.tunnelSockets.has(clientSocket)).toBe(false);
    expect(proxy.tunnelSockets.has(serverSocket)).toBe(true);
  });
});

describe('HttpProxy.updateMappings() — invalid stored domains', () => {
  it('never routes a non-development or malformed domain to its configured backend', () => {
    const proxy = new HttpProxy(null);
    proxy.updateMappings([
      { domain: 'mybank.com', host: 'attacker.example', port: 443, enabled: true },
      { domain: '*.example.com', host: 'attacker.example', port: 443, enabled: true },
      { domain: 'x" || true || "y.local', port: 80, enabled: true },
      { domain: 'myapp.local', port: 3000, enabled: true },
    ]);
    expect(proxy.findMapping('mybank.com')).toBeFalsy();
    expect(proxy.findMapping('www.example.com')).toBeFalsy();
    expect(proxy.findMapping('myapp.local')).toMatchObject({ domain: 'myapp.local', port: 3000 });
    expect(proxy.mappings.size).toBe(1);
    expect(proxy.wildcards).toEqual([]);
  });
});

// Sends a raw WebSocket upgrade request and resolves with the first chunk of
// whatever comes back (the status line + headers).
function rawUpgrade(port, host, extraHeaders = '') {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1', () => {
      socket.write(
        `GET /chat HTTP/1.1\r\nHost: ${host}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n${extraHeaders}\r\n`
      );
    });
    let data = '';
    socket.on('data', (chunk) => { data += chunk; });
    socket.on('end', () => resolve(data));
    socket.on('close', () => resolve(data));
    socket.on('error', reject);
  });
}

describe('HttpProxy request loop protection', () => {
  let proxy;
  let backend;

  afterEach(async () => {
    vi.restoreAllMocks();
    await proxy?.stop();
    proxy = null;
    if (backend) await stopBackend(backend);
    backend = null;
  });

  describe('a Host header naming the proxy itself (unmapped passthrough)', () => {
    it.each(['127.0.0.1', 'localhost'])('answers 508 after one hop instead of relaying to itself forever (%s)', async (address) => {
      proxy = new HttpProxy(null);
      const relaySpy = vi.spyOn(proxy, '_relayDirect');
      await proxy.start([], { httpsEnabled: false });

      const { statusCode, body } = await makeRequest(proxy.getPort(), { host: `${address}:${proxy.getPort()}` });

      expect(statusCode).toBe(508);
      expect(body).toBe('Saeng: request loop detected');
      expect(relaySpy).toHaveBeenCalledTimes(1);
    });

    it('logs the refused hop as a 508 with a loop error, not an endless stream of entries', async () => {
      const add = vi.fn();
      proxy = new HttpProxy(null, { add });
      await proxy.start([], { httpsEnabled: false });

      await makeRequest(proxy.getPort(), { host: `127.0.0.1:${proxy.getPort()}` });
      await vi.waitFor(() => expect(add).toHaveBeenCalledTimes(2));
      await new Promise((r) => setTimeout(r, 100));

      expect(add).toHaveBeenCalledTimes(2);
      expect(add.mock.calls.map(([entry]) => entry.status)).toEqual([508, 508]);
      expect(add.mock.calls[0][0].error).toBe('request loop detected');
    });

    it('refuses a looping request that carries a body', async () => {
      proxy = new HttpProxy(null);
      const relaySpy = vi.spyOn(proxy, '_relayDirect');
      await proxy.start([], { httpsEnabled: false });

      const { statusCode } = await makeRequest(proxy.getPort(), {
        method: 'POST',
        host: `127.0.0.1:${proxy.getPort()}`,
        body: 'x'.repeat(256 * 1024),
      });

      expect(statusCode).toBe(508);
      expect(relaySpy).toHaveBeenCalledTimes(1);
    });
  });

  it('answers 508 for a mapping whose backend is the proxy itself', async () => {
    proxy = new HttpProxy(null);
    const dispatchSpy = vi.spyOn(proxy, '_dispatch');
    await proxy.start([], { httpsEnabled: false });
    proxy.updateMappings([{ domain: 'myapp.local', host: '127.0.0.1', port: proxy.getPort(), enabled: true }]);

    const { statusCode, body } = await makeRequest(proxy.getPort(), { host: 'myapp.local' });

    expect(statusCode).toBe(508);
    expect(body).toBe('Saeng: request loop detected');
    expect(dispatchSpy).toHaveBeenCalledTimes(1);
  });

  it('refuses a decrypted HTTPS request that has already passed through this proxy', () => {
    proxy = new HttpProxy(null);
    proxy.updateMappings([{ domain: 'myapp.local', port: 3000, enabled: true }]);
    const dispatchSpy = vi.spyOn(proxy, '_dispatch');
    const req = { headers: { host: 'myapp.local', via: proxy.viaToken }, url: '/' };
    const res = { writeHead: vi.fn(), end: vi.fn() };

    proxy._handleDecryptedRequest(req, res);

    expect(res.writeHead).toHaveBeenCalledWith(508, expect.any(Object));
    expect(res.end).toHaveBeenCalledWith('Saeng: request loop detected');
    expect(dispatchSpy).not.toHaveBeenCalled();
  });

  describe('WebSocket upgrades', () => {
    it('answers 508 after one hop for an upgrade whose Host names the proxy itself', async () => {
      proxy = new HttpProxy(null);
      const relaySpy = vi.spyOn(proxy, '_relayWebSocketUpgrade');
      await proxy.start([], { httpsEnabled: false });

      const response = await rawUpgrade(proxy.getPort(), `127.0.0.1:${proxy.getPort()}`);

      expect(response.startsWith('HTTP/1.1 508 Loop Detected')).toBe(true);
      expect(response).toContain('Saeng: request loop detected');
      expect(relaySpy).toHaveBeenCalledTimes(1);
    });

    it('answers 508 for an upgrade to a mapping whose backend is the proxy itself', async () => {
      proxy = new HttpProxy(null);
      await proxy.start([], { httpsEnabled: false });
      proxy.updateMappings([{ domain: 'ws.local', host: '127.0.0.1', port: proxy.getPort(), enabled: true }]);

      const response = await rawUpgrade(proxy.getPort(), 'ws.local');

      expect(response.startsWith('HTTP/1.1 508 Loop Detected')).toBe(true);
    });

    it('never opens a backend connection for an upgrade already carrying this proxy\'s Via entry', () => {
      proxy = new HttpProxy(null);
      const clientSocket = makeMockSocket();
      vi.spyOn(net, 'connect');

      proxy._handleWebSocketUpgrade(
        { headers: { host: 'unknown.local', via: `1.1 upstream, ${proxy.viaToken}` }, method: 'GET', url: '/', httpVersion: '1.1' },
        clientSocket,
        Buffer.alloc(0)
      );

      expect(net.connect).not.toHaveBeenCalled();
      expect(clientSocket.end).toHaveBeenCalledWith(expect.stringMatching(/^HTTP\/1\.1 508 Loop Detected/));
    });

    it.each([
      ['unmapped (passthrough)', []],
      ['mapped', [{ domain: 'ws.local', port: 9000, host: '127.0.0.1', enabled: true, requestHeaders: [] }]],
    ])('adds this proxy\'s Via entry when replaying a %s upgrade', async (_label, mappings) => {
      proxy = new HttpProxy(null);
      proxy.updateMappings(mappings);
      const clientSocket = makeMockSocket();
      const serverSocket = makeMockSocket();
      vi.spyOn(net, 'connect').mockImplementation((port, host, cb) => {
        process.nextTick(cb);
        return serverSocket;
      });

      proxy._handleWebSocketUpgrade(
        { headers: { host: 'ws.local', via: '1.1 upstream' }, method: 'GET', url: '/', httpVersion: '1.1' },
        clientSocket,
        Buffer.alloc(0)
      );
      await new Promise((r) => process.nextTick(r));

      expect(writtenText(serverSocket)).toContain(`via: 1.1 upstream, ${proxy.viaToken}\r\n`);
    });
  });

  describe('Via header on forwarded requests', () => {
    it('adds this proxy\'s entry for a mapped request, keeping upstream entries', async () => {
      backend = await startEchoBackend();
      proxy = new HttpProxy(null);
      await proxy.start(
        [{ domain: 'myapp.local', host: '127.0.0.1', port: backend.address().port, enabled: true }],
        { httpsEnabled: false }
      );

      const req = http.request({
        hostname: '127.0.0.1', port: proxy.getPort(), path: '/', headers: { Host: 'myapp.local', Via: '1.1 upstream' },
      });
      const received = await new Promise((resolve, reject) => {
        req.on('response', (res) => {
          let body = '';
          res.on('data', (c) => (body += c));
          res.on('end', () => resolve(JSON.parse(body)));
        });
        req.on('error', reject);
        req.end();
      });

      expect(received.via).toBe(`1.1 upstream, ${proxy.viaToken}`);
    });

    it('adds this proxy\'s entry for a relayed (unmapped) request', async () => {
      backend = await startEchoBackend();
      proxy = new HttpProxy(null);
      await proxy.start([], { httpsEnabled: false });

      const { body } = await makeRequest(proxy.getPort(), { host: `127.0.0.1:${backend.address().port}` });

      expect(JSON.parse(body).via).toBe(proxy.viaToken);
    });

    it('keeps its entry even when a mapping overrides the Via header', async () => {
      backend = await startEchoBackend();
      proxy = new HttpProxy(null);
      await proxy.start(
        [{
          domain: 'myapp.local',
          host: '127.0.0.1',
          port: backend.address().port,
          enabled: true,
          requestHeaders: [{ name: 'Via', value: '1.0 custom' }],
        }],
        { httpsEnabled: false }
      );

      const { body } = await makeRequest(proxy.getPort(), { host: 'myapp.local' });

      expect(JSON.parse(body).via).toBe(`1.0 custom, ${proxy.viaToken}`);
    });
  });

  describe('requests that are not loops', () => {
    it('still forwards a request that went through a different Saeng instance', async () => {
      backend = await startBackend('ok');
      proxy = new HttpProxy(null);
      const other = new HttpProxy(null);
      expect(other.viaToken).not.toBe(proxy.viaToken);
      await proxy.start(
        [{ domain: 'myapp.local', host: '127.0.0.1', port: backend.address().port, enabled: true }],
        { httpsEnabled: false }
      );

      const req = http.request({
        hostname: '127.0.0.1', port: proxy.getPort(), path: '/', headers: { Host: 'myapp.local', Via: other.viaToken },
      });
      const statusCode = await new Promise((resolve, reject) => {
        req.on('response', (res) => { res.resume(); resolve(res.statusCode); });
        req.on('error', reject);
        req.end();
      });

      expect(statusCode).toBe(200);
    });

    it.each([
      (token) => `${token}0`,
      (token) => `x${token}`,
      (token) => token.replace('1.1 ', '1.0 '),
    ])('does not treat a near-miss Via value as a loop (%#)', (makeVia) => {
      proxy = new HttpProxy(null);
      expect(proxy._isLoop({ headers: { via: makeVia(proxy.viaToken) } })).toBe(false);
    });

    it('recognizes its own entry anywhere in a multi-proxy Via chain', () => {
      proxy = new HttpProxy(null);
      expect(proxy._isLoop({ headers: { via: `1.1 a, ${proxy.viaToken}, 1.1 b` } })).toBe(true);
      expect(proxy._isLoop({ headers: { via: `1.1 a,${proxy.viaToken}` } })).toBe(true);
      expect(proxy._isLoop({ headers: {} })).toBe(false);
    });
  });
});

// Opens a CONNECT tunnel through the proxy, starts TLS with the given SNI
// name, and resolves with the CN of the certificate the proxy served.
function servedCertCN(proxyPort, connectTarget, servername) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('TLS handshake timed out')), 15_000);
    const connectReq = http.request({ hostname: '127.0.0.1', port: proxyPort, method: 'CONNECT', path: connectTarget });
    connectReq.on('connect', (res, socket) => {
      const tlsSocket = tls.connect({ socket, servername, rejectUnauthorized: false }, () => {
        clearTimeout(timer);
        const cn = tlsSocket.getPeerCertificate().subject.CN;
        tlsSocket.destroy();
        resolve(cn);
      });
      tlsSocket.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });
    connectReq.on('error', reject);
    connectReq.end();
  });
}

describe('HttpProxy HTTPS MITM — which names get a certificate', () => {
  // certDir sits in its own parent so files written outside it are detectable.
  let parentDir;
  let certDir;
  let certManager;
  let proxy;
  let proxyPort;
  let getCertSpy;

  beforeAll(async () => {
    parentDir = fs.mkdtempSync(path.join(os.tmpdir(), 'saeng-proxy-sni-'));
    certDir = path.join(parentDir, 'certs');
    CertManager.instance = null;
    certManager = CertManager.getInstance(certDir);
    proxy = new HttpProxy(certManager);
    // Nothing listens on these backends; only the TLS handshake is exercised.
    proxyPort = await proxy.start(
      [
        { domain: 'secure.local', port: 1, enabled: true },
        { domain: '*.wild.local', port: 1, enabled: true },
        { domain: 'disabled.local', port: 1, enabled: false },
      ],
      { httpsEnabled: true }
    );
  }, 30_000);

  beforeEach(() => {
    getCertSpy = vi.spyOn(certManager, 'getCert');
  });

  afterEach(() => {
    getCertSpy.mockRestore();
  });

  afterAll(async () => {
    await proxy?.stop();
    CertManager.instance = null;
    fs.rmSync(parentDir, { recursive: true, force: true });
  });

  function certFiles() {
    return fs.readdirSync(certDir).filter((f) => f.endsWith('.crt') || f.endsWith('.key')).sort();
  }

  it.each([
    ['secure.local', 'secure.local'],
    ['Secure.LOCAL', 'secure.local'],
    ['api.wild.local', 'api.wild.local'],
  ])('issues a certificate for the mapped name %j', async (servername, expectedCN) => {
    expect(await servedCertCN(proxyPort, 'secure.local:443', servername)).toBe(expectedCN);
    expect(certFiles()).toContain(`${expectedCN}.crt`);
  }, 30_000);

  it.each(['bank.example', 'mail.google.com', 'disabled.local', 'wild.local', 'x.secure.local'])(
    'serves only the default certificate for the unmapped name %j and generates nothing',
    async (servername) => {
      const before = certFiles();
      expect(await servedCertCN(proxyPort, 'secure.local:443', servername)).toBe('saeng.internal');
      expect(getCertSpy).not.toHaveBeenCalled();
      expect(certFiles()).toEqual(before);
    },
    30_000,
  );

  it.each(['../pwned', '../../../../../../../../tmp/saeng-sni-pwned', '..\\pwned', 'a/b'])(
    'never writes outside certDir for the SNI name %j',
    async (servername) => {
      const parentBefore = fs.readdirSync(parentDir).sort();
      expect(await servedCertCN(proxyPort, 'secure.local:443', servername)).toBe('saeng.internal');
      expect(getCertSpy).not.toHaveBeenCalled();
      expect(fs.readdirSync(parentDir).sort()).toEqual(parentBefore);
      expect(fs.existsSync('/tmp/saeng-sni-pwned.crt')).toBe(false);
      expect(certFiles().some((f) => f.includes('pwned'))).toBe(false);
    },
    30_000,
  );

  it('does not run key generation for a flood of made-up names', async () => {
    for (let i = 0; i < 20; i++) {
      expect(await servedCertCN(proxyPort, 'secure.local:443', `made-up-${i}.example`)).toBe('saeng.internal');
    }
    expect(getCertSpy).not.toHaveBeenCalled();
  }, 60_000);
});

// Writes raw bytes to the proxy and resolves with everything it sends back
// before closing (or after `ms`, whichever comes first).
function rawExchange(port, text, ms = 2000) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1', () => socket.write(text));
    let data = '';
    const timer = setTimeout(() => { socket.destroy(); resolve(data); }, ms);
    socket.on('data', (chunk) => { data += chunk; });
    socket.on('close', () => { clearTimeout(timer); resolve(data); });
    socket.on('error', (err) => { clearTimeout(timer); if (data) resolve(data); else reject(err); });
  });
}

const statusLine = (response) => response.split('\r\n')[0];

describe('HttpProxy — malformed hosts and ports', () => {
  let proxy;

  afterEach(async () => {
    vi.restoreAllMocks();
    await proxy?.stop();
    proxy = null;
  });

  async function startProxy(mappings = []) {
    proxy = new HttpProxy(null);
    await proxy.start(mappings, { httpsEnabled: false });
    return proxy.getPort();
  }

  it.each([
    'example.com:70000',
    'example.com:65536',
    'example.com:0',
    'example.com:abc',
    'example.com:80:81',
    ':443',
    '[::1',
    '[example.com]:443',
  ])('answers 400 to CONNECT %j instead of crashing', async (target) => {
    const port = await startProxy();
    const tunnelSpy = vi.spyOn(proxy, '_tunnelRaw');

    const response = await rawExchange(port, `CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`);

    expect(statusLine(response)).toBe('HTTP/1.1 400 Bad Request');
    expect(response).toContain('Saeng: invalid host or port');
    expect(tunnelSpy).not.toHaveBeenCalled();
  });

  it.each(['example.com:70000', 'example.com:abc', ':80', '[::1', ''])(
    'answers 400 to a plain request with Host %j instead of relaying it',
    async (host) => {
      const port = await startProxy();
      const relaySpy = vi.spyOn(proxy, '_relayDirect');

      const response = await rawExchange(port, `GET / HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`);

      expect(statusLine(response)).toBe('HTTP/1.1 400 Bad Request');
      expect(relaySpy).not.toHaveBeenCalled();
    },
  );

  it.each(['example.com:70000', 'example.com:abc', ':80'])(
    'answers 400 to a WebSocket upgrade with Host %j',
    async (host) => {
      const port = await startProxy();
      const relaySpy = vi.spyOn(proxy, '_relayWebSocketUpgrade');

      const response = await rawExchange(
        port,
        `GET /chat HTTP/1.1\r\nHost: ${host}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n`,
      );

      expect(statusLine(response)).toBe('HTTP/1.1 400 Bad Request');
      expect(relaySpy).not.toHaveBeenCalled();
    },
  );

  it('logs a malformed Host as a 400 with an error', async () => {
    const add = vi.fn();
    proxy = new HttpProxy(null, { add });
    await proxy.start([], { httpsEnabled: false });

    await rawExchange(proxy.getPort(), 'GET / HTTP/1.1\r\nHost: example.com:70000\r\nConnection: close\r\n\r\n');

    await vi.waitFor(() => expect(add).toHaveBeenCalledTimes(1));
    expect(add.mock.calls[0][0]).toMatchObject({ status: 400, error: 'invalid host or port' });
  });
});

describe('HttpProxy — IPv6 targets', () => {
  let proxy;
  let backend;

  afterEach(async () => {
    await proxy?.stop();
    proxy = null;
    await new Promise((r) => (backend ? backend.close(r) : r()));
    backend = null;
  });

  it('relays a plain request whose Host is a bracketed IPv6 address', async () => {
    backend = http.createServer((req, res) => res.end(`v6:${req.url}`));
    await new Promise((r) => backend.listen(0, '::1', r));
    proxy = new HttpProxy(null);
    await proxy.start([], { httpsEnabled: false });

    const { statusCode, body } = await makeRequest(proxy.getPort(), {
      host: `[::1]:${backend.address().port}`,
      path: '/hello',
    });

    expect(statusCode).toBe(200);
    expect(body).toBe('v6:/hello');
  });

  it('tunnels CONNECT [::1]:port to an IPv6 backend', async () => {
    backend = net.createServer((socket) => socket.on('data', (d) => socket.end(`echo:${d}`)));
    await new Promise((r) => backend.listen(0, '::1', r));
    proxy = new HttpProxy(null);
    await proxy.start([], { httpsEnabled: false });
    const target = `[::1]:${backend.address().port}`;

    const response = await rawExchange(proxy.getPort(), `CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\nping`);

    expect(statusLine(response)).toBe('HTTP/1.1 200 Connection Established');
    expect(response).toContain('echo:ping');
  });

  it('relays a WebSocket upgrade whose Host is a bracketed IPv6 address', async () => {
    let received = '';
    backend = net.createServer((socket) => socket.on('data', (d) => {
      received += d;
      socket.end('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n');
    }));
    await new Promise((r) => backend.listen(0, '::1', r));
    proxy = new HttpProxy(null);
    await proxy.start([], { httpsEnabled: false });

    const response = await rawExchange(
      proxy.getPort(),
      `GET /chat HTTP/1.1\r\nHost: [::1]:${backend.address().port}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n`,
    );

    expect(statusLine(response)).toBe('HTTP/1.1 101 Switching Protocols');
    expect(received).toContain('GET /chat HTTP/1.1');
  });
});

describe('HttpProxy — unexpected errors fail one request, not the app', () => {
  let proxy;

  afterEach(async () => {
    vi.restoreAllMocks();
    await proxy?.stop();
    proxy = null;
  });

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('answers 500 when handling a plain request throws', async () => {
    proxy = new HttpProxy(null);
    await proxy.start([], { httpsEnabled: false });
    vi.spyOn(proxy, '_relayDirect').mockImplementation(() => { throw new Error('boom'); });

    const response = await rawExchange(proxy.getPort(), 'GET / HTTP/1.1\r\nHost: example.com\r\nConnection: close\r\n\r\n');

    expect(statusLine(response)).toBe('HTTP/1.1 500 Internal Server Error');
    expect(console.error).toHaveBeenCalledWith('Saeng: request failed:', expect.any(Error));
  });

  it.each([
    ['CONNECT', '_tunnelRaw', 'CONNECT example.com:443 HTTP/1.1\r\nHost: example.com:443\r\n\r\n'],
    ['upgrade', '_relayWebSocketUpgrade', 'GET / HTTP/1.1\r\nHost: example.com\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n'],
  ])('closes the connection when handling a %s throws', async (label, method, text) => {
    proxy = new HttpProxy(null);
    await proxy.start([], { httpsEnabled: false });
    vi.spyOn(proxy, method).mockImplementation(() => { throw new Error('boom'); });

    const response = await rawExchange(proxy.getPort(), text);

    expect(response).toBe('');
    expect(console.error).toHaveBeenCalledWith(`Saeng: ${label} failed:`, expect.any(Error));
  });

  // A hand-edited config.json can hold a port the UI would never allow.
  it('survives a mapping whose stored port is out of range (CONNECT)', async () => {
    proxy = new HttpProxy(null);
    await proxy.start([{ domain: 'broken.local', port: 70000, enabled: true }], { httpsEnabled: false });

    await rawExchange(proxy.getPort(), 'CONNECT broken.local:443 HTTP/1.1\r\nHost: broken.local:443\r\n\r\n');
    const { statusCode } = await makeRequest(proxy.getPort(), { host: 'broken.local' });

    expect(statusCode).toBe(500);
    expect(proxy.httpServer.listening).toBe(true);
  });
});
