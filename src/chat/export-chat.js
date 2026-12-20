'use strict';
const fs = require('fs');
const path = require('path');
const { workspaceRoot } = require('../host/config');
const { transcriptMarkdown } = require('./transcript-markdown');

async function exportChatMarkdown() {
  const vsc = require('vscode');
  const suggested = `${(this.title || 'muse-chat').replace(/[^\w.-]+/g, '-').slice(0, 60)}.md`;
  const target = await vsc.window.showSaveDialog({
    defaultUri: vsc.Uri.file(path.join(workspaceRoot(), suggested)),
    filters: { Markdown: ['md'] },
  });
  if (!target) return;
  const body = transcriptMarkdown(this);
  await fs.promises.writeFile(target.fsPath, body, 'utf8');
  this.notice(`Chat saved to ${path.basename(target.fsPath)}.`);
}

async function copyReply(itemId) {
  const vsc = require('vscode');
  const item = this.allItems().find((i) => i.itemId === itemId);
  if (!item || item.kind !== 'agentMessage') return;
  const text = item.text || '';
  if (!text) return;
  await vsc.env.clipboard.writeText(text);
  this.notice('Reply copied to clipboard.');
}

module.exports = { exportChatMarkdown, copyReply };