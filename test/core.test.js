'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const hooks = require('../src/security/hooks');
const fmt = require('../src/shared/format');
const { propose, lineStats, callKey, targetPath } = require('../src/review/editsim');
const { CheckpointStore } = require('../src/security/checkpoints');
const { scanTrustFiles } = require('../src/security/trust-scan');
const { startIdeTools } = require('../src/host/idetools');
const markdown = require('../webview/markdown');

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'muse-code-'));

test('settings merge keeps other hooks, replaces ours, and removes cleanly', () => {
  const theirs = { matcher: 'bash', hooks: [{ type: 'command', command: 'their.sh' }] };
  const before = { schema_version: 1, tui: { x: 1 }, hooks: { PreToolUse: [theirs], Stop: [{ hooks: [] }] } };
  const dir = 'C:\\store\\muse-local.muse-code\\review';
  const ours = hooks.ownedBy(dir);
  const once = hooks.withHook(before, `${dir}\\hook.cmd`, ours);
  const twice = hooks.withHook(once, `${dir}\\hook.cmd`, ours);
  assert.equal(twice.hooks.PreToolUse.length, 2);
  assert.equal(hooks.hasHook(twice, `${dir}\\hook.cmd`), true);
  assert.deepEqual(hooks.withoutHook(twice, ours), before);
  assert.equal(before.hooks.PreToolUse.length, 1, 'input is not mutated');
});

