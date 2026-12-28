import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import { SEEN_RULES, capOf, curveBuy, endsOf, feesOf, hardStopFor, gentleFor, poolBuy, poolSell, quoteOf, ratesOf, type Curve, type Market } from '../src/lib/server/chain/pump-math'
import { termsOf } from '../src/lib/server/chain/settings'

// Trades that people really made on pump.fun and PumpSwap on 28 Dec 2026, read from the chain. What we would have told
// each of them before has to be what they got, to the last unit.

interface Case { signature: string; at: 'curve' | 'pool'; side: 'buy' | 'sell'; coin: string; quote: string; supply: string; realToken: string; amount: string; out: string; fee: string; creator: string }
const REAL = JSON.parse(readFileSync(path.join(import.meta.dirname, 'pump-trades.json'), 'utf8')) as Case[]
const marketOf = (c: Case): Market => (c.at === 'curve'
  ? { at: 'curve', curve: { vToken: BigInt(c.coin), vQuote: BigInt(c.quote), realToken: BigInt(c.realToken), realQuote: 0n, supply: BigInt(c.supply), base: 0n } }
  : { at: 'pool', pool: { base: BigInt(c.coin), quote: BigInt(c.quote), supply: BigInt(c.supply) } })
const SOL = 1_000_000_000n, { start } = SEEN_RULES

describe('real trades', () => {
  test.each(['curve', 'pool'] as const)('on the %s every quote is what the trader got, with the same fee', (at) => {
    const list = REAL.filter((c) => c.at === at)
    expect(list.length).toBeGreaterThanOrEqual(30)
    expect(new Set(list.map((c) => c.side))).toEqual(new Set(['buy', 'sell']))
    for (const c of list) {
      const q = quoteOf(marketOf(c), SEEN_RULES, c.side, BigInt(c.amount), 100)
      expect([c.signature, q.amountOut, q.feeQuote]).toEqual([c.signature, c.out, c.fee])
      expect(BigInt(q.minOut)).toBe((BigInt(c.out) * 99n) / 100n)
    }
  })

  test('when rounding would take more than was given, less reaches the price and the fees stay', () => {
    // From a purchase of 3213687 lamports at 1.2 percent: 2 lamports too many, and the fee is still that of the first try.
    const p = poolBuy({ base: 10n ** 15n, quote: 1_000n * SOL, supply: 10n ** 15n }, 3_213_687n, { ...SEEN_RULES, pool: [{ cap: 0n, rates: { lp: 20n, protocol: 5n, creator: 95n } }] })
    expect(p).toMatchObject({ quote: 3_175_578n, lp: 6_352n, protocol: 1_588n, creator: 30_169n })
    expect(p.quote + feesOf(p)).toBe(3_213_687n)
  })
})

describe('the curve', () => {
  const fresh: Market = { at: 'curve', curve: start }

  test('starts at about 28 SOL and is full at about 411, after about 85 SOL', () => {
    const t = termsOf(SEEN_RULES, 7_000_000n)
    expect(t).toMatchObject({ fees: { totalBps: 125, creatorBps: 30, protocolBps: 95, lpBps: 0 }, firstSlotTaxBps: 100, launchCost: '7000000' })
    expect(t.startCapSol).toBeCloseTo(27.96, 2)
    expect(t.fullCapSol).toBeCloseTo(410.8, 0)
    expect(Number(endsOf(start).full) / 1e9).toBeCloseTo(85, 1)
  })

  test('nobody ever pays more than was given, for any amount', () => {
    for (let i = 0, budget = 3n; i < 300; i++, budget = (budget * 11n) / 10n + 1n) {
      const b = curveBuy(start, budget, SEEN_RULES)
      if (b.more) break
      expect(b.quote + feesOf(b) <= budget).toBe(true)
      // And at most what rounding costs is left over.
      expect(budget - b.quote - feesOf(b) <= 2n).toBe(true)
    }
  })

  test('selling at once gives back less than was paid, by about twice the fee', () => {
    const b = curveBuy(start, SOL, SEEN_RULES), after: Curve = { ...start, vToken: start.vToken - b.coin, vQuote: start.vQuote + b.quote, realToken: start.realToken - b.coin }
    const back = Number(quoteOf({ at: 'curve', curve: after }, SEEN_RULES, 'sell', b.coin, 0).amountOut) / 1e9
    expect(back).toBeGreaterThan(0.974)
    expect(back).toBeLessThan(0.976)
  })

  test('the slot of the launch costs one percent more, and a purchase that fills the curve goes on in the pool', () => {
    expect(quoteOf(fresh, SEEN_RULES, 'buy', SOL, 0, SEEN_RULES.firstSlotTax).fees.totalBps).toBe(225)
    const { full } = endsOf(start), most = curveBuy(start, full * 2n, SEEN_RULES)
    expect(most).toMatchObject({ coin: start.realToken, quote: full })
    expect(most.more!.coin).toBeGreaterThan(0n)
    expect(most.quote + feesOf(most) + most.more!.quote + feesOf(most.more!) <= full * 2n).toBe(true)
    expect(quoteOf(fresh, SEEN_RULES, 'buy', full * 2n, 0).fills).toBe(true)
    expect(quoteOf(fresh, SEEN_RULES, 'buy', SOL, 0).fills).toBe(false)
  })
})

test('on PumpSwap the fee falls with the market cap, exactly at each step', () => {
  const at = (cap: bigint) => ratesOf({ at: 'pool', pool: { base: 10n ** 15n, quote: cap, supply: 10n ** 15n } }, SEEN_RULES)
  for (const [i, s] of SEEN_RULES.pool.entries()) {
    expect(at(s.cap)).toEqual(s.rates)
    if (i) expect(at(s.cap - 1n)).toEqual(SEEN_RULES.pool[i - 1]!.rates)
  }
  expect(at(420n * SOL).creator).toBe(95n)
  expect(at(200_000n * SOL).creator).toBe(5n)
  expect(capOf({ at: 'pool', pool: { base: 2n, quote: 3n, supply: 10n } })).toBe(15n)
})

test('too small an amount gives nothing, and an empty pool does not crash', () => {
  expect(quoteOf({ at: 'curve', curve: start }, SEEN_RULES, 'buy', 1n, 0).amountOut).toBe('0')
  expect(quoteOf({ at: 'curve', curve: start }, SEEN_RULES, 'sell', 1n, 0).amountOut).toBe('0')
  expect(poolSell({ base: 1n, quote: 0n, supply: 1n }, 5n, SEEN_RULES).quote).toBe(0n)
})

test('a purchase of a treasury moves the price by less than it costs others to profit from it', () => {
  expect(gentleFor(125)).toBeLessThan(0.0125)
  expect(hardStopFor(125)).toBeGreaterThan(gentleFor(125))
})
