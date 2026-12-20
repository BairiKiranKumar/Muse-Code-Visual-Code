'use strict';
// @ts-nocheck
const cli = require('./cli');
const { config, executable, hasWorkspace, workspaceRoot } = require('./config');

const HOST_START_MS = Number(process.env.MUSE_TEST_HOST_START_MS) || 20_000;
const SESSION_OPEN_MS = 60_000;
const REQUEST_MS = 15_000;
const RETRY_MS = [1000, 3000, 10_000];
const HEALTHY_MS = 5 * 60 * 1000;
const SLOW_CONNECT_MS = 8000;
const MIN_CLI_VERSION = '1.0.0';

function parseSemver(text) {
  const m = String(text || '').match(/(\d+)\.(\d+)\.(\d+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

function semverGte(found, required) {
  const a = parseSemver(found);
  const b = parseSemver(required);
  if (!a || !b) return true;
  for (let i = 0; i < 3; i++) {
    if (a[i] > b[i]) return true;
    if (a[i] < b[i]) return false;
  }
  return true;
}

/** @param {unknown} result account/read payload (AccountState or legacy nested shape) */
function accountReadLabel(result) {
  if (!result || typeof result !== 'object') return '';
  const row = /** @type {{ label?: string, account?: { label?: string } }} */ (result);
  if (typeof row.label === 'string') return row.label;
  const nested = row.account;
  return nested && typeof nested.label === 'string' ? nested.label : '';
}

/** @param {unknown} result account/read payload */
function isAccountSignedIn(result) {
  if (!result || typeof result !== 'object') return false;
  const row = /** @type {{ state?: string, account?: { signedIn?: boolean } }} */ (result);
  if (typeof row.state === 'string') return row.state !== 'loggedOut';
  const nested = row.account;
  if (nested && typeof nested.signedIn === 'boolean') return nested.signedIn;
  return false;
}

function classifyError(err) {
  /** @type {{ code?: string, message?: string }} */
  const e = err && typeof err === 'object' ? err : {};
  const code = e.code;
  const message = String(e.message || err || '');
  if (code === 'CLI_MISSING' || /ENOENT|not found|no muse host found/i.test(message)) return 'cliMissing';
  if (code === 'CLI_TOO_OLD') return 'cliTooOld';
  if (code === 'SIGNED_OUT' || code === 'AUTH') return 'signedOut';
  if (code === 'HOST_TIMEOUT' || code === 'HOST_START_TIMEOUT') return 'failed';
  return 'failed';
}

async function requestTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      /** @type {Error & { code?: string }} */
      const err = new Error(label || 'Request timed out');
      err.code = 'HOST_TIMEOUT';
      reject(err);
    }, ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function checkCliAvailable() {
  const exe = executable();
  const r = await cli.runCapture(exe, ['--version'], workspaceRoot(), REQUEST_MS);
  if (r.code !== 0) {
    /** @type {Error & { code?: string }} */
    const err = new Error(r.stderr.trim() || 'Muse CLI was not found.');
    err.code = 'CLI_MISSING';
    throw err;
  }
  const line = (r.stdout || r.stderr).trim().split('\n')[0];
  const found = line.replace(/^[^\d]*/, '').trim();
  if (!semverGte(found, MIN_CLI_VERSION)) {
    /** @type {Error & { code?: string, cliFound?: string, cliRequired?: string }} */
    const err = new Error('Muse CLI is too old.');
    err.code = 'CLI_TOO_OLD';
    err.cliFound = found;
    err.cliRequired = MIN_CLI_VERSION;
    throw err;
  }
  return found;
}

function setConnectionState(state, extra = {}) {
  const prev = this.connectionState;
  this.connectionState = state;
  this.connectionDetail = extra;
  if (state === 'ready') {
    this.lastHealthyAt = Date.now();
    this.reconnectAttempt = 0;
  }
  const payload = {
    type: 'connection',
    state,
    slowConnect: Boolean(extra.slowConnect),
    message: extra.message || '',
    cliFound: extra.cliFound,
    cliRequired: extra.cliRequired,
    failureReason: extra.failureReason || '',
  };
  this.broadcast(payload);
  if (this.onUsage) this.onUsage();
  if (prev !== state && state === 'ready') this.flushOutboundQueues();
}

function connectionAcceptsQueue() {
  return this.connectionState === 'starting' || this.connectionState === 'reconnecting';
}

function isConnectionReady() {
  return this.connectionState === 'ready' && Boolean(this.client);
}

async function runStartupConnect(options = {}) {
  if (!options.force && !config().get('connectOnStartup', true)) return;
  if (this.startupTask) return this.startupTask;
  this.startupTask = startupConnectInner.call(this).finally(() => { this.startupTask = null; });
  return this.startupTask;
}

async function startupConnectInner() {
  this.setConnectionState('starting');
  const slowTimer = setTimeout(() => {
    if (this.connectionState === 'starting') {
      this.setConnectionState('starting', {
        slowConnect: true,
        message: 'Still connecting. The first start can take a little longer.',
      });
    }
  }, SLOW_CONNECT_MS);
  try {
    const cliVersion = await checkCliAvailable.call(this);
    this.cliVersion = cliVersion;
    await requestTimeout(this.ensureClient(true), HOST_START_MS, 'Host start timed out');
    const client = this.client;
    const account = await requestTimeout(client.request('account/read', {}), REQUEST_MS, 'account/read timed out');
    const signedIn = isAccountSignedIn(account);
    const label = accountReadLabel(account);
    if (!signedIn) {
      /** @type {Error & { code?: string }} */
      const err = new Error('Not signed in');
      err.code = 'SIGNED_OUT';
      throw err;
    }
    await this.refreshUsageForHostStart(client, label);
    await requestTimeout(client.request('model/list', {}), REQUEST_MS, 'model/list timed out').catch(() => {});
    clearTimeout(slowTimer);
    this.setConnectionState('ready');
    await this.startSessionsAfterConnect();
  } catch (err) {
    clearTimeout(slowTimer);
    const kind = classifyError(err);
    if (kind === 'cliMissing') this.setConnectionState('cliMissing');
    else if (kind === 'cliTooOld') {
      /** @type {{ cliFound?: string, cliRequired?: string }} */
      const detail = err && typeof err === 'object' ? err : {};
      this.setConnectionState('cliTooOld', { cliFound: detail.cliFound, cliRequired: detail.cliRequired || MIN_CLI_VERSION });
    } else if (kind === 'signedOut') this.setConnectionState('signedOut');
    else this.setConnectionState('failed', { failureReason: String(err.message || err) });
    this.connectError = err;
    this.lastConnectFailure = Date.now();
    throw err;
  }
}

async function startSessionsAfterConnect() {
  if (!hasWorkspace()) return;
  const tasks = [];
  for (const c of this.controllers) {
    if (!c.webview) continue;
    tasks.push(c.ensureSessionAfterHostReady().catch((err) => c.connectFailed(err)));
  }
  if (!tasks.length && this.active && typeof this.active.ensureSessionAfterHostReady === 'function') {
    await this.active.ensureSessionAfterHostReady().catch((err) => this.active.connectFailed(err));
  }
  await Promise.all(tasks);
}

function flushOutboundQueues() {
  for (const c of this.controllers) {
    if (typeof c.flushSendQueue === 'function') c.flushSendQueue().catch(() => {});
  }
}

async function retryConnection() {
  this.lastConnectFailure = 0;
  this.connectError = null;
  this.setConnectionState('starting');
  return this.runStartupConnect();
}

async function onHostProcessEnded(wasRunningTurn) {
  if (!this.client) return;
  this.client = null;
  const healthyFor = Date.now() - (this.lastHealthyAt || 0);
  if (healthyFor >= HEALTHY_MS) this.reconnectAttempt = 0;
  if (this.reconnectAttempt >= RETRY_MS.length) {
    this.setConnectionState('failed', { failureReason: 'Muse stopped and could not reconnect.' });
    for (const c of this.controllers) c.onHostStoppedMidTurn(wasRunningTurn);
    return;
  }
  const delay = RETRY_MS[this.reconnectAttempt];
  this.reconnectAttempt += 1;
  this.setConnectionState('reconnecting');
  await new Promise((r) => setTimeout(r, delay));
  try {
    await this.runStartupConnect();
  } catch {
    await this.onHostProcessEnded(wasRunningTurn);
  }
}

async function recheckEnvironment() {
  if (this.connectionState === 'ready') return;
  this.lastConnectFailure = 0;
  try {
    await this.runStartupConnect();
  } catch { /* state already set */ }
}

module.exports = {
  HOST_START_MS,
  SESSION_OPEN_MS,
  REQUEST_MS,
  MIN_CLI_VERSION,
  parseSemver,
  semverGte,
  accountReadLabel,
  isAccountSignedIn,
  classifyError,
  requestTimeout,
  checkCliAvailable,
  setConnectionState,
  connectionAcceptsQueue,
  isConnectionReady,
  runStartupConnect,
  startSessionsAfterConnect,
  flushOutboundQueues,
  retryConnection,
  onHostProcessEnded,
  recheckEnvironment,
};