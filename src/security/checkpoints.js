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

const MAX_FILE = 5 * 1024 * 1024;
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_TOTAL_BYTES = 200 * 1024 * 1024;
const DIR_MODE = 0o700;
const FILE_MODE = 0o600;

const hashOf = (buffer) => (buffer === null ? 'missing' : crypto.createHash('sha256').update(buffer).digest('hex'));

function readOrNull(file) {
  try { return fs.readFileSync(file); } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

function safeId(sessionId) {
  return String(sessionId).replace(/[^\w-]/g, '_');
}

function chmodBest(file, mode) {
  try { fs.chmodSync(file, mode); } catch {}
}

function writeJson(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data), { mode: FILE_MODE });
  fs.renameSync(tmp, file);
  chmodBest(file, FILE_MODE);
}

class CheckpointStore {
  constructor(dir) {
    this.dir = dir;
    this.cache = new Map();
    fs.mkdirSync(dir, { recursive: true });
    chmodBest(dir, DIR_MODE);
  }

  legacyFile(sessionId) { return path.join(this.dir, `${safeId(sessionId)}.json`); }

  sessionDir(sessionId) { return path.join(this.dir, safeId(sessionId)); }

  metaFile(sessionId) { return path.join(this.sessionDir(sessionId), 'meta.json'); }

  recordsDir(sessionId) { return path.join(this.sessionDir(sessionId), 'records'); }

  recordFile(sessionId, toolUseId) {
    return path.join(this.recordsDir(sessionId), `${String(toolUseId).replace(/[^\w-]/g, '_')}.json`);
  }

  migrateLegacy(sessionId) {
    const legacy = this.legacyFile(sessionId);
    if (!fs.existsSync(legacy)) return;
    let parsed;
    try { parsed = JSON.parse(fs.readFileSync(legacy, 'utf8')); } catch { fs.unlinkSync(legacy); return; }
    const turns = parsed.turns && typeof parsed.turns === 'object' ? parsed.turns : {};
    const records = Array.isArray(parsed.records) ? parsed.records : [];
    fs.mkdirSync(this.recordsDir(sessionId), { recursive: true });
    chmodBest(this.sessionDir(sessionId), DIR_MODE);
    chmodBest(this.recordsDir(sessionId), DIR_MODE);
    writeJson(this.metaFile(sessionId), { turns });
    for (const record of records) {
      if (record && record.toolUseId) writeJson(this.recordFile(sessionId, record.toolUseId), record);
    }
    fs.unlinkSync(legacy);
  }

  readMeta(sessionId) {
    this.migrateLegacy(sessionId);
    try {
      const data = JSON.parse(fs.readFileSync(this.metaFile(sessionId), 'utf8'));
      return data && typeof data.turns === 'object' ? data.turns : {};
    } catch {
      return {};
    }
  }

  writeMeta(sessionId, turns) {
    fs.mkdirSync(this.recordsDir(sessionId), { recursive: true });
    chmodBest(this.sessionDir(sessionId), DIR_MODE);
    chmodBest(this.recordsDir(sessionId), DIR_MODE);
    writeJson(this.metaFile(sessionId), { turns });
  }

