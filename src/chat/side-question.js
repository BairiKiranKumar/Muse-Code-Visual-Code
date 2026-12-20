'use strict';
const crypto = require('crypto');
const { isMethodUnavailable } = require('../host/auth');
const { requestTimeout, REQUEST_MS, SESSION_OPEN_MS } = require('../host/connection');
const { workspaceRoot } = require('../host/config');

async function askSideQuestion(text) {
  const question = String(text || '').trim();
  if (!question) return;
  const session = await this.ensureSession();
  const client = this.host.client;
  if (!client) return;
  const commandId = crypto.randomUUID();
  let sideEnvelope;
  try {
    sideEnvelope = await requestTimeout(
      client.request('session/sideChat', { sessionId: session.sessionId, commandId }),
      REQUEST_MS,
      'session/sideChat timed out',
    );
  } catch (err) {
    if (isMethodUnavailable(err)) {
      this.host.sideChatCapable = false;
      this.notice('Side questions are not supported on this Muse host.', true);
    } else {
      this.notice(`Side question failed: ${err.message}`, true);
    }
    return;
  }
  this.host.sideChatCapable = true;
  const sideId = sideEnvelope && sideEnvelope.session && sideEnvelope.session.sessionId;
  if (!sideId) {
    this.notice('Side question failed: no side session id.', true);
    return;
  }
  let sideSession;
  try {
    sideSession = await requestTimeout(
      client.resumeSession({ sessionId: sideId, workspaceRoot: this.chatRoot || workspaceRoot() }),
      SESSION_OPEN_MS,
      'Side session open timed out',
    );
  } catch (err) {
    this.notice(`Side question failed: ${err.message}`, true);
    return;
  }
  let answer = '';
  const abort = new AbortController();
  const reader = (async () => {
    try {
      for await (const event of sideSession.events({ signal: abort.signal })) {
        const item = event.item;
        if (item && item.kind === 'agentMessage' && (item.text || item.displayText)) {
          answer = item.text || item.displayText || '';
        }
        const method = event.frame && event.frame.method;
        if (method === 'turn/completed') break;
      }
    } catch { /* timeout or leave */ }
  })();
  try {
    const turn = await sideSession.sendUserTurn({ input: [{ type: 'text', text: question }] });
    await turn.completed;
  } catch (err) {
    abort.abort();
    this.notice(`Side question failed: ${err.message}`, true);
    return;
  }
  abort.abort();
  await reader.catch(() => {});
  try { await client.request('session/leave', { sessionId: sideId }); } catch { /* best effort */ }
  if (!answer) answer = 'No answer text was returned.';
  this.post({ type: 'sideAnswer', id: commandId, question, text: answer });
}

function trySideSlash(text) {
  const m = /^\/btw\s+([\s\S]+)$/.exec(String(text || '').trim());
  if (!m) return false;
  if (!this.host.sideChatCapable && this.host.sideChatCapable !== false) {
    // optimistic: first try will set capability
  }
  this.askSideQuestion(m[1].trim()).catch((err) => this.notice(err.message, true));
  return true;
}

module.exports = { askSideQuestion, trySideSlash };