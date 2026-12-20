'use strict';
const vscode = require('vscode');
const path = require('path');
const hooks = require('../security/hooks');
const { scanTrustFiles } = require('../security/trust-scan');
const { config, hasWorkspace } = require('./config');

function trustSaved(root) {
  const { files, hash } = scanTrustFiles(root);
  const all = this.context.globalState.get('museCode.trust') || {};
  const saved = all[root];
  if (saved && saved.hash === hash) return { trusted: Boolean(saved.trusted), hash, files, answered: true };
  return { trusted: false, hash, files, answered: false };
}

async function decideTrust(root) {
  if (!hasWorkspace() || !vscode.workspace.isTrusted) return false;
  const state = this.trustSaved(root);
  if (state.answered) return state.trusted;
  this.trustPendingRoot = root;
  this.postTrustCard(root, state);
  return false;
}

function postTrustCard(root, state) {
  if (!state || state.answered) return;
  const listed = state.files.length
    ? state.files.slice(0, 12)
    : [];
  this.broadcast({
    type: 'trustCard',
    folderName: path.basename(root),
    folderPath: root,
    hash: state.hash,
    files: listed,
    moreCount: Math.max(0, state.files.length - listed.length),
  });
}

async function applyTrustDecision(trusted) {
  const root = this.trustPendingRoot || (hasWorkspace() && vscode.workspace.workspaceFolders[0].uri.fsPath);
  if (!root) return;
  const state = this.trustSaved(root);
  const all = this.context.globalState.get('museCode.trust') || {};
  await this.context.globalState.update('museCode.trust', {
    ...all,
    [root]: { hash: state.hash, trusted: Boolean(trusted) },
  });
  this.trustPendingRoot = '';
  this.trusted = Boolean(trusted);
  this.broadcast({ type: 'trustCard', dismissed: true });
  if (trusted) await this.restart();
}

async function resetTrust() {
  await this.context.globalState.update('museCode.trust', {});
  await this.restart();
}

function contributorModeOn() {
  if (config().get('contributorMode') === 'off') return false;
  try { return hooks.readSettings(hooks.settingsPath()).data.contributor_mode_enabled === true; }
  catch { return false; }
}

module.exports = {
  trustSaved,
  decideTrust,
  postTrustCard,
  applyTrustDecision,
  resetTrust,
  contributorModeOn,
};