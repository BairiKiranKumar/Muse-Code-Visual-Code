#!/usr/bin/env node
'use strict';
/** Minimal stdio MSP host for integration tests (F6+). Supports permission mode scripting. */
if (!process.argv.includes('serve')) process.exit(2);

const mode = process.env.MUSE_FAKE_MODE || 'normal';
let accountSignedIn = mode !== 'signed-out';
let loginStarted = false;
const FINGERPRINT = 'sha256:ae5eb5f0dea7d3019da71f157f9e703120d4d43648fdd367bef9d15218e21ed5';
const EPOCH = 0;
const SESSION = '00000000-0000-4000-8000-000000000001';

const readline = require('readline');
const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

const sessions = new Map();
function sessionState(id) {
  if (!sessions.has(id)) {
    sessions.set(id, {
      sessionId: id,
      profileId: ':ask-me',
      approvalMode: 'onRequest',
      turnCount: 0,
      pendingApprovals: [],
    });
  }
  return sessions.get(id);
}

function send(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

function result(id, res) {
  send({ jsonrpc: '2.0', id, result: res });
}

function notification(method, params) {
  send({ jsonrpc: '2.0', method, params });
}

function error(id, message) {
  send({ jsonrpc: '2.0', id, error: { code: -32000, message } });
}

/** Test driver: MUSE_FAKE_SCRIPT=/path/to.jsonl reads timed approval pushes. */
function loadScript() {
  const file = process.env.MUSE_FAKE_SCRIPT;
  if (!file) return [];
  try {
    const fs = require('fs');
    return fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
  } catch { return []; }
}

const script = loadScript();
let scriptTimer = null;

function runScript() {
  if (!script.length || scriptTimer) return;
  let i = 0;
  scriptTimer = setInterval(() => {
    if (i >= script.length) { clearInterval(scriptTimer); return; }
    const step = script[i];
    i += 1;
    if (step.notify === 'approval/request') {
      notification('approval/request', { ...step.params, sessionId: SESSION });
    }
  }, Number(process.env.MUSE_FAKE_SCRIPT_MS) || 5);
}

if (mode === 'crash-after-init') {
  process.on('exit', () => {});
  setTimeout(() => process.exit(9), 50);
}

rl.on('line', (line) => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  if (mode === 'hang') return;
  if (mode === 'slow' && msg.method && msg.method !== 'initialize') {
    setTimeout(() => handle(msg), 25_000);
    return;
  }
  if (mode === 'malformed' && msg.id != null) {
    process.stdout.write('{ not json\n');
    return;
  }
  handle(msg);
});

