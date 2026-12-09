import { describe, it, expect } from 'vitest';
import pkg from '../package.json' with { type: 'json' };

// The packaged app's Electron fuses (see package.json build.electronFuses).
// These are flipped into the Electron binary at build time, so a loosened or
// dropped setting would only show up in a release build. Guard them here.
describe('package.json build.electronFuses', () => {
  const fuses = pkg.build.electronFuses;

  it('is configured', () => {
    expect(fuses).toBeTypeOf('object');
  });

  it.each([
    ['runAsNode', 'ELECTRON_RUN_AS_NODE would turn the app into a plain Node runtime'],
    ['enableNodeOptionsEnvironmentVariable', 'NODE_OPTIONS (e.g. --require) would inject code at startup'],
    ['enableNodeCliInspectArguments', '--inspect would attach a debugger to the main process'],
    ['grantFileProtocolExtraPrivileges', 'the UI is served over app://, so file:// pages need no extra privileges'],
  ])('disables %s (%s)', (fuse) => {
    expect(fuses[fuse]).toBe(false);
  });

  it.each([
    ['enableEmbeddedAsarIntegrityValidation', 'a modified app.asar is refused'],
    ['onlyLoadAppFromAsar', 'app code is only loaded from the integrity-checked app.asar'],
  ])('enables %s (%s)', (fuse) => {
    expect(fuses[fuse]).toBe(true);
  });

  it('re-signs ad hoc on macOS after flipping fuses, so an unsigned arm64 build still launches', () => {
    expect(fuses.resetAdHocDarwinSignature).toBe(true);
  });

  // Deliberately left off: Saeng keeps nothing in cookies, enabling it is
  // one-way (turning it back off corrupts the cookie store), and on macOS it
  // needs Keychain access from a code-signed app, which the build isn't yet.
  it('leaves cookie encryption off', () => {
    expect(fuses.enableCookieEncryption).not.toBe(true);
  });

  it('keeps the app in an asar archive, which the asar fuses depend on', () => {
    expect(pkg.build.asar).not.toBe(false);
  });
});
