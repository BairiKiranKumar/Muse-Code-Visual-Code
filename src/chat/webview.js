'use strict';
const vscode = require('vscode');
const path = require('path');
const fmt = require('../shared/format');
const { WRITE_TOOLS, targetPath, propose, lineStats, callKey } = require('../review/editsim');
const { hashOf } = require('../security/checkpoints');
const { config, workspaceRoot, folderOf, hasWorkspace } = require('../host/config');
const { renderHtml } = require('../panel/webview');
const { parsePanelMessage, parseExtensionMessage } = require('../shared/protocol-validate');
const identity = require('../shared/identity.json');
const pkg = require('../../package.json');

const IDENTITY_URLS = new Set([
  identity.github,
  identity.linkedin,
  identity.repository,
  identity.issues,
  identity.email ? `mailto:${identity.email}` : '',
].filter(Boolean));
const {
  PROFILES, IMAGE_TYPES, FILE_EXCLUDE, virtualDocs, virtualUri, cap, sanitizeItem, parseArgs, readBytes,
  relative, resolveInWorkspace, ideContext,
} = require('./shared');

function attachWebview(webview, container) {
    this.webview = webview;
    this.container = container;
    this.webviewReady = false;
    webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, 'media')],
    };
    webview.html = renderHtml(this.context, webview, this.isTab);
    webview.onDidReceiveMessage(async (raw) => {
      const msg = parsePanelMessage(raw, (text) => this.host.output.appendLine(text));
      if (!msg) return;
      this.host.active = this;
      try { await this.onMessage(msg); }
      catch (err) { this.notice(err.message, true); }
    });
  
}

function dispose() {
    if (this.running) this.stop().catch(() => {});
    this.cancelPending();
    if (this.eventsAbort) this.eventsAbort.abort();
    this.webview = null;
    this.host.unregister(this);
  
}

function post(message) {
  const out = parseExtensionMessage(message, (text) => this.host.output.appendLine(text));
  if (!out || !this.webview) return;
  this.webview.postMessage(out); 
}

function notice(text, isError) {
    if (text === this.lastNotice.text && Date.now() - this.lastNotice.at < 3000) return;
    this.lastNotice = { text, at: Date.now() };
    this.post({ type: 'notice', text, isError: Boolean(isError) });
  
}

function postStatus(extra) {
    const root = this.chatRoot || workspaceRoot();
    const editor = vscode.window.activeTextEditor;
    const editorRoot = editor && folderOf(editor.document.uri);
    const inWorkspace = editor && editorRoot && (!root || editorRoot === root || editor.document.uri.fsPath.startsWith(root + path.sep));
    const selection = inWorkspace && !editor.selection.isEmpty
      ? editor.selection.end.line - editor.selection.start.line + 1 : 0;
    const conn = this.host.connectionState || 'starting';
    this.post({
      type: 'status',
      running: this.running,
      connecting: conn === 'starting' || conn === 'reconnecting' || Boolean(this.connecting),
      connected: Boolean(this.session),
      connectionState: conn,
      sessionId: this.sessionId,
      title: this.title,
      mode: this.confirmedMode || this.effectiveMode(),
      selectedMode: this.mode,
      modeBusy: Boolean(this.modeBusy),
      autoConfirmed: Boolean(this.context.globalState.get('museCode.autoConfirmed')),
      modeDescriptions: require('../shared/permission-modes').MODE_DESCRIPTIONS,
      activeFile: inWorkspace ? relative(editor.document.uri) : '',
      selectedLines: selection,
      includeContext: Boolean(config().get('includeEditorContext')),
      ...extra,
    });
    if (this.host.onUsage) this.host.onUsage();
  
}

function postEnv() {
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
    this.post({
      type: 'env',
      banners,
      restricted: !vscode.workspace.isTrusted,
      reviewOn: this.host.reviewState === 'on',
      mcpSupported: this.mcpSupported,
      sideChatCapable: this.host.sideChatCapable !== false,
      userShellCapable: this.host.userShellCapable,
    });
  
}

async function reveal(prefill) {
    if (prefill) this.pendingPrefill = prefill;
    this.host.active = this;
    if (this.isTab && this.container) this.container.reveal(undefined, false);
    else await vscode.commands.executeCommand('museCode.chat.focus');
    this.flushPrefill();
    this.post({ type: 'focusComposer' });
    this.postStatus();
    this.ensureSession().catch((err) => this.connectFailed(err));
  
}

function flushPrefill() {
    if (!this.pendingPrefill || !this.webview || !this.webviewReady) return;
    this.post({ type: 'insertText', text: this.pendingPrefill });
    this.pendingPrefill = '';
  
}

function updateBadge() {
    const waiting = this.reviews.size + this.approvals.size + this.shellGates.size;
    if (!this.container) return;
    if (this.isTab) {
      const base = this.title ? this.title.slice(0, 28) : 'Muse Code';
      this.container.title = waiting ? `● ${base}` : base;
    } else {
      // Zero hides the badge; assigning undefined leaves the old number showing.
      this.container.badge = { value: waiting, tooltip: waiting ? `${waiting} waiting for you` : '' };
    }
  
}

function setTitle(title) {
    this.title = title || '';
    this.updateBadge();
    this.postStatus();
  
}

function alertHidden(text) {
    if (this.container && this.container.visible) return;
    vscode.window.showInformationMessage(text, 'Open Chat').then((choice) => { if (choice) this.reveal(); });
  
}

