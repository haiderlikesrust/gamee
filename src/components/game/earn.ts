import { places } from '@/lib/split'
import { coins, usd } from '@/lib/client'
import { CENT, earningOf } from '@/lib/explore'
import { howFar } from '@/lib/prizes'
import { closesAt, limitWindow, payHours } from '@/lib/limits'
import { COIN_RULES_A_DAY, describeLimit, describeTime, describeWhen, describeWho } from '@/lib/rules'
import { capLine, capUsd, notYet, toWin } from './contest-lines'
import type { Counts } from '@/lib/rooms'
import type { ContestView, GameCard, GameDetail, PlayerState, Rule, RuleHit } from '@/lib/types'

// What players can earn in a game, worked out from what the server says is really there. Every page that talks
// about earning takes its numbers and sentences from here: "win" for a place in a contest or an event, "earn" for the rest.

export { CENT }
/** For showing: whole cents, unless it is less than one. */
export const cents = (n: number) => (n >= CENT ? Math.round(n * 100) / 100 : n)
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** One way to earn coins that is on at this moment. */
export interface Way {
  id: string
  kind: 'event' | 'contest' | 'match' | 'rule'
  name: string
  /** Who gets it, and how often. */
  who: string
  /** What is there now, in dollars. */
  usd: number
  /** A rule only: the most it pays, in whole coins. Never more than all rules can pay the next time. */
  coins: number | null
  /** Whole coins a player has to hold to be paid. */
  minHold: number
  /** When it is over. Of a rule: when it closes, or when what is there now is paid. Null for a match: there is a next one as long as somebody plays. */
  endsAt: number | null
  /** A contest only: there is something in it, but too little to send. */
  small?: boolean
  /** Where it counts: alone, as a team, against others. Left out: everywhere. */
  counts?: readonly Counts[]
  /** Only for beating somebody. That is never worth anything between friends who came by a link. */
  beats?: true
  /** Only where a prize is limited by what the winner holds: the sentence for it, and what the first place gets without that. */
  cap?: { line: string; first: number }
}

/** What is for beating somebody counts nowhere else, whatever its own list says. */
const BEATS = { counts: ['versus'], beats: true } as const
/** Whether a run of this sort counts for it. */
export const countsWhen = (w: Pick<Way, 'counts'>, where: Counts) => !w.counts || w.counts.includes(where)

/** What a place of a contest gets when all of its places are taken. With fewer winners it is more. */
export const placeUsd = (c: Pick<ContestView, 'prizeUsd' | 'pays' | 'split' | 'winners'>, place: number) => toWin(c) * (places(c.split, c.winners)[place - 1] ?? 0)

/** Nobody gets all of a prize that is shared, so the line says what one player can get. */
function sharing(c: ContestView): string {
  if (c.winners === 1) return 'The best player gets it'
  const first = placeUsd(c, 1)
  if (first < CENT) return `The best ${c.winners} share it`
  return c.split === 'even' ? `The best ${c.winners} get about ${usd(cents(first))} each` : `The best ${c.winners} share it, place 1 gets about ${usd(cents(first))}`
}

const coinsOf = (r: Rule) => r.then.reduce((n, t) => n + (t.do === 'coins' ? t.coins : 0), 0)
type WayGame = Pick<GameDetail, 'contests' | 'rulePot' | 'economy' | 'moments' | 'symbol' | 'pool' | 'createdAt'> & Partial<Pick<GameDetail, 'winNow' | 'together' | 'prizes'>>
/** How often rules pay, as it is for the payment that runs now. The creator may have changed it for the next one. */
export const payHoursNow = ({ rulePot, economy }: Pick<GameDetail, 'rulePot'> & Partial<Pick<GameDetail, 'economy'>>) => rulePot?.hours ?? (economy ? payHours(economy.treasury.rulePay) : 24)

