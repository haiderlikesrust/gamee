'use client'

import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Button, cx } from '@/components/ui'
import { STEP_MS, STEPS, type Candle, type Step } from '@/lib/candles'
import { serverNow } from '@/lib/clock'
import { useChoices } from './choices'
import { ChartEngine, type Look, type Reading, type View } from './engine'
import { candleTime, changeText, clock, roundText, valueText, volumeText } from './scale'
import { bestStep, nearestStep, shown, type Mode, type Series } from './series'
import { useCandles, useTidy } from './use-candles'

const NAMES: Record<Step, string> = { '1m': 'One minute', '5m': '5 minutes', '15m': '15 minutes', '1h': 'One hour', '4h': '4 hours', '1d': 'One day' }
/** From here on a scale in equal steps squeezes the lower prices together, and the other kind of scale is offered. */
const WIDE_RANGE = 10
const ROWS = 60
/** The table follows once nobody has moved the picture for this long. Until then its rows would only cost time. */
const TABLE_MS = 600

/**
 * The candles of a coin. It fills the box it is put in.
 * brief: the page around it already says what the coin is worth.
 */
export function CoinChart({ mint, symbol, launchedAt, onBuy, brief, className }: { mint: string; symbol: string; launchedAt: number; /** Leads to the place where the coin can be bought. */ onBuy?: () => void; brief?: boolean; className?: string }) {
  const [choices, choose] = useChoices()
  /** The server knows best when it was launched. The step stays the same while somebody looks, also when the coin gets older. */
  const [age, setAge] = useState(() => serverNow() - launchedAt)
  /** The steps the server offers for this coin. */
  const [steps, setSteps] = useState<readonly Step[] | null>(null)
  const best = bestStep(age, steps ?? undefined)
  const step = choices.step ? nearestStep(choices.step, steps ?? STEPS) : best
  const { series: fresh, error, late, loadingOlder, at, older, again } = useCandles(mint, step)
  useTidy(mint)

  // Another step keeps the old candles on screen, dimmed, until the new ones are there.
  const [series, setSeries] = useState<Series | undefined>(fresh)
  if (fresh && fresh !== series) setSeries(fresh)
  if (fresh && fresh.steps.join() !== steps?.join()) setSteps(fresh.steps)
  const really = fresh ? Date.now() + fresh.ahead - fresh.launchedAt : age
  if (Math.abs(really - age) > 2 * 3_600_000) setAge(really)

  const { kind, unit, of, log } = choices
  const mode = useMemo<Mode>(() => ({ unit, of }), [unit, of])
  const look = useMemo<Look>(() => ({ kind, mode, log }), [kind, mode, log])
  const stale = !!series && (!fresh || !!error || late)

  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const engine = useRef<ChartEngine | null>(null)
  const [reading, setReading] = useState<Reading | null>(null)
  const [view, setView] = useState<View | null>(null)
  const latest = useRef({ look, older })
  useLayoutEffect(() => { latest.current = { look, older } })
  useLayoutEffect(() => {
    const e = new ChartEngine(box.current!, canvas.current!, latest.current.look, { onRead: setReading, onView: setView, onOlder: () => void latest.current.older?.() })
    engine.current = e
    return () => { e.destroy(); engine.current = null }
  }, [])
  useLayoutEffect(() => { if (series) engine.current?.setSeries(series) }, [series])
  useLayoutEffect(() => { engine.current?.setLook(look) }, [look])
  useEffect(() => { engine.current?.setDim(stale) }, [stale])

  const onKey = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    if (engine.current?.key(e.key)) e.preventDefault()
  }

  const untraded = !!series && !series.candles.length && !series.more && series.since === null
  const usd = series?.live[5] ?? 0
  const text = (sol: number, rate = usd) => valueText(shown(sol, rate, mode), mode)
  const last = series?.candles.at(-1)
  const candle = reading ? reading.candle : last ?? null
  const stepMs = STEP_MS[series?.step ?? step]
  const spoken = (c: Candle) => `${candleTime(c[0], stepMs)}. Open ${text(c[1], c[5])}, high ${text(c[2], c[5])}, low ${text(c[3], c[5])}, close ${text(c[4], c[5])}, ${changeText(c[1], c[4])}, ${volumeText(c[6] * (unit === 'usd' ? c[5] : 1), mode)} traded`

  const count = series ? series.candles.length : 0
  const index = !series || !reading ? count : reading.candle ? series.candles.indexOf(reading.candle) + 1 : count
  const what = of === 'cap' ? 'market cap' : 'price of one coin'
  const wide = !!view && view.ratio >= WIDE_RANGE
  const offerLog = !!series && !untraded && (wide || log)
  const logButton = offerLog && (
    <button type="button" aria-pressed={log} onClick={() => choose({ log: !log })} className={cx('-my-1 h-8 shrink-0 animate-swap whitespace-nowrap rounded-xl px-3 font-semibold text-ink transition max-sm:absolute max-sm:-bottom-1.5 max-sm:right-0 max-sm:my-0 max-sm:h-7 max-sm:after:absolute max-sm:after:-inset-y-2 max-sm:after:inset-x-0', log ? 'bg-sunken dark:bg-line' : 'hover:bg-sunken dark:hover:bg-line')}>
      {!log && view && <span className="font-normal text-ink-2 max-sm:hidden">{Math.round(view.ratio)}x in this view. </span>}Log scale
    </button>
  )

  return (
    <section aria-label={`${symbol} chart`} className={cx('flex min-h-0 flex-col', className)}>
      {/* On a phone the choices stand below the picture, so that the picture comes first. */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 max-sm:contents">
        <div className={cx('mr-auto max-sm:mb-3', brief && 'max-sm:hidden')}>
          <div className="text-[13px] leading-tight text-ink-3">{of === 'cap' ? `${symbol} market cap` : `Price of one ${symbol}`}</div>
          <div className="font-display text-[26px] font-semibold leading-8 tracking-[-0.015em]">{series ? valueText(shown(series.live[4], usd, mode), mode, undefined, true) : <span className="text-ink-3">…</span>}</div>
        </div>
        {(steps ?? [step]).length > 1 && <Small className="max-sm:flex-none" label="Time of one candle" value={step} options={(steps ?? [step]).map((s) => ({ id: s, label: s, name: NAMES[s] }))} onChange={(s) => choose({ step: s === best ? null : s })} />}
        <div className="flex gap-1.5 max-sm:order-last max-sm:mt-2">
          <Small label="Drawn as" value={kind} onChange={(k) => choose({ kind: k })} options={[{ id: 'candles', label: <CandlesIcon />, name: 'Candles' }, { id: 'line', label: <LineIcon />, name: 'Line' }]} />
          <Small label="Shows" value={of} onChange={(o) => choose({ of: o })} options={[{ id: 'cap', label: <>M<span className="max-sm:hidden">arket </span>cap</>, name: 'Market cap' }, { id: 'price', label: 'Price', name: 'Price of one coin' }]} />
          <Small label="Counted in" value={unit} onChange={(u) => choose({ unit: u })} options={[{ id: 'usd', label: '$', name: 'Dollars' }, { id: 'sol', label: 'SOL', name: 'SOL' }]} />
        </div>
      </div>

      <div className="num relative mt-2.5 flex h-7 items-center justify-between gap-3 text-[13px] leading-5 text-ink-2 max-sm:h-10 max-sm:text-[12px]">
        {series && (untraded
          ? <p>{series.bond ? `It stands at ${text(series.live[4])} since the launch and bonds at ${roundText(shown(series.bond, usd, mode), mode)}, ${times(series.bond / series.live[4])} from here.` : `It stands at ${text(series.live[4])} since the launch.`}</p>
          : candle
            ? <Ohlc candle={candle} text={text} mode={mode} />
            : <p>{reading && `No trades in this time. It stayed at ${text(reading.before, reading.rate)}.`}</p>)}
        {logButton}
      </div>

      <div className="relative mt-1 min-h-0 flex-1">
        <div ref={box} role="slider" tabIndex={0} aria-label={`${symbol} ${what} over time. The arrow keys go from candle to candle, plus and minus zoom.`}
          aria-valuemin={0} aria-valuemax={count} aria-valuenow={index}
          aria-valuetext={!series ? 'Loading' : candle ? spoken(candle) : reading && count ? `${candleTime(reading.t, stepMs)}. No trades, it stayed at ${text(reading.before, reading.rate)}` : `${untraded ? 'No trades yet. ' : ''}It stands at ${text(series.live[4])}`}
          onKeyDown={onKey} onBlur={() => engine.current?.blur()}
          className="absolute inset-0 cursor-crosshair touch-pan-y select-none overflow-hidden rounded-xl outline-offset-4! [-webkit-touch-callout:none] data-drag:cursor-grabbing">
          <canvas ref={canvas} aria-hidden className="block size-full" />
        </div>

        {untraded && (
          <div className="pointer-events-none absolute inset-x-0 top-[14%] flex flex-col items-center gap-3 pr-[70px] text-center max-sm:top-1 max-sm:gap-2">
            <p className="bg-surface px-2 font-display text-[15px] font-semibold leading-snug sm:px-3 sm:text-xl"><span className="block">No trades yet.</span> <span className="block">The first one draws the first candle.</span></p>
            {onBuy && <Button tone="ink" size="sm" className="pointer-events-auto h-10! rounded-control!" onClick={() => onBuy()}>Buy {symbol}</Button>}
          </div>
        )}

        {!series && !error && <div role="status" className="absolute inset-0 animate-pulse rounded-2xl bg-sunken/60"><span className="sr-only">Loading the chart</span></div>}
        {!series && error && (
          <div className="absolute inset-0 grid place-items-center rounded-2xl bg-sunken/60 px-6 text-center">
            <div className="space-y-3"><p className="text-[15px] text-ink-2">The chart did not arrive. {error}</p><Button size="sm" tone="ink" className="h-10!" onClick={() => void again?.()}>Load the chart again</Button></div>
          </div>
        )}

        {stale && (
          <p role="status" className={cx('absolute flex animate-swap items-center gap-2 rounded-xl bg-sunken py-1 pl-3 pr-1 text-[13px] text-ink-2 dark:bg-line', untraded ? 'bottom-7 left-0 max-w-full sm:bottom-10 sm:left-2' : 'left-2 top-2 max-w-[calc(100%-90px)]')}>
            <span className="py-1 pr-2">{!fresh && !error ? `Loading ${step} candles` : error ? (fresh ? `No news since ${clock(at)}. We keep trying.` : `The ${step} candles did not arrive.`) : 'The newest trades are late.'}</span>
            {error && <button type="button" onClick={() => void again?.()} className="h-8 shrink-0 rounded-lg px-2.5 font-semibold text-ink hover:bg-line dark:hover:bg-surface">Try now</button>}
          </p>
        )}
        {loadingOlder && !stale && <p role="status" className="pointer-events-none absolute left-2 top-2 animate-swap rounded-xl bg-sunken px-3 py-1.5 text-[13px] text-ink-2 dark:bg-line">Loading older candles</p>}

        {series && view && !view.now && (
          <button type="button" onClick={() => engine.current?.toNow()} className="absolute bottom-9 right-[84px] h-10 animate-swap max-sm:right-[72px] whitespace-nowrap rounded-control bg-ink px-4 text-[13px] font-semibold text-bg shadow-float transition hover:opacity-88">Back to now</button>
        )}
      </div>

      {series && <Table series={series} view={view} mode={mode} symbol={symbol} what={what} />}
    </section>
  )
}

