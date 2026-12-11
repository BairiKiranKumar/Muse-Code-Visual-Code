'use strict';
/* Muse Code - MONO v0.5.0 webview (ReUI + Muse Dark design).
   Zero hardcoded models/efforts, zero fake/placeholder account or usage fields,
   live subagent streaming + launcher, multi-tab support, smart scroll. */
const vscode = acquireVsCodeApi();
const $ = (id) => document.getElementById(id);
const messages = $('messages');
const transcript = $('transcript');
const composer = $('composer');

let running = false;
let connected = false;
let selectedModel = '';
let selectedEffort = '';
let selectedApproval = 'onRequest';
let selectedMode = 'Manual';
let accountTier = '';
let usageRowsState = [];
let contextRowState = null;
let tokenLineState = '';
let models = [];
let skills = [];
let tasks = [];
let historySessions = [];
let activeView = 'chat';
let activePanel = 'subagents';
let accountReturnTo = 'sessions';
let usageCollapsed = false;
let sessionSearch = '';
let sessionSearchOpen = false;
let modelFilter = '';
let commandFilter = '';
let launcherRole = 'explore';
const items = new Map();
const subagents = new Map();

const ICON_PATHS = {
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.8-3.8"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  add: '<path d="M12 5v14M5 12h14"/>',
  history: '<path d="M4 12a8 8 0 1 1 2.3 5.6M4 12V6m0 6h6"/><path d="M12 8v4l3 2"/>',
  tune: '<path d="M5 7h9M18 7h1M5 17h3M12 17h7"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
  terminal: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 9l3 3-3 3M12.5 15H17"/>',
  bolt: '<path d="M13 2L4.5 13.5H11L9.5 22 19 10h-6.5L13 2z"/>',
  arrow_upward: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  expand_more: '<path d="M6 9l6 6 6-6"/>',
  filter_alt: '<path d="M4 5h16l-6.5 8v5.5L10 20v-7L4 5z"/>',
  upload_file: '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M12 17v-6M9.5 13.5L12 11l2.5 2.5"/>',
  description: '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 12h5M10 16h5"/>',
  language: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.7 3.8 9S14.5 18.4 12 21c-2.5-2.6-3.8-5.7-3.8-9S9.5 5.6 12 3z"/>',
  pan_tool: '<path d="M8 21V10.5M8 10.5a1.8 1.8 0 0 1 3.6 0V6a1.8 1.8 0 0 1 3.6 0v4.5a1.8 1.8 0 0 1 3.6 0v5c0 3-2 5.5-5.4 5.5S8 18.5 8 15z"/>',
  code: '<path d="M8.5 8L4 12l4.5 4M15.5 8L20 12l-4.5 4"/>',
  checklist: '<path d="M4 6l1.5 1.5L8 5M11 6h9M4 12l1.5 1.5L8 11M11 12h9M4 18l1.5 1.5L8 17M11 18h9"/>',
  auto_awesome: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3zM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z"/>',
  add_comment: '<path d="M4 5h16v11H9l-5 4V5z"/><path d="M12 8v5M9.5 10.5h5"/>',
  open_in_new: '<path d="M14 4h6v6M20 4L11 13M9 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-4"/>',
  image: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M4 18l5-5 3 3 3.5-3.5L20 17"/>',
  stop: '<rect x="7" y="7" width="10" height="10" rx="1.5"/>',
  chevron_right: '<path d="M9 6l6 6-6 6"/>',
  todo_done: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 12.5l2.5 2.5L16 9"/>',
  todo_active: '<rect x="4" y="4" width="16" height="16" rx="2"/><circle cx="12" cy="12" r="3"/>',
  todo_open: '<rect x="4" y="4" width="16" height="16" rx="2"/>',
};
function icon(name) {
  return `<span class="icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON_PATHS[name] || ''}</svg></span>`;
}
document.querySelectorAll('[data-icon]').forEach((el) => { el.innerHTML = icon(el.dataset.icon); });

function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function isNearBottom() {
  return messages.scrollHeight - messages.scrollTop - messages.clientHeight < 100;
}
function scrollToBottom(force) {
  if (force || isNearBottom()) messages.scrollTop = messages.scrollHeight;
}
function fmtNum(n) {
  n = Number(n) || 0;
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}k`;
  return String(Math.round(n));
}
function relativeTime(iso) {
  const t = Date.parse(iso || '');
  if (!Number.isFinite(t)) return '';
  const mins = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (mins < 60) return `${Math.max(1, mins)}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
function resetLabel(row) {
  if (row.resetsAtMs) {
    const d = new Date(row.resetsAtMs);
    const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }).toLowerCase();
    if (d.toDateString() === new Date().toDateString()) return `Resets at ${time}`;
    const day = d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
    return `Resets ${day} at ${time}`;
  }
  return row.reset ? `Resets ${row.reset.replace(/^resets\s*/i, '')}` : '';
}
function usageTitle(row) {
  if (row.id === 'weekly') return 'Weekly (7 day)';
  const hours = row.windowMins ? Math.round(row.windowMins / 60) : 5;
  return `Session (${hours}hr)`;
}
function effortShort(effort) {
  if (!effort) return '';
  return { low: 'Low', medium: 'Med', high: 'High', xhigh: 'XHigh', max: 'Max', ultra: 'Ultra', minimal: 'Min', none: 'None' }[effort] || effort;
}
function effortLong(effort) {
  if (!effort) return '';
  return { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max', ultra: 'Ultra', minimal: 'Minimal', none: 'None' }[effort] || effort;
}

function renderMarkdown(text) {
  const parts = String(text || '').split(/```(\w*)\n?([\s\S]*?)(?:```|$)/g);
  let html = '';
  const inline = (s) => s.replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  for (let i = 0; i < parts.length; i += 3) {
    const prose = parts[i] || '';
    html += prose.split(/\n{2,}/).map((block) => {
      const lines = block.split('\n').filter((l) => l.trim().length);
      if (!lines.length) return '';
      if (lines.every((l) => /^\s*[-*]\s+/.test(l))) {
        return '<ul>' + lines.map((l) => `<li>${inline(esc(l.replace(/^\s*[-*]\s+/, '')))}</li>`).join('') + '</ul>';
      }
      if (lines.length === 1 && /^#{1,4}\s+/.test(lines[0])) {
        return `<h3>${inline(esc(lines[0].replace(/^#{1,4}\s+/, '')))}</h3>`;
      }
      return `<p>${lines.map((l) => inline(esc(l))).join('<br>')}</p>`;
    }).join('');
    if (parts[i + 2] !== undefined) {
      const lang = parts[i + 1] || 'code';
      const code = parts[i + 2].replace(/\n$/, '');
      html += `<div class="code-block"><div class="code-head"><span>${esc(lang)}</span><button class="copy-btn" data-action="copyCode">Copy</button></div><pre><code>${esc(code)}</code></pre></div>`;
    }
  }
  return html;
}

function disclosure(label, bodyHtml, open) {
  return `<div class="disclosure">
    <button class="disclosure-head" data-action="toggleDisclosure" aria-expanded="${open ? 'true' : 'false'}">
      <span class="chev">${icon('chevron_right')}</span><span>${label}</span>
    </button>
    <div class="disclosure-body ${open ? '' : 'hidden'}">${bodyHtml}</div>
  </div>`;
}
function statusChip(status) {
  if (!status) return '';
  const live = /progress|run|active/i.test(String(status));
  return `<span class="chip ${live ? 'live' : ''}">${esc(status)}</span>`;
}
function prettyArgs(args) {
  try { return JSON.stringify(JSON.parse(args), null, 2); } catch { return args; }
}

