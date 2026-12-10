# Accessibility

Saeng is a tool for developers, and developers use screen readers, screen magnifiers, keyboard-only setups, high-contrast themes, and many other ways of working. We want everyone to be able to install Saeng, set up mappings and mocks, read the request log, and contribute to the project — whatever device, input method, or assistive technology they use.

This document explains what we're aiming for, what contributors are asked to check, how to report a barrier, and the barriers we already know about.

## Priorities

- **Accessibility target:** We work toward [WCAG 2.2 Level AA](https://www.w3.org/TR/WCAG22) for the Saeng app window and its documentation. This target guides our work but is not a claim of verified conformance. Saeng has not had a formal accessibility evaluation.
- **Keyboard support** — every control in the app (sidebar, tables, toggles, modals, filter tabs, settings) should be reachable and operable with a keyboard alone, with a visible focus indicator and a logical tab order.
- **Screen reader support** — the app uses semantic HTML, a logical heading structure, and labelled controls so it can be used with VoiceOver, NVDA, JAWS, Narrator, and Orca.
- **Not relying on color** — status such as backend health, errors, and enabled/disabled state should be available as text, not only as a color.
- **Readable content** — the docs (on GitHub and in the in-app **Help** view) use plain language, descriptive link text, sufficient color contrast in both light and dark themes, real lists and headings, and meaningful alternative text.
- **Zoom** — the app can be zoomed with Cmd/Ctrl and + or −. At 150% zoom and above, the sidebar collapses to icons (their names are still read by screen readers and shown as tooltips) so the main content keeps its space.
- **Languages** — the app is translated into 21 languages. It sets the interface language on the page so assistive technology pronounces it correctly, and switches to a right-to-left layout for Arabic. The Help docs are English-only and are marked as English so they are still read correctly when the app is in another language.

## Contributor expectations

If you are contributing code or docs, please follow these guardrails so we don't make Saeng harder to use:

- **Testing UI changes**
  - Run an automated check on the screens you changed. Start the app with `npm start`, open DevTools (View → Toggle Developer Tools), and run an axe scan, for example with the [axe-core](https://github.com/dequelabs/axe-core) script or the axe DevTools extension. Fix new violations, or explain in the PR why one can't be fixed.
  - Check both the light and dark themes.
  - Do at least one keyboard-only pass on any change involving interactive UI:
    - Tab order is logical (no jumps, no traps, reaches all interactive controls).
    - A visible focus indicator is always present and has sufficient contrast.
    - All actions work by keyboard (Tab/Shift+Tab, Enter, Space, arrow keys where expected, Escape to close modals).
    - Focus moves into a modal when it opens, stays there while it is open, and returns to the control that opened it when it closes.
  - Spot-check screen reader behavior for new components or significant changes:
    - You can navigate by headings and landmarks.
    - Controls have clear accessible names that match their purpose. Icon-only buttons need an `aria-label`.
    - Custom controls expose their role and state (checked, expanded, selected, disabled).
    - Tables have header cells, and lists use real list elements.
    - Dynamic updates (toasts, validation errors, proxy start/stop, new log entries where relevant) are announced without stealing focus.
    - Reading order is logical.
  - Zoom the app to 200% (Cmd/Ctrl and +) and shrink the window to its narrowest size. Content should still be usable without losing information.
  - If the change affects layout, also check it with Arabic selected in **Settings** (right-to-left).
  - If the change shows state with color (a selected item, an on/off control), check it in a forced-colors mode such as Windows High Contrast. In DevTools you can emulate this under **Rendering → Emulate CSS media feature forced-colors**. Add rules to `src/renderer/scss/_forced-colors.scss` if the state disappears.
  - New animations should respect the reduce-motion setting (DevTools: **Rendering → Emulate CSS media feature prefers-reduced-motion**).
- **User-facing text**
  - Every new string, including `aria-label` text and tooltips, goes into `src/i18n/locales/en.json` and every other locale file. Don't hard-code English in components.
- **Documentation**
  - Use a logical heading hierarchy (do not skip levels).
  - Use real list elements and real headings, not text formatted to look like them.
  - Use unique, descriptive link text (avoid "click here" or "read more").
  - Give images meaningful alternative text. The [W3C alt decision tree](https://www.w3.org/WAI/tutorials/images/decision-tree/) helps. For screenshots, describe what the screenshot shows.
  - For complex images or diagrams, include a text alternative nearby.
  - For tables, provide column headers.
  - Don't use color as the only way to convey meaning.
- **Pull requests**
  - For user-facing changes, say in the PR description which of the checks above you ran (for example, "keyboard pass, axe scan in light and dark, VoiceOver spot-check").
  - CI does not run automated accessibility checks yet, so these manual checks are the main safeguard.

## Reporting accessibility issues

If you run into an accessibility barrier in Saeng, please let us know. We treat accessibility reports as expertise, not complaints.

1. **Open an issue** using the [accessibility issue template](https://github.com/dfreerksen/saeng/issues/new?template=accessibility.yml). If you'd rather not use the form, a regular issue or a [GitHub Discussion](https://github.com/dfreerksen/saeng/discussions) is fine too.
2. Include, when possible:
   - What you were trying to do and what went wrong.
   - Where in Saeng it happened (for example, Mappings, Add Mapping, Mocks, Log, Settings, Help, or the tray menu).
   - Steps to reproduce.
   - Your Saeng version (shown under **About**), operating system, and assistive technology, with versions.
   - A screen recording or screenshot, if you're comfortable sharing one.
   - How much it affects you, using the [severity levels](#severity) below, if you know. You don't have to choose one.

You never need to tell us about a diagnosis or any other personal information.

### Severity

The maintainer assigns or confirms severity during triage. Reporters don't need to.

- **Critical:** Prevents you from completing a core task (for example, you cannot add a mapping or start the proxy).
- **Serious:** Significant difficulty, but a workaround exists.
- **Moderate:** Annoying or inconsistent, but you can still get things done.
- **Minor:** Small issue with minimal impact on usability.

### How we respond

- We will acknowledge the report promptly and respectfully.
- We will not ask you to disclose a diagnosis or other personal information.
- We will explain next steps, known limitations, and anything the fix depends on (for example, an upstream issue in Electron, Bootstrap, or Chart.js).
- Where possible, we will suggest a workaround while a fix is in progress.
- We will post updates on the issue when its status or expected timeline changes.
- We may ask you to confirm that a fix resolves the barrier before closing the issue.
- We will thank you for helping improve Saeng.

### Resolution expectations

Saeng is maintained by one person, so these are targets rather than guarantees. Accessibility issues are prioritized alongside other bugs by severity, and these targets start once an issue has been triaged:

- **Critical:** Fix in the next release, aiming for within 30 days.
- **Serious:** Aim to fix within 60 days.
- **Moderate:** Aim to fix within 90 days.
- **Minor:** Fixed as time allows, usually alongside related work.

If we can't meet a target, we will say so on the issue, share any workaround, and give a revised estimate.

## Ownership and maintenance

Accessibility is owned by the project maintainer, [David Freerksen (@dfreerksen)](https://github.com/dfreerksen).

The maintainer is responsible for:

- Triaging accessibility reports.
- Tracking accessibility work and known barriers, including keeping the [Known limitations](#known-limitations) section current.
- Reviewing pull requests for accessibility regressions.
- Reviewing this document at least once a year, or whenever Saeng's supported platforms change.

## Supported environments

Saeng is a desktop app built with Electron, which bundles its own copy of Chromium, so the web browser you use doesn't affect how the app window behaves.

- **macOS** on Apple Silicon (Intel Macs are not supported).
- **Windows** (installed with the NSIS installer).
- **Linux** (AppImage and `.deb`).

Screen readers we aim to support:

- **macOS:** VoiceOver.
- **Windows:** NVDA, JAWS, and Narrator.
- **Linux:** Orca. Electron's support for Linux accessibility APIs is more limited than on macOS and Windows, so Orca support is best-effort.

Saeng has not yet been tested end-to-end with each of these screen readers. If you use one of them with Saeng, we'd love to hear how it goes, whether it works well or not.

The system tray and menu bar icon and its menu are drawn by the operating system, so their accessibility depends on your OS and desktop environment. Everything the tray menu does can also be done from the main window.

## Known limitations

- **Help docs are English-only.** The in-app Help is not translated, though the rest of the app is.
- **Not yet tested with screen readers.** The app's controls, forms, dialogs, status icons, notifications and charts have been reviewed in code and given accessible names, but Saeng hasn't yet been checked end-to-end with VoiceOver, NVDA, JAWS, Narrator or Orca. There are likely barriers we haven't found.

Please [open an accessibility issue](https://github.com/dfreerksen/saeng/issues/new?template=accessibility.yml) if you find a barrier that isn't listed here.

## Feedback

Accessibility is an ongoing practice, not a one-time fix. If you have suggestions for improving this document or how Saeng handles accessibility, please open an issue or a pull request. Thank you for helping make Saeng usable by everyone.
