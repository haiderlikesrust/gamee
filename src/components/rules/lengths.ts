import { usd } from '@/lib/client'
import { byCalendar, EVENT_STEPS, eventNeeds, everyText, isShort, lasting, lengthOf, mostShare, POT_A_DAY, ROUND_LENGTH, shareAround, SHORT, slotProblem, UNITS, winnersAnHour, type Rhythm, type Slot } from '@/lib/limits'
import { launchCupSchema, type Contest, type LaunchCup } from '@/lib/types'

// Lengths of time in the forms: how they are typed, what they mean in words and in money, and what would work
// instead when one does not. The numbers themselves are in lib/limits.ts.

export type Unit = keyof typeof UNITS
export interface Length { n: number; unit: Unit }
export const MINUTE = UNITS.minute, HOUR = UNITS.hour, DAY = UNITS.day, WEEK = UNITS.week

export const msOf = ({ n, unit }: Length) => n * UNITS[unit]
const SIZES = Object.keys(UNITS) as Unit[]
/** In the largest unit that fits. */
export function lengthFrom(ms: number, units: Unit[] = SIZES): Length {
  const unit = units.findLast((u) => ms >= UNITS[u] && ms % UNITS[u] === 0) ?? units[0]!
  return { n: ms / UNITS[unit], unit }
}

/** More of a unit than this is nothing anybody would say. Then it starts at a number people do say. */
const SAID: Record<Unit, { most: number; start: number }> = { minute: { most: 90, start: 30 }, hour: { most: 72, start: 6 }, day: { most: 60, start: 1 }, week: { most: 8, start: 1 } }
/** The same stretch in another unit, or the closest that can be said in it. */
export function inUnit(from: Length, unit: Unit, min: number, max: number): Length {
  if (!Number.isFinite(from.n)) return { n: NaN, unit }
  const n = msOf(from) / UNITS[unit]
  const near = n > SAID[unit].most ? SAID[unit].start : Math.max(Math.round(n), 1)
  return { n: Math.min(Math.max(near, Math.ceil(min / UNITS[unit])), Math.floor(max / UNITS[unit])), unit }
}

/** "1 hour", not "an hour": for a button that sets this number. */
export const exactly = (ms: number) => lasting(ms).replace(/^an? /, '1 ')

/** What would work instead of something that does not. */
export interface Fix<P> { label: string; patch: P }
export interface Stop<P> { text: string; fixes: Fix<P>[] }

// ---- Contests ------------------------------------------------------------------

/** { every, step } without a step of one, so "every day" stays the same thing however it was made. */
export const rhythmOf = ({ n, unit }: Length): Rhythm => ({ every: unit, step: n === 1 ? undefined : n })
export const lengthIn = (c: Rhythm): Length => ({ n: c.step ?? 1, unit: c.every })

type Sized = Pick<Contest, 'every' | 'step' | 'share' | 'winners'>

/** Another length, with a share and a number of winners that it allows. said: what had to become smaller. */
export function withLength(c: Sized, length: Length): { patch: Partial<Sized>; said: string | null } {
  const rhythm = rhythmOf(length), most = mostShare(rhythm)
  // While a number is being typed there is no length yet, and nothing to go by.
  if (!Number.isFinite(length.n)) return { patch: rhythm, said: null }
  const share = c.share > most ? most : null
  const winners = isShort(rhythm) && c.winners > SHORT.winners ? SHORT.winners : null
  const who = isShort(rhythm) ? 'A contest shorter than a day' : `A contest ${everyText(rhythm)}`
  const said = [
    ...(share ? [`${who} can pay ${most}% of the pot a round at most, so ${c.share}% became ${share}%.`] : []),
    ...(winners ? [`${share ? 'It' : who} can have ${winners} winners at most, so ${c.winners} became ${winners}.`] : []),
  ]
  return { patch: { ...rhythm, ...(share && { share }), ...(winners && { winners }) }, said: said.join(' ') || null }
}

/** When the first round of a contest starts. saved: players have it already, so only the next round can be different. */
export function rhythmLine(c: Rhythm, at: 'launch' | 'new' | 'saved' | 'changed'): string {
  if (!Number.isFinite(lengthOf(c))) return 'Say how long a round is.'
  const every = everyText(c).replace('e', 'E')
  if (at === 'saved') return `${every}.`
  if (at === 'changed') return `${every}, from its next round on.`
  const weeks = lengthOf(c) % WEEK === 0
  if (at === 'new') return `${every}, the first one starts ${!byCalendar(c) ? 'as soon as you save' : weeks ? 'next Monday at 00:00 UTC' : 'at the next 00:00 UTC'}.`
  // Whole days and weeks end by the calendar, whenever the coin was launched.
  return `${every}, the first one starts right after the launch.${byCalendar(c) ? ` It ends ${weeks ? `with the ${lengthOf(c) === WEEK ? 'week' : 'weeks'}, on a Monday` : 'with the day,'} at 00:00 UTC, so it can be a short one.` : ''}`
}

