'use client'

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { Button, cx, Tabs } from '@/components/ui'
import { useApi } from '@/lib/client'

type Range = '1h' | '1d' | '1w' | 'all'
const RANGES: { id: Range; label: string }[] = [{ id: '1h', label: '1h' }, { id: '1d', label: '1d' }, { id: '1w', label: '1w' }, { id: 'all', label: 'All' }]
const SPOKEN: Record<Range, string> = { '1h': 'the last hour', '1d': 'the last day', '1w': 'the last week', all: 'all time' }

const MIN_HEIGHT = 260
const PAD = { top: 12, right: 62, bottom: 28, left: 2 }

const compactUsd = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 })
const money = (n: number) => (n >= 1_000_000 ? `$${compactUsd.format(n)}` : `$${n.toLocaleString('en-US', { maximumFractionDigits: n < 10 ? 2 : 0 })}`)
const exact = (n: number) => `$${n.toLocaleString('en-US', { maximumFractionDigits: n < 100 ? 2 : 0 })}`

function when(ts: number, spanMs: number) {
  const d = new Date(ts)
  if (spanMs < 36 * 3600_000) return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  if (spanMs < 8 * 86_400_000) return d.toLocaleString('en-US', { weekday: 'short', hour: 'numeric' })
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

/** Two or three round numbers inside the range. */
function ticks(lo: number, hi: number) {
  const raw = (hi - lo) / 3
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw
  const out: number[] = []
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) out.push(v)
  return out
}

