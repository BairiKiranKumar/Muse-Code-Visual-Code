'use strict';
require('./stub-vscode');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execSync } = require('child_process');
const { CheckpointStore } = require('../src/security/checkpoints');
const { recordsForTurn } = require('../src/chat/turn-summary');

test('C6: turn summary counts match git diff --numstat in scratch repo', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muse-turn-sum-'));
  execSync('git init', { cwd: dir, stdio: 'ignore' });
  execSync('git config user.email "t@t.com"', { cwd: dir, stdio: 'ignore' });
  execSync('git config user.name "t"', { cwd: dir, stdio: 'ignore' });
  const a = path.join(dir, 'a.txt');
  const b = path.join(dir, 'b.txt');
  fs.writeFileSync(a, 'one\n');
  fs.writeFileSync(b, 'x\n');
  execSync('git add .', { cwd: dir, stdio: 'ignore' });
  execSync('git commit -m init', { cwd: dir, stdio: 'ignore' });

  fs.writeFileSync(a, 'one\ntwo\n');
  fs.writeFileSync(b, 'y\nz\n');
  const numstat = execSync('git diff --numstat', { cwd: dir, encoding: 'utf8' }).trim().split(/\n/);
  let gitAdded = 0;
  let gitRemoved = 0;
  let gitFiles = 0;
  for (const line of numstat) {
    const [add, rem] = line.split(/\s/);
    gitFiles += 1;
    gitAdded += Number(add) || 0;
    gitRemoved += Number(rem) || 0;
  }

  const storeDir = path.join(dir, 'ck');
  const host = { checkpoints: new CheckpointStore(storeDir) };
  const sessionId = 's1';
  const turnId = 'turn-1';
  host.checkpoints.markTurn(sessionId, turnId, Date.now() - 1000);
  const beforeA = Buffer.from('one\n');
  host.checkpoints.load(sessionId).records.push({
    toolUseId: 't1',
    target: a,
    at: Date.now(),
    before: beforeA.toString('base64'),
    existed: true,
    skipped: false,
    afterHash: 'filled',
  });
  host.checkpoints.load(sessionId).records[0].afterHash = require('../src/security/checkpoints').hashOf(
    Buffer.from(fs.readFileSync(a))
  );
  host.checkpoints.load(sessionId).records.push({
    toolUseId: 't2',
    target: b,
    at: Date.now(),
    before: Buffer.from('x\n').toString('base64'),
    existed: true,
    skipped: false,
    afterHash: require('../src/security/checkpoints').hashOf(Buffer.from(fs.readFileSync(b))),
  });

  const records = recordsForTurn(sessionId, turnId, host);
  assert.equal(records.length, 2);
  const { lineStats } = require('../src/review/editsim');
  let added = 0;
  let removed = 0;
  for (const r of records) {
    const before = r.existed ? Buffer.from(r.before, 'base64').toString('utf8') : '';
    const after = fs.readFileSync(r.target, 'utf8');
    const s = lineStats(before, after);
    added += s.added;
    removed += s.removed;
  }
  assert.equal(records.length, gitFiles);
  assert.equal(added, gitAdded);
  assert.equal(removed, gitRemoved);
  fs.rmSync(dir, { recursive: true, force: true });
});