const times = (x: number) => (x >= 1.95 ? `${x.toLocaleString('en-US', { maximumFractionDigits: x < 10 ? 1 : 0 })} times up` : `${Math.max(0, (x - 1) * 100).toFixed(0)}% up`)

/** The quiet line on top. */
function Ohlc({ candle: [, o, h, l, c, rate, v], text, mode }: { candle: Candle; text: (sol: number, rate?: number) => string; mode: Mode }) {
  const up = c >= o
  const parts = [['Open', o], ['High', h], ['Low', l], ['Close', c]] as const
  return (
    <p className="flex flex-wrap items-baseline gap-x-3 sm:gap-x-4">
      {parts.map(([name, value]) => <span key={name} className="whitespace-nowrap"><span className="text-ink-3"><span className="sm:hidden">{name[0]}</span><span className="max-sm:hidden">{name}</span></span> <span className="text-ink">{text(value, rate)}</span></span>)}
      <span className={cx('whitespace-nowrap font-semibold', up ? 'text-up' : 'text-down')}>{changeText(o, c)}</span>
      <span className="whitespace-nowrap"><span className="text-ink-3">Vol<span className="max-sm:hidden">ume</span></span> <span className="text-ink">{volumeText(v * (mode.unit === 'usd' ? rate : 1), mode)}</span></span>
    </p>
  )
}

