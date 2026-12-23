import { createHash } from 'node:crypto'
import bs58 from 'bs58'
import nacl from 'tweetnacl'

// The many small trades between the ones that the players make, so that a chart has something to show: bursts, quiet hours,
// a few big trades that shoot up and come back. Together they hardly move the coin. Where it goes is told by the stories.

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const LAMPORTS = 1e9

/** Wallets that only trade. Anybody can work out their keys. */
const WALLETS = Array.from({ length: 24 }, (_, i) => bs58.encode(nacl.sign.keyPair.fromSeed(createHash('sha256').update(`coinop-demo-crowd-${i}`).digest()).publicKey))

/** Numbers of its own, so that a bigger crowd changes nothing else in the demo. */
function dice(name: string) {
  let seed = createHash('sha256').update(name).digest().readInt32LE()
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** When they trade, oldest first. from and to in milliseconds. */
export function crowdTimes(name: string, n: number, from: number, to: number): number[] {
  const random = dice(`times-${name}`)
  const life = to - from
  const times: number[] = []
  const put = (t: number) => { if (t > from + 5000 && t < to - 2000) times.push(t) }
  // The first hours are the busiest, somebody is always there, and the last hours are the ones people look at first.
  for (let i = 0; i < n * 0.14; i++) put(from + Math.min(life, 5 * HOUR) * random() ** 2.2)
  for (let i = 0; i < n * 0.3; i++) put(from + life * random())
  for (let i = 0; i < n * 0.14; i++) put(to - Math.min(life, 20 * HOUR) * random() ** 1.5)
  while (times.length < n * 0.98) {
    const start = from + life * random()
    const long = (4 + 50 * random() ** 2) * MINUTE
    for (let left = 5 + Math.round((n / 110) * random()); left > 0; left--) put(start - Math.log(1 - random()) * long * 0.4)
  }
  return times.sort((a, b) => a - b)
}

/** filled: how much of the way to bonding is done, from 0 to 1. */
export interface Market { price: number; bonded: boolean; quote: number; filled: number }

/**
 * A crowd for one coin. next() says what the next one does, in lamports or in coin units. It buys and sells about the same,
 * so the price sways and does not run away.
 */
export function crowd(name: string) {
  const random = dice(`crowd-${name}`)
  const waves = [23, 71, 190, 640, 1900].map((minutes, i) => ({ every: minutes * MINUTE, at: random() * 7, size: [0.5, 0.7, 0.8, 0.7, 0.5][i]! }))
  const held = new Map<string, number>()
  /** SOL that the crowd has in the coin, and what it owes the market after a big trade. */
  let net = 0
  let back = 0
  const normal = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random())
  return (at: number, m: Market): { owner: string; side: 'buy' | 'sell'; amount: bigint } | null => {
    // About how much SOL moves the price by all of itself: more once more SOL is in the pool.
    const depth = (m.bonded ? m.quote : 5.3 * Math.sqrt(m.price * 1e9)) / 2
    const mood = waves.reduce((sum, w) => sum + w.size * Math.sin((at / w.every) * 2 * Math.PI + w.at), 0) / 3.2
    const bull = 0.5 + 0.3 * mood - Math.max(-0.35, Math.min(0.35, (net / depth - 0.06) * 2.5))
    let side: 'buy' | 'sell' = random() < bull ? 'buy' : 'sell'
    let share = Math.min(0.045, 0.0021 * Math.exp(0.95 * normal()))
    if (back !== 0 && random() < 0.55) {
      side = back > 0 ? 'sell' : 'buy'
      share = Math.min(Math.abs(back), 0.008 + 0.02 * random())
      back = Math.abs(back) < 0.006 ? 0 : back - Math.sign(back) * share
    } else if (random() < 0.013) {
      share = 0.025 + 0.055 * random() ** 1.6
      back = random() < 0.75 ? (side === 'buy' ? 1 : -1) * share * (0.4 + 0.6 * random()) : 0
    }
    // Bonding is a moment of the story. The crowd does not decide it by accident.
    if (!m.bonded && m.filled > 0.86 && side === 'buy') side = 'sell'
    const sol = Math.max(0.004, share * depth)
    let owner = WALLETS[Math.floor(random() * WALLETS.length)]!
    if (side === 'sell') {
      for (let i = 0; i < 4; i++) { const other = WALLETS[Math.floor(random() * WALLETS.length)]!; if ((held.get(other) ?? 0) > (held.get(owner) ?? 0)) owner = other }
      const coins = Math.min(sol / m.price, held.get(owner) ?? 0)
      if (coins * m.price < 0.002) return null
      held.set(owner, held.get(owner)! - coins)
      net -= coins * m.price
      return { owner, side, amount: BigInt(Math.floor(coins * 1e6)) }
    }
    held.set(owner, (held.get(owner) ?? 0) + (sol * 0.96) / m.price)
    net += sol
    return { owner, side, amount: BigInt(Math.round(sol * LAMPORTS)) }
  }
}
