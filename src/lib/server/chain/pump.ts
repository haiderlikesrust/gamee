import bs58 from 'bs58'
import {
  ComputeBudgetProgram, Connection, Keypair, PublicKey, SystemProgram, SYSVAR_CLOCK_PUBKEY, TransactionInstruction, TransactionMessage, VersionedTransaction,
} from '@solana/web3.js'
import { AccountLayout, createBurnCheckedInstruction, createTransferCheckedInstruction } from '@solana/spl-token'
import { COIN_DECIMALS, type QuoteView } from '../../types'
import { get, kvGet, kvSet, run, tx as dbTx } from '../db'
import { env } from '../env'
import { payoutsHeld } from '../stops'
import { CHANGED, MIN_CLAIM_USD, MOVING, assertTrade, carries, checkIntent, explain, isAmount, judge, memoFor, metadataUriFor, parseSigned, purchaseIntent, purchaseMemo } from './facts'
import { foreignChain, isForeign, swapEstimate } from './foreign'
import { MEMO, claimMemo, claimOf, type Mention, type TreasuryTx } from './history'
import { REAL_LAUNCH_COST, mayLeaveTreasury, packNetwork, type FullAdapter } from './index'
import { ChainError, closeIntent, createIntent, getIntent } from './intents'
import { isAddress, keeperSecretKey, newCoin, opsAddress, treasuryAddress, treasurySecretKey } from './keys'
import { bringFees, held, liveReader, waiting, type Live } from './live'
import { isPlain, readMint } from './mint'
import { solUsd } from './price'
import {
  AMM, COIN_PROGRAM, PUMP, SETTINGS, SOL, SOL_PROGRAM, VOLUME_SIZE, accountOf, collect, collectedFor, createCoin, curveBuyIx, curveOf, curveSellIx, eventsIn, isSol, openAccount, poolBuyIx, poolOf,
  poolSellIx, readCreate, solAccountOf, sweepCurve, unwrap, volumeOf, wrap,
} from './pump-ix'
import { asFeeRate, endsOf, hardStopFor, priceOf, quoteOf, ratesOf, spotOf, type Market } from './pump-math'
import { MEMO_ADDRESS, coinDelta, transactionReader, type TxFacts } from './read'
import { changedNow, type Rehearsed } from './rehearsal'
import { settingsFrom, termsOf, type Settings } from './settings'
import { tradeReader } from './trades'
import type { ClaimResult, ClaimSide, GameRef, LaunchInput, LaunchPrepared, OutsideCoin, PoolState } from './types'

// The real chain: coins are made on pump.fun, trade on its curve, and move to PumpSwap when that is full. pump.fun does the
// move by itself. The creator of a coin is its treasury, so its fees come to the game and to nobody else.

const TX_LIMIT = 1232
const MEMO_PROGRAM = new PublicKey(MEMO_ADDRESS)
const MAINNET_GENESIS = '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d'
const FIRST_BUY_SLIPPAGE_BPS = 100
const BUYBACK_SLIPPAGE_BPS = 100
/** Shown on top of a trade: network fee, a first coin account, and the small account pump.fun keeps for every trader. */
const SWAP_COST = 2_500_000n
/** Shown on top of a swap to USDC: its network fee and the rent of a first USDC account. */
const USDC_SWAP_COST = 4_000_000n
const SETTINGS_FOR = 60_000
const SIZES_FOR = 24 * 3_600_000
// Measured against the real programs, with room to spare. Opening a coin account costs 1,500 more for every try that finding its
// address takes, which are more than twenty for some wallets, and a memo costs about 360 for every letter.
const UNITS = { launch: 400_000, trade: 200_000, purchase: 120_000, claim: 300_000, reward: 120_000, burn: 40_000, build: 40_000 }
/** Lamports of a purchase that is only rehearsed. */
const REHEARSED = 1_000_000n
/** Blocks, about ten seconds. Whoever has less left to sign gets a new transaction once this one is over. */
const TIME_TO_SIGN = 25

const sol = (lamports: bigint) => (Number(lamports) / 1e9).toLocaleString('en-US', { maximumFractionDigits: 4 })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const kvDel = (key: string) => run('DELETE FROM kv WHERE key = ?', key)
const base64 = (t: VersionedTransaction) => Buffer.from(t.serialize()).toString('base64')
const key = (address: string) => new PublicKey(address)
export const memo = (text: string) => new TransactionInstruction({ programId: MEMO_PROGRAM, keys: [], data: Buffer.from(text, 'utf8') })

interface Tracked { signature: string; lastValidBlockHeight: number; data: Record<string, string>; landed?: true }
interface Built { tx: VersionedTransaction; lastValidBlockHeight: number }
/** What is asked of the treasury before a claim is sent, in text for the database. to: the expenses address of that moment. */
type KeptTerms = Record<'id' | 'side' | 'income' | 'ops' | 'to', string>

/**
 * Only for scripts/chain-prove.ts, which builds everything with the functions of this file and lets the network rehearse it.
 * Nothing is signed there, and its connection cannot send.
 */
export interface Rehearsal { connection: Connection; keeper: PublicKey }

