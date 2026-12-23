import { all, get, run, tx } from './db'
import { env } from './env'
import { MILESTONES, USD, type MilestoneId } from '../types'

// The only code allowed to write the ledger table.
//
// ops      = the expenses half of the fee. Its money sits at OPS_WALLET, which
//            funds the OpenRouter card. The ledger records how much of it each
//            game earned, so one coin never pays for another coin's build.
// treasury = the in-game half. Its money sits in the game's own treasury wallet.

export type LedgerKind =
  | 'ops_fee' | 'starter' | 'ai_spend'
  | 'treasury_fee' | 'purchase' | 'buyback' | 'reward' | 'network_fee'

interface Entry {
  gameId: string
  account: 'ops' | 'treasury'
  kind: LedgerKind
  usd: number
  quote?: bigint
  coin?: bigint
  /** Unique per kind: a signature, a generation id, a game id. Repeats are ignored. */
  ref: string
  note?: string
}

/** Returns false when this (kind, ref) was already recorded. */
export function post(e: Entry): boolean {
  if (!Number.isSafeInteger(e.usd)) throw new Error(`ledger usd must be integer micros, got ${e.usd}`)
  const r = run(
    'INSERT OR IGNORE INTO ledger(game_id, account, kind, usd, quote, coin, ref, note, created_at) VALUES(?,?,?,?,?,?,?,?,?)',
    e.gameId, e.account, e.kind, e.usd, String(e.quote ?? 0n), String(e.coin ?? 0n), e.ref, e.note ?? null, Date.now(),
  )
  return r.changes === 1
}

export const usdMicros = (usd: number) => Math.round(usd * USD)
export const quoteToUsdMicros = (quote: bigint, solUsd: number) => Math.round((Number(quote) / 1e9) * solUsd * USD)

/** Records fees that have landed on-chain. The haircut covers card, FX and top-up fees. */
export function creditFees(gameId: string, signature: string, opsQuote: bigint, treasuryQuote: bigint, solUsd: number) {
  tx(() => {
    if (opsQuote > 0n) {
      const gross = quoteToUsdMicros(opsQuote, solUsd)
      const net = Math.floor((gross * (10_000 - env().OPS_HAIRCUT_BPS)) / 10_000)
      post({ gameId, account: 'ops', kind: 'ops_fee', usd: net, quote: opsQuote, ref: signature, note: `gross ${gross}` })
    }
    if (treasuryQuote > 0n) {
      post({ gameId, account: 'treasury', kind: 'treasury_fee', usd: quoteToUsdMicros(treasuryQuote, solUsd), quote: treasuryQuote, ref: signature })
    }
  })
}

export function creditStarter(gameId: string) {
  const usd = usdMicros(env().STARTER_BUDGET_USD)
  if (usd > 0) post({ gameId, account: 'ops', kind: 'starter', usd, ref: gameId })
}

/** Records what OpenRouter actually charged. Called after every single request. */
export function recordSpend(gameId: string, jobId: string | null, generationId: string, usd: number, note: string) {
  tx(() => {
    const micros = Math.ceil(usd * USD)
    if (!post({ gameId, account: 'ops', kind: 'ai_spend', usd: -micros, ref: generationId, note })) return
    if (jobId) run('UPDATE jobs SET spent_usd = spent_usd + ? WHERE id = ?', micros, jobId)
  })
}

export interface Budget { earned: number; spent: number; reserved: number; available: number }

/** All values in micros. reserved is what active jobs may still spend. */
export function budget(gameId: string): Budget {
  const row = get<{ earned: number | null; spent: number | null }>(
    `SELECT SUM(CASE WHEN usd > 0 THEN usd ELSE 0 END) earned, -SUM(CASE WHEN usd < 0 THEN usd ELSE 0 END) spent
     FROM ledger WHERE game_id = ? AND account = 'ops'`, gameId)
  const held = get<{ r: number | null }>(
    `SELECT SUM(MAX(budget_usd - spent_usd, 0)) r FROM jobs WHERE game_id = ? AND status IN ('queued','running')`, gameId)
  const earned = row?.earned ?? 0
  const spent = row?.spent ?? 0
  const reserved = held?.r ?? 0
  return { earned, spent, reserved, available: earned - spent - reserved }
}

export interface TreasuryBalance { quote: bigint; coin: bigint; earnedUsd: number }

/** Book balance. SUM in SQL would overflow doubles for coin amounts, so add as BigInt. */
export function treasury(gameId: string): TreasuryBalance {
  let quote = 0n, coin = 0n, earnedUsd = 0
  for (const r of all<{ quote: string; coin: string; usd: number; kind: string }>(
    `SELECT quote, coin, usd, kind FROM ledger WHERE game_id = ? AND account = 'treasury'`, gameId)) {
    quote += BigInt(r.quote)
    coin += BigInt(r.coin)
    if (r.kind === 'treasury_fee') earnedUsd += r.usd
  }
  return { quote, coin, earnedUsd }
}

export function milestoneCost(targetUsdMicros: number, id: MilestoneId) {
  const m = MILESTONES.find((x) => x.id === id)!
  return Math.round((targetUsdMicros * m.share) / 100)
}

/** Total a game must have earned before a milestone unlocks. */
export function milestoneThreshold(targetUsdMicros: number, id: MilestoneId) {
  let sum = 0
  for (const m of MILESTONES) {
    sum += milestoneCost(targetUsdMicros, m.id)
    if (m.id === id) return sum
  }
  return sum
}
