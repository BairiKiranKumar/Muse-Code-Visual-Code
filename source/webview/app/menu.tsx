/* A BoardUI dropdown whose open state lives in the store, so the host and /commands can open it. */
import { useEffect, useRef, type ReactNode } from 'react';
import { buttonStyles } from '@/components/base/buttons/button';
import { Dropdown, DropdownPopover, DropdownTrigger } from '@/components/base/dropdown/dropdown';
import { cx } from '@/utils/cx';
import { set, useApp, type Menu as MenuName } from './host';
import { QUIET } from './ui';

/** Focuses the current row when the menu opens, and lets the arrow keys walk it. */
function Body({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const frame = requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>('[aria-pressed="true"], button:not(:disabled)')?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);
  const onKeyDown = (event: React.KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step) return;
    const options = [...ref.current!.querySelectorAll<HTMLElement>('button:not(:disabled)')];
    const next = options[(options.indexOf(event.target as HTMLElement) + step + options.length) % options.length];
    if (next) { event.preventDefault(); next.focus(); }
  };
  return <div ref={ref} className="flex flex-col gap-1" onKeyDown={onKeyDown}>{children}</div>;
}

export function Menu({ name, label, title, trigger, iconOnly, className, wrapperClassName, popoverClassName, placement = 'top start', children }: {
  name: MenuName; label: string; title?: string; trigger: ReactNode; iconOnly?: boolean; className?: string;
  wrapperClassName?: string; popoverClassName?: string; placement?: 'top start' | 'top end' | 'bottom end'; children: ReactNode;
}) {
  const { menu } = useApp();
  return (
    <Dropdown isOpen={menu === name} onOpenChange={(open) => set({ menu: open ? name : '', suggest: null })}>
      <span className={cx('flex min-w-0', wrapperClassName)} title={title || label}>
        <DropdownTrigger aria-label={label}
          className={cx(buttonStyles.base, buttonStyles.size.small, buttonStyles.variant.secondary, QUIET, 'gap-1 px-1.5 text-body-2-medium', iconOnly && buttonStyles.iconOnlySize.small, className)}>
          {trigger}
        </DropdownTrigger>
      </span>
      <DropdownPopover aria-label={label} placement={placement} variant="compact" className={popoverClassName}>
        <Body>{children}</Body>
      </DropdownPopover>
    </Dropdown>
  );
}
