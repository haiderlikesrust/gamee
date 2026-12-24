import BN from 'bn.js'
import bs58 from 'bs58'
import {
  ComputeBudgetProgram, Connection, Keypair, PublicKey, SystemProgram, SYSVAR_CLOCK_PUBKEY, TransactionInstruction, TransactionMessage,
  VersionedTransaction, type VersionedTransactionResponse,
} from '@solana/web3.js'
import {
  AccountLayout, NATIVE_MINT, TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, createBurnCheckedInstruction, createCloseAccountInstruction,
  createTransferCheckedInstruction, createTransferInstruction, getAssociatedTokenAddressSync,
} from '@solana/spl-token'
import {
  ActivationType, BaseFeeMode, CollectFeeMode, DAMM_V2_MIGRATION_FEE_ADDRESS, DammV2DynamicFeeMode, DynamicBondingCurveClient, DynamicBondingCurveIdl,
  MigratedCollectFeeMode, MigrationFeeOption, MigrationOption, SwapMode, TokenAuthorityOption, TokenDecimal, TokenType,
  buildCurveWithMarketCap, deriveDammV2PoolAddress, deriveDbcPoolAddress, deriveDbcPoolAuthority, getQuoteFromInputAmount,
  type ConfigParameters, type PoolConfig, type VirtualPool,
} from '@meteora-ag/dynamic-bonding-curve-sdk'
import type { CpAmm, PoolState as DammState } from '@meteora-ag/cp-amm-sdk'
import { COIN_DECIMALS, COIN_SUPPLY, type QuoteView } from '../../types'
import { get, kvGet, kvSet, run, tx as dbTx } from '../db'
import { env } from '../env'
import { foreignChain, isForeign, swapEstimate } from './foreign'
import { MEMO, offerMemo, type Mention, type TreasuryTx } from './history'
import { launchCost, mayLeaveTreasury, packNetwork, type FullAdapter } from './index'
import { ChainError, closeIntent, createIntent, extendIntent, getIntent, type Intent } from './intents'
import { isAddress, keeperSecretKey, newCoin, opsAddress, treasuryAddress, treasurySecretKey } from './keys'
import { solUsd } from './price'
import { tradeReader } from './trades'
import type { ClaimResult, GameRef, LaunchInput, LaunchPrepared, PoolState } from './types'

// The real chain: Meteora's Dynamic Bonding Curve, then DAMM v2 after bonding.

// ---- Curve -----------------------------------------------------------------

export interface CurveSettings { feeBps: number; startCapUsd: number; bondCapUsd: number }

export const curveSettings = (): CurveSettings => ({ feeBps: env().TRADE_FEE_BPS, startCapUsd: env().START_CAP_USD, bondCapUsd: env().BOND_CAP_USD })

/** The launch curve in SOL terms. Demo mode uses exactly the same one. */
export function curveConfig(solPrice: number, s: CurveSettings): ConfigParameters {
  return buildCurveWithMarketCap({
    token: {
      tokenType: TokenType.SPLToken, tokenBaseDecimal: TokenDecimal.SIX, tokenQuoteDecimal: TokenDecimal.NINE,
      tokenAuthorityOption: TokenAuthorityOption.Immutable, totalTokenSupply: COIN_SUPPLY, leftover: 0,
    },
    fee: {
      baseFeeParams: {
        baseFeeMode: BaseFeeMode.FeeSchedulerLinear,
        feeSchedulerParam: { startingFeeBps: s.feeBps, endingFeeBps: s.feeBps, numberOfPeriod: 0, totalDuration: 0 },
      },
      dynamicFeeEnabled: false, collectFeeMode: CollectFeeMode.QuoteToken, creatorTradingFeePercentage: 50, poolCreationFee: 0, enableFirstSwapWithMinFee: false,
    },
    migration: {
      migrationOption: MigrationOption.MET_DAMM_V2, migrationFeeOption: MigrationFeeOption.Customizable, migrationFee: { feePercentage: 0, creatorFeePercentage: 0 },
      migratedPoolFee: { collectFeeMode: MigratedCollectFeeMode.QuoteToken, dynamicFee: DammV2DynamicFeeMode.Disabled, poolFeeBps: s.feeBps },
    },
    liquidityDistribution: {
      partnerLiquidityPercentage: 0, partnerPermanentLockedLiquidityPercentage: 50, creatorLiquidityPercentage: 0, creatorPermanentLockedLiquidityPercentage: 50,
    },
    lockedVesting: { totalLockedVestingAmount: 0, numberOfVestingPeriod: 0, cliffUnlockAmount: 0, totalVestingDuration: 0, cliffDurationFromMigrationTime: 0 },
    activationType: ActivationType.Timestamp,
    initialMarketCap: s.startCapUsd / solPrice,
    migrationMarketCap: s.bondCapUsd / solPrice,
  })
}

const Q64 = 2 ** 64
/** SOL per whole coin from a Q64 square root price. For display and guards, never for amounts. */
export const priceFromSqrt = (sqrtPrice: BN) => (Number(sqrtPrice.toString()) / Q64) ** 2 * 10 ** (COIN_DECIMALS - 9)

/** How far a trade's average price, before the fee, is from the price it started at. 0 to 1. */
export function impactOf(side: 'buy' | 'sell', spot: number, quoteLamports: bigint, coinUnits: bigint): number {
  if (coinUnits <= 0n || spot <= 0) return 0
  const paid = Number(quoteLamports) / 1e9 / (Number(coinUnits) / 10 ** COIN_DECIMALS)
  return Math.max(0, side === 'buy' ? 1 - spot / paid : 1 - paid / spot)
}

// ---- Limits and constants ----------------------------------------------------

export const MAX_BUYBACK_IMPACT = 0.05
export const MIN_CLAIM_USD = 0.5
export const TX_LIMIT = 1232
const MEMO_PROGRAM = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr')
const MAINNET_GENESIS = '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d'
const FIRST_BUY_SLIPPAGE_BPS = 100
/** Smallest balance a wallet with no data may hold. */
const MIN_WALLET_LAMPORTS = 890_880n
const SWAP_COST = 4_500_000n
/** Shown on top of a swap to USDC: its network fee and the rent of a first USDC account. */
const USDC_SWAP_COST = 4_000_000n
const U64_MAX = (1n << 64n) - 1n
// Measured against the real programs, with room to spare. Paying for unused units costs priority fees.
const UNITS = { config: 60_000, launch: 280_000, swap: 130_000, buyback: 140_000, purchase: 90_000, claim: 160_000, migrate: 400_000, reward: 60_000, burn: 30_000, build: 20_000 }

export const memoFor = (intentId: string) => `${MEMO}${intentId}`
/** A purchase says more after the id, see history.ts. */
const carries = (memos: string[], intentId: string) => memos.some((m) => m.split(' ')[0] === memoFor(intentId))
export const bn = (v: bigint) => new BN(v.toString())
export const big = (v: { toString(): string }) => BigInt(v.toString())
const sol = (lamports: bigint) => (Number(lamports) / 1e9).toLocaleString('en-US', { maximumFractionDigits: 4 })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
/** Blocks, about ten seconds. Whoever has less left to sign gets a new transaction once this one is over. */
const TIME_TO_SIGN = 25
const kvDel = (key: string) => run('DELETE FROM kv WHERE key = ?', key)

export function assertTrade(amountIn: bigint, slippageBps: number) {
  if (amountIn <= 0n || amountIn > U64_MAX) throw new ChainError('bad_amount', 'Enter an amount above zero.')
  if (!Number.isInteger(slippageBps) || slippageBps < 0 || slippageBps > 5000) throw new ChainError('bad_slippage', 'Slippage must be between 0% and 50%.')
}

