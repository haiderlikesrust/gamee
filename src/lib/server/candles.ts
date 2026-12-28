import { MAX_CANDLES, STEP_MS, STEPS, startOf, type Candle, type CandlesAnswer, type Step } from '../candles'
import { COIN_SUPPLY } from '../types'
import { chain } from './chain'
import type { ChainTrade, Reserves, TradeMark, TradesFrom } from './chain/trades'
import type { GameRef, PoolState, ReserveMark } from './chain/types'
import { all, db, get, run, tx, type GameRow } from './db'
import { startCapSol } from './fees'
import { logError } from './http'
import { feeBpsOf, solPriceUsd } from './lookup'
import { DAY, MINUTE } from './rate'
import { bookTrades, missedIn, soldEver, type Sold } from './traded'

// Candles and volume from the trades themselves. Every trade changes what the coin's own account holds, so one look says
// whether anybody traded. Each trade says what the account held before and after it, so after reading them it is known
// whether one is missing. The candles, the volume and the place in the list of trades are written together, so a trade
// counts once, whatever is cut off, started twice or put back from a copy.
//
// Where the trades cannot be read, a coin that is too busy or an RPC that is behind, the looks themselves are kept: true
// prices, but not all of them. Those minutes are marked as rough for good, unless the trades are read after all.

/** Transactions read per look and coin, and per minute for all coins of this process. */
const READS = 60
const READS_PER_MINUTE = 1200
/** With more trades than this waiting, and new ones coming faster than half of what is read, nobody catches up. A sample is read instead. */
const BACKLOG = 600
/** So many of a long list are read first, to see how many of them are trades at all. */
const PROBE = 20
const LOOK_EVERY = 15_000
/** Looks without any progress before the reader goes on without what it cannot get. While other trades still come in it waits longer. */
const TRIES = 4
const TRIES_BUSY = 12

/** Days that minutes and quarters of an hour are kept. After that there are only hours. */
const MINUTES_KEPT = 8
const QUARTERS_KEPT = 90

interface State {
  game_id: string; pool: string | null; signature: string | null; slot: number; seen: string
  known: string; waited: string; look: string; at: number; close: number; cap: number
  gap: number; looks_from: number | null; tries: number; start: number; bond: number; thinned: number; rev: number
}
interface Line { ts: number; look: number; span: number; o: number; h: number; l: number; c: number; u: number; v: number; rough: number }

const COLUMNS = 'ts, look, span, o, h, l, c, sol_usd u, v, rough'
const minuteOf = (ts: number) => Math.floor(ts / MINUTE) * MINUTE
const capOf = (price: number) => price * COIN_SUPPLY
const good = (n: number) => Number.isFinite(n) && n > 0
const stateOf = (gameId: string) => get<State>('SELECT * FROM candle_state WHERE game_id = ?', gameId)

// ---- Writing. Everything here runs inside tx(). ------------------------------------

/** Puts one price into its minute. open: the market cap right before it, because a pool only moves when somebody trades. */
function add(gameId: string, look: 0 | 1, at: number, cap: number, open: number, solUsd: number, volume: number, rough: boolean) {
  run(`INSERT INTO candles(game_id, ts, look, span, o, h, l, c, sol_usd, v, rough) VALUES(?1, ?2, ?3, 1, ?4, MAX(?4, ?5), MIN(?4, ?5), ?5, ?6, ?7, ?8)
       ON CONFLICT(game_id, ts, look) DO UPDATE SET h = MAX(h, excluded.h), l = MIN(l, excluded.l), c = excluded.c, sol_usd = excluded.sol_usd, v = v + excluded.v, rough = MAX(rough, excluded.rough)`,
    gameId, minuteOf(at), look, open, cap, solUsd, volume, rough ? 1 : 0)
}

/** What an account holds, as short text. A full curve keeps it until the pool opens. */
const holding = (at: string, r: { coin: bigint | string; quote: bigint | string }) => `${at === 'pool' ? 'pool' : 'curve'} ${r.coin} ${r.quote}`
const placeIn = (known: string) => known.split(' ')[0]

