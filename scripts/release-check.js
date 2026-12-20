'use strict';
/**
 * REL-6: fail the release if identity, leftover IDs, changelog, notices,
 * package contents, size, or GitHub visibility are wrong.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const notices = require('./notices');

const SIZE_LIMIT = 800 * 1024;
const STALE_VERSION = '3.0.0';
const STALE_FILES = ['README.md', 'CHANGELOG.md', 'package.json', 'INSTALL.md'];
const IDENTITY_KEYS = [
  'author', 'publisher', 'extensionId', 'displayName', 'linkedin', 'github',
  'repository', 'issues', 'email', 'license', 'openSourceStatement',
];
const MUSE_LOCAL = 'muse-local';
const MUSE_LOCAL_ALLOWLIST = new Set([
  'src/security/hooks.js',
  'test/hooks-legacy.test.js',
  'CHANGELOG.md',
  'scripts/release-check.js',
  'test/release-check.test.js',
  'docs/RELEASE-PLAN.md',
]);
const PACKAGE_ALLOWLIST = [
  'dist/extension.js',
  'dist/uninstall.js',
  'hook/**',
  'vendor/muse-sdk/LICENSE',
  'vendor/muse-sdk/NOTICE.md',
  'vendor/muse-sdk/package.json',
  'vendor/muse-sdk/dist/src/**',
  'media/dist/**',
  'media/icon.png',
  'media/activity.svg',
  'media/walkthrough/**',
  'media/THIRD-PARTY-NOTICES.txt',
  'package.json',
  'README.md',
  'CHANGELOG.md',
  'LICENSE',
  'SECURITY.md',
];
const REQUIRED_PACKAGE_FILES = [
  'dist/extension.js',
  'dist/uninstall.js',
  'hook/review-hook.js',
  'vendor/muse-sdk/dist/src/index.js',
  'vendor/muse-sdk/LICENSE',
  'media/dist/webview.js',
  'media/icon.png',
  'media/activity.svg',
  'media/THIRD-PARTY-NOTICES.txt',
  'package.json',
  'README.md',
  'CHANGELOG.md',
  'LICENSE',
  'SECURITY.md',
];
const SCAN_SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', '.vscode-test', '.cursor',
]);
const SCAN_SKIP_NAMES = new Set(['webview.js', 'webview.css']);
const TEXT_EXT = new Set([
  '.js', '.cjs', '.mjs', '.ts', '.tsx', '.json', '.md', '.yml', '.yaml',
  '.txt', '.svg', '.css', '.html', '.cmd', '.sh', '.ps1',
]);

function posix(file) {
  return String(file).replace(/\\/g, '/');
}

function normalizeUrl(value) {
  return String(value || '').trim().replace(/\.git$/i, '').replace(/\/+$/, '');
}

function globToRegExp(glob) {
  const body = posix(glob)
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '::GLOBSTAR::')
    .replace(/\*/g, '[^/]*')
    .replace(/::GLOBSTAR::/g, '.*');
  return new RegExp(`^${body}$`);
}

function matchesGlob(file, glob) {
  return globToRegExp(glob).test(posix(file));
}

function emptyIdentityProblems(identity) {
  if (!identity || typeof identity !== 'object' || Array.isArray(identity)) {
    return ['identity.json is missing or not an object'];
  }
  const problems = [];
  for (const key of IDENTITY_KEYS) {
    if (!(key in identity)) problems.push(`identity.json missing ${key}`);
    else if (identity[key] == null || String(identity[key]).trim() === '') {
      problems.push(`identity.json ${key} is empty`);
    }
  }
  for (const [key, value] of Object.entries(identity)) {
    if (value == null || String(value).trim() === '') {
      const msg = `identity.json ${key} is empty`;
      if (!problems.includes(msg)) problems.push(msg);
    }
  }
  return problems;
}

