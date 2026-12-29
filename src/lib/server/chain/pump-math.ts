import { COIN_DECIMALS } from '../../types'
import type { FeeRate, QuoteView } from '../../types'

// What a trade on pump.fun and on PumpSwap gives, in whole units, the way their programs work it out. The real chain and
// the demo share it. Checked to the unit against real trades with scripts/chain-prove.ts, see there.
// Every fee is rounded up on its own, and what a trader gets is rounded down.

/** Hundredths of a percent. */
export interface Rates { lp: bigint; protocol: bigint; creator: bigint }
/** From this market cap in lamports on, these fees count. */
export interface Step { cap: bigint; rates: Rates }

export interface Curve {
  /** What the price is made of. More than is really there, so that it starts above zero. */
  vToken: bigint
  vQuote: bigint
  /** What can still be bought, and the SOL that was paid for the rest. */
  realToken: bigint
  realQuote: bigint
  /** The curve counts the supply it began with, also after coins were burned. */
  supply: bigint
  /** Coins in the account of the curve: what can be bought and what goes into the pool later. */
  base: bigint
}

/** The open market. quote: SOL of the pool with its virtual part, which can also be below zero. */
export interface Pool { base: bigint; quote: bigint; supply: bigint }

/** What pump.fun has set today. The real chain reads it, never copies it into code. */
export interface Rules {
  curve: Step[]
  pool: Step[]
  /** What a trade pays on top in the very slot in which the coin is made, for everybody but its creator. */
  firstSlotTax: bigint
  /** Every new curve begins like this. */
  start: Curve
  /** Lamports pump.fun keeps when it moves a full curve. */
  moveCost: bigint
}

export type Market = { at: 'curve'; curve: Curve } | { at: 'pool'; pool: Pool }

const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b
export const feeOf = (amount: bigint, bps: bigint) => ceilDiv(amount * bps, 10_000n)

export function stepFor(steps: Step[], cap: bigint): Rates {
  let rates = steps[0]!.rates
  for (const s of steps) if (cap >= s.cap) rates = s.rates
  return rates
}
export const capOf = (m: Market): bigint => (m.at === 'curve' ? (m.curve.vToken ? (m.curve.vQuote * m.curve.supply) / m.curve.vToken : 0n) : m.pool.base ? (m.pool.quote * m.pool.supply) / m.pool.base : 0n)
export const ratesOf = (m: Market, r: Rules): Rates => stepFor(m.at === 'curve' ? r.curve : r.pool, capOf(m))
export const asFeeRate = (r: Rates): FeeRate => ({ totalBps: Number(r.lp + r.protocol + r.creator), creatorBps: Number(r.creator), protocolBps: Number(r.protocol), lpBps: Number(r.lp) })

/** One trade at one place. quote: the SOL that reached the price, before any fee. */
export interface Part { coin: bigint; quote: bigint; lp: bigint; protocol: bigint; creator: bigint }
const part = (coin: bigint, quote: bigint, r: Rates): Part => ({ coin, quote, lp: feeOf(quote, r.lp), protocol: feeOf(quote, r.protocol), creator: feeOf(quote, r.creator) })
export const feesOf = (p: Part) => p.lp + p.protocol + p.creator

/**
 * How a budget is divided into what reaches the price and the fees. When rounding would take more than the budget, less
 * reaches the price, and the fees stay as they were: the programs do not work them out a second time.
 */
function divide(budget: bigint, r: Rates): Part {
  const n = (budget * 10_000n) / (10_000n + r.lp + r.protocol + r.creator), p = part(0n, n, r), over = n + feesOf(p) - budget
  return over > 0n ? { ...p, quote: n - over } : p
}

/** more: the rest of a buy that fills the curve. It is spent at once, at the price of the market that opens next. */
export function curveBuy(c: Curve, budget: bigint, r: Rules, tax = 0n): Part & { more: Part | null } {
  const at = ratesOf({ at: 'curve', curve: c }, r), rates = { ...at, protocol: at.protocol + tax }
  const spent = divide(budget, rates), n = spent.quote
  const coin = n > 1n ? ((n - 1n) * c.vToken) / (c.vQuote + n - 1n) : 0n
  if (coin < c.realToken) return { ...spent, coin, more: null }
  const all = part(c.realToken, (c.realToken * c.vQuote) / (c.vToken - c.realToken) + 1n, rates)
  const left = budget - all.quote - feesOf(all), rest = left > 0n ? divide(left, rates) : null, m = rest?.quote ?? 0n
  const extra = m > 1n ? ((m - 1n) * (c.base - all.coin)) / (c.realQuote + all.quote - r.moveCost + m - 1n) : 0n
  return { ...all, more: rest && extra > 0n ? { ...rest, coin: extra } : null }
}
export function curveSell(c: Curve, coin: bigint, r: Rules, tax = 0n): Part {
  const at = ratesOf({ at: 'curve', curve: c }, r)
  return part(coin, (coin * c.vQuote) / (c.vToken + coin), { ...at, protocol: at.protocol + tax })
}
export function poolBuy(p: Pool, budget: bigint, r: Rules): Part {
  const spent = divide(budget, ratesOf({ at: 'pool', pool: p }, r)), n = spent.quote
  return { ...spent, coin: n > 1n ? ((n - 1n) * p.base) / (p.quote + n - 1n) : 0n }
}
export function poolSell(p: Pool, coin: bigint, r: Rules): Part {
  return part(coin, (coin * p.quote) / (p.base + coin), ratesOf({ at: 'pool', pool: p }, r))
}

