import type { Contest, Economy, Treasury } from './types'

// How short a round can be and how much may leave a pot in 24 hours. The pages, the server and the reader of
// sentences all ask here, so what a creator can set, what a player is told and what is paid are the same thing.
// Why each number is what it is: docs/CREATOR-RULES.md, "Minutes and hours".

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR, WEEK = 7 * DAY

// ---- How often -----------------------------------------------------------------

export const UNITS = { minute: MINUTE, hour: HOUR, day: DAY, week: WEEK } as const
/** "every 30 minutes" is { every: 'minute', step: 30 }. Without a step it is every one of them. */
export interface Rhythm { every: Contest['every']; step?: number }

export const lengthOf = (c: Rhythm) => UNITS[c.every] * (c.step ?? 1)
/** Shorter than a day. These rounds start as soon as they can, one after the other, and share one limit for 24 hours. */
export const isShort = (c: Rhythm) => lengthOf(c) < DAY
/** Whole days begin at midnight UTC and whole weeks on a Monday. Everything else starts when it is saved, or with the coin. */
export const byCalendar = (c: Rhythm) => lengthOf(c) % DAY === 0
/** The next midnight UTC, or the next Monday for whole weeks. */
export function startOfNext(c: Rhythm, now: number): number {
  // 5 January 1970 was a Monday.
  const [unit, first] = lengthOf(c) % WEEK === 0 ? [WEEK, 4 * DAY] : [DAY, 0]
  return Math.floor((now - first) / unit) * unit + first + unit
}
export const ROUND_LENGTH = { min: 10 * MINUTE, max: 4 * WEEK } as const

/** "30 minutes", "an hour", "2 days". Whole units, the largest one that fits. */
export function lasting(ms: number): string {
  const [unit, size] = (Object.entries(UNITS) as [string, number][]).reverse().find(([, n]) => ms >= n && ms % n === 0) ?? ['minute', MINUTE]
  const n = Math.round(ms / size)
  return n === 1 ? `${unit === 'hour' ? 'an' : 'a'} ${unit}` : `${n} ${unit}s`
}
/** "every 30 minutes", "every hour" */
export const everyText = (c: Rhythm) => `every ${lasting(lengthOf(c)).replace(/^an? /, '')}`

// ---- How much ------------------------------------------------------------------

/** Contests shorter than a day. */
export const SHORT = {
  /** Most of the prize pot one round can pay, percent. */
  share: 5,
  /** Most of it that all of them together pay in any 24 hours. The same as one daily contest. */
  aDay: 20,
  /** With fewer players who could win, or with less than this for every winner, a round passes its prize on. Lamports. */
  players: 3, worth: 1_000_000n,
  winners: 10,
  /** Over all short contests of a game. Every winner is a payment of its own, and we pay for sending it. */
  winnersAnHour: 30,
} as const

/** Whatever a creator sets up: contests, rules and events never take more than this out of their pot in any 24 hours, percent. */
export const POT_A_DAY = 50

/** The most one round can pay, percent of the prize pot. */
export const mostShare = (c: Rhythm) => (isShort(c) ? SHORT.share : lengthOf(c) < WEEK ? 20 : POT_A_DAY)
/** What we offer when a creator says how often and not how much. */
export const usualShare = (c: Rhythm) => (isShort(c) ? SHORT.share : c.every === 'week' ? 30 : 10)
/** The most winners one contest can have when it is the only short one. */
export const mostWinners = (c: Rhythm) => (isShort(c) ? Math.min(SHORT.winners, Math.floor((SHORT.winnersAnHour * lengthOf(c)) / HOUR)) : 50)

export const winnersAnHour = (contests: Pick<Contest, 'every' | 'step' | 'winners'>[]) =>
  contests.reduce((n, c) => n + (isShort(c) ? (c.winners * HOUR) / lengthOf(c) : 0), 0)

