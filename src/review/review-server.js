'use strict';
/** Loopback server the review hook calls, plus the session registry it reads. */
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');

const MAX_BODY = 20 * 1024 * 1024;

function writeAtomic(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data, { mode: 0o600 });
  fs.renameSync(tmp, file);
}

class ReviewServer {
  /**
   * @param {string} dir  directory holding the hook script; `hosts/` lives in it
   * @param {(payload, signal) => Promise<{decision: string, reason?: string}>} onReview
   */
  constructor(dir, onReview) {
    this.hostsDir = path.join(dir, 'hosts');
    this.file = path.join(this.hostsDir, `${process.pid}-${crypto.randomBytes(4).toString('hex')}.json`);
    this.onReview = onReview;
    this.token = crypto.randomBytes(32).toString('hex');
    this.sessions = new Set();
    this.server = null;
    this.port = 0;
  }

  start() {
    if (this.starting) return this.starting;
    this.starting = new Promise((resolve, reject) => {
      this.server = http.createServer((req, res) => this.handle(req, res));
      // A review can wait on a person for many minutes.
      this.server.requestTimeout = 0;
      this.server.headersTimeout = 60000;
      this.server.on('error', reject);
      this.server.listen(0, '127.0.0.1', () => {
        const addr = this.server.address();
        this.port = typeof addr === 'object' && addr ? addr.port : 0;
        this.save();
        resolve(this);
      });
    });
    return this.starting;
  }

  save() {
    if (!this.port) return;
    fs.mkdirSync(this.hostsDir, { recursive: true });
    writeAtomic(this.file, JSON.stringify({
      pid: process.pid, port: this.port, token: this.token, sessions: [...this.sessions],
    }));
  }

  addSession(sessionId) {
    if (!sessionId || this.sessions.has(sessionId)) return;
    this.sessions.add(sessionId);
    this.save();
  }

  handle(req, res) {
    const reply = (status, body) => {
      if (res.writableEnded || res.destroyed) return;
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body || {}));
    };
    const expected = `Bearer ${this.token}`;
    const given = String(req.headers.authorization || '');
    const authorized = given.length === expected.length
      && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
    // No browser may reach this: reject foreign Host names and any Origin.
    if (req.method !== 'POST' || req.url !== '/review' || req.headers.origin
      || req.headers.host !== `127.0.0.1:${this.port}` || !authorized) {
      reply(403);
      return;
    }
    const chunks = [];
    let size = 0;
    req.on('data', (d) => {
      size += d.length;
      if (size > MAX_BODY) { reply(413); req.destroy(); return; }
      chunks.push(d);
    });
    req.on('end', async () => {
      const abort = new AbortController();
      res.on('close', () => { if (!res.writableEnded) abort.abort(); });
      try {
        const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        reply(200, await this.onReview(payload, abort.signal));
      } catch (err) {
        reply(500, { error: String(err && err.message) });
      }
    });
  }

  dispose() {
    try { fs.unlinkSync(this.file); } catch {}
    if (this.server) {
      this.server.closeAllConnections();
      this.server.close();
      this.server = null;
    }
  }
}

module.exports = { ReviewServer, writeAtomic };
