/* The conversation: your messages, Muse's replies and everything it did on the way. */
import { memo, useState } from 'react';
import { useStore, type Entry } from './host';
import { RiArrowGoBackLine, RiCheckLine, RiFileCopyLine, RiFileEditLine, RiSearchLine, RiTerminalBoxLine, RiFileTextLine, RiToolsLine, RiGlobalLine, RiRobot2Line } from '@remixicon/react';
import { Button } from '@/components/base/buttons/button';
import { LinkButton } from '@/components/base/buttons/link-button';
import { Chip } from '@/components/base/badges/chip';
import { Divider } from '@/components/base/divider/divider';
import { Notification } from '@/components/base/notification/notification';
import { cx } from '@/utils/cx';
import { fileName, fmtNum, isLive, lines, parseArgs, plural, pretty, statusWord, toolName } from './format';
import { dismissTrust, prefillRevert, send, type Subagent } from './host';
import { CARD, Clip, Disclosure, ErrorLine, IconButton, Markdown, StatusIcon, type Icon } from './ui';

const TOOL_ICONS: Record<string, Icon> = {
  Read: RiFileTextLine, Edit: RiFileEditLine, Write: RiFileEditLine, Run: RiTerminalBoxLine,
  Search: RiSearchLine, List: RiSearchLine, Web: RiGlobalLine, Agent: RiRobot2Line,
};

function IoBlock({ input, output }: { input: string; output: string }) {
  const row = (label: string, text: string) => (
    <div className="grid grid-cols-[2.25rem_minmax(0,1fr)] gap-2 p-2">
      <span className="font-mono text-caption-1-medium text-text-tertiary">{label}</span>
      <Clip rows={Math.max(lines(text).length, Math.ceil(text.length / 60))}>
        <div className="font-mono text-caption-1-regular break-words whitespace-pre-wrap text-text-primary">{text}</div>
      </Clip>
    </div>
  );
  return (
    <div className="flex w-full flex-col divide-y divide-separator-border overflow-hidden rounded-xl border border-border-button-default bg-background-primary-default">
      {input ? row('IN', input) : null}
      {output ? row('OUT', output) : null}
    </div>
  );
}

const DiffLine = ({ kind, text }: { kind: 'add' | 'del'; text: string }) => (
  <div className={cx('grid grid-cols-[1.25rem_minmax(0,1fr)]', kind === 'add' ? 'bg-status-lime-background text-status-lime-text' : 'bg-status-rose-background text-status-rose-text')}>
    <span aria-hidden className="text-center select-none">{kind === 'add' ? '+' : '−'}</span>
    <span className="pe-2 break-words whitespace-pre-wrap">
      <span className="sr-only">{kind === 'add' ? 'Added: ' : 'Removed: '}</span>{text || ' '}
    </span>
  </div>
);

/** The change itself, taken from what Muse asked the edit tool to do. */
function diffOf(args: any) {
  if (!args) return null;
  const removed = typeof args.find === 'string' ? lines(args.find) : [];
  const source = typeof args.replace === 'string' ? args.replace : args.content;
  if (typeof source !== 'string') return null;
  return { added: lines(source), removed };
}

