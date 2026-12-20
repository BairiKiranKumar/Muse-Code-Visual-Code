'use strict';
/**
 * Installs the review hook in the user's Muse `settings.json`.
 *
 * The command goes through a small wrapper script because Muse clears the hook
 * environment (no `node` guaranteed on PATH) and, on Windows, escapes quote
 * characters before `cmd` sees them. So on Windows the command is the wrapper's
 * bare path: `cmd` accepts spaces in it, but not quotes.
 */
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { writeAtomic } = require('../review/review-server');
const identity = require('../shared/identity.json');

const LEGACY_EXTENSION_IDS = ['muse-local.muse-code'];

const MATCHER = 'write_file|edit_file|powershell|bash|shell|sh';
const TIMEOUT_SECONDS = 1800;

function settingsPath(env = process.env) {
  const base = env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(base, 'muse', 'settings.json');
}

/** Missing wrapper runtime exits 0 (the panel cannot be open); any failure exits 2. */
function wrapperScript(platform, runtime) {
  if (platform === 'win32') {
    const exe = runtime.replace(/%/g, '%%');
    return [
      '@echo off',
      `if not exist "${exe}" exit /b 0`,
      'set ELECTRON_RUN_AS_NODE=1',
      `"${exe}" "%~dp0review-hook.js"`,
      'if not "%errorlevel%"=="0" exit /b 2',
      'exit /b 0',
      '',
    ].join('\r\n');
  }
  const quote = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
  return [
    '#!/bin/sh',
    `[ -x ${quote(runtime)} ] || exit 0`,
    `ELECTRON_RUN_AS_NODE=1 ${quote(runtime)} "$(dirname "$0")/review-hook.js" || exit 2`,
    'exit 0',
    '',
  ].join('\n');
}

const CMD_UNSAFE = /[&<>()@^|%!,;=]/;

function shortPath(file) {
  try {
    return cp.execSync(`for %I in ("${file}") do @echo %~sI`, { shell: process.env.ComSpec || 'cmd.exe' })
      .toString().trim();
  } catch { return ''; }
}

