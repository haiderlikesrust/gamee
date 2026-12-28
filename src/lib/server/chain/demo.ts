import { randomBytes } from 'node:crypto'
import bs58 from 'bs58'
import type { QuoteView } from '../../types'
import { all, get, kvGet, kvSet, run, tx } from '../db'
import { MIN_CLAIM_USD, MOVING, assertTrade, metadataUriFor, purchaseIntent, purchaseMemo } from './facts'
import { assertAlone, assertPromise, finish, foreignIntent, isForeign, keepForeign, keepSignature, savedState, swapEstimate, usdcFor } from './foreign'
import { claimMemo, claimOf, type TreasuryTx } from './history'
import { mayLeaveTreasury, type FullAdapter } from './index'
import { ChainError, closeIntent, createIntent, getIntent, type Intent } from './intents'
import { isAddress, newCoin, opsAddress, treasuryAddress } from './keys'
import { solUsd } from './price'
import { SEEN_RULES as RULES, asFeeRate, curveBuy, curveSell, endsOf, feesOf, hardStopFor, poolBuy, poolSell, priceOf, quoteOf, ratesOf, spotOf, type Curve, type Market, type Part } from './pump-math'
import { termsOf } from './settings'
import { payoutsHeld } from '../stops'
import type { ChainTrade, Reserves, TradeMark } from './trades'
import type { ClaimResult, ClaimSide, GameRef, PoolState } from './types'

// A pretend chain in SQLite. Trades use the same math as the real thing, with the rules pump.fun had on 28 Dec 2026, so
// prices, fees and the move to the open market match. No network, no real coins, and every wallet starts with 100 play SOL.

const SOL = 'SOL'
/** Pretend USDC. Wallets start without any, so the swap can be seen too. */
const USDC = 'USDC'
/** Where pretend USDC goes when a demo pack is opened. */
const PACK_SHOP = 'demo-pack-shop'
const START_BALANCE = 100_000_000_000n
/** Shown for a first buy and for a trade. */
const NOT_ENOUGH_SOL = 'This demo wallet does not hold that much SOL. Enter a smaller amount.'
/** Whole units as text, because JSON has no big integers. */
type InText<T> = { [K in keyof T]: string }

export interface DemoPool {
  /** The curve. */
  pool: string
  curve: InText<Curve>
  /** The pool on the open market, once it has moved. virtual: the part of the SOL that is not really there. */
  amm: { address: string; base: string; quote: string; virtual: string } | null
  /** Creator fees that nobody has collected yet, in both places. */
  waiting: { curve: string; pool: string }
  /** Coins that were taken out of the supply. */
  burned: string
  /** What a real chain remembers about a launch. treasury: the wallet that earns the creator fees. */
  launch?: { wallet: string; signature: string; at: number; name: string; symbol: string; uri: string; treasury: string }
}

export interface DemoTrade {
  /** What the trader pays and receives, in base units. */
  paid: bigint
  received: bigint
  /** All fees, and the creator's part of them. */
  fee: bigint
  creatorFee: bigint
  impact: number
  next: DemoPool
  /** The events it leaves behind. Two when a buy fills the curve and spends the rest of its money beyond it. */
  events: Omit<ChainTrade, 'at'>[]
}

const inText = (c: Curve) => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, String(v)])) as unknown as InText<Curve>
const curveIn = (p: DemoPool) => Object.fromEntries(Object.entries(p.curve).map(([k, v]) => [k, BigInt(v)])) as unknown as Curve
const reservesIn = (m: Market): Reserves => (m.at === 'curve' ? { coin: m.curve.vToken, quote: m.curve.vQuote } : { coin: m.pool.base, quote: m.pool.quote })

export const newDemoPool = (): DemoPool => ({ pool: randomAddress(), curve: inText(RULES.start), amm: null, waiting: { curve: '0', pool: '0' }, burned: '0' })

/** Null while it is moving: the curve is sold out and the pool is not there yet. */
function marketIn(p: DemoPool): Market | null {
  if (p.amm) return { at: 'pool', pool: { base: BigInt(p.amm.base), quote: BigInt(p.amm.quote) + BigInt(p.amm.virtual), supply: RULES.start.supply - BigInt(p.burned) } }
  const curve = curveIn(p)
  return curve.realToken > 0n ? { at: 'curve', curve } : null
}
const placeOf = (p: DemoPool) => marketIn(p)?.at ?? 'moving'
function mustTrade(p: DemoPool): Market {
  const m = marketIn(p)
  if (!m) throw new ChainError('graduating', MOVING)
  return m
}

