'use strict';
const os = require('os');
const identity = require('../shared/identity.json');

/** @type {Set<string>} */
const secrets = new Set();
let homes = null;

function registerSecret(value) {
  if (value && typeof value === 'string' && value.length >= 8) secrets.add(value);
}

function homePaths() {
  if (homes) return homes;
  homes = [os.homedir()];
  if (process.platform === 'win32') {
    try {
      const cp = require('child_process');
      const short = cp.execSync(
        `for %I in ("${os.homedir()}") do @echo %~sI`,
        { shell: process.env.ComSpec || 'cmd.exe' },
      ).toString().trim();
      if (short && short !== homes[0]) homes.push(short);
    } catch {}
  }
  return homes;
}

function redact(text) {
  let out = String(text);
  for (const home of homePaths()) {
    if (home.length > 2) out = out.split(home).join('~');
  }
  if (identity.email) out = out.split(identity.email).join('[email]');
  const account = identity.email ? identity.email.split('@')[0] : '';
  if (account.length > 2) out = out.split(account).join('[account]');
  const user = process.env.USERNAME || process.env.USER || '';
  if (user.length > 2 && user !== account) out = out.split(user).join('[user]');
  for (const secret of secrets) out = out.split(secret).join('[redacted]');
  return out;
}

function createRedactingOutput(channel) {
  return {
    show: (...args) => channel.show(...args),
    appendLine: (line) => channel.appendLine(redact(line)),
    append: (chunk) => channel.append(redact(chunk)),
  };
}

function resetForTests() {
  secrets.clear();
  homes = null;
}

module.exports = { registerSecret, redact, createRedactingOutput, resetForTests };