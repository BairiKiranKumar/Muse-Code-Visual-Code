#!/usr/bin/env node
'use strict';
/** Smoke: connect + account/read + usage/refresh via HostManager (echo provider). */
const fs = require('fs');
const os = require('os');
const path = require('path');
const mod = require('module');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muse-smoke-'));
process.env.XDG_CONFIG_HOME = dir;
process.env.XDG_DATA_HOME = dir;
process.env.MUSE_CODE_SERVE_ARGS = process.env.MUSE_CODE_SERVE_ARGS || '--provider echo';
const orig = mod.prototype.require;
mod.prototype.require = function (id) {
  if (id === 'vscode') {
    return {
      workspace: {
        workspaceFolders: undefined,
        isTrusted: true,
        getConfiguration: () => ({
          get: (k, d) => (k === 'connectOnStartup' ? true : d),
          inspect: () => ({ globalValue: 'muse', defaultValue: 'muse' }),
        }),
      },
      window: { activeTextEditor: undefined },
      Uri: { file: (p) => ({ fsPath: p }) },
    };
  }
  return orig.apply(this, arguments);
};
(async () => {
  const { HostManager } = require('../src/host/manager');
  const output = { append() {}, appendLine: (l) => console.log(l) };
  const context = {
    extensionPath: path.join(__dirname, '..'),
    extensionUri: { fsPath: path.join(__dirname, '..') },
    globalStorageUri: { fsPath: path.join(dir, 'storage') },
    globalState: { store: {}, get(k) { return this.store[k]; }, update(k, v) { this.store[k] = v; return Promise.resolve(); } },
    workspaceState: { get: () => undefined, update: async () => {} },
    subscriptions: [],
    extension: { packageJSON: { version: '1.0.0' } },
  };
  fs.mkdirSync(context.globalStorageUri.fsPath, { recursive: true });
  const host = new HostManager(context, output);
  try {
    await host.runStartupConnect({ force: true });
    console.log(JSON.stringify({
      ok: host.connectionState === 'ready',
      state: host.connectionState,
      usage: Boolean(host.usage),
      tierName: host.usage && host.usage.tierName,
    }));
    process.exit(host.connectionState === 'ready' ? 0 : 1);
  } finally {
    await host.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});