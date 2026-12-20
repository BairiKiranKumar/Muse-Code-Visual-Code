# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [3.0.0] - Unreleased

- E1: Marketplace metadata (publisher, author, repository, bugs) and **Muse Code: Send Feedback**.
- E2: Marketplace README with recorded panel screenshots, modes contract, privacy and limits.

### Security

- F0: Restrict `museCode.executablePath` to machine scope, refuse relative paths, and ignore workspace-level overrides (B1).
- F1: Move extension sources from `source/` to repository root; stop tracking VSIX artifacts.
- F2: Split chat controller and host manager into `src/chat/` and `src/host/` modules under 400 lines each.
- F3: Add typed panel/extension protocol with runtime validation on both sides.
- F4: ESLint flat config, extension `checkJs`, and unified `npm run check`.
- F5: Bundle extension host entry to `dist/extension.js`; ship hook and vendor separately.
- F6: Fake Muse host, Playwright panel harness, and VS Code activation test (Playwright justifies real browser coverage of the built panel).
- F7: GitHub Actions CI on Windows, macOS and Linux; Dependabot; CodeQL.