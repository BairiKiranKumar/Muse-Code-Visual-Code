# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [1.0.0] - Unreleased

Muse Code Panel (Unofficial) 1.0.0 is the first public release: a VS Code front end for the Muse Code CLI you already run, independent and not made or endorsed by Meta. This release is meant to be the first Marketplace listing: permission modes that match their labels, usage when Meta sends it, file rewind, recovery from failures, and an original mark.

Lanes still add lines below this summary. Foundation work (F0–F7) is listed under Security.

- P1: Sign in and sign out from the panel via `account/loginStart` and `account/logout`, with terminal fallback.
- P2: MCP server list and OAuth sign-in via `mcpServer/list` and `mcpServer/oauthLogin`, with `muse mcp list` / `muse mcp login` fallback; hidden when unsupported.
- P3: `!command` in the composer runs `session/userShell` and shows a `userShell` row in the transcript.
- P4: Export chat as Markdown (command and More menu) and **Copy reply** on agent messages.
- P5: Archive chats in workspace history with a **Show archived** toggle and unarchive.
- P6: Side questions via `session/sideChat` (`/btw` or More menu), shown in a dismissible card outside the transcript.
- P7: **Review all changes** opens VS Code’s multi-file diff (`vscode.changes`) from earliest checkpoints per file.

- E1: Marketplace metadata (publisher, author, repository, bugs) and **Muse Code: Send Feedback**.
- E2: Marketplace README with recorded panel screenshots, modes contract, privacy and limits.
- E3: Changelog summary, contributing guide, code of conduct, support, and GitHub issue/PR templates.
- E4: Generate media/THIRD-PARTY-NOTICES.txt at build time with full licence texts.
- E5: Original panel/prompt mark (not Meta's logo) as 256 px PNG and a currentColor activity-bar icon.
- E6: Four-step Getting Started walkthrough (install CLI, sign in, choose a mode, send a message).
- REL-6: Add `npm run release:check` for identity, leftover IDs, repository visibility, changelog, notices, package contents, and size.
- REL-7: Add a manual Publish workflow for Marketplace Trusted Publishing (`vsce publish --oidc`), Open VSX, and a GitHub release draft.
- Document the owner publish checklist in `docs/PUBLISHING.md`.
- REL-5: Record the pre-public repository check in `docs/REL-5-REPO-CHECK.md`.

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

### Added

- C2: Permission modes per release plan section 4 — Auto `:ask-me` + `allowAll`, Ask fails closed, host-confirmed labels (B2, B3).
- C3: Automatic approval uses only `once`-scope choices (B4).
- C4: Ask mode gates shell commands via PreToolUse hook with per-chat exact-command allowlist.
- C5: Composer queue, retry after failed send, resume failure notice, attachments survive failed send (B12, B13).
- C6: Turn file-change summary with line counts from checkpoints and shell-change warning.

### Connection and usage (Lane B)

- B-1: Connect on `onStartupFinished` with `museCode.connectOnStartup`, remembered usage in the status bar, and queued sends while connecting (B6).
- B-2: Folder trust is a panel card (`trustCard`); unknown folders start without `--trust-workspace` (B7).
- B-3: Host connection state machine with timeouts, reconnect backoff, and mid-turn stop message (B8).
- B-4: Usage pipeline per 5.3 with `usageViewModel`, `observedAtMs`, and CLI `reason` preserved (B10, B11).
- B-5: Recheck CLI install/sign-in when the terminal closes or the window regains focus (B14).
- B-6: Chat workspace root pinning, debounced visible-only status posts, and `extensionKind: workspace` (B17, B18).

### Panel

- D-1: React error boundaries around the panel, each transcript entry and each approval card, with Reload panel and Copy details (B9).
- D-2: Selector-based store, transcript index, batched history load, per-block Markdown updates, content-visibility, HTML skeleton, and harness performance targets (B18, 6.8).
- D-4: VS Code theme token mapping, HC light/dark class handling, theme screenshots, axe color-contrast (6.5, B20). Adds `@axe-core/playwright` for automated a11y checks.
- D-7: WCAG-oriented panel a11y, approval focus guard (B5), screen-reader announcements, NVDA checklist doc (6.6).
- D-8: Responsive layout checks and screenshots at 6.7 sizes; model picker moves into + menu below 340 px.
- D-9: About view in More menu with identity.json content and extension-gated external links (section 7).
- D-3: Connection gates, usage view states, toasts, trust/mode/shell cards, 150 ms skeletons; Playwright screenshots under `test/integration/panel/screenshots/states/`.
- D-5: Composer queue UI, draft persistence, prompt recall, paste chip, drag-and-drop images, IME-safe Enter; `test/integration/panel/composer.test.js`.
- D-6: Turn summary and transcript lines with actions, tool-row layout, scroll/selection during streaming; syntax highlighting omitted to stay under package size; `test/integration/panel/transcript.test.js`.
