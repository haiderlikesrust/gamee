import { get, kvGet, run } from './db'
import { HOUR } from './rate'
import type { Recovered } from './recover'

// How much was traded, hour by hour. The chain only knows the fees of a coin's whole life, and every trade pays the same
// rate, so what a look finds on top of the look before it was traded in between. The past before the first look is one
// number without a time, and nobody spreads it over hours.

export const hourOf = (ts: number) => Math.floor(ts / HOUR) * HOUR

/** Lifetime volume in lamports. A rate can have a fraction of a hundredth of a percent. */
export const volumeOf = (fees: bigint, feeBps: number) => (fees * 1_000_000n) / BigInt(Math.round(feeBps * 100))

/**
 * Writes down what was traded since the last look, in the hour of this look. Call it in the transaction that writes the
 * price. Each line is the difference of two lifetime sums, so the lines of a coin always add up to what the chain says,
 * whatever was missed: a stopped worker, a failed look, or the time since a backup that was restored.
 */
export function recordTrades(gameId: string, launchedAt: number | null, fees: bigint, feeBps: number, now = Date.now()): void {
  const hour = hourOf(now)
  run('INSERT OR IGNORE INTO site_hours(hour) VALUES(?)', hour)
  const quote = volumeOf(fees, feeBps)
  let last = get<{ quote: string }>('SELECT quote FROM traded_until WHERE game_id = ?', gameId)
  if (!last) {
    // A coin that is older than the recording was traded before, and nobody knows when. One that came later starts at zero.
    // The day of a launch that the chain has forgotten is only the day on which the coin was put back.
    const known = launchedAt !== null && !kvGet<Recovered>(`recovered:${gameId}`)?.ageless
    const began = get<{ hour: number }>('SELECT MIN(hour) hour FROM site_hours')!.hour
    last = { quote: known && launchedAt >= began - HOUR ? '0' : String(quote) }
    run('INSERT INTO traded_until(game_id, quote, fees) VALUES(?,?,?)', gameId, last.quote, String(fees))
  }
  const added = quote - BigInt(last.quote)
  // Less than before: an RPC node that is a little behind. The next look has it.
  if (added <= 0n) return
  run('UPDATE traded_until SET quote = ?, fees = ? WHERE game_id = ?', String(quote), String(fees), gameId)
  const more = (now: string | undefined) => String(BigInt(now ?? 0) + added)
  run('INSERT INTO traded(hour, game_id, quote) VALUES(?1,?2,?3) ON CONFLICT(hour, game_id) DO UPDATE SET quote = ?3', hour, gameId,
    more(get<{ quote: string }>('SELECT quote FROM traded WHERE hour = ? AND game_id = ?', hour, gameId)?.quote))
  run('UPDATE site_hours SET quote = ? WHERE hour = ?', more(get<{ quote: string }>('SELECT quote FROM site_hours WHERE hour = ?', hour)?.quote), hour)
}