/** SOL per whole coin. */
export const demoPrice = (p: DemoPool) => spotOf(marketIn(p) ?? { at: 'curve', curve: curveIn(p) })

/** pump.fun keeps a little for its work and puts the rest of the SOL and the coins that were not for sale into the pool. */
function opened(p: DemoPool): DemoPool {
  const c = curveIn(p)
  return { ...p, amm: { address: randomAddress(), base: String(c.base), quote: String(c.realQuote - RULES.moveCost), virtual: '0' } }
}
const earned = (p: DemoPool, at: 'curve' | 'pool', fee: bigint): DemoPool['waiting'] => ({ ...p.waiting, [at]: String(BigInt(p.waiting[at]) + fee) })

/** Works out one trade without touching anything. The caller stores `next`. tax: only for a buy in the transaction of the launch. */
export function demoTrade(p: DemoPool, side: 'buy' | 'sell', amountIn: bigint, tax = 0n): DemoTrade {
  const market = mustTrade(p), quote = quoteOf(market, RULES, side, amountIn, 0, tax), before = reservesIn(market)
  if (quote.amountOut === '0') throw new ChainError('bad_amount', 'That amount is too small to trade.')
  const out = { paid: amountIn, received: BigInt(quote.amountOut), fee: BigInt(quote.feeQuote), impact: quote.priceImpact }
  const event = (t: Part, after: Reserves, from = before): DemoTrade['events'][number] => ({ side, price: priceOf(after.quote, after.coin), volume: t.quote, fee: feesOf(t), creatorFee: t.creator, before: from, after })

  if (market.at === 'pool') {
    const t = side === 'buy' ? poolBuy(market.pool, amountIn, RULES) : poolSell(market.pool, amountIn, RULES), n = side === 'buy' ? 1n : -1n
    const base = market.pool.base - n * t.coin, inPool = BigInt(p.amm!.quote) + n * t.quote + t.lp
    const next = { ...p, waiting: earned(p, 'pool', t.creator), amm: { ...p.amm!, base: String(base), quote: String(inPool) } }
    return { ...out, creatorFee: t.creator, next, events: [event(t, { coin: base, quote: inPool + BigInt(p.amm!.virtual) })] }
  }

  const c = market.curve, bought = side === 'buy' ? curveBuy(c, amountIn, RULES, tax) : null, t = bought ?? curveSell(c, amountIn, RULES, tax), n = bought ? 1n : -1n
  const curve: Curve = { ...c, vToken: c.vToken - n * t.coin, vQuote: c.vQuote + n * t.quote, realToken: c.realToken - n * t.coin, realQuote: c.realQuote + n * t.quote, base: c.base - n * t.coin }
  const after = reservesIn({ at: 'curve', curve }), events = [event(t, after)], more = bought?.more
  if (more) {
    // Paid at the price of the pool that opens next, whose coins and SOL still lie in the curve.
    curve.base -= more.coin
    curve.realQuote += more.quote
    events.push({ ...event(more, after, after), price: priceOf(curve.realQuote - RULES.moveCost, curve.base) })
  }
  const creatorFee = t.creator + (more?.creator ?? 0n), next: DemoPool = { ...p, curve: inText(curve), waiting: earned(p, 'curve', creatorFee) }
  return { ...out, creatorFee, events, next: quote.fills && !kvGet(SLOW_MOVE) ? opened(next) : next }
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
  const row = get<{ state: string }>('SELECT state FROM demo_pools WHERE mint = ?', mint), p = row && (JSON.parse(row.state) as DemoPool)
  // One from before this site used pump.fun. It is only shown.
  return p?.curve.vToken ? p : undefined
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
  const tx = {
    quote: String(t.quote ?? 0n), collected: String(t.collected ?? 0n), coin: String(t.coin ?? 0n), ops: String(t.ops ?? 0n),
    others: (t.others ?? []).map((o) => ({ wallet: o.wallet, coin: String(o.coin) })), signed: t.signed, memo: t.memo,
  }
  run('INSERT INTO demo_txs(treasury, signature, tx, at) VALUES(?,?,?,?)', treasury, t.signature, JSON.stringify(tx), Date.now())
}

// ---- For tests: what can go wrong on a real chain --------------------------------------

/** While this is set, a full curve waits for demoMove(). On the real chain that takes some seconds. */
const SLOW_MOVE = 'demo:slow-move'
export const demoSlowMove = (on: boolean) => (on ? kvSet(SLOW_MOVE, true) : void run('DELETE FROM kv WHERE key = ?', SLOW_MOVE))
export const demoMove = (mint: string) => tx(() => { const p = mustExist(mint); if (placeOf(p) === 'moving') save(mint, opened(p)) })

