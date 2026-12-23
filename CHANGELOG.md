# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [1.2.0] - 2026-12-23

### Changed

- Updated the extension icon and activity bar icon to the stylized `M` / `UNOFFICIAL` mark in the panel theme (`#1C1917` / `#E8DCC8`).
- Replaced the `Copy reply` text button on agent messages with compact **Copy** and **Revert** icon buttons; clicking **Revert** pre-fills the composer to revert changes up to that point in the chat.

## [1.1.0] - 2026-12-23

### Fixed

- Prompt, trust folder, and dismissible banner cards are removed immediately when the user chooses an option instead of staying disabled and stacking.

## [1.0.0] - 2026-12-21

First public release of Muse Code Panel (Unofficial), a VS Code front end for the Muse Code CLI you already run. Independent project, not made or endorsed by Meta.

### Added

- Chat panel in the sidebar or editor tabs, with transcript, thinking, tool rows, subagent cards, task list and background tasks.
- Four permission modes (Ask before edits, Edit automatically, Plan, Auto), with the label always showing what the host confirmed.
- Edit review: diffs for `write_file` / `edit_file` that you accept or reject, through a local `PreToolUse` hook.
- Shell commands in Ask mode go through a per-chat allowlist that matches exact commands.
- Rewind a user message to restore files, the conversation, or both, from local checkpoints.
- **Review all changes** opens VS Code's multi-file diff for everything a chat touched.
- Turn summary with per-file line counts and a warning when shell commands changed files.
- Chat history with search, resume, rename, fork and archive.
- Composer with `@` file mentions and line ranges, `/` commands and skills, image paste and drag-and-drop, a message queue, draft persistence and prompt recall.
- `!command` runs a shell command in the session.
- Side questions (`/btw`) answered outside the main transcript.
- Export a chat as Markdown, and **Copy reply** on agent messages.
- MCP server list with OAuth sign-in.
- Sign in and sign out from the panel, with a terminal fallback.
- Usage meters for the 5-hour and weekly limits, a context-window meter, and **Compact context**.
- Connects at editor startup (`museCode.connectOnStartup`) and remembers the last usage figures in the status bar.
- Getting Started walkthrough, **Check Setup**, **Send Feedback**, and an About view.

### Security

- `museCode.executablePath` is machine-scoped. Workspace overrides and relative paths are ignored.
- Paths opened from chat must resolve inside the workspace after `realpath`. UNC and device paths are blocked.
- Folder trust prompt before Muse gets `--trust-workspace`. Restricted Mode forces read-only.
- Local review and IDE-tool servers bind to `127.0.0.1` and check a per-run token, the `Host` header and `Origin`.
- Muse `settings.json` is backed up once and only rewritten when its content changes.
- Checkpoints are stored per record with owner-only permissions and pruned after 30 days or 200 MB.
- Tokens, home paths and account identifiers are redacted from the output channel.
- Panel messages are validated on both sides of the webview boundary.

### Accessibility

- Keyboard-first panel. Approval cards never steal focus from the composer, and `Ctrl+Enter` jumps to a waiting card.
- Screen-reader announcements, automated axe checks, and support for all four built-in VS Code theme types, including high contrast.
