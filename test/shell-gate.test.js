'use strict';
require('./stub-vscode');
const test = require('node:test');
const assert = require('node:assert/strict');
const shell = require('../src/chat/shell-gate');

test('C4: exact command allowlist does not prefix-match a longer command', async () => {
  const vscode = { workspace: { isTrusted: true } };
  const context = {
    workspaceState: {
      data: {},
      get(key) { return this.data[key]; },
      update(key, val) { this.data[key] = val; },
    },
  };
  const ctrl = {
    sessionId: 'sess-1',
    mode: 'ask',
    effectiveMode() { return 'ask'; },
    context,
    shellGates: new Map(),
    post() {},
    updateBadge() {},
    alertHidden() {},
  };
  shell.saveShellAllowlist.call(ctrl, new Set(['npm test']));
  const allowed = shell.loadShellAllowlist.call(ctrl);
  assert.ok(allowed.has('npm test'));
  assert.ok(!allowed.has('npm test && rm x'));
  const gate = shell.shellGate.call(ctrl, {
    tool_name: 'powershell',
    tool_input: { command: 'npm test && rm x' },
  }, new AbortController().signal);
  assert.ok(gate instanceof Promise);
  assert.equal(ctrl.shellGates.size, 1);
});

test('C4: shell gate passes through outside ask mode', async () => {
  const ctrl = {
    mode: 'accept',
    effectiveMode() { return 'accept'; },
    shellGates: new Map(),
  };
  const answer = await shell.shellGate.call(ctrl, {
    tool_name: 'powershell',
    tool_input: { command: 'npm test' },
  }, new AbortController().signal);
  assert.equal(answer.decision, 'allow');
});