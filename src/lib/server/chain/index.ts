import { kvGet, kvSet } from '../db'
import { env } from '../env'
import { payoutsHeld } from '../stops'
import { ChainError } from './intents'
import * as keys from './keys'
import { solUsd } from './price'
import type { Signable } from '../../types'
import type { ChainAdapter } from './types'

// The one way into the chain layer. The adapter is imported on first use, so
// demo mode never opens a connection and real modes never load the simulator.

// ---- Packs and swaps: transactions that another company builds, see foreign.ts ----

/** SOL as a token, for Jupiter. */
export const SOL_MINT = 'So11111111111111111111111111111111111111112'
/** A card is genuine when it is a verified member of one of these. The first holds token cards, the second Core and compressed ones. */
export const CARD_COLLECTIONS = ['CCryptWBYktukHDQ2vHGtVcmtjXxYzvw8XNVY64YN2Yf', 'CCryptUfeFSZ3Fgc9FLeKrhLVAP67FSqi1GuVoj9CRac'] as const

/** The USDC packs are paid in, and Collector Crypt's wallet that receives it. The receiving account is always worked out from these two. */
export interface PackNetwork { usdc: string; wallet: string }
/** Both from docs.collectorcrypt.com/gacha/api. Devnet has its own test USDC. */
const PACK_NETWORKS: Record<'devnet' | 'mainnet', PackNetwork> = {
  devnet: { usdc: 'Gh9ZwEmdLJ8DscKNTkTqPbNwLNNBjuSzaG9Vp2KGtKJr', wallet: 'A4ahkivAG4NoZAE8Sy4qv8nn2DU9yoXRQcttuCeGtTJv' },
  mainnet: { usdc: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', wallet: 'GachaNgyXTU3zFogQ8Z5jR2BLXs8215X2AtEH18VxJq3' },
}
export const packNetwork = () => PACK_NETWORKS[env().CHAIN_MODE === 'mainnet' ? 'mainnet' : 'devnet']

/** What the player was shown. solMax also covers fees and account rent. Lamports and USDC base units. */
export type ForeignPromise =
  | { step: 'swap'; solIn: bigint; solMax: bigint; usdcMin: bigint }
  | { step: 'pay'; usdc: bigint; memo: string }

export interface ForeignRequest {
  /** plugin_orders.id. One order never has two payments of the same step that can both land. */
  order: string
  gameId: string
  wallet: string
  /** base64, exactly as the other company sent it. Null in demo mode. */
  transaction: string | null
  promise: ForeignPromise
}

/** What the player's wallet gains. Negative for what leaves it, network fee included. */
export interface ForeignMoves { sol: bigint; usdc: bigint }

export interface ForeignState {
  /** unsigned: nothing came back from the wallet. waiting: signed, can still land. The other three are final. */
  status: 'unsigned' | 'waiting' | 'landed' | 'failed' | 'expired'
  /** The transaction id, as soon as it is known. */
  signature: string | null
  /** The signed transaction in base64, for the other company's server. Sending it again is harmless. */
  transaction: string | null
  /** Read from the chain once it landed. */
  moved: ForeignMoves | null
  why: string | null
}

export interface SwapEstimate { solIn: bigint; solMax: bigint; usdcOut: bigint; usdcMin: bigint }
export interface Card { mint: string; name: string; collection: string }
/** complete is false when this RPC has no asset index. Compressed cards are missing then. */
export interface CardList { cards: Card[]; complete: boolean }
/** USDC one finished transaction brought to a wallet that did not sign it. at: block time in milliseconds. */
export interface Received { usdc: bigint; at: number | null }

export type FullAdapter = ChainAdapter & {
  /** USDC a pack can be paid with, in base units. */
  usdcBalance(owner: string): Promise<bigint>
  /** Genuine cards in a wallet, with the name on the chain. Demo mode has none. */
  cards(owner: string): Promise<CardList>
  /** Whether this card reached this wallet. signature: the transaction that is said to have brought it. Null when the RPC cannot tell. */
  gotCard(owner: string, mint: string, signature: string | null): Promise<boolean | null>
  /** What a transaction somebody calls a refund really brought. Null while the chain does not know it. */
  received(owner: string, signature: string): Promise<Received | null>
  /** About how much SOL brings this much USDC, at the market price. For showing, and the exact price in demo mode. */
  estimateSwap(usdc: bigint): Promise<SwapEstimate>
  /**
   * Checks a transaction another company built, rehearses it and keeps it.
   * Throws ChainError: unsafe or unknown (refused), expired, low_balance, failed,
   * pending, still_open, already_paid, already_swapped. moves is what the rehearsal showed.
   */
  prepareForeign(r: ForeignRequest): Promise<{ signable: Signable; moves: ForeignMoves }>
  /**
   * Takes what the wallet returned (base64, or demo:<intent>), checks that not one byte changed
   * and stores it. Sends nothing. Throws changed, unsigned, bad_signature, expired or pending.
   */
  acceptForeign(intentId: string, signed: string): Promise<ForeignState>
  /** Looks where it stands and sends the same signed payment again if needed. Repeat it as often as you like. signature: the id Jupiter reported, if any. */
  foreignState(intentId: string, signature?: string): Promise<ForeignState>
}

/** What a wallet needs besides the first buy: rent for the new accounts and network fees, in lamports, with a little room. Measured: 4,530,000. */
export const REAL_LAUNCH_COST = 7_000_000n
export const launchCost = () => (env().CHAIN_MODE === 'demo' ? 0n : REAL_LAUNCH_COST)

/**
 * The RPC address visitors' browsers get, null when there is none to give.
 * RPC_URL is only shared when it is a bare address. Paid ones carry the key in the path or query.
 */
export function browserRpc(): string | null {
  const e = env()
  if (e.CHAIN_MODE === 'demo') return null
  if (e.BROWSER_RPC_URL) return e.BROWSER_RPC_URL
  const url = e.RPC_URL ? URL.parse(e.RPC_URL) : null
  if (url && !url.search && !url.username && !url.password && url.pathname.length <= 1) return url.origin
  return null
}

/**
 * Both adapters ask this right before anything leaves a treasury. The code tells treasury.ts and rounds.ts that nothing
 * was sent and that it has to be tried again, so what was written down must stay.
 */
export function mayLeaveTreasury(): void {
  const why = payoutsHeld()
  if (why) throw new ChainError('payouts_stopped', `${why} Nothing was sent. It is tried again when payouts go on.`)
}

let adapter: Promise<FullAdapter> | undefined

function load(): Promise<FullAdapter> {
  return (adapter ??= (env().CHAIN_MODE === 'demo'
    ? import('./demo').then((m) => m.demoAdapter())
    : import('./pump').then((m) => m.pumpAdapter())
  ).catch((e: unknown) => {
    // A failed start (bad key path, wrong network) must be retryable after it is fixed.
    adapter = undefined
    throw e
  }))
}

/** Every page asks for these and only shows them, so what was read last is good enough while the network does not answer. */
async function terms(): ReturnType<FullAdapter['launchTerms']> {
  const key = `launch-terms:${env().CHAIN_MODE}`, last = kvGet<Awaited<ReturnType<FullAdapter['launchTerms']>>>(key)
  try {
    const now = await (await load()).launchTerms()
    if (JSON.stringify(last) !== JSON.stringify(now)) kvSet(key, now)
    return now
  } catch (e) {
    if (last) return last
    throw e
  }
}

const lazy: FullAdapter = {
  get mode() { return env().CHAIN_MODE },
  solUsd,
  time: async () => (await load()).time(),
  treasuryAddress: keys.treasuryAddress,
  opsAddress: keys.opsAddress,
  launchTerms: terms,
  lookAt: async (...a) => (await load()).lookAt(...a),
  prepareLaunch: async (...a) => (await load()).prepareLaunch(...a),
  openLaunch: async (...a) => (await load()).openLaunch(...a),
  keeper: async () => (await load()).keeper(),
  rehearse: async (...a) => (await load()).rehearse(...a),
  pool: async (...a) => (await load()).pool(...a),
  quote: async (...a) => (await load()).quote(...a),
  prepareSwap: async (...a) => (await load()).prepareSwap(...a),
  preparePurchase: async (...a) => (await load()).preparePurchase(...a),
  settle: async (...a) => (await load()).settle(...a),
  coinBalance: async (...a) => (await load()).coinBalance(...a),
  opensAccount: async (...a) => (await load()).opensAccount(...a),
  quoteBalance: async (...a) => (await load()).quoteBalance(...a),
  claimFees: async (...a) => (await load()).claimFees(...a),
  spendable: async (...a) => (await load()).spendable(...a),
  buyback: async (...a) => (await load()).buyback(...a),
  payReward: async (...a) => (await load()).payReward(...a),
  burn: async (...a) => (await load()).burn(...a),
  fundBuild: async (...a) => (await load()).fundBuild(...a),
  mentions: async (...a) => (await load()).mentions(...a),
  readTreasury: async (...a) => (await load()).readTreasury(...a),
  newTrades: async (...a) => (await load()).newTrades(...a),
  readTrades: async (...a) => (await load()).readTrades(...a),
  usdcBalance: async (...a) => (await load()).usdcBalance(...a),
  cards: async (...a) => (await load()).cards(...a),
  gotCard: async (...a) => (await load()).gotCard(...a),
  received: async (...a) => (await load()).received(...a),
  estimateSwap: async (...a) => (await load()).estimateSwap(...a),
  prepareForeign: async (...a) => (await load()).prepareForeign(...a),
  acceptForeign: async (...a) => (await load()).acceptForeign(...a),
  foreignState: async (...a) => (await load()).foreignState(...a),
}

export function chain(): FullAdapter {
  return lazy
}

export { ChainError }
