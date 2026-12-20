'use strict';
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const chatDir = path.join(root, 'src', 'chat');
const src = fs.readFileSync(path.join(root, 'lib', 'controller.js'), 'utf8');
const classBody = src.slice(src.indexOf('class ChatController'));

const groups = {
  modes: ['effectiveMode', 'savedMode', 'saveMode', 'settlePendingForAccept', 'verifyHook', 'applyMode', 'setMode', 'approvalHandler'],
  session: ['ensureSession', 'openSession', 'attachSession', 'servedHistory', 'allItems', 'autoTitle', 'replay', 'hostClosed'],
  events: ['startEventLoop', 'handleEvent', 'ownChild', 'turnEnded', 'postQuestion', 'connectFailed'],
  review: ['reviewEdit', 'reviewOne', 'askReview', 'showDiff', 'closeDiff', 'decide', 'cancelPending', 'withCheckpoint', 'checkWrite', 'openEditDiff'],
  messages: ['send', 'effortSupported', 'stop', 'planDecision', 'dispatchSubagent', 'handleSlash', 'compact', 'newChat', 'newSession', 'stopIfRunning', 'switchTo', 'resume', 'fork'],
  rewind: ['rewind', 'restoreFiles', 'rewindConversation'],
  history: ['loadSessions', 'showHistory', 'rename', 'refreshModels', 'setModel', 'setEffort', 'refreshUsage'],
  attachments: ['refreshSkills', 'refreshTasks', 'queryFiles', 'attach', 'addImage', 'postImages', 'openFile'],
  webview: ['attachWebview', 'dispose', 'post', 'notice', 'postStatus', 'postEnv', 'reveal', 'flushPrefill', 'updateBadge', 'setTitle', 'alertHidden', 'bannerAction', 'onMessage', 'subagentControl'],
};

const imports = `'use strict';
const vscode = require('vscode');
const path = require('path');
const fmt = require('../shared/format');
const { WRITE_TOOLS, targetPath, propose, lineStats, callKey } = require('../review/editsim');
const { hashOf } = require('../security/checkpoints');
const { config, workspaceRoot, folderOf } = require('../host/config');
const {
  PROFILES, IMAGE_TYPES, FILE_EXCLUDE, virtualDocs, virtualUri, cap, sanitizeItem, parseArgs, readBytes,
  relative, resolveInWorkspace, ideContext,
} = require('./shared');
`;

function extractMethod(name) {
  const isField = name === 'approvalHandler';
  const patterns = isField
    ? [/\n  approvalHandler = \(request\) => \{/]
    : [new RegExp(`\\n  async ${name}\\(`), new RegExp(`\\n  ${name}\\(`)];
  let start = -1;
  for (const re of patterns) {
    const m = classBody.match(re);
    if (m) { start = m.index + 1; break; }
  }
  if (start < 0) throw new Error(`method not found: ${name}`);
  if (isField) {
    const brace = classBody.indexOf('{', start);
    let depth = 0; let end = brace;
    for (let i = brace; i < classBody.length; i++) {
      if (classBody[i] === '{') depth++;
      else if (classBody[i] === '}') { depth--; if (depth === 0) { end = i + 1; break; } }
    }
    const inner = classBody.slice(brace + 1, end - 1);
    return `function approvalHandler(request) {${inner}\n}`;
  }
  const paren = classBody.indexOf('(', start);
  const params = classBody.slice(paren + 1, classBody.indexOf(')', paren));
  const asyncKw = classBody.slice(start, paren).trim().startsWith('async') ? 'async ' : '';
  const brace = classBody.indexOf('{', paren);
  let depth = 0; let end = brace;
  for (let i = brace; i < classBody.length; i++) {
    if (classBody[i] === '{') depth++;
    else if (classBody[i] === '}') { depth--; if (depth === 0) { end = i + 1; break; } }
  }
  const inner = classBody.slice(brace + 1, end - 1);
  return `${asyncKw}function ${name}(${params}) {${inner}\n}`;
}

for (const [file, methods] of Object.entries(groups)) {
  const fns = methods.map(extractMethod);
  const content = `${imports}\n${fns.join('\n\n')}\n\nmodule.exports = {\n  ${methods.join(',\n  ')},\n};\n`;
  fs.writeFileSync(path.join(chatDir, `${file}.js`), content);
  console.log(`${file}.js: ${content.split('\n').length} lines`);
}