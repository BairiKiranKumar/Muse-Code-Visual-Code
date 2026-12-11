# Muse Code — MONO (unofficial VS Code extension) v0.4.0

A black-and-white, minimalist VS Code front end for Meta's **Muse Code CLI**,
built on the MONO design system: no hue, hierarchy by contrast / weight / size /
space, strict 4pt spacing, pure inversion in dark themes.

> Unofficial community project. Not made, endorsed, or supported by Meta.
> "Muse" and "Muse Code" are Meta's names; this extension only runs the
> `muse` CLI you have installed, under your own account and plan.

## How it works

Primary transport is the official **Muse Session Protocol (MSP)**: the
extension spawns `muse serve` and drives it with Meta's `@muse-code/sdk`
(vendored runtime in `vendor/muse-sdk/`, MIT). If the MSP host cannot start
(e.g. a very old CLI), prompts fall back to headless `muse exec --json`, and
the full interactive TUI is always one click away in the integrated terminal.

## What's new in v0.4.0 — the four-screen UI

The webview was rebuilt to match the approved mock screens, with their exact
design tokens translated to local CSS variables (no Tailwind CDN, no webfonts,
all custom components, inline SVG icons):

- **Chat & Composer** (main): minimal top bar (new session / sessions &
  usage / terminal / settings), welcome empty state with the Plan-mode
  `Shift`+`Tab` hint, chat stream, and a pinned composer card — `+` add menu
  (attach file / mention file / attach image / browse the web), `/` command
  menu (Context + Model sections, effort dots), model pill, execution-mode
  selector (**Manual / Accept edits / Plan / Auto**, `Shift+Tab` cycles;
  Plan prefixes prompts with a plan-first instruction, the others map to the
  host approval modes), send/steer + stop.
- **Model Selection** panel: filterable radio list of the host's real models
  (mono id, context-size badge, description), Reasoning Effort segmented
  control (Low/Med/High/Max), and the "Switch models when a message is
  flagged" switch. Selecting updates the composer pill immediately.
- **Sessions & Usage**: collapsible Account & Usage section (plan tier,
  Session 5hr + Weekly bars with % and reset times, context meter),
  Session Manager with New session, Local|Cloud segmented control,
  filter/search, active count, and the real session list (click to resume).
- **Account & Usage**: account card, usage bars, manage-usage link, and a
  "What's contributing" section with Day|Week segmented control and
  subagent/MCP breakdowns.

Honest gaps (no fake data): the host does not expose account email/
organization, cloud sessions, session groups, rewind/checkpoints, voice
input, per-contributor (subagent/MCP) billed usage, or flagged-message model
switching. Those rows/controls show "—", an unavailable state, or a disabled
control with a tooltip; contributor shares are computed from this session's
real subagent step counts and labeled as such; the flagged-switch preference
is stored locally (`museMono.switchModelWhenFlagged`) until the host
supports enforcement.

## Features (Claude-Code-class)

- **Streaming chat** (`Ctrl+Escape` / `Cmd+Escape`): agent messages, collapsible
  thinking, tool-call cards with arguments/output, patch summaries with
  **View patch** / **Open file**, workflow and compaction cards.
- **Usage-limit meters**: 5-hour window and weekly limit as MONO progress bars
  with % used and reset countdowns, live via `usage/changed`, plus a VS Code
  status-bar indicator.
- **Context meter**: used/window tokens, %, pressure state, session token
  totals and estimated cost.
- **Model selector**: populated from the host's `model/list` (active model,
  context limit), with per-model **reasoning-effort** tiers.
- **Approval modes**: Ask on request / Ask unmatched / Deny unmatched /
  Allow all (confirmed), plus **in-panel approval cards** with every
  server-offered choice (once / session / always), rule previews, reviewer
  escalation notes, and optional feedback to Muse.
- **Questions**: when Muse asks, answer in-panel (single/multi select or
  free text).
- **Subagents**: live cards in chat and a Subagents tab — role, objective,
  status, result, step-by-step stream of each subagent's own work, and
  Message / Follow-up / Interrupt / Stop / Resume / Close controls.
- **Compact context**: Compact button or `/compact`, with token before/after.
- **Sessions**: New, **Fork**, **History** list with resume, rename, recap;
  the current session resumes automatically when VS Code reopens.
- **Steer while running**: Send becomes Steer mid-turn; Stop interrupts.
- **Todos** panel, **Tasks** tab (background tasks + stop), **Skills** tab
  (click to insert `/skill`, skills also invocable by typing them).
- **Slash commands**: `/compact /clear /model /effort /approval /history
  /fork /rename /usage /skills /tasks /subagents /recap /help`.
- **Context**: `@` file-mention picker, image attach + paste, active
  file/selection/diagnostics attached per prompt (toggleable), selection
  commands (Ask/Explain/Fix/Refactor), Fix Workspace Diagnostics.

## Requirements

- VS Code 1.85+ (also installs in VS Code-based editors that accept VSIX).
- Muse Code CLI installed and signed in:
  - Windows (PowerShell): `irm https://dev.meta.ai/install.ps1 | iex`
  - macOS / Linux: `curl -fsSL https://dev.meta.ai/install.sh | bash`
  - Then: `muse login`
- A recent CLI is recommended: the vendored SDK is 1.4.28 and versions in
  lockstep with Muse Code; the stable MSP surface is additive, and the
  exec fallback covers older builds with reduced features.
- If `muse` isn't found, set `museMono.executablePath` in Settings.

## Install from the zip

1. Unzip `muse-code-mono-vscode.zip`.
2. In VS Code: Extensions view → `…` menu → **Install from VSIX…** →
   pick `muse-code-mono-0.4.0.vsix`. Or from a terminal:
   `code --install-extension muse-code-mono-0.4.0.vsix`
   (Upgrading: installing the new VSIX replaces the old version in place;
   then run **Developer: Reload Window**.)
3. Open a project folder, press `Ctrl+Escape`, and ask.

## Settings

| Setting | Purpose |
| --- | --- |
| `museMono.executablePath` | Path to the `muse` executable (default `muse`) |
| `museMono.model` | Initial model ID (the in-panel selector overrides per session) |
| `museMono.reasoningEffort` | Default reasoning effort |
| `museMono.includeEditorContext` | Attach file/selection/diagnostics (default on) |
| `museMono.maxContextChars` | Cap on attached selection size |
| `museMono.switchModelWhenFlagged` | Flagged-message model-switch preference (stored locally; host enforcement pending) |

## Honest limitations

- Tested with unit tests and a fake-MSP-host smoke test (approvals, subagent
  steps, usage/context meters, model switching, compact, history). It has not
  yet been run against a real `muse` CLI on the author's machine — report any
  error text from the Setup check and it can be fixed precisely.
- No checkpoint/undo of Muse's edits yet; use git + View patch to review.
- Video input and per-session MCP server configuration are not exposed in
  the UI yet (the protocol supports them).

## Develop

```bash
npm test                                        # parser/format unit tests
npx -y @vscode/vsce package --no-dependencies    # build the .vsix
```

`extension.js` is the host, `media/` is the MONO webview, `lib/` is testable
pure logic, `vendor/muse-sdk/` is the vendored official SDK runtime (MIT).
