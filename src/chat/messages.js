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
    const imagesForSend = [...this.pendingImages];
    if (this.running || this.connecting) {
      const id = `q-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      this.messageQueue.push({
        id,
        text: prompt || 'See the attached image.',
        images: [...this.pendingImages],
        effort: msg.effort,
        failedAt: 0,
      });
      this.pendingImages = [];
      this.postImages();
      this.postQueue();
      this.flushQueueAfterTurn();
      return;
    }
    if (this.tryUserShellPrompt && this.tryUserShellPrompt(prompt)) return;
    if (this.trySideSlash && this.trySideSlash(prompt)) return;
    const slash = fmt.parseSlash(prompt);
    if (slash) { await this.handleSlash(slash); return; }

    if (!this.host.isConnectionReady()) {
      const waitId = `q-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      this.messageQueue.push({
        id: waitId,
        text: prompt || 'See the attached image.',
        images: imagesForSend,
        effort: msg.effort,
        failedAt: 0,
        waitConnection: true,
      });
      this.pendingImages = [];
      this.postImages();
      this.postQueue();
      return;
    }

    let session;
    try { session = await this.ensureSession(); }
    catch (err) {
      this.connectFailed(err);
      this.pendingImages = imagesForSend;
      this.postImages();
      this.post({ type: 'prefill', text: prompt });
      return;
    }

    const skillMatch = /^\/([\w:-]+)\s*([\s\S]*)$/.exec(prompt);
    const skill = skillMatch && this.skills.find((s) => s.selector === skillMatch[1] || (s.aliases || []).includes(skillMatch[1]));
    const context = ideContext(prompt, this.chatRoot || workspaceRoot());
    /** @type {object[]} */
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
      this.pendingImages = imagesForSend;
      this.postImages();
      this.enqueueFailedSend(prompt, imagesForSend, msg.effort);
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

async function handleSlash({ name, args }) {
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

function queueStatus(q) {
  if (q.failedAt) return { status: 'failed', statusLabel: 'Send failed' };
  if (q.waitConnection) return { status: 'waiting', statusLabel: 'Waiting for Muse…' };
  return { status: 'queued', statusLabel: '' };
}

function postQueue() {
  this.post({
    type: 'composerQueue',
    items: this.messageQueue.map((q) => ({
      id: q.id,
      text: q.text,
      imageCount: (q.images || []).length,
      ...queueStatus(q),
    })),
  });
}

function editQueued(id, text) {
  const entry = this.messageQueue.find((q) => q.id === id);
  if (entry) {
    entry.text = String(text || '');
    this.postQueue();
  }
}

function removeQueued(id) {
  const before = this.messageQueue.length;
  this.messageQueue = this.messageQueue.filter((q) => q.id !== id);
  if (this.messageQueue.length !== before) this.postQueue();
}

async function retrySend(id) {
  const entry = this.messageQueue.find((q) => q.id === id);
  if (!entry) return;
  this.messageQueue = this.messageQueue.filter((q) => q.id !== id);
  this.postQueue();
  this.pendingImages = [...(entry.images || [])];
  this.postImages();
  await this.send({ text: entry.text, ...(entry.effort ? { effort: entry.effort } : {}) });
}

function enqueueFailedSend(prompt, images, effort) {
  const id = `q-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  this.messageQueue.push({
    id,
    text: prompt,
    images: [...(images || [])],
    effort,
    failedAt: Date.now(),
  });
  this.postQueue();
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

async function flushSendQueue() {
  if (!this.host.isConnectionReady() || !this.messageQueue.length) return;
  const toSend = [];
  const keep = [];
  for (const q of this.messageQueue) {
    if (q.waitConnection && !q.failedAt) toSend.push(q);
    else keep.push(q);
  }
  if (!toSend.length) return;
  this.messageQueue = keep;
  this.postQueue();
  for (const item of toSend) {
    this.pendingImages = [...(item.images || [])];
    this.postImages();
    await this.send({ text: item.text, ...(item.effort ? { effort: item.effort } : {}) }).catch(() => {});
  }
}

async function flushQueueAfterTurn() {
  if (!this.messageQueue.length) return;
  if (this.running || this.connecting) return;
  const idx = this.messageQueue.findIndex((q) => !q.waitConnection && !q.failedAt);
  if (idx < 0) return;
  const next = this.messageQueue.splice(idx, 1)[0];
  this.postQueue();
  this.pendingImages = [...(next.images || [])];
  this.postImages();
  await this.send({ text: next.text, ...(next.effort ? { effort: next.effort } : {}) });
}

module.exports = {
  send,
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
  postQueue,
  editQueued,
  removeQueued,
  retrySend,
  enqueueFailedSend,
  flushQueueAfterTurn,
};
