'use strict';
const vscode = require('vscode');
const crypto = require('crypto');

function renderHtml(context, webview, isTab) {
  const nonce = crypto.randomBytes(16).toString('base64');
  const dist = (file) => webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, 'media', 'dist', file));
  return page({
    csp: `default-src 'none'; style-src ${webview.cspSource} 'nonce-${nonce}'; font-src ${webview.cspSource}; script-src 'nonce-${nonce}'; img-src data:;`,
    nonce,
    isTab,
    style: dist('webview.css'),
    script: dist('webview.js'),
  });
}

/** Markup only, so it can also be rendered outside VS Code. */
function page({ csp, nonce, isTab, style, script }) {
  // react-aria reads the csp-nonce meta to nonce the few styles it injects.
  return `<!DOCTYPE html>
<html lang="en"><head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta property="csp-nonce" nonce="${nonce}" content="${nonce}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link href="${style}" rel="stylesheet"><title>Muse Code</title>
</head><body data-tab="${isTab ? '1' : ''}">
<div id="panel-skeleton" aria-hidden="true">
  <div class="panel-skel-bar" style="height:36px;width:72%"></div>
  <div class="panel-skel-bar" style="flex:1;min-height:120px;width:100%"></div>
  <div class="panel-skel-bar" style="height:88px;width:100%"></div>
</div>
<div id="root"></div>
<script nonce="${nonce}" src="${script}"></script>
</body></html>`;
}

module.exports = { renderHtml, page };
