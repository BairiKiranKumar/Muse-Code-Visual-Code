'use strict';
// @ts-nocheck
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const mod = require('module');
const origRequire = mod.prototype.require;
mod.prototype.require = function (id) {
  if (id === 'vscode') {
    return {
      workspace: { workspaceFolders: undefined, isTrusted: true, getConfiguration: () => ({ get: (_k, d) => d }) },
      window: {},
      Uri: { file: (p) => ({ fsPath: p }) },
    };
  }
  return origRequire.apply(this, arguments);
};
const conn = require('../src/host/connection');
mod.prototype.require = origRequire;

test('classifyError maps typed codes to connection states', () => {
  assert.equal(conn.classifyError({ code: 'CLI_MISSING' }), 'cliMissing');
  assert.equal(conn.classifyError({ code: 'SIGNED_OUT' }), 'signedOut');
  assert.equal(conn.classifyError({ code: 'CLI_TOO_OLD' }), 'cliTooOld');
});

test('B3: requestTimeout ends a hung host start (hang)', async () => {
  await assert.rejects(
    () => conn.requestTimeout(new Promise(() => {}), 80, 'Host start timed out'),
    (err) => err && err.code === 'HOST_TIMEOUT',
  );
});

test('B8: signed-out errors map to signedOut state', () => {
  assert.equal(conn.classifyError({ code: 'SIGNED_OUT', message: 'Not signed in' }), 'signedOut');
});

test('accountLogin with credentialRequired still counts as signed in (real Meta account/read)', () => {
  assert.equal(conn.isAccountSignedIn({
    state: 'accountLogin',
    credentialRequired: true,
    label: 'user@example.com',
  }), true);
  assert.equal(conn.accountReadLabel({
    state: 'accountLogin',
    label: 'user@example.com',
  }), 'user@example.com');
});

test('loggedOut and legacy signedIn false count as signed out', () => {
  assert.equal(conn.isAccountSignedIn({ state: 'loggedOut', credentialRequired: true }), false);
  assert.equal(conn.isAccountSignedIn({ account: { signedIn: false, label: '' } }), false);
  assert.equal(conn.isAccountSignedIn({ account: { signedIn: true, label: 'test' } }), true);
});

test('B3: host death after retries lands in failed', async () => {
  let midTurn = false;
  const host = {
    reconnectAttempt: 3,
    connectionState: 'ready',
    client: {},
    lastHealthyAt: Date.now(),
    setConnectionState(state) { this.connectionState = state; },
    controllers: [{ onHostStoppedMidTurn(wasRunning) { midTurn = wasRunning; } }],
    runStartupConnect: async () => { throw new Error('still down'); },
  };
  await conn.onHostProcessEnded.call(host, true);
  assert.equal(host.connectionState, 'failed');
  assert.equal(midTurn, true);
});

test('B3: reconnect uses backoff before retrying', async () => {
  const host = {
    reconnectAttempt: 0,
    lastHealthyAt: Date.now(),
    client: {},
    connectionState: 'ready',
    setConnectionState(state) { this.connectionState = state; },
    runStartupConnect: async () => { host.connectionState = 'ready'; },
    controllers: [],
  };
  const t0 = Date.now();
  const p = conn.onHostProcessEnded.call(host, false);
  assert.equal(host.connectionState, 'reconnecting');
  await p;
  assert.ok(Date.now() - t0 >= 900);
});