/**
 * The first line of a coin's candles. Its trades are read from the first one on, also when it was put back from the chain. A
 * coin that was launched elsewhere begins with what its account holds now: what came before is not counted and not drawn.
 */
export function openCandles(gameId: string, pool: Pick<PoolState, 'startPrice' | 'bondPrice' | 'priceQuote' | 'mark'>): void {
  if (stateOf(gameId)) return
  tx(() => {
    if (stateOf(gameId)) return
    const g = get<GameRow>('SELECT * FROM games WHERE id = ?', gameId)!, late = g.origin === 'registered'
    const [start, bond] = [capOf(pool.startPrice), capOf(pool.bondPrice)].map((n) => (good(n) ? n : 0)) as [number, number]
    const cap = capOf(pool.priceQuote)
    // rev starts anywhere, so that an answer kept in memory never fits another database.
    run('INSERT INTO candle_state(game_id, rev, known, waited, look, close, cap, gap, start, bond) VALUES(?,?,?,?,?,?,?,?,?,?)', gameId, Math.floor(Math.random() * 2 ** 48),
      late ? holding(pool.mark.at, pool.mark) : '', late ? pool.mark.waiting : '', late ? JSON.stringify(pool.mark) : '', late ? cap : start || cap, late ? cap : 0, late ? minuteOf(Date.now()) : 0, start, bond)
  })
}

/** Lines of the same minute, one from trades and one from looks. After a gap they saw different trades, otherwise the look saw them all. */
const both = (ts: number, gap: number, trades: number, look: number) => (ts <= gap ? trades + look : Math.max(trades, look))

/** Old minutes become quarters of an hour, and old quarters hours. A year of a coin that trades every minute stays below 30,000 lines. */
function thin(gameId: string, s: Pick<State, 'thinned' | 'gap'>, today: number) {
  for (const [span, days] of [[15, MINUTES_KEPT], [60, QUARTERS_KEPT]] as const) {
    const from = s.thinned ? s.thinned - days * DAY : 0
    const lines = all<Line>(`SELECT ${COLUMNS} FROM candles WHERE game_id = ? AND ts >= ? AND ts < ? AND span <= ? ORDER BY ts, look`, gameId, from, today - days * DAY, span)
    for (let i = 0; i < lines.length;) {
      const first = lines[i]!
      const ts = Math.floor(first.ts / (span * MINUTE)) * span * MINUTE
      const sum: Line = { ...first, ts, look: 0, span }
      let n = i + 1
      for (; n < lines.length && lines[n]!.ts < ts + span * MINUTE; n++) {
        const [x, prior] = [lines[n]!, lines[n - 1]!]
        Object.assign(sum, { h: Math.max(sum.h, x.h), l: Math.min(sum.l, x.l), c: x.c, u: x.u, rough: Math.max(sum.rough, x.rough) })
        sum.v += x.ts === prior.ts ? both(x.ts, s.gap, prior.v, x.v) - prior.v : x.v
      }
      if (n > i + 1 || first.span !== span) {
        run('DELETE FROM candles WHERE game_id = ? AND ts >= ? AND ts < ?', gameId, ts, ts + span * MINUTE)
        run('INSERT INTO candles(game_id, ts, look, span, o, h, l, c, sol_usd, v, rough) VALUES(?,?,0,?,?,?,?,?,?,?,?)', gameId, ts, span, sum.o, sum.h, sum.l, sum.c, sum.u, sum.v, sum.rough)
      }
      i = n
    }
  }
}

// ---- Reading the trades --------------------------------------------------------------

const room = { left: READS_PER_MINUTE, at: 0 }
function takeRoom(want: number): number {
  const now = Date.now()
  room.left = Math.min(READS_PER_MINUTE, room.left + (Math.max(0, now - room.at) / MINUTE) * READS_PER_MINUTE)
  room.at = now
  const got = Math.min(want, Math.floor(room.left))
  room.left -= got
  return got
}

