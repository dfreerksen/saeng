# ![Saeng](./assets/logo.png "Saeng")

Local reverse proxy that maps custom development domains to localhost ports.

Saeng routes local defined domains to localhost ports using a PAC (Proxy Auto-Config) file — no `/etc/hosts` edits, no elevated port binding, no `sudo`. Add a mapping, start the proxy, and `http://myapp.local` goes straight to your local server.

Saeng works on macOS, Windows, and Linux.

Saeng means "light," "radiance," or "glow" in Thai.

![Saeng's Mappings view in the dark theme: local domains grouped by base domain, each with a health status icon, protocol badge and on/off switch](./assets/screenshots/screenshot-dark-mappings.png "Mappings (dark theme)")

| Theme | Dashboard | Dashboard (collapsed sidebar) | Mappings | Add Mapping | Mocks | Add Mock | Logs | Settings |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| Dark | [![Dashboard, dark theme: request stats, charts and per-domain counts](./assets/screenshots/screenshot-dark-dashboard.png "Dashboard (dark theme)")](./assets/screenshots/screenshot-dark-dashboard.png) | [![Dashboard with the sidebar collapsed to icons, dark theme](./assets/screenshots/screenshot-dark-dashboard-collapsed.png "Dashboard, collapsed sidebar (dark theme)")](./assets/screenshots/screenshot-dark-dashboard-collapsed.png) | [![Mappings, dark theme: domain mappings with health status icons and on/off switches](./assets/screenshots/screenshot-dark-mappings.png "Mappings (dark theme)")](./assets/screenshots/screenshot-dark-mappings.png) | [![Add Mapping, dark theme: the form for adding a domain mapping](./assets/screenshots/screenshot-dark-mapping-add.png "Add Mapping (dark theme)")](./assets/screenshots/screenshot-dark-mapping-add.png) | [![Mocks, dark theme: mock rules grouped by domain](./assets/screenshots/screenshot-dark-mocks.png "Mocks (dark theme)")](./assets/screenshots/screenshot-dark-mocks.png) | [![Add Mock, dark theme: the form for adding a mock response](./assets/screenshots/screenshot-dark-mock-add.png "Add Mock (dark theme)")](./assets/screenshots/screenshot-dark-mock-add.png) | [![Logs, dark theme: the live request log with type filters](./assets/screenshots/screenshot-dark-log.png "Logs (dark theme)")](./assets/screenshots/screenshot-dark-log.png) | [![Settings, dark theme: proxy, certificate, logging and preference settings](./assets/screenshots/screenshot-dark-settings.png "Settings (dark theme)")](./assets/screenshots/screenshot-dark-settings.png) |
| Light | [![Dashboard, light theme: request stats, charts and per-domain counts](./assets/screenshots/screenshot-light-dashboard.png "Dashboard (light theme)")](./assets/screenshots/screenshot-light-dashboard.png) | [![Dashboard with the sidebar collapsed to icons, light theme](./assets/screenshots/screenshot-light-dashboard-collapsed.png "Dashboard, collapsed sidebar (light theme)")](./assets/screenshots/screenshot-light-dashboard-collapsed.png) | [![Mappings, light theme: domain mappings with health status icons and on/off switches](./assets/screenshots/screenshot-light-mappings.png "Mappings (light theme)")](./assets/screenshots/screenshot-light-mappings.png) | [![Add Mapping, light theme: the form for adding a domain mapping](./assets/screenshots/screenshot-light-mapping-add.png "Add Mapping (light theme)")](./assets/screenshots/screenshot-light-mapping-add.png) | [![Mocks, light theme: mock rules grouped by domain](./assets/screenshots/screenshot-light-mocks.png "Mocks (light theme)")](./assets/screenshots/screenshot-light-mocks.png) | [![Add Mock, light theme: the form for adding a mock response](./assets/screenshots/screenshot-light-mock-add.png "Add Mock (light theme)")](./assets/screenshots/screenshot-light-mock-add.png) | [![Logs, light theme: the live request log with type filters](./assets/screenshots/screenshot-light-log.png "Logs (light theme)")](./assets/screenshots/screenshot-light-log.png) | [![Settings, light theme: proxy, certificate, logging and preference settings](./assets/screenshots/screenshot-light-settings.png "Settings (light theme)")](./assets/screenshots/screenshot-light-settings.png) |

## How it works

1. Saeng starts a local PAC file server on port `8181` and configures the OS system proxy to point to it.
2. After the domain is set up in Saeng, when a browser navigates to the local domain, the PAC file tells it to route through Saeng's HTTP proxy.
3. The proxy looks up the domain in your mappings and forwards the request to `localhost:<port>`.
4. On quit, the system proxy setting is restored.

HTTPS works by intercepting `CONNECT` tunnel requests and terminating TLS using a locally generated CA certificate. You install that CA cert into your OS trust store once; Saeng handles per-domain leaf certificates automatically.

> NOTE: Saeng may not work for you straight out the box. Your application may still need to be updated to accept the domain as an available host. See [Using Saeng with your framework](./docs/Frameworks.md) for setup guides covering Rails, Django, Laravel, Phoenix, .NET, Express.js, React, Vue.js, Angular, Next.js, Vite, Jekyll, and webpack.

## Download & Install

All releases are available from [Github](https://github.com/dfreerksen/saeng/releases/).

The macOS build supports Apple Silicon (M1/M2/M3/etc.) Macs only. Intel Macs are not supported.

For now, the app is not signed. If this becomes a problem in macOS, bypass Gatekeeper to allow opening it by running

```bash
xattr -cr /Applications/Saeng.app
```

## Features

* Optional dashboard view with stat cards, time-series charts (requests/min, error rate, latency), and per-domain breakdowns of mappings and mocks
* Map a local domain ending in `.local`, `.test`, `.localhost`, `.self`, `.co.local`, or `.co.test` (with or without a subdomain, or a `*` wildcard subdomain) to a local port
* Mappings are grouped by base domain, with a toggle to enable/disable a whole group at once
* Enable/disable individual mappings without removing them
* Per-mapping custom request/response headers, for injecting CORS headers or auth tokens during local dev
* Mock responses per domain — match requests by method and path regex and return a canned status, headers, and body without hitting the backend, with optional response delay and dynamic template variables
* HTTPS support via a local CA certificate (with MITM SSL termination)
* WebSocket pass-through
* Start proxy automatically on launch
* Configurable icon mode — show the app in the system tray, dock/taskbar, or both
* System tray integration on macOS, Windows, and Linux
* Live request log with filter tabs (WebSocket, JSON, Fetch/XHR, document, CSS, JS, font, image, and more), with optional capture of request/response headers and bodies, a pause button to hold the list still while you read it, and export to a HAR file
* Optional backend health checks with live status indicators per mapping
* Notifies you in the titlebar when a newer version is available on GitHub
* Remembers the window size between launches
* Collapsible sidebar that remembers whether it was collapsed, and switches to icons only when the app is zoomed to 150% or more
* Built-in **Help** section with the full documentation — setup, errors, troubleshooting, and framework guides — available offline

### Dashboard

Enable **Show Dashboard** in Settings to add an overview screen as the first sidebar item and the default view on launch. The dashboard displays stat cards (total requests, error rate, average latency, domains up/down, active/disabled mappings and mocks), time-series charts for the last 30 minutes (requests per minute, error rate, average latency), and per-domain breakdowns of mappings and mocks. Request-related stats and charts require logging to be enabled; domain health stats require health checks to be enabled and the proxy to be running.

### HTTPS setup

1. Open **Settings** and enable **Enable HTTPS (SSL termination)**.
2. Click **Install & Trust CA Certificate** and follow the system prompt.
3. Restart the proxy.
4. Enable the **HTTPS** toggle on any mapping whose backend speaks HTTPS.

> The HTTPS toggle on a mapping controls whether Saeng connects to the *backend* using HTTPS — not whether the local domain is served over HTTPS. Global HTTPS must be enabled in Settings for the browser-to-proxy leg to use TLS.

### Request log

The **Log** view shows a live list of requests proxied through Saeng. Use the filter tabs above the log to narrow entries by request type (WebSocket, JSON, Fetch/XHR, document, CSS, JS, font, image, manifest, WASM, GraphQL, and more). Click **Pause** to hold the list still while you read it; new requests are still recorded and appear when you click **Resume**. Enable **Log headers** and/or **Log bodies** in Settings to capture request/response headers and bodies (up to 64 KB each) — off by default since they can contain sensitive data. When enabled, each entry can be expanded to inspect the captured details. Use **Export HAR** to save the current log as a `.har` file for use with browser dev tools or other HTTP debugging tools.

### Health checks

Enable **Backend health checks** in Settings to have Saeng periodically ping each enabled mapping's `host:port` while the proxy is running. A status icon next to each domain in the mappings table shows whether the backend is reachable (a check mark when it's up, a cross when it's down, a dash while the first check is pending); hover over it or focus it with the keyboard to see the latency or error. The check interval and timeout are configurable in Settings.

### Mocks

Enable **mocking** on a mapping (in the mapping's edit form), then add mock rules in the **Mocks** view. Each mock matches requests for that domain by HTTP method and a path pattern (a regular expression matched against the request path, without the query string) and returns a canned status code, headers, and body instead of forwarding the request to the backend. The first matching rule wins. Mocking applies to HTTP and HTTPS requests, but not WebSocket upgrades or raw HTTPS tunnels. Every mocked response includes an `X-Saeng-Mock: true` header. Mocked requests are flagged with a "MOCK" badge in the request log. Mocks can be exported/imported as JSON, matched up by domain.

A mock can also require extra **conditions** to match: a request header, query parameter, or the request body, checked against an operator (`equals`, `contains`, `regex`, or `exists`). All conditions on a mock must match for it to apply, letting you set up multiple rules for the same method/path that respond differently based on the request.

Mock bodies support **template variables** that are rendered at request time using `{{name}}` syntax. Available variables: `{{timestamp}}` (epoch ms), `{{isodate}}` (ISO 8601), `{{uuid}}` (random UUID), `{{request.method}}`, `{{request.path}}`, `{{request.url}}`, `{{request.body}}`, `{{request.host}}`, `{{request.header.<name>}}`, and `{{match.<N>}}` (capture groups from the path pattern regex). Unrecognized variables are left as-is.

Each mock can also specify a **response delay** (0–30 000 ms) to simulate network latency or slow backends.

### Icon mode

Choose where the Saeng icon appears via the **Icon Mode** setting in Settings:

* **Both** (default) — the app appears in the system tray/menu bar and the dock/taskbar.
* **Tray only** — the app runs in the system tray/menu bar only; the dock/taskbar icon is hidden (macOS).
* **Dock only** — the app appears in the dock/taskbar only; no system tray icon. Closing the window quits the app since there is no tray to keep it alive.

## Documentation

Full documentation lives in [`docs/`](./docs/README.md), and the same docs are built into the app under **Help** in the sidebar:

* **Using Saeng** — [Mappings](./docs/Mappings.md), [Mocks](./docs/Mocks.md), [Logs](./docs/Logs.md), [Dashboard](./docs/Dashboard.md), [Settings](./docs/Settings.md), [Privacy](./docs/Privacy.md)
* **Platform setup** — [macOS](./docs/Mac.md), [Windows](./docs/Windows.md), [Linux](./docs/Linux.md)
* **Errors and troubleshooting** — [Errors](./docs/Errors.md), [Troubleshooting](./docs/Troubleshooting.md)
* **Framework guides** — [General](./docs/Frameworks.md), [Angular](./docs/frameworks/Angular.md), [Django](./docs/frameworks/Django.md), [.NET](./docs/frameworks/DotNet.md), [Express.js](./docs/frameworks/Express.md), [Jekyll](./docs/frameworks/Jekyll.md), [Laravel](./docs/frameworks/Laravel.md), [Next.js](./docs/frameworks/NextJS.md), [Phoenix](./docs/frameworks/Phoenix.md), [React](./docs/frameworks/React.md), [Ruby on Rails](./docs/frameworks/Rails.md), [Vite](./docs/frameworks/Vite.md), [Vue.js](./docs/frameworks/Vue.md), [webpack-dev-server](./docs/frameworks/Webpack.md)

## Development

See [DEVELOPMENT.md](./DEVELOPMENT.md)

## Contributing

* [Contributing guide](./CONTRIBUTING.md)
* [Security policy](./SECURITY.md) — how to report a vulnerability privately
* [Accessibility](./ACCESSIBILITY.md) — our accessibility goals, known limitations, and how to report a barrier

## License

MIT © [David Freerksen](https://github.com/dfreerksen)
