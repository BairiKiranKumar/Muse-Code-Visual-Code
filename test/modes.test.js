'use strict';
require('./stub-vscode');
const test = require('node:test');
const assert = require('node:assert/strict');
const pm = require('../src/shared/permission-modes');
const modes = require('../src/chat/modes');

test('B2: auto host profile is :ask-me with allowAll, not :auto-review', () => {
  assert.equal(pm.PROFILES.auto, ':ask-me');
  assert.equal(pm.hostApprovalModeFor('auto', {}), 'allowAll');
  assert.equal(pm.hostApprovalModeFor('ask', {}), 'onRequest');
});

test('B3: ask fails closed to read-only host when review is off', () => {
  assert.equal(pm.hostProfileFor('ask', { trusted: true, reviewState: 'off' }), ':read-only');
  assert.equal(pm.hostProfileFor('ask', { trusted: true, reviewState: 'error' }), ':read-only');
  assert.equal(pm.hostProfileFor('ask', { trusted: true, reviewState: 'on' }), ':ask-me');
});

test('restricted mode forces plan and hides auto from defaults', () => {
  assert.equal(pm.hostProfileFor('auto', { trusted: false, reviewState: 'on' }), ':read-only');
  assert.deepEqual(pm.modeCycleOrder({ restricted: true, autoConfirmed: true }), ['plan']);
  assert.equal(pm.savedDefaultMode('auto', true), 'auto');
  assert.equal(pm.savedDefaultMode('auto', false), 'ask');
});

test('label mode reads approvalMode.allowAll as auto', () => {
  assert.equal(pm.labelModeFromHost({ profileId: ':ask-me', approvalMode: 'allowAll' }, 'ask'), 'auto');
  assert.equal(pm.labelModeFromHost({ profileId: ':read-only', approvalMode: 'onRequest' }, 'ask'), 'plan');
});

test('approvalOnceChoice never picks session or localPersistent (auto item 7 prep)', () => {
  const choices = [
    { choiceId: 'save', decision: 'allow', scope: 'localPersistent' },
    { choiceId: 'once', decision: 'allow', scope: 'once' },
  ];
  assert.deepEqual(pm.approvalOnceChoice(choices), { choiceId: 'once' });
});

test('mode tests item 7: auto answers 100 mixed approvals with once scope only', async () => {
  const posted = [];
  let notifications = 0;
  const ctrl = {
    mode: 'auto',
    approvals: new Map(),
    reviews: new Map(),
    post(msg) { posted.push(msg); },
    updateBadge() {},
    alertHidden() { notifications += 1; },
  };
  const handler = modes.approvalHandler.bind(ctrl);
  const kinds = ['write_file', 'edit_file', 'powershell', 'web_fetch', 'protected_write'];
  for (let i = 0; i < 100; i += 1) {
    const tool = kinds[i % kinds.length];
    const choices = [
      { choiceId: `p-${i}`, decision: 'allow', scope: 'localPersistent' },
      { choiceId: `s-${i}`, decision: 'allow', scope: 'session' },
      { choiceId: `o-${i}`, decision: 'allow', scope: 'once' },
      { choiceId: `d-${i}`, decision: 'deny', scope: 'once' },
    ];
    const answer = await handler({
      approvalId: `a-${i}`,
      toolName: tool,
      availableChoices: choices,
      rawArgs: '{}',
    });
    assert.equal(answer.choiceId, `o-${i}`, `request ${i} must use once scope`);
  }
  assert.equal(posted.filter((m) => m.type === 'approval').length, 0);
  assert.equal(notifications, 0);
  const scopes = posted.filter((m) => m.type === 'transcriptLine');
  assert.equal(scopes.length, 0);
});

test('accept mode auto-approves file edit host requests only', async () => {
  const ctrl = {
    mode: 'accept',
    approvals: new Map(),
    reviews: new Map(),
    post() {},
    updateBadge() {},
    alertHidden() {},
  };
  const handler = modes.approvalHandler.bind(ctrl);
  const edit = await handler({
    approvalId: 'e1',
    toolName: 'write_file',
    availableChoices: [{ choiceId: 'yes', decision: 'allow', scope: 'once' }],
  });
  assert.deepEqual(edit, { choiceId: 'yes' });
  const shellPromise = handler({
    approvalId: 's1',
    toolName: 'powershell',
    availableChoices: [{ choiceId: 'yes', decision: 'allow', scope: 'once' }],
  });
  assert.ok(shellPromise instanceof Promise);
  assert.equal(ctrl.approvals.size, 1);
});

test('settlePendingForAccept resolves only file-edit approval cards', () => {
  const resolved = [];
  const ctrl = {
    approvals: new Map([
      ['a1', {
        card: { toolName: 'write_file', choices: [{ choiceId: 'y', decision: 'allow', scope: 'once' }] },
        resolve: (c) => resolved.push(['a1', c]),
      }],
      ['a2', {
        card: { toolName: 'powershell', choices: [{ choiceId: 'y', decision: 'allow', scope: 'once' }] },
        resolve: (c) => resolved.push(['a2', c]),
      }],
    ]),
    reviews: new Map(),
    post() {},
    updateBadge() {},
  };
  modes.settlePendingForAccept.call(ctrl);
  assert.equal(resolved.length, 1);
  assert.equal(resolved[0][0], 'a1');
  assert.equal(ctrl.approvals.size, 1);
});

test('next mode cycle order ask, accept, plan, auto when confirmed', () => {
  assert.deepEqual(pm.modeCycleOrder({ restricted: false, autoConfirmed: true }), ['ask', 'accept', 'plan', 'auto']);
  assert.equal(pm.nextMode('plan', { restricted: false, autoConfirmed: true }), 'auto');
  assert.equal(pm.nextMode('auto', { restricted: false, autoConfirmed: true }), 'ask');
});