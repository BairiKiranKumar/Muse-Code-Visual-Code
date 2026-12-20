/* Full-panel views: history, usage, subagents, background tasks and skills. */
import { Fragment, useEffect, useRef, useState } from 'react';
import { RiArrowLeftLine, RiEditLine } from '@remixicon/react';
import { Button } from '@/components/base/buttons/button';
import { Chip } from '@/components/base/badges/chip';
import { Divider } from '@/components/base/divider/divider';
import { InputBase } from '@/components/base/input/input';
import { Meter } from '@/components/base/meter/meter';
import { SearchField } from '@/components/base/search-field/search-field';
import { SegmentedControl, SegmentedControlItem } from '@/components/base/segmented-control/segmented-control';
import { cx } from '@/utils/cx';
import { ago, dayGroup, plural, resetNote } from './format';
import { insert, send, set, showView, useApp, type View } from './host';
import { UsageSkeleton } from './panel-states';
import { SubagentCard } from './transcript';
import { CARD, IconButton, StatusIcon } from './ui';
import { useDelayed } from './use-delayed';

const TITLES: Record<Exclude<View, ''>, string> = {
  history: 'Chat history', usage: 'Usage', subagents: 'Subagents', tasks: 'Background tasks', skills: 'Skills', mcp: 'MCP servers', about: 'About',
};
const Empty = ({ children }: { children: React.ReactNode }) => <p className="p-4 text-center text-body-regular text-text-secondary">{children}</p>;

