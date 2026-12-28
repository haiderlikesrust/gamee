import { get, run } from './db'
import { HOUR } from './rate'

// How much was traded, hour by hour. pump.fun keeps no sum over the life of a coin, so this one is ours: every trade is read
// once from the chain and counted in the hour in which it happened. candles.ts reads them, and calls this in the same
// transaction in which it writes down how far it has read. So nothing counts twice and nothing is left out, whatever is cut
// off, started twice or put back from a copy.
//
// When a coin is too busy to be read trade by trade, a part of them is read and the rest worked out. Those hours say so.

export const hourOf = (ts: number) => Math.floor(ts / HOUR) * HOUR

/** Lamports. quote: what reached the price. fees: everything the traders paid on top, creator: the part of it for the creator. */
export interface Sold { at: number; quote: bigint; fees: bigint; creator: bigint }

/** The site has looked at the chain in this hour. An hour without a line was not watched. */
export const noteLook = (now: number) => void run('INSERT OR IGNORE INTO site_hours(hour) VALUES(?)', hourOf(now))

/** Only inside the transaction that moves the place up to which the trades of this coin are read. about: worked out, not read. */
export function bookTrades(gameId: string, trades: Sold[], about = false): void {
  const hours = new Map<number, bigint>(), sum = { quote: 0n, fees: 0n, creator: 0n }
  for (const t of trades) {
    hours.set(hourOf(t.at), (hours.get(hourOf(t.at)) ?? 0n) + t.quote)
    sum.quote += t.quote; sum.fees += t.fees; sum.creator += t.creator
  }
  if (!trades.length) return
  const more = (was: string | undefined, n: bigint) => String(BigInt(was ?? 0) + n), rough = about ? 1 : 0
  for (const [hour, quote] of hours) {
    noteLook(hour)
    run('INSERT INTO traded(hour, game_id, quote, about) VALUES(?1,?2,?3,?4) ON CONFLICT(hour, game_id) DO UPDATE SET quote = ?3, about = MAX(about, ?4)', hour, gameId,
      more(get<{ quote: string }>('SELECT quote FROM traded WHERE hour = ? AND game_id = ?', hour, gameId)?.quote, quote), rough)
    run('UPDATE site_hours SET quote = ?, about = MAX(about, ?) WHERE hour = ?', more(get<{ quote: string }>('SELECT quote FROM site_hours WHERE hour = ?', hour)?.quote, quote), rough, hour)
  }
  const was = get<{ quote: string; fees: string; creator: string }>('SELECT quote, fees, creator FROM traded_until WHERE game_id = ?', gameId)
  run('INSERT INTO traded_until(game_id, quote, fees, creator) VALUES(?1,?2,?3,?4) ON CONFLICT(game_id) DO UPDATE SET quote = ?2, fees = ?3, creator = ?4', gameId,
    more(was?.quote, sum.quote), more(was?.fees, sum.fees), more(was?.creator, sum.creator))
}

/** Something was traded in this hour that could not be read, so its number is only about right. */
export function missedIn(gameId: string, at: number): void {
  run('UPDATE traded SET about = 1 WHERE hour = ? AND game_id = ?', hourOf(at), gameId)
  run('UPDATE site_hours SET about = 1 WHERE hour = ?', hourOf(at))
}

/** Lamports that were traded since this site knows the coin. */
export const soldEver = (gameId: string): bigint => BigInt(get<{ quote: string }>('SELECT quote FROM traded_until WHERE game_id = ?', gameId)?.quote ?? 0)