// ---- Reading a confirmed transaction -----------------------------------------

export interface TxFacts {
  failed: unknown
  signers: string[]
  accounts: string[]
  memos: string[]
  /** Change in every token balance the transaction touched. */
  coins: { owner: string; mint: string; delta: bigint }[]
  lamports: Record<string, bigint>
}

export function factsOf(t: VersionedTransactionResponse): TxFacts {
  const message = t.transaction.message
  const keys = message.getAccountKeys({ accountKeysFromLookups: t.meta?.loadedAddresses }).keySegments().flat().map((k) => k.toBase58())
  const lamports: Record<string, bigint> = {}
  keys.forEach((k, i) => { lamports[k] = BigInt(t.meta?.postBalances[i] ?? 0) - BigInt(t.meta?.preBalances[i] ?? 0) })
  const coins = new Map<string, { owner: string; mint: string; delta: bigint }>()
  const count = (list: NonNullable<VersionedTransactionResponse['meta']>['preTokenBalances'], sign: bigint) => {
    for (const b of list ?? []) {
      const key = `${b.accountIndex}:${b.mint}:${b.owner ?? ''}`
      const row = coins.get(key) ?? { owner: b.owner ?? '', mint: b.mint, delta: 0n }
      row.delta += sign * BigInt(b.uiTokenAmount.amount)
      coins.set(key, row)
    }
  }
  count(t.meta?.preTokenBalances, -1n)
  count(t.meta?.postTokenBalances, 1n)
  return {
    // No metadata means nothing can be proven, so treat it as failed.
    failed: t.meta ? t.meta.err : 'no metadata',
    signers: keys.slice(0, message.header.numRequiredSignatures),
    accounts: keys,
    memos: message.compiledInstructions.filter((i) => keys[i.programIdIndex] === MEMO_PROGRAM.toBase58()).map((i) => Buffer.from(i.data).toString('utf8')),
    coins: [...coins.values()],
    lamports,
  }
}

export const coinDelta = (f: TxFacts, owner: string, mint: string) =>
  f.coins.reduce((sum, c) => (c.owner === owner && c.mint === mint ? sum + c.delta : sum), 0n)

/** Throws unless the confirmed transaction did exactly what the intent said. */
export function checkIntent(intent: Pick<Intent, 'id' | 'kind' | 'wallet' | 'data'>, f: TxFacts) {
  const wrong = (why: string) => new ChainError('mismatch', `That transaction does not match this request: ${why}.`)
  const d = intent.data as Record<string, string>
  if (f.failed) throw new ChainError('failed', explain(f.failed))
  if (!f.signers.includes(intent.wallet)) throw wrong('it was signed by a different wallet')

  if (intent.kind === 'launch') {
    // The mint is a fresh key that signs once, so it ties the transaction to this launch.
    if (!f.signers.includes(d.mint!) || !f.signers.includes(d.treasury!)) throw wrong('it launches a different coin')
    if (!f.accounts.includes(d.pool!) || !f.accounts.includes(d.config!)) throw wrong('it uses a different pool')
    if (BigInt(d.firstBuy!) > 0n && coinDelta(f, intent.wallet, d.mint!) < BigInt(d.minOut!)) throw wrong('the first buy is missing')
    return
  }

  if (!carries(f.memos, intent.id)) throw wrong('it belongs to another request')
  const mine = coinDelta(f, intent.wallet, d.mint!)
  if (intent.kind === 'swap') {
    if (!f.accounts.includes(d.pool!)) throw wrong('it traded somewhere else')
    if (d.side === 'buy' ? mine < BigInt(d.minOut!) : mine !== -BigInt(d.amountIn!)) throw wrong('the amounts are different')
    return
  }
  if (intent.kind === 'purchase') {
    const coin = BigInt(d.coin!)
    if (coin <= 0n || coinDelta(f, d.treasury!, d.mint!) !== coin) throw wrong('the game treasury did not receive the right amount')
    if (mine !== -coin) throw wrong('the coins came from a different wallet')
    return
  }
  throw wrong('unknown request type')
}

// ---- Errors --------------------------------------------------------------------

const programErrors = new Map<number, string>(
  ((DynamicBondingCurveIdl as { errors?: { code: number; name: string }[] }).errors ?? []).map((e) => [e.code, e.name]))

function explain(err: unknown): string {
  const text = typeof err === 'string' ? err : JSON.stringify(err, (_, v) => (typeof v === 'bigint' ? v.toString() : v)) ?? ''
  const hex = /custom program error: 0x([0-9a-f]+)/i.exec(text)?.[1]
  const code = hex ? parseInt(hex, 16) : Number(/"Custom":\s*(\d+)/.exec(text)?.[1] ?? NaN)
  const name = programErrors.get(code)
  if (/slippage/i.test(name ?? '') || /slippage/i.test(text)) return 'The price moved past your slippage limit, so nothing was traded. Try again.'
  if (/InsufficientFundsForRent/i.test(text)) return 'A wallet in this transaction would be left with too little SOL. Add a little SOL and try again.'
  if (code === 1 || /insufficient (lamports|funds)/i.test(text)) return 'There is not enough balance in the wallet for this.'
  if (/BlockhashNotFound|block height exceeded/i.test(text)) return 'This request expired before it was signed. Start again.'
  return `The transaction failed on-chain${name ? ` (${name})` : Number.isNaN(code) ? '' : ` (code ${code})`}. Nothing was moved.`
}

// ---- Adapter ---------------------------------------------------------------------

interface StoredConfig extends CurveSettings { address: string; keeper: string; solUsd: number; quoteTarget: string; createdAt: number }
interface Tracked { signature: string; lastValidBlockHeight: number; data: Record<string, string>; landed?: true }
interface Built { tx: VersionedTransaction; lastValidBlockHeight: number }

const CONFIGS = () => `dbc-configs:${env().CHAIN_MODE}`

/** The newest stored config made for these settings at nearly today's SOL price. */
export function reusableConfig(list: StoredConfig[], want: CurveSettings & { keeper: string; solUsd: number }): StoredConfig | undefined {
  return list.filter((c) =>
    c.keeper === want.keeper && c.feeBps === want.feeBps && c.startCapUsd === want.startCapUsd && c.bondCapUsd === want.bondCapUsd &&
    Math.abs(want.solUsd / c.solUsd - 1) <= 0.03,
  ).sort((a, b) => b.createdAt - a.createdAt)[0]
}

