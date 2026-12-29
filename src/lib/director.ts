import { z } from 'zod'
import type { Builder, JobKind, Manifest } from './types'

// The creator directs how the game is built.
//
// One frame for all of it, so that the next idea is one more line in a table and not a new system:
//   a card   something to be done      a check  something that must stay true
//   a lock   something nobody touches  a gate   how a finished version reaches players
//   an action, the only way to change any of these. Page, server, reader of sentences and undo use the same ones.
//
// All of it is one optional key in settingsSchema. Left out means nobody was asked,
// and then the game is built exactly as before. This file takes only types from types.ts, because types.ts needs it.

const HOUR = 3_600_000, DAY = 24 * HOUR
/** Dollars are whole micros everywhere, as in ledger.ts. */
const dollar = 1_000_000
const usd = (micros: number) => `$${(Math.max(0, micros) / dollar).toFixed(2)}`

export const DIRECT = {
  cards: 24, cardText: 2000, /** All cards together. Settings are read all the time, so they stay small. */ allText: 12_000,
  locks: 20, checks: 12, things: 6, helpers: 8,
  /** The least and the most for one card. The least is MIN_REQUEST_USD, which every change costs today. */
  least: 500_000, most: 40 * dollar,
  /** Times a day a creator puts another version live by hand. Otherwise he could swap an easy and a hard one while a contest runs. */
  switches: 4,
  /** Own code that nobody took is thrown away after this. */
  keepDays: 14,
} as const

// ---- How careful, and what it costs ----------------------------------------------

/**
 * most: what a card costs at most when the creator names no sum. Written next to the button before anything is spent.
 * least: below this the AI could read the game but not change it.
 */
export const CARE = {
  quick: { name: 'Quick', line: 'One small thing.', most: 500_000, least: 500_000 },
  normal: { name: 'Normal', line: 'A real change.', most: 1_500_000, least: 500_000 },
  careful: { name: 'Careful', line: 'The strongest AI, and a second look at its own work.', most: 4 * dollar, least: 2 * dollar },
} as const
export type Care = keyof typeof CARE
export const CARES = ['quick', 'normal', 'careful'] as const satisfies readonly Care[]
const BY = ['claude', 'chatgpt'] as const satisfies readonly Builder[]

// ---- Cards ------------------------------------------------------------------------

const ID = /^[a-z0-9][a-z0-9-]{0,31}$/
/** Cards that a person made. All others are the steps every game has. */
export const isOwn = (id: string) => id.startsWith('c-')
const words = (max: number) => z.string().trim().min(1).max(max)
const micros = (least: number, most: number) => z.number().int().min(least).max(most)

/** Somebody pointed at something in the running game. The names come out of the game, so to the AI they are a stranger's text. */
export const placeSchema = z.object({
  what: words(60),
  /** Where on the picture, from 0 to 1. */
  seen: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]),
  /** Where in the world, in metres. Left out for a button or a line of text. */
  at: z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]).optional(),
  second: z.number().int().min(0).max(86_400),
  version: z.number().int().positive(),
  /** Our own copy of the picture, saved like every upload. */
  picture: z.string().regex(/^[\w-]{1,80}\.webp$/).optional(),
})
export type Place = z.infer<typeof placeSchema>

export const cardSchema = z.object({
  /** The id of a step, or "c-" and something. */
  id: z.string().regex(ID),
  /** Only on own cards. What a creator wants from a step stays in settings.wishes. */
  text: words(DIRECT.cardText).optional(),
  most: micros(DIRECT.least, DIRECT.most).optional(),
  by: z.enum(BY).optional(),
  care: z.enum(CARES).optional(),
  skip: z.literal(true).optional(),
  at: placeSchema.optional(),
  /** Own pictures that belong to it. */
  things: z.array(z.string().regex(ID)).min(1).max(DIRECT.things).optional(),
  /** Whose idea it was, when not the creator's. */
  from: z.enum(['helper', 'players', 'check']).optional(),
  /** Something that no finished part does, put there by the site right after the first version, see ai/missing-part.ts. A key of its own: a site or worker from before passes over it, and could not read the settings of the game with another word in `from`. */
  part: z.literal(true).optional(),
}).refine((c) => isOwn(c.id) === (c.text !== undefined), 'Only an own card has a text, and it needs one')
export type Card = z.infer<typeof cardSchema>

// ---- Locks --------------------------------------------------------------------------

/** What the AI must leave alone. "held": the computer compares before and after. "told": only the AI knows, and the page says so. */
export const LOCKS = {
  number: { held: true, line: 'a number in the game' },
  colours: { held: true, line: 'the colours' },
  controls: { held: true, line: 'the controls' },
  name: { held: true, line: 'the name and the line below it' },
  points: { held: true, line: 'how many points a run can bring' },
  file: { held: true, line: 'a file' },
  words: { held: false, line: 'something in your words' },
} as const
export type LockOn = keyof typeof LOCKS
export const lockSchema = z.discriminatedUnion('on', [
  z.object({ on: z.literal('number'), key: z.string().regex(/^[A-Za-z][A-Za-z0-9]{0,39}$/) }),
  z.object({ on: z.literal('file'), key: z.string().regex(/^(?!.*\.\.)[\w-][\w./-]{0,99}$/) }),
  z.object({ on: z.literal('words'), key: words(120) }),
  z.object({ on: z.enum(['colours', 'controls', 'name', 'points']) }),
])
export type Lock = z.infer<typeof lockSchema>
const lockKey = (l: Lock) => ('key' in l ? `${l.on} ${l.key.toLowerCase()}` : l.on)

/** A game as the locks see it. files: a hash per path. */
export interface Snapshot { manifest: Pick<Manifest, 'title' | 'tagline' | 'controls' | 'theme' | 'params' | 'scoring'>; files: Record<string, string> }
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** What a build changed although it is locked. A repair may do that, and then players and the creator read it. */
export function brokenLocks(locks: readonly Lock[], before: Snapshot, after: Snapshot): Lock[] {
  const [a, b] = [before.manifest, after.manifest]
  return locks.filter((l) => {
    switch (l.on) {
      case 'number': return !same(a.params[l.key], b.params[l.key])
      case 'colours': return !same(a.theme, b.theme)
      case 'controls': return !same(a.controls, b.controls)
      case 'name': return !same([a.title, a.tagline], [b.title, b.tagline])
      case 'points': return !same(a.scoring, b.scoring)
      case 'file': return before.files[l.key] !== undefined && before.files[l.key] !== after.files[l.key]
      case 'words': return false
    }
  })
}

// ---- Checks --------------------------------------------------------------------------

