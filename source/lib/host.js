'use strict';
/**
 * The one `muse serve` host shared by every chat, and the things that live with
 * it: folder trust, the review hook, the editor tools server and usage limits.
 */
const vscode = require('vscode');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const fmt = require('./format');
const cli = require('./cli');
const hooks = require('./hooks');
const { ReviewServer } = require('./review');
const { CheckpointStore } = require('./checkpoints');
const { scanTrustFiles } = require('./trust');
const { startIdeTools } = require('./idetools');

const config = () => vscode.workspace.getConfiguration('museCode');

function folderOf(uri) {
  const folder = uri && vscode.workspace.getWorkspaceFolder(uri);
  return folder ? folder.uri.fsPath : '';
}

function workspaceRoot() {
  const editor = vscode.window.activeTextEditor;
  const fromEditor = folderOf(editor && editor.document.uri);
  if (fromEditor) return fromEditor;
  const folders = vscode.workspace.workspaceFolders;
  return folders && folders.length ? folders[0].uri.fsPath : os.homedir();
}

const hasWorkspace = () => Boolean(vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders.length);
const executable = () => cli.resolveExecutable(cli.pickExecutablePath(config().inspect('executablePath')));

function cleanTier(tier) {
  if (!tier || /^\d+$/.test(String(tier)) || String(tier).length > 24) return '';
  return String(tier);
}

function ideHandlers() {
  const rel = (uri) => vscode.workspace.asRelativePath(uri, false);
  return {
    getDiagnostics: ({ path: only }) => {
      const lines = [];
      for (const [uri, list] of vscode.languages.getDiagnostics()) {
        if (!folderOf(uri) || (only && rel(uri) !== String(only).replace(/\\/g, '/'))) continue;
        for (const d of list) {
          if (lines.length >= 200) break;
          lines.push(`${rel(uri)}:${d.range.start.line + 1} [${vscode.DiagnosticSeverity[d.severity]}] ${d.message}`);
        }
      }
      return lines.join('\n') || 'No diagnostics.';
    },
    getSelection: () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || !folderOf(editor.document.uri)) return 'No workspace file is active.';
      const s = editor.selection;
      return s.isEmpty
        ? `${rel(editor.document.uri)} (cursor on line ${s.active.line + 1}, nothing selected)`
        : `${rel(editor.document.uri)}:${s.start.line + 1}-${s.end.line + 1}\n${editor.document.getText(s).slice(0, 20000)}`;
    },
    getOpenEditors: () => vscode.window.tabGroups.all
      .flatMap((g) => g.tabs)
      .map((t) => t.input && t.input.uri)
      .filter((u) => u && folderOf(u))
      .map(rel)
      .join('\n') || 'No workspace files are open.',
  };
}

class HostManager {
  constructor(context, output) {
    this.context = context;
    this.output = output;
    this.client = null;
    this.spawning = null;
    this.trusted = false;
    this.sandboxMissing = false;
    this.usage = null;
    this.usageFetch = null;
    this.controllers = new Set();
    this.owners = new Map(); // sessionId -> controller
    this.lastConnectFailure = 0;
    this.connectError = null;
    this.ide = null;

    const storage = context.globalStorageUri.fsPath;
    this.hookDir = path.join(storage, 'review');
    this.checkpoints = new CheckpointStore(path.join(storage, 'checkpoints'));
    this.reviewServer = new ReviewServer(this.hookDir, (payload, signal) => this.routeReview(payload, signal));
    this.reviewState = 'off'; // off | on | error
    this.reviewError = '';
    this.reviewSetup = null;
  }

  register(controller) { this.controllers.add(controller); }
  unregister(controller) { this.controllers.delete(controller); }
  broadcast(message) { for (const c of this.controllers) c.post(message); }
  broadcastStatus() { for (const c of this.controllers) c.postStatus(); }
  broadcastEnv() { for (const c of this.controllers) c.postEnv(); }

  /* ---------------- Review hook ---------------- */

  get consent() { return this.context.globalState.get('museCode.reviewConsent') || ''; }