function renderWelcome() {
  if ($('empty') || transcript.children.length) return;
  const el = document.createElement('section');
  el.id = 'empty';
  el.innerHTML = `
    <div class="sparkle">${icon('auto_awesome')}</div>
    <p>Use Plan mode to talk through big changes before a commit. Press
      <kbd class="kbd">Shift</kbd> <kbd class="kbd">Tab</kbd> to switch modes, or type <kbd class="kbd">/agent</kbd> to dispatch subagents.</p>`;
  messages.insertBefore(el, transcript);
}
function hideEmpty() { const e = $('empty'); if (e) e.remove(); }

function updateSubagentPill() {
  const pill = $('subagentPill');
  if (!pill) return;
  const all = [...subagents.values()];
  const active = all.filter((s) => /progress|run|active/i.test(String(s.item.controlStatus || s.item.status || '')));
  if (!all.length) { pill.classList.add('hidden'); return; }
  pill.classList.remove('hidden');
  pill.innerHTML = active.length
    ? `<span class="pulse"></span><span>${active.length} subagent${active.length > 1 ? 's' : ''}</span>`
    : `<span>${all.length} subagent${all.length > 1 ? 's' : ''}</span>`;
}

function subagentActions(item) {
  const id = esc(item.subagentId || '');
  const st = String(item.controlStatus || item.status || '').toLowerCase();
  const isRunning = /progress|run|active/.test(st);
  if (isRunning) {
    return `<div class="card-actions">
      <button data-action="sub" data-sub-action="message" data-id="${id}">Message</button>
      <button data-action="sub" data-sub-action="interrupt" data-id="${id}">Interrupt</button>
      <button data-action="sub" data-sub-action="stop" data-id="${id}">Stop</button>
    </div>`;
  }
  return `<div class="card-actions">
    <button data-action="sub" data-sub-action="readResult" data-id="${id}">View result</button>
    <button data-action="sub" data-sub-action="followup" data-id="${id}">Follow-up</button>
    <button data-action="sub" data-sub-action="resume" data-id="${id}">Resume</button>
    <button data-action="sub" data-sub-action="close" data-id="${id}">Close</button>
  </div>`;
}

function createItemEl(item) {
  hideEmpty();
  const el = document.createElement('article');
  el.className = `item kind-${item.kind || 'unknown'}`;
  el.dataset.itemId = item.itemId;
  transcript.appendChild(el);
  const record = { data: item, el, raw: item.text || '' };
  items.set(item.itemId, record);
  renderItem(record);
  scrollToBottom(true);
  return record;
}

function renderItem(record) {
  const item = record.data;
  const el = record.el;
  switch (item.kind) {
    case 'userMessage':
      el.innerHTML = `<div class="role">YOU</div><div class="user-body">${esc(item.displayText || item.text || '')}</div>`;
      break;
    case 'agentMessage':
      el.innerHTML = `<div class="role-row"><span class="role-badge">M</span><span class="role">MUSE${item.messagePhase === 'commentary' ? ' · WORKING' : ''}</span></div><div class="body">${renderMarkdown(record.raw || item.text || '…')}</div>`;
      break;
    case 'reasoning': {
      const text = (Array.isArray(item.summary) ? item.summary.join('\n') : '') || item.text || record.raw || '';
      el.innerHTML = disclosure('Thinking', `<div class="body muted">${renderMarkdown(text)}</div>`, false);
      break;
    }
    case 'toolCall': {
      const patch = item.patchSummary
        ? `<div class="patch-line">${item.patchSummary.files} file(s) · +${item.patchSummary.added} −${item.patchSummary.removed}</div>` : '';
      el.innerHTML = `
        <div class="card">
          <div class="card-head"><span class="card-title">${esc(item.tool || 'tool')}</span>${statusChip(item.status)}</div>
          ${item.toolSummary ? `<div class="card-sub mono">${esc(item.toolSummary)}</div>` : ''}
          ${patch}
          <div class="card-actions">
            ${item.filePath ? `<button data-action="openFile" data-path="${esc(item.filePath)}">Open file</button>` : ''}
            ${item.patchRefId ? `<button data-action="viewPatch" data-item="${esc(item.itemId)}" data-ref="${esc(item.patchRefId)}">View patch</button>` : ''}
            ${item.outputRefId ? `<button data-action="viewOutput" data-item="${esc(item.itemId)}" data-ref="${esc(item.outputRefId)}">Full output</button>` : ''}
          </div>
          ${item.args ? disclosure('Arguments', `<pre>${esc(prettyArgs(item.args))}</pre>`, false) : ''}
          ${item.visibleOutput || record.outputRaw ? disclosure('Output', `<pre>${esc(item.visibleOutput || record.outputRaw)}</pre>`, item.status === 'inProgress') : ''}
          ${item.failureReason ? `<div class="error-text">${esc(item.failureReason)}</div>` : ''}
        </div>`;
      break;
    }
    case 'subagent': {
      const sub = ensureSubagent(item);
      const isRunning = /progress|run|active/i.test(String(item.controlStatus || item.status || ''));
      el.innerHTML = `
        <div class="card subagent-card">
          <div class="card-head"><span class="card-title">SUBAGENT${item.role ? ' · ' + esc(item.role) : ''}</span>${statusChip(item.controlStatus || item.status)}</div>
          ${item.objective ? `<div class="card-sub">${esc(item.objective)}</div>` : ''}
          ${sub.liveText && isRunning ? `<div class="body muted">${renderMarkdown(sub.liveText.slice(-1200))}</div>` : ''}
          ${item.result && item.result.summary ? `<div class="body">${renderMarkdown(item.result.summary)}</div>` : ''}
          ${item.failureReason ? `<div class="error-text">${esc(item.failureReason)}</div>` : ''}
          ${disclosure(`Steps (${sub.steps.length})`, `<div class="steps">${sub.steps.map(stepHtml).join('')}</div>`, isRunning)}
          ${subagentActions(item)}
        </div>`;
      sub.el = el;
      updateSubagentPill();
      if (activeView === 'panel' && activePanel === 'subagents') renderPanel();
      break;
    }
    case 'compaction':
      el.innerHTML = `<div class="divider">Context compacted${item.tokensBefore ? ` · ${fmtNum(item.tokensBefore)} → ${fmtNum(item.tokensAfter || 0)} tokens` : ''}${item.reason ? ' · ' + esc(item.reason) : ''}</div>`;
      break;
    case 'workflow':
      el.innerHTML = `<div class="card"><div class="card-head"><span class="card-title">WORKFLOW</span>${statusChip(item.status)}</div>
        ${(item.children || []).map((c) => `<div class="card-sub">${esc(c.label || c.childId || '')} ${statusChip(c.status || '')}</div>`).join('')}
        ${item.finalSummary ? `<div class="body">${renderMarkdown(item.finalSummary)}</div>` : ''}</div>`;
      break;
    case 'userShell':
      el.innerHTML = `<div class="card"><div class="card-head"><span class="card-title mono">! ${esc(item.commandText || '')}</span>${statusChip(item.status)}</div>
        ${item.visibleOutput ? `<pre>${esc(item.visibleOutput)}</pre>` : ''}</div>`;
      break;
    default: {
      const text = item.fallbackText || item.text || item.message || item.label || '';
      if (!text && item.kind !== 'systemNotice') { el.innerHTML = ''; el.classList.add('hidden'); break; }
      el.classList.remove('hidden');
      el.innerHTML = `<div class="notice-line"><span class="chip">${esc(item.kind || 'event')}</span> ${esc(text)}</div>`;
    }
  }
}

