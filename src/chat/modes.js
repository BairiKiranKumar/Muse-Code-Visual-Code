'use strict';
const vscode = require('vscode');
const fmt = require('../shared/format');
const pm = require('../shared/permission-modes');
const { config } = require('../host/config');
const { cap } = require('./shared');

const approvalOnceChoice = pm.approvalOnceChoice;
const denyOnceChoice = pm.denyOnceChoice;

function askReviewBlocked() {
  return this.mode === 'ask' && this.host.reviewState !== 'on';
}

function effectiveMode() {
  if (!vscode.workspace.isTrusted) return 'plan';
  return this.mode;
}

function savedMode(sessionId) {
  if (!vscode.workspace.isTrusted) return 'plan';
  const saved = (this.context.workspaceState.get('museCode.modes') || {})[sessionId];
  if (saved && pm.PROFILES[saved]) return saved;
  const autoOk = Boolean(this.context.globalState.get('museCode.autoConfirmed'));
  return pm.savedDefaultMode(config().get('defaultMode'), autoOk);
}

function saveMode() {
  if (!this.sessionId) return;
  const all = { ...(this.context.workspaceState.get('museCode.modes') || {}), [this.sessionId]: this.mode };
  const keys = Object.keys(all);
  for (const key of keys.slice(0, Math.max(0, keys.length - 100))) delete all[key];
  this.context.workspaceState.update('museCode.modes', all);
}

function settlePendingForAuto() {
  for (const [approvalId, pending] of [...this.approvals]) {
    const allow = approvalOnceChoice(pending.card.choices) || fmt.approvalAllowChoice(pending.card.choices);
    if (!allow) continue;
    this.approvals.delete(approvalId);
    pending.resolve(allow);
    this.post({ type: 'approvalResolved', approvalId, decision: 'allow' });
  }
  for (const review of [...this.reviews.values()]) review.finish({ decision: 'yes' });
  this.updateBadge();
}

function settlePendingForAccept() {
  for (const [approvalId, pending] of [...this.approvals]) {
    if (!pm.isFileEditTool(pending.card.toolName)) continue;
    const allow = approvalOnceChoice(pending.card.choices) || fmt.approvalAllowChoice(pending.card.choices);
    if (!allow) continue;
    this.approvals.delete(approvalId);
    pending.resolve(allow);
    this.post({ type: 'approvalResolved', approvalId, decision: 'allow' });
  }
  for (const review of [...this.reviews.values()]) review.finish({ decision: 'yes' });
  this.updateBadge();
}

async function verifyHook() {
  if (this.host.reviewState !== 'on' || !this.session) return;
  const result = await this.session.listHooks();
  const loaded = (result.hooks || []).some((h) => h.enabled && h.handlerKind === 'user' && /pre_?tool_?use/i.test(`${h.event}`));
  if (!loaded) {
    this.host.reviewState = 'error';
    this.host.reviewError = 'Muse did not load the review hook.';
    this.host.broadcastEnv();
    this.host.broadcastStatus();
    if (this.mode === 'ask') await this.applyMode().catch(() => {});
  }
}

async function readHostMode(sessionId) {
  const client = await this.host.ensureClient();
  const read = await client.request('session/read', { sessionId });
  const profileId = read.permissionState && read.permissionState.profileId;
  const approvalMode = read.approvalMode && read.approvalMode.mode;
  return { profileId, approvalMode };
}

async function applyModeToSession(sessionId, userMode, sessionObj) {
  const client = await this.host.ensureClient();
  const askFailsClosed = userMode === 'ask' && this.host.reviewState !== 'on';
  const trusted = vscode.workspace.isTrusted;
  const profileId = pm.hostProfileFor(userMode, { trusted, reviewState: this.host.reviewState });
  const approvalMode = pm.hostApprovalModeFor(userMode, { askFailsClosed });
  await client.command('session/setPermissionProfile', { sessionId, profileId });
  if (sessionObj && typeof sessionObj.setApprovalMode === 'function') {
    await sessionObj.setApprovalMode(approvalMode);
  } else {
    await client.command('session/setApprovalMode', { sessionId, mode: approvalMode });
  }
  return readHostMode.call(this, sessionId);
}