/** Why a round cannot be this long. */
export function lengthStop(c: Rhythm): Stop<Rhythm> | null {
  const ms = lengthOf(c)
  if (ms < ROUND_LENGTH.min) return { text: `A round lasts at least ${lasting(ROUND_LENGTH.min)}, so that people have time to play.`, fixes: [{ label: `Take ${exactly(ROUND_LENGTH.min)}`, patch: { every: 'minute', step: 10 } }] }
  if (ms > ROUND_LENGTH.max) return { text: `A round lasts ${lasting(ROUND_LENGTH.max)} at most.`, fixes: [{ label: `Take ${exactly(ROUND_LENGTH.max)}`, patch: { every: 'week', step: 4 } }] }
  return null
}

/** Lengths somebody would choose, shortest first. */
const CHOSEN = [10, 15, 20, 30, 45, 60, 90, 120, 180, 240, 360]
/** Too many payments an hour, over all short contests of a game. Says what this one could do about it. */
export function crowdStop(c: Sized, others: Sized[]): Stop<Partial<Sized>> | null {
  const all = winnersAnHour([c, ...others]), taken = winnersAnHour(others)
  if (!isShort(c) || !(all > SHORT.winnersAnHour)) return null
  const winners = Math.floor(((SHORT.winnersAnHour - taken) * lengthOf(c)) / HOUR)
  const minutes = CHOSEN.find((m) => taken + (c.winners * 60) / m <= SHORT.winnersAnHour)
  return {
    text: `${others.some(isShort) ? 'Your short contests together' : 'That'} would be ${Math.round(all)} winners an hour, and a game can have ${SHORT.winnersAnHour}. Every winner is a payment of its own.`,
    fixes: [
      ...(winners >= 1 ? [{ label: `Take ${winners} ${winners === 1 ? 'winner' : 'winners'}`, patch: { winners } }] : []),
      ...(minutes && minutes * MINUTE > lengthOf(c) ? [{ label: `Make it every ${lasting(minutes * MINUTE).replace(/^an? /, '')}`, patch: rhythmOf(lengthFrom(minutes * MINUTE)) }] : []),
    ],
  }
}

/** Without trades there is nothing to count with, so the page takes this much and calls it an example. */
export const EXAMPLE_POT = 100
export interface Pays { /** The pot is made up. */ example: boolean; round: string; day: string | null }

/** What a contest means for the money, from what is in the prize pot now. pot: null before there is a game. more: other short contests take from the same limit. */
export function paysOf(c: Pick<Contest, 'every' | 'step' | 'share'>, pot: number | null, more = false): Pays | null {
  if (!Number.isFinite(c.share) || !Number.isFinite(lengthOf(c))) return null
  const example = pot === null || pot < 1
  const holds = example ? EXAMPLE_POT : pot
  // Every round takes its share of what the ones before have left.
  const rounds = Math.floor(DAY / lengthOf(c))
  const day = isShort(c) ? holds * (more ? SHORT.aDay / 100 : Math.min(1 - (1 - c.share / 100) ** rounds, SHORT.aDay / 100)) : null
  return { example, round: usd(cents((holds * c.share) / 100)), day: day === null ? null : usd(cents(day)) }
}
const cents = (n: number) => (n >= 0.1 ? Math.round(n * 100) / 100 : n)

export function paysLine(c: Pick<Contest, 'every' | 'step' | 'share'>, pot: number | null, /** There are more short contests, and all of them share one limit. */ more: boolean): string | null {
  const p = paysOf(c, pot, more)
  if (!p) return null
  const day = p.day && `, ${more ? 'and all contests shorter than a day together ' : ''}at most ${p.day} in 24 hours`
  return p.example ? `Example: with $${EXAMPLE_POT} in the prize pot, a round pays about ${p.round}${day ?? ''}.` : `The prize pot has ${usd(pot)} now: about ${p.round} a round${day ?? ''}.`
}

/** When coins from rules are paid. "Paid every 2 hours." paused: the owner has stopped payouts for a while. */
export const paidWhen = (hours: number, paused = false) => (paused ? 'when payouts run again' : hours === 24 ? 'when the day is over' : hours === 1 ? 'every hour' : `every ${hours} hours`)

// ---- Events ----------------------------------------------------------------------

/** An event that is planned together with the coin, while somebody is still writing it. */
export type PlannedCup = LaunchCup & { id: string }

/** The launch is at 0 here. A share that is still missing counts as a small one, so the times can be checked already. */
export const slotAfterLaunch = (e: Pick<LaunchCup, 'name' | 'after' | 'lasts' | 'share'>): Slot =>
  ({ name: e.name.trim() || 'The other event', startsAt: e.after * MINUTE, endsAt: (e.after + e.lasts) * MINUTE, share: Number.isFinite(e.share) ? e.share : 1 })