interface Read extends ChainTrade { place: 'curve' | 'pool' }
interface Found {
  trades: Read[]
  /** The place after them. Null when it is still the same. */
  to: TradesFrom | null
  /** Nothing newer waits. Otherwise next is when the first one that waits happened. */
  all: boolean
  next: number | null
  /** There was too much. The trades are a sample of what lies between the old place and the new one. */
  sample: boolean
  /** How many times more transactions there were than were read. */
  times: number
}

/** n of them, evenly spread, and always the newest. */
const spread = <T>(list: T[], n: number) => (list.length <= n ? list : Array.from({ length: n }, (_, i) => list[Math.round(((i + 1) * list.length) / n) - 1]!))

/**
 * What was found in transactions that lie beyond the place of the reader, by coin and signature. Most often nothing: anybody can
 * name a pool without trading there. So none is read twice, and only trades decide whether a coin is too busy.
 */
const ahead = new Map<string, Map<string, ChainTrade[]>>()

async function readOn(ref: GameRef, s: State): Promise<Found | null> {
  const from: TradesFrom = { pool: s.pool, signature: s.signature, slot: s.slot, seen: JSON.parse(s.seen) as string[] }
  const demo = chain().mode === 'demo'
  const most = demo ? 5000 : takeRoom(READS)
  if (!most) return null
  let used = 0
  try {
    const { marks, whole: allOfThem } = await chain().newTrades(ref, from)
    // What was before the first look of a coin that was launched elsewhere is not ours to count.
    const skip = from.signature ? 0 : marks.filter((m) => m.at !== null && m.at < s.gap).length
    const fresh = marks.slice(skip), whole = allOfThem || skip > 0
    // After a stopped worker or a restored backup there can be as many, but they stopped coming long ago.
    const pace = (fresh.length * LOOK_EVERY) / Math.max(LOOK_EVERY, Date.now() - (fresh[0]?.at ?? Date.now()))
    const known = ahead.get(ref.gameId) ?? new Map<string, ChainTrade[]>(), waits = new Set(fresh.map((m) => m.signature))
    for (const signature of known.keys()) if (!waits.has(signature)) known.delete(signature)
    ahead.set(ref.gameId, known)
    const unread = () => fresh.filter((m) => !known.has(m.signature))
    const readThese = async (list: TradeMark[]) => {
      if (!list.length) return
      used += list.length
      const read = await chain().readTrades(ref, list)
      read.forEach((t, i) => { if (t) known.set(list[i]!.signature, t) })
    }
    let busy = !demo && fresh.length > BACKLOG && pace > READS / 2
    if (busy && whole) {
      await readThese(spread(unread(), Math.min(PROBE, most)))
      const seen = fresh.flatMap((m) => known.get(m.signature)?.length ?? []), share = seen.filter((n) => n > 0).length / Math.max(seen.length, 1)
      busy = fresh.length * share > BACKLOG && pace * share > READS / 2
    }
    const sample = !whole || busy || (s.tries >= TRIES && fresh.length > 0)
    await readThese(sample ? spread(unread(), most - used) : unread().slice(0, most - used))
    const end = sample ? -1 : fresh.findIndex((m) => !known.has(m.signature)), picked = sample ? fresh.filter((m) => known.has(m.signature)) : end < 0 ? fresh : fresh.slice(0, end)
    const done = sample ? marks.length : skip + picked.length
    const last = marks[done - 1]
    const twins = last ? marks.slice(0, done).filter((m) => m.pool === last.pool && m.slot === last.slot).map((m) => m.signature) : []
    const trades = picked.flatMap((m) => known.get(m.signature)!.map((x): Read => ({ ...x, place: m.pool === ref.pool ? 'curve' : 'pool' })))
    // The first minute also has trades from right before that first look.
    const first = from.signature || !s.known ? 0 : Math.max(trades.findIndex((t) => holding(t.place, t.before) === s.known), 0)
    return {
      trades: trades.slice(first), times: Math.max(fresh.length / Math.max(picked.length, 1), 1),
      to: last ? { pool: last.pool, signature: last.signature, slot: last.slot, seen: [...(last.pool === from.pool && last.slot === from.slot ? from.seen : []), ...twins].slice(-300) } : null,
      all: done === marks.length, next: marks[done]?.at ?? null, sample,
    }
  } finally {
    if (!demo) room.left += most - used
  }
}