function ensureSubagent(item) {
  const id = item.subagentId || item.itemId;
  if (!subagents.has(id)) subagents.set(id, { item, steps: [], liveText: '', el: null });
  const sub = subagents.get(id);
  sub.item = { ...sub.item, ...item };
  return sub;
}
function stepHtml(step) {
  const label = step.kind === 'toolCall'
    ? `${step.tool || 'tool'}${step.toolSummary ? ' · ' + step.toolSummary : ''}`
    : step.kind === 'agentMessage' ? (step.text || '').slice(0, 200)
    : step.kind === 'reasoning' ? 'Thinking…'
    : step.fallbackText || step.kind || '';
  return `<div class="step"><span class="chip">${esc(step.kind || '')}</span> ${esc(label)} ${statusChip(step.status || '')}</div>`;
}
function upsertItem(item) {
  if (!item || !item.itemId) return;
  const existing = items.get(item.itemId);
  if (!existing) { createItemEl(item); return; }
  existing.data = { ...existing.data, ...item };
  if (item.text) existing.raw = item.text;
  if (item.visibleOutput) existing.outputRaw = item.visibleOutput;
  renderItem(existing);
}
function addNotice(text, isError) {
  hideEmpty();
  const el = document.createElement('div');
  el.className = 'notice-line' + (isError ? ' error-text' : '');
  el.textContent = text;
  transcript.appendChild(el);
  scrollToBottom();
}

function addApproval(approval) {
  hideEmpty();
  const el = document.createElement('article');
  el.className = 'item approval-item';
  el.dataset.approvalId = approval.approvalId;
  el.innerHTML = `
    <div class="card approval-card">
      <div class="card-head"><span class="card-title">APPROVAL · ${esc(approval.toolName)}</span>
      ${approval.fromSubagent ? '<span class="chip">subagent</span>' : ''}
      ${approval.protectedWrite ? '<span class="chip">protected write</span>' : ''}
      ${approval.judgeEscalated ? '<span class="chip">reviewer escalated</span>' : ''}</div>
      ${approval.subject ? `<div class="card-sub mono">${esc(approval.subject)}</div>` : ''}
      ${approval.reviewerReason ? `<div class="card-sub">${esc(approval.reviewerReason)}</div>` : ''}
      ${approval.rawArgs ? disclosure('Raw arguments', `<pre>${esc(prettyArgs(approval.rawArgs))}</pre>`, false) : ''}
      <input class="feedback" type="text" placeholder="Optional feedback to Muse">
      <div class="card-actions approval-actions">
        ${approval.choices.map((c) => `<button data-action="approval" data-id="${esc(approval.approvalId)}" data-choice="${esc(c.choiceId)}" class="${c.decision === 'approved' || c.decision === 'allow' ? 'primary-btn' : ''}" title="${esc(c.rulePreview || c.scope || '')}">${esc(c.label)}</button>`).join('')}
      </div>
    </div>`;
  transcript.appendChild(el);
  scrollToBottom(true);
}
function addQuestion(prompt) {
  hideEmpty();
  if (transcript.querySelector(`[data-question-id="${CSS.escape(prompt.userInputId)}"]`)) return;
  const el = document.createElement('article');
  el.className = 'item question-item';
  el.dataset.questionId = prompt.userInputId;
  el.innerHTML = `<div class="card question-card">
    <div class="card-head"><span class="card-title">MUSE ASKS</span></div>
    ${prompt.questions.map((q, qi) => `
      <div class="question" data-qid="${esc(q.id)}" data-mode="${esc(q.mode)}">
        <div class="question-text"><strong>${esc(q.header)}</strong> ${esc(q.question)}</div>
        <div class="options">
          ${q.options.map((o) => `<button data-action="option" data-q="${qi}" data-label="${esc(o.label)}" title="${esc(o.description || '')}">${esc(o.label)}</button>`).join('')}
        </div>
        <input class="free-text" type="text" placeholder="Or type your own answer">
      </div>`).join('')}
    <div class="card-actions"><button data-action="answer" data-id="${esc(prompt.userInputId)}" class="primary-btn">Answer</button></div>
  </div>`;
  transcript.appendChild(el);
  scrollToBottom(true);
}

function showView(name) {
  activeView = name;
  $('messages').classList.toggle('hidden', name !== 'chat');
  $('viewSessions').classList.toggle('hidden', name !== 'sessions');
  $('viewAccount').classList.toggle('hidden', name !== 'account');
  $('panelView').classList.toggle('hidden', name !== 'panel');
  $('composerWrap').classList.toggle('hidden', name !== 'chat');
  $('todos').classList.toggle('hidden', name !== 'chat' || !$('todos').dataset.hasItems);
  if (name === 'sessions') { renderSessions(); vscode.postMessage({ type: 'loadSessions' }); vscode.postMessage({ type: 'refreshUsage' }); }
  if (name === 'account') { renderAccount(); vscode.postMessage({ type: 'refreshUsage' }); }
  if (name === 'panel') renderPanel();
  if (name === 'chat') scrollToBottom();
}
function showPanel(name) {
  activePanel = name;
  showView('panel');
  if (name === 'tasks') vscode.postMessage({ type: 'refreshTasks' });
  if (name === 'skills') vscode.postMessage({ type: 'refreshSkills' });
}

function usageMetersHtml() {
  if (!usageRowsState.length) return '';
  return usageRowsState.map((r) => `
    <div class="meter">
      <div class="meter-head"><span>${esc(usageTitle(r))}</span>
        <span class="pct">${Math.round(r.usedPercent)}%</span></div>
      <div class="bar" role="progressbar" aria-valuenow="${Math.round(r.usedPercent)}" aria-valuemin="0" aria-valuemax="100" aria-label="${esc(usageTitle(r))} usage">
        <div class="bar-fill ${r.usedPercent >= 90 ? 'bar-danger' : ''}" style="width:${r.barPercent}%"></div></div>
      ${resetLabel(r) ? `<span class="meter-reset">${esc(resetLabel(r))}</span>` : ''}
    </div>`).join('');
}
function contextMeterHtml() {
  if (!contextRowState) return '';
  const r = contextRowState;
  return `<div class="meter">
    <div class="meter-head"><span>Context${r.pressure && r.pressure !== 'normal' ? ' · ' + esc(r.pressure) : ''}</span>
      <span class="pct">${esc(r.label)}</span></div>
    ${r.percent != null ? `<div class="bar" role="progressbar" aria-valuenow="${Math.round(r.barPercent)}" aria-valuemin="0" aria-valuemax="100" aria-label="Context usage">
      <div class="bar-fill ${r.pressure === 'blocked' || r.barPercent >= 90 ? 'bar-danger' : ''}" style="width:${r.barPercent}%"></div></div>` : ''}
    ${tokenLineState ? `<span class="meter-reset">${esc(tokenLineState)}</span>` : ''}
  </div>`;
}
function updateInlineContext() {
  const pill = $('ctxPill');
  if (!pill) return;
  if (!contextRowState) { pill.classList.add('hidden'); return; }
  pill.classList.remove('hidden');
  pill.textContent = contextRowState.percent != null
    ? `${Math.round(contextRowState.percent)}% ctx`
    : `${fmtNum(contextRowState.usedTokens)} tok`;
  pill.title = contextRowState.label + (tokenLineState ? `\n${tokenLineState}` : '');
}

