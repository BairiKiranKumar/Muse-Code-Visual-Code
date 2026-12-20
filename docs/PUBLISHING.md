# Releasing

Maintainer notes for shipping a new version. Extension ID: `KiranKumarBairi.muse-code`.

## Before every release

1. Bump `version` in `package.json`.
2. Add a dated `## [x.y.z] - YYYY-MM-DD` heading at the top of `CHANGELOG.md`.
3. Run the checks and build the VSIX:

   ```bash
   npm ci
   npm run check
   npm run release:check
   npm run package
   ```

   `release:check` fails on a mismatched changelog heading, leftover private-build names, missing licence notices, unexpected files in the package, or a package over 800 KB.

## Option A: upload by hand

1. Go to <https://marketplace.visualstudio.com/manage/publishers/KiranKumarBairi>.
2. **New extension → Visual Studio Code**, or **Update** on an existing listing, and upload `muse-code-x.y.z.vsix`.
3. For Open VSX: `npx ovsx publish muse-code-x.y.z.vsix -p <token>` (create the token at <https://open-vsx.org/user-settings/tokens>; the namespace `KiranKumarBairi` must exist first: `npx ovsx create-namespace KiranKumarBairi -p <token>`).

## Option B: GitHub Actions (Trusted Publishing)

`.github/workflows/publish.yml` is a manual workflow that runs the checks, packages, publishes with `vsce publish --oidc`, publishes to Open VSX, and drafts a GitHub release with the VSIX attached.

One-time setup:

1. On the Marketplace publisher page, open **Trusted Publishing → Create** with owner `BairiKiranKumar`, repository `Muse-Code-Visual-Code`, workflow `publish.yml`, environment `marketplace`.
2. In the repo, **Settings → Environments → New environment** named `marketplace`, with yourself as a required reviewer.
3. Add the `OVSX_TOKEN` secret to that environment.

Then **Actions → Publish → Run workflow**, first with `dryRun: true`, then for real.

Marketplace personal access tokens retire on 2027-01-27, so Trusted Publishing is the long-term path.

## Pre-releases

The Marketplace doesn't accept semver suffixes like `1.1.0-rc.1`. Use a separate `major.minor.patch` (for example `1.1.0` as pre-release, `1.2.0` as release) and pass `--pre-release` to `vsce package`, `vsce publish`, `ovsx publish` and `npm run release:check`.

## After publishing

```bash
git tag vX.Y.Z
git push origin vX.Y.Z
gh release create vX.Y.Z muse-code-X.Y.Z.vsix --title vX.Y.Z --notes "See CHANGELOG.md"
```
