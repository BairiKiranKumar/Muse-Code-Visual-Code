/* Small pieces shared by the panel, all built from BoardUI components and tokens. */
import { memo, useMemo, useState, type ComponentType, type ReactNode } from 'react';
import { Button as AriaButton, Disclosure as AriaDisclosure, DisclosurePanel, Focusable } from 'react-aria-components';
import { RiArrowRightSLine, RiCheckLine, RiCircleLine, RiCloseCircleFill, RiErrorWarningFill, RiFileCopyLine } from '@remixicon/react';
import markdown from '../markdown';
import { Button, type ButtonProps } from '@/components/base/buttons/button';
import { LinkButton } from '@/components/base/buttons/link-button';
import { Spinner } from '@/components/base/spinner/spinner';
import { Tooltip, TooltipTrigger } from '@/components/base/tooltip/tooltip';
import { cx } from '@/utils/cx';
import { statusKind, statusWord } from './format';
import { pushToast, send } from './host';

export type Icon = ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>;

/** BoardUI's secondary button without its chrome, for toolbars. */
export const QUIET = 'border-transparent bg-transparent shadow-none text-text-secondary hover:text-text-primary hover:border-transparent hover:bg-background-tertiary-default active:border-transparent disabled:bg-transparent disabled:border-transparent';
export const CARD = 'flex w-full min-w-0 flex-col gap-2 rounded-2xl border border-border-button-default bg-background-primary-default p-3 shadow-card';
/** Lets a BoardUI button label wrap or truncate in a narrow panel. */
export const SHRINK = 'min-w-0 [&>span]:min-w-0 [&>span]:shrink';

export function IconButton({ icon, label, tip, size = 'small', className, placement, ...props }:
  Omit<ButtonProps, 'leadingIcon' | 'iconOnly' | 'children'> & { icon: Icon; label: string; tip?: string; placement?: 'top' | 'bottom' }) {
  return (
    <TooltipTrigger delay={500}>
      <Focusable>
        <Button variant="secondary" size={size} iconOnly leadingIcon={icon} aria-label={label} className={cx(QUIET, className)} {...props} />
      </Focusable>
      <Tooltip placement={placement}>{tip || label}</Tooltip>
    </TooltipTrigger>
  );
}

export function StatusIcon({ status }: { status: unknown }) {
  const kind = statusKind(status);
  const word = statusWord(status);
  return (
    <span className="inline-flex size-4 shrink-0 items-center justify-center" title={word}>
      {kind === 'run' ? <Spinner size="xs" className="text-accent-500" />
        : kind === 'ok' ? <RiCheckLine className="size-4 text-notification-success-foreground" aria-hidden />
          : kind === 'fail' ? <RiCloseCircleFill className="size-4 text-notification-error-foreground" aria-hidden />
            : <RiCircleLine className="size-3 text-foreground-icon-tertiary" aria-hidden />}
      <span className="sr-only">{word}</span>
    </span>
  );
}

export function ErrorLine({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-1.5 text-body-2-medium break-words text-text-error-primary">
      <RiErrorWarningFill className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

export function Disclosure({ title, children, className }: { title: ReactNode; children: ReactNode; className?: string }) {
  return (
    <AriaDisclosure className={cx('group/disclosure flex w-full min-w-0 flex-col', className)}>
      <AriaButton slot="trigger" className="inline-flex w-fit cursor-pointer items-center gap-1 rounded-md text-body-2-medium text-text-secondary outline-none hover:text-text-primary focus-visible:ring-2 focus-visible:ring-border-focus-ring">
        {title}
        <RiArrowRightSLine className="size-4 shrink-0 transition-transform group-data-[expanded]/disclosure:rotate-90" aria-hidden />
      </AriaButton>
      <DisclosurePanel className="min-w-0">
        <div className="flex flex-col gap-1.5 pt-1.5">{children}</div>
      </DisclosurePanel>
    </AriaDisclosure>
  );
}

/** A clipped block with a control to show the rest. */
export function Clip({ rows, tall, children }: { rows: number; tall?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const long = rows > (tall ? 10 : 3);
  return (
    <div className="flex min-w-0 flex-col items-start gap-1">
      <div tabIndex={0} className={cx('w-full min-w-0 outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring',
        open ? 'max-h-[420px] overflow-auto' : cx('overflow-hidden', tall ? 'max-h-52' : 'max-h-16', long && 'fade-out'))}>
        {children}
      </div>
      {long ? (
        <LinkButton size="xs" variant="secondary" className="px-2" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Show less' : 'Show more'}
        </LinkButton>
      ) : null}
    </div>
  );
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => navigator.clipboard?.writeText(code).then(() => {
    setCopied(true);
    pushToast('Copied');
    setTimeout(() => setCopied(false), 1200);
  }).catch(() => {});
  return (
    <figure className="w-full overflow-hidden rounded-xl border border-border-button-default bg-background-primary-default">
      <figcaption className="flex items-center justify-between gap-2 border-b border-separator-border py-1 ps-3 pe-1">
        <span className="truncate font-mono text-caption-1-medium text-text-secondary">{lang || 'code'}</span>
        <Button size="xs" variant="secondary" className={QUIET} leadingIcon={copied ? RiCheckLine : RiFileCopyLine} onClick={copy}>
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </figcaption>
      <pre tabIndex={0} className="max-h-[360px] overflow-auto p-3 font-mono text-caption-1-regular"><code>{code}</code></pre>
    </figure>
  );
}

/** Links inside rendered Markdown are buttons the host validates. */
function followLink(event: React.MouseEvent) {
  const target = (event.target as HTMLElement).closest<HTMLElement>('[data-action]');
  if (target?.dataset.action === 'openUrl') send('openExternal', { url: target.dataset.url });
  if (target?.dataset.action === 'openFile') send('openFile', { filePath: target.dataset.path, line: target.dataset.line });
}

const MdHtmlBlock = memo(function MdHtmlBlock({ html }: { html: string }) {
  return <div className="contents" dangerouslySetInnerHTML={{ __html: html }} />;
});

const MdCodeBlock = memo(function MdCodeBlock({ lang, code }: { lang: string; code: string }) {
  return <CodeBlock lang={lang} code={code} />;
});

export const Markdown = memo(function Markdown({ text, muted, blockKey }: { text: string; muted?: boolean; blockKey?: string }) {
  const blocks = useMemo(() => markdown.blocks(text), [text]);
  return (
    <div className={cx('md flex w-full min-w-0 flex-col gap-2 break-words text-body-regular', muted ? 'text-text-secondary' : 'text-text-primary')} onClick={followLink}>
      {blocks.map((block, i) => (block.type === 'code'
        ? <MdCodeBlock key={`${blockKey || ''}:${i}:c:${block.code.length}`} lang={block.lang} code={block.code} />
        : <MdHtmlBlock key={`${blockKey || ''}:${i}:h:${block.html.length}`} html={block.html} />))}
    </div>
  );
});
