'use strict';
// @ts-nocheck
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const mod = require('module');
const origRequire = mod.prototype.require;
mod.prototype.require = function (id) {
  if (id === 'vscode') {
    return {
      workspace: { isTrusted: true, workspaceFolders: [{ uri: { fsPath: path.join(__dirname, 'fixtures') } }] },
      window: {},
    };
  }
  return origRequire.apply(this, arguments);
};
const trust = require('../src/host/trust');
mod.prototype.require = origRequire;

test('B7: trust module does not call showWarningMessage modal', () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/host/trust.js'), 'utf8');
  assert.doesNotMatch(src, /showWarningMessage/);
  assert.match(src, /trustCard/);
});

test('B7: unknown folder starts without trusting', async () => {
  const root = path.join(__dirname, 'fixtures');
  const host = {
    context: { globalState: { get: () => ({}), update: async () => {} } },
    postTrustCard() {},
    trustSaved: trust.trustSaved,
  };
  const state = host.trustSaved(root);
  assert.equal(state.answered, false);
  assert.equal(state.trusted, false);
  const trusted = await trust.decideTrust.call(host, root);
  assert.equal(trusted, false);
});