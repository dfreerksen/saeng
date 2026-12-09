import { execFile } from 'child_process';
import { promisify } from 'util';
import { t } from '../i18n/i18n.js';

const execAsync = promisify(execFile);

// Environment variable that carries the CA cert path into PowerShell on
// Windows. The script reads the path from the environment instead of having
// it pasted into its source, so nothing in the path (an apostrophe in a
// username like O'Brien, a curly quote, `$(...)`, a backtick) is ever parsed
// as PowerShell. That matters doubly here: the script launches certutil with
// admin rights.
const CERT_PATH_ENV = 'SAENG_CA_CERT_PATH';

// The PowerShell script that runs `certutil <certutilArgs> "<cert path>"`
// elevated. The script text never contains the path itself. Windows paths
// can't contain `"`, so wrapping the path in double quotes on certutil's
// command line keeps one that has spaces in it a single argument.
//
// Start-Process doesn't fail when the process it starts does, so the script
// checks certutil's exit code itself: on failure it writes the code (as hex,
// the form Windows documents certutil errors in, e.g. 0x80092004) to stderr
// and exits 1, which makes execFile reject. A declined elevation prompt makes
// Start-Process itself throw, which also exits non-zero. If PowerShell ever
// reports no exit code at all, it's treated as success, as before.
function elevatedCertutilScript(certutilArgs) {
  return [
    `$certutil = Start-Process certutil -ArgumentList ('${certutilArgs} "' + $env:${CERT_PATH_ENV} + '"') -Verb RunAs -Wait -PassThru`,
    `if ($null -ne $certutil.ExitCode -and $certutil.ExitCode -ne 0) { [Console]::Error.WriteLine(('certutil failed with exit code 0x{0:X8}' -f $certutil.ExitCode)); exit 1 }`,
  ].join('; ');
}

function runElevatedCertutil(certutilArgs, certPath) {
  if (typeof certPath !== 'string' || certPath === '' || certPath.includes('"')) {
    throw new Error(`Invalid CA certificate path: ${JSON.stringify(String(certPath))}`);
  }
  return execAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', elevatedCertutilScript(certutilArgs)],
    { env: { ...process.env, [CERT_PATH_ENV]: certPath } }
  );
}

async function untrustCA(certPath) {
  if (process.platform === 'darwin') {
    try {
      await execAsync('/usr/bin/security', ['remove-trusted-cert', certPath]);
      return { success: true };
    } catch {
      return { success: false, message: t('flash.ca.untrust.mac') };
    }
  } else if (process.platform === 'win32') {
    try {
      await runElevatedCertutil('-delstore "ROOT"', certPath);
      return { success: true };
    } catch {
      return { success: false, message: t('flash.ca.untrust.windows') };
    }
  } else if (process.platform === 'linux') {
    return { success: false, message: t('flash.ca.untrust.linux') };
  }

  return { success: false, message: t('flash.ca.untrust.other') };
}

async function trustCA(certPath) {
  if (process.platform === 'darwin') {
    try {
      // Targets the per-user trust settings domain (no -d, no -k).
      // Running as the current user avoids the "no user interaction possible"
      // error that occurs when security tries to authorize inside an elevated
      // osascript shell. User-level trust is sufficient for local development
      // and is respected by Safari, Chrome, and the macOS Security framework.
      await execAsync('/usr/bin/security', [
        'add-trusted-cert',
        '-r', 'trustRoot',
        certPath,
      ]);
      return { success: true, message: t('flash.ca.trust.success') };
    } catch (err) {
      console.error('Failed to trust CA on macOS:', err);
      const msg = String(err.stderr || err.message || 'Unknown error').trim();
      return { success: false, message: t('flash.ca.trust.mac', { error: msg }) };
    }
  } else if (process.platform === 'win32') {
    try {
      // certutil requires admin — PowerShell elevation prompt appears automatically
      await runElevatedCertutil('-addstore -f "ROOT"', certPath);
      return { success: true, message: t('flash.ca.trust.success') };
    } catch (err) {
      console.error('Failed to trust CA on Windows:', err);
      const msg = String(err.stderr || err.message || 'Unknown error').trim();
      return { success: false, message: t('flash.ca.trust.windows', { error: msg }) };
    }
  } else if (process.platform === 'linux') {
    // Linux trust management is highly distro-specific and often requires manual steps,
    // so we won't attempt to automate it. Instead, we'll show an informational message.
    return { success: false, message: t('flash.ca.untrust.linux') };
  }

  return { success: false, message: t('flash.ca.trust.other') };
}

export { trustCA, untrustCA, elevatedCertutilScript, CERT_PATH_ENV };