  /** Write the hook files and settings entry, then prove the command runs. */
  setUpReview() {
    if (this.reviewSetup) return this.reviewSetup;
    this.reviewSetup = (async () => {
      try {
        const command = hooks.writeHookFiles({
          dir: this.hookDir,
          scriptSource: path.join(this.context.extensionPath, 'hook', 'review-hook.js'),
          runtime: process.execPath,
        });
        await this.reviewServer.start();
        hooks.installHook({ file: hooks.settingsPath(), command, dir: this.hookDir });
        const failure = await hooks.selfTest(command);
        if (failure) throw new Error(`The review hook did not run: ${failure}`);
        this.reviewState = 'on';
        this.reviewError = '';
      } catch (err) {
        this.reviewState = 'error';
        this.reviewError = err.message;
        this.output.appendLine(`Review hook: ${err.message}`);
      }
      this.broadcastEnv();
      this.broadcastStatus();
      return this.reviewState;
    })().finally(() => { this.reviewSetup = null; });
    return this.reviewSetup;
  }

  async enableReview() {
    if (this.consent !== 'yes') {
      const choice = await vscode.window.showInformationMessage(
        'Review Muse edits before they are written?',
        {
          modal: true,
          detail: `This adds one PreToolUse hook for write_file and edit_file to ${hooks.settingsPath()} (a backup is kept). `
            + 'It only acts on chats opened in this editor; `muse` in a terminal is not affected. '
            + 'Shell commands are not covered. Open chats reconnect, which stops a running turn. '
            + 'You can turn it off with "Muse Code: Turn Off Edit Review".',
        },
        'Turn On Review'
      );
      if (choice !== 'Turn On Review') return false;
      await this.context.globalState.update('museCode.reviewConsent', 'yes');
    }
    const state = await this.setUpReview();
    if (state !== 'on') {
      vscode.window.showErrorMessage(`Edit review could not be turned on: ${this.reviewError}`);
      return false;
    }
    await this.restart(); // hooks are read when a session loads
    return true;
  }

  async disableReview(remember = true) {
    try { hooks.uninstallHook({ file: hooks.settingsPath(), dir: this.hookDir }); }
    catch (err) { vscode.window.showErrorMessage(`Could not edit Muse settings: ${err.message}`); return; }
    if (remember) await this.context.globalState.update('museCode.reviewConsent', 'no');
    this.reviewState = 'off';
    this.broadcastEnv();
    this.broadcastStatus();
  }

  async routeReview(payload, signal) {
    const controller = this.owners.get(payload.session_id);
    if (!controller || !this.controllers.has(controller)) {
      return { decision: 'deny', reason: 'The chat that asked for this edit was closed, so nobody can review it.' };
    }
    return controller.reviewEdit(payload, signal);
  }

  async own(sessionId, controller) {
    this.owners.set(sessionId, controller);
    if (this.reviewState === 'on') {
      await this.reviewServer.start();
      this.reviewServer.addSession(sessionId);
    }
  }

  /* ---------------- Host process ---------------- */

  async loadSdk() {
    const entry = process.env.MUSE_CODE_SDK_PATH
      || path.join(this.context.extensionPath, 'vendor', 'muse-sdk', 'dist', 'src', 'index.js');
    this.sdk = this.sdk || await import(pathToFileURL(entry).href);
    return this.sdk;
  }

  /** Ask once per folder, and again when what it would load has changed. */
  async decideTrust(root) {
    if (!hasWorkspace() || !vscode.workspace.isTrusted) return false;
    const { files, hash } = scanTrustFiles(root);
    const all = this.context.globalState.get('museCode.trust') || {};
    const saved = all[root];
    if (saved && saved.hash === hash) return saved.trusted;
    const listed = files.length
      ? `It would load:\n${files.slice(0, 12).join('\n')}${files.length > 12 ? `\n… and ${files.length - 12} more` : ''}`
      : 'It has no Muse skills, rules or hooks yet.';
    const choice = await vscode.window.showWarningMessage(
      `Trust "${path.basename(root)}" for Muse?`,
      {
        modal: true,
        detail: `Trusting lets Muse load this folder's skills, rules and hooks, and read editor diagnostics. `
          + `Project hooks run outside the sandbox.\n\n${listed}`,
      },
      'Trust Folder', "Don't Trust"
    );
    const trusted = choice === 'Trust Folder';
    if (choice) await this.context.globalState.update('museCode.trust', { ...all, [root]: { hash, trusted } });
    return trusted;
  }

