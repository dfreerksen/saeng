import { describe, it, expect } from 'vitest';
import { applyHeaderOverrides, parseHostPort, rewritePath, toPathWithQuery } from '../../src/proxy/requestUtils.js';

describe('applyHeaderOverrides()', () => {
  it('sets a new header when it does not already exist', () => {
    const headers = {};
    const result = applyHeaderOverrides(headers, [{ name: 'X-Custom', value: 'yes' }]);
    expect(result['x-custom']).toBe('yes');
  });

  it('lowercases the header name', () => {
    const headers = {};
    applyHeaderOverrides(headers, [{ name: 'Content-Type', value: 'text/plain' }]);
    expect(headers['content-type']).toBe('text/plain');
    expect(headers['Content-Type']).toBeUndefined();
  });

  it('replaces an existing header rather than duplicating it', () => {
    const headers = { 'content-type': 'application/json' };
    applyHeaderOverrides(headers, [{ name: 'Content-Type', value: 'text/plain' }]);
    expect(headers['content-type']).toBe('text/plain');
    expect(Object.keys(headers)).toHaveLength(1);
  });

  it('applies multiple overrides in array order', () => {
    const headers = {};
    applyHeaderOverrides(headers, [
      { name: 'X-One', value: '1' },
      { name: 'X-Two', value: '2' },
    ]);
    expect(headers['x-one']).toBe('1');
    expect(headers['x-two']).toBe('2');
  });

  it('skips entries with an empty/falsy name', () => {
    const headers = {};
    applyHeaderOverrides(headers, [{ name: '', value: 'ignored' }]);
    expect(headers).toEqual({});
  });

  it('returns the same headers object it was given', () => {
    const headers = {};
    const result = applyHeaderOverrides(headers, []);
    expect(result).toBe(headers);
  });

  it('is a no-op when overrides is not an array', () => {
    const headers = { existing: 'value' };
    expect(applyHeaderOverrides(headers, undefined)).toEqual({ existing: 'value' });
    expect(applyHeaderOverrides(headers, null)).toEqual({ existing: 'value' });
  });

  it('leaves headers untouched for an empty overrides array', () => {
    const headers = { existing: 'value' };
    applyHeaderOverrides(headers, []);
    expect(headers).toEqual({ existing: 'value' });
  });
});

describe('rewritePath()', () => {
  it('returns the path unchanged when pathRewriteFrom is unset', () => {
    expect(rewritePath({ pathRewriteFrom: '', pathRewriteTo: '/v2' }, '/api/users')).toBe('/api/users');
  });

  it('rewrites an exact match of pathRewriteFrom', () => {
    const mapping = { pathRewriteFrom: '/api', pathRewriteTo: '/v2' };
    expect(rewritePath(mapping, '/api')).toBe('/v2');
  });

  it('rewrites a matched prefix followed by a slash', () => {
    const mapping = { pathRewriteFrom: '/api', pathRewriteTo: '/v2' };
    expect(rewritePath(mapping, '/api/users')).toBe('/v2/users');
  });

  it('does not match a prefix that merely starts with the same characters', () => {
    const mapping = { pathRewriteFrom: '/api', pathRewriteTo: '/v2' };
    expect(rewritePath(mapping, '/apiextra')).toBe('/apiextra');
  });

  it('preserves the query string on a rewritten path', () => {
    const mapping = { pathRewriteFrom: '/api', pathRewriteTo: '/v2' };
    expect(rewritePath(mapping, '/api/users?page=2')).toBe('/v2/users?page=2');
  });

  it('preserves the query string on a non-matching path', () => {
    const mapping = { pathRewriteFrom: '/api', pathRewriteTo: '/v2' };
    expect(rewritePath(mapping, '/other?page=2')).toBe('/other?page=2');
  });

  it('falls back to "/" when the rewritten path would be empty', () => {
    const mapping = { pathRewriteFrom: '/api', pathRewriteTo: '' };
    expect(rewritePath(mapping, '/api')).toBe('/');
  });

  it('treats a missing pathRewriteTo as an empty prefix', () => {
    const mapping = { pathRewriteFrom: '/api' };
    expect(rewritePath(mapping, '/api/users')).toBe('/users');
  });

  it('defaults a nullish pathWithQuery to "/" before matching', () => {
    const mapping = { pathRewriteFrom: '/', pathRewriteTo: '/v2' };
    expect(rewritePath(mapping, null)).toBe('/v2');
  });
});

