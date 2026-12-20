'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const mod = require('module');
const origRequire = mod.prototype.require;
mod.prototype.require = function (id) {
  if (id === 'vscode') {
    return { env: { openExternal: async () => {} }, Uri: { parse: (u) => ({ toString: () => u }) }, window: {} };
  }
  return origRequire.apply(this, arguments);
};
const auth = require('../src/host/auth');
mod.prototype.require = origRequire;

test('isHttpsUrl allows https only', () => {
  assert.equal(auth.isHttpsUrl('https://example.com/oauth'), true);
  assert.equal(auth.isHttpsUrl('http://example.com'), false);
  assert.equal(auth.isHttpsUrl('file:///x'), false);
  assert.equal(auth.isHttpsUrl('not-a-url'), false);
});

test('account notification grants pending login', async () => {
  let connected = 0;
  const host = {
    authLoginPending: true,
    client: {
      request: async () => ({ state: 'accountLogin', label: 'u@example.com' }),
    },
    loginWaiterResolve: null,
    runStartupConnect: async () => { connected += 1; },
    broadcast() {},
  };
  auth.beginLoginWait(host);
  auth.onAccountNotification(host, 'account/loginCompleted', { outcome: 'granted' });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(connected, 1);
});