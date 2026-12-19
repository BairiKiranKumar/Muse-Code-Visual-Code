'use strict';
/** What `--trust-workspace` would load from a folder, and a fingerprint of it. */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOTS = ['.muse', '.agents', 'AGENTS.md'];
const MAX_FILES = 200;

function walk(base, rel, out) {
  if (out.length >= MAX_FILES) return;
  let stat;
  try { stat = fs.lstatSync(path.join(base, rel)); } catch { return; }
  if (stat.isFile()) { out.push(rel); return; }
  if (!stat.isDirectory()) return; // links are not followed
  let names = [];
  try { names = fs.readdirSync(path.join(base, rel)).sort(); } catch { return; }
  for (const name of names) walk(base, `${rel}/${name}`, out);
}

function scanTrustFiles(root) {
  const files = [];
  for (const entry of ROOTS) walk(root, entry, files);
  const hash = crypto.createHash('sha256');
  for (const rel of files) {
    hash.update(`${rel}\0`);
    try { hash.update(fs.readFileSync(path.join(root, rel))); } catch {}
    hash.update('\0');
  }
  return { files, hash: hash.digest('hex') };
}

module.exports = { scanTrustFiles };
