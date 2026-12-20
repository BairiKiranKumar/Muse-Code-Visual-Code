# Release plan: Muse Code for VS Code, version 1.0.0

Written 2026-12-20 against commit `9c621f5`. Owner: Kiran Kumar Bairi.

This is the only plan to work from. [PLAN.md](PLAN.md) and [PLAN-REVIEW.md](PLAN-REVIEW.md) stay as the record of earlier CLI tests; where they disagree with this file, this file wins.

Evidence labels: **Tested** means run on this machine (Windows 11, Muse CLI 1.5.1) while writing this plan. **Code** means read in the source at `9c621f5`. **Schema** means the CLI declares it but nobody has run it. **Listing** means it comes from a competitor's own page. Line numbers refer to `9c621f5`.

---

## 1. What we are building

An unofficial, open-source VS Code extension that puts a Claude Code-style chat panel on top of the user's own `muse` CLI.

The release is done when all of these are true:

1. Muse connects when the editor starts or restarts, without a click.
2. Usage is on screen as soon as Meta returns it, before any message is sent.
3. Each permission mode does exactly what its label says. Auto never shows an approval.
4. Every failure has a clear message and a way to recover. There is no blank panel and no endless spinner.
5. No known high or medium security issue, WCAG 2.2 AA in the panel, and a usable layout from 240 px wide.
6. It beats the two direct competitors on the scorecard in section 10.
7. Kiran's name, LinkedIn, GitHub, feedback email and the open-source statement appear in the right places.

Not in this release: voice dictation, tab completion, a cloud or phone version, other model providers, telemetry of any kind.

---

## 2. Owner decisions

Answered by the owner on 2026-12-20. Agents: put the identity values in `src/shared/identity.json` and read them from there, so each one is written once.

| # | Decision | Answer |
| --- | --- | --- |
| D1 | LinkedIn URL | `https://www.linkedin.com/in/kirankumarbairi/` |
| D2 | Public feedback email | `kirankumarbairi1999@gmail.com` |
| D3 | Marketplace publisher ID | `KiranKumarBairi`, which makes the extension ID `KiranKumarBairi.muse-code`. VS Code stores it in lower case, so compare IDs without regard to case. It is permanent |
| D4 | Display name | `Muse Code Panel (Unofficial)` |
| D5 | Make the GitHub repository public | Yes, by the owner, when development is complete and REL-5 has passed. It must be public before publishing, because the listing says "open source" and links to it |
| D6 | "Edit automatically" | Works as in Claude Code: file edits are written without asking, and everything else that needs approval still asks. This reverses part of commit `36b32d1`; approving everything is Auto's job |
| D7 | Panel colours follow the user's VS Code theme, keeping BoardUI's shapes and spacing | Not answered. Go ahead with yes |
| D8 | Version number | `1.0.0`, the first public release by the owner. Earlier 1.x and 2.0.0 builds were private and are not mentioned in public material. The changelog starts at 1.0.0 |

GitHub profile: `https://github.com/BairiKiranKumar`.

"Official-quality" means native behaviour, careful wording and no rough edges. It never means implying that Meta made or approved this. Every public page says "unofficial".

---

## 3. What we know

### 3.1 Muse CLI facts

| Fact | Evidence | Consequence |
| --- | --- | --- |
| Starting `muse serve` took 0.9 to 4.7 s. The first `session/start` took a further 3.8 to 11.4 s; a second one took 2.1 s | Tested | Start at launch, and let the user type while it connects |
| `usage/refresh` returns plan name and subscription state about 1 s after connecting, with no model turn. The extension never calls it | Tested | Main source of usage at startup |
| A second `usage/refresh` right away fails with "rate-limited on this host" | Tested | One call per host start, then fall back |
| **Before the first use in a window, Meta returns no percentages.** `muse usage --json` says `server_sent_no_usage`; `usage/refresh` leaves out `usage` | Tested | Show the last known figures with their time, or say there is no usage yet. Never invent 0% |
| `usage.tier` is an internal ID. The readable plan name is `tierName` | Schema, Tested | Show `tierName` |
| Permission profiles in a saved session: `:read-only`, `:ask-me`, `:auto-review`, `:unrestricted` | Tested | See section 4 |
| Approval modes: `allowAll`, `promptUnmatched`, `onRequest`, `denyUnmatched`. `allowAll` is accepted on top of `:ask-me` | Tested | Candidate for Auto |
| After a profile change, the profile reports approval `onRequest` while the approval mode still reads `allowAll` | Tested | Set the profile first, then the approval mode, then read it back |
| Every approval choice has a `scope`: `once`, `session` or `localPersistent` | Schema | Automatic approval must only use `once` |
| The shell sandbox is not set up on this computer (`setupRequired`) | Tested | Test modes with and without it |
| A hook that crashes or times out lets the edit through | PLAN.md | The hook script must keep failing closed |
| Muse rewinds conversations, not files | PLAN.md | File rewind stays our feature |

