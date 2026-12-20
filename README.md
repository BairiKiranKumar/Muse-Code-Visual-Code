# Muse Code (unofficial VS Code extension)

A VS Code front end for Meta's **Muse Code CLI**, built with
[BoardUI](https://www.boardui.com) components in its default theme, light or
dark to match your editor. It runs the `muse` you have installed, under your own
account and plan.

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

- Replies, thinking and tool calls in order, with command input and output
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
| `museCode.executablePath` | Path to `muse` |
| `museCode.defaultMode` | Mode for new chats (`ask`, `accept`, `plan`) |
| `museCode.openDiffOnReview` | Open the diff automatically (default on) |
| `museCode.includeEditorContext` | Send file, selection and problems (default on) |
| `museCode.maxContextChars` | Cap on attached selection size |
| `museCode.ideTools` | Let Muse read diagnostics and editors in trusted folders |
| `museCode.contributorMode` | `off` turns Muse's contributor mode off for editor chats |
| `museCode.model`, `museCode.reasoningEffort` | Defaults for new chats |
| `museCode.openNewChatInTab` | Open **New Chat** in a tab |

## Develop

```bash
npm install       # once, for the build tools
npm run build     # webview/ into media/dist
npm run typecheck
npm test          # unit tests and the hook script, run as Muse runs it
npm run package   # build, then make the .vsix
```

Add a BoardUI component with `npx boardui add <name> --dir webview`.

| Path | Contents |
| --- | --- |
| `extension.js` | Activation and commands |
| `lib/controller.js` | One chat: session, modes, review, rewind |
| `lib/host.js` | The `muse serve` process, trust, hook install |
| `hook/review-hook.js` | The script Muse runs before a write |
| `webview/app/` | The panel: React, using the components below |
| `webview/components/`, `webview/styles/`, `webview/utils/` | BoardUI source, added by its CLI (`DropdownItem` gained a `disabled` prop) |
| `media/` | Icons, third-party notices and the built panel |
| `vendor/muse-sdk/` | Meta's `@muse-code/sdk` 1.4.28 runtime (MIT), unmodified |
