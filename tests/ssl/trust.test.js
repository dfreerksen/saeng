import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';

// Same approach as systemProxy.test.js: trust.js calls promisify(execFile) at
// load time, and promisify returns execAsyncMock via [util.promisify.custom].
const execAsyncMock = vi.hoisted(() => vi.fn().mockResolvedValue({ stdout: '', stderr: '' }));

vi.mock('child_process', async () => {
  const { promisify } = await import('util');
  const execFile = vi.fn();
  execFile[promisify.custom] = execAsyncMock;
  return { execFile };
});

import { trustCA, untrustCA, elevatedCertutilScript, CERT_PATH_ENV } from '../../src/ssl/trust.js';
import * as i18n from '../../src/i18n/i18n.js';

const ORIGINAL_PLATFORM = process.platform;

function setPlatform(value) {
  Object.defineProperty(process, 'platform', { value, configurable: true, writable: true });
}

// CA paths under user profiles that would break, or inject into, a
// PowerShell single-quoted string if pasted into the script.
const AWKWARD_PATHS = [
  "C:\\Users\\O'Brien\\AppData\\Roaming\\Saeng\\certs\\ca.crt",
  'C:\\Users\\O\u2019Brien\\AppData\\Roaming\\Saeng\\certs\\ca.crt', // ’ — PowerShell treats it as a quote
  'C:\\Users\\\u2018Ann\\AppData\\Roaming\\Saeng\\certs\\ca.crt', // ‘
  "C:\\Users\\x'; Start-Process calc; '\\AppData\\Roaming\\Saeng\\certs\\ca.crt",
  'C:\\Users\\$(Start-Process calc)\\AppData\\Roaming\\Saeng\\certs\\ca.crt',
  'C:\\Users\\a`b\\AppData\\Roaming\\Saeng\\certs\\ca.crt',
  'C:\\Users\\$env:USERNAME\\AppData\\Roaming\\Saeng\\certs\\ca.crt',
  'C:\\Users\\a;b&c|d\\AppData\\Roaming\\Saeng\\certs\\ca.crt',
  'C:\\Users\\John Smith\\AppData\\Roaming\\Saeng\\certs\\ca.crt',
  'C:\\Users\\Zoë Ünal\\AppData\\Roaming\\Saeng\\certs\\ca.crt',
  'C:\\Users\\%PATH%\\AppData\\Roaming\\Saeng\\certs\\ca.crt',
];

const OPERATIONS = [
  ['trustCA', trustCA, '-addstore -f "ROOT"'],
  ['untrustCA', untrustCA, '-delstore "ROOT"'],
];

beforeEach(() => {
  execAsyncMock.mockReset();
  execAsyncMock.mockResolvedValue({ stdout: '', stderr: '' });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  setPlatform(ORIGINAL_PLATFORM);
  vi.restoreAllMocks();
});

describe('elevatedCertutilScript()', () => {
  const script = elevatedCertutilScript('-addstore -f "ROOT"');

  it('reads the cert path from the environment instead of embedding it', () => {
    expect(script).toContain(
      `Start-Process certutil -ArgumentList ('-addstore -f "ROOT" "' + $env:${CERT_PATH_ENV} + '"') -Verb RunAs -Wait -PassThru`
    );
  });

  it('fails (exit 1, message on stderr) when certutil itself exits non-zero', () => {
    expect(script).toBe(
      `$certutil = Start-Process certutil -ArgumentList ('-addstore -f "ROOT" "' + $env:${CERT_PATH_ENV} + '"') -Verb RunAs -Wait -PassThru; `
      + 'if ($null -ne $certutil.ExitCode -and $certutil.ExitCode -ne 0) { '
      + "[Console]::Error.WriteLine(('certutil failed with exit code 0x{0:X8}' -f $certutil.ExitCode)); exit 1 }"
    );
  });

  it('treats a missing exit code as success rather than a false failure', () => {
    expect(script).toContain('$null -ne $certutil.ExitCode -and');
  });
});