### 3.2 Defects found in the private 2.0.0 build

| ID | Severity | Defect | Evidence |
| --- | --- | --- | --- |
| B1 | **Critical** | A repository can run its own program. `museCode.executablePath` has no `scope` and is not listed under `restrictedConfigurations`, so a project's `.vscode/settings.json` can point it at a file in that project, even in Restricted Mode. A test binary inside a workspace ran this way through `resolveExecutable`. **Connecting at startup would remove even the click, so fix this first** | `package.json:258,339`; Tested |
| B2 | High | Auto still asks. It selects `:auto-review` with `onRequest`, and only "Edit automatically" approves on the user's behalf. The two modes are effectively swapped | `controller.js:13,286,510` |
| B3 | High | "Ask before edits" silently becomes "Edit automatically" when edit review is off or broken | `controller.js:183-187` |
| B4 | High | Automatic approval takes the first choice that is not a refusal. That can be a `localPersistent` one, which saves a permanent rule in the user's Muse policy | `format.js:157-159` |
| B5 | High | A waiting card takes focus and puts it on "Yes" when the composer is empty. A user who is about to type can approve with Space or Enter. Digit keys also approve from anywhere outside a text field | `prompts.tsx:33`, `main.tsx:187` |
| B6 | High | Nothing connects until the panel is opened, and a test enforces that | `extension.js:188`, `startup.test.js:11` |
| B7 | High | The folder trust question is a modal inside the connect path, so connecting at startup would pop it up over the editor | `host.js:196-205` |
| B8 | High | If the Muse process dies, the turn vanishes without a message and nothing reconnects | `controller.js:475` |
| B9 | High | No React error boundary: one render error leaves a blank panel | `main.tsx` |
| B10 | Medium | "No usage yet" and "usage failed" look the same, because the reason the CLI gives is dropped | `format.js:126-128` |
| B11 | Medium | Usage is not remembered between restarts. The "As of" time never shows for live data, because the code reads `asOfMs` and the protocol sends `observedAtMs` | `format.js:76` |
| B12 | Medium | If the last chat cannot be resumed, a new one opens and the user is not told | `controller.js:341` |
| B13 | Medium | A failed send restores the text but loses attached images | `controller.js:869` |
| B14 | Medium | The setup card keeps its first reason: after installing the CLI it does not change to "sign in" | `host.ts:325` |
| B15 | Medium | Links in replies can open any absolute or network (`\\server\share`) path | `controller.js:71,1268` |
| B16 | Medium | `~/.config/muse/settings.json` is rewritten every time review starts, even when nothing changed. That also overwrites the backup, so the user's original is lost | `hooks.js:119-127` |
| B17 | Medium | In multi-root workspaces, file paths resolve against whichever file is active now, not the folder the chat started in | `host.js:26`, `controller.js:71` |
| B18 | Medium | Every cursor move posts to every open chat, and every store change re-renders every component | `extension.js:180`, `host.ts:47` |
| B19 | Medium | Checkpoints are never cleaned up, and the whole file is rewritten on each edit | `checkpoints.js` |
| B20 | Medium | High-contrast themes only switch between light and dark | `main.tsx:234` |
| B21 | Medium | `package.json` has no author, repository, bugs or homepage. The root README is one line, there is no changelog, and the third-party notices link to licences instead of including their text | Code |
| B22 | Low | Two different VSIX files are committed to Git | Code |

Healthy today: all 33 tests pass, the type check is clean, `npm audit` reports 0 vulnerabilities, every BoardUI component in use is in its free tier, and a pattern scan of the Git history found no keys.

### 3.3 Competitors

From their own pages on 2026-12-20. No official Meta extension was found.

