'use strict';
const vscode = require('vscode');
const fmt = require('../shared/format');

function updateStatusBar(statusBar, host, target) {
  if (!statusBar) return;
  const current = host && target();
  const ctx = fmt.contextRow(current && current.contextUsage);
  const view = host && host.usage
    ? fmt.usageViewModel(host.usage, {
      rememberedAtMs: host.usageRememberedAt,
      loadReason: host.usageLoadReason,
      connectionState: host.connectionState,
    })
    : fmt.usageViewModel(null, {
      loading: !host || host.connectionState === 'starting',
      connectionState: host && host.connectionState,
    });
  const info = fmt.statusBarInfo(host && host.usage, ctx, undefined, {
    connectionState: host && host.connectionState,
    loadReason: host && host.usageLoadReason,
  });
  if (view && view.statusBarText && (!host || !host.usage)) {
    info.text = view.statusBarText;
  }
  statusBar.text = info.text;
  const md = new vscode.MarkdownString(info.tooltip, true);
  md.isTrusted = false;
  statusBar.tooltip = md;
  statusBar.show();
}

module.exports = { updateStatusBar };