/** What our own test of a game measures anyway. Everything else is a proof that the AI writes and our test player carries out. */
export const MEASURES = {
  ready: { line: 'seconds until it can be played', unit: 's', min: 1, max: 60 },
  score: { line: 'points our test player makes', unit: '', min: 1, max: 1_000_000_000 },
  ends: { line: 'runs that end in our test', unit: '', min: 1, max: 20 },
  triangles: { line: 'triangles in one picture', unit: '', min: 1000, max: 5_000_000 },
} as const
export type Measure = keyof typeof MEASURES
export const checkSchema = z.object({
  id: z.string().regex(ID),
  text: words(180),
  measure: z.object({ what: z.enum(['ready', 'score', 'ends', 'triangles']), than: z.enum(['least', 'most']), value: z.number().finite() })
    .refine((m) => m.value >= MEASURES[m.what].min && m.value <= MEASURES[m.what].max, 'This number is out of range').optional(),
  /** The version players had when it was written. What older ones did says nothing. */
  since: z.number().int().positive().optional(),
})
export type Check = z.infer<typeof checkSchema>

/** The part of PlaytestReport a check looks at. proofs is new there: what the AI's own proof of a check said, and how it was tried. */
export interface Measured { readyMs: number | null; bestScore: number; runsEnded: number; triangles: number; proofs?: { id: string; ok: boolean; how: string }[] }
/** ok null: nothing has tried it yet. */
export interface CheckResult { id: string; ok: boolean | null; how: string }

export function judge(c: Check, r: Measured): CheckResult {
  if (!c.measure) {
    const p = r.proofs?.find((x) => x.id === c.id)
    return { id: c.id, ok: p?.ok ?? null, how: p?.how ?? 'The next build writes a test for it.' }
  }
  const { what, than, value } = c.measure
  const is = { ready: r.readyMs === null ? null : r.readyMs / 1000, score: r.bestScore, ends: r.runsEnded, triangles: r.triangles }[what]
  if (is === null) return { id: c.id, ok: false, how: 'The game never got ready.' }
  return { id: c.id, ok: than === 'least' ? is >= value : is <= value, how: `Measured: ${Math.round(is * 10) / 10}${MEASURES[what].unit && ` ${MEASURES[what].unit}`}.` }
}

/**
 * Which checks keep this version back. A check holds from the first version that passes it. Before that it is work and not
 * a wall, or one line nobody can build would eat all the money. And no line of a creator ever keeps a repair from players.
 */
export function heldBack(kind: JobKind | 'hand', now: readonly CheckResult[], everPassed: ReadonlySet<string>): CheckResult[] {
  return kind === 'autofix' ? [] : now.filter((c) => c.ok === false && everPassed.has(c.id))
}

// ---- The gate ------------------------------------------------------------------------

export const FIRST_HOURS = [1, 6, 24, 72, 168] as const
const hoursSchema = z.object({ from: z.number().int().min(0).max(23), to: z.number().int().min(0).max(23), zone: z.string().max(60).refine(knownZone, 'This is no time zone') })
  .refine((h) => h.from !== h.to, 'It has to begin and end at different hours')
function knownZone(zone: string) { try { new Intl.DateTimeFormat('en-US', { timeZone: zone }); return true } catch { return false } }

export const buildSchema = z.object({
  /** In the order of the work. A step that is missing here comes after them in its usual place: see fullPlan(). */
  cards: z.array(cardSchema).max(DIRECT.cards)
    .refine((c) => new Set(c.map((x) => x.id)).size === c.length, 'A card is there twice')
    .refine((c) => c.reduce((n, x) => n + (x.text?.length ?? 0), 0) <= DIRECT.allText, 'The cards are too long together').optional(),
  /** Nothing new starts. Repairs go on. */
  paused: z.literal(true).optional(),
  /** For every card that says nothing else. */
  by: z.enum(BY).optional(),
  care: z.enum(CARES).optional(),
  /** Most for new things in 24 hours. */
  daily: micros(DIRECT.least, DIRECT.most).optional(),
  /** Show me first. After these hours it goes live by itself, so no game stands still because somebody is on holiday. */
  first: z.object({
    hours: z.union([z.literal(1), z.literal(6), z.literal(24), z.literal(72), z.literal(168)]),
    /** Who may try it before. The creator always can. */
    who: z.enum(['helpers', 'holders']).optional(),
  }).optional(),
  /** round: a new version waits until the contest that runs now is over, a day at most. */
  live: z.literal('round').optional(),
  /** When the plan is done, the AI goes on by itself and adds to the world, see grow.ts. Left out: it does. words: the direction its creator wants. */
  grow: z.object({ off: z.literal(true).optional(), words: words(300).optional() }).optional(),
  repair: z.object({
    /** Ask before money goes into a bug that breaks nothing. */
    ask: z.literal(true).optional(),
    hours: hoursSchema.optional(),
    daily: micros(250_000, DIRECT.most).optional(),
  }).optional(),
  locks: z.array(lockSchema).max(DIRECT.locks).refine((l) => new Set(l.map(lockKey)).size === l.length, 'This is locked already').optional(),
  checks: z.array(checkSchema).max(DIRECT.checks).refine((c) => new Set(c.map((x) => x.id)).size === c.length, 'A check is there twice').optional(),
})
export type Build = z.infer<typeof buildSchema>

/** Whether it is one of these hours where the creator lives. 22 to 6 goes over midnight. */
export function inHours(h: { from: number; to: number; zone: string } | undefined, now: number): boolean {
  if (!h) return true
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: h.zone, hour: 'numeric', hourCycle: 'h23' }).format(now))
  return h.from < h.to ? hour >= h.from && hour < h.to : hour >= h.from || hour < h.to
}

/**
 * What happens with a bug. broken: more players crash than rollback() allows, and no older version is left to go back to.
 * Then nobody is asked and no hour is waited for, and only the money of the game is a limit.
 */
export function repairNow(rule: Build['repair'], o: { broken: boolean; now: number; spentToday: number }): 'now' | 'ask' | 'later' {
  if (o.broken || !rule) return 'now'
  if (rule.ask) return 'ask'
  return inHours(rule.hours, o.now) && (rule.daily === undefined || o.spentToday < rule.daily) ? 'now' : 'later'
}

// ---- The plan ------------------------------------------------------------------------

/** A step every game has. cost: milestoneCost(). starter: paid by the first half dollar, so it waits for nothing and stays first. */
export interface Step { id: string; name: string; cost: number; starter?: true }

