'use strict';
const assert = require('assert');
const vscode = require('vscode');

exports.run = async function () {
  const ext = vscode.extensions.getExtension('KiranKumarBairi.muse-code');
  assert.ok(ext, 'extension should be discovered');
  await ext.activate();
  const cmds = await vscode.commands.getCommands(true);
  assert.ok(cmds.includes('museCode.openChat'), 'openChat command should register after activation');
};