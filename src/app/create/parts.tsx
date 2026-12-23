import type { ComponentProps, ReactNode } from 'react'
import { cx } from '@/components/ui'

// Small pieces both steps use, and the plugin list, which is also in the creator tools.

export const fieldClass = (base: string, extra = '') => cx(base, 'h-12', extra)

/** One card of the form. The step's name is the page title, so its first card has no title of its own. */
export function Section({ id, title, text, children }: { id: string; title?: string; text?: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={title ? `${id}-title` : 'step-title'} className="rounded-card bg-surface p-5 sm:p-8">
      {title && <h2 id={`${id}-title`} className="text-[26px]">{title}</h2>}
      {text && <p className="mb-6 mt-1.5 max-w-xl text-ink-2">{text}</p>}
      {children}
    </section>
  )
}

export function BorrowedNote({ names, children }: { names: string[]; children: ReactNode }) {
  if (!names.length) return null
  return (
    <p role="note" className="mt-4 rounded-[18px] bg-sunken px-4 py-3 text-[15px] text-ink-2 dark:bg-line/50">
      <b className="font-semibold text-ink">{names.map((n) => `“${n}”`).join(' and ')} {names.length > 1 ? 'belong' : 'belongs'} to someone else.</b> {children}
    </p>
  )
}

export function Chevron({ open, className }: { open?: boolean; className?: string }) {
  return <svg viewBox="0 0 16 16" className={cx('size-4 shrink-0 transition-transform', open && 'rotate-180', className)} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m4 6 4 4 4-4" /></svg>
}

export function Select({ className, ...rest }: ComponentProps<'select'>) {
  return (
    <span className="relative block">
      <select {...rest} className={cx(className, 'cursor-pointer appearance-none truncate pr-10')} />
      <Chevron className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-ink-3" />
    </span>
  )
}

/** On or off, right away. The words next to it are the caller's: put it in a label, or name it with aria-labelledby. */
export function Switch({ className, ...rest }: Omit<ComponentProps<'input'>, 'type' | 'role'>) {
  return (
    <input type="checkbox" role="switch" {...rest}
      className={cx('relative h-7 w-12 shrink-0 cursor-pointer appearance-none rounded-full bg-ink-3 transition before:absolute before:left-1 before:top-1 before:size-5 before:rounded-full before:bg-surface before:transition-transform checked:bg-ink checked:before:translate-x-5 disabled:cursor-default disabled:opacity-40', className)} />
  )
}

const rowClass = '-mx-3 flex w-[calc(100%+24px)] items-center rounded-[20px] px-3 text-left transition hover:bg-sunken/70 dark:hover:bg-line/40'

/** One closed row of step 2: a title and what is set, in a sentence. */
export function PartRow({ id, title, text, bad, open, onToggle, children }: { id: string; title: string; text: string; bad: boolean; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <li>
      <button type="button" aria-expanded={open} aria-controls={open ? `${id}-panel` : undefined} data-problem={bad && !open ? '' : undefined} onClick={onToggle} className={cx(rowClass, 'gap-5 py-3.5')}>
        <span className="min-w-0 flex-1">
          <span className="block font-display text-xl font-semibold">{title}</span>
          <span className={cx('num mt-0.5 block', bad ? 'font-medium text-down' : 'text-ink-2')}>{bad ? 'Needs a fix' : text}</span>
        </span>
        <span className="flex shrink-0 items-center gap-2 text-[15px] font-semibold text-ink-2"><span className="hidden sm:inline">{open ? 'Close' : 'Edit'}</span><Chevron open={open} /></span>
      </button>
      {open && <div id={`${id}-panel`} className="pb-6 pt-1">{children}</div>}
    </li>
  )
}

/** One tier, item or pack spot inside an open row. */
export function Row({ title, detail, amount, under, open, onToggle, bad, children }: { title: string; detail: string; amount: string; under: string; open: boolean; onToggle: () => void; bad: boolean; children: ReactNode }) {
  return (
    <li className="py-0.5">
      <button type="button" aria-expanded={open} data-problem={bad && !open ? '' : undefined} onClick={onToggle} className={cx(rowClass, 'gap-4 py-2.5')}>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{title}</span>
          <span className={cx('line-clamp-2 text-sm', bad ? 'font-medium text-down' : 'text-ink-2')}>{bad ? 'Needs a fix' : detail}</span>
        </span>
        <span className="num shrink-0 text-right">
          <span className="block font-semibold">{amount}</span>
          <span className="block text-sm text-ink-2">{under}</span>
        </span>
        <Chevron open={open} className="text-ink-3" />
      </button>
      {open && <div className="grid gap-4 pb-6 pt-3 sm:grid-cols-6">{children}</div>}
    </li>
  )
}
