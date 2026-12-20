# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [3.0.0] - Unreleased

### Security

- A1: Open-from-chat paths must resolve inside workspace folders after `realpath`; block UNC/device paths and confirm opens outside the workspace (B15).
- A2: Write Muse `settings.json` only when content changes; keep the first backup and preserve mode and unknown keys (B16).
- A3: Remove legacy `muse-local.muse-code` review hooks; uninstall and settings link use `identity.json` extension ID.
- A4: Per-record checkpoint files with 30-day and 200 MB limits, owner permissions, migration, and Delete Checkpoints command (B19).
- A5: Redact secrets, home paths, and account identifiers from the output channel; constant-time token checks on local servers.
- A6: Add `SECURITY.md` with reporting contact, supported versions, and a code-backed threat model.
- F0: Restrict `museCode.executablePath` to machine scope, refuse relative paths, and ignore workspace-level overrides (B1).
- F1: Move extension sources from `source/` to repository root; stop tracking VSIX artifacts.
- F2: Split chat controller and host manager into `src/chat/` and `src/host/` modules under 400 lines each.
- F3: Add typed panel/extension protocol with runtime validation on both sides.
- F4: ESLint flat config, extension `checkJs`, and unified `npm run check`.
- F5: Bundle extension host entry to `dist/extension.js`; ship hook and vendor separately.
- F6: Fake Muse host, Playwright panel harness, and VS Code activation test (Playwright justifies real browser coverage of the built panel).
- F7: GitHub Actions CI on Windows, macOS and Linux; Dependabot; CodeQL.