| | [Muse Code (Unofficial)](https://marketplace.visualstudio.com/items?itemName=corona10.muse-code-unofficial) 0.7.0 | [Muse Spark Code](https://marketplace.visualstudio.com/items?itemName=RandyNorthrup.muse-spark-code) 0.19.3 | [Helicon](https://github.com/HarjjotSinghh/helicon) |
| --- | --- | --- | --- |
| Installs | 840, no ratings | 860, no ratings | 123 GitHub stars |
| Modes | Muse's raw names; Allow all sits behind a setting | Manual, Edit automatically, Plan, Auto, Bypass | Muse's raw names, never bypassed |
| Usage | Not mentioned | Account and usage window, local cost page | 5-hour and weekly meter |
| File rewind | Not mentioned | Only for some backends | Not mentioned |
| Also has | `!` shell commands, inline diffs | MCP, PDF, voice, Git and PR drafts, tab completion | Desktop app, goals, WSL |

We will not win by counting features. We win by having modes that do what they say, usage that is already there, rewind for files, recovery from every failure, and real accessibility.

---

## 4. Permission modes: the contract

This section is binding. If the code and this table differ, the code is wrong.

| | Ask before edits | Edit automatically | Plan | Auto |
| --- | --- | --- | --- | --- |
| Claude Code equivalent | Manual | Accept edits | Plan | Auto, but it approves everything |
| Profile | `:ask-me` | `:ask-me` | `:read-only` | `:ask-me` |
| File edit | Diff, then wait | Written, with a checkpoint | Blocked | Written, with a checkpoint |
| Shell command | Card, then wait (needs V3) | Follows Muse's own rules | Read-only | Runs |
| Protected file, new network address | Card | Card | Card or blocked | Runs |
| Muse asks the user a question | Shown | Shown | Shown | Shown: it is a question, not an approval |
| Approval cards | Yes | Yes, except for file edits | Yes | **Never** |
| Folder in Restricted Mode | Forced to Plan | Forced to Plan | Plan | Not available |

Rules:

1. **Auto has two layers.** The host is set not to ask. If a request arrives anyway, the extension answers it at once with the approving choice whose scope is `once`. If there is none, it denies and adds one line to the transcript. It never shows a card and never picks `session` or `localPersistent`.
2. **Auto is confirmed once, ever**, the first time the user selects it: "Auto approves everything Muse wants to do, including shell commands and network access. It does not ask again." After that it is in the `Shift+Tab` cycle and can be the default mode.
3. **Ask fails closed.** If edit review is off or broken, the chat runs with `:read-only`, and a card says "Turn on edit review to let Muse edit" with **Turn on review** and **Use Edit automatically**. It never quietly changes mode.
4. The label shows what the host confirmed, not what was requested. While a change is in progress the control is busy; if it fails, the old mode stays and a toast says why.
5. Changing mode mid-turn applies to the next action. Switching to Auto settles every waiting card. Switching to Edit automatically settles waiting file edits only.
6. The mode is saved per chat and survives restart, resume, fork and rewind. Subagents follow their parent chat.
7. `Shift+Tab` order: Ask, Edit automatically, Plan, then Auto once confirmed.
8. "Yes, and don't ask again in this chat" on an edit card switches to Edit automatically.

`:unrestricted` (no sandbox at all) is not offered in 1.0.

### Verify before building

These need a real model. Use a scratch Git repository, the cheapest model, and stop at 12 turns in total. Record the results in section 12.

| ID | Question | If the answer is bad |
| --- | --- | --- |
| V1 | In `:ask-me` with `allowAll`, do these finish with no prompt: edit a file, `npm install`, a web request, a write to a protected file? Run with the sandbox both missing and set up | If commands are refused instead of allowed, use `onRequest` for Auto and let layer 2 approve each request. If both fail, stop and ask the owner about `:unrestricted` |
| V2 | In `:ask-me` with `onRequest`, which shell commands does Muse ask about? | Write the mode descriptions to match |
| V3 | What is the shell tool called in a `PreToolUse` hook, and does denying it block the command? | If it cannot be gated, the Ask description says "Muse decides when to ask about commands" |
| V4 | Does a hook in the user's settings run for a real model edit in an untrusted folder? | Ask mode needs a trusted folder |
| V5 | Does a started but unused session show up in `muse resume`? (Use `--provider echo`; it is free) | If so, start the session on first focus, not at launch |

---

## 5. Connection and usage

### 5.1 Startup

Activate on `onStartupFinished`, so editor startup is never blocked.

```text
editor ready
  ├─ 0 ms     register commands; status bar shows the last known usage and its time
  ├─ async    find the CLI  ── missing ──▶ status bar "Muse: set up", no popup
  ├─ ~1-5 s   muse serve is up
  │     ├─ account/read   ── signed out ─▶ status bar "Muse: sign in"
  │     ├─ usage/refresh  ─▶ status bar and panel
  │     └─ model/list
  └─ session: resume the last chat, or start one (see V5)
```

- Never show a modal at startup. If the folder has no saved trust answer, start without `--trust-workspace` and show a trust card in the panel. Choosing **Trust folder** restarts the host.
- No folder open: connect and show usage, but do not start a session.
- The composer works from the first frame. A message sent early shows as "Waiting for Muse…" and goes out once connected.
- Add `museCode.connectOnStartup` (default `true`).
- Installing the CLI or finishing sign-in is noticed automatically, by checking again when the terminal closes or the window regains focus. "Check again" stays as a fallback.

### 5.2 Connection states

One state machine in the host manager. The panel and status bar only display it.

| State | Composer | What the user sees |
| --- | --- | --- |
| `starting` | Accepts text and queues it | "Connecting to Muse…"; after 8 s, "Still connecting. The first start can take a little longer." |
| `ready` | Normal | Nothing |
| `reconnecting` | Accepts text and queues it | Slim bar: "Muse stopped. Reconnecting…" |
| `cliMissing` | Keeps the draft | Setup card: install |
| `cliTooOld` | Keeps the draft | Setup card: update, with found and required versions |
| `signedOut` | Keeps the draft | Setup card: sign in |
| `failed` | Keeps the draft | Error card: plain reason, **Try again**, **Show log** |

- Decide the state from error types, exit codes and `account/read`, not by matching words in messages.
- Time limits: 20 s to start the host, 60 s to open a session, 15 s for other requests.
- If the host dies, retry after 1, 3 and 10 s, then go to `failed`. Reset the count after 5 healthy minutes.
- If a turn was running, add to the transcript: "Muse stopped before this reply finished. Your chat is saved." with **Try again**. Never resend a prompt automatically, because it may already have changed files.

### 5.3 Usage

Order: remembered value, then `usage/refresh` once per host start, then `usage/read`, then `muse usage --json` for older CLIs or when rate-limited. After that, live `usage/changed` events. Ask again after a window's reset time passes.

Remember the last reading in `globalState` with its observation time and a hash of the account label. Clear it when the account changes.

| Situation | Panel and status bar |
| --- | --- |
| Loading, nothing remembered | Skeleton meters; status bar "Muse" |
| Figures received | Meters, plan name, reset time |
| Showing a remembered figure | Meters plus "As of 14:05" |
| A remembered window has since reset | Drop that window's figure |
| Subscriber, but Meta sent no figures | Plan name plus "No usage reported in this window yet. Meta sends it after your first message." |
| No subscription | "This account has no Muse Code plan." with a link |
| Failed | "Could not load usage." with **Try again** |

This is as immediate as Meta allows: on the first use of a new window, no client can show a percentage that the server does not send.

---

## 6. The panel

### 6.1 Which message goes where

| Kind | Use it for | Never for |
| --- | --- | --- |
| Toast (BoardUI `toast`, bottom, above the composer) | Results of something the user just did: copied, renamed, mode change failed. 5 s, pauses on hover and focus, 3 at most | Anything the user must act on |
| Transcript line | Things that are part of the conversation: compacted, rewound, turn failed, change not reviewed | Copy confirmations |
| Card above the composer | Decisions: approvals, questions, plan ready, trust, turn on review | Information |
| Full-panel card | Cannot continue: setup, sign-in, crash | Temporary problems |
| Slim bar under the header | Ongoing conditions: reconnecting, Restricted Mode | One-off events |
| VS Code notification | A decision is waiting and the panel is hidden | Anything already visible in the panel |

Error wording: say what happened, what it means for the user's work, and what to do next. No stack traces, no error codes on their own, no "Oops". Every error offers an action, and **Show log** opens the output channel.

### 6.2 Loading

- Panel opening: a static skeleton in the HTML, visible before JavaScript runs.
- History, models and usage: skeleton rows, shown only after 150 ms so that fast loads do not flicker.
- Working: one indicator with the current activity ("Editing app.ts", "Running npm test") and elapsed time. It never overlaps the composer.
- Every loader has a time limit that ends in an error with an action.

### 6.3 Composer

Keep what works today (mentions, slash commands, images, steering, model and effort, context percentage). Add:

- Queued messages shown above the box, each with edit and remove.
- Drag and drop files and images. Image thumbnails. Attachments survive a failed send.
- Up arrow in an empty composer recalls the previous prompt.
- The draft is saved per chat and survives a reload.
- `!command` runs a shell command through `session/userShell` (Schema).
- Large pastes collapse into a removable attachment chip.
- Enter never sends while an input method is composing text.

### 6.4 Transcript

- Order: user message, thinking (collapsed, with duration), tool rows, reply, changed-files summary.
- Tool rows take one line by default: icon, verb, target, result. Edits show a short diff; commands show input and the last lines of output. Failures open automatically.
- After each turn that changed files: "3 files changed +42 −7", with **Review changes** and **Rewind**.
- Syntax highlighting using the editor theme. Copy buttons on code and replies.
- Streaming never scrolls away from something the user is reading, and selecting text survives streaming.
- The design is our own. Do not copy Claude's name, logo, icons or source code.

### 6.5 Look

- Map BoardUI's semantic tokens for background, text, border, focus and errors to `--vscode-*` variables, in one file, with BoardUI's values as fallbacks. Use VS Code's font family and size for text and the editor font for code.
- Follow BoardUI's rules: semantic tokens only, its type utilities, Remix icons. No gradients, emoji or decorative animation.
- Short sentence-case labels. Toolbar buttons all have tooltips.

### 6.6 Accessibility (WCAG 2.2 AA)

- Every action works by keyboard, with visible focus and no traps. Focus returns to a sensible place when a card closes.
- **A waiting card never takes focus from the composer.** It is announced, and `Ctrl+Enter` moves to it. Choices ignore input for the first 500 ms. Digit keys work only when focus is inside the card. This fixes B5.
- Screen readers hear: connected, Muse started, approval needed, finished, errors. They do not hear every streamed word.
- Text contrast of 4.5:1 and control contrast of 3:1 in Light Modern, Dark Modern, and both high-contrast themes. In high contrast, every surface has a border and state is never shown by colour alone.
- Targets at least 24 by 24 px. Reduced motion stops all looping animation. Zoom to 200% works.
- The suggestion list follows the ARIA combobox pattern. Scroll areas are tab stops only when they scroll.

### 6.7 Sizes

Must work at widths 240, 320, 400, 600 and 1200 px and heights 300 and 900 px: nothing overlaps, no horizontal page scroll, and Send, Stop and the mode are always reachable. Controls that do not fit move into the "+" menu; they do not disappear. (Today the model picker is hidden below 340 px.)

### 6.8 Speed

| Measure | Target |
| --- | --- |
| `activate()` | Under 50 ms |
| Panel first paint | Under 200 ms |
| Open a 1,000-item chat | Under 700 ms |
| Typing while a reply streams | 95% of key presses under 16 ms |
| Package size | Under 800 KB |
| Extension host when idle | No timers faster than 60 s |

---

## 7. Author and feedback

| Place | Content |
| --- | --- |
| `package.json` | `author` (Kiran Kumar Bairi, GitHub URL), `repository`, `homepage`, `bugs` (issues URL and email), `license`, `qna` |
| README, last section | "Built by Kiran Kumar Bairi", LinkedIn, GitHub, email, and the open-source statement |
| **About** in the panel's More menu | Version, CLI version, author links, licence, **Send feedback**, third-party notices, unofficial notice |
| Command **Muse Code: Send Feedback** | Choose **Open a GitHub issue** or **Send an email**. Both are prefilled with extension, CLI, editor and system versions only. Never chat text, paths or the account name |
| `LICENSE` | "Copyright (c) 2026 Kiran Kumar Bairi" |

About text:

> Muse Code Panel is free and open source under the MIT License. Use it, change it and share it. It is an independent project by Kiran Kumar Bairi and is not made or endorsed by Meta. Found a problem or have an idea? Feedback is welcome by email or on GitHub.

No popups asking for ratings, stars or feedback. VS Code's guidelines advise against them.

---

## 8. Work packages

### Rules for every agent

1. Work on one ID at a time, on a branch `feat/<ID>` from `develop`, and open a pull request. Do not merge your own.
2. Stay inside the files your lane owns. If you need a change elsewhere, ask that lane or add it to the shared protocol file in a separate small pull request.
3. Write the failing test first for every bug. Link the defect ID.
4. Never touch the real `~/.config/muse/settings.json` or Muse data in tests. Set `XDG_CONFIG_HOME` and `XDG_DATA_HOME` to temporary folders and use `--provider echo`. Only section 4's checks may use a real model.
5. Do not edit `vendor/muse-sdk`.
6. Never publish, push tags, change repository visibility or create accounts. Those belong to the owner.
7. New dependencies need a reason in the pull request. Check BoardUI's free components first.
8. Report what you ran and what it printed. "Should work" is not a result. If something was not tested, say so.

A task is done when its acceptance line is proven, `npm run check` passes, the changelog has a line, and before-and-after screenshots are attached for visual changes.

### Phase 0: foundations (one agent, in order)

Nothing else starts until this is merged.

| ID | Task | Accepted when |
| --- | --- | --- |
| F0 | **Fix B1.** Set `executablePath` to `"scope": "machine"`. Set `defaultMode` and `contributorMode` to `"application"`. List all of them in `restrictedConfigurations`. Also refuse a relative `executablePath` in code | A workspace setting pointing to a program inside the workspace is ignored, in trusted and Restricted Mode |
| F1 | Move `source/*` to the repository root with `git mv`. Delete both VSIX files from Git and ignore `*.vsix` | History follows the files; build, test and package pass |
| F2 | Split `controller.js` (1,417 lines), with no behaviour change, into `session`, `modes`, `review`, `rewind`, `history`, `attachments` and `messages`. Split `host.js` into `process`, `trust`, `usage` and `reviewSetup` | All tests pass; no file over 400 lines |
| F3 | One typed protocol file for every message between panel and extension, used by both sides. Check all incoming messages at runtime | An unknown or malformed message is dropped and logged |
| F4 | Type-check the extension code (`checkJs`, `@types/vscode`). Add ESLint. `npm run check` runs lint, types, unit tests and build | One command, clean |
| F5 | Bundle the extension with esbuild; keep the hook script as a separate file | The package installs and connects |
| F6 | Test tools: a scripted fake Muse host, a browser page that loads the panel with recorded states, and `@vscode/test-electron` | One sample test of each kind passes |
| F7 | CI on Windows, macOS and Linux running `npm run check`, editor tests and packaging. Pin actions by commit. Add Dependabot and CodeQL | Green on all three |

### Phase 1: five lanes in parallel

**Lane A, security.** Owns `src/security/`, `src/review/`, `hook/`, `checkpoints`, `trust`.

| ID | Task | Accepted when |
| --- | --- | --- |
| A1 | Files opened from chat must resolve, after following links, inside the workspace. Reject network and device paths. Ask before opening anything else (B15) | Tests cover `..`, absolute, `\\server\share`, `\\?\` and symlinks |
| A2 | Write Muse settings only when they change. Keep the first backup forever and preserve file permissions and unknown keys (B16) | Two starts leave the file byte-identical |
| A3 | Remove hooks left by the `muse-local.muse-code` ID. Make `uninstall.js` and the settings link work with `KiranKumarBairi.muse-code` | A settings file with the old hook ends with exactly one, ours |
| A4 | Checkpoints: one file per record, 30-day and 200 MB limits, owner-only permissions, and a **Delete Checkpoints** command (B19) | Limits tested; 200 edits do not slow down |
| A5 | Remove tokens, home paths and account names from the output channel. Compare tokens in constant time in both local servers | Tested with sample log lines |
| A6 | Write `SECURITY.md` with a threat model: hostile repository, hostile model output, other local programs, hostile web page | Reviewed against the code, not only written |

**Lane B, connection and usage.** Owns `src/host/`, `src/status/`.

| ID | Task | Accepted when |
| --- | --- | --- |
| B-1 | Startup in 5.1, replacing the test that forbids it (B6). Needs F0 | Restarting the editor connects without a click; no modal appears |
| B-2 | Move trust into a panel card (B7) | An unknown folder starts untrusted and shows the card once |
| B-3 | State machine, time limits and reconnect in 5.2 (B8) | The fake host is killed, hung and slowed, and each case ends in the right state |
| B-4 | Usage in 5.3 (B10, B11) | Every row of the table has a test; a remembered value shows before the host is up |
| B-5 | Noticing install and sign-in without "Check again" (B14) | The setup card moves from install to sign-in to ready |
| B-6 | Fix each chat to the folder it started in (B17). Debounce editor events and post only to visible panels (B18). Set `extensionKind` to `["workspace"]` for remote use | Multi-root test; no messages to hidden panels |

**Lane C, modes and chat logic.** Owns `src/chat/`.

| ID | Task | Accepted when |
| --- | --- | --- |
| C1 | Run V1 to V5 and record the results in section 12 | All five answered with output |
| C2 | Build section 4 exactly (B2, B3). Set the profile, then the approval mode, then read both back | The tests in section 9 pass for all four modes |
| C3 | Automatic approval uses only choices with scope `once` (B4) | A request whose first choice is `localPersistent` never uses it |
| C4 | If V3 allows it, gate shell commands in Ask with the hook. "Don't ask again" matches that exact command, in that chat only | `npm test` allowed does not allow `npm test && rm x` |
| C5 | Queue, retry and images that survive a failed send (B13). Tell the user when a chat could not be resumed, and keep it in history (B12) | Tests for each |
| C6 | Turn summary of changed files, with review and rewind. Say when a shell command may have changed files that cannot be restored | Counts match Git in a scratch repository |

**Lane D, panel.** Owns `webview/`.

| ID | Task | Accepted when |
| --- | --- | --- |
| D-1 | Error boundaries around the app, each transcript entry and each card, with **Reload panel** and **Copy details** (B9) | A forced error in one entry leaves the rest working |
| D-2 | Store with selectors, and an item index by ID. Load history in one update. Re-render only the Markdown block that is changing. Skip drawing off-screen entries with `content-visibility`, then measure before adding a virtual list (B18) | Targets in 6.8 |
| D-3 | Toasts, cards, bars, skeletons and wording from 6.1 and 6.2 | Every state in 5.2 and 5.3 has a screenshot |
| D-4 | Theme mapping and high contrast (6.5, B20) | Screenshots in four themes; contrast checked by tool |
| D-5 | Composer (6.3) | Keyboard-only and input-method tests |
| D-6 | Transcript (6.4) | Recorded long chat, streaming, failure and diff states |
| D-7 | Accessibility (6.6), including the approval guard (B5) | axe reports no violations; a screen-reader pass with NVDA is written up |
| D-8 | Layout at every size in 6.7 | Screenshot set with no overlap |
| D-9 | About view (section 7) | Links come from `identity.json`, opened by the extension and not by the page |

**Lane E, release material.** Owns the root Markdown files, `.github/`, `package.json` metadata, `media/`.

| ID | Task | Accepted when |
| --- | --- | --- |
| E1 | Section 7 metadata, About text and the feedback command | Packaging shows no warnings |
| E2 | README for GitHub and the Marketplace: what it is, 4 real screenshots, install, modes table, privacy, limits, author. Images by `https`, no SVG | Every claim has a passing test or a listed limit |
| E3 | `CHANGELOG`, `CONTRIBUTING`, `CODE_OF_CONDUCT`, `SUPPORT`, issue forms, pull request template | Present and specific to this project |
| E4 | Full licence texts in the third-party notices, generated at build time | CI fails if a bundled package is missing |
| E5 | Own icon: a simple mark that does not look like Meta's, 256 px PNG plus a one-colour activity bar SVG | Clear at 16 and 128 px on light and dark |
| E6 | A four-step VS Code walkthrough: install, sign in, choose a mode, send a message | Each step completes by itself |

### Phase 2: closing the gaps

Start when Phase 1 is merged. Each item ships only if it works fully; otherwise it moves to 1.1.

| ID | Task | Source |
| --- | --- | --- |
| P1 | Sign in and out from the panel | `account/loginStart`, Schema |
| P2 | MCP servers: list, state, sign in | `muse mcp`; a competitor has this |
| P3 | `!` shell commands | `session/userShell`, Schema |
| P4 | Export a chat as Markdown; copy a reply | `muse export` |
| P5 | Archive or hide chats in history | Local list, as rename works today |
| P6 | Side question that does not join the chat | `session/sideChat`, accepted in earlier tests |
| P7 | Review all changes of a chat in VS Code's multi-file diff | From checkpoints |

### Phase 3: release

| ID | Task | Who |
| --- | --- | --- |
| REL-1 | Full test pass (section 9) on Windows, macOS and Linux | Agent, on real machines |
| REL-2 | Independent security review of the whole diff by an agent that wrote none of it | Agent |
| REL-3 | Scorecard against competitors (section 10) | Agent |
| REL-4 | One week of daily use by the owner in VS Code and Antigravity, with no high-severity bug | Owner |
| REL-5 | Check the repository before it goes public: secrets, personal paths, licences, the commit email in history | Agent, then owner |
| REL-6 | Release check script: fails on a missing identity value, a leftover `muse-local`, a private repository, a version or changelog mismatch, missing notices, unexpected files in the package, or size over the limit | Agent |
| REL-7 | Publishing workflow: Marketplace through Trusted Publishing (`vsce publish --oidc`, vsce 4 or later, Node 22 or later), because global tokens retire on 2027-01-27. Open VSX as well, since many VS Code-based editors install from there | Agent writes it, owner runs it |
| REL-8 | Publish as a pre-release first, then 1.0.0 after a week without a high-severity issue | Owner |

### Order

```text
F0 → F1 → F2 → F3 → F4 → F5 → F6 → F7
                                     ├─ Lane A ─┐
                                     ├─ Lane B ─┤
                                     ├─ Lane C ─┼─ Phase 2 ─ Phase 3
                                     ├─ Lane D ─┤
                                     └─ Lane E ─┘
C1 comes before C2 and C4.   B-3 and B-4 come before D-3.   A1 comes before D-6.
```

If time runs short, cut Phase 2 first, then D-6's syntax highlighting. Do not cut F0, lanes A to C, or D-1, D-3 and D-7.

---

## 9. Tests

| Level | What | Where |
| --- | --- | --- |
| Unit | Formatting, modes, usage, paths, hooks, checkpoints | Every change |
| Fake host | Connection, approvals, crashes, slow and malformed replies | Every change |
| Panel in a browser | Screenshots by theme and size, axe, keyboard, speed | Every change |
| Real editor | Activation, commands, Restricted Mode, multi-root, uninstall | Every change, 3 systems |
| Echo provider | Real `muse serve`, isolated folders, no model cost | Before release and on request |
| Real model | Section 4 checks and a short smoke test | Before release only |

### Mode tests, run for every mode

1. Edit a file, create a file, run a command, write to a protected file, call a new network address.
2. The same from a subagent.
3. Change mode while a card is waiting, and while a turn is running.
4. Restart the editor, resume, fork, rewind: the mode is unchanged.
5. Break the review hook: Ask becomes read-only; nothing is written unseen.
6. Restricted Mode: every mode is Plan.
7. **Auto, 100 scripted requests of every kind: zero cards, zero notifications, zero saved rules.**

### Failure tests

CLI missing; CLI too old; signed out; sign-in expired mid-turn; host killed while idle, while replying and while waiting for approval; host hung; disconnected network; usage limit reached; full disk; corrupt Muse settings; corrupt checkpoint; empty model list; 20 MB image; panel closed during approval; two windows on one folder; computer sleep and wake.

For each: the right message appears, the draft survives, recovery works without reloading the window, and nothing was written unseen.

---

## 10. Scorecard

Install all three in clean VS Code profiles on the same computer and time them. Publish the method if we quote any number. Claim "better" only for rows that were measured.

| Check | Goal |
| --- | --- |
| Editor ready to chat ready, no clicks | Fastest |
| Usage or a clear reason shown before the first message | Yes; note what the others show |
| Auto, 20 mixed actions | 0 prompts |
| Ask, 20 edits | 20 reviewed before writing |
| Rewind after 3 edits, one changed by hand | Restores 2, warns about 1 |
| Kill the Muse process mid-reply | Recovers, says what happened |
| Open a 1,000-item chat | Fastest |
| Keyboard only, from install to first edit | Possible |
| axe violations | 0 |
| Package size | Smallest |

---

## 11. Risks

| Risk | Response |
| --- | --- |
| Auto runs something harmful | One clear confirmation, sandbox kept where available, checkpoints for edits, and a visible mode label. The README says plainly what Auto does |
| Meta changes the protocol | Compare the schema fingerprint on connect. Warn on unknown versions, do not block. Run weekly CI against the newest CLI |
| Meta objects to the name | Decision D4, "Unofficial" everywhere, own icon |
| Experimental methods disappear | Each has a fallback or hides its feature |
| Five lanes collide | File ownership, the shared protocol file, small pull requests |
| macOS and Linux were never tested | CI from Phase 0, real machines before release. Say "untested" until then |

---

## 12. Progress

Agents update this table in the same pull request as the work.

| ID | State | Pull request | Result |
| --- | --- | --- | --- |
| V1 to V5 | Done | Local | See "Verification results" below |
| F0 to F7 | Done, merged to `develop` | `feat/phase0` | `npm run check` clean: 38 unit and 3 integration tests. CI YAML validated, not run on GitHub |
| Lane A | Not started | | |
| Lane B | Not started | | |
| Lane C | Not started | | |
| Lane D | Not started | | |
| Lane E | Not started | | |
| Phase 2 | Not started | | |
| Phase 3 | In progress | `feat/release-tools` | REL-5 agent half, REL-6, REL-7, PUBLISHING.md. REL-8 is owner. | |

### Verification results (V1 to V5)

Run 2026-12-20 against Muse CLI 1.5.1 in a scratch Git repository, model `muse-spark-1.3`, 8 of 12 real-model turns. Sandbox state: `setupRequired` (Windows sandbox users missing); only the sandbox-missing half was tested. The real `~/.config/muse/settings.json` was unchanged (SHA-256 compared before and after).

| ID | Answer | Consequence |
| --- | --- | --- |
| V1 | `:ask-me` + `allowAll`: a file write, a `web_fetch` and an edit of `.env` all completed with **zero** approval requests. Shell (`powershell`) failed before any approval with `sandbox enforcement unavailable: windows_elevated setup_required`. `.env` is not a protected write. After `allowAll`, `permissionState.axes.approval` still reads `onRequest` while `approvalMode.mode` reads `allowAll`: read the `approvalMode` object | Auto = `:ask-me` + `allowAll`, with layer 2 as the safety net. Shell commands cannot run anywhere while the sandbox is missing; say so in the mode descriptions and README, and surface the environment error in the transcript |
| V2 | `:ask-me` + `onRequest`: neither `node -v` nor `npm init -y` produced an approval; both failed on the missing sandbox. Sandbox-on behaviour untested | Ask description: "Muse decides when to ask about commands"; do not promise a card per command |
| V3 | The shell tool is `powershell` on Windows in `PreToolUse` (`tool_input.command`). A hook `deny` blocks it (`status: rejected`, "tool blocked by hook") | C4 can gate shell commands in Ask via the hook |
| V4 | A user-level `PreToolUse` hook runs for a real `write_file` in an untrusted folder without `--trust-workspace` | Ask mode does not require a trusted folder |
| V5 | An unused `session/start` (`--provider echo`) appears in `session/list` with `turnCount: 0` only while that host runs; it is not in `muse sessions`, and its folder is deleted when the host exits | Starting a session at launch is acceptable; still hide empty chats other than the current one |
