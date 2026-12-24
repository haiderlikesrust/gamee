import { capped, HOLD, holdLine, leastHeld, mostFor, neededFor, type Holding } from '../../fair'
import type { Contest } from '../../types'
import { runInTeam, runsBehind } from '../boards'
import { chain } from '../chain'
import { all, get, type GameRow, type RoundRow } from '../db'
import { logError } from '../http'
import { worthUsd } from '../lookup'
import type { Sum } from '../../limits'
import { DAY } from '../rate'
import { boardOf, boardView, rulesOf, splitPot, type EventRules, type Winner } from '../rounds'
import { lamportsOf } from '../treasury'
import { noteHeld } from './runs'

// "A prize is at most 20 times what the winner holds": a switch of the creator, off unless they turn it on. It makes
// winning cost something in a game that is worth cheating in. What somebody cannot get goes to the other winners, and
// what nobody can get stays in the pot.

const caps = (r: Pick<RoundRow, 'kind' | 'rules'>) => r.kind !== 'rules' && rulesOf<Contest | EventRules>(r as RoundRow).holdCap === true

const usd = (n: number) => `$${n.toLocaleString('en-US', n >= 0.1 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumSignificantDigits: 2 })}`

/** Worth of the coin of today against its average of 24 hours, never above 1. Whoever pushes the price up for a minute gains nothing. */
function steady(row: GameRow, now: number): number {
  const p = get<{ mean: number | null; last: number | null }>('SELECT AVG(price_usd) mean, (SELECT price_usd FROM prices WHERE game_id = ?1 ORDER BY ts DESC LIMIT 1) last FROM prices WHERE game_id = ?1 AND ts > ?2', row.id, now - DAY)
  return p?.mean && p.last ? Math.min(1, p.mean / p.last) : 1
}

/** Asks the chain what the winners hold, all at the same moment, so that one stack of coins does not count for two of them. */
export async function notePaidHolding(row: GameRow, r: RoundRow, to: Winner[]): Promise<void> {
  if (!caps(r) || !to.length) return
  const held = await Promise.all(to.map((w) => chain().coinBalance(w.wallet, row.mint!))), now = Date.now()
  to.forEach((w, i) => noteHeld(row.id, w.wallet, held[i]!, now))
}

/** When the run began that this place stands on. With all runs together, or on several lists, it is the first of them. A match counts like a run alone here. */
function since(r: RoundRow, w: Pick<Winner, 'wallet' | 'by'>): number {
  const { measure } = rulesOf<Contest | EventRules>(r), game = { id: r.game_id }
  const runs = (w.by ?? ['alone' as const]).flatMap((on) => {
    if (on !== 'team' || measure === 'total') return runsBehind(game, { ...boardOf(r), counts: [on] }, w.wallet)
    const mine = runInTeam(game, boardOf(r), w.wallet)
    return mine ? [mine] : []
  })
  return runs.length ? Math.min(...runs.map((x) => x.at)) : r.ends_at
}

/** Most lamports a wallet can get that has its place with a run from this moment. */
function mostOf(row: GameRow, wallet: string, from: number, now: number): bigint {
  const seen = all<{ at: number; amount: string }>('SELECT at, amount FROM fair_held WHERE game_id = ? AND wallet = ?', row.id, wallet).map((s): Holding => ({ at: s.at, amount: BigInt(s.amount) }))
  return mostFor(BigInt(Math.floor(lamportsOf(row, leastHeld(seen, from, now)) * steady(row, now))))
}
/** What one player would get under this switch, for somebody whose run did not come out the same. from: when that run began. */
export function capPart(row: GameRow, r: RoundRow, wallet: string, from: number, money: Sum, now = Date.now()): Sum {
  if (!caps(r)) return money
  const total = BigInt(Math.max(0, Math.floor(Number(money.quote) + lamportsOf(row, money.coin)))), most = mostOf(row, wallet, from, now)
  return total <= most ? money : { quote: (money.quote * most) / total, coin: (money.coin * most) / total }
}

/**
 * The winners and the money of a round under this switch. Without it both stay as they are. Comes between the sum that
 * is fixed for a round and the coins that are bought for it, so what nobody can get never leaves the pot.
 */
export function underCap(row: GameRow, r: RoundRow, to: Winner[], money: Sum, now = Date.now()): { to: Winner[] } & Sum {
  if (!caps(r) || !to.length) return { to, ...money }
  const total = BigInt(Math.max(0, Math.floor(Number(money.quote) + lamportsOf(row, money.coin)))), sum = to.reduce((n, w) => n + BigInt(w.weight), 0n)
  const parts = to.map((w) => (total * BigInt(w.weight)) / sum)
  const most = to.map((w) => mostOf(row, w.wallet, since(r, w), now))
  const paid = capped(parts, most), goes = paid.reduce((n, p) => n + p, 0n)
  // Rounding takes a lamport here and there. A round nobody is cut in pays exactly what it would without the switch.
  if (parts.every((p, i) => paid[i] === p) || total === 0n) return { to, ...money }
  const left = to.flatMap((w, i) => (paid[i]! > 0n ? [{ ...w, weight: String(paid[i]) }] : []))
  return { to: left, quote: (money.quote * goes) / total, coin: (money.coin * goes) / total }
}

/** The sentence beside the prize, before anybody plays: what the first place has to hold for all of it. money: what the round would pay now. Counted with every place taken, like placeUsd() on the page, so one card never has two numbers for one place. */
export function holdLineOf(row: GameRow, rules: Contest | EventRules, money: Sum, now = Date.now()): { holdLine?: string } {
  if (!rules.holdCap) return {}
  const total = BigInt(Math.max(0, Math.floor(Number(money.quote) + lamportsOf(row, money.coin))))
  const first = splitPot(total, rules.winners, rules.split)[0]!, worth = (lamports: bigint) => worthUsd(row, { quote: lamports, coin: 0n }), dollars = (lamports: bigint) => usd(worth(lamports))
  // Nothing in it yet, or so little that one would have to hold less than a cent.
  if (worth(neededFor(first)) < 0.01) return { holdLine: `A prize is at most ${HOLD.times} times what the coins of its winner are worth.` }
  return { holdLine: holdLine(dollars(first), dollars(BigInt(Math.ceil(Number(neededFor(first)) / steady(row, now))))) }
}

/** What those on the paid places hold in between. Without this somebody could sell after a run and buy again before the end. The worker calls it every few minutes. */
export async function watchHolders(signal?: AbortSignal, now = Date.now()): Promise<void> {
  for (const r of all<RoundRow>(`SELECT * FROM rounds WHERE kind IN ('event','contest') AND status = 'running' AND starts_at <= ? AND ends_at > ? AND json_extract(rules, '$.holdCap') = 1 ORDER BY ends_at LIMIT 200`, now, now)) {
    if (signal?.aborted) return
    const row = get<GameRow>(`SELECT * FROM games WHERE id = ? AND status = 'live'`, r.game_id)
    if (!row?.mint) continue
    try {
      const wallets = boardView(row, r, rulesOf<Contest | EventRules>(r).winners + 3).board.map((s) => s.wallet), held = await Promise.all(wallets.map((w) => chain().coinBalance(w, row.mint!)))
      wallets.forEach((w, i) => noteHeld(row.id, w, held[i]!, Date.now()))
    } catch (e) { logError(`holders of ${row.slug}`, e) }
  }
}
