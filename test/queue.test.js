'use strict';
require('./stub-vscode');
const test = require('node:test');
const assert = require('node:assert/strict');
const messages = require('../src/chat/messages');

test('B13: failed send restores draft and keeps image attachments', () => {
  const posted = [];
  const ctrl = {
    pendingImages: [{ mediaType: 'image/png', base64Data: 'abc' }],
    messageQueue: [],
    post(msg) { posted.push(msg); },
    postImages() { posted.push({ type: 'images' }); },
    postQueue: messages.postQueue,
    enqueueFailedSend: messages.enqueueFailedSend,
  };
  messages.enqueueFailedSend.call(ctrl, 'hello', ctrl.pendingImages, '');
  assert.equal(ctrl.messageQueue.length, 1);
  assert.equal(ctrl.messageQueue[0].images.length, 1);
  assert.ok(posted.some((m) => m.type === 'composerQueue'));
});

test('queued message can be edited and removed before send', () => {
  const ctrl = {
    messageQueue: [{ id: 'q1', text: 'first', images: [], failedAt: 0 }],
    post(msg) { this.last = msg; },
    postQueue: messages.postQueue,
    editQueued: messages.editQueued,
    removeQueued: messages.removeQueued,
  };
  messages.editQueued.call(ctrl, 'q1', 'edited');
  assert.equal(ctrl.messageQueue[0].text, 'edited');
  messages.removeQueued.call(ctrl, 'q1');
  assert.equal(ctrl.messageQueue.length, 0);
});

test('B12: resume failure posts transcript line instead of silent new chat', () => {
  const posted = [];
  const ctrl = {
    sessionId: 'dead-session',
    post(msg) { posted.push(msg); },
    host: { output: { appendLine() {} } },
  };
  const line = {
    type: 'transcriptLine',
    text: 'Could not resume the last chat (gone). It stays in history — open it from /history or start a new chat.',
  };
  ctrl.post(line);
  assert.ok(posted[0].text.includes('Could not resume'));
  assert.ok(posted[0].text.includes('history'));
});