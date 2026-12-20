'use strict';
/// <reference path="./src/chat/controller.d.ts" />
/** Muse Code (unofficial): a VS Code front end for Meta's Muse Code CLI. */
const vscode = require('vscode');
const cli = require('./src/host/cli');
const { HostManager, config, workspaceRoot, executable, hasWorkspace } = require('./src/host');
const { ChatController, documentProvider, editorSelectionRef, REVIEW_SCHEME } = require('./src/chat/controller');
const { updateStatusBar: refreshStatusBar } = require('./src/status/status-bar');
const feedback = require('./src/shared/feedback');
const { deleteCheckpoints } = require('./src/security/checkpoints-cmd');
const { createRedactingOutput } = require('./src/security/redact');

let host;
let output;
let statusBar;
let sidebar;
let tabCount = 0;
let selectionTimer = null;
let recheckTimer = null;

const target = () => (host.active && host.controllers.has(host.active) ? host.active : sidebar);

function updateStatusBar() {
  refreshStatusBar(statusBar, host, target);
}

function openTerminal(command) {
  const terminal = vscode.window.terminals.find((t) => t.name === 'Muse Code')
    || vscode.window.createTerminal({ name: 'Muse Code', cwd: workspaceRoot() });
  terminal.show();
  const exe = executable();
  // PowerShell needs the call operator for a quoted path.
  const quoted = /\s/.test(exe) ? `${/powershell|pwsh/i.test(vscode.env.shell) ? '& ' : ''}"${exe}"` : exe;
  terminal.sendText(command ? `${quoted} ${command}` : quoted);
}

async function openTab(prefill) {
  tabCount += 1;
  const media = vscode.Uri.joinPath(host.context.extensionUri, 'media');
  const panel = vscode.window.createWebviewPanel(
    'museCode.chatTab',
    tabCount === 1 ? 'Muse Code' : `Muse Code ${tabCount}`,
    { viewColumn: vscode.ViewColumn.Beside, preserveFocus: false },
    { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [media] }
  );
  panel.iconPath = vscode.Uri.joinPath(media, 'activity.svg');
  const folder = workspaceRoot();
  const controller = new ChatController(host.context, host, { isTab: true, prefill, workspaceFolder: folder });
  controller.attachWebview(panel.webview, panel);
  host.active = controller;
  panel.onDidChangeViewState((e) => {
    if (e.webviewPanel.active) { host.active = controller; controller.postStatus(); }
  });
  panel.onDidDispose(() => controller.dispose());
  return controller;
}

async function checkSetup() {
  const exe = executable();
  const version = await cli.runCapture(exe, ['--version'], workspaceRoot());
  output.show(true);
  output.appendLine('--- Muse Code setup check ---');
  output.appendLine(`Executable:  ${exe}`);
  output.appendLine(`Workspace:   ${workspaceRoot()}`);
  output.appendLine(`Edit review: ${host.reviewState}${host.reviewError ? ` (${host.reviewError})` : ''}`);
  if (version.code === 0) {
    const text = (version.stdout || version.stderr).trim().split('\n')[0];
    output.appendLine(`Version:     ${text}`);
    vscode.window.showInformationMessage(`Muse Code CLI found: ${text}`);
    target().ensureSession(true).catch((err) => target().connectFailed(err));
    return;
  }
  output.appendLine(`Problem:     ${version.stderr.trim().slice(-600)}`);
  const choice = await vscode.window.showErrorMessage('Muse Code CLI was not found or would not run.', 'Install CLI', 'Sign In');
  if (choice === 'Install CLI') await installCli();
  if (choice === 'Sign In') openTerminal('login');
}

async function installCli() {
  const command = process.platform === 'win32'
    ? 'irm https://dev.meta.ai/install.ps1 | iex'
    : 'curl -fsSL https://dev.meta.ai/install.sh | bash';
  const choice = await vscode.window.showInformationMessage(
    `Install Muse Code with Meta's installer?\n\n${command}`, { modal: true }, 'Run Installer');
  if (choice !== 'Run Installer') return;
  const terminal = vscode.window.createTerminal({
    name: 'Install Muse Code',
    ...(process.platform === 'win32' ? { shellPath: 'powershell.exe' } : {}),
  });
  terminal.show();
  terminal.sendText(command);
}

function diagnosticsPrompt() {
  const lines = [];
  for (const [uri, diagnostics] of vscode.languages.getDiagnostics()) {
    for (const d of diagnostics) {
      if (lines.length >= 50 || d.severity > vscode.DiagnosticSeverity.Warning) continue;
      lines.push(`- ${vscode.workspace.asRelativePath(uri, false)}:${d.range.start.line + 1} [${vscode.DiagnosticSeverity[d.severity]}] ${d.message}`);
    }
  }
  return lines.length
    ? `Fix these workspace diagnostics. Make the smallest correct changes and verify with the project's checks.\n\n${lines.join('\n')}`
    : '';
}

/** Accept or reject from the diff editor's title buttons. */
function decideActiveDiff(decision) {
  const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
  const uri = tab && tab.input && /** @type {{ modified?: import('vscode').Uri }} */ (tab.input).modified;
  if (!uri || uri.scheme !== REVIEW_SCHEME) return;
  const reviewId = uri.path.split('/')[1];
  for (const controller of host.controllers) controller.decide(reviewId, decision);
}

