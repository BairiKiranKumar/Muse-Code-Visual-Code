'use strict';
/**
 * Muse `PreToolUse` hook: holds a file write until the VS Code panel approves it.
 *
 * Muse treats a crashed or timed-out hook as "allow", so this script fails closed
 * itself: once the session is known to belong to the panel, every error exits 2
 * (block) and it denies on its own deadline, well inside the hook timeout.
 * Sessions the panel does not own (a terminal `muse`) exit 0 untouched.
 */
const fs = require('fs');
const http = require('http');
const path = require('path');

const HOSTS_DIR = path.join(__dirname, 'hosts');
const DEADLINE_MS = Number(process.env.MUSE_CODE_HOOK_DEADLINE_MS) || 29 * 60 * 1000;

function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (err) { return err.code === 'EPERM'; }
}

/** Live panel windows that own this session. Stale registry files are removed. */
function ownersOf(sessionId, raw) {
  let names = [];
  try { names = fs.readdirSync(HOSTS_DIR).filter((n) => n.endsWith('.json')); } catch { return []; }
  const owners = [];
  for (const name of names) {
    const file = path.join(HOSTS_DIR, name);
    let host;
    try { host = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { continue; }
    const ids = Array.isArray(host.sessions) ? host.sessions : [];
    // An unreadable payload still counts as ours when it names one of our sessions.
    const owns = sessionId ? ids.includes(sessionId) : ids.some((id) => raw.includes(id));
    if (!owns) continue;
    if (alive(host.pid)) owners.push(host);
    else { try { fs.unlinkSync(file); } catch {} }
  }
  return owners;
}

function ask(host, raw) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port: host.port,
      method: 'POST',
      path: '/review',
      headers: {
        authorization: `Bearer ${host.token}`,
        'content-type': 'application/json',
        'content-length': Buffer.byteLength(raw),
      },
    }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { body += d; });
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(new Error(`panel answered ${res.statusCode}`));
        try { resolve(JSON.parse(body)); } catch (err) { reject(err); }
      });
    });
    req.on('error', reject);
    req.end(raw);
  });
}

function deny(reason) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: reason,
    },
  }), () => process.exit(0));
}

function block(message) {
  process.stderr.write(`Muse review hook blocked this edit: ${message}\n`, () => process.exit(2));
}

function main(raw) {
  let payload = null;
  try { payload = JSON.parse(raw); } catch {}
  const owners = ownersOf(payload && payload.session_id, raw);
  if (!owners.length) return process.exit(0);
  if (!payload) return block('the hook input could not be read.');

  const timer = setTimeout(
    () => deny('The edit was not reviewed in time. Ask the user before trying again.'),
    DEADLINE_MS
  );
  ask(owners[0], raw).then((answer) => {
    clearTimeout(timer);
    if (answer && answer.decision === 'allow') return process.exit(0);
    if (answer && answer.decision === 'deny') return deny(answer.reason || 'The user rejected this edit.');
    return block('the panel sent no decision.');
  }).catch((err) => block(`the VS Code panel could not be reached (${err.message}).`));
  return undefined;
}

let input = '';
process.on('uncaughtException', (err) => block(err.message));
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => main(input));
