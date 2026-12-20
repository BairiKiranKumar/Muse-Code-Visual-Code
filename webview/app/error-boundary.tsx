/* Catches render errors so one bad row does not blank the panel (B9). */
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RiErrorWarningFill } from '@remixicon/react';
import { Button } from '@/components/base/buttons/button';
import { CARD } from './ui';

type Props = { label: string; children: ReactNode; compact?: boolean };
type State = { error: Error | null };

function formatError(error: Error, info?: ErrorInfo) {
  return [error.message, error.stack, info?.componentStack].filter(Boolean).join('\n\n');
}

export class PanelErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`Panel error (${this.props.label}):`, error, info);
  }

  private reload = () => {
    window.location.reload();
  };

  private copy = () => {
    const { error } = this.state;
    if (!error) return;
    void navigator.clipboard?.writeText(formatError(error));
  };

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const { label, compact } = this.props;
    return (
      <div className={compact ? 'flex min-w-0 flex-col gap-2 rounded-xl border border-border-error-default bg-background-tertiary-error p-2' : CARD} role="alert">
        <p className="flex items-start gap-2 text-body-2-medium text-text-error-primary">
          <RiErrorWarningFill className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span className="min-w-0 break-words">{compact ? `Something went wrong in ${label}.` : `The panel hit an error in ${label}.`}</span>
        </p>
        <div className="flex flex-wrap gap-2">
          <Button size="small" variant="secondary" onClick={this.reload}>Reload panel</Button>
          <Button size="small" variant="secondary" onClick={this.copy}>Copy details</Button>
        </div>
      </div>
    );
  }
}