async function withSelection(text) {
  const reference = editorSelectionRef(vscode.window.activeTextEditor, target().chatRoot || workspaceRoot());
  await target().reveal(`${reference}${text}`);
}

function scheduleSelectionStatus() {
  if (selectionTimer) clearTimeout(selectionTimer);
  selectionTimer = setTimeout(() => {
    for (const c of host.controllers) {
      if (host.controllerVisible(c)) c.postStatus();
    }
    updateStatusBar();
  }, 150);
}

function scheduleEnvironmentRecheck() {
  if (recheckTimer) clearTimeout(recheckTimer);
  recheckTimer = setTimeout(() => { host.recheckEnvironment().catch(() => {}); }, 800);
}

function activate(context) {
  const t0 = Date.now();
  output = createRedactingOutput(vscode.window.createOutputChannel('Muse Code'));
  host = new HostManager(context, output);
  const chatFolder = hasWorkspace() ? workspaceRoot() : '';
  sidebar = new ChatController(context, host, { workspaceFolder: chatFolder });
  host.active = sidebar;
  host.openTab = openTab;
  host.openTerminal = openTerminal;
  host.onUsage = updateStatusBar;
  host.showLog = () => output.show(true);

  statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 90);
  statusBar.command = 'museCode.openChat';
  host.applyRememberedUsage();
  updateStatusBar();
  const statusTimer = setInterval(() => updateStatusBar(), 60 * 1000);

  const command = (name, run) => vscode.commands.registerCommand(`museCode.${name}`, run);
  context.subscriptions.push(
    output, statusBar, { dispose: () => clearInterval(statusTimer) },
    vscode.workspace.registerTextDocumentContentProvider(REVIEW_SCHEME, documentProvider),
    vscode.window.registerWebviewViewProvider('museCode.chat', {
      resolveWebviewView(view) {
        sidebar.attachWebview(view.webview, view);
        view.onDidChangeVisibility(() => {
          if (view.visible) { host.active = sidebar; sidebar.postStatus(); }
        });
        view.onDidDispose(() => { sidebar.webview = null; sidebar.container = null; });
      },
    }, { webviewOptions: { retainContextWhenHidden: true } }),

    command('openChat', () => target().reveal()),
    command('openInTab', () => openTab()),
    command('openTerminal', () => openTerminal()),
    command('newSession', async () => {
      if (config().get('openNewChatInTab')) { await openTab(); return; }
      await target().reveal();
      await target().newSession();
    }),
    command('stop', () => target().stop()),
    command('compact', async () => { await target().reveal(); await target().compact(); }),
    command('history', async () => { await target().reveal(); await target().showHistory(); }),
    command('addSelection', () => withSelection('')),
    command('explainSelection', () => withSelection('Explain this code: what it does, why, and any subtle behavior.')),
    command('fixSelection', () => withSelection('Fix this code. Make the smallest correct change, then run the relevant checks.')),
    command('refactorSelection', () => withSelection('Refactor this code for clarity without changing behavior, then run the relevant checks.')),
    command('fixDiagnostics', async () => {
      const prompt = diagnosticsPrompt();
      if (!prompt) { vscode.window.showInformationMessage('No workspace errors or warnings to fix.'); return; }
      await target().reveal(prompt);
    }),
    command('acceptEdit', () => decideActiveDiff('yes')),
    command('rejectEdit', () => decideActiveDiff('no')),
    command('enableReview', () => host.enableReview()),
    command('disableReview', () => host.disableReview()),
    command('deleteCheckpoints', () => deleteCheckpoints(host)),
    command('resetTrust', () => host.resetTrust()),
    command('checkSetup', checkSetup),
    command('login', () => host.startPanelLogin().catch(() => openTerminal('login'))),
    command('logout', () => host.panelLogout().catch(() => openTerminal('logout'))),
    command('installCli', installCli),
    command('sendFeedback', () => feedback.sendFeedback(host.context)),
    command('exportChat', async () => { await target().reveal(); await target().exportChatMarkdown(); }),
    command('reviewAllChanges', async () => { await target().reveal(); await target().reviewAllChatChanges(); }),

    vscode.window.onDidChangeActiveTextEditor(() => scheduleSelectionStatus()),
    vscode.window.onDidChangeTextEditorSelection(() => scheduleSelectionStatus()),
    vscode.window.onDidCloseTerminal(() => scheduleEnvironmentRecheck()),
    vscode.window.onDidChangeWindowState((e) => { if (e.focused) scheduleEnvironmentRecheck(); }),
    vscode.workspace.onDidGrantWorkspaceTrust(() => host.restart()),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('museCode.executablePath') || e.affectsConfiguration('museCode.ideTools')) host.restart();
      else if (e.affectsConfiguration('museCode.connectOnStartup')) host.runStartupConnect().catch(() => {});
      else if (e.affectsConfiguration('museCode')) host.broadcastStatus();
    })
  );

  setImmediate(() => {
    host.runStartupConnect().catch(() => {});
  });
  const activateMs = Date.now() - t0;
  if (activateMs > 50) output.appendLine(`activate() took ${activateMs}ms`);
}

async function deactivate() {
  if (host) await host.close();
}

module.exports = { activate, deactivate };
