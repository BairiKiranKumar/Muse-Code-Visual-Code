#!/usr/bin/env node
'use strict';
/** Minimal stdio MSP host for integration tests (F6+). Supports permission mode scripting. */
if (!process.argv.includes('serve')) process.exit(2);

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

function runScript(clientId) {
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

rl.on('line', (line) => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  if (msg.method === 'initialize') {
    result(msg.id, {
      protocolVersion: '2024-11-05',
      capabilities: { experimentalApi: true },
      serverInfo: { name: 'fake-muse', version: '0.0.0-test' },
      schema: { fingerprint: FINGERPRINT, compatibilityEpoch: EPOCH },
      sandboxAvailability: 'unavailable',
    });
    return;
  }
  if (msg.method === 'initialized') {
    runScript();
    return;
  }
  if (msg.method === 'session/start') {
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
  if (msg.method === 'account/read') {
    result(msg.id, { account: { signedIn: true, label: 'test' } });
    return;
  }
  if (msg.method === 'usage/read' || msg.method === 'usage/refresh') {
    result(msg.id, { usage: { tier: 'test', tierName: 'Test' } });
    return;
  }
  if (msg.method === 'model/list') {
    result(msg.id, { models: [] });
    return;
  }
  if (msg.id != null) result(msg.id, {});
});