'use strict';
/** B15: paths opened from chat must stay inside workspace folders after realpath. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  isBlockedPath, resolveCandidatePath, isPathInsideRoots, realpathSafe,
} = require('../src/security/paths');

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'muse-paths-'));

test('B15: blocks UNC, device paths and POSIX /dev', () => {
  assert.equal(isBlockedPath('\\\\server\\share\\file.txt'), true);
  assert.equal(isBlockedPath('//server/share'), true);
  assert.equal(isBlockedPath('\\\\?\\C:\\secret'), true);
  assert.equal(isBlockedPath('\\\\.\\COM1'), true);
  if (process.platform !== 'win32') {
    assert.equal(isBlockedPath('/dev/null'), true);
    assert.equal(isBlockedPath('/dev/shm/x'), true);
  }
});

test('B15: isPathInsideRoots rejects .. escape and allows in-root paths', () => {
  const dir = temp();
  const root = path.join(dir, 'ws');
  fs.mkdirSync(path.join(root, 'sub'), { recursive: true });
  assert.equal(isPathInsideRoots(path.join(root, 'a.txt'), [root]), true);
  assert.equal(isPathInsideRoots(path.join(root, 'sub', 'b.js'), [root]), true);
  assert.equal(isPathInsideRoots(path.resolve(root, '..', 'outside.txt'), [root]), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('B15: resolveCandidatePath follows symlinks only when target stays in workspace', () => {
  const dir = temp();
  const ws = path.join(dir, 'ws');
  const outside = path.join(dir, 'outside');
  const secret = path.join(outside, 'secret.txt');
  fs.mkdirSync(ws, { recursive: true });
  fs.mkdirSync(outside, { recursive: true });
  fs.writeFileSync(secret, 'x');
  fs.writeFileSync(path.join(ws, 'in.txt'), 'ok');

  const linkIn = path.join(ws, 'link-in.txt');
  const linkOut = path.join(ws, 'link-out.txt');
  let symlinkOk = true;
  try {
    fs.symlinkSync(path.join(ws, 'in.txt'), linkIn, 'file');
    fs.symlinkSync(secret, linkOut, 'file');
  } catch {
    symlinkOk = false;
    fs.symlinkSync(path.join(ws, 'in.txt'), linkIn, 'junction');
    fs.symlinkSync(outside, path.join(ws, 'out-dir'), 'junction');
    fs.writeFileSync(path.join(ws, 'out-dir', 'secret.txt'), 'x');
    const viaJunction = resolveCandidatePath('out-dir/secret.txt', [ws], realpathSafe);
    assert.equal(viaJunction.ok, false);
    assert.equal(viaJunction.reason, 'outside');
  }

  if (symlinkOk) {
    const inside = resolveCandidatePath('link-in.txt', [ws], realpathSafe);
    assert.equal(inside.ok, true);
    const escape = resolveCandidatePath('link-out.txt', [ws], realpathSafe);
    assert.equal(escape.ok, false);
    assert.equal(escape.reason, 'outside');
  }

  const absEscape = resolveCandidatePath(secret, [ws], realpathSafe);
  assert.equal(absEscape.ok, false);
  assert.equal(absEscape.reason, 'outside');

  const blocked = resolveCandidatePath('\\\\server\\share\\x', [ws], realpathSafe);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'blocked');

  fs.rmSync(dir, { recursive: true, force: true });
});

test('B15: relative and absolute paths under workspace resolve', () => {
  const dir = temp();
  const ws = path.join(dir, 'proj');
  fs.mkdirSync(path.join(ws, 'src'), { recursive: true });
  fs.writeFileSync(path.join(ws, 'src', 'a.js'), '1');
  const rel = resolveCandidatePath('src/a.js', [ws], realpathSafe);
  assert.equal(rel.ok, true);
  assert.equal(rel.path, realpathSafe(path.join(ws, 'src', 'a.js')));
  const abs = resolveCandidatePath(path.join(ws, 'src', 'a.js'), [ws], realpathSafe);
  assert.equal(abs.ok, true);
  fs.rmSync(dir, { recursive: true, force: true });
});