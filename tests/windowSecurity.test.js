import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EventEmitter } from 'events';
import {
  isSafeExternalUrl,
  isAppUrl,
  openExternalSafely,
  lockDownNavigation,
} from '../src/windowSecurity.js';

// URLs that must never reach shell.openExternal or navigate the window.
const UNSAFE_URLS = [
  'file:///etc/passwd',
  'file:///C:/Windows/System32/calc.exe',
  'FILE:///etc/passwd',
  'javascript:alert(1)',
  'JavaScript:alert(1)',
  ' javascript:alert(1)',
  '\tjavascript:alert(1)',
  'java\nscript:alert(1)',
  'data:text/html,<script>alert(1)</script>',
  'vbscript:msgbox(1)',
  'smb://attacker.example/share',
  'ms-msdt:/id PCWDiagnostic',
  'search-ms:query=calc',
  'vscode://file/etc/passwd',
  'mailto:someone@example.com',
  'about:blank',
  'chrome://settings',
  'app://saeng/index.html',
];

const MALFORMED = ['', 'not a url', '//attacker.example/path', '/relative/path', 'http//missing-colon.example'];

// A plain object whose toString() looks like a safe URL must still be refused.
const NON_STRINGS = [undefined, null, 42, {}, { toString: () => 'https://example.com' }];

describe('isSafeExternalUrl()', () => {
  it.each([
    'http://example.com',
    'https://github.com/dfreerksen/saeng',
    'HTTPS://GITHUB.COM/dfreerksen/saeng',
    'https://example.com/path?q=1#hash',
  ])('allows the web URL %j', (url) => {
    expect(isSafeExternalUrl(url)).toBe(true);
  });

  it.each(UNSAFE_URLS)('refuses the non-web URL %j', (url) => {
    expect(isSafeExternalUrl(url)).toBe(false);
  });

  it.each(MALFORMED)('refuses the unparsable URL %j', (url) => {
    expect(isSafeExternalUrl(url)).toBe(false);
  });

  it.each(NON_STRINGS)('refuses the non-string value %j', (url) => {
    expect(isSafeExternalUrl(url)).toBe(false);
  });
});

describe('isAppUrl()', () => {
  it.each([
    'app://saeng/index.html',
    'app://saeng/',
    'app://SAENG/index.html',
    'app://saeng/../../index.html',
  ])('accepts the bundled UI URL %j', (url) => {
    expect(isAppUrl(url)).toBe(true);
  });

  it.each([
    'https://example.com',
    'http://saeng/index.html',
    'file:///index.html',
    'javascript:alert(1)',
    'app://saeng.attacker.example/index.html',
    'app://attacker.example/saeng/index.html',
    'app://other/index.html',
    'app:saeng/index.html',
    '',
    undefined,
    null,
  ])('refuses %j', (url) => {
    expect(isAppUrl(url)).toBe(false);
  });
});

describe('openExternalSafely()', () => {
  let shell;
  let warnSpy;

  beforeEach(() => {
    shell = { openExternal: vi.fn().mockResolvedValue(undefined) };
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('opens an https URL', async () => {
    await expect(openExternalSafely(shell, 'https://github.com/dfreerksen/saeng')).resolves.toBe(true);
    expect(shell.openExternal).toHaveBeenCalledWith('https://github.com/dfreerksen/saeng');
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it.each([...UNSAFE_URLS, ...MALFORMED, ...NON_STRINGS])(
    'never calls shell.openExternal for %j',
    async (url) => {
      await expect(openExternalSafely(shell, url)).resolves.toBe(false);
      expect(shell.openExternal).not.toHaveBeenCalled();
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('refused to open non-web URL'));
    },
  );

  it('propagates a failure from shell.openExternal for an allowed URL', async () => {
    shell.openExternal.mockRejectedValue(new Error('no browser'));
    await expect(openExternalSafely(shell, 'https://example.com')).rejects.toThrow('no browser');
  });
});

describe('lockDownNavigation()', () => {
  let webContents;
  let shell;
  let windowOpenHandler;

  function navigate(url) {
    const event = { preventDefault: vi.fn() };
    webContents.emit('will-navigate', event, url);
    return event;
  }

  beforeEach(() => {
    webContents = new EventEmitter();
    webContents.setWindowOpenHandler = vi.fn((handler) => {
      windowOpenHandler = handler;
    });
    shell = { openExternal: vi.fn() };
    lockDownNavigation(webContents, shell);
  });

  it('registers a window-open handler', () => {
    expect(webContents.setWindowOpenHandler).toHaveBeenCalledTimes(1);
  });

  describe('new windows (window.open, target=_blank, modifier-click)', () => {
    it('denies the window but opens a web URL in the browser', () => {
      expect(windowOpenHandler({ url: 'https://example.com' })).toEqual({ action: 'deny' });
      expect(shell.openExternal).toHaveBeenCalledWith('https://example.com');
    });

    it.each([...UNSAFE_URLS, ...MALFORMED])('denies %j without opening anything', (url) => {
      expect(windowOpenHandler({ url })).toEqual({ action: 'deny' });
      expect(shell.openExternal).not.toHaveBeenCalled();
    });
  });

  describe('in-window navigation', () => {
    it('allows navigating within the bundled UI', () => {
      expect(navigate('app://saeng/index.html').preventDefault).not.toHaveBeenCalled();
    });

    it.each([
      'https://example.com',
      'http://myapp.local',
      'file:///etc/passwd',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'app://saeng.attacker.example/index.html',
      'app://other/index.html',
      'vscode://file/etc/passwd',
    ])('blocks navigating the window to %j', (url) => {
      expect(navigate(url).preventDefault).toHaveBeenCalledTimes(1);
    });

    it('never hands a blocked navigation to the browser', () => {
      navigate('file:///etc/passwd');
      navigate('https://example.com');
      expect(shell.openExternal).not.toHaveBeenCalled();
    });
  });
});
