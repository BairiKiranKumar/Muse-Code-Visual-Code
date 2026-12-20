'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const notices = require('../scripts/notices');

test('packagesFromMetafile extracts scoped and unscoped node_modules names', () => {
  const names = notices.packagesFromMetafile({
    inputs: {
      'webview/app/main.tsx': {},
      'node_modules/react/index.js': {},
      'node_modules/@remixicon/react/index.js': {},
      'C:\\proj\\node_modules\\clsx\\dist\\clsx.js': {},
    },
  });
  assert.equal(names.has('react'), true);
  assert.equal(names.has('@remixicon/react'), true);
  assert.equal(names.has('clsx'), true);
  assert.equal(names.has('webview'), false);
  assert.equal(names.has('app'), false);
});

test('assertNoticesCover fails if a bundled package is missing from the notices', () => {
  const text = 'react 19.3.1\nLicence: MIT\nMIT License\n';
  assert.throws(
    () => notices.assertNoticesCover(['react', '@remixicon/react'], text),
    /@remixicon\/react/
  );
  notices.assertNoticesCover(['react'], text);
});

test('collectPackageNames always includes fonts, Remix and Tailwind', () => {
  const names = notices.collectPackageNames([]);
  for (const extra of notices.EXTRA_PACKAGES) assert.equal(names.includes(extra), true);
});

test('generated notices file covers extras when present', () => {
  const file = path.join(__dirname, '..', 'media', 'THIRD-PARTY-NOTICES.txt');
  if (!fs.existsSync(file)) return;
  const text = fs.readFileSync(file, 'utf8');
  if (text.length < 2000) return;
  notices.assertNoticesCover(notices.EXTRA_PACKAGES, text);
  assert.match(text, /BoardUI/);
  assert.match(text, /THE SOFTWARE IS PROVIDED "AS IS"/);
});
