# Design review request, round 2: review-before-write for Meta's Muse Code in VS Code

## 0. Instructions for the reviewer

You cannot see the code or run the CLI. Muse Code is recent, so **do not invent its features, flags or methods**. Mark anything not listed here as needing checking. Be critical and brief. A round 1 review already happened; section 4 lists what was ruled out, so please do not re-suggest it.

## 1. Goal

An unofficial VS Code extension, similar to Claude Code's, that drives the user's own `muse` CLI (1.5.1) over its session protocol (`muse serve`). Existing version: plain JavaScript chat panel using Meta's TypeScript SDK. Several third-party extensions already exist, so the intended difference is **honest review before writes and file rewind**.

## 2. Design

Muse keeps its native `edit_file` and `write_file` tools. A user-level `PreToolUse` hook script, installed with consent, calls the extension, which snapshots the file, opens a VS Code diff and waits.

| Outcome | Script behaviour |
| --- | --- |
| Accept | No output, exit 0 |
| Reject | `permissionDecision: "deny"` with a reason |
| Any error, or own deadline reached | Exit 2 |
| Session ID not in the extension's registry | Exit 0, so terminal sessions are unaffected |

Backstop: each write item in "Ask before edits" must match an approval, else it is flagged as unreviewed and offered for revert from `patchRef`. Plan mode uses the `:read-only` permission profile. Rewind restores per-file pre-images only where the file still matches what Muse last wrote. A separate read-only local server offers diagnostics and selection.

## 3. Observed behaviour

Same results on CLI 1.4.28 and 1.5.1. Real model, scratch Git repo outside the temp folder, Windows sandbox **not** set up, hook defined in the project's `.muse/hooks.json` in a trusted folder.

| Observation | Result |
| --- | --- |
| Hook deny | Blocked; model received the reason |
| 330 s hold, `"timeout": 900` | Worked |
| Exit 2 | Blocked |
| Hook timeout | **Edit applied** |
| Hook exit 1 | **Edit applied** |
| Turn interrupt during hold | Edit cancelled; script kept running |
| Subagent edit | Hook ran; reports the lead `session_id` plus `agent_id` |
| `permissionDecision: "ask"` | No approval prompt |
| `onRequest` and `denyUnmatched` modes | In-workspace edits not gated |
| User-level hook in `settings.json` | Loads enabled without trust; **not yet fired by a model** |
| Hook environment | Cleared to a small allowlist including `PATH`, `HOME`, `MUSE_SESSION_ID` |
| Native inputs | `edit_file {path, find, replace}`, `write_file {path, content}` |
| Conversation rewind | Files are not restored |

## 4. Ruled out

- Hiding tools with `allowedBuiltInTools`: the host refuses it.
- Relying on native approvals for file edits: they do not fire.
- Passing hooks per process with `-c` or `managed_hooks_path`: nothing loaded.
- `hook/declare` over the protocol: not served.
- Disabling the native writer and injecting a write tool: it worked in one test, but was rejected for reliability.

## 5. Questions

1. Where can this hook design still let an unreviewed write through? Include races, subagents, multiple windows and multiple edits.
2. A timeout or crash lets the edit proceed. Is a fail-closed script plus an after-the-fact check enough, or what else would you add?
3. The hook lives in global user settings. What can go wrong on install, upgrade, uninstall and with two VS Code windows?
4. The diff is predicted from `find` and `replace` before Muse applies them. How would you keep the preview faithful?
5. Shell commands bypass all of this. What is the most honest practical treatment?
6. What would you cut from a first release?

## 6. Answer format

1. Verdict in three sentences.
2. Problems, most serious first: what breaks, a concrete scenario, a fix, confidence.
3. Short answers to section 5.
4. Assumptions your advice depends on that are not listed as observed.