function handle(msg) {
  if (msg.method === 'initialize') {
    result(msg.id, {
      protocolVersion: '2024-11-05',
      capabilities: { experimentalApi: true, granted: ['userShell', 'sessionMcp'] },
      serverInfo: { name: 'fake-muse', version: '0.0.0-test' },
      schema: { fingerprint: FINGERPRINT, compatibilityEpoch: EPOCH },
      sandboxAvailability: 'unavailable',
    });
    if (mode === 'crash-after-init') setTimeout(() => process.exit(9), 30);
    return;
  }
  if (msg.method === 'initialized') {
    runScript();
    return;
  }
  if (msg.method === 'session/start') {
    if (mode === 'slow-session') {
      setTimeout(() => {
        const st = sessionState(SESSION);
        result(msg.id, {
          session: { sessionId: SESSION, turnCount: st.turnCount },
          history: { items: [], snapshot: { state: {} } },
        });
      }, 65_000);
      return;
    }
    const st = sessionState(SESSION);
    result(msg.id, {
      session: { sessionId: SESSION, turnCount: st.turnCount },
      history: { items: [], snapshot: { state: {} } },
    });
    return;
  }
  if (msg.method === 'session/resume') {
    const id = (msg.params && msg.params.sessionId) || SESSION;
    const st = sessionState(id);
    result(msg.id, {
      session: { sessionId: id, turnCount: st.turnCount },
      history: { items: [], snapshot: { state: {} } },
    });
    return;
  }
  if (msg.method === 'session/read') {
    const id = (msg.params && msg.params.sessionId) || SESSION;
    const st = sessionState(id);
    result(msg.id, {
      session: { sessionId: id },
      permissionState: { profileId: st.profileId, axes: { approval: 'onRequest' } },
      approvalMode: { mode: st.approvalMode },
    });
    return;
  }
  if (msg.method === 'session/setPermissionProfile') {
    const id = (msg.params && msg.params.sessionId) || SESSION;
    const st = sessionState(id);
    st.profileId = msg.params.profileId;
    result(msg.id, { profileId: st.profileId });
    return;
  }
  if (msg.method === 'session/setApprovalMode') {
    const id = (msg.params && msg.params.sessionId) || SESSION;
    const st = sessionState(id);
    st.approvalMode = msg.params.mode;
    result(msg.id, { mode: st.approvalMode });
    return;
  }
  if (msg.method === 'account/loginStart') {
    loginStarted = true;
    result(msg.id, {
      verificationUrl: 'https://example.com/device',
      userCode: 'ABCD-1234',
    });
    if (process.env.MUSE_FAKE_AUTO_LOGIN === '1') {
      setTimeout(() => {
        accountSignedIn = true;
        notification('account/loginCompleted', { outcome: 'granted' });
        notification('account/changed', { state: 'accountLogin', label: 'test@example.com' });
      }, 20);
    }
    return;
  }
  if (msg.method === 'account/logout') {
    accountSignedIn = false;
    result(msg.id, {});
    notification('account/changed', { state: 'loggedOut', label: '' });
    return;
  }
  if (msg.method === 'account/read') {
    if (!accountSignedIn) result(msg.id, { state: 'loggedOut', label: '' });
    else result(msg.id, { state: 'accountLogin', label: 'test@example.com' });
    return;
  }
  if (msg.method === 'usage/refresh') {
    if (mode === 'usage-rate-limit') {
      result(msg.id, { reason: 'rate-limited on this host' });
      return;
    }
    if (mode === 'usage-no-figures') {
      result(msg.id, { tierName: 'Test Plan', reason: 'server_sent_no_usage' });
      return;
    }
    if (mode === 'usage-no-sub') {
      result(msg.id, { reason: 'no_subscription' });
      return;
    }
    result(msg.id, {
      usage: {
        tierName: 'Test Plan',
        observedAtMs: Date.now(),
        window: { usedPercent: 12, resetsAtMs: Date.now() + 3_600_000, windowDurationMins: 300 },
      },
    });
    return;
  }
  if (msg.method === 'usage/read') {
    result(msg.id, { usage: { tierName: 'Test Plan', window: { usedPercent: 5, resetsAtMs: Date.now() + 3_600_000, windowDurationMins: 300 } } });
    return;
  }
  if (msg.method === 'model/list') {
    result(msg.id, { models: [{ modelId: 'echo', isDefault: true }] });
    return;
  }
  if (msg.method === 'mcpServer/list') {
    result(msg.id, { servers: [{ name: 'demo', transport: 'stdio', source: 'settings', oauth: { state: 'needsLogin' } }] });
    return;
  }
  if (msg.method === 'session/userShell') {
    const itemId = `shell-${Date.now()}`;
    result(msg.id, { commandId: msg.params.commandId, status: 'accepted' });
    notification('item/started', { sessionId: msg.params.sessionId, item: { itemId, kind: 'userShell', commandText: msg.params.commandText, status: 'running' } });
    setTimeout(() => {
      notification('item/completed', {
        sessionId: msg.params.sessionId,
        item: {
          itemId, kind: 'userShell', commandText: msg.params.commandText, status: 'completed', visibleOutput: 'ok\n',
        },
      });
    }, 5);
    return;
  }
  if (msg.method === 'session/sideChat') {
    const sideId = '00000000-0000-4000-8000-000000000099';
    result(msg.id, {
      session: { sessionId: sideId, sideFrom: { sessionId: msg.params.sessionId, commandId: msg.params.commandId, cutCursor: 'x' } },
      history: { items: [], snapshot: { state: {} } },
      viewCursor: '0',
      pendingRequests: [],
    });
    return;
  }
  if (msg.id != null) result(msg.id, {});
}