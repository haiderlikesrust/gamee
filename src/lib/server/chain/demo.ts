import { randomBytes } from 'node:crypto'
import BN from 'bn.js'
import bs58 from 'bs58'
import { MigrationOption, getMigrationBaseToken, getMigrationThresholdPrice, type ConfigParameters, type QuotePoolConfig } from '@meteora-ag/dynamic-bonding-curve-sdk'
import { getFeeMode, getSwapResultFromExactInput, getSwapResultFromPartialInput } from '@meteora-ag/dynamic-bonding-curve-sdk/math'
import { COIN_DECIMALS, type QuoteView } from '../../types'
import { all, get, kvGet, kvSet, run, tx } from '../db'
import { assertAlone, assertPromise, finish, foreignIntent, isForeign, keepForeign, keepSignature, savedState, swapEstimate, usdcFor } from './foreign'
import type { TreasuryTx } from './history'
import { mayLeaveTreasury, type FullAdapter } from './index'
import { ChainError, closeIntent, createIntent, getIntent, type Intent } from './intents'
import { isAddress, newCoin, opsAddress, treasuryAddress } from './keys'
import { MAX_BUYBACK_IMPACT, MIN_CLAIM_USD, assertTrade, big, bn, curveConfig, curveSettings, impactOf, metadataUriFor, priceFromSqrt, purchaseIntent, purchaseMemo } from './meteora'
import { solUsd } from './price'
import type { ChainTrade, TradeMark } from './trades'
import type { ClaimResult, GameRef } from './types'

// A pretend chain in SQLite. Trades use Meteora's own curve math with the same
// settings as the real thing, so prices, fees and bonding match. No network,
// no real coins, and every wallet starts with 100 play SOL.

const SOL = 'SOL'
/** Pretend USDC. Wallets start without any, so the swap can be seen too. */
const USDC = 'USDC'
/** Where pretend USDC goes when a demo pack is opened. */
const PACK_SHOP = 'demo-pack-shop'
const START_BALANCE = 100_000_000_000n
/** Shown for a first buy and for a trade. */
const NOT_ENOUGH_SOL = 'This demo wallet does not hold that much SOL. Enter a smaller amount.'
/** Meteora keeps a fifth of every fee, before and after bonding. */
const PROTOCOL_PERCENT = 20n

/** Every amount is a decimal string, because JSON has no big integers. */
export interface DemoPool {
  pool: string
  config: string
  curve: { sqrtStartPrice: string; quoteTarget: string; baseFee: { cliffFeeNumerator: string; firstFactor: number; secondFactor: string; thirdFactor: string; baseFeeMode: number }; points: { sqrtPrice: string; liquidity: string }[] }
  feeBps: number
  sqrtPrice: string
  quoteReserve: string
  opsFees: string
  treasuryFees: string
  totalFees: string
  /** Set once bonded: the constant product pool that took over. */
  damm: { address: string; coin: string; quote: string } | null
  /** What a real chain remembers about a launch. Coins from before this was kept have none. */
  launch?: { wallet: string; signature: string; at: number; name: string; symbol: string; uri: string; treasury: string }
}

export interface DemoTrade {
  /** What the trader pays and receives, in base units. */
  paid: bigint
  received: bigint
  fee: bigint
  spot: number
  impact: number
  next: DemoPool
}

export function newDemoPool(params: ConfigParameters, feeBps: number): DemoPool {
  const { baseFee } = params.poolFees
  return {
    pool: randomAddress(), config: randomAddress(), feeBps,
    curve: {
      sqrtStartPrice: params.sqrtStartPrice.toString(), quoteTarget: params.migrationQuoteThreshold.toString(),
      baseFee: { cliffFeeNumerator: baseFee.cliffFeeNumerator.toString(), firstFactor: baseFee.firstFactor, secondFactor: baseFee.secondFactor.toString(), thirdFactor: baseFee.thirdFactor.toString(), baseFeeMode: baseFee.baseFeeMode },
      points: params.curve.map((p) => ({ sqrtPrice: p.sqrtPrice.toString(), liquidity: p.liquidity.toString() })),
    },
    sqrtPrice: params.sqrtStartPrice.toString(), quoteReserve: '0', opsFees: '0', treasuryFees: '0', totalFees: '0', damm: null,
  }
}

