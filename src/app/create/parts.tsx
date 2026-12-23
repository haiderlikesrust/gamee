import type { ReactNode } from 'react'
import { cx } from '@/components/ui'

// Small pieces the steps share.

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

export function BorrowedNote({ names, children, className }: { names: string[]; children: ReactNode; className?: string }) {
  if (!names.length) return null
  return (
    <p role="note" className={cx('mt-4 rounded-[18px] bg-sunken px-4 py-3 text-[15px] text-ink-2 dark:bg-line/50', className)}>
      <b className="font-semibold text-ink">{names.map((n) => `“${n}”`).join(' and ')} {names.length > 1 ? 'belong' : 'belongs'} to someone else.</b> {children}
    </p>
  )
}
