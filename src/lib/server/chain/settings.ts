import type { PublicKey } from '@solana/web3.js'
import type { FeeStep, LaunchTerms } from '../../types'
import { ChainError } from './intents'
import { readAccount, type FeeAccount } from './pump-ix'
import { asFeeRate, capOf, endsOf, ratesOf, type Rules, type Step } from './pump-math'

// What pump.fun has set for everybody: its fees, its receivers and how a new curve begins. It can change any of it at any
// time, so it is read from the chain and never written into code.

export interface Settings {
  rules: Rules
  /** One of these has to be named in every trade. */
  curveRecipients: string[]
  poolRecipients: string[]
  /** pump.fun makes no new coins while this is off. */
  launches: boolean
}

const NOBODY = '11111111111111111111111111111111'
const steps = (f: FeeAccount): Step[] => f.fee_tiers.map((t) => ({ cap: t.market_cap_lamports_threshold, rates: { lp: t.fees.lp_fee_bps, protocol: t.fees.protocol_fee_bps, creator: t.fees.creator_fee_bps } }))

/** From the accounts that SETTINGS names, in that order. */
export function settingsFrom(found: ({ owner: PublicKey; data: Buffer | Uint8Array } | null)[]): Settings {
  const g = readAccount('Global', found[0]), curve = readAccount('FeeConfig', found[1]), amm = readAccount('GlobalConfig', found[2]), pool = readAccount('FeeConfig', found[3])
  if (!g || !curve?.fee_tiers.length || !amm || !pool?.fee_tiers.length) throw new ChainError('no_settings', 'The settings of pump.fun could not be read right now. Nothing was sent. Try again in a minute.')
  return {
    rules: {
      curve: steps(curve), pool: steps(pool), firstSlotTax: g.block0_tax_bps, moveCost: g.pool_migration_fee,
      start: { vToken: g.initial_virtual_token_reserves, vQuote: g.initial_virtual_sol_reserves, realToken: g.initial_real_token_reserves, realQuote: 0n, supply: g.token_total_supply, base: g.token_total_supply },
    },
    curveRecipients: g.buyback_fee_recipients.filter((k) => k !== NOBODY), poolRecipients: amm.buyback_fee_recipients.filter((k) => k !== NOBODY), launches: g.create_v2_enabled,
  }
}

/** What the create page and the stats page say about a new coin. */
export function termsOf(r: Rules, launchCost: bigint): LaunchTerms & { steps: FeeStep[] } {
  const { start } = r, m = { at: 'curve' as const, curve: start }, { full } = endsOf(start)
  const end = { ...start, vToken: start.vToken - start.realToken, vQuote: start.vQuote + full }
  return {
    startCapSol: Number(capOf(m)) / 1e9, fullCapSol: Number(capOf({ at: 'curve', curve: end })) / 1e9, fees: asFeeRate(ratesOf(m, r)), firstSlotTaxBps: Number(r.firstSlotTax),
    vToken: String(start.vToken), vQuote: String(start.vQuote), realToken: String(start.realToken), launchCost: String(launchCost),
    steps: r.pool.map((s) => { const f = asFeeRate(s.rates); return { capSol: Number(s.cap) / 1e9, creatorBps: f.creatorBps, totalBps: f.totalBps } }),
  }
}
