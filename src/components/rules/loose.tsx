'use client'

import { useEffect, useRef, type ReactNode } from 'react'
import { cx } from '@/components/ui'
import type { Loose } from '@/lib/brief'
import { TextButton } from './fields'

/**
 * What the description says about coins, and nothing was made of it. It is said back in their own words, with one
 * press to make a rule of it and one to say that nothing is meant. No launch waits for it.
 */
export function LooseLines({ lines, onMake, onNothing, start, full, label = 'Not set yet', children, className }: {
  lines: Loose[]; /** Null when no rule fits in any more. */ onMake: ((line: Loose, from: HTMLElement) => void) | null; onNothing: (words: string) => void
  /** The words they pressed on the page before this one. */ start?: string | null
  full?: string; label?: string; /** Rows of the same list that come first. */ children?: ReactNode; className?: string
}) {
  const list = useRef<HTMLUListElement>(null)
  const make = useRef(onMake)
  make.current = onMake
  useEffect(() => {
    if (!start) return
    // The step has just opened, and it goes to its top first.
    const t = setTimeout(() => {
      const at = lines.findIndex((l) => l.words === start), button = list.current?.querySelectorAll<HTMLElement>('[data-make]')[at]
      if (!button) return
      button.scrollIntoView({ block: 'nearest' })
      make.current?.(lines[at]!, button)
    }, 80)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the step opens
  }, [start])
  if (!lines.length && !children) return null
  return (
    <ul ref={list} tabIndex={-1} aria-label={label} className={cx('divide-y divide-line outline-none', className)}>
      {children}
      {lines.map((l) => (
        <li key={l.words} className="flex flex-wrap items-center gap-x-6 py-1.5">
          <p className="min-w-0 flex-1 basis-60 text-pretty leading-snug text-ink-2 [overflow-wrap:anywhere]">Nobody earns anything for <b className="font-semibold text-ink">“{l.words}”</b> yet.</p>
          <span className="flex flex-wrap gap-x-8">
            {onMake && <TextButton data-make aria-label={`Make a rule from: ${l.words}`} onClick={(e) => onMake(l, e.currentTarget)}>Make a rule</TextButton>}
            <TextButton className="text-ink-3!" aria-label={`This is not meant as a payment: ${l.words}`} onClick={() => { onNothing(l.words); requestAnimationFrame(() => list.current?.focus({ preventScroll: true })) }}>Not meant that way</TextButton>
          </span>
        </li>
      ))}
      {!onMake && full && <li className="py-2 text-[15px] text-ink-3">{full}</li>}
    </ul>
  )
}
