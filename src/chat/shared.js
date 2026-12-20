'use strict';
/** Shared chat helpers, constants and review virtual documents. */
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const fmt = require('../shared/format');
const { config, workspaceRoot, folderOf } = require('../host/config');
const { resolveCandidatePath, workspaceFolderPaths } = require('../security/paths');

const { PROFILES } = require('../shared/permission-modes');
const IMAGE_TYPES = ['png', 'jpg', 'jpeg', 'gif', 'webp'];
const FILE_EXCLUDE = '**/{node_modules,.git,dist,build,out,.next,coverage}/**';
const REVIEW_SCHEME = 'muse-review';

const virtualDocs = new Map();
const docsChanged = new vscode.EventEmitter();
const documentProvider = {
  onDidChange: docsChanged.event,
  provideTextDocumentContent: (uri) => virtualDocs.get(uri.path) || '',
};

function virtualUri(id, side, file, content) {
  const uri = vscode.Uri.from({ scheme: REVIEW_SCHEME, path: `/${id}/${side}/${path.basename(file) || 'edit'}` });
  virtualDocs.set(uri.path, content);
  docsChanged.fire(uri);
  return uri;
}

function cap(value, max) {
  return typeof value === 'string' && value.length > max ? `${value.slice(0, max)}\n…[truncated]` : value;
}

function sanitizeItem(item) {
  if (!item) return null;
  const out = {};
  for (const key of ['itemId', 'kind', 'status', 'turnId', 'callId', 'text', 'displayText', 'summary', 'tool', 'args',
    'visibleOutput', 'bashTitle', 'statusLine', 'fallbackText', 'messagePhase', 'objective', 'role', 'subagentId',
    'controlStatus', 'failureReason', 'commandText', 'exitCode', 'durationMs', 'tokensBefore', 'tokensAfter',
    'reason', 'label', 'message', 'finalSummary', 'event']) {
    if (item[key] !== undefined) out[key] = typeof item[key] === 'string' ? cap(item[key], 20000) : item[key];
  }
  if (item.kind === 'userMessage') out.text = fmt.stripContext(out.text);
  if (item.patchSummary) out.patchSummary = item.patchSummary;
  if (item.patchRef) out.patchRefId = item.patchRef.id;
  if (item.outputRef) out.outputRefId = item.outputRef.id;
  if (item.result) out.result = { summary: cap(item.result.summary || '', 4000), text: cap(item.result.text || '', 8000) };
  if (Array.isArray(item.children)) {
    out.children = item.children.slice(0, 50)
      .map((c) => ({ childId: c.childId, status: c.status, label: c.label || c.objective || c.role || '' }));
  }
  out.toolSummary = fmt.toolSummary(item);
  out.filePath = fmt.toolFilePath(item);
  return out;
}

function parseArgs(text) {
  try { return JSON.parse(text); } catch { return null; }
}

function readBytes(file) {
  try { return fs.readFileSync(file); } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

function relativeToRoot(uri, root) {
  if (root) {
    const folder = vscode.workspace.getWorkspaceFolder(uri);
    const rel = folder ? path.relative(folder.uri.fsPath, uri.fsPath).replace(/\\/g, '/') : '';
    if (rel && !rel.startsWith('..')) return rel;
  }
  return vscode.workspace.asRelativePath(uri, false);
}

const relative = (file) => vscode.workspace.asRelativePath(file, false);
const resolveInWorkspace = (file, root) => (path.isAbsolute(file) ? file : path.join(root || workspaceRoot(), file));

function editorSelectionRef(editor, root) {
  if (!editor) return '';
  const docRoot = folderOf(editor.document.uri);
  if (!docRoot) return '';
  if (root && docRoot !== root && !editor.document.uri.fsPath.startsWith(root + path.sep)) return '';
  const rel = relativeToRoot(editor.document.uri, root || docRoot);
  const s = editor.selection;
  if (s.isEmpty) return `@${rel} `;
  const end = s.end.character === 0 && s.end.line > s.start.line ? s.end.line : s.end.line + 1;
  return `@${rel}#L${s.start.line + 1}-${end} `;
}

function ideContext(prompt, chatRoot) {
  const parts = [];
  const max = Math.max(0, Number(config().get('maxContextChars')) || 0);
  const root = chatRoot || workspaceRoot();
  const editor = vscode.window.activeTextEditor;
  const editorRoot = editor && folderOf(editor.document.uri);
  if (config().get('includeEditorContext') && editor && editorRoot && (!root || editorRoot === root || editor.document.uri.fsPath.startsWith(root + path.sep))) {
    const doc = editor.document;
    const rel = relativeToRoot(doc.uri, root);
    parts.push(`Active file: ${rel} (language: ${doc.languageId})`);
    const s = editor.selection;
    if (!s.isEmpty && max) {
      parts.push(`Selected lines ${s.start.line + 1}-${s.end.line + 1} of ${rel}:\n\`\`\`${doc.languageId}\n${doc.getText(s).slice(0, max)}\n\`\`\``);
    }
    const diagnostics = vscode.languages.getDiagnostics(doc.uri).slice(0, 20);
    if (diagnostics.length) {
      parts.push(`Diagnostics in ${rel}:\n${diagnostics.map((d) => `- line ${d.range.start.line + 1} [${vscode.DiagnosticSeverity[d.severity]}] ${d.message}`).join('\n')}`);
    }
  }
  const roots = workspaceFolderPaths();
  const openRoots = roots.length ? roots : (folderOf(vscode.Uri.file(workspaceRoot())) ? [workspaceRoot()] : []);
  const mentionRoots = root ? [root] : openRoots;
  for (const mention of fmt.lineMentions(prompt).slice(0, 10)) {
    const resolved = resolveCandidatePath(mention.path, mentionRoots);
    if (!resolved.ok) continue;
    const file = resolved.path;
    if (!folderOf(vscode.Uri.file(file))) continue;
    try {
      const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).slice(mention.start - 1, mention.end);
      if (lines.length) parts.push(`Lines ${mention.start}-${mention.end} of ${mention.path}:\n\`\`\`\n${lines.join('\n').slice(0, max)}\n\`\`\``);
    } catch {}
  }
  return parts.length ? `<ide_context>\n${parts.join('\n\n')}\n</ide_context>` : '';
}

module.exports = {
  PROFILES, IMAGE_TYPES, FILE_EXCLUDE, REVIEW_SCHEME,
  virtualDocs, docsChanged, documentProvider, virtualUri,
  cap, sanitizeItem, parseArgs, readBytes, relative, relativeToRoot, resolveInWorkspace, editorSelectionRef, ideContext,
};