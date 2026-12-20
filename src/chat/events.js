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

function startEventLoop(session) {
    const abort = new AbortController();
    this.eventsAbort = abort;
    (async () => {
      try {
        for await (const event of session.events({ subagents: true, signal: abort.signal })) {
          if (abort.signal.aborted) break;
          this.handleEvent(event);
        }
      } catch (err) {
        if (!abort.signal.aborted) this.notice(`Event stream ended: ${err.message}`, true);
      }
    })();
  
}

function handleEvent(event) {
    const method = event.frame && event.frame.method;
    const params = (event.frame && event.frame.params) || {};
    this.ownChild(event.subagent && event.subagent.childSessionId);
    this.ownChild(event.item && event.item.kind === 'subagent' && event.item.childSessionId);
    if (method === 'item/completed' && event.item) {
      this.checkWrite(event.item);
      this.maybeSandboxNotice(event.item);
    }
    if (event.subagent) {
      if (event.item) this.post({ type: 'subagentStep', subagentId: event.subagent.subagentId, item: sanitizeItem(event.item) });
      else if (method === 'item/delta') {
        this.post({ type: 'subagentDelta', subagentId: event.subagent.subagentId, itemId: params.itemId, delta: params.delta || '' });
      }
      return;
    }
    switch (method) {
      case 'item/started': case 'item/updated': case 'item/completed': {
        const item = event.item;
        if (!item) break;
        if (item.kind === 'userMessage') {
          this.host.checkpoints.markTurn(this.sessionId, item.turnId);
          this.autoTitle(item.displayText || item.text);
        }
        this.post({ type: 'item', item: this.withCheckpoint(sanitizeItem(item)) });
        break;
      }
      case 'item/delta':
        this.post({ type: 'delta', itemId: params.itemId, field: params.field || 'text', delta: params.delta || '' });
        break;
      case 'turn/started':
        this.running = true;
        this.host.checkpoints.markTurn(this.sessionId, params.turnId || (params.turn && params.turn.turnId));
        this.postStatus();
        break;
      case 'turn/completed': this.turnEnded(params); break;
      case 'session/tokenUsage': this.post({ type: 'tokenUsage', cumulative: params.cumulative }); break;
      case 'session/contextUsage':
        this.contextUsage = params;
        this.post({ type: 'contextUsage', row: fmt.contextRow(params) });
        if (this.host.onUsage) this.host.onUsage();
        break;
      case 'session/todoListChanged':
        this.todos = params.items || [];
        if (!fmt.todoSummary(this.todos)) this.todoSummarySent = '';
        this.post({ type: 'todos', items: this.todos });
        break;
      case 'session/modelChanged': case 'session/reasoningEffortChanged':
        this.post({ type: 'sessionSetting', method, params });
        if (method === 'session/modelChanged') this.refreshModels().catch(() => {});
        break;
      case 'approval/resolved':
        this.approvals.delete(params.approvalId);
        this.post({ type: 'approvalResolved', approvalId: params.approvalId, decision: params.decision, resolvedBy: params.resolvedBy });
        this.updateBadge();
        break;
      case 'userInput/requested': this.postQuestion(params); this.alertHidden('Muse has a question'); break;
      case 'userInput/settled': this.post({ type: 'questionSettled', userInputId: params.userInputId }); break;
      default: break;
    }
  
}

function ownChild(sessionId) {
    if (!sessionId || this.childSessions.has(sessionId)) return;
    this.childSessions.add(sessionId);
    this.host.own(sessionId, this).catch((err) => this.host.output.appendLine(err.message));
    if (this.session) {
      this.applyModeToSession(sessionId, this.mode).catch((err) => {
        this.host.output.appendLine(`Subagent mode: ${err.message}`);
      });
    }
}

function turnEnded(params) {
    this.running = false;
    this.currentTurn = null;
    const interrupted = params.terminal === 'cancelled';
    const failed = params.terminal === 'failed';
    if (interrupted) this.cancelPending();
    if (failed) {
      const reason = (params.error && params.error.message) || params.reason || 'no reason given';
      this.notice(`The turn failed: ${reason}`, true);
      if (/not logged in|\/login|unauthori/i.test(reason)) this.post({ type: 'setupCard', reason: 'sign-in' });
    }
    this.postStatus();
    this.post({ type: 'turnEnded', planReady: this.effectiveMode() === 'plan' && !interrupted && !failed && !this.stopped });
    // A finished list leaves the composer and lands as a summary under the reply.
    const summary = !failed && !interrupted ? fmt.todoSummary(this.todos) : '';
    if (summary && this.todoSummarySent !== summary) {
      this.todoSummarySent = summary;
      this.notice(summary);
    }
    this.stopped = false;
    this.refreshUsage().catch(() => {});
    this.refreshTasks().catch(() => {});
    this.flushQueueAfterTurn().catch(() => {});
    this.postTurnSummary(params);
  
}

function postQuestion(prompt) {
    if (!prompt || !prompt.userInputId) return;
    this.post({
      type: 'question',
      question: {
        userInputId: prompt.userInputId,
        questions: (prompt.questions || []).map((q) => ({
          id: q.id, header: q.header, question: q.question,
          mode: q.selection && q.selection.mode ? q.selection.mode : 'single',
          options: (q.options || []).map((o) => ({ label: o.label, description: o.description || '' })),
        })),
      },
    });
  
}

function maybeSandboxNotice(item) {
  if (!item || (item.kind !== 'toolCall' && item.kind !== 'userShell') || item.status === 'completed') return;
  const blob = [
    item.failureReason, item.visibleOutput, item.result && item.result.text, item.toolSummary,
  ].filter(Boolean).join(' ');
  if (!/sandbox enforcement unavailable|setup_required/i.test(blob)) return;
  const pm = require('../shared/permission-modes');
  this.post({ type: 'transcriptLine', text: pm.SANDBOX_SETUP_TRANSCRIPT });
}

function connectFailed(err) {
    const message = String((err && err.message) || err);
    this.host.output.appendLine(`Connect failed: ${message}`);
    const state = this.host.connectionState;
    if (state === 'cliMissing') this.post({ type: 'setupCard', reason: 'not-found' });
    else if (state === 'signedOut') this.post({ type: 'setupCard', reason: 'sign-in' });
    else if (state === 'cliTooOld') {
      this.post({
        type: 'setupCard',
        reason: 'update',
        cliFound: this.host.connectionDetail.cliFound,
        cliRequired: this.host.connectionDetail.cliRequired,
      });
    } else if (state !== 'ready') {
      this.notice(`Could not connect to Muse Code: ${message}`, true);
    }
    this.postStatus();
  
}

module.exports = {
  startEventLoop,
  handleEvent,
  ownChild,
  turnEnded,
  postQuestion,
  maybeSandboxNotice,
  connectFailed,
};
