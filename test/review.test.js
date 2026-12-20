'use strict';
/** The hook script and the review server, run the way Muse runs them. */
const test = require('node:test');
const assert = require('node:assert/strict');
const cp = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const hooks = require('../src/security/hooks');
const { ReviewServer } = require('../src/review/review-server');

const SCRIPT = path.join(__dirname, '..', 'hook', 'review-hook.js');
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'muse code test '));

function install(dir) {
  return hooks.writeHookFiles({ dir, scriptSource: SCRIPT, runtime: process.execPath });
}

function runHook(dir, input, env = {}) {
  return new Promise((resolve) => {
    const child = cp.spawn(process.execPath, [path.join(dir, 'review-hook.js')], { env: { ...process.env, ...env } });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('close', (code) => resolve({ code, stdout, stderr }));
    child.stdin.end(typeof input === 'string' ? input : JSON.stringify(input));
  });
}

const call = (session) => ({ session_id: session, tool_name: 'write_file', tool_input: { path: 'a.txt', content: 'x' }, cwd: '.' });
const decisionOf = (stdout) => JSON.parse(stdout).hookSpecificOutput;

async function withServer(onReview, run) {
  const dir = temp();
  install(dir);
  const server = new ReviewServer(dir, onReview);
  await server.start();
  server.addSession('mine');
  try { await run(dir, server); }
  finally {
    server.dispose();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('hook: a session the panel does not own passes untouched', async () => {
  await withServer(async () => { throw new Error('must not be asked'); }, async (dir) => {
    const r = await runHook(dir, call('a-terminal-session'));
    assert.deepEqual([r.code, r.stdout], [0, '']);
  });
});

test('hook: allow exits silently and the panel sees the tool input', async () => {
  let seen;
  await withServer(async (payload) => { seen = payload; return { decision: 'allow' }; }, async (dir) => {
    const r = await runHook(dir, call('mine'));
    assert.deepEqual([r.code, r.stdout], [0, '']);
    assert.equal(seen.tool_input.content, 'x');
  });
});

test('hook: deny carries the reason back to the model', async () => {
  await withServer(async () => ({ decision: 'deny', reason: 'use tabs' }), async (dir) => {
    const out = decisionOf((await runHook(dir, call('mine'))).stdout);
    assert.equal(out.permissionDecision, 'deny');
    assert.equal(out.permissionDecisionReason, 'use tabs');
  });
});

test('hook: fails closed when the panel errors or answers nonsense', async () => {
  await withServer(async () => { throw new Error('boom'); }, async (dir) => {
    assert.equal((await runHook(dir, call('mine'))).code, 2);
  });
  await withServer(async () => ({}), async (dir) => {
    assert.equal((await runHook(dir, call('mine'))).code, 2);
  });
});

test('hook: fails closed when a live panel is unreachable, or its input is unreadable', async () => {
  await withServer(async () => ({ decision: 'allow' }), async (dir, server) => {
    assert.equal((await runHook(dir, 'not json but names mine')).code, 2);
    server.server.closeAllConnections();
    server.server.close();
    assert.equal((await runHook(dir, call('mine'))).code, 2);
  });
});

test('hook: denies on its own deadline instead of timing out', async () => {
  await withServer(() => new Promise(() => {}), async (dir) => {
    const r = await runHook(dir, call('mine'), { MUSE_CODE_HOOK_DEADLINE_MS: '300' });
    assert.equal(r.code, 0);
    assert.equal(decisionOf(r.stdout).permissionDecision, 'deny');
  });
});

test('hook: a registry left by a dead window is ignored and removed', async () => {
  const dir = temp();
  install(dir);
  const stale = path.join(dir, 'hosts', '999999-dead.json');
  fs.writeFileSync(stale, JSON.stringify({ pid: 999999, port: 1, token: 't', sessions: ['mine'] }));
  assert.equal((await runHook(dir, call('mine'))).code, 0);
  assert.equal(fs.existsSync(stale), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('server: refuses a wrong token, a foreign host name and browser origins', async () => {
  await withServer(async () => ({ decision: 'allow' }), async (_dir, server) => {
    const status = (headers) => new Promise((resolve) => {
      const req = http.request({ host: '127.0.0.1', port: server.port, method: 'POST', path: '/review', headers },
        (res) => { res.resume(); resolve(res.statusCode); });
      req.end('{}');
    });
    const auth = { authorization: `Bearer ${server.token}` };
    assert.equal(await status(auth), 200);
    assert.equal(await status({ authorization: 'Bearer nope' }), 403);
    assert.equal(await status({ ...auth, host: 'evil.example' }), 403);
    assert.equal(await status({ ...auth, origin: 'https://evil.example' }), 403);
  });
});

test('the installed command runs from a folder with spaces, with no node on PATH', async () => {
  const dir = temp();
  const command = install(dir);
  assert.equal(await hooks.selfTest(command), '');
  fs.rmSync(dir, { recursive: true, force: true });
});
