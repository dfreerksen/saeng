# Contributing

[fork]: https://github.com/dfreerksen/saeng/fork
[pr]: https://github.com/dfreerksen/saeng/compare
[issues]: https://github.com/dfreerksen/saeng/issues
[discussions]: https://github.com/dfreerksen/saeng/discussions

Hi there! We're thrilled that you'd like to contribute to Saeng. Your help is essential for keeping it great.

Contributions to this project are [released to the public under the project's license](https://docs.github.com/en/site-policy/github-terms/github-terms-of-service#6-contributions-under-repository-license), the [MIT License](LICENSE.md).

## Before you start

- **Bugs and feature requests:** check the [existing issues][issues] first, then open a new one using the bug report or feature request template.
- **Accessibility barriers:** use the accessibility issue template. See [Reporting accessibility issues](ACCESSIBILITY.md#reporting-accessibility-issues) for what to include.
- **Security vulnerabilities:** don't open a public issue. Follow the [security policy](SECURITY.md) instead.
- **Questions and ideas:** start a thread in [GitHub Discussions][discussions].
- **Significant changes:** open an issue before starting so we can agree on the approach before you put in the work.

## Setting up your environment

Saeng is an Electron app with a React renderer. You'll need Node `>=24.23.0` and npm `>=11.6.2` (the repo includes an `.nvmrc`). The [development guide](DEVELOPMENT.md) covers prerequisites, project structure, build steps, and debugging tips in detail.

```bash
nvm install
nvm use
npm install
npm start
```

## Submitting a pull request

1. [Fork][fork] and clone the repository.
2. Create a new branch: `git checkout -b my-branch-name`
3. Make your change.
4. Run the linters and tests and make sure they pass. CI runs both on every pull request.

   ```bash
   npm run lint
   npm run test:run
   ```

5. If your change touches the UI or the docs, follow the [accessibility contributor expectations](ACCESSIBILITY.md#contributor-expectations).
6. Add an entry to [CHANGELOG.md](CHANGELOG.md) under `## [Unreleased]`.
7. Push to your fork and [submit a pull request][pr], filling out the pull request template.
8. Pat yourself on the back and wait for your pull request to be reviewed and merged.

Here are a few things you can do that will increase the likelihood of your pull request being accepted:

- Keep your change as focused as possible. If there are multiple changes you would like to make that are not dependent upon each other, submit them as separate pull requests.
- Follow the existing code style: ESM modules throughout (except `preload.cjs`, which Electron requires to be CommonJS), no unnecessary comments, and no abstractions beyond what the change needs. Linting rules live in [eslint.config.mjs](eslint.config.mjs) and [stylelint.config.mjs](stylelint.config.mjs).
- Add or update tests in `tests/`, mirroring the layout of `src/`.
- Update the documentation in `docs/` when behavior changes. Those files also appear in the app's built-in **Help** view.
- Put every new user-facing string, including `aria-label` text and tooltips, in `src/i18n/locales/en.json` and all 20 other locale files, with real translations. See [i18n in the development guide](DEVELOPMENT.md#i18n).
- If you add, rename, or remove an IPC channel, keep `main.js`, `preload.cjs`, and the renderer in sync. See [IPC changes in the development guide](DEVELOPMENT.md#ipc-changes).
- Write a [good commit message](https://tbaggery.com/2008/04/19/a-note-about-git-commit-messages.html): imperative mood, subject line under 72 characters. For example, `Add WebSocket timeout handling` rather than `Added timeout` or `Fixes stuff`.

## Resources

- [Saeng development guide](DEVELOPMENT.md)
- [Saeng accessibility statement](ACCESSIBILITY.md)
- [How to Contribute to Open Source](https://opensource.guide/how-to-contribute/)
- [About pull requests on GitHub](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/proposing-changes-to-your-work-with-pull-requests/about-pull-requests)
- [GitHub Docs](https://docs.github.com)
