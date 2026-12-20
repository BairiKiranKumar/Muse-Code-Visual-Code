'use strict';
/** Permission mode contract (release plan section 4). Single source for labels and descriptions. */

const { WRITE_TOOLS } = require('../review/editsim');

const MODE_IDS = ['ask', 'accept', 'plan', 'auto'];

const PROFILES = {
  ask: ':ask-me',
  accept: ':ask-me',
  plan: ':read-only',
  auto: ':ask-me',
};

const MODE_LABELS = {
  ask: 'Ask before edits',
  accept: 'Edit automatically',
  plan: 'Plan',
  auto: 'Auto',
};

const MODE_DESCRIPTIONS = {
  ask: 'Muse shows a diff before each file edit. Muse decides when to ask about shell commands and other sensitive actions.',
  accept: 'File edits are written without asking (checkpoints still apply when edit review is on). Shell commands follow Muse\'s own rules; other sensitive actions still ask.',
  plan: 'Read-only: Muse cannot edit files or run shell commands until you approve a plan.',
  auto: 'Muse runs edits, shell commands, and network access without asking. Checkpoints apply to file edits when edit review is on. Requires one-time confirmation.',
};

const AUTO_CONFIRM_DETAIL =
  'Auto approves everything Muse wants to do, including shell commands and network access. It does not ask again.';

const SHELL_TOOL_NAMES = new Set(['powershell', 'bash', 'shell', 'sh', 'zsh']);

const SANDBOX_SETUP_TRANSCRIPT = process.platform === 'win32'
  ? 'Muse cannot run commands until its sandbox is set up. Run `muse sandbox windows setup` in an administrator terminal, then try again.'
  : 'Muse cannot run commands until its sandbox is set up. Run `muse sandbox --help` to see the setup steps for your system.';

function isShellTool(toolName) {
  return SHELL_TOOL_NAMES.has(String(toolName || '').toLowerCase());
}

function isFileEditTool(toolName) {
  return WRITE_TOOLS.has(String(toolName || ''));
}

/** Host permission profile for the user-selected mode and environment. */
function hostProfileFor(userMode, { trusted, reviewState }) {
  if (!trusted) return PROFILES.plan;
  if (userMode === 'ask' && reviewState !== 'on') return PROFILES.plan;
  return PROFILES[userMode] || PROFILES.ask;
}

/** Host approval mode after profile is set.
 * @param {{ askFailsClosed?: boolean }} [opts]
 */
function hostApprovalModeFor(userMode, opts = {}) {
  const { askFailsClosed } = opts;
  if (askFailsClosed) return 'onRequest';
  if (userMode === 'auto') return 'allowAll';
  return 'onRequest';
}

/**
 * Mode shown in the UI after the host confirms settings (rule 4).
 * @param {{ profileId?: string, approvalMode?: string }} host
 */
function labelModeFromHost(host, userMode) {
  const profile = host && host.profileId;
  const approval = host && host.approvalMode;
  if (profile === PROFILES.plan) return 'plan';
  if (approval === 'allowAll') return 'auto';
  if (userMode === 'accept' || userMode === 'auto') return userMode;
  return 'ask';
}

function modeCycleOrder({ restricted, autoConfirmed }) {
  if (restricted) return ['plan'];
  const order = ['ask', 'accept', 'plan'];
  if (autoConfirmed) order.push('auto');
  return order;
}

function nextMode(current, opts) {
  const order = modeCycleOrder(opts);
  const i = order.indexOf(current);
  return order[(i < 0 ? 0 : i + 1) % order.length];
}

function approvalOnceChoice(choices) {
  if (!Array.isArray(choices)) return null;
  const allow = choices.find((c) => c && c.choiceId && c.scope === 'once'
    && !/den|abort|reject/i.test(String(c.decision || '')));
  return allow ? { choiceId: allow.choiceId } : null;
}

function denyOnceChoice(choices) {
  if (!Array.isArray(choices)) return null;
  const deny = choices.find((c) => c && c.choiceId && c.scope === 'once'
    && /den|abort|reject/i.test(String(c.decision || '')));
  return deny ? { choiceId: deny.choiceId } : null;
}

function savedDefaultMode(preferred, autoConfirmed) {
  const allowed = autoConfirmed ? MODE_IDS : MODE_IDS.filter((m) => m !== 'auto');
  return allowed.includes(preferred) ? preferred : 'ask';
}

module.exports = {
  MODE_IDS,
  PROFILES,
  MODE_LABELS,
  MODE_DESCRIPTIONS,
  AUTO_CONFIRM_DETAIL,
  SHELL_TOOL_NAMES,
  SANDBOX_SETUP_TRANSCRIPT,
  isShellTool,
  isFileEditTool,
  hostProfileFor,
  hostApprovalModeFor,
  labelModeFromHost,
  modeCycleOrder,
  nextMode,
  savedDefaultMode,
  approvalOnceChoice,
  denyOnceChoice,
};