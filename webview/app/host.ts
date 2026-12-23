/* Webview state and the message protocol with the extension host.
 * Everything shown comes from the host; nothing is invented. */
import { useRef, useSyncExternalStore } from 'react';
import { EFFORTS, parseArgs, toolName } from './format';
import { parseExtensionMessage } from '../../src/shared/protocol-validate.js';

declare function acquireVsCodeApi(): { postMessage(message: unknown): void; getState(): Record<string, unknown>; setState(s: Record<string, unknown>): void };
const vscode = acquireVsCodeApi();
export const send = (type: string, extra?: object) => vscode.postMessage({ type, ...extra });

export function pushToast(text: string, tone: 'neutral' | 'error' = 'neutral') {
  const id = `t-${Date.now().toString(36)}`;
  set({ toasts: [...state.toasts, { id, text, tone }].slice(-3) });
}

export function dismissToast(id: string) {
  set({ toasts: state.toasts.filter((t) => t.id !== id) });
}

export type View = '' | 'history' | 'usage' | 'subagents' | 'tasks' | 'skills' | 'about' | 'mcp';
export type IdentityInfo = {
  extensionVersion: string;
  cliVersion: string;
  author: string;
  github: string;
  linkedin: string;
  email: string;
  license: string;
  repository: string;
  issues: string;
  openSourceStatement: string;
  displayName: string;
};
export type Menu = '' | 'more' | 'add' | 'mode' | 'model';
export type Entry =
  | { key: string; type: 'item'; item: any; raw: string; output: string }
  | { key: string; type: 'notice'; text: string; isError: boolean }
  | { key: string; type: 'unreviewed'; file: string; itemId: string; refId: string }
  | { key: string; type: 'setup'; reason: string }
  | { key: string; type: 'trust'; folderName: string; files: string[]; moreCount: number }
  | { key: string; type: 'connection'; state: string; message?: string; slowConnect?: boolean }
  | { key: string; type: 'transcriptLine'; text: string; actions?: { id: string; label: string }[] }
  | { key: string; type: 'turnSummary'; turnId: string; text: string; shellWarning?: boolean; reviewAction?: boolean; rewindAction?: boolean };
export type Prompt =
  | { key: string; type: 'review'; review: any; busy: boolean }
  | { key: string; type: 'approval'; approval: any; busy: boolean }
  | { key: string; type: 'question'; question: any; busy: boolean }
  | { key: string; type: 'plan'; busy: boolean };
export type Subagent = { data: any; steps: any[]; live: string };
export type Suggestion = { label: string; desc?: string };

export const state = {
  running: false, mode: 'ask', selectedMode: 'ask', modeBusy: false, autoConfirmed: false,
  autoConfirmDetail: '' as string,
  modeDescriptions: {} as Record<string, string>,
  modeCard: null as null | { id: string; title: string; actions: { id: string; label: string }[] },
  composerQueue: [] as { id: string; text: string; imageCount: number; status?: string; statusLabel?: string }[],
  reviewOn: false, restricted: false, sessionId: '',
  title: 'New chat', connecting: false, connectionState: 'starting' as string, connectionMessage: '', usageView: null as any,
  view: '' as View, menu: '' as Menu,
  transcript: [] as Entry[], prompts: [] as Prompt[], subagents: {} as Record<string, Subagent>,
  banners: [] as any[], todos: [] as any[], images: [] as any[],
  models: [] as any[], modelsLoaded: false, model: '', effort: '',
  skills: [] as any[], tasks: [] as any[], sessions: [] as any[], sessionQuery: '',
  usage: [] as any[], tier: '', context: null as any, tokens: '', role: 'explore',
  activeFile: '', selectedLines: 0, includeContext: true,
  draft: '', suggest: null as null | { options: Suggestion[]; index: number; start: number },
  announcement: '', pinRequest: 0,
  identity: null as IdentityInfo | null,
  toasts: [] as { id: string; text: string; tone?: 'neutral' | 'error' }[],
  connectionCliFound: '' as string,
  connectionCliRequired: '' as string,
  connectionFailureReason: '' as string,
  promptHistory: [] as string[],
  pasteAttachments: [] as { id: string; name: string; text: string }[],
  vscodeDrafts: {} as Record<string, string>,
  mcpSupported: false,
  mcpServers: [] as { name: string; transport: string; oauthState: string; needsLogin: boolean }[],
  showArchivedChats: false,
  sideChatCapable: true,
  sideAnswer: null as null | { id: string; question: string; text: string },
};

