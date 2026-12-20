'use strict';
const path = require('path');
const { pathToFileURL } = require('url');
const cli = require('./cli');
const { config, workspaceRoot, executable, ideHandlers } = require('./config');
const { startIdeTools } = require('./idetools');
const { registerSecret } = require('../security/redact');
const { requestTimeout, HOST_START_MS, onHostProcessEnded } = require('./connection');

async function loadSdk() {
    const entry = process.env.MUSE_CODE_SDK_PATH
      || path.join(this.context.extensionPath, 'vendor', 'muse-sdk', 'dist', 'src', 'index.js');
    this.sdk = this.sdk || await import(pathToFileURL(entry).href);
    return this.sdk;
  
}

function serveArgs() {
    const args = ['serve'];
    if (this.trusted) args.push('--trust-workspace');
    if (config().get('contributorMode') === 'off') args.push('--contributor-mode', 'off');
    // Test seam: e.g. "--provider echo" to run without a model.
    if (process.env.MUSE_CODE_SERVE_ARGS) args.push(...process.env.MUSE_CODE_SERVE_ARGS.split(' '));
    return args;
  
}

async function sessionConfig() {
    if (!this.trusted || !config().get('ideTools')) return undefined;
    this.ide = this.ide || await startIdeTools(ideHandlers());
    registerSecret(this.ide.token);
    registerSecret(`Bearer ${this.ide.token}`);
    return {
      mcpServers: {
        ide: {
          transport: 'streamableHttp',
          url: this.ide.url,
          headers: { Authorization: `Bearer ${this.ide.token}` },
          mode: 'optional',
        },
      },
    };
  
}

async function ensureClient(force) {
    if (this.client) return this.client;
    if (this.spawning) return this.spawning;
    // Don't respawn a failing CLI on every event; Recheck forces a retry.
    if (!force && Date.now() - this.lastConnectFailure < 15000) throw this.connectError;
    this.spawning = (async () => {
      const sdk = await this.loadSdk();
      const exe = executable();
      const isPath = (exe.includes('/') || exe.includes('\\')) && !/\.cmd$/i.test(exe);
      const root = workspaceRoot();
      this.trusted = await this.decideTrust(root);
      const spawnPromise = sdk.MuseClient.spawn({
        museBin: isPath ? exe : undefined,
        args: this.serveArgs(),
        cwd: root,
        clientInfo: { name: 'muse_code_vscode', version: this.context.extension.packageJSON.version },
        capabilities: { experimentalApi: true },
        onStderr: (chunk) => this.output.append(String(chunk)),
      });
      const client = await requestTimeout(spawnPromise, HOST_START_MS, 'Host start timed out');
      try { this.sandboxMissing = client.initializeResult.sandboxAvailability === 'unavailable'; } catch {}
      try {
        const caps = client.initializeResult.capabilities;
        const granted = caps && Array.isArray(caps.granted) ? caps.granted : [];
        const experimental = Boolean(caps && caps.experimentalApi);
        this.userShellCapable = granted.includes('userShell') || experimental;
        this.mcpListCapable = granted.includes('sessionMcp') || experimental;
        this.sideChatCapable = true;
      } catch {
        this.userShellCapable = false;
        this.mcpListCapable = false;
        this.sideChatCapable = false;
      }
      client.onNotification((n) => {
        if (n.method === 'usage/changed' && n.params) this.onUsageChanged(n.params);
        if (n.method === 'skill/changed') for (const c of this.controllers) c.refreshSkills().catch(() => {});
        if (n.method === 'account/changed' || n.method === 'account/loginCompleted') {
          this.onAccountNotification(n.method, n.params || {});
        }
        if (n.method === 'mcpServer/oauthLoginCompleted') for (const c of this.controllers) c.refreshMcp?.().catch(() => {});
      });
      client.closed.then(() => {
        if (this.client !== client) return;
        this.client = null;
        this.usageRefreshDone = false;
        let running = false;
        for (const c of this.controllers) {
          if (c.running) running = true;
          c.hostClosed();
        }
        onHostProcessEnded.call(this, running).catch(() => {});
      }).catch(() => {});
      this.client = client;
      this.lastConnectFailure = 0;
      this.broadcastEnv();
      return client;
    })();
    try { return await this.spawning; }
    catch (err) { this.lastConnectFailure = Date.now(); this.connectError = err; throw err; }
    finally { this.spawning = null; }
  
}

async function restart() {
    const client = this.client;
    this.client = null;
    this.usageRefreshDone = false;
    this.lastConnectFailure = 0;
    for (const c of this.controllers) c.hostClosed();
    if (client) { try { await client.close(); } catch {} }
    if (this.connectionState === 'ready' || config().get('connectOnStartup', true)) {
      this.runStartupConnect().catch(() => {});
    }
  
}

async function close() {
    this.reviewServer.dispose();
    if (this.ide) this.ide.close();
    if (this.client) {
      try { await this.client.close(); } catch {}
      this.client = null;
    }
  
}

module.exports = {
  loadSdk,
  serveArgs,
  sessionConfig,
  ensureClient,
  restart,
  close,
};
