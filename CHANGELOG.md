# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.33.1] - 2026-12-26

### Changed

- Links, the current view and the selected tab are easier to read in the dark theme
- Inline code, such as mock path patterns, now uses the app's own colors in both themes
- The sidebar is slightly wider when expanded

### Fixed

- Error notifications now show in red instead of without color
- The app could stay hidden behind the loading screen at launch if its data loaded before the first paint
- Incorrect colors in some places caused by invalid theme color values
- Spacing in the About window's technology logos

[1.33.1]: https://github.com/dfreerksen/saeng/releases/tag/v1.33.1

## [1.33.0] - 2026-12-10

### Added

- Collapsible sidebar that shows icons only, with tooltips for each item; your choice is remembered, and the sidebar collapses automatically when the window is zoomed to 150% or more
- Pause button in the request log that freezes the list so rows don't move while you read them, with a count of new requests that arrived meanwhile
- Text summaries of the Dashboard charts for screen readers
- The window title now shows the current view
- An explanation of why a mock is disabled when its mapping is turned off
- An accessibility guide for contributors and an accessibility issue template

### Changed

- Better keyboard and screen reader support throughout: dialogs keep focus inside and return it when closed, every control and form field has a label, the current view and selected items are announced, and search and filter results in the Log and Help views are announced
- Mapping health status uses a different icon for each state, so it isn't shown by color alone
- Higher contrast for text, icons and focus outlines in both light and dark themes, plus support for Windows high-contrast (forced colors) mode and the reduced-motion setting
- Tooltips stay open while you move the pointer onto them, and Escape closes a tooltip without also closing the dialog behind it
- Error notifications stay until dismissed, and all notifications now appear at the top centre so they don't cover dialog buttons
- Starting or stopping the proxy from the tray menu now shows a notification in the app window

[1.33.0]: https://github.com/dfreerksen/saeng/releases/tag/v1.33.0

## [1.32.0] - 2026-12-09

### Added

- Mappings with an invalid domain (for example from a hand-edited `config.json`) are now flagged with a warning icon in the Mappings view
- Linux install instructions for AppImage and `.deb` packages

### Changed

- Smaller downloads: packaged builds now ship a minified renderer and only the files the app needs at runtime

### Fixed

- On Windows, trusting or removing the CA certificate now reports an error when `certutil` fails, instead of always reporting success
- A malformed host or port in a proxied request now gets a `400` response instead of crashing the app
- A request that would loop back through Saeng (for example a `Host` pointing at the proxy itself) is now stopped with `508 Loop Detected` instead of being forwarded forever

### Security

- Mapping domains are validated (only `.local`, `.test`, `.localhost`, `.self`, `.co.local` and `.co.test` names) and escaped when written into the PAC file, so a domain can't inject code into it or route a real public site through Saeng
- Saeng only issues HTTPS certificates for domains you've mapped and enabled, so other local programs can't make it mint trusted certificates for arbitrary sites
- On Windows, the CA certificate path is passed to the elevated `certutil` command safely, so unusual characters in a user folder name can't break or inject into it
- Links opened from the app only open `http:`/`https:` URLs in your browser, and the app window can't be navigated away from Saeng's own pages
- The packaged app has Electron fuses set so it can't be used to run arbitrary code with Saeng's permissions, and only loads its own integrity-checked code

[1.32.0]: https://github.com/dfreerksen/saeng/releases/tag/v1.32.0

## [1.31.0] - 2026-11-07

### Fixed

- HTTPS certificates for local domains now name Saeng's CA in their Authority Key Identifier. They were written with an empty one, which RFC 5280 doesn't allow and which browsers may reject as `NET::ERR_CERT_AUTHORITY_INVALID`. Certificates saved by earlier versions, and any no longer signed by the current CA, are replaced automatically the next time the domain is used; there's no need to regenerate or re-trust the CA
- New CA certificates get a random serial number instead of always `01`, so a regenerated CA can't be mistaken for an old one still in a trust store. Per-domain certificates' random serial numbers are now always positive, as RFC 5280 requires

[1.31.0]: https://github.com/dfreerksen/saeng/releases/tag/v1.31.0

## [1.30.0] - 2026-10-21

### Security

