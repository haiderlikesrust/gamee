import type { FeeRate, FeeStep, LaunchTerms, Place, QuoteView, Signable } from '../../types'
import type { Mention, Seen, TreasuryTx } from './history'
import type { NewCoin } from './keys'
import type { Rehearsal, Rehearsed } from './rehearsal'
import type { ChainTrade, TradeMark, TradesFrom } from './trades'

// One interface, two implementations: pump.ts (devnet and mainnet) and demo.ts (simulated, with the same math). Nothing
// outside src/lib/server/chain may import a Solana package.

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
  place: Place
  /** The pool on PumpSwap, once it is there. */
  ammPool: string | null
  /** What a trade pays right now. */
  fees: FeeRate
  /** Creator fees that wait to be collected, in lamports, wherever they wait. */
  claimable: bigint
  /** The same mark as before: nobody has traded since. See ReserveMark. */
  mark: ReserveMark
  /**
   * Whether the creator fees still come to the treasury. own: it is the creator. shared: through a fee sharing of pump.fun
   * that names only the treasury. lost: pump.fun gave them to somebody else, which only pump.fun can do.
   */
  road: Road | 'lost'
}

export type Road = 'own' | 'shared'

/**
 * What the coin's account held at one moment, as whole units in text: the coins and the SOL that make the price (virtual: the
 * part of the SOL that is not really there) and the creator fees that wait. A trade changes at least one of them.
 */
export interface ReserveMark { at: Place; coin: string; quote: string; virtual: string; waiting: string }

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

/** treasury: the wallet that the launch names as the coin's creator, so it earns the creator fees. pool: the curve. */
export interface LaunchPrepared {
  signable: Signable; mint: string; treasury: string; pool: string; quoteTarget: bigint
  /** The first buy to the unit, when it lands in this very transaction: how many coins, and all fees with what pump.fun takes on top in the first slot. Null without one. */
  firstBuy: QuoteView | null
}

export interface GameRef {
  gameId: string
  mint: string
  /** The curve on pump.fun. */
  pool: string
  /** The pool on PumpSwap, once it is known. */
  ammPool: string | null
  /** The game's wallet, as games.treasury has it. Its key follows from the seed and the mint, see keys.ts. */
  treasury: string
  /** How its creator fees reach the treasury. Only npm run move-treasuries makes it shared. */
  road: Road
  /** registered: launched elsewhere, so its creator fees are not ours to collect. */
  origin: 'launched' | 'registered'
}

/** build: all of it pays the AI, before the first version. split: half and half. */
export type ClaimSide = 'build' | 'split'
/** Written down before anything is sent. A repeat uses it as it is, also when the first version came in between. */
export interface ClaimTerms {
  id: string
  side: ClaimSide
  /** What this claim divides: what waited, and what came in before without being divided. */
  income: bigint
  /** The part of it for the expenses address, never more than can leave without touching the rent of the wallet. The rest of the income stays in the treasury. */
  ops: bigint
}
/** collected: creator fees that this very transaction brought. It can be less than the income, or nothing, when a stranger collected first. */
export interface ClaimResult { signature: string; terms: ClaimTerms; collected: bigint; ops: bigint }
/** Creator fees that reached a treasury. Anybody can collect them for it, so not every one comes from a claim. */
export interface Collected { signature: string; quote: bigint; at: number }

/** A coin that was launched somewhere else. */
export interface OutsideCoin {
  mint: string
  pool: string
  /** The wallet that earns the creator fees on pump.fun now. */
  creator: string
  name: string
  symbol: string
  uri: string
  state: PoolState
  tokenProgram: 'classic' | 'token2022'
}

export interface ClaimAsk {
  /** Asked only when a new claim is written down, in the same database transaction. */
  side: () => ClaimSide
  /** Creator fees that came in and were not divided yet, from the books. */
  unsorted: () => bigint
  /** Skips the "worth claiming" minimum. */
  force?: boolean
}

export interface ChainAdapter {
  readonly mode: 'demo' | 'devnet' | 'mainnet'

  solUsd(): Promise<number>
  /** What time it is on the chain, in milliseconds. */
  time(): Promise<number>
  /** Where the treasury of a coin is that launches now. A coin that exists has it in its GameRef. */
  treasuryAddress(mint: string): string
  /** On-chain address that receives the expenses share. */
  opsAddress(): string

  /** What a new coin begins with, and what trading it costs. steps: see PublicConfig.fees. */
  launchTerms(): Promise<LaunchTerms & { steps: FeeStep[] }>
  /** Any coin on pump.fun, by its address. refused: a sentence that says why this site cannot use it. */
  lookAt(mint: string): Promise<OutsideCoin | { refused: string }>

  prepareLaunch(input: LaunchInput): Promise<LaunchPrepared>
  /**
   * The same launch to sign once more, as long as its transaction can still land, otherwise null for good. fresh: there is
   * enough time left to sign it. Look for the pool only after null, then nothing can appear later.
   */
  openLaunch(intentId: string): Promise<{ signable: Signable; fresh: boolean } | null>
  /** The wallet that pays network fees, and what is in it. Null when there is none. */
  keeper(): Promise<{ address: string; lamports: bigint } | null>
  /**
   * Lets the network play what this site sends to pump.fun, without a signature, and says what it answered. ref: a coin that
   * has moved, for everything but 'curve'. Null when there is nothing to try. Throws when the network does not answer.
   */
  rehearse(what: Rehearsal, ref?: GameRef): Promise<Rehearsed | null>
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

  /**
   * Collects the creator fees into the treasury and sends the expenses share on, in one transaction. Null when there is too
   * little. While payouts are held it sends on no more than it brings, so the treasury never has less than before.
   */
  claimFees(ref: GameRef, ask: ClaimAsk): Promise<ClaimResult | null>
  /** Lamports a treasury can spend: what it holds, without the rent it has to keep. */
  spendable(ref: GameRef): Promise<bigint>

  // What a treasury does. The id is written down before anything is sent and belongs to one move for good. Asking
  // again with the same id answers with the first transaction, so a repeat after a crash never moves money twice.

  /** Buys the game's own coin with SOL. Refuses when it would move the price by more than the fee of a trade, see hardStopFor, and while the coin is moving. */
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
   * What touched the coin's pool since then, oldest first, without what failed. ref.ammPool is needed once it has moved.
   * whole is false when there was more than fits, and then the oldest ones are missing.
   */
  newTrades(ref: GameRef, from: TradesFrom): Promise<{ marks: TradeMark[]; whole: boolean }>
  /** The trades in each of these, none for something else like a claim. Null when the chain cannot say yet. */
  readTrades(ref: GameRef, marks: TradeMark[]): Promise<(ChainTrade[] | null)[]>
}