/* ---------------- Sessions & Usage (Live host data only, zero fake rows) ---------------- */
function renderSessions() {
  const active = historySessions.filter((s) => s.current || /run|active|progress/i.test(s.status || '')).length;
  const q = sessionSearch.trim().toLowerCase();
  const list = historySessions.filter((s) => !q || (s.title || '').toLowerCase().includes(q));
  const hasUsage = Boolean(accountTier || usageRowsState.length || contextRowState || tokenLineState);

  $('viewSessions').innerHTML = `
    ${hasUsage ? `
    <section class="section" aria-label="Usage">
      <div class="collapse-head" role="button" tabindex="0" aria-expanded="${usageCollapsed ? 'false' : 'true'}" data-action="toggleUsageSection">
        <span class="left">${icon('expand_more')}<span class="overline">Usage</span></span>
        <button class="view-details" data-action="openAccount">Details</button>
      </div>
      ${usageCollapsed ? '' : `
        ${accountTier ? `<div class="kv"><span class="k">Plan</span><span class="v mono">${esc(accountTier)}</span></div>` : ''}
        ${usageMetersHtml()}
        ${contextMeterHtml()}
        ${!contextRowState && tokenLineState ? `<div class="meter-reset">${esc(tokenLineState)}</div>` : ''}`}
    </section>` : ''}
    <section class="section" aria-label="Session manager">
      <div class="collapse-head"><span class="left">${icon('expand_more')}<span class="overline">Sessions</span></span>
        <button class="icon-btn" data-action="openChat" aria-label="Back to chat">${icon('close')}</button>
      </div>
      <button class="primary-pill" data-action="newSession">${icon('add')}<span>New chat</span></button>
      <div class="filter-row">
        <div class="group">
          <span class="active-count">${icon('bolt')}Active · ${active}</span>
        </div>
        <div class="group">
          <button data-action="toggleSessionSearch" aria-label="Search sessions">${icon('search')}<span>Search</span></button>
        </div>
      </div>
      ${sessionSearchOpen ? `<div class="search-box">${icon('search')}
        <input id="sessionSearch" type="text" placeholder="Search sessions..." aria-label="Search sessions" value="${esc(sessionSearch)}"></div>` : ''}
      <div class="session-list">
        ${list.length ? list.map((s) => `
          <button class="session-row ${s.current ? 'current' : ''}" data-action="resume" data-id="${esc(s.sessionId)}">
            <span class="t">${esc(s.title)}</span>
            <span class="meta">${s.current ? '<span class="chip">current</span>' : ''}
            <span class="when">${esc(relativeTime(s.updatedAt))}</span></span>
          </button>`).join('')
          : `<div class="empty-note">${historySessions.length ? 'No sessions match your search.' : 'No sessions yet.'}</div>`}
      </div>
      <div class="card-actions">
        <button data-action="fork">Fork current</button>
        <button data-action="compact">Compact context</button>
        <button data-action="checkSetup">Check setup</button>
      </div>
    </section>`;
  const search = $('sessionSearch');
  if (search) {
    search.focus();
    search.setSelectionRange(search.value.length, search.value.length);
    search.addEventListener('input', () => { sessionSearch = search.value; renderSessions(); });
  }
}

/* ---------------- Usage Details (Only real host fields) ---------------- */
function renderAccount() {
  const hasUsage = usageRowsState.length > 0 || Boolean(contextRowState) || Boolean(tokenLineState);
  $('viewAccount').innerHTML = `
    <div class="view-head">
      <div class="brand"><span class="mark">M</span><span class="brand-text">Usage</span></div>
      <button class="icon-btn" data-action="closeAccount" aria-label="Close Usage">${icon('close')}</button>
    </div>
    ${accountTier ? `
    <section class="section" aria-label="Plan">
      <h2 class="overline">Plan</h2>
      <div class="card">
        <div class="kv"><span class="k">Tier</span><span class="v mono">${esc(accountTier)}</span></div>
      </div>
    </section>` : ''}
    <section class="section" aria-label="Quota usage">
      <h2 class="overline">Limits &amp; Context</h2>
      ${hasUsage ? `${usageMetersHtml()}${contextMeterHtml()}${!contextRowState && tokenLineState ? `<div class="meter-reset">${esc(tokenLineState)}</div>` : ''}` : '<div class="empty-note">Usage limits appear here once reported by the Muse host.</div>'}
      <button class="link-btn" data-action="manageUsage">Manage usage on muse.meta.com</button>
    </section>`;
}

/* ---------------- Panels: Subagents (with Launcher) / Tasks / Skills ---------------- */
function renderPanel() {
  const view = $('panelView');
  const head = (title) => `<div class="panel-title"><h2>${title}</h2>
    <button class="icon-btn" data-action="openChat" aria-label="Back to chat">${icon('close')}</button></div>`;
  if (activePanel === 'subagents') {
    const list = [...subagents.values()];
    const presets = ['explore', 'implement', 'review', 'test'];
    view.innerHTML = head('Subagents') + `
      <div class="subagent-launcher">
        <span class="overline">Dispatch Subagent</span>
        <div class="preset-row">
          ${presets.map((p) => `<button class="preset-btn ${launcherRole === p ? 'selected' : ''}" data-action="pickSubRole" data-role="${p}">${p[0].toUpperCase() + p.slice(1)}</button>`).join('')}
        </div>
        <input id="subagentTaskInput" class="feedback" type="text" placeholder="Task for ${esc(launcherRole)} subagent...">
        <div class="card-actions">
          <button class="primary-btn" data-action="launchSubagent">Launch subagent</button>
        </div>
      </div>` + (list.length ? list.map((s) => `
      <div class="card subagent-card">
        <div class="card-head"><span class="card-title">${esc(s.item.role || 'subagent')}</span>${statusChip(s.item.controlStatus || s.item.status)}</div>
        ${s.item.objective ? `<div class="card-sub">${esc(s.item.objective)}</div>` : ''}
        ${s.item.result && s.item.result.summary ? `<div class="body">${renderMarkdown(s.item.result.summary)}</div>` : ''}
        ${disclosure(`Steps (${s.steps.length})`, `<div class="steps">${s.steps.map(stepHtml).join('')}</div>`, false)}
        ${subagentActions(s.item)}
      </div>`).join('') : '<div class="empty-note">No subagents yet. Launch one above or type /agent &lt;role&gt; &lt;task&gt; in chat.</div>');
  } else if (activePanel === 'tasks') {
    view.innerHTML = head('Tasks') +
      `<div class="card-actions"><button data-action="refreshTasks">Refresh</button></div>` + (tasks.length
      ? tasks.map((t) => `<div class="row"><span class="mono">${esc(t.tool || t.kind || 'task')}</span>
          <span class="muted">${esc(t.command || t.executionMode || '')}</span>${statusChip(t.status)}
          <button data-action="taskStop" data-id="${esc(t.taskId)}">Stop</button></div>`).join('')
      : '<div class="empty-note">No live background tasks.</div>');
  } else if (activePanel === 'skills') {
    view.innerHTML = head('Skills') +
      `<div class="card-actions"><button data-action="refreshSkills">Refresh</button></div>` + (skills.length
      ? skills.map((s) => `<button class="row skill-row" data-action="skill" data-selector="${esc(s.selector)}">
          <span class="mono">/${esc(s.selector)}</span><span>${esc(s.displayName)}</span>
          <span class="muted">${esc(s.description || '')}</span>${s.source ? `<span class="chip">${esc(s.source)}</span>` : ''}</button>`).join('')
      : '<div class="empty-note">No skills reported by the host.</div>');
  }
}

