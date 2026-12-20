'use strict';
const vscode = require('vscode');
const path = require('path');
const fmt = require('../shared/format');
const { WRITE_TOOLS, targetPath, propose, lineStats, callKey } = require('../review/editsim');
const { hashOf } = require('../security/checkpoints');
const { config, workspaceRoot, folderOf } = require('../host/config');
const {
  PROFILES, IMAGE_TYPES, FILE_EXCLUDE, virtualDocs, virtualUri, cap, sanitizeItem, parseArgs, readBytes,
  relative, resolveInWorkspace, ideContext,
} = require('./shared');

function effectiveMode() {
    if (!vscode.workspace.isTrusted) return 'plan';
    if (this.mode === 'ask' && this.host.reviewState !== 'on') return 'accept';
    return this.mode;
  
}

function savedMode(sessionId) {
    const saved = (this.context.workspaceState.get('museCode.modes') || {})[sessionId];
    if (saved && PROFILES[saved]) return saved;
    const preferred = config().get('defaultMode');
    return ['ask', 'accept', 'plan'].includes(preferred) ? preferred : 'ask';
  
}

function saveMode() {
    if (!this.sessionId) return;
    const all = { ...(this.context.workspaceState.get('museCode.modes') || {}), [this.sessionId]: this.mode };
    const keys = Object.keys(all);
    for (const key of keys.slice(0, Math.max(0, keys.length - 100))) delete all[key];
    this.context.workspaceState.update('museCode.modes', all);
  
}

function settlePendingForAccept() {
    for (const [approvalId, pending] of [...this.approvals]) {
      const allow = fmt.approvalAllowChoice(pending.card.choices);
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
    }
  
}

async function applyMode() {
    const session = this.session;
    if (!session) return;
    const client = await this.host.ensureClient();
    const mode = this.effectiveMode();
    try {
      await client.command('session/setPermissionProfile', { sessionId: session.sessionId, profileId: PROFILES[mode] });
    } catch (err) {
      // Plan mode promises read-only, so it may not fail silently.
      if (mode === 'plan') throw err;
      this.host.output.appendLine(`Permission profile: ${err.message}`);
    }
    await session.setApprovalMode('onRequest').catch((err) => this.host.output.appendLine(`Approval mode: ${err.message}`));
  
}

async function setMode(mode) {
    if (!PROFILES[mode]) return;
    if (!vscode.workspace.isTrusted && mode !== 'plan') {
      this.notice('This folder is in Restricted Mode. Trust it in VS Code to let Muse edit.', true);
      this.postStatus();
      return;
    }
    if (mode === 'ask' && this.host.reviewState !== 'on' && !(await this.host.enableReview())) {
      this.postStatus();
      return;
    }
    if (mode === 'auto' && !this.context.globalState.get('museCode.autoConfirmed')) {
      const choice = await vscode.window.showWarningMessage(
        'Turn on Auto mode?',
        { modal: true, detail: 'Muse edits files without asking and an AI reviewer decides most permission requests. Edits are still checkpointed when edit review is on.' },
        'Use Auto'
      );
      if (choice !== 'Use Auto') { this.postStatus(); return; }
      await this.context.globalState.update('museCode.autoConfirmed', true);
    }
    await this.ensureSession();
    const previous = this.mode;
    this.mode = mode;
    this.allowEdits = false;
    try {
      await this.applyMode();
      this.saveMode();
      if (mode === 'accept') this.settlePendingForAccept();
    } catch (err) {
      this.mode = previous;
      this.notice(`Could not switch mode: ${err.message}`, true);
    }
    this.postStatus();
  
}

function approvalHandler(request) {
    // Edit automatically means no approve/reject cards: approve host requests as they arrive.
    if (this.mode === 'accept') {
      const allow = fmt.approvalAllowChoice(request.availableChoices);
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
        choiceId: c.choiceId, label: c.label, decision: c.decision,
        acceptsFeedback: Boolean(c.acceptsFeedback), rulePreview: c.rulePreview || '',
      })),
    };
    this.approvals.set(request.approvalId, { resolve, card });
    this.post({ type: 'approval', approval: card });
    this.updateBadge();
    this.alertHidden(`Muse needs permission: ${request.toolName}`);
    });
  
}

module.exports = {
  effectiveMode,
  savedMode,
  saveMode,
  settlePendingForAccept,
  verifyHook,
  applyMode,
  setMode,
  approvalHandler,
};
