import type { Mode } from './series'

// Round numbers, round times and how they are written.

/** Round values inside a range, about `want` of them. A range over several powers of ten gets 1, 2, 5, 10. */
export function priceTicks(lo: number, hi: number, want: number, log: boolean): number[] {
  if (!(hi > lo) || !(want >= 1)) return []
  if (log && lo > 0 && hi / lo > 4) {
    const all: number[] = []
    const steps = Math.log10(hi / lo) * 3 > want * 1.4 ? [1] : [1, 2, 5]
    for (let k = Math.floor(Math.log10(lo)); k <= Math.log10(hi); k++) for (const m of steps) { const v = m * 10 ** k; if (v >= lo && v <= hi) all.push(v) }
    return all
  }
  const raw = (hi - lo) / want
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw * 0.999) ?? raw
  const out: number[] = []
  for (let i = Math.ceil(lo / step - 1e-9); i * step <= hi * (1 + 1e-12); i++) out.push(i * step)
  return out
}

const MIN = 60_000, HOUR = 3_600_000, DAY = 86_400_000
const EVERY = [MIN, 2 * MIN, 5 * MIN, 10 * MIN, 15 * MIN, 30 * MIN, HOUR, 2 * HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR, DAY, 2 * DAY, 4 * DAY, 7 * DAY, 14 * DAY, 28 * DAY, 91 * DAY, 182 * DAY, 364 * DAY]

/** The distance between two times on the scale, so that they stand at least `gap` pixels apart. */
export function timeEvery(msPerPx: number, gap: number, stepMs: number): number {
  const need = msPerPx * gap
  return EVERY.find((e) => e >= need && e >= stepMs) ?? EVERY.at(-1)!
}

/** Round times in the clock of the reader. Days of daily candles are days of UTC, like the candles. */
export function timeTicks(from: number, to: number, every: number, utc = false): number[] {
  const out: number[] = []
  const zone = utc ? 0 : new Date(from).getTimezoneOffset() * MIN
  if (every >= DAY) {
    const days = Math.round(every / DAY)
    // Counted from a Monday, so that the same days are marked wherever one looks.
    for (let d = Math.floor((from - zone) / DAY) - 1; ; d++) {
      const t = d * DAY + zone
      if (t > to) return out
      if (t >= from && (((d + 3) % days) + days) % days === 0) out.push(t)
    }
  }
  for (let t = Math.ceil((from - zone) / every) * every + zone; t <= to; t += every) out.push(t)
  return out
}

// Written like everywhere else on the site: 23 Dec, 18:05.
const two = (n: number) => String(n).padStart(2, '0')
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec']
export const clock = (t: number) => { const d = new Date(t); return `${two(d.getHours())}:${two(d.getMinutes())}` }
export const day = (t: number, utc = false) => { const d = new Date(t); return utc ? `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}` : `${d.getDate()} ${MONTHS[d.getMonth()]}` }
/** A time on the scale: midnight is written as the day that begins. */
export const tickName = (t: number, utc: boolean) => (utc || clock(t) === '00:00' ? day(t, utc) : clock(t))
/** A candle under the cross hair. */
export const candleTime = (t: number, stepMs: number) => (stepMs >= DAY ? day(t, true) : `${day(t)}, ${clock(t)}`)

const SUB = '₀₁₂₃₄₅₆₇₈₉'
const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 4 })

/** How many digits after the dot write the values of a scale with this step exactly: 0.25 needs one more than 0.2. */
const placesFor = (step: number) => {
  const places = -Math.floor(Math.log10(step) + 1e-9), units = step * 10 ** places
  return Math.min(20, Math.max(0, places + (Math.abs(units - Math.round(units)) > 1e-6 && Math.abs(units * 2 - Math.round(units * 2)) < 1e-6 ? 1 : 0)))
}

/**
 * A value of the chart as text. near: the distance to the next value beside it, which says how exact it has to be.
 * Prices of one coin have many zeros. They are counted in small: 0.0₅24 is 0.0000024.
 */
export function valueText(v: number, m: Mode, near?: number, long = false): string {
  const step = near ?? Math.abs(v) / 1000
  const sign = m.unit === 'usd' ? '$' : ''
  const tail = m.unit === 'usd' ? '' : ' SOL'
  if (!Number.isFinite(v)) return '-'
  const a = Math.abs(v), minus = v < 0 ? '-' : ''
  if (a === 0) return `${sign}0${long ? tail : ''}`
  let text: string
  if (a >= 1_000_000) text = compact.format(a)
  else if (a >= 1000) text = whole.format(a)
  else if (a >= 1) text = a.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: Math.min(2, placesFor(step) + 1) })
  else {
    const zeros = Math.max(0, -Math.floor(Math.log10(a)) - 1)
    const need = placesFor(step) - zeros, digits = Math.min(4, Math.max(2, need))
    const all = a.toFixed(Math.min(20, zeros + digits))
    // Beside 0.0₄8433 stands 0.0₄8310 and not 0.0₄831, which looks smaller.
    const plain = near !== undefined && need >= 2 && !long ? all : all.replace(/0+$/, '').replace(/\.$/, '')
    text = zeros < 4 || long ? plain : `0.0${String(zeros).split('').map((d) => SUB[Number(d)]).join('')}${plain.slice(2 + zeros)}`
  }
  return `${minus}${sign}${text}${long ? tail : ''}`
}

/** A price that is fixed in SOL and only roughly known in dollars, because SOL itself moves. */
export const roundText = (v: number, m: Mode) => (m.unit === 'usd' ? `about ${valueText(Number(v.toPrecision(3)), m)}` : `${valueText(v, m)} SOL`)

/** What was traded in a candle. */
export function volumeText(v: number, m: Mode): string {
  if (!(v > 0)) return m.unit === 'usd' ? '$0' : '0 SOL'
  const places = v >= 100 ? 0 : v >= 0.01 ? 2 : 4
  const n = v >= 100_000 ? compact.format(v) : v.toLocaleString('en-US', { maximumFractionDigits: places, minimumFractionDigits: m.unit === 'usd' && places === 2 ? 2 : 0 })
  return m.unit === 'usd' ? `$${n}` : `${n} SOL`
}

export function changeText(from: number, to: number): string {
  if (!(from > 0)) return '0%'
  const p = (to / from - 1) * 100
  if (Math.abs(p) < 0.05) return '0%'
  if (p >= 900) return `${(to / from).toLocaleString('en-US', { maximumFractionDigits: to / from < 100 ? 1 : 0 })}x`
  return `${p > 0 ? '+' : '-'}${Math.abs(p).toFixed(1)}%`
}
