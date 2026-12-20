'use strict';
const { lineStats } = require('../review/editsim');
const { parseArgs, readBytes } = require('./shared');

function recordsForTurn(sessionId, turnId, host) {
  const data = host.checkpoints.load(sessionId);
  const since = data.turns[turnId];
  if (!since) return [];
  return data.records.filter((r) => r.at >= since && r.afterHash);
}

function postTurnSummary(params) {
  const turnId = params.turnId || (params.turn && params.turn.turnId);
  if (!turnId || !this.sessionId) return;
  const records = recordsForTurn(this.sessionId, turnId, this.host);
  let files = 0;
  let added = 0;
  let removed = 0;
  for (const record of records) {
    if (record.skipped) continue;
    files += 1;
    const before = record.existed ? Buffer.from(record.before, 'base64').toString('utf8') : '';
    const afterBuf = readBytes(record.target);
    const after = afterBuf ? afterBuf.toString('utf8') : '';
    const stats = lineStats(before, after);
    added += stats.added || 0;
    removed += stats.removed || 0;
  }
  const shellMayHaveChanged = this.allItems().some((item) => {
    if (item.turnId !== turnId || item.kind !== 'toolCall' || item.status !== 'completed') return false;
    const args = parseArgs(item.args);
    const tool = item.tool || (args && args.tool);
    return /powershell|bash|shell/i.test(String(tool || item.toolSummary || ''));
  });
  if (!files && !shellMayHaveChanged) return;
  const parts = [];
  if (files) parts.push(`${files} file${files === 1 ? '' : 's'} changed +${added} −${removed}`);
  else parts.push('Files may have changed');
  let text = parts.join(', ');
  if (shellMayHaveChanged) {
    text += '. A shell command ran; changes it made outside Muse edits cannot be restored from checkpoints.';
  }
  this.post({
    type: 'turnSummary',
    turnId,
    text,
    fileCount: files,
    added,
    removed,
    shellWarning: shellMayHaveChanged,
    reviewAction: files > 0,
    rewindAction: true,
  });
}

module.exports = { postTurnSummary, recordsForTurn };