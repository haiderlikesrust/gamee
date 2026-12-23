import { usd } from '@/lib/client'
import type { ContestView, Economy, GameDetail } from '@/lib/types'
import type { PlannedCup } from './lengths'
import { ofTrades } from './split'

// How players can earn the coin with what a creator has set, and whether there will be money for it.

type Live = Pick<GameDetail, 'contests' | 'treasury'>

export interface EarnPlan {
  contests: Economy['treasury']['contests']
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
  const missing = t.contests.length + rules.length + events.length + launch.length === 0 ? 'way'
    : t.contests.length + rules.length > 0 && !comes('prizes') ? 'money'
      : events.length + launch.length > 0 && !comes('events') && events.every((c) => c.prizeUsd < 0.01) ? 'savings'
        : rules.length > 0 && t.rulePay.share === 0 ? 'limit' : null
  return { contests: t.contests, rules, events, launch, missing }
}

/** "2 contests, 1 rule", or what is missing for them. Null when there is no way at all. */
export function earnSummary(p: EarnPlan): string | null {
  const parts = ([[p.contests.length, 'contest'], [p.events.length + p.launch.length, 'event'], [p.missing === 'limit' ? 0 : p.rules.length, 'rule']] as const).filter(([n]) => n > 0).map(([n, one]) => `${n} ${n === 1 ? one : `${one}s`}`)
  if (p.missing === 'way') return null
  return p.missing === 'money' ? 'Nothing goes to prizes' : p.missing === 'savings' ? 'Nothing goes to events' : parts.join(', ') || 'Rules may pay nothing'
}

export const EXAMPLE_TRADES = 10_000

/** What so much trading leaves for players, with the split as it is. It is an example and says so. The coins of a prize are bought, and that costs the fee of every trade. */
export function earnExample({ treasury: t, rules }: Economy, { treasuryBps, totalBps }: { treasuryBps: number; totalBps: number }): string {
  const [prizes, events] = [ofTrades(t.fees.prizes, EXAMPLE_TRADES, treasuryBps), ofTrades(t.fees.events, EXAMPLE_TRADES, treasuryBps)]
  const start = `Example: after ${usd(EXAMPLE_TRADES)} of trading, `
  if (!prizes && !events) return `${start}your split leaves nothing for players.`
  if (!prizes) return `${start}${usd(events)} is saved for events, and the prize pot is still empty.`
  const pots = `${start}your split has put ${usd(prizes)} in the prize pot${events ? ` and ${usd(events)} in the event pot` : ''}.`
  const less = `before the ${totalBps / 100}% fee for buying the coins.`
  const [c] = t.contests.filter((x) => Number.isFinite(x.share))
  if (c) return `${pots} From that, ${c.name.trim() ? `“${c.name.trim()}”` : 'your contest'} pays ${usd((prizes * c.share) / 100)} the first time, ${less}`
  if (rules.some((r) => r.on && r.then.some((x) => x.do === 'coins')) && t.rulePay.share > 0) return `${pots} From that, all rules together can pay ${usd((prizes * t.rulePay.share) / 100)} on the first day, ${less}`
  return pots
}
