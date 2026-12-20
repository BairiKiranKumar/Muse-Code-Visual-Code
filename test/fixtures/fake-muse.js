#!/usr/bin/env node
'use strict';
/** Minimal stdio MSP host for integration tests (F6). */
if (!process.argv.includes('serve')) process.exit(2);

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
  if (msg.method === 'initialized') return;
  if (msg.method === 'session/start') {
    result(msg.id, { session: { sessionId: SESSION, turnCount: 0 }, history: { items: [], snapshot: { state: {} } } });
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