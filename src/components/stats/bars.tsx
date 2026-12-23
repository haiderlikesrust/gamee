'use client'

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { cx } from '@/components/ui'
import type { Step } from '@/lib/server/stats'
import { ticks } from '../game/chart-math'
import { axisTime, barTime } from './words'

const HEIGHT = 196
const PAD = { top: 10, bottom: 28, side: 56 }
/** With fewer bars there is nothing to compare, and the number above says it all. */
export const ENOUGH = 3

export interface BarsProps {
  title: string
  /** What the number at the top is about, and what stands next to it. */
  value: string
  line: ReactNode
  /** One line that says how it is counted. */
  how: ReactNode
  step: Step
  starts: number[]
  bars: number[]
  /** Hours in each bar that nobody recorded. */
  gaps?: number[]
  /** To the last cent, for one bar. */
  exact: (n: number) => string
  /** Short, for the axis. */
  short: (n: number) => string
  /** Only whole numbers make sense. */
  whole?: boolean
  /** The coins themselves. Everything else is grey. */
  coin?: boolean
  /** When every bar is empty. */
  empty: string
  /** Instead of the chart, when this one has fewer bars than the others. */
  soon?: string
  /** Everybody can have the numbers as a table. Otherwise only a screen reader gets it. */
  table: boolean
  stale: boolean
}

