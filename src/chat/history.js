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

async function loadSessions() {
    const client = await this.host.ensureClient();
    const result = await client.listSessions({ workspaceRoot: workspaceRoot(), limit: 100 });
    const titles = this.context.workspaceState.get('museCode.titles') || {};
    const auto = this.context.workspaceState.get('museCode.autoTitles') || {};
    const archived = new Set(this.context.workspaceState.get('museCode.archived') || []);
    const showArchived = Boolean(this.showArchivedChats);
    const sessions = (result.sessions || [])
      .filter((s) => s.kind !== 'subagent' && (s.turnCount > 0 || s.sessionId === this.sessionId))
      .filter((s) => showArchived || s.sessionId === this.sessionId || !archived.has(s.sessionId))
      .map((s) => ({
        sessionId: s.sessionId,
        title: titles[s.sessionId] || fmt.stripContext(s.title || s.name).split('\n')[0] || auto[s.sessionId]
          || fmt.stripContext(s.firstUserPrompt).split('\n')[0] || s.sessionId.slice(0, 8),
        updatedAt: s.lastActivityAt || s.updatedAt,
        turnCount: s.turnCount,
        current: s.sessionId === this.sessionId,
        archived: archived.has(s.sessionId),
      }))
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    this.post({ type: 'history', sessions });
  
}

async function showHistory() {
    this.post({ type: 'showPanel', panel: 'history' });
    await this.loadSessions();
  
}

async function rename(sessionId, name) {
    const titles = { ...(this.context.workspaceState.get('museCode.titles') || {}) };
    const value = name || await vscode.window.showInputBox({ prompt: 'Chat name', value: titles[sessionId] || '' });
    if (!value) return;
    titles[sessionId] = value.slice(0, 120);
    await this.context.workspaceState.update('museCode.titles', titles);
    if (sessionId === this.sessionId) this.setTitle(titles[sessionId]);
    await this.loadSessions();
  
}

async function refreshModels() {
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

async function setModel(modelId) {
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

async function setEffort(effort) {
    const session = await this.ensureSession();
    await session.setReasoningEffort(effort);
    await config().update('reasoningEffort', effort, vscode.ConfigurationTarget.Global);
  
}

async function setShowArchived(value) {
  this.showArchivedChats = Boolean(value);
  await this.loadSessions();
}

async function archiveSession(sessionId, archived) {
  const id = sessionId || this.sessionId;
  if (!id) return;
  const list = new Set(this.context.workspaceState.get('museCode.archived') || []);
  if (archived) list.add(id);
  else list.delete(id);
  await this.context.workspaceState.update('museCode.archived', [...list]);
  await this.loadSessions();
  this.notice(archived ? 'Chat archived.' : 'Chat restored to history.');
}

async function refreshUsage(forceCli = false) {
    let usage = null;
    if (!forceCli && this.host.client) {
      try { usage = (await this.host.client.readUsage()).usage || null; } catch {}
    }
    if (!usage) usage = await this.host.fetchCliUsage();
    if (usage) this.host.setUsage(usage);
  
}

module.exports = {
  loadSessions,
  showHistory,
  rename,
  setShowArchived,
  archiveSession,
  refreshModels,
  setModel,
  setEffort,
  refreshUsage,
};
