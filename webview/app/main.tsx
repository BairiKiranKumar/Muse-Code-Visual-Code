/* Muse Code panel, built on BoardUI. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  RiAddLine, RiArrowDownLine, RiArrowDownSLine, RiBarChartBoxLine, RiCheckboxCircleFill, RiCheckboxBlankCircleLine, RiErrorWarningFill,
  RiHistoryLine, RiInformationLine, RiMoreFill, RiPlugLine, RiRobot2Line, RiSettings3Line, RiShieldCheckLine, RiSparklingLine, RiStackLine, RiTerminalBoxLine, RiWindowLine, RiLogoutBoxLine, RiDownloadLine, RiQuestionLine, RiGitMergeLine, RiCloseLine,
} from '@remixicon/react';
import { AgentThinking } from '@/components/application/agent-thinking/agent-thinking';
import { Button } from '@/components/base/buttons/button';
import { DropdownDivider, DropdownItem } from '@/components/base/dropdown/dropdown';
import { Kbd } from '@/components/base/kbd/kbd';
import { Notification } from '@/components/base/notification/notification';
import { Spinner } from '@/components/base/spinner/spinner';
import { cx } from '@/utils/cx';
import { Composer } from './composer';
import { statusWord } from './format';
import { closeSuggest, connect, cycleMode, composer, send, set, showView, state, useApp } from './host';
import { Menu } from './menu';
import { Prompts } from './prompts';
import { TranscriptEntry } from './transcript';
import { CARD, IconButton, QUIET, SHRINK, type Icon } from './ui';
import { PanelErrorBoundary } from './error-boundary';
import { FullView } from './views';
import { AutoConfirmDialog, ConnectionGate, ModeDecisionCard, RestrictedBar } from './panel-states';
import { ToastStack } from './toast';

const isTab = Boolean(document.body.dataset.tab);

function MenuRow({ icon: RowIcon, label, onSelect }: { icon: Icon; label: string; onSelect: () => void }) {
  return (
    <DropdownItem onSelect={onSelect}>
      <RowIcon className="size-4 shrink-0 text-foreground-icon-secondary" aria-hidden />
      <span className="text-body-medium">{label}</span>
    </DropdownItem>
  );
}

function Header() {
  const { title, view, mcpSupported, sideChatCapable } = useApp();
  const host = (type: string) => () => { set({ menu: '' }); send(type); };
  const history = () => showView(view === 'history' ? '' : 'history');
  return (
    <header className="relative z-30 flex shrink-0 items-center gap-1 border-b border-separator-border px-2 py-1.5">
      <h1 className="sr-only">Muse Code chat</h1>
      <Button size="small" variant="secondary" trailingIcon={RiArrowDownSLine} title="Chat history" className={cx(QUIET, SHRINK, 'text-text-primary')} onClick={history}>
        <span className="block truncate">{title}</span>
      </Button>
      <nav aria-label="Chat actions" className="ms-auto flex shrink-0 gap-0.5">
        <IconButton icon={RiHistoryLine} label="Chat history" placement="bottom" className="max-[260px]:hidden" onClick={history} />
        <IconButton icon={RiAddLine} label="New chat" placement="bottom" onClick={() => { showView(''); send('newSession'); }} />
        <Menu name="more" label="More actions" iconOnly placement="bottom end" popoverClassName="w-60" trigger={<RiMoreFill className="size-[18px]" aria-hidden />}>
          {isTab ? null : <MenuRow icon={RiWindowLine} label="Open new chat in editor tab" onSelect={host('openInTab')} />}
          <MenuRow icon={RiBarChartBoxLine} label="Usage" onSelect={() => showView('usage')} />
          <MenuRow icon={RiRobot2Line} label="Subagents" onSelect={() => showView('subagents')} />
          <MenuRow icon={RiStackLine} label="Background tasks" onSelect={() => showView('tasks')} />
          <MenuRow icon={RiSparklingLine} label="Skills" onSelect={() => showView('skills')} />
          {mcpSupported ? <MenuRow icon={RiPlugLine} label="MCP servers" onSelect={() => showView('mcp')} /> : null}
          <DropdownDivider />
          <MenuRow icon={RiDownloadLine} label="Export chat as Markdown" onSelect={host('exportChat')} />
          <MenuRow icon={RiGitMergeLine} label="Review all changes" onSelect={host('reviewAllChanges')} />
          {sideChatCapable ? <MenuRow icon={RiQuestionLine} label="Ask a side question" onSelect={() => { const t = window.prompt('Side question (not added to chat):'); if (t) { send('askSideQuestion', { text: t }); } }} /> : null}
          <DropdownDivider />
          <MenuRow icon={RiTerminalBoxLine} label="Open Muse in terminal" onSelect={host('openTerminal')} />
          <MenuRow icon={RiLogoutBoxLine} label="Sign out" onSelect={host('logout')} />
          <MenuRow icon={RiShieldCheckLine} label="Check setup" onSelect={host('checkSetup')} />
          <MenuRow icon={RiSettings3Line} label="Settings" onSelect={host('openSettings')} />
          <DropdownDivider />
          <MenuRow icon={RiInformationLine} label="About" onSelect={() => showView('about')} />
        </Menu>
      </nav>
    </header>
  );
}

function Banners() {
  const { banners } = useApp();
  const list = banners.filter((b) => b.id !== 'restricted');
  if (!list.length) return null;
  return (
    <div className="flex max-h-[30vh] shrink-0 flex-col gap-2 overflow-y-auto px-2 pt-2">
      {list.map((b) => (
        <Notification key={`${b.id}:${b.text}`} className="shrink-0" title={b.text} icon={RiErrorWarningFill}
          dismissible={Boolean(b.dismissible)} closeLabel="Dismiss"
          onDismiss={() => { set({ banners: banners.filter((x) => x.id !== b.id) }); send('bannerAction', { id: b.id, action: 'dismiss' }); }}
          actions={b.actions.map((a: any) => ({ label: a.label, variant: 'secondary' as const, onClick: () => send('bannerAction', { id: b.id, action: a.id }) }))} />
      ))}
    </div>
  );
}

function SideAnswerCard() {
  const { sideAnswer } = useApp();
  if (!sideAnswer) return null;
  return (
    <div className={cx(CARD, 'mx-2 shrink-0 gap-2')}>
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-body-medium text-text-primary">Side answer</h2>
        <IconButton icon={RiCloseLine} label="Dismiss" size="xs" onClick={() => set({ sideAnswer: null })} />
      </div>
      <p className="text-caption-1-regular text-text-secondary">{sideAnswer.question}</p>
      <p className="text-body-regular whitespace-pre-wrap text-text-primary">{sideAnswer.text}</p>
    </div>
  );
}

function ConnectionBar() {
  const { connectionState, connectionMessage } = useApp();
  if (connectionState !== 'reconnecting' && connectionState !== 'starting') return null;
  const text = connectionState === 'reconnecting'
    ? 'Muse stopped. Reconnecting…'
  : connectionMessage?.includes('longer')
    ? 'Still connecting. The first start can take a little longer.'
    : 'Connecting to Muse…';
  return <p className="shrink-0 border-b border-separator-border px-3 py-1.5 text-caption-1-regular text-text-secondary">{text}</p>;
}

function EmptyState({ connecting }: { connecting: boolean }) {
  return (
    <section className="flex flex-1 flex-col items-center justify-center gap-3 py-6 text-center">
      <h2 className="text-title-3-medium text-text-primary">{connecting ? 'Connecting to Muse…' : 'What should Muse work on?'}</h2>
      <p className="max-w-[34ch] text-body-regular leading-7 text-text-secondary [@media(max-height:440px)]:hidden">
        Type <Kbd>@</Kbd> for files, <Kbd>/</Kbd> for commands, <Kbd>!</Kbd> for shell, <Kbd>/btw</Kbd> for a side question, and <Kbd>Shift</Kbd> <Kbd>Tab</Kbd> for mode.
      </p>
    </section>
  );
}

/** Follows new output while you are at the bottom, and stays put once you scroll up. */
function Messages() {
  const { transcript, subagents, running, connecting, pinRequest } = useApp();
  const scroller = useRef<HTMLElement>(null);
  const pinned = useRef(true);
  const [away, setAway] = useState(false);
  const lastTop = useRef(0);
  const stick = () => {
    const el = scroller.current;
    if (!el || !pinned.current) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && el.contains(sel.anchorNode)) return;
    el.scrollTop = el.scrollHeight;
  };

  useLayoutEffect(() => { pinned.current = true; setAway(false); stick(); }, [pinRequest]);
  useLayoutEffect(stick, [transcript, subagents, running]);
  useEffect(() => {
    const observer = new ResizeObserver(stick);
    observer.observe(scroller.current!);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const syncTab = () => { el.tabIndex = el.scrollHeight > el.clientHeight + 1 ? 0 : -1; };
    syncTab();
    const ro = new ResizeObserver(syncTab);
    ro.observe(el);
    return () => ro.disconnect();
  }, [transcript]);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <main ref={scroller} className="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-contain px-3 py-3"
        onScroll={() => {
          const el = scroller.current!;
          // Only scrolling up unpins: a layout change above the fold is not you leaving.
          if (el.scrollHeight - el.scrollTop - el.clientHeight < 48) pinned.current = true;
          else if (el.scrollTop < lastTop.current) pinned.current = false;
          lastTop.current = el.scrollTop;
          setAway(!pinned.current);
        }}>
        <div className="mx-auto flex min-h-full w-full max-w-2xl flex-col gap-3">
          {transcript.length ? null : <EmptyState connecting={connecting} />}
          <div role="log" aria-label="Conversation" aria-live="off" className="flex flex-col gap-3">
            {transcript.map((entry) => (
              <PanelErrorBoundary key={entry.key} label="a message" compact>
                <TranscriptEntry entry={entry}
                  sub={entry.type === 'item' && entry.item.kind === 'subagent' ? subagents[entry.item.subagentId || entry.item.itemId] : undefined} />
              </PanelErrorBoundary>
            ))}
          </div>
          {running ? (
            <div className="flex items-center justify-between gap-2">
              <AgentThinking variant="wave" label="Working" />
              <span className="text-caption-1-regular text-text-tertiary max-[360px]:hidden">Esc to stop</span>
            </div>
          ) : null}
        </div>
      </main>
      {away ? (
        <Button size="xs" variant="secondary" leadingIcon={RiArrowDownLine} className="absolute bottom-1 left-1/2 -translate-x-1/2 rounded-full"
          onClick={() => { pinned.current = true; setAway(false); stick(); composer.current?.focus(); }}>Latest</Button>
      ) : null}
    </div>
  );
}