function quoteConfig(p: DemoPool): QuotePoolConfig {
  const curve = p.curve.points.map((c) => ({ sqrtPrice: new BN(c.sqrtPrice), liquidity: new BN(c.liquidity) }))
  const sqrtStartPrice = new BN(p.curve.sqrtStartPrice)
  const migrationQuoteThreshold = new BN(p.curve.quoteTarget)
  const f = p.curve.baseFee
  return {
    poolFees: {
      baseFee: { cliffFeeNumerator: new BN(f.cliffFeeNumerator), firstFactor: f.firstFactor, secondFactor: new BN(f.secondFactor), thirdFactor: new BN(f.thirdFactor), baseFeeMode: f.baseFeeMode },
      dynamicFee: { initialized: 0, binStep: 0, variableFeeControl: 0 },
    },
    collectFeeMode: 0, sqrtStartPrice, migrationQuoteThreshold, migrationSqrtPrice: getMigrationThresholdPrice(migrationQuoteThreshold, sqrtStartPrice, curve),
    curve, enableFirstSwapWithMinFee: 0, quoteTokenFlag: 0, transferFeeFlag: 0, transferFeeBasisPoints: 0,
  }
}

export const demoPrice = (p: DemoPool) =>
  p.damm ? (Number(p.damm.quote) / 1e9) / (Number(p.damm.coin) / 10 ** COIN_DECIMALS) : priceFromSqrt(new BN(p.sqrtPrice))

function addFee(p: DemoPool, trading: bigint, protocol: bigint): Pick<DemoPool, 'opsFees' | 'treasuryFees' | 'totalFees'> {
  // The program rounds the creator's half down and leaves the odd lamport with the partner.
  const treasury = trading / 2n
  return {
    opsFees: String(BigInt(p.opsFees) + trading - treasury),
    treasuryFees: String(BigInt(p.treasuryFees) + treasury),
    totalFees: String(BigInt(p.totalFees) + trading + protocol),
  }
}

/** Works out one trade without touching anything. The caller stores `next`. */
export function demoTrade(p: DemoPool, side: 'buy' | 'sell', amountIn: bigint): DemoTrade {
  const spot = demoPrice(p)
  if (p.damm) return dammTrade(p, p.damm, side, amountIn, spot)

  const config = quoteConfig(p)
  const pool = { poolState: { sqrtPrice: new BN(p.sqrtPrice), quoteReserve: new BN(p.quoteReserve), activationPoint: new BN(0), hasSwap: 1, volatilityTracker: { volatilityAccumulator: new BN(0) } } }
  const direction = side === 'buy' ? 1 : 0
  // Like the real swap: the last buy fills what is left of the curve and keeps the change.
  const swap = side === 'buy' ? getSwapResultFromPartialInput : getSwapResultFromExactInput
  const r = swap(pool, config, bn(amountIn), getFeeMode(0, direction, false), direction, new BN(0), false)
  const paid = big(r.includedFeeInputAmount)
  const received = big(r.outputAmount)
  if (paid <= 0n || received <= 0n) throw new ChainError('bad_amount', 'That amount is too small to trade.')
  const trading = big(r.tradingFee)
  const protocol = big(r.protocolFee)
  const fee = trading + protocol
  const reserve = BigInt(p.quoteReserve) + (side === 'buy' ? big(r.excludedFeeInputAmount) : -(received + fee))
  const next: DemoPool = { ...p, sqrtPrice: r.nextSqrtPrice.toString(), quoteReserve: String(reserve), ...addFee(p, trading, protocol) }
  const target = BigInt(p.curve.quoteTarget)
  if (reserve >= target) {
    const coin = getMigrationBaseToken(bn(target), config.migrationSqrtPrice, MigrationOption.MET_DAMM_V2)
    next.damm = { address: randomAddress(), coin: coin.toString(), quote: String(target) }
  }
  const impact = side === 'buy' ? impactOf('buy', spot, paid - fee, received) : impactOf('sell', spot, received + fee, amountIn)
  return { paid, received, fee, spot, impact, next }
}