export function pumpAdapter(rehearsal?: Rehearsal) {
  const mode = env().CHAIN_MODE
  if (mode === 'demo') throw new Error('The real chain needs CHAIN_MODE=devnet or mainnet.')
  const connection = rehearsal?.connection ?? new Connection(env().RPC_URL ?? 'https://api.devnet.solana.com', 'confirmed')
  const keeperPair = rehearsal ? null : Keypair.fromSecretKey(keeperSecretKey())
  const keeper = rehearsal?.keeper ?? keeperPair!.publicKey
  const ops = key(opsAddress())
  if (ops.equals(keeper)) throw new Error('OPS_WALLET must not be the keeper wallet: expenses income and gas money would mix.')
  const lookUp = transactionReader(connection.rpcEndpoint)

  /** The key that opens this treasury. It never leaves this file. */
  const treasuryPair = (ref: Pick<GameRef, 'mint' | 'treasury'>) => (rehearsal ? null : Keypair.fromSecretKey(treasurySecretKey(ref.mint, ref.treasury)))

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
      const recent = (await connection.getRecentPrioritizationFees({ lockedWritableAccounts: writable.map(key) })).map((f) => f.prioritizationFee).sort((a, b) => a - b)
      return Math.min(Math.max(recent[Math.floor(recent.length * 0.75)] ?? 0, 50_000), 2_000_000)
    } catch {
      return 200_000
    }
  }

  async function build(payer: PublicKey, instructions: TransactionInstruction[], units: number, signers: (Keypair | null)[]): Promise<Built> {
    await rightNetwork()
    const [{ blockhash, lastValidBlockHeight }, microLamports] = await Promise.all([connection.getLatestBlockhash('confirmed'), priorityFee(instructions)])
    const message = new TransactionMessage({
      payerKey: payer, recentBlockhash: blockhash,
      instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports }), ...instructions],
    }).compileToV0Message()
    const tx = new VersionedTransaction(message), pairs = signers.filter((s) => s !== null)
    if (pairs.length) tx.sign(pairs)
    let size = Infinity
    try { size = tx.serialize().length } catch { /* web3.js throws while encoding anything over the limit */ }
    if (size > TX_LIMIT) throw new ChainError('too_large', 'This does not fit in one Solana transaction. Use a shorter coin name or a shorter SITE_URL.')
    return { tx, lastValidBlockHeight }
  }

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
      if (/transaction simulation failed|signature verification fail|too large/i.test(text) && !/already been processed/i.test(text)) {
        // pump.fun may have changed its fees or receivers since they were read.
        settings = undefined
        throw new ChainError('rejected', explain(text))
      }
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
  async function recall(id: string): Promise<Tracked | null> {
    const t = kvGet<Tracked>(id)
    if (!t) return null
    if (t.landed) return t
    // Height first: if it is past the deadline and the lookup after it finds nothing, nothing can appear later.
    const height = await connection.getBlockHeight('finalized')
    const s = await statusOf(t.signature)
    if (settled(s) && !s!.err) return t
    if ((settled(s) && s!.err) || (!s && height > t.lastValidBlockHeight)) {
      kvDel(id)
      return null
    }
    throw new ChainError('pending', 'An earlier transaction for this is still confirming. Try again in a minute.')
  }

  /** Records the signature first, so a crash at any point can be picked up by recall(). */
  async function sendTracked(id: string, built: Built, data: Record<string, string> = {}): Promise<string> {
    const signature = bs58.encode(built.tx.signatures[0]!)
    dbTx(() => {
      if (kvGet(id)) throw new ChainError('pending', 'The same action is already running.')
      kvSet(id, { signature, lastValidBlockHeight: built.lastValidBlockHeight, data } satisfies Tracked)
    })
    try {
      await send(built)
      // RPC nodes forget old transactions, so do not depend on looking this up again.
      kvSet(id, { signature, lastValidBlockHeight: built.lastValidBlockHeight, data, landed: true } satisfies Tracked)
      return signature
    } catch (e) {
      if (e instanceof ChainError && (e.code === 'rejected' || e.code === 'failed')) kvDel(id)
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

  /** The number of an error says little without the program it comes from, and that is in the details of the transaction. */
  const whyFailed = async (signature: string, err: unknown) => explain(err, (await lookUp(signature).catch(() => null)) ?? {})

  async function read(signature: string): Promise<TxFacts> {
    for (let i = 0; i < 12; i++) {
      const t = await lookUp(signature)
      if (t) return t
      await sleep(700)
    }
    throw new ChainError('pending', 'The transaction landed but its details are not available yet. Try again in a minute.')
  }

  // -- what is on the chain --

  let settings: { at: number; value: Promise<Settings> } | undefined
  function today(): Promise<Settings> {
    if (settings && Date.now() - settings.at < SETTINGS_FOR) return settings.value
    const value = connection.getMultipleAccountsInfo(SETTINGS).then(settingsFrom)
    const mine = settings = { at: Date.now(), value }
    value.catch(() => { if (settings === mine) settings = undefined })
    return value
  }
  const oneOf = (list: string[]) => {
    const pick = list[Math.floor(Math.random() * list.length)]
    if (!pick) throw new ChainError('no_settings', 'The settings of pump.fun could not be read right now. Nothing was sent. Try again in a minute.')
    return key(pick)
  }

  const { rent, programOf, live } = liveReader(connection, rightNetwork)

  async function mustBeLive(ref: Pick<GameRef, 'mint' | 'treasury'>): Promise<Live> {
    const l = await live(ref.mint, ref.treasury)
    if (!l) throw new ChainError('no_pool', 'This coin is not on-chain yet. If you just launched it, wait a few seconds.')
    return l
  }
  const marketOf = (l: Live): Market => {
    if (!l.market) throw new ChainError('graduating', MOVING)
    return l.market
  }

  async function stateOf(l: Live): Promise<PoolState> {
    const { rules } = await today(), { curve: c, market } = l, start = endsOf(rules.start)
    const now = market?.at === 'curve' ? endsOf(market.curve) : null
    // A curve keeps its price until the pool opens. Its reserves are gone when that has happened.
    const spot = market ? spotOf(market) : c.virtual_token_reserves > 0n ? priceOf(c.virtual_quote_reserves, c.virtual_token_reserves) : start.bondPrice
    const at = market?.at ?? 'moving', full = now?.full ?? (at === 'moving' && c.real_quote_reserves > 0n ? c.real_quote_reserves : start.full)
    const [coin, quote] = market?.at === 'pool' ? [market.pool.base, market.pool.quote] : [c.virtual_token_reserves, c.virtual_quote_reserves]
    return {
      priceQuote: spot, startPrice: priceOf(rules.start.vQuote, rules.start.vToken), bondPrice: now?.bondPrice ?? start.bondPrice,
      quoteRaised: at === 'curve' ? c.real_quote_reserves : full, quoteTarget: full, place: at, ammPool: l.pool ? poolOf(l.mint).toBase58() : null,
      fees: asFeeRate(ratesOf(market ?? { at: 'pool', pool: { base: c.virtual_token_reserves, quote: c.virtual_quote_reserves, supply: c.token_total_supply } }, rules)),
      claimable: waiting(l), road: l.road,
      mark: { at, coin: String(coin), quote: String(quote), virtual: String(at === 'pool' ? l.pool!.virtual_quote_reserves : c.initial_virtual_quote_reserves), waiting: String(at === 'pool' ? l.pool!.creator_fees : c.creator_fee) },
    }
  }

  // -- quotes and swaps --

  async function quoteLive(l: Live, side: 'buy' | 'sell', amountIn: bigint, slippageBps: number): Promise<QuoteView> {
    // Nothing here may ask for the price of SOL in dollars: winners get their coins also when nobody knows it.
    assertTrade(amountIn, slippageBps)
    const q = quoteOf(marketOf(l), (await today()).rules, side, amountIn, slippageBps)
    if (q.amountOut === '0') throw new ChainError('bad_amount', 'That amount is too small to trade.')
    return q
  }

  /** While the worker sees that pump.fun refuses this, nobody is asked to sign it. */
  const mustWork = (at: 'curve' | 'pool') => { if (changedNow(at)) throw new ChainError('changed', CHANGED) }

  /**
   * opener: who pays for accounts that are missing. close: only when this transaction opens the account for wrapped SOL. One
   * that was there before belongs to its owner with all that is in it, so it stays, and what a sale brings stays wrapped in it.
   */
  async function swapSteps(l: Live, user: PublicKey, opener: PublicKey, side: 'buy' | 'sell', amountIn: bigint, minOut: bigint, close: boolean): Promise<TransactionInstruction[]> {
    const t = await today(), at = marketOf(l).at, trader = { mint: l.mint, user, program: l.coin.program, recipient: oneOf(at === 'curve' ? t.curveRecipients : t.poolRecipients) }
    const coins = openAccount(opener, user, l.mint, l.coin.program)
    if (at === 'curve') return side === 'buy' ? [coins, curveBuyIx(trader, amountIn, minOut)] : [curveSellIx(trader, amountIn, minOut)]
    const purse = openAccount(opener, user, SOL, SOL_PROGRAM), end = close ? [unwrap(user)] : []
    return side === 'buy' ? [coins, purse, ...wrap(user, amountIn), poolBuyIx(trader, amountIn, minOut), ...end] : [purse, poolSellIx(trader, amountIn, minOut), ...end]
  }

  const sizes = new Map<'curve' | 'pool', { at: number; size: number }>()
  /** How large the small account is that pump.fun keeps for every trader. Its programs can make it longer, so somebody who has traded this coin shows it. */
  async function volumeSize(ref: GameRef, at: 'curve' | 'pool'): Promise<number> {
    const known = sizes.get(at)
    if (known && Date.now() - known.at < SIZES_FOR) return known.size
    const list = await connection.getSignaturesForAddress(key(at === 'curve' ? ref.pool : ref.ammPool ?? poolOf(key(ref.mint)).toBase58()), { limit: 20 }, 'confirmed')
    const traders = new Set<string>()
    for (const s of list.filter((x) => !x.err).slice(0, 5)) {
      for (const e of eventsIn((await lookUp(s.signature))?.inner ?? [])) if (at === 'curve' ? e.name === 'TradeEvent' : e.name === 'BuyEvent' || e.name === 'SellEvent') traders.add((e.data as { user: string }).user)
      if (traders.size) break
    }
    const program = at === 'curve' ? PUMP : AMM, found = traders.size ? await connection.getMultipleAccountsInfo([...traders].map((w) => volumeOf(at, key(w)))) : []
    const size = Math.max(0, ...found.filter((a) => a?.owner.equals(program)).map((a) => a!.data.length))
    if (size) sizes.set(at, { at: Date.now(), size: Math.max(size, VOLUME_SIZE) })
    return Math.max(size, VOLUME_SIZE)
  }

  async function coinBalance(owner: string, mint: string): Promise<bigint> {
    const { value } = await connection.getTokenAccountsByOwner(key(owner), { mint: key(mint) })
    return value.reduce((sum, a) => sum + held(a.account), 0n)
  }
  const quoteBalance = async (owner: string) => BigInt(await connection.getBalance(key(owner)))

  // -- the treasury --

  /** Plain and wrapped SOL. Anybody can collect the fees of the pool for a treasury, and then they arrive wrapped. */
  async function purse(ref: Pick<GameRef, 'treasury'>): Promise<{ lamports: bigint; wrapped: bigint | null }> {
    const me = key(ref.treasury), [a, b] = await connection.getMultipleAccountsInfo([me, solAccountOf(me)])
    return { lamports: BigInt(a?.lamports ?? 0), wrapped: b?.owner.equals(SOL_PROGRAM) ? held(b, me) : null }
  }
  const openPurse = (owner: PublicKey, wrapped: bigint | null) => (wrapped ? [unwrap(owner)] : [])
  /** What a treasury pays with. Throws when it has not enough, and it always keeps the rent of a wallet. */
  async function mustAfford(ref: GameRef, lamports: bigint): Promise<{ first: TransactionInstruction[]; opens: boolean }> {
    const [p, keep] = await Promise.all([purse(ref), rent(0)]), has = p.lamports + (p.wrapped ?? 0n)
    if (has < lamports + keep) throw new ChainError('low_balance', `The game treasury holds ${sol(has)} SOL. It must keep ${sol(keep)} SOL, so it cannot spend ${sol(lamports)}.`)
    // opens: a purchase in the pool has to open the account for wrapped SOL, also when this has just closed it.
    return { first: openPurse(key(ref.treasury), p.wrapped), opens: p.wrapped !== 0n }
  }

  // -- rehearsals: put together like the real ones, answered by the network, never signed and never sent --

  /** A coin that nobody will ever see: launched, bought, sold, and its creator fees collected, all in one. The keeper plays everybody. */
  async function rehearseCurve(): Promise<[step: string, TransactionInstruction][]> {
    const t = await today(), mint = key(newCoin().mint), trader = { mint, user: keeper, program: COIN_PROGRAM, recipient: oneOf(t.curveRecipients) }
    const q = quoteOf({ at: 'curve', curve: t.rules.start }, t.rules, 'buy', REHEARSED, 500, t.rules.firstSlotTax)
    return [
      ['a launch', createCoin(mint, keeper, keeper, { name: 'R', symbol: 'R', uri: 'R' })], ['a buy', openAccount(keeper, keeper, mint, COIN_PROGRAM)], ['a buy', curveBuyIx(trader, REHEARSED, 1n)],
      ['a sale', curveSellIx(trader, BigInt(q.minOut), 1n)], ['a claim', sweepCurve(mint, keeper, keeper)], ['a claim', collect(keeper)],
    ]
  }
  /** With a coin of this site that has moved to its pool. Null when there is nothing to try just now. */
  async function rehearseReal(what: 'pool' | 'claim', ref: GameRef): Promise<[step: string, TransactionInstruction][] | null> {
    const l = await live(ref.mint, ref.treasury)
    if (l?.market?.at !== 'pool') return null
    if (what === 'claim') {
      if (l.road === 'lost' || waiting(l) === 0n) return null
      const treasury = key(ref.treasury)
      return [...openPurse(treasury, l.treasury.wrapped), ...bringFees(l, keeper, treasury)].map((i) => ['a claim', i])
    }
    const q = await quoteLive(l, 'buy', REHEARSED, 500), t = await today(), trader = { mint: l.mint, user: keeper, program: l.coin.program, recipient: oneOf(t.poolRecipients) }
    const buy = await swapSteps(l, keeper, keeper, 'buy', REHEARSED, 1n, false)
    return [...buy.map((i): [string, TransactionInstruction] => ['a buy', i]), ['a sale', poolSellIx(trader, BigInt(q.minOut), 1n)]]
  }

  /** What each side received, read from the confirmed transaction. */
  async function claimResult(ref: GameRef, signature: string, t: KeptTerms): Promise<ClaimResult> {
    const f = await read(signature)
    return {
      signature, terms: { id: t.id, side: t.side as ClaimSide, income: BigInt(t.income), ops: BigInt(t.ops) },
      collected: collectedFor(ref.treasury, eventsIn(f.inner)), ops: f.lamports[t.to] ?? 0n,
    }
  }

  const adapter: FullAdapter & { rightNetwork: typeof rightNetwork; today: typeof today; rent: typeof rent } = {
    mode, rightNetwork, today, rent, solUsd,
    // The account in which every bank keeps its slot, two epochs and, at byte 32, the time in seconds.
    time: async () => {
      const clock = await connection.getAccountInfo(SYSVAR_CLOCK_PUBKEY)
      if (!clock) throw new Error('Solana did not say what time it is')
      return Number(Buffer.from(clock.data).readBigInt64LE(32)) * 1000
    },
    treasuryAddress, opsAddress, coinBalance, quoteBalance,
    opensAccount: async (owner, mint) => (await connection.getAccountInfo(accountOf(key(mint), key(owner), await programOf(mint)))) === null,
    ...foreignChain({ connection, ready: rightNetwork, net: packNetwork(), read: lookUp }),
    ...tradeReader({ connection, ready: rightNetwork, read: lookUp }),
    estimateSwap: async (need) => swapEstimate(need, await solUsd(), USDC_SWAP_COST),

    launchTerms: async () => { await rightNetwork(); return termsOf((await today()).rules, REAL_LAUNCH_COST) },

    async lookAt(mint): Promise<OutsideCoin | { refused: string }> {
      if (!isAddress(mint)) return { refused: 'That is not the address of a coin on Solana.' }
      await rightNetwork()
      const facts = readMint(await connection.getAccountInfo(key(mint)))
      if (!facts) return { refused: 'There is no coin with this address.' }
      const l = await live(mint, null)
      if (!l) return { refused: 'This coin was not launched on pump.fun.' }
      if (!isSol(l.curve.quote_mint)) return { refused: 'This coin does not trade against SOL. Only coins with a SOL pair work here.' }
      if (l.curve.is_mayhem_mode || l.pool?.is_mayhem_mode) return { refused: 'This coin uses the mayhem mode of pump.fun, which this site does not support.' }
      if (l.curve.is_cashback_coin || l.pool?.is_cashback_coin || l.curve.is_holder_reward || l.pool?.is_holder_reward) return { refused: 'This coin pays its fees back to traders or holders, which this site does not support.' }
      if (!isPlain(facts)) return { refused: 'Somebody can still make more of this coin, freeze it or take a part of each transfer, so this site does not use it.' }
      if (facts.decimals !== COIN_DECIMALS) return { refused: 'This coin is divided in another way than coins of pump.fun, so this site does not use it.' }
      const state = await stateOf(l)
      return {
        mint, pool: curveOf(l.mint).toBase58(), creator: l.pool?.coin_creator ?? l.curve.creator, name: l.words?.name ?? '', symbol: l.words?.symbol ?? '', uri: l.words?.uri ?? '',
        state, tokenProgram: facts.program.equals(COIN_PROGRAM) ? 'token2022' : 'classic',
      }
    },

    async prepareLaunch(input: LaunchInput): Promise<LaunchPrepared> {
      if (!isAddress(input.creator)) throw new ChainError('bad_wallet', 'Connect a Solana wallet first.')
      // Bytes and not letters: one emoji is four of them.
      if (Buffer.byteLength(input.name) > 32) throw new ChainError('bad_name', 'The coin name is too long for Solana. Keep it under 32 bytes.')
      if (Buffer.byteLength(input.symbol) > 10) throw new ChainError('bad_symbol', 'The ticker is too long for Solana. Keep it to 10 characters.')
      if (input.firstBuy < 0n || (input.firstBuy > 0n && !isAmount(input.firstBuy))) throw new ChainError('bad_amount', 'Enter a first buy of zero or more.')
      const creator = key(input.creator)
      mustWork('curve')
      await rightNetwork()
      const [t, balance] = await Promise.all([today(), quoteBalance(input.creator)])
      if (!t.launches) throw new ChainError('not_ready', 'pump.fun makes no new coins at the moment, so nobody can launch. Nothing was charged. Try again later.')
      const needed = input.firstBuy + REAL_LAUNCH_COST
      if (balance < needed) {
        throw new ChainError('low_balance', `Launching needs about ${sol(needed)} SOL (your first buy plus account rent). This wallet has ${sol(balance)} SOL.`)
      }
      const pair = Keypair.fromSecretKey((input.coin ?? newCoin()).secretKey), mint = pair.publicKey, address = mint.toBase58()
      const treasury = treasuryAddress(address), pool = curveOf(mint).toBase58()
      const words = { name: input.name, symbol: input.symbol, uri: metadataUriFor(input.metadataUri, address) }
      const steps = [createCoin(mint, creator, key(treasury), words)]
      let minOut = 0n, first: QuoteView | null = null
      if (input.firstBuy > 0n) {
        const q = first = quoteOf({ at: 'curve', curve: t.rules.start }, t.rules, 'buy', input.firstBuy, FIRST_BUY_SLIPPAGE_BPS, t.rules.firstSlotTax)
        if (q.fills) throw new ChainError('bad_amount', `The first buy has to stay under ${sol(endsOf(t.rules.start).full)} SOL: that already buys the whole curve.`)
        minOut = BigInt(q.minOut)
        if (minOut <= 0n) throw new ChainError('bad_amount', 'That first buy is too small. Enter more, or zero.')
        steps.push(openAccount(creator, creator, mint, COIN_PROGRAM), curveBuyIx({ mint, user: creator, program: COIN_PROGRAM, recipient: oneOf(t.curveRecipients) }, input.firstBuy, minOut))
      }
      // The key of the coin signs exactly once, so look at what it is about to sign, and not at what was meant.
      const made = readCreate({ program: steps[0]!.programId.toBase58(), accounts: steps[0]!.keys.map((k) => k.pubkey.toBase58()), data: steps[0]!.data })
      if (!made || made.creator !== treasury || made.mint !== address || made.payer !== input.creator || made.curve !== pool || made.name !== words.name || made.symbol !== words.symbol || made.uri !== words.uri) {
        throw new ChainError('mismatch', 'The launch could not be put together correctly, so it was not signed. Nothing was sent.')
      }
      const built = await build(creator, steps, UNITS.launch, [pair]), prepared = { mint: address, treasury, pool }
      const intent = createIntent({
        kind: 'launch', gameId: input.gameId, wallet: input.creator, ttlMs: 10 * 60_000,
        data: { ...prepared, ...words, firstBuy: input.firstBuy.toString(), minOut: minOut.toString(), tx: base64(built.tx), until: built.lastValidBlockHeight },
      })
      return { ...prepared, signable: { kind: 'transaction', base64: base64(built.tx), intent }, quoteTarget: endsOf(t.rules.start).full, firstBuy: first }
    },

    async openLaunch(id) {
      const { tx, until } = (getIntent(id)?.data ?? {}) as { tx?: string; until?: number }
      if (!tx || !until) return null
      if ((await connection.getBlockHeight('finalized')) > until) return null
      return { signable: { kind: 'transaction', base64: tx, intent: id }, fresh: (await connection.getBlockHeight('confirmed')) < until - TIME_TO_SIGN }
    },
    async rehearse(what, ref) {
      const t = await today()
      if (what === 'curve' && !t.launches) return { ok: false, step: 'a launch', why: 'pump.fun makes no new coins at the moment', changed: false }
      const once = async (): Promise<Rehearsed | null> => {
        const steps = what === 'curve' ? await rehearseCurve() : ref ? await rehearseReal(what, ref) : null
        if (!steps) return null
        await rightNetwork()
        // Without a word about its price, because the longest one just fits into a transaction. Solana allows 200,000 units for each step then.
        const message = new TransactionMessage({ payerKey: keeper, recentBlockhash: PublicKey.default.toBase58(), instructions: steps.map(([, i]) => i) }).compileToV0Message()
        const { value } = await connection.simulateTransaction(new VersionedTransaction(message), { sigVerify: false, replaceRecentBlockhash: true, commitment: 'confirmed' })
        return judge(value.err, value.logs ?? [], steps.map(([name]) => name), steps.map(([, i]) => i.programId.toBase58()))
      }
      const said = await once()
      if (!said || said.ok !== false) return said
      // The fees or receivers that were read may just be old. Only what fails with today's too has changed.
      settings = undefined
      return once()
    },
    keeper: async () => ({ address: keeper.toBase58(), lamports: await quoteBalance(keeper.toBase58()) }),

    async pool(ref) {
      const l = await live(ref.mint, ref.treasury)
      return l && stateOf(l)
    },

    async quote(ref, side, amountIn, slippageBps) {
      return quoteLive(await mustBeLive(ref), side, amountIn, slippageBps)
    },

    async prepareSwap(ref, owner, side, amountIn, slippageBps) {
      if (!isAddress(owner)) throw new ChainError('bad_wallet', 'Connect a Solana wallet first.')
      const l = await mustBeLive(ref), wallet = key(owner), place = marketOf(l).at
      mustWork(place)
      const quote = await quoteLive(l, side, amountIn, slippageBps)
      if (side === 'buy') {
        const balance = await quoteBalance(owner)
        if (balance < amountIn + SWAP_COST) throw new ChainError('low_balance', `This wallet has ${sol(balance)} SOL. Buying needs ${sol(amountIn)} SOL plus about ${sol(SWAP_COST)} for account rent and network fees.`)
      } else if (held(await connection.getAccountInfo(accountOf(l.mint, wallet, l.coin.program))) < amountIn) {
        // pump.fun only sells from the standard account of a wallet.
        throw new ChainError('low_balance', 'This wallet does not hold that many coins.')
      }
      const minOut = BigInt(quote.minOut), opens = place === 'pool' && !(await connection.getAccountInfo(solAccountOf(wallet)))
      const steps = await swapSteps(l, wallet, wallet, side, amountIn, minOut > 0n ? minOut : 1n, opens)
      const intent = createIntent({
        kind: 'swap', gameId: ref.gameId, wallet: owner, ttlMs: 5 * 60_000,
        data: { side, mint: ref.mint, pool: (place === 'curve' ? curveOf(l.mint) : poolOf(l.mint)).toBase58(), amountIn: amountIn.toString(), minOut: quote.minOut },
      })
      const built = await build(wallet, [...steps, memo(memoFor(intent))], UNITS.trade, [])
      return { signable: { kind: 'transaction', base64: base64(built.tx), intent }, quote }
    },

    async preparePurchase(ref, owner, coin, note) {
      if (!isAddress(owner)) throw new ChainError('bad_wallet', 'Connect a Solana wallet first.')
      if (!isAmount(coin)) throw new ChainError('bad_amount', 'This item has no price.')
      const mint = key(ref.mint), wallet = key(owner), treasury = key(ref.treasury), program = await programOf(ref.mint)
      const from = await connection.getTokenAccountsByOwner(wallet, { mint })
      // Spend from whichever account holds enough: not every wallet keeps coins in the default one.
      const source = from.value.find((a) => held(a.account) >= coin)?.pubkey
      if (!source) throw new ChainError('low_balance', 'This wallet does not hold enough coins for this item.')
      const intent = purchaseIntent(ref, owner, coin, treasury.toBase58(), note)
      const built = await build(wallet, [
        openAccount(wallet, treasury, mint, program),
        createTransferCheckedInstruction(source, mint, accountOf(mint, treasury, program), wallet, coin, COIN_DECIMALS, [], program),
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
        const message = signed.tx!.message, keys = message.staticAccountKeys.map((k) => k.toBase58())
        const memos = message.compiledInstructions.filter((i) => keys[i.programIdIndex] === MEMO_ADDRESS).map((i) => Buffer.from(i.data).toString('utf8'))
        // A launch carries the signature of the coin, so not one byte of it can be another.
        const ours = keys.slice(0, message.header.numRequiredSignatures).includes(intent.wallet) && (intent.kind === 'launch'
          ? Buffer.from(message.serialize()).equals(Buffer.from(VersionedTransaction.deserialize(Buffer.from(String(intent.data.tx), 'base64')).message.serialize()))
          : carries(memos, intent.id))
        if (!ours) throw new ChainError('mismatch', 'That transaction does not match this request, so it was not sent.')
        await rightNetwork()
        await broadcast(signed.raw)
      }
      const deadline = Date.now() + 50_000
      for (;;) {
        const s = await statusOf(signed.signature)
        if (settled(s)) {
          // pump.fun may have changed its fees or receivers since they were read.
          if (s!.err) { settings = undefined; throw new ChainError('failed', await whyFailed(signed.signature, s!.err)) }
          break
        }
        if (Date.now() > deadline) throw new ChainError('pending', 'That transaction has not landed yet. If your wallet shows it as confirmed, try again in a moment.')
        await sleep(900)
      }
      checkIntent(intent, await read(signed.signature))
      if (intent.kind === 'launch') {
        // What the coin itself says now, from its own account.
        const l = await live(String(intent.data.mint), String(intent.data.treasury))
        if (!l) throw new ChainError('pending', 'The coin landed but its curve is not visible yet. Try again in a moment.')
        if (l.road === 'lost' || !isSol(l.curve.quote_mint)) throw new ChainError('mismatch', 'That transaction does not match this request: its trading fees would go somewhere else.')
      }
      closeIntent(intent.id, signed.signature)
      return { signature: signed.signature }
    },

    async claimFees(ref, ask) {
      if (ref.origin === 'registered') return null
      const sent = `claim:${ref.gameId}`, kept = `claim-terms:${ref.gameId}`
      const prior = await recall(sent)
      if (prior) {
        // Landed but never written to the ledger: hand it back instead of claiming again.
        if (!get(`SELECT 1 FROM ledger WHERE ref = ? AND kind IN ('ops_fee','treasury_fee')`, prior.signature)) return claimResult(ref, prior.signature, prior.data as KeptTerms)
        dbTx(() => { kvDel(sent); kvDel(kept) })
      }
      const l = await mustBeLive(ref)
      if (l.road === 'lost') return null
      const treasury = key(ref.treasury), due = waiting(l), keep = await rent(0), has = l.treasury.lamports + (l.treasury.wrapped ?? 0n)
      const spare = has + due > keep ? has + due - keep : 0n
      // While payouts are held, a claim only passes on what it brings itself.
      const free = env().PAYOUTS_ENABLED && payoutsHeld() === null
      const least = ask.force ? 0 : MIN_CLAIM_USD / (await solUsd())
      const terms = dbTx((): KeptTerms | null => {
        const old = kvGet<KeptTerms>(kept)
        // The address can have been changed since. What was sent to the old one never landed, or it would have been recalled.
        if (old && BigInt(old.ops) <= (free ? spare : due < spare ? due : spare)) return { ...old, to: ops.toBase58() }
        if (old && !free) return null
        const income = due + (free ? ask.unsorted() : 0n)
        if (income <= 0n || Number(income) / 1e9 < least) return null
        const side = (old?.side as ClaimSide | undefined) ?? ask.side(), part = side === 'build' ? income : income / 2n
        const opsPart = part < spare ? part : spare
        if (opsPart <= 0n) return null
        // Before the first version everything goes on. What the wallet has to keep for itself waits, undivided, for the next claim.
        const fresh: KeptTerms = { id: old?.id ?? crypto.randomUUID(), side, income: String(side === 'build' ? opsPart : income), ops: String(opsPart), to: ops.toBase58() }
        kvSet(kept, fresh)
        return fresh
      })
      if (!terms) return null
      const give = BigInt(terms.ops)
      // Solana refuses to leave a wallet below its rent minimum, so an empty one waits for a big enough first claim.
      if ((await quoteBalance(terms.to)) + give < keep) return null
      const built = await build(keeper, [
        ...openPurse(treasury, l.treasury.wrapped), ...bringFees(l, keeper, treasury), SystemProgram.transfer({ fromPubkey: treasury, toPubkey: key(terms.to), lamports: give }), memo(MEMO + claimMemo(terms.id, terms.side as ClaimSide)),
      ], UNITS.claim, [keeperPair, treasuryPair(ref)])
      return claimResult(ref, await sendTracked(sent, built, terms), terms)
    },

    async spendable(ref) {
      const [p, keep] = await Promise.all([purse(ref), rent(0)]), has = p.lamports + (p.wrapped ?? 0n)
      return has > keep ? has - keep : 0n
    },

    async buyback(ref, quoteIn, id) {
      const terms = { quoteIn: quoteIn.toString() }
      const result = async (signature: string) => ({ signature, coinOut: coinDelta(await read(signature), ref.treasury, ref.mint) })
      const prior = await done('buyback', id, terms)
      if (prior) return result(prior.signature)
      mayPay()
      const l = await mustBeLive(ref), at = marketOf(l).at, treasury = key(ref.treasury)
      const quote = await quoteLive(l, 'buy', quoteIn, BUYBACK_SLIPPAGE_BPS), most = hardStopFor(quote.fees.totalBps)
      if (quote.priceImpact > most) throw new ChainError('too_big', `This purchase would move the price by ${(quote.priceImpact * 100).toFixed(1)}%. The limit is ${(most * 100).toFixed(1)}%, so use a smaller amount.`)
      if (quote.fills) throw new ChainError('too_big', 'The curve is almost full. Use a smaller amount.')
      const { first, opens } = await mustAfford(ref, quoteIn), volume = volumeOf(at, treasury)
      // pump.fun opens a small account for every trader. The keeper gives the rent, so a pot pays for coins and for nothing else.
      if (!(await connection.getAccountInfo(volume))) first.push(SystemProgram.transfer({ fromPubkey: keeper, toPubkey: treasury, lamports: await rent(await volumeSize(ref, at)) }))
      const steps = await swapSteps(l, treasury, keeper, 'buy', quoteIn, BigInt(quote.minOut), opens)
      // The keeper opened the account for wrapped SOL and gets its rent back.
      if (at === 'pool' && opens) steps.push(SystemProgram.transfer({ fromPubkey: treasury, toPubkey: keeper, lamports: await rent(AccountLayout.span) }))
      const built = await build(keeper, [...first, ...steps, memo(`${MEMO}buyback:${id}`)], UNITS.trade, [keeperPair, treasuryPair(ref)])
      return result(await sendTracked(`buyback:${id}`, built, terms))
    },

    async payReward(ref, to, coin, id) {
      if (!isAddress(to)) throw new ChainError('bad_wallet', 'The winner has no valid Solana address.')
      if (!isAmount(coin)) throw new ChainError('bad_amount', 'A reward must be above zero.')
      const terms = { to, coin: coin.toString(), mint: ref.mint }
      const prior = await done('reward', id, terms)
      if (prior) return { signature: prior.signature }
      mayPay()
      const mint = key(ref.mint), treasury = key(ref.treasury), winner = key(to), program = await programOf(ref.mint)
      if ((await coinBalance(ref.treasury, ref.mint)) < coin) throw new ChainError('low_balance', 'The game treasury does not hold enough coins for this reward.')
      const built = await build(keeper, [
        openAccount(keeper, winner, mint, program),
        createTransferCheckedInstruction(accountOf(mint, treasury, program), mint, accountOf(mint, winner, program), treasury, coin, COIN_DECIMALS, [], program),
        memo(`${MEMO}reward:${id}`),
      ], UNITS.reward, [keeperPair, treasuryPair(ref)])
      return { signature: await sendTracked(`reward:${id}`, built, terms) }
    },

    async burn(ref, coin, id) {
      if (!isAmount(coin)) throw new ChainError('bad_amount', 'There is nothing to burn.')
      const terms = { coin: coin.toString(), mint: ref.mint }, owner = ref.treasury
      const proven = async (signature: string) => {
        // Every change of this coin in the transaction: the treasury has less, and nobody has more.
        const moved = (await read(signature)).coins.filter((c) => c.mint === ref.mint && c.delta !== 0n)
        if (moved.length !== 1 || moved[0]!.owner !== owner || moved[0]!.delta !== -coin) throw new ChainError('mismatch', 'That transaction did not burn what it should have.')
        return { signature }
      }
      const prior = await done('burn', id, terms)
      if (prior) return proven(prior.signature)
      mayPay()
      const mint = key(ref.mint), treasury = key(owner), program = await programOf(ref.mint)
      if ((await coinBalance(owner, ref.mint)) < coin) throw new ChainError('low_balance', 'The game treasury does not hold that many coins.')
      const built = await build(keeper, [
        createBurnCheckedInstruction(accountOf(mint, treasury, program), mint, treasury, coin, COIN_DECIMALS, [], program), memo(`${MEMO}burn:${id}`),
      ], UNITS.burn, [keeperPair, treasuryPair(ref)])
      return proven(await sendTracked(`burn:${id}`, built, terms))
    },

    async fundBuild(ref, quote, id) {
      if (!isAmount(quote)) throw new ChainError('bad_amount', 'There is nothing to send.')
      const terms = { quote: quote.toString() }
      const proven = async (signature: string, to: string) => {
        const f = await read(signature)
        // Wrapped SOL that was unwrapped on the way was the treasury's before, and the rent of that account comes on top.
        if (f.lamports[to] !== quote || quoteDelta(f, ref.treasury) < -quote) throw new ChainError('mismatch', 'That transaction did not send what it should have.')
        return { signature }
      }
      const prior = await done('build', id, terms)
      // The address it went to, which may have been changed since.
      if (prior) return proven(prior.signature, prior.data.to!)
      mayPay()
      const { first } = await mustAfford(ref, quote)
      if ((await quoteBalance(ops.toBase58())) + quote < (await rent(0))) throw new ChainError('low_balance', 'The expenses address is still empty, and this is too little to open it.')
      const built = await build(keeper, [
        ...first, SystemProgram.transfer({ fromPubkey: key(ref.treasury), toPubkey: ops, lamports: quote }), memo(`${MEMO}build:${id}`),
      ], UNITS.build, [keeperPair, treasuryPair(ref)])
      return proven(await sendTracked(`build:${id}`, built, { ...terms, to: ops.toBase58() }), ops.toBase58())
    },

    async mentions(ref, since, deep) {
      await rightNetwork()
      const found = new Map<string, Mention & { slot: number }>()
      for (const list of deep ? (['wallet', 'coins'] as const) : (['wallet'] as const)) {
        const address = list === 'wallet' ? key(ref.treasury) : accountOf(key(ref.mint), key(ref.treasury), await programOf(ref.mint))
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
        out.push(...await Promise.all(signatures.slice(i, i + 5).map(async (signature) => {
          const f = await read(signature)
          if (f.failed) throw new ChainError('pending', 'The details of a transaction are not available yet. Try again in a minute.')
          return treasuryTx(ref, ops.toBase58(), f)
        })))
      }
      return out
    },
  }
  return adapter
}

/**
 * Plain and wrapped SOL together. Only the one account for wrapped SOL that payments use counts: a stranger can open more of
 * them for a treasury and have its fees paid out there. The treasury's key can still fetch that by hand.
 */
export function quoteDelta(f: Pick<TxFacts, 'lamports' | 'coins'>, owner: string): bigint {
  const wrapped = solAccountOf(key(owner)).toBase58()
  return (f.lamports[owner] ?? 0n) + coinDelta({ coins: f.coins.filter((c) => c.account === wrapped) }, owner, SOL.toBase58())
}

/** One transaction from the treasury's side. */
export function treasuryTx(ref: Pick<GameRef, 'mint' | 'treasury'>, ops: string, f: TxFacts): TreasuryTx {
  const quote = quoteDelta(f, ref.treasury), coin = coinDelta(f, ref.treasury, ref.mint)
  // Anybody can name a treasury in a transaction of a kind that does not exist yet. As long as it moved nothing of ours, that
  // must not hold up the books. One that did is not guessed at.
  if (f.strange && (quote !== 0n || coin !== 0n || f.signers.includes(ref.treasury))) throw new ChainError('unknown_version', 'A transaction with this treasury is of a kind that this version of the site cannot read yet. Payouts wait until it can.')
  const others = new Map<string, bigint>()
  for (const c of f.coins) if (c.mint === ref.mint && c.owner !== ref.treasury) others.set(c.owner, (others.get(c.owner) ?? 0n) + c.delta)
  const note = f.memos.find((m) => m.startsWith(MEMO))?.slice(MEMO.length) ?? null, signed = f.signers.includes(ref.treasury), claim = signed ? claimOf(note) : null
  const said = collectedFor(ref.treasury, eventsIn(f.inner)), came = quote > 0n ? quote : 0n
  // OPS_WALLET may have been another one when this claim was sent. Nobody else gains anything in a claim, so it is whoever got the most.
  const most = () => Object.entries(f.lamports).reduce((n, [to, got]) => (to !== ref.treasury && got > n ? got : n), 0n)
  return {
    // Without the treasury's signature nothing leaves it, so more than what came was not collected, whatever an event says.
    signature: f.signature, signed, memo: note, quote, collected: signed || said < came ? said : came, claim, coin, ops: f.lamports[ops] || (claim ? most() : 0n),
    others: [...others].filter(([, n]) => n !== 0n).map(([wallet, n]) => ({ wallet, coin: n })),
  }
}
