import { usd } from '@/lib/client'
import { MATCH_PRIZE } from '@/lib/limits'
import type { MatchPrize } from '@/lib/rooms'
import type { ContestView, Economy, GameDetail, GamePlan, Moment, Rule } from '@/lib/types'
import { notTaken } from './chapters'
import { stillSaid } from './evening'
import type { PlannedCup } from './lengths'
import { percentOf, type FeeShares } from '@/lib/prizes'
import { ofTrades } from '@/lib/split'

// How players can earn the coin with what a creator has set, and whether there will be money for it.

type Live = Pick<GameDetail, 'contests' | 'treasury'>

export interface EarnPlan {
  contests: Economy['treasury']['contests']
  /** A part of the prize pot for whoever wins a match. */ match: MatchPrize | null
  /** Rules that are on and give coins. */ rules: Economy['rules']
  /** Planned or running. Only after the launch. */ events: ContestView[]
  /** Planned together with the coin. Only before the launch. */ launch: PlannedCup[]
  /**
   * What stops players from earning: there is no way at all, nothing comes into the prize pot, nothing comes into the
   * pot of the events that are planned, or rules may pay nothing.
   */
  missing: 'way' | 'money' | 'savings' | 'limit' | null
}

export function earnPlan({ treasury: t, rules: all, items }: Economy, live: Live | null, launch: PlannedCup[] = []): EarnPlan {
  const rules = all.filter((r) => r.on && r.then.some((x) => x.do === 'coins'))
  const events = (live?.contests ?? []).filter((c) => c.every === 'event')
  // A shop that sells nothing brings nothing.
  const comes = (pot: 'prizes' | 'events') => t.fees[pot] > 0 || (t.shop[pot] > 0 && items.length > 0) || (live?.treasury.pots[pot].usd ?? 0) >= 0.01
  const match = t.matchPrize ?? null
  const fromPrizes = t.contests.length + rules.length + (match ? 1 : 0)
  const missing = fromPrizes + events.length + launch.length === 0 ? 'way'
    : fromPrizes > 0 && !comes('prizes') ? 'money'
      : events.length + launch.length > 0 && !comes('events') && events.every((c) => c.prizeUsd < 0.01) ? 'savings'
        : rules.length > 0 && t.rulePay.share === 0 ? 'limit' : null
  return { contests: t.contests, match, rules, events, launch, missing }
}

/** "Players earn coins for kills": moments that shall pay, and only the number is missing. */
export const noNumberYet = (open: Moment[], rules: Rule[]) => open.filter((m) => !rules.some((r) => r.when.on === 'moment' && r.when.key === m.key && r.then.some((t) => t.do === 'coins')))

/** Something that the description says about earning is not in the rulebook. */
export const promisesOpen = (economy: Economy, { said, open = [], timed }: Pick<GamePlan, 'said' | 'open' | 'timed'>): boolean =>
  noNumberYet(open, economy.rules).length > 0 || stillSaid(timed, { economy }).contests.length > 0 || notTaken(said.filter((r) => r.then.some((x) => x.do === 'coins')), economy.rules).length > 0

/** What a chapter says when nothing new comes into the prize pot. so: "there is nothing to win". Null as long as something does. */
export function dryPrizes({ treasury: t, items }: Pick<Economy, 'treasury' | 'items'>, live: Pick<Live, 'treasury'> | null, so: string): string | null {
  // A shop that sells nothing brings nothing.
  if (t.fees.prizes > 0 || (t.shop.prizes > 0 && items.length > 0)) return null
  const left = live?.treasury.pots.prizes.usd ?? 0
  return left >= 0.01 ? `Nothing new goes to prizes. The ${usd(left)} in the pot is paid out bit by bit, and then ${so}.` : `Nothing goes to prizes yet, so ${so}.`
}

/** "2 contests, 1 rule", or what is missing for them. Null when there is no way at all. */
export function earnSummary(p: EarnPlan): string | null {
  const parts = ([[p.contests.length, 'contest'], [p.events.length + p.launch.length, 'event'], [p.missing === 'limit' ? 0 : p.rules.length, 'rule']] as const).filter(([n]) => n > 0).map(([n, one]) => `${n} ${n === 1 ? one : `${one}s`}`).concat(p.match ? 'a prize for every match' : [])
  if (p.missing === 'way') return null
  return p.missing === 'money' ? 'Nothing goes to prizes' : p.missing === 'savings' ? 'Nothing goes to events' : parts.join(', ') || 'Rules may pay nothing'
}

export const EXAMPLE_TRADES = 10_000

/** What the winner of a full match gets from a pot of so many dollars, as prizeOver() works it out: a part of its share stays in the pot, in case the price goes up while they play. */
export const matchWorth = (pot: number, share: number) => (pot * Math.min(share, MATCH_PRIZE.share) * Number(MATCH_PRIZE.promise)) / 10_000

/** What so much trading leaves for players, with the split as it is. It is an example and says so. The coins of a prize are bought, and that costs the fee of every trade. */
export function earnExample({ treasury: t, rules }: Economy, { treasury: bps, total }: Pick<FeeShares, 'treasury' | 'total'>): string {
  const [prizes, events] = [ofTrades(t.fees.prizes, EXAMPLE_TRADES, bps), ofTrades(t.fees.events, EXAMPLE_TRADES, bps)]
  const start = `Example: after ${usd(EXAMPLE_TRADES)} of trading with the first version built, `
  if (!prizes && !events) return `${start}your split leaves nothing for players.`
  if (!prizes) return `${start}${usd(events)} is saved for events, and the prize pot is still empty.`
  const pots = `${start}your split has put ${usd(prizes)} in the prize pot${events ? ` and ${usd(events)} in the event pot` : ''}.`
  const less = `before the ${percentOf(total)} fee for buying the coins.`
  const [c] = t.contests.filter((x) => Number.isFinite(x.share))
  if (c) return `${pots} From that, ${c.name.trim() ? `“${c.name.trim()}”` : 'your contest'} pays ${usd((prizes * c.share) / 100)} the first time, ${less}`
  if (t.matchPrize && Number.isFinite(t.matchPrize.share)) return `${pots} From that, the winner of the first full match gets coins for about ${usd(matchWorth(prizes, t.matchPrize.share))}, ${less}`
  if (rules.some((r) => r.on && r.then.some((x) => x.do === 'coins')) && t.rulePay.share > 0) return `${pots} From that, all rules together can pay ${usd((prizes * t.rulePay.share) / 100)} on the first day, ${less}`
  return pots
}