/** One number, and how it came about over time. Pointing at a bar puts its value and its time in the place of the number. */
export function Bars(p: BarsProps) {
  const { step, starts, bars, gaps } = p
  const id = useId()
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [at, setAt] = useState<number | null>(null)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => e && setWidth(Math.floor(e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // A finger leaves the glass before anybody has read the number, so it stays until the next touch somewhere else.
  const reading = at !== null
  useEffect(() => {
    if (!reading) return
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) setAt(null) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [reading])

  const last = bars.length - 1
  const enough = bars.length >= ENOUGH
  const some = bars.some((n) => n > 0)
  const chart = useMemo(() => {
    if (width < 60 || !enough) return null
    const top = Math.max(...bars) * 1.04 || 1
    const slot = (width - PAD.side) / bars.length
    const thick = Math.max(2, Math.min(24, slot - Math.max(2, slot * 0.22)))
    const floor = HEIGHT - PAD.bottom
    const y = (v: number) => floor - (v / top) * (floor - PAD.top)
    // Two to four lines, whatever the numbers are.
    const apart = ticks(0, top * 0.75)[1] ?? top
    return {
      slot, thick, floor, y, grid: some ? Array.from({ length: Math.floor(top / apart) }, (_, i) => (i + 1) * apart).filter((v) => !p.whole || Number.isInteger(v)) : [],
      x: (i: number) => i * slot + (slot - thick) / 2,
    }
  }, [width, bars, enough, some, p.whole])

  const on = at === null || !chart ? null : Math.min(at, last)
  const so = (i: number) => `${barTime(step, starts[i]!)}${i === last ? ', so far' : ''}`

  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (!chart) return
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left
    setAt(Math.min(Math.max(Math.floor(px / chart.slot), 0), last))
  }
  const key = (e: KeyboardEvent) => {
    const from = on ?? last, jump = Math.max(1, Math.round(last / 6))
    const to: Record<string, number | null> = {
      ArrowLeft: from - 1, ArrowDown: from - 1, ArrowRight: from + 1, ArrowUp: from + 1, PageDown: from - jump, PageUp: from + jump, Home: 0, End: last, Escape: null,
    }
    if (!(e.key in to)) return
    e.preventDefault()
    const next = to[e.key]!
    setAt(next === null ? null : Math.min(Math.max(next, 0), last))
  }

  /** Rounded at the end that says something, square where it stands. */
  const shape = (i: number) => {
    const { x, y, thick: w, floor } = chart!
    const h = Math.max(floor - y(bars[i]!), 2), r = Math.min(4, w / 2, h), l = x(i)
    return `M${l} ${floor}v${-(h - r)}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}v${h - r}z`
  }

  // Newest first, because that is what somebody looks for in a list. Times differ from place to place, so only the browser writes them.
  const table = width > 0 && enough && (
    <table className="num w-full text-[15px]">
      <caption className="sr-only">{p.title}, by time. The newest is first.</caption>
      <thead className="text-left text-[13px] text-ink-3"><tr><th scope="col" className="pb-1.5 font-normal">When</th><th scope="col" className="pb-1.5 text-right font-normal">{p.title}</th></tr></thead>
      <tbody>
        {starts.map((_, k) => last - k).map((i) => (
          <tr key={starts[i]} className="border-t border-line"><th scope="row" className="py-1.5 pr-4 text-left font-normal text-ink-2">{so(i)}{gaps?.[i] ? ', not recorded all the time' : ''}</th><td className="py-1.5 text-right font-medium">{p.exact(bars[i]!)}</td></tr>
        ))}
      </tbody>
    </table>
  )

  return (
    <section aria-labelledby={`${id}t`} className="flex min-w-0 flex-col rounded-card bg-surface p-5 sm:p-7">
      <h2 id={`${id}t`} className="font-sans! text-[15px] font-medium! tracking-normal! text-ink-2">{p.title}</h2>
      <p className="mt-1 font-display text-[40px] font-semibold leading-tight tracking-[-0.02em]">{on === null ? p.value : p.exact(bars[on]!)}</p>
      <p className="min-h-6 text-[15px] text-ink-2">{on === null ? p.line : so(on)}</p>

      <div ref={box} className={cx('relative transition-opacity', (enough || p.soon) && 'mt-5', p.stale && 'opacity-50')} style={enough ? { height: HEIGHT } : undefined}>
        {p.table && table ? <div role="region" aria-labelledby={`${id}t`} tabIndex={0} className="absolute inset-0 overflow-y-auto pr-3">{table}</div> : table && <div className="sr-only">{table}</div>}
        {/* So that a cut row says that there is more. */}
        {p.table && bars.length > 5 && <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-9 bg-linear-to-t from-surface to-transparent" />}
        {!enough && p.soon && <p className="rounded-2xl bg-sunken px-5 py-4 text-[15px] text-ink-2 dark:bg-line/40">{p.soon}</p>}
        {chart && !p.table && (
          <div role="slider" tabIndex={0} aria-label={`${p.title} over time. Use the arrow keys to read the bars.`} aria-valuemin={0} aria-valuemax={last} aria-valuenow={on ?? last} aria-valuetext={`${p.exact(bars[on ?? last]!)}, ${so(on ?? last)}`}
            onPointerMove={move} onPointerDown={move} onPointerLeave={(e) => { if (e.pointerType === 'mouse') setAt(null) }} onBlur={() => setAt(null)} onKeyDown={key} className="absolute inset-0 cursor-crosshair rounded-xl [touch-action:pan-y]">
            <svg width={width} height={HEIGHT} className="block" aria-hidden>
              {gaps?.map((n, i) => n > 0 && <rect key={starts[i]} x={i * chart.slot} y={PAD.top} width={chart.slot} height={chart.floor - PAD.top} fill="var(--line)" fillOpacity="0.55" />)}
              {chart.grid.map((v) => (
                <g key={v}>
                  <line x1="0" x2={width - PAD.side + 6} y1={chart.y(v)} y2={chart.y(v)} stroke="var(--line)" strokeWidth="1" />
                  <text x={width} y={chart.y(v) + 4} textAnchor="end" fontSize="13" fill="var(--ink-3)" className="num">{p.short(v)}</text>
                </g>
              ))}
              {on !== null && <rect x={on * chart.slot} y={PAD.top} width={chart.slot} height={chart.floor - PAD.top} rx="4" fill="var(--ink)" fillOpacity="0.07" />}
              {bars.map((v, i) => v > 0 && (
                // The one that is still going is paler, because it is not finished.
                <path key={starts[i]} d={shape(i)} fill={on === i ? 'var(--ink)' : p.coin ? 'var(--stats-coin)' : 'var(--stats-bar)'} fillOpacity={i === last && on !== i ? 0.55 : 1} />
              ))}
              <line x1="0" x2={width - PAD.side + 6} y1={chart.floor + 0.5} y2={chart.floor + 0.5} stroke="var(--ink-3)" strokeOpacity="0.5" strokeWidth="1" />
              <text x="0" y={HEIGHT - 6} fontSize="13" fill="var(--ink-3)" className="num">{axisTime(step, starts[0]!)}</text>
              {bars.length > 6 && <text x={(Math.floor(bars.length / 2) + 0.5) * chart.slot} y={HEIGHT - 6} textAnchor="middle" fontSize="13" fill="var(--ink-3)" className="num">{axisTime(step, starts[Math.floor(bars.length / 2)]!)}</text>}
              <text x={width - PAD.side + 6} y={HEIGHT - 6} textAnchor="end" fontSize="13" fill="var(--ink-3)">Now</text>
            </svg>
            {!some && <p className="absolute inset-x-0 top-16 text-center text-[15px] text-ink-3" style={{ paddingRight: PAD.side }}>{p.empty}</p>}
          </div>
        )}
      </div>
      <p className="mt-4 text-[13px] leading-snug text-ink-3">{p.how}</p>
    </section>
  )
}
