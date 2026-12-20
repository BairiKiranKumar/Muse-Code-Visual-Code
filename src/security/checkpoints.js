'use strict';
/**
 * File checkpoints for rewind. Muse rewinds the conversation only, so the panel
 * keeps each file's content from before an edit and restores it on request,
 * refusing files that changed since Muse last wrote them.
 * Shell commands are not covered.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { writeAtomic } = require('../review/review-server');

const MAX_FILE = 5 * 1024 * 1024;

const hashOf = (buffer) => (buffer === null ? 'missing' : crypto.createHash('sha256').update(buffer).digest('hex'));

function readOrNull(file) {
  try { return fs.readFileSync(file); } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

class CheckpointStore {
  constructor(dir) {
    this.dir = dir;
    this.cache = new Map();
  }

  file(sessionId) { return path.join(this.dir, `${String(sessionId).replace(/[^\w-]/g, '_')}.json`); }

  load(sessionId) {
    if (!this.cache.has(sessionId)) {
      let data = null;
      try { data = JSON.parse(fs.readFileSync(this.file(sessionId), 'utf8')); } catch {}
      this.cache.set(sessionId, data && Array.isArray(data.records) ? data : { records: [], turns: {} });
    }
    return this.cache.get(sessionId);
  }

  save(sessionId) {
    fs.mkdirSync(this.dir, { recursive: true });
    writeAtomic(this.file(sessionId), JSON.stringify(this.load(sessionId)));
  }

  markTurn(sessionId, turnId, at = Date.now()) {
    const data = this.load(sessionId);
    if (!turnId || data.turns[turnId]) return;
    data.turns[turnId] = at;
    this.save(sessionId);
  }

  /** Keep the content of `target` as it is right now, before Muse writes it. */
  record(sessionId, { toolUseId, target, at = Date.now() }) {
    const current = readOrNull(target);
    const tooBig = current !== null && current.length > MAX_FILE;
    this.load(sessionId).records.push({
      toolUseId, target, at,
      before: current === null || tooBig ? null : current.toString('base64'),
      existed: current !== null,
      skipped: tooBig,
      afterHash: null,
    });
    this.save(sessionId);
  }

  /** Call when the write finished: remember what Muse left, or drop a failed one. */
  settle(sessionId, toolUseId, succeeded) {
    const data = this.load(sessionId);
    const index = data.records.findIndex((r) => r.toolUseId === toolUseId && r.afterHash === null);
    if (index < 0) return;
    if (!succeeded) data.records.splice(index, 1);
    else data.records[index].afterHash = hashOf(readOrNull(data.records[index].target));
    this.save(sessionId);
  }

  /** What restoring to the start of `turnId` would do, one entry per file. */
  plan(sessionId, turnId) {
    const data = this.load(sessionId);
    const since = data.turns[turnId];
    if (since === undefined) return [];
    const files = new Map();
    for (const record of data.records) {
      if (record.at < since) continue;
      const entry = files.get(record.target);
      if (entry) entry.last = record;
      else files.set(record.target, { first: record, last: record });
    }
    return [...files.entries()].map(([target, { first, last }]) => {
      const current = readOrNull(target);
      const before = first.existed && !first.skipped ? Buffer.from(first.before, 'base64') : null;
      let status = 'restore';
      if (first.skipped) status = 'unavailable';
      else if (hashOf(current) === hashOf(before)) status = 'unchanged';
      else if (hashOf(current) !== last.afterHash) status = 'conflict';
      return { target, status, before };
    });
  }

  apply(plan, includeConflicts = false) {
    const restored = [];
    for (const { target, status, before } of plan) {
      if (status !== 'restore' && !(includeConflicts && status === 'conflict')) continue;
      if (before === null) fs.rmSync(target, { force: true });
      else {
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, before);
      }
      restored.push(target);
    }
    return restored;
  }

  /** Drop records of files already restored to the start of `turnId`. */
  forget(sessionId, turnId, targets) {
    const data = this.load(sessionId);
    const since = data.turns[turnId];
    if (since === undefined) return;
    const gone = new Set(targets);
    data.records = data.records.filter((r) => r.at < since || !gone.has(r.target));
    this.save(sessionId);
  }

  /**
   * Carry history into a rewound or forked session. Turns from `turnId` on no
   * longer exist there; their file records stay, because the files are still
   * changed, unless `dropRecords` says they were restored.
   */
  clone(fromId, toId, turnId, dropRecords = false) {
    const data = this.load(fromId);
    const cut = turnId ? data.turns[turnId] : undefined;
    const keep = (at) => cut === undefined || at < cut;
    this.cache.set(toId, {
      records: data.records.filter((r) => !dropRecords || keep(r.at)).map((r) => ({ ...r })),
      turns: Object.fromEntries(Object.entries(data.turns).filter(([, at]) => keep(at))),
    });
    this.save(toId);
  }
}

module.exports = { CheckpointStore, hashOf };
