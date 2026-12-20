'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const isolateMuseConfig = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muse-code-xdg-'));
  process.env.XDG_CONFIG_HOME = dir;
  process.env.XDG_DATA_HOME = dir;
  return dir;
};

test('MuseClient.spawn connects to fake muse host script', async () => {
  const dir = isolateMuseConfig();
  const sdkEntry = path.join(__dirname, '../../vendor/muse-sdk/dist/src/index.js');
  const sdk = await import(pathToFileURL(sdkEntry).href);
  const fake = path.join(__dirname, '../fixtures/fake-muse.js');
  const client = await sdk.MuseClient.spawn({
    museBin: process.execPath,
    args: [fake, 'serve'],
    cwd: dir,
    clientInfo: { name: 'muse_code_test', version: '0' },
    capabilities: { experimentalApi: true },
  });
  assert.ok(client.sessionId == null || typeof client === 'object');
  await client.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('HostManager.ensureClient uses fake host when executable is node + script', async () => {
  const dir = isolateMuseConfig();
  const fake = path.join(__dirname, '../fixtures/fake-muse.js');
  const vscode = {
    workspace: {
      workspaceFolders: undefined,
      isTrusted: true,
      getConfiguration: () => ({ get: () => undefined, inspect: () => ({ defaultValue: 'muse' }) }),
    },
    window: { activeTextEditor: undefined, showWarningMessage: async () => "Don't Trust" },
    Uri: { file: (p) => ({ fsPath: p }) },
  };
  const mod = require('module');
  const orig = mod.prototype.require;
  mod.prototype.require = function (id) {
    if (id === 'vscode') return vscode;
    return orig.apply(this, arguments);
  };
  try {
    const { HostManager } = require('../../src/host/manager');
    const output = { appendLine() {}, append() {} };
    const context = {
      extensionPath: path.join(__dirname, '../..'),
      extensionUri: { fsPath: path.join(__dirname, '../..') },
      globalStorageUri: { fsPath: path.join(dir, 'storage') },
      globalState: { get: () => undefined, update: async () => {} },
      workspaceState: { get: () => undefined, update: async () => {} },
      subscriptions: [],
      extension: { packageJSON: { version: '2.0.0' } },
    };
    fs.mkdirSync(context.globalStorageUri.fsPath, { recursive: true });
    const host = new HostManager(context, output);
    const cli = require('../../src/host/cli');
    const realResolve = cli.resolveExecutable;
    cli.resolveExecutable = () => process.execPath;
    const realPick = cli.pickExecutablePath;
    cli.pickExecutablePath = () => process.execPath;
    const origServe = host.serveArgs.bind(host);
    host.serveArgs = () => [fake, 'serve'];
    try {
      const client = await host.ensureClient(true);
      assert.ok(client);
    } finally {
      cli.resolveExecutable = realResolve;
      cli.pickExecutablePath = realPick;
      host.serveArgs = origServe;
      await host.close();
    }
  } finally {
    mod.prototype.require = orig;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});