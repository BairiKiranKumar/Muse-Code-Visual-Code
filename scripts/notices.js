'use strict';
/** Build media/THIRD-PARTY-NOTICES.txt from esbuild metafiles plus fonts, Remix and BoardUI. */
const fs = require('fs');
const path = require('path');

const LICENSE_FILES = [
  'LICENSE', 'LICENSE.md', 'LICENSE.txt', 'LICENSE.MIT', 'LICENCE', 'COPYING',
  'license', 'license.md', 'license.txt',
];

const EXTRA_PACKAGES = [
  '@fontsource-variable/inter',
  '@fontsource-variable/jetbrains-mono',
  '@remixicon/react',
  'tailwindcss',
];

function packagesFromMetafile(metafile) {
  const pkgs = new Set();
  if (!metafile || typeof metafile !== 'object' || !metafile.inputs) return pkgs;
  for (const file of Object.keys(metafile.inputs)) {
    const norm = file.replace(/\\/g, '/');
    const match = /(?:^|\/)node_modules\/((?:@[^/]+\/)[^/]+|[^/]+)/.exec(norm);
    if (!match) continue;
    const name = match[1];
    if (name === '.bin') continue;
    pkgs.add(name);
  }
  return pkgs;
}

function collectPackageNames(metafiles) {
  const names = new Set(EXTRA_PACKAGES);
  for (const metafile of metafiles || []) {
    for (const name of packagesFromMetafile(metafile)) names.add(name);
  }
  return [...names].sort();
}

function resolvePkgDir(root, name) {
  try {
    return path.dirname(require.resolve(`${name}/package.json`, { paths: [root] }));
  } catch {
    const dir = path.join(root, 'node_modules', ...name.split('/'));
    return fs.existsSync(path.join(dir, 'package.json')) ? dir : '';
  }
}

function readPkg(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  } catch {
    return null;
  }
}

function spdxOf(pkg) {
  if (!pkg) return 'UNKNOWN';
  if (typeof pkg.license === 'string') return pkg.license;
  if (pkg.license && typeof pkg.license === 'object' && pkg.license.type) return pkg.license.type;
  if (Array.isArray(pkg.licenses) && pkg.licenses[0] && pkg.licenses[0].type) return pkg.licenses[0].type;
  return 'UNKNOWN';
}

function readLicenseFile(dir) {
  if (!dir) return '';
  for (const name of LICENSE_FILES) {
    const file = path.join(dir, name);
    try {
      if (fs.statSync(file).isFile()) return fs.readFileSync(file, 'utf8');
    } catch {}
  }
  return '';
}

function licenseOverride(root, name, spdx) {
  const dir = path.join(__dirname, 'license-texts');
  const candidates = [
    path.join(dir, `${name.replace(/\//g, '-')}.txt`),
    path.join(dir, `${String(spdx).replace(/[^A-Za-z0-9._-]+/g, '-')}.txt`),
  ];
  if (/remix icon license/i.test(spdx) || name === '@remixicon/react') {
    candidates.unshift(path.join(dir, 'remix-icon-1.0.txt'));
  }
  for (const file of candidates) {
    if (fs.existsSync(file)) {
      return `${fs.readFileSync(file, 'utf8').trim()}\n`;
    }
  }
  if (spdx === 'MIT') {
    const mit = readLicenseFile(path.join(root, 'node_modules', 'react'));
    if (mit) {
      return `(This package did not ship a licence file. package.json declares MIT. Full MIT text copied from react in node_modules.)\n\n${mit.trim()}\n`;
    }
  }
  if (spdx === 'Apache-2.0') {
    const apache = readLicenseFile(path.join(root, 'node_modules', 'react-aria-components'));
    if (apache) {
      return `(This package did not ship a licence file. package.json declares Apache-2.0. Full text copied from react-aria-components in node_modules.)\n\n${apache.trim()}\n`;
    }
  }
  return '';
}

function boardUiSection() {
  return [
    '================================================================================',
    'BoardUI free components',
    'Licence: MIT — https://www.boardui.com/license',
    '',
    'Source in this repository: webview/components, webview/styles and webview/utils.',
    'Only BoardUI free-tier components are used.',
    '',
    'MIT License',
    '',
    'Permission is hereby granted, free of charge, to any person obtaining a copy',
    'of this software and associated documentation files (the "Software"), to deal',
    'in the Software without restriction, including without limitation the rights',
    'to use, copy, modify, merge, publish, distribute, sublicense, and/or sell',
    'copies of the Software, and to permit persons to whom the Software is',
    'furnished to do so, subject to the following conditions:',
    '',
    'The above copyright notice and this permission notice shall be included in all',
    'copies or substantial portions of the Software.',
    '',
    'THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR',
    'IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,',
    'FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE',
    'AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER',
    'LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,',
    'OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE',
    'SOFTWARE.',
    '',
  ].join('\n');
}

function buildEntries(root, metafiles) {
  const missing = [];
  /** @type {Array<{ heading?: string, name?: string, version?: string, spdx?: string, text?: string }>} */
  const entries = [{ heading: boardUiSection() }];
  for (const name of collectPackageNames(metafiles)) {
    const dir = resolvePkgDir(root, name);
    const pkg = dir ? readPkg(dir) : null;
    const version = pkg && pkg.version ? String(pkg.version) : 'unknown';
    const spdx = spdxOf(pkg);
    const text = readLicenseFile(dir) || licenseOverride(root, name, spdx);
    if (!text) missing.push(name);
    entries.push({ name, version, spdx, text });
  }
  return { missing, entries };
}

function renderNotices(entries) {
  const lines = [
    'Third-party notices for Muse Code Panel (Unofficial)',
    'Generated at build time from esbuild metafiles, bundled fonts, Remix Icon and BoardUI.',
    '',
  ];
  for (const entry of entries) {
    if (entry.heading) {
      lines.push(entry.heading);
      continue;
    }
    lines.push('================================================================================');
    lines.push(`${entry.name} ${entry.version}`);
    lines.push(`Licence: ${entry.spdx}`);
    lines.push('');
    lines.push(String(entry.text || '').trimEnd());
    lines.push('');
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

function assertNoticesCover(packageNames, noticesText) {
  const missing = [...packageNames].filter((name) => !String(noticesText).includes(name));
  if (missing.length) {
    throw new Error(`Bundled packages missing from notices: ${missing.join(', ')}`);
  }
}

function writeNotices(root, metafiles) {
  const { missing, entries } = buildEntries(root, metafiles);
  if (missing.length) {
    throw new Error(`Bundled packages missing full licence text: ${missing.join(', ')}`);
  }
  const names = collectPackageNames(metafiles);
  const text = renderNotices(entries);
  assertNoticesCover(names, text);
  if (!/BoardUI/i.test(text)) throw new Error('BoardUI note missing from notices');
  const dest = path.join(root, 'media', 'THIRD-PARTY-NOTICES.txt');
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, text);
  return dest;
}

module.exports = {
  EXTRA_PACKAGES,
  packagesFromMetafile,
  collectPackageNames,
  buildEntries,
  renderNotices,
  assertNoticesCover,
  writeNotices,
};
