'use strict';
const vscode = require('vscode');
const path = require('path');
const fmt = require('../shared/format');
const { WRITE_TOOLS, targetPath, propose, lineStats, callKey } = require('../review/editsim');
const { hashOf } = require('../security/checkpoints');
const { config, workspaceRoot, folderOf } = require('../host/config');
const { requestTimeout, SESSION_OPEN_MS } = require('../host/connection');
const {
  PROFILES, IMAGE_TYPES, FILE_EXCLUDE, virtualDocs, virtualUri, cap, sanitizeItem, parseArgs, readBytes,
  relative, resolveInWorkspace, ideContext,
} = require('./shared');

function chatWorkspaceRoot() {
  return this.chatRoot || workspaceRoot();
}

async function ensureSession(force) {
    if (this.connecting) return this.connecting;
    if (this.session) return this.session;
    if (!this.host.isConnectionReady() && !force) {
      await this.host.runStartupConnect({ force: true }).catch(() => {});
      if (!this.host.isConnectionReady()) throw this.host.connectError || new Error('Muse is not connected yet.');
    }
    return this.openChatSession(force);
}

async function ensureSessionAfterHostReady() {
  if (this.session) return this.session;
  if (!this.host.isConnectionReady()) return null;
  return this.openChatSession(false);
}

async function openChatSession(force) {
  if (this.connecting) return this.connecting;
  this.connecting = (async () => {
    if (this.host.consent === 'yes' && this.host.reviewState !== 'on') this.host.setUpReview().catch(() => {});
    const client = await this.host.ensureClient(force);
    if (!this.chatRoot) this.chatRoot = chatWorkspaceRoot.call(this);
    let session = null;
    if (this.sessionId) {
      try {
        session = await requestTimeout(this.openSession(client, this.sessionId), SESSION_OPEN_MS, 'Session open timed out');
      } catch (err) {
        const failedId = this.sessionId;
        this.post({
          type: 'transcriptLine',
          text: `Could not resume the last chat (${err.message}). It stays in history — open it from /history or start a new chat.`,
          actions: [{ id: 'openHistory', label: 'Open history' }],
        });
        this.host.output.appendLine(`Resume failed (${err.message}); starting a new chat (was ${failedId}).`);
      }
    }
    if (!session) {
      this.sessionId = '';
      this.mode = this.savedMode('');
      session = await requestTimeout(this.openSession(client), SESSION_OPEN_MS, 'Session open timed out');
    }
    await this.attachSession(session);
    return session;
  })();
  this.postStatus();
  try { return await this.connecting; }
  finally { this.connecting = null; this.postStatus(); }
}

async function openSession(client, sessionId) {
    const extra = await this.host.sessionConfig();
    const open = (cfg) => {
      const base = { ...(cfg ? { config: cfg } : {}) };
      if (sessionId) return client.resumeSession({ ...base, sessionId, onApproval: this.approvalHandler });
      const modelId = (config().get('model') || '').trim();
      return client.startSession({ ...base, workspaceRoot: chatWorkspaceRoot.call(this), ...(modelId ? { modelId } : {}) });
    };
    try { return await open(extra); }
    catch (err) {
      if (!extra) throw err;
      this.host.output.appendLine(`Editor tools unavailable: ${err.message}`);
      return open(undefined);
    }
  
}

async function attachSession(session) {
    if (this.eventsAbort) this.eventsAbort.abort();
    this.cancelPending();
    this.session = session;
    this.sessionId = session.sessionId;
    this.running = false;
    this.currentTurn = null;
    this.allowEdits = false;
    this.contextUsage = null;
    this.reviewed.clear();
    this.checkedCalls.clear();
    if (!this.isTab) this.context.workspaceState.update('museCode.mspSessionId', this.sessionId);
    this.saveMode();
    this.history = await this.servedHistory(session);
    await this.host.own(this.sessionId, this);
    session.onApproval(this.approvalHandler);
    session.onApprovalError((failure) => this.notice(`Approval problem: ${failure.kind}`, true));
    try { await this.applyMode(); }
    catch (err) {
      this.notice(`Could not apply the ${this.effectiveMode()} permission mode: ${err.message}`, true);
      if (this.effectiveMode() === 'plan') { this.session = null; throw err; }
    }
    this.post({ type: 'reset' });
    this.replay();
    this.startEventLoop(session);
    this.verifyHook().catch(() => {});
    this.refreshModels().catch(() => {});
    this.refreshUsage().catch(() => {});
    this.refreshSkills().catch(() => {});
    this.refreshTasks().catch(() => {});
    this.postStatus();
  
}

