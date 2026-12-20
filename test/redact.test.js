'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const os = require('os');
const { registerSecret, redact, resetForTests } = require('../src/security/redact');
const { tokensEqual } = require('../src/security/tokens');
const identity = require('../src/shared/identity.json');

test('A5: redact removes tokens, home paths and account email from log lines', () => {
  resetForTests();
  const token = crypto.randomBytes(16).toString('hex');
  registerSecret(token);
  registerSecret(`Bearer ${token}`);
  const line = `POST http://127.0.0.1 auth Bearer ${token} path ${os.homedir()} ${identity.email}`;
  const out = redact(line);
  assert.doesNotMatch(out, new RegExp(token));
  assert.doesNotMatch(out, new RegExp(identity.email));
  assert.match(out, /~/);
  assert.match(out, /\[redacted\]/);
  assert.match(out, /\[email\]/);
});

test('A5: tokensEqual uses length guard and timing-safe compare', () => {
  const token = 'abcdefghijklmnopqrstuvwxyz012345';
  assert.equal(tokensEqual(`Bearer ${token}`, `Bearer ${token}`), true);
  assert.equal(tokensEqual(`Bearer ${token}`, `Bearer ${token}x`), false);
  assert.equal(tokensEqual('Bearer short', `Bearer ${token}`), false);
});