'use strict';

/**
 * Tolerant extraction of displayable text from `muse exec --json` JSONL.
 * The exact event shapes evolve between CLI versions, so this looks at the
 * known stable-ish fields first and never throws on an unknown shape.
 */
function extractText(event) {
  if (!event || typeof event !== 'object') return '';
  const candidates = [
    event.finalText,
    event.final_text,
    event.result && event.result.finalText,
    event.result && event.result.final_text,
    event.item && event.item.type === 'agentMessage' ? event.item.text : undefined,
    event.item && event.item.type === 'agent_message' ? event.item.text : undefined,
    typeof event.delta === 'string' ? event.delta : undefined,
    event.delta && typeof event.delta.text === 'string' ? event.delta.text : undefined,
    event.type && /delta/i.test(String(event.type)) && typeof event.text === 'string'
      ? event.text
      : undefined,
    event.message && typeof event.message.content === 'string'
      ? event.message.content
      : undefined,
    event.type === 'agentMessage' && typeof event.text === 'string' ? event.text : undefined,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.length) return c;
  }
  return '';
}

function isFinalTextEvent(event) {
  if (!event || typeof event !== 'object') return false;
  return Boolean(
    event.finalText ||
      event.final_text ||
      (event.result && (event.result.finalText || event.result.final_text)) ||
      (event.item &&
        (event.item.type === 'agentMessage' || event.item.type === 'agent_message') &&
        /completed/i.test(String(event.type || '')))
  );
}

function eventLabel(event) {
  if (!event || typeof event !== 'object') return 'event';
  const type = event.type || event.method || event.kind || 'event';
  const itemType = event.item && event.item.type ? ` · ${event.item.type}` : '';
  const tool =
    (event.item && (event.item.toolName || event.item.name)) || event.toolName || event.tool;
  return `${type}${itemType}${tool ? ` · ${tool}` : ''}`;
}

/** Build the argv for one headless run. Prompt is always last, never shelled. */
function buildExecArgs(opts) {
  const args = ['exec', '--json'];
  if (opts.workspace) args.push('--workspace', opts.workspace);
  if (opts.sessionId) args.push('--session-id', opts.sessionId);
  if (opts.model) args.push('--model', opts.model);
  if (opts.reasoningEffort) args.push('--reasoning-effort', opts.reasoningEffort);
  if (opts.approval === 'no-prompt') args.push('--disable-approval');
  if (opts.approval === 'yolo') args.push('--yolo');
  args.push(opts.prompt);
  return args;
}

module.exports = { extractText, isFinalTextEvent, eventLabel, buildExecArgs };