describe('toPathWithQuery()', () => {
  it('extracts path and query from an absolute-form http URL', () => {
    expect(toPathWithQuery('http://myapp.local/api/users?page=2')).toBe('/api/users?page=2');
  });

  it('extracts the path from an absolute-form https URL', () => {
    expect(toPathWithQuery('https://myapp.local:8443/deep/path')).toBe('/deep/path');
  });

  it('returns "/" for an absolute-form URL with no path', () => {
    expect(toPathWithQuery('http://myapp.local')).toBe('/');
  });

  it('returns origin-form paths unchanged', () => {
    expect(toPathWithQuery('/api/users?page=2')).toBe('/api/users?page=2');
  });

  it('returns falsy input unchanged', () => {
    expect(toPathWithQuery('')).toBe('');
    expect(toPathWithQuery(undefined)).toBe(undefined);
  });

  it('returns an unparsable absolute-form URL unchanged', () => {
    expect(toPathWithQuery('http://')).toBe('http://');
  });
});

describe('parseHostPort()', () => {
  it.each([
    ['example.com', 80, { hostname: 'example.com', port: 80 }],
    ['example.com:8080', 80, { hostname: 'example.com', port: 8080 }],
    ['Example.COM:443', 80, { hostname: 'example.com', port: 443 }],
    ['myapp.local', 443, { hostname: 'myapp.local', port: 443 }],
    ['example.com:', 80, { hostname: 'example.com', port: 80 }],
    ['[::1]:', 80, { hostname: '::1', port: 80 }],
    ['127.0.0.1:3000', 80, { hostname: '127.0.0.1', port: 3000 }],
    ['[::1]', 80, { hostname: '::1', port: 80 }],
    ['[::1]:443', 80, { hostname: '::1', port: 443 }],
    ['[2001:DB8::1]:8443', 80, { hostname: '2001:db8::1', port: 8443 }],
    ['[::ffff:127.0.0.1]:80', 443, { hostname: '::ffff:127.0.0.1', port: 80 }],
    ['::1', 443, { hostname: '::1', port: 443 }],
    ['2001:db8::1', 443, { hostname: '2001:db8::1', port: 443 }],
    ['example.com:1', 80, { hostname: 'example.com', port: 1 }],
    ['example.com:65535', 80, { hostname: 'example.com', port: 65535 }],
    ['  example.com:81  ', 80, { hostname: 'example.com', port: 81 }],
  ])('parses %j', (authority, defaultPort, expected) => {
    expect(parseHostPort(authority, defaultPort)).toEqual(expected);
  });

  it.each([
    ['', 'empty'],
    [':443', 'no host'],
    ['[]:443', 'empty brackets'],
    ['example.com:0', 'port 0'],
    ['example.com:65536', 'port above 65535'],
    ['example.com:70000', 'port above 65535'],
    ['example.com:99999999999', 'huge port'],
    ['example.com:-1', 'negative port'],
    ['example.com:abc', 'non-numeric port'],
    ['example.com:80abc', 'trailing junk in port'],
    ['example.com:4.43', 'fractional port'],
    ['example.com:0x50', 'hex port'],
    ['example.com: 80', 'space in port'],
    ['example.com:80:81', 'two ports'],
    ['[::1', 'unclosed bracket'],
    ['[::1]x', 'junk after bracket'],
    ['[example.com]:80', 'brackets around a hostname'],
    ['[127.0.0.1]:80', 'brackets around IPv4'],
    ['a:b:c', 'several colons'],
  ])('rejects %j (%s)', (authority) => {
    expect(parseHostPort(authority, 80)).toBeNull();
  });

  it('reads an unbracketed value that is a valid IPv6 address as the address, not host:port', () => {
    // ::1:443 is the address 0:0:0:0:0:0:1:443. This ambiguity is why an IPv6
    // address must be bracketed when a port follows it.
    expect(parseHostPort('::1:443', 80)).toEqual({ hostname: '::1:443', port: 80 });
  });

  it.each([undefined, null, 42, {}, ['example.com']])('rejects the non-string %j', (authority) => {
    expect(parseHostPort(authority, 80)).toBeNull();
  });
});
