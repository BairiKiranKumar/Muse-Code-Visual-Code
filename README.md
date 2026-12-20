# Muse Code Panel (Unofficial)

[![GitHub stars](https://img.shields.io/github/stars/BairiKiranKumar/Muse-Code-Visual-Code?style=flat&logo=github)](https://github.com/BairiKiranKumar/Muse-Code-Visual-Code/stargazers)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/BairiKiranKumar/Muse-Code-Visual-Code/blob/develop/LICENSE)
[![CI](https://github.com/BairiKiranKumar/Muse-Code-Visual-Code/actions/workflows/ci.yml/badge.svg)](https://github.com/BairiKiranKumar/Muse-Code-Visual-Code/actions/workflows/ci.yml)

A chat panel for VS Code that sits on top of the [`muse` CLI](https://muse.meta.com) you already have installed. Review edits before they land, pick a permission mode, rewind files, and keep an eye on usage without leaving the editor.

It doesn't ship a model and it doesn't touch your account. Everything goes through your own signed-in CLI.

> This is an independent community project. It is **not made or endorsed by Meta**. "Muse" and "Muse Code" are Meta's names.

**If this panel saves you time, please [star the repo](https://github.com/BairiKiranKumar/Muse-Code-Visual-Code) and share it with someone who uses Muse.** It's the easiest way to help the project.

![Empty chat composer in Ask before edits mode](https://raw.githubusercontent.com/BairiKiranKumar/Muse-Code-Visual-Code/develop/media/screenshots/01-composer.png)

## Getting started

You need **VS Code 1.90+** (or any editor that installs VSIX files) and the **Muse Code CLI**, signed in.

1. Install the CLI and sign in:
   - Windows (PowerShell): `irm https://dev.meta.ai/install.ps1 | iex`
   - macOS / Linux: `curl -fsSL https://dev.meta.ai/install.sh | bash`
   - Then run `muse login`
2. Install **Muse Code Panel** from the VS Code Marketplace, Open VSX, or with **Extensions: Install from VSIX…**
3. Open a project folder and press `Ctrl+Escape` (`Cmd+Escape` on macOS), or click the **Muse Code** icon in the activity bar.

If the panel can't find the CLI, run **Muse Code: Check Setup** from the Command Palette. It prints what it found and what's missing.

Tested with Muse CLI 1.5.1 on Windows 11. CI runs on macOS and Linux too, but I haven't done a full hands-on pass there yet, so reports from those platforms are very welcome.

## Features

- **Chat transcript** with thinking, tool calls (edits as compact diffs, commands with their output) and replies.
- **Edit review.** Turn it on with **Muse Code: Turn On Edit Review** and every `write_file` / `edit_file` opens a diff you accept or reject.
- **Rewind** any user message to restore files from local checkpoints, the conversation, or both.
- **Review all changes** from a chat in VS Code's multi-file diff view.
- **Chat history**: search, resume, rename, fork and archive chats.
- **Composer** with `@` file mentions (including `#L3-9` line ranges), `/` commands and skills, image paste, and optional editor context.
- **Model and reasoning-effort picker**, populated from the CLI.
- **Usage meters** for the 5-hour and weekly limits (when Muse reports them), plus a context-window meter and **Compact context**.
- Subagent cards, task list, background tasks, MCP servers and skills.
- `!command` in the composer runs a shell command in the session.
- Export a chat as Markdown, or copy a single reply.
- Works in the sidebar or in editor tabs.

![Chat with an inline edit diff](https://raw.githubusercontent.com/BairiKiranKumar/Muse-Code-Visual-Code/develop/media/screenshots/02-chat.png)

## Permission modes

Pick a mode under the composer, or press `Shift+Tab` in the message box.

| | Ask before edits | Edit automatically | Plan | Auto |
| --- | --- | --- | --- | --- |
| File edit | Diff, then wait | Written, with a checkpoint | Blocked | Written, with a checkpoint |
| Shell command | Muse decides when to ask | Follows Muse's rules | Read-only | Runs |
| Approval cards | Yes | Yes, except file edits | Yes | Never |
| Untrusted folder | Forced to Plan | Forced to Plan | Plan | Not available |

Auto asks for confirmation the first time you pick it. Choosing **Yes, and don't ask again in this chat** on an edit card switches that chat to Edit automatically.

Shell commands need Muse's OS sandbox. If the sandbox isn't set up on your machine, shell tools fail with `sandbox enforcement unavailable` before any approval card appears.

![Edit review card waiting above the composer](https://raw.githubusercontent.com/BairiKiranKumar/Muse-Code-Visual-Code/develop/media/screenshots/03-review.png)

## Privacy

No telemetry. The extension doesn't phone home or send anything to me.

| What | Where it goes |
| --- | --- |
| Prompts, attached files and images, tool results | Your `muse` CLI, then Meta's Muse service under your account |
| Editor context (file path, selection, problems) | Same path, only when `museCode.includeEditorContext` is on |
| IDE tools (diagnostics, selection, open editors) | Exposed to Muse in trusted folders when `museCode.ideTools` is on |
| Edit-review hook | A token-protected server on `127.0.0.1` |
| **Muse Code: Send Feedback** | A GitHub issue or an email you write, prefilled with version numbers only |

Logs stay in the **Muse Code** output channel.

![Usage meters for the 5-hour limit, weekly limit and context window](https://raw.githubusercontent.com/BairiKiranKumar/Muse-Code-Visual-Code/develop/media/screenshots/04-usage.png)

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| `Ctrl+Escape` (`Cmd+Escape`) | Open the chat |
| `Ctrl+Shift+Escape` (`Cmd+Shift+Escape`) | New chat in an editor tab |
| `Ctrl+Alt+K` (`Cmd+Alt+K`) with a selection | Add the selection to chat |
| `Alt+K` in the editor | Mention the current file or selection |
| `Shift+Tab` in the composer | Cycle permission mode |
| `Esc` in the panel | Close a menu, or stop the running turn |
| `1`–`3` on a waiting card | Pick that answer |

Right-click a selection for **Explain**, **Fix** and **Refactor**.

## Settings

| Setting | What it does |
| --- | --- |
| `museCode.executablePath` | Path to `muse`. Machine scope only, so a workspace can't redirect it. |
| `museCode.defaultMode` | Mode for new chats: `ask`, `accept`, `plan` or `auto`. |
| `museCode.openDiffOnReview` | Open a diff editor when Muse wants to edit a file (default on). |
| `museCode.includeEditorContext` | Send the active file, selection and its problems (default on). |
| `museCode.maxContextChars` | Cap on attached selection size (default 20000). |
| `museCode.ideTools` | Let Muse read diagnostics, the selection and open editors in trusted folders. |
| `museCode.contributorMode` | `muse` follows your Muse settings; `off` disables contributor mode here. |
| `museCode.model`, `museCode.reasoningEffort` | Defaults for new chats. Empty uses the CLI default. |
| `museCode.openNewChatInTab` | Open **New Chat** in an editor tab (default on). |
| `museCode.connectOnStartup` | Connect when VS Code starts, without opening the panel (default on). |

## Known limitations

- Shell commands fail while Muse's OS sandbox is not set up.
- Ask mode doesn't guarantee a card for every shell command. Muse decides when to ask.
- Rewind can't restore files changed only by shell commands. Files over 5 MB aren't checkpointed.
- In Restricted Mode (untrusted folder) Muse is read-only and project skills and hooks don't load.
- Turn edit review off before uninstalling, so the hook is removed from your Muse settings.
- No inline completions, voice, or other model providers. This is a front end for the Muse CLI only.

## Contributing

Bug reports, ideas and pull requests are all welcome. See [CONTRIBUTING.md](https://github.com/BairiKiranKumar/Muse-Code-Visual-Code/blob/develop/CONTRIBUTING.md) to get set up:

```bash
npm ci
npm run check
```

## Support the project

This is a free side project I build in my spare time. If it's useful to you:

- ⭐ [Star it on GitHub](https://github.com/BairiKiranKumar/Muse-Code-Visual-Code). It helps other people find it.
- ✍️ Leave a rating on the Marketplace.
- 📣 Share it with your team or on social media.
- 🐛 [Open an issue](https://github.com/BairiKiranKumar/Muse-Code-Visual-Code/issues) when something breaks.

## Author

Built by **Kiran Kumar Bairi**: [GitHub](https://github.com/BairiKiranKumar) · [LinkedIn](https://www.linkedin.com/in/kirankumarbairi/)

## License

[MIT](https://github.com/BairiKiranKumar/Muse-Code-Visual-Code/blob/develop/LICENSE). Not affiliated with, made or endorsed by Meta.
