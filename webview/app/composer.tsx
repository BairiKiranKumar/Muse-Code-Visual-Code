/* The message box, its suggestions and the toolbar under it. */
import { useEffect, useRef } from 'react';
import {
  RiAddLine, RiArrowDownSLine, RiArrowUpLine, RiAtLine, RiAttachment2, RiCheckLine, RiCodeSSlashLine, RiEyeLine, RiEyeOffLine,
  RiFlashlightLine, RiHand, RiImageAddLine, RiListCheck3, RiSlashCommands2, RiStopFill, RiCloseLine,
} from '@remixicon/react';
import { ComposerLoader } from '@/components/application/composer-loader/composer-loader';
import { Button } from '@/components/base/buttons/button';
import { DropdownDivider, DropdownGroup, DropdownItem } from '@/components/base/dropdown/dropdown';
import { MENU_ITEM, MENU_ITEM_ACTIVE, MENU_ITEM_COMPACT, MENU_POPOVER_COMPACT, MENU_POPOVER_SURFACE } from '@/components/base/dropdown/menu-styles';
import { Kbd } from '@/components/base/kbd/kbd';
import { SegmentedControl, SegmentedControlItem } from '@/components/base/segmented-control/segmented-control';
import { Spinner } from '@/components/base/spinner/spinner';
import { TextareaBase } from '@/components/base/textarea/textarea';
import { cx } from '@/utils/cx';
import { fmtNum, plural } from './format';
import {
  acceptSuggest, activeModel, closeSuggest, composer, effortName, effortOptions, insert, send, set, setDraft, setEffort,
  setModel, submit, updateSuggest, useApp,
} from './host';
import { Menu } from './menu';
import { IconButton, QUIET, SHRINK, type Icon } from './ui';

export const MODES: { id: string; icon: Icon; name: string; desc: string }[] = [
  { id: 'ask', icon: RiHand, name: 'Ask before edits', desc: 'Shows each file edit and waits for you.' },
  { id: 'accept', icon: RiCodeSSlashLine, name: 'Edit automatically', desc: 'Edits and runs tools without asking first.' },
  { id: 'plan', icon: RiListCheck3, name: 'Plan mode', desc: 'Read-only. Proposes a plan before any change.' },
  { id: 'auto', icon: RiFlashlightLine, name: 'Auto mode', desc: 'Edits without asking; an AI reviewer decides most permissions.' },
];

function Row({ icon: RowIcon, name, desc, selected }: { icon?: Icon; name: string; desc?: string; selected?: boolean }) {
  return (
    <>
      {RowIcon ? <RowIcon className="size-4 shrink-0 self-start text-foreground-icon-secondary mt-0.5" aria-hidden /> : null}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-body-medium text-text-primary">{name}</span>
        {desc ? <span className="text-caption-1-regular text-text-secondary">{desc}</span> : null}
      </span>
      {selected === undefined ? null : <RiCheckLine className={cx('size-4 shrink-0 text-accent-500', !selected && 'invisible')} aria-hidden />}
    </>
  );
}

function Suggestions() {
  const { suggest } = useApp();
  useEffect(() => { if (suggest) document.getElementById(`opt${suggest.index}`)?.scrollIntoView({ block: 'nearest' }); }, [suggest]);
  if (!suggest) return null;
  return (
    <div id="suggest" role="listbox" aria-label="Suggestions" onMouseDown={(e) => e.preventDefault()}
      className={cx(MENU_POPOVER_SURFACE, MENU_POPOVER_COMPACT, 'absolute inset-x-0 bottom-full z-40 mb-1 flex max-h-[min(50vh,320px)] flex-col gap-1')}>
      {suggest.options.map((o, i) => (
        <div key={o.label} role="option" id={`opt${i}`} aria-selected={i === suggest.index} onClick={() => acceptSuggest(i)}
          className={cx(MENU_ITEM, MENU_ITEM_COMPACT, i === suggest.index ? MENU_ITEM_ACTIVE : 'hover:bg-dropdown-item-hover-background')}>
          <span className="max-w-full shrink-0 truncate font-mono text-caption-1-medium">{o.label}</span>
          <span className="min-w-0 flex-1 truncate text-body-2-regular text-text-secondary">{o.desc || ''}</span>
        </div>
      ))}
    </div>
  );
}