/** Why a contest cannot be like this, with the field it is about. */
export function contestProblem(c: Rhythm & { share: number; winners: number }): { at: 'step' | 'share' | 'winners'; text: string } | null {
  const length = lengthOf(c)
  if (length < ROUND_LENGTH.min) return { at: 'step', text: `A round lasts at least ${lasting(ROUND_LENGTH.min)}` }
  if (length > ROUND_LENGTH.max) return { at: 'step', text: `A round lasts ${lasting(ROUND_LENGTH.max)} at most` }
  if (c.share > mostShare(c)) return { at: 'share', text: `${length === DAY ? 'A daily contest' : length === WEEK ? 'A weekly contest' : `A contest ${everyText(c)}`} can pay out ${mostShare(c)}% of the prize pot at most` }
  if (isShort(c) && c.winners > SHORT.winners) return { at: 'winners', text: `A contest shorter than a day can have ${SHORT.winners} winners at most` }
  return null
}

export interface Sum { quote: bigint; coin: bigint }
const PARTS = ['quote', 'coin'] as const
const both = (one: (k: (typeof PARTS)[number]) => bigint): Sum => ({ quote: one('quote'), coin: one('coin') })
const smallest = (...xs: bigint[]) => xs.reduce((a, b) => (b < a ? b : a))
const above0 = (n: bigint) => (n > 0n ? n : 0n)
const part = (amount: bigint, percent: number) => ((amount > 0n ? amount : 0n) * BigInt(Math.round(percent * 100))) / 10_000n

/**
 * What may still leave when `percent` of a pot may leave in 24 hours and `took` has left in that time.
 * Counted from what is there now and what was there before it left, so new money makes room at once.
 */
export function leftOf24h(free: bigint, took: bigint, percent: number): bigint {
  const left = part((free > 0n ? free : 0n) + took, percent) - took
  return left > 0n ? left : 0n
}

/** What left the prize pot in the last 24 hours. */
export interface Taken { short: Sum; rules: Sum; all: Sum }
export const NOTHING: Taken = { short: { quote: 0n, coin: 0n }, rules: { quote: 0n, coin: 0n }, all: { quote: 0n, coin: 0n } }

/** The share of a round after `passed` rounds in a row that could not pay. */
export const grownShare = (c: Rhythm & { share: number }, passed: number) => (isShort(c) ? Math.min(c.share * (1 + passed), Math.max(SHORT.aDay, c.share)) : c.share)

export const paysCoins = (rules: Economy['rules']) => rules.some((r) => r.on && r.then.some((t) => t.do === 'coins'))
/** What short contests, matches and coins from rules can take out of the prize pot in 24 hours with these settings, percent. */
export const besideOf = ({ rules, treasury: t }: Pick<Economy, 'rules' | 'treasury'>) => (t.contests.some(isShort) || t.matchPrize ? SHORT.aDay : 0) + (paysCoins(rules) ? t.rulePay.share : 0)

/** What short contests and matches may still pay: 20% of all that was in the pot in these 24 hours. Coins from rules that left it do not make the 20% smaller, or they would eat into rounds that people play in. */
export const shortLeft = (free: bigint, took: { short: bigint; all: bigint }) => above0(part(above0(free) + took.all, SHORT.aDay) - took.short)

/** A round of a contest whose prize is not fixed yet. */
export interface Unpaid extends Rhythm {
  share: number
  endsAt: number
  passed: number
  /** false: it started before there was a limit for the whole pot. */
  capped: boolean
  /** What short contests and rules could take in 24 hours when it began, percent. That was part of what its players were told. */
  beside: number
  /** What was paid later for older rounds since this one began, see laterTake(). Its share is worked out as if that was still there. */
  gone?: Sum
}
/** held: which limit makes it less than its share, the one of the short contests or the one of the whole pot. */
export interface Prize extends Sum { held: 'short' | 'pot' | null }

/**
 * What is left for a round behind those that began before it. Whoever began first comes first: otherwise a creator could add
 * a contest of their own that ends sooner, use up the 24 hours with it, and the players of the older round would get nothing.
 */