/** Whether reading these trades leads from what was known to what the look has seen. holes: the ones before which something is missing. */
function follow(known: string, trades: Read[], seen: string, bondPrice: number): { arrived: boolean; end: string; holes: Read[] } {
  const holes: Read[] = []
  let at = known, arrived = at === seen
  for (const t of trades) {
    const [before, after] = [t.before, t.after].map((r) => holding(t.place, r)) as [string, string]
    if (at && at !== before && placeIn(at) === t.place) holes.push(t)
    at = after
    arrived ||= at === seen
  }
  // The pool opens by itself when the last trade has filled the curve, and nobody has traded there yet.
  const [, coin, quote] = at.split(' '), full = Number(quote) / 1e9 / (Number(coin) / 1e6) >= bondPrice * 0.9999
  if (!arrived && at && placeIn(at) === 'curve' && placeIn(seen) === 'pool' && full) return { arrived: true, end: seen, holes }
  return { arrived, end: at, holes }
}

/** After a look at the pool: brings the candles and the volume up to date with it. A coin that nobody traded costs one short query and no call. Never throws. */
export async function followTrades(ref: GameRef, pool: PoolState, solUsd: number): Promise<void> {
  try {
    let was = stateOf(ref.gameId)
    const cap = capOf(pool.priceQuote)
    if (!was || !good(cap) || !good(solUsd)) return
    const seen = holding(pool.mark.at, pool.mark)
    if (was.known === '' && pool.place === 'curve' && pool.quoteRaised === 0n) {
      // Every sale leaves at least one lamport behind, so nobody has ever traded it.
      run(`UPDATE candle_state SET known = ?, waited = ? WHERE game_id = ? AND known = ''`, seen, pool.mark.waiting, ref.gameId)
      was = stateOf(ref.gameId)!
    }
    const due = seen !== was.known
    if (!due && was.thinned >= startOf('1d', Date.now()) && (was.start || !good(pool.startPrice)) && was.looks_from === null && was.cap === cap) return
    let found: Found | null = null
    // Without an answer the look itself is kept, and the next look asks again from the same place.
    if (due) found = await readOn(ref, was).catch((e: unknown) => { logError(`trades of ${ref.gameId}`, e); return null })
    const now = Date.now(), before = was
    tx(() => settle(before, found, { cap, seen, mark: pool.mark, fees: pool.fees, solUsd, start: capOf(pool.startPrice), bond: capOf(pool.bondPrice), bondPrice: pool.bondPrice, due }, now))
    // Nothing lies beyond the place any more.
    if (found?.all) ahead.delete(ref.gameId)
  } catch (e) {
    logError(`candles of ${ref.gameId}`, e)
  }
}

interface Look { cap: number; seen: string; mark: ReserveMark; fees: PoolState['fees']; solUsd: number; start: number; bond: number; bondPrice: number; due: boolean }

const absolute = (n: bigint) => (n < 0n ? -n : n)
/** Volume from the creator fees that came in meanwhile. Null when somebody collected them, or when they cannot tell. */
const fromFees = (before: string, look: Look): bigint | null => {
  const more = before === '' ? -1n : BigInt(look.mark.waiting) - BigInt(before)
  return more > 0n && look.fees.creatorBps > 0 ? (more * 10_000n) / BigInt(look.fees.creatorBps) : null
}

