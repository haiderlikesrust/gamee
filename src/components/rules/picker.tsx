'use client'

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { cx } from '@/components/ui'
import { CloseIcon, PenIcon, SearchIcon, TickIcon } from './icons'
import type { Option } from './rule-parts'

/** A small window that grows out of what was pressed. On a phone it comes up from the bottom, where the thumb is. */
export function Picker({ anchor, title, onClose, children, width = 420 }: { anchor: HTMLElement | null; title: string; onClose: () => void; children: ReactNode; width?: number }) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const d = ref.current
    if (!d) return
    d.showModal()
    return () => { d.close(); anchor?.focus({ preventScroll: true }) }
  }, [anchor])

  // What is set right now comes before everything it could be instead. A phone would answer with its keyboard.
  useEffect(() => { if (matchMedia('(pointer: fine)').matches) ref.current?.querySelector<HTMLElement>('form input, form textarea, form select')?.focus() }, [])

  // Next to the part it belongs to, and wherever there is room for it.
  useLayoutEffect(() => {
    const d = ref.current
    if (!d || !anchor) return
    const place = () => {
      if (innerWidth < 640) return void d.removeAttribute('style')
      const a = anchor.getBoundingClientRect()
      const h = d.offsetHeight
      const below = a.bottom + 8 + h <= innerHeight - 12
      const above = a.top - 8 - h >= 12
      d.style.left = `${Math.max(12, Math.min(a.left, innerWidth - width - 12))}px`
      d.style.top = `${scrollY + (below || !above ? Math.min(a.bottom + 8, Math.max(12, innerHeight - h - 12)) : a.top - 8 - h)}px`
      d.style.width = `${width}px`
    }
    place()
    const watch = new ResizeObserver(place)
    watch.observe(d)
    window.addEventListener('resize', place)
    return () => { watch.disconnect(); window.removeEventListener('resize', place) }
  }, [anchor, width])

  return (
    <dialog ref={ref} aria-label={title} onClose={() => { if (!ref.current?.open) onClose() }} onClick={(e) => e.target === ref.current && onClose()}
      className="m-0 max-w-none overflow-hidden bg-surface p-0 text-left text-base font-normal text-ink shadow-float outline-1 outline-line max-sm:fixed max-sm:top-auto max-sm:bottom-0 max-sm:max-h-[84dvh] max-sm:w-full max-sm:rounded-t-[32px] max-sm:backdrop:bg-ink/30 sm:absolute sm:rounded-[24px] sm:backdrop:bg-transparent open:animate-unfold max-sm:open:animate-sheet-in dark:bg-sunken dark:max-sm:backdrop:bg-black/60">
      <div className="flex max-h-[84dvh] flex-col sm:max-h-[min(560px,calc(100dvh-24px))]">
        <div className="flex items-center justify-between gap-4 px-5 pt-4">
          <h4 className="font-sans! text-[15px]! font-semibold! tracking-normal! text-ink-2">{title}</h4>
          <button type="button" aria-label="Close" onClick={onClose} className="-mr-2 grid size-11 place-items-center rounded-full text-ink-3 hover:text-ink"><CloseIcon /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
      </div>
    </dialog>
  )
}

/** The fields of what is picked right now, above everything it could be instead. */
export const PickerFields = ({ children, onDone }: { children: ReactNode; onDone: () => void }) => (
  <form className="space-y-4 px-5 pb-5 pt-2" onSubmit={(e) => { e.preventDefault(); onDone() }}>
    {children}
    <button type="submit" className="h-11 w-full rounded-control bg-ink font-semibold text-bg transition active:scale-[0.98]">Done</button>
  </form>
)

/**
 * A list with search. The arrow keys move, Enter picks. Your own words always come last,
 * and what was typed into the search goes along with them.
 */
