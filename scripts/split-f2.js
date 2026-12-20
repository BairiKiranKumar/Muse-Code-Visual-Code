'use strict';
/** One-off helper for F2: splits lib/controller.js into chat mixins (dev only). */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'lib', 'controller.js'), 'utf8');
const headerEnd = src.indexOf('class ChatController');
const header = src.slice(0, headerEnd);
const classBody = src.slice(headerEnd);
const exportsTail = classBody.slice(classBody.lastIndexOf('module.exports'));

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

function extractMethod(name) {
  const isField = name === 'approvalHandler';
  const patterns = isField
    ? [new RegExp(`\\n  ${name} = \\([^)]*\\) => \\{`, 's')]
    : [
      new RegExp(`\\n  async ${name}\\([^)]*\\) \\{`, 's'),
      new RegExp(`\\n  ${name}\\([^)]*\\) \\{`, 's'),
    ];
  let start = -1;
  for (const re of patterns) {
    const m = classBody.match(re);
    if (m) { start = m.index + 1; break; }
  }
  if (start < 0) throw new Error(`method not found: ${name}`);
  let i = classBody.indexOf('{', start);
  let depth = 0;
  for (; i < classBody.length; i++) {
    const ch = classBody[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        i++;
        break;
      }
    }
  }
  return classBody.slice(start, i).replace(/^  /gm, '');
}

const chatDir = path.join(root, 'src', 'chat');
fs.mkdirSync(chatDir, { recursive: true });

const sharedHeader = header.replace("const { config, workspaceRoot, executable, folderOf } = require('./host');",
  "const { config, workspaceRoot, folderOf } = require('../host/config');")
  .replace("const { renderHtml } = require('./webview');", "const { renderHtml } = require('../panel/webview');")
  .replace("const fmt = require('./format');", "const fmt = require('../shared/format');")
  .replace("const { WRITE_TOOLS, targetPath, propose, lineStats, callKey } = require('./editsim');",
    "const { WRITE_TOOLS, targetPath, propose, lineStats, callKey } = require('../review/editsim');")
  .replace("const { hashOf } = require('./checkpoints');", "const { hashOf } = require('../security/checkpoints');");

fs.writeFileSync(path.join(chatDir, 'shared.js'), `${sharedHeader}\nmodule.exports = {
  PROFILES, IMAGE_TYPES, FILE_EXCLUDE, REVIEW_SCHEME,
  virtualDocs, docsChanged, documentProvider, virtualUri,
  cap, sanitizeItem, parseArgs, readBytes, relative, resolveInWorkspace, editorSelectionRef, ideContext,
};\n`);

for (const [file, methods] of Object.entries(groups)) {
  const chunks = methods.map((m) => extractMethod(m));
  const body = `'use strict';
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

module.exports = {
${chunks.map((c, idx) => {
    const name = methods[idx];
    const fn = c.replace(/^(\w+|\w+ = \(.*\))/, name.includes('=') ? name : `${name}`);
    return `  ${fn.includes('=') ? fn.split('=')[0].trim() : name}(...args) {
    const ctrl = this;
    return (${fn.replace(/^approvalHandler = /, '').replace(/^async /, '').replace(/^\w+\(/, 'async function(').includes('function')
      ? `(async function ${name}() { throw new Error('bad'); })`
      : 'null'});
  }`;
  }).join(',\n')}
};
`;
  // simpler: export raw method strings as functions bound to ctrl - rewrite below
}

console.log('Run manual split - script extracts for verification only');
for (const [file, methods] of Object.entries(groups)) {
  const out = methods.map((m) => extractMethod(m)).join('\n\n');
  fs.writeFileSync(path.join(chatDir, `${file}.methods.txt`), out);
  console.log(file, methods.length, 'methods', out.split('\n').length, 'lines');
}