export function meteoraAdapter() {
  const mode = env().CHAIN_MODE
  if (mode === 'demo') throw new Error('The Meteora adapter needs CHAIN_MODE=devnet or mainnet.')
  const connection = new Connection(env().RPC_URL ?? 'https://api.devnet.solana.com', 'confirmed')
  const client = new DynamicBondingCurveClient(connection, 'confirmed')
  const keeper = Keypair.fromSecretKey(keeperSecretKey())
  const ops = new PublicKey(opsAddress())
  if (ops.equals(keeper.publicKey)) throw new Error('OPS_WALLET must not be the keeper wallet: expenses income and gas money would mix.')
  const treasuryOf = (ref: Pick<GameRef, 'mint' | 'treasury'>) => Keypair.fromSecretKey(treasurySecretKey(ref.mint, ref.treasury))
  const ata = (owner: PublicKey, mint: PublicKey) => getAssociatedTokenAddressSync(mint, owner, true)

  // -- transactions --

  let network: Promise<void> | undefined
  /** Stops a wrong RPC_URL from turning a devnet test into real money, or the reverse. */
  const rightNetwork = () => (network ??= connection.getGenesisHash().then((hash) => {
    if ((hash === MAINNET_GENESIS) !== (mode === 'mainnet')) throw new Error(`RPC_URL points at ${hash === MAINNET_GENESIS ? 'mainnet' : 'a test network'}, but CHAIN_MODE is ${mode}.`)
  }).catch((e: unknown) => { network = undefined; throw e }))

  async function priorityFee(instructions: TransactionInstruction[]): Promise<number> {
    if (mode !== 'mainnet') return 10_000
    const writable = [...new Set(instructions.flatMap((i) => i.keys.filter((k) => k.isWritable).map((k) => k.pubkey.toBase58())))].slice(0, 100)
    try {
      const recent = (await connection.getRecentPrioritizationFees({ lockedWritableAccounts: writable.map((k) => new PublicKey(k)) }))
        .map((f) => f.prioritizationFee).sort((a, b) => a - b)
      return Math.min(Math.max(recent[Math.floor(recent.length * 0.75)] ?? 0, 50_000), 2_000_000)
    } catch {
      return 200_000
    }
  }

  async function build(payer: PublicKey, instructions: TransactionInstruction[], units: number, signers: Keypair[]): Promise<Built> {
    await rightNetwork()
    const [{ blockhash, lastValidBlockHeight }, microLamports] = await Promise.all([connection.getLatestBlockhash('confirmed'), priorityFee(instructions)])
    const message = new TransactionMessage({
      payerKey: payer, recentBlockhash: blockhash,
      instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports }), ...instructions],
    }).compileToV0Message()
    const tx = new VersionedTransaction(message)
    if (signers.length) tx.sign(signers)
    let size = Infinity
    try { size = tx.serialize().length } catch { /* web3.js throws while encoding anything over the limit */ }
    if (size > TX_LIMIT) throw new ChainError('too_large', 'This does not fit in one Solana transaction. Use a shorter coin name or a shorter SITE_URL.')
    return { tx, lastValidBlockHeight }
  }

  const base64 = (t: VersionedTransaction) => Buffer.from(t.serialize()).toString('base64')
  const statusOf = async (signature: string) => (await connection.getSignatureStatuses([signature], { searchTransactionHistory: true })).value[0]
  const settled = (s: Awaited<ReturnType<typeof statusOf>>) => s?.confirmationStatus === 'confirmed' || s?.confirmationStatus === 'finalized'

  /** Throws only when the RPC clearly refused it. A lost connection says nothing about whether it went out. */
  async function broadcast(raw: Uint8Array) {
    try {
      await connection.sendRawTransaction(raw, { preflightCommitment: 'confirmed', maxRetries: 5 })
    } catch (e) {
      const { logs } = e as { logs?: string[] }
      const text = `${(e as Error).message}\n${(logs ?? []).join('\n')}`
      // web3.js writes "Simulation failed" over every RPC error, so look for the RPC's own words.
      if (/transaction simulation failed|signature verification fail|too large/i.test(text) && !/already been processed/i.test(text)) throw new ChainError('rejected', explain(text))
    }
  }

  async function send({ tx, lastValidBlockHeight }: Built): Promise<string> {
    const raw = tx.serialize()
    const signature = bs58.encode(tx.signatures[0]!)
    await broadcast(raw)
    for (let i = 1; ; i++) {
      await sleep(Math.min(400 * i, 1500))
      const s = await statusOf(signature)
      if (settled(s)) {
        if (s!.err) throw new ChainError('failed', explain(s!.err))
        return signature
      }
      if (i % 3 === 0) {
        if ((await connection.getBlockHeight('confirmed')) > lastValidBlockHeight) {
          throw new ChainError('pending', 'The network did not confirm this in time. It will be checked again on the next run.')
        }
        await connection.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 0 }).catch(() => {})
      }
    }
  }

  /**
   * What became of a keeper transaction that was recorded before it was sent.
   * Null means there is none, or it can never land, so a new one is safe.
   */
  async function recall(key: string): Promise<Tracked | null> {
    const t = kvGet<Tracked>(key)
    if (!t) return null
    if (t.landed) return t
    // Height first: if it is past the deadline and the lookup after it finds nothing, nothing can appear later.
    const height = await connection.getBlockHeight('finalized')
    const s = await statusOf(t.signature)
    if (settled(s) && !s!.err) return t
    if ((settled(s) && s!.err) || (!s && height > t.lastValidBlockHeight)) {
      kvDel(key)
      return null
    }
    throw new ChainError('pending', 'An earlier transaction for this is still confirming. Try again in a minute.')
  }

  /** Records the signature first, so a crash at any point can be picked up by recall(). */
  async function sendTracked(key: string, built: Built, data: Record<string, string> = {}): Promise<string> {
    const signature = bs58.encode(built.tx.signatures[0]!)
    dbTx(() => {
      if (kvGet(key)) throw new ChainError('pending', 'The same action is already running.')
      kvSet(key, { signature, lastValidBlockHeight: built.lastValidBlockHeight, data } satisfies Tracked)
    })
    try {
      await send(built)
      // RPC nodes forget old transactions, so do not depend on looking this up again.
      kvSet(key, { signature, lastValidBlockHeight: built.lastValidBlockHeight, data, landed: true } satisfies Tracked)
      return signature
    } catch (e) {
      if (e instanceof ChainError && (e.code === 'rejected' || e.code === 'failed')) kvDel(key)
      throw e
    }
  }

  /**
   * An earlier transaction for the same treasury move, if it landed. The record stays after
   * it did: it is what makes a second call return instead of pay.
   */
  async function done(kind: string, id: string, terms: Record<string, string>) {
    const prior = await recall(`${kind}:${id}`)
    if (!prior) return null
    if (Object.keys(terms).some((k) => prior.data[k] !== terms[k])) throw new ChainError('mismatch', 'This was already done with different terms.')
    return prior
  }

  /** Asked after done(): what was sent while treasuries could pay still has to be booked. */
  const mayPay = () => {
    if (!env().PAYOUTS_ENABLED) throw new ChainError('payouts_off', 'Treasuries are locked. Set PAYOUTS_ENABLED=true to let them pay.')
    mayLeaveTreasury()
  }

  /** Rent for the wallet itself and for the two token accounts it opens now and then. */
  const treasuryKeeps = async () => MIN_WALLET_LAMPORTS + BigInt(await rentForTokenAccount()) * 2n
  async function mustAfford(ref: GameRef, lamports: bigint) {
    const [has, keep] = await Promise.all([quoteBalance(ref.treasury), treasuryKeeps()])
    if (has < lamports + keep) throw new ChainError('low_balance', `The game treasury holds ${sol(has)} SOL. It must keep ${sol(keep)} SOL, so it cannot spend ${sol(lamports)}.`)
  }

  async function read(signature: string): Promise<TxFacts> {
    for (let i = 0; i < 12; i++) {
      const t = await connection.getTransaction(signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 })
      if (t) return factsOf(t)
      await sleep(700)
    }
    throw new ChainError('pending', 'The transaction landed but its details are not available yet. Try again in a minute.')
  }

  // -- config --

  async function withLock<T>(name: string, fn: () => Promise<T>): Promise<T> {
    const key = `lock:${name}`
    const owner = crypto.randomUUID()
    const deadline = Date.now() + 90_000
    const take = () => dbTx(() => {
      const held = kvGet<{ owner: string; until: number }>(key)
      if (held && held.until > Date.now()) return false
      kvSet(key, { owner, until: Date.now() + 90_000 })
      return true
    })
    while (!take()) {
      if (Date.now() > deadline) throw new ChainError('busy', 'Another launch is being prepared. Try again in a minute.')
      await sleep(500)
    }
    try {
      return await fn()
    } finally {
      dbTx(() => { if (kvGet<{ owner: string }>(key)?.owner === owner) kvDel(key) })
    }
  }

  /** Curve configs hold fixed SOL amounts, so a new one is needed when SOL moves more than 3%. */
  async function ensureConfig(price: number): Promise<StoredConfig> {
    await rightNetwork()
    const want = { ...curveSettings(), keeper: keeper.publicKey.toBase58(), solUsd: price }
    const find = () => reusableConfig(kvGet<StoredConfig[]>(CONFIGS()) ?? [], want)
    const remember = (c: StoredConfig) => dbTx(() => {
      kvSet(CONFIGS(), [...(kvGet<StoredConfig[]>(CONFIGS()) ?? []).filter((x) => x.address !== c.address), c].slice(-100))
      kvSet(`fee-bps:${c.address}`, c.feeBps)
    })
    const ready = find()
    if (ready) return ready
    return withLock('config', async () => {
      const pending = await recall('config-tx')
      if (pending) {
        remember(JSON.parse(pending.data.config!) as StoredConfig)
        kvDel('config-tx')
      }
      const made = find()
      if (made) return made
      const params = curveConfig(price, want)
      const config = Keypair.generate()
      const t = await client.partner.createConfig2({
        ...params, config: config.publicKey, feeClaimer: keeper.publicKey, leftoverReceiver: keeper.publicKey, quoteMint: NATIVE_MINT, payer: keeper.publicKey,
        transferFeeParameters: null,
      })
      const stored: StoredConfig = { ...want, address: config.publicKey.toBase58(), quoteTarget: params.migrationQuoteThreshold.toString(), createdAt: Date.now() }
      const built = await build(keeper.publicKey, t.instructions, UNITS.config, [keeper, config])
      try {
        await sendTracked('config-tx', built, { config: JSON.stringify(stored) })
      } catch (e) {
        if (!(e instanceof ChainError) || (e.code !== 'rejected' && e.code !== 'failed')) throw e
        // It is our wallet that paid for this one, so its error would only send the creator looking in theirs.
        console.error(`[chain] the curve for new launches could not be made. Has the keeper wallet ${keeper.publicKey.toBase58()} enough SOL? ${e.message}`)
        throw new ChainError('not_ready', 'Launches are not possible for a moment, this is on our side. Nothing was charged, and your wallet is fine. Try again in a few minutes.')
      }
      remember(stored)
      kvDel('config-tx')
      return stored
    })
  }

  // -- pools --

  const configs = new Map<string, PoolConfig>()
  async function configOf(address: string): Promise<PoolConfig> {
    const known = configs.get(address)
    if (known) return known
    const c = await client.state.getPoolConfig(address)
    if (!c) throw new ChainError('no_config', 'This coin\'s curve settings were not found on-chain.')
    configs.set(address, c)
    return c
  }

  interface Live { curve: VirtualPool['poolState']; config: PoolConfig; virtualPool: VirtualPool; damm: { address: PublicKey; state: DammState; sdk: CpAmm } | null }

  let sdk: Promise<{ amm: CpAmm; unclaimed: typeof import('@meteora-ag/cp-amm-sdk')['getUnClaimLpFee']; authority: PublicKey }> | undefined
  const damm = () => (sdk ??= import('@meteora-ag/cp-amm-sdk').then((m) => ({ amm: new m.CpAmm(connection), unclaimed: m.getUnClaimLpFee, authority: m.derivePoolAuthority() })))

  async function live(ref: GameRef): Promise<Live | null> {
    const virtualPool = await client.state.getPool(ref.pool)
    if (!virtualPool) return null
    const curve = virtualPool.poolState
    if (curve.baseMint.toBase58() !== ref.mint) throw new ChainError('mismatch', 'This pool belongs to a different coin.')
    const config = await configOf(curve.config.toBase58())
    if (!curve.isMigrated) return { curve, config, virtualPool, damm: null }
    const address = deriveDammV2PoolAddress(DAMM_V2_MIGRATION_FEE_ADDRESS[config.migrationFeeOption]!, curve.baseMint, NATIVE_MINT)
    const { amm } = await damm()
    return { curve, config, virtualPool, damm: { address, state: await amm.fetchPoolState(address), sdk: amm } }
  }

  async function mustBeLive(ref: GameRef): Promise<Live> {
    const l = await live(ref)
    if (!l) throw new ChainError('no_pool', 'This coin is not on-chain yet. If you just launched it, wait a few seconds.')
    return l
  }

  type Position = { position: string; nftAccount: string }
  /** Migration mints one position each for the keeper and the treasury. Their addresses never change while the wallets stay the same. */
  async function positions(pool: PublicKey, treasury: PublicKey): Promise<{ ops: Position; treasury: Position }> {
    // With the treasury in it, because a game that moves to a new seed takes its position to another wallet.
    const key = `damm-positions:${pool.toBase58()}:${treasury.toBase58()}`
    const known = kvGet<{ ops: Position; treasury: Position }>(key)
    if (known) return known
    const { amm } = await damm()
    const of = async (owner: PublicKey): Promise<Position> => {
      const p = (await amm.getUserPositionByPool(pool, owner))[0]
      if (!p) throw new ChainError('no_position', 'The locked liquidity position of this coin was not found yet. Try again in a minute.')
      return { position: p.position.toBase58(), nftAccount: p.positionNftAccount.toBase58() }
    }
    const found = { ops: await of(keeper.publicKey), treasury: await of(treasury) }
    kvSet(key, found)
    return found
  }

  async function dammFees(ref: GameRef, d: NonNullable<Live['damm']>) {
    const p = await positions(d.address, new PublicKey(ref.treasury))
    const { unclaimed } = await damm()
    const [a, b] = await d.sdk.getMultiplePositions([new PublicKey(p.ops.position), new PublicKey(p.treasury.position)])
    return { positions: p, ops: big(unclaimed(d.state, a!).feeTokenB), treasury: big(unclaimed(d.state, b!).feeTokenB) }
  }

  // -- quotes and swaps --

  async function quoteLive(l: Live, side: 'buy' | 'sell', amountIn: bigint, slippageBps: number): Promise<QuoteView> {
    // Nothing here may ask for the price of SOL in dollars: winners get their coins also when nobody knows it.
    assertTrade(amountIn, slippageBps)
    const now = new BN(Math.floor(Date.now() / 1000))
    const input = bn(amountIn)
    let r: { paid: bigint; net: bigint; out: bigint; min: bigint; fee: bigint; next: BN; spot: BN }
    if (l.damm) {
      const s = l.damm.state
      const q = l.damm.sdk.getQuote2({
        inputTokenMint: side === 'buy' ? NATIVE_MINT : l.curve.baseMint, slippage: slippageBps / 100, poolState: s,
        currentPoint: s.activationType === ActivationType.Timestamp ? now : new BN(await connection.getSlot()),
        tokenADecimal: COIN_DECIMALS, tokenBDecimal: 9, hasReferral: false, swapMode: SwapMode.ExactIn as number, amountIn: input,
      })
      const out = big(q.outputAmount)
      r = { paid: amountIn, net: big(q.excludedFeeInputAmount), out, min: (out * BigInt(10_000 - slippageBps)) / 10_000n, fee: big(q.claimingFee.add(q.protocolFee).add(q.compoundingFee).add(q.referralFee)), next: q.nextSqrtPrice, spot: s.sqrtPrice }
    } else {
      if (l.curve.quoteReserve.gte(l.config.migrationQuoteThreshold)) {
        throw new ChainError('graduating', 'This coin just bonded. Trading resumes in a few minutes, once its liquidity has moved to the main pool.')
      }
      // Partial fill lets the last buy finish the curve and hands back what it could not use.
      const q = client.pool.swapQuote2({
        virtualPool: l.virtualPool, config: l.config, swapBaseForQuote: side === 'sell', currentPoint: now, slippageBps, amountIn: input,
        swapMode: side === 'buy' ? SwapMode.PartialFill : SwapMode.ExactIn,
      })
      r = { paid: big(q.includedFeeInputAmount), net: big(q.excludedFeeInputAmount), out: big(q.outputAmount), min: big(q.minimumAmountOut), fee: big(q.tradingFee.add(q.protocolFee)), next: q.nextSqrtPrice, spot: l.curve.sqrtPrice }
    }
    if (r.out <= 0n) throw new ChainError('bad_amount', 'That amount is too small to trade.')
    return {
      side, amountIn: r.paid.toString(), amountOut: r.out.toString(), minOut: r.min.toString(), feeQuote: r.fee.toString(),
      priceImpact: side === 'buy' ? impactOf('buy', priceFromSqrt(r.spot), r.net, r.out) : impactOf('sell', priceFromSqrt(r.spot), r.out + r.fee, amountIn),
    }
  }

  async function swapInstructions(ref: GameRef, l: Live, owner: PublicKey, side: 'buy' | 'sell', amountIn: bigint, minOut: bigint): Promise<TransactionInstruction[]> {
    if (l.damm) {
      const s = l.damm.state
      const t = await l.damm.sdk.swap2({
        payer: owner, pool: l.damm.address, tokenAMint: s.tokenAMint, tokenBMint: s.tokenBMint, tokenAVault: s.tokenAVault, tokenBVault: s.tokenBVault,
        tokenAProgram: TOKEN_PROGRAM_ID, tokenBProgram: TOKEN_PROGRAM_ID, referralTokenAccount: null,
        inputTokenMint: side === 'buy' ? s.tokenBMint : s.tokenAMint, outputTokenMint: side === 'buy' ? s.tokenAMint : s.tokenBMint,
        swapMode: SwapMode.ExactIn as number, amountIn: bn(amountIn), minimumAmountOut: bn(minOut),
      })
      return t.instructions
    }
    const t = await client.pool.swap2({
      owner, pool: new PublicKey(ref.pool), swapBaseForQuote: side === 'sell', referralTokenAccount: null, amountIn: bn(amountIn), minimumAmountOut: bn(minOut),
      swapMode: side === 'buy' ? SwapMode.PartialFill : SwapMode.ExactIn,
    })
    return t.instructions
  }

  const memo = (text: string) => new TransactionInstruction({ programId: MEMO_PROGRAM, keys: [], data: Buffer.from(text, 'utf8') })

  async function coinBalance(owner: string, mint: string): Promise<bigint> {
    const { value } = await connection.getTokenAccountsByOwner(new PublicKey(owner), { mint: new PublicKey(mint) })
    return value.reduce((sum, a) => sum + AccountLayout.decode(a.account.data).amount, 0n)
  }
  const quoteBalance = async (owner: string) => BigInt(await connection.getBalance(new PublicKey(owner)))

  // -- claims --

  let tokenRent: Promise<number> | undefined
  const rentForTokenAccount = () => (tokenRent ??= connection.getMinimumBalanceForRentExemption(AccountLayout.span).catch((e: unknown) => { tokenRent = undefined; throw e }))

  /** The exact lamports each side received, read from the confirmed transaction. */
  async function claimResult(ref: GameRef, signature: string): Promise<ClaimResult> {
    const f = await read(signature)
    return { signature, ops: f.lamports[ops.toBase58()] ?? 0n, treasury: f.lamports[ref.treasury] ?? 0n }
  }

  const adapter: FullAdapter & { ensureConfig: typeof ensureConfig; rightNetwork: typeof rightNetwork } = {
    mode,
    ensureConfig,
    rightNetwork,
    solUsd,
    // The account in which every bank keeps its slot, two epochs and, at byte 32, the time in seconds.
    time: async () => {
      const clock = await connection.getAccountInfo(SYSVAR_CLOCK_PUBKEY)
      if (!clock) throw new Error('Solana did not say what time it is')
      return Number(Buffer.from(clock.data).readBigInt64LE(32)) * 1000
    },
    treasuryAddress,
    opsAddress,
    coinBalance,
    opensAccount: async (owner, mint) => (await connection.getAccountInfo(ata(new PublicKey(owner), new PublicKey(mint)))) === null,
    quoteBalance,
    ...foreignChain({ connection, ready: rightNetwork, net: packNetwork() }),
    ...tradeReader({
      connection, ready: rightNetwork, priceOf: (sqrt) => priceFromSqrt(sqrt as BN),
      curve: { program: client.program.programId.toBase58(), decode: (data) => client.program.coder.events.decode(data) },
      damm: async () => { const { _program: p } = (await damm()).amm; return { program: p.programId.toBase58(), decode: (data) => p.coder.events.decode(data) } },
    }),
    estimateSwap: async (need) => swapEstimate(need, await solUsd(), USDC_SWAP_COST),

    async prepareLaunch(input: LaunchInput): Promise<LaunchPrepared> {
      if (!isAddress(input.creator)) throw new ChainError('bad_wallet', 'Connect a Solana wallet first.')
      if (Buffer.byteLength(input.name) > 32) throw new ChainError('bad_name', 'The coin name is too long for Solana. Keep it under 32 bytes.')
      if (Buffer.byteLength(input.symbol) > 10) throw new ChainError('bad_symbol', 'The ticker is too long for Solana. Keep it to 10 characters.')
      if (input.firstBuy < 0n || input.firstBuy > U64_MAX) throw new ChainError('bad_amount', 'Enter a first buy of zero or more.')
      const creator = new PublicKey(input.creator)
      const [config, balance] = await Promise.all([solUsd().then(ensureConfig), quoteBalance(input.creator)])
      const needed = input.firstBuy + launchCost()
      if (balance < needed) {
        throw new ChainError('low_balance', `Launching needs about ${sol(needed)} SOL (your first buy plus account rent). This wallet has ${sol(balance)} SOL.`)
      }

      const configKey = new PublicKey(config.address)
      const mint = Keypair.fromSecretKey((input.coin ?? newCoin()).secretKey)
      const address = mint.publicKey.toBase58()
      const treasury = treasuryOf({ mint: address, treasury: treasuryAddress(address) })
      const pool = deriveDbcPoolAddress(NATIVE_MINT, mint.publicKey, configKey)
      let minOut = 0n
      if (input.firstBuy > 0n) {
        const q = getQuoteFromInputAmount({ config: await configOf(config.address), swapBaseForQuote: false, amountIn: bn(input.firstBuy), swapMode: SwapMode.PartialFill, slippageBps: FIRST_BUY_SLIPPAGE_BPS })
        if (!q.amountLeft.isZero()) throw new ChainError('bad_amount', `The first buy can be at most ${sol(big(q.includedFeeInputAmount))} SOL: that already buys the whole curve.`)
        minOut = big(q.minimumAmountOut!)
      }
      const t = await client.creator.createPoolWithFirstBuy({
        createPoolParam: {
          baseMint: mint.publicKey, config: configKey, name: input.name, symbol: input.symbol, uri: metadataUriFor(input.metadataUri, address),
          payer: creator, poolCreator: treasury.publicKey,
        },
        firstBuyParam: input.firstBuy > 0n
          ? { buyer: creator, buyAmount: bn(input.firstBuy), minimumAmountOut: bn(minOut), referralTokenAccount: null }
          : undefined,
      })
      const built = await build(creator, t.instructions, UNITS.launch, [mint, treasury])
      const prepared = { mint: address, treasury: treasury.publicKey.toBase58(), pool: pool.toBase58(), config: config.address }
      const intent = createIntent({
        kind: 'launch', gameId: input.gameId, wallet: input.creator, ttlMs: 10 * 60_000,
        data: { ...prepared, firstBuy: input.firstBuy.toString(), minOut: minOut.toString(), tx: base64(built.tx), until: built.lastValidBlockHeight },
      })
      return { ...prepared, signable: { kind: 'transaction', base64: base64(built.tx), intent }, quoteTarget: BigInt(config.quoteTarget) }
    },

    async openLaunch(id) {
      const { tx, until } = (getIntent(id)?.data ?? {}) as { tx?: string; until?: number }
      if (!tx || !until) return null
      if ((await connection.getBlockHeight('finalized')) > until) return null
      return { signable: { kind: 'transaction', base64: tx, intent: id }, fresh: (await connection.getBlockHeight('confirmed')) < until - TIME_TO_SIGN }
    },
    keeper: async () => ({ address: keeper.publicKey.toBase58(), lamports: await quoteBalance(keeper.publicKey.toBase58()) }),
    readyToLaunch: async () => { await ensureConfig(await solUsd()) },

    async pool(ref: GameRef): Promise<PoolState | null> {
      const l = await live(ref)
      if (!l) return null
      const c = l.curve
      const target = big(l.config.migrationQuoteThreshold)
      const fees = l.damm ? await dammFees(ref, l.damm) : { ops: 0n, treasury: 0n }
      const curveFees = big(c.metrics.totalProtocolQuoteFee) + big(c.metrics.totalTradingQuoteFee)
      const dammTotal = l.damm ? big(l.damm.state.metrics.totalLpBFee) + big(l.damm.state.metrics.totalProtocolBFee) : 0n
      return {
        priceQuote: priceFromSqrt(l.damm ? l.damm.state.sqrtPrice : c.sqrtPrice),
        startPrice: priceFromSqrt(l.config.sqrtStartPrice), bondPrice: priceFromSqrt(l.config.migrationSqrtPrice),
        quoteRaised: l.damm ? target : big(c.quoteReserve),
        quoteTarget: target,
        graduated: l.damm !== null,
        dammPool: l.damm?.address.toBase58() ?? null,
        totalFeesQuote: curveFees + dammTotal,
        claimableOps: big(c.partnerQuoteFee) + fees.ops,
        claimableTreasury: big(c.creatorQuoteFee) + fees.treasury,
      }
    },

    async quote(ref, side, amountIn, slippageBps) {
      return quoteLive(await mustBeLive(ref), side, amountIn, slippageBps)
    },

    async prepareSwap(ref, owner, side, amountIn, slippageBps) {
      if (!isAddress(owner)) throw new ChainError('bad_wallet', 'Connect a Solana wallet first.')
      const l = await mustBeLive(ref)
      const quote = await quoteLive(l, side, amountIn, slippageBps)
      const spend = BigInt(quote.amountIn)
      if (side === 'buy') {
        const balance = await quoteBalance(owner)
        if (balance < spend + SWAP_COST) throw new ChainError('low_balance', `This wallet has ${sol(balance)} SOL. Buying needs ${sol(spend)} SOL plus about ${sol(SWAP_COST)} for account rent and network fees.`)
      } else if ((await coinBalance(owner, ref.mint)) < amountIn) {
        throw new ChainError('low_balance', 'This wallet does not hold that many coins.')
      }
      const wallet = new PublicKey(owner)
      const minOut = BigInt(quote.minOut)
      const intent = createIntent({
        kind: 'swap', gameId: ref.gameId, wallet: owner, ttlMs: 5 * 60_000,
        data: { side, mint: ref.mint, pool: l.damm?.address.toBase58() ?? ref.pool, amountIn: spend.toString(), minOut: quote.minOut },
      })
      const instructions = [...(await swapInstructions(ref, l, wallet, side, spend, minOut)), memo(memoFor(intent))]
      const built = await build(wallet, instructions, UNITS.swap, [])
      return { signable: { kind: 'transaction', base64: base64(built.tx), intent }, quote }
    },

    async preparePurchase(ref, owner, coin, note) {
      if (!isAddress(owner)) throw new ChainError('bad_wallet', 'Connect a Solana wallet first.')
      if (coin <= 0n || coin > U64_MAX) throw new ChainError('bad_amount', 'This item has no price.')
      const mint = new PublicKey(ref.mint)
      const wallet = new PublicKey(owner)
      const treasury = new PublicKey(ref.treasury)
      const from = await connection.getTokenAccountsByOwner(wallet, { mint })
      // Spend from whichever account holds enough: not every wallet keeps coins in the default one.
      const source = from.value.find((a) => AccountLayout.decode(a.account.data).amount >= coin)?.pubkey
      if (!source) throw new ChainError('low_balance', 'This wallet does not hold enough coins for this item.')
      const intent = purchaseIntent(ref, owner, coin, treasury.toBase58(), note)
      const built = await build(wallet, [
        createAssociatedTokenAccountIdempotentInstruction(wallet, ata(treasury, mint), treasury, mint),
        createTransferCheckedInstruction(source, mint, ata(treasury, mint), wallet, coin, COIN_DECIMALS),
        memo(MEMO + purchaseMemo(intent)),
      ], UNITS.purchase, [])
      return { kind: 'transaction', base64: base64(built.tx), intent }
    },

    async settle(intentId, given) {
      const intent = getIntent(intentId)
      if (!intent || isForeign(intent.kind)) throw new ChainError('intent_missing', 'We could not find that request. Start again.')
      const signed = parseSigned(given)
      if (intent.status === 'done') {
        if (intent.signature === signed.signature) return { signature: signed.signature }
        throw new ChainError('intent_closed', 'This request was already completed with a different transaction.')
      }
      if (signed.raw) {
        const keys = signed.tx!.message.staticAccountKeys.map((k) => k.toBase58())
        const signers = keys.slice(0, signed.tx!.message.header.numRequiredSignatures)
        const memos = signed.tx!.message.compiledInstructions.filter((i) => keys[i.programIdIndex] === MEMO_PROGRAM.toBase58()).map((i) => Buffer.from(i.data).toString('utf8'))
        const ours = signers.includes(intent.wallet) && (intent.kind === 'launch' ? signers.includes(String(intent.data.mint)) : carries(memos, intent.id))
        if (!ours) throw new ChainError('mismatch', 'That transaction does not match this request, so it was not sent.')
        await rightNetwork()
        await broadcast(signed.raw)
      }
      const deadline = Date.now() + 50_000
      for (;;) {
        const s = await statusOf(signed.signature)
        if (settled(s)) {
          if (s!.err) throw new ChainError('failed', explain(s!.err))
          break
        }
        if (Date.now() > deadline) throw new ChainError('pending', 'That transaction has not landed yet. If your wallet shows it as confirmed, try again in a moment.')
        await sleep(900)
      }
      checkIntent(intent, await read(signed.signature))
      closeIntent(intent.id, signed.signature)
      return { signature: signed.signature }
    },

    async claimFees(ref, opts = {}) {
      const key = `claim:${ref.gameId}`
      const prior = await recall(key)
      if (prior) {
        // Landed but never written to the ledger: hand it back instead of claiming again.
        if (!get(`SELECT 1 FROM ledger WHERE ref = ? AND kind IN ('ops_fee','treasury_fee')`, prior.signature)) return claimResult(ref, prior.signature)
        kvDel(key)
      }
      const l = await mustBeLive(ref)
      const mint = l.curve.baseMint
      const treasury = treasuryOf(ref)
      const onCurve = { ops: big(l.curve.partnerQuoteFee), treasury: big(l.curve.creatorQuoteFee) }
      const onDamm = l.damm ? await dammFees(ref, l.damm) : null
      // After bonding both places can hold fees. One claim takes the bigger one, the next claim takes the other.
      const useDamm = onDamm !== null && onDamm.ops + onDamm.treasury > onCurve.ops + onCurve.treasury
      const due = useDamm ? onDamm! : onCurve
      if (due.ops <= 0n || due.treasury <= 0n) return null
      if (!opts.force && (Number(due.ops + due.treasury) / 1e9) * (await solUsd()) < MIN_CLAIM_USD) return null
      const [opsHas, treasuryHas, rent] = await Promise.all([quoteBalance(ops.toBase58()), quoteBalance(treasury.publicKey.toBase58()), rentForTokenAccount()])
      // Solana refuses to leave a wallet below its rent minimum, so an empty wallet waits for a big enough first claim.
      if (opsHas + due.ops < MIN_WALLET_LAMPORTS || treasuryHas + due.treasury < MIN_WALLET_LAMPORTS) return null

      const keeperSol = ata(keeper.publicKey, NATIVE_MINT)
      const treasurySol = ata(treasury.publicKey, NATIVE_MINT)
      const coinAccount = ata(treasury.publicKey, mint)
      let claims: TransactionInstruction[]
      if (useDamm) {
        const { state, address, sdk: amm } = l.damm!
        const { authority } = await damm()
        const claim = (owner: PublicKey, p: Position, to: PublicKey) => amm._program.methods.claimPositionFee().accountsPartial({
          poolAuthority: authority, pool: address, position: new PublicKey(p.position), positionNftAccount: new PublicKey(p.nftAccount), signer: owner,
          tokenAAccount: coinAccount, tokenBAccount: to, tokenAVault: state.tokenAVault, tokenBVault: state.tokenBVault,
          tokenAMint: state.tokenAMint, tokenBMint: state.tokenBMint, tokenAProgram: TOKEN_PROGRAM_ID, tokenBProgram: TOKEN_PROGRAM_ID,
        }).instruction()
        claims = await Promise.all([claim(keeper.publicKey, onDamm!.positions.ops, keeperSol), claim(treasury.publicKey, onDamm!.positions.treasury, treasurySol)])
      } else {
        const accounts = {
          poolAuthority: deriveDbcPoolAuthority(), pool: new PublicKey(ref.pool), tokenAAccount: coinAccount, baseVault: l.curve.baseVault, quoteVault: l.curve.quoteVault,
          baseMint: mint, quoteMint: NATIVE_MINT, tokenBaseProgram: TOKEN_PROGRAM_ID, tokenQuoteProgram: TOKEN_PROGRAM_ID,
        }
        const none = new BN(0)
        claims = await Promise.all([
          client.program.methods.claimTradingFee(none, bn(due.ops)).accountsPartial({ ...accounts, config: l.curve.config, tokenBAccount: keeperSol, feeClaimer: keeper.publicKey }).instruction(),
          client.program.methods.claimCreatorTradingFee(none, bn(due.treasury)).accountsPartial({ ...accounts, tokenBAccount: treasurySol, creator: treasury.publicKey }).instruction(),
        ])
      }
      // The SDK's claimPartnerTradingFeeToReceiver closes its temporary account into the receiver, which
      // gives away the keeper's 0.002 SOL of rent on every claim. Here the rent always comes back to the
      // keeper, and OPS_WALLET still only needs to be an address: it never signs.
      const open = (owner: PublicKey, account: PublicKey, m: PublicKey) => createAssociatedTokenAccountIdempotentInstruction(keeper.publicKey, account, owner, m)
      const built = await build(keeper.publicKey, [
        open(treasury.publicKey, coinAccount, mint),
        open(keeper.publicKey, keeperSol, NATIVE_MINT),
        open(treasury.publicKey, treasurySol, NATIVE_MINT),
        ...claims,
        // A transfer to itself moves nothing but fails unless the claim really delivered this much.
        createTransferInstruction(keeperSol, keeperSol, keeper.publicKey, due.ops),
        createCloseAccountInstruction(keeperSol, keeper.publicKey, keeper.publicKey),
        SystemProgram.transfer({ fromPubkey: keeper.publicKey, toPubkey: ops, lamports: due.ops }),
        createCloseAccountInstruction(treasurySol, treasury.publicKey, treasury.publicKey),
        SystemProgram.transfer({ fromPubkey: treasury.publicKey, toPubkey: keeper.publicKey, lamports: rent }),
      ], UNITS.claim, [keeper, treasury])
      return claimResult(ref, await sendTracked(key, built))
    },

    async spendable(ref) {
      const has = await quoteBalance(ref.treasury)
      const keep = await treasuryKeeps()
      return has > keep ? has - keep : 0n
    },

    async buyback(ref, quoteIn, id) {
      const terms = { quoteIn: quoteIn.toString() }
      const result = async (signature: string) => ({ signature, coinOut: coinDelta(await read(signature), ref.treasury, ref.mint) })
      const prior = await done('buyback', id, terms)
      if (prior) return result(prior.signature)
      mayPay()
      const l = await mustBeLive(ref)
      const quote = await quoteLive(l, 'buy', quoteIn, 100)
      if (quote.priceImpact > MAX_BUYBACK_IMPACT) throw new ChainError('too_big', `This purchase would move the price by ${(quote.priceImpact * 100).toFixed(1)}%. The limit is 5%, so use a smaller amount.`)
      const treasury = treasuryOf(ref)
      const spend = BigInt(quote.amountIn)
      if (spend !== quoteIn) throw new ChainError('too_big', `Only ${sol(spend)} SOL is left on the curve. Use a smaller amount.`)
      await mustAfford(ref, quoteIn)
      const instructions = await swapInstructions(ref, l, treasury.publicKey, 'buy', quoteIn, BigInt(quote.minOut))
      const built = await build(keeper.publicKey, [...instructions, memo(`ploot:buyback:${id}`)], UNITS.buyback, [keeper, treasury])
      return result(await sendTracked(`buyback:${id}`, built, terms))
    },

    async payReward(ref, to, coin, id) {
      if (!isAddress(to)) throw new ChainError('bad_wallet', 'The winner has no valid Solana address.')
      if (coin <= 0n || coin > U64_MAX) throw new ChainError('bad_amount', 'A reward must be above zero.')
      const terms = { to, coin: coin.toString(), mint: ref.mint }
      const prior = await done('reward', id, terms)
      if (prior) return { signature: prior.signature }
      mayPay()
      const mint = new PublicKey(ref.mint)
      const treasury = treasuryOf(ref)
      const winner = new PublicKey(to)
      const source = ata(treasury.publicKey, mint)
      if ((await coinBalance(treasury.publicKey.toBase58(), ref.mint)) < coin) throw new ChainError('low_balance', 'The game treasury does not hold enough coins for this reward.')
      const built = await build(keeper.publicKey, [
        createAssociatedTokenAccountIdempotentInstruction(keeper.publicKey, ata(winner, mint), winner, mint),
        createTransferCheckedInstruction(source, mint, ata(winner, mint), treasury.publicKey, coin, COIN_DECIMALS),
        memo(`ploot:reward:${id}`),
      ], UNITS.reward, [keeper, treasury])
      return { signature: await sendTracked(`reward:${id}`, built, terms) }
    },

    async burn(ref, coin, id) {
      if (coin <= 0n || coin > U64_MAX) throw new ChainError('bad_amount', 'There is nothing to burn.')
      const terms = { coin: coin.toString(), mint: ref.mint }
      const owner = ref.treasury
      const proven = async (signature: string) => {
        // Every change of this coin in the transaction: the treasury has less, and nobody has more.
        const f = await read(signature)
        const moved = f.coins.filter((c) => c.mint === ref.mint && c.delta !== 0n)
        if (moved.length !== 1 || moved[0]!.owner !== owner || moved[0]!.delta !== -coin) throw new ChainError('mismatch', 'That transaction did not burn what it should have.')
        return { signature }
      }
      const prior = await done('burn', id, terms)
      if (prior) return proven(prior.signature)
      mayPay()
      const mint = new PublicKey(ref.mint)
      const treasury = treasuryOf(ref)
      if ((await coinBalance(owner, ref.mint)) < coin) throw new ChainError('low_balance', 'The game treasury does not hold that many coins.')
      const built = await build(keeper.publicKey, [
        createBurnCheckedInstruction(ata(treasury.publicKey, mint), mint, treasury.publicKey, coin, COIN_DECIMALS),
        memo(`ploot:burn:${id}`),
      ], UNITS.burn, [keeper, treasury])
      return proven(await sendTracked(`burn:${id}`, built, terms))
    },

    async fundBuild(ref, quote, id) {
      if (quote <= 0n || quote > U64_MAX) throw new ChainError('bad_amount', 'There is nothing to send.')
      const terms = { quote: quote.toString() }
      const proven = async (signature: string, to: string) => {
        const { lamports } = await read(signature)
        if (lamports[to] !== quote || lamports[ref.treasury] !== -quote) throw new ChainError('mismatch', 'That transaction did not send what it should have.')
        return { signature }
      }
      const prior = await done('build', id, terms)
      // The address it went to, which may have been changed since.
      if (prior) return proven(prior.signature, prior.data.to!)
      mayPay()
      const treasury = treasuryOf(ref)
      await mustAfford(ref, quote)
      if ((await quoteBalance(ops.toBase58())) + quote < MIN_WALLET_LAMPORTS) throw new ChainError('low_balance', 'The expenses address is still empty, and this is too little to open it.')
      const built = await build(keeper.publicKey, [
        SystemProgram.transfer({ fromPubkey: treasury.publicKey, toPubkey: ops, lamports: quote }),
        memo(`ploot:build:${id}`),
      ], UNITS.build, [keeper, treasury])
      return proven(await sendTracked(`build:${id}`, built, { ...terms, to: ops.toBase58() }), ops.toBase58())
    },

    async mentions(ref, since, deep) {
      await rightNetwork()
      const found = new Map<string, Mention & { slot: number }>()
      for (const list of deep ? (['wallet', 'coins'] as const) : (['wallet'] as const)) {
        const address = list === 'wallet' ? new PublicKey(ref.treasury) : ata(new PublicKey(ref.treasury), new PublicKey(ref.mint))
        for (let before: string | undefined; ;) {
          const page = await connection.getSignaturesForAddress(address, { limit: 1000, ...(since[list] ? { until: since[list] } : {}), ...(before ? { before } : {}) }, 'confirmed')
          for (const s of page) {
            if (s.err) continue
            const known = found.get(s.signature)
            if (known) known.in.push(list)
            else found.set(s.signature, { signature: s.signature, at: s.blockTime ? s.blockTime * 1000 : null, final: s.confirmationStatus === 'finalized', in: [list], slot: s.slot })
          }
          if (page.length < 1000) break
          before = page.at(-1)!.signature
        }
      }
      // They came newest first. The order within a slot is kept that way too.
      return [...found.values()].reverse().sort((a, b) => a.slot - b.slot)
    },

    async readTreasury(ref, signatures) {
      const out: TreasuryTx[] = []
      for (let i = 0; i < signatures.length; i += 5) {
        out.push(...await Promise.all(signatures.slice(i, i + 5).map(async (signature): Promise<TreasuryTx> => {
          const f = await read(signature)
          if (f.failed) throw new ChainError('pending', 'The details of a transaction are not available yet. Try again in a minute.')
          const others = new Map<string, bigint>()
          for (const c of f.coins) if (c.mint === ref.mint && c.owner !== ref.treasury) others.set(c.owner, (others.get(c.owner) ?? 0n) + c.delta)
          return {
            signature, signed: f.signers.includes(ref.treasury), memo: f.memos.find((m) => m.startsWith(MEMO))?.slice(MEMO.length) ?? null,
            quote: f.lamports[ref.treasury] ?? 0n, coin: coinDelta(f, ref.treasury, ref.mint), ops: f.lamports[ops.toBase58()] ?? 0n,
            others: [...others].filter(([, coin]) => coin !== 0n).map(([wallet, coin]) => ({ wallet, coin })),
          }
        })))
      }
      return out
    },

    async graduate(ref) {
      const l = await live(ref)
      if (!l || l.damm || l.curve.quoteReserve.lt(l.config.migrationQuoteThreshold)) return false
      const key = `graduate:${ref.gameId}`
      if (await recall(key)) { kvDel(key); return true }
      // Meteora runs its own migrator on mainnet. Only step in when it has not.
      const finished = l.curve.finishCurveTimestamp.toNumber() * 1000
      if (Date.now() - finished < (mode === 'mainnet' ? 10 * 60_000 : 20_000)) return false
      const m = await client.migration.migrateToDammV2({ payer: keeper.publicKey, pool: new PublicKey(ref.pool) })
      const instructions = m.transaction.instructions.filter((i) => !i.programId.equals(ComputeBudgetProgram.programId))
      const built = await build(keeper.publicKey, instructions, UNITS.migrate, [keeper, m.firstPositionNftKeypair, m.secondPositionNftKeypair])
      await sendTracked(key, built)
      kvDel(key)
      return true
    },
  }
  return adapter
}

