'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { cx } from '@/components/ui'

const SECTIONS = [
  { id: 'overview', name: 'Overview' },
  { id: 'rules', name: 'Rules' },
  // The address keeps its old name, because links to it are out there.
  { id: 'prizes', name: 'Earn' },
  { id: 'shop', name: 'Shop' },
  { id: 'build', name: 'Build' },
  { id: 'coin', name: 'Coin' },
] as const
export type SectionId = (typeof SECTIONS)[number]['id']
const isSection = (x: string): x is SectionId => SECTIONS.some((s) => s.id === x)

/** One section at a time, and the address says which, so a link can point at the prizes of a game. */
export function useSection(top: RefObject<HTMLElement | null>) {
  const [section, setSection] = useState<SectionId>('overview')
  /** Brings the start of the sections into view, but only when it is not on screen anyway. */
  const toStart = useCallback((to: SectionId) => requestAnimationFrame(() => {
    const at = top.current?.getBoundingClientRect().top ?? 0
    // The chart of the coin is one tall picture. Half of it is not in view.
    if (at < 0 || at > window.innerHeight * (to === 'coin' ? 0.2 : 0.75)) top.current?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }), [top])

  useEffect(() => {
    const read = () => {
      const wanted = location.hash.slice(1)
      if (!isSection(wanted)) return
      setSection(wanted)
      toStart(wanted)
    }
    read()
    window.addEventListener('hashchange', read)
    return () => window.removeEventListener('hashchange', read)
  }, [toStart])

  const go = useCallback((to: SectionId) => {
    setSection(to)
    // Not a step in the history: going back leaves the game, not the section.
    window.history.replaceState(null, '', to === 'overview' ? location.pathname + location.search : `#${to}`)
    toStart(to)
  }, [toStart])
  return [section, go] as const
}

/** The sections of a game. It stays at the top edge, and once the game is out of sight it brings a way back to it. */
export function PageNav({ section, onGo, live, building, children }: {
  section: SectionId
  onGo: (to: SectionId) => void
  /** An event is running. */ live: boolean
  building: boolean
  /** Shown at the end while the game is out of sight. */ children?: ReactNode
}) {
  const mark = useRef<HTMLDivElement>(null)
  const row = useRef<HTMLUListElement>(null)
  const [stuck, setStuck] = useState(false)
  useEffect(() => {
    // Below the window counts as seen, or a jump from above it to below it would go unnoticed.
    const o = new IntersectionObserver(([e]) => setStuck(!!e && !e.isIntersecting), { rootMargin: '0px 0px 100000px 0px' })
    if (mark.current) o.observe(mark.current)
    return () => o.disconnect()
  }, [])
  // On a narrow phone the chosen section can be outside the row.
  useEffect(() => {
    const el = row.current?.querySelector<HTMLElement>('[aria-current]')
    if (el && row.current) row.current.scrollTo({ left: el.offsetLeft - row.current.clientWidth / 2 + el.offsetWidth / 2 })
  }, [section])

  return (
    <>
      <div ref={mark} aria-hidden />
      <nav aria-label="About this game" className={cx('sticky top-0 z-20 -mx-5 flex h-16 items-center gap-4 bg-bg px-5 transition-shadow duration-200 sm:-mx-8 sm:px-8', stuck && 'shadow-[0_1px_0_var(--line)]')}>
        <ul ref={row} className="swipe relative -mx-1 min-w-0 flex-1 px-1 max-sm:justify-between sm:gap-2">
          {SECTIONS.map((s) => {
            const on = s.id === section
            const now = (s.id === 'prizes' && live) || (s.id === 'build' && building)
            return (
              <li key={s.id} className="shrink-0">
                <a href={`#${s.id}`} aria-current={on ? 'true' : undefined} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); onGo(s.id) }}
                  className={cx('relative flex h-11 items-center rounded-control px-2 text-[15px] font-semibold transition sm:px-4 sm:text-base', on ? 'bg-ink text-bg' : 'text-ink-2 hover:bg-sunken hover:text-ink')}>
                  {s.name}
                  {now && <><span aria-hidden className={cx('absolute right-0.5 top-2 size-1.5 rounded-full sm:right-1.5 sm:size-2', on ? 'bg-bg' : 'bg-up', s.id === 'build' && 'animate-working')} /><span className="sr-only">, {s.id === 'build' ? 'being worked on' : 'an event is on'}</span></>}
                </a>
              </li>
            )
          })}
        </ul>
        {stuck && <div className="flex shrink-0 animate-unfold items-center gap-2 max-lg:hidden">{children}</div>}
      </nav>
    </>
  )
}