let version = 0;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const notify = () => { version += 1; listeners.forEach((listener) => listener()); };

/** itemId → transcript index for O(1) updates while streaming. */
export const itemIndex = new Map<string, number>();

function syncItemIndex(transcript: Entry[]) {
  itemIndex.clear();
  transcript.forEach((entry, i) => { if (entry.type === 'item') itemIndex.set(entry.key, i); });
}

export function set(patch: Partial<typeof state>) {
  Object.assign(state, patch);
  if ('transcript' in patch && patch.transcript) syncItemIndex(patch.transcript);
  notify();
}

/** Selector-based store subscription: re-render only when the selected slice changes. */
export function useStore<T>(selector: (s: typeof state) => T, isEqual: (a: T, b: T) => boolean = Object.is): T {
  const last = useRef<{ snap: number; value: T }>({ snap: -1, value: undefined as T });
  const getSnapshot = () => {
    if (last.current.snap === version) return last.current.value;
    const next = selector(state);
    if (last.current.snap >= 0 && isEqual(last.current.value, next)) {
      last.current.snap = version;
      return last.current.value;
    }
    last.current = { snap: version, value: next };
    return next;
  };
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function useApp() {
  useSyncExternalStore(subscribe, () => version, () => version);
  return state;
}

/* ---------------- Composer ---------------- */
export const composer = { current: null as HTMLTextAreaElement | null };
export const focusComposer = () => requestAnimationFrame(() => composer.current?.focus());

function persistDraft() {
  if (!state.sessionId) return;
  const drafts = { ...state.vscodeDrafts, [state.sessionId]: state.draft };
  state.vscodeDrafts = drafts;
  try { vscode.setState({ drafts }); } catch { /* harness */ }
}

export function setDraft(draft: string, caret?: number) {
  set({ draft });
  persistDraft();
  if (caret != null) requestAnimationFrame(() => composer.current?.setSelectionRange(caret, caret));
}

function restoreDraftsFromApi() {
  try {
    const saved = vscode.getState()?.drafts;
    if (saved && typeof saved === 'object') state.vscodeDrafts = saved as Record<string, string>;
  } catch { /* harness */ }
}

export function loadDraftForSession(sessionId: string) {
  if (!sessionId) return;
  set({ draft: state.vscodeDrafts[sessionId] || '' });
}

export function insert(text: string) {
  const el = composer.current;
  const start = el?.selectionStart ?? state.draft.length;
  const end = el?.selectionEnd ?? start;
  const head = state.draft.slice(0, start);
  const gap = head && !/\s$/.test(head) ? ' ' : '';
  setDraft(head + gap + text + state.draft.slice(end), (head + gap + text).length);
  focusComposer();
}

export function prefillRevert(itemId: string) {
  const idx = state.transcript.findIndex((e) => e.key === itemId);
  if (idx < 0) return;
  const upTo = state.transcript.slice(0, idx + 1);
  const turn = upTo.filter((e) => e.type === 'item' && e.item.kind === 'userMessage').length
    || upTo.filter((e) => e.type === 'item' && e.item.kind === 'agentMessage').length;
  const files = new Set<string>();
  for (const e of upTo) {
    if (e.type !== 'item' || e.item.kind !== 'toolCall') continue;
    const name = toolName(e.item.tool);
    if (!/^(Edit|Write|NotebookEdit|MultiEdit)/i.test(name)) continue;
    const args = parseArgs(e.item.args);
    const path = e.item.filePath || args?.file_path || args?.path;
    if (typeof path === 'string' && path) files.add(path);
  }
  const fileList = [...files];
  const prompt = fileList.length
    ? `Revert all changes made up to message #${turn} in this chat (${fileList.join(', ')}).`
    : `Revert all changes made up to message #${turn} in this chat.`;
  showView('');
  setDraft(prompt, prompt.length);
  focusComposer();
}

export function submit() {
  const text = state.draft.trim();
  if (!text && !state.images.length && !state.pasteAttachments.length) return;
  const body = state.pasteAttachments.length
    ? [text, ...state.pasteAttachments.map((a) => a.text)].filter(Boolean).join('\n\n')
    : text;
  if (text) {
    const hist = [...state.promptHistory, text].slice(-50);
    set({ promptHistory: hist });
  }
  set({
    draft: '',
    pasteAttachments: [],
    suggest: null,
    menu: '',
    prompts: state.prompts.filter((p) => p.type !== 'plan'),
    pinRequest: state.pinRequest + 1,
  });
  persistDraft();
  send('send', { text: body, ...(state.effort ? { effort: state.effort } : {}) });
}

/* ---------------- Modes, models, views ---------------- */
export const activeModel = () => state.models.find((m) => m.modelId === state.model)
  || state.models.find((m) => m.isActive) || state.models.find((m) => m.isDefault) || state.models[0];
export const effortOptions = (): string[] => activeModel()?.variants || [];

export const announce = (text: string) => {
  set({ announcement: '' });
  setTimeout(() => set({ announcement: text }), 50);
};

export function cycleMode() {
  const autoConfirmed = state.autoConfirmed;
  const order = state.restricted ? ['plan'] : autoConfirmed ? ['ask', 'accept', 'plan', 'auto'] : ['ask', 'accept', 'plan'];
  const current = state.selectedMode || state.mode;
  const next = order[(order.indexOf(current) + 1) % order.length];
  send('setMode', { mode: next });
  const labels: Record<string, string> = { ask: 'Ask before edits', accept: 'Edit automatically', plan: 'Plan', auto: 'Auto' };
  announce(labels[next] || next);
}

export function showView(view: View) {
  set({ view, menu: '', suggest: null });
  if (!view) { focusComposer(); return; }
  if (view === 'history') send('loadSessions');
  if (view === 'usage') send('refreshUsage');
  if (view === 'tasks') send('refreshTasks');
  if (view === 'skills') send('refreshSkills');
  if (view === 'mcp') send('refreshMcp');
}

/* ---------------- @ and / suggestions ---------------- */
const COMMANDS: [string, string][] = [
  ['new', 'Start a new chat'], ['model', 'Change model or effort'], ['compact', 'Summarize to free up context'],
  ['history', 'Browse earlier chats'], ['rewind', 'Restore to an earlier message'], ['fork', 'Branch this chat'],
  ['rename', 'Name this chat'], ['usage', 'Limits and context'], ['agent', 'Start a subagent: /agent <role> <task>'],
  ['subagents', 'Manage subagents'], ['tasks', 'Background tasks'], ['skills', 'Available skills'], ['recap', 'Summarize what happened'],
];
let suggestSeq = 0;

export function closeSuggest() {
  suggestSeq += 1;
  if (state.suggest) set({ suggest: null });
}

function showSuggest(options: Suggestion[], start: number) {
  set({ suggest: options.length ? { options, index: 0, start } : null });
}

let fileStart = 0;
export function updateSuggest(value: string, caret: number) {
  const before = value.slice(0, caret);
  const slash = /^\/([\w:-]*)$/.exec(before);
  const at = /(?:^|\s)@([^\s@]*)$/.exec(before);
  if (slash) {
    const q = slash[1].toLowerCase();
    showSuggest([
      ...COMMANDS.map(([name, desc]) => ({ label: `/${name}`, desc })),
      ...state.skills.map((s) => ({ label: `/${s.selector}`, desc: s.description || s.displayName })),
    ].filter((o) => o.label.slice(1).toLowerCase().includes(q)), 0);
  } else if (at) {
    fileStart = before.length - at[1].length - 1;
    suggestSeq += 1;
    send('queryFiles', { query: at[1], seq: suggestSeq });
  } else closeSuggest();
}

export function acceptSuggest(index: number) {
  const option = state.suggest?.options[index];
  if (!option || !state.suggest) return;
  const caret = composer.current?.selectionStart ?? state.draft.length;
  const { start } = state.suggest;
  const draft = `${state.draft.slice(0, start)}${option.label} ${state.draft.slice(caret)}`;
  closeSuggest();
  setDraft(draft, start + option.label.length + 1);
  focusComposer();
}

/* ---------------- Cards that wait for the user ---------------- */
let counter = 0;
const nextKey = (prefix: string) => `${prefix}-${counter += 1}`;
const append = (entry: Entry) => set({ transcript: [...state.transcript, entry] });

function addPrompt(prompt: Prompt, said: string) {
  if (state.prompts.some((p) => p.key === prompt.key)) return;
  set({ prompts: [...state.prompts, prompt], pinRequest: state.pinRequest + 1 });
  announce(said);
}

/** Remove an answered card; the tool row in the transcript shows what happened. */
export function dismissPrompt(key: string, said?: string) {
  if (!state.prompts.some((p) => p.key === key)) return;
  const el = document.querySelector(`[data-prompt="${CSS.escape(key)}"]`);
  const hadFocus = Boolean(el?.contains(document.activeElement));
  set({ prompts: state.prompts.filter((p) => p.key !== key) });
  if (said) announce(said);
  if (hadFocus) focusNext();
}

const focusNext = () => requestAnimationFrame(() => {
  const next = document.querySelector<HTMLElement>('#prompts [data-choice]:not(:disabled)');
  (next || composer.current)?.focus();
});

export function dismissTrust() {
  set({ transcript: state.transcript.filter((e) => e.type !== 'trust') });
}

export function markBusy(key: string) {
  set({ prompts: state.prompts.map((p) => (p.key === key ? { ...p, busy: true } : p)) });
  focusNext();
}

/* ---------------- Transcript ---------------- */
function subagentFor(id: string, patch?: Partial<Subagent> & { data?: any }) {
  const current = state.subagents[id] || { data: { subagentId: id }, steps: [], live: '' };
  const next = { ...current, ...patch, data: { ...current.data, ...patch?.data } };
  set({ subagents: { ...state.subagents, [id]: next } });
  return next;
}

function entryFromItem(item: any): Extract<Entry, { type: 'item' }> {
  return { key: item.itemId, type: 'item', item, raw: item.text || '', output: '' };
}

function upsert(item: any) {
  if (!item || !item.itemId) return;
  if (item.kind === 'subagent') subagentFor(item.subagentId || item.itemId, { data: item });
  const at = itemIndex.get(item.itemId);
  if (at === undefined) {
    const transcript = [...state.transcript, entryFromItem(item)];
    const promptHistory = item.kind === 'userMessage' && item.text
      ? [...state.promptHistory, String(item.text)].slice(-50)
      : state.promptHistory;
    set({
      transcript,
      promptHistory,
      ...(item.kind === 'userMessage' ? { pinRequest: state.pinRequest + 1 } : {}),
    });
    return;
  }
  const transcript = [...state.transcript];
  const record = transcript[at] as Extract<Entry, { type: 'item' }>;
  transcript[at] = { ...record, item: { ...record.item, ...item }, raw: item.text ?? record.raw };
  set({ transcript });
}

function loadItems(items: any[]) {
  pending.clear();
  const started = typeof performance !== 'undefined' ? performance.now() : 0;
  const transcript: Entry[] = items.filter((item) => item?.itemId).map(entryFromItem);
  set({ transcript, pinRequest: state.pinRequest + (transcript.length ? 1 : 0) });
  if (started && typeof window !== 'undefined') {
    const metrics = (window as Window & { __panelMetrics?: Record<string, number> }).__panelMetrics || {};
    metrics.lastItemsMs = performance.now() - started;
    (window as Window & { __panelMetrics?: Record<string, number> }).__panelMetrics = metrics;
  }
  items.forEach((item) => {
    if (item?.kind === 'subagent') subagentFor(item.subagentId || item.itemId, { data: item });
  });
  const prompts = items.filter((i) => i?.kind === 'userMessage' && i.text).map((i) => String(i.text));
  if (prompts.length) set({ promptHistory: prompts.slice(-50) });
}

// Deltas arrive faster than the screen refreshes; apply them once per frame.
const pending = new Map<string, { raw: string; output: string }>();
function addDelta(itemId: string, field: string, delta: string) {
  if (!pending.size) requestAnimationFrame(flush);
  const bucket = pending.get(itemId) || { raw: '', output: '' };
  if (field === 'output') bucket.output += delta; else bucket.raw += delta;
  pending.set(itemId, bucket);
}
function flush() {
  if (!pending.size) return;
  const transcript = [...state.transcript];
  let changed = false;
  for (const [itemId, bucket] of pending) {
    const at = itemIndex.get(itemId);
    if (at === undefined) continue;
    const entry = transcript[at];
    if (entry.type !== 'item') continue;
    transcript[at] = { ...entry, raw: entry.raw + bucket.raw, output: entry.output + bucket.output };
    changed = true;
  }
  pending.clear();
  if (changed) set({ transcript });
}

function addNotice(text: string, isError: boolean) {
  if (!isError) {
    pushToast(text);
    return;
  }
  if (/could not switch mode/i.test(text)) pushToast(text, 'error');
  else {
    append({ key: nextKey('notice'), type: 'notice', text, isError: true });
    announce(text);
  }
}

/* ---------------- Host messages ---------------- */
const ON: Record<string, (m: any) => void> = {
  reset: () => {
    pending.clear();
    set({ transcript: [], prompts: [], subagents: {}, context: null, tokens: '', todos: [], title: 'New chat', pinRequest: state.pinRequest + 1 });
  },
  autoConfirm: (m) => set({ autoConfirmDetail: m.detail || '' }),
  modeCard: (m) => set({ modeCard: m.card || null }),
  composerQueue: (m) => set({ composerQueue: m.items || [] }),
  turnSummary: (m) => append({
    key: `summary-${m.turnId}`,
    type: 'turnSummary',
    turnId: m.turnId,
    text: m.text,
    shellWarning: Boolean(m.shellWarning),
    reviewAction: Boolean(m.reviewAction),
    rewindAction: Boolean(m.rewindAction),
  }),
  transcriptLine: (m) => append({
    key: nextKey('line'),
    type: 'transcriptLine',
    text: m.text,
    actions: m.actions || [],
  }),
  shellGate: ({ gate }) => addPrompt({
    key: `shell-${gate.gateId}`,
    type: 'approval',
    approval: {
      ...gate,
      approvalId: gate.gateId,
      toolName: 'Shell',
      subject: gate.command,
      shellGate: true,
      choices: [],
    },
    busy: false,
  }, `Run command: ${gate.command.slice(0, 60)}`),
  status: (m) => {
    const wasConnecting = state.connecting;
    const wasRunning = state.running;
    const prevSession = state.sessionId;
    const connecting = Boolean(m.connecting && !m.connected);
    const running = Boolean(m.running);
    set({
      mode: m.mode || state.mode,
      selectedMode: m.selectedMode || state.selectedMode,
      modeBusy: Boolean(m.modeBusy),
      ...(m.autoConfirmed != null ? { autoConfirmed: Boolean(m.autoConfirmed) } : {}),
      ...(m.modeDescriptions ? { modeDescriptions: m.modeDescriptions } : {}),
      ...(m.connectionState != null ? { connectionState: m.connectionState } : {}),
      sessionId: m.sessionId,
      activeFile: m.activeFile,
      selectedLines: m.selectedLines,
      includeContext: m.includeContext,
      title: m.title || 'New chat',
      running,
      connecting,
      ...(m.connected ? { transcript: state.transcript.filter((e) => e.type !== 'setup') } : {}),
    });
    if (m.sessionId && m.sessionId !== prevSession) loadDraftForSession(m.sessionId);
    if (m.connected && wasConnecting) announce('Connected to Muse');
    if (running && !wasRunning) announce('Muse started');
  },
  env: (m) => set({
    reviewOn: m.reviewOn,
    restricted: m.restricted,
    banners: m.banners || [],
    ...(m.mcpSupported != null ? { mcpSupported: Boolean(m.mcpSupported) } : {}),
    ...(m.sideChatCapable != null ? { sideChatCapable: Boolean(m.sideChatCapable) } : {}),
  }),
  items: (m) => (Array.isArray(m.items) && m.items.length > 1 ? loadItems(m.items) : m.items.forEach(upsert)),
  item: (m) => upsert(m.item),
  delta: (m) => {
    if (state.transcript.some((e) => e.key === m.itemId)) addDelta(m.itemId, m.field, m.delta);
  },
  subagentStep: (m) => {
    const steps = [...(state.subagents[m.subagentId]?.steps || [])];
    const at = steps.findIndex((s) => s.itemId === m.item.itemId);
    if (at >= 0) steps[at] = m.item; else steps.push(m.item);
    subagentFor(m.subagentId, { steps });
  },
  subagentDelta: (m) => {
    subagentFor(m.subagentId, { live: ((state.subagents[m.subagentId]?.live || '') + m.delta).slice(-4000) });
  },
  approval: ({ approval }) => addPrompt({ key: `approval-${approval.approvalId}`, type: 'approval', approval, busy: false }, `Muse needs permission for ${approval.toolName}`),
  approvalResolved: (m) => {
    const said = /den|abort|reject|timed/i.test(m.decision || '') ? 'Denied' : 'Allowed';
    dismissPrompt(`approval-${m.approvalId}`, said);
    dismissPrompt(`shell-${m.approvalId}`, said);
  },
  review: ({ review }) => addPrompt({ key: `review-${review.reviewId}`, type: 'review', review, busy: false }, `Muse asks to edit ${review.file}`),
  reviewResolved: (m) => {
    const word = m.outcome === 'accepted' ? 'Accepted' : m.outcome === 'rejected' ? 'Rejected' : 'Cancelled';
    dismissPrompt(`review-${m.reviewId}`, `${word} the edit`);
  },
  unreviewed: (m) => {
    append({ key: nextKey('unreviewed'), type: 'unreviewed', file: m.file, itemId: m.itemId, refId: m.refId });
    announce(`Unreviewed change to ${m.file}`);
  },
  question: ({ question }) => addPrompt({ key: `question-${question.userInputId}`, type: 'question', question, busy: false }, 'Muse has a question'),
  questionSettled: (m) => dismissPrompt(`question-${m.userInputId}`),
  turnEnded: (m) => {
    announce('Muse finished');
    if (!m.planReady) return;
    set({ prompts: [...state.prompts.filter((p) => p.type !== 'plan'), { key: 'plan', type: 'plan', busy: false }], pinRequest: state.pinRequest + 1 });
  },
  usage: (m) => set({ usage: m.rows || [], tier: m.tier || '', usageView: m.view || null }),
  connection: (m) => {
    const message = m.message || (m.slowConnect ? 'Still connecting. The first start can take a little longer.' : '');
    set({
      connectionState: m.state || state.connectionState,
      connectionMessage: message,
      connecting: m.state === 'starting' || m.state === 'reconnecting',
      ...(m.cliFound != null ? { connectionCliFound: String(m.cliFound) } : {}),
      ...(m.cliRequired != null ? { connectionCliRequired: String(m.cliRequired) } : {}),
      ...(m.failureReason != null ? { connectionFailureReason: String(m.failureReason) } : {}),
    });
    if (m.state === 'cliMissing' || m.state === 'signedOut' || m.state === 'cliTooOld') {
      const reason = m.state === 'signedOut' ? 'sign-in' : m.state === 'cliTooOld' ? 'update' : 'not-found';
      if (!state.transcript.some((e) => e.type === 'setup')) append({ key: nextKey('setup'), type: 'setup', reason });
    }
  },
  trustCard: (m) => {
    if (m.dismissed) {
      dismissTrust();
      return;
    }
    set({
      transcript: [
        ...state.transcript.filter((e) => e.type !== 'trust'),
        {
          key: nextKey('trust'),
          type: 'trust',
          folderName: m.folderName || 'folder',
          files: m.files || [],
          moreCount: Number(m.moreCount) || 0,
        },
      ],
      pinRequest: state.pinRequest + 1,
    });
  },
  contextUsage: (m) => set({ context: m.row }),
  tokenUsage: (m) => {
    const c = m.cumulative || {};
    const num = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(Math.round(n || 0)));
    const cost = c.cost ? ` · $${Number(c.cost.usd).toFixed(2)}${c.cost.partial ? ' (partial)' : ''}` : '';
    set({ tokens: `This chat: ${num(c.promptTokens)} in, ${num(c.outputTokens)} out${c.cacheReadTokens ? `, ${num(c.cacheReadTokens)} cached` : ''}${cost}` });
  },
  todos: (m) => set({ todos: m.items || [] }),
  models: (m) => {
    const models = m.models || [];
    const active = models.find((x: any) => x.isActive) || models.find((x: any) => x.isDefault) || models[0];
    state.models = models;
    if (active && (active.isActive || !models.some((x: any) => x.modelId === state.model))) state.model = active.modelId;
    const efforts = effortOptions();
    const preferred = [state.effort, m.effort, activeModel()?.defaultReasoningEffort].find((e) => efforts.includes(e));
    set({ modelsLoaded: true, effort: preferred || '' });
  },
  sessionSetting: (m) => set({
    model: m.params.modelId || state.model,
    effort: m.params.reasoningEffort || state.effort,
  }),
  skills: (m) => set({ skills: m.skills || [] }),
  tasks: (m) => set({ tasks: m.tasks || [] }),
  history: (m) => set({ sessions: m.sessions || [] }),
  mcpServers: (m) => set({
    mcpServers: m.servers || [],
    mcpSupported: m.supported !== false,
  }),
  sideAnswer: (m) => set({
    sideAnswer: { id: String(m.id || nextKey('side')), question: String(m.question || ''), text: String(m.text || '') },
  }),
  showPanel: (m) => {
    const panel = m.panel === 'chat' ? '' : m.panel;
    showView(panel as View);
    if (panel === 'mcp') send('refreshMcp');
  },
  focusModel: () => set({ view: '', menu: 'model' }),
  focusMode: () => set({ view: '', menu: 'mode' }),
  focusRewind: () => {
    showView('');
    requestAnimationFrame(() => {
      const last = [...document.querySelectorAll<HTMLElement>('[data-rewind]')].pop();
      if (last) last.focus(); else addNotice('There is no earlier message to rewind to.', false);
    });
  },
  focusComposer: () => showView(''),
  fileSuggestions: (m) => {
    if (m.seq !== suggestSeq) return;
    showSuggest(m.files.map((f: string) => ({ label: `@${f}` })), fileStart);
  },
  images: (m) => set({ images: m.images || [] }),
  insertText: (m) => { showView(''); insert(m.text); },
  prefill: (m) => { set({ draft: '' }); showView(''); insert(m.text); },
  notice: (m) => addNotice(m.text, Boolean(m.isError)),
  setupCard: (m) => {
    if (m.cliFound != null) set({ connectionCliFound: String(m.cliFound) });
    if (m.cliRequired != null) set({ connectionCliRequired: String(m.cliRequired) });
    const existing = state.transcript.find((e) => e.type === 'setup');
    if (existing && existing.type === 'setup') existing.reason = m.reason || existing.reason;
    else append({ key: nextKey('setup'), type: 'setup', reason: m.reason });
  },
  identity: (m) => set({
    identity: {
      extensionVersion: String(m.extensionVersion || ''),
      cliVersion: String(m.cliVersion || ''),
      author: String(m.author || ''),
      github: String(m.github || ''),
      linkedin: String(m.linkedin || ''),
      email: String(m.email || ''),
      license: String(m.license || ''),
      repository: String(m.repository || ''),
      issues: String(m.issues || ''),
      openSourceStatement: String(m.openSourceStatement || ''),
      displayName: String(m.displayName || ''),
    },
  }),
};

export function setEffort(effort: string) {
  set({ effort });
  send('setEffort', { effort });
}

export function setModel(modelId: string) {
  state.model = modelId;
  const effort = effortOptions().includes(state.effort) ? state.effort : activeModel()?.defaultReasoningEffort || '';
  set({ effort, menu: '' });
  send('setModel', { modelId });
}

export const effortName = (e: string) => EFFORTS[e] || e || '';

export function connect() {
  restoreDraftsFromApi();
  window.addEventListener('message', (event) => {
    const message = parseExtensionMessage(event.data, (text: string) => console.warn(text));
    if (!message || !ON[message.type]) return;
    ON[message.type](message);
  });
  send('ready');
}