/* ---------------- Dynamic Model & Effort Panel (Zero hardcoding) ---------------- */
function activeModel() {
  return models.find((m) => m.modelId === selectedModel)
    || models.find((m) => m.isActive) || models.find((m) => m.isDefault) || models[0] || null;
}
function effortOptions() {
  const active = activeModel();
  if (!active || !Array.isArray(active.variants) || !active.variants.length) return [];
  return active.variants;
}
function renderModelPanel() {
  const panel = $('modelPanel');
  const q = modelFilter.trim().toLowerCase();
  const list = models.filter((m) => !q
    || (m.modelId || '').toLowerCase().includes(q)
    || (m.displayLabel || '').toLowerCase().includes(q));
  const efforts = effortOptions();
  panel.innerHTML = `
    <div class="model-panel-head">
      <h2>Select Model</h2>
      <span class="mono muted">Esc to close</span>
    </div>
    <div class="search-box">${icon('search')}
      <input id="modelSearch" type="text" placeholder="Filter models..." aria-label="Filter models" value="${esc(modelFilter)}">
    </div>
    <div class="model-list" role="radiogroup" aria-label="Available models">
      ${list.length ? list.map((m) => {
        const selected = m.modelId === selectedModel;
        return `<button type="button" role="radio" aria-checked="${selected}" class="model-option ${selected ? 'selected' : ''}" data-action="pickModel" data-id="${esc(m.modelId)}">
          <span class="texts">
            <span class="name-row"><span class="name">${esc(m.displayLabel || m.modelId)}</span>
            ${m.contextLimit ? `<span class="ctx-badge">${esc(fmtNum(m.contextLimit))}</span>` : ''}</span>
            ${m.description ? `<span class="desc">${esc(m.description)}</span>` : ''}
          </span>
          ${selected ? `<span class="check">${icon('check')}</span>` : ''}
        </button>`;
      }).join('') : `<div class="empty-note">${models.length ? 'No models match your filter.' : 'Waiting for models from Muse CLI…'}</div>`}
    </div>
    ${efforts.length ? `
    <div class="panel-divider"></div>
    <div class="effort-block">
      <div class="effort-head"><span class="title-sm">Reasoning Effort</span>
        <span class="val">${esc(effortLong(selectedEffort))}</span></div>
      <div class="segmented" role="radiogroup" aria-label="Reasoning effort">
        ${efforts.map((v) => `<button role="radio" aria-checked="${v === selectedEffort}"
          aria-selected="${v === selectedEffort}" data-action="pickEffort" data-id="${esc(v)}">${esc(effortShort(v))}</button>`).join('')}
      </div>
    </div>` : ''}`;
  const search = $('modelSearch');
  if (search) search.addEventListener('input', () => {
    modelFilter = search.value;
    const pos = search.selectionStart;
    renderModelPanel();
    const next = $('modelSearch');
    if (next) { next.focus(); next.setSelectionRange(pos, pos); }
  });
}
function toggleModelPanel(force) {
  const panel = $('modelPanel');
  const open = force !== undefined ? force : panel.classList.contains('hidden');
  closePopovers();
  panel.classList.toggle('hidden', !open);
  $('modelPill').classList.toggle('open', open);
  if (open) renderModelPanel();
}
function updateModelPill() {
  const active = activeModel();
  $('pillModelName').textContent = active ? (active.displayLabel || active.modelId) : 'Model';
  const effEl = $('pillEffortName');
  const effLabel = effortShort(selectedEffort);
  effEl.textContent = effLabel;
  effEl.classList.toggle('hidden', !effLabel);
}
function renderModels() {
  const active = models.find((m) => m.isActive) || models.find((m) => m.isDefault) || models[0];
  if (active && (!selectedModel || !models.some((m) => m.modelId === selectedModel) || active.isActive)) {
    selectedModel = active.modelId;
  }
  const efforts = effortOptions();
  if (!efforts.length) {
    selectedEffort = '';
  } else if (!efforts.includes(selectedEffort)) {
    selectedEffort = (active && active.defaultReasoningEffort && efforts.includes(active.defaultReasoningEffort))
      ? active.defaultReasoningEffort : efforts[0];
  }
  updateModelPill();
  if (!$('modelPanel').classList.contains('hidden')) renderModelPanel();
}

