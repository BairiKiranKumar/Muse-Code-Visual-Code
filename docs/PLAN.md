# Plan v2: a Claude Code-class VS Code extension for Muse Code

Updated 2026-12-19 after five external reviews. Tests ran on Muse Code CLI **1.4.28** and the hook tests were repeated on **1.5.1** (the current stable build), Windows 11.

"Tested" means it was run here. "Schema" means the CLI declares it but it was not exercised. "Docs" means Meta's documentation says it.

## 1. The decision that changed

**Keep Muse's native editing tools, and gate them with a `PreToolUse` hook.** Do not disable Muse's writer and do not build a custom write tool.

Version 1 of this plan did the opposite, and most reviewers objected: it put every write behind one local server and a tool the model was not trained on. Their alternative was to let writes happen and show diffs afterwards. A hook does better than both, because it pauses the native tool before the write.

```text
Muse calls edit_file / write_file
  └─▶ PreToolUse hook (a small script)
        └─▶ extension: snapshot, open diff, wait
              accept → hook prints nothing, exit 0  → Muse writes
              reject → permissionDecision "deny" + reason → Muse is told why
              error  → exit 2 → blocked
```

### What the tests showed

Every row gave the same result on 1.4.28 and 1.5.1.

| Test (real model, scratch Git repo outside the temp folder) | Result |
| --- | --- |
| Hook denies `edit_file` with a reason | Blocked. The model received the reason |
| Hook holds for 330 seconds, then denies | Blocked. No timeout with `"timeout": 900` |
| Hook prints nothing | Edit applied |
| Hook exits with code 2 | Blocked |
| **Hook times out** | **Edit applied** |
| **Hook crashes (exit 1)** | **Edit applied** |
| Turn interrupted while the hook waits | Edit cancelled. The hook process kept running |
| Subagent edits a file | Hook ran and blocked it |
| Session ID in a subagent's hook call | The lead session's ID, plus `agent_id` |
| Hook answers `ask` | No approval prompt, on `:auto-review` or `:ask-me` |
| `denyUnmatched` mode, silent hook | Edit applied |

The hook receives `tool_name`, `tool_input`, `tool_use_id`, `session_id` and `cwd`. Native inputs are `edit_file {path, find, replace}` and `write_file {path, content}`.

**One gap to close first.** These tests used a project hook in a trusted folder. A hook in the user's `settings.json` was shown to **load and be enabled without trust**, but it has not been fired by a model. Passing hooks with `-c` or `managed_hooks_path` loaded nothing.

### Design rules that follow

- **Fail closed in code.** Wrap the whole script; any error exits 2. Give it its own deadline, well inside the hook timeout, and deny when it expires.
- **Install once, with consent**, as a user-level hook. Merge with existing hooks and offer removal.
- **Stay out of the terminal.** The extension keeps a registry of its own session IDs next to the script. Unknown ID: exit 0. Known ID with the extension unreachable: exit 2. Add new IDs on fork and rewind.
- **Close the diff on interrupt** from the extension side. The script is not stopped for you.
- **Verify afterwards.** In "Ask before edits", every write item must match an approval. If one does not, say the edit was not reviewed and offer to revert it from `patchRef`. This catches the cases where the script never ran.
- **Self-test at startup:** run the hook command once and check `hook/list` shows it enabled.

## 2. Panel modes

| Mode | Behaviour |
| --- | --- |
| Plan | `:read-only` profile (writes denied, tested) |
| Ask before edits | Hook shows the diff and waits |
| Accept edits | Hook snapshots, then allows |
| Auto | As Accept edits, plus `allowAll`, after explicit confirmation |

**Shell commands are not covered.** They can change files without a diff or snapshot. The UI must say so. Gating the shell tool with the same hook is a spike.

**Untrusted workspace:** use `:read-only` and do not pass `--trust-workspace`.

## 3. Trust

`--trust-workspace` means running code from the repository: project hooks run outside the sandbox (docs), and under `muse serve` they ran only with the flag (tested).

- Ask for a separate "Trust this folder for Muse" consent. VS Code Workspace Trust is required but not enough, because trusting a parent folder covers every clone inside it.
- Show which `.muse/hooks.json`, skills and rules will load, and ask again when they change.
- The review hook does not need this flag. Project skills, rules and the IDE tool server do.

## 4. Rewind

Muse rewinds the conversation only (tested and docs). Files are the extension's job.

- Offer "Conversation", "Files" and "Both".
- **First version:** the hook gives the content of each file before Muse edits it, including subagent edits. Restore a file only if it still matches what Muse last wrote; otherwise show a conflict.
- **Later:** turn-boundary Git checkpoints under a private ref with a separate index, to cover shell changes. Never touch `HEAD`, branches or the user's index.
- State what cannot be undone: external effects and ignored files.

## 5. IDE tools server

A small local server for **read-only** tools: diagnostics, selection, open editors. It needs a trusted workspace (tested). Bind to `127.0.0.1`, require a per-run token, check `Host`, reject any `Origin`, and confine paths to the workspace after resolving links. A canary token did not appear in the session data folder in one `echo` test.

## 6. What the reviews got right and wrong

### Adopted