- Saeng now requires Electron 44.9.1 or later, which rejects the compromised [eMudhra intermediate CA](https://emudhra.we-have-a-problem.com/) certificates. Releases v1.28.0 and later already shipped with a fixed Electron; if you're on v1.27.1 or earlier, update. Saeng's own local certificate authority isn't affected, so there's no need to regenerate or re-trust it

[1.30.0]: https://github.com/dfreerksen/saeng/releases/tag/v1.30.0

## [1.29.0] - 2026-10-20

### Added

- In-app Help view (new sidebar item) that renders Saeng's documentation offline, with search, grouped articles, and Back navigation between linked pages
- Troubleshooting guide and expanded error reference
- Framework setup guides for Angular, Django, .NET, Express, Jekyll, Laravel, Next.js, Phoenix, Rails, React, Vite, Vue, and Webpack

[1.29.0]: https://github.com/dfreerksen/saeng/releases/tag/v1.29.0

## [1.28.0] - 2026-10-20

### Removed

- Intel (x64) macOS builds. The macOS app is now built for Apple Silicon (arm64) only; Intel Mac users can keep using v1.27.1 or earlier

[1.28.0]: https://github.com/dfreerksen/saeng/releases/tag/v1.28.0

## [1.27.1] - 2026-09-11

### Fixed

- When a client connects directly through the HTTP proxy (via `http_proxy`/`https_proxy` env vars) and requests a domain with no mapping — or a disabled mapping — the proxy now relays the request straight to its real destination instead of returning a 502

[1.27.1]: https://github.com/dfreerksen/saeng/releases/tag/v1.27.1

## [1.27.0] - 2026-09-11

### Added

- Configurable HTTP proxy port (default 8282) — set a fixed, persistent port instead of an OS-assigned one, so `curl`/scripts that don't honour the OS auto-proxy can rely on a stable address
- New "CLI Access" settings section with copyable `http_proxy`/`https_proxy` env var snippets, CA bundle path exports, and an example `curl` command
- Privacy documentation describing what stays local and the only external network call Saeng makes (the periodic GitHub release check)

### Changed

- Loading screen now fades out smoothly into the app instead of disappearing abruptly

[1.27.0]: https://github.com/dfreerksen/saeng/releases/tag/v1.27.0

## [1.26.0] - 2026-07-19

### Changed

- Window size is now saved as you resize (not just on close), so it survives a crash or force-quit
- Mock body-condition matching now caps buffering at 1 MB per request, so very large uploads no longer get fully buffered in memory when checking mock conditions

### Fixed

- CA and per-domain HTTPS certificates are now generated off the main thread, preventing the app from freezing briefly on first launch or first HTTPS request to a new domain
- Raw HTTPS tunnel replay now writes multi-value headers as separate lines instead of losing all but one value
- Update checks no longer hang indefinitely if GitHub is unreachable — they now time out after 10 seconds
- An invalid `colorMode` value in the settings store now falls back to `auto` instead of being left as-is

[1.26.0]: https://github.com/dfreerksen/saeng/releases/tag/v1.26.0

## [1.25.1] - 2026-07-17

### Fixed

- Fixed mappings not resolving while a VPN (e.g. ExpressVPN) was connected — the proxy now applies to the VPN's tunnel interface, since macOS treats it as the primary network service

[1.25.1]: https://github.com/dfreerksen/saeng/releases/tag/v1.25.1

## [1.25.0] - 2026-07-11

### Added

- Loading indicator while the app is starting up
- "No data yet" message on Dashboard charts instead of an empty graph when there are no requests
- In-app confirmation modals in place of native browser confirmation dialogs for destructive actions
- Modals can now be closed by pressing Esc
- Domain group counts shown in the Mappings/Mocks table group headers

### Changed

- Mocks table now uses the same status badge style as the Log view
- Dashboard stat cards wrap more gracefully on narrow windows
- Log table columns use fixed widths for a more consistent layout

### Fixed

- Fixed a couple of bugs where tooltips would stop working

[1.25.0]: https://github.com/dfreerksen/saeng/releases/tag/v1.25.0

## [1.24.0] - 2026-07-02

### Added

- Condition-based mocking — mock rules can now require extra header, query, or body conditions (equals/contains/regex/exists) to all match before the rule applies

[1.24.0]: https://github.com/dfreerksen/saeng/releases/tag/v1.24.0

## [1.23.0] - 2026-07-02

### Added

- Path Rewrite option per Mapping — strip or replace a path prefix before forwarding requests to the backend

### Changed

- Preload images so they load faster

[1.23.0]: https://github.com/dfreerksen/saeng/releases/tag/v1.23.0

## [1.22.0] - 2026-07-01

### Added

- "Convert to Mock" button in the request log details view — instantly create a pre-filled mock rule from a captured request/response

[1.22.0]: https://github.com/dfreerksen/saeng/releases/tag/v1.22.0

## [1.21.0] - 2026-06-30

### Added

- `.self` domain suffix option
- Query Params tab in the request log details view
- Full domain example in the Mapping modal

### Fixed

- Modals no longer close accidentally when a text selection drag ends on the backdrop

[1.21.0]: https://github.com/dfreerksen/saeng/releases/tag/v1.21.0

## [1.20.0] - 2026-06-29

### Added

- Dashboard view with stat cards, time-series charts, and per-domain group breakdowns (opt-in via Settings)
- Icons on section titles in the sidebar

[1.20.0]: https://github.com/dfreerksen/saeng/releases/tag/v1.20.0

## [1.19.0] - 2026-06-28

### Added

- Search/filter input in the request log view

[1.19.0]: https://github.com/dfreerksen/saeng/releases/tag/v1.19.0

## [1.18.0] - 2026-06-25

### Changed

- Improved renderer performance with memoized callbacks and computed values
- Enhanced About window with platform-specific credits, website, and product name

[1.18.0]: https://github.com/dfreerksen/saeng/releases/tag/v1.18.0

## [1.17.0] - 2026-06-25

### Added

- Mock response delay (`delayMs`) to simulate slow or flaky backends (0–30000 ms per rule)

[1.17.0]: https://github.com/dfreerksen/saeng/releases/tag/v1.17.0

## [1.16.0] - 2026-06-24

### Added

- Mock response body templates with dynamic variables (`{{request.method}}`, `{{request.url}}`, `{{request.path}}`, `{{timestamp}}`, `{{uuid}}`, `{{statusCode}}`)

[1.16.0]: https://github.com/dfreerksen/saeng/releases/tag/v1.16.0

## [1.15.2] - 2026-06-23

### Fixed

- Fix app initialization failing in production builds (blank mappings, settings, and locale on launch)

[1.15.2]: https://github.com/dfreerksen/saeng/releases/tag/v1.15.2

## [1.15.1] - 2026-06-23

### Fixed

- Fix error on boot

[1.15.1]: https://github.com/dfreerksen/saeng/releases/tag/v1.15.1

## [1.15.0] - 2026-06-21

### Added

- Icon mode setting to control where the app icon appears: tray only, dock/taskbar only, or both
- Dedicated tray icons per platform (template images on macOS, .ico on Windows, .png on Linux)
- About panel icon

[1.15.0]: https://github.com/dfreerksen/saeng/releases/tag/v1.15.0

## [1.14.0] - 2026-06-20

### Changed

- Improved request log view
- About modal improvements
- Mock regex help button moved inside the modal
- Renamed title bar component

[1.14.0]: https://github.com/dfreerksen/saeng/releases/tag/v1.14.0

## [1.13.1] - 2026-06-19

### Changed

- Windows installer is no longer code-signed

[1.13.1]: https://github.com/dfreerksen/saeng/releases/tag/v1.13.1

## [1.13.0] - 2026-06-19

### Changed

- New app logo
- UI styles updated to more closely match Bootstrap
- Windows installer is now code-signed

[1.13.0]: https://github.com/dfreerksen/saeng/releases/tag/v1.13.0

## [1.12.0] - 2026-06-18

### Added

- Request log now has filter tabs to narrow entries by type (HTTP, HTTPS, WebSocket, JSON, XHR, document, CSS, JS, font, image, and more)
- Proxy status indicator now includes start and stop controls
- New translations: Italian, Dutch, Polish, Turkish, Indonesian, and Swedish

### Changed

- Mock responses always include the `X-Saeng-Mock: true` response header

[1.12.0]: https://github.com/dfreerksen/saeng/releases/tag/v1.12.0

## [1.11.0] - 2026-06-13

### Changed

- Color theme now more closely matches native macOS system colors
- SSL certificate settings now show OS-specific labels (Finder, Explorer, File Manager) and trust-store instructions for Linux

[1.11.0]: https://github.com/dfreerksen/saeng/releases/tag/v1.11.0

## [1.10.1] - 2026-06-13

### Changed

- Mock rules for a disabled mapping are now shown as read-only in the Mocks view
- Automatic update check now runs every 6 hours instead of once a day

[1.10.1]: https://github.com/dfreerksen/saeng/releases/tag/v1.10.1

## [1.10.0] - 2026-06-12

### Added

- Mock response rules: return a canned status code, headers, and body for requests matching a method and path pattern, without hitting the backend
- New "Mocks" view to add, edit, remove, export, and import mock rules, with a path-pattern regex help reference
- Per-mapping "Enable mocking for this domain" toggle to control whether mock rules apply
- Request log shows a "MOCK" badge for mocked responses, and HAR exports mark them with `_mocked: true`

[1.10.0]: https://github.com/dfreerksen/saeng/releases/tag/v1.10.0

## [1.9.0] - 2026-06-11

### Added

- Live request log can optionally capture request/response headers and bodies (up to 64 KB each), viewable in an expandable details row per entry
- Export the request log as a HAR file for use with browser dev tools or other HTTP debugging tools
- Window size is now remembered between launches

[1.9.0]: https://github.com/dfreerksen/saeng/releases/tag/v1.9.0

## [1.8.0] - 2026-06-11

### Added

- Custom request/response headers per mapping, for injecting CORS headers, auth tokens, or other headers during local development

[1.8.0]: https://github.com/dfreerksen/saeng/releases/tag/v1.8.0

## [1.7.0] - 2026-06-11

### Added

- Automatic update check that periodically polls GitHub for newer releases, showing an "Update Available" badge in the titlebar that links to the release on GitHub

[1.7.0]: https://github.com/dfreerksen/saeng/releases/tag/v1.7.0

## [1.6.1] - 2026-06-11

### Changed

- Reorganized translation keys for consistency and completeness across all 15 supported languages
- Mappings table now sorts wildcard (`*`) subdomain entries after named/numeric subdomains within each domain group

### Fixed

- Copying a wildcard mapping's domain now copies the base domain (e.g. `myapp.local`) instead of the literal `*.myapp.local`

[1.6.1]: https://github.com/dfreerksen/saeng/releases/tag/v1.6.1

## [1.6.0] - 2026-06-10

### Added

- Optional health checks for backend mappings — periodically probes each enabled mapping's host and port, showing a live status indicator (up/down) in the mappings table, with configurable check interval and timeout in Settings

[1.6.0]: https://github.com/dfreerksen/saeng/releases/tag/v1.6.0

## [1.5.0] - 2026-06-09

### Added

- Mappings table now groups entries by base domain, with a group-level toggle to enable/disable all mappings in a group at once

### Changed

- Domain and subdomain inputs are automatically lowercased

### Removed

- The optional "Label" field for mappings (superseded by domain grouping)

[1.5.0]: https://github.com/dfreerksen/saeng/releases/tag/v1.5.0

## [1.4.0] - 2026-06-09

### Added

- Subdomain wildcard support — a single mapping now covers all subdomains of a configured domain

[1.4.0]: https://github.com/dfreerksen/saeng/releases/tag/v1.4.0

## [1.3.1] - 2026-06-08

### Added

- Add `/release` command to streamline cutting releases

### Changed

- Document the release process in the README

[1.3.1]: https://github.com/dfreerksen/saeng/releases/tag/v1.3.1

## [1.3.0] - 2026-06-08

### Added

- Added import/export of Mappings 

[1.3.0]: https://github.com/dfreerksen/saeng/releases/tag/v1.3.0

## [1.2.1] - 2026-06-07

### Changed

- Add reason for error to log when error happens

[1.2.1]: https://github.com/dfreerksen/saeng/releases/tag/v1.2.1

## [1.2.0] - 2026-06-07

### Added

- Request Log

[1.2.0]: https://github.com/dfreerksen/saeng/releases/tag/v1.2.0

## [1.1.0] - 2026-05-25

### Changed

- Switch to React

[1.1.0]: https://github.com/dfreerksen/saeng/releases/tag/v1.1.0

## [1.0.0] - 2026-05-24

### Added

- First release

[1.0.0]: https://github.com/dfreerksen/saeng/releases/tag/v1.0.0