  async resetTrust() {
    await this.context.globalState.update('museCode.trust', {});
    await this.restart();
  }

  contributorModeOn() {
    if (config().get('contributorMode') === 'off') return false;
    try { return hooks.readSettings(hooks.settingsPath()).data.contributor_mode_enabled === true; }
    catch { return false; }
  }

  serveArgs() {
    const args = ['serve'];
    if (this.trusted) args.push('--trust-workspace');
    if (config().get('contributorMode') === 'off') args.push('--contributor-mode', 'off');
    // Test seam: e.g. "--provider echo" to run without a model.
    if (process.env.MUSE_CODE_SERVE_ARGS) args.push(...process.env.MUSE_CODE_SERVE_ARGS.split(' '));
    return args;
  }

  /** Extra `config` for session/start and session/resume. */
  async sessionConfig() {
    if (!this.trusted || !config().get('ideTools')) return undefined;
    this.ide = this.ide || await startIdeTools(ideHandlers());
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

  async ensureClient(force) {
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
      const client = await sdk.MuseClient.spawn({
        museBin: isPath ? exe : undefined,
        args: this.serveArgs(),
        cwd: root,
        clientInfo: { name: 'muse_code_vscode', version: this.context.extension.packageJSON.version },
        capabilities: { experimentalApi: true },
        onStderr: (chunk) => this.output.append(String(chunk)),
      });
      try { this.sandboxMissing = client.initializeResult.sandboxAvailability === 'unavailable'; } catch {}
      client.onNotification((n) => {
        if (n.method === 'usage/changed' && n.params) this.setUsage(n.params.usage || n.params);
        if (n.method === 'skill/changed') for (const c of this.controllers) c.refreshSkills().catch(() => {});
      });
      client.closed.then(() => {
        if (this.client !== client) return;
        this.client = null;
        for (const c of this.controllers) c.hostClosed();
      }).catch(() => {});
      this.client = client;
      this.lastConnectFailure = 0;
      this.broadcastEnv();
      // Usage limits load lazily now that a host is up, not during activation.
      if (!this.usage) this.fetchCliUsage().then((u) => { if (u && !this.usage) this.setUsage(u); }).catch(() => {});
      return client;
    })();
    try { return await this.spawning; }
    catch (err) { this.lastConnectFailure = Date.now(); this.connectError = err; throw err; }
    finally { this.spawning = null; }
  }

  setUsage(usage) {
    this.usage = usage;
    this.broadcast({ type: 'usage', rows: fmt.usageRows(usage), tier: cleanTier(usage && usage.tier) });
    if (this.onUsage) this.onUsage();
  }

  async fetchCliUsage() {
    this.usageFetch = this.usageFetch || cli.runCapture(executable(), ['usage', '--json'], workspaceRoot(), 8000)
      .then((r) => (r.code === 0 ? fmt.parseCliUsage(r.stdout) : null))
      .finally(() => { this.usageFetch = null; });
    return this.usageFetch;
  }

  /** Restart the host and reload every open chat. */
  async restart() {
    const client = this.client;
    this.client = null;
    this.lastConnectFailure = 0;
    for (const c of this.controllers) c.hostClosed();
    if (client) { try { await client.close(); } catch {} }
    for (const c of this.controllers) if (c.webview) c.ensureSession().catch((err) => c.connectFailed(err));
  }

  async close() {
    this.reviewServer.dispose();
    if (this.ide) this.ide.close();
    if (this.client) {
      try { await this.client.close(); } catch {}
      this.client = null;
    }
  }
}

module.exports = { HostManager, config, workspaceRoot, executable, cleanTier, folderOf };
