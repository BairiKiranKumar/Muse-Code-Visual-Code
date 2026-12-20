'use strict';
const vscode = require('vscode');
const path = require('path');
const hooks = require('../security/hooks');
const { scanTrustFiles } = require('../security/trust-scan');
const { config, hasWorkspace } = require('./config');

async function decideTrust(root) {
    if (!hasWorkspace() || !vscode.workspace.isTrusted) return false;
    const { files, hash } = scanTrustFiles(root);
    const all = this.context.globalState.get('museCode.trust') || {};
    const saved = all[root];
    if (saved && saved.hash === hash) return saved.trusted;
    const listed = files.length
      ? `It would load:\n${files.slice(0, 12).join('\n')}${files.length > 12 ? `\n… and ${files.length - 12} more` : ''}`
      : 'It has no Muse skills, rules or hooks yet.';
    const choice = await vscode.window.showWarningMessage(
      `Trust "${path.basename(root)}" for Muse?`,
      {
        modal: true,
        detail: `Trusting lets Muse load this folder's skills, rules and hooks, and read editor diagnostics. `
          + `Project hooks run outside the sandbox.\n\n${listed}`,
      },
      'Trust Folder', "Don't Trust"
    );
    const trusted = choice === 'Trust Folder';
    if (choice) await this.context.globalState.update('museCode.trust', { ...all, [root]: { hash, trusted } });
    return trusted;
  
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
  decideTrust,
  resetTrust,
  contributorModeOn,
};
