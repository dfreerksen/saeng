import { describe, it, expect } from 'vitest';
import { isValidMappingDomain, DOMAIN_SUFFIXES, DEFAULT_SUFFIX } from '../src/domains.js';
import * as rendererUtils from '../src/renderer/js/utils.js';

describe('isValidMappingDomain()', () => {
  it.each([
    'myapp.local',
    'a.local',
    '1.local',
    'my-app.test',
    'api.myapp.local',
    'a.b.c.myapp.local',
    '*.myapp.local',
    'app.localhost',
    'app.self',
    'app.co.local',
    'app.co.test',
    `${'a'.repeat(63)}.local`,
  ])('accepts %j', (domain) => {
    expect(isValidMappingDomain(domain)).toBe(true);
  });

  describe('PAC script injection', () => {
    it.each([
      'x.local" || true) return "PROXY attacker.example:8080"; if ("',
      'x" || true || "y.local',
      'x");alert(1);(".local',
      "x'.local",
      'x\\.local',
      'x`.local',
      'x\n.local',
      'x .local',
      'x;.local',
      'x).local',
      'x local',
      'x\t.local',
    ])('refuses %j', (domain) => {
      expect(isValidMappingDomain(domain)).toBe(false);
    });
  });

  describe('public (non-development) domains', () => {
    it.each([
      'mybank.com',
      'mail.google.com',
      'github.com',
      '*.example.com',
      'localhost',
      'local',
      'evil.local.example.com',
      'app.local.',
      'app.dev',
    ])('refuses %j', (domain) => {
      expect(isValidMappingDomain(domain)).toBe(false);
    });
  });

  describe('malformed domains', () => {
    it.each([
      '',
      '.local',
      '..local',
      'a..local',
      '-app.local',
      'app-.local',
      'my_app.local',
      'app.*.local',
      '*.local',
      '*',
      '**.app.local',
      '*app.local',
      `${'a'.repeat(64)}.local`,
      `${'a.'.repeat(127)}local`, // 259 chars, over the 253 limit
    ])('refuses %j', (domain) => {
      expect(isValidMappingDomain(domain)).toBe(false);
    });
  });

  it('refuses domains that are not lowercased/trimmed (the store normalizes first)', () => {
    expect(isValidMappingDomain('MyApp.local')).toBe(false);
    expect(isValidMappingDomain(' myapp.local')).toBe(false);
    expect(isValidMappingDomain('myapp.local ')).toBe(false);
  });

  it.each([undefined, null, 42, {}, ['myapp.local'], { toString: () => 'myapp.local' }])(
    'refuses the non-string value %j',
    (domain) => {
      expect(isValidMappingDomain(domain)).toBe(false);
    },
  );

  it('accepts every suffix the UI offers', () => {
    for (const suffix of DOMAIN_SUFFIXES) {
      expect(isValidMappingDomain(`app${suffix}`)).toBe(true);
    }
  });
});

describe('suffix list shared with the renderer', () => {
  it('re-exports the same suffix list and default from src/renderer/js/utils.js', () => {
    expect(rendererUtils.DOMAIN_SUFFIXES).toBe(DOMAIN_SUFFIXES);
    expect(rendererUtils.DEFAULT_SUFFIX).toBe(DEFAULT_SUFFIX);
  });
});
