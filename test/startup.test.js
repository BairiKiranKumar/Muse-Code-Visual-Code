'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const manifest = JSON.parse(read('package.json'));

test('B6: connects on editor startup without opening the panel', () => {
  assert.ok(manifest.activationEvents.includes('onView:museCode.chat'));
  assert.ok(manifest.activationEvents.includes('onStartupFinished'),
    'extension must activate when the editor finishes starting');
  const ext = read('extension.js');
  assert.match(ext, /runStartupConnect/);
  assert.match(ext, /connectOnStartup/);
  assert.doesNotMatch(ext, /activation stays fast.*No CLI spawns/s);
});

test('connectOnStartup defaults to true', () => {
  const setting = manifest.contributes.configuration.properties['museCode.connectOnStartup'];
  assert.equal(setting.default, true);
});

test('new chat opens in an editor tab by default', () => {
  const setting = manifest.contributes.configuration.properties['museCode.openNewChatInTab'];
  assert.equal(setting.default, true);
});

test('task list collapses from its header', () => {
  const main = read('webview/app/main.tsx');
  assert.match(main, /aria-expanded=\{open\}/, 'the Tasks header button reports its expanded state');
  assert.match(main, /aria-controls="task-list-items"/, 'the toggle controls the task list');
});

test('chat layout: transcript scrolls, composer sticks to the bottom at any height', () => {
  const css = read('webview/app/app.css');
  assert.match(css, /100dvh/, 'root height must anchor to the viewport, not the host-sized body');
  const main = read('webview/app/main.tsx');
  assert.match(main, /overflow-y-auto overscroll-contain/, 'the transcript is the scrollable region');
  assert.match(main, /footer className="sticky bottom-0/, 'the composer bar sticks to the bottom');
});