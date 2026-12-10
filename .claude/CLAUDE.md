# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm start             # Build assets (Sass + JS) then run in development (opens the Electron window)
npm run build         # Build assets then package for distribution via electron-builder
npm run pack          # Build assets then electron-builder --dir (no installer, outputs to dist/)
npm run sass:build    # Compile SCSS → src/renderer/styles.css
npm run js:build      # Bundle src/renderer/main.jsx → src/renderer/scripts.js via esbuild
npm run js:build:prod # Same, plus --minify (esbuild then also sets NODE_ENV=production → React prod build); used by build/pack
npm run fonts:copy    # Copy bootstrap-icons .woff/.woff2 from node_modules → src/renderer/fonts/
npm run lint          # Run both JS (eslint) and CSS (stylelint) linters
npm run lint:js       # ESLint only
npm run lint:css      # Stylelint only (SCSS files)
npm test              # Run vitest in watch mode
npm run test:run      # Run vitest once (CI mode)
node --check <file>   # Syntax-check a file without running it
```

`sass:build` and `js:build` must run before `electron .` because the renderer loads the compiled `styles.css` and `scripts.js`. The `start`/`build`/`pack` scripts do this automatically (`start` uses `js:build`; `build`/`pack` use `js:build:prod`).

`build.files` in `package.json` is a size-trimmed allowlist: only `assets/icons/about/**` and `assets/icons/tray/**` ship (the paths `main.js` loads; dock icons and the DMG background are build-time inputs), and `src/renderer/components/**`, `src/renderer/js/**`, `src/renderer/main.jsx`, SCSS sources, and `src/renderer/fonts/*.woff` (woff2 is always used) are excluded since they're bundled or unused at runtime. Any new runtime-loaded asset or renderer file outside those must be added to `build.files`. `compression` is set to `maximum`.

`build.electronFuses` hardens the packaged Electron binary (flipped by electron-builder right before signing; `tests/build.test.js` guards the values): `runAsNode`, `enableNodeOptionsEnvironmentVariable` and `enableNodeCliInspectArguments` are off, so `ELECTRON_RUN_AS_NODE`, `NODE_OPTIONS` and `--inspect` can't turn the app into a code runner that inherits its macOS permissions; `grantFileProtocolExtraPrivileges` is off because the UI is served over the custom `app://` protocol, never as `file://` pages (the `app://` handler's own `net.fetch(pathToFileURL(...))` in the main process is not a page); `enableEmbeddedAsarIntegrityValidation` and `onlyLoadAppFromAsar` are on, so the app only runs code from an `app.asar` whose hash matches the one electron-builder embedded (Info.plist on macOS, an exe resource on Windows; not enforced on Linux). This means the app must stay packaged as asar (no `asar: false`) and must not rely on loading code from outside it. `resetAdHocDarwinSignature` re-signs the bundle ad hoc after the fuses change, because without a signing identity electron-builder skips macOS signing and Apple Silicon kills a modified binary whose signature no longer matches; a real identity's signing runs afterwards and replaces it. `enableCookieEncryption` is deliberately left off: nothing is stored in cookies, enabling it is one-way, and on macOS it needs Keychain access from a code-signed app.

## Architecture

Saeng is an Electron app that acts as a local reverse proxy, routing `.local` (and related) domains to localhost ports. The core approach uses a **PAC (Proxy Auto-Config) file** — the app configures the OS system proxy to point to a local PAC server, so browsers route matching domains through the app's HTTP proxy without requiring `/etc/hosts` edits or elevated port binding.

The project uses **ESM throughout** (`"type": "module"` in `package.json`). The single exception is `preload.cjs`, which must stay CommonJS because Electron's preload sandbox does not honour `"type": "module"`.

### Request flow

1. Browser navigates to `http://myapp.local` or `https://myapp.local`
2. OS auto-proxy points to `http://127.0.0.1:8181/proxy.pac`
3. PAC file returns `PROXY 127.0.0.1:<dynamicPort>` for configured domains, `DIRECT` for everything else
4. The HTTP proxy (`src/proxy/httpProxy.js`, with header/path-rewrite helpers in `requestUtils.js` and mock compiling/matching/serving split into `mockMatcher.js`/`mockResponder.js`) receives the request:
   - Plain HTTP: reads `Host` header, looks up mapping, proxies to `<mapping.host>:<port>` (defaults to `127.0.0.1`)
   - HTTPS (`CONNECT` method): if HTTPS is disabled, raw TCP tunnel to backend; if enabled, pipes through an internal HTTPS server for MITM SSL termination
   - WebSocket upgrades: replays the `Upgrade` request directly to the backend host/port
5. On proxy start/stop, `src/systemProxy.js` calls `networksetup` (macOS) or PowerShell registry writes (Windows) to set/clear the system auto-proxy URL

### Passthrough for unmapped hosts

The PAC file only ever sends *mapped* domains to Saeng's proxy — everything else gets `DIRECT` from the browser itself, so unmapped traffic never used to reach `HttpProxy` at all. But a client pointed at the proxy directly via `http_proxy`/`https_proxy` env vars (the workflow `CliAccessSection.jsx` walks through) has no such filtering — it sends *every* request through `127.0.0.1:<proxyPort>`, mapped or not. To keep that safe, `HttpProxy` relays any request/tunnel/upgrade for a host with no mapping straight to its real destination instead of rejecting it — the proxy's own equivalent of `DIRECT`:

- `_handleRequest` (plain HTTP): `_relayDirect()` forwards the request to the literal `Host` header's `host:port` (default port 80) and pipes the response back, instead of returning `502`.
- `_handleConnect` (HTTPS `CONNECT`): tunnels raw TCP straight to the CONNECT target's `host:port` (default port 443) via the existing `_tunnelRaw()` helper — never MITM'd, since Saeng has no business decrypting traffic it isn't managing.
- `_handleWebSocketUpgrade`: `_relayWebSocketUpgrade()` connects to the literal `Host` header's `host:port` (default port 80) and replays the upgrade via the shared `_replayUpgrade()` helper (also used by the mapped path).

A disabled mapping is excluded from `findMapping()`'s lookup table the same way an unmapped domain is, so requests to it are relayed to the literal `Host` header too, not to the disabled mapping's configured backend. Relayed plain-HTTP requests still go through `_recordRequest()` and appear in the request log like any mapped request (`_handleRequest` calls it before the mapping check); raw CONNECT tunnels are never logged, mapped or not, same as before this behavior existed.

**Host/port parsing and crash safety.** Every `Host` header and CONNECT target goes through `parseHostPort()` (`requestUtils.js`), which handles bracketed IPv6 (`[::1]:8080` → `{ hostname: '::1', port: 8080 }`), lowercases the hostname, and returns `null` for an empty host, a port outside 1-65535 or non-numeric, junk after `]`, or brackets around a non-IPv6 value. A `null` target for an unmapped request gets `400 Saeng: invalid host or port` (raw 400 for CONNECT/upgrade sockets) rather than being relayed — `net.connect()` throws synchronously on an out-of-range port, which used to crash the main process. As a second layer, the server event handlers are wrapped in `_guardRequest()`/`_guardSocket()`, so any other synchronous throw (e.g. a hand-edited mapping with port 70000) logs `Saeng: <request|CONNECT|upgrade> failed:` and fails only that request (500 or socket destroyed).

**Loop protection.** Because unmapped requests are relayed to whatever the `Host` header names, a request naming the proxy's own address (or a mapping whose backend is the proxy itself) would otherwise be forwarded back to Saeng forever. `HttpProxy` adds `viaToken` (`1.1 saeng-<random hex>`, unique per instance) to the `Via` header of everything it forwards — `_relayDirect`, `_continueRequest` (after `mapping.requestHeaders` overrides, so they can't drop it), and both WebSocket replay paths — and `_handleRequest`, `_handleDecryptedRequest`, and `_handleWebSocketUpgrade` answer `508 Loop Detected` to any request whose `Via` already contains that exact entry (logged with `error: 'request loop detected'`). Other proxies' and other Saeng instances' `Via` entries are preserved and don't trigger it.

### Ports

- **8181** — PAC file server (fixed). Serves `/proxy.pac` dynamically from current mappings.
- **8282 by default, user-configurable** — HTTP proxy server (`settings.proxyPort`, 1-65535, clamped/sanitized in `setSettings()`; rejects a value equal to the PAC server's port and keeps the previous value instead). Fixed across restarts so browsers reading the PAC file and CLI tools that don't honour the OS auto-proxy setting (`curl`, scripts, API clients) can both rely on it — e.g. `curl -x http://127.0.0.1:8282 http://myapp.local` or `export http_proxy=http://127.0.0.1:8282`. A port change only takes effect the next time the proxy is started (`HttpProxy._startHttpServer(port)`); tests that don't pass `settings.proxyPort` still get the OS-assigned dynamic port (`0`) so parallel test runs don't collide on a fixed port.
- **dynamic (port 0)** — Internal HTTPS server (only when HTTPS is enabled). Used as the MITM TLS termination target.

### Domain suffixes

`src/domains.js` defines the valid domain suffixes: `.local`, `.test`, `.localhost`, `.self`, `.co.local`, `.co.test` (default `.local`), re-exported to the renderer by `src/renderer/js/utils.js` so the UI's suffix picker and the main process share one list. `isValidMappingDomain()` there is the main-process gate: lowercase DNS labels ending in one of those suffixes, with `*` allowed only as the whole leftmost label. `store.addMapping()`/`updateMapping()` throw on anything else and `importMappings()` skips it, and `PacServer` and `HttpProxy.updateMappings()` also drop invalid stored domains (e.g. from a hand-edited `config.json`). This matters because mapping domains are written into the PAC script and route browser traffic: an unchecked domain could inject code into the PAC file or point a real site (a bank) at another backend that Saeng would intercept with a trusted cert. `PacServer` additionally writes each domain via `pacHostCondition()` as a `JSON.stringify`-escaped string literal. The PAC `FindProxyForURL` uses **exact hostname equality** — each domain/subdomain combination must be a separate mapping entry; there is no implicit subdomain matching.

### Electron process boundary

All logic runs in the **main process**. The renderer has no Node.js access.

- `preload.cjs` — exposes `window.electronAPI` via `contextBridge`. All renderer↔main communication goes through this object. Uses `.cjs` because Electron's preload sandbox requires CommonJS.
- `main.js` — `setupIPC()` registers IPC handlers: the `mappings:*`, `mocks:*`, `proxy:*`/`requestLog:*`/`health:*`, and `ssl:*` channels live in `src/ipc/` modules (`mappingsIpc.js`, `mocksIpc.js`, `proxyIpc.js`, `sslIpc.js`, each exporting a `registerXxxIpc(ctx)` function; `jsonFileDialogs.js` holds the shared JSON export/import save/open-dialog flows used by both mappings and mocks). The `settings:*`, `app:*`, `update:*`, and `i18n:*` handlers stay inline in `main.js` because they touch main-owned state (tray, dock, window). Serves renderer files via a custom `app://` protocol with CSP nonce injection.
- `src/windowSecurity.js` — guards for what the window may open (kept free of Electron imports so it's unit-testable; `shell`/`webContents` are passed in). `openExternalSafely()` backs `app:open-external` and only hands `http:`/`https:` URLs to `shell.openExternal` (refusing `file:`, `javascript:`, `data:`, custom protocols, non-strings). `lockDownNavigation()` denies every new window (opening web URLs in the browser instead) and blocks `will-navigate` to anything outside `app://saeng`. Tests in `tests/windowSecurity.test.js` cover the refusal cases — keep them in step with any change here.
- `src/renderer/main.jsx` — React entry point; mounts `<App />` to `#root`.
- `src/renderer/components/App.jsx` — root React component, owns all state and dispatches to child views. Shows a full-screen loading spinner (`isLoading` state) until the initial `init()` effect resolves all its parallel IPC calls, so views never briefly render with empty data on launch.

### Renderer

The renderer is a **React 19** app bundled by **esbuild**. SCSS is compiled by **Sass** from `src/renderer/scss/` → `src/renderer/styles.css`. Bootstrap 5 + Bootstrap Icons are used for UI. **chart.js** and **react-chartjs-2** provide the time-series charts on the Dashboard view. Source files in `src/renderer/components/` are `.jsx`; utility modules in `src/renderer/js/` are plain `.js` (e.g. `os.js`'s `getOS()` maps `electronAPI.platform` to `mac`/`windows`/`linux`, used for per-OS body classes and platform-specific settings text). `src/renderer/color-mode.js` is Bootstrap's color-mode toggler, loaded as a plain `<script>` in `index.html` (outside the esbuild bundle) to set `data-bs-theme` before React mounts.

`src/renderer/components/` is organized into subdirectories by role: `layout/` (`Sidebar.jsx`, `Titlebar.jsx`, `LoadingScreen.jsx` — the launch splash `App.jsx` renders while `isLoading`, calling `onExited` when its fade-out opacity transition ends), `modals/` (`Modal.jsx` — Escape-to-close plus backdrop-click-to-close, and the dialog's accessibility: `role="dialog"`/`aria-modal`, named after its `.modal-title` (or a `[data-modal-title]` element), focus moved in on open, Tab trapped inside, and focus returned to the opener on close, `ConfirmModal.jsx` — generic confirm/cancel dialog used for destructive actions in place of native `confirm()`, `MappingModal.jsx`, `MockModal.jsx`, `MockRegexHelpPane.jsx`, `AboutModal.jsx`, `ExportModal.jsx`, `AppModals.jsx` — renders the set of modals owned by `App.jsx`), `settings/` (`ProxySection.jsx`, `CertificateSection.jsx`, `RequestLogsSection.jsx`, `HealthChecksSection.jsx`, `PreferencesSection.jsx`, `CliAccessSection.jsx` — one-time setup instructions (proxy env vars, CA trust) for curl/scripts/API clients that don't honour the OS auto-proxy setting — extracted sections rendered by `SettingsView.jsx`), and `utilities/` (`Toast.jsx`, `Tooltip.jsx`). View-level components (`App.jsx`, `DashboardView.jsx`, `MappingsView.jsx`, `MocksView.jsx`, `LogView.jsx`, `LogDetailPanel.jsx`, `SettingsView.jsx`, `HelpView.jsx`, `ConditionListEditor.jsx`, `HeaderListEditor.jsx`) live directly under `components/`.

**Accessibility conventions.** See `ACCESSIBILITY.md` for the contributor checklist. In code: every control needs an accessible name. `Tooltip.jsx` copies its title into `aria-label` for an icon-only button (or a `[role]`/`[tabindex]` element) with no text of its own (Bootstrap only does this for a `title` attribute, and we pass the title as an option), and blurs its element only after pointer clicks (`event.detail > 0`) so keyboard activation keeps focus; status icons use `role="img"` + `aria-label` + `tabIndex={0}` so their tooltip is reachable by keyboard. Form fields are tied to their label, hint and error with `useId()`-based `htmlFor`/`id`/`aria-describedby` (settings rows use `aria-labelledby`/`aria-describedby` on the setting name and description); multi-input rows are `role="group"` with an `aria-label` per input, and `.form-error` messages use `role="alert"`. `Toast.jsx` always renders its `#toast` container as a polite live region (it must exist before toasts are added to be announced). Focus outlines use `--saeng-focus-ring-color` (`_root.scss`), which is kept at 3:1+ contrast in both themes; don't remove an outline without one. Icons that carry meaning need 3:1+ against their background too: the Mappings table's status icons use the per-theme `--saeng-status-up/down/warning` variables and `--saeng-primary-complement-color`, not Bootstrap's `--bs-success`/`--bs-danger`/`--bs-warning` or `--saeng-text-muted` (all under 3:1 in at least one theme). Text colors need 4.5:1: secondary text uses `--saeng-text-muted`, and text in a semantic color (badges, `.form-error`, warnings, dashboard values) uses the per-theme `--saeng-text-primary/success/danger/info/warning/secondary` variables rather than Bootstrap's base `--bs-*` colors (badge background tints still mix from the base colors). Current/selected state is exposed, not just styled: `aria-current="page"` for the sidebar view and the open Help article, `aria-pressed` for the log filter buttons, detail tabs and log row buttons. Each log row has a `.log-row-button` in its path cell as its keyboard stop (its click bubbles to the row's handler), and `LogView` returns focus to it when the detail panel closes. Error toasts stay until dismissed (`App.jsx`'s `showToast` only sets the auto-dismiss timer for other types). Views use `<h1 className="h4">` for the page title and `<p className="subtitle h6">` for the subtitle; section titles are `role="heading" aria-level="2"`. `Titlebar` is the `<header>` banner and `App.jsx` wraps views in `<main>`, and `App.jsx` sets `document.title` to the current view (Electron mirrors it into the window title). `Tooltip.jsx` closes a visible tooltip on Escape via a capture-phase `document` listener that stops the event, so the first Escape doesn't also close an enclosing `Modal`. `HelpView` moves focus to the new article (or the target heading, given `tabindex="-1"`) only when a link inside the article was followed. `_forced-colors.scss` redraws state that is shown only by a background (active nav/tab/filter, selected log row, switches) with system colors under `@media (forced-colors: active)`; any new state shown that way needs a rule there. Animations respect `prefers-reduced-motion` — but keep `.app-loading`'s transition non-zero (`0.01ms`), since `LoadingScreen` waits for its `transitionend`. Accessible names and labels are user-facing strings and go through i18n like any other text.

**Help view.** `HelpView.jsx` renders the Markdown files in `docs/` inside the app (sidebar item `help`). `src/renderer/js/helpDocs.js` imports each doc as a string — esbuild's `--loader:.md=text` in the `js:build` script, mirrored by the `markdown-as-text` transform plugin in `vitest.config.js` — so `docs/` stays the single source of truth for both GitHub and the app, and Help works offline. It renders with **marked** (adding GitHub-style heading ids so `Page.md#anchor` links work), and `resolveDocLink()` routes clicks: links to other bundled docs and in-page anchors navigate inside the view (with a Back history), repo files outside `docs/` open on GitHub, absolute URLs fall through to `App.jsx`'s external-link handler (which skips clicks a view already `preventDefault()`ed). **Adding a doc:** create the `.md` in `docs/`, then add an import and a `DOC_SOURCES` entry (path + group) in `helpDocs.js` — `tests/renderer/js/helpDocs.test.js` fails if a `docs/` file isn't bundled or any doc link/anchor doesn't resolve. Doc content is English-only; the view shows a translated `help.englishOnly` note for other locales and renders articles with `lang="en" dir="ltr"`.

`eslint.config.mjs` intentionally ignores `src/renderer/scripts.js` (the esbuild output). The ESLint config covers `.js` files and `.jsx` files — the `.jsx` block extends `@eslint-react/eslint-plugin`'s `recommended` preset (flat rule IDs, e.g. `@eslint-react/dom-no-unknown-property`; `jsx-uses-vars` is unnecessary since ESLint 10 tracks JSX references natively) plus `eslint-plugin-react-hooks` (`rules-of-hooks`, `exhaustive-deps`).

### IPC channels (renderer → main)

| Channel | Description |
|---|---|
| `mappings:list/add/remove/update/toggle` | CRUD for domain mappings |
| `mappings:setGroupEnabled` | Enable/disable every mapping in a domain group at once (takes an array of ids + target enabled state) |
| `mappings:export/import` | Export/import mappings to/from a JSON file via native save/open dialogs |
| `mocks:list/add/update/remove/toggle` | CRUD for mock response rules |
| `mocks:export/import` | Export/import mock rules to/from a JSON file via native save/open dialogs |
| `proxy:start/stop/status` | Control and query proxy state |
| `requestLog:list/clear` | Read/clear the in-memory request log |
| `requestLog:exportHar` | Export the current request log as a HAR file via a native save dialog |
| `health:list` | Read current backend health-check statuses, keyed by mapping id |
| `settings:get/set` | Read/write persistent settings |
| `ssl:get-ca-expiry/regenerate-ca/delete-ca/get-ca-path/reveal-ca/trust-ca` | CA cert management |
| `app:get-info/open-external` | App metadata, open URL in browser |
| `update:get-status` | Read the current update-checker status (current/latest version, update availability, release URL) |
| `i18n:get-strings/get-locales/set-locale` | Internationalisation |

The main process also pushes `proxy:status` events to the renderer when proxy state changes (from the tray menu), `requestLog:entry` events for each new request-log entry (consumed via `requestLog.onEntry` in `App.jsx`), `health:update` events whenever a backend health check completes, and `update:status` events whenever the update checker re-polls GitHub.

### HTTPS / SSL

`CertManager` (`src/proxy/certManager.js`) is a **singleton** via `static instance`. On first run, `ensureCA()` (async, pre-warmed at startup in `main.js`) generates a 2048-bit RSA root CA (`ca.crt` + `ca.key`) and persists it to `app.getPath('userData')/certs/`; the constructor only loads an existing CA from disk and never generates. All RSA keygen goes through node:crypto's async `generateKeyPair` (native, runs on the libuv threadpool) and is converted to node-forge key objects for cert signing — node-forge's own pure-JS keygen would block the main process for seconds. Per-domain leaf certs are generated lazily on first HTTPS CONNECT for that hostname via the async `getCert()` (concurrent requests for the same hostname share one in-flight promise), cached in memory and on disk; private key files are written with mode `0o600`. The `SNICallback` on the internal HTTPS server selects the correct cert per connection — but only for an SNI name that `findMapping()` resolves to an enabled mapping; any other name gets the server's default `saeng.internal` cert (`cb(null, undefined)`), so a local client can't make Saeng mint CA-signed certs (or run an RSA keygen) for arbitrary sites. `getCert()` and `purgeCert()` lowercase the hostname and throw unless `isCertHostname()` accepts it (plain DNS labels only, ≤253 chars) via the shared `certHostname()` helper, since the name becomes `<hostname>.crt`/`.key` in `certDir` and must never contain `..`, `/`, `\`, `:`, `*`, etc. `getCAExpiry()` returns `null` when no CA is loaded (e.g. after `ssl:delete-ca`); the `ssl:get-ca-expiry` handler awaits `ensureCA()` first. If `certDir` ever needs to change, set `CertManager.instance = null` before calling `getInstance()` again.

The user must install the CA cert into the OS trust store once — `src/ssl/trust.js` runs `security add-trusted-cert` (macOS) or `certutil` via an elevated PowerShell process (Windows). On Windows the CA path is never written into the PowerShell script: `elevatedCertutilScript()` reads it from the `SAENG_CA_CERT_PATH` environment variable (passed via `execFile`'s `env`, alongside the inherited environment), so a username with an apostrophe, a curly quote, `$(...)` or a backtick can't break or inject into the elevated command. Paths containing `"` (impossible on Windows) are refused. The script also runs `Start-Process ... -Wait -PassThru` and checks `certutil`'s exit code, since `Start-Process` succeeds even when the process it started fails: a non-zero code is written to stderr as hex (e.g. `certutil failed with exit code 0x80092004`) and the script exits 1, so `trustCA()`/`untrustCA()` report failure (a missing exit code is treated as success).

### Persistence

`src/store.js` wraps **electron-store v12** (ESM). The store file is `config.json` in `app.getPath('userData')`. The schema has four top-level keys: `mappings` (array), `mocks` (array), `windowBounds` (object), and `settings` (object).

Mapping shape:
```js
{ id, domain, host, port, https, enabled, createdAt, requestHeaders, responseHeaders, mocksEnabled, pathRewriteFrom, pathRewriteTo }
```
`host` is the backend hostname to proxy to (defaults to `127.0.0.1`). It is used for all connection types: plain HTTP, HTTPS CONNECT tunnels, and WebSocket upgrades. `https` on a mapping means the **backend** expects HTTPS — it does not control whether the frontend domain is served over HTTPS (that is the global `settings.httpsEnabled` toggle). `mocksEnabled` (default `false`) gates whether any mock rules for this mapping are applied — see [Mocks](#mocks).

`pathRewriteFrom`/`pathRewriteTo` (both default `''`, sanitized via the shared `sanitizePathRewrite()` — trimmed, given a leading `/` if non-empty, trailing `/` stripped unless the value is just `/`) let a mapping strip or replace a path prefix before forwarding to the backend. `rewritePath(mapping, pathWithQuery)` (`src/proxy/requestUtils.js`, called directly by `HttpProxy`) rewrites the path only when `pathRewriteFrom` is non-empty and the request pathname is exactly `pathRewriteFrom` or starts with `pathRewriteFrom + '/'`, replacing the matched prefix with `pathRewriteTo` (falling back to `/` if the result is empty) while preserving the query string; it is called from `_handleRequest`, `_handleDecryptedRequest`, and `_handleWebSocketUpgrade` (applied to `req.url` when replaying the upgrade request line) right before the backend request/connection is built. Rewriting happens *after* the mock lookup, so mock rules always match the original, pre-rewrite request path — rewriting only affects what is sent to the real backend. Raw HTTPS CONNECT tunnels (`_tunnelRaw`, used when global HTTPS is disabled) are opaque TCP and are not affected by path rewriting.

`requestHeaders`/`responseHeaders` are arrays of `{ name, value }` pairs (sanitized via `sanitizeHeaders()`, default `[]`), editable per-mapping in `MappingModal.jsx`. `applyHeaderOverrides()` (`src/proxy/requestUtils.js`, called directly by `HttpProxy`) lowercases each `name` and sets it on the headers object, so overrides replace rather than duplicate existing headers — `requestHeaders` are applied to the outgoing backend request (including WebSocket upgrade replays) and `responseHeaders` to the response written back to the client.

`windowBounds` (`{ width, height }`, default `940x680`) is read via `store.getWindowBounds()` when creating the `BrowserWindow` and saved via `store.setWindowBounds()` on `resize` (debounced 500 ms) and on the window's `close` event, so the app reopens at its last size even after a crash or force-quit.

Settings defaults live in the exported `DEFAULT_SETTINGS` object in `store.js`: `{ httpsEnabled: true, startOnLaunch: true, proxyPort: DEFAULT_PROXY_PORT, colorMode: 'auto', locale: 'en', iconMode: 'both', dashboardEnabled: false, logMaxEntries: DEFAULT_LOG_MAX_ENTRIES, loggingEnabled: true, logHeadersEnabled: false, logBodyEnabled: false, healthCheckEnabled: false, healthCheckIntervalMs: DEFAULT_INTERVAL_MS, healthCheckTimeoutMs: DEFAULT_TIMEOUT_MS }`. `getSettings()` merges `DEFAULT_SETTINGS` under the stored object, so settings keys added in later versions resolve to their default for existing stores (the electron-store schema default only applies when the whole `settings` key is missing) — renderer code can rely on every key being present and doesn't need per-key fallbacks. `logMaxEntries`'s default is imported from `requestLog.js`'s `DEFAULT_MAX_ENTRIES`. `healthCheckIntervalMs` (1 min default, clamped 5s-300s) and `healthCheckTimeoutMs` (2s default, clamped 500ms-30s) come from `src/proxy/healthChecker.js`'s exported defaults and are clamped in `setSettings()`. `proxyPort` (`DEFAULT_PROXY_PORT = 8282`, clamped 1-65535 in `setSettings()`) is the fixed port `HttpProxy` listens on — see [Ports](#ports). `iconMode` is validated to one of `both`, `tray`, `dock` (default `both`) and `colorMode` to `auto`/`light`/`dark` (default `auto`). The electron-store schema also carries per-property constraints (settings enums/ranges, mapping `port` 1-65535, mock `statusCode`/`delayMs` bounds) as a second enforcement layer behind the sanitizers — setSettings()/addMapping()/addMock() always write valid values, and the schema guards against e.g. a hand-edited config.json.

`store.exportMappings(ids)` / `store.importMappings(list)` back the `mappings:export`/`mappings:import` IPC handlers — export writes `{ mappings: [...] }` JSON via a save dialog, import reads a file (accepting either a bare array or `{ mappings: [...] }`), skipping mappings that already exist.

### Request log

`RequestLog` (`src/proxy/requestLog.js`) is an in-memory ring buffer (default cap `DEFAULT_MAX_ENTRIES = 300`, configurable via `settings.logMaxEntries`) that records metadata for each proxied request, including the error reason on failures. It lives on `ProxyManager` and is wired into `HttpProxy` so entries are recorded on the hot path. Toggling `settings.loggingEnabled` calls `requestLog.setEnabled()`, which short-circuits `add()` without clearing existing entries. The renderer's `LogView.jsx` reads/clears it via the `requestLog:list/clear` IPC channels.

When `settings.logHeadersEnabled`/`settings.logBodyEnabled` are true, `HttpProxy._recordRequest()` additionally attaches `requestHeaders`/`responseHeaders` to each entry, and `_captureBody()` captures up to `MAX_BODY_CAPTURE_BYTES` (64 KB) of `requestBody`/`responseBody`, setting `requestBodyTruncated`/`responseBodyTruncated` if the real body was larger. `RequestLog.setLogHeaders()`/`setLogBody()` (called from `settings:set`) control this without restarting the proxy. `LogView.jsx` shows an expandable details row per entry with header tables and body previews when either setting is enabled.

The `requestLog:exportHar` IPC handler writes the current log to a `.har` file (via a save dialog) using `buildHar()` from `src/proxy/har.js`, which converts entries into a HAR 1.2 document (`log.entries[]` with `request`/`response`/`timings`) for use with browser dev tools or other HTTP debugging tools. Log entries served from a mock have `mocked: true`, shown as a "MOCK" badge in `LogView.jsx` and exported as `_mocked: true` on the HAR entry.

`src/renderer/js/logFilter.js` exports `FILTER_TABS` (an ordered list of filter tab names: `all`, `http`, `https`, `ws`, `json`, `xhr`, `doc`, `css`, `js`, `font`, `img`, `manifest`, `wasm`, `graphql`, `wml`, `other`) and `matchesFilter(entry, filter)`, which classifies a log entry by inspecting `content-type` response headers, request path extension, and request metadata. `LogView.jsx` renders a tab bar using `FILTER_TABS` and applies `matchesFilter` client-side to the already-fetched log entries — no IPC required for filtering.

### Mocks

`mocks` is a separate top-level store array, independent of `mappings`, with shape:
```js
{ id, mappingId, enabled, method, pathPattern, statusCode, headers, body, delayMs, conditions, createdAt }
```
`method` is uppercased, or `*` to match any method (`sanitizeMockMethod()`). `pathPattern` is a regular expression matched against the request path **without the query string**; `validatePathPattern()` throws if it doesn't compile, both on `store.addMock()`/`updateMock()` and client-side in `MockModal.jsx`. `statusCode` is clamped to 100-599 (default 200, via `sanitizeMockStatusCode()`). `delayMs` is clamped to 0-30000 (default 0, via `sanitizeMockDelayMs()`); when > 0, `serveMock()` (`src/proxy/mockResponder.js`) delays the response by that many milliseconds via `setTimeout`. `headers` is a `requestHeaders`-style array applied to the mocked response via `applyHeaderOverrides()`.

`conditions` (default `[]`) is an array of `{ type, key, operator, value }` extra-match rules a mock must *also* satisfy beyond method/`pathPattern`, sanitized via `sanitizeConditions()` and validated by `validateConditions()` (throws on an unparsable `regex` operator value) in `store.js`. `type` is `header`, `query`, or `body` (`key` is required for `header`/`query`, dropped if blank; not used for `body`). `operator` is `equals`, `contains`, `regex`, or `exists`. All conditions in a mock's list must match (AND) for the mock to apply. `ConditionListEditor.jsx` is the shared row-editor UI used by `MockModal.jsx`, mirroring `HeaderListEditor.jsx`'s pattern.

Mock compiling and matching lives in `src/proxy/mockMatcher.js`, not `httpProxy.js`: `compileConditions()` pre-lowercases `header` condition keys and pre-compiles `regex` operator values (a compile failure skips the whole mock, same as an invalid `pathPattern`); `findMock()` additionally calls `conditionsMatch()`/`conditionMatches()` against an `extra` object (`{ headers, query, body }`) built from the request. `HttpProxy.updateMocks()` delegates to `compileMockRules()`, and `HttpProxy._continueRequest()` calls `findMock()` directly. Because a `body` condition needs the full request body before a match decision can be made, `compileMockRules()` also returns `needsBody` (a `Set<mappingId>`, stored as `HttpProxy.mocksNeedBody`); `_dispatch()` checks this set and, when present, buffers the request body via `_readBodyForMatching()` before calling `_continueRequest()` — otherwise requests stream through unbuffered as before. Buffering is capped at `MAX_MOCK_BODY_MATCH_BYTES` (1 MB): a larger body is treated as "no body" for matching (body conditions fail), the buffered part is replayed to the backend, and the paused remainder of the stream is piped after it. When the body was fully pre-buffered, `_continueRequest()` replays it (`proxyReq.end(...)` / passing it into `serveMock()`) instead of re-reading `req`, since a request stream can only be consumed once.

Mock bodies support template variables rendered at request time by `renderMockTemplate()` (`src/proxy/mockTemplate.js`). Variables use `{{name}}` syntax: `{{timestamp}}` (epoch ms), `{{isodate}}` (ISO 8601), `{{uuid}}` (v4), `{{request.method}}`, `{{request.path}}`, `{{request.url}}`, `{{request.body}}`, `{{request.host}}`, `{{request.header.<name>}}` (lowercased header lookup), and `{{match.<N>}}` (regex capture groups from the `pathPattern` match). Unrecognized variables are left as-is. Templates are skipped entirely if the body contains no `{{`.

A mock only takes effect if its mapping has `mocksEnabled: true`. `HttpProxy.updateMocks(mocks)` (delegating to `compileMockRules()` in `mockMatcher.js`) compiles all enabled mocks into a `Map<mappingId, CompiledMock[]>` (regexes pre-compiled, invalid patterns skipped defensively), called by `ProxyManager` on proxy start and whenever mocks change (mirroring `updateMappings()`'s live-update pattern — no restart required). For each plain HTTP or HTTPS (post-MITM) request, `findMock()` (`mockMatcher.js`) returns the first rule whose method, `pathPattern`, and `conditions` all match; `serveMock()` (`mockResponder.js`) renders template variables in the mock body, writes the mocked status/headers/body directly to the client without contacting the backend, always sets `x-saeng-mock: true` on the response, and marks the log record `mocked: true`. Mocking does not apply to WebSocket upgrades or raw HTTPS tunnels (when global HTTPS is disabled).

`store.removeMocksForMapping(mappingId)` is called from the `mappings:remove` handler to delete orphaned mocks when their mapping is removed. `store.exportMocks(ids)`/`importMocks(list)` mirror the mapping export/import functions but key on the mapping's `domain` rather than `mappingId` (so exports are portable across stores) — import skips entries whose `domain` doesn't match an existing mapping.

In the renderer, `MocksView.jsx` groups mocks by mapping domain (mirroring `MappingsView.jsx`), `MockModal.jsx` is the add/edit form with an inline regex-help pane (toggled by a help button) showing example `pathPattern` regexes with copy-to-clipboard. `MockModal.jsx` and `MappingModal.jsx` share the extracted `HeaderListEditor.jsx` component for editing header lists. `ExportModal.jsx` was generalized to take `items`/`i18nPrefix` props so it can be reused for both mapping and mock exports.

### Mapping groups

`MappingsView.jsx` groups mappings by their base domain (`domain + suffix` from `splitDomain()`, e.g. `myapp.local`) into separate `<tbody>` blocks, each with a group header row showing the base domain and a "toggle all" checkbox. That checkbox calls `mappings:setGroupEnabled` (backed by `store.setMappingsEnabled(ids, enabled)`) to enable/disable every mapping in the group in one update. Within a group, rows are ordered by `compareMappings`/`subdomainRank`: the bare domain (no subdomain) first, then named subdomains alphanumerically, then the wildcard `*` subdomain last. Copying a wildcard mapping's URL copies the bare base domain rather than the literal `*.domain` host.

### Live mapping updates

Adding, removing, toggling, or editing a mapping always calls `ProxyManager.updateMappings()`. While the proxy is running this pushes the change live to both `httpProxy` and `pacServer` — no proxy restart required. It also always forwards the new mapping list to `healthChecker.updateMappings()`, even when the proxy is stopped, so health-check state stays in sync.

### Health checks

`HealthChecker` (`src/proxy/healthChecker.js`) lives on `ProxyManager` and, when `settings.healthCheckEnabled` is true and the proxy is running (`setProxyRunning()`), periodically opens a raw TCP connection (`net.connect`) to each enabled mapping's `host:port` on a `setInterval` of `settings.healthCheckIntervalMs`, timing out after `settings.healthCheckTimeoutMs`. Each check produces `{ id, status: 'up' | 'down', latencyMs, checkedAt, error }`, stored in an in-memory map and emitted to a listener (mirroring `RequestLog`'s pattern). Newly-enabled mappings are checked immediately rather than waiting for the next tick.

`main.js` wires `healthChecker.setListener()` to push `health:update` events to the renderer, exposes the current map via `health:list`, and starts the checker (`healthChecker.start(mappings)`) on `app.whenReady` regardless of `startOnLaunch`. `settings:set` calls `setEnabled`/`setIntervalMs`/`setTimeoutMs` on the checker when those keys change. The renderer's `MappingsView.jsx` shows a status icon with a tooltip next to each domain — a different Bootstrap Icon per state (`HEALTH_ICONS`: check / cross / dash, still classed `.health-dot up|down|unknown`) so status isn't conveyed by color alone, with `role="img"`, an `aria-label` matching the tooltip, and `tabIndex={0}` — when `settings.healthCheckEnabled` is true and the mapping is enabled and the proxy is running.

### Update checker

`UpdateChecker` (`src/updateChecker.js`) polls the GitHub releases API (`https://api.github.com/repos/dfreerksen/saeng/releases/latest`) once at startup and then every 6 hours (`CHECK_INTERVAL_MS`), with a 10 s `AbortSignal.timeout` on the fetch, comparing the latest release tag against `pkg.version` via `isNewerVersion()`. Each check produces `{ updateAvailable, currentVersion, latestVersion, url }`, emitted to a listener (mirroring `HealthChecker`'s pattern). `main.js` constructs it on `app.whenReady`, wires `setListener()` to push `update:status` events to the renderer, exposes the current status via `update:get-status`, calls `updateChecker.start()`, and stops it on `before-quit`. The renderer's `Titlebar.jsx` shows an "update available" badge that links to the release URL when `updateInfo.updateAvailable` is true.

### Startup / shutdown

On `app.whenReady`: clears any leftover system proxy pointing at our PAC URL (avoiding stomping VPN-managed settings on other interfaces), pre-warms the CA cert, creates the window, conditionally creates the tray (if `iconMode` is `tray` or `both`), hides the dock if `iconMode` is `tray` (macOS), starts the health checker, then optionally auto-starts the proxy if `settings.startOnLaunch` is true.

On `app.before-quit`: stops the health checker and tears down the proxy (which calls `clearSystemProxy`) before exit. On macOS and Windows, closing the window hides it rather than quitting when a tray icon is active (`iconMode` is `tray` or `both`); otherwise closing quits. On Linux, closing the window always quits.

### Icon mode

`settings.iconMode` controls where the app icon appears: `both` (default, tray + dock/taskbar), `tray` (tray only, dock hidden on macOS), or `dock` (dock/taskbar only, no tray). Changing the setting at runtime dynamically creates/destroys the tray and shows/hides the dock. When `iconMode` is `dock`, closing the window quits the app on all platforms since there is no tray to keep it alive.

Tray icons live in `assets/icons/tray/` with platform-specific variants: macOS uses template images (`tray.png` + `tray@2x.png` with `setTemplateImage(true)`), Windows uses `tray.ico`, Linux uses `tray.png`. Dock/app icons are in `assets/icons/dock/` (per-platform subdirectories referenced by `electron-builder` config in `package.json`). The about panel icon is `assets/icons/about/icon.png`.

### Dashboard

`DashboardView.jsx` is an optional overview screen (controlled by `settings.dashboardEnabled`, default `false`). When enabled, it becomes the initial view on app load and appears as the first item in the sidebar. It shows:

- **Stat cards** — total requests, error rate, average latency (when logging is enabled), domains up/down (when health checks are enabled and the proxy is running), active/disabled mappings, and active/disabled mocks.
- **Time-series charts** — requests per minute, error rate (%), and average latency (ms) over the last 30 minutes, rendered with chart.js / react-chartjs-2. Each chart shows a "no data yet" placeholder instead of a flat-zero line when there are no log entries.
- **Group breakdowns** — mappings and mocks counted per base domain.

All data is derived from the existing in-memory request log, mappings, mocks, and health-check state — no additional IPC channels or persistence are required. If the dashboard is disabled while the user is viewing it, the app redirects to the mappings view.

### Internationalisation

`src/i18n/i18n.js` loads locale JSON from `src/i18n/locales/`. Supports 21 languages (`ar`, `be`, `bg`, `de`, `en`, `es`, `fr`, `id`, `it`, `ja`, `ko`, `nl`, `pl`, `pt`, `ru`, `sv`, `th`, `tr`, `uk`, `vi`, `zh`) including RTL (Arabic). `App.jsx` builds a `t(key, vars)` helper (mirroring the main-process `i18n.t()`) and provides it to the tree via `I18nContext` (`src/renderer/js/i18nContext.js`); components consume it with the `useI18nT()` hook instead of a `t` prop. The context default is an identity translator (returns the key), which unit tests rendering components without a provider rely on; tests that need a vars-aware stub wrap renders in `<I18nContext value={t}>`. Locale is persisted in settings and applied to `<html lang>` and `dir` attributes at runtime.

## Tests

Vitest is the test runner. Renderer tests (`tests/renderer/**`) run in jsdom; everything else runs in node.

```bash
npm run test:run   # single pass
npm test           # watch mode
```

Keep test output clean: when a test exercises a path that logs on purpose (a failed `networksetup`, a down backend, a failed update check), spy on the console method with `vi.spyOn(console, 'error').mockImplementation(() => {})`, assert the call, and restore it in `finally` (there's no global `restoreMocks`). Don't leave async work running past the end of a test — e.g. `HealthChecker.start()` fires an initial `checkAll()` without awaiting it, so wait for the status (`vi.waitFor`) before closing a test server, or the late `ECONNREFUSED` logs into the next test.

## CI

`.github/workflows/ci.yml` runs on pushes and PRs to `main`/`master`: ESLint and Stylelint (`lint` job), `npm audit --omit=dev` (`audit` job — fails on any known vulnerability in a dependency that ships in the app), and `npm run test:run` (`test` job). `release.yml` builds and uploads the macOS, Windows and Linux installers when a GitHub release is published, using the built-in job token (`contents: write`). Both workflows pin every action to a full commit SHA (with the version in a comment), check out with `persist-credentials: false`, and read the Node version from `.nvmrc` — keep that pattern when adding steps; `ci.yml`'s token is read-only (`contents: read`).