/** SOL per whole coin. For display and guards, never for amounts. */
export const priceOf = (quote: bigint, coin: bigint) => (coin > 0n ? (Number(quote) / Number(coin)) * 10 ** (COIN_DECIMALS - 9) : 0)
export const spotOf = (m: Market) => (m.at === 'curve' ? priceOf(m.curve.vQuote, m.curve.vToken) : priceOf(m.pool.quote, m.pool.base))

/** How far a trade's average price, before the fee, is from the price it started at. 0 to 1. */
export function impactOf(side: 'buy' | 'sell', spot: number, quoteLamports: bigint, coinUnits: bigint): number {
  if (coinUnits <= 0n || spot <= 0) return 0
  const paid = Number(quoteLamports) / 1e9 / (Number(coinUnits) / 10 ** COIN_DECIMALS)
  return Math.max(0, side === 'buy' ? 1 - spot / paid : 1 - paid / spot)
}

/** amountOut is 0 when the amount is too small to trade. tax: only for a buy in the slot of the launch. */
export function quoteOf(m: Market, r: Rules, side: 'buy' | 'sell', amountIn: bigint, slippageBps: number, tax = 0n): QuoteView {
  let parts: Part[], fills = false
  if (side === 'buy') {
    if (m.at === 'curve') { const q = curveBuy(m.curve, amountIn, r, tax); parts = q.more ? [q, q.more] : [q]; fills = q.coin === m.curve.realToken } else parts = [poolBuy(m.pool, amountIn, r)]
  } else parts = [m.at === 'curve' ? curveSell(m.curve, amountIn, r, tax) : poolSell(m.pool, amountIn, r)]
  const sum = (f: (p: Part) => bigint) => parts.reduce((n, p) => n + f(p), 0n)
  const [coin, quote, fee] = [sum((p) => p.coin), sum((p) => p.quote), sum(feesOf)]
  const got = side === 'buy' ? coin : quote - fee, out = got > 0n ? got : 0n
  return {
    side, amountIn: String(amountIn), amountOut: String(out), minOut: String((out * BigInt(10_000 - slippageBps)) / 10_000n), feeQuote: String(fee),
    fees: asFeeRate({ ...ratesOf(m, r), protocol: ratesOf(m, r).protocol + tax }), priceImpact: impactOf(side, spotOf(m), quote, coin), fills,
  }
}

/** The price a curve began with and the one at which it is full, and the lamports raised until then. */
export function endsOf(c: Curve): { full: bigint; bondPrice: number } {
  const cost = c.realToken > 0n ? (c.realToken * c.vQuote) / (c.vToken - c.realToken) + 1n : 0n
  return { full: c.realQuote + cost, bondPrice: priceOf(c.vQuote + cost, c.vToken - c.realToken) }
}

/**
 * How far one purchase of a treasury may move the price. Whoever buys before it and sells after it pays the fee twice, once
 * for each trade, and gains about twice the average move. So a purchase that moves less than the fee is not worth waiting for.
 */
export const gentleFor = (feeBps: number) => (0.95 * feeBps) / 10_000
/** Above this the chain layer refuses, whatever the caller thinks. */
export const hardStopFor = (feeBps: number) => (1.05 * feeBps) / 10_000

const step = (sol: number, lp: number, protocol: number, creator: number): Step => ({ cap: BigInt(sol) * 1_000_000_000n, rates: { lp: BigInt(lp), protocol: BigInt(protocol), creator: BigInt(creator) } })
/** pump.fun's rules as they were on 28 Dec 2026. Only for the demo and for tests: the real chain reads them each time, see settings.ts. */
export const SEEN_RULES: Rules = {
  curve: [step(0, 0, 95, 30)],
  pool: [
    step(0, 2, 93, 30),
    ...([[420, 95], [1470, 90], [2460, 85], [3440, 80], [4420, 75], [9820, 70], [14740, 65], [19650, 60], [24560, 55], [29470, 50], [34380, 45], [39300, 40], [44210, 35], [49120, 30], [54030, 28], [58940, 25],
      [63860, 23], [68770, 20], [73681, 18], [78590, 15], [83500, 13], [88400, 10], [93330, 8], [98240, 5]] as const).map(([sol, creator]) => step(sol, 20, 5, creator)),
  ],
  firstSlotTax: 100n, moveCost: 15_000_001n,
  start: { vToken: 1_073_000_000_000_000n, vQuote: 30_000_000_000n, realToken: 793_100_000_000_000n, realQuote: 0n, supply: 1_000_000_000_000_000n, base: 1_000_000_000_000_000n },
}
