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

### Panel

- D-1: React error boundaries around the panel, each transcript entry and each approval card, with Reload panel and Copy details (B9).
- D-2: Selector-based store, transcript index, batched history load, per-block Markdown updates, content-visibility, HTML skeleton, and harness performance targets (B18, 6.8).
- D-4: VS Code theme token mapping, HC light/dark class handling, theme screenshots, axe color-contrast (6.5, B20). Adds `@axe-core/playwright` for automated a11y checks.
- D-7: WCAG-oriented panel a11y, approval focus guard (B5), screen-reader announcements, NVDA checklist doc (6.6).
- D-8: Responsive layout checks and screenshots at 6.7 sizes; model picker moves into + menu below 340 px.
- D-9: About view in More menu with identity.json content and extension-gated external links (section 7).