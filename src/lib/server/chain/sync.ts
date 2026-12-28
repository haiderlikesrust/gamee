import { COIN_SUPPLY } from '../../types'
import { orderCover } from '../ai/cover-orders'
import { followTrades, openCandles } from '../candles'
import { addEvent, all, booksHeld, get, kvGet, kvSet, run, tx, type GameRow } from '../db'
import { marketKey, type Market } from '../fees'
import { bookClaim, lateStarter, unsorted } from '../ledger'
import { gameRef } from '../lookup'
import { noteLook, soldEver } from '../traded'
import { chain } from './index'
import type { ClaimSide, GameRef } from './types'

// Copies what the chain says into the database. The worker calls both of these
// for every live game, and both are safe to repeat at any time.

const MINUTE = 60_000, DAY = 86_400_000
/** With no trades a point is still added this often, so the chart has no holes. */
const QUIET_POINT_EVERY = 10 * MINUTE

/** Throws for a coin that was never launched, and for one from before this site used pump.fun. */
function launched(gameId: string): { row: GameRow; ref: GameRef } {
  const row = get<GameRow>('SELECT * FROM games WHERE id = ?', gameId)
  if (!row) throw new Error(`No game ${gameId}.`)
  if (!row.mint || !row.pool) throw new Error(`${row.name} has no coin yet, so there is nothing to sync.`)
  return { row, ref: gameRef(row) }
}

export async function syncGame(gameId: string): Promise<void> {
  const { row, ref } = launched(gameId)
  const state = await chain().pool(ref)
  if (!state) throw new Error(`The coin ${row.name} (${ref.pool}) was not found on pump.fun.`)
  const solUsd = await chain().solUsd()

  const priceUsd = state.priceQuote * solUsd
  const cap = priceUsd * COIN_SUPPLY
  const now = Date.now()
  // Before the new price is written, so that the first candle begins where the coin began.
  openCandles(gameId, state)
  tx(() => {
    run(`UPDATE games SET price_quote = ?, market_cap_usd = ?, volume_usd = ?, quote_raised = ?, quote_target = ?, damm_pool = COALESCE(?, damm_pool), fee_bps = ?, creator_bps = ? WHERE id = ?`,
      state.priceQuote, cap, (Number(soldEver(gameId)) / 1e9) * solUsd, String(state.quoteRaised), String(state.quoteTarget), state.ammPool, state.fees.totalBps, state.fees.creatorBps, gameId)
    if (state.road !== 'lost') run('UPDATE games SET fee_road = ? WHERE id = ? AND fee_road <> ?', state.road, gameId, state.road)
    const market: Market = { fees: state.fees, road: state.road }, before = kvGet<Market>(marketKey(gameId))
    if (JSON.stringify(before) !== JSON.stringify(market)) kvSet(marketKey(gameId), market)
    if (row.origin === 'launched' && state.road === 'lost' && before?.road !== 'lost') {
      addEvent(gameId, 'bad', 'fees', `pump.fun now pays the creator fees of ${row.symbol} to another wallet, so new trades no longer pay for this game. What the game already has stays with it.`)
    }
    if (state.place === 'pool' && run('UPDATE games SET graduated_at = ? WHERE id = ? AND graduated_at IS NULL', now, gameId).changes === 1) {
      addEvent(gameId, 'good', 'bonded', `${row.symbol} bonded. It now trades on PumpSwap, the open market of pump.fun, and nobody can take the money out of its pool.`)
    }
    const last = get<{ ts: number; price_usd: number }>('SELECT ts, price_usd FROM prices WHERE game_id = ? ORDER BY ts DESC LIMIT 1', gameId)
    const moved = !last || Math.abs(priceUsd / last.price_usd - 1) > 0.001
    if (moved || now - last.ts >= QUIET_POINT_EVERY) {
      run('INSERT OR REPLACE INTO prices(game_id, ts, price_usd, market_cap_usd) VALUES(?,?,?,?)', gameId, Math.floor(now / MINUTE) * MINUTE, priceUsd, cap)
      // The candles have what is older, and every copy of the database would carry it along. The change of a day needs the newest one from before that day.
      run('DELETE FROM prices WHERE game_id = ?1 AND ts < ?2 AND ts < (SELECT MAX(ts) FROM prices WHERE game_id = ?1 AND ts <= ?3)', gameId, now - 2 * DAY, now - DAY)
    }
    noteLook(now)
  })
  await followTrades({ ...ref, ammPool: state.ammPool }, state, solUsd)
}

const dollars = (usd: number) => `$${usd < 10 ? usd.toFixed(2) : Math.round(usd).toLocaleString('en-US')}`

/** Until the AI has built the first version of a game, everything pays the AI. Read in the moment in which a claim is written down. */
export const claimSide = (gameId: string): ClaimSide => (get<{ at: number | null }>('SELECT prizes_at at FROM games WHERE id = ?', gameId)?.at == null ? 'build' : 'split')

/**
 * Collects the creator fees and divides them. False when there is not enough to be worth a transaction, and for a coin whose
 * fees are not ours. If the process dies after the claim landed, claimFees() returns the same claim again next time, and the
 * books ignore one they already have, so nothing is lost or counted twice.
 */
export async function claimGameFees(gameId: string, opts: { force?: boolean } = {}): Promise<boolean> {
  const { ref } = launched(gameId)
  // After a restore the books may not know yet that prizes are open, and the fees wait safely at pump.fun until they do.
  if (ref.origin === 'registered' || booksHeld()) return false
  // Before the claim: with no price there is no way to record it.
  const solUsd = await chain().solUsd()
  const claim = await chain().claimFees(ref, { ...opts, side: () => claimSide(gameId), unsorted: () => unsorted(gameId) })
  if (!claim) return false
  tx(() => {
    if (!bookClaim(gameId, claim, solUsd)) return
    const usd = (lamports: bigint) => dollars((Number(lamports) / 1e9) * solUsd), kept = claim.terms.income - claim.ops
    addEvent(gameId, 'good', 'fees', claim.terms.side === 'build' ? `Trading fees came in: ${usd(claim.ops)}, all of it for building the first version.`
      : `Trading fees came in: ${usd(claim.ops)} for building and ${usd(kept)} for the game treasury.`)
    startLate(gameId)
  })
  return true
}

/** A coin that had to wait for its starter money gets it with its cover, as soon as its own fees have brought enough. */
export function startLate(gameId: string): void {
  tx(() => { if (lateStarter(gameId)) orderCover(gameId) })
}
/** The same for every coin, in case the process stopped between the fees and this. The worker calls it once a minute. */
export function startAllLate(): void {
  for (const { id } of all<{ id: string }>(`SELECT id FROM games g WHERE status = 'live' AND config IS NULL AND origin = 'launched' AND NOT EXISTS (SELECT 1 FROM ledger WHERE kind = 'starter' AND ref = g.id)
    AND EXISTS (SELECT 1 FROM ledger WHERE game_id = g.id AND kind = 'ops_fee')`)) startLate(id)
}
