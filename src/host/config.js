'use strict';
const vscode = require('vscode');
const os = require('os');
const cli = require('./cli');

const config = () => vscode.workspace.getConfiguration('museCode');

function folderOf(uri) {
  const folder = uri && vscode.workspace.getWorkspaceFolder(uri);
  return folder ? folder.uri.fsPath : '';
}

function workspaceRoot() {
  const editor = vscode.window.activeTextEditor;
  const fromEditor = folderOf(editor && editor.document.uri);
  if (fromEditor) return fromEditor;
  const folders = vscode.workspace.workspaceFolders;
  return folders && folders.length ? folders[0].uri.fsPath : os.homedir();
}

const hasWorkspace = () => Boolean(vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders.length);
const executable = () => cli.resolveExecutable(cli.pickExecutablePath(config().inspect('executablePath')));

function cleanTier(tier) {
  if (!tier || /^\d+$/.test(String(tier)) || String(tier).length > 24) return '';
  return String(tier);
}

function ideHandlers() {
  const rel = (uri) => vscode.workspace.asRelativePath(uri, false);
  return {
    getDiagnostics: ({ path: only }) => {
      const lines = [];
      for (const [uri, list] of vscode.languages.getDiagnostics()) {
        if (!folderOf(uri) || (only && rel(uri) !== String(only).replace(/\\/g, '/'))) continue;
        for (const d of list) {
          if (lines.length >= 200) break;
          lines.push(`${rel(uri)}:${d.range.start.line + 1} [${vscode.DiagnosticSeverity[d.severity]}] ${d.message}`);
        }
      }
      return lines.join('\n') || 'No diagnostics.';
    },
    getSelection: () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || !folderOf(editor.document.uri)) return 'No workspace file is active.';
      const s = editor.selection;
      return s.isEmpty
        ? `${rel(editor.document.uri)} (cursor on line ${s.active.line + 1}, nothing selected)`
        : `${rel(editor.document.uri)}:${s.start.line + 1}-${s.end.line + 1}\n${editor.document.getText(s).slice(0, 20000)}`;
    },
    getOpenEditors: () => vscode.window.tabGroups.all
      .flatMap((g) => g.tabs)
      .map((t) => t.input && /** @type {{ uri?: import('vscode').Uri }} */ (t.input).uri)
      .filter((u) => u && folderOf(u))
      .map(rel)
      .join('\n') || 'No workspace files are open.',
  };
}

module.exports = {
  config, folderOf, workspaceRoot, hasWorkspace, executable, cleanTier, ideHandlers,
};