#!/usr/bin/env node
'use strict';
/** Minimal stdio MSP host for integration tests (F6). */
if (!process.argv.includes('serve')) process.exit(2);

const mode = process.env.MUSE_FAKE_MODE || 'normal';
const FINGERPRINT = 'sha256:ae5eb5f0dea7d3019da71f157f9e703120d4d43648fdd367bef9d15218e21ed5';
const EPOCH = 0;
const SESSION = '00000000-0000-4000-8000-000000000001';

const readline = require('readline');
const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

function send(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

function result(id, res) {
  send({ jsonrpc: '2.0', id, result: res });
}

function error(id, message) {
  send({ jsonrpc: '2.0', id, error: { code: -32000, message } });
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
      capabilities: { experimentalApi: true },
      serverInfo: { name: 'fake-muse', version: '0.0.0-test' },
      schema: { fingerprint: FINGERPRINT, compatibilityEpoch: EPOCH },
      sandboxAvailability: 'unavailable',
    });
    if (mode === 'crash-after-init') setTimeout(() => process.exit(9), 30);
    return;
  }
  if (msg.method === 'initialized') return;
  if (msg.method === 'session/start') {
    if (mode === 'slow-session') {
      setTimeout(() => {
        result(msg.id, { session: { sessionId: SESSION, turnCount: 0 }, history: { items: [], snapshot: { state: {} } } });
      }, 65_000);
      return;
    }
    result(msg.id, { session: { sessionId: SESSION, turnCount: 0 }, history: { items: [], snapshot: { state: {} } } });
    return;
  }
  if (msg.method === 'account/read') {
    if (mode === 'signed-out') result(msg.id, { account: { signedIn: false, label: '' } });
    else result(msg.id, { account: { signedIn: true, label: 'test@example.com' } });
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
  if (msg.id != null) result(msg.id, {});
}