function History() {
  const { sessions, sessionQuery, showArchivedChats } = useApp();
  const q = sessionQuery.trim().toLowerCase();
  const list = sessions.filter((s) => !q || s.title.toLowerCase().includes(q));
  let group = '';
  return (
    <>
      <SearchField aria-label="Search chats" placeholder="Search chats" size="small" value={sessionQuery} onChange={(value) => set({ sessionQuery: value })} />
      <label className="flex cursor-pointer items-center gap-2 px-1 text-body-2-regular text-text-secondary">
        <input type="checkbox" checked={showArchivedChats} onChange={(e) => { set({ showArchivedChats: e.target.checked }); send('setShowArchived', { show: e.target.checked }); }} />
        Show archived
      </label>
      {list.length ? (
        <div className="flex flex-col gap-0.5">
          {list.map((s) => {
            const next = dayGroup(s.updatedAt);
            const head = next === group ? null : next;
            group = next;
            return (
              <div key={s.sessionId} className="flex flex-col">
                {head ? <h3 className="px-2 pt-3 pb-1 text-caption-1-semibold text-text-secondary">{head}</h3> : null}
                <div className={cx('group/session flex min-w-0 items-center gap-1 rounded-2lg pe-1', s.current ? 'bg-background-primary-default shadow-card' : 'hover:bg-background-secondary-hover')}>
                  <button type="button" aria-current={s.current || undefined} onClick={() => { showView(''); send('resume', { sessionId: s.sessionId }); }}
                    className="flex min-w-0 flex-1 cursor-pointer items-baseline gap-2 rounded-2lg px-2 py-1.5 text-start outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring">
                    <span className="min-w-0 flex-1 truncate text-body-regular text-text-primary">{s.title}</span>
                    <span className="shrink-0 text-caption-1-regular text-text-tertiary" title={plural(s.turnCount || 0, 'turn')}>{ago(s.updatedAt)}</span>
                  </button>
                  <IconButton size="xs" icon={RiEditLine} label={`Rename ${s.title}`} tip="Rename"
                    className="opacity-0 group-hover/session:opacity-100 focus-visible:opacity-100" onClick={() => send('rename', { sessionId: s.sessionId })} />
                  <Button size="xs" variant="secondary" className="opacity-0 group-hover/session:opacity-100 focus-visible:opacity-100"
                    onClick={() => send('archiveSession', { sessionId: s.sessionId, archived: !s.archived })}>
                    {s.archived ? 'Unarchive' : 'Archive'}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      ) : <Empty>{sessions.length ? 'No chats match your search.' : 'No chats in this folder yet.'}</Empty>}
      <Button size="small" variant="secondary" className="w-fit" onClick={() => { showView(''); send('fork'); }}>Fork current chat</Button>
    </>
  );
}

const tone = (percent: number) => (percent >= 90 ? 'error' as const : percent >= 75 ? 'warning' as const : 'accent' as const);

/** One limit as BoardUI dashes: lit pills up to the level, with how much is left beside the label. */
function LimitMeter({ label, percent, valueLabel, description }: { label: string; percent: number; valueLabel: string; description?: string }) {
  const used = Math.max(0, Math.min(100, Number(percent) || 0));
  return <Meter label={label} value={used} valueLabel={valueLabel} tone={tone(percent)} description={description || undefined} variant="dashes" size="lg" />;
}

function Usage() {
  const { usage, tier, context, tokens, usageView } = useApp();
  const view = usageView || { situation: usage.length ? 'figures' : 'loading' };
  const showSkel = useDelayed(view.situation === 'loading', 150);
  if (view.situation === 'loading') {
    return showSkel ? <UsageSkeleton /> : <p className="text-body-regular text-text-secondary">Loading usage…</p>;
  }
  if (view.situation === 'failed') {
    return (
      <>
        <p className="text-body-regular text-text-secondary">{view.failedMessage || 'Could not load usage.'}</p>
        <Button size="small" variant="secondary" onClick={() => send('connectionAction', { action: 'refreshUsage' })}>Try again</Button>
      </>
    );
  }
  if (view.situation === 'noSubscription') {
    return (
      <>
        <p className="text-body-regular text-text-secondary">{view.noPlanMessage || 'This account has no Muse Code plan.'}</p>
        <Button size="small" variant="secondary" onClick={() => send('openExternal', { url: 'https://muse.meta.com' })}>Learn about Muse Code</Button>
      </>
    );
  }
  if (view.situation === 'subscriberNoFigures') {
    return (
      <>
        {view.tierName ? <p className="flex items-center justify-between gap-2 text-body-regular"><span>Plan</span><Chip variant="caption" color="blue">{view.tierName}</Chip></p> : null}
        <p className="text-body-regular text-text-secondary">{view.subscriberMessage}</p>
      </>
    );
  }
  const asOf = view.asOf ? <p className="text-caption-1-regular text-text-tertiary">As of {view.asOf}</p> : null;
  return (
    <>
      {(tier || view.tierName) ? <p className="flex items-center justify-between gap-2 text-body-regular"><span>Plan</span><Chip variant="caption" color="blue">{tier || view.tierName}</Chip></p> : null}
      {asOf}
      {usage.length || context ? (
        <div className={cx(CARD, 'gap-4')}>
          {usage.map((r, i) => {
            const used = Math.round(Number(r.usedPercent) || 0);
            return (
              <Fragment key={r.id}>
                {i ? <Divider className="bg-border-button-default" /> : null}
                <LimitMeter label={r.id === 'weekly' ? 'Weekly limit' : `${Math.round((r.windowMins || 300) / 60)}-hour limit`}
                  percent={Number(r.usedPercent) || 0} valueLabel={`${used}% used · ${Math.max(0, 100 - used)}% left`} description={resetNote(r)} />
              </Fragment>
            );
          })}
          {context ? (
            <Fragment>
              {usage.length ? <Divider className="bg-border-button-default" /> : null}
              {context.percent == null
                ? <p className="flex justify-between gap-2 text-body-regular"><span>Context window</span><span className="text-text-secondary">{context.label}</span></p>
                : <LimitMeter label="Context window" percent={context.percent} valueLabel={context.label} description={tokens} />}
            </Fragment>
          ) : null}
        </div>
      ) : <Empty>Usage appears once Muse reports it.</Empty>}
      {tokens && context?.percent == null ? <p className="text-caption-1-regular text-text-secondary">{tokens}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button size="small" variant="secondary" onClick={() => { showView(''); send('compact'); }}>Compact context</Button>
        <Button size="small" variant="secondary" onClick={() => send('openExternal', { url: 'https://muse.meta.com' })}>Manage usage</Button>
      </div>
    </>
  );
}

function Subagents() {
  const { subagents, role } = useApp();
  const [task, setTask] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!task.trim()) { input.current?.focus(); return; }
    showView('');
    send('spawnSubagent', { role, task: task.trim() });
  };
  const list = Object.values(subagents);
  return (
    <>
      <form className={CARD} onSubmit={submit}>
        <SegmentedControl aria-label="Subagent role" className="w-full flex-wrap" selectedKeys={[role]}
          onSelectionChange={(keys) => { const next = [...keys][0]; if (next) set({ role: String(next) }); }}>
          {['explore', 'implement', 'review', 'test'].map((r) => <SegmentedControlItem key={r} id={r} className="grow capitalize">{r}</SegmentedControlItem>)}
        </SegmentedControl>
        <InputBase ref={input} size="small" type="text" aria-label="Task for the subagent" placeholder={`Task for the ${role} subagent`} value={task} onChange={(e) => setTask(e.target.value)} />
        <Button type="submit" size="small" className="w-fit">Start subagent</Button>
      </form>
      {list.length ? list.map((sub) => <SubagentCard key={sub.data.subagentId} sub={sub} />) : <Empty>No subagents in this chat.</Empty>}
    </>
  );
}

function Tasks() {
  const { tasks } = useApp();
  return (
    <>
      <Button size="small" variant="secondary" className="w-fit" onClick={() => send('refreshTasks')}>Refresh</Button>
      {tasks.length ? tasks.map((t) => (
        <div key={t.taskId} className={cx(CARD, 'flex-row items-center')}>
          <StatusIcon status={t.status} />
          <span className="min-w-0 flex-1 truncate font-mono text-caption-1-medium">{t.command || t.tool || t.kind}</span>
          <Button size="xs" variant="secondary" onClick={() => send('taskStop', { taskId: t.taskId })}>Stop</Button>
        </div>
      )) : <Empty>No background tasks.</Empty>}
    </>
  );
}

function Skills() {
  const { skills } = useApp();
  if (!skills.length) return <Empty>Muse reported no skills.</Empty>;
  return (
    <div className="flex flex-col gap-2">
      {skills.map((s) => (
        <button key={s.selector} type="button" onClick={() => { showView(''); insert(`/${s.selector} `); }}
          className={cx(CARD, 'cursor-pointer gap-0.5 text-start outline-none hover:bg-background-primary-hover focus-visible:ring-2 focus-visible:ring-border-focus-ring')}>
          <span className="font-mono text-caption-1-medium break-all text-text-primary">/{s.selector}</span>
          <span className="text-body-2-regular break-words text-text-secondary">{s.description || s.displayName || ''}</span>
        </button>
      ))}
    </div>
  );
}

function About() {
  const { identity } = useApp();
  if (!identity) return <Empty>Loading extension information…</Empty>;
  const link = (label: string, url: string) => (
    <Button key={url} size="small" variant="secondary" className="w-fit" onClick={() => send('openExternal', { url })}>{label}</Button>
  );
  return (
    <>
      <p className="text-body-regular text-text-secondary">{identity.openSourceStatement}</p>
      <dl className="flex flex-col gap-2 text-body-regular">
        <div className="flex justify-between gap-2"><dt>Extension</dt><dd className="text-text-secondary">v{identity.extensionVersion}</dd></div>
        <div className="flex justify-between gap-2"><dt>Muse CLI</dt><dd className="text-text-secondary">{identity.cliVersion}</dd></div>
        <div className="flex justify-between gap-2"><dt>Author</dt><dd className="text-text-secondary">{identity.author}</dd></div>
        <div className="flex justify-between gap-2"><dt>Licence</dt><dd className="text-text-secondary">{identity.license}</dd></div>
      </dl>
      <div className="flex flex-wrap gap-2">
        {link('GitHub', identity.github)}
        {link('LinkedIn', identity.linkedin)}
        {link('Report an issue', identity.issues)}
      </div>
      <Button size="small" className="w-fit" onClick={() => send('sendFeedback')}>Send feedback</Button>
      <p className="text-caption-1-regular text-text-tertiary">Third-party notices ship with the extension package (media/THIRD-PARTY-NOTICES.txt).</p>
      <p className="text-caption-1-regular text-text-tertiary">{identity.displayName}</p>
    </>
  );
}

function McpServers() {
  const { mcpServers, mcpSupported } = useApp();
  if (!mcpSupported) return <Empty>MCP server listing is not available on this Muse host.</Empty>;
  return (
    <>
      {mcpServers.length ? (
        <ul className="flex flex-col gap-1">
          {mcpServers.map((s) => (
            <li key={s.name} className={cx(CARD, 'flex-row flex-wrap items-center justify-between gap-2')}>
              <span className="min-w-0">
                <p className="text-body-medium text-text-primary">{s.name}</p>
                <p className="text-caption-1-regular text-text-secondary">{s.transport}{s.oauthState ? ` · ${s.oauthState}` : ''}</p>
              </span>
              {s.needsLogin ? <Button size="xs" onClick={() => send('mcpLogin', { server: s.name })}>Sign in</Button> : null}
            </li>
          ))}
        </ul>
      ) : <Empty>No MCP servers configured.</Empty>}
    </>
  );
}

const BODIES = { history: History, usage: Usage, subagents: Subagents, tasks: Tasks, skills: Skills, mcp: McpServers, about: About };

export function FullView({ view }: { view: Exclude<View, ''> }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => { ref.current?.focus(); }, [view]);
  const Body = BODIES[view];
  return (
    <main ref={ref} tabIndex={-1} aria-label={TITLES[view]} className="min-h-0 flex-1 overflow-y-auto p-2 outline-none">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-2">
        <div className="flex items-center gap-1">
          <IconButton icon={RiArrowLeftLine} label="Back to chat" tip="Back to chat (Esc)" placement="bottom" onClick={() => showView('')} />
          <h2 className="text-headline-medium text-text-primary">{TITLES[view]}</h2>
        </div>
        <Body />
      </div>
    </main>
  );
}