function identityMismatchProblems(identity, pkg) {
  const problems = [];
  if (!pkg || typeof pkg !== 'object') return ['package.json is missing or not an object'];
  const authorName = typeof pkg.author === 'string' ? pkg.author : pkg.author && pkg.author.name;
  const authorUrl = typeof pkg.author === 'object' && pkg.author ? pkg.author.url : '';
  const repoUrl = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository && pkg.repository.url;
  const bugsUrl = typeof pkg.bugs === 'string' ? pkg.bugs : pkg.bugs && pkg.bugs.url;
  const bugsEmail = typeof pkg.bugs === 'object' && pkg.bugs ? pkg.bugs.email : '';
  const pairs = [
    ['publisher', identity.publisher, pkg.publisher],
    ['displayName', identity.displayName, pkg.displayName],
    ['author', identity.author, authorName],
    ['repository', normalizeUrl(identity.repository), normalizeUrl(repoUrl)],
    ['bugs', identity.issues, bugsUrl],
    ['homepage', normalizeUrl(identity.repository), normalizeUrl(pkg.homepage)],
    ['license', identity.license, pkg.license],
  ];
  for (const [field, expected, actual] of pairs) {
    if (String(expected || '') !== String(actual || '')) {
      problems.push(`package.json ${field} does not match identity.json (${actual || '(empty)'} vs ${expected || '(empty)'})`);
    }
  }
  if (identity.email && bugsEmail && identity.email !== bugsEmail) {
    problems.push(`package.json bugs.email does not match identity.json (${bugsEmail} vs ${identity.email})`);
  }
  if (authorUrl && identity.github && normalizeUrl(authorUrl) !== normalizeUrl(identity.github)) {
    problems.push(`package.json author.url does not match identity.json github (${authorUrl} vs ${identity.github})`);
  }
  return problems;
}

function leftoverMuseLocalProblems(files, allowlist = MUSE_LOCAL_ALLOWLIST) {
  const problems = [];
  for (const file of files) {
    const rel = posix(file.path);
    if (allowlist.has(rel)) continue;
    if (String(file.content || '').includes(MUSE_LOCAL)) {
      problems.push(`leftover ${MUSE_LOCAL} in ${rel}`);
    }
  }
  return problems;
}

function changelogVersionProblems(changelog, version, { preRelease = false } = {}) {
  if (!changelog) return ['CHANGELOG.md is missing'];
  const match = String(changelog).match(/^##\s+\[([^\]]+)\](.*)$/m);
  if (!match) return ['CHANGELOG.md has no ## [x.y.z] heading'];
  const problems = [];
  if (match[1] !== version) {
    problems.push(`CHANGELOG heading [${match[1]}] does not match package.json version ${version}`);
  }
  if (/unreleased/i.test(match[2]) && !preRelease) {
    problems.push('CHANGELOG heading still says Unreleased; pass --pre-release for a pre-release build');
  }
  return problems;
}

function staleVersionProblems(fileContents, stale = STALE_VERSION) {
  const problems = [];
  for (const [rel, text] of Object.entries(fileContents)) {
    if (String(text || '').includes(stale)) {
      problems.push(`stale version ${stale} in ${rel}`);
    }
  }
  return problems;
}

function unexpectedPackageFiles(listed, allowlist = PACKAGE_ALLOWLIST) {
  return listed
    .map(posix)
    .filter((file) => file && !allowlist.some((glob) => matchesGlob(file, glob)))
    .map((file) => `unexpected file in package: ${file}`);
}

function missingPackageFiles(listed, required = REQUIRED_PACKAGE_FILES) {
  const have = new Set(listed.map(posix));
  return required
    .filter((file) => !have.has(file))
    .map((file) => `missing required package file: ${file}`);
}

function packageSizeProblems(bytes, limit = SIZE_LIMIT) {
  if (bytes == null || Number.isNaN(bytes)) return ['could not determine packaged size'];
  if (bytes > limit) {
    return [`packaged size ${bytes} bytes exceeds ${limit} bytes (800 KB)`];
  }
  return [];
}

function noticesProblems(noticesText, packageNames) {
  if (noticesText == null || noticesText === '') {
    return ['media/THIRD-PARTY-NOTICES.txt is missing'];
  }
  const problems = [];
  try {
    notices.assertNoticesCover(packageNames, noticesText);
  } catch (err) {
    problems.push(err.message);
  }
  if (!/BoardUI/i.test(noticesText)) problems.push('BoardUI note missing from notices');
  return problems;
}

function visibilityProblems(visibility, { skip = false } = {}) {
  if (skip) return [];
  if (!visibility || visibility === 'unavailable') {
    return ['cannot confirm the repository is public'];
  }
  if (String(visibility).toLowerCase() !== 'public') {
    return [`GitHub repository is ${visibility}; it must be public before publishing`];
  }
  return [];
}

function parseArgs(argv) {
  return {
    preRelease: argv.includes('--pre-release'),
    skipVisibility: argv.includes('--skip-visibility'),
  };
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function walkTextFiles(root, dir = root, out = []) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const ent of entries) {
    const abs = path.join(dir, ent.name);
    const rel = posix(path.relative(root, abs));
    if (ent.isDirectory()) {
      if (SCAN_SKIP_DIRS.has(ent.name)) continue;
      if (rel === 'media/dist') continue;
      walkTextFiles(root, abs, out);
      continue;
    }
    if (SCAN_SKIP_NAMES.has(ent.name)) continue;
    if (!TEXT_EXT.has(path.extname(ent.name).toLowerCase()) && !ent.name.startsWith('.')) continue;
    let content;
    try { content = fs.readFileSync(abs, 'utf8'); } catch { continue; }
    out.push({ path: rel, content });
  }
  return out;
}

