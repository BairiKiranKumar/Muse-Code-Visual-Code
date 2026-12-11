'use strict';
/**
 * Muse Code - MONO (unofficial) v0.5.0
 * Claude-Code / Codex-class VS Code front end for Meta's Muse Code CLI.
 */
const vscode = require('vscode');
const cp = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { extractText, isFinalTextEvent, eventLabel, buildExecArgs } = require('./lib/parser');
const fmt = require('./lib/format');

const VERSION = '0.5.0';
let hostManager;
let sidebarController;
let activeController;
let output;
let statusBar;
let tabCounter = 0;

function config() { return vscode.workspace.getConfiguration('museMono'); }

function workspaceRoot() {
  const editor = vscode.window.activeTextEditor;
  if (editor) {
    const folder = vscode.workspace.getWorkspaceFolder(editor.document.uri);
    if (folder) return folder.uri.fsPath;
  }
  const folders = vscode.workspace.workspaceFolders;
  return folders && folders.length ? folders[0].uri.fsPath : os.homedir();
}

function windowsEngineIn(dir) {
  try {
    const versionFile = path.join(dir, '.muse-version');
    if (fs.existsSync(versionFile)) {
      const version = fs.readFileSync(versionFile, 'utf8').trim();
      const engine = path.join(dir, `muse-bin-${version}.exe`);
      if (version && fs.existsSync(engine)) return engine;
    }
    const engines = fs.readdirSync(dir).filter((name) => /^muse-bin-.*\.exe$/i.test(name)).sort();
    if (engines.length) return path.join(dir, engines[engines.length - 1]);
  } catch {}
  return '';
}

function resolveExecutable() {
  const configured = (config().get('executablePath') || 'muse').trim();
  if (configured.includes('/') || configured.includes('\\')) {
    const expanded = configured.replace(/^~(?=$|[/\\])/, os.homedir());
    if (process.platform === 'win32' && /\.cmd$/i.test(expanded)) {
      return windowsEngineIn(path.dirname(expanded)) || expanded;
    }
    return expanded;
  }
  const home = os.homedir();
  if (process.platform === 'win32') {
    const installDir = path.join(process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'Programs', 'muse');
    const engine = windowsEngineIn(installDir);
    if (engine) return engine;
    for (const dir of (process.env.PATH || '').split(';')) {
      if (!dir) continue;
      const fromDir = windowsEngineIn(dir);
      if (fromDir) return fromDir;
      const exe = path.join(dir, 'muse.exe');
      if (fs.existsSync(exe)) return exe;
    }
    for (const c of [
      path.join(home, '.local', 'bin', 'muse.exe'),
      path.join(installDir, 'muse.cmd'),
      path.join(home, '.local', 'bin', 'muse.cmd'),
    ]) if (fs.existsSync(c)) return c;
    return configured;
  }
  for (const c of [path.join(home, '.local', 'bin', 'muse'), '/opt/homebrew/bin/muse', '/usr/local/bin/muse']) {
    if (fs.existsSync(c)) return c;
  }
  return configured;
}

function editorContextText() {
  if (!config().get('includeEditorContext')) return '';
  const editor = vscode.window.activeTextEditor;
  if (!editor) return '';
  const doc = editor.document;
  const rel = vscode.workspace.asRelativePath(doc.uri, false);
  const max = Number(config().get('maxContextChars') || 20000);
  const parts = [`Active file: ${rel} (language: ${doc.languageId})`];
  const selection = editor.selection;
  if (selection && !selection.isEmpty && max > 0) {
    parts.push(`Selected code (${rel}:${selection.start.line + 1}-${selection.end.line + 1}):\n\`\`\`${doc.languageId}\n${doc.getText(selection).slice(0, max)}\n\`\`\``);
  }
  const diagnostics = vscode.languages.getDiagnostics(doc.uri).slice(0, 20);
  if (diagnostics.length) {
    parts.push(`Diagnostics in active file:\n${diagnostics.map((d) => `- ${rel}:${d.range.start.line + 1} [${vscode.DiagnosticSeverity[d.severity]}] ${d.message}`).join('\n')}`);
  }
  return parts.join('\n\n');
}

function diagnosticsPrompt() {
  const all = [];
  for (const [uri, diagnostics] of vscode.languages.getDiagnostics()) {
    for (const d of diagnostics) {
      if (all.length >= 50) break;
      all.push(`- ${vscode.workspace.asRelativePath(uri, false)}:${d.range.start.line + 1} [${vscode.DiagnosticSeverity[d.severity]}] ${d.message}`);
    }
  }
  return all.length
    ? `Fix these workspace diagnostics. Make the smallest correct changes and verify with the project's checks.\n\n${all.join('\n')}`
    : '';
}

function cleanTier(tier) {
  if (!tier || /^\d+$/.test(String(tier)) || String(tier).length > 24) return '';
  return String(tier);
}

function cap(value, max) {
  return typeof value === 'string' && value.length > max ? value.slice(0, max) + '\n…[truncated]' : value;
}

function sanitizeItem(item) {
  if (!item) return null;
  const out = {};
  for (const key of ['itemId', 'kind', 'status', 'turnId', 'text', 'displayText', 'summary', 'tool', 'args', 'visibleOutput',
    'bashTitle', 'statusLine', 'fallbackText', 'messagePhase', 'objective', 'role', 'subagentId',
    'childSessionId', 'controlStatus', 'failureReason', 'commandText', 'exitCode', 'durationMs',
    'tokensBefore', 'tokensAfter', 'reason', 'label', 'message', 'finalSummary', 'depth', 'agentPath']) {
    if (item[key] !== undefined) out[key] = typeof item[key] === 'string' ? cap(item[key], 20000) : item[key];
  }
  if (item.patchSummary) out.patchSummary = item.patchSummary;
  if (item.patchRef) out.patchRefId = item.patchRef.id;
  if (item.outputRef) out.outputRefId = item.outputRef.id;
  if (item.usage) out.usage = item.usage;
  if (item.result) out.result = { summary: cap(item.result.summary || '', 4000), text: cap(item.result.text || '', 8000) };
  if (Array.isArray(item.children)) {
    out.children = item.children.slice(0, 50).map((c) => ({
      childId: c.childId, status: c.status, label: c.label || c.objective || c.role || '',
    }));
  }
  out.toolSummary = fmt.toolSummary(item);
  out.filePath = fmt.toolFilePath(item);
  return out;
}