function behind(end: number, ahead: { r: Unpaid; prize: Sum }[], free: Sum, took: Taken): { free: Sum; took: Taken; kept: { short: Sum; all: Sum } } {
  const left = { ...free }, gone: Taken = { short: { ...took.short }, rules: took.rules, all: { ...took.all } }
  const kept = { short: { quote: 0n, coin: 0n }, all: { quote: 0n, coin: 0n } }
  for (const { r, prize } of ahead) {
    for (const k of PARTS) {
      if (r.endsAt <= end) {
        // It is paid first.
        left[k] = above0(left[k] - prize[k])
        if (r.endsAt > end - DAY) gone.all[k] += prize[k]
        if (isShort(r)) gone.short[k] += prize[k]
      } else if (r.endsAt < end + DAY) {
        // Paid later, in the same 24 hours. What it passed on is not kept for it, or an empty round would stop all others.
        kept.all[k] += smallest(prize[k], above0(part(left[k] + gone.all[k], POT_A_DAY - r.beside) - kept.all[k]))
        if (isShort(r)) kept.short[k] += smallest(prize[k], part(left[k], r.share))
      }
    }
  }
  return { free: left, took: gone, kept }
}

/** What each round would pay if it ended now. rounds: whoever began first in front. taken: what has left the pot in the 24 hours up to a moment. */
export function prizesOf(rounds: Unpaid[], free: Sum, taken: (end: number) => Taken): Prize[] {
  const done: { r: Unpaid; prize: Prize }[] = []
  for (const r of rounds) {
    const b = behind(r.endsAt, done, free, taken(r.endsAt))
    let held: Prize['held'] = null
    const prize = both((k) => {
      const own = smallest(part(b.free[k] + (r.gone?.[k] ?? 0n), grownShare(r, r.passed)), b.free[k])
      const short = isShort(r) ? above0(shortLeft(b.free[k], { short: b.took.short[k], all: b.took.all[k] }) - b.kept.short[k]) : own
      const pot = r.capped ? above0(leftOf24h(b.free[k], b.took.all[k], POT_A_DAY) - b.kept.all[k]) : own
      const pays = smallest(own, short, pot)
      if (pays * 100n < own * 99n) held ??= pot < short ? 'pot' : 'short'
      return pays
    })
    done.push({ r, prize: { ...prize, held } })
  }
  return done.map((d) => d.prize)
}

// ---- The prize of a match ---------------------------------------------------------

export const MATCH_PRIZE = {
  /** Most of the prize pot one match can pay, percent. The same as one round of a short contest. */
  share: SHORT.share,
  /** With so many others who count for him, the winner gets all of the share. With fewer it is a part of it: one other is a seventh. */
  others: 7,
  /** One match takes at most this part of what is left of the 24 hours, so the last winner of a busy day also gets something. */
  left: 4n,
  /**
   * On one UTC day, each by wallet AND by connection, or one stack of coins could travel through fresh wallets all day:
   * so many prizes one player can win, so often somebody can be beaten for a prize, whoever wins, and so often by the same person.
   */
  wins: 2, beaten: 2, pair: 1,
  /** Less than this is no prize, lamports. The same as for one winner of a short contest. */
  worth: SHORT.worth,
  /** Of the coins the SOL of a prize buys at its start, so much is promised, percent. The rest is room for a price that goes up, and stays in the pot. */
  promise: 80n,
} as const

/**
 * What the winner of a match can take from the pot. share: what the creator has set. others: people in it who count for him.
 * took.short: contests shorter than a day AND matches, also what is set aside for a match that still runs.
 */
export const matchTakes = (share: number, others: number, free: Sum, took: Taken): Sum => both((k) => smallest(
  part(free[k], (Math.min(share, MATCH_PRIZE.share) * Math.min(others, MATCH_PRIZE.others)) / MATCH_PRIZE.others),
  shortLeft(free[k], { short: took.short[k], all: took.all[k] }) / MATCH_PRIZE.left,
  leftOf24h(free[k], took.all[k], POT_A_DAY),
))

// ---- Coins from rules ------------------------------------------------------------

