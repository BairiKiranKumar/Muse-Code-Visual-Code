'use strict';
/** One chat (sidebar or editor tab): its session, permission mode and webview. */
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const fmt = require('./format');
const { WRITE_TOOLS, targetPath, propose, lineStats, callKey } = require('./editsim');
const { hashOf } = require('./checkpoints');
const { config, workspaceRoot, executable, folderOf } = require('./host');
const { renderHtml } = require('./webview');

/** Permission profile each panel mode selects on the Muse host. */
const PROFILES = { ask: ':ask-me', accept: ':ask-me', plan: ':read-only', auto: ':auto-review' };
const IMAGE_TYPES = ['png', 'jpg', 'jpeg', 'gif', 'webp'];
const FILE_EXCLUDE = '**/{node_modules,.git,dist,build,out,.next,coverage}/**';
const REVIEW_SCHEME = 'muse-review';

const virtualDocs = new Map();
const docsChanged = new vscode.EventEmitter();
const documentProvider = {
  onDidChange: docsChanged.event,
  provideTextDocumentContent: (uri) => virtualDocs.get(uri.path) || '',
};

function virtualUri(id, side, file, content) {
  const uri = vscode.Uri.from({ scheme: REVIEW_SCHEME, path: `/${id}/${side}/${path.basename(file) || 'edit'}` });
  virtualDocs.set(uri.path, content);
  docsChanged.fire(uri);
  return uri;
}

function cap(value, max) {
  return typeof value === 'string' && value.length > max ? `${value.slice(0, max)}\n…[truncated]` : value;
}

function sanitizeItem(item) {
  if (!item) return null;
  const out = {};
  for (const key of ['itemId', 'kind', 'status', 'turnId', 'callId', 'text', 'displayText', 'summary', 'tool', 'args',
    'visibleOutput', 'bashTitle', 'statusLine', 'fallbackText', 'messagePhase', 'objective', 'role', 'subagentId',
    'controlStatus', 'failureReason', 'commandText', 'exitCode', 'durationMs', 'tokensBefore', 'tokensAfter',
    'reason', 'label', 'message', 'finalSummary', 'event']) {
    if (item[key] !== undefined) out[key] = typeof item[key] === 'string' ? cap(item[key], 20000) : item[key];
  }
  if (item.kind === 'userMessage') out.text = fmt.stripContext(out.text);
  if (item.patchSummary) out.patchSummary = item.patchSummary;
  if (item.patchRef) out.patchRefId = item.patchRef.id;
  if (item.outputRef) out.outputRefId = item.outputRef.id;
  if (item.result) out.result = { summary: cap(item.result.summary || '', 4000), text: cap(item.result.text || '', 8000) };
  if (Array.isArray(item.children)) {
    out.children = item.children.slice(0, 50)
      .map((c) => ({ childId: c.childId, status: c.status, label: c.label || c.objective || c.role || '' }));
  }
  out.toolSummary = fmt.toolSummary(item);
  out.filePath = fmt.toolFilePath(item);
  return out;
}

function parseArgs(text) {
  try { return JSON.parse(text); } catch { return null; }
}

function readBytes(file) {
  try { return fs.readFileSync(file); } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

const relative = (file) => vscode.workspace.asRelativePath(file, false);
const resolveInWorkspace = (file) => (path.isAbsolute(file) ? file : path.join(workspaceRoot(), file));

function editorSelectionRef(editor) {
  if (!editor || !folderOf(editor.document.uri)) return '';
  const rel = relative(editor.document.uri);
  const s = editor.selection;
  if (s.isEmpty) return `@${rel} `;
  const end = s.end.character === 0 && s.end.line > s.start.line ? s.end.line : s.end.line + 1;
  return `@${rel}#L${s.start.line + 1}-${end} `;
}

/** The `<ide_context>` block sent beside a prompt. */
function ideContext(prompt) {
  const parts = [];
  const max = Math.max(0, Number(config().get('maxContextChars')) || 0);
  const editor = vscode.window.activeTextEditor;
  if (config().get('includeEditorContext') && editor && folderOf(editor.document.uri)) {
    const doc = editor.document;
    const rel = relative(doc.uri);
    parts.push(`Active file: ${rel} (language: ${doc.languageId})`);
    const s = editor.selection;
    if (!s.isEmpty && max) {
      parts.push(`Selected lines ${s.start.line + 1}-${s.end.line + 1} of ${rel}:\n\`\`\`${doc.languageId}\n${doc.getText(s).slice(0, max)}\n\`\`\``);
    }
    const diagnostics = vscode.languages.getDiagnostics(doc.uri).slice(0, 20);
    if (diagnostics.length) {
      parts.push(`Diagnostics in ${rel}:\n${diagnostics.map((d) => `- line ${d.range.start.line + 1} [${vscode.DiagnosticSeverity[d.severity]}] ${d.message}`).join('\n')}`);
    }
  }
  for (const mention of fmt.lineMentions(prompt).slice(0, 10)) {
    const file = resolveInWorkspace(mention.path);
    if (!folderOf(vscode.Uri.file(file))) continue;
    try {
      const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).slice(mention.start - 1, mention.end);
      if (lines.length) parts.push(`Lines ${mention.start}-${mention.end} of ${mention.path}:\n\`\`\`\n${lines.join('\n').slice(0, max)}\n\`\`\``);
    } catch {}
  }
  return parts.length ? `<ide_context>\n${parts.join('\n\n')}\n</ide_context>` : '';
}

