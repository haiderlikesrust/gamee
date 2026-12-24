'use client'

import { useEffect, useRef, useState } from 'react'
import { cx } from '@/components/ui'
import { POTS, type PotId } from '@/lib/types'
import { Stepper } from './fields'
import { PotIcon } from './icons'
import { filled, moveDivider, setPart, type Parts } from '@/lib/split'

export const POT_FILL: Record<PotId, string> = { prizes: 'bg-pot-prizes', events: 'bg-pot-events', build: 'bg-pot-build', burn: 'bg-pot-burn' }

/** The same bar, small and still. For plans and for the studio. */
export function MiniBar({ parts, className }: { parts: Partial<Parts<PotId>>; className?: string }) {
  return (
    <span aria-hidden className={cx('flex h-3 w-full gap-0.5 overflow-hidden rounded-full', className)}>
      {filled(parts as Parts<PotId>).map((p) => <span key={p} className={cx('h-full', POT_FILL[p])} style={{ width: `${parts[p]}%` }} />)}
    </span>
  )
}

/**
 * Divides one stream of money between the pots. The dividers of the bar can be dragged or moved with the arrow
 * keys, and every pot has buttons and a field. Whatever changes, the others make room.
 */
export function SplitBar<P extends PotId>({ label, parts, onChange, amount, column, small, focus }: {
  label: string; parts: Parts<P>; onChange: (next: Parts<P>) => void
  /** What a part of this many percent comes to. */ amount: (percent: number) => string
  /** What the amounts are of, for example "Of $1,000 traded". */ column: string
  /** The second bar on a page. */ small?: boolean
  /** It appeared because somebody asked for it. */ focus?: boolean
}) {
  const all = useRef<HTMLDivElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  useEffect(() => { if (focus) all.current?.focus() }, [focus])
  const [dragged, setDragged] = useState<number | null>(null)
  const grip = useRef<{ x: number; from: Parts<P> } | null>(null)
  // Going up and down with one pot always starts from the split before that pot was touched.
  const held = useRef<{ pot: P; from: Parts<P>; last: Parts<P> } | null>(null)
  const pots = Object.keys(parts) as P[]
  const shown = filled(parts)

  const setPot = (pot: P, to: number) => {
    if (!Number.isFinite(to)) return
    if (held.current?.pot !== pot || held.current.last !== parts) held.current = { pot, from: parts, last: parts }
    const next = setPart(held.current.from, pot, to, 'events' as P, 'prizes' as P)
    held.current.last = next
    onChange(next)
  }
  const move = (i: number, from: Parts<P>, by: number) => onChange(moveDivider(from, shown[i]!, shown[i + 1]!, by))

  return (
    <div ref={all} role="group" aria-label={label} tabIndex={-1} className="outline-none">
      <div ref={bar} className="relative select-none">
        <div className={cx('flex overflow-hidden', small ? 'h-14 rounded-[20px]' : 'h-20 rounded-[24px] sm:h-24')}>
          {pots.map((p) => {
            const v = parts[p]
            return (
              <div key={p} aria-hidden className={cx('@container relative flex min-w-0 flex-col justify-center overflow-hidden text-white', POT_FILL[p], v > 0 && p !== shown.at(-1) && 'border-r-2 border-surface', dragged === null && 'transition-[width] duration-300 ease-soft')} style={{ width: `${v}%` }}>
                {/* Only what really fits between two dividers. */}
                <span className="num hidden items-center justify-center gap-2 whitespace-nowrap @min-[46px]:flex @min-[130px]:justify-start @min-[130px]:px-4">
                  <PotIcon pot={p} className="size-5 shrink-0 @min-[72px]:hidden @min-[112px]:block @min-[130px]:size-6" />
                  <span className={cx('hidden font-display text-xl font-semibold @min-[72px]:inline', !small && '@min-[130px]:text-2xl sm:@min-[130px]:text-[28px]')}>{v}%</span>
                  {!small && <span className="hidden text-lg font-medium @min-[250px]:inline">{POTS[p].name.toLowerCase()}</span>}
                </span>
              </div>
            )
          })}
        </div>
        {shown.slice(0, -1).map((p, i) => {
          const at = shown.slice(0, i + 1).reduce((n, x) => n + parts[x], 0)
          const right = shown[i + 1]!
          const both = parts[p] + parts[right]
          return (
            <div key={`${p}-${right}`} role="slider" tabIndex={0} aria-label={`Between ${POTS[p].name} and ${POTS[right].name}`} aria-orientation="horizontal"
              aria-valuemin={0} aria-valuemax={both} aria-valuenow={parts[p]} aria-valuetext={`${POTS[p].name} ${parts[p]}%, ${POTS[right].name} ${parts[right]}%`}
              onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); grip.current = { x: e.clientX, from: parts }; setDragged(i) }}
              onPointerMove={(e) => { if (grip.current && bar.current) move(i, grip.current.from, ((e.clientX - grip.current.x) / bar.current.clientWidth) * 100) }}
              onPointerUp={() => { grip.current = null; setDragged(null) }} onPointerCancel={() => { grip.current = null; setDragged(null) }}
              onKeyDown={(e) => {
                const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10, Home: -100, End: 100 }[e.key]
                if (by === undefined) return
                e.preventDefault()
                move(i, parts, by * (e.shiftKey ? 5 : 1))
              }}
              className={cx('group absolute inset-y-0 z-10 flex w-11 -translate-x-1/2 cursor-ew-resize touch-none items-center justify-center outline-none', dragged === null && 'transition-[left] duration-300 ease-soft')} style={{ left: `${at}%` }}>
              <span className={cx('flex h-10 w-5 items-center justify-center gap-0.5 rounded-full bg-surface shadow-float outline-ink transition-transform duration-200 ease-soft group-focus-visible:outline-[2.5px] group-focus-visible:outline-offset-2 group-hover:scale-110', dragged === i && 'scale-115')}>
                <span className="h-4 w-0.5 rounded-full bg-ink-3" /><span className="h-4 w-0.5 rounded-full bg-ink-3" />
              </span>
            </div>
          )
        })}
      </div>

      <div className="num mt-6 grid grid-cols-[40px_minmax(0,1fr)_auto] gap-x-3 sm:grid-cols-[40px_minmax(0,1fr)_auto_minmax(112px,auto)] sm:gap-x-5">
        <p aria-hidden className="col-span-full mb-1 text-right text-[15px] text-ink-3 max-sm:hidden">{column}</p>
        {pots.map((p) => (
          <div key={p} role="group" aria-label={POTS[p].name} className="col-span-full grid grid-cols-subgrid items-center gap-y-1 py-2">
            <span className={cx('grid size-10 place-items-center rounded-[14px] transition-colors duration-300', parts[p] ? `${POT_FILL[p]} text-white` : 'bg-sunken text-ink-3 dark:bg-line/60')}><PotIcon pot={p} /></span>
            <span className="min-w-0 text-lg font-semibold leading-tight">{POTS[p].name}{!small && <span className="block text-[15px] font-normal leading-snug text-ink-2 max-sm:hidden">{POTS[p].blurb}</span>}
              <span className="block text-[15px] font-normal text-ink-2 sm:hidden">{amount(parts[p])}</span>
            </span>
            <Stepper label={`${POTS[p].name}, percent`} suffix="%" value={parts[p]} min={0} max={100} step={5} onChange={(n) => setPot(p, n)} className="w-[136px] min-[400px]:w-[164px]" />
            <span className={cx('whitespace-nowrap text-right font-display text-xl font-semibold max-sm:hidden', !parts[p] && 'text-ink-3')}>{amount(parts[p])}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
