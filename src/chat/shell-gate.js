'use strict';

function loadShellAllowlist() {
  if (!this.sessionId) return new Set();
  const all = this.context.workspaceState.get('museCode.shellAllow') || {};
  return new Set(all[this.sessionId] || []);
}

function saveShellAllowlist(set) {
  if (!this.sessionId) return;
  const all = { ...(this.context.workspaceState.get('museCode.shellAllow') || {}) };
  all[this.sessionId] = [...set];
  this.context.workspaceState.update('museCode.shellAllow', all);
}

function extractShellCommand(payload) {
  const input = (payload && payload.tool_input) || {};
  if (typeof input.command === 'string') return input.command;
  return '';
}

async function shellGate(payload, signal) {
  const mode = this.effectiveMode();
  if (mode === 'plan') {
    return { decision: 'deny', reason: 'Plan mode is on. Approve the plan before running commands.' };
  }
  if (mode !== 'ask') return { decision: 'allow' };

  const command = extractShellCommand(payload);
  if (!command) return { decision: 'allow' };

  const allowed = loadShellAllowlist.call(this);
  if (allowed.has(command)) return { decision: 'allow' };

  const gateId = `shell-${Date.now().toString(36)}`;
  return new Promise((resolve) => {
    const finish = (answer) => {
      if (!this.shellGates.has(gateId)) return;
      this.shellGates.delete(gateId);
      this.updateBadge();
      this.post({ type: 'approvalResolved', approvalId: gateId, decision: answer.decision });
      resolve(answer);
    };
    const card = {
      gateId,
      toolName: payload.tool_name,
      command,
      subject: command,
    };
    this.shellGates.set(gateId, { finish, command });
    signal.addEventListener('abort', () => finish({ decision: 'deny', reason: 'The turn stopped.' }), { once: true });
    this.post({ type: 'shellGate', gate: card });
    this.updateBadge();
    this.alertHidden(`Muse wants to run: ${command.slice(0, 80)}`);
  });
}

async function shellGateDecision(gateId, decision, remember) {
  const pending = this.shellGates.get(gateId);
  if (!pending) return;
  if (remember && decision === 'allow') {
    const allowed = loadShellAllowlist.call(this);
    allowed.add(pending.command);
    saveShellAllowlist.call(this, allowed);
  }
  pending.finish(decision === 'allow'
    ? { decision: 'allow' }
    : { decision: 'deny', reason: 'The user denied this command.' });
}

module.exports = {
  shellGate,
  shellGateDecision,
  extractShellCommand,
  loadShellAllowlist,
  saveShellAllowlist,
};