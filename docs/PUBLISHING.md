# Publishing Muse Code Panel (Unofficial)

Owner checklist. Agents do not publish, push tags, change repository visibility, or create Marketplace / Open VSX accounts.

Identity is `KiranKumarBairi.muse-code`, display name **Muse Code Panel (Unofficial)**, first public version **1.0.0**. Earlier private 1.x / 2.0.0 / 3.0.0 builds are not mentioned on public pages.

This file is the runbook after the code is done. Commands assume a clean `develop` (or a release branch cut from it), Node 22 or later, and GitHub CLI logged in.

Sources used while writing this (2026-12-20):

- [Publishing Extensions](https://code.visualstudio.com/api/working-with-extensions/publishing-extension) (Trusted Publishing, `vsce publish --oidc`, PAT retirement on 2027-01-27, pre-release rules)
- [vscode-vsce Trusted publishing](https://github.com/microsoft/vscode-vsce#trusted-publishing) (`vsce publish --oidc`, `id-token: write`, vsce 4+, Node 22+)
- [Visual Studio Marketplace Trusted Publishing](https://aka.ms/vsm/trustedpublishing)
- [Open VSX CLI](https://github.com/eclipse/openvsx/blob/master/cli/README.md) (`ovsx publish <file> -p <token>`, `--pre-release`, `ovsx create-namespace`)
- `npx @vscode/vsce publish --help` on this machine: `--oidc`, `--packagePath`, `--pre-release`

---

## 1. REL-5 repository check

Do this **before** the repository is public.

1. Read [REL-5-REPO-CHECK.md](REL-5-REPO-CHECK.md).
2. Fix every Critical and High finding in the working tree (or accept an owner decision there).
3. Do **not** rewrite Git history unless you choose to. History rewrite is listed in that file as an owner decision.
4. Re-run `npm run release:check` (it is expected to fail on a private repo until step 2, and on an `Unreleased` changelog heading until you date a version).

---

## 2. Make the GitHub repository public

Owner only, after REL-5 is acceptable.

1. Open https://github.com/BairiKiranKumar/Muse-Code-Visual-Code/settings
2. Danger Zone → **Change repository visibility** → **Public**
3. Confirm: `gh repo view BairiKiranKumar/Muse-Code-Visual-Code --json visibility` prints `"visibility": "PUBLIC"`

The Marketplace listing says the project is open source and links here, so this must happen before publish.

---

## 3. Marketplace publisher and Trusted Publishing

Publisher ID is permanent: **`KiranKumarBairi`**. Extension ID: `KiranKumarBairi.muse-code`.

### Create the publisher

1. Sign in at https://marketplace.visualstudio.com/manage with the Microsoft account that should own the publisher.
2. Create publisher ID `KiranKumarBairi` (display name can be **Kiran Kumar Bairi**).
3. Confirm the ID matches `src/shared/identity.json` `publisher` and `package.json` `publisher`.

### Link Trusted Publishing to this repo

From [Publishing Extensions](https://code.visualstudio.com/api/working-with-extensions/publishing-extension) (section *Publish with GitHub Actions and Trusted Publishing*):

1. On the publisher management page, open publisher **KiranKumarBairi**.
2. Select **Trusted Publishing**.
3. Expand **Create** and enter:

   | Field | Value |
   | --- | --- |
   | Policy name | `Release workflow` (or similar) |
   | Repository owner | `BairiKiranKumar` |
   | Repository | `Muse-Code-Visual-Code` (name only, no owner) |
   | Workflow | `publish.yml` (filename under `.github/workflows`) |
   | Environment | `marketplace` |

4. Select **Create**.

If the repository is still private when you create the policy, Microsoft requires a successful token exchange **within 48 hours** to activate it. Prefer completing step 2 first.

### GitHub environment

1. Repo **Settings → Environments → New environment** named exactly `marketplace`.
2. Turn on **Required reviewers** and add yourself, so each publish waits for approval.
3. The workflow already requests `permissions.id-token: write` and `environment: marketplace`.

Trusted Publishing uses OIDC. The job must not store a Marketplace PAT. `@vscode/vsce` 4.0.0 or later and Node.js 22 or later are required; the workflow uses Node 24 and `npx @vscode/vsce@latest publish --oidc`.

---

## 4. Open VSX account, namespace, and token

Many VS Code-based editors install from Open VSX, not the Marketplace.

1. Sign in at https://open-vsx.org/ (GitHub login is typical).
2. Create namespace **`KiranKumarBairi`** (must match `package.json` `publisher`):

   ```bash
   npx ovsx create-namespace KiranKumarBairi -p <token>
   ```

   Or create it in the Open VSX UI, then [claim namespace ownership](https://github.com/eclipse/openvsx/wiki/Namespace-Access) if you need exclusive publish rights.
3. Create a token at https://open-vsx.org/user-settings/tokens
4. In the GitHub repo (or the `marketplace` environment), add secret **`OVSX_TOKEN`** with that token.
5. The workflow publishes with `npx ovsx publish <vsix> -p ${{ secrets.OVSX_TOKEN }}` and `--pre-release` when that input is set.

---

## 5. Pre-release (version 0.9.0)

The Marketplace **does not accept semver prerelease suffixes** (`1.0.0-rc.1` is rejected). Pre-release and regular releases must also use **different** `major.minor.patch` numbers: you cannot upload `1.0.0` as a pre-release and later upload `1.0.0` as the release.

This project ships the public preview as **0.9.0** with `--pre-release`, then **1.0.0** as the release.

1. Cut a branch from `develop`, for example `release/0.9.0`.
2. Set `package.json` `version` to `0.9.0`.
3. Change the top changelog heading to `## [0.9.0] - YYYY-MM-DD` (today's date). An `Unreleased` suffix fails `npm run release:check` unless `--pre-release` is passed; a dated heading is what you want for a real ship.
4. Merge or push the branch. Do not change repository visibility or tags from an agent session.
5. GitHub → **Actions → Publish → Run workflow**:
   - `preRelease`: **true**
   - `dryRun`: **true** first, confirm the VSIX builds
   - Run again with `dryRun`: **false** and approve the `marketplace` environment
6. Confirm the Marketplace listing shows a **Pre-release** of 0.9.0 and Open VSX has the same version.

---

## 6. Release 1.0.0

After about a week of 0.9.0 with **no high-severity issue**:

1. Branch from `develop`, for example `release/1.0.0`.
2. Set `package.json` `version` to `1.0.0`.
3. Changelog heading `## [1.0.0] - YYYY-MM-DD` (no `Unreleased`).
4. Run **Publish** with `preRelease`: **false** and `dryRun`: **false**.
5. Approve the `marketplace` environment.

VS Code updates pre-release users to the highest version, so 1.0.0 replaces 0.9.0 for them. That is intended.

---

## 7. Tag `v1.0.0` and publish the GitHub release

The workflow attaches the VSIX to a **draft** GitHub release named `v1.0.0` (creating the tag if needed). After Marketplace and Open VSX look correct:

1. Open the draft at https://github.com/BairiKiranKumar/Muse-Code-Visual-Code/releases
2. Check the notes (from `CHANGELOG.md`) and the attached VSIX
3. **Publish release**

If you prefer to tag by hand instead of using the draft the workflow created:

```bash
git tag v1.0.0
git push origin v1.0.0
gh release create v1.0.0 muse-code-1.0.0.vsix --title v1.0.0 --notes-file CHANGELOG.md
```

Do not use `3.0.0` or other private-build numbers.

---

## Local fallback (PAT)

Use this only if Trusted Publishing is unavailable. Global Azure DevOps Personal Access Tokens for the Marketplace **retire on 2027-01-27**. After that date, GitHub Actions + `--oidc` is the supported path.

1. Create a Marketplace PAT from the publisher page (Azure DevOps → Personal access tokens; Marketplace **Acquire** and **Publish**).
2. From a clone with `package.json` version already bumped:

   ```bash
   npx @vscode/vsce login KiranKumarBairi
   npm run check
   npm run release:check -- --pre-release   # omit --pre-release for 1.0.0
   npx @vscode/vsce package --no-dependencies --pre-release   # omit --pre-release for 1.0.0
   npx @vscode/vsce publish --packagePath muse-code-0.9.0.vsix --pre-release
   npx ovsx publish muse-code-0.9.0.vsix -p %OVSX_TOKEN% --pre-release
   ```

3. Do not commit the PAT. `vsce login` stores it in the user vsce config, not in this repository.

---

## Workflow map

`.github/workflows/publish.yml` is manual (`workflow_dispatch`). It:

1. Checks out, sets up Node 24, `npm ci`, `npm run check`
2. Runs `npm run release:check` (`--pre-release` when `preRelease` is true)
3. Packages with `npx @vscode/vsce@latest package`
4. Unless `dryRun`: `vsce publish --oidc`, `ovsx publish`, draft GitHub release with the VSIX

Actions are pinned to the same commit SHAs as `.github/workflows/ci.yml`.