/** Fills the height of its parent, never shorter than MIN_HEIGHT. */
export function PriceChart({ slug, symbol, marketCapUsd, change24h, every }: { slug: string; symbol: string; marketCapUsd: number; change24h: number | null; every: number }) {
  const [range, setRange] = useState<Range>('1d')
  const { data, error, refresh } = useApi<{ points: [number, number][] }>(`/api/games/${slug}/prices?range=${range}`, { every })
  const box = useRef<HTMLDivElement>(null)
  const [{ width, height }, setSize] = useState({ width: 0, height: MIN_HEIGHT })
  const [at, setAt] = useState<number | null>(null)

  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => e && setSize({ width: Math.floor(e.contentRect.width), height: Math.floor(e.contentRect.height) }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Changing the range keeps the old line on screen, dimmed, until the new one arrives.
  const [held, setHeld] = useState<[number, number][]>()
  useEffect(() => { if (data) setHeld(data.points) }, [data])
  const points = data?.points ?? held
  const chart = useMemo(() => {
    if (!points || points.length < 2 || width < 60) return null
    const t0 = points[0]![0]
    const t1 = points[points.length - 1]![0]
    let lo = Infinity, hi = -Infinity
    for (const [, v] of points) { lo = Math.min(lo, v); hi = Math.max(hi, v) }
    const room = Math.max((hi - lo) * 0.12, hi * 0.01)
    const y0 = Math.max(0, lo - room), y1 = hi + room
    const x = (t: number) => PAD.left + ((t - t0) / Math.max(t1 - t0, 1)) * (width - PAD.left - PAD.right)
    const y = (v: number) => PAD.top + (1 - (v - y0) / (y1 - y0)) * (height - PAD.top - PAD.bottom)
    const line = points.map(([t, v], i) => `${i ? 'L' : 'M'}${x(t).toFixed(1)} ${y(v).toFixed(1)}`).join('')
    return { t0, t1, lo, hi, x, y, line, area: `${line}V${height - PAD.bottom}H${x(t0)}Z`, grid: ticks(y0, y1) }
  }, [points, width, height])

  const last = (points?.length ?? 0) - 1
  const index = at === null ? null : Math.min(at, last)
  const point = index !== null && index >= 0 ? points![index]! : null
  const spanMs = chart ? chart.t1 - chart.t0 : 0

  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (!chart || !points) return
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left
    let best = 0, gap = Infinity
    points.forEach(([t], i) => { const d = Math.abs(chart.x(t) - px); if (d < gap) { gap = d; best = i } })
    setAt(best)
  }
  const key = (e: KeyboardEvent) => {
    if (last < 1) return
    const from = index ?? last
    const jump = Math.max(1, Math.round(last / 10))
    const to: Record<string, number | null> = {
      ArrowLeft: from - 1, ArrowDown: from - 1, ArrowRight: from + 1, ArrowUp: from + 1, PageDown: from - jump, PageUp: from + jump, Home: 0, End: last, Escape: null,
    }
    if (!(e.key in to)) return
    e.preventDefault()
    const next = to[e.key]!
    setAt(next === null ? null : Math.min(Math.max(next, 0), last))
  }

  const shown = point ? point[1] : marketCapUsd
  const change = point ? null : change24h

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-[13px] text-ink-3">{symbol} market cap</div>
          <div className="num font-display text-[34px] font-semibold leading-tight">{exact(shown)}</div>
          <div className="num h-5 text-[13px] text-ink-2">
            {point ? new Date(point[0]).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
              : change !== null ? <span className={change >= 0 ? 'text-up' : 'text-down'}>{change >= 0 ? 'Up' : 'Down'} {Math.abs(change).toFixed(1)}% in 24 hours</span> : 'Live now'}
          </div>
        </div>
        <Tabs label="Chart range" value={range} onChange={(r) => { setRange(r); setAt(null) }} options={RANGES} />
      </div>

      <div ref={box} className="relative mt-5 flex-1" style={{ minHeight: MIN_HEIGHT }}>
        {chart && points && (
          <div role="slider" tabIndex={0} aria-label={`${symbol} market cap over ${SPOKEN[range]}. Use the arrow keys to read values.`}
            aria-valuemin={0} aria-valuemax={last} aria-valuenow={index ?? last}
            aria-valuetext={`${exact((point ?? points[last]!)[1])} at ${when((point ?? points[last]!)[0], spanMs)}`}
            onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)} onKeyDown={key}
            className={cx('absolute inset-0 cursor-crosshair rounded-xl transition-opacity [touch-action:pan-y]', (error || !data) && 'opacity-50')}>
            <svg width={width} height={height} className="block" aria-hidden>
              {chart.grid.map((v) => (
                <g key={v}>
                  <line x1={PAD.left} x2={width - PAD.right} y1={chart.y(v)} y2={chart.y(v)} stroke="var(--line)" strokeWidth="1" />
                  <text x={width} y={chart.y(v) + 4} textAnchor="end" fontSize="12" fill="var(--ink-3)" className="num">{money(v)}</text>
                </g>
              ))}
              <path d={chart.area} fill="var(--ink)" fillOpacity="0.05" />
              <path d={chart.line} fill="none" stroke="var(--ink)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
              {point && <line x1={chart.x(point[0])} x2={chart.x(point[0])} y1={PAD.top} y2={height - PAD.bottom} stroke="var(--ink-3)" strokeWidth="1" />}
              {(() => {
                const p = point ?? points[last]!
                return <circle cx={chart.x(p[0])} cy={chart.y(p[1])} r="5" fill="var(--ink)" stroke="var(--surface)" strokeWidth="2.5" />
              })()}
              <text x={PAD.left} y={height - 6} fontSize="12" fill="var(--ink-3)" className="num">{when(chart.t0, spanMs)}</text>
              <text x={width - PAD.right} y={height - 6} textAnchor="end" fontSize="12" fill="var(--ink-3)" className="num">{when(chart.t1, spanMs)}</text>
            </svg>
          </div>
        )}
        {!points && !error && <div role="status" className="absolute inset-0 animate-pulse rounded-2xl bg-sunken/70"><span className="sr-only">Loading the chart</span></div>}
        {!points && error && (
          <div className="absolute inset-0 grid place-items-center text-center">
            <div className="space-y-3"><p className="text-ink-2">{error.message}</p><Button size="sm" className="h-10!" onClick={() => void refresh()}>Load the chart again</Button></div>
          </div>
        )}
        {points && points.length < 2 && <p className="absolute inset-0 grid place-items-center px-6 text-center text-ink-2">Not enough trades in {SPOKEN[range]} to draw a line. Pick a longer range or check back soon.</p>}
      </div>
    </div>
  )
}
