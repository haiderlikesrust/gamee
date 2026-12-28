import { PublicKey, type Connection } from '@solana/web3.js'
import { priceOf } from './pump-math'
import { eventsIn } from './pump-ix'
import type { TxFacts } from './read'
import type { GameRef, ReserveMark } from './types'

// The trades of a coin, one by one, as the chain remembers them. Every trade leaves an event of pump.fun's own program in its
// transaction, with the reserves around it and its exact fee. candles.ts decides how many are read, and keeps the place.

/** Where the reader has been: the newest transaction it has read, in the list of the curve or of the pool after the move. */
export interface TradesFrom {
  pool: string | null
  signature: string | null
  slot: number
  /** What was read of that very slot, in case the RPC forgot the signature and sends the slot again. */
  seen: string[]
}

/** A transaction that names the pool. Whether it traded is only known when it is read. */
export interface TradeMark { signature: string; slot: number; at: number | null; pool: string }

/** The reserves that make the price: coins, and SOL with its virtual part. */
export interface Reserves { coin: bigint; quote: bigint }

export interface ChainTrade {
  /** Block time in milliseconds. */
  at: number
  side: 'buy' | 'sell'
  /** SOL per whole coin after the trade. */
  price: number
  /** Lamports that reached the price, so before any fee. Volume is counted with this. */
  volume: bigint
  /** All fees of the trade, in lamports, and the creator's part of them. */
  fee: bigint
  creatorFee: bigint
  /** The next trade in the same place begins where this one ends, or one is missing. */
  before: Reserves
  after: Reserves
}

const PAGE = 1000
/** More pages than this and the coin is too busy to be read trade by trade anyway. */
const PAGES = 3

export const reservesOf = (m: ReserveMark): Reserves => ({ coin: BigInt(m.coin), quote: BigInt(m.quote) })
const same = (a: Reserves, b: Reserves) => a.coin === b.coin && a.quote === b.quote
/** Whether these trades, oldest first, lead from one state of the coin to the other with none missing. All of one place. */
export const joined = (from: Reserves, trades: Pick<ChainTrade, 'before' | 'after'>[], to: Reserves): boolean =>
  same(trades.reduce<Reserves | null>((at, t) => (at && same(at, t.before) ? t.after : null), from) ?? { coin: -1n, quote: -1n }, to)

const trade = (at: number, side: 'buy' | 'sell', volume: bigint, fee: bigint, creatorFee: bigint, before: Reserves, after: Reserves): ChainTrade =>
  ({ at, side, price: priceOf(after.quote, after.coin), volume, fee, creatorFee, before, after })

/** The trades of one coin in a transaction, in the order in which they happened. pool: the curve, or the pool on PumpSwap. */
export function tradesIn(f: TxFacts, ref: Pick<GameRef, 'mint' | 'pool'>, pool: string): ChainTrade[] {
  if (f.failed) return []
  const at = f.at ?? Date.now(), out: ChainTrade[] = []
  for (const e of eventsIn(f.inner)) {
    if (pool === ref.pool) {
      if (e.name === 'TradeEvent' && e.data.mint === ref.mint) {
        const d = e.data, after = { coin: d.virtual_token_reserves, quote: d.virtual_quote_reserves }, n = d.is_buy ? 1n : -1n
        out.push(trade(at, d.is_buy ? 'buy' : 'sell', d.quote_amount, d.fee + d.creator_fee, d.creator_fee, { coin: after.coin + n * d.token_amount, quote: after.quote - n * d.quote_amount }, after))
      }
      // What a buy that filled the curve spent beyond it. The curve itself has nothing more, so its reserves stay.
      if (e.name === 'PostCompleteBuyEvent' && e.data.mint === ref.mint) {
        const last = out.at(-1), d = e.data
        if (last) out.push({ ...trade(at, 'buy', d.quote_in, d.fee + d.creator_fee, d.creator_fee, last.after, last.after), price: priceOf(d.pool_quote_reserves_after, d.pool_base_reserves_after) })
      }
    } else if ((e.name === 'BuyEvent' || e.name === 'SellEvent') && e.data.pool === pool) {
      const d = e.data, before = { coin: d.pool_base_token_reserves, quote: d.pool_quote_token_reserves + d.virtual_quote_reserves }, fee = d.lp_fee + d.protocol_fee + d.coin_creator_fee
      if (e.name === 'BuyEvent') {
        // Two kinds of buys fill these two fields the other way round. The smaller one is always the one without fees.
        const { quote_amount_in: a, user_quote_amount_in: b } = e.data, volume = a < b ? a : b
        out.push(trade(at, 'buy', volume, fee, d.coin_creator_fee, before, { coin: before.coin - e.data.base_amount_out, quote: before.quote + volume + d.lp_fee }))
      } else {
        const volume = e.data.quote_amount_out
        out.push(trade(at, 'sell', volume, fee, d.coin_creator_fee, before, { coin: before.coin + e.data.base_amount_in, quote: before.quote - volume + d.lp_fee }))
      }
    }
  }
  return out
}

interface Reader { connection: Connection; ready(): Promise<void>; read(signature: string): Promise<TxFacts | null> }

export function tradeReader({ connection, ready, read }: Reader) {
  return {
    async newTrades(ref: GameRef, from: TradesFrom): Promise<{ marks: TradeMark[]; whole: boolean }> {
      await ready()
      // Every trade on the curve is older than every trade in the pool that takes over.
      const pools = ref.ammPool && from.pool === ref.ammPool ? [ref.ammPool] : ref.ammPool ? [ref.pool, ref.ammPool] : [ref.pool]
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
          const f = await read(m.signature)
          return f && tradesIn({ ...f, at: f.at ?? m.at }, ref, m.pool)
        })))
        // What comes after a missing one cannot be used yet.
        if (out.includes(null)) break
      }
      return [...out, ...marks.slice(out.length).map(() => null)]
    },
  }
}
