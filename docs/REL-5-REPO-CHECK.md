# REL-5: repository check before going public

Agent half, 2026-12-20, worktree `c:\Projects\mc-rel`, branch `feat/release-tools`. History was **not** rewritten.

Scans:

- `gitleaks` npm package does not expose a binary on Windows (`npx -y gitleaks` → "could not determine executable to run").
- Downloaded [gitleaks v8.30.1](https://github.com/gitleaks/gitleaks/releases/tag/v8.30.1) `windows_x64` and ran `gitleaks detect --source . --no-banner --redact --verbose`: **53 commits scanned, no leaks found**.
- Regex scan of `git log -p --all` for `AKIA…`, `ghp_`, `github_pat_`, `sk-`, `-----BEGIN … PRIVATE KEY-----`, `AIza…`, `client_secret`, `api_key`, `VSCE_PAT`, `OVSX_TOKEN` **values**: no secret material. Hits were only the new workflow/docs referring to the secret **name** `OVSX_TOKEN`.
- `git log -S` for `C:\Users\KiranKumar Bairi` and `C:\Projects`: no commits.
- Working tree grep for those personal paths: none.

## Findings

| Severity | Finding | Evidence | Fix |
| --- | --- | --- | --- |
| **High** (owner confirm) | BoardUI source will be in a **public** Git repo. Free source is MIT; Pro source must not be published. | [boardui.com/license](https://www.boardui.com/license) (updated 2 December 2026): *Free source* is “published on GitHub under the MIT licence, and may be used under MIT terms wherever it came from.” *Pro source* is anything with a PRO badge / licence key. “What you cannot do” includes redistributing Pro source in a public repository. Used trees: `webview/components/base/*` (button, tooltip, textarea, spinner, segmented-control, search-field, radio, progress, notification, meter, kbd, input, dropdown, divider, checkbox, chip, avatar), `application/composer-loader`, `application/agent-thinking`, `foundations/template-copy`, `foundations/direction`. Catalog page https://www.boardui.com/components lists those names except `template-copy` (a foundation imported by free components). | Owner: confirm none of these carry a PRO badge and that no BoardUI licence key lives on this machine or in CI. If any file is Pro, delete it from Git before visibility changes and replace with a free component. Do not rewrite history unless you choose to (see below). |
| **Low** | Vendored `@muse-code/sdk` 1.4.28 may be redistributed. | `vendor/muse-sdk/package.json` `"license": "MIT"`; `vendor/muse-sdk/LICENSE` “Copyright (c) Meta Platforms, Inc. and affiliates.” MIT grants use, copy, modify, merge, publish, distribute, sublicense, sell, provided the copyright notice is included. `NOTICE.md` says dist/src only, unmodified, from https://github.com/meta-models/muse-code-sdk. The VSIX already includes `vendor/muse-sdk/LICENSE`. | No code change. Keep `LICENSE` (and `NOTICE.md`) in the package; `release:check` already requires the licence file. |
| **Low** | Two Git author names, one email. | `git log --all --format='%an <%ae>' \| sort -u` → `KIRAN KUMAR <kirankumarbairi1999@gmail.com>` and `kirankumarbairi <kirankumarbairi1999@gmail.com>`. The address is the public feedback email in `identity.json` / `package.json` `bugs.email` / README. | Optional: set `user.name` to **Kiran Kumar Bairi** for future commits. Rewriting old commits to a GitHub noreply address is **not** required (the email is already public) and is an owner decision if you still want it. |
| **Low** | Private-build version `3.0.0` in a local smoke script. | `scripts/smoke-connect.js` used `packageJSON.version: '3.0.0'`. Not shipped (`.vscodeignore` excludes `scripts/**`). | Changed in this working tree to `1.0.0`. |
| Info | Generic Windows paths in tests, not the owner’s profile. | `test/hooks-legacy.test.js`: `C:\Users\x\…`. `test/feedback.test.js`: `C:\Users\acct\…` as a fixture that must **not** appear in feedback URLs. `test/core.test.js`: `C:\store\example.muse-code\…`. | No change. |
| Info | Legacy publisher ID remains only where it is meant to. | `src/security/hooks.js` `LEGACY_EXTENSION_IDS`, `test/hooks-legacy.test.js`, changelog/plan, `release:check` allowlist. | No change. |
| Info | Repository is still **private**. | `gh repo view BairiKiranKumar/Muse-Code-Visual-Code --json visibility` → `PRIVATE`. `npm run release:check` fails on that until you make it public (see [PUBLISHING.md](PUBLISHING.md) step 2). | Owner, after this file’s High row is accepted. |
| Info | Changelog still `## [1.0.0] - Unreleased`. | Expected until you date 0.9.0 or 1.0.0. | Owner at publish time. |

## Owner decisions (do not do from an agent session)

1. Make the GitHub repository public (after the High BoardUI row).
2. Rewrite Git history (filter-repo / BFG) **only if** you later find a real secret or Pro BoardUI source in old commits. gitleaks found none. A rewrite would force every clone to reset.
3. Create Marketplace / Open VSX accounts, tokens, and the `marketplace` GitHub environment ([PUBLISHING.md](PUBLISHING.md)).

## Not changed

- No `git filter-branch`, `filter-repo`, or force-push.
- `vendor/muse-sdk` was not edited (release-plan rule 5).
