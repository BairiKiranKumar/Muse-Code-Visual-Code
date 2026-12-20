'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { CheckpointStore } = require('../src/security/checkpoints');

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'muse-cp-'));

test('B19: prunes records older than 30 days (oldest first)', () => {
  const dir = temp();
  const store = new CheckpointStore(dir);
  const target = path.join(dir, 'f.txt');
  fs.writeFileSync(target, 'x');
  const old = Date.now() - (31 * 24 * 60 * 60 * 1000);
  store.markTurn('s', 't0', old);
  store.record('s', { toolUseId: 'old', target, at: old + 1 });
  store.settle('s', 'old', true);
  store.markTurn('s', 't1', Date.now());
  store.record('s', { toolUseId: 'new', target, at: Date.now() });
  store.settle('s', 'new', true);
  store.prune();
  const records = store.load('s').records;
  assert.equal(records.length, 1);
  assert.equal(records[0].toolUseId, 'new');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('B19: prunes oldest records when total size exceeds 200 MB', () => {
  const dir = temp();
  const store = new CheckpointStore(dir);
  fs.mkdirSync(store.recordsDir('s'), { recursive: true });
  const blob = 'x'.repeat(4 * 1024 * 1024);
  const base = Date.now();
  for (let i = 0; i < 55; i += 1) {
    const file = store.recordFile('s', `r${i}`);
    fs.writeFileSync(file, JSON.stringify({
      toolUseId: `r${i}`, target: path.join(dir, `f-${i}.txt`), at: base + i,
      before: blob, existed: true, skipped: false, afterHash: 'deadbeef',
    }), { mode: 0o600 });
  }
  store.prune();
  const remaining = store.readRecords('s');
  assert.ok(remaining.length < 55);
  assert.ok(remaining.length > 0);
  assert.ok(store.diskUsageBytes() <= 200 * 1024 * 1024);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('B19: 200 sequential writes do not slow down materially', () => {
  const dir = temp();
  const store = new CheckpointStore(dir);
  const target = path.join(dir, 'f.txt');
  fs.writeFileSync(target, 'v0');
  const times = [];
  for (let i = 0; i < 200; i += 1) {
    const start = process.hrtime.bigint();
    store.record('perf', { toolUseId: `id-${i}`, target, at: Date.now() + i });
    store.settle('perf', `id-${i}`, true);
    times.push(Number(process.hrtime.bigint() - start) / 1e6);
  }
  const avg = (slice) => slice.reduce((a, b) => a + b, 0) / slice.length;
  const early = avg(times.slice(5, 45));
  const late = avg(times.slice(155, 195));
  assert.ok(late < early * 6 + 15, `late=${late.toFixed(2)}ms early=${early.toFixed(2)}ms`);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('B19: migrates legacy single-file checkpoints', () => {
  const dir = temp();
  const legacy = path.join(dir, 'legacy_session.json');
  fs.writeFileSync(legacy, JSON.stringify({
    records: [{ toolUseId: '1', target: 'a', at: 1, before: null, existed: false, skipped: false, afterHash: 'h' }],
    turns: { t1: 1 },
  }));
  const store = new CheckpointStore(dir);
  const data = store.load('legacy_session');
  assert.equal(data.records.length, 1);
  assert.equal(data.turns.t1, 1);
  assert.equal(fs.existsSync(legacy), false);
  fs.rmSync(dir, { recursive: true, force: true });
});