function spawnExec(args, cwd) {
  const exe = resolveExecutable();
  if (process.platform === 'win32' && /\.cmd$/i.test(exe)) {
    const quote = (a) => `"${String(a).replace(/"/g, '""')}"`;
    return cp.spawn(process.env.ComSpec || 'cmd.exe',
      ['/d', '/s', '/c', [quote(exe), ...args.map(quote)].join(' ')],
      { cwd, env: process.env, windowsVerbatimArguments: true });
  }
  return cp.spawn(exe, args, { cwd, env: process.env });
}

class MuseHostManager {
  constructor(context) {
    this.context = context;
    this.client = null;
    this.spawning = null;
    this.usage = null;
    this.usageFetch = null;
    this.controllers = new Set();
    this.lastConnectFailure = 0;
  }
  register(controller) { this.controllers.add(controller); }
  unregister(controller) {
    this.controllers.delete(controller);
    if (activeController === controller) activeController = sidebarController;
  }
  broadcast(message) { for (const c of this.controllers) c.post(message); }
  broadcastStatus() { for (const c of this.controllers) c.postStatus(); }

  async loadSdk() {
    const override = process.env.MUSE_MONO_SDK_PATH;
    const entry = override || path.join(this.context.extensionPath, 'vendor', 'muse-sdk', 'dist', 'src', 'index.js');
    return import(pathToFileURL(entry).href);
  }

  async fetchCliUsage() {
    if (this.usageFetch) return this.usageFetch;
    this.usageFetch = new Promise((resolve) => {
      let child;
      let stdout = '';
      let done = false;
      const finish = (val) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(val);
      };
      const timer = setTimeout(() => {
        try { if (child) child.kill(); } catch {}
        finish(null);
      }, 8000);
      try {
        child = spawnExec(['usage', '--json'], workspaceRoot());
      } catch {
        finish(null);
        return;
      }
      child.stdout.on('data', (d) => { stdout += String(d); });
      child.on('error', () => finish(null));
      child.on('close', (code) => {
        if (code !== 0) return finish(null);
        finish(fmt.parseCliUsage(stdout));
      });
    }).finally(() => { this.usageFetch = null; });
    return this.usageFetch;
  }

  async ensureClient(force) {
    if (this.client) return this.client;
    if (!force && Date.now() - this.lastConnectFailure < 15000) {
      throw new Error('Muse Code CLI not found yet. Install it, then press Recheck.');
    }
    if (this.spawning) return this.spawning;
    this.spawning = (async () => {
      const sdk = await this.loadSdk();
      const exe = resolveExecutable();
      const museBin = exe.includes('/') || exe.includes('\\')
        ? (process.platform === 'win32' && /\.cmd$/i.test(exe) ? undefined : exe)
        : undefined;
      const client = await sdk.MuseClient.spawn({
        museBin,
        args: ['serve'],
        cwd: workspaceRoot(),
        clientInfo: { name: 'muse_mono_vscode', version: VERSION },
        onStderr: (chunk) => output.append(chunk),
      });
      client.onNotification((notification) => {
        if (notification.method === 'usage/changed' && notification.params) {
          this.usage = notification.params.usage || notification.params;
          this.broadcast({
            type: 'usage',
            rows: fmt.usageRows(this.usage),
            tier: cleanTier(this.usage && this.usage.tier),
          });
          updateStatusBar();
        }
        if (notification.method === 'skill/changed') {
          for (const c of this.controllers) c.refreshSkills().catch(() => {});
        }
      });
      client.closed.then(() => {
        this.client = null;
        for (const c of this.controllers) {
          c.session = null; c.running = false; c.postStatus({ connected: false });
        }
        updateStatusBar();
      }).catch(() => {});
      this.client = client;
      this.lastConnectFailure = 0;
      return client;
    })();
    try { return await this.spawning; }
    catch (err) { this.lastConnectFailure = Date.now(); throw err; }
    finally { this.spawning = null; }
  }

  async close() {
    if (this.client) {
      try { await this.client.close(); } catch {}
      this.client = null;
    }
  }
}

function updateStatusBar() {
  if (!statusBar) return;
  const rows = fmt.usageRows(hostManager && hostManager.usage);
  const ctrl = activeController || sidebarController;
  const ctx = fmt.contextRow(ctrl && ctrl.contextUsage);
  const bits = [];
  if (rows.length) bits.push(`${Math.round(rows[0].usedPercent)}% limit`);
  if (ctx && ctx.percent != null) bits.push(`${Math.round(ctx.percent)}% ctx`);
  statusBar.text = `$(sparkle) Muse${bits.length ? ' · ' + bits.join(' · ') : ''}`;
  statusBar.tooltip = 'Muse Code - open chat';
  statusBar.show();
}

class ChatController {
  constructor(context, opts) {
    this.context = context;
    this.isTab = Boolean(opts && opts.isTab);
    this.persistSession = !this.isTab;
    this.webview = null;
    this.panel = null;
    this.view = null;
    this.session = null;
    this.sessionId = this.persistSession ? (context.workspaceState.get('museMono.mspSessionId') || '') : '';
    this.eventsAbort = null;
    this.currentTurn = null;
    this.execChild = null;
    this.running = false;
    this.pendingApprovals = new Map();
    this.pendingImages = [];
    this.models = [];
    this.skills = [];
    this.contextUsage = null;
    this.pendingPrefill = (opts && opts.prefill) || '';
    this.connecting = null;
    this.lastNotice = '';
    hostManager.register(this);
  }