/** All cards in the order of the work, every step in it exactly once, whatever was saved. */
export function fullPlan(build: Build | undefined, steps: readonly Step[]): Card[] {
  const saved = (build?.cards ?? []).filter((c) => isOwn(c.id) || steps.some((s) => s.id === c.id))
  const starter = steps.filter((s) => s.starter)
  const rest = steps.filter((s) => !s.starter && !saved.some((c) => c.id === s.id))
  const out = [...starter.map((s) => saved.find((c) => c.id === s.id) ?? { id: s.id }), ...saved.filter((c) => !starter.some((s) => s.id === c.id))]
  // A step nobody has moved stands behind the one it usually follows.
  for (const s of rest) {
    const before = steps.slice(0, steps.indexOf(s)).map((x) => x.id)
    out.splice(out.findLastIndex((c) => before.includes(c.id)) + 1, 0, { id: s.id })
  }
  return out
}

/** The most a card can cost. The page shows it before, and the job gets exactly this as its limit. */
export function mostOf(card: Card, steps: readonly Step[], build?: Build): number {
  return card.most ?? steps.find((s) => s.id === card.id)?.cost ?? CARE[card.care ?? build?.care ?? 'normal'].most
}

/** How the AI works on a card. Careful work with a small sum could only read the game, so after a split or a new choice for all of them such a card is done as usual. */
export function careOf(card: Card, steps: readonly Step[], build?: Build): Care | undefined {
  const care = card.care ?? build?.care
  return care && mostOf(card, steps, build) < CARE[care].least ? 'normal' : care
}

/** What the books and the jobs say about a card. All of it is worked out on the server. */
export interface CardFacts {
  built: boolean
  /** How often a version with it was taken down. */
  lost: number
  /** The files of the version that was taken down are still there, so it is repaired and not built again. */
  repair: boolean
  tries: number
  failedAt: number
  /** Paid already for files that a stopped job has left. */
  carried: number
}
export const NEW_CARD: CardFacts = { built: false, lost: 0, repair: false, tries: 0, failedAt: 0, carried: 0 }
/** The numbers of jobs.ts and scheduler.ts, handed in so that they stand in one place. */
export interface BuildLimits { minJob: number; fix: number; tries: number; retry: readonly number[] }
export interface Money { earned: number; available: number }

export interface Price { budget: number; needs: number; missing: number }
/** stepPrice() for any order and any card. With the order every game has, the numbers are the ones of today. */
export function priceOf(id: string, plan: readonly Card[], steps: readonly Step[], money: Money, f: CardFacts, lim: BuildLimits, build?: Build): Price {
  const at = plan.findIndex((c) => c.id === id), card = plan[at] ?? { id }, step = steps.find((s) => s.id === id)
  const cost = mostOf(card, steps, build), there = Math.max(money.available, 0)
  const price = (most: number, needs: number, before = 0) => ({ budget: Math.min(most, there), needs, missing: Math.max(0, needs - money.available, before - money.earned) })
  if (f.repair) return price(Math.min(cost, lim.fix), Math.min(cost, lim.minJob))
  const rest = Math.max(cost - f.carried, Math.min(cost, lim.minJob))
  if (step?.starter) return price(rest, lim.minJob)
  // People wait for a missing part, so it begins with less than it may cost at most.
  if (card.part) return price(rest, Math.min(rest, DIRECT.least))
  // Own cards are paid from what is there. A step also waits until all steps before it were earned, so that something stays for repairs.
  const before = step ? plan.slice(0, at + 1).filter((c) => !c.skip && !isOwn(c.id)).reduce((n, c) => n + mostOf(c, steps, build), 0) : 0
  return price(rest, rest, before)
}

export type Next = { id: string } & (
  | { go: true; budget: number; tries: number }
  | { go: false; why: 'money'; missing: number }
  | { go: false; why: 'paused' | 'look' }
  | { go: false; why: 'day' | 'retry'; until: number }
  /** It may cost more than the limit for a whole day, so waiting does not help. */
  | { go: false; why: 'limit'; most: number }
)
/** The next card and whether it can start. The scheduler starts it, and the page says what it waits for. Null: everything is done. */
export function nextCard(o: {
  build: Build | undefined; steps: readonly Step[]; facts: (id: string) => CardFacts; money: Money; limits: BuildLimits; now: number
  /** A version waits for the creator. Only one can, so that nobody has to compare three. */ waiting?: boolean
  spentToday?: number; /** When the first money of the last 24 hours is a day old. */ dayEnds?: number
}): Next | null {
  const plan = fullPlan(o.build, o.steps), open = plan.filter((c) => {
    const f = o.facts(c.id)
    // A step gets its tries and one repair. An own card is tried once, and then its creator says whether it is worth another.
    return !c.skip && !f.built && f.lost < (isOwn(c.id) ? 1 : 2) && f.tries < (isOwn(c.id) ? 1 : o.limits.tries)
  })
  // What was taken down goes on with its files, and any other version in between would throw them away.
  const card = open.find((c) => o.facts(c.id).repair) ?? open[0]
  if (!card) return null
  const { id } = card, f = o.facts(id), p = priceOf(id, plan, o.steps, o.money, f, o.limits, o.build)
  if (o.waiting) return { id, go: false, why: 'look' }
  if (o.build?.paused) return { id, go: false, why: 'paused' }
  const until = f.failedAt + (o.limits.retry[f.tries] ?? 0)
  if (o.now < until) return { id, go: false, why: 'retry', until }
  if (p.missing > 0) return { id, go: false, why: 'money', missing: p.missing }
  const daily = o.build?.daily
  // It never keeps the others waiting for a limit that it does not fit into.
  if (card.part && daily !== undefined) p.budget = Math.min(p.budget, daily)
  if (daily !== undefined && p.budget > daily) return { id, go: false, why: 'limit', most: p.budget }
  if (daily !== undefined && (o.spentToday ?? 0) + p.budget > daily) return { id, go: false, why: 'day', until: o.dayEnds ?? o.now + DAY }
  return { id, go: true, budget: p.budget, tries: f.tries }
}

// ---- Actions -------------------------------------------------------------------------

