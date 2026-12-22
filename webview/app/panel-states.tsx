/* Connection blockers, mode overlays, and restricted slim bar. */
import { Button } from '@/components/base/buttons/button';
import { Meter } from '@/components/base/meter/meter';
import { Spinner } from '@/components/base/spinner/spinner';
import { cx } from '@/utils/cx';
import { CARD } from './ui';
import { send, set, useApp } from './host';
import { useDelayed } from './use-delayed';

export function RestrictedBar() {
  const { restricted } = useApp();
  if (!restricted) return null;
  return (
    <p className="shrink-0 border-b border-separator-border bg-background-secondary-default px-3 py-1.5 text-caption-1-regular text-text-secondary">
      Restricted Mode: Muse can read but not edit this folder.
      <Button size="xs" variant="secondary" className="ms-2 inline-flex" onClick={() => send('bannerAction', { id: 'restricted', action: 'manageTrust' })}>Manage trust</Button>
    </p>
  );
}

function SetupCardBody({ reason, cliFound, cliRequired }: { reason: string; cliFound?: string; cliRequired?: string }) {
  const missing = reason === 'not-found';
  const outdated = reason === 'update';
  const title = missing ? 'Muse Code CLI not found' : outdated ? 'Update Muse Code CLI' : 'Sign in to Muse Code';
  const body = missing
    ? 'Install Meta’s Muse Code CLI, sign in, then check again.'
    : outdated
      ? `This extension needs Muse CLI ${cliRequired || 'a newer version'}. You have ${cliFound || 'an older build'}.`
      : 'Sign in opens in your browser. You can also use Muse in the terminal.';
  return (
    <div className={cx(CARD, 'max-w-md')}>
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

export function ConnectionGate() {
  const {
    connectionState, connectionFailureReason, connectionCliFound, connectionCliRequired,
  } = useApp();
  const blockers = ['cliMissing', 'cliTooOld', 'signedOut', 'failed'];
  if (!blockers.includes(connectionState)) return null;
  if (connectionState === 'cliMissing') return <SetupCardBody reason="not-found" />;
  if (connectionState === 'cliTooOld') {
    return <SetupCardBody reason="update" cliFound={connectionCliFound} cliRequired={connectionCliRequired} />;
  }
  if (connectionState === 'signedOut') return <SetupCardBody reason="sign-in" />;
  return (
    <div className={cx(CARD, 'max-w-md')}>
      <h2 className="text-headline-medium text-text-primary">Could not connect to Muse</h2>
      <p className="text-body-regular text-text-secondary">{connectionFailureReason || 'Muse stopped responding. Your draft is still here.'}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="small" onClick={() => send('connectionAction', { action: 'retry' })}>Try again</Button>
        <Button size="small" variant="secondary" onClick={() => send('connectionAction', { action: 'showLog' })}>Show log</Button>
      </div>
    </div>
  );
}

export function UsageSkeleton() {
  const show = useDelayed(true, 150);
  if (!show) return null;
  return (
    <div className={cx(CARD, 'gap-3')} aria-hidden>
      <div className="panel-skel-bar h-4 w-1/2" />
      <Meter label="Loading" value={0} valueLabel=" " tone="accent" variant="dashes" size="lg" />
      <Meter label="Loading" value={0} valueLabel=" " tone="accent" variant="dashes" size="lg" />
    </div>
  );
}

export function AutoConfirmDialog() {
  const { autoConfirmDetail } = useApp();
  if (!autoConfirmDetail) return null;
  return (
    <div className={cx(CARD, 'shrink-0 border-border-focus-ring')}>
      <h2 className="text-body-medium text-text-primary">Turn on Auto?</h2>
      <p className="text-body-regular text-text-secondary">{autoConfirmDetail}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="small" onClick={() => { set({ autoConfirmDetail: '' }); send('confirmAuto'); }}>Turn on Auto</Button>
        <Button size="small" variant="secondary" onClick={() => { set({ autoConfirmDetail: '' }); }}>Cancel</Button>
      </div>
    </div>
  );
}

export function ModeDecisionCard() {
  const { modeCard } = useApp();
  if (!modeCard) return null;
  return (
    <div className={cx(CARD, 'shrink-0')}>
      <h2 className="text-body-medium text-text-primary">{modeCard.title}</h2>
      <div className="flex flex-wrap gap-2">
        {modeCard.actions.map((a) => (
          <Button key={a.id} size="small" variant={a.id === 'enableReview' ? 'primary' : 'secondary'}
            onClick={() => { set({ modeCard: null }); send('modeCardAction', { actionId: a.id }); }}>{a.label}</Button>
        ))}
      </div>
    </div>
  );
}

export function WorkingIndicator({ label }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 text-caption-1-regular text-text-secondary" role="status">
      <Spinner size="xs" className="text-accent-500" />
      <span>{label || 'Working'}</span>
    </div>
  );
}