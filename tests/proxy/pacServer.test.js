import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { PacServer, pacHostCondition } from '../../src/proxy/pacServer.js';

describe('PacServer._generatePAC()', () => {
  let server;

  beforeEach(() => {
    server = new PacServer(0);
    server.proxyPort = 9999;
  });

  it('returns DIRECT when there are no mappings', () => {
    const pac = server._generatePAC();
    expect(pac).toContain('return "DIRECT"');
    expect(pac).not.toContain('PROXY');
  });

  it('returns DIRECT when all mappings are disabled', () => {
    server.mappings = [
      { domain: 'myapp.local', enabled: false },
      { domain: 'api.local', enabled: false },
    ];
    const pac = server._generatePAC();
    expect(pac).toContain('return "DIRECT"');
    expect(pac).not.toContain('PROXY');
  });

  it('includes PROXY directive for a single enabled domain', () => {
    server.mappings = [{ domain: 'myapp.local', enabled: true }];
    const pac = server._generatePAC();
    expect(pac).toContain('host === "myapp.local"');
    expect(pac).toContain('PROXY 127.0.0.1:9999');
  });

  it('includes all enabled domains and skips disabled ones', () => {
    server.mappings = [
      { domain: 'myapp.local', enabled: true },
      { domain: 'skipped.local', enabled: false },
      { domain: 'api.local', enabled: true },
    ];
    const pac = server._generatePAC();
    expect(pac).toContain('host === "myapp.local"');
    expect(pac).toContain('host === "api.local"');
    expect(pac).not.toContain('skipped.local');
  });

  it('uses exact hostname equality for non-wildcard domains', () => {
    server.mappings = [{ domain: 'myapp.local', enabled: true }];
    const pac = server._generatePAC();
    expect(pac).toMatch(/host === "myapp\.local"/);
    expect(pac).not.toContain('shExpMatch');
    expect(pac).not.toContain('*');
  });

  it('uses shExpMatch for wildcard subdomain domains', () => {
    server.mappings = [{ domain: '*.myapp.local', enabled: true }];
    const pac = server._generatePAC();
    expect(pac).toContain('shExpMatch(host, "*.myapp.local")');
    expect(pac).not.toContain('host === "*.myapp.local"');
  });

  it('mixes exact and wildcard conditions for a combination of mappings', () => {
    server.mappings = [
      { domain: 'myapp.local', enabled: true },
      { domain: '*.api.local', enabled: true },
    ];
    const pac = server._generatePAC();
    expect(pac).toContain('host === "myapp.local"');
    expect(pac).toContain('shExpMatch(host, "*.api.local")');
  });

  it('reflects the current proxyPort in the PAC output', () => {
    server.proxyPort = 54321;
    server.mappings = [{ domain: 'myapp.local', enabled: true }];
    const pac = server._generatePAC();
    expect(pac).toContain('PROXY 127.0.0.1:54321');
  });
});

describe('PacServer HTTP server', () => {
  let server;

  afterEach(async () => {
    await server?.stop();
  });

  it('serves the PAC file at /proxy.pac', async () => {
    server = new PacServer(0);
    server.mappings = [{ domain: 'myapp.local', enabled: true }];
    await server.start(9999);

    const { port } = server.server.address();
    const body = await fetch(`http://127.0.0.1:${port}/proxy.pac`).then((r) => r.text());

    expect(body).toContain('FindProxyForURL');
    expect(body).toContain('myapp.local');
  });

  it('returns 404 for unknown paths', async () => {
    server = new PacServer(0);
    await server.start(9999);

    const { port } = server.server.address();
    const res = await fetch(`http://127.0.0.1:${port}/other`);

    expect(res.status).toBe(404);
  });

  it('sets the correct Content-Type for /proxy.pac', async () => {
    server = new PacServer(0);
    await server.start(9999);

    const { port } = server.server.address();
    const res = await fetch(`http://127.0.0.1:${port}/proxy.pac`);

    expect(res.headers.get('content-type')).toBe('application/x-ns-proxy-autoconfig');
  });

  it('stop() closes the server and clears the reference', async () => {
    server = new PacServer(0);
    await server.start(9999);
    expect(server.server).not.toBeNull();

    await server.stop();
    expect(server.server).toBeNull();
  });

  it('stop() resolves cleanly when the server was never started', async () => {
    server = new PacServer(0);
    await expect(server.stop()).resolves.toBeUndefined();
  });

  it('updateMappings() is reflected in subsequent PAC responses', async () => {
    server = new PacServer(0);
    await server.start(9999);
    const { port } = server.server.address();

    server.updateMappings([{ domain: 'newapp.local', enabled: true }]);
    const body = await fetch(`http://127.0.0.1:${port}/proxy.pac`).then((r) => r.text());

    expect(body).toContain('newapp.local');
  });
});

