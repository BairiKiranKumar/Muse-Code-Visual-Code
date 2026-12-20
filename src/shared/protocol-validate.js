'use strict';
/** Runtime validators for panel ↔ extension messages (F3). */

const PANEL_TYPES = new Set([
  'ready', 'send', 'stop', 'newSession', 'openInTab', 'setMode', 'reviewDecision', 'showDiff', 'editDiff',
  'planDecision', 'rewind', 'bannerAction', 'spawnSubagent', 'compact', 'fork', 'resume', 'rename',
  'loadSessions', 'setModel', 'setEffort', 'refreshUsage', 'refreshTasks', 'refreshSkills', 'queryFiles',
  'openTerminal', 'checkSetup', 'installCli', 'login', 'logout', 'recheck', 'toggleContext', 'approvalChoice',
  'answerQuestion', 'subagentControl', 'taskStop', 'attachFile', 'attachImage', 'pasteImage', 'removeImage',
  'openFile', 'viewPatch', 'viewOutput', 'openSettings', 'openExternal', 'sendFeedback',
  'confirmAuto', 'modeCardAction', 'editQueued', 'removeQueued', 'retrySend', 'shellGateDecision',
  'transcriptAction', 'trustDecision', 'connectionAction', 'logout', 'exportChat', 'copyReply',
  'refreshMcp', 'mcpLogin', 'archiveSession', 'setShowArchived', 'askSideQuestion', 'reviewAllChanges',
  'dismissSideAnswer',
]);

const EXTENSION_TYPES = new Set([
  'reset', 'status', 'env', 'items', 'item', 'delta', 'subagentStep', 'subagentDelta', 'approval',
  'approvalResolved', 'review', 'reviewResolved', 'unreviewed', 'question', 'questionSettled', 'turnEnded',
  'usage', 'contextUsage', 'tokenUsage', 'todos', 'models', 'sessionSetting', 'skills', 'tasks', 'history',
  'showPanel', 'focusModel', 'focusMode', 'focusRewind', 'focusComposer', 'fileSuggestions', 'images',
  'insertText', 'prefill', 'notice', 'setupCard', 'autoConfirm', 'modeCard', 'composerQueue',
  'turnSummary', 'transcriptLine', 'shellGate', 'connection', 'trustCard', 'identity', 'mcpServers', 'sideAnswer',
]);

function isRecord(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function baseMessage(msg, allowed) {
  if (!isRecord(msg)) return { ok: false, reason: 'not an object' };
  const type = msg.type;
  if (typeof type !== 'string' || !allowed.has(type)) return { ok: false, reason: 'unknown or missing type' };
  return { ok: true, value: msg };
}

/** @param {unknown} msg @param {(text: string) => void} [log] */
function parsePanelMessage(msg, log) {
  const base = baseMessage(msg, PANEL_TYPES);
  if (!base.ok) {
    if (log) log(`Dropped panel message: ${base.reason}`);
    return null;
  }
  if (base.value.type === 'send' && typeof base.value.text !== 'string') {
    if (log) log('Dropped panel message: send requires string text');
    return null;
  }
  if (base.value.type === 'setMode' && typeof base.value.mode !== 'string') {
    if (log) log('Dropped panel message: setMode requires mode');
    return null;
  }
  return base.value;
}

/** @param {unknown} msg @param {(text: string) => void} [log] */
function parseExtensionMessage(msg, log) {
  const base = baseMessage(msg, EXTENSION_TYPES);
  if (!base.ok) {
    if (log) log(`Dropped extension message: ${base.reason}`);
    return null;
  }
  if (base.value.type === 'items' && !Array.isArray(base.value.items)) {
    if (log) log('Dropped extension message: items requires array');
    return null;
  }
  if (base.value.type === 'notice' && typeof base.value.text !== 'string') {
    if (log) log('Dropped extension message: notice requires text');
    return null;
  }
  return base.value;
}

module.exports = {
  PANEL_TYPES, EXTENSION_TYPES, parsePanelMessage, parseExtensionMessage,
};