/** The prize for the winner of a match against others, from the function that pays it. Null when there is none now, or nobody can play such a match. */
function matchWay(game: WayGame): Way | null {
  const way = game.together?.ways.find((w) => w.way === 'versus'), { winNow } = game
  if (!way || !winNow) return null
  const own = Object.entries(winNow.by ?? {}).find(([, n]) => n === winNow.most)?.[0], best = game.together?.ways.find((w) => w.format === own && own !== undefined) ?? way
  return {
    id: 'match', kind: 'match', name: best.side > 1 ? 'Being in the team that wins a match' : 'Winning a match against others', usd: winNow.most * game.pool.priceUsd, coins: winNow.most,
    minHold: game.economy.treasury.matchPrize?.minHold ?? 0, endsAt: null, ...BEATS,
    who: winNow.by ? `For each winner of a full match${best.name ? ` of “${best.name}”` : ''}. With fewer people it is less` : winNow.from ? `With ${way.most} people in it. Matches have a prize from ${winNow.from} people on` : winNow.least < winNow.most ? `With ${way.most} people in it. With ${2 * way.side} it is ${coins(winNow.least)}` : 'Every match brings a new one',
  }
}

/** Everything that is on: an event that pays something first, then the largest prizes, then the prize of a match, then rules. */
export function waysOf(game: WayGame): Way[] {
  // Until the AI has built the first version nobody can earn anything, so nothing may look as if.
  if (game.prizes && !game.prizes.open) return []
  const { rulePot: pot } = game
  const contests = game.contests.filter((c) => c.state === 'running').map((c): Way => ({
    id: c.id, kind: c.every === 'event' ? 'event' : 'contest', name: c.name, usd: toWin(c), coins: null, minHold: c.minHold, endsAt: c.endsAt,
    who: sharing(c), ...(c.pays === false && { small: true }), ...(c.holdCap && { cap: { line: capLine(c)!, first: placeUsd(c, 1) } }), ...(c.measure === 'beaten' ? BEATS : c.counts && { counts: c.counts }),
  })).sort((a, b) => Number(b.kind === 'event' && pays(b)) - Number(a.kind === 'event' && pays(a)) || b.usd - a.usd)
  const rules = !pot ? [] : game.economy.rules.filter((r) => pot.rules.includes(r.id)).map((r): Way => {
    const most = Math.min(coinsOf(r), pot.coins)
    const who = r.who.tier || r.who.group ? describeWho(r.who, game) : null
    // Being in a tier takes more coins than being paid does.
    const tier = r.who.tier ? game.economy.tiers.find((t) => t.id === r.who.tier)?.minHold ?? 0 : 0
    return {
      id: r.id, kind: 'rule', name: describeWhen(r.when, game, r.limit), usd: most * game.pool.priceUsd, coins: most, minHold: Math.max(pot.minHold, tier), endsAt: Math.min(pot.endsAt, closesAt(r.time, game.createdAt)),
      who: upper([who, describeLimit(r), describeTime(r)].filter(Boolean).join(', ') || 'Every time'), ...(r.when.on === 'won' ? BEATS : r.counts && { counts: r.counts }),
    }
  }).sort((a, b) => b.coins! - a.coins!)
  const match = matchWay(game)
  return [...contests, ...(match ? [match] : []), ...rules]
}

/** The same with the best of each kind in front, for a place that shows only a few. */
export function firstOfEach(ways: Way[]): Way[] {
  const best = ways.filter((w, i) => ways.findIndex((x) => x.kind === w.kind) === i)
  return [...best, ...ways.filter((w) => !best.includes(w))]
}

/** Coins from rules are paid at midnight UTC, or sooner when the creator chose that. Then nothing is said about the day. */
export const allDay = (endsAt: number) => endsAt % 86_400_000 === 0

export const pays = (w: Way) => (w.coins === null ? w.usd >= CENT : w.coins >= 1)

/** A rule that pays coins is switched on, but the AI has to build it first. */
export const ruleIsComing = (game: Pick<GameDetail, 'economy' | 'waitingRules'>) => game.economy.rules.some((r) => r.on && coinsOf(r) > 0 && game.waitingRules.includes(r.id))

/** How a player stands: what is missing before a run can pay. */
export type Standing = { is: 'nobody' } | { is: 'creator' } | { is: 'short'; need: number; more: number } | { is: 'ready'; need: number } | { is: 'rests'; from: number }

/** When a player can win a contest again that they sit out because of a recent win. */
export const restOf = (w: Pick<Way, 'id' | 'kind'>, player: Pick<PlayerState, 'rests'> | null): number | undefined => (w.kind === 'contest' ? player?.rests?.[w.id] : undefined)