function runCommand(command, args, cwd) {
  /** @type {import('child_process').SpawnSyncOptionsWithStringEncoding} */
  const opts = { cwd, encoding: 'utf8', windowsHide: true, maxBuffer: 20 * 1024 * 1024 };
  if (process.platform === 'win32') {
    const quoted = args.map((arg) => (/\s/.test(arg) ? `"${arg}"` : arg)).join(' ');
    return spawnSync(`${command} ${quoted}`, { ...opts, shell: true });
  }
  return spawnSync(command, args, opts);
}

function failMessage(result, label) {
  const err = (result.stderr || result.stdout || result.error && result.error.message || label).trim();
  return `${label}: ${err.slice(0, 800)}`;
}

function listPackageFiles(root) {
  const result = runCommand('npx', ['@vscode/vsce', 'ls', '--no-dependencies'], root);
  if (result.status !== 0) {
    throw new Error(failMessage(result, 'vsce ls failed'));
  }
  return String(result.stdout || '')
    .split(/\r?\n/)
    .map((line) => posix(line.trim()))
    .filter(Boolean);
}

function packageExtension(root, outFile) {
  const result = runCommand('npx', ['@vscode/vsce', 'package', '--no-dependencies', '--out', outFile], root);
  if (result.status !== 0) {
    throw new Error(failMessage(result, 'vsce package failed'));
  }
  return fs.statSync(outFile).size;
}

function readRepoVisibility(repo) {
  const result = runCommand('gh', ['repo', 'view', repo, '--json', 'visibility'], process.cwd());
  if (result.error || result.status !== 0) return 'unavailable';
  try {
    return JSON.parse(result.stdout).visibility || 'unavailable';
  } catch {
    return 'unavailable';
  }
}

function bundledPackageNames(root) {
  const names = notices.collectPackageNames([]);
  const distJs = path.join(root, 'dist', 'extension.js');
  const webviewJs = path.join(root, 'media', 'dist', 'webview.js');
  if (!fs.existsSync(distJs) && !fs.existsSync(webviewJs)) return names;
  try {
    const esbuild = require('esbuild');
    const metafiles = [];
    if (fs.existsSync(path.join(root, 'webview', 'app', 'main.tsx'))) {
      metafiles.push(esbuild.buildSync({
        absWorkingDir: root,
        entryPoints: ['webview/app/main.tsx'],
        bundle: true,
        write: false,
        minify: true,
        format: 'iife',
        target: 'chrome120',
        jsx: 'automatic',
        tsconfig: 'tsconfig.json',
        define: { 'process.env.NODE_ENV': '"production"' },
        logLevel: 'silent',
        metafile: true,
      }).metafile);
    }
    if (fs.existsSync(path.join(root, 'extension.js'))) {
      metafiles.push(esbuild.buildSync({
        absWorkingDir: root,
        entryPoints: ['extension.js'],
        bundle: true,
        write: false,
        platform: 'node',
        format: 'cjs',
        target: 'node18',
        external: ['vscode'],
        logLevel: 'silent',
        metafile: true,
      }).metafile);
    }
    return notices.collectPackageNames(metafiles);
  } catch {
    return names;
  }
}