/** What an event could do instead. startsAt and endsAt as they are in `mine`. */
export function slotStop(mine: Slot, others: Slot[], ahead: number): (Stop<Partial<Slot>> & { at: 'startsAt' | 'endsAt' | 'share' }) | null {
  const wrong = slotProblem(mine, others, ahead)
  if (!wrong) return null
  const length = mine.endsAt - mine.startsAt
  const good = (next: Partial<Slot>) => {
    const slot = { ...mine, ...next }
    return Number.isFinite(slot.startsAt) && slotProblem(slot, others, ahead + slot.startsAt - mine.startsAt) === null
  }
  const at = (startsAt: number) => ({ startsAt, endsAt: startsAt + length })
  /** The same at another time, and as long as it has to be there: next to another event the shares of both count. */
  const fit = (label: string, startsAt: number): Fix<Partial<Slot>> => {
    const lasts = Math.max(length, eventNeeds(shareAround({ ...mine, ...at(startsAt) }, others)) * MINUTE)
    return { label: lasts > length ? `${label}, for ${exactly(lasts)}` : label, patch: { startsAt, endsAt: startsAt + lasts } }
  }
  const need = eventNeeds(shareAround(mine, others)) * MINUTE
  const later = fit(`Start it after ${exactly(need)}`, mine.startsAt - ahead + need)
  const smaller = [...EVENT_STEPS.map((s) => s.share), 10, 1].filter((s) => s < mine.share).toSorted((a, b) => b - a).find((share) => good({ share }))
  const after = others.filter((o) => o.endsAt > mine.startsAt).toSorted((a, b) => a.endsAt - b.endsAt).map((o) => fit(`Start when “${o.name}” is over`, o.endsAt)).find((f) => good(f.patch))
  const nextDay = Math.min(...others.map((o) => o.startsAt + DAY).filter((ts) => ts > mine.startsAt && good(at(ts))))
  const pay = smaller ? [{ label: `Pay ${smaller}% instead`, patch: { share: smaller } }] : []
  const tomorrow = Number.isFinite(nextDay) ? [{ label: 'Start it a day later', patch: at(nextDay) }] : []
  const fixes: Record<typeof wrong.code, Fix<Partial<Slot>>[]> = {
    too_soon: [...(good(later.patch) ? [later] : []), ...pay],
    bad_length: [...(good({ endsAt: mine.startsAt + need }) ? [{ label: `Let it last ${exactly(need)}`, patch: { endsAt: mine.startsAt + need } }] : []), ...pay],
    overlap: after ? [after] : [],
    too_much: [...pay, ...tomorrow],
  }
  // Two things can be wrong at once. Then another time is what is left.
  const found = fixes[wrong.code]
  return { at: wrong.at, text: wrong.text, fixes: found.length ? found : after ? [after] : tomorrow }
}

/** Everything that is wrong with the events of a launch, one sentence per field. Each is counted with those that start before it, as the server does. */
export function launchEventProblems(events: PlannedCup[]): Record<string, string> {
  const out: Record<string, string> = {}
  const say = (id: string, field: string, text: string) => { out[`events.${id}.${field}`] ??= /[.!?]$/.test(text) ? text : `${text}.` }
  const slots = events.map((e) => ({ id: e.id, slot: slotAfterLaunch(e) })).toSorted((a, b) => a.slot.startsAt - b.slot.startsAt)
  slots.forEach(({ id, slot }, i) => {
    const wrong = slotProblem(slot, slots.slice(0, i).map((x) => x.slot), slot.startsAt)
    if (wrong) say(id, { startsAt: 'after', endsAt: 'lasts', share: 'share' }[wrong.at], wrong.text)
  })
  for (const e of events) {
    for (const issue of launchCupSchema.safeParse(e).error?.issues ?? []) {
      const field = String(issue.path[0])
      say(e.id, field, issue.code === 'custom' ? issue.message : FIELDS[field] ?? 'Enter a whole number.')
    }
  }
  return out
}
const FIELDS: Record<string, string> = {
  name: 'Name this event, up to 32 characters.', line: 'Keep it under 120 characters.', share: `Between 1% and ${POT_A_DAY}%.`, winners: 'Between 1 and 50.',
  after: 'Say when it starts: 10 minutes to 60 days after the launch.', lasts: 'Say how long it is: 10 minutes to 14 days.', minHold: 'Enter a whole number of coins, up to the full supply.', minScore: 'Enter a whole number, or 0 for no limit.',
}

/** "It starts 1 hour after the launch and lasts 30 minutes." */
export function eventLine(e: Pick<LaunchCup, 'after' | 'lasts'>): string {
  const [after, lasts] = [e.after, e.lasts].map((m) => (Number.isFinite(m) && m > 0 ? lasting(m * MINUTE) : null))
  return after && lasts ? `It starts ${after} after the launch and lasts ${lasts}.` : after ? `It starts ${after} after the launch. Say how long it lasts.` : lasts ? `It lasts ${lasts}. Say when it starts.` : 'Say when it starts and how long it lasts.'
}