/** The next claim stops right after its terms were written down, or right after it has landed. Both only once. */
export type ClaimBreak = 'written' | 'landed'
const BREAK = 'demo:claim-breaks'
export const demoBreakClaim = (when: ClaimBreak) => kvSet(BREAK, when)
function breaks(when: ClaimBreak) {
  if (kvGet<ClaimBreak>(BREAK) !== when) return
  run('DELETE FROM kv WHERE key = ?', BREAK)
  throw new Error(`The demo stopped a claim that was ${when}.`)
}

/** Creator fees that wait go to the wallet that earns them. Inside tx(). */
function collect(mint: string, p: DemoPool): bigint {
  const all = BigInt(p.waiting.curve) + BigInt(p.waiting.pool)
  if (all > 0n) {
    move(p.launch!.treasury, SOL, all)
    save(mint, { ...p, waiting: { curve: '0', pool: '0' } })
  }
  return all
}
/** Anybody can make pump.fun pay the creator fees out to whoever earns them. Null when nothing waits. */
export const demoCollect = (mint: string): string | null => tx(() => {
  const p = mustExist(mint), quote = collect(mint, p), signature = `demo-collected:${randomAddress()}`
  if (quote > 0n) remember(p.launch!.treasury, { signature, signed: false, memo: null, quote, collected: quote })
  return quote > 0n ? signature : null
})
/** Creator fees of trading that nobody has to act out trade by trade. They wait like all others. */
export const demoEarned = (mint: string, quote: bigint) => tx(() => { const p = mustExist(mint); save(mint, { ...p, waiting: earned(p, p.amm ? 'pool' : 'curve', quote) }) })