  listRecordFiles(sessionId) {
    const dir = this.recordsDir(sessionId);
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => path.join(dir, f));
  }

  readRecords(sessionId) {
    const records = [];
    for (const file of this.listRecordFiles(sessionId)) {
      try { records.push(JSON.parse(fs.readFileSync(file, 'utf8'))); } catch {}
    }
    records.sort((a, b) => (a.at || 0) - (b.at || 0));
    return records;
  }

  writeRecord(sessionId, record) {
    fs.mkdirSync(this.recordsDir(sessionId), { recursive: true });
    chmodBest(this.sessionDir(sessionId), DIR_MODE);
    chmodBest(this.recordsDir(sessionId), DIR_MODE);
    writeJson(this.recordFile(sessionId, record.toolUseId), record);
  }

  maybePrune() {
    this.recordsSincePrune = (this.recordsSincePrune || 0) + 1;
    if (this.recordsSincePrune >= 50) {
      this.recordsSincePrune = 0;
      this.prune();
    }
  }

  deleteRecordFile(sessionId, toolUseId) {
    try { fs.unlinkSync(this.recordFile(sessionId, toolUseId)); } catch {}
  }

  allRecordFiles() {
    const out = [];
    if (!fs.existsSync(this.dir)) return out;
    for (const entry of fs.readdirSync(this.dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const recordsDir = path.join(this.dir, entry.name, 'records');
      if (!fs.existsSync(recordsDir)) continue;
      for (const file of fs.readdirSync(recordsDir)) {
        if (!file.endsWith('.json')) continue;
        out.push(path.join(recordsDir, file));
      }
    }
    return out;
  }

  diskUsageBytes() {
    let total = 0;
    for (const file of this.allRecordFiles()) {
      try { total += fs.statSync(file).size; } catch {}
    }
    return total;
  }

  prune() {
    const cutoff = Date.now() - MAX_AGE_MS;
    const entries = [];
    for (const file of this.allRecordFiles()) {
      try {
        const stat = fs.statSync(file);
        let at = stat.mtimeMs;
        try { at = JSON.parse(fs.readFileSync(file, 'utf8')).at || at; } catch {}
        entries.push({ file, at, size: stat.size });
      } catch {}
    }
    entries.sort((a, b) => a.at - b.at);
    const removeFile = (file) => {
      try { fs.unlinkSync(file); } catch {}
    };
    for (const entry of entries) {
      if (entry.at >= cutoff) break;
      removeFile(entry.file);
    }
    let remaining = [];
    for (const file of this.allRecordFiles()) {
      try {
        const stat = fs.statSync(file);
        let at = stat.mtimeMs;
        try { at = JSON.parse(fs.readFileSync(file, 'utf8')).at || at; } catch {}
        remaining.push({ file, at, size: stat.size });
      } catch {}
    }
    remaining.sort((a, b) => a.at - b.at);
    let total = remaining.reduce((sum, e) => sum + e.size, 0);
    for (const entry of remaining) {
      if (total <= MAX_TOTAL_BYTES) break;
      removeFile(entry.file);
      total -= entry.size;
    }
    for (const cacheKey of this.cache.keys()) this.cache.delete(cacheKey);
  }

  load(sessionId) {
    if (!this.cache.has(sessionId)) {
      this.migrateLegacy(sessionId);
      this.cache.set(sessionId, { records: this.readRecords(sessionId), turns: this.readMeta(sessionId) });
    }
    return this.cache.get(sessionId);
  }

  save(sessionId) {
    const data = this.load(sessionId);
    this.writeMeta(sessionId, data.turns);
    for (const record of data.records) this.writeRecord(sessionId, record);
  }

  markTurn(sessionId, turnId, at = Date.now()) {
    const data = this.load(sessionId);
    if (!turnId || data.turns[turnId]) return;
    data.turns[turnId] = at;
    this.writeMeta(sessionId, data.turns);
  }

  record(sessionId, { toolUseId, target, at = Date.now() }) {
    const current = readOrNull(target);
    const tooBig = current !== null && current.length > MAX_FILE;
    const entry = {
      toolUseId, target, at,
      before: current === null || tooBig ? null : current.toString('base64'),
      existed: current !== null,
      skipped: tooBig,
      afterHash: null,
    };
    this.load(sessionId).records.push(entry);
    this.writeRecord(sessionId, entry);
    this.maybePrune();
  }

  settle(sessionId, toolUseId, succeeded) {
    const data = this.load(sessionId);
    const index = data.records.findIndex((r) => r.toolUseId === toolUseId && r.afterHash === null);
    if (index < 0) return;
    if (!succeeded) {
      data.records.splice(index, 1);
      this.deleteRecordFile(sessionId, toolUseId);
      return;
    }
    data.records[index].afterHash = hashOf(readOrNull(data.records[index].target));
    this.writeRecord(sessionId, data.records[index]);
  }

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

  forget(sessionId, turnId, targets) {
    const data = this.load(sessionId);
    const since = data.turns[turnId];
    if (since === undefined) return;
    const gone = new Set(targets);
    const keep = [];
    for (const record of data.records) {
      if (record.at < since || !gone.has(record.target)) keep.push(record);
      else this.deleteRecordFile(sessionId, record.toolUseId);
    }
    data.records = keep;
  }

  clone(fromId, toId, turnId, dropRecords = false) {
    const data = this.load(fromId);
    const cut = turnId ? data.turns[turnId] : undefined;
    const keep = (at) => cut === undefined || at < cut;
    const next = {
      records: data.records.filter((r) => !dropRecords || keep(r.at)).map((r) => ({ ...r })),
      turns: Object.fromEntries(Object.entries(data.turns).filter(([, at]) => keep(at))),
    };
    this.cache.set(toId, next);
    this.writeMeta(toId, next.turns);
    for (const record of next.records) this.writeRecord(toId, record);
  }

  deleteAll() {
    if (fs.existsSync(this.dir)) fs.rmSync(this.dir, { recursive: true, force: true });
    fs.mkdirSync(this.dir, { recursive: true });
    chmodBest(this.dir, DIR_MODE);
    this.cache.clear();
  }
}

module.exports = { CheckpointStore, hashOf, MAX_AGE_MS, MAX_TOTAL_BYTES };