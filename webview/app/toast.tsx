/* Bottom toasts above the composer (release plan 6.1). */
import { useEffect, useRef, useState } from 'react';
import { cx } from '@/utils/cx';
import { dismissToast, useApp } from './host';

export type ToastTone = 'neutral' | 'error';

function ToastItem({ id, text, tone }: { id: string; text: string; tone?: ToastTone }) {
  const ref = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false);
  const remaining = useRef(5000);
  const mark = useRef(Date.now());

  useEffect(() => {
    const iv = window.setInterval(() => {
      if (paused) return;
      remaining.current -= Date.now() - mark.current;
      mark.current = Date.now();
      if (remaining.current <= 0) dismissToast(id);
    }, 200);
    return () => window.clearInterval(iv);
  }, [id, paused]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const pause = () => { if (!paused) remaining.current -= Date.now() - mark.current; setPaused(true); };
    const resume = () => { mark.current = Date.now(); setPaused(false); };
    el.addEventListener('mouseenter', pause);
    el.addEventListener('mouseleave', resume);
    el.addEventListener('focusin', pause);
    el.addEventListener('focusout', resume);
    return () => {
      el.removeEventListener('mouseenter', pause);
      el.removeEventListener('mouseleave', resume);
      el.removeEventListener('focusin', pause);
      el.removeEventListener('focusout', resume);
    };
  }, [paused]);

  return (
    <div ref={ref} role="status" tabIndex={-1}
      className={cx('rounded-xl border border-border-button-default bg-background-primary-default px-3 py-2 text-body-2-regular shadow-card',
        tone === 'error' ? 'text-text-error-primary' : 'text-text-primary')}>
      {text}
    </div>
  );
}

export function ToastStack() {
  const { toasts } = useApp();
  if (!toasts.length) return null;
  return (
    <div className="pointer-events-auto flex w-full flex-col gap-1.5" aria-live="polite">
      {toasts.map((t) => <ToastItem key={t.id} id={t.id} text={t.text} tone={t.tone} />)}
    </div>
  );
}