// ---- Shared with demo mode ----------------------------------------------------------

/**
 * The mint is only known here, so callers can pass "{mint}" (or end the
 * address with a slash) and it is filled in.
 */
export function metadataUriFor(uri: string, mint: string): string {
  const full = uri.includes('{mint}') ? uri.replace('{mint}', mint) : uri.endsWith('/') ? uri + mint : uri
  if (Buffer.byteLength(full) > 200) throw new ChainError('bad_uri', 'The metadata address is longer than Solana allows (200 bytes). Use a shorter SITE_URL.')
  return full
}

/** note may be free text, or the id of an intent the caller already opened for this purchase. */
export function purchaseIntent(ref: GameRef, owner: string, coin: bigint, treasury: string, note: string): string {
  const data = { mint: ref.mint, treasury, coin: coin.toString() }
  const open = getIntent(note)
  if (open) {
    if (open.wallet !== owner || open.kind !== 'purchase' || (open.gameId ?? ref.gameId) !== ref.gameId) throw new ChainError('mismatch', 'That purchase belongs to someone else.')
    extendIntent(open.id, data)
    return open.id
  }
  return createIntent({ kind: 'purchase', gameId: ref.gameId, wallet: owner, ttlMs: 5 * 60_000, data: { ...data, memo: note } })
}

/** What the payment for this intent says after "ploot:". Only the shop's own purchases are for an item. */
export function purchaseMemo(intentId: string): string {
  const { wallet, data } = getIntent(intentId)!
  const item = (data.purchase as { itemId: string } | undefined)?.itemId
  return item ? offerMemo({ id: intentId, mint: String(data.mint), wallet, item, coin: BigInt(String(data.coin)) }) : intentId
}

/** Accepts a signature, or a fully signed transaction in base64 for wallets that sign without sending. */
export function parseSigned(given: string): { signature: string; raw?: Uint8Array; tx?: VersionedTransaction } {
  if (/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(given) && bs58.decode(given).length === 64) return { signature: given }
  let tx: VersionedTransaction
  try {
    tx = VersionedTransaction.deserialize(Buffer.from(given, 'base64'))
  } catch {
    throw new ChainError('bad_signature', 'That is not a transaction signature.')
  }
  if (tx.signatures.some((s) => s.every((b) => b === 0))) throw new ChainError('unsigned', 'The transaction is not fully signed yet. Sign it in your wallet first.')
  return { signature: bs58.encode(tx.signatures[0]!), raw: tx.serialize(), tx }
}
