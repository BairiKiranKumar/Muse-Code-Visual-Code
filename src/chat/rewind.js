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

async function rewind(itemId) {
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

async function restoreFiles(plan) {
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

async function rewindConversation(item, filesRestored, restoredCount) {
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

module.exports = {
  rewind,
  restoreFiles,
  rewindConversation,
};
