import { readEconomy } from '../rules'
import { MILESTONES, POT_IDS, USD, type MilestoneId, type PotId } from '../types'
import { all, get, run, tx } from './db'
import { env } from './env'
import { noteSpent } from './spent-file'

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
  // Moved with the treasury's own key, past this site, and what somebody sent to it. Only reconcile.ts finds those.
  | 'by_hand' | 'sent_in'

export interface Money { quote: bigint; coin: bigint }

/** Percents per pot that add up to 100. */
export type Shares = Partial<Record<PotId, number>>
/** Exact amounts per pot that add up to the entry, with the same sign. */
export interface Parts { each: Partial<Record<PotId, Money>> }
const isParts = (to: PotId | Shares | Parts): to is Parts => typeof to === 'object' && 'each' in to

type Entry = {
  gameId: string
  kind: LedgerKind
  usd: number
  quote?: bigint
  coin?: bigint
  /** Unique per kind: a signature, a generation id, a game id. Repeats are ignored. */
  ref: string
  note?: string
  /** When it happened, if that was not just now. Only what is found on the chain later has a time of its own. */
  at?: number
  /** to: which pot it goes into or comes out of, or how it is divided. */
} & ({ account: 'ops' } | { account: 'treasury'; to: PotId | Shares | Parts })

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

function shared(quote: bigint, coin: bigint, shares: Shares): Parts['each'] {
  const [sol, coins] = [divide(quote, shares), divide(coin, shares)]
  return Object.fromEntries(POT_IDS.map((p) => [p, { quote: sol[p] ?? 0n, coin: coins[p] ?? 0n }]))
}

/** Returns false when this (kind, ref) was already recorded. */
export function post(e: Entry): boolean {
  if (!Number.isSafeInteger(e.usd)) throw new Error(`ledger usd must be integer micros, got ${e.usd}`)
  return tx(() => {
    const [quote, coin] = [e.quote ?? 0n, e.coin ?? 0n]
    const r = run(
      'INSERT OR IGNORE INTO ledger(game_id, account, kind, usd, quote, coin, ref, note, created_at) VALUES(?,?,?,?,?,?,?,?,?)',
      e.gameId, e.account, e.kind, e.usd, String(quote), String(coin), e.ref, e.note ?? null, e.at ?? Date.now(),
    )
    if (r.changes !== 1) return false
    if (e.account === 'treasury') {
      const each = isParts(e.to) ? e.to.each : shared(quote, coin, typeof e.to === 'string' ? { [e.to]: 100 } : e.to)
      const sum = (k: keyof Money) => POT_IDS.reduce((n, p) => n + (each[p]?.[k] ?? 0n), 0n)
      if (sum('quote') !== quote || sum('coin') !== coin) throw new Error(`The parts of ${e.kind} ${e.ref} do not add up to it.`)
      for (const p of POT_IDS) {
        const part = each[p]
        if (part && (part.quote || part.coin)) run('INSERT INTO pots(ledger_id, game_id, pot, quote, coin) VALUES(?,?,?,?,?)', r.lastInsertRowid, e.gameId, p, String(part.quote), String(part.coin))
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
export function creditBuild(gameId: string, moveId: string, quote: bigint, solUsd: number, signature: string, to: PotId | Parts = 'build'): boolean {
  const gross = quoteToUsdMicros(quote, solUsd)
  post({ gameId, account: 'ops', kind: 'build_credit', usd: afterHaircut(gross), quote, ref: moveId, note: `gross ${gross}` })
  return post({ gameId, account: 'treasury', kind: 'build', usd: -gross, quote: -quote, ref: moveId, note: signature, to })
}

export function creditStarter(gameId: string) {
  const usd = usdMicros(env().STARTER_BUDGET_USD)
  if (usd > 0) post({ gameId, account: 'ops', kind: 'starter', usd, ref: gameId })
}

/** Records what OpenRouter actually charged. Called after every single request. at: for a charge that the database had lost. False when it was there. */
export function recordSpend(gameId: string, jobId: string | null, generationId: string, usd: number, note: string, at?: number): boolean {
  return tx(() => {
    const micros = Math.ceil(usd * USD)
    if (!post({ gameId, account: 'ops', kind: 'ai_spend', usd: -micros, ref: generationId, note, at })) return false
    if (jobId) run('UPDATE jobs SET spent_usd = spent_usd + ? WHERE id = ?', micros, jobId)
    // Play money does not have to be found again.
    if (at === undefined && !generationId.startsWith('demo-')) noteSpent({ gameId, jobId, ref: generationId, micros, note, at: Date.now() })
    return true
  })
}

export interface Budget { earned: number; spent: number; reserved: number; available: number }

/** All values in micros. reserved is what active jobs and a cover that is still to be painted may spend. */
export function budget(gameId: string): Budget {
  const row = get<{ earned: number | null; spent: number | null }>(
    `SELECT SUM(CASE WHEN usd > 0 THEN usd ELSE 0 END) earned, -SUM(CASE WHEN usd < 0 THEN usd ELSE 0 END) spent
     FROM ledger WHERE game_id = ? AND account = 'ops'`, gameId)
  const held = get<{ r: number | null; c: number | null }>(
    `SELECT (SELECT SUM(MAX(budget_usd - spent_usd, 0)) FROM jobs WHERE game_id = ?1 AND status IN ('queued','running')) r, (SELECT held_usd FROM covers WHERE game_id = ?1) c`, gameId)
  const earned = row?.earned ?? 0
  const spent = row?.spent ?? 0
  const reserved = (held?.r ?? 0) + (held?.c ?? 0)
  return { earned, spent, reserved, available: earned - spent - reserved }
}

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

const inTheBooks = `SELECT 1 FROM ledger WHERE game_id = ?1 AND ref = ?2 UNION ALL SELECT 1 FROM ledger WHERE game_id = ?1 AND note = ?2 LIMIT 1`
/** Whether the books of this game already have a transaction. */
export const isBooked = (gameId: string, signature: string) => get(inTheBooks, gameId, signature) !== undefined

/** What was taken out by hand and has not come back, by pot. */
export function takenByHand(gameId: string): Record<PotId, Money> {
  const rows = all<{ pot: PotId; quote: string; coin: string }>(
    `SELECT p.pot, ${total('p.quote')} quote, ${total('p.coin')} coin FROM pots p JOIN ledger l ON l.id = p.ledger_id WHERE p.game_id = ? AND l.kind IN ('by_hand','sent_in') GROUP BY p.pot`, gameId)
  const missing = (n: string | undefined) => { const v = -BigInt(n ?? 0); return v > 0n ? v : 0n }
  return Object.fromEntries(POT_IDS.map((id) => { const r = rows.find((x) => x.pot === id); return [id, { quote: missing(r?.quote), coin: missing(r?.coin) }] })) as Record<PotId, Money>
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
