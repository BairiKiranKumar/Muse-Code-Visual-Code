/* Pure formatting helpers for what the host reports. */
export const EFFORTS: Record<string, string> = { none: 'None', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max', ultra: 'Ultra' };

export const fmtNum = (n: number) => {
  const v = Number(n) || 0;
  if (v >= 1e6) return `${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)}M`;
  return v >= 1e3 ? `${Math.round(v / 1e3)}k` : String(Math.round(v));
};
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const isLive = (status: unknown) => /progress|running|active/i.test(String(status || ''));

export type StatusKind = 'run' | 'ok' | 'fail' | 'pending';
export function statusKind(status: unknown): StatusKind {
  const s = String(status || '');
  if (/fail|error|declin|reject|denied|cancel|interrupt|stop/i.test(s)) return 'fail';
  if (/complete|success|done|closed/i.test(s)) return 'ok';
  return isLive(s) ? 'run' : 'pending';
}
export function statusWord(status: unknown) {
  if (/cancel|interrupt|stop/i.test(String(status || ''))) return 'Stopped';
  return ({ run: 'Running', ok: 'Done', fail: 'Failed', pending: 'Pending' } as const)[statusKind(status)];
}

const TOOL_NAMES: [RegExp, string][] = [
  [/^read/i, 'Read'], [/^edit/i, 'Edit'], [/^write/i, 'Write'], [/bash|shell|exec|command/i, 'Run'],
  [/grep|search/i, 'Search'], [/glob|^list/i, 'List'], [/web|fetch|browse/i, 'Web'], [/subagent|spawn/i, 'Agent'],
];
export const toolName = (tool: string) => {
  const hit = TOOL_NAMES.find(([re]) => re.test(tool || ''));
  return hit ? hit[1] : String(tool || 'Tool').replace(/^mcp__/, '').replace(/__/g, ' · ');
};

export const pretty = (args: string) => { try { return JSON.stringify(JSON.parse(args), null, 2); } catch { return args; } };
export const parseArgs = (text: string): any => { try { return JSON.parse(text) || {}; } catch { return null; } };
export const lines = (text: unknown) => {
  const out = String(text ?? '').split('\n');
  if (out.length > 1 && out[out.length - 1] === '') out.pop();
  return out;
};
export const fileName = (p: string) => String(p).split(/[\\/]/).pop() || '';

export function dayGroup(iso: string) {
  const days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86400000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return days < 7 ? 'Previous 7 days' : 'Older';
}

export function ago(iso: string) {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (!Number.isFinite(mins)) return '';
  if (mins < 60) return mins < 1 ? 'now' : `${mins}m`;
  return mins < 1440 ? `${Math.round(mins / 60)}h` : `${Math.round(mins / 1440)}d`;
}

/** "Resets in 1d 22h (12/22, 00:30)", worded like the status bar tooltip. */
export function resetNote(row: any) {
  const text = row.reset ? row.reset[0].toUpperCase() + row.reset.slice(1) : '';
  if (!row.resetsAtMs) return text;
  const date = new Date(row.resetsAtMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${text} (${date.getMonth() + 1}/${date.getDate()}, ${pad(date.getHours())}:${pad(date.getMinutes())})`;
}
