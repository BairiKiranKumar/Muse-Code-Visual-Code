'use strict';
const vscode = require('vscode');
const path = require('path');
const fmt = require('../shared/format');
const { WRITE_TOOLS, targetPath, propose, lineStats, callKey } = require('../review/editsim');
const { hashOf } = require('../security/checkpoints');
const { config, workspaceRoot, folderOf } = require('../host/config');
const { resolvePathForOpen, workspaceFolderPaths } = require('../security/paths');
const {
  PROFILES, IMAGE_TYPES, FILE_EXCLUDE, virtualDocs, virtualUri, cap, sanitizeItem, parseArgs, readBytes,
  relative, resolveInWorkspace, ideContext,
} = require('./shared');

async function refreshSkills() {
    if (!this.session) return;
    this.skills = (await this.session.listSkills()).skills || [];
    this.post({
      type: 'skills',
      skills: this.skills.map((s) => ({
        selector: s.selector, displayName: s.displayName, description: s.description,
        source: s.source, argumentHint: s.argumentHint || '',
      })),
    });
  
}

async function refreshTasks() {
    if (!this.session) return;
    this.post({ type: 'tasks', tasks: (await this.session.listTasks()).tasks || [] });
  
}

async function queryFiles(query, seq) {
    if (Date.now() - this.files.at > 10000) {
      const uris = await vscode.workspace.findFiles('**/*', FILE_EXCLUDE, 5000);
      this.files = { at: Date.now(), list: uris.map((u) => relative(u)).sort() };
    }
    this.post({ type: 'fileSuggestions', seq, files: fmt.rankFiles(this.files.list, query) });
  
}

async function attach(uris, imagesOnly) {
    for (const uri of uris || []) {
      const ext = path.extname(uri.fsPath).slice(1).toLowerCase();
      if (IMAGE_TYPES.includes(ext)) {
        const bytes = await vscode.workspace.fs.readFile(uri);
        this.addImage(ext === 'jpg' ? 'image/jpeg' : `image/${ext}`, Buffer.from(bytes).toString('base64'), path.basename(uri.fsPath));
      } else if (!imagesOnly) {
        this.post({ type: 'insertText', text: `@${relative(uri)} ` });
      }
    }
  
}

function addImage(mediaType, base64Data, name) {
    if (!base64Data || base64Data.length > 14_000_000) { this.notice('Image too large (10 MB limit).', true); return; }
    this.pendingImages.push({ mediaType, base64Data, name });
    this.postImages();
  
}

function postImages() {
    this.post({ type: 'images', images: this.pendingImages.map((i) => ({ name: i.name })) });
  
}

async function openFile(filePath, line) {
    const roots = workspaceFolderPaths();
    const result = await resolvePathForOpen(filePath, {
      workspaceRoots: roots.length ? roots : [workspaceRoot()],
      confirmOutside: (target) => vscode.window.showWarningMessage(
        `This file is outside the workspace. Open it anyway?\n\n${target}`,
        'Open',
      ).then((choice) => choice === 'Open'),
    });
    if (!result.ok) {
      const msg = result.reason === 'blocked' ? 'That path cannot be opened.'
        : result.reason === 'outside' ? 'Open cancelled.'
          : 'File not found.';
      this.notice(msg, true);
      return;
    }
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(result.path));
    const position = new vscode.Position(Math.max(0, (Number(line) || 1) - 1), 0);
    await vscode.window.showTextDocument(doc, { preview: true, selection: new vscode.Range(position, position) });
  
}

module.exports = {
  refreshSkills,
  refreshTasks,
  queryFiles,
  attach,
  addImage,
  postImages,
  openFile,
};