function githubRepo(identity) {
  const match = String(identity.repository || '').match(/github\.com\/([^/]+\/[^/]+)/i);
  return match ? match[1].replace(/\.git$/i, '') : 'BairiKiranKumar/Muse-Code-Visual-Code';
}

function run(root, options = {}) {
  const problems = [];
  const identityPath = path.join(root, 'src', 'shared', 'identity.json');
  const pkgPath = path.join(root, 'package.json');
  let identity;
  let pkg;
  try { identity = readJson(identityPath); } catch {
    return { problems: ['identity.json is missing or not an object'] };
  }
  try { pkg = readJson(pkgPath); } catch {
    return { problems: ['package.json is missing or not an object'] };
  }
  problems.push(...emptyIdentityProblems(identity));
  problems.push(...identityMismatchProblems(identity, pkg));

  const changelogPath = path.join(root, 'CHANGELOG.md');
  const changelog = fs.existsSync(changelogPath) ? fs.readFileSync(changelogPath, 'utf8') : '';
  problems.push(...changelogVersionProblems(changelog, pkg.version, options));

  const staleContents = {};
  for (const rel of STALE_FILES) {
    const file = path.join(root, rel);
    staleContents[rel] = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  }
  problems.push(...staleVersionProblems(staleContents));
  problems.push(...leftoverMuseLocalProblems(walkTextFiles(root)));

  const noticesPath = path.join(root, 'media', 'THIRD-PARTY-NOTICES.txt');
  const noticesText = fs.existsSync(noticesPath) ? fs.readFileSync(noticesPath, 'utf8') : '';
  const packageNames = options.bundledPackageNames || bundledPackageNames(root);
  problems.push(...noticesProblems(noticesText, packageNames));

  let listed = options.packagedFiles;
  if (!listed) {
    try { listed = listPackageFiles(root); } catch (err) {
      problems.push(err.message);
      listed = [];
    }
  }
  problems.push(...unexpectedPackageFiles(listed));
  problems.push(...missingPackageFiles(listed));

  problems.push(...visibilityProblems(options.visibility, { skip: options.skipVisibility }));

  if (options.packageBytes != null) {
    problems.push(...packageSizeProblems(options.packageBytes, options.sizeLimit));
  }

  return { problems, listed, identity, pkg };
}

function main(argv = process.argv.slice(2), root = path.join(__dirname, '..')) {
  const args = parseArgs(argv);
  const identity = readJson(path.join(root, 'src', 'shared', 'identity.json'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'muse-rel-'));
  const vsix = path.join(tmp, 'extension.vsix');
  let packageBytes;
  try {
    packageBytes = packageExtension(root, vsix);
  } catch (err) {
    console.error(`release-check: ${err.message}`);
    fs.rmSync(tmp, { recursive: true, force: true });
    process.exitCode = 1;
    return 1;
  }
  const visibility = args.skipVisibility
    ? 'skipped'
    : readRepoVisibility(githubRepo(identity));
  const { problems } = run(root, {
    preRelease: args.preRelease,
    skipVisibility: args.skipVisibility,
    visibility,
    packageBytes,
  });
  fs.rmSync(tmp, { recursive: true, force: true });
  if (problems.length) {
    for (const problem of problems) console.error(`release-check: ${problem}`);
    process.exitCode = 1;
    return 1;
  }
  console.log('release-check: ok');
  return 0;
}

module.exports = {
  SIZE_LIMIT,
  STALE_VERSION,
  PACKAGE_ALLOWLIST,
  REQUIRED_PACKAGE_FILES,
  MUSE_LOCAL_ALLOWLIST,
  parseArgs,
  normalizeUrl,
  matchesGlob,
  emptyIdentityProblems,
  identityMismatchProblems,
  leftoverMuseLocalProblems,
  changelogVersionProblems,
  staleVersionProblems,
  unexpectedPackageFiles,
  missingPackageFiles,
  packageSizeProblems,
  noticesProblems,
  visibilityProblems,
  run,
  main,
};

if (require.main === module) main();
