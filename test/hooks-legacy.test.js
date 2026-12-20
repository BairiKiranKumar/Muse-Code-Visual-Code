'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const hooks = require('../src/security/hooks');
const identity = require('../src/shared/identity.json');

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'muse-hooks-'));

test('A3: old muse-local hook is removed and exactly one extension hook remains', () => {
  const configHome = temp();
  const file = hooks.settingsPath({ XDG_CONFIG_HOME: configHome });
  const legacyDir = `C:\\Users\\x\\${'muse-local.muse-code'.toLowerCase()}\\review`;
  const ourDir = path.join(configHome, identity.extensionId, 'review');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const legacy = hooks.withHook({}, `${legacyDir}\\hook.cmd`, () => false);
  fs.writeFileSync(file, `${JSON.stringify(legacy, null, 2)}\n`);
  const command = hooks.writeHookFiles({
    dir: ourDir,
    scriptSource: path.join(__dirname, '..', 'hook', 'review-hook.js'),
    runtime: process.execPath,
  });
  hooks.installHook({ file, command, dir: ourDir, extensionId: identity.extensionId });
  const hooksList = JSON.parse(fs.readFileSync(file, 'utf8')).hooks.PreToolUse.flatMap((g) => g.hooks);
  assert.equal(hooksList.length, 1);
  assert.match(hooksList[0].command, new RegExp(identity.extensionId, 'i'));
  hooks.uninstallHook({ file, dir: '', extensionId: identity.extensionId });
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).hooks, undefined);
  fs.rmSync(configHome, { recursive: true, force: true });
});