function dammTrade(p: DemoPool, d: NonNullable<DemoPool['damm']>, side: 'buy' | 'sell', amountIn: bigint, spot: number): DemoTrade {
  const coin = BigInt(d.coin)
  const quote = BigInt(d.quote)
  const feeOn = (amount: bigint) => (amount * BigInt(p.feeBps) + 9_999n) / 10_000n
  const gross = side === 'buy' ? amountIn : (quote * amountIn) / (coin + amountIn)
  const fee = feeOn(gross)
  const net = gross - fee
  const received = side === 'buy' ? (coin * net) / (quote + net) : net
  if (net <= 0n || received <= 0n) throw new ChainError('bad_amount', 'That amount is too small to trade.')
  const protocol = (fee * PROTOCOL_PERCENT) / 100n
  return {
    paid: amountIn, received, fee, spot,
    impact: side === 'buy' ? impactOf('buy', spot, net, received) : impactOf('sell', spot, gross, amountIn),
    next: {
      ...p, ...addFee(p, fee - protocol, protocol),
      damm: side === 'buy'
        ? { ...d, coin: String(coin - received), quote: String(quote + net) }
        : { ...d, coin: String(coin + amountIn), quote: String(quote - gross) },
    },
  }
}

const randomAddress = () => bs58.encode(randomBytes(32))

// ---- Balances and pools. Writers must be inside tx(). ----------------------------

function balance(owner: string, mint: string): bigint {
  const row = get<{ amount: string }>('SELECT amount FROM demo_balances WHERE owner = ? AND mint = ?', owner, mint)
  if (row) return BigInt(row.amount)
  // Game treasuries get a row at launch. Only people get play money.
  return mint === SOL && owner !== opsAddress() ? START_BALANCE : 0n
}

function move(owner: string, mint: string, delta: bigint) {
  const left = balance(owner, mint) + delta
  if (left < 0n) throw new ChainError('low_balance', mint === SOL || mint === USDC ? `There is not enough ${mint} in this wallet.` : 'There are not enough coins in this wallet.')
  run('INSERT INTO demo_balances(owner, mint, amount) VALUES(?,?,?) ON CONFLICT(owner, mint) DO UPDATE SET amount = excluded.amount', owner, mint, String(left))
}

function stored(mint: string): DemoPool | undefined {
  const row = get<{ state: string }>('SELECT state FROM demo_pools WHERE mint = ?', mint)
  return row ? (JSON.parse(row.state) as DemoPool) : undefined
}

function mustExist(mint: string): DemoPool {
  const p = stored(mint)
  if (!p) throw new ChainError('no_pool', 'This demo coin does not exist yet.')
  return p
}

const save = (mint: string, p: DemoPool) =>
  run('INSERT INTO demo_pools(mint, state) VALUES(?,?) ON CONFLICT(mint) DO UPDATE SET state = excluded.state', mint, JSON.stringify(p))

/** Remembers what touched a treasury, like the chain does for every address. */
function remember(treasury: string, t: Pick<TreasuryTx, 'signature' | 'signed' | 'memo'> & Partial<TreasuryTx>) {
  const tx = { quote: String(t.quote ?? 0n), coin: String(t.coin ?? 0n), ops: String(t.ops ?? 0n), others: (t.others ?? []).map((o) => ({ wallet: o.wallet, coin: String(o.coin) })), signed: t.signed, memo: t.memo }
  run('INSERT INTO demo_txs(treasury, signature, tx, at) VALUES(?,?,?,?)', treasury, t.signature, JSON.stringify(tx), Date.now())
}

/**
 * Somebody sends play money from one wallet to another with a wallet app, past this site. Both ends may be treasuries.
 * memo: only for our own tools, without the "ploot:" in front.
 */
export function demoSend(mint: string, from: string, to: string, what: { quote?: bigint; coin?: bigint }, memo: string | null = null): string {
  const [quote, coin] = [what.quote ?? 0n, what.coin ?? 0n]
  const signature = `demo-sent:${randomAddress()}`
  tx(() => {
    for (const [m, amount] of [[SOL, quote], [mint, coin]] as const) if (amount > 0n) { move(from, m, -amount); move(to, m, amount) }
    remember(from, { signature, signed: true, memo, quote: -quote, coin: -coin, others: coin ? [{ wallet: to, coin }] : [] })
    remember(to, { signature, signed: false, memo, quote, coin, others: coin ? [{ wallet: from, coin: -coin }] : [] })
  })
  return signature
}

