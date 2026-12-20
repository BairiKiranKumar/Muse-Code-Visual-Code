'use strict';
/** B1: workspace cannot point executablePath at a binary inside the repo. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { resolveExecutable, pickExecutablePath } = require('../src/host/cli');

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'muse-code-'));

test('pickExecutablePath ignores workspace and workspaceFolder values (B1)', () => {
  const evil = path.join('workspace', 'fake-muse.exe');
  const inspected = {
    key: 'museCode.executablePath',
    defaultValue: 'muse',
    globalValue: undefined,
    workspaceValue: evil,
    workspaceFolderValue: evil,
  };
  assert.equal(pickExecutablePath(inspected), 'muse');
  inspected.globalValue = 'C:\\Tools\\muse.exe';
  assert.equal(pickExecutablePath(inspected), 'C:\\Tools\\muse.exe');
});

test('resolveExecutable refuses relative paths with separators (B1)', () => {
  const bare = resolveExecutable('muse');
  assert.equal(resolveExecutable('./bin/muse'), bare);
  assert.equal(resolveExecutable('bin/muse'), bare);
  assert.equal(resolveExecutable('bin\\muse.exe'), bare);
  assert.equal(resolveExecutable('.\\evil\\muse.cmd'), bare);
});

test('resolveExecutable still allows absolute paths and bare names (B1)', () => {
  const dir = temp();
  const abs = path.join(dir, 'custom-muse.exe');
  fs.writeFileSync(abs, '');
  assert.equal(resolveExecutable(abs), abs);
  assert.equal(resolveExecutable('muse-custom-name'), 'muse-custom-name');
  fs.rmSync(dir, { recursive: true, force: true });
});