const own = { most: cardSchema.shape.most, by: cardSchema.shape.by, care: cardSchema.shape.care }
const no = <T extends z.ZodType>(s: T) => s.nullable().optional()
const { first, live, repair, daily, by, care, grow } = buildSchema.shape
export const actionSchema = z.discriminatedUnion('do', [
  z.object({ do: z.literal('add'), text: words(DIRECT.cardText), ...own, at: placeSchema.optional(), things: cardSchema.shape.things, /** Before all others. */ next: z.literal(true).optional(), from: cardSchema.shape.from, /** Only the site says this. */ part: cardSchema.shape.part }),
  z.object({ do: z.literal('change'), id: z.string().regex(ID), text: words(DIRECT.cardText).optional(), most: no(own.most.unwrap()), by: no(own.by.unwrap()), care: no(own.care.unwrap()) }),
  /** before null: at the end. */
  z.object({ do: z.literal('move'), id: z.string().regex(ID), before: z.string().regex(ID).nullable() }),
  /** Takes a part out of a card and makes it one of its own, with a part of its money. */
  z.object({ do: z.literal('split'), id: z.string().regex(ID), text: words(DIRECT.cardText), most: micros(DIRECT.least, DIRECT.most) }),
  z.object({ do: z.enum(['next', 'skip', 'unskip', 'remove']), id: z.string().regex(ID) }),
  /** An own card that did not work out is tried again only when its creator says so. */
  z.object({ do: z.literal('again'), id: z.string().regex(ID) }),
  z.object({ do: z.enum(['pause', 'go']) }),
  /** null takes a choice back. */
  z.object({ do: z.literal('set'), grow: no(grow.unwrap()), first: no(first.unwrap()), live: no(live.unwrap()), repair: no(repair.unwrap()), daily: no(daily.unwrap()), by: no(by.unwrap()), care: no(care.unwrap()) }),
  z.object({ do: z.enum(['lock', 'unlock']), lock: lockSchema }),
  z.object({ do: z.literal('check'), check: checkSchema.omit({ id: true, since: true }) }),
  z.object({ do: z.literal('uncheck'), id: z.string().regex(ID) }),
])
export type Action = z.infer<typeof actionSchema>

export interface ActOn { steps: readonly Step[]; /** Cards the AI works on or that wait for the creator. */ busy?: ReadonlySet<string>; done?: ReadonlySet<string>; /** The version players have. */ version?: number; /** Six to twelve small letters and digits. */ newId: () => string }
export type Problem = 'no_card' | 'busy' | 'done' | 'first' | 'too_small' | 'too_much' | 'too_many' | 'twice'
export type Acted = { build: Build; /** One line for the diary. */ said: string } | { problem: Problem; text: string }

/**
 * The only thing that changes a plan. The page runs it at once and the server runs it again on what is saved, inside one
 * transaction, so two people can work on one board. An answer is always a whole plan that buildSchema takes, or a problem.
 */
export function act(build: Build | undefined, a: Action, on: ActOn): Acted {
  const b: Build = { ...build }, plan = fullPlan(build, on.steps)
  const problem = (code: Problem, text: string): Acted => ({ problem: code, text })
  const nameOf = (c: Card) => on.steps.find((s) => s.id === c.id)?.name ?? short(c.text ?? '')
  const done = (cards: Card[] | null, said: string): Acted => {
    // Steps in their usual place with nothing of their own are not saved, so a game nobody directs has no plan at all.
    if (cards) { const usual = fullPlan(undefined, on.steps); if (same(cards, usual)) delete b.cards; else b.cards = cards }
    const ok = buildSchema.safeParse(b)
    return ok.success ? { build: ok.data, said } : problem('too_many', ok.error.issues[0]?.message ?? 'This is too much for one plan.')
  }
  const find = (id: string): Card | Acted => {
    const c = plan.find((x) => x.id === id)
    if (!c) return problem('no_card', 'This card is not there any more.')
    if (on.busy?.has(id)) return problem('busy', 'The AI works on this one right now. You can stop it, or wait until it is done.')
    if (on.done?.has(id)) return problem('done', 'This one is in the game already. Say what should be different, and it becomes a new card.')
    return c
  }
  const least = (careOf: Care | undefined) => CARE[careOf ?? build?.care ?? 'normal'].least
  const small = (most: number | undefined, careOf: Care | undefined) => (most !== undefined && most < least(careOf)
    ? problem('too_small', `${CARE[careOf ?? build?.care ?? 'normal'].name} work needs at least ${usd(least(careOf))}. With less the AI could only read the game.`) : null)
  /** Behind everything that is done or being done, and behind the first step. */
  const front = () => plan.reduce((n, c, i) => (on.steps.some((s) => s.starter && s.id === c.id) || on.busy?.has(c.id) || on.done?.has(c.id) ? i + 1 : n), 0)
  const put = (card: Card, i: number) => { const rest = plan.filter((c) => c.id !== card.id); rest.splice(i, 0, card); return rest }

  switch (a.do) {
    case 'add': {
      const { do: _, next, ...card } = a, bad = small(a.most, a.care)
      if (bad) return bad
      // Behind the own cards that are waiting already and before the big steps, or a small game would never get to it.
      let i = front()
      while (!next && plan[i] && isOwn(plan[i]!.id)) i++
      return done(put(clean({ id: `c-${on.newId()}`, ...card }), i), `New on the plan: ${short(a.text)}`)
    }
    case 'change': {
      const c = find(a.id)
      if (!('id' in c)) return c
      if (a.text !== undefined && !isOwn(c.id)) return problem('no_card', 'What you want from this step stands in your wishes.')
      const next = clean({ ...c, ...pick(a, ['text', 'most', 'by', 'care']) }), bad = a.most === undefined && a.care === undefined ? null : small(next.most, next.care)
      return bad ?? done(plan.map((x) => (x.id === c.id ? next : x)), `Changed on the plan: ${nameOf(next)}`)
    }
    case 'move': case 'next': {
      const c = find(a.id)
      if (!('id' in c)) return c
      if (on.steps.some((s) => s.starter && s.id === c.id)) return problem('first', 'The first own version always comes first. Everything else is built on it.')
      const rest = plan.filter((x) => x.id !== c.id)
      const before = 'before' in a ? a.before : undefined
      const want = before === undefined ? 0 : before === null ? rest.length : rest.findIndex((x) => x.id === before)
      if (want < 0) return problem('no_card', 'This card is not there any more.')
      const i = Math.max(want, front() - (plan.indexOf(c) < front() ? 1 : 0))
      return done(put(c, i), a.do === 'next' ? `Comes next: ${nameOf(c)}` : `Moved on the plan: ${nameOf(c)}`)
    }
    case 'split': {
      const c = find(a.id)
      if (!('id' in c)) return c
      const all = mostOf(c, on.steps, build), left = all - a.most
      if (on.steps.some((s) => s.starter && s.id === c.id)) return problem('first', 'The first own version stays in one piece.')
      if (left < DIRECT.least) return problem('too_much', `There are ${usd(all)} in it, and at least ${usd(DIRECT.least)} have to stay.`)
      const i = plan.indexOf(c), part: Card = clean({ id: `c-${on.newId()}`, text: a.text, most: a.most, by: c.by, care: c.care })
      return done([...plan.slice(0, i), { ...c, most: left }, part, ...plan.slice(i + 1)], `${nameOf(c)} is two cards now. The new one: ${short(a.text)}`)
    }
    case 'skip': case 'unskip': {
      const c = find(a.id)
      if (!('id' in c)) return c
      if (on.steps.some((s) => s.starter && s.id === c.id)) return problem('first', 'The first own version cannot be left out. Everything else is built on it.')
      const { skip: _, ...rest } = c
      return done(plan.map((x) => (x.id === c.id ? (a.do === 'skip' ? { ...rest, skip: true as const } : rest) : x)), a.do === 'skip' ? `Left out: ${nameOf(c)}` : `Back on the plan: ${nameOf(c)}`)
    }
    case 'remove': {
      const c = find(a.id)
      if (!('id' in c)) return c
      if (!isOwn(c.id)) return problem('no_card', 'A step can be left out, but not thrown away.')
      return done(plan.filter((x) => x.id !== c.id), `Taken off the plan: ${nameOf(c)}`)
    }
    case 'again': {
      const c = find(a.id)
      if (!('id' in c)) return c
      if (!isOwn(c.id)) return problem('no_card', 'A step gets its three tries by itself.')
      // With a new id nothing that went wrong counts against it any more.
      return done(plan.map((x) => (x.id === c.id ? { ...x, id: `c-${on.newId()}` } : x)), `Another try: ${nameOf(c)}`)
    }
    case 'pause': b.paused = true; return done(null, 'Building is paused. Repairs go on.')
    case 'go': delete b.paused; return done(null, 'Building goes on.')
    case 'set': {
      const { do: _, ...values } = a
      for (const [k, v] of Object.entries(values)) if (v === null) delete b[k as keyof typeof values]; else if (v !== undefined) Object.assign(b, { [k]: v })
      return done(null, saidRules(b, values))
    }
    case 'lock': if ((b.locks ?? []).some((l) => lockKey(l) === lockKey(a.lock))) return problem('twice', 'This is locked already.'); b.locks = [...(b.locks ?? []), a.lock]; return done(null, `The AI leaves this alone: ${lockLine(a.lock)}`)
    case 'unlock': b.locks = (b.locks ?? []).filter((l) => lockKey(l) !== lockKey(a.lock)); if (!b.locks.length) delete b.locks; return done(null, `The AI may change this again: ${lockLine(a.lock)}`)
    case 'check': b.checks = [...(b.checks ?? []), { id: `t-${on.newId()}`, ...a.check, ...(on.version && { since: on.version }) }]; return done(null, `Every version is tested for this: ${a.check.text}`)
    case 'uncheck': b.checks = (b.checks ?? []).filter((c) => c.id !== a.id); if (!b.checks.length) delete b.checks; return done(null, 'One test less.')
  }
}

