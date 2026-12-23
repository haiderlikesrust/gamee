import type { Candle, CandlesAnswer, Step } from '../src/lib/candles'

// Made-up coins in the shape of the real answers, so that the chart can be looked at and tested without a server.

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR
const MS: Record<Step, number> = { '1m': MIN, '5m': 5 * MIN, '15m': 15 * MIN, '1h': HOUR, '4h': 4 * HOUR, '1d': DAY }

/** When, the market cap in SOL after it, and how much SOL was traded. */
export type Trade = [t: number, cap: number, v: number]
export interface Made { age: number; trades: Trade[]; bond: number | null; solUsd: (t: number) => number }

const START = 13.33
const BOND = 200
export const RATE = 150

export const chance = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/** Buys and sells that push the price around. pull: where it is drawn to over time. */
function walk(now: number, age: number, n: number, seed: number, noise: number, pull: (k: number) => number): Trade[] {
  const r = chance(seed)
  const at = Array.from({ length: n }, () => r()).sort((a, b) => a - b)
  let cap = START
  return at.map((k) => {
    const to = pull(k)
    cap = Math.max(START, cap * Math.exp((r() - 0.5) * noise) + (to - cap) * 0.12)
    return [now - age + k * age, cap, 0.05 + r() ** 3 * 4]
  })
}

export const COINS = {
  none: (now: number): Made => ({ age: 47 * MIN, trades: [], bond: BOND, solUsd: () => RATE }),
  fresh: (now: number): Made => ({ age: 2 * MIN + 20_000, trades: [], bond: BOND, solUsd: () => RATE }),
  old: (now: number): Made => ({ age: 6 * DAY, trades: [], bond: BOND, solUsd: () => RATE }),
  one: (now: number): Made => ({ age: 50 * MIN, trades: [[now - 22 * MIN, 14.9, 1]], bond: BOND, solUsd: () => RATE }),
  two: (now: number): Made => ({ age: 50 * MIN, trades: [[now - 32 * MIN, 14.9, 1], [now - 9 * MIN, 14.1, 0.6]], bond: BOND, solUsd: () => RATE }),
  ten: (now: number): Made => ({ age: 3 * HOUR, trades: walk(now, 3 * HOUR - MIN, 10, 5, 0.12, (k) => 14 + 5 * k), bond: BOND, solUsd: () => RATE }),
  quiet: (now: number): Made => ({ age: 5 * DAY, trades: walk(now, 5 * DAY, 26, 9, 0.1, (k) => 14 + 9 * k), bond: BOND, solUsd: (t) => RATE * (1 + 0.03 * Math.sin(t / DAY)) }),
  busy: (now: number): Made => ({ age: 9 * HOUR, trades: walk(now, 9 * HOUR, 1400, 3, 0.09, (k) => 14 + 60 * k + 18 * Math.sin(k * 9)), bond: BOND, solUsd: (t) => RATE * (1 + 0.02 * Math.sin(t / HOUR)) }),
  near: (now: number): Made => ({ age: 20 * HOUR, trades: walk(now, 20 * HOUR, 1100, 8, 0.07, (k) => 14 + 160 * k ** 1.5), bond: BOND, solUsd: () => RATE }),
  wild: (now: number): Made => ({ age: 2 * DAY, trades: walk(now, 2 * DAY, 2600, 11, 0.42, (k) => 40 + 120 * Math.abs(Math.sin(k * 7))), bond: null, solUsd: () => RATE }),
  many: (now: number): Made => ({ age: 5000 * 5 * MIN, trades: walk(now, 5000 * 5 * MIN, 16_000, 21, 0.06, (k) => 14 + 300 * k + 90 * Math.sin(k * 23)), bond: null, solUsd: (t) => RATE * (1 + 0.1 * Math.sin(t / (4 * DAY))) }),
  jump: (now: number): Made => ({ age: 8 * HOUR, trades: walk(now, 8 * HOUR, 700, 4, 0.05, (k) => (k < 0.72 ? 16 : 1700)), bond: null, solUsd: () => RATE }),
} satisfies Record<string, (now: number) => Made>
export type CoinName = keyof typeof COINS

const PAGE = 400

/** What the server would answer for these trades. */
export function answer(coin: Made, step: Step, now: number, before?: number): CandlesAnswer {
  const ms = MS[step], open = Math.floor(now / ms) * ms
  const all: Candle[] = []
  let cap = START
  for (const [t, after, v] of coin.trades) {
    if (t > now) break
    const at = Math.floor(t / ms) * ms
    let c = all.at(-1)
    if (!c || c[0] !== at) all.push(c = [at, cap, cap, cap, cap, coin.solUsd(t), 0])
    c[2] = Math.max(c[2], after); c[3] = Math.min(c[3], after); c[4] = after; c[5] = coin.solUsd(t); c[6] += v
    cap = after
  }
  const last = all.at(-1)
  const live: Candle = last?.[0] === open ? all.pop()! : [open, cap, cap, cap, cap, coin.solUsd(now), 0]
  const seen = before === undefined ? all : all.filter((c) => c[0] < before)
  const ages: [Step, number][] = [['1m', 0], ['5m', 30 * MIN], ['15m', 2 * HOUR], ['1h', 6 * HOUR], ['4h', DAY], ['1d', 4 * DAY]]
  return { step, candles: seen.slice(-PAGE), more: seen.length > PAGE, launchedAt: now - coin.age, start: START, bond: coin.bond, now, live, steps: ages.filter(([, a]) => coin.age >= a).map(([s]) => s) }
}