export function standingIn(game: Pick<GameDetail, 'creator'>, all: Way[], player: Pick<PlayerState, 'wallet' | 'balance' | 'rests'> | null): Standing {
  if (!player?.wallet) return { is: 'nobody' }
  if (player.wallet === game.creator) return { is: 'creator' }
  const ways = all.filter((w) => !restOf(w, player))
  if (all.length > 0 && ways.length === 0) return { is: 'rests', from: Math.min(...all.map((w) => restOf(w, player)!)) }
  const least = Math.min(...ways.map((w) => w.minHold), Infinity)
  const most = Math.max(...ways.map((w) => w.minHold).filter((n) => n <= player.balance), 0)
  return Number.isFinite(least) && player.balance < least ? { is: 'short', need: least, more: least - player.balance } : { is: 'ready', need: most }
}

/** A rule that this player has used up, or a contest they sit out. Null as long as it can still pay, or when something else keeps it from paying. */
export function hadIt(game: Pick<GameDetail, 'economy' | 'creator'>, w: Way, player: Pick<PlayerState, 'wallet' | 'balance' | 'rules' | 'groups' | 'rests'> | null): string | null {
  if (restOf(w, player)) return 'You won a recent round, so you sit this one out.'
  const rule = w.kind === 'rule' && game.economy.rules.find((r) => r.id === w.id)
  if (!rule || !player?.wallet || player.wallet === game.creator || player.balance < w.minHold || player.rules[w.id]) return null
  const group = rule.who.group && game.economy.groups.find((g) => g.id === rule.who.group)?.name
  if (rule.who.group && (!group || !player.groups.includes(group))) return null
  return rule.limit.per === 'ever' ? 'You have had it.' : limitWindow(rule.limit) ? 'You have had it for now.' : 'You have had it today.'
}

/** What stands above a list of ways to earn. It claims nothing when there are none. */
export const earnTitle = (game: WayGame) => (waysOf(game).length ? `Earn ${game.symbol} here` : `Earning ${game.symbol}`)

/** "10,000 MOSS", or "1,000 to 10,000 MOSS" when the ways differ. Null when nothing has to be held. */
export function holdLine(ways: Way[], symbol: string): { text: string; most: number } | null {
  const holds = ways.map((w) => w.minHold)
  const [least, most] = [Math.min(...holds), Math.max(...holds)]
  return ways.length === 0 || most === 0 ? null : { text: `${least === most ? '' : `${least === 0 ? 'up' : coins(least)} to `}${coins(most)} ${symbol}`, most }
}

/**
 * What the next run of this player can bring. usd: the one prize that a card of the game shows too, for all of its winners
 * together. Contests share one pot, so their prizes are never added up. coins: what rules can still pay this player for
 * one run. A run starts, ends and reaches a score once.
 * Only for a run alone: what somebody can get with others is never promised for it. See together/lines.ts.
 */
export interface NextRun { usd: number; coins: number; endsAt: number; /** The most this player can win of it with the coins they hold, when that is less than the first place gets. */ most?: number }
const ONCE_A_RUN: readonly Rule['when']['on'][] = ['start', 'end', 'score', 'seconds', 'streak']

export function nextRun(game: WayGame & Pick<GameDetail, 'creator'>, player: Pick<PlayerState, 'wallet' | 'balance' | 'rules' | 'coming' | 'coinRules' | 'rests'> | null): NextRun | null {
  if (player?.wallet === game.creator) return null
  const all = waysOf(game).filter((w) => pays(w) && countsWhen(w, 'alone') && !restOf(w, player))
  // Somebody who holds too little sees everything, because the page also says how much is missing.
  const enough = player?.wallet ? all.filter((w) => w.minHold <= player.balance) : []
  const ways = enough.length ? enough : all
  const left = (id: string) => {
    const rule = game.economy.rules.find((r) => r.id === id)!
    return Math.min(player?.wallet ? player.rules[id] ?? 0 : rule.limit.times, ONCE_A_RUN.includes(rule.when.on) ? 1 : Infinity)
  }
  const free = coinRulesLeft(game, player)
  const claims = ways.flatMap((w) => (w.coins === null ? [] : Array.from({ length: Math.min(left(w.id), COIN_RULES_A_DAY) }, () => w.coins!))).sort((a, b) => b - a).slice(0, Math.max(0, free))
  const prize = ways.find((w) => w.coins === null)
  const sum = Math.min(claims.reduce((n, c) => n + c, 0), game.rulePot?.coins ?? 0)
  if (!prize && sum < 1) return null
  const most = prize?.cap && player?.wallet ? capUsd({ holdCap: true }, player, game.pool.priceUsd) : Infinity
  return { usd: prize?.usd ?? 0, coins: sum, endsAt: prize?.endsAt ?? Math.min(...ways.filter((w) => w.coins !== null && left(w.id) > 0).map((w) => w.endsAt ?? Infinity)), ...(prize?.cap && most < prize.cap.first && { most }) }
}

