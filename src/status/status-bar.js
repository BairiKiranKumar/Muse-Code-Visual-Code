'use strict';
const vscode = require('vscode');
const fmt = require('../shared/format');

function updateStatusBar(statusBar, host, target) {
  if (!statusBar) return;
  const current = host && target();
  const ctx = fmt.contextRow(current && current.contextUsage);
  const info = fmt.statusBarInfo(host && host.usage, ctx);
  statusBar.text = info.text;
  const md = new vscode.MarkdownString(info.tooltip, true);
  md.isTrusted = false;
  statusBar.tooltip = md;
  statusBar.show();
}

module.exports = { updateStatusBar };