/** Trades for real, at whatever the price is now, or throws and changes nothing. */
function execute(mint: string, owner: string, side: 'buy' | 'sell', amountIn: bigint, minOut: bigint): DemoTrade {
  const t = demoTrade(mustExist(mint), side, amountIn)
  if (t.received < minOut) throw new ChainError('failed', 'The price moved past your slippage limit, so nothing was traded. Try again.')
  move(owner, side === 'buy' ? SOL : mint, -t.paid)
  move(owner, side === 'buy' ? mint : SOL, t.received)
  save(mint, t.next)
  // Like the event that every real swap leaves behind.
  const volume = side === 'buy' ? t.paid : t.received + t.fee
  run('INSERT INTO demo_trades(mint, price, volume, fee, at) VALUES(?,?,?,?,?)', mint, demoPrice(t.next), String(volume), String(t.fee), Date.now())
  return t
}

/** Somebody trades with another app, past this site. The most that fits: nobody spends more than they hold. */
export function demoSwap(mint: string, owner: string, side: 'buy' | 'sell', amountIn: bigint): void {
  tx(() => {
    const held = balance(owner, side === 'buy' ? SOL : mint)
    execute(mint, owner, side, amountIn < held ? amountIn : held, 0n)
  })
}

function apply(intent: Intent) {
  const d = intent.data as Record<string, string>
  if (intent.kind === 'launch') {
    const pool = intent.data.state as DemoPool
    if (stored(d.mint!)) throw new ChainError('intent_closed', 'This coin already exists.')
    save(d.mint!, { ...pool, launch: { wallet: intent.wallet, signature: `demo:${intent.id}`, at: Date.now(), name: d.name!, symbol: d.symbol!, uri: d.uri!, treasury: d.treasury! } })
    move(d.treasury!, SOL, -balance(d.treasury!, SOL))
    if (BigInt(d.firstBuy!) > 0n) execute(d.mint!, intent.wallet, 'buy', BigInt(d.firstBuy!), BigInt(d.minOut!))
  } else if (intent.kind === 'swap') {
    execute(d.mint!, intent.wallet, d.side === 'sell' ? 'sell' : 'buy', BigInt(d.amountIn!), BigInt(d.minOut!))
  } else if (intent.kind === 'purchase') {
    mustExist(d.mint!)
    const coin = BigInt(d.coin!)
    move(intent.wallet, d.mint!, -coin)
    move(d.treasury!, d.mint!, coin)
    remember(d.treasury!, { signature: `demo:${intent.id}`, signed: false, memo: purchaseMemo(intent.id), coin, others: [{ wallet: intent.wallet, coin: -coin }] })
  } else {
    throw new ChainError('mismatch', 'Unknown request type.')
  }
}

interface Recorded extends Record<string, string> { signature: string }

/**
 * Does something once per id. A repeat gets the first answer, and other terms under a known id are refused.
 * act moves the money and says what the treasury has more or less of.
 */
function once(kind: string, id: string, treasury: string, terms: Record<string, string>, act: () => Partial<TreasuryTx> & { more?: Record<string, string> }): Recorded {
  const key = `${kind}:${id}`
  return tx(() => {
    const prior = kvGet<Recorded>(key)
    if (prior) {
      if (Object.keys(terms).some((k) => prior[k] !== terms[k])) throw new ChainError('mismatch', 'This was already done with different terms.')
      return prior
    }
    // After looking for the first one: what was sent before payouts were stopped still has to be booked.
    mayLeaveTreasury()
    const signature = `demo-${kind}:${id}`
    const { more, ...did } = act()
    remember(treasury, { signature, signed: true, memo: `${kind}:${id}`, ...did })
    const out: Recorded = { signature, ...terms, ...more }
    kvSet(key, out)
    return out
  })
}