function hookCommand(platform, wrapper, toShort = shortPath) {
  if (platform !== 'win32') return `sh '${wrapper.replace(/'/g, `'\\''`)}'`;
  if (!CMD_UNSAFE.test(wrapper)) return wrapper;
  const short = toShort(wrapper);
  if (short && !CMD_UNSAFE.test(short) && !/\s/.test(short)) return short;
  throw new Error(`The hook path contains characters cmd.exe cannot run: ${wrapper}`);
}

function readSettings(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (err) {
    if (err.code === 'ENOENT') return { data: {}, existed: false };
    throw err;
  }
  if (!text.trim()) return { data: {}, existed: true };
  const data = JSON.parse(text.replace(/^\uFEFF/, '')); // throws: never overwrite a file we cannot read
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error(`${file} is not a JSON object`);
  return { data, existed: true };
}

const ownedBy = (dir) => (command) => String(command || '').toLowerCase().includes(dir.toLowerCase());

function isExtensionHook(command, extensionId = identity.extensionId) {
  const c = String(command || '').toLowerCase();
  const id = String(extensionId || '').toLowerCase();
  if (id && c.includes(id)) return true;
  return LEGACY_EXTENSION_IDS.some((legacy) => c.includes(String(legacy).toLowerCase()));
}

function hookOwnedBy(dir, extensionId) {
  return (command) => ownedBy(dir)(command) || isExtensionHook(command, extensionId);
}

/** Returns a copy of `settings` without the hook entries `isOurs` matches. */
function withoutHook(settings, isOurs) {
  const next = JSON.parse(JSON.stringify(settings));
  const groups = next.hooks && next.hooks.PreToolUse;
  if (!Array.isArray(groups)) return next;
  next.hooks.PreToolUse = groups
    .map((g) => ({ ...g, hooks: (g.hooks || []).filter((h) => !isOurs(h.command)) }))
    .filter((g) => g.hooks.length);
  if (!next.hooks.PreToolUse.length) delete next.hooks.PreToolUse;
  if (!Object.keys(next.hooks).length) delete next.hooks;
  return next;
}

function withHook(settings, command, isOurs) {
  const next = withoutHook(settings, (c) => c === command || isOurs(c));
  if (next.schema_version === undefined) next.schema_version = 1;
  next.hooks = next.hooks || {};
  next.hooks.PreToolUse = next.hooks.PreToolUse || [];
  next.hooks.PreToolUse.push({
    matcher: MATCHER,
    hooks: [{ type: 'command', command, timeout: TIMEOUT_SECONDS }],
  });
  return next;
}

function hasHook(settings, command) {
  const groups = (settings.hooks && settings.hooks.PreToolUse) || [];
  return groups.some((g) => (g.hooks || []).some((h) => h.command === command));
}

/** Refresh the script and wrapper in `dir`. Safe to run on every activation. */
function writeHookFiles({ dir, scriptSource, runtime, platform = process.platform }) {
  fs.mkdirSync(path.join(dir, 'hosts'), { recursive: true });
  writeAtomic(path.join(dir, 'review-hook.js'), fs.readFileSync(scriptSource));
  const wrapper = path.join(dir, platform === 'win32' ? 'hook.cmd' : 'hook.sh');
  writeAtomic(wrapper, wrapperScript(platform, runtime));
  if (platform !== 'win32') fs.chmodSync(wrapper, 0o700);
  return hookCommand(platform, wrapper);
}

function settingsText(data) {
  return `${JSON.stringify(data, null, 2)}\n`;
}

/** @returns {boolean} whether the file was written */
function writeSettings(file, data, existed) {
  const nextText = settingsText(data);
  let mode;
  if (existed) {
    const previousText = fs.readFileSync(file, 'utf8');
    if (previousText === nextText) return false;
    try { mode = fs.statSync(file).mode; } catch {}
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const backup = `${file}.muse-code-backup`;
  if (existed && !fs.existsSync(backup)) fs.copyFileSync(file, backup);
  writeAtomic(file, nextText);
  if (mode !== undefined) {
    try { fs.chmodSync(file, mode); } catch {}
  }
  return true;
}

function installHook({ file, command, dir, extensionId = identity.extensionId }) {
  const { data, existed } = readSettings(file);
  writeSettings(file, withHook(data, command, hookOwnedBy(dir, extensionId)), existed);
}

function uninstallHook({ file, dir, extensionId = identity.extensionId }) {
  const { data, existed } = readSettings(file);
  if (!existed) return;
  const next = withoutHook(data, hookOwnedBy(dir, extensionId));
  if (JSON.stringify(next) !== JSON.stringify(data)) writeSettings(file, next, existed);
}

function isInstalled({ file, command }) {
  try { return hasHook(readSettings(file).data, command); } catch { return false; }
}

/**
 * Run the installed command once the way Muse does and expect a clean pass for
 * an unknown session. Returns '' on success, else the reason.
 */
function selfTest(command, platform = process.platform) {
  return new Promise((resolve) => {
    const options = { env: { PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, TEMP: process.env.TEMP } };
    const child = platform === 'win32'
      ? cp.spawn(process.env.ComSpec || 'cmd.exe', ['/c', `"${command}"`], { ...options, windowsVerbatimArguments: true })
      : cp.spawn('/bin/sh', ['-c', command], options);
    let stderr = '';
    const timer = setTimeout(() => { child.kill(); resolve('the hook did not finish within 20 seconds'); }, 20000);
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', (err) => { clearTimeout(timer); resolve(err.message); });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve(code === 0 ? '' : `exit code ${code}: ${stderr.trim().slice(0, 300)}`);
    });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify({ session_id: 'self-test', tool_name: 'write_file', tool_input: {} }));
  });
}

module.exports = {
  MATCHER, TIMEOUT_SECONDS, settingsPath, wrapperScript, hookCommand, readSettings,
  withHook, withoutHook, hasHook, ownedBy, isExtensionHook, hookOwnedBy, settingsText, writeSettings,
  writeHookFiles, installHook, uninstallHook, isInstalled, selfTest,
};
