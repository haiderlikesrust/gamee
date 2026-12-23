import type { Span, Step } from '@/lib/server/stats'

// What the stats page says about time and amounts. Hours are in the time of the reader. Whole days belong to UTC, like
// everywhere on the site, and say so.

export const IN: Record<Span, string> = { '24h': 'in the last 24 hours', '7d': 'in the last 7 days', '30d': 'in the last 30 days', all: 'since the first coin' }
export const EACH: Record<Step, string> = {
  hour: 'Each bar is one hour, in your time.', quarter: 'Each bar is six hours, in your time.', day: 'Each bar is one day in UTC.', week: 'Each bar is one week in UTC, from Monday.', month: 'Each bar is one month in UTC.',
}

/** zone is only for tests. */
const say = (ts: number, o: Intl.DateTimeFormatOptions, zone?: string) => new Date(ts).toLocaleString('en-GB', { timeZone: zone, ...o })
const clock = (ts: number, zone?: string) => say(ts, { hour: '2-digit', minute: '2-digit' }, zone)
const DAY = { weekday: 'short', day: 'numeric', month: 'short' } as const
const HOUR_MS = 3_600_000

/** The time a bar stands for: "Tue 23 Dec, 14:00 to 15:00" or "Tue 23 Dec, UTC". */
export function barTime(step: Step, start: number, zone?: string): string {
  switch (step) {
    case 'hour': return `${say(start, DAY, zone)}, ${clock(start, zone)} to ${clock(start + HOUR_MS, zone)}`
    case 'quarter': return `${say(start, DAY, zone)}, ${clock(start, zone)} to ${clock(start + 6 * HOUR_MS, zone)}`
    case 'day': return `${say(start, DAY, 'UTC')}, UTC`
    case 'week': return `${say(start, { day: 'numeric', month: 'short' }, 'UTC')} to ${say(start + 6 * 24 * HOUR_MS, { day: 'numeric', month: 'short' }, 'UTC')}, UTC`
    case 'month': return `${say(start, { month: 'long', year: 'numeric' }, 'UTC')}, UTC`
  }
}

/** The same for the axis, where there is little room. */
export function axisTime(step: Step, start: number, zone?: string): string {
  if (step === 'hour') return clock(start, zone)
  if (step === 'month') return say(start, { month: 'short', year: 'numeric' }, 'UTC')
  return say(start, step === 'quarter' ? { weekday: 'short', day: 'numeric' } : { day: 'numeric', month: 'short' }, step === 'quarter' ? zone : 'UTC')
}

/** The hour a record begins, in the reader's time. */
export const sinceTime = (ts: number, zone?: string) => `${say(ts, { day: 'numeric', month: 'short' }, zone)}, ${clock(ts, zone)}`

const cents = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const tiny = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 2 })
/** To the cent, whatever the size. Less than a cent is not nothing, so it is written out. */
export const exactUsd = (n: number) => `$${n > 0 && n < 0.01 ? tiny.format(n) : cents.format(n)}`
export const count = (n: number) => n.toLocaleString('en-US')
export const many = (n: number, one: string, more = `${one}s`) => `${count(n)} ${n === 1 ? one : more}`
