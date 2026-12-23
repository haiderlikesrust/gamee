'use client'

import { useEffect, useRef, type ReactNode } from 'react'
import { cx } from '@/components/ui'
import { useDesk } from './context'
import { Chevron, TextButton } from './fields'
import { BinIcon, PlusIcon } from './icons'

// A contest, an item, a tier, a group: closed it is what players will read, open it is its fields.

export function Entry({ id, at, name, text, full, mark, aside, children, onRemove, removeLabel, locked }: {
  id: string
  /** Where its problems are, for example "items.<id>". */ at: string
  name: string; text: ReactNode; /** All of it, once it is open. */ full?: ReactNode
  /** A small picture in front. */ mark?: ReactNode
  /** A price or a number at the end. */ aside?: ReactNode
  children: ReactNode; onRemove?: () => void; removeLabel?: string; /** Said instead of the button. */ locked?: string
}) {
  const { row, added, openRow, problems } = useDesk()
  const open = row === id
  const bad = problems(at).length > 0 && !open
  const box = useRef<HTMLLIElement>(null)
  const unnamed = useRef(!name.trim())
  const isNew = added === id
  useEffect(() => {
    if (!open) return
    // A new one starts below the fold on a phone.
    box.current?.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    // Without a name that is the first thing to type, unless it would push a keyboard over half of the screen.
    if (isNew) box.current?.querySelector<HTMLElement>(unnamed.current && matchMedia('(pointer: fine)').matches ? 'input' : 'button')?.focus({ preventScroll: true })
  }, [open, isNew])
  return (
    <li ref={box} className={cx('scroll-my-24 rounded-[22px] transition-colors duration-200', open ? 'bg-bg dark:bg-bg/60' : 'bg-sunken hover:bg-line/70 dark:bg-line/40 dark:hover:bg-line/70')}>
      <button type="button" aria-expanded={open} data-problem={bad ? '' : undefined} onClick={() => openRow(open ? null : id)} className="flex w-full items-center gap-4 rounded-[22px] px-4 py-4 text-left sm:px-5">
        {mark}
        <span className="min-w-0 flex-1">
          <span className={cx('block text-lg font-semibold leading-snug', !name.trim() && 'text-ink-3')}>{name.trim() || 'No name yet'}</span>
          <span className={cx('num mt-0.5 block text-[15px] leading-relaxed', bad ? 'font-medium text-down' : 'text-ink-2')}>{bad ? 'Needs a fix' : (open && full) || text}</span>
          {aside && <span className="mt-2 block text-left! *:text-left! sm:hidden">{aside}</span>}
        </span>
        {aside && <span className="shrink-0 max-sm:hidden">{aside}</span>}
        <Chevron open={open} className="size-5 text-ink-3" />
      </button>
      {open && (
        <div className="animate-unfold px-4 pb-5 pt-1 sm:px-5 sm:pb-6">
          {children}
          {onRemove && <TextButton className="mt-5" onClick={() => { openRow(null); onRemove() }}><BinIcon />{removeLabel ?? 'Remove'}</TextButton>}
          {locked && <p className="mt-5 text-[15px] text-ink-3">{locked}</p>}
        </div>
      )}
    </li>
  )
}

/** A real example somebody can take as it is. */
export function Example({ name, text, onTake, mark }: { name: string; text: ReactNode; onTake: () => void; mark?: ReactNode }) {
  return (
    <button type="button" onClick={onTake} className="group flex w-full items-center gap-4 rounded-[22px] border-2 border-dashed border-line px-4 py-3.5 text-left transition hover:border-ink-3 hover:bg-sunken/60 sm:px-5 dark:hover:bg-line/40">
      {mark}
      <span className="min-w-0 flex-1"><span className="block font-semibold">{name}</span><span className="num mt-0.5 block text-[15px] leading-relaxed text-ink-2">{text}</span></span>
      <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-sunken text-ink-2 transition group-hover:bg-ink group-hover:text-bg dark:bg-line/60"><PlusIcon className="size-5" /></span>
    </button>
  )
}

/** They look like rows of the game, so it is said that they are not in it. */
export const Examples = ({ children, title = 'Examples. None of this is in your game yet.' }: { children: ReactNode; title?: string }) => (
  <div>
    <p className="mb-2.5 text-[15px] font-semibold text-ink-2">{title}</p>
    <div className="space-y-2">{children}</div>
  </div>
)

/** A part of a chapter: one question or name, a sentence, and what belongs to it. */
export function Part({ title, text, children, id }: { title: ReactNode; text?: ReactNode; children?: ReactNode; id?: string }) {
  return (
    <section id={id} className="mt-12 first:mt-0">
      <h3 className="text-[22px] leading-snug tracking-[-0.015em] sm:text-2xl">{title}</h3>
      {text && <p className="mt-1.5 max-w-[64ch] text-pretty text-ink-2">{text}</p>}
      {children && <div className="mt-5">{children}</div>}
    </section>
  )
}

/** Adds one more, or says why not. */
export function AddButton({ children, full, onClick }: { children: ReactNode; full?: string | null; onClick: () => void }) {
  if (full) return <p className="mt-3 text-[15px] text-ink-3">{full}</p>
  return <button type="button" onClick={onClick} className="mt-3 inline-flex min-h-12 items-center gap-2 rounded-control bg-sunken px-5 font-semibold transition hover:bg-line active:scale-[0.98] dark:bg-line/60 dark:hover:bg-line"><PlusIcon />{children}</button>
}