function ToolCall({ item, streamed }: { item: any; streamed: string }) {
  const name = toolName(item.tool);
  const args = parseArgs(item.args);
  const output: string = item.visibleOutput || streamed || '';
  const isRun = name === 'Run';
  const diff = name === 'Edit' || name === 'Write' ? diffOf(args) : null;
  const failed = item.failureReason;
  const command = args && (args.command || args.cmd);
  const target: string = isRun ? (args && args.description) || '' : item.filePath || item.toolSummary || '';
  const input: string = command || (item.args ? pretty(item.args) : '');
  const ToolIcon = TOOL_ICONS[name] || RiToolsLine;

  const links = [
    item.hasDiff ? <LinkButton key="diff" size="xs" onClick={() => send('editDiff', { callId: item.callId })}>View diff</LinkButton> : null,
    !item.hasDiff && item.patchRefId ? <LinkButton key="patch" size="xs" onClick={() => send('viewPatch', { itemId: item.itemId, refId: item.patchRefId })}>View patch</LinkButton> : null,
    item.outputRefId ? <LinkButton key="output" size="xs" onClick={() => send('viewOutput', { itemId: item.itemId, refId: item.outputRefId })}>Full output</LinkButton> : null,
  ].filter(Boolean);

  const added = item.patchSummary ? item.patchSummary.added : diff?.added.length;
  const removed = item.patchSummary ? item.patchSummary.removed : diff?.removed.length;

  const summary = (
    <span className="flex min-w-0 items-center gap-1.5">
      <StatusIcon status={item.status} />
      <ToolIcon className="size-4 shrink-0 text-foreground-icon-secondary" aria-hidden />
      <span className="shrink-0 text-body-medium text-text-primary">{name}</span>
      {item.filePath ? (
        <button type="button" title={`Open ${item.filePath}`} onClick={() => send('openFile', { filePath: item.filePath })}
          className="min-w-0 cursor-pointer truncate rounded-sm font-mono text-caption-1-regular text-text-secondary outline-none hover:text-text-primary hover:underline focus-visible:ring-2 focus-visible:ring-border-focus-ring">
          {fileName(item.filePath)}
        </button>
      ) : <span title={target} className="min-w-0 truncate font-mono text-caption-1-regular text-text-secondary">{target}</span>}
      {failed ? <span className="text-caption-1-regular text-text-error-primary">Failed</span> : null}
    </span>
  );

  const body = diff ? (
        <>
          <div className="flex flex-wrap items-center gap-2 text-body-2-regular text-text-secondary">
            <span>{failed ? 'Not applied' : name === 'Write' ? plural(added, 'line') : `Added ${plural(added, 'line')}${removed ? `, removed ${plural(removed, 'line')}` : ''}`}</span>
            {links}
          </div>
          <div className="w-full overflow-hidden rounded-xl border border-border-button-default bg-background-primary-default">
            <Clip rows={diff.added.length + diff.removed.length} tall>
              <div className="py-1 font-mono text-caption-1-regular">
                {diff.removed.slice(0, 200).map((l, i) => <DiffLine key={`d${i}`} kind="del" text={l} />)}
                {diff.added.slice(0, 200).map((l, i) => <DiffLine key={`a${i}`} kind="add" text={l} />)}
              </div>
            </Clip>
          </div>
        </>
      ) : isRun ? (
        <>
          {input || output ? <IoBlock input={input} output={output} /> : null}
          {links.length ? <div className="flex flex-wrap gap-2">{links}</div> : null}
        </>
      ) : (
        // Reads and searches stay on one line; the details open on request.
        <>
          {input || output ? (
            <Disclosure title={<span>{output ? plural(lines(output).length, 'line') : 'Details'}</span>}>
              <IoBlock input={input} output={output} />
            </Disclosure>
          ) : null}
          {links.length ? <div className="flex flex-wrap gap-2">{links}</div> : null}
        </>
      );

  if (failed) {
    return (
      <div className="flex w-full min-w-0 flex-col items-start gap-1.5">
        {summary}
        {body}
        <ErrorLine>{failed}</ErrorLine>
      </div>
    );
  }
  const hasBody = Boolean(diff || isRun || input || output);
  return (
    <div className="flex w-full min-w-0 flex-col items-start gap-1.5">
      {hasBody ? <Disclosure title={summary}>{body}</Disclosure> : summary}
    </div>
  );
}

const SUBAGENT_LIVE = [['message', 'Message'], ['interrupt', 'Interrupt'], ['stop', 'Stop']];
const SUBAGENT_DONE = [['readResult', 'View result'], ['followup', 'Follow up'], ['resume', 'Resume'], ['close', 'Close']];