function Todos() {
  const { todos } = useApp();
  const [open, setOpen] = useState(true);
  // Once everything is done the card leaves; the host adds a summary under the reply.
  if (!todos.length || todos.every((t) => t.status === 'completed')) return null;
  const done = todos.filter((t) => t.status === 'completed').length;
  return (
    <div role="region" aria-label="Task list" className={cx(CARD, 'max-h-[22vh] shrink-0 gap-1.5 overflow-y-auto')}>
      <h2>
        <button type="button" aria-expanded={open} aria-controls="task-list-items" onClick={() => setOpen(!open)}
          className="flex w-full cursor-pointer items-center gap-1 rounded-md text-start outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring">
          <RiArrowDownSLine className={cx('size-4 shrink-0 text-text-secondary transition-transform', !open && '-rotate-90')} aria-hidden />
          <span className="text-caption-1-semibold text-text-secondary">Tasks {done}/{todos.length}</span>
          <span className="sr-only">{open ? '(collapse)' : '(expand)'}</span>
        </button>
      </h2>
      {open ? <ul id="task-list-items" className="flex flex-col gap-1">
        {todos.map((t, i) => (
          <li key={i} className={cx('flex min-w-0 items-start gap-2 text-body-2-regular break-words',
            t.status === 'completed' ? 'text-text-tertiary line-through' : t.status === 'inProgress' ? 'text-body-2-medium text-text-primary' : 'text-text-secondary')}>
            <span className="mt-0.5 inline-flex size-4 shrink-0 items-center justify-center" aria-hidden>
              {t.status === 'completed' ? <RiCheckboxCircleFill className="size-4 text-accent-500" />
                : t.status === 'inProgress' ? <Spinner size="xs" className="text-accent-500" />
                  : <RiCheckboxBlankCircleLine className="size-4 text-foreground-icon-tertiary" />}
            </span>
            <span className="sr-only">{statusWord(t.status)}: </span>
            <span className="min-w-0">{t.status === 'inProgress' && t.activeForm ? t.activeForm : t.text}</span>
          </li>
        ))}
      </ul> : null}
    </div>
  );
}

