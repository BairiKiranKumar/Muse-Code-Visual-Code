'use strict';
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const hostDir = path.join(root, 'src', 'host');
const src = fs.readFileSync(path.join(root, 'lib', 'host.js'), 'utf8');
const classBody = src.slice(src.indexOf('class HostManager'));

const groups = {
  'review-setup': ['setUpReview', 'enableReview', 'disableReview', 'routeReview', 'own'],
  trust: ['decideTrust', 'resetTrust', 'contributorModeOn'],
  process: ['loadSdk', 'serveArgs', 'sessionConfig', 'ensureClient', 'restart', 'close'],
  usage: ['setUsage', 'fetchCliUsage'],
};

const imports = {
  'review-setup': `'use strict';
const vscode = require('vscode');
const path = require('path');
const hooks = require('../security/hooks');
`,
  trust: `'use strict';
const vscode = require('vscode');
const path = require('path');
const hooks = require('../security/hooks');
const { scanTrustFiles } = require('../security/trust-scan');
const { config, hasWorkspace } = require('./config');
`,
  process: `'use strict';
const path = require('path');
const { pathToFileURL } = require('url');
const cli = require('./cli');
const { config, workspaceRoot, executable, ideHandlers } = require('./config');
const { startIdeTools } = require('./idetools');
`,
  usage: `'use strict';
const fmt = require('../shared/format');
const { executable, workspaceRoot } = require('./config');
const cli = require('./cli');
`,
};

function extractMethod(name) {
  const patterns = [new RegExp(`\\n  async ${name}\\(`), new RegExp(`\\n  ${name}\\(`)];
  let start = -1;
  for (const re of patterns) {
    const m = classBody.match(re);
    if (m) { start = m.index + 1; break; }
  }
  if (start < 0) throw new Error(`host method not found: ${name}`);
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
  const content = `${imports[file]}\n${fns.join('\n\n')}\n\nmodule.exports = {\n  ${methods.join(',\n  ')},\n};\n`;
  fs.writeFileSync(path.join(hostDir, `${file}.js`), content);
  console.log(`${file}.js: ${content.split('\n').length} lines`);
}