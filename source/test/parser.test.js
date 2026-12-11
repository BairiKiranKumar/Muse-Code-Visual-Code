'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { extractText, isFinalTextEvent, buildExecArgs } = require('../lib/parser');

test('extracts final text', () => {
  assert.equal(extractText({ type: 'turn/completed', finalText: 'done' }), 'done');
  assert.equal(isFinalTextEvent({ finalText: 'done' }), true);
});

test('extracts agent message and deltas', () => {
  assert.equal(
    extractText({ type: 'item/completed', item: { type: 'agentMessage', text: 'hi' } }),
    'hi'
  );
  assert.equal(extractText({ type: 'item/delta', text: 'par' }), 'par');
  assert.equal(extractText({ type: 'tool/started', item: { type: 'toolCall' } }), '');
});

test('builds exec args with prompt last and no shell', () => {
  const args = buildExecArgs({
    workspace: '/tmp/proj',
    sessionId: 'abc',
    model: '',
    reasoningEffort: 'high',
    approval: 'no-prompt',
    prompt: 'fix "it"; rm -rf /',
  });
  assert.deepEqual(args, [
    'exec', '--json', '--workspace', '/tmp/proj', '--session-id', 'abc',
    '--reasoning-effort', 'high', '--disable-approval', 'fix "it"; rm -rf /',
  ]);
});

test('default approval adds no bypass flags', () => {
  const args = buildExecArgs({ workspace: '', sessionId: '', prompt: 'hi' });
  assert.deepEqual(args, ['exec', '--json', 'hi']);
});
