'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const hooks = require('../src/security/hooks');
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'muse-hooks-'));

test('B16: two review starts leave settings and first backup byte-identical', () => {
  const configHome = temp();
  const env = { XDG_CONFIG_HOME: configHome };
  const file = hooks.settingsPath(env);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const original = '{"keep":true,"extra":"x"}\n';
  fs.writeFileSync(file, original, { mode: 0o640 });
  const hookDir = path.join(configHome, 'ext', 'review');
  const command = hooks.writeHookFiles({
    dir: hookDir,
    scriptSource: path.join(__dirname, '..', 'hook', 'review-hook.js'),
    runtime: process.execPath,
  });
  hooks.installHook({ file, command, dir: hookDir });
  const afterFirst = fs.readFileSync(file);
  const backupFirst = fs.readFileSync(`${file}.muse-code-backup`);
  const modeFirst = fs.statSync(file).mode & 0o777;
  hooks.installHook({ file, command, dir: hookDir });
  assert.equal(fs.readFileSync(file).toString('utf8'), afterFirst.toString('utf8'));
  assert.equal(fs.readFileSync(`${file}.muse-code-backup`).toString('utf8'), backupFirst.toString('utf8'));
  assert.equal(backupFirst.toString('utf8'), original);
  assert.equal(fs.statSync(file).mode & 0o777, modeFirst);
  const data = JSON.parse(afterFirst.toString('utf8'));
  assert.equal(data.keep, true);
  assert.equal(data.extra, 'x');
  fs.rmSync(configHome, { recursive: true, force: true });
});

test('B16: settings are not rewritten when uninstall changes nothing', () => {
  const configHome = temp();
  const file = hooks.settingsPath({ XDG_CONFIG_HOME: configHome });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '{}\n');
  const hookDir = path.join(configHome, 'r');
  hooks.uninstallHook({ file, dir: hookDir });
  assert.equal(fs.readFileSync(file, 'utf8'), '{}\n');
  fs.rmSync(configHome, { recursive: true, force: true });
});