function onKeyDown(event: KeyboardEvent) {
  const target = event.target as HTMLElement;
  if (event.key === 'Escape') {
    if (event.defaultPrevented) return;
    event.preventDefault();
    if (state.menu) set({ menu: '' });
    else if (state.suggest) closeSuggest();
    else if (state.view) showView('');
    else if (state.running) send('stop');
    return;
  }
  if (event.key === 'Tab' && event.shiftKey && target === composer.current) { event.preventDefault(); cycleMode(); return; }
  if (event.key === 'Enter' && event.ctrlKey && !event.shiftKey && !event.altKey) {
    const scope = document.querySelector<HTMLElement>('#prompts [data-prompt]');
    if (scope?.querySelector('[data-choice]:not(:disabled)')) {
      scope.querySelector<HTMLElement>('[data-choice]:not(:disabled)')?.focus({ preventScroll: true });
      event.preventDefault();
    }
    return;
  }
  const promptScope = target.closest('[data-prompt]');
  if (promptScope && /^[1-9]$/.test(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey && !target.matches('input, textarea')) {
    promptScope.querySelectorAll<HTMLElement>('[data-choice]')[Number(event.key) - 1]?.click();
    event.preventDefault();
    return;
  }
  const group = target.closest('[data-arrows]');
  const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
  if (group && step) {
    const options = [...group.querySelectorAll<HTMLElement>('button:not(:disabled)')];
    const next = options[(options.indexOf(target) + step + options.length) % options.length];
    if (next) { event.preventDefault(); next.focus(); }
  }
}

const BLOCKED = new Set(['cliMissing', 'cliTooOld', 'signedOut', 'failed']);

function App() {
  const { view, prompts, announcement, connectionState } = useApp();
  const blocked = BLOCKED.has(connectionState);
  useEffect(() => {
    document.addEventListener('keydown', onKeyDown);
    connect();
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);
  return (
    <>
      <Header />
      <RestrictedBar />
      <ConnectionBar />
      <Banners />
      {view ? <FullView view={view} /> : null}
      {/* The chat stays mounted behind a view, so half-written answers survive. */}
      <div className={view ? 'hidden' : 'flex min-h-0 flex-1 flex-col overflow-hidden'}>
        {blocked ? (
          <div className="flex flex-1 items-center justify-center p-4">
            <ConnectionGate />
          </div>
        ) : <Messages />}
        <footer className="sticky bottom-0 z-20 shrink-0 bg-background-secondary-default px-2 pb-2">
          <div className="mx-auto flex w-full max-w-2xl flex-col gap-2">
            <ToastStack />
            {!blocked ? <>
              <SideAnswerCard />
              <Todos />
              <AutoConfirmDialog />
              <ModeDecisionCard />
              <Prompts prompts={prompts} />
            </> : null}
            <Composer dimmed={blocked} />
          </div>
        </footer>
      </div>
      <div className="sr-only" role="status" aria-live="polite">{announcement}</div>
    </>
  );
}

/** BoardUI dark mode follows VS Code body classes, including HC light. */
function followEditorTheme() {
  const apply = () => {
    const { classList } = document.body;
    const hcLight = classList.contains('vscode-high-contrast-light');
    const hcDark = classList.contains('vscode-high-contrast') && !hcLight;
    const dark = classList.contains('vscode-dark') || hcDark;
    document.documentElement.classList.toggle('dark', dark);
    document.documentElement.classList.toggle('hc-light', hcLight);
    document.documentElement.classList.toggle('hc-dark', hcDark);
  };
  new MutationObserver(apply).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  apply();
}

followEditorTheme();
document.getElementById('panel-skeleton')?.setAttribute('hidden', '');
createRoot(document.getElementById('root')!).render(
  <PanelErrorBoundary label="the panel">
    <App />
  </PanelErrorBoundary>,
);