- Native writes first; no custom write tool.
- Separate Muse trust consent.
- File rewind as the extension's own feature, with conflict detection.
- One diff at a time per file, and a hash check before anything is applied or restored.
- Naming, protocol checks, three-OS CI, finding `muse` on a minimal `PATH`, and killing the whole process tree moved into Phase 1.
- Drop the `muse exec --json` fallback: it cannot support review.
- Cut the broad parity work from the first release.

### Did not hold up

| Suggestion or claim | Finding |
| --- | --- |
| Hide native tools with `allowedBuiltInTools` | Host refuses it: `built_in_tool_restriction_unserved` |
| Native approvals may gate edits in a real repo or stricter mode | They did not, under `onRequest` or `denyUnmatched`. Meta's docs say in-workspace writes pass in every approval mode |
| Apply the `patchRef` patch only after approval | `patchRef` exists only after the write |
| `XDG_DATA_HOME` is ignored on Windows | It was honoured: `museHome` and the session files moved. macOS is untested |
| History may not be filterable by project | `session/list` filters by `workspaceRoot` (tested) |
| Meta bought Conductor | Not verified |

Residual doubt: the Windows sandbox is still not set up, so approval behaviour with it on is untested.

## 7. Feature inventory

| Feature | Status | Notes |
| --- | --- | --- |
| Models | Tested | `muse-wonder-1.0` (default), `muse-ember-1.1`, `muse-ember-1.0`, `muse-spark-1.3`, `muse-spark-1.2`; about 1M context. Effort tiers come from `variants`. The list was empty with a brand-new data folder, so handle that |
| Streaming turns | Tested | |
| Steer, queue | Schema | |
| Resume, fork, history paging | Tested | Resume works across a host restart |
| History search | Tested | Session name and title only |
| Compact | Tested | 29,285 → 25,277 tokens |
| Context meter, usage limits | Tested | `usage/read` is empty until a turn runs |
| Read-only profile | Tested, experimental | |
| Goals, recap, side chat | Tested (accepted) | |
| Subagents | Tested (edit path) | |
| Account and sign-in | Read tested | Sign-in is schema only |
| Rename session | Fails on Windows | Keep a local title map |
| `hook/declare` | Not served | File-configured hooks work |
| New in 1.5.1 | Schema | `session/setDeveloperPrompt`, `session/setModelFallback`, `skill/reload`, bundled skill listing. Nothing was removed |

Other extensions: [Helicon](https://github.com/HarjjotSinghh/helicon), [AFK Pilot](https://www.productcompass.pm/p/muse-code-gui), [Muse Code (Unofficial)](https://marketplace.visualstudio.com/items?itemName=corona10.muse-code-unofficial), [Muse Spark Code](https://marketplace.visualstudio.com/items?itemName=RandyNorthrup.muse-spark-code). No official Meta IDE extension was found.

## 8. Defects in v0.5.0

| Defect | Fix |
| --- | --- |
| "Manual" claims to ask before edits; it does not | Relabel now, make true in Phase 2 |
| "Plan" is only a sentence added to the prompt (`media/main.js:756`) | Select `:read-only` |
| `muse serve` never gets `--trust-workspace` (`extension.js:231`) | Pass it after consent |
| History lists every project (`extension.js:752`) | Filter by `workspaceRoot` |
| `/rename` fails on Windows | Local title map |
| `experimentalApi` never requested | Request it; hide what answers "method not found" |
| `engines.vscode ^1.85`, SDK needs Node 20 | `^1.90.0` |
| Sandbox not set up, and the panel is silent | Banner offering `muse sandbox windows setup` |
| Contributor mode not shown | Badge, and an option to pass `--contributor-mode off` |

## 9. Phases

### Phase 0: remaining spikes

| Spike | Pass condition |
| --- | --- |
| User-level hook fired by a real model, untrusted folder | Blocks |
| Run the hook with VS Code's bundled runtime instead of `node` on `PATH` | Starts reliably on all three systems. The hook environment is nearly empty |
| Preview fidelity: repeated or missing `find` text, CRLF, large files | Diff matches what gets written |
| Two edits to one file at once | Reviewed in order, nothing stale |
| Shell tool name and gating it with the hook | Commands reviewable, or clearly labelled unreviewed |
| Sandbox setup (needs admin rights) | Shell works; approval results unchanged |

If a user-level hook fails to fire, fall back to native writes with diffs from `patchRef` and a Revert button.

### Phase 1: honest and portable

Section 8 fixes, trust consent, split `extension.js`, TypeScript with generated types, protocol fingerprint check, three-OS CI, process-tree cleanup, a name that does not use "Muse Code".

### Phase 2: first release

Review hook, native diffs, accept and reject with a note, file rewind, read-only IDE tools, `@file#L10-20` mentions.

### Later, on demand

History export, sign-in UI, MCP, skills and plugin views, goals, workflows, worktrees, side chat, per-hunk accept.

## 10. Testing

`muse serve --provider echo` with `XDG_DATA_HOME` redirected gives free, isolated session tests. Hooks firing on tool calls and compaction need a small opt-in suite on the real model. A turn there used roughly 1–3% of a 5-hour window in these tests.
