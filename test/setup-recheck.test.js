'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

test('B14: environment recheck runs on terminal close and window focus', () => {
  const ext = fs.readFileSync(path.join(__dirname, '../extension.js'), 'utf8');
  assert.match(ext, /onDidCloseTerminal/);
  assert.match(ext, /onDidChangeWindowState/);
  assert.match(ext, /recheckEnvironment/);
});

test('B14: setup card handler updates reason when state changes', () => {
  const hostTs = fs.readFileSync(path.join(__dirname, '../webview/app/host.ts'), 'utf8');
  assert.match(hostTs, /existing\.reason/);
});