async function servedHistory(session) {
    const result = (session.opening && session.opening.result) || {};
    let history = result.history;
    const served = () => history && (history.items || (history.snapshot && history.snapshot.state));
    if (!served() && result.session && result.session.turnCount > 0) {
      try {
        const client = await this.host.ensureClient();
        history = (await client.request('session/read', { sessionId: session.sessionId, excludeItems: false })).history;
      } catch (err) { this.host.output.appendLine(`History: ${err.message}`); }
    }
    const state = (history && history.snapshot && history.snapshot.state) || {};
    return { items: (history && history.items) || state.items || [], state };
  
}

function allItems() {
    const byId = new Map();
    for (const item of this.history.items) byId.set(item.itemId, item);
    for (const item of this.session.fold.items.list()) byId.set(item.itemId, item);
    return [...byId.values()];
  
}

function autoTitle(text) {
    const title = fmt.chatTitle(text);
    if (!title || !this.sessionId) return;
    const all = { ...(this.context.workspaceState.get('museCode.autoTitles') || {}) };
    if (!all[this.sessionId]) {
      all[this.sessionId] = title;
      const keys = Object.keys(all);
      for (const key of keys.slice(0, Math.max(0, keys.length - 200))) delete all[key];
      this.context.workspaceState.update('museCode.autoTitles', all);
    }
    if (!this.title) this.setTitle(all[this.sessionId]);
  
}

function replay() {
    const session = this.session;
    if (!session) return;
    try {
      const items = this.allItems().map((i) => this.withCheckpoint(sanitizeItem(i))).filter(Boolean);
      if (items.length) this.post({ type: 'items', items });
      const saved = (this.context.workspaceState.get('museCode.titles') || {})[this.sessionId];
      const first = items.find((i) => i.kind === 'userMessage');
      this.setTitle(saved || this.history.state.name || '');
      if (!saved && !this.history.state.name && first) this.autoTitle(first.displayText || first.text || '');
      const state = session.fold.sessionState;
      const todos = state.get('session/todoListChanged') || this.history.state.todoList;
      this.todos = (todos && todos.items) || [];
      this.post({ type: 'todos', items: this.todos });
      const ctx = state.get('session/contextUsage') || this.history.state.contextUsage;
      if (ctx) { this.contextUsage = ctx; this.post({ type: 'contextUsage', row: fmt.contextRow(ctx) }); }
      const tokens = state.get('session/tokenUsage');
      const cumulative = tokens ? tokens.cumulative : this.history.state.tokenUsage;
      if (cumulative) this.post({ type: 'tokenUsage', cumulative });
      for (const method of ['session/modelChanged', 'session/reasoningEffortChanged']) {
        const value = state.get(method);
        if (value) this.post({ type: 'sessionSetting', method, params: value });
      }
      for (const prompt of session.fold.pendingUserInputs()) this.postQuestion(prompt);
    } catch (err) { this.host.output.appendLine(`Initial render: ${err.message}`); }
    for (const { card } of this.approvals.values()) this.post({ type: 'approval', approval: card });
    for (const { card } of this.reviews.values()) this.post({ type: 'review', review: card });
  
}

function hostClosed() {
    if (this.eventsAbort) this.eventsAbort.abort();
    this.cancelPending();
    this.session = null;
    this.running = false;
    this.todos = [];
    this.todoSummarySent = '';
    this.postStatus();
  
}

function onHostStoppedMidTurn(wasRunning) {
  if (!wasRunning) return;
  this.post({
    type: 'item',
    item: {
      itemId: `host-stop-${Date.now()}`,
      kind: 'system',
      text: 'Muse stopped before this reply finished. Your chat is saved.',
      actions: [{ id: 'retryTurn', label: 'Try again' }],
    },
  });
}

module.exports = {
  chatWorkspaceRoot,
  ensureSession,
  ensureSessionAfterHostReady,
  openChatSession,
  openSession,
  attachSession,
  servedHistory,
  allItems,
  autoTitle,
  replay,
  hostClosed,
  onHostStoppedMidTurn,
};
