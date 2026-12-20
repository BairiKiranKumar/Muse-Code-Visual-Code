'use strict';
/** Finding and running the `muse` executable. */
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

function windowsEngineIn(dir) {
  try {
    const versionFile = path.join(dir, '.muse-version');
    if (fs.existsSync(versionFile)) {
      const version = fs.readFileSync(versionFile, 'utf8').trim();
      const engine = path.join(dir, `muse-bin-${version}.exe`);
      if (version && fs.existsSync(engine)) return engine;
    }
    const engines = fs.readdirSync(dir).filter((name) => /^muse-bin-.*\.exe$/i.test(name)).sort();
    if (engines.length) return path.join(dir, engines[engines.length - 1]);
  } catch {}
  return '';
}

/** Only machine-wide or default `executablePath`; never workspace-level (B1). */
function pickExecutablePath(inspected) {
  if (!inspected || typeof inspected !== 'object') return 'muse';
  const global = inspected.globalValue;
  if (global != null && String(global).trim()) return String(global).trim();
  const fallback = inspected.defaultValue;
  return (fallback != null ? String(fallback) : 'muse').trim() || 'muse';
}

/**
 * `configured` is the `museCode.executablePath` setting. A full path wins; a bare
 * name is looked up in the usual install folders, since editors often start with
 * a minimal PATH. Relative paths (e.g. `./bin/muse`) are refused (B1).
 */
function resolveExecutable(configured) {
  const name = (configured || 'muse').trim();
  const home = os.homedir();
  if (name.includes('/') || name.includes('\\')) {
    const expanded = name.replace(/^~(?=$|[/\\])/, home);
    if (!path.isAbsolute(expanded)) return resolveExecutable('muse');
    if (process.platform === 'win32' && /\.cmd$/i.test(expanded)) {
      return windowsEngineIn(path.dirname(expanded)) || expanded;
    }
    return expanded;
  }
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  if (process.platform === 'win32') {
    const installDir = path.join(process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'Programs', 'muse');
    if (name === 'muse') {
      const engine = windowsEngineIn(installDir);
      if (engine) return engine;
    }
    for (const dir of [...dirs, path.join(home, '.local', 'bin')]) {
      if (name === 'muse') {
        const engine = windowsEngineIn(dir);
        if (engine) return engine;
      }
      const exe = path.join(dir, `${name}.exe`);
      if (fs.existsSync(exe)) return exe;
    }
    return name;
  }
  for (const dir of [path.join(home, '.local', 'bin'), ...dirs, '/opt/homebrew/bin', '/usr/local/bin']) {
    const candidate = path.join(dir, name);
    if (fs.existsSync(candidate)) return candidate;
  }
  return name;
}

function spawnMuse(exe, args, cwd) {
  if (process.platform === 'win32' && /\.cmd$/i.test(exe)) {
    const quote = (a) => `"${String(a).replace(/"/g, '""')}"`;
    return cp.spawn(process.env.ComSpec || 'cmd.exe',
      ['/d', '/s', '/c', `"${[quote(exe), ...args.map(quote)].join(' ')}"`],
      { cwd, windowsVerbatimArguments: true });
  }
  return cp.spawn(exe, args, { cwd });
}

function runCapture(exe, args, cwd, timeoutMs = 10000) {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let child;
    try { child = spawnMuse(exe, args, cwd); }
    catch (err) { resolve({ code: -1, stdout, stderr: err.message }); return; }
    const timer = setTimeout(() => { try { child.kill(); } catch {} }, timeoutMs);
    const finish = (code, extra) => { clearTimeout(timer); resolve({ code, stdout, stderr: extra || stderr }); };
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', (err) => finish(-1, err.message));
    child.on('close', (code) => finish(code == null ? -1 : code));
  });
}

module.exports = { windowsEngineIn, pickExecutablePath, resolveExecutable, spawnMuse, runCapture };