function Small<T extends string>({ label, value, options, onChange, className }: { className?: string; label: string; value: T; options: { id: T; label: ReactNode; name: string }[]; onChange: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className={cx('flex rounded-[13px] bg-sunken p-[3px] dark:bg-line/50', className ?? 'max-sm:flex-auto')}>
      {options.map((o) => (
        <button key={o.id} type="button" aria-label={o.name} title={o.name} aria-pressed={o.id === value} onClick={() => onChange(o.id)}
          className={cx('grid h-8 min-w-9 flex-auto place-items-center whitespace-nowrap rounded-[10px] px-2 text-[13px] font-semibold transition max-sm:h-9', o.id === value ? 'bg-surface text-ink shadow-[0_1px_2px_rgb(0_0_0/0.08)] dark:bg-line dark:shadow-none' : 'text-ink-2 hover:text-ink')}>
          <span className="whitespace-nowrap">{o.label}</span>
        </button>
      ))}
    </div>
  )
}

/** The same numbers for somebody who cannot see the picture: the candles that are in it. */
const Table = memo(function Table({ symbol, ...now }: { series: Series; view: View | null; mode: Mode; symbol: string; what: string }) {
  const [{ series, view, mode, what }, settle] = useState(now)
  const { series: s, view: at, mode: m, what: w } = now
  useEffect(() => { const t = setTimeout(() => settle({ series: s, view: at, mode: m, what: w }), TABLE_MS); return () => clearTimeout(t) }, [s, at, m, w])
  const id = useId()
  const rows = useMemo(() => {
    const seen = view ? series.candles.filter((c) => c[0] >= view.from && c[0] <= view.to) : series.candles
    return seen.slice(-ROWS)
  }, [series, view])
  const ms = STEP_MS[series.step]
  const v = (sol: number, rate: number) => valueText(shown(sol, rate, mode), mode, undefined, true)
  return (
    <div className="sr-only">
      <table aria-labelledby={id}>
        <caption id={id}>{rows.length ? `${symbol} ${what}, candles of ${NAMES[series.step].toLowerCase()} that are in the picture` : `${symbol} ${what}. Nobody has traded in the time that is in the picture. It stands at ${v(series.live[4], series.live[5])}.`}</caption>
        <thead><tr>{['Time', 'Open', 'High', 'Low', 'Close', 'Change', 'Volume'].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c[0]}>
              <th scope="row">{candleTime(c[0], ms)}</th>
              <td>{v(c[1], c[5])}</td><td>{v(c[2], c[5])}</td><td>{v(c[3], c[5])}</td><td>{v(c[4], c[5])}</td>
              <td>{changeText(c[1], c[4])}</td><td>{volumeText(c[6] * (mode.unit === 'usd' ? c[5] : 1), mode)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
})

export function CandlesIcon({ className = 'size-4.5' }: { className?: string }) {
  return <svg viewBox="0 0 20 20" className={className} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M6 3.5v2.3M6 13.2v3.3M14 3.5v3.3M14 12.2v4.3" /><rect x="3.9" y="5.8" width="4.2" height="7.4" rx="1.3" fill="currentColor" /><rect x="11.9" y="6.8" width="4.2" height="5.4" rx="1.3" /></svg>
}
function LineIcon() {
  return <svg viewBox="0 0 20 20" className="size-4.5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m3.5 13.5 4-4.3 3 2.6 6-6.6" /></svg>
}