/** Over all rules together a player is paid only so many times a day. What was paid this morning counts too, and only the server knows it. */
export const coinRulesLeft = (game: Pick<GameDetail, 'rulePot'>, player: Pick<PlayerState, 'wallet' | 'coming' | 'coinRules'> | null) =>
  (!player?.wallet ? COIN_RULES_A_DAY : player.coinRules ?? COIN_RULES_A_DAY - player.coming.filter((c) => c.upTo && c.at === game.rulePot?.endsAt).length)

/** The best that a card can say about a game, from the little that a card knows. */
export type CardEarning = { is: 'win'; usd: number; endsAt: number; name: string; event: boolean } | { is: 'earn'; coins: number; endsAt: number } | { is: 'empty'; event: boolean } | { is: 'later'; how: string } | { is: 'nothing' }

export function cardEarning({ prize, rulePay, prizes }: Pick<GameCard, 'prize' | 'rulePay'> & Partial<Pick<GameCard, 'prizes'>>): CardEarning {
  if (prizes && !prizes.open) return { is: 'later', how: howFar(prizes)! }
  const now = earningOf({ prize, rulePay })
  if (now) return now.coins === null ? { is: 'win', ...prize! } : { is: 'earn', coins: now.coins, endsAt: now.endsAt }
  return prize ? { is: 'empty', event: prize.event } : { is: 'nothing' }
}

// ---- After a run ---------------------------------------------------------------------

/** A run that has just ended, as far as the player can earn something with it. */
export interface RunResult {
  score: number
  /** Without a wallet: it was only for fun. */ practice: boolean
  /** Whether the server counts it. */ counted: boolean
  /** It does not count because nobody played. See NOBODY_LINE. */ nobody?: true
  /** It does not count because it went on from saved progress. */ carried?: true
  /** Coins from rules that it brought, at most. Paid when the day is over, or the hours the creator chose. */ coins: number
}

/** Where this player stands in everything that is on, best first. Places that win if the round ends like this. Those that bring nothing yet, see notYet(), are last. */
export const winningIn = (game: Pick<GameDetail, 'contests'>, wallet: string | null) =>
  !wallet ? [] : game.contests.filter((c) => c.state === 'running')
    .map((c) => ({ contest: c, place: c.board.findIndex((r) => r.wallet === wallet) + 1 }))
    .filter((x) => x.place > 0 && x.place <= x.contest.winners).sort((a, b) => Number(notYet(a.contest) !== null) - Number(notYet(b.contest) !== null) || a.place - b.place)

export const coinsIn = (hits: RuleHit[]) => hits.reduce((n, h) => n + h.given.reduce((m, g) => m + (g.do === 'coins' ? g.coins : 0), 0), 0)

/**
 * How sure the coins from rules are. All rules share one sum for each payment, which is once a day or more often. While players
 * have been promised less than that, it is enough for everybody. Otherwise everybody gets the same part.
 */
export function shareLine({ rulePot: pot, symbol, economy }: Pick<GameDetail, 'rulePot' | 'symbol'> & Partial<Pick<GameDetail, 'economy'>>): string | null {
  if (!pot) return null
  if (pot.coins < 1) return 'There is nothing in the prize pot for rules yet. It fills with trading.'
  const daily = payHoursNow({ rulePot: pot, economy }) === 24
  const all = `All rules together can pay about ${coins(pot.coins)} ${symbol} ${daily ? 'today' : 'with the next payment'}`
  if (pot.promised < 1) return `${all}, and nobody has earned any of it yet.`
  if (pot.promised <= pot.coins) return `${all}, and players have earned ${coins(pot.promised)} of it so far. That is enough for everybody. If it becomes more than there is, everybody gets the same part.`
  return `${all}, and players have already earned ${coins(pot.promised)}. If ${daily ? 'the day ended' : 'it were paid'} now, everybody would get about ${Math.max(1, Math.floor((pot.coins / pot.promised) * 100))}% of theirs.`
}
