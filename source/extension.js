'use strict';
/** Muse Code - MONO (unofficial): a VS Code front end for Meta's Muse Code CLI. */
const vscode = require('vscode');
const fmt = require('./lib/format');
const cli = require('./lib/cli');
const { HostManager, config, workspaceRoot, executable } = require('./lib/host');
const { ChatController, documentProvider, editorSelectionRef, REVIEW_SCHEME } = require('./lib/controller');

let host;
let output;
let statusBar;
let sidebar;
let tabCount = 0;

const target = () => (host.active && host.controllers.has(host.active) ? host.active : sidebar);

function updateStatusBar() {
  if (!statusBar) return;
  const current = host && target();
  const ctx = fmt.contextRow(current && current.contextUsage);
  const info = fmt.statusBarInfo(host && host.usage, ctx);
  statusBar.text = info.text;
  const md = new vscode.MarkdownString(info.tooltip, true);
  md.isTrusted = false;
  statusBar.tooltip = md;
  statusBar.show();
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
    'museMono.chatTab',
    tabCount === 1 ? 'Muse Code' : `Muse Code ${tabCount}`,
    { viewColumn: vscode.ViewColumn.Beside, preserveFocus: false },
    { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [media] }
  );
  panel.iconPath = vscode.Uri.joinPath(media, 'activity.svg');
  const controller = new ChatController(host.context, host, { isTab: true, prefill });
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
  const uri = tab && tab.input && tab.input.modified;
  if (!uri || uri.scheme !== REVIEW_SCHEME) return;
  const reviewId = uri.path.split('/')[1];
  for (const controller of host.controllers) controller.decide(reviewId, decision);
}

async function withSelection(text) {
  const reference = editorSelectionRef(vscode.window.activeTextEditor);
  await target().reveal(`${reference}${text}`);
}

function activate(context) {
  output = vscode.window.createOutputChannel('Muse Code - MONO');
  host = new HostManager(context, output);
  sidebar = new ChatController(context, host);
  host.active = sidebar;
  host.openTab = openTab;
  host.openTerminal = openTerminal;
  host.onUsage = updateStatusBar;

  statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 90);
  statusBar.command = 'museMono.openChat';
  updateStatusBar();
  host.fetchCliUsage().then((u) => { if (u && !host.usage) host.setUsage(u); }).catch(() => {});
  const statusTimer = setInterval(() => updateStatusBar(), 60 * 1000);

  const command = (name, run) => vscode.commands.registerCommand(`museMono.${name}`, run);
  context.subscriptions.push(
    output, statusBar, { dispose: () => clearInterval(statusTimer) },
    vscode.workspace.registerTextDocumentContentProvider(REVIEW_SCHEME, documentProvider),
    vscode.window.registerWebviewViewProvider('museMono.chat', {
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
    command('resetTrust', () => host.resetTrust()),
    command('checkSetup', checkSetup),
    command('login', () => openTerminal('login')),
    command('installCli', installCli),

    vscode.window.onDidChangeActiveTextEditor(() => host.broadcastStatus()),
    vscode.window.onDidChangeTextEditorSelection(() => host.broadcastStatus()),
    vscode.workspace.onDidGrantWorkspaceTrust(() => host.restart()),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('museMono.executablePath') || e.affectsConfiguration('museMono.ideTools')) host.restart();
      else if (e.affectsConfiguration('museMono')) host.broadcastStatus();
    })
  );

  // Refresh the hook's path to this editor's runtime before anything can run it.
  if (host.consent === 'yes') host.setUpReview();
}

async function deactivate() {
  if (host) await host.close();
}

module.exports = { activate, deactivate };
