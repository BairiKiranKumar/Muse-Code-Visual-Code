'use strict';
/** Resolve paths for opening files from chat; reject escapes and unsafe targets (B15). */
const fs = require('fs');
const path = require('path');

const WIN_DEVICE = /^\\\\[?.\\]/i;
const WIN_UNC = /^\\\\[^\\?./]/;
const POSIX_DEV = /^\/dev(?:\/|$)/;

function isBlockedPath(raw) {
  if (!raw || typeof raw !== 'string') return true;
  const norm = raw.replace(/\//g, '\\');
  if (process.platform === 'win32') {
    if (WIN_DEVICE.test(norm) || WIN_UNC.test(norm)) return true;
    if (norm.startsWith('//') && !norm.startsWith('//?')) return true;
  } else if (POSIX_DEV.test(raw)) return true;
  return false;
}

function realpathSafe(file) {
  return fs.realpathSync.native(file);
}

function isPathInsideRoots(resolved, roots) {
  const target = path.resolve(resolved);
  for (const root of roots) {
    if (!root) continue;
    const inputRoot = path.resolve(root);
    let resolvedRoot;
    try { resolvedRoot = realpathSafe(inputRoot); } catch { continue; }
    let targetPath;
    try {
      targetPath = realpathSafe(target);
    } catch {
      const relFromInput = path.relative(inputRoot, target);
      if (relFromInput.startsWith('..') || path.isAbsolute(relFromInput)) continue;
      targetPath = path.join(resolvedRoot, relFromInput);
    }
    const rel = path.relative(resolvedRoot, path.resolve(targetPath));
    if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) return true;
  }
  return false;
}

/**
 * @param {string} rawPath user-supplied path (may include #L line suffix stripped by caller)
 * @param {string[]} workspaceRoots absolute workspace folder paths
 * @param {(file: string) => string} [realpathImpl]
 * @returns {{ ok: true, path: string } | { ok: false, reason: 'blocked'|'outside'|'missing', path?: string }}
 */
function resolveCandidatePath(rawPath, workspaceRoots, realpathImpl = realpathSafe) {
  const trimmed = String(rawPath || '').trim();
  if (!trimmed || isBlockedPath(trimmed)) return { ok: false, reason: 'blocked' };
  const roots = (workspaceRoots || []).filter(Boolean).map((r) => path.resolve(r));
  if (!roots.length) return { ok: false, reason: 'outside' };

  const candidates = path.isAbsolute(trimmed)
    ? [path.normalize(trimmed)]
    : roots.map((root) => path.join(root, trimmed));

  for (const candidate of candidates) {
    if (isBlockedPath(candidate)) return { ok: false, reason: 'blocked' };
    let resolved;
    try { resolved = realpathImpl(candidate); } catch {
      continue;
    }
    if (isBlockedPath(resolved)) return { ok: false, reason: 'blocked' };
    if (isPathInsideRoots(resolved, roots)) return { ok: true, path: resolved };
    return { ok: false, reason: 'outside', path: resolved };
  }
  return { ok: false, reason: 'missing' };
}

function workspaceFolderPaths() {
  try {
    const vscode = require('vscode');
    const folders = vscode.workspace.workspaceFolders;
    return folders && folders.length ? folders.map((f) => f.uri.fsPath) : [];
  } catch {
    return [];
  }
}

/**
 * @param {string} rawPath
 * @param {{ confirmOutside?: (displayPath: string) => Promise<boolean>, workspaceRoots?: string[] }} [options]
 */
async function resolvePathForOpen(rawPath, options = {}) {
  const roots = options.workspaceRoots || workspaceFolderPaths();
  const result = resolveCandidatePath(rawPath, roots);
  if (result.ok) return result;
  if (result.ok === false && result.reason === 'outside' && result.path && options.confirmOutside) {
    const allowed = await options.confirmOutside(result.path);
    if (allowed) return { ok: true, path: result.path };
  }
  return result;
}

module.exports = {
  isBlockedPath, realpathSafe, isPathInsideRoots, resolveCandidatePath, resolvePathForOpen, workspaceFolderPaths,
};