/** How often coins from rules can be paid. Every one of them fits into a day, and 24 is what a game without a choice does. */
export const PAY_HOURS = [1, 2, 3, 4, 6, 8, 12, 24] as const
export type PayHours = (typeof PAY_HOURS)[number]
export const payHours = (pay: Treasury['rulePay']): number => pay.hours ?? 24

/** When the payment ends that collects at this moment. They are counted from midnight UTC. */
export const paymentEnds = (pay: Treasury['rulePay'], now: number) => { const length = payHours(pay) * HOUR; return (Math.floor(now / length) + 1) * length }

/** Less than this for one player, 0.0002 SOL, waits for the next payment and is sent at the end of the day at the latest. Lamports. */
export const RULE_WORTH = 200_000

/** The most one payment to the players can be: a quarter of the day's limit, or more when there are fewer than four a day. */
export const paidAtOnce = (pay: Treasury['rulePay']) => pay.share * Math.max(0.25, payHours(pay) / 24)

/** last: nothing is paid after it that day, so it can use up what is left of the day's limit. */
export function rulesTake(pay: Treasury['rulePay'], pot: Sum, taken: Taken, { last = true, capped = true, end = 0, ahead = [] as { r: Unpaid; prize: Sum }[], gone = NOTHING.all } = {}): Sum {
  const { free, took, kept } = behind(end, ahead, pot, taken)
  return both((k) => smallest(
    free[k],
    part(free[k] + gone[k], last ? pay.share : paidAtOnce(pay)),
    leftOf24h(free[k] + gone[k], took.rules[k], pay.share),
    ...(capped ? [above0(leftOf24h(free[k], took.all[k], POT_A_DAY) - kept.all[k])] : []),
  ))
}

// ---- Payments that come later -----------------------------------------------------

/**
 * What a prize can still be paid with when the owner says yes days after its round. It has no limit of its own and comes behind
 * everybody else: ahead are all rounds that are not paid yet, however new they are, with what they would pay now. kept: what
 * else was promised out of this pot, to rules of today. want: the part that this player would have got, and never more.
 */
export function laterTake(want: Sum, pot: Sum, taken: Taken, { end, ahead, kept, short = false, rules }: { end: number; ahead: { r: Unpaid; prize: Sum }[]; kept: Sum; /** It was a contest shorter than a day. */ short?: boolean; /** The share of coins from rules, when it was one of those. */ rules?: number }): Sum {
  const b = behind(end, ahead, pot, taken)
  return both((k) => {
    const shown = ahead.reduce((n, a) => n + a.prize[k], kept[k])
    return smallest(
      above0(want[k]),
      above0(pot[k] - shown),
      above0(leftOf24h(b.free[k], b.took.all[k], POT_A_DAY) - b.kept.all[k] - kept[k]),
      ...(short ? [above0(shortLeft(b.free[k], { short: b.took.short[k], all: b.took.all[k] }) - b.kept.short[k])] : []),
      ...(rules === undefined ? [] : [above0(leftOf24h(b.free[k], b.took.rules[k], rules) - kept[k])]),
    )
  })
}

// ---- What it costs us --------------------------------------------------------------

/**
 * We pay the network for every payment. A game sends this many of coins from rules in 24 hours at most, and the rest goes
 * out the day after: about 0.03 SOL a day at normal fees, and 0.26 SOL when the network is as full as our limit for a fee
 * allows. Winners of contests come on top. SHORT.winnersAnHour holds them down, and they never wait for the others.
 */
export const PAYMENTS_A_DAY = 2000

// ---- Events -------------------------------------------------------------------------

/**
 * The more an event pays, the longer players know about it before and the longer it lasts. Otherwise a creator could
 * give half the savings to friends who happen to be there. `share` counts all events that start within the same 24 hours.
 */
