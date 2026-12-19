'use strict';
/**
 * Predicts what Muse's native `write_file` / `edit_file` will produce, for the
 * diff preview. It is only a preview: after the write the real file is compared
 * with this and any difference is reported.
 */
const path = require('path');

const WRITE_TOOLS = new Set(['write_file', 'edit_file']);

function targetPath(payload) {
  const input = (payload && payload.tool_input) || {};
  const file = input.path || input.file_path || input.filePath;
  if (typeof file !== 'string' || !file) return '';
  return path.resolve(payload.cwd || process.cwd(), file);
}

function countOf(text, find) {
  let count = 0;
  for (let i = text.indexOf(find); i >= 0; i = text.indexOf(find, i + find.length)) count += 1;
  return count;
}

/** @returns {{ok: boolean, after: string, note: string}} `current` is null for a new file. */
function propose(current, toolName, input) {
  if (toolName === 'write_file' && typeof input.content === 'string') {
    return { ok: true, after: input.content, note: '' };
  }
  if (toolName !== 'edit_file' || typeof input.find !== 'string' || typeof input.replace !== 'string') {
    return { ok: false, after: '', note: `No preview for ${toolName}.` };
  }
  if (current === null) return { ok: false, after: '', note: 'The file does not exist yet.' };
  let { find, replace } = input;
  if (!find) return { ok: false, after: '', note: 'The text to replace is empty.' };
  let count = countOf(current, find);
  if (!count && current.includes('\r\n')) {
    const crlf = (s) => s.replace(/\r?\n/g, '\r\n');
    find = crlf(find);
    replace = crlf(replace);
    count = countOf(current, find);
  }
  if (!count) return { ok: false, after: '', note: 'The text to replace was not found in the file.' };
  const at = current.indexOf(find);
  return {
    ok: true,
    after: current.slice(0, at) + replace + current.slice(at + find.length),
    note: count > 1 ? `The text to replace appears ${count} times; the preview changes the first one.` : '',
  };
}

/** Added and removed line counts for the card header. */
function lineStats(before, after) {
  const a = before ? before.split(/\r?\n/) : [];
  const b = after ? after.split(/\r?\n/) : [];
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA -= 1; endB -= 1; }
  return { added: endB - start, removed: endA - start };
}

/** Stable key matching a hook call to the tool item Muse reports. */
function callKey(toolName, input) {
  const sorted = Object.keys(input || {}).sort().map((k) => [k, input[k]]);
  return `${toolName}:${JSON.stringify(sorted)}`;
}

module.exports = { WRITE_TOOLS, targetPath, propose, lineStats, callKey };
