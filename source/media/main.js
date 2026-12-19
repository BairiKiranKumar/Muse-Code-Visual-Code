'use strict';
/* Muse Code webview. Everything shown comes from the host; nothing is invented. */
(function () {
  const vscode = acquireVsCodeApi();
  const { esc, render: markdown } = window.MuseMarkdown;
  const $ = (id) => document.getElementById(id);
  const send = (type, extra) => vscode.postMessage({ type, ...extra });

  const messages = $('messages');
  const transcript = $('transcript');
  const composer = $('composer');
  const isTab = Boolean(document.body.dataset.tab);

  const state = {
    running: false, mode: 'ask', reviewOn: false, restricted: false, sessionId: '', runStarted: 0,
    models: [], modelsLoaded: false, model: '', effort: '', skills: [], tasks: [], sessions: [], sessionQuery: '',
    usage: [], tier: '', context: null, tokens: '', view: '', role: 'explore',
    activeFile: '', selectedLines: 0, includeContext: true, pinned: true,
  };
  const items = new Map(); // itemId -> {data, el, raw, output, open:Set}
  const subagents = new Map(); // id -> {data, steps, live}
  const dirty = new Set();

  /* ---------------- Icons ---------------- */
  const PATHS = {
    add: '<path d="M12 5v14M5 12h14"/>',
    add_comment: '<path d="M4 5h16v11H9l-5 4V5z"/><path d="M12 8v5M9.5 10.5h5"/>',
    history: '<path d="M4 12a8 8 0 1 1 2.3 5.6M4 12V6m0 6h6"/><path d="M12 8v4l3 2"/>',
    more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>',
    expand_more: '<path d="M6 9l6 6 6-6"/>',
    chevron: '<path d="M9 6l6 6-6 6"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    back: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    failed: '<path d="M7 7l10 10M17 7L7 17"/>',
    active: '<circle cx="12" cy="12" r="5" fill="currentColor"/>',
    pending: '<circle cx="12" cy="12" r="5"/>',
    warning: '<path d="M12 4l9 16H3L12 4z"/><path d="M12 10v4M12 17h.01"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.8-3.8"/>',
    arrow_upward: '<path d="M12 19V5M6 11l6-6 6 6"/>',
    arrow_down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
    stop: '<rect x="7" y="7" width="10" height="10" fill="currentColor"/>',
    eye: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="3"/>',
    eye_off: '<path d="M4 4l16 16M9.5 5.4A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3 3.8M6.6 6.6A16.6 16.6 0 0 0 2 12s3.5 7 10 7a9.6 9.6 0 0 0 4-.9"/>',
    pan_tool: '<path d="M8 21V10.5a1.8 1.8 0 0 1 3.6 0V6a1.8 1.8 0 0 1 3.6 0v4.5a1.8 1.8 0 0 1 3.6 0v5c0 3-2 5.5-5.4 5.5S8 18.5 8 15z"/>',
    code: '<path d="M8.5 8L4 12l4.5 4M15.5 8L20 12l-4.5 4"/>',
    checklist: '<path d="M4 6l1.5 1.5L8 5M11 6h9M4 12l1.5 1.5L8 11M11 12h9M4 18l1.5 1.5L8 17M11 18h9"/>',
    bolt: '<path d="M13 2L4.5 13.5H11L9.5 22 19 10h-6.5L13 2z"/>',
    rewind: '<path d="M9 7L4 12l5 5"/><path d="M4 12h10a6 6 0 0 1 6 6"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/>',
  };
  const icon = (name) => `<span class="icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter">${PATHS[name] || ''}</svg></span>`;
  const setIcon = (el, name) => { el.innerHTML = icon(name); };
  document.querySelectorAll('[data-icon]').forEach((el) => setIcon(el, el.dataset.icon));

  const MODES = [
    { id: 'ask', icon: 'pan_tool', name: 'Ask before edits', desc: 'Shows each file edit and waits for you.' },
    { id: 'accept', icon: 'code', name: 'Edit automatically', desc: 'Edits files without asking first.' },
    { id: 'plan', icon: 'checklist', name: 'Plan mode', desc: 'Read-only. Proposes a plan before any change.' },
    { id: 'auto', icon: 'bolt', name: 'Auto mode', desc: 'Edits without asking; an AI reviewer decides most permissions.' },
  ];

  /* ---------------- Formatting ---------------- */
  const fmtNum = (n) => {
    const v = Number(n) || 0;
    if (v >= 1e6) return `${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)}M`;
    return v >= 1e3 ? `${Math.round(v / 1e3)}k` : String(Math.round(v));
  };
  const EFFORTS = { none: 'None', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max', ultra: 'Ultra' };
  const effortName = (e) => EFFORTS[e] || e || '';
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const isLive = (status) => /progress|running|active/i.test(String(status || ''));

  function statusMark(status) {
    const s = String(status || '');
    let kind = ['pending', 'Pending'];
    if (/fail|error|declin|reject|denied/i.test(s)) kind = ['failed', 'Failed'];
    else if (/cancel|interrupt|stop/i.test(s)) kind = ['failed', 'Stopped'];
    else if (/complete|success|done|closed/i.test(s)) kind = ['check', 'Done'];
    else if (isLive(s)) kind = ['active', 'Running'];
    return `<span class="status ${kind[0]}" title="${kind[1]}">${icon(kind[0])}<span class="sr-only">${kind[1]}</span></span>`;
  }

  const TOOL_NAMES = [
    [/^read/i, 'Read'], [/^edit/i, 'Edit'], [/^write/i, 'Write'], [/bash|shell|exec|command/i, 'Run'],
    [/grep|search/i, 'Search'], [/glob|^list/i, 'List'], [/web|fetch|browse/i, 'Web'], [/subagent|spawn/i, 'Agent'],
  ];
  const toolName = (tool) => {
    const hit = TOOL_NAMES.find(([re]) => re.test(tool || ''));
    return hit ? hit[1] : String(tool || 'Tool').replace(/^mcp__/, '').replace(/__/g, ' · ');
  };
  const pretty = (args) => { try { return JSON.stringify(JSON.parse(args), null, 2); } catch { return args; } };

  /* ---------------- Scrolling and announcements ---------------- */
  const nearBottom = () => messages.scrollHeight - messages.scrollTop - messages.clientHeight < 48;
  function follow(force) {
    if (force) state.pinned = true;
    if (state.pinned) messages.scrollTop = messages.scrollHeight;
    $('jumpBtn').classList.toggle('hidden', state.pinned || Boolean(state.view));
  }
  messages.addEventListener('scroll', () => {
    state.pinned = nearBottom();
    $('jumpBtn').classList.toggle('hidden', state.pinned);
  });
  const announce = (text) => { $('announcer').textContent = ''; setTimeout(() => { $('announcer').textContent = text; }, 50); };
  const showEmpty = () => $('empty').classList.toggle('hidden', transcript.children.length > 0);

  /* ---------------- Transcript items ---------------- */
  function disclosure(record, key, head, body, cls) {
    const open = record.open.has(key);
    return `<div class="disclosure ${cls || ''}">
      <button type="button" class="disclosure-head" data-action="disclose" data-key="${key}" aria-expanded="${open}">
        <span class="chev">${icon('chevron')}</span>${head}
      </button>
      <div class="disclosure-body ${open ? '' : 'hidden'}">${body}</div>
    </div>`;
  }

  function toolHtml(record, item) {
    const target = item.filePath || item.toolSummary || '';
    const patch = item.patchSummary
      ? `<span class="stats"><span>+${item.patchSummary.added}</span> <span>−${item.patchSummary.removed}</span></span>` : '';
    const output = item.visibleOutput || record.output || '';
    const body = `
      ${item.args ? `<p class="label">Input</p><pre tabindex="0">${esc(pretty(item.args))}</pre>` : ''}
      ${output ? `<p class="label">Output</p><pre tabindex="0">${esc(output)}</pre>` : ''}
      ${!item.args && !output ? '<p class="label">No details yet.</p>' : ''}`;
    const actions = [
      item.hasDiff ? `<button type="button" class="btn small" data-action="editDiff" data-call="${esc(item.callId)}">View diff</button>` : '',
      !item.hasDiff && item.patchRefId ? `<button type="button" class="btn small" data-action="viewPatch" data-item="${esc(item.itemId)}" data-ref="${esc(item.patchRefId)}">View patch</button>` : '',
      item.filePath ? `<button type="button" class="btn small" data-action="openFile" data-path="${esc(item.filePath)}">Open file</button>` : '',
      item.outputRefId ? `<button type="button" class="btn small" data-action="viewOutput" data-item="${esc(item.itemId)}" data-ref="${esc(item.outputRefId)}">Full output</button>` : '',
    ].join('');
    const head = `${statusMark(item.status)}<span class="tool-name">${esc(toolName(item.tool))}</span>
      <span class="tool-target" title="${esc(target)}">${esc(target)}</span>${patch}`;
    return `${disclosure(record, 'tool', head, body, 'tool')}
      ${item.failureReason ? `<p class="error">${icon('warning')}<span>${esc(item.failureReason)}</span></p>` : ''}
      ${actions ? `<div class="actions">${actions}</div>` : ''}`;
  }

  function subagentButtons(data) {
    const id = esc(data.subagentId || '');
    const names = isLive(data.controlStatus || data.status)
      ? [['message', 'Message'], ['interrupt', 'Interrupt'], ['stop', 'Stop']]
      : [['readResult', 'View result'], ['followup', 'Follow up'], ['resume', 'Resume'], ['close', 'Close']];
    return `<div class="actions">${names.map(([a, label]) => `<button type="button" class="btn small" data-action="subagent" data-act="${a}" data-id="${id}">${label}</button>`).join('')}</div>`;
  }

  const stepHtml = (step) => `<li>${statusMark(step.status)}<span>${esc(step.kind === 'toolCall'
    ? `${toolName(step.tool)} ${step.filePath || step.toolSummary || ''}`
    : step.kind === 'reasoning' ? 'Thinking' : String(step.text || step.fallbackText || step.kind || '').slice(0, 160))}</span></li>`;

  function subagentCard(record, sub) {
    const data = sub.data;
    const status = data.controlStatus || data.status;
    return `<div class="card">
      <div class="card-head">${statusMark(status)}<span class="card-title">Subagent${data.role ? ` · ${esc(data.role)}` : ''}</span></div>
      ${data.objective ? `<p class="card-sub">${esc(data.objective)}</p>` : ''}
      ${sub.live && isLive(status) ? `<div class="md muted">${markdown(sub.live.slice(-600))}</div>` : ''}
      ${data.result && data.result.summary ? `<div class="md">${markdown(data.result.summary)}</div>` : ''}
      ${data.failureReason ? `<p class="error">${icon('warning')}<span>${esc(data.failureReason)}</span></p>` : ''}
      ${sub.steps.length ? disclosure(record, 'steps', `<span>${plural(sub.steps.length, 'step')}</span>`, `<ul class="steps">${sub.steps.map(stepHtml).join('')}</ul>`) : ''}
      ${subagentButtons(data)}
    </div>`;
  }

  function subagentFor(id, data) {
    if (!subagents.has(id)) subagents.set(id, { data: { subagentId: id }, steps: [], live: '' });
    const sub = subagents.get(id);
    if (data) sub.data = { ...sub.data, ...data };
    return sub;
  }

  function renderItem(record) {
    const item = record.data;
    const el = record.el;
    let html = '';
    switch (item.kind) {
      case 'userMessage':
        html = `<h2 class="sr-only">You</h2><div class="user-body">${esc(item.displayText || item.text || '')}</div>
          <button type="button" class="rewind" data-action="rewind" data-item="${esc(item.itemId)}" title="Rewind to before this message">${icon('rewind')}<span>Rewind</span></button>`;
        break;
      case 'agentMessage': {
        const text = record.raw || item.text || '';
        html = text ? `<h2 class="sr-only">Muse</h2><div class="md">${markdown(text)}</div>` : '';
        break;
      }
      case 'reasoning': {
        const text = (Array.isArray(item.summary) ? item.summary.join('\n') : '') || record.raw || item.text || '';
        html = text ? disclosure(record, 'think', `<span>${isLive(item.status) ? 'Thinking…' : 'Thought'}</span>`, `<div class="md muted">${markdown(text)}</div>`, 'thinking') : '';
        break;
      }
      case 'toolCall': html = toolHtml(record, item); break;
      case 'subagent': html = subagentCard(record, subagentFor(item.subagentId || item.itemId, item)); break;
      case 'compaction':
        html = `<p class="divider">Context compacted${item.tokensBefore ? ` · ${fmtNum(item.tokensBefore)} → ${fmtNum(item.tokensAfter)} tokens` : ''}</p>`;
        break;
      case 'workflow':
        html = `<div class="card"><div class="card-head">${statusMark(item.status)}<span class="card-title">Workflow</span></div>
          <ul class="steps">${(item.children || []).map((c) => `<li>${statusMark(c.status)}<span>${esc(c.label || c.childId)}</span></li>`).join('')}</ul>
          ${item.finalSummary ? `<div class="md">${markdown(item.finalSummary)}</div>` : ''}</div>`;
        break;
      case 'userShell':
        html = `<div class="card"><div class="card-head">${statusMark(item.status)}<code class="card-title">! ${esc(item.commandText || '')}</code></div>
          ${item.visibleOutput ? `<pre tabindex="0">${esc(item.visibleOutput)}</pre>` : ''}</div>`;
        break;
      case 'hookRun':
        // Hooks that worked are noise; a failed one means an edit may not have been reviewed.
        html = /fail|error/i.test(item.status || '')
          ? `<p class="error">${icon('warning')}<span>A Muse hook failed (${esc(item.event || item.label || '')}). ${esc(item.reason || '')}</span></p>` : '';
        break;
      default: {
        const text = item.fallbackText || item.text || item.message || '';
        html = text ? `<p class="notice">${esc(text)}</p>` : '';
      }
    }
    el.innerHTML = html;
    el.classList.toggle('hidden', !html);
  }

  function upsert(item) {
    if (!item || !item.itemId) return;
    let record = items.get(item.itemId);
    if (!record) {
      const el = document.createElement('article');
      el.className = `item kind-${item.kind || 'unknown'}`;
      transcript.appendChild(el);
      record = { data: item, el, raw: item.text || '', output: '', open: new Set() };
      items.set(item.itemId, record);
      if (item.kind === 'userMessage') state.pinned = true;
    } else {
      record.data = { ...record.data, ...item };
      if (item.text) record.raw = item.text;
    }
    schedule(record);
  }

  // Deltas arrive faster than the screen refreshes; render once per frame.
  function schedule(record) {
    if (!dirty.size) requestAnimationFrame(flush);
    dirty.add(record);
  }
  function flush() {
    const batch = [...dirty];
    dirty.clear();
    for (const record of batch) {
      const focused = record.el.contains(document.activeElement) ? document.activeElement.dataset.key : null;
      renderItem(record);
      if (focused) record.el.querySelector(`[data-key="${focused}"]`)?.focus();
    }
    showEmpty();
    follow();
  }

  function card(cls, html, key, value) {
    const el = document.createElement('article');
    el.className = `item ${cls}`;
    if (key) el.dataset[key] = value;
    el.innerHTML = html;
    transcript.appendChild(el);
    showEmpty();
    return el;
  }
  const find = (key, value) => [...transcript.children].find((el) => el.dataset[key] === value);

  function addNotice(text, isError) {
    card('notice-item', isError
      ? `<p class="alert">${icon('warning')}<span>${esc(text)}</span></p>`
      : `<p class="notice">${esc(text)}</p>`);
    if (isError) announce(text);
    follow();
  }

  /* ---------------- Cards that wait for the user ---------------- */
  function focusChoice(el) {
    if (!composer.value && !state.view) el.querySelector('.choice')?.focus({ preventScroll: true });
  }
  const choice = (i, attrs, label, primary) => `<button type="button" class="choice ${primary ? 'primary' : ''}" ${attrs}>
    <kbd aria-hidden="true">${i}</kbd><span>${label}</span></button>`;
  const statLine = (added, removed) => `<span class="stats" title="${plural(added, 'line')} added, ${plural(removed, 'line')} removed"><span>+${added}</span> <span>−${removed}</span></span>`;

  function addReview(review) {
    if (find('review', review.reviewId)) return;
    const id = esc(review.reviewId);
    const el = card('ask-item', `<div class="card ask" role="group" aria-label="Review ${review.isNew ? 'new file' : 'edit to'} ${esc(review.file)}">
      <div class="card-head">${icon('edit')}<span class="card-title">${review.isNew ? 'Create' : 'Make this edit to'} <code>${esc(review.file)}</code>?</span>${statLine(review.added, review.removed)}</div>
      ${review.note ? `<p class="error">${icon('warning')}<span>${esc(review.note)}</span></p>` : ''}
      <div class="actions"><button type="button" class="btn small" data-action="showDiff" data-id="${id}">Open diff</button></div>
      <div class="choices">
        ${choice(1, `data-action="review" data-id="${id}" data-decision="yes"`, 'Yes', true)}
        ${choice(2, `data-action="review" data-id="${id}" data-decision="always"`, 'Yes, and don’t ask again in this chat')}
        ${choice(3, `data-action="review" data-id="${id}" data-decision="no"`, 'No')}
      </div>
      <input class="field feedback" type="text" data-enter="reject" data-id="${id}" aria-label="Tell Muse what to do instead" placeholder="Tell Muse what to do instead">
    </div>`, 'review', review.reviewId);
    el.dataset.summary = `${review.file}|${review.added}|${review.removed}`;
    announce(`Muse asks to edit ${review.file}`);
    follow(true);
    focusChoice(el);
  }

  function resolveReview(reviewId, outcome) {
    const el = find('review', reviewId);
    if (!el) return;
    const [file, added, removed] = el.dataset.summary.split('|');
    const label = outcome === 'accepted' ? 'Accepted' : outcome === 'rejected' ? 'Rejected' : 'Cancelled';
    const hadFocus = el.contains(document.activeElement);
    el.innerHTML = `<p class="outcome">${icon(outcome === 'accepted' ? 'check' : 'failed')}<span>${label} edit to <code>${esc(file)}</code></span>${statLine(Number(added), Number(removed))}</p>`;
    delete el.dataset.review;
    if (hadFocus) composer.focus();
  }

  function addApproval(approval) {
    if (find('approval', approval.approvalId)) return;
    const id = esc(approval.approvalId);
    const tags = [approval.fromSubagent && 'subagent', approval.protectedWrite && 'protected write', approval.judgeEscalated && 'reviewer escalated']
      .filter(Boolean).map((t) => `<span class="tag">${t}</span>`).join('');
    const order = [...approval.choices].sort((a, b) => /den|abort|reject/.test(a.decision) - /den|abort|reject/.test(b.decision));
    const el = card('ask-item', `<div class="card ask" role="group" aria-label="Permission for ${esc(approval.toolName)}">
      <div class="card-head">${icon('warning')}<span class="card-title">Allow ${esc(toolName(approval.toolName))}?</span>${tags}</div>
      ${approval.subject ? `<pre tabindex="0">${esc(approval.subject)}</pre>` : ''}
      ${approval.reviewerReason ? `<p class="card-sub">${esc(approval.reviewerReason)}</p>` : ''}
      <div class="choices">${order.map((c, i) => choice(i + 1,
        `data-action="approval" data-id="${id}" data-choice="${esc(c.choiceId)}" title="${esc(c.rulePreview)}"`,
        esc(c.label), i === 0)).join('')}</div>
      <input class="field feedback" type="text" aria-label="Note to Muse (optional)" placeholder="Note to Muse (optional)">
    </div>`, 'approval', approval.approvalId);
    announce(`Muse needs permission for ${approval.toolName}`);
    follow(true);
    focusChoice(el);
  }

  function addQuestion(prompt) {
    if (find('question', prompt.userInputId)) return;
    card('ask-item', `<form class="card ask" data-question-form="${esc(prompt.userInputId)}">
      <div class="card-head">${icon('pending')}<span class="card-title">Muse has a question</span></div>
      ${prompt.questions.map((q, i) => `<fieldset data-qid="${esc(q.id)}" data-mode="${esc(q.mode)}">
        <legend><strong>${esc(q.header)}</strong> ${esc(q.question)}</legend>
        <div class="choices">${q.options.map((o) => `<label class="option">
          <input type="${q.mode === 'multiple' ? 'checkbox' : 'radio'}" name="q${i}" value="${esc(o.label)}">
          <span><span>${esc(o.label)}</span>${o.description ? `<span class="muted">${esc(o.description)}</span>` : ''}</span></label>`).join('')}</div>
        <input class="field free" type="text" aria-label="Your own answer" placeholder="Or type your own answer">
      </fieldset>`).join('')}
      <div class="actions"><button type="submit" class="btn primary">Answer</button></div>
    </form>`, 'question', prompt.userInputId);
    announce('Muse has a question');
    follow(true);
  }

  function addPlanCard() {
    find('plan', '1')?.remove();
    const el = card('ask-item', `<div class="card ask" role="group" aria-label="Plan ready">
      <div class="card-head">${icon('checklist')}<span class="card-title">Ready to implement this plan?</span></div>
      <div class="choices">
        ${choice(1, 'data-action="plan" data-choice="ask"', 'Yes, ask before each edit', true)}
        ${choice(2, 'data-action="plan" data-choice="accept"', 'Yes, edit automatically')}
        ${choice(3, 'data-action="plan" data-choice="keep"', 'Keep planning')}
      </div>
    </div>`, 'plan', '1');
    follow(true);
    focusChoice(el);
  }

  const disableCard = (el) => el.querySelectorAll('button,input').forEach((n) => { n.disabled = true; });

  /* ---------------- Full views ---------------- */
  const VIEW_TITLES = { history: 'Chat history', usage: 'Usage', subagents: 'Subagents', tasks: 'Background tasks', skills: 'Skills' };

  function showView(name) {
    state.view = name;
    closeMenus();
    const view = $('view');
    view.classList.toggle('hidden', !name);
    for (const id of ['messages', 'composerWrap']) $(id).classList.toggle('hidden', Boolean(name));
    $('todos').classList.toggle('hidden', Boolean(name) || !$('todos').childElementCount);
    if (!name) { follow(); composer.focus(); return; }
    view.setAttribute('aria-label', VIEW_TITLES[name]);
    renderView();
    if (name === 'history') send('loadSessions');
    if (name === 'usage') send('refreshUsage');
    if (name === 'tasks') send('refreshTasks');
    if (name === 'skills') send('refreshSkills');
    view.focus();
  }

  function renderView() {
    if (!state.view) return;
    const view = $('view');
    const active = document.activeElement;
    const keep = view.contains(active) && active.id ? { id: active.id, at: active.selectionStart } : null;
    view.innerHTML = `<div class="view-head"><button type="button" class="icon-btn quiet" data-action="closeView" aria-label="Back to chat" title="Back to chat (Esc)">${icon('back')}</button>
      <h2>${VIEW_TITLES[state.view]}</h2></div>${VIEWS[state.view]()}`;
    if (keep) {
      const el = $(keep.id);
      if (el) { el.focus(); if (keep.at != null) el.setSelectionRange(keep.at, keep.at); }
    }
  }

  function dayGroup(iso) {
    const days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86400000);
    if (days <= 0) return 'Today';
    if (days === 1) return 'Yesterday';
    return days < 7 ? 'Previous 7 days' : 'Older';
  }

  function sessionList() {
    const q = state.sessionQuery.trim().toLowerCase();
    const list = state.sessions.filter((s) => !q || s.title.toLowerCase().includes(q));
    if (!list.length) return `<p class="empty-note">${state.sessions.length ? 'No chats match your search.' : 'No chats in this folder yet.'}</p>`;
    let group = '';
    return list.map((s) => {
      const next = dayGroup(s.updatedAt);
      const head = next === group ? '' : `<h3 class="overline">${next}</h3>`;
      group = next;
      return `${head}<div class="session ${s.current ? 'current' : ''}">
        <button type="button" class="session-open" data-action="resume" data-id="${esc(s.sessionId)}" ${s.current ? 'aria-current="true"' : ''}>
          <span class="truncate">${esc(s.title)}</span>
          <span class="meta">${s.current ? 'Current · ' : ''}${plural(s.turnCount || 0, 'turn')}</span></button>
        <button type="button" class="icon-btn quiet" data-action="rename" data-id="${esc(s.sessionId)}" aria-label="Rename ${esc(s.title)}" title="Rename">${icon('edit')}</button>
      </div>`;
    }).join('');
  }

  function meter(label, percent, value, note) {
    const shown = Math.max(0, Math.min(100, Number(percent) || 0));
    return `<div class="meter">
      <div class="meter-head"><span>${esc(label)}</span><span class="mono">${percent >= 90 ? icon('warning') : ''}${esc(value)}</span></div>
      ${percent == null ? '' : `<progress max="100" value="${shown}" aria-label="${esc(label)}">${Math.round(shown)}%</progress>`}
      ${note ? `<span class="meta">${esc(note)}</span>` : ''}</div>`;
  }

  function resetNote(row) {
    if (!row.resetsAtMs) return row.reset || '';
    const date = new Date(row.resetsAtMs);
    const today = date.toDateString() === new Date().toDateString();
    return `Resets ${today ? 'at' : date.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }) + ' at'} ${date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
  }

  const VIEWS = {
    history: () => `<div class="search">${icon('search')}<input id="sessionSearch" class="field" type="search" aria-label="Search chats" placeholder="Search chats" value="${esc(state.sessionQuery)}"></div>
      <div id="sessionList">${sessionList()}</div>
      <div class="actions"><button type="button" class="btn" data-action="fork">Fork current chat</button></div>`,
    usage: () => {
      const rows = state.usage.map((r) => meter(r.id === 'weekly' ? 'Weekly limit' : `${Math.round((r.windowMins || 300) / 60)}-hour limit`,
        r.usedPercent, `${Math.round(r.usedPercent)}%`, resetNote(r))).join('');
      const ctx = state.context ? meter('Context window', state.context.percent, state.context.label, state.tokens) : '';
      return `${state.tier ? `<p class="kv"><span>Plan</span><span class="mono">${esc(state.tier)}</span></p>` : ''}
        ${rows + ctx || '<p class="empty-note">Usage appears once Muse reports it.</p>'}
        ${!ctx && state.tokens ? `<p class="meta">${esc(state.tokens)}</p>` : ''}
        <div class="actions"><button type="button" class="btn" data-action="compact">Compact context</button>
          <button type="button" class="btn" data-action="openUrl" data-url="https://muse.meta.com">Manage usage</button></div>`;
    },
    subagents: () => `<form class="card" id="launcher">
        <div class="segmented" role="radiogroup" aria-label="Subagent role">${['explore', 'implement', 'review', 'test'].map((r) => `<button type="button" role="radio" aria-checked="${state.role === r}" data-action="role" data-role="${r}">${r[0].toUpperCase()}${r.slice(1)}</button>`).join('')}</div>
        <input id="subagentTask" class="field" type="text" aria-label="Task for the subagent" placeholder="Task for the ${state.role} subagent">
        <div class="actions"><button type="submit" class="btn primary">Start subagent</button></div></form>
      ${[...subagents.values()].map((sub) => subagentCard({ open: new Set() }, sub)).join('') || '<p class="empty-note">No subagents in this chat.</p>'}`,
    tasks: () => `<div class="actions"><button type="button" class="btn" data-action="refreshTasks">Refresh</button></div>
      ${state.tasks.map((t) => `<div class="row">${statusMark(t.status)}<span class="grow truncate mono">${esc(t.command || t.tool || t.kind)}</span>
        <button type="button" class="btn small" data-action="taskStop" data-id="${esc(t.taskId)}">Stop</button></div>`).join('') || '<p class="empty-note">No background tasks.</p>'}`,
    skills: () => state.skills.map((s) => `<button type="button" class="skill" data-action="skill" data-selector="${esc(s.selector)}">
        <span class="mono">/${esc(s.selector)}</span><span class="muted">${esc(s.description || s.displayName || '')}</span></button>`).join('')
      || '<p class="empty-note">Muse reported no skills.</p>',
  };

  /* ---------------- Menus ---------------- */
  const MENUS = { moreMenu: 'moreBtn', addMenu: 'addBtn', modeMenu: 'modeBtn', modelMenu: 'modelBtn' };
  const openMenu = () => Object.keys(MENUS).find((id) => !$(id).classList.contains('hidden'));

  function closeMenus(refocus) {
    const open = openMenu();
    for (const [menu, button] of Object.entries(MENUS)) {
      $(menu).classList.add('hidden');
      $(button).setAttribute('aria-expanded', 'false');
    }
    if (refocus && open) $(MENUS[open]).focus();
    closeSuggest();
  }

  const menuItem = (action, label, extra) => `<button type="button" class="menu-item" role="menuitem" data-action="${action}" ${extra || ''}><span class="grow">${label}</span></button>`;

  const RENDER_MENU = {
    moreMenu: () => [
      isTab ? '' : menuItem('openInTab', 'Open new chat in editor tab'),
      menuItem('view', 'Usage', 'data-view="usage"'),
      menuItem('view', 'Subagents', 'data-view="subagents"'),
      menuItem('view', 'Background tasks', 'data-view="tasks"'),
      menuItem('view', 'Skills', 'data-view="skills"'),
      '<div class="menu-divider" role="separator"></div>',
      menuItem('openTerminal', 'Open Muse in terminal'),
      menuItem('checkSetup', 'Check setup'),
      menuItem('openSettings', 'Settings'),
    ].join(''),
    addMenu: () => [menuItem('attachFile', 'Attach file'), menuItem('attachImage', 'Attach image'), menuItem('mention', 'Mention a project file')].join(''),
    modeMenu: () => `<p class="menu-title"><span>Mode</span><kbd>Shift+Tab</kbd></p>
      ${MODES.map((m) => `<button type="button" class="menu-item two" role="menuitemradio" aria-checked="${m.id === state.mode}"
        data-action="mode" data-mode="${m.id}" ${state.restricted && m.id !== 'plan' ? 'disabled' : ''}>
        ${icon(m.icon)}<span class="grow"><span class="name">${m.name}</span><span class="desc">${m.id === 'ask' && !state.reviewOn ? 'Turns on edit review first.' : m.desc}</span></span>
        <span class="tick">${m.id === state.mode ? icon('check') : ''}</span></button>`).join('')}
      <p class="menu-note">Changes made by shell commands are not shown as diffs or restored by rewind.</p>`,
    modelMenu: () => {
      const efforts = effortOptions();
      return `<p class="menu-title"><span>Model</span></p>
        <div role="radiogroup" aria-label="Model" class="model-list">${state.models.map((m) => `<button type="button" class="menu-item two" role="radio" aria-checked="${m.modelId === state.model}" data-action="model" data-id="${esc(m.modelId)}">
          <span class="grow"><span class="name">${esc(m.displayLabel)}</span><span class="desc">${[m.contextLimit ? `${fmtNum(m.contextLimit)} context` : '', esc(m.description)].filter(Boolean).join(' · ')}</span></span>
          <span class="tick">${m.modelId === state.model ? icon('check') : ''}</span></button>`).join('') || `<p class="menu-note">${state.modelsLoaded ? 'Muse reported no models. Check that you are signed in.' : 'Waiting for the model list from Muse.'}</p>`}</div>
        ${efforts.length ? `<p class="menu-title"><span>Reasoning effort</span></p>
          <div class="segmented" role="radiogroup" aria-label="Reasoning effort">${efforts.map((e) => `<button type="button" role="radio" aria-checked="${e === state.effort}" data-action="effort" data-id="${esc(e)}">${esc(effortName(e))}</button>`).join('')}</div>` : ''}`;
    },
  };

  function toggleMenu(id, force) {
    const wasOpen = openMenu() === id;
    closeMenus();
    if (wasOpen && !force) return;
    const menu = $(id);
    menu.innerHTML = RENDER_MENU[id]();
    menu.classList.remove('hidden');
    $(MENUS[id]).setAttribute('aria-expanded', 'true');
    (menu.querySelector('[aria-checked="true"]') || menu.querySelector('button:not(:disabled)'))?.focus();
  }

  /* ---------------- Mode and model ---------------- */
  function renderMode() {
    const mode = MODES.find((m) => m.id === state.mode) || MODES[0];
    $('modeLabel').textContent = mode.name;
    setIcon($('modeIcon'), mode.icon);
    $('composerWrap').dataset.mode = mode.id;
    if (openMenu() === 'modeMenu') $('modeMenu').innerHTML = RENDER_MENU.modeMenu();
  }
  function cycleMode() {
    const order = state.restricted ? ['plan'] : ['ask', 'accept', 'plan'];
    const next = order[(order.indexOf(state.mode) + 1) % order.length];
    send('setMode', { mode: next });
    announce(MODES.find((m) => m.id === next).name);
  }

  const activeModel = () => state.models.find((m) => m.modelId === state.model)
    || state.models.find((m) => m.isActive) || state.models.find((m) => m.isDefault) || state.models[0];
  const effortOptions = () => activeModel()?.variants || [];
  function renderModel() {
    const model = activeModel();
    $('modelName').textContent = model ? model.displayLabel : 'Model';
    $('effortName').textContent = effortName(state.effort);
    if (openMenu() === 'modelMenu') $('modelMenu').innerHTML = RENDER_MENU.modelMenu();
  }

  /* ---------------- @ and / suggestions ---------------- */
  const COMMANDS = [
    ['new', 'Start a new chat'], ['model', 'Change model or effort'], ['compact', 'Summarize to free up context'],
    ['history', 'Browse earlier chats'], ['rewind', 'Restore to an earlier message'], ['fork', 'Branch this chat'],
    ['rename', 'Name this chat'], ['usage', 'Limits and context'], ['agent', 'Start a subagent: /agent <role> <task>'],
    ['subagents', 'Manage subagents'], ['tasks', 'Background tasks'], ['skills', 'Available skills'], ['recap', 'Summarize what happened'],
  ];
  const suggest = { options: [], index: 0, start: 0, seq: 0 };
  const suggestOpen = () => !$('suggest').classList.contains('hidden');

  function closeSuggest() {
    suggest.seq += 1;
    $('suggest').classList.add('hidden');
    composer.removeAttribute('aria-activedescendant');
  }

  function showSuggest(options) {
    if (!options.length) { closeSuggest(); return; }
    suggest.options = options;
    suggest.index = 0;
    $('suggest').classList.remove('hidden');
    paintSuggest();
  }

  function paintSuggest() {
    $('suggest').innerHTML = suggest.options.map((o, i) => `<div class="menu-item" role="option" id="opt${i}" aria-selected="${i === suggest.index}" data-action="accept" data-index="${i}">
      <span class="mono">${esc(o.label)}</span><span class="grow muted truncate">${esc(o.desc || '')}</span></div>`).join('');
    composer.setAttribute('aria-activedescendant', `opt${suggest.index}`);
    $(`opt${suggest.index}`)?.scrollIntoView({ block: 'nearest' });
  }

  function updateSuggest() {
    const before = composer.value.slice(0, composer.selectionStart);
    const slash = /^\/([\w:-]*)$/.exec(before);
    const at = /(?:^|\s)@([^\s@]*)$/.exec(before);
    if (slash) {
      const q = slash[1].toLowerCase();
      suggest.start = 0;
      showSuggest([
        ...COMMANDS.map(([name, desc]) => ({ label: `/${name}`, desc })),
        ...state.skills.map((s) => ({ label: `/${s.selector}`, desc: s.description || s.displayName })),
      ].filter((o) => o.label.slice(1).toLowerCase().includes(q)));
    } else if (at) {
      suggest.start = before.length - at[1].length - 1;
      suggest.seq += 1;
      send('queryFiles', { query: at[1], seq: suggest.seq });
    } else closeSuggest();
  }

  function acceptSuggest(index) {
    const option = suggest.options[index];
    if (!option) return;
    const caret = composer.selectionStart;
    composer.value = `${composer.value.slice(0, suggest.start)}${option.label} ${composer.value.slice(caret)}`;
    const at = suggest.start + option.label.length + 1;
    composer.setSelectionRange(at, at);
    closeSuggest();
    composer.focus();
    grow();
  }

  /* ---------------- Composer ---------------- */
  function grow() {
    composer.style.height = 'auto';
    composer.style.height = `${Math.min(200, composer.scrollHeight)}px`;
  }
  function insert(text) {
    const start = composer.selectionStart ?? composer.value.length;
    const head = composer.value.slice(0, start);
    const gap = head && !/\s$/.test(head) ? ' ' : '';
    composer.value = head + gap + text + composer.value.slice(composer.selectionEnd ?? start);
    const at = (head + gap + text).length;
    composer.setSelectionRange(at, at);
    composer.focus();
    grow();
  }
  function submit() {
    const text = composer.value.trim();
    if (!text && !$('imageChips').childElementCount) return;
    composer.value = '';
    grow();
    closeMenus();
    find('plan', '1')?.remove();
    state.pinned = true;
    send('send', { text, ...(state.effort ? { effort: state.effort } : {}) });
  }

  function renderContextChip() {
    const file = state.activeFile ? state.activeFile.split('/').pop() : '';
    const label = !state.includeContext ? 'Context off'
      : !file ? 'No active file'
        : state.selectedLines ? `${plural(state.selectedLines, 'line')} in ${file}` : file;
    $('contextLabel').textContent = label;
    setIcon($('contextIcon'), state.includeContext ? 'eye' : 'eye_off');
    $('contextChip').setAttribute('aria-pressed', String(state.includeContext));
    $('contextChip').setAttribute('aria-label', `Send editor context: ${label}`);
    $('contextChip').title = state.activeFile || 'No active file';
  }

  function setRunning(next) {
    if (next && !state.running) state.runStarted = Date.now();
    state.running = next;
    $('working').classList.toggle('hidden', !next);
    $('stopBtn').classList.toggle('hidden', !next);
    $('sendBtn').setAttribute('aria-label', next ? 'Add to the running turn' : 'Send');
    $('sendBtn').title = next ? 'Add to the running turn (Enter)' : 'Send (Enter)';
    tick();
  }
  function tick() {
    if (!state.running) return;
    const secs = Math.round((Date.now() - state.runStarted) / 1000);
    $('workingText').textContent = `Working${secs >= 3 ? ` · ${secs < 60 ? `${secs}s` : `${Math.floor(secs / 60)}m ${secs % 60}s`}` : '…'}`;
  }
  setInterval(tick, 1000);

  $('sendBtn').addEventListener('click', submit);
  $('stopBtn').addEventListener('click', () => send('stop'));
  $('newBtn').addEventListener('click', () => { showView(''); send('newSession'); });
  $('historyBtn').addEventListener('click', () => showView(state.view === 'history' ? '' : 'history'));
  $('titleBtn').addEventListener('click', () => showView(state.view === 'history' ? '' : 'history'));
  $('moreBtn').addEventListener('click', () => toggleMenu('moreMenu'));
  $('addBtn').addEventListener('click', () => toggleMenu('addMenu'));
  $('modeBtn').addEventListener('click', () => toggleMenu('modeMenu'));
  $('modelBtn').addEventListener('click', () => toggleMenu('modelMenu'));
  $('slashBtn').addEventListener('click', () => {
    closeMenus();
    composer.value = '/';
    composer.focus();
    composer.setSelectionRange(1, 1);
    updateSuggest();
  });
  $('contextChip').addEventListener('click', () => send('toggleContext'));
  $('ctxMeter').addEventListener('click', () => send('compact'));
  $('jumpBtn').addEventListener('click', () => { follow(true); composer.focus(); });

  composer.addEventListener('input', () => { grow(); updateSuggest(); });
  composer.addEventListener('keydown', (event) => {
    if (suggestOpen()) {
      const move = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (move) {
        event.preventDefault();
        suggest.index = (suggest.index + move + suggest.options.length) % suggest.options.length;
        paintSuggest();
        return;
      }
      if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey) {
        const option = suggest.options[suggest.index];
        // Enter on a fully typed command runs it.
        if (!(event.key === 'Enter' && composer.value.trim() === option.label && option.label.startsWith('/'))) {
          event.preventDefault();
          acceptSuggest(suggest.index);
          return;
        }
      }
    }
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); submit(); }
  });
  composer.addEventListener('paste', (event) => {
    for (const item of event.clipboardData.items || []) {
      if (!item.type.startsWith('image/')) continue;
      const reader = new FileReader();
      reader.onload = () => send('pasteImage', { mediaType: item.type, base64Data: String(reader.result).split(',')[1] || '' });
      reader.readAsDataURL(item.getAsFile());
    }
  });

  document.addEventListener('keydown', (event) => {
    const target = event.target;
    const typing = target.matches('input, textarea');
    if (event.key === 'Escape') {
      event.preventDefault();
      if (openMenu() || suggestOpen()) closeMenus(true);
      else if (state.view) showView('');
      else if (state.running) send('stop');
      return;
    }
    if (event.key === 'Tab' && event.shiftKey && target === composer) { event.preventDefault(); cycleMode(); return; }
    if (event.key === 'Enter' && target.dataset.enter === 'reject') {
      event.preventDefault();
      decide(target.closest('.ask-item'), target.dataset.id, 'no');
      return;
    }
    if (!typing && /^[1-9]$/.test(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const scope = target.closest('.ask-item') || [...transcript.querySelectorAll('.ask-item')].reverse().find((el) => el.querySelector('.choice:not(:disabled)'));
      scope?.querySelectorAll('.choice')[Number(event.key) - 1]?.click();
      return;
    }
    // Arrow keys move within menus and radio groups.
    const group = target.closest('[role="menu"], [role="radiogroup"]');
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (group && step) {
      const options = [...group.querySelectorAll('button:not(:disabled)')];
      const next = options[(options.indexOf(target) + step + options.length) % options.length];
      if (next) { event.preventDefault(); next.focus(); }
    }
  });

  function decide(el, reviewId, decision) {
    const feedback = el?.querySelector('.feedback')?.value || '';
    if (el) disableCard(el);
    send('reviewDecision', { reviewId, decision, feedback });
  }

  /* ---------------- Clicks ---------------- */
  const ACTIONS = {
    disclose: (t) => {
      const body = t.nextElementSibling;
      const open = !body.classList.toggle('hidden');
      t.setAttribute('aria-expanded', String(open));
      const record = [...items.values()].find((r) => r.el.contains(t));
      if (record) record.open[open ? 'add' : 'delete'](t.dataset.key);
    },
    copyCode: (t) => {
      navigator.clipboard?.writeText(t.closest('.code-block').querySelector('code').textContent).then(() => {
        t.textContent = 'Copied';
        announce('Copied');
        setTimeout(() => { t.textContent = 'Copy'; }, 1200);
      }).catch(() => {});
    },
    openFile: (t) => send('openFile', { filePath: t.dataset.path, line: t.dataset.line }),
    openUrl: (t) => send('openExternal', { url: t.dataset.url }),
    viewPatch: (t) => send('viewPatch', { itemId: t.dataset.item, refId: t.dataset.ref }),
    viewOutput: (t) => send('viewOutput', { itemId: t.dataset.item, refId: t.dataset.ref }),
    editDiff: (t) => send('editDiff', { callId: t.dataset.call }),
    showDiff: (t) => send('showDiff', { reviewId: t.dataset.id }),
    rewind: (t) => send('rewind', { itemId: t.dataset.item }),
    review: (t) => decide(t.closest('.ask-item'), t.dataset.id, t.dataset.decision),
    approval: (t) => {
      const el = t.closest('.ask-item');
      send('approvalChoice', { approvalId: t.dataset.id, choiceId: t.dataset.choice, feedback: el.querySelector('.feedback').value.trim() });
      disableCard(el);
      composer.focus();
    },
    plan: (t) => { t.closest('.ask-item').remove(); showEmpty(); send('planDecision', { choice: t.dataset.choice }); composer.focus(); },
    subagent: (t) => send('subagentControl', { action: t.dataset.act, subagentId: t.dataset.id }),
    taskStop: (t) => send('taskStop', { taskId: t.dataset.id }),
    refreshTasks: () => send('refreshTasks'),
    compact: () => { showView(''); send('compact'); },
    fork: () => { showView(''); send('fork'); },
    resume: (t) => { showView(''); send('resume', { sessionId: t.dataset.id }); },
    rename: (t) => send('rename', { sessionId: t.dataset.id }),
    skill: (t) => { showView(''); insert(`/${t.dataset.selector} `); },
    role: (t) => { state.role = t.dataset.role; renderView(); $('view').querySelector('[aria-checked="true"]')?.focus(); },
    closeView: () => showView(''),
    view: (t) => showView(t.dataset.view),
    openInTab: () => { closeMenus(); send('openInTab'); },
    openTerminal: () => { closeMenus(); send('openTerminal'); },
    checkSetup: () => { closeMenus(); send('checkSetup'); },
    openSettings: () => { closeMenus(); send('openSettings'); },
    attachFile: () => { closeMenus(); send('attachFile'); },
    attachImage: () => { closeMenus(); send('attachImage'); },
    mention: () => { closeMenus(); insert('@'); updateSuggest(); },
    mode: (t) => { closeMenus(true); send('setMode', { mode: t.dataset.mode }); },
    model: (t) => {
      state.model = t.dataset.id;
      if (!effortOptions().includes(state.effort)) state.effort = activeModel()?.defaultReasoningEffort || '';
      renderModel();
      closeMenus(true);
      send('setModel', { modelId: state.model });
    },
    effort: (t) => {
      state.effort = t.dataset.id;
      renderModel();
      $('modelMenu').querySelector(`[data-id="${CSS.escape(state.effort)}"]`)?.focus();
      send('setEffort', { effort: state.effort });
    },
    accept: (t) => acceptSuggest(Number(t.dataset.index)),
    removeImage: (t) => send('removeImage', { index: Number(t.dataset.index) }),
    banner: (t) => send('bannerAction', { id: t.dataset.id, action: t.dataset.act }),
    installCli: () => send('installCli'),
    login: () => send('login'),
    recheck: (t) => { t.closest('.setup-item')?.remove(); send('recheck'); },
  };

  // Keep the composer focused while picking a suggestion with the mouse.
  $('suggest').addEventListener('mousedown', (event) => event.preventDefault());
  document.addEventListener('click', (event) => {
    const target = event.target.closest('[data-action]');
    if (!target && !event.target.closest('.popover') && !Object.values(MENUS).some((id) => event.target.closest(`#${id}`)) && event.target !== composer) closeMenus();
    if (target && ACTIONS[target.dataset.action]) ACTIONS[target.dataset.action](target, event);
  });
  document.addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.target;
    if (form.id === 'launcher') {
      const task = $('subagentTask').value.trim();
      if (!task) { $('subagentTask').focus(); return; }
      showView('');
      send('spawnSubagent', { role: state.role, task });
      return;
    }
    const answers = [...form.querySelectorAll('fieldset')].map((q) => {
      const picked = [...q.querySelectorAll('input:checked')].map((n) => n.value);
      const free = q.querySelector('.free').value.trim();
      const answer = { questionId: q.dataset.qid };
      if (free) answer.freeText = free;
      else if (q.dataset.mode === 'multiple') answer.selectedLabels = picked;
      else if (picked.length) answer.selectedLabel = picked[0];
      return answer;
    });
    send('answerQuestion', { userInputId: form.dataset.questionForm, answers });
    disableCard(form);
  });
  document.addEventListener('input', (event) => {
    if (event.target.id !== 'sessionSearch') return;
    state.sessionQuery = event.target.value;
    $('sessionList').innerHTML = sessionList();
  });

  /* ---------------- Host messages ---------------- */
  const ON = {
    reset: () => {
      transcript.innerHTML = '';
      items.clear(); subagents.clear(); dirty.clear();
      state.context = null; state.tokens = ''; state.pinned = true;
      $('ctxMeter').classList.add('hidden');
      $('todos').innerHTML = ''; $('todos').classList.add('hidden');
      $('chatTitle').textContent = 'New chat';
      showEmpty();
    },
    status: (m) => {
      state.mode = m.mode || state.mode;
      state.sessionId = m.sessionId;
      state.activeFile = m.activeFile;
      state.selectedLines = m.selectedLines;
      state.includeContext = m.includeContext;
      $('chatTitle').textContent = m.title || 'New chat';
      setRunning(Boolean(m.running));
      renderContextChip();
      renderMode();
      if (m.connected) find('setup', '1')?.remove();
      $('emptyTitle').textContent = m.connecting && !m.connected ? 'Connecting to Muse…' : 'What should Muse work on?';
    },
    env: (m) => {
      state.reviewOn = m.reviewOn;
      state.restricted = m.restricted;
      $('banners').innerHTML = m.banners.map((b) => `<div class="banner" role="status">${icon('warning')}<span class="grow">${esc(b.text)}</span>
        <span class="actions">${b.actions.map((a) => `<button type="button" class="btn small" data-action="banner" data-id="${b.id}" data-act="${a.id}">${esc(a.label)}</button>`).join('')}
        ${b.dismissible ? `<button type="button" class="icon-btn quiet small" data-action="banner" data-id="${b.id}" data-act="dismiss" aria-label="Dismiss" title="Dismiss">${icon('close')}</button>` : ''}</span></div>`).join('');
      renderMode();
    },
    items: (m) => { m.items.forEach(upsert); },
    item: (m) => upsert(m.item),
    delta: (m) => {
      const record = items.get(m.itemId);
      if (!record) return;
      if (m.field === 'output') record.output += m.delta;
      else record.raw += m.delta;
      schedule(record);
    },
    subagentStep: (m) => {
      const sub = subagentFor(m.subagentId);
      const at = sub.steps.findIndex((s) => s.itemId === m.item.itemId);
      if (at >= 0) sub.steps[at] = m.item; else sub.steps.push(m.item);
      refreshSubagent(m.subagentId);
    },
    subagentDelta: (m) => { const sub = subagentFor(m.subagentId); sub.live = (sub.live + m.delta).slice(-4000); refreshSubagent(m.subagentId); },
    approval: (m) => addApproval(m.approval),
    approvalResolved: (m) => {
      const el = find('approval', m.approvalId);
      if (!el) return;
      const denied = /den|abort|reject|timed/i.test(m.decision || '');
      const title = el.querySelector('.card-title')?.textContent.replace(/\?$/, '') || 'Permission';
      const subject = el.querySelector('pre')?.textContent || '';
      el.innerHTML = `<p class="outcome">${icon(denied ? 'failed' : 'check')}<span>${denied ? 'Denied' : 'Allowed'}: ${esc(title.replace(/^Allow /, ''))} <code class="truncate">${esc(subject.slice(0, 120))}</code></span></p>`;
      delete el.dataset.approval;
    },
    review: (m) => addReview(m.review),
    reviewResolved: (m) => resolveReview(m.reviewId, m.outcome),
    unreviewed: (m) => {
      card('notice-item', `<div class="alert">${icon('warning')}<span class="grow">This change to <code>${esc(m.file)}</code> was not reviewed: the review hook did not run for it.</span></div>
        <div class="actions">${m.refId ? `<button type="button" class="btn small" data-action="viewPatch" data-item="${esc(m.itemId)}" data-ref="${esc(m.refId)}">View patch</button>` : ''}
        <button type="button" class="btn small" data-action="openFile" data-path="${esc(m.file)}">Open file</button></div>`);
      announce(`Unreviewed change to ${m.file}`);
      follow();
    },
    question: (m) => addQuestion(m.question),
    questionSettled: (m) => { const el = find('question', m.userInputId); if (el) disableCard(el); },
    turnEnded: (m) => {
      announce('Muse finished');
      if (m.planReady) addPlanCard();
    },
    usage: (m) => { state.usage = m.rows || []; state.tier = m.tier || ''; if (state.view === 'usage') renderView(); },
    contextUsage: (m) => {
      state.context = m.row;
      const meterButton = $('ctxMeter');
      meterButton.classList.toggle('hidden', !m.row);
      if (m.row) {
        const text = m.row.percent != null ? `${Math.round(m.row.percent)}%` : fmtNum(m.row.usedTokens);
        meterButton.textContent = text;
        meterButton.setAttribute('aria-label', `Context used: ${m.row.label}. Compact context.`);
        meterButton.title = `${m.row.label}. Select to compact.`;
      }
      if (state.view === 'usage') renderView();
    },
    tokenUsage: (m) => {
      const c = m.cumulative || {};
      const cost = c.cost ? ` · $${Number(c.cost.usd).toFixed(2)}${c.cost.partial ? ' (partial)' : ''}` : '';
      state.tokens = `This chat: ${fmtNum(c.promptTokens)} in, ${fmtNum(c.outputTokens)} out${c.cacheReadTokens ? `, ${fmtNum(c.cacheReadTokens)} cached` : ''}${cost}`;
      if (state.view === 'usage') renderView();
    },
    todos: (m) => {
      const list = m.items || [];
      const done = list.filter((t) => t.status === 'completed').length;
      $('todos').innerHTML = list.length ? `<h2 class="overline">Tasks ${done}/${list.length}</h2><ul>${list.map((t) => `<li class="${esc(t.status)}">
        ${statusMark(t.status === 'inProgress' ? 'inProgress' : t.status)}<span>${esc(t.status === 'inProgress' && t.activeForm ? t.activeForm : t.text)}</span></li>`).join('')}</ul>` : '';
      $('todos').classList.toggle('hidden', !list.length || Boolean(state.view));
    },
    models: (m) => {
      state.models = m.models || [];
      state.modelsLoaded = true;
      const active = state.models.find((x) => x.isActive) || state.models.find((x) => x.isDefault) || state.models[0];
      if (active && (active.isActive || !state.models.some((x) => x.modelId === state.model))) state.model = active.modelId;
      const efforts = effortOptions();
      const preferred = [state.effort, m.effort, activeModel()?.defaultReasoningEffort].find((e) => efforts.includes(e));
      state.effort = preferred || '';
      renderModel();
    },
    sessionSetting: (m) => {
      if (m.params.modelId) state.model = m.params.modelId;
      if (m.params.reasoningEffort) state.effort = m.params.reasoningEffort;
      renderModel();
    },
    skills: (m) => { state.skills = m.skills || []; if (state.view === 'skills') renderView(); },
    tasks: (m) => { state.tasks = m.tasks || []; if (state.view === 'tasks') renderView(); },
    history: (m) => { state.sessions = m.sessions || []; if (state.view === 'history') renderView(); },
    showPanel: (m) => showView(m.panel === 'chat' ? '' : m.panel),
    focusModel: () => { showView(''); toggleMenu('modelMenu', true); },
    focusMode: () => { showView(''); toggleMenu('modeMenu', true); },
    focusRewind: () => {
      showView('');
      const last = [...transcript.querySelectorAll('.rewind')].pop();
      if (last) last.focus(); else addNotice('There is no earlier message to rewind to.');
    },
    focusComposer: () => { showView(''); composer.focus(); },
    fileSuggestions: (m) => {
      if (m.seq !== suggest.seq) return;
      showSuggest(m.files.map((f) => ({ label: `@${f}` })));
    },
    images: (m) => {
      $('imageChips').innerHTML = (m.images || []).map((img, i) => `<span class="attachment"><span class="truncate">${esc(img.name)}</span>
        <button type="button" class="icon-btn quiet small" data-action="removeImage" data-index="${i}" aria-label="Remove ${esc(img.name)}" title="Remove">${icon('close')}</button></span>`).join('');
    },
    insertText: (m) => { showView(''); insert(m.text); },
    prefill: (m) => { composer.value = ''; showView(''); insert(m.text); },
    notice: (m) => addNotice(m.text, m.isError),
    setupCard: (m) => {
      if (find('setup', '1')) return;
      const missing = m.reason === 'not-found';
      card('setup-item', `<div class="card ask">
        <div class="card-head">${icon('warning')}<span class="card-title">${missing ? 'Muse Code CLI not found' : 'Sign in to Muse Code'}</span></div>
        <p class="card-sub">${missing ? 'Install Meta’s Muse Code CLI, sign in, then check again.' : 'The CLI needs you to sign in. Finish in the terminal, then check again.'}</p>
        <div class="actions">${missing ? '<button type="button" class="btn primary" data-action="installCli">Install CLI</button>' : ''}
          <button type="button" class="btn ${missing ? '' : 'primary'}" data-action="login">Sign in</button>
          <button type="button" class="btn" data-action="recheck">Check again</button></div></div>`, 'setup', '1');
      follow();
    },
  };

  function refreshSubagent(id) {
    const record = [...items.values()].find((r) => r.data.subagentId === id);
    if (record) schedule(record);
    if (state.view === 'subagents') renderView();
  }

  window.addEventListener('message', (event) => {
    const message = event.data;
    if (message && ON[message.type]) ON[message.type](message);
  });

  renderMode();
  renderContextChip();
  showEmpty();
  send('ready');
})();