/* ---------------- Popovers ---------------- */
const MODES = [
  { name: 'Manual', icon: 'pan_tool', desc: 'Asks before edits and most commands', approval: 'onRequest' },
  { name: 'Accept edits', icon: 'code', desc: 'Edits project files without asking', approval: 'promptUnmatched' },
  { name: 'Plan', icon: 'checklist', desc: 'Explores and presents a plan before editing', approval: 'onRequest' },
  { name: 'Auto', icon: 'bolt', desc: 'Runs lower-risk actions without asking', approval: 'allowAll' },
];
function closePopovers() {
  ['popoverAdd', 'popoverCommands', 'popoverMode'].forEach((id) => $(id).classList.add('hidden'));
}
function togglePopover(id) {
  const el = $(id);
  const wasHidden = el.classList.contains('hidden');
  closePopovers();
  $('modelPanel').classList.add('hidden');
  $('modelPill').classList.remove('open');
  if (wasHidden) {
    if (id === 'popoverCommands') renderCommandMenu();
    if (id === 'popoverMode') renderModeMenu();
    el.classList.remove('hidden');
  }
}
function renderAddMenu() {
  $('popoverAdd').innerHTML = `
    <button class="menu-item" data-action="attachFile">${icon('upload_file')}<span>Attach file</span></button>
    <button class="menu-item" data-action="mentionFile">${icon('description')}<span>Mention file</span></button>
    <button class="menu-item" data-action="attachImage">${icon('image')}<span>Attach image</span></button>
    <button class="menu-item" data-action="browseWeb">${icon('language')}<span>Browse the web</span></button>`;
}
function effortDots() {
  const efforts = effortOptions();
  if (!efforts.length) return '';
  const idx = Math.max(0, efforts.indexOf(selectedEffort));
  return `<span class="effort-dots">${efforts.map((_, i) => `<span class="dot ${i <= idx ? 'on' : ''}"></span>`).join('')}</span>`;
}
function renderCommandMenu() {
  const q = commandFilter.trim().toLowerCase();
  const item = (action, label, trail) => (!q || label.toLowerCase().includes(q))
    ? `<button class="menu-item" data-action="${action}"><span class="grow">${label}</span>${trail || ''}</button>` : '';
  const section = (label, html) => html ? `<div class="menu-section">${label}</div>${html}` : '';
  const context = [
    item('attachFile', 'Attach file'),
    item('mentionFile', 'Mention file from this project'),
    item('newSession', 'New chat'),
    item('compact', 'Compact context'),
    item('fork', 'Fork session'),
  ].join('');
  const model = [
    item('openModelPanel', 'Switch model', `<span class="trail">${esc(selectedModel || '')}</span>`),
    effortOptions().length ? item('openModelPanel', `Effort (${effortLong(selectedEffort)})`, effortDots()) : '',
  ].join('');
  const panels = [
    item('openSubagents', `Subagents${subagents.size ? ` (${subagents.size})` : ''}`),
    item('openTasks', 'Tasks'),
    item('openSkills', 'Skills'),
    item('openAccount', 'Usage'),
    item('checkSetup', 'Check setup'),
  ].join('');
  $('popoverCommands').innerHTML = `
    <div class="search-box">${icon('search')}
      <input id="commandSearch" type="text" placeholder="Filter commands..." aria-label="Filter commands" value="${esc(commandFilter)}">
    </div>
    ${section('Context', context)}
    ${context && model ? '<div class="menu-divider"></div>' : ''}
    ${section('Model', model)}
    ${model && panels ? '<div class="menu-divider"></div>' : ''}
    ${section('Panels', panels)}
    ${!context && !model && !panels ? '<div class="empty-note">No commands match.</div>' : ''}`;
  const search = $('commandSearch');
  if (search) search.addEventListener('input', () => {
    commandFilter = search.value;
    const pos = search.selectionStart;
    renderCommandMenu();
    const next = $('commandSearch');
    if (next) { next.focus(); next.setSelectionRange(pos, pos); }
  });
}
function renderModeMenu() {
  $('popoverMode').innerHTML = `
    <div class="popover-head"><span>Mode</span><span class="hint">Shift + Tab</span></div>
    ${MODES.map((m) => `
      <button class="menu-item mode-option ${m.name === selectedMode ? 'selected' : ''}"
        data-action="pickMode" data-id="${esc(m.name)}" role="radio" aria-checked="${m.name === selectedMode}">
        ${icon(m.icon)}
        <span class="texts"><span class="name">${esc(m.name)}</span><span class="desc">${esc(m.desc)}</span></span>
        ${m.name === selectedMode ? `<span class="check">${icon('check')}</span>` : ''}
      </button>`).join('')}`;
}
function setMode(name, notifyHost = true) {
  const mode = MODES.find((m) => m.name === name) || MODES[0];
  selectedMode = mode.name;
  $('modeLabel').textContent = mode.name;
  $('modeIcon').innerHTML = icon(mode.icon);
  if (notifyHost && selectedApproval !== mode.approval) {
    selectedApproval = mode.approval;
    vscode.postMessage({ type: 'setApprovalMode', mode: mode.approval });
  } else {
    selectedApproval = mode.approval;
  }
  if (!$('popoverMode').classList.contains('hidden')) renderModeMenu();
}
function cycleMode() {
  const idx = MODES.findIndex((m) => m.name === selectedMode);
  setMode(MODES[(idx + 1) % MODES.length].name);
  addNotice(`Mode: ${selectedMode}`);
}

function setRunning(next) {
  running = next;
  $('sendBtn').title = next ? 'Steer the running turn' : 'Send prompt';
  $('sendBtn').setAttribute('aria-label', next ? 'Steer' : 'Send prompt');
  $('stopBtn').classList.toggle('hidden', !next);
  $('statusText').textContent = next ? 'Working…' : '';
}
function send(text) {
  let value = (text !== undefined ? text : composer.value).trim();
  if (!value) return;
  composer.value = '';
  autoGrow();
  closePopovers();
  showView('chat');
  if (selectedMode === 'Plan' && !value.startsWith('/')) {
    value = `[Plan mode] Explore and present a plan before editing; do not edit files until I approve the plan.\n\n${value}`;
  }
  vscode.postMessage({ type: 'send', text: value, ...(selectedEffort ? { effort: selectedEffort } : {}) });
}
function autoGrow() {
  composer.style.height = 'auto';
  composer.style.height = `${Math.min(160, composer.scrollHeight)}px`;
}

$('sendBtn').addEventListener('click', () => send());
$('stopBtn').addEventListener('click', () => vscode.postMessage({ type: 'stop' }));
$('newSessionBtn').addEventListener('click', () => vscode.postMessage({ type: 'newSession' }));
if ($('openTabBtn')) $('openTabBtn').addEventListener('click', () => vscode.postMessage({ type: 'openInTab' }));
$('subagentPill').addEventListener('click', () => showPanel('subagents'));
$('sessionsBtn').addEventListener('click', () => showView(activeView === 'sessions' ? 'chat' : 'sessions'));
$('terminalBtn').addEventListener('click', () => vscode.postMessage({ type: 'openTerminal' }));
$('settingsBtn').addEventListener('click', () => vscode.postMessage({ type: 'openSettings' }));
$('addBtn').addEventListener('click', (e) => { e.stopPropagation(); renderAddMenu(); togglePopover('popoverAdd'); });
$('commandsBtn').addEventListener('click', (e) => { e.stopPropagation(); togglePopover('popoverCommands'); });
$('modeBtn').addEventListener('click', (e) => { e.stopPropagation(); togglePopover('popoverMode'); });
$('modelPill').addEventListener('click', (e) => { e.stopPropagation(); toggleModelPanel(); });
$('contextToggle').addEventListener('click', () => vscode.postMessage({ type: 'toggleContext' }));
document.addEventListener('click', (event) => {
  if (!event.target.closest('.popover') && !event.target.closest('#modelPanel')) {
    closePopovers();
    $('modelPanel').classList.add('hidden');
    $('modelPill').classList.remove('open');
  }
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    closePopovers();
    $('modelPanel').classList.add('hidden');
    $('modelPill').classList.remove('open');
  }
  if (event.key === 'Tab' && event.shiftKey && document.activeElement === composer) {
    event.preventDefault();
    cycleMode();
  }
});
composer.addEventListener('input', autoGrow);
composer.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); send(); }
  if (event.key === '@' && (composer.value === '' || /\s$/.test(composer.value))) {
    event.preventDefault();
    vscode.postMessage({ type: 'mentionFile' });
  }
  if (event.key === '/' && composer.value === '') {
    event.preventDefault();
    togglePopover('popoverCommands');
    const search = $('commandSearch');
    if (search) search.focus();
  }
});
composer.addEventListener('paste', (event) => {
  for (const item of event.clipboardData.items || []) {
    if (item.type.startsWith('image/')) {
      const file = item.getAsFile();
      const reader = new FileReader();
      reader.onload = () => {
        const base64 = String(reader.result).split(',')[1] || '';
        vscode.postMessage({ type: 'pasteImage', mediaType: item.type, base64Data: base64 });
      };
      reader.readAsDataURL(file);
    }
  }
});