/** A coin that somebody launched on pump.fun without this site. Its creator fees go to that wallet. */
export function demoOutside(o: { wallet: string; name: string; symbol: string; uri?: string }): string {
  const mint = newCoin().mint
  save(mint, { ...newDemoPool(), launch: { ...o, uri: o.uri ?? '', signature: `demo-outside:${mint}`, at: Date.now(), treasury: o.wallet } })
  return mint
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
function execute(mint: string, owner: string, side: 'buy' | 'sell', amountIn: bigint, minOut: bigint, tax = 0n): DemoTrade {
  const t = demoTrade(mustExist(mint), side, amountIn, tax)
  if (t.received < minOut) throw new ChainError('failed', 'The price moved past your slippage limit, so nothing was traded. Try again.')
  move(owner, side === 'buy' ? SOL : mint, -t.paid)
  move(owner, side === 'buy' ? mint : SOL, t.received)
  const at = placeOf(mustExist(mint)) === 'pool' ? 'pool' : 'curve'
  save(mint, t.next)
  // Like the event that every real swap leaves behind.
  for (const e of t.events) {
    const inWords = (r: Reserves) => ({ coin: String(r.coin), quote: String(r.quote) })
    run('INSERT INTO demo_trades(mint, price, volume, fee, more, at) VALUES(?,?,?,?,?,?)', mint, e.price, String(e.volume), String(e.fee),
      JSON.stringify({ at, side, creatorFee: String(e.creatorFee), before: inWords(e.before), after: inWords(e.after) } satisfies TradeWords), Date.now())
  }
  return t
}
/** The rest of a trade in demo_trades, as JSON. */
interface TradeWords { at: 'curve' | 'pool'; side: 'buy' | 'sell'; creatorFee: string; before: InText<Reserves>; after: InText<Reserves> }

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
    if (get('SELECT 1 FROM demo_pools WHERE mint = ?', d.mint!)) throw new ChainError('intent_closed', 'This coin already exists.')
    save(d.mint!, { ...pool, launch: { wallet: intent.wallet, signature: `demo:${intent.id}`, at: Date.now(), name: d.name!, symbol: d.symbol!, uri: d.uri!, treasury: d.treasury! } })
    move(d.treasury!, SOL, -balance(d.treasury!, SOL))
    if (BigInt(d.firstBuy!) > 0n) execute(d.mint!, intent.wallet, 'buy', BigInt(d.firstBuy!), BigInt(d.minOut!), RULES.firstSlotTax)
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
    const q = quoteOf(mustTrade(mustExist(ref.mint)), RULES, side, amountIn, slippageBps)
    if (q.amountOut === '0') throw new ChainError('bad_amount', 'That amount is too small to trade.')
    return q
  }
  function stateOf(p: DemoPool, treasury: string | null): PoolState {
    const m = marketIn(p), c = curveIn(p), start = endsOf(RULES.start), ends = m?.at === 'curve' ? endsOf(m.curve) : start, at = m?.at ?? 'moving', full = at === 'moving' ? c.realQuote : ends.full
    const r = reservesIn(m ?? { at: 'curve', curve: c })
    return {
      priceQuote: demoPrice(p), startPrice: priceOf(RULES.start.vQuote, RULES.start.vToken), bondPrice: ends.bondPrice,
      quoteRaised: at === 'curve' ? c.realQuote : full, quoteTarget: full, place: at, ammPool: p.amm?.address ?? null,
      fees: asFeeRate(ratesOf(m ?? { at: 'pool', pool: { base: c.vToken, quote: c.vQuote, supply: c.supply } }, RULES)),
      claimable: BigInt(p.waiting.curve) + BigInt(p.waiting.pool), road: p.launch?.treasury === treasury ? 'own' : 'lost',
      mark: { at, coin: String(r.coin), quote: String(r.quote), virtual: String(at === 'pool' ? p.amm!.virtual : RULES.start.vQuote), waiting: at === 'pool' ? p.waiting.pool : p.waiting.curve },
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
    launchTerms: async () => termsOf(RULES, 0n),
    lookAt: async (mint) => {
      if (!isAddress(mint)) return { refused: 'That is not the address of a coin on Solana.' }
      const p = stored(mint)
      if (!p?.launch) return { refused: 'There is no coin with this address.' }
      const { treasury: creator, name, symbol, uri } = p.launch
      return { mint, pool: p.pool, creator, name, symbol, uri, state: stateOf(p, creator), tokenProgram: 'token2022' }
    },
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
      const { mint } = input.coin ?? newCoin()
      const uri = metadataUriFor(input.metadataUri, mint)
      const state = newDemoPool(), { full } = endsOf(RULES.start)
      let minOut = 0n, first: QuoteView | null = null
      if (input.firstBuy > 0n) {
        const q = first = quoteOf({ at: 'curve', curve: RULES.start }, RULES, 'buy', input.firstBuy, 100, RULES.firstSlotTax)
        if (q.fills) throw new ChainError('bad_amount', `The first buy has to stay under ${(Number(full) / 1e9).toFixed(2)} SOL: that already buys the whole curve.`)
        minOut = BigInt(q.minOut)
        if (minOut <= 0n) throw new ChainError('bad_amount', 'That first buy is too small. Enter more, or zero.')
      }
      const prepared = { mint, treasury: treasuryAddress(mint), pool: state.pool }
      const intent = createIntent({
        kind: 'launch', gameId: input.gameId, wallet: input.creator, ttlMs: 10 * 60_000,
        data: { ...prepared, name: input.name, symbol: input.symbol, uri, firstBuy: String(input.firstBuy), minOut: String(minOut), state },
      })
      return { ...prepared, signable: { kind: 'demo', intent }, quoteTarget: full, firstBuy: first }
    },
    async openLaunch(id) {
      const i = getIntent(id)
      return i?.status === 'open' && i.expiresAt > Date.now() ? { signable: { kind: 'demo', intent: id }, fresh: true } : null
    },
    async keeper() { return null },
    async rehearse() { return null },

    async pool(ref) {
      const p = stored(ref.mint)
      return p ? stateOf(p, ref.treasury) : null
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

    async claimFees(ref, ask) {
      if (ref.origin === 'registered') return null
      const least = ask.force ? 0 : MIN_CLAIM_USD / (await solUsd()), sent = `claim:${ref.gameId}`, kept = `claim-terms:${ref.gameId}`
      // Two steps like on the real chain: what is asked is written down first, and then it lands.
      const terms = tx(() => {
        const prior = kvGet<Recorded>(sent)
        // Landed but never written to the ledger (a crash in between): hand it back instead of claiming again.
        if (prior && !get(`SELECT 1 FROM ledger WHERE ref = ? AND kind IN ('ops_fee','treasury_fee')`, prior.signature)) return prior
        if (prior) run('DELETE FROM kv WHERE key IN (?,?)', sent, kept)
        const p = mustExist(ref.mint)
        if (p.launch?.treasury !== ref.treasury) return null
        const free = payoutsHeld() === null, due = BigInt(p.waiting.curve) + BigInt(p.waiting.pool), spare = balance(ref.treasury, SOL) + due
        const old = kvGet<Recorded>(kept)
        // While payouts are held, a claim only passes on what it brings itself.
        if (old && BigInt(old.ops!) <= (free ? spare : due)) return old
        if (old && !free) return null
        const income = due + (free ? ask.unsorted() : 0n)
        if (income <= 0n || Number(income) / 1e9 < least) return null
        const side = (old?.side as ClaimSide | undefined) ?? ask.side(), part = side === 'build' ? income : income / 2n, ops = part < spare ? part : spare
        if (ops <= 0n) return null
        const fresh: Recorded = { signature: '', id: old?.id ?? crypto.randomUUID(), side, income: String(side === 'build' ? ops : income), ops: String(ops) }
        kvSet(kept, fresh)
        return fresh
      })
      if (!terms) return null
      const result = (r: Recorded): ClaimResult => ({
        signature: r.signature, terms: { id: r.id!, side: r.side as ClaimSide, income: BigInt(r.income!), ops: BigInt(r.ops!) }, collected: BigInt(r.collected!), ops: BigInt(r.ops!),
      })
      if (terms.signature) return result(terms)
      breaks('written')
      const landed = tx(() => {
        const collected = collect(ref.mint, mustExist(ref.mint)), ops = BigInt(terms.ops!), signature = `demo-claim:${terms.id}`
        move(ref.treasury, SOL, -ops)
        move(opsAddress(), SOL, ops)
        remember(ref.treasury, { signature, signed: true, memo: claimMemo(terms.id!, terms.side as ClaimSide), quote: collected - ops, collected, ops })
        const out: Recorded = { ...terms, signature, collected: String(collected) }
        kvSet(sent, out)
        return out
      })
      breaks('landed')
      return result(landed)
    },

    spendable: async (ref) => balance(ref.treasury, SOL),

    async buyback(ref, quoteIn, id) {
      if (quoteIn <= 0n) throw new ChainError('bad_amount', 'Enter an amount above zero.')
      const r = once('buyback', id, ref.treasury, { quoteIn: String(quoteIn), mint: ref.mint }, () => {
        const preview = quoteOf(mustTrade(mustExist(ref.mint)), RULES, 'buy', quoteIn, 0), most = hardStopFor(preview.fees.totalBps)
        if (preview.priceImpact > most) throw new ChainError('too_big', `This purchase would move the price by ${(preview.priceImpact * 100).toFixed(1)}%. The limit is ${(most * 100).toFixed(1)}%, so use a smaller amount.`)
        if (preview.fills) throw new ChainError('too_big', 'The curve is almost full. Use a smaller amount.')
        const { received } = execute(ref.mint, ref.treasury, 'buy', quoteIn, BigInt(preview.amountOut))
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
        const p = mustExist(ref.mint)
        move(ref.treasury, ref.mint, -coin)
        save(ref.mint, { ...p, burned: String(BigInt(p.burned) + coin) })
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
        const t = JSON.parse(r.tx) as { signed: boolean; memo: string | null; quote: string; collected?: string; coin: string; ops: string; others: { wallet: string; coin: string }[] }
        return { signature, signed: t.signed, memo: t.memo, quote: BigInt(t.quote), collected: BigInt(t.collected ?? 0), claim: t.signed ? claimOf(t.memo) : null, coin: BigInt(t.coin), ops: BigInt(t.ops), others: t.others.map((o) => ({ wallet: o.wallet, coin: BigInt(o.coin) })) }
      })
    },

    async newTrades(ref, from) {
      const list = all<{ id: number; at: number; place: string | null }>(`SELECT id, at, json_extract(more, '$.at') place FROM demo_trades WHERE mint = ? AND id > ? ORDER BY id`, ref.mint, from.slot)
      return { marks: list.map((t): TradeMark => ({ signature: String(t.id), slot: t.id, at: t.at, pool: t.place === 'pool' ? ref.ammPool ?? ref.pool : ref.pool })), whole: true }
    },

    async readTrades(_ref, marks) {
      return marks.map((m): ChainTrade[] => {
        const t = get<{ price: number; volume: string; fee: string; more: string; at: number }>('SELECT price, volume, fee, more, at FROM demo_trades WHERE id = ?', m.slot)!
        const { side, creatorFee, before, after } = JSON.parse(t.more) as TradeWords, back = (r: InText<Reserves>): Reserves => ({ coin: BigInt(r.coin), quote: BigInt(r.quote) })
        return [{ price: t.price, volume: BigInt(t.volume), fee: BigInt(t.fee), at: t.at, side, creatorFee: BigInt(creatorFee), before: back(before), after: back(after) }]
      })
    },
  }
}