  attachWebview(webview, container) {
    this.webview = webview;
    if (this.isTab) this.panel = container;
    else this.view = container;
    webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, 'media')],
    };
    webview.html = this.html(webview);
    webview.onDidReceiveMessage(async (msg) => {
      activeController = this;
      try { await this.onMessage(msg); }
      catch (err) { this.notice(err.message, true); }
    });
  }

  dispose() {
    if (this.eventsAbort) this.eventsAbort.abort();
    if (this.execChild) { try { this.execChild.kill('SIGTERM'); } catch {} }
    this.pendingApprovals.clear();
    hostManager.unregister(this);
  }

  post(message) { if (this.webview) this.webview.postMessage(message); }

  postStatus(extra) {
    const editor = vscode.window.activeTextEditor;
    this.post({
      type: 'status',
      running: this.running,
      connected: Boolean(this.session),
      isTab: this.isTab,
      sessionId: this.sessionId,
      workspace: path.basename(workspaceRoot()),
      activeFile: editor ? vscode.workspace.asRelativePath(editor.document.uri, false) : '',
      hasSelection: Boolean(editor && !editor.selection.isEmpty),
      includeContext: Boolean(config().get('includeEditorContext')),
      ...(extra || {}),
    });
    updateStatusBar();
  }

  async reveal(prefill) {
    if (prefill) this.pendingPrefill = prefill;
    activeController = this;
    if (this.isTab && this.panel) this.panel.reveal(undefined, false);
    else await vscode.commands.executeCommand('museMono.chat.focus');
    if (this.pendingPrefill) { this.post({ type: 'prefill', text: this.pendingPrefill }); this.pendingPrefill = ''; }
    this.postStatus();
    this.ensureSession().catch((err) => this.connectFailed(err));
  }

  approvalHandler = (request) => new Promise((resolve) => {
    this.pendingApprovals.set(request.approvalId, resolve);
    this.post({
      type: 'approval',
      approval: {
        approvalId: request.approvalId,
        toolName: request.toolName,
        subject: fmt.approvalSubjectText(request),
        rawArgs: cap(request.rawArgs || '', 2000),
        judgeEscalated: Boolean(request.judgeEscalated),
        reviewerReason: request.reviewerReason || '',
        protectedWrite: Boolean(request.protectedWrite),
        fromSubagent: Boolean(request.subagentOrigin),
        choices: (request.availableChoices || []).map((c) => ({
          choiceId: c.choiceId, label: c.label, decision: c.decision,
          scope: c.scope, acceptsFeedback: Boolean(c.acceptsFeedback), rulePreview: c.rulePreview || '',
        })),
      },
    });
    vscode.window.showInformationMessage(`Muse needs approval: ${request.toolName}`, 'Open Chat')
      .then((choice) => { if (choice === 'Open Chat') this.reveal(); });
  });

  async ensureSession(force) {
    if (this.session) return this.session;
    if (this.connecting) return this.connecting;
    this.connecting = (async () => {
      const client = await hostManager.ensureClient(force);
      let session = null;
      if (this.sessionId) {
        try {
          session = await client.resumeSession({ sessionId: this.sessionId, onApproval: this.approvalHandler });
        } catch (err) {
          output.appendLine(`Resume failed (${err.message}); starting a new session.`);
          session = null;
        }
      }
      if (!session) {
        const modelId = (config().get('model') || '').trim();
        session = await client.startSession({
          workspaceRoot: workspaceRoot(),
          ...(modelId ? { modelId } : {}),
        });
      }
      this.attachSession(session);
      return session;
    })();
    try { const session = await this.connecting; this.lastNotice = ''; return session; }
    finally { this.connecting = null; }
  }

  attachSession(session) {
    if (this.eventsAbort) this.eventsAbort.abort();
    this.session = session;
    this.sessionId = session.sessionId;
    if (this.persistSession) this.context.workspaceState.update('museMono.mspSessionId', this.sessionId);
    session.onApproval(this.approvalHandler);
    session.onApprovalError((failure) => this.notice(`Approval problem: ${failure.kind}`, true));
    this.post({ type: 'reset' });
    try {
      const items = session.fold.items.list().map(sanitizeItem).filter(Boolean);
      if (items.length) this.post({ type: 'items', items });
      const todos = session.fold.sessionState.get('session/todoListChanged');
      if (todos) this.post({ type: 'todos', items: todos.items || [] });
      const ctx = session.fold.sessionState.get('session/contextUsage');
      if (ctx) { this.contextUsage = ctx; this.post({ type: 'contextUsage', row: fmt.contextRow(ctx) }); }
      const tok = session.fold.sessionState.get('session/tokenUsage');
      if (tok) this.post({ type: 'tokenUsage', cumulative: tok.cumulative });
      for (const m of ['session/modelChanged', 'session/reasoningEffortChanged', 'session/approvalModeChanged']) {
        const st = session.fold.sessionState.get(m);
        if (st) this.post({ type: 'sessionSetting', method: m, params: st });
      }
      for (const prompt of session.fold.pendingUserInputs()) this.postQuestion(prompt);
    } catch (err) { output.appendLine(`Initial render: ${err.message}`); }
    this.startEventLoop(session);
    this.refreshModels().catch(() => {});
    this.refreshUsage().catch(() => {});
    this.refreshSkills().catch(() => {});
    this.refreshTasks().catch(() => {});
    this.postStatus();
  }

  startEventLoop(session) {
    const abort = new AbortController();
    this.eventsAbort = abort;
    (async () => {
      try {
        for await (const event of session.events({ subagents: true, signal: abort.signal })) {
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
    if (event.subagent) {
      if (event.item) {
        this.post({ type: 'subagentStep', subagentId: event.subagent.subagentId, item: sanitizeItem(event.item) });
      } else if (method === 'item/delta') {
        this.post({
          type: 'subagentDelta',
          subagentId: event.subagent.subagentId,
          itemId: params.itemId,
          field: params.field || 'text',
          delta: params.delta || '',
        });
      }
      return;
    }
    switch (method) {
      case 'item/started': case 'item/updated': case 'item/completed':
        if (event.item) {
          this.post({ type: 'item', item: sanitizeItem(event.item) });
          if (this.isTab && this.panel && event.item.kind === 'userMessage' && !this.panel._hasTitle) {
            const raw = String(event.item.displayText || event.item.text || '').trim().split('\n')[0];
            if (raw) { this.panel.title = `Muse: ${raw.slice(0, 28)}${raw.length > 28 ? '…' : ''}`; this.panel._hasTitle = true; }
          }
        }
        break;
      case 'item/delta':
        this.post({ type: 'delta', itemId: params.itemId, field: params.field || 'text', delta: params.delta || '' });
        break;
      case 'turn/started': this.running = true; this.postStatus(); break;
      case 'turn/completed':
        this.running = false; this.currentTurn = null; this.postStatus();
        this.refreshUsage().catch(() => {}); this.refreshTasks().catch(() => {});
        break;
      case 'session/tokenUsage': this.post({ type: 'tokenUsage', cumulative: params.cumulative }); break;
      case 'session/contextUsage':
        this.contextUsage = params;
        this.post({ type: 'contextUsage', row: fmt.contextRow(params) });
        updateStatusBar(); break;
      case 'session/todoListChanged': this.post({ type: 'todos', items: params.items || [] }); break;
      case 'session/modelChanged': case 'session/reasoningEffortChanged': case 'session/approvalModeChanged':
        this.post({ type: 'sessionSetting', method, params });
        if (method === 'session/modelChanged') this.refreshModels().catch(() => {});
        break;
      case 'approval/resolved':
        this.post({ type: 'approvalResolved', approvalId: params.approvalId, decision: params.decision, resolvedBy: params.resolvedBy });
        break;
      case 'userInput/requested': this.postQuestion(params); break;
      case 'userInput/settled': this.post({ type: 'questionSettled', userInputId: params.userInputId }); break;
      default: if (method) this.post({ type: 'event', label: method });
    }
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

  notice(text, isError) {
    if (text === this.lastNotice) return;
    this.lastNotice = text;
    this.post({ type: 'notice', text, isError: Boolean(isError) });
  }

  setupCard(reason) { this.post({ type: 'setupCard', reason }); }

  connectFailed(err) {
    const message = String(err && err.message ? err.message : err);
    output.appendLine(`Connect failed: ${message}`);
    if (/no muse host found|not found|ENOENT/i.test(message)) this.setupCard('not-found');
    else if (/login|auth|unauthori|sign in/i.test(message)) this.setupCard('sign-in');
    else this.notice(`Could not connect to Muse Code: ${message}`, true);
  }

  async refreshModels() {
    if (!hostManager.client) return;
    const result = await hostManager.client.listModels(this.sessionId ? { sessionId: this.sessionId } : {});
    this.models = result.models || [];
    this.post({
      type: 'models',
      models: this.models.map((m) => ({
        modelId: m.modelId,
        displayLabel: m.displayLabel || m.modelId,
        providerId: m.providerId || '',
        profileId: m.profileId || '',
        isActive: Boolean(m.isActive),
        isDefault: Boolean(m.isDefault),
        contextLimit: Number(m.contextLimit) > 0 ? Number(m.contextLimit) : null,
        description: m.description || '',
        variants: Array.isArray(m.variants) ? m.variants.filter(Boolean) : [],
        defaultReasoningEffort: m.defaultReasoningEffort || '',
      })),
    });
  }

  async refreshUsage(forceCli = false) {
    let usage = null;
    if (!forceCli && hostManager.client) {
      try {
        const result = await hostManager.client.readUsage();
        if (result && result.usage) usage = result.usage;
      } catch {}
    }
    if (!usage) {
      usage = await hostManager.fetchCliUsage();
    }
    if (!usage && forceCli && hostManager.client) {
      try {
        const result = await hostManager.client.readUsage();
        if (result && result.usage) usage = result.usage;
      } catch {}
    }
    if (!usage && hostManager.usage) usage = hostManager.usage;
    if (usage) {
      hostManager.usage = usage;
      hostManager.broadcast({ type: 'usage', rows: fmt.usageRows(usage), tier: cleanTier(usage.tier) });
      updateStatusBar();
    } else {
      this.post({ type: 'usage', rows: [], tier: '' });
    }
  }

  async refreshSkills() {
    if (!this.session) return;
    const result = await this.session.listSkills();
    this.skills = result.skills || [];
    this.post({
      type: 'skills',
      skills: this.skills.map((s) => ({
        selector: s.selector, displayName: s.displayName, description: s.description,
        source: s.source, argumentHint: s.argumentHint || '', aliases: s.aliases || [],
      })),
    });
  }

  async refreshTasks() {
    if (!this.session) return;
    const result = await this.session.listTasks();
    this.post({ type: 'tasks', tasks: result.tasks || [] });
  }

  async newSessionInPlace() {
    const client = await hostManager.ensureClient();
    const modelId = (config().get('model') || '').trim();
    const session = await client.startSession({ workspaceRoot: workspaceRoot(), ...(modelId ? { modelId } : {}) });
    if (this.isTab && this.panel) { this.panel.title = 'Muse Code'; this.panel._hasTitle = false; }
    this.contextUsage = null;
    this.attachSession(session);
  }

  async dispatchSubagent(role, taskText) {
    const cleanRole = String(role || 'worker').trim();
    const cleanTask = String(taskText || '').trim();
    if (!cleanTask) {
      this.notice('Provide a task for the subagent, e.g. /agent explore map the auth flow', true);
      return;
    }
    const roleHints = {
      explore: 'read-only codebase exploration and research (do not edit files)',
      implement: 'scoped implementation and code edits',
      review: 'code review, bug hunting, and diff verification (do not edit files)',
      test: 'running tests, diagnosing failures, and verifying fixes',
    };
    const hint = roleHints[cleanRole.toLowerCase()] || cleanRole;
    const delegatedPrompt = `Launch a subagent (role: ${cleanRole}, ${hint}) to handle the following task and report its concise result back:\n\n${cleanTask}`;
    await this.send({ text: delegatedPrompt, displayText: `/agent ${cleanRole} ${cleanTask}` });
  }

  async send(msg) {
    const prompt = String(msg.text || '').trim();
    if (!prompt && !this.pendingImages.length) return;
    const slash = fmt.parseSlash(prompt);
    if (slash) { await this.handleSlash(slash); return; }

    let session;
    try { session = await this.ensureSession(); }
    catch {
      this.notice('MSP unavailable: running headless via muse exec for this prompt. Install or sign in to the CLI for approvals, subagents, and meters.', true);
      await this.sendViaExec(prompt, msg);
      return;
    }

    const skillMatch = /^\/([\w:-]+)\s*([\s\S]*)$/.exec(prompt);
    const skill = skillMatch && this.skills.find((s) => s.selector === skillMatch[1] || (s.aliases || []).includes(skillMatch[1]));
    const contextText = editorContextText();
    const parts = [];
    if (skill) {
      parts.push({ type: 'skill', selector: skill.selector, arguments: skillMatch[2].trim() || undefined });
      if (contextText) parts.push({ type: 'text', text: contextText });
    } else {
      parts.push({ type: 'text', text: contextText ? `${contextText}\n\n---\n\n${prompt}` : prompt });
    }
    for (const image of this.pendingImages) {
      parts.push({ type: 'image', mediaType: image.mediaType, base64Data: image.base64Data });
    }
    this.pendingImages = [];
    this.post({ type: 'images', images: [] });

    try {
      if (this.running && this.currentTurn && msg.mode !== 'queue') {
        await this.currentTurn.steer({ input: parts });
        this.notice('Steered the running turn.');
        return;
      }
      const turn = await session.sendUserTurn({
        input: parts,
        displayText: msg.displayText || prompt,
        ...(msg.effort ? { reasoningEffort: msg.effort } : {}),
        ...(this.running ? { ifBusy: 'queue' } : {}),
      });
      this.currentTurn = turn;
      this.running = true;
      this.postStatus();
      turn.completed.then(() => { if (this.currentTurn === turn) this.currentTurn = null; }).catch(() => {});
    } catch (err) {
      this.notice(`Send failed: ${err.message}`, true);
    }
  }

  async handleSlash({ name, args }) {
    try {
      switch (name) {
        case 'compact': await this.compact(); break;
        case 'clear': case 'new': await this.newSessionInPlace(); break;
        case 'model': if (args) await this.setModel(args); else this.post({ type: 'focusModel' }); break;
        case 'effort': if (args) await this.setEffort(args); else this.post({ type: 'focusEffort' }); break;
        case 'approval': if (args) await this.setApprovalMode(args); else this.post({ type: 'focusApproval' }); break;
        case 'history': await this.showHistory(); break;
        case 'fork': await this.fork(); break;
        case 'rename': await this.rename(args); break;
        case 'usage': await this.refreshUsage(true); this.post({ type: 'showPanel', panel: 'usage' }); break;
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
        case 'help':
          this.notice('Commands: /agent <role> <task> · /subagents · /model · /effort · /approval · /compact · /clear · /history · /fork · /rename · /usage · /skills · /tasks · /recap');
          break;
      }
    } catch (err) { this.notice(`/${name} failed: ${err.message}`, true); }
  }

  async compact() {
    const session = await this.ensureSession();
    const result = await session.compact();
    this.notice(result && result.outcome === 'noop' ? 'Nothing to compact yet.' : 'Compacting context…');
  }

  async fork() {
    const session = await this.ensureSession();
    const result = await session.fork();
    const newId = result && (result.sessionId || (result.session && result.session.sessionId));
    if (newId) {
      const client = await hostManager.ensureClient();
      const forked = await client.resumeSession({ sessionId: newId, onApproval: this.approvalHandler });
      this.attachSession(forked);
      this.notice('Forked into a new session.');
    } else this.notice('Fork admitted; open /history to switch to it.');
  }

  async rename(name) {
    const session = await this.ensureSession();
    const value = name || await vscode.window.showInputBox({ prompt: 'Session name' });
    if (!value) return;
    await session.rename(value);
    if (this.isTab && this.panel) this.panel.title = `Muse: ${value}`;
    this.notice(`Renamed to “${value}”.`);
  }

  async loadSessions() {
    const client = await hostManager.ensureClient();
    const result = await client.listSessions({});
    const sessions = (result.sessions || []).slice(0, 50).map((s) => ({
      sessionId: s.sessionId,
      title: s.title || s.name || s.firstUserPrompt || s.sessionId.slice(0, 8),
      updatedAt: s.updatedAt, status: s.status, modelId: s.modelId,
      turnCount: s.turnCount, current: s.sessionId === this.sessionId,
    }));
    this.post({ type: 'history', sessions });
  }

  async showHistory() { await this.loadSessions(); this.post({ type: 'showPanel', panel: 'history' }); }

  async resume(sessionId) {
    const client = await hostManager.ensureClient();
    const session = await client.resumeSession({ sessionId, onApproval: this.approvalHandler });
    this.attachSession(session);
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

  async setApprovalMode(mode) {
    if (mode === 'allowAll') {
      const choice = await vscode.window.showWarningMessage(
        'Auto mode: Muse runs tools without asking for approval in this session. Continue?',
        { modal: true }, 'Allow All'
      );
      if (choice !== 'Allow All') { this.post({ type: 'approvalModeReset' }); return; }
    }
    const session = await this.ensureSession();
    await session.setApprovalMode(mode);
  }

  async stop() {
    if (this.currentTurn) { try { await this.currentTurn.interrupt(); } catch {} }
    else if (this.execChild) this.execChild.kill('SIGTERM');
  }

  async sendViaExec(prompt, msg) {
    const contextText = editorContextText();
    const fullPrompt = contextText ? `${contextText}\n\n---\n\n${prompt}` : prompt;
    const cwd = workspaceRoot();
    const itemId = `exec-${Date.now()}`;
    this.post({ type: 'item', item: { itemId: `${itemId}-u`, kind: 'userMessage', status: 'completed', text: prompt } });
    this.post({ type: 'item', item: { itemId, kind: 'agentMessage', status: 'inProgress', text: '' } });
    this.running = true; this.postStatus();
    const args = buildExecArgs({
      workspace: cwd, sessionId: '',
      model: (config().get('model') || '').trim(),
      reasoningEffort: msg.effort || config().get('reasoningEffort') || '',
      approval: 'default', prompt: fullPrompt,
    });
    await new Promise((resolve) => {
      let child;
      try { child = spawnExec(args, cwd); }
      catch (err) { this.notice(friendlyError(err.message), true); resolve(); return; }
      this.execChild = child;
      let buffer = ''; let stderr = ''; let streamed = '';
      const handleLine = (line) => {
        const trimmed = line.trim();
        if (!trimmed) return;
        let event;
        try { event = JSON.parse(trimmed); } catch {
          streamed += (streamed ? '\n' : '') + trimmed;
          this.post({ type: 'delta', itemId, field: 'text', delta: (streamed === trimmed ? '' : '\n') + trimmed });
          return;
        }
        this.post({ type: 'event', label: eventLabel(event) });
        const text = extractText(event);
        if (!text) return;
        if (isFinalTextEvent(event)) {
          this.post({ type: 'item', item: { itemId, kind: 'agentMessage', status: 'completed', text } });
          streamed = text;
        } else if (!streamed.endsWith(text)) {
          streamed += text;
          this.post({ type: 'delta', itemId, field: 'text', delta: text });
        }
      };
      child.stdout.on('data', (d) => {
        buffer += d.toString();
        let idx;
        while ((idx = buffer.indexOf('\n')) >= 0) { handleLine(buffer.slice(0, idx)); buffer = buffer.slice(idx + 1); }
      });
      child.stderr.on('data', (d) => { stderr += d.toString(); output.append(d.toString()); });
      child.on('error', (err) => { this.notice(friendlyError(err.message), true); resolve(); });
      child.on('close', (code) => {
        if (buffer.trim()) handleLine(buffer);
        this.execChild = null; this.running = false; this.postStatus();
        if (code !== 0) this.notice(friendlyError(stderr), true);
        else this.post({ type: 'item', item: { itemId, kind: 'agentMessage', status: 'completed', text: streamed } });
        resolve();
      });
    });
  }

  async onMessage(msg) {
    switch (msg.type) {
      case 'ready':
        if (this.pendingPrefill) { this.post({ type: 'prefill', text: this.pendingPrefill }); this.pendingPrefill = ''; }
        this.postStatus();
        if (this.session) {
          const items = this.session.fold.items.list().map(sanitizeItem).filter(Boolean);
          if (items.length) this.post({ type: 'items', items });
          this.refreshModels().catch(() => {});
          this.refreshUsage().catch(() => {});
          this.refreshSkills().catch(() => {});
          this.refreshTasks().catch(() => {});
        } else {
          this.ensureSession().catch((err) => this.connectFailed(err));
        }
        break;
      case 'send': await this.send(msg); break;
      case 'stop': await this.stop(); break;
      case 'newSession':
        if (config().get('openNewChatInTab') && !msg.inPlace) await openChatInTab();
        else await this.newSessionInPlace();
        break;
      case 'openInTab': await openChatInTab(); break;
      case 'spawnSubagent': await this.dispatchSubagent(msg.role, msg.task); break;
      case 'compact': await this.compact(); break;
      case 'fork': await this.fork(); break;
      case 'history': await this.showHistory(); break;
      case 'resume': await this.resume(msg.sessionId); break;
      case 'rename': await this.rename(msg.name || ''); break;
      case 'setModel': await this.setModel(msg.modelId); break;
      case 'setEffort': await this.setEffort(msg.effort); break;
      case 'setApprovalMode': await this.setApprovalMode(msg.mode); break;
      case 'refreshUsage': await this.refreshUsage(true); break;
      case 'refreshTasks': await this.refreshTasks(); break;
      case 'refreshSkills': await this.refreshSkills(); break;
      case 'openTerminal': openTerminal(); break;
      case 'checkSetup': await checkSetup(true); break;
      case 'installCli': await installCli(); break;
      case 'login': openTerminal('login'); break;
      case 'recheck':
        hostManager.lastConnectFailure = 0; this.lastNotice = '';
        try { await this.ensureSession(true); this.notice('Connected to Muse Code.'); }
        catch (err) { this.connectFailed(err); }
        break;
      case 'toggleContext': {
        const next = !config().get('includeEditorContext');
        await config().update('includeEditorContext', next, vscode.ConfigurationTarget.Global);
        hostManager.broadcastStatus();
        break;
      }
      case 'approvalChoice': {
        const resolve = this.pendingApprovals.get(msg.approvalId);
        if (resolve) {
          this.pendingApprovals.delete(msg.approvalId);
          resolve({ choiceId: msg.choiceId, ...(msg.feedback ? { feedback: msg.feedback } : {}) });
        }
        break;
      }
      case 'answerQuestion': {
        const session = await this.ensureSession();
        await session.answerUserInput(msg.userInputId, msg.answers);
        break;
      }
      case 'subagentControl': {
        const session = await this.ensureSession();
        const id = msg.subagentId;
        if (msg.action === 'stop') await session.stopSubagent(id);
        else if (msg.action === 'interrupt') await session.interruptSubagent(id);
        else if (msg.action === 'resume') await session.resumeSubagent(id);
        else if (msg.action === 'reopen') await session.reopenSubagent(id);
        else if (msg.action === 'close') await session.closeSubagent(id);
        else if (msg.action === 'readResult') {
          const res = await session.readSubagentResult(id);
          const content = (res && (res.text || res.summary || JSON.stringify(res, null, 2))) || 'No result content returned.';
          const doc = await vscode.workspace.openTextDocument({ content, language: 'markdown' });
          await vscode.window.showTextDocument(doc, { preview: true });
        } else if (msg.action === 'message' || msg.action === 'followup') {
          const body = await vscode.window.showInputBox({
            prompt: msg.action === 'message' ? 'Message to subagent' : 'Follow-up task for subagent',
          });
          if (body) {
            if (msg.action === 'message') await session.sendSubagentMessage(id, body);
            else await session.followupSubagentTask(id, body);
          }
        }
        break;
      }
      case 'taskStop': {
        const client = await hostManager.ensureClient();
        await client.command('task/stop', { sessionId: this.sessionId, taskId: msg.taskId });
        await this.refreshTasks();
        break;
      }
      case 'mentionFile': {
        const files = await vscode.workspace.findFiles('**/*', '**/node_modules/**', 200);
        const picks = files.map((uri) => vscode.workspace.asRelativePath(uri, false)).sort();
        const picked = await vscode.window.showQuickPick(picks, { placeHolder: 'Mention a file (@path)' });
        if (picked) this.post({ type: 'insertText', text: `@${picked} ` });
        break;
      }
      case 'attachImage': {
        const uris = await vscode.window.showOpenDialog({
          canSelectMany: true,
          filters: { Images: ['png', 'jpg', 'jpeg', 'gif', 'webp'] },
        });
        for (const uri of uris || []) {
          const bytes = await vscode.workspace.fs.readFile(uri);
          const ext = path.extname(uri.fsPath).slice(1).toLowerCase();
          const mediaType = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
          this.addImage(mediaType, Buffer.from(bytes).toString('base64'), path.basename(uri.fsPath));
        }
        break;
      }
      case 'pasteImage': this.addImage(msg.mediaType, msg.base64Data, 'pasted image'); break;
      case 'removeImage': this.pendingImages.splice(msg.index, 1); this.postImages(); break;
      case 'openFile': {
        const target = path.isAbsolute(msg.filePath) ? msg.filePath : path.join(workspaceRoot(), msg.filePath);
        const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(target));
        await vscode.window.showTextDocument(doc, { preview: true });
        break;
      }
      case 'viewPatch': case 'viewOutput': {
        const client = await hostManager.ensureClient();
        const result = await client.request('item/readOutput', {
          sessionId: this.sessionId, itemId: msg.itemId, outputRef: msg.refId,
        });
        const doc = await vscode.workspace.openTextDocument({
          content: result.content || '', language: msg.type === 'viewPatch' ? 'diff' : 'plaintext',
        });
        await vscode.window.showTextDocument(doc, { preview: true });
        break;
      }
      case 'insertSkill': this.post({ type: 'insertText', text: `/${msg.selector} ` }); break;
      case 'loadSessions': await this.loadSessions(); break;
      case 'openSettings': await vscode.commands.executeCommand('workbench.action.openSettings', 'museMono'); break;
      case 'openExternal': await vscode.env.openExternal(vscode.Uri.parse('https://muse.meta.com')); break;
      case 'attachFile': {
        const uris = await vscode.window.showOpenDialog({ canSelectMany: true });
        for (const uri of uris || []) {
          const ext = path.extname(uri.fsPath).slice(1).toLowerCase();
          if (['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext)) {
            const bytes = await vscode.workspace.fs.readFile(uri);
            const mediaType = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
            this.addImage(mediaType, Buffer.from(bytes).toString('base64'), path.basename(uri.fsPath));
          } else {
            const rel = vscode.workspace.asRelativePath(uri, false);
            this.post({ type: 'insertText', text: `@${rel} ` });
          }
        }
        break;
      }
    }
  }

  addImage(mediaType, base64Data, name) {
    if (!base64Data || base64Data.length > 14_000_000) { this.notice('Image too large (max ~10MB).', true); return; }
    this.pendingImages.push({ mediaType, base64Data, name });
    this.postImages();
  }

  postImages() {
    this.post({ type: 'images', images: this.pendingImages.map((i) => ({ name: i.name, mediaType: i.mediaType })) });
  }

  html(webview) {
    const nonce = crypto.randomBytes(16).toString('base64');
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'media', 'main.js'));
    const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'media', 'style.css'));
    return `<!DOCTYPE html>
<html lang="en"><head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}'; img-src data:;">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link href="${styleUri}" rel="stylesheet"><title>Muse Code</title>
</head><body>
<header class="topbar">
  <div class="brand">
    <span class="mark">M</span>
    <span class="brand-text">Muse Code</span>
    <button class="subagent-pill hidden" id="subagentPill" title="View active subagents"></button>
  </div>
  <nav aria-label="Workspace actions">
    <button class="icon-btn" id="newSessionBtn" aria-label="New chat" title="New chat"><span data-icon="add_comment"></span></button>
    ${this.isTab ? '' : '<button class="icon-btn" id="openTabBtn" aria-label="New chat in editor tab" title="Open new chat in editor tab"><span data-icon="open_in_new"></span></button>'}
    <button class="icon-btn" id="sessionsBtn" aria-label="Sessions and usage" title="Sessions &amp; usage"><span data-icon="history"></span></button>
    <button class="icon-btn" id="terminalBtn" aria-label="Open terminal" title="Full Muse TUI in terminal"><span data-icon="terminal"></span></button>
    <button class="icon-btn" id="settingsBtn" aria-label="Extension settings" title="Extension settings"><span data-icon="tune"></span></button>
  </nav>
</header>

<main id="messages" aria-live="polite">
  <div id="transcript"></div>
</main>
<section id="viewSessions" class="view hidden" aria-label="Sessions and usage"></section>
<section id="viewAccount" class="view hidden" aria-label="Usage details"></section>
<section id="panelView" class="view hidden" aria-label="Panel"></section>
<div id="todos" class="hidden"></div>

<footer class="composer-wrap" id="composerWrap">
  <div id="modelPanel" class="hidden" aria-label="Model selection"></div>
  <div id="popoverCommands" class="popover hidden" role="dialog" aria-label="Command menu"></div>
  <div id="popoverAdd" class="popover narrow hidden" role="menu" aria-label="Add context"></div>
  <div id="popoverMode" class="popover mode-pop hidden" role="menu" aria-label="Execution mode"></div>

  <div class="context-row">
    <button id="contextToggle" class="context-toggle" title="Attach active file, selection and diagnostics">
      <span class="switch" role="switch" aria-checked="true" aria-label="Attach editor context"><span class="knob"></span></span>
      <span><span class="ctx-text">Context</span></span>
    </button>
    <span id="activeFile">No active file</span>
    <span id="ctxPill" class="ctx-inline hidden"></span>
    <span id="statusText"></span>
  </div>
  <div id="imageChips"></div>

  <div class="composer-card">
    <div class="composer-top">
      <label for="composer" class="sr-only">Ask Muse</label>
      <textarea id="composer" rows="2" placeholder="Ask Muse... (/ for commands, @ to mention)"></textarea>
    </div>
    <div class="composer-toolbar">
      <div class="toolbar-left">
        <button class="icon-btn" id="addBtn" aria-label="Add context" title="Add context"><span data-icon="add"></span></button>
        <button class="icon-btn slash-btn" id="commandsBtn" aria-label="Show command menu" title="Commands">/</button>
        <button class="model-pill" id="modelPill" aria-haspopup="dialog" title="Select model and effort">
          <span class="model-name" id="pillModelName">Model</span>
          <span class="effort-name hidden" id="pillEffortName"></span>
        </button>
      </div>
      <div class="toolbar-right">
        <button class="mode-btn" id="modeBtn" aria-haspopup="menu" title="Execution mode (Shift+Tab)">
          <span id="modeIcon"></span><span id="modeLabel" class="mode-label">Manual</span>
        </button>
        <button class="send-btn stop-btn hidden" id="stopBtn" aria-label="Stop current run" title="Stop"><span data-icon="stop"></span></button>
        <button class="send-btn" id="sendBtn" aria-label="Send prompt" title="Send prompt"><span data-icon="arrow_upward"></span></button>
      </div>
    </div>
  </div>
</footer>
<script nonce="${nonce}" src="${scriptUri}"></script>
</body></html>`;
  }
}

class SidebarViewProvider {
  constructor(controller) { this.controller = controller; }
  resolveWebviewView(view) {
    this.controller.attachWebview(view.webview, view);
    view.onDidChangeVisibility(() => {
      if (view.visible) { activeController = this.controller; this.controller.postStatus(); }
    });
    this.controller.ensureSession().catch((err) => { this.controller.connectFailed(err); this.controller.postStatus(); });
  }
}

async function openChatInTab(prefill) {
  tabCounter += 1;
  const panel = vscode.window.createWebviewPanel(
    'museMono.chatTab',
    tabCounter === 1 ? 'Muse Code' : `Muse Code #${tabCounter}`,
    { viewColumn: vscode.ViewColumn.Beside, preserveFocus: false },
    {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [vscode.Uri.joinPath(hostManager.context.extensionUri, 'media')],
    }
  );
  panel.iconPath = vscode.Uri.joinPath(hostManager.context.extensionUri, 'media', 'activity.svg');
  const controller = new ChatController(hostManager.context, { isTab: true, prefill });
  controller.attachWebview(panel.webview, panel);
  activeController = controller;
  panel.onDidChangeViewState((e) => {
    if (e.webviewPanel.active) { activeController = controller; controller.postStatus(); }
  });
  panel.onDidDispose(() => controller.dispose());
  controller.ensureSession().catch((err) => { controller.connectFailed(err); controller.postStatus(); });
  return controller;
}

function friendlyError(stderr) {
  const text = String(stderr || '').trim();
  if (/ENOENT|not found|no such file/i.test(text)) {
    return 'Could not find the `muse` CLI. Run "Muse Code: Install Muse Code CLI", or set museMono.executablePath.';
  }
  if (/login|auth|unauthori|sign in/i.test(text)) {
    return 'Muse Code needs sign-in. Run "Muse Code: Sign In (muse login)", then try again.\n\n' + text.slice(-600);
  }
  return text ? text.slice(-1200) : 'Muse exited with an error and no message.';
}

function openTerminal(command) {
  const terminal = vscode.window.terminals.find((t) => t.name === 'Muse Code')
    || vscode.window.createTerminal({ name: 'Muse Code', cwd: workspaceRoot() });
  terminal.show();
  const exe = resolveExecutable();
  const quoted = /\s/.test(exe) ? `"${exe}"` : exe;
  terminal.sendText(command ? `${quoted} ${command}` : quoted);
  return terminal;
}

function runCapture(args, cwd) {
  return new Promise((resolve) => {
    let stdout = ''; let stderr = ''; let child;
    try { child = spawnExec(args, cwd); }
    catch (err) { resolve({ code: -1, stdout, stderr: err.message }); return; }
    child.stdout.on('data', (d) => (stdout += d.toString()));
    child.stderr.on('data', (d) => (stderr += d.toString()));
    child.on('error', (err) => resolve({ code: -1, stdout, stderr: err.message }));
    child.on('close', (code) => resolve({ code: code == null ? -1 : code, stdout, stderr }));
  });
}

async function checkSetup(interactive) {
  const version = await runCapture(['--version'], workspaceRoot());
  output.show(true);
  output.appendLine('--- Muse Code setup check ---');
  output.appendLine(`Executable: ${resolveExecutable()}`);
  output.appendLine(`Workspace:  ${workspaceRoot()}`);
  if (version.code === 0) {
    output.appendLine(`Version:    ${(version.stdout || version.stderr).trim()}`);
    if (interactive) vscode.window.showInformationMessage(`Muse Code CLI found: ${(version.stdout || version.stderr).trim().split('\n')[0]}`);
    const ctrl = activeController || sidebarController;
    ctrl.ensureSession(true).catch((err) => ctrl.notice(`MSP connect failed: ${err.message}`, true));
    return true;
  }
  output.appendLine(`Problem:    ${friendlyError(version.stderr)}`);
  if (interactive) {
    const choice = await vscode.window.showErrorMessage('Muse Code CLI not found or not runnable.', 'Install CLI', 'Sign In', 'Open Docs');
    if (choice === 'Install CLI') await installCli();
    if (choice === 'Sign In') openTerminal('login');
    if (choice === 'Open Docs') vscode.env.openExternal(vscode.Uri.parse('https://dev.meta.ai/products/muse-code'));
  }
  return false;
}

async function installCli() {
  const command = process.platform === 'win32'
    ? 'irm https://dev.meta.ai/install.ps1 | iex'
    : 'curl -fsSL https://dev.meta.ai/install.sh | bash';
  const choice = await vscode.window.showInformationMessage(`Install Muse Code with Meta's installer?\n\n${command}`, { modal: true }, 'Run Installer');
  if (choice !== 'Run Installer') return;
  const terminal = vscode.window.createTerminal({ name: 'Install Muse Code' });
  terminal.show();
  terminal.sendText(command);
}

function activate(context) {
  output = vscode.window.createOutputChannel('Muse Code - MONO');
  hostManager = new MuseHostManager(context);
  sidebarController = new ChatController(context, { isTab: false });
  activeController = sidebarController;
  const sidebarProvider = new SidebarViewProvider(sidebarController);

  statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 90);
  statusBar.command = 'museMono.openChat';
  updateStatusBar();

  const target = () => activeController || sidebarController;

  context.subscriptions.push(
    output, statusBar,
    vscode.window.registerWebviewViewProvider('museMono.chat', sidebarProvider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand('museMono.openChat', () => target().reveal()),
    vscode.commands.registerCommand('museMono.openInTab', () => openChatInTab()),
    vscode.commands.registerCommand('museMono.openTerminal', () => openTerminal()),
    vscode.commands.registerCommand('museMono.newSession', async () => {
      if (config().get('openNewChatInTab')) await openChatInTab();
      else { await target().reveal(); await target().newSessionInPlace(); }
    }),
    vscode.commands.registerCommand('museMono.compact', async () => { await target().reveal(); await target().compact(); }),
    vscode.commands.registerCommand('museMono.history', async () => { await target().reveal(); await target().showHistory(); }),
    vscode.commands.registerCommand('museMono.stop', () => target().stop()),
    vscode.commands.registerCommand('museMono.addSelection', () => target().reveal('About the selected code: ')),
    vscode.commands.registerCommand('museMono.explainSelection', () => target().reveal('Explain the selected code: what it does, why, and any subtle behavior.')),
    vscode.commands.registerCommand('museMono.fixSelection', () => target().reveal('Fix the selected code. Make the smallest correct change, then run the relevant checks.')),
    vscode.commands.registerCommand('museMono.refactorSelection', () => target().reveal('Refactor the selected code for clarity without changing behavior. Run the relevant checks afterwards.')),
    vscode.commands.registerCommand('museMono.fixDiagnostics', async () => {
      const prompt = diagnosticsPrompt();
      if (!prompt) { vscode.window.showInformationMessage('No workspace diagnostics to fix.'); return; }
      await target().reveal(prompt);
    }),
    vscode.commands.registerCommand('museMono.checkSetup', () => checkSetup(true)),
    vscode.commands.registerCommand('museMono.login', () => openTerminal('login')),
    vscode.commands.registerCommand('museMono.installCli', () => installCli()),
    vscode.window.onDidChangeActiveTextEditor(() => hostManager.broadcastStatus()),
    vscode.window.onDidChangeTextEditorSelection(() => hostManager.broadcastStatus())
  );
}

async function deactivate() {
  if (hostManager) await hostManager.close();
}

module.exports = { activate, deactivate };
