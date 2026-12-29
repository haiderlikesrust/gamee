'use client'

import { useLayoutEffect, useMemo, useRef, type ComponentProps, type Ref } from 'react'
import { cx } from '@/components/ui'
import type { Mark } from '@/lib/stage'

/** The letters on both layers have to stand at the same place, so both are drawn with exactly this. */
const LETTERS = 'm-0 block w-full whitespace-pre-wrap border-0 p-0 text-[19px] leading-[1.45] tracking-normal [overflow-wrap:break-word] sm:text-[21px]'

/**
 * An ordinary text field. The marks are drawn on a second layer behind it that nobody can touch and that no screen
 * reader hears, so the caret, a selection, paste, undo and a phone's own keyboard stay what the browser makes of them.
 */
export function MarkedText({ value, marks, box, className, ...rest }: Omit<ComponentProps<'textarea'>, 'value'> & { value: string; marks: Mark[]; box: Ref<HTMLTextAreaElement> }) {
  const behind = useRef<HTMLDivElement>(null), own = useRef<HTMLTextAreaElement | null>(null)
  const parts = useMemo(() => {
    const out: { text: string; on: boolean }[] = []
    let at = 0
    for (const { from, to } of marks) {
      if (from < at || to > value.length) continue
      if (from > at) out.push({ text: value.slice(at, from), on: false })
      out.push({ text: value.slice(from, to), on: true })
      at = to
    }
    // The last empty line has no height in a block, and the field shows it.
    return [...out, { text: `${value.slice(at)}\u200b`, on: false }]
  }, [value, marks])

  // As high as its text, up to its largest height. Then it scrolls, and the marks with it.
  useLayoutEffect(() => {
    const t = own.current
    if (!t) return
    const follow = () => { if (behind.current) behind.current.scrollTop = t.scrollTop }
    // Measuring makes it low for a moment, and that moves what is scrolled.
    const fit = () => { const top = t.scrollTop; t.style.height = 'auto'; t.style.height = `${t.scrollHeight}px`; t.scrollTop = top; follow() }
    fit()
    // The browser brings the caret into sight afterwards, without always saying so.
    const later = requestAnimationFrame(follow)
    let width = t.offsetWidth
    const size = new ResizeObserver(() => { if (t.offsetWidth !== width) { width = t.offsetWidth; fit() } })
    size.observe(t)
    return () => { size.disconnect(); cancelAnimationFrame(later) }
  }, [value])

  return (
    <div className={cx('relative', className)}>
      <div ref={behind} aria-hidden className={cx(LETTERS, 'pointer-events-none absolute inset-0 select-none overflow-hidden text-transparent supports-[-webkit-touch-callout:none]:px-[3px]')}>
        {parts.map((p, i) => (p.on ? <mark key={i} className="stage-mark rounded-[7px] text-transparent">{p.text}</mark> : <span key={i}>{p.text}</span>))}
      </div>
      <textarea {...rest} ref={(t) => { own.current = t; if (typeof box === 'function') box(t); else if (box) box.current = t }} value={value} rows={1}
        onScroll={(e) => { if (behind.current) behind.current.scrollTop = e.currentTarget.scrollTop }}
        className={cx(LETTERS, 'relative max-h-[138px] min-h-[1.45em] resize-none overflow-y-auto rounded-none bg-transparent text-ink outline-none [scrollbar-width:none] sm:max-h-[182px] [&::-webkit-scrollbar]:hidden')} />
    </div>
  )
}
