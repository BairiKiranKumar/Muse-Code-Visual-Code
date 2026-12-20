'use strict';
const vscode = require('vscode');
const { virtualUri } = require('./shared');
const { relative } = require('./shared');

async function reviewAllChatChanges() {
  const records = this.host.checkpoints.load(this.sessionId).records
    .filter((r) => r && !r.skipped && r.target);
  if (!records.length) {
    this.notice('No checkpointed file edits in this chat.');
    return;
  }
  const earliest = new Map();
  for (const record of records) {
    const prev = earliest.get(record.target);
    if (!prev || Number(record.at || 0) < Number(prev.at || 0)) earliest.set(record.target, record);
  }
  const resources = [];
  for (const [target, record] of earliest) {
    const beforeText = record.existed ? Buffer.from(record.before, 'base64').toString('utf8') : '';
    const original = virtualUri(`chat-all-${this.sessionId}`, 'before', target, beforeText);
    resources.push({
      originalResource: original,
      modifiedResource: vscode.Uri.file(target),
      goToResource: vscode.Uri.file(target),
    });
  }
  const title = `Muse: ${this.title || 'chat'} (${resources.length} files)`;
  try {
    await vscode.commands.executeCommand('vscode.changes', { title, resources });
    return;
  } catch { /* try legacy arity */ }
  try {
    await vscode.commands.executeCommand('vscode.changes', title, resources);
  } catch (err) {
    if (resources.length === 1) {
      const only = resources[0];
      await vscode.commands.executeCommand('vscode.diff', only.originalResource, only.modifiedResource,
        `${relative(only.modifiedResource.fsPath)} (before edit ↔ now)`, { preview: true });
      return;
    }
    this.notice(`Could not open multi-file diff: ${err.message}`, true);
  }
}

async function reviewTurnChanges(turnId) {
  const callIds = this.allItems()
    .filter((i) => i.kind === 'toolCall' && i.turnId === turnId && i.hasDiff)
    .map((i) => i.callId)
    .filter(Boolean);
  const records = this.host.checkpoints.load(this.sessionId).records
    .filter((r) => r && !r.skipped && r.target && callIds.includes(r.toolUseId));
  if (!records.length) {
    await this.openEditDiffForTurn(turnId);
    return;
  }
  const earliest = new Map();
  for (const record of records) {
    const prev = earliest.get(record.target);
    if (!prev || Number(record.at || 0) < Number(prev.at || 0)) earliest.set(record.target, record);
  }
  if (earliest.size <= 1) {
    await this.openEditDiffForTurn(turnId);
    return;
  }
  const resources = [];
  for (const [target, record] of earliest) {
    const beforeText = record.existed ? Buffer.from(record.before, 'base64').toString('utf8') : '';
    const original = virtualUri(`turn-${turnId}`, 'before', target, beforeText);
    resources.push({
      originalResource: original,
      modifiedResource: vscode.Uri.file(target),
      goToResource: vscode.Uri.file(target),
    });
  }
  const title = `Muse turn (${resources.length} files)`;
  try {
    await vscode.commands.executeCommand('vscode.changes', { title, resources });
  } catch (err) {
    this.notice(`Could not open multi-file diff: ${err.message}`, true);
  }
}

module.exports = { reviewAllChatChanges, reviewTurnChanges };