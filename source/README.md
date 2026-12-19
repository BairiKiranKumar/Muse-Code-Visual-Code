# Muse Code — MONO (unofficial VS Code extension)

A black-and-white VS Code front end for Meta's **Muse Code CLI**, on the MONO
design system. It runs the `muse` you have installed, under your own account
and plan.

> Unofficial community project. Not made, endorsed, or supported by Meta.
> "Muse" and "Muse Code" are Meta's names.

## Requirements

- VS Code 1.90 or later, or an editor built on it that installs VSIX files.
- Muse Code CLI, signed in. Tested with 1.5.1.
  - Windows (PowerShell): `irm https://dev.meta.ai/install.ps1 | iex`
  - macOS / Linux: `curl -fsSL https://dev.meta.ai/install.sh | bash`
  - Then: `muse login`

Tested on Windows 11. macOS and Linux are untested.

## Getting started

1. Install the VSIX: Extensions view → `…` → **Install from VSIX…**
2. Open a project folder and press `Ctrl+Escape` (`Cmd+Escape` on macOS).
3. Answer **Trust Folder** if you want Muse to load the folder's skills, rules
   and hooks.
4. Choose **Turn on review** to see edits before they are written.

## Permission modes

Pick one at the bottom of the composer, or press `Shift+Tab` to cycle the first three.

| Mode | What happens to file edits |
| --- | --- |
| Ask before edits | A diff opens and the edit waits for Yes, Yes for this chat, or No with a note. |
| Edit automatically | Edits are written without asking. |
| Plan mode | Read-only. When the plan is ready you choose how to implement it. |
| Auto mode | Edits are written without asking; an AI reviewer decides most permission requests. |

## What's in the panel

- A timeline of replies, thinking and tool calls, with command input and output
  blocks and inline diffs. Questions and approvals dock above the composer.
- **Rewind** on any of your messages: restore the files, the conversation, or both.
- Chat history with search, resume, rename and fork.
- `@` file mentions (with `#L3-9` line ranges), image attach and paste, and the
  active file, selection and its problems sent with your message.
- `/` commands and your Muse skills; model and reasoning-effort picker.
- Subagent cards and controls, task list, background tasks.
- Context meter with compact, and your 5-hour and weekly limits.
- Chats in the sidebar or in editor tabs.

## Editor shortcuts

| Keys | Action |
| --- | --- |
| `Ctrl+Escape` | Open the chat |
| `Ctrl+Shift+Escape` | New chat in an editor tab |
| `Alt+K` | Mention the current file or selection |
| `Esc` | Close a menu, or stop the running turn |
| `1`–`3` | Answer the card that is waiting |

Right-click a selection for **Explain**, **Fix** and **Refactor**.

## How edit review works

Turning it on adds one `PreToolUse` hook for `write_file` and `edit_file` to
`~/.config/muse/settings.json`, keeping a backup beside it. The hook only acts
on chats opened in the editor, so `muse` in a terminal behaves as before. It
talks to the panel over a token-protected connection on your own machine.

**Turn it off before uninstalling** with **Muse Code: Turn Off Edit Review**.
An uninstall script also removes the entry, but not every editor runs it.

## Limits worth knowing

- **Shell commands are not reviewed.** A command can change files without a
  diff, and rewind does not restore those changes.
- If a write happens without the hook running, the panel marks it as
  **not reviewed**.
- Files over 5 MB are not checkpointed.
- Chat names you set are stored by the editor, not by Muse.
- In Restricted Mode, Muse is read-only.

## Settings

| Setting | Purpose |
| --- | --- |
| `museMono.executablePath` | Path to `muse` |
| `museMono.defaultMode` | Mode for new chats (`ask`, `accept`, `plan`) |
| `museMono.openDiffOnReview` | Open the diff automatically (default on) |
| `museMono.includeEditorContext` | Send file, selection and problems (default on) |
| `museMono.maxContextChars` | Cap on attached selection size |
| `museMono.ideTools` | Let Muse read diagnostics and editors in trusted folders |
| `museMono.contributorMode` | `off` turns Muse's contributor mode off for editor chats |
| `museMono.model`, `museMono.reasoningEffort` | Defaults for new chats |
| `museMono.openNewChatInTab` | Open **New Chat** in a tab |

## Develop

```bash
npm test          # unit tests and the hook script, run as Muse runs it
npm run package   # build the .vsix
```

| Path | Contents |
| --- | --- |
| `extension.js` | Activation and commands |
| `lib/controller.js` | One chat: session, modes, review, rewind |
| `lib/host.js` | The `muse serve` process, trust, hook install |
| `hook/review-hook.js` | The script Muse runs before a write |
| `media/` | The webview; icon notices are in `ICONS-LICENSE.txt` |
| `vendor/muse-sdk/` | Meta's `@muse-code/sdk` 1.4.28 runtime (MIT), unmodified |
