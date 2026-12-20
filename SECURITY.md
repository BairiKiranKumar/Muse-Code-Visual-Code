# Security Policy

## Reporting

Report suspected vulnerabilities privately to **kirankumarbairi1999@gmail.com** (see `src/shared/identity.json`). Include steps to reproduce, impact, and your environment (extension version, Muse CLI version, OS).

## Supported Versions

| Version | Supported |
| --- | --- |
| 3.0.x | Yes |
| 2.0.x and older | No |

## Threat Model

Muse Code Panel is an unofficial VS Code front end for the Muse CLI. The extension assumes the Muse CLI and VS Code are trusted; the main risks are untrusted workspace content, malicious or mistaken model output, other programs on the machine, and network attackers trying to reach the extension's loopback servers.

### Hostile repository

**Goals:** Run arbitrary code as the user, steal tokens, or steer the CLI through workspace configuration, `.vscode` settings, Muse project files, hooks, or skills.

| Control | Implementation | Gaps |
| --- | --- | --- |
| Workspace cannot override the CLI path | `museCode.executablePath` is machine-scoped and listed in `restrictedConfigurations`; `pickExecutablePath` ignores workspace values (`src/host/cli.js`, `package.json`) | A malicious **machine-level** setting could still point at a hostile binary |
| Relative CLI paths refused | `resolveExecutable` rejects paths with `/` or `\\` unless absolute (`src/host/cli.js`) | Bare names still resolve via PATH / install heuristics |
| Folder trust before `--trust-workspace` | `decideTrust` + `scanTrustFiles` fingerprint; user modal stores choice per folder (`src/host/trust.js`, `src/security/trust-scan.js`) | Trust modal runs in the connect path today; startup-at-launch work in other lanes may move this to a panel card |
| Restricted Mode | VS Code `untrustedWorkspaces` support in `package.json`; panel shows Restricted Mode (`src/chat/webview.js`) | Does not block all Muse capabilities by itself |
| Review hook fails closed | `hook/review-hook.js` exits non-zero on panel errors; tests in `test/review.test.js` | Only covers `write_file` / `edit_file`; shell and other tools are not intercepted |
| Project hooks in untrusted folders | Muse CLI behavior (see release plan V4): user-level hooks still run | Project-local Muse hooks may still load when the folder is trusted |

### Hostile model output

**Goals:** Open arbitrary files, run commands via social engineering, or execute script in the chat webview.

| Control | Implementation | Gaps |
| --- | --- | --- |
| Safe open-from-chat paths | `src/security/paths.js`; used by `openFile` (`src/chat/attachments.js`) and `@` line reads (`src/chat/shared.js`) | User can confirm opening paths **outside** the workspace |
| Markdown sanitization | `webview/markdown.js` escapes HTML and blocks `javascript:` links; tests in `test/core.test.js` | `openFile` buttons still open paths the user confirms outside the workspace |
| Webview CSP | `default-src 'none'`, nonce scripts/styles (`src/panel/webview.js`) | CSP does not apply to VS Code webview APIs; messages are validated, not full markup audit |
| Panel message validation | `src/shared/protocol-validate.js` drops unknown or malformed messages | Validation does not inspect semantic safety of strings |
| External links | `openExternal` only allows `https://` URLs (`src/chat/webview.js`) | Model could still surface deceptive link labels |
| Permissions / modes | Mode contract in release plan; Auto approval scope `once` intended in Lane C | **Not fully verified in this branch** for all tool types |

### Other local programs

**Goals:** Call the review or IDE-tools HTTP servers, read registry JSON, or scrape logs.

| Control | Implementation | Gaps |
| --- | --- | --- |
| Loopback bind | Review server listens on `127.0.0.1` (`src/review/review-server.js`); IDE tools same (`src/host/idetools.js`) | Other local processes can still connect if they learn host/port/token |
| Per-run random token | 32-byte hex token on each server start | Token stored in plaintext registry file under extension global storage (`src/review/review-server.js` `hosts/*.json`) |
| Constant-time token compare | `src/security/tokens.js`; used by review and IDE servers | Registry file is world-readable to other processes on some systems |
| Host header and Origin checks | Rejects non-matching `Host` and any `Origin` on both servers | DNS rebinding against loopback is mitigated by Host check **if** the client sends Host; not all HTTP clients do |
| Output channel redaction | `src/security/redact.js` wraps the Muse Code output channel in `extension.js` | Redaction is best-effort (registered secrets, home paths, email from `identity.json`); stderr from Muse is still redacted only when it flows through `output.append` |
| Muse settings hook install | `src/security/hooks.js` backs up once, preserves unknown keys, writes only on change | User's `~/.config/muse/settings.json` is still modified when review is enabled |
| Checkpoints | Per-session files, `0o600` / `0o700` best effort, size/age limits (`src/security/checkpoints.js`) | Checkpoint **contents** are workspace file snapshots; sensitive data may be stored until pruned |

### Hostile web page (DNS rebinding / browser)

**Goals:** Have the user's browser call loopback services exposed by the extension.

| Control | Implementation | Gaps |
| --- | --- | --- |
| No browser CORS surface | Servers reject requests with an `Origin` header | Requests **without** Origin are not rejected by that rule |
| Fixed Host check | Must match `127.0.0.1:<port>` | A rebinding attack that omits or forges Host may bypass; risk depends on browser and attacker model |
| Bearer token required | Required on every POST to `/review` and `/mcp` | Token is not bound to a client type; leaked from logs/registry enables local callers |

## Dependencies

Run `npm audit` in CI; Lane F0–F7 reported zero known vulnerabilities at phase 0. Third-party licences are built into the package (Lane E).

## Coordinated Disclosure

We aim to acknowledge reports within a few days and release fixes for supported versions. Credit reporters in the changelog when they agree.