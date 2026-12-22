/* Anything waiting for your answer, docked above the composer. */
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { RiFileEditLine, RiListCheck3, RiQuestionLine, RiShieldKeyholeLine } from '@remixicon/react';
import { Button } from '@/components/base/buttons/button';
import { Chip } from '@/components/base/badges/chip';
import { Checkbox } from '@/components/base/checkbox/checkbox';
import { InputBase } from '@/components/base/input/input';
import { Kbd } from '@/components/base/kbd/kbd';
import { Radio, RadioGroup } from '@/components/base/radio/radio';
import { cx } from '@/utils/cx';
import { plural, toolName } from './format';
import { dismissPrompt, focusComposer, send, type Prompt } from './host';
import { PanelErrorBoundary } from './error-boundary';
import { CARD, ErrorLine, SHRINK, type Icon } from './ui';

const PromptArmed = createContext(true);

function useChoiceGuard() {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setArmed(true), 500);
    return () => window.clearTimeout(timer);
  }, []);
  return armed;
}

function Choice({ n, primary, disabled, title, onClick, children }:
  { n: number; primary?: boolean; disabled?: boolean; title?: string; onClick: () => void; children: ReactNode }) {
  const armed = useContext(PromptArmed);
  return (
    <Button data-choice variant={primary ? 'primary' : 'secondary'} size="small" disabled={disabled || !armed} title={title} onClick={onClick}
      className={cx('min-h-6 h-auto min-w-6 w-full justify-start gap-2 text-start whitespace-normal', SHRINK)}>
      <span className="flex items-center gap-2">
        <Kbd aria-hidden>{n}</Kbd>
        <span className="min-w-0 break-words">{children}</span>
      </span>
    </Button>
  );
}

/** Waiting cards never steal focus from the composer; Ctrl+Enter moves here from main.tsx. */
function PromptCard({ id, label, icon: CardIcon, title, extra, children }:
  { id: string; label: string; icon: Icon; title: ReactNode; extra?: ReactNode; children: ReactNode }) {
  const armed = useChoiceGuard();
  return (
    <PromptArmed.Provider value={armed}>
      <div data-prompt={id} role="group" aria-label={label} className={cx(CARD, 'shrink-0')}>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <CardIcon className="size-5 shrink-0 text-foreground-icon-secondary" aria-hidden />
          <span className="min-w-[8rem] flex-1 text-body-medium break-words text-text-primary">{title}</span>
          {extra}
        </div>
        {children}
      </div>
    </PromptArmed.Provider>
  );
}

const CODE = 'rounded-md bg-background-secondary-default px-1 font-mono text-caption-1-medium break-all';

function Review({ prompt }: { prompt: Extract<Prompt, { type: 'review' }> }) {
  const { review, busy } = prompt;
  const [feedback, setFeedback] = useState('');
  const decide = (decision: string) => {
    dismissPrompt(prompt.key);
    send('reviewDecision', { reviewId: review.reviewId, decision, feedback });
  };
  return (
    <PromptCard id={prompt.key} label={`Review ${review.isNew ? 'new file' : 'edit to'} ${review.file}`} icon={RiFileEditLine}
      title={<>{review.isNew ? 'Create' : 'Make this edit to'} <code className={CODE}>{review.file}</code>?</>}
      extra={
        <span className="flex gap-1" title={`${plural(review.added, 'line')} added, ${plural(review.removed, 'line')} removed`}>
          <Chip variant="caption" color="lime">+{review.added}</Chip>
          <Chip variant="caption" color="rose">−{review.removed}</Chip>
        </span>
      }>
      {review.note ? <ErrorLine>{review.note}</ErrorLine> : null}
      <Button size="xs" variant="secondary" className="w-fit" onClick={() => send('showDiff', { reviewId: review.reviewId })}>Open diff</Button>
      <div className="flex flex-col gap-1.5" data-arrows>
        <Choice n={1} primary disabled={busy} onClick={() => decide('yes')}>Yes</Choice>
        <Choice n={2} disabled={busy} onClick={() => decide('always')}>Yes, and don’t ask again in this chat</Choice>
        <Choice n={3} disabled={busy} onClick={() => decide('no')}>No</Choice>
      </div>
      <InputBase size="small" type="text" aria-label="Tell Muse what to do instead" placeholder="Tell Muse what to do instead"
        disabled={busy} value={feedback} onChange={(e) => setFeedback(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); decide('no'); } }} />
    </PromptCard>
  );
}

