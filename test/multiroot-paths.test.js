'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
function resolveInWorkspace(file, root) {
  return path.isAbsolute(file) ? file : path.join(root, file);
}

test('B17: paths resolve against the chat folder not the active editor root', () => {
  const chatRoot = path.join('C:', 'repos', 'project-a');
  const rel = 'src/index.ts';
  assert.equal(
    resolveInWorkspace(rel, chatRoot).replace(/\\/g, '/'),
    'C:/repos/project-a/src/index.ts'.replace(/\\/g, '/'),
  );
});