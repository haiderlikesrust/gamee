import { readEconomy } from '../rules'
import { MILESTONES, POT_IDS, USD, type MilestoneId, type PotId } from '../types'
import { all, get, run, tx } from './db'
import { env } from './env'

// The only code allowed to write the ledger and the pots.
//
// ops      = the expenses half of the fee. Its money sits at OPS_WALLET, which
//            funds the OpenRouter card. The ledger records how much of it each
//            game earned, so one coin never pays for another coin's build.
// treasury = the in-game half. Its money sits in the game's own treasury wallet.
//            Every entry of it is divided over the four pots in the same step, so
//            the pots always add up to the treasury, to the last base unit.

export type LedgerKind =
  | 'ops_fee' | 'starter' | 'ai_spend' | 'build_credit'
  | 'treasury_fee' | 'purchase' | 'buyback' | 'reward' | 'burn' | 'build'

/** Percents per pot that add up to 100. */
export type Shares = Partial<Record<PotId, number>>

type Entry = {
  gameId: string
  kind: LedgerKind
  usd: number
  quote?: bigint
  coin?: bigint
  /** Unique per kind: a signature, a generation id, a game id. Repeats are ignored. */
  ref: string
  note?: string
  /** to: which pot it goes into or comes out of, or how it is divided. */
} & ({ account: 'ops' } | { account: 'treasury'; to: PotId | Shares })

/** Cuts an amount into whole percents. What is left over by rounding goes to the largest part. */
export function divide(amount: bigint, shares: Shares): Partial<Record<PotId, bigint>> {
  const pots = POT_IDS.filter((p) => shares[p])
  const largest = pots.reduce((a, b) => (shares[b]! > shares[a]! ? b : a))
  const parts: Partial<Record<PotId, bigint>> = {}
  let left = amount
  for (const p of pots) left -= parts[p] = (amount * BigInt(shares[p]!)) / 100n
  parts[largest]! += left
  return parts
}

/** Returns false when this (kind, ref) was already recorded. */
export function post(e: Entry): boolean {
  if (!Number.isSafeInteger(e.usd)) throw new Error(`ledger usd must be integer micros, got ${e.usd}`)
  return tx(() => {
    const [quote, coin] = [e.quote ?? 0n, e.coin ?? 0n]
    const r = run(
      'INSERT OR IGNORE INTO ledger(game_id, account, kind, usd, quote, coin, ref, note, created_at) VALUES(?,?,?,?,?,?,?,?,?)',
      e.gameId, e.account, e.kind, e.usd, String(quote), String(coin), e.ref, e.note ?? null, Date.now(),
    )
    if (r.changes !== 1) return false
    if (e.account === 'treasury') {
      const shares = typeof e.to === 'string' ? { [e.to]: 100 } : e.to
      const [sol, coins] = [divide(quote, shares), divide(coin, shares)]
      for (const p of POT_IDS) {
        if (sol[p] || coins[p]) run('INSERT INTO pots(ledger_id, game_id, pot, quote, coin) VALUES(?,?,?,?,?)', r.lastInsertRowid, e.gameId, p, String(sol[p] ?? 0n), String(coins[p] ?? 0n))
      }
    }
    return true
  })
}

const planOf = (gameId: string) => readEconomy(get<{ economy: string }>('SELECT economy FROM games WHERE id = ?', gameId)!.economy).treasury

export const usdMicros = (usd: number) => Math.round(usd * USD)
export const quoteToUsdMicros = (quote: bigint, solUsd: number) => Math.round((Number(quote) / 1e9) * solUsd * USD)

/** What the AI can really spend of it: the haircut covers card, FX and top-up fees. */
const afterHaircut = (micros: number) => Math.floor((micros * (10_000 - env().OPS_HAIRCUT_BPS)) / 10_000)

/** Records fees that have landed on-chain. The treasury's part is divided by the plan the creator has right now. */
export function creditFees(gameId: string, signature: string, opsQuote: bigint, treasuryQuote: bigint, solUsd: number) {
  tx(() => {
    if (opsQuote > 0n) {
      const gross = quoteToUsdMicros(opsQuote, solUsd)
      post({ gameId, account: 'ops', kind: 'ops_fee', usd: afterHaircut(gross), quote: opsQuote, ref: signature, note: `gross ${gross}` })
    }
    if (treasuryQuote > 0n) {
      post({ gameId, account: 'treasury', kind: 'treasury_fee', usd: quoteToUsdMicros(treasuryQuote, solUsd), quote: treasuryQuote, ref: signature, to: planOf(gameId).fees })
    }
  })
}

/** Records coins a player paid in the shop. False for one that is already there. */
export const creditPurchase = (gameId: string, signature: string, coin: bigint, usd: number, itemId: string): boolean =>
  post({ gameId, account: 'treasury', kind: 'purchase', usd, coin, ref: signature, note: itemId, to: planOf(gameId).shop })

/** SOL that went from the build pot to the expenses address, and what the AI may spend of it. */
export function creditBuild(gameId: string, moveId: string, quote: bigint, solUsd: number, signature: string) {
  const gross = quoteToUsdMicros(quote, solUsd)
  post({ gameId, account: 'treasury', kind: 'build', usd: -gross, quote: -quote, ref: moveId, note: signature, to: 'build' })
  post({ gameId, account: 'ops', kind: 'build_credit', usd: afterHaircut(gross), quote, ref: moveId, note: `gross ${gross}` })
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

export interface Money { quote: bigint; coin: bigint }
export interface TreasuryBalance extends Money { earnedUsd: number }

/** Adds up text amounts as 64-bit integers and hands the sum over as text, because a JavaScript number would round it. */
const total = (column: string) => `CAST(COALESCE(SUM(CAST(${column} AS INTEGER)), 0) AS TEXT)`

/** Book balance. */
export function treasury(gameId: string): TreasuryBalance {
  const r = get<{ quote: string; coin: string; earned: number }>(
    `SELECT ${total('quote')} quote, ${total('coin')} coin, COALESCE(SUM(CASE WHEN kind = 'treasury_fee' THEN usd END), 0) earned
     FROM ledger WHERE game_id = ? AND account = 'treasury'`, gameId)!
  return { quote: BigInt(r.quote), coin: BigInt(r.coin), earnedUsd: r.earned }
}

/** What is in each pot. Together they are treasury(). */
export function pots(gameId: string): Record<PotId, Money> {
  const rows = all<{ pot: PotId; quote: string; coin: string }>(`SELECT pot, ${total('quote')} quote, ${total('coin')} coin FROM pots WHERE game_id = ? GROUP BY pot`, gameId)
  return Object.fromEntries(POT_IDS.map((id): [PotId, Money] => {
    const r = rows.find((x) => x.pot === id)
    return [id, { quote: BigInt(r?.quote ?? 0), coin: BigInt(r?.coin ?? 0) }]
  })) as Record<PotId, Money>
}

/** What the treasury has done so far, in base units and micros. */
export function done(gameId: string): { prizes: bigint; burned: bigint; buildUsd: number } {
  const r = get<{ prizes: string; burned: string; build: number }>(
    `SELECT ${total("CASE WHEN kind = 'reward' THEN coin END")} prizes, ${total("CASE WHEN kind = 'burn' THEN coin END")} burned, COALESCE(SUM(CASE WHEN kind = 'build' THEN usd END), 0) build
     FROM ledger WHERE game_id = ? AND account = 'treasury'`, gameId)!
  return { prizes: -BigInt(r.prizes), burned: -BigInt(r.burned), buildUsd: -r.build }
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
