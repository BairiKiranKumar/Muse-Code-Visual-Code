'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const check = require('../scripts/release-check');

const identity = {
  author: 'Kiran Kumar Bairi',
  publisher: 'KiranKumarBairi',
  extensionId: 'KiranKumarBairi.muse-code',
  displayName: 'Muse Code Panel (Unofficial)',
  linkedin: 'https://www.linkedin.com/in/kirankumarbairi/',
  github: 'https://github.com/BairiKiranKumar',
  repository: 'https://github.com/BairiKiranKumar/Muse-Code-Visual-Code',
  issues: 'https://github.com/BairiKiranKumar/Muse-Code-Visual-Code/issues',
  email: 'kirankumarbairi1999@gmail.com',
  license: 'MIT',
  openSourceStatement: 'open source',
};

const pkg = {
  displayName: identity.displayName,
  version: '1.0.0',
  publisher: identity.publisher,
  author: { name: identity.author, url: identity.github },
  license: identity.license,
  homepage: identity.repository,
  repository: { type: 'git', url: `${identity.repository}.git` },
  bugs: { url: identity.issues, email: identity.email },
};

test('empty identity values fail with the field name', () => {
  const problems = check.emptyIdentityProblems({ ...identity, email: '  ', extra: '' });
  assert.ok(problems.some((p) => /email is empty/.test(p)));
  assert.ok(problems.some((p) => /extra is empty/.test(p)));
  assert.deepEqual(check.emptyIdentityProblems(null), ['identity.json is missing or not an object']);
  assert.deepEqual(check.emptyIdentityProblems({ ...identity }), []);
});

test('missing identity keys fail', () => {
  const { openSourceStatement: _, ...rest } = identity;
  const problems = check.emptyIdentityProblems(rest);
  assert.ok(problems.some((p) => /missing openSourceStatement/.test(p)));
});

test('identity and package.json mismatches name each field', () => {
  assert.deepEqual(check.identityMismatchProblems(identity, pkg), []);
  const bad = {
    ...pkg,
    publisher: 'other',
    displayName: 'Wrong',
    author: { name: 'Someone Else', url: 'https://github.com/other' },
    homepage: 'https://example.com',
    repository: { url: 'https://github.com/other/repo.git' },
    bugs: { url: 'https://example.com/issues', email: 'a@b.c' },
    license: 'Apache-2.0',
  };
  const problems = check.identityMismatchProblems(identity, bad);
  for (const field of ['publisher', 'displayName', 'author', 'repository', 'bugs', 'homepage', 'license']) {
    assert.ok(problems.some((p) => p.includes(`package.json ${field}`)), field);
  }
  assert.ok(problems.some((p) => /bugs\.email/.test(p)));
  assert.ok(problems.some((p) => /author\.url/.test(p)));
});

test('leftover muse-local fails except the precise allowlist', () => {
  const files = [
    { path: 'src/security/hooks.js', content: "const LEGACY_EXTENSION_IDS = ['muse-local.muse-code'];" },
    { path: 'test/hooks-legacy.test.js', content: 'muse-local.muse-code' },
    { path: 'CHANGELOG.md', content: 'Remove legacy muse-local.muse-code review hooks' },
    { path: 'test/core.test.js', content: 'C:\\\\store\\\\muse-local.muse-code\\\\review' },
    { path: 'README.md', content: 'no leftover here' },
  ];
  const problems = check.leftoverMuseLocalProblems(files);
  assert.deepEqual(problems, ['leftover muse-local in test/core.test.js']);
});

test('changelog version must match and Unreleased requires --pre-release', () => {
  const text = '## [1.0.0] - Unreleased\n\nNotes\n';
  assert.ok(check.changelogVersionProblems(text, '1.0.0').some((p) => /Unreleased/.test(p)));
  assert.deepEqual(check.changelogVersionProblems(text, '1.0.0', { preRelease: true }), []);
  assert.ok(check.changelogVersionProblems('## [0.9.0] - 2026-12-20\n', '1.0.0').some((p) => /0\.9\.0/.test(p)));
  assert.deepEqual(check.changelogVersionProblems('## [1.0.0] - 2026-12-20\n', '1.0.0'), []);
  assert.deepEqual(check.changelogVersionProblems('', '1.0.0'), ['CHANGELOG.md is missing']);
});

test('stale 3.0.0 in public files fails', () => {
  const problems = check.staleVersionProblems({
    'README.md': 'version 1.0.0',
    'CHANGELOG.md': '## [1.0.0]',
    'package.json': '"version": "3.0.0"',
    'INSTALL.md': 'muse-code-1.0.0.vsix',
  });
  assert.deepEqual(problems, ['stale version 3.0.0 in package.json']);
});

test('unexpected and missing packaged files', () => {
  const listed = ['dist/extension.js', '.gitignore', 'SUPPORT.md'];
  assert.ok(check.unexpectedPackageFiles(listed).includes('unexpected file in package: .gitignore'));
  assert.ok(check.unexpectedPackageFiles(listed).includes('unexpected file in package: SUPPORT.md'));
  assert.ok(check.missingPackageFiles(listed).some((p) => /dist\/uninstall\.js/.test(p)));
  assert.ok(check.matchesGlob('vendor/muse-sdk/dist/src/index.js', 'vendor/muse-sdk/dist/src/**'));
  assert.ok(check.matchesGlob('hook/review-hook.js', 'hook/**'));
  assert.equal(check.matchesGlob('.gitignore', 'hook/**'), false);
});

test('packaged size over 800 KB fails', () => {
  assert.deepEqual(check.packageSizeProblems(100), []);
  assert.ok(check.packageSizeProblems(check.SIZE_LIMIT + 1).some((p) => /exceeds/.test(p)));
  assert.ok(check.packageSizeProblems(null).some((p) => /could not determine/.test(p)));
});

test('notices coverage reuses scripts/notices.js', () => {
  assert.deepEqual(check.noticesProblems('', ['react']), ['media/THIRD-PARTY-NOTICES.txt is missing']);
  const text = 'react 1.0\nLicence: MIT\nBoardUI free components\n';
  assert.deepEqual(check.noticesProblems(text, ['react']), []);
  assert.ok(check.noticesProblems(text, ['react', 'missing-pkg']).some((p) => /missing-pkg/.test(p)));
  assert.ok(check.noticesProblems('react only', ['react']).some((p) => /BoardUI/.test(p)));
});

test('private or unconfirmed repository fails unless skipped', () => {
  assert.ok(check.visibilityProblems('PRIVATE').some((p) => /PRIVATE/.test(p)));
  assert.deepEqual(check.visibilityProblems('PUBLIC'), []);
  assert.deepEqual(check.visibilityProblems('unavailable'), ['cannot confirm the repository is public']);
  assert.deepEqual(check.visibilityProblems('PRIVATE', { skip: true }), []);
});

test('parseArgs reads --pre-release and --skip-visibility', () => {
  assert.deepEqual(check.parseArgs([]), { preRelease: false, skipVisibility: false });
  assert.deepEqual(check.parseArgs(['--pre-release', '--skip-visibility']), {
    preRelease: true,
    skipVisibility: true,
  });
});