async function bannerAction(id, action) {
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

async function onMessage(msg) {
    switch (msg.type) {
      case 'ready':
        this.webviewReady = true;
        this.postImages();
        this.postEnv();
        this.postStatus();
        this.post({
          type: 'identity',
          extensionVersion: pkg.version,
          cliVersion: this.host.cliVersion || 'unknown',
          ...identity,
        });
        if (this.session) {
          this.post({ type: 'reset' });
          this.replay();
          this.refreshModels().catch(() => {});
          this.refreshUsage().catch(() => {});
          this.refreshSkills().catch(() => {});
          this.refreshTasks().catch(() => {});
        } else if (this.host.isConnectionReady()) {
          this.ensureSession().catch((err) => this.connectFailed(err));
        }
        this.flushPrefill();
        break;
      case 'send': await this.send(msg); break;
      case 'stop': await this.stop(); break;
      case 'newSession': await this.newChat(); break;
      case 'openInTab': await this.host.openTab(); break;
      case 'setMode': await this.setMode(msg.mode); break;
      case 'confirmAuto': await this.confirmAuto(); break;
      case 'modeCardAction': await this.modeCardAction(msg.actionId); break;
      case 'editQueued': this.editQueued(msg.id, msg.text); break;
      case 'removeQueued': this.removeQueued(msg.id); break;
      case 'retrySend': await this.retrySend(msg.id); break;
      case 'shellGateDecision': await this.shellGateDecision(msg.gateId, msg.decision, msg.remember); break;
      case 'transcriptAction':
        if (msg.actionId === 'openHistory') await this.showHistory();
        else if (msg.actionId === 'retryTurn') {
          const users = this.allItems().filter((i) => i.kind === 'userMessage');
          const last = users[users.length - 1];
          if (last && last.text) await this.send({ text: last.text });
        } else if (msg.actionId === 'reviewTurn' && msg.turnId) {
          const users = this.allItems().filter((i) => i.kind === 'userMessage' && i.turnId === msg.turnId);
          const item = users[users.length - 1];
          if (item) await this.reviewTurnChanges(msg.turnId).catch((err) => this.notice(err.message, true));
        } else if (msg.actionId === 'rewindTurn' && msg.turnId) {
          const users = this.allItems().filter((i) => i.kind === 'userMessage' && i.turnId === msg.turnId);
          const item = users[users.length - 1];
          if (item) await this.rewind(item.itemId);
        }
        break;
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
      case 'setShowArchived': await this.setShowArchived(Boolean(msg.show)); break;
      case 'archiveSession': await this.archiveSession(msg.sessionId, Boolean(msg.archived)); break;
      case 'refreshMcp': await this.refreshMcp(); break;
      case 'mcpLogin': await this.mcpLogin(msg.server); break;
      case 'exportChat': await this.exportChatMarkdown(); break;
      case 'copyReply': await this.copyReply(msg.itemId); break;
      case 'askSideQuestion': await this.askSideQuestion(msg.text); break;
      case 'reviewAllChanges': await this.reviewAllChatChanges(); break;
      case 'dismissSideAnswer': break;
      case 'setModel': await this.setModel(msg.modelId); break;
      case 'setEffort': await this.setEffort(msg.effort); break;
      case 'refreshUsage': await this.refreshUsage(true); break;
      case 'refreshTasks': await this.refreshTasks(); break;
      case 'refreshSkills': await this.refreshSkills(); break;
      case 'queryFiles': await this.queryFiles(msg.query, msg.seq); break;
      case 'openTerminal': this.host.openTerminal(); break;
      case 'checkSetup': await vscode.commands.executeCommand('museCode.checkSetup'); break;
      case 'installCli': await vscode.commands.executeCommand('museCode.installCli'); break;
      case 'login':
        this.host.startPanelLogin().catch((err) => this.notice(err.message, true));
        break;
      case 'logout':
        this.host.panelLogout().catch((err) => this.notice(err.message, true));
        break;
      case 'recheck':
        this.host.lastConnectFailure = 0;
        try {
          await this.host.retryConnection();
          if (hasWorkspace()) await this.ensureSession(true);
          this.notice('Connected to Muse Code.');
        } catch (err) { this.connectFailed(err); }
        break;
      case 'trustDecision':
        await this.host.applyTrustDecision(Boolean(msg.trusted));
        break;
      case 'connectionAction':
        if (msg.action === 'retry') await this.host.retryConnection().catch(() => {});
        else if (msg.action === 'showLog' && this.host.showLog) this.host.showLog();
        else if (msg.action === 'refreshUsage') await this.refreshUsage(true);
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
      case 'openSettings': {
        const { extensionId } = require('../shared/identity.json');
        await vscode.commands.executeCommand('workbench.action.openSettings', `@ext:${extensionId}`);
        break;
      }
      case 'openExternal': {
        const url = String(msg.url || '');
        if (IDENTITY_URLS.has(url)) await vscode.env.openExternal(vscode.Uri.parse(url));
        else this.host.output.appendLine('Blocked external URL from panel (not in identity.json).');
        break;
      }
      case 'sendFeedback':
        await vscode.commands.executeCommand('museCode.sendFeedback').catch(() => {
          if (identity.email) return vscode.env.openExternal(vscode.Uri.parse(`mailto:${identity.email}`));
        });
        break;
      default: break;
    }
  
}

async function subagentControl(action, id) {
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

module.exports = {
  attachWebview,
  dispose,
  post,
  notice,
  postStatus,
  postEnv,
  reveal,
  flushPrefill,
  updateBadge,
  setTitle,
  alertHidden,
  bannerAction,
  onMessage,
  subagentControl,
};