document.addEventListener('click', (event) => {
  const target = event.target.closest('[data-action]');
  if (!target) return;
  const action = target.dataset.action;
  const simple = {
    openFile: () => vscode.postMessage({ type: 'openFile', filePath: target.dataset.path }),
    viewPatch: () => vscode.postMessage({ type: 'viewPatch', itemId: target.dataset.item, refId: target.dataset.ref }),
    viewOutput: () => vscode.postMessage({ type: 'viewOutput', itemId: target.dataset.item, refId: target.dataset.ref }),
    sub: () => vscode.postMessage({ type: 'subagentControl', action: target.dataset.subAction, subagentId: target.dataset.id }),
    taskStop: () => vscode.postMessage({ type: 'taskStop', taskId: target.dataset.id }),
    installCli: () => vscode.postMessage({ type: 'installCli' }),
    login: () => vscode.postMessage({ type: 'login' }),
    refreshTasks: () => vscode.postMessage({ type: 'refreshTasks' }),
    refreshSkills: () => vscode.postMessage({ type: 'refreshSkills' }),
    attachFile: () => { closePopovers(); vscode.postMessage({ type: 'attachFile' }); },
    mentionFile: () => { closePopovers(); vscode.postMessage({ type: 'mentionFile' }); },
    attachImage: () => { closePopovers(); vscode.postMessage({ type: 'attachImage' }); },
    browseWeb: () => { closePopovers(); composer.value = 'Browse the web for: '; composer.focus(); },
    newSession: () => { closePopovers(); vscode.postMessage({ type: 'newSession' }); },
    compact: () => { closePopovers(); showView('chat'); vscode.postMessage({ type: 'compact' }); },
    fork: () => { closePopovers(); showView('chat'); vscode.postMessage({ type: 'fork' }); },
    checkSetup: () => { closePopovers(); vscode.postMessage({ type: 'checkSetup' }); },
    openModelPanel: () => toggleModelPanel(true),
    openSubagents: () => { closePopovers(); showPanel('subagents'); },
    openTasks: () => { closePopovers(); showPanel('tasks'); },
    openSkills: () => { closePopovers(); showPanel('skills'); },
    openAccount: () => { accountReturnTo = activeView === 'sessions' ? 'sessions' : 'chat'; closePopovers(); showView('account'); },
    closeAccount: () => showView(accountReturnTo),
    openChat: () => showView('chat'),
    manageUsage: () => vscode.postMessage({ type: 'openExternal' }),
    toggleSessionSearch: () => { sessionSearchOpen = !sessionSearchOpen; renderSessions(); },
    toggleUsageSection: (e) => {
      if (e.target.closest('[data-action="openAccount"]')) return;
      usageCollapsed = !usageCollapsed;
      renderSessions();
    },
    pickModel: () => {
      selectedModel = target.dataset.id;
      const efforts = effortOptions();
      if (!efforts.includes(selectedEffort)) selectedEffort = efforts[0] || '';
      updateModelPill();
      renderModelPanel();
      vscode.postMessage({ type: 'setModel', modelId: selectedModel });
    },
    pickEffort: () => {
      selectedEffort = target.dataset.id;
      updateModelPill();
      renderModelPanel();
      vscode.postMessage({ type: 'setEffort', effort: selectedEffort });
    },
    pickMode: () => { setMode(target.dataset.id); closePopovers(); composer.focus(); },
    pickSubRole: () => { launcherRole = target.dataset.role || 'explore'; renderPanel(); },
    launchSubagent: () => {
      const inp = $('subagentTaskInput');
      const task = inp ? inp.value.trim() : '';
      if (!task) { if (inp) inp.focus(); return; }
      showView('chat');
      vscode.postMessage({ type: 'spawnSubagent', role: launcherRole, task });
    },
    copyCode: () => {
      const codeEl = target.closest('.code-block')?.querySelector('code');
      if (codeEl && navigator.clipboard) {
        navigator.clipboard.writeText(codeEl.textContent || '').then(() => {
          target.textContent = 'Copied';
          setTimeout(() => { target.textContent = 'Copy'; }, 1200);
        }).catch(() => {});
      }
    },
    skill: () => { showView('chat'); vscode.postMessage({ type: 'insertSkill', selector: target.dataset.selector }); },
    resume: () => { showView('chat'); vscode.postMessage({ type: 'resume', sessionId: target.dataset.id }); },
    removeImage: () => vscode.postMessage({ type: 'removeImage', index: Number(target.dataset.index) }),
    recheck: () => {
      const card = target.closest('.setup-item');
      if (card) card.remove();
      vscode.postMessage({ type: 'recheck' });
    },
  };
  if (action === 'toggleDisclosure') {
    const body = target.parentElement.querySelector('.disclosure-body');
    const open = body.classList.toggle('hidden') === false;
    target.setAttribute('aria-expanded', String(open));
    return;
  }
  if (simple[action]) { simple[action](event); return; }
  if (action === 'approval') {
    const card = target.closest('.approval-item');
    const feedback = card ? card.querySelector('.feedback').value.trim() : '';
    vscode.postMessage({ type: 'approvalChoice', approvalId: target.dataset.id, choiceId: target.dataset.choice, feedback });
    if (card) card.querySelectorAll('button,input').forEach((n) => (n.disabled = true));
  } else if (action === 'option') {
    const question = target.closest('.question');
    if (question.dataset.mode === 'multiple') target.classList.toggle('selected');
    else {
      question.querySelectorAll('[data-action="option"]').forEach((n) => n.classList.remove('selected'));
      target.classList.add('selected');
    }
  } else if (action === 'answer') {
    const card = target.closest('.question-item');
    const answers = [...card.querySelectorAll('.question')].map((q) => {
      const selected = [...q.querySelectorAll('.selected')].map((n) => n.dataset.label);
      const free = q.querySelector('.free-text').value.trim();
      const answer = { questionId: q.dataset.qid };
      if (free) answer.freeText = free;
      else if (q.dataset.mode === 'multiple') answer.selectedLabels = selected;
      else if (selected.length) answer.selectedLabel = selected[0];
      return answer;
    });
    vscode.postMessage({ type: 'answerQuestion', userInputId: target.dataset.id, answers });
    card.querySelectorAll('button,input').forEach((n) => (n.disabled = true));
  }
});