export const EVENT_STEPS = [{ share: 5, minutes: 10 }, { share: 20, minutes: 30 }, { share: POT_A_DAY, minutes: 60 }] as const
/** At least this long ahead, and at least this long, in minutes. */
export const eventNeeds = (share: number) => (EVENT_STEPS.find((s) => share <= s.share) ?? EVENT_STEPS.at(-1)!).minutes
/** An event shorter than this needs players enough, like a short contest. */
export const LONG_EVENT = HOUR
/** One sentence for all of it. */
export const EVENT_RULE = `Up to ${EVENT_STEPS[0].share}% of the savings needs ${EVENT_STEPS[0].minutes} minutes, up to ${EVENT_STEPS[1].share}% half an hour, and more than that an hour: that long ahead, and at least that long.`

/** The most that events pay together in any 24 hours that this one is in, itself included. Percent of the savings. */
export function shareAround(mine: { startsAt: number; share: number }, others: { startsAt: number; share: number }[]): number {
  const near = [mine, ...others.filter((o) => Math.abs(o.startsAt - mine.startsAt) < DAY)]
  // A window of 24 hours that holds the most begins with one of them.
  return Math.max(...near.filter((o) => o.startsAt <= mine.startsAt).map((o) => near.filter((x) => x.startsAt >= o.startsAt && x.startsAt < o.startsAt + DAY).reduce((n, x) => n + x.share, 0)))
}

/** When an event is on, and what it pays. */
export interface Slot { name: string; startsAt: number; endsAt: number; share: number }
/**
 * Why an event cannot be planned like this. ahead: how long players know about it before it starts, in milliseconds.
 * others: every other event that was not called off, also the ones that are over.
 */
export function slotProblem(mine: Slot, others: Slot[], ahead: number): { code: 'too_soon' | 'bad_length' | 'overlap' | 'too_much'; at: 'startsAt' | 'endsAt' | 'share'; text: string } | null {
  const total = shareAround(mine, others), need = eventNeeds(total) * MINUTE
  const pays = total > mine.share ? `Events that start within 24 hours count together. These pay ${total}% of the savings, so` : `An event that pays ${mine.share}% of the savings needs time:`
  const clash = others.find((o) => o.startsAt < mine.endsAt && o.endsAt > mine.startsAt)
  // A minute of grace, because the page worked out the time before it was sent.
  if (ahead < need - MINUTE) return { code: 'too_soon', at: 'startsAt', text: `${pays} players must hear about it at least ${lasting(need)} before it starts.` }
  if (mine.endsAt - mine.startsAt < need) return { code: 'bad_length', at: 'endsAt', text: `${pays} it must last at least ${lasting(need)}.` }
  if (clash) return { code: 'overlap', at: 'startsAt', text: `“${clash.name}” is on at that time. Two events cannot run at once.` }
  if (total > POT_A_DAY) return { code: 'too_much', at: 'share', text: `Events that start within 24 hours can pay ${POT_A_DAY}% of the savings together at most. With this one it would be ${total}%.` }
  return null
}

// ---- How often a rule can count ---------------------------------------------------------

/** However often a rule may count: something to keep is given this often a day at most, per rule. */
export const KEPT_A_DAY = 5
type Limit = Economy['rules'][number]['limit']
/** The stretch of time a limit counts in, or null for a run, a day and for good. */
export const limitWindow = ({ per, step }: Limit) => (per === 'minute' || per === 'hour' ? UNITS[per] * (step ?? 1) : null)

/** Shorter than most runs would be a second way to count per run. Longer than a day is a day, or for good. */
export const LIMIT_WINDOW = { min: 10 * MINUTE, max: DAY } as const

/** Whether a rule was open at that moment. launched: when the coin was. */
export const ruleOpenAt = (time: Economy['rules'][number]['time'], at: number, launched: number | null) =>
  !time || ((time.until === undefined || at < time.until) && (time.first === undefined || (launched !== null && at < launched + time.first * MINUTE)))
/** When a rule closes for good. Infinity when it is always open. */
export const closesAt = (time: Economy['rules'][number]['time'], launched: number | null) =>
  Math.min(time?.until ?? Infinity, time?.first !== undefined && launched !== null ? launched + time.first * MINUTE : Infinity)
