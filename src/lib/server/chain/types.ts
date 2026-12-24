import type { QuoteView, Signable } from '../../types'
import type { Mention, Seen, TreasuryTx } from './history'
import type { NewCoin } from './keys'
import type { ChainTrade, TradeMark, TradesFrom } from './trades'

// One interface, two implementations: meteora.ts (devnet and mainnet) and
// demo.ts (simulated, using Meteora's own curve math). Nothing outside
// src/lib/server/chain may import a Solana or Meteora package.

/**
 * What an intent can be. The plugin kinds are signed by the wallet but sent by
 * our server, and settled by the plugin's order. /api/settle must refuse them.
 */
export const INTENT_KINDS = ['launch', 'swap', 'purchase', 'plugin_swap', 'plugin_pay'] as const
export type IntentKind = (typeof INTENT_KINDS)[number]
export const PLUGIN_INTENTS = { swap: 'plugin_swap', pay: 'plugin_pay' } as const satisfies Record<'swap' | 'pay', IntentKind>

/** Said while a payment that was only prepared could still arrive without us seeing it. */
export const STILL_OPEN = 'Your last payment request is still open for a minute or two. Nothing was sent. Press the button again in a moment.'

export interface PoolState {
  /** SOL per whole coin. */
  priceQuote: number
  /** SOL per whole coin when it was launched, and when it bonds. */
  startPrice: number
  bondPrice: number
  /** Lamports raised so far and needed to bond. */
  quoteRaised: bigint
  quoteTarget: bigint
  graduated: boolean
  dammPool: string | null
  /** Lifetime trading fees in lamports, before Meteora's share. Volume = fees / fee rate. */
  totalFeesQuote: bigint
  /** Claimable right now, lamports. */
  claimableOps: bigint
  claimableTreasury: bigint
}

export interface LaunchInput {
  gameId: string
  /** The coin's key, made by newCoin() in keys.ts. Left out, a new one is made. */
  coin?: NewCoin
  creator: string
  name: string
  symbol: string
  metadataUri: string
  /** Lamports the creator buys in the launch transaction. 0n for none. */
  firstBuy: bigint
}

/** treasury: the wallet that the signed launch really names as the pool's creator. */
export interface LaunchPrepared { signable: Signable; mint: string; treasury: string; pool: string; config: string; quoteTarget: bigint }

export interface GameRef {
  gameId: string
  mint: string
  pool: string
  config: string
  dammPool: string | null
  /** The game's wallet, as games.treasury has it. Its key follows from the seed and the mint, see keys.ts. */
  treasury: string
}

export interface ClaimResult { signature: string; ops: bigint; treasury: bigint }

export interface ChainAdapter {
  readonly mode: 'demo' | 'devnet' | 'mainnet'

  solUsd(): Promise<number>
  /** What time it is on the chain, in milliseconds. */
  time(): Promise<number>
  /** Where the treasury of a coin is that launches now. A coin that exists has it in its GameRef. */
  treasuryAddress(mint: string): string
  /** On-chain address that receives the expenses share. */
  opsAddress(): string

  prepareLaunch(input: LaunchInput): Promise<LaunchPrepared>
  /**
   * The same launch to sign once more, as long as its transaction can still land, otherwise null for good. fresh: there is
   * enough time left to sign it. Look for the pool only after null, then nothing can appear later.
   */
  openLaunch(intentId: string): Promise<{ signable: Signable; fresh: boolean } | null>
  /** The wallet that pays network fees and the curves of new coins, and what is in it. Null when there is none. */
  keeper(): Promise<{ address: string; lamports: bigint } | null>
  /** Makes the curve that the next launch needs, so that nobody has to wait for it. */
  readyToLaunch(): Promise<void>
  pool(ref: GameRef): Promise<PoolState | null>

  quote(ref: GameRef, side: 'buy' | 'sell', amountIn: bigint, slippageBps: number): Promise<QuoteView>
  prepareSwap(ref: GameRef, owner: string, side: 'buy' | 'sell', amountIn: bigint, slippageBps: number): Promise<{ signable: Signable; quote: QuoteView }>

  /** Coin transfer from the player to the game treasury. */
  preparePurchase(ref: GameRef, owner: string, coin: bigint, memo: string): Promise<Signable>

  /**
   * Sends (or, for wallets that already sent it, looks up) a prepared action and
   * waits until it is confirmed. Must verify on-chain that the confirmed
   * transaction did exactly what the intent said: right signer, right mint,
   * right destination, right amount. Throws otherwise.
   */
  settle(intentId: string, signature: string): Promise<{ signature: string }>

  coinBalance(owner: string, mint: string): Promise<bigint>
  /** True when paying them this coin has to open an account for it first. We pay its rent, and whoever owns it can close it and keep that. */
  opensAccount(owner: string, mint: string): Promise<boolean>
  quoteBalance(owner: string): Promise<bigint>

  /** Sends the ops share straight to OPS_WALLET and the treasury share to the treasury. Null when below the dust limit. */
  claimFees(ref: GameRef): Promise<ClaimResult | null>
  /** Lamports a treasury can spend: what it holds, without the rent it has to keep. */
  spendable(ref: GameRef): Promise<bigint>

  // What a treasury does. The id is written down before anything is sent and belongs to one move for good. Asking
  // again with the same id answers with the first transaction, so a repeat after a crash never moves money twice.

  /** Buys the game's own coin with SOL. Refuses above 5% price impact. */
  buyback(ref: GameRef, quoteIn: bigint, id: string): Promise<{ signature: string; coinOut: bigint }>
  /** Pays coins to a player. */
  payReward(ref: GameRef, to: string, coin: bigint, id: string): Promise<{ signature: string }>
  /** Takes coins out of the supply for good. */
  burn(ref: GameRef, coin: bigint, id: string): Promise<{ signature: string }>
  /** Sends SOL to the expenses address, to pay the AI. */
  fundBuild(ref: GameRef, quote: bigint, id: string): Promise<{ signature: string }>

  /**
   * Every transaction since then that names the treasury, oldest first, without those that failed. Whatever leaves it
   * names it. deep looks at its coin account too, where coins can arrive without a word about the wallet.
   */
  mentions(ref: GameRef, since: Seen, deep: boolean): Promise<Mention[]>
  /** What these transactions did. In the same order. */
  readTreasury(ref: GameRef, signatures: string[]): Promise<TreasuryTx[]>

  /**
   * What touched the coin's pool since then, oldest first, without what failed. ref.dammPool is needed once it bonded.
   * whole is false when there was more than fits, and then the oldest ones are missing.
   */
  newTrades(ref: GameRef, from: TradesFrom): Promise<{ marks: TradeMark[]; whole: boolean }>
  /** The trades in each of these, none for something else like a claim. Null when the chain cannot say yet. */
  readTrades(ref: GameRef, marks: TradeMark[]): Promise<(ChainTrade[] | null)[]>
}