async function applyMode() {
  const session = this.session;
  if (!session) return;
  const userMode = effectiveMode.call(this);
  const askFailsClosed = askReviewBlocked.call(this);
  if (askFailsClosed) {
    this.post({
      type: 'modeCard',
      card: {
        id: 'reviewRequired',
        title: 'Turn on edit review to let Muse edit',
        actions: [
          { id: 'enableReview', label: 'Turn on review' },
          { id: 'useAccept', label: 'Use Edit automatically' },
        ],
      },
    });
  } else {
    this.post({ type: 'modeCard', card: null });
  }
  this.modeBusy = true;
  this.postStatus();
  try {
    const host = await applyModeToSession.call(this, session.sessionId, userMode, session);
    this.hostMode = host;
    this.confirmedMode = pm.labelModeFromHost(host, this.mode);
    for (const childId of this.childSessions) {
      await applyModeToSession.call(this, childId, userMode).catch((err) => {
        this.host.output.appendLine(`Child session mode: ${err.message}`);
      });
    }
  } catch (err) {
    if (userMode === 'plan') throw err;
    this.host.output.appendLine(`Permission mode: ${err.message}`);
    throw err;
  } finally {
    this.modeBusy = false;
    this.postStatus();
  }
}

async function setMode(mode) {
  if (!pm.PROFILES[mode]) return;
  if (!vscode.workspace.isTrusted && mode !== 'plan') {
    this.notice('This folder is in Restricted Mode. Muse is read-only here.', true);
    this.postStatus();
    return;
  }
  if (mode === 'auto' && !this.context.globalState.get('museCode.autoConfirmed')) {
    this.post({
      type: 'autoConfirm',
      detail: pm.AUTO_CONFIRM_DETAIL,
    });
    this.postStatus();
    return;
  }
  if (mode === 'ask' && this.host.reviewState !== 'on') {
    await this.ensureSession().catch(() => {});
  } else {
    await this.ensureSession();
  }
  const previous = this.mode;
  this.mode = mode;
  this.allowEdits = false;
  this.modeBusy = true;
  this.postStatus();
  try {
    await this.applyMode();
    this.saveMode();
    if (mode === 'auto') this.settlePendingForAuto();
    if (mode === 'accept') this.settlePendingForAccept();
  } catch (err) {
    this.mode = previous;
    this.notice(`Could not switch mode: ${err.message}`, true);
  }
  this.modeBusy = false;
  this.postStatus();
}

async function confirmAuto() {
  await this.context.globalState.update('museCode.autoConfirmed', true);
  this.post({ type: 'autoConfirm', detail: null });
  await this.setMode('auto');
}

async function modeCardAction(actionId) {
  if (actionId === 'enableReview') {
    await this.host.enableReview();
    if (this.host.reviewState === 'on') await this.applyMode();
  } else if (actionId === 'useAccept') {
    await this.setMode('accept');
  }
}

function approvalHandler(request) {
  if (this.mode === 'auto') {
    const allow = approvalOnceChoice(request.availableChoices);
    if (allow) return Promise.resolve(allow);
    const deny = denyOnceChoice(request.availableChoices);
    if (deny) {
      this.post({
        type: 'transcriptLine',
        text: `Auto denied ${request.toolName}: no one-time approval was available.`,
      });
      return Promise.resolve(deny);
    }
    this.post({
      type: 'transcriptLine',
      text: `Auto denied ${request.toolName}: no approving choice with scope "once".`,
    });
    return Promise.resolve({ choiceId: '__deny__', decision: 'deny' });
  }
  if (this.mode === 'accept' && pm.isFileEditTool(request.toolName)) {
    const allow = approvalOnceChoice(request.availableChoices) || fmt.approvalAllowChoice(request.availableChoices);
    if (allow) return Promise.resolve(allow);
  }
  return new Promise((resolve) => {
    const card = {
      approvalId: request.approvalId,
      toolName: request.toolName,
      subject: fmt.approvalSubjectText(request),
      rawArgs: cap(request.rawArgs || '', 4000),
      judgeEscalated: Boolean(request.judgeEscalated),
      reviewerReason: request.reviewerReason || '',
      protectedWrite: Boolean(request.protectedWrite),
      fromSubagent: Boolean(request.subagentOrigin),
      choices: (request.availableChoices || []).map((c) => ({
        choiceId: c.choiceId, label: c.label, decision: c.decision, scope: c.scope || '',
        acceptsFeedback: Boolean(c.acceptsFeedback), rulePreview: c.rulePreview || '',
      })),
    };
    this.approvals.set(request.approvalId, { resolve, card });
    this.post({ type: 'approval', approval: card });
    this.updateBadge();
    if (this.mode !== 'auto') this.alertHidden(`Muse needs permission: ${request.toolName}`);
  });
}

module.exports = {
  effectiveMode,
  savedMode,
  saveMode,
  settlePendingForAccept,
  settlePendingForAuto,
  verifyHook,
  applyMode,
  applyModeToSession,
  setMode,
  confirmAuto,
  modeCardAction,
  approvalHandler,
  askReviewBlocked,
};