function settle(was: State, found: Found | null, look: Look, now: number) {
  const id = was.game_id
  const s = stateOf(id)!
  const { cap, solUsd } = look
  let changed = false
  /** Trades happened that are not in the candles. */
  let behind = look.due && s.known !== look.seen
  let givenUp = false
  const sold: Sold[] = []
  /** What was traded in a look whose trades nobody could read. */
  const guess = (quote: bigint, at: number): Sold => ({ at, quote, fees: (quote * BigInt(look.fees.totalBps)) / 10_000n, creator: (quote * BigInt(look.fees.creatorBps)) / 10_000n })
  const dropLooks = (before = Number.MAX_SAFE_INTEGER) => {
    if (s.looks_from === null) return
    if (run('DELETE FROM candles WHERE game_id = ? AND look = 1 AND ts > ? AND ts >= ? AND ts < ?', id, s.gap, s.looks_from, before).changes) changed = true
    s.looks_from = before > now ? null : Math.max(s.looks_from, before)
  }
  /** times: how many trades it stands for. */
  const take = (t: ChainTrade, layer: 0 | 1, times = 1) => {
    const to = capOf(t.price), part = (n: bigint) => (times === 1 ? n : BigInt(Math.round(Number(n) * times)))
    if (!good(to) || t.volume < 0n) return
    // Never before the trade before it, and never later than now, whatever the block says.
    s.at = Math.max(s.at, Math.min(Number.isFinite(t.at) ? t.at : now, now))
    add(id, layer, s.at, to, s.close || to, solUsd, Number(part(t.volume)) / 1e9, layer === 1 || minuteOf(s.at) <= s.gap)
    sold.push({ at: s.at, quote: part(t.volume), fees: part(t.fee), creator: part(t.creatorFee) })
    if (s.at < s.thinned - MINUTES_KEPT * DAY) s.thinned = 0
    s.close = to
    changed = true
  }

  // The site and the worker may look at the same time. Whoever comes second finds the place moved and leaves it alone.
  if (found && s.signature === was.signature && s.slot === was.slot && s.pool === was.pool && s.known === was.known && s.tries === was.tries) {
    if (found.to) Object.assign(s, { pool: found.to.pool, signature: found.to.signature, slot: found.to.slot, seen: JSON.stringify(found.to.seen) })
    if (found.sample) {
      dropLooks()
      // The last minute that was read is not whole any more, and goes on from the sample.
      if (s.at && minuteOf(s.at) > s.gap) run('UPDATE candles SET look = 1, rough = 1 WHERE game_id = ? AND ts = ? AND look = 0', id, minuteOf(s.at))
      const read = found.trades.reduce((n, t) => n + Number(t.volume), 0), swept = get('SELECT 1 FROM fees_in WHERE game_id = ? AND at >= ?', id, s.at) !== undefined
      // The fees that came in say it exactly, as long as nobody has collected them in between. Then they are far from what the sample says.
      const exact = swept ? null : fromFees(s.waited, look), times = exact !== null && read > 0 && Number(exact) / read < found.times * 3 && Number(exact) / read > found.times / 3 ? Number(exact) / read : found.times
      for (const t of found.trades) take(t, 1, times)
      bookTrades(id, sold.splice(0), true)
      s.gap = minuteOf(found.trades.length ? s.at : now)
      if (!found.trades.length) givenUp = true
      Object.assign(s, { known: look.seen, waited: look.mark.waiting, tries: 0 })
      behind = givenUp
    } else {
      const way = follow(s.known, found.trades, look.seen, look.bondPrice), moved = found.to !== null, missed: number[] = []
      for (const t of found.trades) {
        take(t, 0)
        // Nothing asks for what the list has left out, so what is there counts and the minute says that it is not all.
        if (way.holes.includes(t)) { run('UPDATE candles SET rough = 1 WHERE game_id = ? AND ts = ?', id, minuteOf(s.at)); missed.push(s.at) }
      }
      bookTrades(id, sold.splice(0))
      for (const at of missed) missedIn(id, at)
      s.known = way.end
      if (!found.all) {
        behind = true
        s.tries = moved ? 0 : s.tries + 1
        if (found.next !== null) dropLooks(minuteOf(found.next))
      } else if (way.arrived) {
        behind = false
        dropLooks()
        s.tries = 0
        // Only then it is known what waited after the last trade.
        s.waited = s.known === look.seen ? look.mark.waiting : ''
      } else {
        // The list ends before the look does: this RPC is a little behind, or it has forgotten something for good.
        behind = true
        givenUp = ++s.tries >= (moved ? TRIES_BUSY : TRIES)
      }
    }
    if (givenUp) {
      if (s.at) run('UPDATE candles SET rough = 1 WHERE game_id = ? AND ts = ?', id, minuteOf(s.at))
      // What the looks have seen is all that there will ever be about this time.
      const looks = s.looks_from === null ? [] : all<{ ts: number; v: number }>('SELECT ts, v FROM candles WHERE game_id = ? AND look = 1 AND ts >= ? AND ts > ?', id, s.looks_from, s.gap)
      bookTrades(id, looks.map((l) => guess(BigInt(Math.round(l.v * 1e9)), l.ts)), true)
      Object.assign(s, { known: look.seen, waited: look.mark.waiting, tries: 0, gap: minuteOf(now), close: cap })
    }
  }

  const before = s.cap || s.close || cap, last = s.look ? (JSON.parse(s.look) as ReserveMark) : null
  if (behind && (!last || holding(last.at, last) !== look.seen)) {
    // Since the look before this one. When the fees do not say it, at least so much was traded.
    const part = last?.at === look.mark.at ? fromFees(last.waiting, look) ?? absolute(BigInt(look.mark.quote) - BigInt(last.quote)) : fromFees('0', look) ?? 0n
    add(id, 1, now, cap, before, solUsd, Number(part) / 1e9, true)
    if (givenUp) bookTrades(id, [guess(part, now)], true)
    s.looks_from ??= minuteOf(now)
    changed = true
  }
  if (givenUp) s.looks_from = null
  Object.assign(s, { look: JSON.stringify(look.mark), cap })
  if (!s.start && good(look.start)) Object.assign(s, { start: look.start, bond: good(look.bond) ? look.bond : 0 })
  const today = startOf('1d', now)
  if (s.thinned < today) { thin(id, s, today); s.thinned = today }
  run(`UPDATE candle_state SET pool = ?, signature = ?, slot = ?, seen = ?, known = ?, waited = ?, look = ?, at = ?, close = ?, cap = ?, gap = ?, looks_from = ?, tries = ?, start = ?, bond = ?, thinned = ?, rev = rev + ? WHERE game_id = ?`,
    s.pool, s.signature, s.slot, s.seen, s.known, s.waited, s.look, s.at, s.close, s.cap, s.gap, s.looks_from, s.tries, s.start, s.bond, s.thinned, changed ? 1 : 0, id)
  run('UPDATE games SET volume_usd = ? WHERE id = ?', (Number(soldEver(id)) / 1e9) * solUsd, id)
}