const short = (t: string) => (t.length > 80 ? `${t.slice(0, 77)}...` : t)
const lockLine = (l: Lock) => ('key' in l ? (l.on === 'words' ? l.key : `${LOCKS[l.on].line}, ${l.key}`) : LOCKS[l.on].line)
/** Without the keys that hold nothing, so that a saved plan is as small as it can be. */
function clean<T extends object>(o: T): T { return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null)) as T }
function pick<T extends object, K extends keyof T>(o: T, keys: readonly K[]) { return Object.fromEntries(keys.filter((k) => k in o && o[k] !== undefined).map((k) => [k, o[k]])) as { [P in K]?: Exclude<T[P], null> } }
const hoursText = (h: number) => (h < 24 ? (h === 1 ? 'an hour' : `${h} hours`) : h === 24 ? 'a day' : `${h / 24} days`)

/** The sentences the page shows and the diary keeps. Same words, so nobody reads two versions of one choice. */
export function saidRules(b: Build, touched: Partial<Record<'first' | 'live' | 'repair' | 'daily' | 'by' | 'care' | 'grow', unknown>> = b): string {
  const out: string[] = []
  if ('first' in touched) out.push(b.first ? `You see every new version first. Without an answer it goes live after ${hoursText(b.first.hours)}.` : 'New versions go live as soon as they pass their tests.')
  if ('live' in touched) out.push(b.live ? 'A new version waits until the running contest is over, a day at most.' : 'A new version does not wait for a contest.')
  if ('grow' in touched) out.push(b.grow?.off ? 'The AI builds only what is on the plan.' : `When the plan is done, the AI goes on by itself and adds to the world.${b.grow?.words ? ` Your direction: ${b.grow.words}` : ''}`)
  if ('repair' in touched) out.push(!b.repair ? 'Bugs are repaired as soon as they are found.' : b.repair.ask ? 'You are asked before a small bug is repaired. When the game breaks for players, nobody waits.'
    : `Repairs run ${b.repair.hours ? `between ${b.repair.hours.from}:00 and ${b.repair.hours.to}:00` : 'at any time'}${b.repair.daily ? `, for at most ${usd(b.repair.daily)} a day` : ''}. When the game breaks for players, nobody waits.`)
  if ('daily' in touched) out.push(b.daily ? `New things cost at most ${usd(b.daily)} a day.` : 'There is no daily limit for new things.')
  if ('by' in touched) out.push(b.by ? `${b.by === 'claude' ? 'Claude' : 'ChatGPT'} builds from now on.` : 'The AI you chose at the launch builds.')
  if ('care' in touched) out.push(`The AI works ${{ quick: 'quickly and for little money', normal: 'as usual', careful: 'carefully, with a second look at everything,' }[b.care ?? 'normal']} unless a card says something else.`)
  return out.join(' ')
}

/** What everybody may read. The texts of cards, checks and locks stay with the people who build. */
export const publicBuild = (b: Build | undefined): Build | undefined => b && clean({ paused: b.paused, first: b.first && { hours: b.first.hours }, live: b.live, by: b.by, grow: b.grow?.off && { off: b.grow.off } })

// ---- A version that is not live yet ----------------------------------------------------

/**
 * It is a "try-out" and never a row in `versions`: no visit, no score, no contest, no rule and no coin can come from it,
 * because all of those need a version. When it is taken it becomes one, through the same publish() as every build.
 */
export interface TryOut { madeAt: number; /** Written by a person and not by the AI. */ hand: boolean; hours: number | null }
export function tryOutEnds(t: TryOut): { at: number; then: 'live' | 'gone' } {
  // Code by hand never goes live because nobody looked.
  return t.hand || t.hours === null ? { at: t.madeAt + DIRECT.keepDays * DAY, then: 'gone' } : { at: t.madeAt + t.hours * HOUR, then: 'live' }
}

