// Guards for what the main window may open or navigate to. Kept free of
// Electron imports (shell/webContents are passed in) so the refusal paths can
// be unit-tested without launching Electron.

const APP_PROTOCOL = 'app:';
const APP_HOST = 'saeng';

// Only plain web links may leave the app. Anything else (file:, javascript:,
// data:, custom protocol handlers registered by other apps) is refused, so a
// crafted link can't make the OS open a local file or launch another program.
function isSafeExternalUrl(url) {
  if (typeof url !== 'string') return false;
  try {
    const { protocol } = new URL(url);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

// True only for the bundled UI served by the app:// protocol handler.
// Compares scheme and host rather than URL.origin, which is the opaque "null"
// for non-special schemes like app: under Node's URL parser.
function isAppUrl(url) {
  if (typeof url !== 'string') return false;
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === APP_PROTOCOL && hostname.toLowerCase() === APP_HOST;
  } catch {
    return false;
  }
}

// Backs the app:open-external IPC handler. Returns whether the URL was opened.
async function openExternalSafely(shell, url) {
  if (!isSafeExternalUrl(url)) {
    console.warn(`Saeng: refused to open non-web URL: ${String(url)}`);
    return false;
  }
  await shell.openExternal(url);
  return true;
}

// The window only ever shows the bundled app:// UI. App.jsx routes link clicks
// through app:open-external, so anything that would navigate this window away
// or spawn a new one is refused (web links still open in the user's browser).
function lockDownNavigation(webContents, shell) {
  webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  webContents.on('will-navigate', (event, url) => {
    if (!isAppUrl(url)) event.preventDefault();
  });
}

export { isSafeExternalUrl, isAppUrl, openExternalSafely, lockDownNavigation };