// ---- For the page -------------------------------------------------------------------------

/** Enough digits for any screen, and a third of the bytes. */
const short = (n: number) => Number(n.toPrecision(8))

/** The newest candles that start in [from, to), oldest first. */
function scan(gameId: string, step: Step, from: number, to: number, most: number, gap: number): { candles: Candle[]; rough: number[]; more: boolean; since?: number } {
  const [ms, minutes] = [STEP_MS[step], STEP_MS[step] / MINUTE]
  const candles: Candle[] = []
  const rough: number[] = []
  let more = false
  let since: number | undefined
  let now: Candle | undefined
  let look: Line | undefined
  const lines = db().prepare(`SELECT ${COLUMNS} FROM candles WHERE game_id = ? AND ts >= ? AND ts < ? ORDER BY ts DESC, look DESC`).iterate(gameId, from, to) as unknown as Iterable<Line>
  for (const x of lines) {
    // From here on the minutes were put together, and nothing finer is left.
    if (x.span > minutes) { since = Math.ceil((x.ts + x.span * MINUTE) / ms) * ms; break }
    const t = Math.floor(x.ts / ms) * ms
    if (now?.[0] !== t) {
      if (candles.length === most) { more = true; break }
      candles.push(now = [t, x.o, x.h, x.l, x.c, x.u, 0])
    } else {
      now[1] = x.o
      if (x.h > now[2]) now[2] = x.h
      if (x.l < now[3]) now[3] = x.l
    }
    now[6] += look?.ts === x.ts ? both(x.ts, gap, x.v, look.v) - look.v : x.v
    if (x.rough && rough.at(-1) !== t) rough.push(t)
    look = x.look ? x : undefined
  }
  for (const c of candles) for (let i = 1; i < 7; i++) c[i] = short(c[i]!)
  return { candles: candles.reverse(), rough: rough.reverse(), more, since }
}