window.addEventListener('message', (event) => {
  const msg = event.data;
  switch (msg.type) {
    case 'reset':
      transcript.innerHTML = ''; items.clear(); subagents.clear();
      contextRowState = null; tokenLineState = '';
      updateInlineContext(); updateSubagentPill();
      $('todos').classList.add('hidden'); delete $('todos').dataset.hasItems;
      renderWelcome();
      composer.focus();
      break;
    case 'items': (msg.items || []).forEach(upsertItem); break;
    case 'item': upsertItem(msg.item); scrollToBottom(); break;
    case 'delta': {
      const record = items.get(msg.itemId);
      if (record) {
        if (msg.field === 'output') record.outputRaw = (record.outputRaw || '') + msg.delta;
        else record.raw = (record.raw || '') + msg.delta;
        renderItem(record);
        scrollToBottom();
      }
      break;
    }
    case 'subagentStep': {
      const sub = subagents.get(msg.subagentId) || { item: { subagentId: msg.subagentId }, steps: [], liveText: '' };
      subagents.set(msg.subagentId, sub);
      const idx = sub.steps.findIndex((s) => s.itemId === msg.item.itemId);
      if (idx >= 0) sub.steps[idx] = msg.item; else sub.steps.push(msg.item);
      const record = [...items.values()].find((r) => r.data.subagentId === msg.subagentId);
      if (record) renderItem(record);
      updateSubagentPill();
      if (activeView === 'panel' && activePanel === 'subagents') renderPanel();
      break;
    }
    case 'subagentDelta': {
      const sub = subagents.get(msg.subagentId) || { item: { subagentId: msg.subagentId }, steps: [], liveText: '' };
      subagents.set(msg.subagentId, sub);
      sub.liveText = (sub.liveText || '') + (msg.delta || '');
      const record = [...items.values()].find((r) => r.data.subagentId === msg.subagentId);
      if (record) renderItem(record);
      break;
    }
    case 'approval': addApproval(msg.approval); break;
    case 'approvalResolved': {
      const card = transcript.querySelector(`[data-approval-id="${CSS.escape(msg.approvalId)}"]`);
      if (card) {
        card.querySelectorAll('button,input').forEach((n) => (n.disabled = true));
        const head = card.querySelector('.card-head');
        if (head) head.innerHTML += ` ${statusChip(`${msg.decision || 'resolved'}${msg.resolvedBy ? ' · ' + msg.resolvedBy : ''}`)}`;
      }
      break;
    }
    case 'question': addQuestion(msg.question); break;
    case 'questionSettled': {
      const card = transcript.querySelector(`[data-question-id="${CSS.escape(msg.userInputId)}"]`);
      if (card) card.querySelectorAll('button,input').forEach((n) => (n.disabled = true));
      break;
    }
    case 'usage':
      usageRowsState = msg.rows || [];
      accountTier = msg.tier || '';
      if (activeView === 'sessions') renderSessions();
      if (activeView === 'account') renderAccount();
      break;
    case 'contextUsage':
      contextRowState = msg.row || null;
      updateInlineContext();
      if (activeView === 'sessions') renderSessions();
      if (activeView === 'account') renderAccount();
      break;
    case 'tokenUsage': {
      const c = msg.cumulative || {};
      const cost = c.cost ? ` · $${Number(c.cost.usd).toFixed(2)}${c.cost.partial ? ' (partial)' : ''}` : '';
      tokenLineState =
        `Session tokens: ${fmtNum(c.promptTokens)} in · ${fmtNum(c.outputTokens)} out` +
        (c.cacheReadTokens ? ` · ${fmtNum(c.cacheReadTokens)} cached` : '') + cost;
      updateInlineContext();
      if (activeView === 'sessions') renderSessions();
      if (activeView === 'account') renderAccount();
      break;
    }
    case 'todos': {
      const box = $('todos');
      const list = msg.items || [];
      if (list.length) box.dataset.hasItems = '1'; else delete box.dataset.hasItems;
      box.classList.toggle('hidden', !list.length || activeView !== 'chat');
      box.innerHTML = '<div class="todos-head">TODOS</div>' + list.map((t) => {
        const todoIcon = t.status === 'completed' ? 'todo_done' : t.status === 'inProgress' ? 'todo_active' : 'todo_open';
        return `<div class="todo ${esc(t.status)}"><span class="todo-icon">${icon(todoIcon)}</span><span class="todo-text">${esc(t.status === 'inProgress' && t.activeForm ? t.activeForm : t.text)}</span></div>`;
      }).join('');
      break;
    }
    case 'models': models = msg.models || []; renderModels(); break;
    case 'skills': skills = msg.skills || []; if (activeView === 'panel' && activePanel === 'skills') renderPanel(); break;
    case 'tasks': tasks = msg.tasks || []; if (activeView === 'panel' && activePanel === 'tasks') renderPanel(); break;
    case 'history':
      historySessions = msg.sessions || [];
      if (activeView === 'sessions') renderSessions();
      break;
    case 'showPanel':
      if (msg.panel === 'history') showView('sessions');
      else if (msg.panel === 'usage') { accountReturnTo = 'chat'; showView('account'); }
      else if (msg.panel === 'chat') showView('chat');
      else showPanel(msg.panel);
      break;
    case 'focusModel': case 'focusEffort': showView('chat'); toggleModelPanel(true); break;
    case 'focusApproval': showView('chat'); togglePopover('popoverMode'); break;
    case 'approvalModeReset': setMode('Manual', false); selectedApproval = 'onRequest'; break;
    case 'sessionSetting': {
      const p = msg.params || {};
      if (msg.method === 'session/modelChanged' && p.modelId) {
        selectedModel = p.modelId;
        updateModelPill();
      } else if (msg.method === 'session/reasoningEffortChanged' && p.reasoningEffort) {
        selectedEffort = p.reasoningEffort;
        updateModelPill();
      } else if (msg.method === 'session/approvalModeChanged' && p.approvalMode) {
        const match = MODES.find((m) => m.approval === p.approvalMode);
        if (match) setMode(match.name, false);
      }
      break;
    }
    case 'images':
      $('imageChips').innerHTML = (msg.images || []).map((img, i) =>
        `<span class="chip"><span class="truncate">${esc(img.name)}</span><button class="chip-remove" data-action="removeImage" data-index="${i}" aria-label="Remove image">${icon('close')}</button></span>`).join('');
      break;
    case 'insertText':
      composer.value += msg.text;
      autoGrow();
      composer.focus();
      break;
    case 'prefill':
      composer.value = msg.text;
      autoGrow();
      composer.focus();
      composer.setSelectionRange(composer.value.length, composer.value.length);
      break;
    case 'notice': addNotice(msg.text, msg.isError); break;
    case 'setupCard': {
      if (transcript.querySelector('.setup-card')) break;
      hideEmpty();
      const el = document.createElement('article');
      el.className = 'item setup-item';
      const notFound = msg.reason === 'not-found';
      el.innerHTML = `<div class="card setup-card">
        <div class="card-head"><span class="card-title">${notFound ? 'MUSE CODE CLI NOT FOUND' : 'SIGN IN TO MUSE CODE'}</span></div>
        <div class="card-sub">${notFound
          ? 'Install Meta\'s Muse Code CLI once, sign in, then press Recheck.'
          : 'The CLI is installed but needs sign-in. Press Sign In, finish in the terminal, then press Recheck.'}</div>
        <div class="card-actions">
          ${notFound ? '<button data-action="installCli" class="primary-btn">Install Muse Code CLI</button>' : ''}
          <button data-action="login" class="${notFound ? '' : 'primary-btn'}">Sign In (muse login)</button>
          <button data-action="recheck">Recheck</button>
        </div>
      </div>`;
      transcript.appendChild(el);
      scrollToBottom(true);
      break;
    }
    case 'event': break;
    case 'status':
      connected = Boolean(msg.connected);
      setRunning(Boolean(msg.running));
      if (msg.connected) { const c = transcript.querySelector('.setup-item'); if (c) c.remove(); }
      $('activeFile').textContent = msg.activeFile
        ? msg.activeFile + (msg.hasSelection ? ' · selection' : '') : 'No active file';
      $('contextToggle').querySelector('.switch').setAttribute('aria-checked', String(Boolean(msg.includeContext)));
      break;
  }
});

function syncResponsiveClasses() {
  const w = document.body.clientWidth;
  const h = document.body.clientHeight;
  document.body.classList.toggle('is-compact', w > 0 && w <= 380);
  document.body.classList.toggle('is-ultra-compact', w > 0 && w <= 280);
  document.body.classList.toggle('is-short', h > 0 && h <= 440);
}
if (typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(syncResponsiveClasses).observe(document.body);
}
window.addEventListener('resize', syncResponsiveClasses);
syncResponsiveClasses();

renderWelcome();
setMode('Manual', false);
updateModelPill();
vscode.postMessage({ type: 'ready' });