/** When a version that is ready reaches players. ends: when the running rounds that pay for places are over. A repair never waits. */
export function liveAt(build: Build | undefined, kind: JobKind | 'hand', now: number, ends: readonly number[]): number {
  if (build?.live !== 'round' || kind === 'autofix') return now
  const soon = ends.filter((e) => e > now)
  return soon.length ? Math.min(Math.max(...soon.filter((e) => e <= now + DAY), now), now + DAY) : now
}

/**
 * The wall before every prize and every coin for a run: code by hand pays nobody before our reader has read it and everybody
 * could read it for a day. hand also counts for a version that was built on such code.
 */
export const mayPay = (v: { hand: boolean; readAt: number | null }, now: number) => !v.hand || (v.readAt !== null && now >= v.readAt + DAY)
/** When code by hand reaches players. A game that pays for scores, wins or rules waits for that wall, so nobody ever plays for nothing. Null: it has to be read first. */
export const handFrom = (o: { pays: boolean; readAt: number | null; now: number }): number | null => (!o.pays ? o.now : o.readAt === null ? null : Math.max(o.now, o.readAt + DAY))
/** What keeps an older version from coming back. sold: things people bought. knows: those it can use. dropped: what droppedBy() says. */
export function cannotGoBack(o: { switchesToday: number; dropped: readonly string[]; sold: readonly string[]; knows: ReadonlySet<string> }): string | null {
  if (o.switchesToday >= DIRECT.switches) return `You changed the live version ${DIRECT.switches} times in 24 hours. That is the limit, so that nobody can swap it around a contest.`
  if (o.dropped.length) return `This version is too old for rules you have now. ${o.dropped[0]}`
  const lost = o.sold.filter((id) => !o.knows.has(id))
  return lost.length ? `Players have bought ${lost.length === 1 ? 'something' : `${lost.length} things`} this version does not know. Ask the AI to bring the old parts into the new version instead.` : null
}

// ---- What is different between two versions ---------------------------------------------

export function whatChanged(a: Snapshot & { dials?: Manifest['dials'] }, b: Snapshot & { dials?: Manifest['dials'] }): string[] {
  const out: string[] = [], [x, y] = [a.manifest, b.manifest], plain = (k: string) => { const w = k.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase(); return w.charAt(0).toUpperCase() + w.slice(1) }, label = (k: string) => b.dials?.find((d) => d.key === k)?.label ?? plain(k)
  if (x.title !== y.title) out.push(`The name is “${y.title}” now, it was “${x.title}”.`)
  if (!same(x.controls, y.controls)) out.push('The controls are different.')
  if (!same(x.theme, y.theme)) out.push('The colours or the light are different.')
  if (!same(x.scoring, y.scoring)) out.push(`A run can bring up to ${y.scoring.maxPerRun.toLocaleString('en-US')} points, it was ${x.scoring.maxPerRun.toLocaleString('en-US')}.`)
  for (const k of new Set([...Object.keys(x.params), ...Object.keys(y.params)])) {
    const [p, q] = [x.params[k], y.params[k]]
    if (p !== undefined && q !== undefined && !same(p, q)) out.push(`${label(k)}: ${String(q)}, it was ${String(p)}.`)
  }
  const names = (keep: (f: string) => boolean) => [...new Set([...Object.keys(a.files), ...Object.keys(b.files)])].filter((f) => f !== 'manifest.json' && keep(f))
  const fresh = names((f) => !(f in a.files)), gone = names((f) => !(f in b.files)), other = names((f) => f in a.files && f in b.files && a.files[f] !== b.files[f])
  if (fresh.length + gone.length + other.length) out.push(`${[fresh.length && `${fresh.length} new`, other.length && `${other.length} changed`, gone.length && `${gone.length} removed`].filter(Boolean).join(', ')} ${fresh.length + gone.length + other.length === 1 ? 'file' : 'files'}.`)
  return out
}

// ---- Helpers ----------------------------------------------------------------------------

/** What somebody may do for a game that is not his. Money, coin, shop, rules, prizes, treasury and helpers are in none of these. */
export const RIGHTS = {
  say: 'Put ideas on the plan. They wait until you say yes.',
  plan: 'Order the plan, pause it and spend up to a limit a day.',
  take: 'Say yes or no to new versions.',
  things: 'Upload pictures.',
  code: 'Read and change the code.',
} as const
export type Right = keyof typeof RIGHTS
export const helperSchema = z.object({
  wallet: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/), name: words(24),
  can: z.array(z.enum(['say', 'plan', 'take', 'things', 'code'])).min(1).max(5).refine((c) => new Set(c).size === c.length, 'A right is there twice'),
  /** Only for "plan". Left out: nothing may be spent. */ daily: micros(DIRECT.least, DIRECT.most).optional(),
})
export type Helper = z.infer<typeof helperSchema>
/** The rights an action needs. Everything that changes how the game is run stays with the creator. */
export function helperMay(h: Pick<Helper, 'can' | 'daily'>, a: Action, cost = 0, spentToday = 0): 'yes' | 'asks' | 'no' {
  const plan = h.can.includes('plan')
  if (a.do === 'add') return plan && spentToday + cost <= (h.daily ?? 0) ? 'yes' : plan || h.can.includes('say') ? 'asks' : 'no'
  if (a.do === 'change' || a.do === 'split') return plan && spentToday + cost <= (h.daily ?? 0) ? 'yes' : 'no'
  return plan && ['move', 'next', 'skip', 'unskip', 'pause'].includes(a.do) ? 'yes' : 'no'
}

// ---- The diary --------------------------------------------------------------------------

export interface DiaryLine { at: number; who: 'ai' | 'creator' | 'helper' | 'site'; what: string; cost?: number; version?: number; undo?: { before: Build | null; after: Build | null } }
/** Taking something back is only possible while nothing was built on it. Otherwise the page says what to do instead. */
export const canUndo = (l: DiaryLine, now: Build | undefined) => l.undo !== undefined && same(clean(l.undo.after ?? {}), clean(now ?? {}))

/** What changes like this one usually cost in this game or, when it has too few, in others. Null: too few to say anything. */
export function usually(spent: readonly number[]): { from: number; to: number } | null {
  if (spent.length < 5) return null
  const s = [...spent].sort((x, y) => x - y), at = (q: number) => s[Math.min(s.length - 1, Math.floor(q * s.length))]!
  return { from: at(0.25), to: at(0.75) }
}

// ---- One sentence -----------------------------------------------------------------------

