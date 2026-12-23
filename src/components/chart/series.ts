import { COIN_SUPPLY } from '@/lib/types'
import { STEP_MS, STEPS, startOf, type Candle, type CandlesAnswer, type Step } from '@/lib/candles'

// The candles a chart holds, and how the answers of the server are joined to them. No page and no canvas in here.

export interface Series {
  step: Step
  /** Every candle with a trade in it, oldest first. The open one is the last of them once somebody traded in it. */
  candles: Candle[]
  /** The open one, also when nobody traded in it yet. Then it is flat at the last close. */
  live: Candle
  /** Older ones exist on the server. */
  more: boolean
  /** Where the candles of this step begin when they do not reach back to the launch. What was before is only kept in longer ones. */
  since: number | null
  launchedAt: number
  start: number
  bond: number | null
  steps: Step[]
  /** What the clock of the server is ahead of this device. A wrong clock must not draw into the future. */
  ahead: number
}

const traded = (c: Candle) => c[6] > 0 || c[2] !== c[3]
const sinceOf = (a: CandlesAnswer) => (a.more !== true && Number.isFinite(a.since) && a.since! > a.launchedAt ? a.since! : null)
/** Where the line of a coin begins in its chart. */
export const beginOf = (s: Pick<Series, 'since' | 'launchedAt'>) => s.since ?? s.launchedAt
const whole = (c: unknown): c is Candle => Array.isArray(c) && c.length >= 7 && c.every((n) => Number.isFinite(n)) && (c as number[]).slice(1, 6).every((n) => n > 0)

/** The answer as the chart keeps it. What cannot be drawn is left out instead of breaking the rest. */
export function fromAnswer(a: CandlesAnswer, here = Date.now()): Series {
  if (!Array.isArray(a?.candles) || !whole(a.live)) throw new Error('The chart did not arrive whole.')
  const candles = a.candles.filter((c) => whole(c) && c[0] < a.live[0]).sort((x, y) => x[0] - y[0])
  if (traded(a.live)) candles.push(a.live)
  const steps = STEPS.filter((s) => a.steps?.includes(s))
  return { step: a.step, candles, live: a.live, more: a.more === true, since: sinceOf(a), launchedAt: a.launchedAt, start: a.start > 0 ? a.start : a.live[1], bond: a.bond, steps: steps.length ? steps : [a.step], ahead: a.now - here }
}

/** A newer answer for the same step. What was dragged in before stays, and the newest part is taken over. */
export function newer(old: Series | undefined, next: Series): Series {
  if (!old || old.step !== next.step) return next
  const from = next.candles[0]?.[0]
  // Nothing new came, or the new part is longer than what is there.
  if (from === undefined || !old.candles.length || from <= old.candles[0]![0]) return next
  // Away for so long that there is a hole between the two: start again from the new part.
  if (next.more && from > old.candles.at(-1)![0]) return next
  return { ...next, candles: [...old.candles.filter((c) => c[0] < from), ...next.candles], more: old.more, since: old.since }
}

/** An answer to "before the oldest one". */
export function older(now: Series, page: CandlesAnswer): Series {
  const first = now.candles[0]?.[0] ?? now.live[0]
  const add = page.candles.filter((c) => whole(c) && c[0] < first).sort((x, y) => x[0] - y[0])
  // A server that says there is more and sends nothing would be asked forever.
  return { ...now, candles: add.length ? [...add, ...now.candles] : now.candles, more: page.more === true && add.length > 0, since: sinceOf(page) }
}

/** The step that shows the life of a coin best: enough candles to see something, and few enough to see all of it. */
export function bestStep(ageMs: number, steps: readonly Step[] = STEPS): Step {
  return steps.find((s) => ageMs / STEP_MS[s] <= 130) ?? steps.at(-1) ?? '1h'
}

/** What this coin can show of a wanted step. */
export const nearestStep = (want: Step, steps: readonly Step[]): Step =>
  steps.includes(want) ? want : [...steps].sort((a, b) => Math.abs(Math.log(STEP_MS[a] / STEP_MS[want])) - Math.abs(Math.log(STEP_MS[b] / STEP_MS[want])))[0] ?? want

export { startOf, STEP_MS }

// ---- What is shown --------------------------------------------------------

export type Unit = 'usd' | 'sol'
export type Of = 'cap' | 'price'
export interface Mode { unit: Unit; of: Of }

/** A market cap in SOL, as what the chart shows. */
export const shown = (sol: number, solUsd: number, m: Mode) => (sol * (m.unit === 'usd' ? solUsd : 1)) / (m.of === 'price' ? COIN_SUPPLY : 1)

/** The candles as numbers for drawing, in the unit that is shown, one array per part. */
export interface Columns { n: number; t: Float64Array; o: Float64Array; h: Float64Array; l: Float64Array; c: Float64Array; v: Float64Array }

export function columns(candles: readonly Candle[], m: Mode): Columns {
  const n = candles.length
  const out: Columns = { n, t: new Float64Array(n), o: new Float64Array(n), h: new Float64Array(n), l: new Float64Array(n), c: new Float64Array(n), v: new Float64Array(n) }
  for (let i = 0; i < n; i++) {
    const [t, o, h, l, c, usd, v] = candles[i]!
    const k = shown(1, usd, m)
    out.t[i] = t; out.o[i] = o * k; out.h[i] = h * k; out.l[i] = l * k; out.c[i] = c * k
    out.v[i] = v * (m.unit === 'usd' ? usd : 1)
  }
  return out
}

/** The first candle that starts at or after t. */
export function firstAt(ts: Float64Array, t: number): number {
  let lo = 0, hi = ts.length
  while (lo < hi) { const mid = (lo + hi) >> 1; if (ts[mid]! < t) lo = mid + 1; else hi = mid }
  return lo
}
