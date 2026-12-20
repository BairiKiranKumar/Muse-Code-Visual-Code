'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parsePanelMessage, parseExtensionMessage } = require('../src/shared/protocol-validate');

test('parsePanelMessage accepts known types and rejects unknown', () => {
  const logs = [];
  assert.deepEqual(parsePanelMessage({ type: 'ready' }, (t) => logs.push(t)), { type: 'ready' });
  assert.equal(parsePanelMessage({ type: 'nope' }, (t) => logs.push(t)), null);
  assert.match(logs[0], /unknown/);
  assert.equal(parsePanelMessage({ type: 'send' }, () => {}), null);
  assert.deepEqual(parsePanelMessage({ type: 'send', text: 'hi' }), { type: 'send', text: 'hi' });
});

test('parseExtensionMessage accepts known types and rejects malformed', () => {
  assert.deepEqual(parseExtensionMessage({ type: 'notice', text: 'ok' }), { type: 'notice', text: 'ok' });
  const badObject = [];
  assert.equal(parseExtensionMessage(null, (t) => badObject.push(t)), null);
  assert.match(badObject[0], /not an object/);
  const badItems = [];
  assert.equal(parseExtensionMessage({ type: 'items', items: 'x' }, (t) => badItems.push(t)), null);
  assert.match(badItems[0], /array/);
});