describe.each(OPERATIONS)('%s() on Windows', (_name, operation, certutilArgs) => {
  beforeEach(() => setPlatform('win32'));

  it.each(AWKWARD_PATHS)('passes %j to PowerShell only through the environment', async (certPath) => {
    const result = await operation(certPath);

    expect(result.success).toBe(true);
    expect(execAsyncMock).toHaveBeenCalledTimes(1);
    const [command, args, options] = execAsyncMock.mock.calls[0];
    expect(command).toBe('powershell.exe');
    expect(args).toEqual(['-NoProfile', '-NonInteractive', '-Command', elevatedCertutilScript(certutilArgs)]);
    // The script is the same fixed text whatever the path is…
    expect(args.join('\n')).not.toContain('Users');
    expect(args.join('\n')).not.toContain('Saeng\\certs');
    // …and the exact path travels in the environment.
    expect(options.env[CERT_PATH_ENV]).toBe(certPath);
  });

  it('keeps the rest of the environment so PowerShell can start normally', async () => {
    await operation('C:\\Users\\me\\ca.crt');
    const { env } = execAsyncMock.mock.calls[0][2];
    for (const [key, value] of Object.entries(process.env)) {
      expect(env[key]).toBe(value);
    }
  });

  it.each(['', 'C:\\Users\\a"b\\ca.crt', undefined, null, 42])(
    'refuses the unusable path %j without running PowerShell',
    async (certPath) => {
      const result = await operation(certPath);
      expect(result.success).toBe(false);
      expect(execAsyncMock).not.toHaveBeenCalled();
    },
  );

  it('reports failure when PowerShell fails (e.g. the elevation prompt is declined)', async () => {
    execAsyncMock.mockRejectedValue(Object.assign(new Error('declined'), { stderr: 'The operation was canceled by the user.' }));
    const result = await operation('C:\\Users\\me\\ca.crt');
    expect(result.success).toBe(false);
  });

  it('reports failure when certutil exits non-zero after the prompt is approved', async () => {
    // What the script does in that case: stderr message, then exit 1.
    execAsyncMock.mockRejectedValue(Object.assign(new Error('Command failed: powershell.exe'), {
      code: 1,
      stderr: 'certutil failed with exit code 0x80092004\r\n',
    }));
    const result = await operation('C:\\Users\\me\\ca.crt');
    expect(result.success).toBe(false);
  });
});

describe('trustCA() on Windows — error message', () => {
  beforeEach(() => {
    setPlatform('win32');
    i18n.load('en');
  });

  it('shows certutil\'s exit code in the failure message, without a trailing line break', async () => {
    execAsyncMock.mockRejectedValue(Object.assign(new Error('Command failed: powershell.exe'), {
      code: 1,
      stderr: 'certutil failed with exit code 0x80092004\r\n',
    }));
    const result = await trustCA('C:\\Users\\me\\ca.crt');
    expect(result).toEqual({ success: false, message: 'Failed to trust CA: certutil failed with exit code 0x80092004' });
  });

  it('falls back to the error message when PowerShell wrote nothing to stderr', async () => {
    execAsyncMock.mockRejectedValue(Object.assign(new Error('spawn powershell.exe ENOENT'), { stderr: '' }));
    const result = await trustCA('C:\\Users\\me\\ca.crt');
    expect(result).toEqual({ success: false, message: 'Failed to trust CA: spawn powershell.exe ENOENT' });
  });
});

describe.each([
  ['trustCA', trustCA, ['add-trusted-cert', '-r', 'trustRoot']],
  ['untrustCA', untrustCA, ['remove-trusted-cert']],
])('%s() on macOS', (_name, operation, leadingArgs) => {
  beforeEach(() => setPlatform('darwin'));

  it('passes a path with an apostrophe as its own argument to security', async () => {
    const certPath = "/Users/o'brien/Library/Application Support/Saeng/certs/ca.crt";
    const result = await operation(certPath);
    expect(result.success).toBe(true);
    expect(execAsyncMock).toHaveBeenCalledWith('/usr/bin/security', [...leadingArgs, certPath]);
  });
});