test('settings install: never overwrites a file it cannot parse, and backs up', () => {
  const dir = temp();
  const file = path.join(dir, 'muse', 'settings.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '{ broken');
  assert.throws(() => hooks.installHook({ file, command: `${dir}/review/hook.cmd`, dir }));
  assert.equal(fs.readFileSync(file, 'utf8'), '{ broken');
  fs.writeFileSync(file, '{"contributor_mode_enabled":false}');
  hooks.installHook({ file, command: `${dir}/review/hook.cmd`, dir });
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(data.contributor_mode_enabled, false);
  assert.equal(data.hooks.PreToolUse[0].matcher, 'write_file|edit_file');
  assert.equal(fs.readFileSync(`${file}.muse-code-backup`, 'utf8'), '{"contributor_mode_enabled":false}');
  hooks.uninstallHook({ file, dir });
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).hooks, undefined);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('hook command: bare path on Windows, short path when cmd would choke, quoted on POSIX', () => {
  assert.equal(hooks.hookCommand('win32', 'C:\\A B\\hook.cmd'), 'C:\\A B\\hook.cmd');
  assert.equal(hooks.hookCommand('win32', 'C:\\A (x)\\hook.cmd', () => 'C:\\A~1\\hook.cmd'), 'C:\\A~1\\hook.cmd');
  assert.throws(() => hooks.hookCommand('win32', 'C:\\A&B\\hook.cmd', () => ''));
  assert.equal(hooks.hookCommand('linux', "/h/o'k/hook.sh"), "sh '/h/o'\\''k/hook.sh'");
  assert.match(hooks.wrapperScript('win32', 'C:\\x%y\\code.exe'), /x%%y/);
  assert.match(hooks.wrapperScript('linux', '/usr/bin/code'), /\|\| exit 2/);
});

test('edit preview: replace, CRLF, missing and repeated text', () => {
  assert.equal(propose(null, 'write_file', { content: 'hi' }).after, 'hi');
  assert.equal(propose('a $& b', 'edit_file', { find: '$&', replace: '$1' }).after, 'a $1 b');
  assert.equal(propose('one\r\ntwo\r\n', 'edit_file', { find: 'one\ntwo', replace: 'three\nfour' }).after, 'three\r\nfour\r\n');
  assert.equal(propose('x', 'edit_file', { find: 'y', replace: 'z' }).ok, false);
  assert.match(propose('x x', 'edit_file', { find: 'x', replace: 'z' }).note, /2 times/);
  assert.equal(propose(null, 'edit_file', { find: 'a', replace: 'b' }).ok, false);
  assert.deepEqual(lineStats('a\nb\nc', 'a\nB\nB2\nc'), { added: 2, removed: 1 });
  assert.equal(callKey('t', { a: 1, b: 2 }), callKey('t', { b: 2, a: 1 }));
  assert.equal(targetPath({ cwd: path.resolve('w'), tool_input: { path: 'f' } }), path.resolve('w', 'f'));
});

test('checkpoints: restore, conflict detection, new files and failed edits', () => {
  const dir = temp();
  const store = new CheckpointStore(path.join(dir, 'cp'));
  const a = path.join(dir, 'a.txt');
  const b = path.join(dir, 'b.txt');
  const c = path.join(dir, 'c.txt');
  fs.writeFileSync(a, 'v1');
  fs.writeFileSync(c, 'keep');
  store.markTurn('s', 't1', 100);
  store.record('s', { toolUseId: '1', target: a, at: 101 });
  fs.writeFileSync(a, 'v2');
  store.settle('s', '1', true);
  store.markTurn('s', 't2', 200);
  store.record('s', { toolUseId: '2', target: a, at: 201 });
  fs.writeFileSync(a, 'v3');
  store.settle('s', '2', true);
  store.record('s', { toolUseId: '3', target: b, at: 202 });
  fs.writeFileSync(b, 'new');
  store.settle('s', '3', true);
  store.record('s', { toolUseId: '4', target: c, at: 203 });
  store.settle('s', '4', false);

  const fromSecond = store.plan('s', 't2');
  assert.deepEqual(fromSecond.map((f) => [path.basename(f.target), f.status]), [['a.txt', 'restore'], ['b.txt', 'restore']]);
  store.apply(fromSecond);
  assert.equal(fs.readFileSync(a, 'utf8'), 'v2');
  assert.equal(fs.existsSync(b), false);
  store.forget('s', 't2', fromSecond.map((f) => f.target));

  // The user edits the file afterwards: restoring further back must not clobber it silently.
  fs.writeFileSync(a, 'mine');
  const fromFirst = store.plan('s', 't1');
  assert.equal(fromFirst[0].status, 'conflict');
  assert.deepEqual(store.apply(fromFirst), []);
  assert.equal(fs.readFileSync(a, 'utf8'), 'mine');
  store.apply(fromFirst, true);
  assert.equal(fs.readFileSync(a, 'utf8'), 'v1');

  store.clone('s', 'child', 't2');
  assert.deepEqual(Object.keys(new CheckpointStore(path.join(dir, 'cp')).load('child').turns), ['t1']);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('trust fingerprint changes when what would load changes', () => {
  const dir = temp();
  const empty = scanTrustFiles(dir);
  fs.mkdirSync(path.join(dir, '.muse'));
  fs.writeFileSync(path.join(dir, '.muse', 'hooks.json'), '{}');
  const one = scanTrustFiles(dir);
  fs.writeFileSync(path.join(dir, '.muse', 'hooks.json'), '{"hooks":{}}');
  assert.deepEqual(one.files, ['.muse/hooks.json']);
  assert.notEqual(empty.hash, one.hash);
  assert.notEqual(scanTrustFiles(dir).hash, one.hash);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('editor tools server: serves MCP to the token holder only', async () => {
  const server = await startIdeTools({ getDiagnostics: () => '1 error' });
  const post = (body, headers = {}) => new Promise((resolve) => {
    const url = new URL(server.url);
    const req = http.request({ host: url.hostname, port: url.port, path: url.pathname, method: 'POST', headers: { authorization: `Bearer ${server.token}`, ...headers } }, (res) => {
      let text = '';
      res.on('data', (d) => { text += d; });
      res.on('end', () => resolve({ status: res.statusCode, body: text ? JSON.parse(text) : null }));
    });
    req.end(JSON.stringify(body));
  });
  const call = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'getDiagnostics' } };
  assert.equal((await post(call)).body.result.content[0].text, '1 error');
  assert.equal((await post(call, { authorization: 'Bearer x' })).status, 403);
  assert.equal((await post(call, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await post({ jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
  server.close();
});

test('mentions, titles, file ranking', () => {
  assert.deepEqual(fmt.lineMentions('see @src/a.js#L3-5 and @b.js and @c#L9'), [
    { path: 'src/a.js', start: 3, end: 5 }, { path: 'c', start: 9, end: 9 },
  ]);
  assert.equal(fmt.stripContext('fix it<ide_context>\nActive file\n</ide_context>'), 'fix it');
  assert.equal(fmt.stripContext('fix it<ide_context>truncated'), 'fix it');
  assert.deepEqual(fmt.rankFiles(['lib/host.js', 'docs/ghost.md', 'h/o/s/t.txt'], 'host'), ['lib/host.js', 'docs/ghost.md', 'h/o/s/t.txt']);
});

test('markdown escapes everything and only links safe targets', () => {
  const html = markdown.render('<img src=x onerror=alert(1)> [a](javascript:alert(1)) [b](https://x.y/"onmouseover=1) [c](src/a.js#L4)\n```"><script>\nlet a = "<b>";\n```');
  assert.doesNotMatch(html, /<img|<script|href=|javascript:alert\(1\)"/);
  assert.doesNotMatch(html, /data-url="[^"]*"onmouseover/);
  assert.match(html, /data-action="openFile" data-path="src\/a.js" data-line="4"/);
  assert.match(html, /<pre tabindex="0"><code>let a = &quot;&lt;b&gt;&quot;;<\/code><\/pre>/);
  assert.match(markdown.render('| a | b |\n|---|---|\n| 1 | 2 |'), /<th scope="col">a<\/th>.*<td>2<\/td>/);
  assert.match(markdown.render('1. one\n2. two'), /<ol><li>one<\/li><li>two<\/li><\/ol>/);
});