export function OptionList({ label, options, value, onPick, search, words, footer }: {
  label: string; options: Option[]; value: string | null; onPick: (id: string, typed: string) => void
  /** What stands in the empty search field. Leave it out for a short list. */ search?: string
  /** The name of the entry for the creator's own words. */ words?: string
  footer?: ReactNode
}) {
  const id = useId()
  const [query, setQuery] = useState('')
  const [at, setAt] = useState(0)
  const list = useRef<HTMLUListElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const keyed = useRef(false)
  const shown = useMemo(() => {
    const parts = query.toLowerCase().split(/\s+/).filter(Boolean)
    const hits = options.filter((o) => parts.every((p) => o.name.toLowerCase().includes(p)))
    return [...hits, ...(words ? [{ id: 'words', name: words, group: '' }] : [])] as Option[]
  }, [options, query, words])

  // A keyboard that covers half a phone is not what somebody wants who only taps.
  useEffect(() => { if (search && matchMedia('(pointer: fine)').matches) input.current?.focus() }, [search])
  useEffect(() => { setAt(Math.max(0, query ? shown.findIndex((o) => !o.off) : shown.findIndex((o) => o.id === value))) }, [query, value, shown])
  useEffect(() => { if (keyed.current) list.current?.querySelector(`[data-at="${at}"]`)?.scrollIntoView({ block: 'nearest' }) }, [at])

  // The fields of what was picked are above the list, so that is where it goes back to. Otherwise nobody would see them.
  const pick = (o: Option | undefined) => { if (o && !o.off) { onPick(o.id, query.trim()); requestAnimationFrame(() => box.current?.parentElement?.scrollTo({ top: 0 })) } }
  const onKeyDown = (e: React.KeyboardEvent) => {
    keyed.current = true
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setAt((n) => (n + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length) }
    if (e.key === 'Home' && !query) setAt(0)
    if (e.key === 'End' && !query) setAt(shown.length - 1)
    if (e.key === 'Enter' || (e.key === ' ' && !search)) { e.preventDefault(); pick(shown[at]) }
  }
  return (
    <div ref={box} onKeyDown={onKeyDown}>
      {search && (
        <div className="sticky top-0 z-10 bg-surface px-5 pb-2 pt-1 dark:bg-sunken">
          <SearchIcon className="pointer-events-none absolute left-9 top-[18px] size-5 text-ink-3" />
          <input ref={input} role="combobox" aria-expanded aria-controls={id} aria-activedescendant={`${id}-${at}`} aria-label={`Search, ${label}`} placeholder={search} value={query} autoComplete="off" onChange={(e) => setQuery(e.target.value)}
            className="h-12 w-full rounded-control bg-sunken pl-11 pr-4 outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ink dark:bg-line/60" />
        </div>
      )}
      <ul ref={list} id={id} role="listbox" aria-label={label} tabIndex={search ? -1 : 0} aria-activedescendant={search ? undefined : `${id}-${at}`} className="px-2.5 pb-3 outline-none">
        {shown.map((o, i) => {
          const first = o.group && o.group !== shown[i - 1]?.group
          const own = o.id === 'words'
          return (
            <li key={o.id} role="presentation" className={cx(own && 'mt-2 border-t border-line pt-2')}>
              {first && <p role="presentation" className="px-3 pb-1 pt-3 text-[13px] font-semibold text-ink-3">{o.group}</p>}
              <div id={`${id}-${i}`} data-at={i} role="option" aria-selected={o.id === value} aria-disabled={o.off ? true : undefined} onClick={() => pick(o)} onPointerMove={() => { keyed.current = false; setAt(i) }}
                className={cx('flex min-h-12 items-center gap-3 rounded-[14px] px-3 py-2 leading-snug', o.off ? 'text-ink-3' : 'cursor-pointer', i === at && 'bg-sunken dark:bg-line')}>
                {own && <PenIcon className="size-5 shrink-0 text-ink-2" />}
                <span className="min-w-0 flex-1"><span className={cx('block', own && 'font-semibold')}>{own && query.trim() ? `“${query.trim()}”` : o.name}</span>
                  {(o.off || own) && <span className="block text-sm text-ink-3">{o.off ?? 'The AI builds it into your game.'}</span>}
                </span>
                {o.id === value && <TickIcon className="size-5 shrink-0" />}
              </div>
            </li>
          )
        })}
        {shown.length === (words ? 1 : 0) && query && !words && <li role="presentation" className="px-3 py-3 text-ink-2">Nothing like that.</li>}
      </ul>
      {footer}
    </div>
  )
}
