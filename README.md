# Muse Code Panel (Unofficial)

An unofficial, open-source VS Code chat panel on top of **your own** [`muse` CLI](https://muse.meta.com). It does not ship a model, does not sign you in as someone else, and is **not made or endorsed by Meta**.

![Empty chat composer in Ask before edits mode](https://raw.githubusercontent.com/BairiKiranKumar/Muse-Code-Visual-Code/develop/media/screenshots/01-composer.png)

## What it is

The extension starts `muse serve` for the folder you have open and draws a Claude Code-style panel: composer, transcript, permission modes, edit review, rewind, history, usage, and the CLI's skills and subagents.

It is a front end. The CLI, your Muse account, and Meta's service do the work.

> Unofficial community project. "Muse" and "Muse Code" are Meta's names.

## Install

Needs **VS Code 1.90** or later (or an editor that installs VSIX files) and a signed-in **Muse Code CLI**. Tested with CLI **1.5.1** on **Windows 11**. macOS and Linux are untested until REL-1.

1. Install the Muse CLI, then sign in:
   - Windows (PowerShell): `irm https://dev.meta.ai/install.ps1 | iex`
   - macOS / Linux: `curl -fsSL https://dev.meta.ai/install.sh | bash`
   - Then: `muse login`
2. Install this extension from the Marketplace, Open VSX, or **Install from VSIX…**.
3. Open a project folder and press `Ctrl+Escape` (`Cmd+Escape` on macOS), or open the **Muse Code** activity-bar view.
4. If the panel cannot find the CLI, run **Muse Code: Install Muse Code CLI** or **Muse Code: Sign In**. **Muse Code: Check Setup** prints what it found.

The panel talks to the `muse` on your machine (`museCode.executablePath`, machine-scoped, default `muse`). A workspace cannot point that setting at a binary inside the project.

## Permission modes

Pick a mode under the composer, or press `Shift+Tab` in the message box. The label is what the host confirmed.

This is the 3.0 contract. Shell commands need Muse's OS sandbox. On this Windows 11 machine the sandbox was `setupRequired`; with it missing, shell tools fail with `sandbox enforcement unavailable` **before** any approval card. Ask therefore does **not** promise a card per command: Muse decides when to ask. `:unrestricted` (no sandbox at all) is not offered.

| | Ask before edits | Edit automatically | Plan | Auto |
| --- | --- | --- | --- | --- |
| Claude Code equivalent | Manual | Accept edits | Plan | Auto, but it approves everything |
| File edit | Diff, then wait | Written, with a checkpoint | Blocked | Written, with a checkpoint |
| Shell command | Muse decides when to ask (needs a working sandbox) | Follows Muse's own rules | Read-only | Runs (needs a working sandbox) |
| Protected file, new network address | Card | Card | Card or blocked | Runs |
| Muse asks a question | Shown | Shown | Shown | Shown (a question, not an approval) |
| Approval cards | Yes | Yes, except for file edits | Yes | Never |
| Folder in Restricted Mode | Forced to Plan | Forced to Plan | Plan | Not available |

Auto is confirmed once, the first time you select it. After that it is in the `Shift+Tab` cycle. **Yes, and don't ask again in this chat** on an edit card switches to Edit automatically.

![Chat with an inline edit diff in Ask before edits](https://raw.githubusercontent.com/BairiKiranKumar/Muse-Code-Visual-Code/develop/media/screenshots/02-chat.png)

![Edit review card waiting above the composer](https://raw.githubusercontent.com/BairiKiranKumar/Muse-Code-Visual-Code/develop/media/screenshots/03-review.png)

## What's in the panel

Backed by the current source. Anything not listed is a limit, not a hidden feature.

- Transcript: your messages, thinking, tool rows (edits as short diffs, commands as input/output), replies. **Rewind** on a user message restores files (from local checkpoints), the conversation, or both. Shell-command file changes are not restored.
- Edit review: **Muse Code: Turn On Edit Review** installs a `PreToolUse` hook for `write_file` and `edit_file` in your Muse settings (with a backup). The hook only applies to chats started in this editor. **Turn it off before uninstalling.**
- Chat history: search, resume, rename, fork. Names you set are stored by the editor, not by Muse.
- Composer: `@` file mentions (with `#L3-9` line ranges), `/` commands and skills, image attach and paste, optional editor context (active file, selection, that file's problems).
- Model and reasoning-effort picker (values come from the CLI).
- Subagent cards, task list, background tasks, skills list.
- Usage: 5-hour and weekly meters when Meta sends them, plus a context-window meter and **Compact context**. On a new usage window Meta often sends no percentages until after the first message; the panel does not invent 0%.
- Sidebar view or editor tabs. **New Chat** can open in a tab (`museCode.openNewChatInTab`).

![Usage meters for the 5-hour limit, weekly limit, and context window](https://raw.githubusercontent.com/BairiKiranKumar/Muse-Code-Visual-Code/develop/media/screenshots/04-usage.png)

## Privacy

This extension has **no telemetry**. It does not phone home, and it does not send chat text, paths, or account names to the author.

| What | Where it goes |
| --- | --- |
| Prompts, attached files/images, tool results | Your `muse` CLI, then Meta's Muse service under your account |
| Optional editor context (file path, selection, problems) | Same path, only if `museCode.includeEditorContext` is on |
| IDE tools (diagnostics, selection, open editors) | Exposed to Muse in **trusted** folders when `museCode.ideTools` is on |
| Edit-review hook | Localhost, token-protected, on your machine |
| **Muse Code: Send Feedback** | GitHub issue or email you choose; prefilled with extension, CLI, VS Code and OS/arch versions only |

Logs go to the **Muse Code** output channel on your machine.

## Limits

- **Unofficial.** Meta did not make or approve this panel. CLI, account, models and billing are Meta's.
- **macOS and Linux are untested** until REL-1. CI exists; a full pass on those systems has not been run for this release.
- **Sandbox.** While Muse OS sandbox setup is missing, shell commands fail. Do not assume Auto or Ask will run `npm` or PowerShell until that environment is set up.
- **Ask does not promise a card per command.** Muse decides when to ask about shell tools. File edits in Ask wait on a diff when edit review is on.
- **Auto "never shows a card"** is the 3.0 contract above. If a build still shows cards in Auto, treat that as a defect (B2), not as the mode working.
- **Restricted Mode** (untrusted folder): Muse is read-only; project skills and hooks are not loaded; Auto is not available.
- Rewind does not restore files changed only by shell commands. Files over 5 MB are not checkpointed.
- Connecting still happens when you open the chat, not silently at editor startup, until the startup work lands.
- No voice, tab completion, other model providers, or cloud/phone app in this project.

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| `Ctrl+Escape` (`Cmd+Escape` on macOS) | Open the chat |
| `Ctrl+Shift+Escape` (`Cmd+Shift+Escape`) | New chat in an editor tab |
| `Ctrl+Alt+K` (`Cmd+Alt+K`) when text is selected | Add the selection to chat |
| `Alt+K` with the editor focused | Mention the current file or selection |
| `Shift+Tab` in the composer | Cycle permission mode |
| `Esc` in the panel | Close a menu, or stop the running turn |
| `1`–`3` when a card is waiting | Choose that answer |

Right-click a selection for **Explain**, **Fix** and **Refactor**. Command Palette: **Muse Code: Send Feedback**.

## Settings

| Setting | Purpose |
| --- | --- |
| `museCode.executablePath` | Path to `muse`. Machine scope; relative paths are ignored. |
| `museCode.defaultMode` | Mode for new chats: `ask`, `accept`, or `plan`. |
| `museCode.openDiffOnReview` | Open a diff editor when Muse asks to edit (default on). |
| `museCode.includeEditorContext` | Send the active file, selection and that file's problems (default on). |
| `museCode.maxContextChars` | Cap on attached selection size (default 20000). |
| `museCode.ideTools` | In trusted folders, let Muse read diagnostics, the selection and open editors. |
| `museCode.contributorMode` | `muse` follows your Muse settings; `off` turns contributor mode off for editor chats. |
| `museCode.model`, `museCode.reasoningEffort` | Optional defaults for new chats; empty uses the CLI default. |
| `museCode.openNewChatInTab` | Open **New Chat** in an editor tab (default on). |

## Development

```bash
npm ci
npm run check
```

`npm run check` is lint, types, unit tests, the panel harness, and the bundle. Tests must not touch the real `~/.config/muse/settings.json`; they use temporary `XDG_*` folders. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Built by Kiran Kumar Bairi

[LinkedIn](https://www.linkedin.com/in/kirankumarbairi/) · [GitHub](https://github.com/BairiKiranKumar) · [kirankumarbairi1999@gmail.com](mailto:kirankumarbairi1999@gmail.com)

Muse Code Panel is free and open source under the MIT License. Use it, change it and share it. It is an independent project by Kiran Kumar Bairi and is not made or endorsed by Meta. Found a problem or have an idea? Feedback is welcome by email or on GitHub.
