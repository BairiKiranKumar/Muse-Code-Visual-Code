'use strict';
const vscode = require('vscode');
const crypto = require('crypto');

function renderHtml(context, webview, isTab) {
  const nonce = crypto.randomBytes(16).toString('base64');
  const media = (file) => webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, 'media', file));
  return page({
    csp: `default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}'; img-src data:;`,
    nonce,
    isTab,
    style: media('style.css'),
    scripts: [media('markdown.js'), media('main.js')],
  });
}

/** Markup only, so it can also be rendered outside VS Code. */
function page({ csp, nonce, isTab, style, scripts }) {
  return `<!DOCTYPE html>
<html lang="en"><head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link href="${style}" rel="stylesheet"><title>Muse Code</title>
</head><body data-tab="${isTab ? '1' : ''}">
<header class="topbar">
  <h1 class="sr-only">Muse Code chat</h1>
  <button type="button" class="title-btn" id="titleBtn" title="Chat history">
    <span class="truncate" id="chatTitle">New chat</span><span data-icon="expand_more"></span>
  </button>
  <nav aria-label="Chat actions">
    <button type="button" class="icon-btn" id="historyBtn" aria-label="Chat history" title="Chat history"><span data-icon="history"></span></button>
    <button type="button" class="icon-btn" id="newBtn" aria-label="New chat" title="New chat"><span data-icon="add_comment"></span></button>
    <button type="button" class="icon-btn" id="moreBtn" aria-label="More actions" title="More actions" aria-haspopup="menu" aria-expanded="false"><span data-icon="more"></span></button>
  </nav>
  <div id="moreMenu" class="popover top hidden" role="menu" aria-label="More actions"></div>
</header>
<div id="banners"></div>

<main id="messages">
  <section id="empty">
    <div class="mark" aria-hidden="true">M</div>
    <h2 id="emptyTitle">What should Muse work on?</h2>
    <p>Type <kbd>@</kbd> to mention a file, <kbd>/</kbd> for commands, and press <kbd>Shift</kbd> <kbd>Tab</kbd> to change mode.</p>
  </section>
  <div id="transcript" role="log" aria-label="Conversation" aria-live="off"></div>
  <div id="working" class="hidden"><span class="spinner" aria-hidden="true"></span><span id="workingText">Working</span><span class="hint">Esc to stop</span></div>
</main>
<section id="view" class="view hidden" tabindex="-1"></section>
<div id="todos" class="hidden" role="region" aria-label="Task list"></div>

<footer class="composer-wrap" id="composerWrap">
  <button type="button" id="jumpBtn" class="jump hidden"><span data-icon="arrow_down"></span><span>Latest</span></button>
  <div id="suggest" class="popover hidden" role="listbox" aria-label="Suggestions"></div>
  <div id="addMenu" class="popover hidden" role="menu" aria-label="Add context"></div>
  <div id="modeMenu" class="popover hidden" role="menu" aria-label="Permission mode"></div>
  <div id="modelMenu" class="popover hidden" role="dialog" aria-label="Model and reasoning effort"></div>

  <div id="prompts" role="region" aria-label="Waiting for your answer"></div>

  <div class="composer-card">
    <div id="imageChips"></div>
    <label for="composer" class="sr-only">Message Muse</label>
    <textarea id="composer" rows="1" placeholder="Message Muse…" aria-controls="suggest" aria-autocomplete="list"></textarea>
    <div class="composer-toolbar">
      <button type="button" class="icon-btn" id="addBtn" aria-label="Add context" title="Add context" aria-haspopup="menu" aria-expanded="false"><span data-icon="add"></span></button>
      <button type="button" class="icon-btn" id="slashBtn" aria-label="Commands" title="Commands"><span data-icon="slash"></span></button>
      <button type="button" class="context-chip" id="contextChip" aria-pressed="true" title="Send the active file and selection with your message">
        <span id="contextIcon" data-icon="eye"></span><span class="truncate" id="contextLabel">No active file</span>
      </button>
      <div class="footer-right">
        <button type="button" class="ctx-meter hidden" id="ctxMeter" title="Context used. Select to compact."></button>
        <button type="button" class="foot-btn" id="modelBtn" aria-haspopup="dialog" aria-expanded="false" title="Model and reasoning effort">
          <span class="truncate" id="modelName">Model</span><span id="effortName"></span>
        </button>
        <button type="button" class="foot-btn" id="modeBtn" aria-haspopup="menu" aria-expanded="false" title="Permission mode (Shift+Tab)">
          <span id="modeIcon" data-icon="pan_tool"></span><span class="truncate" id="modeLabel">Ask before edits</span>
        </button>
        <button type="button" class="send-btn stop hidden" id="stopBtn" aria-label="Stop" title="Stop (Esc)"><span data-icon="stop"></span></button>
        <button type="button" class="send-btn" id="sendBtn" aria-label="Send" title="Send (Enter)"><span data-icon="arrow_upward"></span></button>
      </div>
    </div>
  </div>
</footer>
<div id="announcer" class="sr-only" role="status" aria-live="polite"></div>
${scripts.map((src) => `<script${nonce ? ` nonce="${nonce}"` : ''} src="${src}"></script>`).join('\n')}
</body></html>`;
}

module.exports = { renderHtml, page };
