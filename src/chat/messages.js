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

async function send(msg) {
    const prompt = String(msg.text || '').trim();
    if (!prompt && !this.pendingImages.length) return;
    const slash = fmt.parseSlash(prompt);
    if (slash) { await this.handleSlash(slash); return; }

    if (!this.host.isConnectionReady()) {
      this.sendQueue.push({ ...msg, text: prompt });
      this.postMessageQueue();
      return;
    }

    let session;
    try { session = await this.ensureSession(); }
    catch (err) {
      this.connectFailed(err);
      this.post({ type: 'prefill', text: prompt });
      return;
    }

    const skillMatch = /^\/([\w:-]+)\s*([\s\S]*)$/.exec(prompt);
    const skill = skillMatch && this.skills.find((s) => s.selector === skillMatch[1] || (s.aliases || []).includes(skillMatch[1]));
    const context = ideContext(prompt, this.chatRoot || workspaceRoot());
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

function effortSupported(effort) {
    const active = this.models.find((m) => m.isActive) || this.models.find((m) => m.isDefault);
    return !active || !active.variants || !active.variants.length || active.variants.includes(effort);
  
}

async function stop() {
    this.stopped = true;
    this.cancelPending();
    if (this.currentTurn) await this.currentTurn.interrupt().catch(() => {});
  
}

async function planDecision(choice) {
    if (choice === 'keep') return;
    await this.setMode(choice);
    if (this.mode !== choice) return;
    await this.send({ text: 'The plan is approved. Implement it now.' });
  
}

async function dispatchSubagent(role, task) {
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

async function handleSlash({ name, args }) { name, args 
}

async function compact() {
    const session = await this.ensureSession();
    const result = await session.compact();
    this.notice(result && result.outcome === 'noop' ? 'Nothing to compact yet.' : 'Compacting context…');
  
}

async function newChat() {
    if (config().get('openNewChatInTab') && this.host.openTab) { await this.host.openTab(); return; }
    await this.newSession();
  
}

async function newSession() {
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

async function stopIfRunning() {
    if (this.running) await this.stop();
  
}

async function switchTo(sessionId) {
    const client = await this.host.ensureClient();
    const previous = this.mode;
    this.mode = this.savedMode(sessionId);
    this.title = '';
    try { await this.attachSession(await this.openSession(client, sessionId)); }
    catch (err) { this.mode = previous; throw err; }
  
}

async function resume(sessionId) {
    if (sessionId === this.sessionId && this.session) return;
    const owner = this.host.owners.get(sessionId);
    if (owner && owner !== this && owner.sessionId === sessionId && this.host.controllers.has(owner)) {
      await owner.reveal();
      return;
    }
    await this.stopIfRunning();
    await this.switchTo(sessionId);
  
}

async function fork() {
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

function postMessageQueue() {
  this.post({
    type: 'messageQueue',
    items: this.sendQueue.map((m, i) => ({
      id: String(i),
      text: String(m.text || '').slice(0, 200),
      status: 'waiting',
      statusLabel: 'Waiting for Muse…',
    })),
  });
}

async function flushSendQueue() {
  if (!this.sendQueue.length || !this.host.isConnectionReady()) return;
  const queued = this.sendQueue.splice(0, this.sendQueue.length);
  this.postMessageQueue();
  for (const item of queued) {
    await this.send(item).catch(() => {});
  }
}

module.exports = {
  send,
  postMessageQueue,
  flushSendQueue,
  effortSupported,
  stop,
  planDecision,
  dispatchSubagent,
  handleSlash,
  compact,
  newChat,
  newSession,
  stopIfRunning,
  switchTo,
  resume,
  fork,
};
