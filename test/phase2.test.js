'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { transcriptMarkdown } = require('../src/chat/transcript-markdown');
const { tryUserShellPrompt } = require('../src/chat/user-shell');
const userShell = require('../src/chat/user-shell');

test('export markdown includes user and agent headings', () => {
  const md = transcriptMarkdown({
    title: 'Test',
    sessionId: 'sess-1',
    allItems: () => [
      { kind: 'userMessage', text: 'Hello', displayText: 'Hello' },
      { kind: 'agentMessage', text: 'Hi there' },
    ],
  });
  assert.match(md, /### You/);
  assert.match(md, /### Muse/);
  assert.match(md, /Hello/);
});

test('user shell prompt handler detects leading !', () => {
  let called = '';
  const ctrl = {
    effectiveMode: () => 'ask',
    sendUserShell: async (c) => { called = c; },
    notice() {},
  };
  assert.equal(tryUserShellPrompt.call(ctrl, '!echo hi'), true);
  assert.equal(called, 'echo hi');
  assert.equal(tryUserShellPrompt.call(ctrl, 'not shell'), false);
});

test('plan mode refuses user shell via prompt path', async () => {
  const lines = [];
  const ctrl = {
    effectiveMode: () => 'plan',
    post: (m) => lines.push(m),
    host: { userShellCapable: true },
    ensureSession: async () => { throw new Error('should not'); },
  };
  await userShell.sendUserShell.call(ctrl, 'ls');
  assert.equal(lines.length, 1);
  assert.match(lines[0].text, /Plan mode/);
});