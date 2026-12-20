# Contributing to Muse Code Panel

This is an unofficial VS Code extension. It is not made or endorsed by Meta. Please do not imply otherwise in issues, pull requests or docs.

## Setup

```bash
npm ci
npm run check
```

Use Node 24. `npm run check` runs ESLint, TypeScript (`tsconfig.json` and `jsconfig.json`), unit tests, the fake-host and Playwright panel tests, and the bundle.

`npm test` is unit tests only. `npm run test:integration` is the fake Muse host plus the panel harness. `npm run test:editor` launches VS Code via `@vscode/test-electron` and is slower; CI runs it.

Do not add a runtime npm dependency without a reason in the pull request. Check BoardUI's free components first (`npx boardui add <name> --dir webview`).

## Branch rules

From [docs/RELEASE-PLAN.md](docs/RELEASE-PLAN.md) section 8:

1. One task ID at a time, on a branch `feat/<ID>` from `develop`. Open a pull request. Do not merge your own.
2. Stay inside the files your lane owns. If you need a change elsewhere, ask that lane or add it to the shared protocol file in a separate small pull request.
3. Write the failing test first for every bug. Link the defect ID (B1, B15, …).
4. Never touch the real `~/.config/muse/settings.json` or Muse data in tests (see below).
5. Do not edit `vendor/muse-sdk`.
6. Never publish, push tags, change repository visibility or create accounts. Those belong to the owner.
7. New dependencies need a reason in the pull request.
8. Report what you ran and what it printed. "Should work" is not a result.

A task is done when its acceptance line is proven, `npm run check` passes, the changelog has a line, and before-and-after screenshots are attached for visual changes.

Lane ownership (Phase 1):

| Lane | Owns |
| --- | --- |
| A | `src/security/`, `src/review/`, `hook/`, checkpoints, trust |
| B | `src/host/`, `src/status/` |
| C | `src/chat/` |
| D | `webview/` |
| E | root Markdown, `.github/`, `package.json` metadata, `media/` (except generated `media/dist`) |

Do not edit `docs/RELEASE-PLAN.md` unless you are recording a result that the plan asks you to record.

## Test isolation

Never read or write the real Muse config or data directories in tests.

- Set `XDG_CONFIG_HOME` and `XDG_DATA_HOME` to temporary folders.
- Use `--provider echo` when a real `muse serve` is required without a model.
- Only the section 4 mode checks in the release plan may use a real model, in a scratch Git repository, cheapest model, and a hard cap of 12 turns.
- Do not log tokens, home paths or account names.

## Pull requests

Use the pull request template. Include the task ID in the title (`E3: …`, `A1: …`). Keep the changelog line at the top of the `1.0.0` summary if you are Lane E; other lanes add a bullet under the existing headings so merges do not collide.

## Licence

Contributions are under the MIT License (see [LICENSE](LICENSE)). By opening a pull request you agree they may be distributed under that licence.