class ChatController {
  constructor(context, host, opts = {}) {
    this.context = context;
    this.host = host;
    this.isTab = Boolean(opts.isTab);
    this.webview = null;
    this.container = null;
    this.session = null;
    this.sessionId = this.isTab ? '' : (context.workspaceState.get('museCode.mspSessionId') || '');
    this.mode = this.savedMode(this.sessionId);
    this.allowEdits = false;
    this.running = false;
    this.currentTurn = null;
    this.eventsAbort = null;
    this.connecting = null;
    this.contextUsage = null;
    this.title = '';
    this.lastNotice = { text: '', at: 0 };
    this.webviewReady = false;
    this.childSessions = new Set();
    this.todos = [];
    this.todoSummarySent = '';
    this.history = { items: [], state: {} };
    this.pendingPrefill = opts.prefill || '';
    this.pendingImages = [];
    this.models = [];
    this.skills = [];
    this.approvals = new Map(); // approvalId -> {resolve, card}
    this.reviews = new Map(); // reviewId -> {finish, card, left, right}
    this.reviewChain = Promise.resolve();
    this.reviewSeq = 0;
    this.stopped = false;
    this.reviewed = new Map(); // tool use id or call key -> {toolUseId, expected}
    this.checkedCalls = new Set();
    this.files = { at: 0, list: [] };
    host.register(this);
  }

  /* ---------------- Webview ---------------- */