function ModeMenu() {
  const { selectedMode, mode, reviewOn, restricted, modeBusy, modeDescriptions, autoConfirmed } = useApp();
  const shown = selectedMode || mode;
  const current = MODES.find((m) => m.id === shown) || MODES[0];
  const modes = autoConfirmed ? MODES : MODES.filter((m) => m.id !== 'auto');
  return (
    <Menu name="mode" label={`Permission mode: ${current.name}`} title="Permission mode (Shift+Tab)" placement="top end" popoverClassName="w-[300px]"
      wrapperClassName="shrink-0" className="max-[340px]:w-8 max-[340px]:p-0"
      trigger={<>
        {modeBusy ? <Spinner size="xs" className="size-4 shrink-0" aria-hidden /> : <current.icon className="size-4 shrink-0" aria-hidden />}
        <span className="truncate max-[340px]:hidden">{current.name}</span>
      </>}>
      <p className="flex items-center justify-between gap-2 px-2 py-1 text-caption-1-medium text-text-secondary"><span>Mode</span><Kbd>Shift+Tab</Kbd></p>
      {modes.map((m) => (
        <DropdownItem key={m.id} selected={m.id === shown} disabled={(restricted && m.id !== 'plan') || modeBusy}
          onSelect={() => { set({ menu: '' }); send('setMode', { mode: m.id }); }}>
          <Row icon={m.icon} name={m.name}
            desc={modeDescriptions[m.id] || (m.id === 'ask' && !reviewOn ? 'Turns on edit review first.' : m.desc)}
            selected={m.id === shown} />
        </DropdownItem>
      ))}
      <DropdownDivider />
      <p className="px-2 py-1 text-caption-1-regular text-text-secondary">Changes made by shell commands are not shown as diffs or restored by rewind.</p>
    </Menu>
  );
}

function ModelMenu() {
  const { models, modelsLoaded, model, effort } = useApp();
  const efforts = effortOptions();
  const current = activeModel();
  return (
    <Menu name="model" label="Model and reasoning effort" placement="top end" popoverClassName="w-[300px]"
      wrapperClassName="max-[340px]:sr-only max-[340px]:absolute max-[340px]:size-px max-[340px]:overflow-hidden"
      className="max-w-[170px] min-[341px]:max-w-[170px]"
      trigger={<>
        <span className="truncate">{current ? current.displayLabel : 'Model'}</span>
        {effort ? <span className="shrink-0 text-text-tertiary max-[520px]:hidden">{effortName(effort)}</span> : null}
        <RiArrowDownSLine className="size-4 shrink-0" aria-hidden />
      </>}>
      <DropdownGroup label="Model">
        {models.map((m) => (
          <DropdownItem key={m.modelId} selected={m.modelId === model} onSelect={() => setModel(m.modelId)}>
            <Row name={m.displayLabel} selected={m.modelId === model}
              desc={[m.contextLimit ? `${fmtNum(m.contextLimit)} context` : '', m.description].filter(Boolean).join(' · ')} />
          </DropdownItem>
        ))}
        {models.length ? null : <p className="px-2 py-1.5 text-body-2-regular text-text-secondary">{modelsLoaded ? 'Muse reported no models. Check that you are signed in.' : 'Waiting for the model list from Muse.'}</p>}
      </DropdownGroup>
      {efforts.length ? (
        <>
          <DropdownDivider />
          <p className="px-2 py-1 text-body-medium text-text-secondary">Reasoning effort</p>
          <SegmentedControl aria-label="Reasoning effort" className="w-full flex-wrap" selectedKeys={effort ? [effort] : []}
            onSelectionChange={(keys) => { const next = [...keys][0]; if (next) setEffort(String(next)); }}>
            {efforts.map((e) => <SegmentedControlItem key={e} id={e} className="grow">{effortName(e)}</SegmentedControlItem>)}
          </SegmentedControl>
        </>
      ) : null}
    </Menu>
  );
}

