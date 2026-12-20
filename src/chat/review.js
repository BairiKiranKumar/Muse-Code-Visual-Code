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

function reviewEdit(payload, signal) {
    const next = this.reviewChain.then(() => this.reviewOne(payload, signal));
    this.reviewChain = next.catch(() => {});
    return next;
  
}

async function reviewOne(payload, signal) {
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

function askReview({ tool, input, target, before, proposal }, signal) { tool, input, target, before, proposal 
}

async function showDiff(reviewId) {
    const review = this.reviews.get(reviewId);
    if (!review) return;
    await vscode.commands.executeCommand('vscode.diff', review.left, review.right,
      `${review.card.file} (proposed by Muse)`, { preview: true, preserveFocus: true });
  
}

function closeDiff(uri) {
    for (const tab of vscode.window.tabGroups.all.flatMap((g) => g.tabs)) {
      const modified = tab.input && tab.input.modified;
      if (modified && modified.toString() === uri.toString()) vscode.window.tabGroups.close(tab, true);
    }
  
}

async function decide(reviewId, decision, feedback) {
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

function cancelPending() {
    for (const review of [...this.reviews.values()]) review.finish({ decision: 'no', cancelled: true });
    this.approvals.clear();
    this.updateBadge();
  
}

function withCheckpoint(item) {
    if (item && item.callId) {
      item.hasDiff = this.host.checkpoints.load(this.sessionId).records.some((r) => r.toolUseId === item.callId);
    }
    return item;
  
}

function checkWrite(item) {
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

async function openEditDiff(callId) {
    const record = this.host.checkpoints.load(this.sessionId).records.find((r) => r.toolUseId === callId);
    if (!record || record.skipped) { this.notice('No checkpoint is stored for this edit.'); return; }
    const before = virtualUri(`applied-${callId}`, 'before', record.target,
      record.existed ? Buffer.from(record.before, 'base64').toString('utf8') : '');
    await vscode.commands.executeCommand('vscode.diff', before, vscode.Uri.file(record.target),
      `${relative(record.target)} (before edit ↔ now)`, { preview: true });
  
}

module.exports = {
  reviewEdit,
  reviewOne,
  askReview,
  showDiff,
  closeDiff,
  decide,
  cancelPending,
  withCheckpoint,
  checkWrite,
  openEditDiff,
};
