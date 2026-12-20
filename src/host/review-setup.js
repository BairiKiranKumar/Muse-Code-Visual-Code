'use strict';
const vscode = require('vscode');
const path = require('path');
const hooks = require('../security/hooks');
const { registerSecret } = require('../security/redact');

function setUpReview() {
    if (this.reviewSetup) return this.reviewSetup;
    this.reviewSetup = (async () => {
      try {
        const command = hooks.writeHookFiles({
          dir: this.hookDir,
          scriptSource: path.join(this.context.extensionPath, 'hook', 'review-hook.js'),
          runtime: process.execPath,
        });
        await this.reviewServer.start();
        registerSecret(this.reviewServer.token);
        registerSecret(`Bearer ${this.reviewServer.token}`);
        hooks.installHook({ file: hooks.settingsPath(), command, dir: this.hookDir });
        const failure = await hooks.selfTest(command);
        if (failure) throw new Error(`The review hook did not run: ${failure}`);
        this.reviewState = 'on';
        this.reviewError = '';
      } catch (err) {
        this.reviewState = 'error';
        this.reviewError = err.message;
        this.output.appendLine(`Review hook: ${err.message}`);
      }
      this.broadcastEnv();
      this.broadcastStatus();
      return this.reviewState;
    })().finally(() => { this.reviewSetup = null; });
    return this.reviewSetup;
  
}

async function enableReview() {
    if (this.consent !== 'yes') {
      const choice = await vscode.window.showInformationMessage(
        'Review Muse edits before they are written?',
        {
          modal: true,
          detail: `This adds one PreToolUse hook for write_file and edit_file to ${hooks.settingsPath()} (a backup is kept). `
            + 'It only acts on chats opened in this editor; `muse` in a terminal is not affected. '
            + 'Shell commands are not covered. Open chats reconnect, which stops a running turn. '
            + 'You can turn it off with "Muse Code: Turn Off Edit Review".',
        },
        'Turn On Review'
      );
      if (choice !== 'Turn On Review') return false;
      await this.context.globalState.update('museCode.reviewConsent', 'yes');
    }
    const state = await this.setUpReview();
    if (state !== 'on') {
      vscode.window.showErrorMessage(`Edit review could not be turned on: ${this.reviewError}`);
      return false;
    }
    await this.restart(); // hooks are read when a session loads
    return true;
  
}

async function disableReview(remember = true) {
    try { hooks.uninstallHook({ file: hooks.settingsPath(), dir: this.hookDir }); }
    catch (err) { vscode.window.showErrorMessage(`Could not edit Muse settings: ${err.message}`); return; }
    if (remember) await this.context.globalState.update('museCode.reviewConsent', 'no');
    this.reviewState = 'off';
    this.broadcastEnv();
    this.broadcastStatus();
  
}

async function routeReview(payload, signal) {
    const controller = this.owners.get(payload.session_id);
    if (!controller || !this.controllers.has(controller)) {
      return { decision: 'deny', reason: 'The chat that asked for this edit was closed, so nobody can review it.' };
    }
    const pm = require('../shared/permission-modes');
    if (pm.isShellTool(payload.tool_name)) return controller.shellGate(payload, signal);
    if (!pm.isFileEditTool(payload.tool_name)) return { decision: 'allow' };
    return controller.reviewEdit(payload, signal);
  
}

async function own(sessionId, controller) {
    this.owners.set(sessionId, controller);
    if (this.reviewState === 'on') {
      await this.reviewServer.start();
      this.reviewServer.addSession(sessionId);
    }
  
}

module.exports = {
  setUpReview,
  enableReview,
  disableReview,
  routeReview,
  own,
};