function QueueList() {
  const { composerQueue } = useApp();
  if (!composerQueue.length) return null;
  return (
    <ul className="flex max-h-[28vh] flex-col gap-1 overflow-y-auto" aria-label="Queued messages">
      {composerQueue.map((q) => (
        <li key={q.id} className="flex flex-wrap items-start gap-2 rounded-xl border border-border-button-default bg-background-primary-default px-2 py-1.5">
          <span className="min-w-0 flex-1 text-body-2-regular break-words text-text-primary">{q.text}</span>
          {q.statusLabel ? <span className="text-caption-1-regular text-text-tertiary">{q.statusLabel}</span> : null}
          {q.status === 'failed' ? (
            <Button size="xs" variant="secondary" onClick={() => send('retrySend', { id: q.id })}>Retry</Button>
          ) : (
            <>
              <Button size="xs" variant="secondary" onClick={() => {
                const next = window.prompt('Edit queued message', q.text);
                if (next != null) send('editQueued', { id: q.id, text: next });
              }}>Edit</Button>
              <Button size="xs" variant="secondary" onClick={() => send('removeQueued', { id: q.id })}>Remove</Button>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

const LARGE_PASTE_CHARS = 2000;
const LARGE_PASTE_LINES = 40;

export function Composer({ dimmed }: { dimmed?: boolean }) {
  const {
    draft, images, pasteAttachments, suggest, running, mode, activeFile, selectedLines, includeContext, context, promptHistory,
  } = useApp();
  const histAt = useRef(-1);
  const typed = Boolean(draft.trim() || pasteAttachments.length);

  const file = activeFile ? activeFile.split('/').pop() : '';
  const contextLabel = !includeContext ? 'Context off'
    : !file ? 'No active file'
      : selectedLines ? `${plural(selectedLines, 'line')} in ${file}` : file;

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && event.ctrlKey) {
      event.preventDefault();
      document.querySelector<HTMLElement>('#prompts [data-prompt] [data-choice]:not(:disabled)')?.focus();
      return;
    }
    if (suggest) {
      const move = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (move) {
        event.preventDefault();
        set({ suggest: { ...suggest, index: (suggest.index + move + suggest.options.length) % suggest.options.length } });
        return;
      }
      if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey) {
        const option = suggest.options[suggest.index];
        // Enter on a fully typed command runs it.
        if (!(event.key === 'Enter' && draft.trim() === option.label && option.label.startsWith('/'))) {
          event.preventDefault();
          acceptSuggest(suggest.index);
          return;
        }
      }
    }
    if (event.key === 'ArrowUp' && !draft.trim() && !suggest && promptHistory.length) {
      const next = histAt.current < 0 ? promptHistory.length - 1 : Math.max(0, histAt.current - 1);
      histAt.current = next;
      setDraft(promptHistory[next], promptHistory[next].length);
      event.preventDefault();
      return;
    }
  if (event.key === 'ArrowDown' && histAt.current >= 0 && !draft.trim()) {
      histAt.current = Math.min(promptHistory.length, histAt.current + 1);
      if (histAt.current >= promptHistory.length) setDraft('', 0);
      else setDraft(promptHistory[histAt.current], promptHistory[histAt.current].length);
      event.preventDefault();
      return;
    }
    const composing = event.nativeEvent.isComposing || event.keyCode === 229;
    if (event.key === 'Enter' && !event.shiftKey && !composing) { event.preventDefault(); submit(); }
  };

  const onPaste = (event: React.ClipboardEvent) => {
    const text = event.clipboardData.getData('text/plain');
    const lineCount = text ? text.split(/\r?\n/).length : 0;
    if (text && (text.length > LARGE_PASTE_CHARS || lineCount > LARGE_PASTE_LINES)) {
      event.preventDefault();
      const id = `p-${Date.now().toString(36)}`;
      set({ pasteAttachments: [...pasteAttachments, { id, name: `Pasted text (${lineCount} lines)`, text }] });
      return;
    }
    for (const item of event.clipboardData.items || []) {
      if (!item.type.startsWith('image/')) continue;
      event.preventDefault();
      const reader = new FileReader();
      reader.onload = () => send('pasteImage', { mediaType: item.type, base64Data: String(reader.result).split(',')[1] || '' });
      reader.readAsDataURL(item.getAsFile()!);
    }
  };

  const onDrop = (event: React.DragEvent) => {
    event.preventDefault();
    const files = [...event.dataTransfer.files];
    for (const file of files) {
      if (file.type.startsWith('image/')) {
        const reader = new FileReader();
        reader.onload = () => send('pasteImage', { mediaType: file.type, base64Data: String(reader.result).split(',')[1] || '' });
        reader.readAsDataURL(file);
      } else {
        send('attachFile');
      }
    }
  };

  return (
    <div className={cx('relative', dimmed && 'opacity-90')} onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
      <QueueList />
      <Suggestions />
      <ComposerLoader active={running} radius={16}>
        <div className={cx('flex flex-col rounded-2xl border border-border-button-default focus-within:border-border-button-active', mode === 'plan' && 'border-dashed border-border-button-hover')}>
          {(images.length || pasteAttachments.length) ? (
            <div className="flex flex-wrap gap-1 px-2 pt-2">
              {images.map((img, i) => (
                <Button key={i} size="xs" variant="secondary" trailingIcon={RiCloseLine} className={cx('max-w-full', SHRINK)}
                  aria-label={`Remove ${img.name}`} onClick={() => send('removeImage', { index: i })}>
                  <span className="block truncate">{img.name}</span>
                </Button>
              ))}
              {pasteAttachments.map((a) => (
                <Button key={a.id} size="xs" variant="secondary" trailingIcon={RiCloseLine} className={cx('max-w-full', SHRINK)}
                  aria-label={`Remove ${a.name}`} onClick={() => set({ pasteAttachments: pasteAttachments.filter((x) => x.id !== a.id) })}>
                  <span className="block truncate">{a.name}</span>
                </Button>
              ))}
            </div>
          ) : null}
          <label htmlFor="composer" className="sr-only">Message Muse</label>
          <TextareaBase ref={(el) => { composer.current = el; }} id="composer" rows={1} maxRows={9} autoResize value={draft}
            placeholder={running ? 'Add to the running turn…' : 'Message Muse…'}
            fieldClassName="bg-transparent ring-0 px-2 pt-2.5 pb-1"
            role="combobox" aria-autocomplete="list" aria-expanded={Boolean(suggest)} aria-controls={suggest ? 'suggest' : undefined}
            aria-activedescendant={suggest ? `opt${suggest.index}` : undefined}
            onChange={(e) => { setDraft(e.target.value); updateSuggest(e.target.value, e.target.selectionStart); }}
            onKeyDown={onKeyDown} onPaste={onPaste} />
          <div className="flex min-w-0 items-center gap-0.5 p-1.5">
            <Menu name="add" label="Add attachments and more" iconOnly trigger={<RiAddLine className="size-[18px]" aria-hidden />}>
              <DropdownItem onSelect={() => { set({ menu: '' }); send('attachFile'); }}><Row icon={RiAttachment2} name="Attach file" /></DropdownItem>
              <DropdownItem onSelect={() => { set({ menu: '' }); send('attachImage'); }}><Row icon={RiImageAddLine} name="Attach image" /></DropdownItem>
              <DropdownItem onSelect={() => { set({ menu: '' }); insert('@'); requestAnimationFrame(() => updateSuggest(composer.current!.value, composer.current!.selectionStart)); }}>
                <Row icon={RiAtLine} name="Mention a project file" />
              </DropdownItem>
              <DropdownDivider className="max-[340px]:block min-[341px]:hidden" />
              <DropdownItem className="max-[340px]:flex min-[341px]:hidden" onSelect={() => set({ menu: 'model' })}>
                <Row name="Model and effort" desc="Opens the model picker" />
              </DropdownItem>
            </Menu>
            <IconButton icon={RiSlashCommands2} label="Commands" className="max-[400px]:hidden"
              onClick={() => { closeSuggest(); set({ menu: '' }); setDraft('/', 1); composer.current?.focus(); updateSuggest('/', 1); }} />
            <Button size="small" variant="secondary" leadingIcon={includeContext ? RiEyeLine : RiEyeOffLine} aria-pressed={includeContext}
              aria-label={`Send editor context: ${contextLabel}`} title={`${contextLabel}${activeFile ? ` — ${activeFile}` : ''}`}
              className={cx(QUIET, SHRINK, !includeContext && 'line-through')} onClick={() => send('toggleContext')}>
              <span className="block truncate max-[420px]:hidden">{contextLabel}</span>
            </Button>
            <div className="ms-auto flex min-w-0 shrink items-center justify-end gap-0.5">
              {context ? (
                <Button size="xs" variant="secondary" className={cx(QUIET, 'shrink-0 tabular-nums max-[400px]:hidden')}
                  title={`${context.label}. Select to compact.`} aria-label={`Context used: ${context.label}. Compact context.`} onClick={() => send('compact')}>
                  {context.percent != null ? `${Math.round(context.percent)}%` : fmtNum(context.usedTokens)}
                </Button>
              ) : null}
              <ModelMenu />
              <ModeMenu />
              {running && !typed
                ? <IconButton icon={RiStopFill} label="Stop" tip="Stop (Esc)" className="ms-1 rounded-full border-border-button-default bg-background-primary-default" onClick={() => send('stop')} />
                : (
                  <Button size="small" iconOnly leadingIcon={RiArrowUpLine} className="ms-1 rounded-full" disabled={!typed && !images.length}
                    aria-label={running ? 'Add to the running turn' : 'Send'} title={running ? 'Add to the running turn (Enter)' : 'Send (Enter)'} onClick={submit} />
                )}
            </div>
          </div>
        </div>
      </ComposerLoader>
    </div>
  );
}