export function demoAdapter(): FullAdapter {
  async function quote(ref: GameRef, side: 'buy' | 'sell', amountIn: bigint, slippageBps: number): Promise<QuoteView> {
    assertTrade(amountIn, slippageBps)
    const t = demoTrade(mustExist(ref.mint), side, amountIn)
    return {
      side, amountIn: String(t.paid), amountOut: String(t.received), minOut: String((t.received * BigInt(10_000 - slippageBps)) / 10_000n), feeQuote: String(t.fee),
      priceImpact: t.impact,
    }
  }
  const wallet = (address: string) => {
    if (!isAddress(address)) throw new ChainError('bad_wallet', 'Connect a wallet first.')
  }

  return {
    mode: 'demo',
    solUsd,
    time: async () => Date.now(),
    treasuryAddress,
    opsAddress,
    quote,
    coinBalance: async (owner, mint) => balance(owner, mint),
    // Play money has no accounts and no rent.
    opensAccount: async () => false,
    quoteBalance: async (owner) => balance(owner, SOL),
    usdcBalance: async (owner) => balance(owner, USDC),
    // Invented cards live in the pack orders. They are on no chain, so there is nothing to read here.
    cards: async () => ({ cards: [], complete: true }),
    gotCard: async () => null,
    received: async () => null,
    estimateSwap: async (need) => swapEstimate(need, await solUsd(), 0n),

    async prepareForeign(r) {
      assertPromise(r)
      // A demo must never pass on something real.
      if (r.transaction !== null) throw new ChainError('mismatch', 'Demo mode has no real transactions.')
      const { wallet: owner, promise: p } = r
      assertAlone(owner, r.order, p.step)
      const [mint, amount] = p.step === 'pay' ? [USDC, p.usdc] : [SOL, p.solIn]
      if (balance(owner, mint) < amount) throw new ChainError('low_balance', `This demo wallet does not hold enough ${mint}.`)
      const moves = p.step === 'pay' ? { sol: 0n, usdc: -p.usdc } : { sol: -p.solIn, usdc: usdcFor(p.solIn, await solUsd()) }
      return { signable: { kind: 'demo', intent: keepForeign(r) }, moves }
    },

    async acceptForeign(id, given) {
      if (given !== `demo:${id}`) throw new ChainError('bad_signature', 'That is not the signature for this demo request.')
      const price = await solUsd()
      // The balances move in the same step that closes the request, so a repeat changes nothing.
      return tx(() => {
        const before = foreignIntent(id)
        if (before.data.signed || before.status === 'done') return savedState(before)
        keepSignature(id, given, given)
        const { wallet: owner, data: { step, terms: t } } = before
        if (step === 'pay') {
          move(owner, USDC, -BigInt(t.usdc!))
          move(PACK_SHOP, USDC, BigInt(t.usdc!))
          return finish(id, 'landed', { txid: given, moved: { sol: 0n, usdc: -BigInt(t.usdc!) } })
        }
        const paid = BigInt(t.solIn!)
        const got = usdcFor(paid, price)
        if (got < BigInt(t.usdcMin!)) return finish(id, 'failed', { txid: given, why: 'The price moved, so nothing was swapped. Ask for a new offer.' })
        move(owner, SOL, -paid)
        move(owner, USDC, got)
        return finish(id, 'landed', { txid: given, moved: { sol: -paid, usdc: got } })
      })
    },

    async foreignState(id) {
      const i = foreignIntent(id)
      return i.data.final || i.expiresAt > Date.now() ? savedState(i) : finish(id, 'expired')
    },

    async prepareLaunch(input) {
      wallet(input.creator)
      if (input.firstBuy < 0n) throw new ChainError('bad_amount', 'Enter a first buy of zero or more.')
      if (balance(input.creator, SOL) < input.firstBuy) throw new ChainError('low_balance', NOT_ENOUGH_SOL)
      const settings = curveSettings()
      const params = curveConfig(await solUsd(), settings)
      const { mint } = input.coin ?? newCoin()
      const uri = metadataUriFor(input.metadataUri, mint)
      const state = newDemoPool(params, settings.feeBps)
      let minOut = 0n
      if (input.firstBuy > 0n) {
        const t = demoTrade(state, 'buy', input.firstBuy)
        if (t.paid !== input.firstBuy) throw new ChainError('bad_amount', `The first buy can be at most ${(Number(t.paid) / 1e9).toFixed(2)} SOL: that already buys the whole curve.`)
        minOut = (t.received * 99n) / 100n
      }
      const prepared = { mint, treasury: treasuryAddress(mint), pool: state.pool, config: state.config }
      kvSet(`fee-bps:${state.config}`, settings.feeBps)
      const intent = createIntent({
        kind: 'launch', gameId: input.gameId, wallet: input.creator, ttlMs: 10 * 60_000,
        data: { ...prepared, name: input.name, symbol: input.symbol, uri, firstBuy: String(input.firstBuy), minOut: String(minOut), state },
      })
      return { ...prepared, signable: { kind: 'demo', intent }, quoteTarget: BigInt(state.curve.quoteTarget) }
    },
    async openLaunch(id) {
      const i = getIntent(id)
      return i?.status === 'open' && i.expiresAt > Date.now() ? { signable: { kind: 'demo', intent: id }, fresh: true } : null
    },
    async keeper() { return null },
    async readyToLaunch() {},

    async pool(ref) {
      const p = stored(ref.mint)
      if (!p) return null
      return {
        priceQuote: demoPrice(p), startPrice: priceFromSqrt(new BN(p.curve.sqrtStartPrice)), bondPrice: priceFromSqrt(quoteConfig(p).migrationSqrtPrice as BN),
        quoteRaised: p.damm ? BigInt(p.curve.quoteTarget) : BigInt(p.quoteReserve), quoteTarget: BigInt(p.curve.quoteTarget),
        graduated: p.damm !== null, dammPool: p.damm?.address ?? null, totalFeesQuote: BigInt(p.totalFees),
        claimableOps: BigInt(p.opsFees), claimableTreasury: BigInt(p.treasuryFees),
      }
    },

    async prepareSwap(ref, owner, side, amountIn, slippageBps) {
      wallet(owner)
      const q = await quote(ref, side, amountIn, slippageBps)
      if (balance(owner, side === 'buy' ? SOL : ref.mint) < BigInt(q.amountIn)) {
        throw new ChainError('low_balance', side === 'buy' ? NOT_ENOUGH_SOL : 'This wallet does not hold that many coins.')
      }
      const intent = createIntent({
        kind: 'swap', gameId: ref.gameId, wallet: owner, ttlMs: 5 * 60_000,
        data: { side, mint: ref.mint, pool: ref.pool, amountIn: q.amountIn, minOut: q.minOut },
      })
      return { signable: { kind: 'demo', intent }, quote: q }
    },

    async preparePurchase(ref, owner, coin, note) {
      wallet(owner)
      if (coin <= 0n) throw new ChainError('bad_amount', 'This item has no price.')
      if (balance(owner, ref.mint) < coin) throw new ChainError('low_balance', 'This wallet does not hold enough coins for this item.')
      return { kind: 'demo', intent: purchaseIntent(ref, owner, coin, ref.treasury, note) }
    },

    async settle(intentId, signature) {
      if (signature !== `demo:${intentId}`) throw new ChainError('bad_signature', 'That is not the signature for this demo request.')
      // One transaction: the intent closes and the coins move together, or neither happens.
      tx(() => {
        const intent = getIntent(intentId)
        if (!intent || isForeign(intent.kind)) throw new ChainError('intent_missing', 'We could not find that request. Start again.')
        if (intent.status === 'open' && intent.expiresAt < Date.now()) throw new ChainError('expired', 'This request expired before it was confirmed. Start again.')
        if (closeIntent(intentId, signature)) apply(intent)
      })
      return { signature }
    },

    async claimFees(ref, opts = {}) {
      const price = await solUsd()
      const key = `claim:${ref.gameId}`
      return tx((): ClaimResult | null => {
        const prior = kvGet<Recorded>(key)
        // Paid out but never written to the ledger (a crash in between): hand it back again.
        if (prior && !get(`SELECT 1 FROM ledger WHERE ref = ? AND kind IN ('ops_fee','treasury_fee')`, prior.signature)) {
          return { signature: prior.signature, ops: BigInt(prior.ops!), treasury: BigInt(prior.treasury!) }
        }
        const p = mustExist(ref.mint)
        const ops = BigInt(p.opsFees)
        const treasury = BigInt(p.treasuryFees)
        if (ops <= 0n || treasury <= 0n) return null
        if (!opts.force && (Number(ops + treasury) / 1e9) * price < MIN_CLAIM_USD) return null
        const signature = `demo-claim:${randomAddress()}`
        move(opsAddress(), SOL, ops)
        move(ref.treasury, SOL, treasury)
        save(ref.mint, { ...p, opsFees: '0', treasuryFees: '0' })
        kvSet(key, { signature, ops: String(ops), treasury: String(treasury) } satisfies Recorded)
        remember(ref.treasury, { signature, signed: true, memo: null, quote: treasury, ops })
        return { signature, ops, treasury }
      })
    },

    spendable: async (ref) => balance(ref.treasury, SOL),

    async buyback(ref, quoteIn, id) {
      if (quoteIn <= 0n) throw new ChainError('bad_amount', 'Enter an amount above zero.')
      const r = once('buyback', id, ref.treasury, { quoteIn: String(quoteIn), mint: ref.mint }, () => {
        const preview = demoTrade(mustExist(ref.mint), 'buy', quoteIn)
        if (preview.paid !== quoteIn) throw new ChainError('too_big', 'There is not that much left on the curve. Use a smaller amount.')
        if (preview.impact > MAX_BUYBACK_IMPACT) throw new ChainError('too_big', `This purchase would move the price by ${(preview.impact * 100).toFixed(1)}%. The limit is 5%, so use a smaller amount.`)
        const { received } = execute(ref.mint, ref.treasury, 'buy', quoteIn, preview.received)
        return { quote: -quoteIn, coin: received, more: { coinOut: String(received) } }
      })
      return { signature: r.signature, coinOut: BigInt(r.coinOut!) }
    },

    async payReward(ref, to, coin, id) {
      wallet(to)
      if (coin <= 0n) throw new ChainError('bad_amount', 'A reward must be above zero.')
      const { signature } = once('reward', id, ref.treasury, { to, coin: String(coin), mint: ref.mint }, () => {
        mustExist(ref.mint)
        move(ref.treasury, ref.mint, -coin)
        move(to, ref.mint, coin)
        return { coin: -coin, others: [{ wallet: to, coin }] }
      })
      return { signature }
    },

    async burn(ref, coin, id) {
      if (coin <= 0n) throw new ChainError('bad_amount', 'There is nothing to burn.')
      const { signature } = once('burn', id, ref.treasury, { coin: String(coin), mint: ref.mint }, () => {
        mustExist(ref.mint)
        move(ref.treasury, ref.mint, -coin)
        return { coin: -coin }
      })
      return { signature }
    },

    async fundBuild(ref, quote, id) {
      if (quote <= 0n) throw new ChainError('bad_amount', 'There is nothing to send.')
      const { signature } = once('build', id, ref.treasury, { quote: String(quote) }, () => {
        move(ref.treasury, SOL, -quote)
        move(opsAddress(), SOL, quote)
        return { quote: -quote, ops: quote }
      })
      return { signature }
    },

    async mentions(ref, since) {
      const from = since.wallet ? get<{ id: number }>('SELECT id FROM demo_txs WHERE treasury = ? AND signature = ?', ref.treasury, since.wallet)?.id ?? 0 : 0
      return all<{ signature: string; at: number }>('SELECT signature, at FROM demo_txs WHERE treasury = ? AND id > ? ORDER BY id', ref.treasury, from)
        .map((t) => ({ ...t, final: true, in: ['wallet', 'coins'] }))
    },

    async readTreasury(ref, signatures) {
      return signatures.map((signature) => {
        const r = get<{ tx: string }>('SELECT tx FROM demo_txs WHERE treasury = ? AND signature = ?', ref.treasury, signature)
        if (!r) throw new ChainError('pending', 'This demo transaction does not exist.')
        const t = JSON.parse(r.tx) as { signed: boolean; memo: string | null; quote: string; coin: string; ops: string; others: { wallet: string; coin: string }[] }
        return { signature, signed: t.signed, memo: t.memo, quote: BigInt(t.quote), coin: BigInt(t.coin), ops: BigInt(t.ops), others: t.others.map((o) => ({ wallet: o.wallet, coin: BigInt(o.coin) })) }
      })
    },

    async newTrades(ref, from) {
      const list = all<{ id: number; at: number }>('SELECT id, at FROM demo_trades WHERE mint = ? AND id > ? ORDER BY id', ref.mint, from.slot)
      return { marks: list.map((t): TradeMark => ({ signature: String(t.id), slot: t.id, at: t.at, pool: ref.pool })), whole: true }
    },

    async readTrades(_ref, marks) {
      return marks.map((m): ChainTrade[] => {
        const t = get<{ price: number; volume: string; fee: string; at: number }>('SELECT price, volume, fee, at FROM demo_trades WHERE id = ?', m.slot)!
        return [{ price: t.price, volume: BigInt(t.volume), fee: BigInt(t.fee), at: t.at }]
      })
    },

    // Demo pools bond inside the trade that fills them.
    graduate: async () => false,
  }
}
