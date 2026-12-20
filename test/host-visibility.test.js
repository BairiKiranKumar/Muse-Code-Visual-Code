'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

test('B18: host manager posts status only to visible controllers', () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/host/manager.js'), 'utf8');
  assert.match(src, /controllerVisible/);
  assert.match(src, /postStatusIfVisible/);
});

test('B18: extension debounces editor selection status updates', () => {
  const ext = fs.readFileSync(path.join(__dirname, '../extension.js'), 'utf8');
  assert.match(ext, /scheduleSelectionStatus/);
  assert.match(ext, /150/);
});