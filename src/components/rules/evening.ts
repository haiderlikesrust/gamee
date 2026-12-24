import { CUP_LIMITS, contestSchema, launchCupSchema, type Contest, type GamePlan, type LaunchCup, type Treasury } from '@/lib/types'
import { everyText, isShort, lasting, lengthOf } from '@/lib/limits'
import { describeContest, describeSplit, undecided } from '@/lib/rules'
import { newId } from './ids'
import { eventLine, launchEventProblems, MINUTE, type PlannedCup } from './lengths'
import type { Book } from './problems'
import { setPart } from '@/lib/split'

// The first hours of a coin on one line: what stands on it, how far it goes, and our own idea for a first evening.

const MOST = 4

/** One thing on the line. In minutes after the launch, NaN as long as nobody has said it. */
export interface Lane { id: string; kind: 'contest' | 'event'; name: string; when: string; from: number; lasts: number; /** Begins again as soon as it is over. */ again: boolean }

export function lanesOf({ economy, events = [] }: Book): Lane[] {
  const contests = economy.treasury.contests.map((c): Lane => {
    const minutes = lengthOf(c) / MINUTE
    return { id: c.id, kind: 'contest', name: c.name.trim(), when: Number.isFinite(minutes) ? `${everyText(c).replace('e', 'E')}, from the launch on` : 'No length yet', from: 0, lasts: minutes, again: true }
  })
  const planned = events.map((e): Lane => ({
    id: e.id, kind: 'event', name: e.name.trim(), from: e.after, lasts: e.lasts, again: false,
    when: Number.isFinite(e.after) ? `${lasting(e.after * MINUTE).replace(/^a/, 'A')} after the launch${Number.isFinite(e.lasts) ? `, for ${lasting(e.lasts * MINUTE)}` : ''}` : 'No time yet',
  }))
  const order = (l: Lane) => (Number.isFinite(l.from) ? l.from : Infinity)
  return [...contests.toSorted((a, b) => (a.lasts || Infinity) - (b.lasts || Infinity)), ...planned.toSorted((a, b) => order(a) - order(b) || 0)]
}

const REACH = [180, 360, 720, 1440, 2880, 5760, 10_080, 20_160, 40_320, 86_400, 129_600]
const STEPS = [30, 60, 120, 240, 360, 720, 1440, 2880, 5760, 10_080, 20_160, 40_320]

/** How far the line has to go, and where its marks are. It ends a little after the last thing on it, and shows a few rounds of the shortest contest. */
export function scaleOf(lanes: Lane[]): { until: number; marks: number[] } {
  const ends = lanes.filter((l) => l.kind === 'event').map((l) => l.from + l.lasts).filter(Number.isFinite)
  const shortest = Math.min(...lanes.filter((l) => l.again && Number.isFinite(l.lasts)).map((l) => l.lasts))
  const need = Math.max(180, ...ends, ...(ends.length || !Number.isFinite(shortest) ? [] : [shortest * 3]))
  const until = REACH.find((r) => r >= need) ?? need
  const step = STEPS.find((s) => until / s <= 6) ?? until
  return { until, marks: Array.from({ length: Math.floor(until / step) }, (_, i) => (i + 1) * step).filter((m) => m < until) }
}

/** "30 min", "2 h", "3 d" under a mark of the line. */
export const markText = (minutes: number) => (minutes % 1440 === 0 ? `${minutes / 1440} d` : minutes >= 60 ? `${Number((minutes / 60).toFixed(1))} h` : `${minutes} min`)

// ---- Our idea ------------------------------------------------------------------------

export interface Idea { lines: string[]; contests: Contest[]; events: PlannedCup[]; /** The split of the money, when nothing would come into one of the two pots. */ treasury: Pick<Treasury, 'fees' | 'shop'> | null }

const halfTo = <P extends 'prizes' | 'events'>(t: Pick<Treasury, 'fees' | 'shop'>, pot: P): Pick<Treasury, 'fees' | 'shop'> => {
  const other = pot === 'prizes' ? 'events' : 'prizes'
  return { fees: setPart(t.fees, pot, 50, other, pot), shop: setPart(t.shop, pot, 50, other, pot) }
}
const gets = (t: Pick<Treasury, 'fees' | 'shop'>, pot: 'prizes' | 'events') => t.fees[pot] + t.shop[pot] > 0
/** Half of everything is saved for events. For a page that found events with nothing to pay them. */
export const halfToEvents = (t: Treasury): Treasury => ({ ...t, ...halfTo(t, 'events') })

/** A contest every half hour and two events, as far as there is room for them. Null when there is nothing to add. */
export function firstEvening({ economy: { treasury: t }, events = [] }: Book, symbol: string): Idea | null {
  const contests = t.contests.length >= MOST || t.contests.some(isShort) ? [] : [contestSchema.parse({ id: newId(), name: 'Best of the half hour', every: 'minute', step: 30, share: 5, winners: 3 })]
  const cups: LaunchCup[] = [
    launchCupSchema.parse({ name: 'First event', line: 'The first one of this game.', after: 60, lasts: 30, share: 15, winners: 5 }),
    launchCupSchema.parse({ name: 'Late event', line: 'The last one of the first evening.', after: 180, lasts: 60, share: 30, winners: 10 }),
  ]
  const planned: PlannedCup[] = []
  for (const cup of cups) {
    const next = { ...cup, id: newId() }
    if (events.length + planned.length < CUP_LIMITS.waiting && !events.some((e) => e.name === cup.name) && !Object.keys(launchEventProblems([...events, ...planned, next])).length) planned.push(next)
  }
  if (!contests.length && !planned.length) return null
  let split: Pick<Treasury, 'fees' | 'shop'> = { fees: t.fees, shop: t.shop }
  // As long as nothing is decided, the money finds its way to both by itself.
  const open = undecided(t)
  if (!open && contests.length && !gets(split, 'prizes')) split = halfTo(split, 'prizes')
  if (!open && planned.length && !gets(split, 'events')) split = halfTo(split, 'events')
  const treasury = split.fees === t.fees ? null : split
  // What they have in common is said once.
  const said = [...contests.map((c) => ({ name: c.name, when: '', text: describeContest(c, symbol) })), ...planned.map((e) => ({ name: e.name, when: `${eventLine(e)} `, text: describeContest({ ...e, every: 'event', sitOut: 0 }, symbol) }))]
    .map(({ name, when, text }) => { const [first = '', ...rest] = text.split(/(?<=\.) /); return { line: `${name}: ${when}${first}`, rest } })
  return {
    contests, events: planned, treasury,
    lines: [
      ...said.map((s) => s.line),
      [...new Set(said.toReversed().flatMap((s) => s.rest))].join(' '),
      ...(treasury ? [describeSplit(treasury.fees, 'fees')] : []),
    ],
  }
}

/** What the description says about times and is not planned yet. counts: contests that count already without having been added. */
export function stillSaid(timed: GamePlan['timed'], { economy, events = [] }: Pick<Book, 'economy'> & Partial<Book>, counts: readonly Contest[] = []): { contests: Contest[]; events: LaunchCup[] } {
  return {
    contests: (timed?.contests ?? []).filter((c) => ![...economy.treasury.contests, ...counts].some((x) => lengthOf(x) === lengthOf(c))),
    events: (timed?.events ?? []).filter((e) => !events.some((x) => x.after === e.after)),
  }
}