/** A step makes sense when it gives a few candles, and when its candles are still kept. */
export function stepsOf(age: number, finest: number): Step[] {
  const fit = STEPS.filter((s) => STEP_MS[s] / MINUTE >= finest && (s === '1m' || age >= 6 * STEP_MS[s]))
  return fit.length ? fit : [STEPS.find((s) => STEP_MS[s] / MINUTE >= finest)!]
}

type Kept = ReturnType<typeof scan> & { rev: number; bucket: number; live: Candle | undefined; last: Pick<Line, 'c' | 'u' | 'span'> | undefined }
/** The last answers, shared by everybody who looks at the same coin. They hold until a trade or the next candle. */
const kept = new Map<string, Kept>()
const KEEP = 300

/** True when the chain was never asked about this coin, so one look is worth it. A coin from before this site used pump.fun is not read any more. */
export const needsLook = (gameId: string) => !stateOf(gameId)?.start && get('SELECT 1 FROM games WHERE id = ? AND config IS NULL', gameId) !== undefined

/** The answer of /api/games/<address>/candles. Only reads this database. */
export function candlesOf(row: GameRow, step: Step, before?: number): CandlesAnswer {
  // A coin whose first look has not worked yet has a price and nothing else.
  const s = stateOf(row.id) ?? { rev: -1, gap: 0, start: 0, bond: 0, cap: capOf(row.price_quote), close: 0 }
  const now = Date.now()
  const bucket = startOf(step, now)
  const key = `${row.id}/${step}`
  let a = kept.get(key)
  if (a?.rev !== s.rev || a.bucket !== bucket) {
    const live = scan(row.id, step, bucket, Number.MAX_SAFE_INTEGER, 1, s.gap)
    a = {
      ...scan(row.id, step, 0, bucket, MAX_CANDLES, s.gap), rev: s.rev, bucket, live: live.candles[0],
      last: get('SELECT c, sol_usd u, span FROM candles WHERE game_id = ? ORDER BY ts DESC, look DESC LIMIT 1', row.id),
    }
    if (live.rough.length) a.rough.push(...live.rough)
    kept.delete(key)
    kept.set(key, a)
    if (kept.size > KEEP) kept.delete(kept.keys().next().value!)
  }
  // Candles that end before that moment. The chart passes the start of its oldest one.
  const page = before !== undefined && before < bucket ? scan(row.id, step, 0, startOf(step, before), MAX_CANDLES, s.gap) : a
  const solUsd = short(solPriceUsd(row) || a.last?.u || 0)
  const start = s.start || startCapSol() || s.close || s.cap
  const flat = short(a.last?.c ?? (s.cap || s.close || start))
  const launchedAt = row.launched_at ?? row.created_at
  return {
    step, candles: page.candles, more: page.more, launchedAt, start: short(start), bond: row.graduated_at || !s.bond ? null : short(s.bond), now,
    // SOL moves without a trade. The candle stands still in SOL, and only its dollars follow.
    live: a.live ? [...a.live.slice(0, 5), solUsd || a.live[5], a.live[6]] as Candle : [bucket, flat, flat, flat, flat, solUsd, 0],
    steps: stepsOf(now - launchedAt, a.last?.span ?? 1),
    ...(page.since !== undefined && { since: page.since }),
    ...(page.rough.length ? { rough: page.rough } : {}),
  }
}
