'use strict';
/** Pure helpers shared by the extension host (unit-tested, no vscode import). */

function clampPercent(p) {
  const n = Number(p);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, n));
}

function formatTokens(n) {
  const v = Number(n) || 0;
  if (v >= 1e6) return `${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)}M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(v >= 1e4 ? 0 : 1)}k`;
  return String(Math.round(v));
}

function formatReset(resetsAtMs, nowMs) {
  const diff = Number(resetsAtMs) - (nowMs == null ? Date.now() : nowMs);
  if (!Number.isFinite(diff)) return '';
  if (diff <= 0) return 'resetting…';
  const mins = Math.round(diff / 60000);
  if (mins < 60) return `resets in ${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 48) return `resets in ${hours}h ${mins % 60}m`;
  const days = Math.floor(hours / 24);
  return `resets in ${days}d ${hours % 24}h`;
}

/** Normalize a SubscriptionUsage into render-ready rows. */
function usageRows(usage, nowMs) {
  if (!usage) return [];
  const rows = [];
  if (usage.window) {
    const hours = usage.window.windowDurationMins
      ? Math.round(usage.window.windowDurationMins / 60)
      : 5;
    rows.push({
      id: 'window',
      label: `${hours}h limit`,
      usedPercent: Number(usage.window.usedPercent) || 0,
      barPercent: clampPercent(usage.window.usedPercent),
      reset: formatReset(usage.window.resetsAtMs, nowMs),
      resetsAtMs: Number(usage.window.resetsAtMs) || 0,
      windowMins: Number(usage.window.windowDurationMins) || 300,
    });
  }
  if (usage.weekly) {
    rows.push({
      id: 'weekly',
      label: 'Weekly limit',
      usedPercent: Number(usage.weekly.usedPercent) || 0,
      barPercent: clampPercent(usage.weekly.usedPercent),
      reset: formatReset(usage.weekly.resetsAtMs, nowMs),
      resetsAtMs: Number(usage.weekly.resetsAtMs) || 0,
      windowMins: 7 * 24 * 60,
    });
  }
  return rows;
}

/** Parse `muse usage --json` stdout into a SubscriptionUsage-shaped object. */
function parseCliUsage(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    for (let i = lines.length - 1; i >= 0; i--) {
      try { data = JSON.parse(lines[i]); break; } catch {}
    }
  }
  const allowance = data && data.allowance;
  if (!allowance || typeof allowance !== 'object') return null;
  if (!allowance.window && !allowance.weekly && !allowance.tier) return null;
  return {
    tier: allowance.tier || '',
    window: allowance.window || undefined,
    weekly: allowance.weekly || undefined,
    asOfMs: allowance.asOfMs,
    source: allowance.source,
  };
}

function contextRow(contextUsage) {
  if (!contextUsage) return null;
  const used = Number(contextUsage.usedTokens) || 0;
  const windowTokens = Number(contextUsage.windowTokens) || 0;
  const percent = windowTokens > 0 ? (used / windowTokens) * 100 : null;
  return {
    usedTokens: used,
    windowTokens,
    percent,
    barPercent: percent == null ? 0 : clampPercent(percent),
    pressure: contextUsage.pressure || 'normal',
    label:
      percent == null
        ? `${formatTokens(used)} tokens`
        : `${formatTokens(used)} / ${formatTokens(windowTokens)} (${Math.round(percent)}%)`,
  };
}

const SLASH_COMMANDS = [
  'compact', 'clear', 'new', 'model', 'effort', 'approval', 'history',
  'fork', 'rename', 'rewind', 'usage', 'skills', 'tasks', 'subagents', 'agent', 'recap', 'help',
];

/** Parse a composer slash command. Returns null for normal prompts. */
function parseSlash(text) {
  const trimmed = String(text || '').trim();
  const match = /^\/([a-zA-Z][\w-]*)\s*([\s\S]*)$/.exec(trimmed);
  if (!match) return null;
  const name = match[1].toLowerCase();
  if (!SLASH_COMMANDS.includes(name)) return null; // may be a skill: let host resolve
  return { name, args: match[2].trim() };
}

/** One-line summary of a tool call item for its card header. */
function toolSummary(item) {
  if (!item) return '';
  if (item.bashTitle) return item.bashTitle;
  if (item.displayLabel && item.displayLabel.text) return item.displayLabel.text;
  if (item.statusLine) return item.statusLine;
  let args = null;
  try { args = item.args ? JSON.parse(item.args) : null; } catch { args = null; }
  if (args && typeof args === 'object') {
    for (const key of ['command', 'path', 'file_path', 'filePath', 'query', 'pattern', 'url', 'description', 'objective']) {
      if (typeof args[key] === 'string' && args[key]) return args[key].slice(0, 160);
    }
  }
  return item.fallbackText || '';
}

/** Extract a file path a tool call touched, if it names one. */
function toolFilePath(item) {
  if (!item || !item.args) return '';
  try {
    const args = JSON.parse(item.args);
    for (const key of ['path', 'file_path', 'filePath', 'filename', 'file']) {
      if (typeof args[key] === 'string' && args[key]) return args[key];
    }
  } catch { /* almost-JSON args: no path */ }
  return '';
}

function approvalSubjectText(request) {
  if (!request) return '';
  const subject = request.subject || {};
  if (subject.kind === 'shell' && Array.isArray(subject.stages)) {
    return subject.stages
      .map((s) => (Array.isArray(s.argv) ? s.argv.join(' ') : ''))
      .filter(Boolean)
      .join('  |  ');
  }
  const parts = [subject.kind, subject.path, subject.url, subject.description]
    .filter((v) => typeof v === 'string' && v);
  if (parts.length) return parts.join(' · ');
  return request.rawArgs ? String(request.rawArgs).slice(0, 400) : '';
}

/** Remove the editor context the panel appends to prompts (for titles and history). */
function stripContext(text) {
  return String(text || '').replace(/<ide_context>[\s\S]*?(<\/ide_context>|$)/g, '').trim();
}

/** `@path#L3-9` mentions, whose lines the host attaches to the prompt. */
function lineMentions(text) {
  const out = [];
  const re = /(?:^|\s)@([^\s@#]+)#L(\d+)(?:-L?(\d+))?/g;
  for (let m = re.exec(String(text || '')); m; m = re.exec(String(text || ''))) {
    const start = Math.max(1, Number(m[2]));
    out.push({ path: m[1], start, end: Math.max(start, Number(m[3] || m[2])) });
  }
  return out;
}

/** Rank paths for the @ menu: basename hits first, then in-order characters. */
function rankFiles(files, query, limit = 12) {
  const q = String(query || '').toLowerCase();
  if (!q) return files.slice(0, limit);
  const scored = [];
  for (const file of files) {
    const lower = file.toLowerCase();
    const base = lower.slice(lower.lastIndexOf('/') + 1);
    let score;
    if (base.startsWith(q)) score = 0;
    else if (base.includes(q)) score = 1;
    else if (lower.includes(q)) score = 2;
    else {
      let i = 0;
      for (const ch of lower) if (ch === q[i]) i += 1;
      if (i < q.length) continue;
      score = 3;
    }
    scored.push([score, file.length, file]);
  }
  scored.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2].localeCompare(b[2]));
  return scored.slice(0, limit).map((x) => x[2]);
}

module.exports = {
  clampPercent, formatTokens, formatReset, usageRows, parseCliUsage, contextRow,
  parseSlash, SLASH_COMMANDS, stripContext, lineMentions, rankFiles, toolSummary, toolFilePath, approvalSubjectText,
};