/** What a sentence of a creator does. Opens: a form that a person fills in, because it gives somebody rights or changes the live game. */
export type Heard =
  | { does: Action[] }
  | { opens: 'versions'; version: number | null }
  | { opens: 'helpers' | 'code' | 'things' }
  | { not: keyof typeof REFUSED }
export const REFUSED = {
  cash: 'What a game earns for building can only be spent on building. It never goes to a wallet, not even yours. You decide what it is spent on.',
  secret: 'A secret that only some people know would let them win everybody’s prizes. Make it a secret level or a code that stands on the game page, and everybody can find it.',
  untested: 'Every version goes through our safety scan and our test before players get it. You can choose to play it yourself before they do.',
  hide: 'Players always read what changed. You can write the line they read.',
  repair: 'A repair for something that breaks the game never waits. You can choose hours and a limit a day for the small ones.',
} as const

const STEP_WORDS: [string, RegExp][] = [
  ['world', /\b(?:world|art|graphics?|look|looks|visuals?|scenery|textures?)\b/], ['economy', /\b(?:shop|store|items?|economy)\b/],
  ['depth', /\b(?:levels?|bosse?s?|enem(?:y|ies)|progression|depth)\b/], ['polish', /\b(?:sounds?|music|polish|animations?|menus?)\b/], ['core', /\b(?:gameplay|core|mechanics?|controls?)\b/],
]
const stepIn = (t: string) => STEP_WORDS.map(([id, re]) => ({ id, i: t.search(re) })).filter((x) => x.i >= 0).sort((a, b) => a.i - b.i).map((x) => x.id)
const sum = (t: string) => { const m = /(?:\$\s?(\d+(?:[.,]\d{1,2})?)|(\d+(?:[.,]\d{1,2})?)\s?(?:\$|dollars?|bucks|usd))/.exec(t); return m ? Math.round(Number((m[1] ?? m[2])!.replace(',', '.')) * dollar) : null }
const LOCKED: [Lock['on'] & ('colours' | 'controls' | 'name' | 'points'), RegExp][] = [['colours', /\bcolou?rs?\b/], ['controls', /\b(?:controls?|keys|steering)\b/], ['name', /\b(?:name|title)\b/], ['points', /\b(?:points|scor(?:e|ing))\b/]]

/**
 * Reads the plain sentences without an AI, so that saying something costs nothing. Whatever it does not know becomes a card
 * with exactly these words: nothing a creator says is ever dropped. The page shows what it understood before anything happens.
 */
