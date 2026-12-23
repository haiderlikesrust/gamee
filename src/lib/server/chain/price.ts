import { kvGet, kvSet } from '../db'
import { env } from '../env'
import { ChainError } from './intents'

// SOL price in USD. Curve targets, budgets and milestones all depend on it, so
// one source is never trusted alone: two must agree or the price is refused.
// Demo coins have a price of their own that never moves. With the real one, a database made on
// another day would open with every coin fallen or risen by the same amount at once.

const CACHE_MS = 30_000
const FRESH_MS = 5 * 60_000
const MAX_SPREAD = 0.03
const DEMO_PRICE = 150
const KEY = 'sol-usd'

interface Quote { usd: number; ts: number }

const SOURCES: { name: string; url: string; read: (body: any) => unknown }[] = [
  { name: 'coinbase', url: 'https://api.coinbase.com/v2/prices/SOL-USD/spot', read: (b) => b?.data?.amount },
  { name: 'kraken', url: 'https://api.kraken.com/0/public/Ticker?pair=SOLUSD', read: (b) => (Object.values(b?.result ?? {})[0] as any)?.c?.[0] },
  { name: 'binance', url: 'https://data-api.binance.vision/api/v3/ticker/price?symbol=SOLUSDT', read: (b) => b?.price },
  { name: 'coingecko', url: 'https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd', read: (b) => b?.solana?.usd },
]

async function ask(source: (typeof SOURCES)[number]): Promise<number> {
  const res = await fetch(source.url, { signal: AbortSignal.timeout(4000), headers: { accept: 'application/json' }, cache: 'no-store' })
  if (!res.ok) throw new Error(`${source.name} answered ${res.status}`)
  const usd = Number(source.read(await res.json()))
  if (!Number.isFinite(usd) || usd <= 0) throw new Error(`${source.name} sent no price`)
  return usd
}

/** The middle of the largest group of sources that agree within 3%. Null when no two agree. */
export function agree(prices: number[]): number | null {
  const sorted = prices.filter((p) => Number.isFinite(p) && p > 0).sort((a, b) => a - b)
  let best: number[] = []
  sorted.forEach((low, i) => {
    const group = sorted.slice(i).filter((p) => p <= low * (1 + MAX_SPREAD))
    if (group.length > best.length) best = group
  })
  if (best.length < 2) return null
  const mid = best.length >> 1
  return best.length % 2 ? best[mid]! : (best[mid - 1]! + best[mid]!) / 2
}

let memory: Quote | undefined
let inflight: Promise<number> | undefined

/** The price on the market. Demo mode never asks for it. */
export async function marketPrice(): Promise<number> {
  const results = await Promise.allSettled(SOURCES.map(ask))
  const prices = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
  const usd = agree(prices)
  if (usd !== null) {
    memory = { usd, ts: Date.now() }
    kvSet(KEY, memory)
    return usd
  }
  const last = kvGet<Quote>(KEY)
  if (last && Date.now() - last.ts < FRESH_MS) return last.usd
  throw new ChainError('no_price', prices.length > 1
    ? 'Price sources disagree about SOL right now, so nothing was priced. Try again in a minute.'
    : 'The SOL price is unavailable right now, so nothing was priced. Try again in a minute.')
}

const refresh = async () => (env().CHAIN_MODE === 'demo' ? DEMO_PRICE : marketPrice())

export async function solUsd(): Promise<number> {
  if (memory && Date.now() - memory.ts < CACHE_MS) return memory.usd
  // The other process may have fetched it already.
  const shared = kvGet<Quote>(KEY)
  if (shared && Date.now() - shared.ts < CACHE_MS) {
    memory = shared
    return shared.usd
  }
  return (inflight ??= refresh().finally(() => { inflight = undefined }))
}

/** For tests: forget the in-process cache. */
export function resetPriceCache() {
  memory = undefined
  inflight = undefined
}
