'use strict';
const crypto = require('crypto');
const pm = require('../shared/permission-modes');

async function sendUserShell(commandText) {
  const command = String(commandText || '').trim();
  if (!command) return;
  if (this.effectiveMode() === 'plan') {
    this.post({ type: 'transcriptLine', text: 'Plan mode is on. Approve the plan before running shell commands.' });
    return;
  }
  if (!this.host.userShellCapable) {
    this.notice('This Muse host does not support user shell commands (!).', true);
    return;
  }
  let session;
  try { session = await this.ensureSession(); }
  catch (err) { this.connectFailed(err); return; }
  const client = this.host.client;
  const commandId = crypto.randomUUID();
  try {
    await client.request('session/userShell', {
      sessionId: session.sessionId,
      commandId,
      commandText: command,
    });
  } catch (err) {
    if (/capabilityRequired|capability/i.test(String(err.message || err))) {
      this.notice('User shell commands require the userShell capability on this connection.', true);
      return;
    }
    if (/sandbox|setup_required|setupRequired/i.test(String(err.message || err))) {
      this.post({ type: 'transcriptLine', text: pm.SANDBOX_SETUP_TRANSCRIPT });
      return;
    }
    this.notice(`Shell command failed: ${err.message}`, true);
  }
}

function tryUserShellPrompt(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed.startsWith('!')) return false;
  const command = trimmed.slice(1).trim();
  if (!command) return false;
  this.sendUserShell(command).catch((err) => this.notice(err.message, true));
  return true;
}

module.exports = { sendUserShell, tryUserShellPrompt };