function Approval({ prompt }: { prompt: Extract<Prompt, { type: 'approval' }> }) {
  const { approval, busy } = prompt;
  const [feedback, setFeedback] = useState('');
  const shell = Boolean(approval.shellGate);
  const tags = [approval.fromSubagent && 'subagent', approval.protectedWrite && 'protected write', approval.judgeEscalated && 'reviewer escalated'].filter(Boolean) as string[];
  // Refusals go last.
  const order = [...approval.choices].sort((a: any, b: any) => Number(/den|abort|reject/.test(a.decision)) - Number(/den|abort|reject/.test(b.decision)));
  return (
    <PromptCard id={prompt.key} label={shell ? 'Shell command' : `Permission for ${approval.toolName}`} icon={RiShieldKeyholeLine}
      title={shell ? 'Run this command?' : `Allow ${toolName(approval.toolName)}?`}
      extra={tags.map((tag) => <Chip key={tag} variant="caption" color="yellow">{tag}</Chip>)}>
      {approval.subject ? <pre tabIndex={0} className="max-h-36 overflow-auto rounded-lg bg-background-secondary-default p-2 font-mono text-caption-1-regular break-words whitespace-pre-wrap">{approval.subject}</pre> : null}
      {approval.reviewerReason ? <p className="text-body-2-regular break-words text-text-secondary">{approval.reviewerReason}</p> : null}
      <div className="flex flex-col gap-1.5" data-arrows>
        {shell ? (
          <>
            <Choice n={1} primary disabled={busy} onClick={() => { dismissPrompt(prompt.key); send('shellGateDecision', { gateId: approval.approvalId, decision: 'allow' }); focusComposer(); }}>Yes</Choice>
            <Choice n={2} disabled={busy} onClick={() => { dismissPrompt(prompt.key); send('shellGateDecision', { gateId: approval.approvalId, decision: 'deny' }); focusComposer(); }}>No</Choice>
            <Choice n={3} disabled={busy} onClick={() => { dismissPrompt(prompt.key); send('shellGateDecision', { gateId: approval.approvalId, decision: 'allow', remember: true }); focusComposer(); }}>
              Yes, and don&apos;t ask again for this command in this chat
            </Choice>
          </>
        ) : order.map((c: any, i: number) => (
          <Choice key={c.choiceId} n={i + 1} primary={i === 0} disabled={busy} title={c.rulePreview}
            onClick={() => {
              dismissPrompt(prompt.key);
              send('approvalChoice', { approvalId: approval.approvalId, choiceId: c.choiceId, feedback: feedback.trim() });
              focusComposer();
            }}>{c.label}</Choice>
        ))}
      </div>
      {shell ? null : (
        <InputBase size="small" type="text" aria-label="Note to Muse (optional)" placeholder="Note to Muse (optional)"
          disabled={busy} value={feedback} onChange={(e) => setFeedback(e.target.value)} />
      )}
    </PromptCard>
  );
}

function Question({ prompt }: { prompt: Extract<Prompt, { type: 'question' }> }) {
  const { question, busy } = prompt;
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const [free, setFree] = useState<Record<string, string>>({});
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const answers = question.questions.map((q: any) => {
      const chosen = picked[q.id] || [];
      const text = (free[q.id] || '').trim();
      const answer: Record<string, unknown> = { questionId: q.id };
      if (text) answer.freeText = text;
      else if (q.mode === 'multiple') answer.selectedLabels = chosen;
      else if (chosen.length) answer.selectedLabel = chosen[0];
      return answer;
    });
    send('answerQuestion', { userInputId: question.userInputId, answers });
    dismissPrompt(prompt.key);
  };
  const option = (o: any) => (
    <span className="flex flex-col text-start">
      <span className="text-body-medium text-text-primary">{o.label}</span>
      {o.description ? <span className="text-body-2-regular text-text-secondary">{o.description}</span> : null}
    </span>
  );
  return (
    <PromptCard id={prompt.key} label="Muse has a question" icon={RiQuestionLine} title="Muse has a question">
      <form className="flex flex-col gap-3" onSubmit={submit}>
        {question.questions.map((q: any) => (
          <fieldset key={q.id} disabled={busy} className="flex min-w-0 flex-col gap-2">
            <legend className="mb-2 text-body-regular break-words text-text-secondary"><strong className="text-body-medium text-text-primary">{q.header}</strong> {q.question}</legend>
            {q.mode === 'multiple' ? q.options.map((o: any) => (
              <Checkbox key={o.label} isDisabled={busy} isSelected={(picked[q.id] || []).includes(o.label)}
                onChange={(on) => setPicked({ ...picked, [q.id]: on ? [...(picked[q.id] || []), o.label] : (picked[q.id] || []).filter((l) => l !== o.label) })}>
                {option(o)}
              </Checkbox>
            )) : (
              <RadioGroup aria-label={q.question} isDisabled={busy} value={picked[q.id]?.[0] || null} onChange={(v) => setPicked({ ...picked, [q.id]: [v] })}>
                {q.options.map((o: any) => <Radio key={o.label} value={o.label}>{option(o)}</Radio>)}
              </RadioGroup>
            )}
            <InputBase size="small" type="text" aria-label="Your own answer" placeholder="Or type your own answer"
              value={free[q.id] || ''} onChange={(e) => setFree({ ...free, [q.id]: e.target.value })} />
          </fieldset>
        ))}
        <Button type="submit" size="small" className="w-fit" disabled={busy}>Answer</Button>
      </form>
    </PromptCard>
  );
}

function Plan({ prompt }: { prompt: Extract<Prompt, { type: 'plan' }> }) {
  const decide = (choice: string) => {
    dismissPrompt(prompt.key);
    send('planDecision', { choice });
    focusComposer();
  };
  return (
    <PromptCard id={prompt.key} label="Plan ready" icon={RiListCheck3} title="Ready to implement this plan?">
      <div className="flex flex-col gap-1.5" data-arrows>
        <Choice n={1} primary onClick={() => decide('ask')}>Yes, ask before each edit</Choice>
        <Choice n={2} onClick={() => decide('accept')}>Yes, edit automatically</Choice>
        <Choice n={3} onClick={() => decide('keep')}>Keep planning</Choice>
      </div>
    </PromptCard>
  );
}

export function Prompts({ prompts }: { prompts: Prompt[] }) {
  return (
    <div id="prompts" role="region" aria-label="Waiting for your answer" aria-live="polite" aria-relevant="additions text"
      className="flex max-h-[55vh] flex-col gap-2 overflow-y-auto empty:hidden">
      {prompts.map((prompt) => {
        const inner = prompt.type === 'review' ? <Review prompt={prompt} />
          : prompt.type === 'approval' ? <Approval prompt={prompt} />
            : prompt.type === 'question' ? <Question prompt={prompt} />
              : <Plan prompt={prompt} />;
        return (
          <PanelErrorBoundary key={prompt.key} label="a decision card" compact>
            {inner}
          </PanelErrorBoundary>
        );
      })}
    </div>
  );
}