  attachWebview(webview, container) {
    this.webview = webview;
    this.container = container;
    this.webviewReady = false;
    webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, 'media')],
    };
    webview.html = renderHtml(this.context, webview, this.isTab);
    webview.onDidReceiveMessage(async (msg) => {
      this.host.active = this;
      try { await this.onMessage(msg); }
      catch (err) { this.notice(err.message, true); }
    });
  }

  dispose() {
    if (this.running) this.stop().catch(() => {});
    this.cancelPending();
    if (this.eventsAbort) this.eventsAbort.abort();
    this.webview = null;
    this.host.unregister(this);
  }

  post(message) { if (this.webview) this.webview.postMessage(message); }

  notice(text, isError) {
    if (text === this.lastNotice.text && Date.now() - this.lastNotice.at < 3000) return;
    this.lastNotice = { text, at: Date.now() };
    this.post({ type: 'notice', text, isError: Boolean(isError) });
  }

  effectiveMode() {
    if (!vscode.workspace.isTrusted) return 'plan';
    if (this.mode === 'ask' && this.host.reviewState !== 'on') return 'accept';
    return this.mode;
  }

  savedMode(sessionId) {
    const saved = (this.context.workspaceState.get('museCode.modes') || {})[sessionId];
    if (saved && PROFILES[saved]) return saved;
    const preferred = config().get('defaultMode');
    return ['ask', 'accept', 'plan'].includes(preferred) ? preferred : 'ask';
  }

  saveMode() {
    if (!this.sessionId) return;
    const all = { ...(this.context.workspaceState.get('museCode.modes') || {}), [this.sessionId]: this.mode };
    const keys = Object.keys(all);
    for (const key of keys.slice(0, Math.max(0, keys.length - 100))) delete all[key];
    this.context.workspaceState.update('museCode.modes', all);
  }

  postStatus(extra) {
    const editor = vscode.window.activeTextEditor;
    const inWorkspace = editor && folderOf(editor.document.uri);
    const selection = inWorkspace && !editor.selection.isEmpty
      ? editor.selection.end.line - editor.selection.start.line + 1 : 0;
    this.post({
      type: 'status',
      running: this.running,
      connecting: Boolean(this.connecting),
      connected: Boolean(this.session),
      sessionId: this.sessionId,
      title: this.title,
      mode: this.effectiveMode(),
      activeFile: inWorkspace ? relative(editor.document.uri) : '',
      selectedLines: selection,
      includeContext: Boolean(config().get('includeEditorContext')),
      ...extra,
    });
    if (this.host.onUsage) this.host.onUsage();
  }

  postEnv() {
    const dismissed = this.context.globalState.get('museCode.dismissed') || [];
    const banners = [];
    const add = (id, text, actions, dismissible = true) => {
      if (!dismissible || !dismissed.includes(id)) banners.push({ id, text, actions, dismissible });
    };
    if (!vscode.workspace.isTrusted) {
      add('restricted', 'Restricted Mode: Muse can read but not edit this folder.', [{ id: 'manageTrust', label: 'Manage trust' }], false);
    } else if (this.host.reviewState === 'error') {
      add('reviewError', `Edit review is not working: ${this.host.reviewError}`, [{ id: 'enableReview', label: 'Retry' }], false);
    } else if (this.host.reviewState === 'off' && this.host.consent !== 'no') {
      add('review', 'Edit review is off, so Muse writes files without showing you first.', [{ id: 'enableReview', label: 'Turn on review' }]);
    }
    if (this.host.sandboxMissing) {
      add('sandbox', 'The Muse shell sandbox is not set up on this computer.', [{ id: 'setupSandbox', label: 'Set up (admin)' }]);
    }
    if (this.host.contributorModeOn()) {
      add('contributor', 'Contributor mode is on: Meta may use your chats to improve its products.', [{ id: 'contributorOff', label: 'Turn off here' }]);
    }
    this.post({ type: 'env', banners, restricted: !vscode.workspace.isTrusted, reviewOn: this.host.reviewState === 'on' });
  }

  async reveal(prefill) {
    if (prefill) this.pendingPrefill = prefill;
    this.host.active = this;
    if (this.isTab && this.container) this.container.reveal(undefined, false);
    else await vscode.commands.executeCommand('museCode.chat.focus');
    this.flushPrefill();
    this.post({ type: 'focusComposer' });
    this.postStatus();
    this.ensureSession().catch((err) => this.connectFailed(err));
  }

  flushPrefill() {
    if (!this.pendingPrefill || !this.webview || !this.webviewReady) return;
    this.post({ type: 'insertText', text: this.pendingPrefill });
    this.pendingPrefill = '';
  }

  updateBadge() {
    const waiting = this.reviews.size + this.approvals.size;
    if (!this.container) return;
    if (this.isTab) {
      const base = this.title ? this.title.slice(0, 28) : 'Muse Code';
      this.container.title = waiting ? `● ${base}` : base;
    } else {
      // Zero hides the badge; assigning undefined leaves the old number showing.
      this.container.badge = { value: waiting, tooltip: waiting ? `${waiting} waiting for you` : '' };
    }
  }

  setTitle(title) {
    this.title = title || '';
    this.updateBadge();
    this.postStatus();
  }

  /* ---------------- Session ---------------- */

  approvalHandler = (request) => {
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
  };

  /** Switching to Edit automatically settles cards already waiting, so nothing keeps asking. */
  settlePendingForAccept() {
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

  alertHidden(text) {
    if (this.container && this.container.visible) return;
    vscode.window.showInformationMessage(text, 'Open Chat').then((choice) => { if (choice) this.reveal(); });
  }

  async ensureSession(force) {
    if (this.connecting) return this.connecting;
    if (this.session) return this.session;
    this.connecting = (async () => {
      // Hook setup (files, server, self-test) runs beside the connect, not
      // before it, so the chat opens while it finishes in the background.
      if (this.host.consent === 'yes' && this.host.reviewState !== 'on') this.host.setUpReview().catch(() => {});
      const client = await this.host.ensureClient(force);
      let session = null;
      if (this.sessionId) {
        try { session = await this.openSession(client, this.sessionId); }
        catch (err) { this.host.output.appendLine(`Resume failed (${err.message}); starting a new chat.`); }
      }
      if (!session) {
        this.sessionId = '';
        this.mode = this.savedMode('');
        session = await this.openSession(client);
      }
      await this.attachSession(session);
      return session;
    })();
    this.postStatus();
    try { return await this.connecting; }
    finally { this.connecting = null; this.postStatus(); }
  }

  async openSession(client, sessionId) {
    const extra = await this.host.sessionConfig();
    const open = (cfg) => {
      const base = { ...(cfg ? { config: cfg } : {}) };
      if (sessionId) return client.resumeSession({ ...base, sessionId, onApproval: this.approvalHandler });
      const modelId = (config().get('model') || '').trim();
      return client.startSession({ ...base, workspaceRoot: workspaceRoot(), ...(modelId ? { modelId } : {}) });
    };
    try { return await open(extra); }
    catch (err) {
      if (!extra) throw err;
      this.host.output.appendLine(`Editor tools unavailable: ${err.message}`);
      return open(undefined);
    }
  }

  async attachSession(session) {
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

  /**
   * What the host sent with the resume or fork. The SDK fold starts empty, so
   * without this an earlier chat would open blank.
   */
  async servedHistory(session) {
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

  /** Served history with this connection's newer items laid over it. */
  allItems() {
    const byId = new Map();
    for (const item of this.history.items) byId.set(item.itemId, item);
    for (const item of this.session.fold.items.list()) byId.set(item.itemId, item);
    return [...byId.values()];
  }

  /** Name a chat after its first prompt until the user or Muse names it. */
  autoTitle(text) {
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

  /** Put the current session's state into a freshly loaded webview. */
  replay() {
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

  hostClosed() {
    if (this.eventsAbort) this.eventsAbort.abort();
    this.cancelPending();
    this.session = null;
    this.running = false;
    this.todos = [];
    this.todoSummarySent = '';
    this.postStatus();
  }

  /** The review hook only protects the user if Muse actually loaded it. */
  async verifyHook() {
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

  async applyMode() {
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

  async setMode(mode) {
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

  /* ---------------- Events ---------------- */

  startEventLoop(session) {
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

  handleEvent(event) {
    const method = event.frame && event.frame.method;
    const params = (event.frame && event.frame.params) || {};
    this.ownChild(event.subagent && event.subagent.childSessionId);
    this.ownChild(event.item && event.item.kind === 'subagent' && event.item.childSessionId);
    if (method === 'item/completed' && event.item) this.checkWrite(event.item);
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

  /** Subagents run in their own sessions; their edits need review too. */
  ownChild(sessionId) {
    if (!sessionId || this.childSessions.has(sessionId)) return;
    this.childSessions.add(sessionId);
    this.host.own(sessionId, this).catch((err) => this.host.output.appendLine(err.message));
  }

  turnEnded(params) {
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
  }

  postQuestion(prompt) {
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

  connectFailed(err) {
    const message = String((err && err.message) || err);
    this.host.output.appendLine(`Connect failed: ${message}`);
    if (/no muse host found|not found|ENOENT/i.test(message)) this.post({ type: 'setupCard', reason: 'not-found' });
    else if (/login|auth|unauthori|sign in/i.test(message)) this.post({ type: 'setupCard', reason: 'sign-in' });
    else this.notice(`Could not connect to Muse Code: ${message}`, true);
    this.postStatus();
  }

  /* ---------------- Edit review ---------------- */

  /** Called by the review hook before Muse writes a file. */
  reviewEdit(payload, signal) {
    const next = this.reviewChain.then(() => this.reviewOne(payload, signal));
    this.reviewChain = next.catch(() => {});
    return next;
  }

  async reviewOne(payload, signal) {
    const deny = (reason) => ({ decision: 'deny', reason });
    if (signal.aborted || this.stopped) return deny('The user stopped this turn.');
    if (this.effectiveMode() === 'plan') return deny('Plan mode is on. Present the plan and wait for approval before editing.');

    const tool = payload.tool_name;
    const input = payload.tool_input || {};
    const target = targetPath(payload);
    if (target) {
      const open = vscode.workspace.textDocuments.find((d) => d.uri.scheme === 'file' && d.uri.fsPath === target);
      if (open && open.isDirty) await open.save();
    }
    const before = target ? readBytes(target) : null;
    const proposal = propose(before === null ? null : before.toString('utf8'), tool, input);

    if (this.effectiveMode() === 'ask' && !this.allowEdits) {
      const answer = await this.askReview({ tool, input, target, before, proposal }, signal);
      if (answer.cancelled) return deny('The review was cancelled because the turn stopped.');
      if (answer.decision === 'no') {
        return deny(answer.feedback
          ? `The user rejected this edit and said: ${answer.feedback}`
          : 'The user rejected this edit. Do not retry it; ask what they want instead.');
      }
      if (target && hashOf(readBytes(target)) !== hashOf(before)) {
        return deny('The file changed while this edit was waiting for approval. Read it again and retry.');
      }
    }

    const toolUseId = payload.tool_use_id || callKey(tool, input);
    if (target) this.host.checkpoints.record(this.sessionId, { toolUseId, target });
    const entry = { toolUseId, expected: proposal.ok ? hashOf(Buffer.from(proposal.after, 'utf8')) : '' };
    this.reviewed.set(toolUseId, entry);
    this.reviewed.set(callKey(tool, input), entry);
    return { decision: 'allow' };
  }

  askReview({ tool, input, target, before, proposal }, signal) {
    this.reviewSeq += 1;
    const reviewId = `${Date.now().toString(36)}-${this.reviewSeq}`;
    const file = target ? relative(target) : tool;
    // Without a simulated result, show the raw find/replace so nothing is approved blind.
    const oldText = proposal.ok ? (before === null ? '' : before.toString('utf8')) : String(input.find || '');
    const newText = proposal.ok ? proposal.after : String(input.replace || input.content || '');
    const left = virtualUri(reviewId, 'current', file, oldText);
    const right = virtualUri(reviewId, 'proposed', file, newText);
    const card = {
      reviewId,
      file,
      isNew: before === null,
      note: proposal.note,
      ...lineStats(oldText, newText),
    };
    return new Promise((resolve) => {
      let done = false;
      const finish = (answer) => {
        if (done) return;
        done = true;
        this.reviews.delete(reviewId);
        this.closeDiff(right);
        virtualDocs.delete(left.path);
        virtualDocs.delete(right.path);
        this.post({
          type: 'reviewResolved',
          reviewId,
          outcome: answer.cancelled ? 'cancelled' : answer.decision === 'no' ? 'rejected' : 'accepted',
        });
        this.updateBadge();
        resolve(answer);
      };
      this.reviews.set(reviewId, { finish, card, left, right });
      signal.addEventListener('abort', () => finish({ decision: 'no', cancelled: true }), { once: true });
      this.post({ type: 'review', review: card });
      this.updateBadge();
      if (config().get('openDiffOnReview')) this.showDiff(reviewId).catch((err) => this.host.output.appendLine(err.message));
      this.alertHidden(`Muse wants to edit ${file}`);
    });
  }

  async showDiff(reviewId) {
    const review = this.reviews.get(reviewId);
    if (!review) return;
    await vscode.commands.executeCommand('vscode.diff', review.left, review.right,
      `${review.card.file} (proposed by Muse)`, { preview: true, preserveFocus: true });
  }

  closeDiff(uri) {
    for (const tab of vscode.window.tabGroups.all.flatMap((g) => g.tabs)) {
      const modified = tab.input && tab.input.modified;
      if (modified && modified.toString() === uri.toString()) vscode.window.tabGroups.close(tab, true);
    }
  }

  async decide(reviewId, decision, feedback) {
    const review = this.reviews.get(reviewId);
    if (!review) return;
    if (decision === 'always') {
      this.allowEdits = true;
      this.mode = 'accept';
      this.saveMode();
      this.postStatus();
      this.settlePendingForAccept();
    }
    review.finish({ decision: decision === 'no' ? 'no' : 'yes', feedback: String(feedback || '').trim() });
  }

  cancelPending() {
    for (const review of [...this.reviews.values()]) review.finish({ decision: 'no', cancelled: true });
    this.approvals.clear();
    this.updateBadge();
  }

  withCheckpoint(item) {
    if (item && item.callId) {
      item.hasDiff = this.host.checkpoints.load(this.sessionId).records.some((r) => r.toolUseId === item.callId);
    }
    return item;
  }

  /** After a write: settle its checkpoint and flag anything that skipped review. */
  checkWrite(item) {
    if (item.kind !== 'toolCall' || !(WRITE_TOOLS.has(item.tool) || item.patchRef)) return;
    const id = item.callId || item.itemId;
    if (this.checkedCalls.has(id)) return;
    this.checkedCalls.add(id);
    const args = parseArgs(item.args);
    const entry = this.reviewed.get(id) || (args && this.reviewed.get(callKey(item.tool, args)));
    const succeeded = item.status === 'completed';
    if (entry) {
      this.host.checkpoints.settle(this.sessionId, entry.toolUseId, succeeded);
      const target = args && targetPath({ tool_input: args, cwd: workspaceRoot() });
      if (succeeded && entry.expected && target && hashOf(readBytes(target)) !== entry.expected) {
        this.notice(`${relative(target)} differs from the preview you were shown. Check the file.`, true);
      }
      return;
    }
    if (succeeded && this.host.reviewState === 'on' && this.effectiveMode() !== 'plan') {
      const file = fmt.toolFilePath(item) || item.tool;
      this.post({
        type: 'unreviewed',
        file,
        itemId: item.itemId,
        refId: item.patchRef ? item.patchRef.id : '',
      });
    }
  }

  async openEditDiff(callId) {
    const record = this.host.checkpoints.load(this.sessionId).records.find((r) => r.toolUseId === callId);
    if (!record || record.skipped) { this.notice('No checkpoint is stored for this edit.'); return; }
    const before = virtualUri(`applied-${callId}`, 'before', record.target,
      record.existed ? Buffer.from(record.before, 'base64').toString('utf8') : '');
    await vscode.commands.executeCommand('vscode.diff', before, vscode.Uri.file(record.target),
      `${relative(record.target)} (before edit ↔ now)`, { preview: true });
  }

  /* ---------------- Turns ---------------- */

  async send(msg) {
    const prompt = String(msg.text || '').trim();
    if (!prompt && !this.pendingImages.length) return;
    const slash = fmt.parseSlash(prompt);
    if (slash) { await this.handleSlash(slash); return; }

    let session;
    try { session = await this.ensureSession(); }
    catch (err) {
      this.connectFailed(err);
      this.post({ type: 'prefill', text: prompt });
      return;
    }

    const skillMatch = /^\/([\w:-]+)\s*([\s\S]*)$/.exec(prompt);
    const skill = skillMatch && this.skills.find((s) => s.selector === skillMatch[1] || (s.aliases || []).includes(skillMatch[1]));
    const context = ideContext(prompt);
    const input = skill
      ? [{ type: 'skill', selector: skill.selector, arguments: skillMatch[2].trim() || undefined }]
      : [{ type: 'text', text: prompt || 'See the attached image.' }];
    if (context) input.push({ type: 'text', text: context });
    for (const image of this.pendingImages) {
      input.push({ type: 'image', mediaType: image.mediaType, base64Data: image.base64Data });
    }
    this.pendingImages = [];
    this.postImages();

    this.stopped = false;
    try {
      if (this.running && this.currentTurn) {
        await this.currentTurn.steer({ input });
        this.notice('Added to the running turn.');
        return;
      }
      const effort = msg.effort || config().get('reasoningEffort');
      const turn = await session.sendUserTurn({
        input,
        displayText: msg.displayText || prompt,
        ...(effort && this.effortSupported(effort) ? { reasoningEffort: effort } : {}),
        ...(this.running ? { ifBusy: 'queue' } : {}),
      });
      this.currentTurn = turn;
      this.running = true;
      this.host.checkpoints.markTurn(this.sessionId, turn.turnId);
      this.postStatus();
      turn.completed.then(() => { if (this.currentTurn === turn) this.currentTurn = null; }).catch(() => {});
    } catch (err) {
      this.notice(`Send failed: ${err.message}`, true);
      this.post({ type: 'prefill', text: prompt });
    }
  }

  effortSupported(effort) {
    const active = this.models.find((m) => m.isActive) || this.models.find((m) => m.isDefault);
    return !active || !active.variants || !active.variants.length || active.variants.includes(effort);
  }

  async stop() {
    this.stopped = true;
    this.cancelPending();
    if (this.currentTurn) await this.currentTurn.interrupt().catch(() => {});
  }

  async planDecision(choice) {
    if (choice === 'keep') return;
    await this.setMode(choice);
    if (this.mode !== choice) return;
    await this.send({ text: 'The plan is approved. Implement it now.' });
  }

  async dispatchSubagent(role, task) {
    const cleanRole = String(role || 'worker').trim();
    const cleanTask = String(task || '').trim();
    if (!cleanTask) { this.notice('Describe the task, for example /agent explore map the auth flow', true); return; }
    const hints = {
      explore: 'read-only codebase exploration and research (do not edit files)',
      implement: 'scoped implementation and code edits',
      review: 'code review, bug hunting and diff verification (do not edit files)',
      test: 'running tests, diagnosing failures and verifying fixes',
    };
    await this.send({
      text: `Launch a subagent (role: ${cleanRole}, ${hints[cleanRole.toLowerCase()] || cleanRole}) to handle this task and report its concise result back:\n\n${cleanTask}`,
      displayText: `/agent ${cleanRole} ${cleanTask}`,
    });
  }

  async handleSlash({ name, args }) {
    try {
      switch (name) {
        case 'compact': await this.compact(); break;
        case 'clear': case 'new': await this.newChat(); break;
        case 'model': if (args) await this.setModel(args); else this.post({ type: 'focusModel' }); break;
        case 'effort': if (args) await this.setEffort(args); else this.post({ type: 'focusModel' }); break;
        case 'approval': this.post({ type: 'focusMode' }); break;
        case 'history': await this.showHistory(); break;
        case 'fork': await this.fork(); break;
        case 'rename': await this.rename(this.sessionId, args); break;
        case 'rewind': this.post({ type: 'focusRewind' }); break;
        case 'usage': this.post({ type: 'showPanel', panel: 'usage' }); await this.refreshUsage(true); break;
        case 'skills': await this.refreshSkills(); this.post({ type: 'showPanel', panel: 'skills' }); break;
        case 'tasks': await this.refreshTasks(); this.post({ type: 'showPanel', panel: 'tasks' }); break;
        case 'subagents': this.post({ type: 'showPanel', panel: 'subagents' }); break;
        case 'agent': {
          const m = /^(\S+)\s+([\s\S]+)$/.exec(args);
          if (m) await this.dispatchSubagent(m[1], m[2]);
          else this.post({ type: 'showPanel', panel: 'subagents' });
          break;
        }
        case 'recap': {
          const session = await this.ensureSession();
          await session.requestRecap();
          this.notice('Recap requested.');
          break;
        }
        default:
          this.notice('Commands: /new /model /compact /history /rewind /fork /rename /usage /agent /subagents /skills /tasks /recap');
      }
    } catch (err) { this.notice(`/${name} failed: ${err.message}`, true); }
  }

  async compact() {
    const session = await this.ensureSession();
    const result = await session.compact();
    this.notice(result && result.outcome === 'noop' ? 'Nothing to compact yet.' : 'Compacting context…');
  }

  /** New Chat opens a fresh editor tab, unless the user opted to reuse this one. */
  async newChat() {
    if (config().get('openNewChatInTab') && this.host.openTab) { await this.host.openTab(); return; }
    await this.newSession();
  }

  async newSession() {
    await this.stopIfRunning();
    if (this.eventsAbort) this.eventsAbort.abort();
    this.cancelPending();
    this.todos = [];
    this.todoSummarySent = '';
    this.sessionId = '';
    this.session = null;
    this.title = '';
    this.mode = this.savedMode('');
    if (!this.isTab) await this.context.workspaceState.update('museCode.mspSessionId', '');
    this.post({ type: 'reset' });
    this.postStatus();
    await this.ensureSession(true);
  }

  async stopIfRunning() {
    if (this.running) await this.stop();
  }

  /** Attach to an existing session id, keeping its saved permission mode. */
  async switchTo(sessionId) {
    const client = await this.host.ensureClient();
    const previous = this.mode;
    this.mode = this.savedMode(sessionId);
    this.title = '';
    try { await this.attachSession(await this.openSession(client, sessionId)); }
    catch (err) { this.mode = previous; throw err; }
  }

  async resume(sessionId) {
    if (sessionId === this.sessionId && this.session) return;
    const owner = this.host.owners.get(sessionId);
    if (owner && owner !== this && owner.sessionId === sessionId && this.host.controllers.has(owner)) {
      await owner.reveal();
      return;
    }
    await this.stopIfRunning();
    await this.switchTo(sessionId);
  }

  async fork() {
    const session = await this.ensureSession();
    const result = await session.fork();
    const childId = result && ((result.session && result.session.sessionId) || result.sessionId);
    if (!childId) { this.notice('Fork requested. Open history to switch to it.'); return; }
    this.host.checkpoints.clone(this.sessionId, childId);
    const mode = this.mode;
    await this.switchTo(childId);
    if (this.mode !== mode) await this.setMode(mode);
    this.notice('Forked into a new chat. The original is in history.');
  }

  /* ---------------- Rewind ---------------- */

  async rewind(itemId) {
    const session = await this.ensureSession();
    if (this.running) { this.notice('Stop the running turn before rewinding.', true); return; }
    const users = this.allItems().filter((i) => i.kind === 'userMessage');
    const item = users.find((i) => i.itemId === itemId);
    if (!item || !item.turnId) { this.notice('That message can no longer be rewound to.', true); return; }

    const changed = this.host.checkpoints.plan(this.sessionId, item.turnId).filter((f) => f.status !== 'unchanged');
    const count = `${changed.length} file${changed.length === 1 ? '' : 's'}`;
    const choices = [
      ...(changed.length ? [{ label: 'Restore code and conversation', description: count, code: true, chat: true }] : []),
      { label: 'Restore conversation only', description: 'files stay as they are', chat: true },
      ...(changed.length ? [{ label: 'Restore code only', description: count, code: true }] : []),
    ];
    const pick = await vscode.window.showQuickPick(choices, {
      title: 'Rewind to before this message',
      placeHolder: changed.length ? 'Shell command changes are not restored' : 'No file checkpoints since this message',
    });
    if (!pick) return;

    let restored = [];
    if (pick.code) {
      restored = await this.restoreFiles(changed);
      if (restored === null) return;
    }
    if (!pick.chat) {
      this.host.checkpoints.forget(this.sessionId, item.turnId, restored);
      this.notice(`Restored ${restored.length} file${restored.length === 1 ? '' : 's'}.`);
      return;
    }
    await this.rewindConversation(item, Boolean(pick.code), restored.length);
  }

  async restoreFiles(plan) {
    const dirty = plan.filter((f) => vscode.workspace.textDocuments.some((d) => d.isDirty && d.uri.fsPath === f.target));
    if (dirty.length) {
      this.notice(`Save or revert unsaved changes first: ${dirty.map((f) => relative(f.target)).join(', ')}`, true);
      return null;
    }
    const conflicts = plan.filter((f) => f.status === 'conflict');
    let overwrite = false;
    if (conflicts.length) {
      const choice = await vscode.window.showWarningMessage(
        `${conflicts.length} file(s) changed after Muse edited them.`,
        { modal: true, detail: conflicts.map((f) => relative(f.target)).join('\n') },
        'Skip Those', 'Overwrite'
      );
      if (!choice) return null;
      overwrite = choice === 'Overwrite';
    }
    const skipped = plan.filter((f) => f.status === 'unavailable');
    if (skipped.length) this.notice(`Too large to restore: ${skipped.map((f) => relative(f.target)).join(', ')}`, true);
    return this.host.checkpoints.apply(plan, overwrite);
  }

  async rewindConversation(item, filesRestored, restoredCount) {
    const client = await this.host.ensureClient();
    const sessionId = this.sessionId;
    let cursor = null;
    let candidate = null;
    let points;
    do {
      points = await client.request('session/rewindPoints', { sessionId, ...(cursor ? { cursor } : {}) });
      candidate = (points.candidates || []).find((c) => c.unitId === item.turnId);
      cursor = points.nextCursor;
    } while (!candidate && cursor);
    if (!candidate || candidate.capability === 'blocked') {
      this.notice('Muse cannot rewind the conversation to that message.', true);
      return;
    }
    const sdk = await this.host.loadSdk();
    const mint = sdk.createUuidV7Mint();
    const commandId = mint();
    const childSessionId = mint();
    await client.command('session/rewind', {
      sessionId,
      childSessionId,
      publicationCommandId: commandId,
      sourceInstanceId: points.sourceInstanceId,
      selection: candidate.selection,
      backgroundTasks: 'keep',
    }, { commandId });
    let phase = '';
    for (let i = 0; i < 60 && phase !== 'ready'; i += 1) {
      await new Promise((r) => setTimeout(r, 500));
      const read = await client.request('session/rewindRead', { sessionId, attemptId: commandId });
      phase = (read.attempt && read.attempt.phase) || '';
      if (read.attempt && read.attempt.error) throw new Error(JSON.stringify(read.attempt.error));
    }
    if (phase !== 'ready') throw new Error('Muse did not finish rewinding.');
    this.host.checkpoints.clone(sessionId, childSessionId, item.turnId, filesRestored);
    const prompt = fmt.stripContext(item.displayText || item.text);
    const mode = this.mode;
    await this.switchTo(childSessionId);
    if (this.mode !== mode) await this.setMode(mode);
    this.post({ type: 'prefill', text: prompt });
    this.notice(filesRestored
      ? `Rewound the chat and restored ${restoredCount} file(s). The earlier chat is in history.`
      : 'Rewound the chat; files are unchanged. The earlier chat is in history.');
  }

  /* ---------------- History, models, usage ---------------- */

  async loadSessions() {
    const client = await this.host.ensureClient();
    const result = await client.listSessions({ workspaceRoot: workspaceRoot(), limit: 100 });
    const titles = this.context.workspaceState.get('museCode.titles') || {};
    const auto = this.context.workspaceState.get('museCode.autoTitles') || {};
    const sessions = (result.sessions || [])
      .filter((s) => s.kind !== 'subagent' && (s.turnCount > 0 || s.sessionId === this.sessionId))
      .map((s) => ({
        sessionId: s.sessionId,
        title: titles[s.sessionId] || fmt.stripContext(s.title || s.name).split('\n')[0] || auto[s.sessionId]
          || fmt.stripContext(s.firstUserPrompt).split('\n')[0] || s.sessionId.slice(0, 8),
        updatedAt: s.lastActivityAt || s.updatedAt,
        turnCount: s.turnCount,
        current: s.sessionId === this.sessionId,
      }))
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    this.post({ type: 'history', sessions });
  }

  async showHistory() {
    this.post({ type: 'showPanel', panel: 'history' });
    await this.loadSessions();
  }

  /** Muse cannot rename sessions on Windows, so names are kept in the workspace. */
  async rename(sessionId, name) {
    const titles = { ...(this.context.workspaceState.get('museCode.titles') || {}) };
    const value = name || await vscode.window.showInputBox({ prompt: 'Chat name', value: titles[sessionId] || '' });
    if (!value) return;
    titles[sessionId] = value.slice(0, 120);
    await this.context.workspaceState.update('museCode.titles', titles);
    if (sessionId === this.sessionId) this.setTitle(titles[sessionId]);
    await this.loadSessions();
  }

  async refreshModels() {
    const client = this.host.client;
    if (!client) return;
    const result = await client.listModels(this.sessionId ? { sessionId: this.sessionId } : {});
    this.models = result.models || [];
    this.post({
      type: 'models',
      models: this.models.map((m) => ({
        modelId: m.modelId,
        displayLabel: m.displayLabel || m.modelId,
        isActive: Boolean(m.isActive),
        isDefault: Boolean(m.isDefault),
        contextLimit: Number(m.contextLimit) > 0 ? Number(m.contextLimit) : null,
        description: m.description || '',
        variants: Array.isArray(m.variants) ? m.variants.filter(Boolean) : [],
        defaultReasoningEffort: m.defaultReasoningEffort || '',
      })),
      effort: config().get('reasoningEffort') || '',
    });
  }

  async setModel(modelId) {
    const session = await this.ensureSession();
    const entry = this.models.find((m) => m.modelId === modelId);
    await session.setModel({
      modelId,
      ...(entry && entry.providerId ? { providerId: entry.providerId } : {}),
      ...(entry && entry.profileId ? { profileId: entry.profileId } : {}),
      ...(entry ? { displayLabel: entry.displayLabel } : {}),
    });
    await config().update('model', modelId, vscode.ConfigurationTarget.Global);
    await this.refreshModels();
  }

  async setEffort(effort) {
    const session = await this.ensureSession();
    await session.setReasoningEffort(effort);
    await config().update('reasoningEffort', effort, vscode.ConfigurationTarget.Global);
  }

  async refreshUsage(forceCli = false) {
    let usage = null;
    if (!forceCli && this.host.client) {
      try { usage = (await this.host.client.readUsage()).usage || null; } catch {}
    }
    if (!usage) usage = await this.host.fetchCliUsage();
    if (usage) this.host.setUsage(usage);
  }

  async refreshSkills() {
    if (!this.session) return;
    this.skills = (await this.session.listSkills()).skills || [];
    this.post({
      type: 'skills',
      skills: this.skills.map((s) => ({
        selector: s.selector, displayName: s.displayName, description: s.description,
        source: s.source, argumentHint: s.argumentHint || '',
      })),
    });
  }

  async refreshTasks() {
    if (!this.session) return;
    this.post({ type: 'tasks', tasks: (await this.session.listTasks()).tasks || [] });
  }

  async queryFiles(query, seq) {
    if (Date.now() - this.files.at > 10000) {
      const uris = await vscode.workspace.findFiles('**/*', FILE_EXCLUDE, 5000);
      this.files = { at: Date.now(), list: uris.map((u) => relative(u)).sort() };
    }
    this.post({ type: 'fileSuggestions', seq, files: fmt.rankFiles(this.files.list, query) });
  }

  /* ---------------- Attachments ---------------- */

  async attach(uris, imagesOnly) {
    for (const uri of uris || []) {
      const ext = path.extname(uri.fsPath).slice(1).toLowerCase();
      if (IMAGE_TYPES.includes(ext)) {
        const bytes = await vscode.workspace.fs.readFile(uri);
        this.addImage(ext === 'jpg' ? 'image/jpeg' : `image/${ext}`, Buffer.from(bytes).toString('base64'), path.basename(uri.fsPath));
      } else if (!imagesOnly) {
        this.post({ type: 'insertText', text: `@${relative(uri)} ` });
      }
    }
  }

  addImage(mediaType, base64Data, name) {
    if (!base64Data || base64Data.length > 14_000_000) { this.notice('Image too large (10 MB limit).', true); return; }
    this.pendingImages.push({ mediaType, base64Data, name });
    this.postImages();
  }

  postImages() {
    this.post({ type: 'images', images: this.pendingImages.map((i) => ({ name: i.name })) });
  }

  async openFile(filePath, line) {
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(resolveInWorkspace(filePath)));
    const position = new vscode.Position(Math.max(0, (Number(line) || 1) - 1), 0);
    await vscode.window.showTextDocument(doc, { preview: true, selection: new vscode.Range(position, position) });
  }

  /* ---------------- Webview messages ---------------- */

  async bannerAction(id, action) {
    if (action === 'dismiss') {
      const dismissed = this.context.globalState.get('museCode.dismissed') || [];
      await this.context.globalState.update('museCode.dismissed', [...new Set([...dismissed, id])]);
      if (id === 'review') await this.context.globalState.update('museCode.reviewConsent', 'no');
      this.host.broadcastEnv();
    } else if (action === 'enableReview') await this.host.enableReview();
    else if (action === 'setupSandbox') this.host.openTerminal('sandbox windows setup');
    else if (action === 'manageTrust') await vscode.commands.executeCommand('workbench.trust.manage');
    else if (action === 'contributorOff') {
      await config().update('contributorMode', 'off', vscode.ConfigurationTarget.Global);
      await this.host.restart();
    }
  }

  async onMessage(msg) {
    switch (msg.type) {
      case 'ready':
        this.webviewReady = true;
        this.postImages();
        this.postEnv();
        this.postStatus();
        if (this.session) {
          this.post({ type: 'reset' });
          this.replay();
          this.refreshModels().catch(() => {});
          this.refreshUsage().catch(() => {});
          this.refreshSkills().catch(() => {});
          this.refreshTasks().catch(() => {});
        } else {
          this.ensureSession().catch((err) => this.connectFailed(err));
        }
        this.flushPrefill();
        break;
      case 'send': await this.send(msg); break;
      case 'stop': await this.stop(); break;
      case 'newSession': await this.newChat(); break;
      case 'openInTab': await this.host.openTab(); break;
      case 'setMode': await this.setMode(msg.mode); break;
      case 'reviewDecision': await this.decide(msg.reviewId, msg.decision, msg.feedback); break;
      case 'showDiff': await this.showDiff(msg.reviewId); break;
      case 'editDiff': await this.openEditDiff(msg.callId); break;
      case 'planDecision': await this.planDecision(msg.choice); break;
      case 'rewind': await this.rewind(msg.itemId); break;
      case 'bannerAction': await this.bannerAction(msg.id, msg.action); break;
      case 'spawnSubagent': await this.dispatchSubagent(msg.role, msg.task); break;
      case 'compact': await this.compact(); break;
      case 'fork': await this.fork(); break;
      case 'resume': await this.resume(msg.sessionId); break;
      case 'rename': await this.rename(msg.sessionId || this.sessionId); break;
      case 'loadSessions': await this.loadSessions(); break;
      case 'setModel': await this.setModel(msg.modelId); break;
      case 'setEffort': await this.setEffort(msg.effort); break;
      case 'refreshUsage': await this.refreshUsage(true); break;
      case 'refreshTasks': await this.refreshTasks(); break;
      case 'refreshSkills': await this.refreshSkills(); break;
      case 'queryFiles': await this.queryFiles(msg.query, msg.seq); break;
      case 'openTerminal': this.host.openTerminal(); break;
      case 'checkSetup': await vscode.commands.executeCommand('museCode.checkSetup'); break;
      case 'installCli': await vscode.commands.executeCommand('museCode.installCli'); break;
      case 'login': this.host.openTerminal('login'); break;
      case 'recheck':
        this.host.lastConnectFailure = 0;
        try { await this.ensureSession(true); this.notice('Connected to Muse Code.'); }
        catch (err) { this.connectFailed(err); }
        break;
      case 'toggleContext':
        await config().update('includeEditorContext', !config().get('includeEditorContext'), vscode.ConfigurationTarget.Global);
        this.host.broadcastStatus();
        break;
      case 'approvalChoice': {
        const pending = this.approvals.get(msg.approvalId);
        if (!pending) break;
        this.approvals.delete(msg.approvalId);
        pending.resolve({ choiceId: msg.choiceId, ...(msg.feedback ? { feedback: msg.feedback } : {}) });
        this.updateBadge();
        break;
      }
      case 'answerQuestion': {
        const session = await this.ensureSession();
        await session.answerUserInput(msg.userInputId, msg.answers);
        break;
      }
      case 'subagentControl': await this.subagentControl(msg.action, msg.subagentId); break;
      case 'taskStop': {
        const client = await this.host.ensureClient();
        await client.command('task/stop', { sessionId: this.sessionId, taskId: msg.taskId });
        await this.refreshTasks();
        break;
      }
      case 'attachFile': await this.attach(await vscode.window.showOpenDialog({ canSelectMany: true })); break;
      case 'attachImage':
        await this.attach(await vscode.window.showOpenDialog({ canSelectMany: true, filters: { Images: IMAGE_TYPES } }), true);
        break;
      case 'pasteImage': this.addImage(msg.mediaType, msg.base64Data, 'pasted image'); break;
      case 'removeImage': this.pendingImages.splice(msg.index, 1); this.postImages(); break;
      case 'openFile': await this.openFile(msg.filePath, msg.line); break;
      case 'viewPatch': case 'viewOutput': {
        const client = await this.host.ensureClient();
        const result = await client.request('item/readOutput', { sessionId: this.sessionId, itemId: msg.itemId, outputRef: msg.refId });
        const doc = await vscode.workspace.openTextDocument({
          content: result.content || '', language: msg.type === 'viewPatch' ? 'diff' : 'plaintext',
        });
        await vscode.window.showTextDocument(doc, { preview: true });
        break;
      }
      case 'openSettings': await vscode.commands.executeCommand('workbench.action.openSettings', '@ext:muse-local.muse-code'); break;
      case 'openExternal': {
        const url = String(msg.url || 'https://muse.meta.com');
        if (/^https:\/\//i.test(url)) await vscode.env.openExternal(vscode.Uri.parse(url));
        break;
      }
      default: break;
    }
  }

  async subagentControl(action, id) {
    const session = await this.ensureSession();
    const simple = {
      stop: () => session.stopSubagent(id),
      interrupt: () => session.interruptSubagent(id),
      resume: () => session.resumeSubagent(id),
      close: () => session.closeSubagent(id),
    };
    if (simple[action]) { await simple[action](); return; }
    if (action === 'readResult') {
      const res = await session.readSubagentResult(id);
      const content = (res && (res.text || res.summary || JSON.stringify(res, null, 2))) || 'No result content returned.';
      const doc = await vscode.workspace.openTextDocument({ content, language: 'markdown' });
      await vscode.window.showTextDocument(doc, { preview: true });
      return;
    }
    const body = await vscode.window.showInputBox({ prompt: action === 'message' ? 'Message to subagent' : 'Follow-up task for subagent' });
    if (!body) return;
    if (action === 'message') await session.sendSubagentMessage(id, body);
    else await session.followupSubagentTask(id, body);
  }
}

module.exports = {
  ChatController, documentProvider, sanitizeItem, editorSelectionRef, executable, REVIEW_SCHEME, PROFILES,
};