export function SubagentCard({ sub }: { sub: Subagent }) {
  const { data } = sub;
  const status = data.controlStatus || data.status;
  return (
    <div className={CARD}>
      <div className="flex min-w-0 items-center gap-2">
        <StatusIcon status={status} />
        <span className="text-body-medium text-text-primary">Subagent</span>
        {data.role ? <Chip variant="caption">{data.role}</Chip> : null}
      </div>
      {data.objective ? <p className="text-body-regular break-words text-text-secondary">{data.objective}</p> : null}
      {sub.live && isLive(status) ? <Markdown text={sub.live.slice(-600)} muted /> : null}
      {data.result?.summary ? <Markdown text={data.result.summary} /> : null}
      {data.failureReason ? <ErrorLine>{data.failureReason}</ErrorLine> : null}
      {sub.steps.length ? (
        <Disclosure title={<span>{plural(sub.steps.length, 'step')}</span>}>
          <ul className="flex flex-col gap-1">
            {sub.steps.map((step) => (
              <li key={step.itemId} className="flex min-w-0 items-center gap-1.5 text-body-2-regular text-text-secondary">
                <StatusIcon status={step.status} />
                <span className="min-w-0 break-words">{step.kind === 'toolCall'
                  ? `${toolName(step.tool)} ${step.filePath || step.toolSummary || ''}`
                  : step.kind === 'reasoning' ? 'Thinking' : String(step.text || step.fallbackText || step.kind || '').slice(0, 160)}</span>
              </li>
            ))}
          </ul>
        </Disclosure>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {(isLive(status) ? SUBAGENT_LIVE : SUBAGENT_DONE).map(([action, label]) => (
          <Button key={action} size="xs" variant="secondary" onClick={() => send('subagentControl', { action, subagentId: data.subagentId })}>{label}</Button>
        ))}
      </div>
    </div>
  );
}

const sameAgentEntry = (a?: Extract<Entry, { type: 'item' }>, b?: Extract<Entry, { type: 'item' }>) => (
  a === b || Boolean(a && b && a.raw === b.raw && a.output === b.output && a.item === b.item)
);

function AgentMessageBody({ itemId }: { itemId: string }) {
  const [copied, setCopied] = useState(false);
  const entry = useStore(
    (s) => s.transcript.find((e) => e.key === itemId && e.type === 'item') as Extract<Entry, { type: 'item' }> | undefined,
    sameAgentEntry,
  );
  if (!entry) return null;
  const text = entry.raw || entry.item.text || '';
  return text ? (
    <div className="group/agent flex w-full flex-col gap-1">
      <h2 className="sr-only">Muse</h2>
      <Markdown text={text} blockKey={itemId} />
      <div className="flex items-center gap-1 opacity-0 transition-opacity group-hover/agent:opacity-100 focus-within:opacity-100">
        <IconButton size="xs" icon={copied ? RiCheckLine : RiFileCopyLine} label={copied ? 'Copied' : 'Copy reply'}
          onClick={() => {
            send('copyReply', { itemId });
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          }} />
        <IconButton size="xs" icon={RiArrowGoBackLine} label="Revert changes up to here"
          onClick={() => prefillRevert(itemId)} />
      </div>
    </div>
  ) : null;
}

/** Returns null for items with nothing to show. */
function ItemBody({ entry, sub }: { entry: Extract<Entry, { type: 'item' }>; sub?: Subagent }) {
  const { item, raw, output } = entry;
  const force = typeof window !== 'undefined' && (window as Window & { __panelForceError?: string }).__panelForceError;
  if (force && item.itemId === force) throw new Error('Forced error for testing');
  switch (item.kind) {
    // Muse's own background reminders; nothing in them is for the reader.
    case 'reminderChild': return null;
    case 'userMessage':
      return (
        <div className="group/user flex w-full items-start justify-end gap-1">
          <h2 className="sr-only">You</h2>
          <IconButton size="xs" icon={RiArrowGoBackLine} label="Rewind to before this message" data-rewind
            className="mt-2 opacity-0 group-hover/user:opacity-100 focus-visible:opacity-100"
            onClick={() => send('rewind', { itemId: item.itemId })} />
          <div className="w-fit max-w-[85%] min-w-0 rounded-2xl bg-background-primary-default px-3 py-2.5 text-body-regular break-words whitespace-pre-wrap text-text-primary shadow-card">
            {item.displayText || item.text || ''}
          </div>
        </div>
      );
    case 'agentMessage':
      return <AgentMessageBody itemId={item.itemId} />;
    case 'reasoning': {
      const text = (Array.isArray(item.summary) ? item.summary.join('\n') : '') || raw || item.text || '';
      const took = item.durationMs >= 1000 ? ` for ${Math.round(item.durationMs / 1000)}s` : '';
      return text ? (
        <Disclosure title={<span>{isLive(item.status) ? 'Thinking…' : `Thought${took}`}</span>}>
          <Markdown text={text} muted />
        </Disclosure>
      ) : null;
    }
    case 'toolCall': return <ToolCall item={item} streamed={output} />;
    case 'subagent': return sub ? <SubagentCard sub={sub} /> : null;
    case 'compaction':
      return <Divider><span className="text-caption-1-medium text-text-secondary">Context compacted{item.tokensBefore ? ` · ${fmtNum(item.tokensBefore)} → ${fmtNum(item.tokensAfter)} tokens` : ''}</span></Divider>;
    case 'workflow':
      return (
        <div className={CARD}>
          <div className="flex items-center gap-2"><StatusIcon status={item.status} /><span className="text-body-medium">Workflow</span></div>
          <ul className="flex flex-col gap-1">
            {(item.children || []).map((c: any) => (
              <li key={c.childId} className="flex items-center gap-1.5 text-body-2-regular text-text-secondary"><StatusIcon status={c.status} /><span className="min-w-0 break-words">{c.label || c.childId}</span></li>
            ))}
          </ul>
          {item.finalSummary ? <Markdown text={item.finalSummary} /> : null}
        </div>
      );
    case 'userShell':
      return (
        <div className={CARD}>
          <div className="flex min-w-0 items-center gap-2"><StatusIcon status={item.status} /><code className="min-w-0 font-mono text-caption-1-medium break-all">! {item.commandText || ''}</code></div>
          {item.visibleOutput ? <pre tabIndex={0} className="max-h-36 overflow-auto font-mono text-caption-1-regular break-words whitespace-pre-wrap text-text-secondary">{item.visibleOutput}</pre> : null}
        </div>
      );
    case 'hookRun':
      // Hooks that worked are noise; a failed one means an edit may not have been reviewed.
      return /fail|error/i.test(item.status || '') ? <ErrorLine>A Muse hook failed ({item.event || item.label || ''}). {item.reason || ''}</ErrorLine> : null;
    case 'system':
      return (
        <div className={CARD}>
          <p className="text-body-2-regular break-words text-text-secondary">{item.text}</p>
          {(item.actions || []).map((a: any) => (
            <Button key={a.id} size="xs" variant="secondary" onClick={() => send('transcriptAction', { actionId: a.id })}>{a.label}</Button>
          ))}
        </div>
      );
    default: {
      const text = item.fallbackText || item.text || item.message || '';
      return text ? <p className="text-body-2-regular break-words text-text-secondary">{text}</p> : null;
    }
  }
}

export const TranscriptEntry = memo(function TranscriptEntry({ entry, sub }: { entry: Entry; sub?: Subagent }) {
  if (entry.type === 'item') {
    const { item } = entry;
    return (
      <article className="transcript-entry flex min-w-0 flex-col empty:hidden">
        <ItemBody entry={entry} sub={sub} />
        {item.kind === 'toolCall' ? null : <span className="sr-only">{item.status ? statusWord(item.status) : ''}</span>}
      </article>
    );
  }
  if (entry.type === 'transcriptLine') {
    return (
      <div className={CARD}>
        <p className="text-body-2-regular break-words text-text-secondary">{entry.text}</p>
        {entry.actions?.length ? (
          <div className="flex flex-wrap gap-2">
            {entry.actions.map((a) => (
              <Button key={a.id} size="xs" variant="secondary" onClick={() => send('transcriptAction', { actionId: a.id, turnId: (entry as any).turnId })}>{a.label}</Button>
            ))}
          </div>
        ) : null}
      </div>
    );
  }
  if (entry.type === 'turnSummary') {
    return (
      <div className={CARD}>
        <p className="text-body-medium text-text-primary">{entry.text}</p>
        {entry.shellWarning ? <p className="text-caption-1-regular text-text-secondary">A shell command may have changed files that cannot be restored.</p> : null}
        <div className="flex flex-wrap gap-2">
          {entry.reviewAction ? <Button size="xs" variant="secondary" onClick={() => send('transcriptAction', { actionId: 'reviewTurn', turnId: entry.turnId })}>Review changes</Button> : null}
          {entry.rewindAction ? <Button size="xs" variant="secondary" onClick={() => send('transcriptAction', { actionId: 'rewindTurn', turnId: entry.turnId })}>Rewind</Button> : null}
        </div>
      </div>
    );
  }
  if (entry.type === 'notice') {
    return entry.isError
      ? <Notification status="error" title={entry.text} dismissible={false} />
      : <p className="text-body-2-regular break-words text-text-secondary">{entry.text}</p>;
  }
  if (entry.type === 'unreviewed') {
    return (
      <Notification status="error" dismissible={false}
        title={<span className="break-all">This change to <code className="font-mono">{entry.file}</code> was not reviewed: the review hook did not run for it.</span>}
        actions={[
          ...(entry.refId ? [{ label: 'View patch', variant: 'secondary' as const, onClick: () => send('viewPatch', { itemId: entry.itemId, refId: entry.refId }) }] : []),
          { label: 'Open file', variant: 'secondary' as const, onClick: () => send('openFile', { filePath: entry.file }) },
        ]} />
    );
  }
  if (entry.type === 'trust') {
    return (
      <div className={CARD}>
        <h2 className="text-headline-medium text-text-primary">Trust &quot;{entry.folderName}&quot; for Muse?</h2>
        <p className="text-body-regular text-text-secondary">Trusting loads this folder&apos;s skills, rules and hooks. Project hooks run outside the sandbox.</p>
        {entry.files.length ? <ul className="text-caption-1-regular text-text-secondary">{entry.files.map((f) => <li key={f}>{f}</li>)}{entry.moreCount ? <li>…and {entry.moreCount} more</li> : null}</ul> : null}
        <div className="flex flex-wrap gap-2">
          <Button size="small" onClick={() => { dismissTrust(); send('trustDecision', { trusted: true }); }}>Trust folder</Button>
          <Button size="small" variant="secondary" onClick={() => { dismissTrust(); send('trustDecision', { trusted: false }); }}>Not now</Button>
        </div>
      </div>
    );
  }
  if (entry.type === 'setup') {
    const missing = entry.reason === 'not-found';
    const outdated = entry.reason === 'update';
    const title = missing ? 'Muse Code CLI not found' : outdated ? 'Update Muse Code CLI' : 'Sign in to Muse Code';
    const body = missing ? 'Install Meta’s Muse Code CLI, sign in, then check again.'
      : outdated ? 'This extension needs a newer Muse CLI. Update, then check again.'
        : 'Sign in opens in your browser. You can also use Muse in the terminal.';
    return (
      <div className={CARD}>
        <h2 className="text-headline-medium text-text-primary">{title}</h2>
        <p className="text-body-regular text-text-secondary">{body}</p>
        <div className="flex flex-wrap gap-2">
          {missing ? <Button size="small" onClick={() => send('installCli')}>Install CLI</Button> : null}
          {!missing && !outdated ? <Button size="small" onClick={() => send('login')}>Sign in</Button> : null}
          <Button size="small" variant="secondary" onClick={() => send('recheck')}>Check again</Button>
        </div>
      </div>
    );
  }
  return null;
});
