import bs58 from 'bs58'
import { PublicKey, type Connection, type VersionedTransactionResponse } from '@solana/web3.js'
import type { GameRef } from './types'

// The trades of a coin, one by one, as the chain remembers them. Every swap leaves an event of Meteora's own program in its
// transaction, with the price after it and its exact fee. candles.ts decides how many are read, and keeps the place.

/** Where the reader has been: the newest transaction it has read, in the list of the curve or of the pool after bonding. */
export interface TradesFrom {
  pool: string | null
  signature: string | null
  slot: number
  /** What was read of that very slot, in case the RPC forgot the signature and sends the slot again. */
  seen: string[]
}

/** A transaction that names the pool. Whether it traded is only known when it is read. */
export interface TradeMark { signature: string; slot: number; at: number | null; pool: string }

export interface ChainTrade {
  /** Block time in milliseconds. */
  at: number
  /** SOL per whole coin after the trade. */
  price: number
  /** Lamports that changed hands, fee included. */
  volume: bigint
  /** Its part of PoolState.totalFeesQuote, in lamports. */
  fee: bigint
}

/** One of Meteora's programs, and its own way to read what it wrote. Null for what is not an event. */
export interface EventSource { program: string; decode(base64: string): { name: string; data: unknown } | null }

/** What Anchor puts in front of an event that a program sends to itself. */
const EVENT = Buffer.from('e445a52e51cb9a1d', 'hex')
const PAGE = 1000
/** More pages than this and the coin is too busy to be read trade by trade anyway. */
const PAGES = 3

type Num = { toString(): string }
const big = (v: Num | undefined) => BigInt((v ?? 0).toString())

/**
 * The swaps of one pool in a transaction, in the order in which they happened. Only the program itself can call itself with
 * an event, it checks a signature that nobody else can make. So a stranger's program cannot invent a trade.
 */
export function swapsOf(t: Pick<VersionedTransactionResponse, 'meta' | 'transaction'>, source: EventSource, pool: string, priceOf: (sqrt: Num) => number): Omit<ChainTrade, 'at'>[] {
  if (!t.meta || t.meta.err) return []
  const keys = t.transaction.message.getAccountKeys({ accountKeysFromLookups: t.meta.loadedAddresses }).keySegments().flat()
  const out: (Omit<ChainTrade, 'at'> & { next: string; names: Set<string> })[] = []
  for (const group of [...(t.meta.innerInstructions ?? [])].sort((a, b) => a.index - b.index)) {
    for (const i of group.instructions) {
      if (keys[i.programIdIndex]?.toBase58() !== source.program) continue
      const data = Buffer.from(bs58.decode(i.data))
      if (!data.subarray(0, 8).equals(EVENT)) continue
      const event = source.decode(data.subarray(8).toString('base64'))
      if (!event || !/^evtSwap/i.test(event.name)) continue
      // Newer versions of the events keep the numbers in the event itself, older ones in swapResult.
      const e = event.data as Record<string, unknown> & { pool: Num; tradeDirection: number; swapResult?: Record<string, Num> }
      if (e.pool.toString() !== pool) continue
      const r = (e.swapResult ?? e) as Record<string, Num | undefined>
      const next = r.nextSqrtPrice!
      // One swap is told in several versions of the same event, one after the other. It is still one trade.
      const last = out.at(-1)
      if (last && last.next === next.toString() && !last.names.has(event.name)) { last.names.add(event.name); continue }
      const fee = big(r.tradingFee) + big(r.claimingFee) + big(r.compoundingFee) + big(r.protocolFee)
      const buy = e.tradeDirection === 1
      const volume = buy
        ? big(r.includedFeeInputAmount ?? r.includedTransferFeeAmountIn ?? (e.amountIn as Num | undefined) ?? r.actualInputAmount)
        : big(r.outputAmount ?? r.excludedTransferFeeAmountOut) + fee + big(r.referralFee)
      out.push({ price: priceOf(next), volume, fee, next: next.toString(), names: new Set([event.name]) })
    }
  }
  return out.map(({ price, volume, fee }) => ({ price, volume, fee }))
}

interface Reader { connection: Connection; ready(): Promise<void>; curve: EventSource; damm(): Promise<EventSource>; priceOf(sqrt: Num): number }

export function tradeReader({ connection, ready, curve, damm, priceOf }: Reader) {
  return {
    async newTrades(ref: GameRef, from: TradesFrom): Promise<{ marks: TradeMark[]; whole: boolean }> {
      await ready()
      // Every trade on the curve is older than every trade in the pool that takes over.
      const pools = ref.dammPool && from.pool === ref.dammPool ? [ref.dammPool] : ref.dammPool ? [ref.pool, ref.dammPool] : [ref.pool]
      const marks: TradeMark[] = []
      let whole = true
      for (const pool of pools) {
        const known = from.pool === pool ? from : null
        const found: TradeMark[] = []
        for (let page = 1, before: string | undefined; ; page++) {
          const list = await connection.getSignaturesForAddress(new PublicKey(pool), { limit: PAGE, ...(known?.signature ? { until: known.signature } : {}), ...(before ? { before } : {}) }, 'confirmed')
          // A node that does not know our last signature sends everything it has. Slots tell what is old.
          const fresh = known ? list.filter((s) => s.slot > known.slot || (s.slot === known.slot && !known.seen.includes(s.signature))) : list
          for (const s of fresh) if (!s.err) found.push({ signature: s.signature, slot: s.slot, at: s.blockTime ? s.blockTime * 1000 : null, pool })
          if (list.length < PAGE || fresh.length < list.length) break
          if (page === PAGES) { whole = false; break }
          before = list.at(-1)!.signature
        }
        // They came newest first, also within a slot.
        marks.push(...found.reverse())
      }
      return { marks, whole }
    },

    async readTrades(ref: GameRef, marks: TradeMark[]): Promise<(ChainTrade[] | null)[]> {
      const out: (ChainTrade[] | null)[] = []
      for (let i = 0; i < marks.length; i += 5) {
        out.push(...await Promise.all(marks.slice(i, i + 5).map(async (m) => {
          const t = await connection.getTransaction(m.signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 })
          if (!t?.meta) return null
          const at = t.blockTime ? t.blockTime * 1000 : m.at ?? Date.now()
          return swapsOf(t, m.pool === ref.pool ? curve : await damm(), m.pool, priceOf).map((s) => ({ ...s, at }))
        })))
        // What comes after a missing one cannot be used yet.
        if (out.includes(null)) break
      }
      return [...out, ...marks.slice(out.length).map(() => null)]
    },
  }
}
