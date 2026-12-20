# Contributing

Thanks for wanting to help! This is an unofficial extension, not made or endorsed by Meta, so please don't imply otherwise in issues, PRs or docs.

## Setup

You'll need Node 22 or later (CI uses Node 24).

```bash
npm ci
npm run check
```

`npm run check` runs ESLint, TypeScript, unit tests, the fake-host and Playwright panel tests, and the bundle.

- `npm test`: unit tests only
- `npm run test:integration`: fake Muse host plus the panel harness
- `npm run test:editor`: launches a real VS Code via `@vscode/test-electron` (slower; CI runs it)

To try your changes, run `npm run package` and install the VSIX with **Extensions: Install from VSIX…**.

## Project layout

| Folder | What's there |
| --- | --- |
| `src/host/` | Starting and talking to `muse serve`, auth, CLI discovery |
| `src/chat/` | Chat controller: sessions, messages, review, rewind, history |
| `src/security/` | Path checks, checkpoints, hooks, trust, log redaction |
| `src/review/`, `hook/` | Edit-review server and the Muse `PreToolUse` hook |
| `webview/` | The React panel UI |
| `vendor/muse-sdk/` | Meta's MIT-licensed SDK, vendored unmodified. Please don't edit it. |

## Guidelines

1. Branch from `develop` and open a pull request against it.
2. For a bug fix, add a test that fails without the fix.
3. Tests must never touch your real `~/.config/muse/settings.json` or Muse data. Point `XDG_CONFIG_HOME` and `XDG_DATA_HOME` at temporary folders, and use `--provider echo` when you need a real `muse serve` without a model.
4. Don't add a runtime dependency without explaining why in the PR. For UI pieces, check BoardUI's free components first (`npx boardui add <name> --dir webview`).
5. Add a line to `CHANGELOG.md` for user-visible changes.
6. For visual changes, attach before and after screenshots.
7. Say what you ran and what it printed. "Should work" isn't a test result.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
