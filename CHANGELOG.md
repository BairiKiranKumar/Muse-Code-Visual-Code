# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [3.0.0] - Unreleased

### Security

- F0: Restrict `museCode.executablePath` to machine scope, refuse relative paths, and ignore workspace-level overrides (B1).
- F1: Move extension sources from `source/` to repository root; stop tracking VSIX artifacts.
- F2: Split chat controller and host manager into `src/chat/` and `src/host/` modules under 400 lines each.
- F3: Add typed panel/extension protocol with runtime validation on both sides.
- F4: ESLint flat config, extension `checkJs`, and unified `npm run check`.
- F5: Bundle extension host entry to `dist/extension.js`; ship hook and vendor separately.
- F6: Fake Muse host, Playwright panel harness, and VS Code activation test (Playwright justifies real browser coverage of the built panel).
- F7: GitHub Actions CI on Windows, macOS and Linux; Dependabot; CodeQL.

### Connection and usage (Lane B)

- B-1: Connect on `onStartupFinished` with `museCode.connectOnStartup`, remembered usage in the status bar, and queued sends while connecting (B6).
- B-2: Folder trust is a panel card (`trustCard`); unknown folders start without `--trust-workspace` (B7).
- B-3: Host connection state machine with timeouts, reconnect backoff, and mid-turn stop message (B8).
- B-4: Usage pipeline per 5.3 with `usageViewModel`, `observedAtMs`, and CLI `reason` preserved (B10, B11).
- B-5: Recheck CLI install/sign-in when the terminal closes or the window regains focus (B14).
- B-6: Chat workspace root pinning, debounced visible-only status posts, and `extensionKind: workspace` (B17, B18).