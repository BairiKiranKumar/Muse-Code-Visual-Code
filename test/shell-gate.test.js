'use strict';
require('./stub-vscode');
const test = require('node:test');
const assert = require('node:assert/strict');
const shell = require('../src/chat/shell-gate');

test('exact command allowlist does not prefix-match a longer command', async () => {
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

test('shell gate passes through outside ask mode', async () => {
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

test('shellGateDecision resolves gate and posts approvalResolved', async () => {
  const posted = [];
  const ctrl = {
    sessionId: 'sess-1',
    mode: 'ask',
    effectiveMode() { return 'ask'; },
    context: {
      workspaceState: {
        data: {},
        get(key) { return this.data[key]; },
        update(key, val) { this.data[key] = val; },
      },
    },
    shellGates: new Map(),
    post(msg) { posted.push(msg); },
    updateBadge() {},
    alertHidden() {},
  };
  const gatePromise = shell.shellGate.call(ctrl, {
    tool_name: 'powershell',
    tool_input: { command: 'echo hi' },
  }, new AbortController().signal);
  const gateMsg = posted.find((m) => m.type === 'shellGate');
  assert.ok(gateMsg);
  await shell.shellGateDecision.call(ctrl, gateMsg.gate.gateId, 'allow', false);
  const answer = await gatePromise;
  assert.equal(answer.decision, 'allow');
  assert.equal(ctrl.shellGates.size, 0);
  const resolved = posted.find((m) => m.type === 'approvalResolved');
  assert.deepEqual(resolved, {
    type: 'approvalResolved',
    approvalId: gateMsg.gate.gateId,
    decision: 'allow',
  });
});