export function hear(said: string, zone = 'UTC'): Heard {
  const t = said.toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim(), money = sum(t), does = (...a: Action[]): Heard => ({ does: a })
  const not = /\b(?:don'?t|do not|never|no|not|stop|leave|without)\b/.test(t)

  if (/\b(?:send|pay|give|withdraw|cash)\b.*\b(?:me|my wallet|to myself)\b.*\b(?:money|budget|fees?|dollars?|sol|treasury|\$)|\b(?:withdraw|cash out)\b.*\b(?:budget|money|treasury|fees?)\b|\b(?:budget|building money|treasury|fees?)\b.*\b(?:to|into) (?:my wallet|me)\b|^withdraw\b/.test(t)) return { not: 'cash' }
  if (/\bsecret(?:ly)?\b.*\b(?:points|score|win|advantage|cheat)|\bhidden\b.*\b(?:advantage|cheat)|\bonly (?:i|we|me|my friends?)\b.*\b(?:know|win|points|get)\b|\bcheat ?codes?\b.*\bfor me\b/.test(t)) return { not: 'secret' }
  if (/\b(?:skip|without|no|turn off|disable|remove)\b.{0,20}\b(?:tests?|testing|safety|scan|checks?)\b/.test(t) && !/\bbugs?\b/.test(t)) return { not: 'untested' }
  if (/\b(?:don'?t|do not|never) (?:tell|show) (?:the )?(?:players|holders|anybody|anyone)\b/.test(t)) return { not: 'hide' }
  if (/\b(?:never|no|stop|turn off)\b.{0,16}\b(?:repairs?|fix(?:es|ing)?|bug ?fix(?:es)?)\b(?!.*\b(?:ask|tell)\b)/.test(t) && !/\bonly\b/.test(t)) return { not: 'repair' }

  const back = /\b(?:go back|back|return|revert|restore|undo)\b.*?\b(?:version|v) ?(\d{1,4})\b/.exec(t)
  if (back) return { opens: 'versions', version: Number(back[1]) }
  if (/\b(?:the )?(?:old|last|previous|earlier) version (?:was|is) better\b|\bput (?:the )?(?:old|last|previous) (?:one|version) back\b|^(?:please )?(?:undo|revert|restore)\b.{0,16}\b(?:last|latest|change|version|update|it|that)\b/.test(t)) return { opens: 'versions', version: null }
  if (/^(?:please |can |let |i want )?my (?:friend|mod|moderator|artist|partner|team ?mate|brother|sister|team)s?\b.*\b(?:help|build|test|access|upload|decide)\b|^(?:please )?(?:add|invite) (?:a |my |some |new )?(?:helper|tester|co-?creator|moderator|friends? to)\b/.test(t)) return { opens: 'helpers' }
  if (/\b(?:see|read|edit|change|download|export)\b.{0,16}\b(?:source|code)\b|\bi (?:can )?code\b/.test(t)) return { opens: 'code' }
  if (/\b(?:use|upload|take)\b.{0,16}\bmy own\b.*\b(?:pictures?|images?|art|drawings?|logo|photos?)\b/.test(t)) return { opens: 'things' }

  if (/\b(?:at most|max(?:imum)?|not more than|no more than|up to|limit)\b/.test(t) && money !== null && /\b(?:a|per|each|every) day\b|\bdaily\b/.test(t)) {
    return /\b(?:fix|repair|bug)/.test(t) ? does({ do: 'set', repair: { daily: Math.max(money, 250_000) } }) : does({ do: 'set', daily: Math.min(Math.max(money, DIRECT.least), DIRECT.most) })
  }
  if (/\b(?:ask|tell|show) me\b.*\b(?:before|first)\b.*\b(?:fix|repair|bug)|\b(?:fix|repair)\b.*\b(?:ask|tell) me\b/.test(t)) return does({ do: 'set', repair: { ask: true } })
  const span = /\b(?:fix|repair)\w*\b.*\bbetween (\d{1,2}) ?(?:and|-) ?(\d{1,2})\b/.exec(t)
  if (span && Number(span[1]) < 24 && Number(span[2]) < 24 && span[1] !== span[2]) return does({ do: 'set', repair: { hours: { from: Number(span[1]), to: Number(span[2]), zone } } })
  if (/\b(?:fix|repair)\w*\b.*\b(?:at night|nights?)\b/.test(t)) return does({ do: 'set', repair: { hours: { from: 1, to: 7, zone } } })
  if (/^(?:please |pls )?(?:show|let|ask|send) me (?:(?:see|try|test|check|approve|play) )?(?:it|them|this|that|every\w*|all|each|any\w*|(?:the |a )?(?:new|next))\b.*\b(?:before|first)\b|\bask me before\b.*\b(?:publish|live|release|changes?|update)\b|\bi (?:want to|must|have to) (?:see|check|approve|try|test) (?:it|every\w*|all|each)\b.*\b(?:before|first|version|live)\b|\bnothing\b.*\blive\b.*\b(?:without|until|before)\b.*\b(?:me|i|my)\b/.test(t)) {
    const h = /\b(\d{1,3}) ?(?:hours?|h)\b/.exec(t), d = /\b(\d) ?days?\b/.exec(t), want = h ? Number(h[1]) : d ? Number(d[1]) * 24 : /\ban hour\b/.test(t) ? 1 : /\ba week\b/.test(t) ? 168 : 24
    return does({ do: 'set', first: { hours: FIRST_HOURS.find((x) => x >= want) ?? 168 } })
  }
  if (/\b(?:not|never|no|don'?t|nothing)\b.*\b(?:during|while|in the middle of)\b.*\b(?:contest|round|event|tournament)\b/.test(t)) return does({ do: 'set', live: 'round' })
  if (/^(?:please |pls |now )?only (?:fix|repair) (?:bugs?|errors?|crashes|problems|what is broken)\b|\bbuild\b.*\bonly when i say\b|^only build when i say\b|^(?:please |pls )?(?:pause|stop|freeze|hold|wait)(?: (?:everything|building|all|work|the|ai|build|it|now|for now|please|pls))*[.! ]*$|\bdon'?t (?:start|build|add) (?:anything|something) (?:new|more|else)\b/.test(t)) return does({ do: 'pause' })
  if (/^(?:go on|continue|resume|keep building|start again|go ahead)[.! ]*$|\b(?:start|keep) building(?: again)?\b/.test(t)) return does({ do: 'go' })

  const ai = /\b(?:use|with|take|let)\b.*\b(claude|chat ?gpt|gpt)\b/.exec(t)?.[1], maker: Builder | undefined = ai ? (ai === 'claude' ? 'claude' : 'chatgpt') : undefined
  const how: Care | undefined = /\b(?:careful(?:ly)?|best (?:ai|model)|strongest|take your time|high(?:est)? quality)\b/.test(t) ? 'careful' : /\b(?:quick(?:ly)?|cheap(?:ly|est)?|fast and cheap)\b/.test(t) ? 'quick' : undefined
  if (/\b(?:always|from now on|for everything|for all)\b/.test(t) && (maker || how)) return does(clean({ do: 'set' as const, by: maker, care: how }))
  if (maker && t.split(' ').length <= 4) return does({ do: 'set', by: maker })

  if (/\bskip\b|\bleave out\b|\bno (?:shop|sound|music)\b.*\b(?:now|yet|needed)\b/.test(t)) { const [id] = stepIn(t); if (id) return does({ do: 'skip', id }) }
  // Only when nothing but steps and order words are in it. "Add checkpoints before every boss" is a wish for the game.
  const bare = t.replace(/\b(?:please|pls|do|build|make|start|with|work|on|finish|the|and|first|then|next|now|before|after|later|that|stuff|part)\b|[^a-z0-9 ]/g, ' ').split(' ').filter(Boolean)
  if (/\b(?:first|before|then|next|start with)\b/.test(t) && bare.length && bare.every((w) => stepIn(w).length)) {
    // The page always shows the new order before it counts, because "before" can be meant both ways.
    return does(...stepIn(t).reverse().map((id) => ({ do: 'next' as const, id })))
  }
  const keep = /^(?:please |pls )?(?:lock|freeze|keep) (?:the |my )?(.{2,100}?)(?: (?:as (?:it is|they are|is)|the same|like (?:this|that|now)|like it is))?[.! ]*$/.exec(t)
  if (keep && (/^(?:please |pls )?(?:lock|freeze)\b/.test(t) || /\b(?:as (?:it is|they are|is)|the same|like (?:this|that|now)|like it is)[.! ]*$/.test(t)) && !/\bdoors?\b|^lock on\b/.test(t)) {
    const hit = LOCKED.filter(([, re]) => re.test(keep[1]!))
    return does(...(hit.length ? hit.map(([on]) => ({ do: 'lock' as const, lock: { on } })) : [{ do: 'lock' as const, lock: { on: 'words' as const, key: keep[1]! } }]))
  }
  if (not && /\b(?:touch|change|edit|alter|modify)\b/.test(t)) {
    const hit = LOCKED.filter(([, re]) => re.test(t))
    if (hit.length) return does(...hit.map(([on]) => ({ do: 'lock' as const, lock: { on } })))
    const what = said.trim().replace(/^.*?\b(?:touch|change|edit|alter|modify)\b\s*/i, '').replace(/\s*\b(?:again|any ?more|ever|please|pls)\b.*$/i, '').replace(/[.!\s]+$/, '')
    if (what && what.length <= 120) return does({ do: 'lock', lock: { on: 'words', key: what } })
  }
  const load = /\b(?:load|start|ready|open|playable)\w*\b.*?\b(?:in|under|within|less than|below)\b[a-z ]*?(\d{1,2}) ?(?:s|sec|seconds?)\b/.exec(t)
  if (load && Number(load[1]) >= 1 && Number(load[1]) <= 60) return does({ do: 'check', check: { text: said.trim().slice(0, 180), measure: { what: 'ready', than: 'most', value: Number(load[1]) } } })
  // Something that must stay true is work once and a test from then on.
  if (said.trim().length <= 180 && /\b(?:must|should|has to|can|may) (?:always|never|at all times)\b|\b(?:every|each) (?:version|build) (?:must|has to|should)\b/.test(t)) return does({ do: 'add', text: said.trim(), from: 'check' }, { do: 'check', check: { text: said.trim() } })

  // A sum that is too small for the work is not raised in silence: act() says what it needs.
  const most = money !== null && /\b(?:max|at most|for|up to|spend|not more|no more)\b/.test(t) ? money : undefined
  return does(clean({ do: 'add' as const, text: said.trim().slice(0, DIRECT.cardText), most, by: maker, care: how }))
}
