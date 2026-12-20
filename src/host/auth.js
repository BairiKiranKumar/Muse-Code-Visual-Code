'use strict';
const { isAccountSignedIn, requestTimeout, REQUEST_MS } = require('./connection');

function vscode() {
  // Lazy load so unit tests can import validators without the vscode shim.
  return require('vscode');
}

const LOGIN_WAIT_MS = 15 * 60 * 1000;

function isHttpsUrl(url) {
  try {
    return new URL(String(url)).protocol === 'https:';
  } catch {
    return false;
  }
}

function isMethodUnavailable(err) {
  const message = String((err && err.message) || err || '');
  const code = err && err.code;
  return code === -32601 || /unknown method|not (found|supported)|Method not found/i.test(message);
}

function clearLoginWait(host) {
  if (host.loginWaiterCleanup) host.loginWaiterCleanup();
  host.loginWaiterCleanup = null;
  host.loginWaiter = null;
  host.loginWaiterResolve = null;
  host.authLoginPending = false;
}

async function readSignedIn(client) {
  const account = await requestTimeout(client.request('account/read', {}), REQUEST_MS, 'account/read timed out');
  return { signedIn: isAccountSignedIn(account), account };
}

function beginLoginWait(host) {
  clearLoginWait(host);
  host.authLoginPending = true;
  host.loginWaiter = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      clearLoginWait(host);
      reject(new Error('Sign-in timed out. Try again or sign in from the terminal.'));
    }, LOGIN_WAIT_MS);
    host.loginWaiterCleanup = () => clearTimeout(timer);
    host.loginWaiterResolve = (ok) => {
      clearLoginWait(host);
      resolve(ok);
    };
  });
  return host.loginWaiter;
}

async function completeLoginIfReady(host) {
  if (!host.client || !host.authLoginPending) return false;
  try {
    const { signedIn } = await readSignedIn(host.client);
    if (!signedIn) return false;
    if (host.loginWaiterResolve) host.loginWaiterResolve(true);
    await host.runStartupConnect({ force: true });
    host.broadcast({ type: 'notice', text: 'Signed in to Muse Code.' });
    return true;
  } catch {
    return false;
  }
}

function onAccountNotification(host, method, params) {
  if (method === 'account/changed') {
    if (isAccountSignedIn(params)) completeLoginIfReady(host).catch(() => {});
    return;
  }
  if (method === 'account/loginCompleted') {
    const outcome = params && params.outcome;
    const message = params && params.message;
    if (outcome === 'granted') {
      completeLoginIfReady(host).catch(() => {});
    } else if (host.authLoginPending) {
      clearLoginWait(host);
      const detail = message ? `: ${message}` : '';
      host.broadcast({ type: 'notice', text: `Sign-in did not finish${detail}`, isError: true });
    }
  }
}

/**
 * Start device-code login from the panel. Falls back to terminal when the method is missing.
 * @returns {Promise<'panel'|'terminal'>}
 */
async function startPanelLogin(host) {
  let client;
  try {
    client = await host.ensureClient(true);
  } catch {
    host.openTerminal('login');
    return 'terminal';
  }
  try {
    const result = await requestTimeout(
      client.request('account/loginStart', { type: 'deviceCode' }),
      REQUEST_MS,
      'account/loginStart timed out',
    );
    const url = result && result.verificationUrl;
    if (url && isHttpsUrl(url)) {
      const vsc = vscode();
      await vsc.env.openExternal(vsc.Uri.parse(url));
    } else if (url) {
      host.broadcast({ type: 'notice', text: 'Sign-in URL was blocked (not https). Use Muse in the terminal.', isError: true });
      host.openTerminal('login');
      return 'terminal';
    }
    host.broadcast({
      type: 'connection',
      state: 'signedOut',
      message: url ? 'Finish sign-in in your browser, then return here.' : 'Waiting for sign-in…',
    });
    beginLoginWait(host);
    await host.loginWaiter;
    return 'panel';
  } catch (err) {
    if (!isMethodUnavailable(err)) {
      host.broadcast({ type: 'notice', text: `Sign-in failed: ${err.message}`, isError: true });
    }
    host.openTerminal('login');
    return 'terminal';
  }
}

async function panelLogout(host) {
  let client;
  try {
    client = await host.ensureClient(true);
  } catch {
    host.openTerminal('logout');
    return 'terminal';
  }
  try {
    await requestTimeout(client.request('account/logout', {}), REQUEST_MS, 'account/logout timed out');
    host.broadcast({ type: 'notice', text: 'Signed out of Muse Code.' });
    host.setConnectionState('signedOut');
    return 'panel';
  } catch (err) {
    if (!isMethodUnavailable(err)) {
      host.broadcast({ type: 'notice', text: `Sign-out failed: ${err.message}`, isError: true });
    }
    host.openTerminal('logout');
    return 'terminal';
  }
}

module.exports = {
  isHttpsUrl,
  isMethodUnavailable,
  startPanelLogin,
  panelLogout,
  onAccountNotification,
  completeLoginIfReady,
  clearLoginWait,
  beginLoginWait,
};