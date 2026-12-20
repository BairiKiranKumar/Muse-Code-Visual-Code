'use strict';
const crypto = require('crypto');
const fmt = require('../shared/format');
const { executable, workspaceRoot } = require('./config');
const cli = require('./cli');
const { requestTimeout, REQUEST_MS } = require('./connection');

const USAGE_KEY = 'museCode.usageRemembered';

function accountHash(label) {
  return crypto.createHash('sha256').update(String(label || '')).digest('hex').slice(0, 16);
}

function loadRememberedUsage() {
  const snap = this.context.globalState.get(USAGE_KEY);
  if (!snap || typeof snap !== 'object') return null;
  return snap;
}

function clearRememberedUsage() {
  return this.context.globalState.update(USAGE_KEY, undefined);
}

function applyRememberedUsage() {
  const snap = this.loadRememberedUsage();
  if (!snap || !snap.usage) return;
  const usage = { ...snap.usage, observedAtMs: snap.observedAtMs, remembered: true };
  this.usage = usage;
  this.usageRememberedAt = snap.observedAtMs;
  this.broadcastUsage();
}

function rememberUsage(usage, accountLabel) {
  if (!usage) return;
  const observedAtMs = Number(usage.observedAtMs) || Date.now();
  const payload = {
    usage: { ...usage, observedAtMs },
    observedAtMs,
    accountHash: accountHash(accountLabel),
  };
  return this.context.globalState.update(USAGE_KEY, payload);
}

async function refreshUsageForHostStart(client, accountLabel) {
  if (this.usageRefreshDone) return;
  this.usageRefreshDone = true;
  let usage = null;
  let reason = '';
  let rateLimited = false;
  try {
    const refreshed = await requestTimeout(client.request('usage/refresh', {}), REQUEST_MS, 'usage/refresh timed out');
    usage = refreshed && refreshed.usage;
    reason = refreshed && refreshed.reason ? String(refreshed.reason) : '';
    if (!usage && /rate/i.test(reason)) rateLimited = true;
  } catch (err) {
    reason = err.message || 'refresh failed';
    if (/rate/i.test(reason)) rateLimited = true;
  }
  if (!usage) {
    try {
      const read = await requestTimeout(client.readUsage(), REQUEST_MS, 'usage/read timed out');
      usage = read && read.usage;
      if (read && read.reason) reason = String(read.reason);
    } catch (err) {
      if (!reason) reason = err.message || '';
    }
  }
  if (!usage && (rateLimited || reason)) {
    const cliUsage = await this.fetchCliUsage();
    if (cliUsage) usage = cliUsage;
    else if (!reason) reason = 'server_sent_no_usage';
  }
  if (usage) {
    const merged = { ...usage, observedAtMs: Number(usage.observedAtMs) || Date.now() };
    if (reason && !merged.loadReason) merged.loadReason = reason;
    this.setUsage(merged, accountLabel);
    return;
  }
  this.usageLoadReason = reason || 'server_sent_no_usage';
  this.broadcastUsage();
}

function setUsage(usage, accountLabel) {
  const observedAtMs = Number(usage && usage.observedAtMs) || Date.now();
  const next = usage ? { ...usage, observedAtMs } : null;
  const prevHash = this.accountHash;
  if (accountLabel != null) {
    this.accountHash = accountHash(accountLabel);
    if (prevHash && prevHash !== this.accountHash) {
      this.clearRememberedUsage().catch(() => {});
    }
  }
  this.usage = next;
  this.usageRememberedAt = 0;
  if (next) {
    this.rememberUsage(next, accountLabel || '').catch(() => {});
  }
  this.broadcastUsage();
}

function broadcastUsage() {
  const view = fmt.usageViewModel(this.usage, {
    rememberedAtMs: this.usageRememberedAt,
    loadReason: this.usageLoadReason,
    failed: this.connectionState === 'failed' && !this.usage,
    loading: this.connectionState === 'starting' && !this.usage && !this.usageRememberedAt,
    connectionState: this.connectionState,
  });
  this.broadcast({
    type: 'usage',
    rows: view.rows,
    tier: view.tierName,
    view,
  });
  if (this.onUsage) this.onUsage();
}

async function fetchCliUsage() {
  this.usageFetch = this.usageFetch || cli.runCapture(executable(), ['usage', '--json'], workspaceRoot(), 8000)
    .then((r) => {
      if (r.code !== 0) return null;
      const parsed = fmt.parseCliUsage(r.stdout);
      if (parsed && r.stdout) {
        try {
          const root = JSON.parse(r.stdout.trim().split('\n').pop());
          if (root && root.reason) parsed.cliReason = String(root.reason);
        } catch { /* optional */ }
      }
      return parsed;
    })
    .finally(() => { this.usageFetch = null; });
  return this.usageFetch;
}

function onUsageChanged(params) {
  const usage = (params && params.usage) || params;
  if (!usage) return;
  const merged = { ...usage, observedAtMs: Number(usage.observedAtMs) || Date.now() };
  this.setUsage(merged);
  this.scheduleUsageWindowRefresh(merged);
}

function scheduleUsageWindowRefresh(usage) {
  const now = Date.now();
  const candidates = [];
  if (usage && usage.window && usage.window.resetsAtMs) candidates.push(Number(usage.window.resetsAtMs));
  if (usage && usage.weekly && usage.weekly.resetsAtMs) candidates.push(Number(usage.weekly.resetsAtMs));
  const next = candidates.filter((t) => t > now).sort((a, b) => a - b)[0];
  if (this.usageResetTimer) clearTimeout(this.usageResetTimer);
  if (!next || !this.client) return;
  const wait = Math.min(Math.max(next - now + 500, 60_000), 24 * 3600_000);
  this.usageResetTimer = setTimeout(() => {
    this.usageRefreshDone = false;
    if (this.client) {
      this.refreshUsageForHostStart(this.client, '').catch(() => {});
    }
  }, wait);
}

module.exports = {
  USAGE_KEY,
  accountHash,
  loadRememberedUsage,
  clearRememberedUsage,
  applyRememberedUsage,
  rememberUsage,
  refreshUsageForHostStart,
  setUsage,
  broadcastUsage,
  fetchCliUsage,
  onUsageChanged,
  scheduleUsageWindowRefresh,
};