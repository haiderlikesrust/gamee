import { COIN_SUPPLY } from '../../types'
import { followTrades, openCandles } from '../candles'
import { addEvent, get, kvGet, run, tx, type GameRow } from '../db'
import { env } from '../env'
import { creditFees } from '../ledger'
import { recordTrades } from '../traded'
import { chain } from './index'
import type { GameRef } from './types'

// Copies what the chain says into the database. The worker calls both of these
// for every live game, and both are safe to repeat at any time.

const MINUTE = 60_000, DAY = 86_400_000
/** With no trades a point is still added this often, so the chart has no holes. */
const QUIET_POINT_EVERY = 10 * MINUTE

function launched(gameId: string): { row: GameRow; ref: GameRef } {
  const row = get<GameRow>('SELECT * FROM games WHERE id = ?', gameId)
  if (!row) throw new Error(`No game ${gameId}.`)
  if (!row.mint || !row.pool || !row.config) throw new Error(`${row.name} has no coin yet, so there is nothing to sync.`)
  return { row, ref: { gameId: row.id, mint: row.mint, pool: row.pool, config: row.config, dammPool: row.damm_pool, treasury: row.treasury } }
}

/** The fee this pool was created with. TRADE_FEE_BPS may have changed since. */
const feeBpsOf = (config: string) => kvGet<number>(`fee-bps:${config}`) ?? env().TRADE_FEE_BPS

export async function syncGame(gameId: string): Promise<void> {
  const { row, ref } = launched(gameId)
  let state = await chain().pool(ref)
  if (!state) throw new Error(`The pool of ${row.name} (${ref.pool}) was not found on-chain.`)
  if (!state.graduated && state.quoteRaised >= state.quoteTarget && (await chain().graduate(ref))) state = (await chain().pool(ref)) ?? state
  const solUsd = await chain().solUsd()

  const priceUsd = state.priceQuote * solUsd
  const cap = priceUsd * COIN_SUPPLY
  // Every trade pays the same rate, so lifetime fees give the exact volume without reading old trades.
  const volume = (Number(state.totalFeesQuote) / 1e9 / (feeBpsOf(ref.config) / 10_000)) * solUsd
  const now = Date.now()
  // Before the new price is written: a coin from before there were candles gets them from its old prices.
  openCandles(gameId, state)
  tx(() => {
    run('UPDATE games SET price_quote = ?, market_cap_usd = ?, volume_usd = ?, quote_raised = ?, quote_target = ?, damm_pool = COALESCE(?, damm_pool) WHERE id = ?',
      state.priceQuote, cap, volume, String(state.quoteRaised), String(state.quoteTarget), state.dammPool, gameId)
    if (state.graduated && run('UPDATE games SET graduated_at = ? WHERE id = ? AND graduated_at IS NULL', now, gameId).changes === 1) {
      addEvent(gameId, 'good', 'bonded', `${row.symbol} bonded. Its liquidity is now locked for good in a Meteora pool, and trades there keep funding the game.`)
    }
    const last = get<{ ts: number; price_usd: number }>('SELECT ts, price_usd FROM prices WHERE game_id = ? ORDER BY ts DESC LIMIT 1', gameId)
    const moved = !last || Math.abs(priceUsd / last.price_usd - 1) > 0.001
    if (moved || now - last.ts >= QUIET_POINT_EVERY) {
      run('INSERT OR REPLACE INTO prices(game_id, ts, price_usd, market_cap_usd) VALUES(?,?,?,?)', gameId, Math.floor(now / MINUTE) * MINUTE, priceUsd, cap)
      // The candles have what is older, and every copy of the database would carry it along. The change of a day needs the newest one from before that day.
      run('DELETE FROM prices WHERE game_id = ?1 AND ts < ?2 AND ts < (SELECT MAX(ts) FROM prices WHERE game_id = ?1 AND ts <= ?3)', gameId, now - 2 * DAY, now - DAY)
    }
    recordTrades(gameId, row.launched_at, state.totalFeesQuote, feeBpsOf(ref.config), now)
  })
  await followTrades({ ...ref, dammPool: state.dammPool }, state, solUsd, feeBpsOf(ref.config))
}

const dollars = (usd: number) => `$${usd < 10 ? usd.toFixed(2) : Math.round(usd).toLocaleString('en-US')}`

/**
 * Collects both halves of the trading fee and records them. False when there is
 * not enough to be worth a transaction. If the process dies after the claim
 * landed, claimFees() returns the same claim again next time, and the ledger
 * ignores one it already has, so nothing is lost or counted twice.
 */
export async function claimGameFees(gameId: string, opts: { force?: boolean } = {}): Promise<boolean> {
  const { ref } = launched(gameId)
  // Before the claim: with no price there is no way to record it.
  const solUsd = await chain().solUsd()
  const claim = await chain().claimFees(ref, opts)
  if (!claim) return false
  tx(() => {
    const known = get('SELECT 1 FROM ledger WHERE ref = ?', claim.signature)
    creditFees(gameId, claim.signature, claim.ops, claim.treasury, solUsd)
    if (known) return
    const usd = (lamports: bigint) => dollars((Number(lamports) / 1e9) * solUsd)
    addEvent(gameId, 'good', 'fees', `Trading fees came in: ${usd(claim.ops)} for building and ${usd(claim.treasury)} for the game treasury.`)
  })
  return true
}