// Evaluates a generated PAC script the way a browser would, with a minimal
// shExpMatch (only the "*." prefix form Saeng generates).
function loadPac(pac) {
  const shExpMatch = (host, pattern) => (pattern.startsWith('*.')
    ? host.endsWith(pattern.slice(1))
    : host === pattern);
  return new Function('shExpMatch', `${pac}; return FindProxyForURL;`)(shExpMatch);
}

describe('PacServer._generatePAC() — invalid stored domains', () => {
  const PAC_INJECTION = 'x.local" || true) return "PROXY attacker.example:8080"; if ("';
  let server;

  beforeEach(() => {
    server = new PacServer(0);
    server.proxyPort = 9999;
  });

  it('leaves out an injected domain so other sites still go DIRECT', () => {
    server.updateMappings([
      { domain: PAC_INJECTION, enabled: true },
      { domain: 'myapp.local', enabled: true },
    ]);
    const pac = server._generatePAC();
    expect(pac).not.toContain('attacker.example');

    const findProxy = loadPac(pac);
    expect(findProxy('https://bank.example/', 'bank.example')).toBe('DIRECT');
    expect(findProxy('https://mail.google.com/', 'mail.google.com')).toBe('DIRECT');
    expect(findProxy('http://myapp.local/', 'myapp.local')).toBe('PROXY 127.0.0.1:9999; DIRECT');
  });

  it('returns DIRECT for everything when the only mapping is an injected domain', () => {
    server.updateMappings([{ domain: PAC_INJECTION, enabled: true }]);
    const findProxy = loadPac(server._generatePAC());
    expect(findProxy('https://bank.example/', 'bank.example')).toBe('DIRECT');
  });

  it.each(['mybank.com', '*.example.com', 'x" || true || "y.local', '', undefined, 42])(
    'never routes the stored domain %j through the proxy',
    (domain) => {
      server.updateMappings([{ domain, enabled: true }]);
      const pac = server._generatePAC();
      const findProxy = loadPac(pac);
      expect(findProxy('https://mybank.com/', 'mybank.com')).toBe('DIRECT');
      expect(findProxy('https://www.example.com/', 'www.example.com')).toBe('DIRECT');
      expect(findProxy('https://bank.example/', 'bank.example')).toBe('DIRECT');
    },
  );

  it('writes domains as escaped string literals', () => {
    server.updateMappings([
      { domain: 'myapp.local', enabled: true },
      { domain: '*.api.local', enabled: true },
    ]);
    const pac = server._generatePAC();
    expect(pac).toContain('host === "myapp.local"');
    expect(pac).toContain('shExpMatch(host, "*.api.local")');

    const findProxy = loadPac(pac);
    expect(findProxy('http://myapp.local/', 'myapp.local')).toBe('PROXY 127.0.0.1:9999; DIRECT');
    expect(findProxy('http://v1.api.local/', 'v1.api.local')).toBe('PROXY 127.0.0.1:9999; DIRECT');
    expect(findProxy('http://other.local/', 'other.local')).toBe('DIRECT');
  });
});

// Second line of defence: even if a bad domain got past validation, it must
// stay a string literal inside the PAC script.
describe('pacHostCondition()', () => {
  function evaluate(condition, host) {
    const shExpMatch = (h, pattern) => h.endsWith(pattern.slice(1));
    return new Function('host', 'shExpMatch', `return (${condition});`)(host, shExpMatch);
  }

  it.each([
    'x.local" || true) return "PROXY attacker.example:8080"; if ("',
    'x" || true || "y.local',
    "x' || true || 'y.local",
    'x\\" || true || "y.local',
    'x\u2028" || true || "y.local',
    '*." || true || "',
  ])('keeps %j a plain string so it only matches itself', (domain) => {
    const condition = pacHostCondition(domain);
    expect(evaluate(condition, 'bank.example')).toBe(false);
    if (!domain.startsWith('*.')) expect(evaluate(condition, domain)).toBe(true);
  });

  it('builds an exact match for a plain domain and shExpMatch for a wildcard', () => {
    expect(pacHostCondition('myapp.local')).toBe('host === "myapp.local"');
    expect(pacHostCondition('*.myapp.local')).toBe('shExpMatch(host, "*.myapp.local")');
  });
});
