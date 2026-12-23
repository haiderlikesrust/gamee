import { MAX_CANDLES, STEP_MS, STEPS, startOf, type Candle, type CandlesAnswer, type Step } from '../candles'
import { COIN_SUPPLY } from '../types'
import { chain } from './chain'
import type { ChainTrade, TradeMark, TradesFrom } from './chain/trades'
import type { GameRef, PoolState } from './chain/types'
import { all, db, get, run, tx, type GameRow } from './db'
import { env } from './env'
import { logError } from './http'
import { solPriceUsd } from './lookup'
import { DAY, HOUR, MINUTE } from './rate'
import { hourOf, volumeOf } from './traded'

// Candles from the trades themselves. The pool knows the fees of its whole life, so one look says whether anybody traded,
// and after reading the trades their fees say whether one is missing. The candles and the place in the list of trades are
// written together, so a trade counts once, whatever is cut off, started twice or put back from a copy.
//
// Where the trades cannot be read, a coin that is too busy or an RPC that is behind, the looks themselves are kept: true
// prices, but not all of them. Those minutes are marked as rough for good, unless the trades are read after all.

/** Transactions read per look and coin, and per minute for all coins of this process. */
const READS = 60
const READS_PER_MINUTE = 1200
/** With more than this waiting, and new ones coming faster than half of what is read, nobody catches up. A sample is read instead. */
const BACKLOG = 600
const LOOK_EVERY = 15_000
/** Looks without any progress before the reader goes on without what it cannot get. While other trades still come in it waits longer. */
const TRIES = 4
const TRIES_BUSY = 12

/** Days that minutes and quarters of an hour are kept. After that there are only hours. */
const MINUTES_KEPT = 8
const QUARTERS_KEPT = 90

interface State {
  game_id: string; pool: string | null; signature: string | null; slot: number; seen: string
  fees: string; listed: string; looked: string; at: number; close: number; cap: number
  gap: number; looks_from: number | null; tries: number; short: string; start: number; bond: number; thinned: number; rev: number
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

/**
 * The first line of a coin's candles. One from before there were candles gets them from the prices that were written down
 * once a minute: rough, and only for hours in which somebody traded, because the dollar price also moves with SOL.
 */
export function openCandles(gameId: string, pool: Pick<PoolState, 'startPrice' | 'bondPrice' | 'priceQuote' | 'totalFeesQuote'>): void {
  if (stateOf(gameId)) return
  tx(() => {
    if (stateOf(gameId)) return
    const g = get<GameRow>('SELECT * FROM games WHERE id = ?', gameId)!
    const sol = solPriceUsd(g)
    const last = get<{ ts: number | null }>('SELECT MAX(ts) ts FROM prices WHERE game_id = ?', gameId)!.ts
    const old = last !== null && good(sol)
    const until = old ? get<{ fees: string }>('SELECT fees FROM traded_until WHERE game_id = ?', gameId)?.fees : undefined
    const [start, bond] = [capOf(pool.startPrice), capOf(pool.bondPrice)].map((n) => (good(n) ? n : 0)) as [number, number]
    const cap = capOf(g.price_quote)
    // Without old prices the trades are read from the first one on, also for a coin that was put back from the chain.
    // Unknown is only what was traded before the look: one lamport less makes the reader ask for what is new.
    const before = until ?? (old && pool.totalFeesQuote > 0n ? String(pool.totalFeesQuote - 1n) : '0')
    // rev starts anywhere, so that an answer kept in memory never fits another database.
    run('INSERT INTO candle_state(game_id, rev, fees, looked, close, cap, gap, start, bond) VALUES(?,?,?,?,?,?,?,?,?)', gameId, Math.floor(Math.random() * 2 ** 48),
      before, before, old ? cap : start || capOf(pool.priceQuote), old ? cap : 0, old ? minuteOf(last) : 0, start, bond)
    if (old) fromPrices(gameId, sol, cap, start)
  })
}

function fromPrices(gameId: string, sol: number, cap: number, start: number) {
  const traded = new Map(all<{ hour: number; quote: string }>('SELECT hour, quote FROM traded WHERE game_id = ?', gameId).map((r) => [r.hour, Number(r.quote) / 1e9]))
  const looked = new Set(all<{ hour: number }>('SELECT hour FROM site_hours').map((r) => r.hour))
  let before = start
  const kept: { ts: number; o: number; c: number }[] = []
  for (const p of all<{ ts: number; usd: number }>('SELECT ts, market_cap_usd usd FROM prices WHERE game_id = ? ORDER BY ts', gameId)) {
    const now = p.usd / sol
    if (!good(now)) continue
    const quiet = looked.has(hourOf(p.ts)) && !traded.has(hourOf(p.ts))
    if (!quiet && Math.abs(now / (before || now) - 1) > 1e-6) kept.push({ ts: p.ts, o: before || now, c: now })
    before = quiet && kept.length ? before : now
  }
  // The price of the last look is known exactly.
  if (kept.length) kept.at(-1)!.c = cap
  const perHour = new Map<number, number>()
  for (const k of kept) perHour.set(hourOf(k.ts), (perHour.get(hourOf(k.ts)) ?? 0) + 1)
  // The volume is known by the hour. Its minutes share it, so hours and days are right.
  for (const k of kept) add(gameId, 1, k.ts, k.c, k.o, sol, (traded.get(hourOf(k.ts)) ?? 0) / perHour.get(hourOf(k.ts))!, true)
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

interface Found {
  trades: ChainTrade[]
  /** The place after them. Null when it is still the same. */
  to: TradesFrom | null
  /** Nothing newer waits. Otherwise next is when the first one that waits happened. */
  all: boolean
  next: number | null
  /** There was too much. The trades are a sample of what lies between the old place and the new one. */
  sample: boolean
}

/** n of them, evenly spread, and always the newest. */
const spread = <T>(list: T[], n: number) => (list.length <= n ? list : Array.from({ length: n }, (_, i) => list[Math.round(((i + 1) * list.length) / n) - 1]!))

async function readOn(ref: GameRef, s: State): Promise<Found | null> {
  const from: TradesFrom = { pool: s.pool, signature: s.signature, slot: s.slot, seen: JSON.parse(s.seen) as string[] }
  const demo = chain().mode === 'demo'
  const most = demo ? 5000 : takeRoom(READS)
  if (!most) return null
  let used = 0
  try {
    const { marks, whole } = await chain().newTrades(ref, from)
    // What was before the first look of a coin with old prices is in those prices already.
    const skip = from.signature ? 0 : marks.filter((m) => m.at !== null && m.at < s.gap).length
    const fresh = marks.slice(skip)
    // After a stopped worker or a restored backup there can be as many, but they stopped coming long ago.
    const pace = (fresh.length * LOOK_EVERY) / Math.max(LOOK_EVERY, Date.now() - (fresh[0]?.at ?? Date.now()))
    const sample = !whole || (!demo && fresh.length > BACKLOG && pace > READS / 2) || (s.tries >= TRIES && fresh.length > 0)
    const picked = sample ? spread(fresh, most) : fresh.slice(0, most)
    used = picked.length
    const read = picked.length ? await chain().readTrades(ref, picked) : []
    const hole = read.indexOf(null)
    const done = sample ? marks.length : skip + (hole < 0 ? read.length : hole)
    const last = marks[done - 1]
    const twins = last ? marks.slice(0, done).filter((m) => m.pool === last.pool && m.slot === last.slot).map((m) => m.signature) : []
    return {
      trades: (sample ? read : read.slice(0, done - skip)).flatMap((t) => t ?? []),
      to: last ? { pool: last.pool, signature: last.signature, slot: last.slot, seen: [...(last.pool === from.pool && last.slot === from.slot ? from.seen : []), ...twins].slice(-300) } : null,
      all: done === marks.length, next: marks[done]?.at ?? null, sample,
    }
  } finally {
    if (!demo) room.left += most - used
  }
}

/** After a look at the pool: brings the candles up to date with it. A coin that nobody traded costs one short query and no call. Never throws. */
export async function followTrades(ref: GameRef, pool: PoolState, solUsd: number, feeBps: number): Promise<void> {
  try {
    const was = stateOf(ref.gameId)
    const cap = capOf(pool.priceQuote)
    if (!was || !good(cap) || !good(solUsd)) return
    const total = String(pool.totalFeesQuote)
    const due = total !== was.fees && total !== was.listed
    if (!due && was.thinned >= startOf('1d', Date.now()) && (was.start || !good(pool.startPrice))) return
    let found: Found | null = null
    // Without an answer the look itself is kept, and the next look asks again from the same place.
    if (due) found = await readOn(ref, was).catch((e: unknown) => { logError(`trades of ${ref.gameId}`, e); return null })
    const now = Date.now()
    tx(() => settle(was, found, { cap, total: pool.totalFeesQuote, solUsd, feeBps, start: capOf(pool.startPrice), bond: capOf(pool.bondPrice), due }, now))
  } catch (e) {
    logError(`candles of ${ref.gameId}`, e)
  }
}

interface Look { cap: number; total: bigint; solUsd: number; feeBps: number; start: number; bond: number; due: boolean }

function settle(was: State, found: Found | null, look: Look, now: number) {
  const id = was.game_id
  const s = stateOf(id)!
  const { cap, total, solUsd } = look
  const sol = (fees: bigint) => Number(volumeOf(fees, look.feeBps)) / 1e9
  let changed = false
  let fees = BigInt(s.fees)
  /** Trades happened that are not in the candles. */
  let behind = look.due && fees < total && s.listed !== String(total)
  let givenUp = false
  const dropLooks = (before = Number.MAX_SAFE_INTEGER) => {
    if (s.looks_from === null) return
    if (run('DELETE FROM candles WHERE game_id = ? AND look = 1 AND ts > ? AND ts >= ? AND ts < ?', id, s.gap, s.looks_from, before).changes) changed = true
    s.looks_from = before > now ? null : Math.max(s.looks_from, before)
  }
  const take = (t: ChainTrade, layer: 0 | 1, volume: number) => {
    const to = capOf(t.price)
    if (!good(to) || !Number.isFinite(volume) || volume < 0) return
    // Never before the trade before it, and never later than now, whatever the block says.
    s.at = Math.max(s.at, Math.min(Number.isFinite(t.at) ? t.at : now, now))
    add(id, layer, s.at, to, s.close || to, solUsd, volume, layer === 1 || minuteOf(s.at) <= s.gap)
    if (s.at < s.thinned - MINUTES_KEPT * DAY) s.thinned = 0
    s.close = to
    changed = true
  }

  // The site and the worker may look at the same time. Whoever comes second finds the place moved and leaves it alone.
  if (found && s.signature === was.signature && s.slot === was.slot && s.pool === was.pool && s.fees === was.fees && s.tries === was.tries) {
    if (found.to) Object.assign(s, { pool: found.to.pool, signature: found.to.signature, slot: found.to.slot, seen: JSON.stringify(found.to.seen) })
    if (found.sample) {
      dropLooks()
      // The last minute that was read is not whole any more, and goes on from the sample.
      if (s.at && minuteOf(s.at) > s.gap) run('UPDATE candles SET look = 1, rough = 1 WHERE game_id = ? AND ts = ? AND look = 0', id, minuteOf(s.at))
      for (const t of found.trades) take(t, 1, sol(total > fees ? total - fees : 0n) / found.trades.length)
      s.gap = minuteOf(found.trades.length ? s.at : now)
      if (!found.trades.length) givenUp = true
      Object.assign(s, { fees: String(total), listed: String(total), looked: found.trades.length ? String(total) : s.looked, tries: 0 })
      behind = givenUp
    } else {
      for (const t of found.trades) { take(t, 0, Number(t.volume) / 1e9); fees += t.fee }
      s.fees = String(fees)
      const moved = found.to !== null
      if (!found.all) {
        behind = true
        s.tries = moved ? 0 : s.tries + 1
        if (found.next !== null) dropLooks(minuteOf(found.next))
      } else if (fees >= total) {
        behind = false
        dropLooks()
        Object.assign(s, { listed: String(total), tries: 0 })
      } else {
        // The list ends before the pool does: this RPC is a little behind, or it has forgotten something for good.
        behind = true
        // What is missing for good is missing in every look. What is only late is a different amount each time.
        const missing = total - fees
        s.short = String(s.tries && BigInt(s.short) < missing ? BigInt(s.short) : missing)
        givenUp = ++s.tries >= (moved ? TRIES_BUSY : TRIES)
        if (givenUp) fees += BigInt(s.short)
      }
    }
    if (givenUp) {
      if (s.at) run('UPDATE candles SET rough = 1 WHERE game_id = ? AND ts = ?', id, minuteOf(s.at))
      if (!found.sample) s.fees = String(fees)
      Object.assign(s, { tries: 0, gap: minuteOf(now), close: cap })
    }
  }

  const before = s.cap || s.close || cap
  const more = total - BigInt(s.looked)
  if (behind && (cap !== before || more > 0n)) {
    add(id, 1, now, cap, before, solUsd, sol(more > 0n ? more : 0n), true)
    s.looks_from ??= minuteOf(now)
    changed = true
  }
  if (givenUp) s.looks_from = null
  // A look that is older than the last one, because the other process was quicker, changes nothing here.
  if (more >= 0n) Object.assign(s, { looked: String(total), cap })
  if (!s.start && good(look.start)) Object.assign(s, { start: look.start, bond: good(look.bond) ? look.bond : 0 })
  const today = startOf('1d', now)
  if (s.thinned < today) { thin(id, s, today); s.thinned = today }
  run(`UPDATE candle_state SET pool = ?, signature = ?, slot = ?, seen = ?, fees = ?, listed = ?, looked = ?, at = ?, close = ?, cap = ?, gap = ?, looks_from = ?, tries = ?, short = ?, start = ?, bond = ?, thinned = ?, rev = rev + ? WHERE game_id = ?`,
    s.pool, s.signature, s.slot, s.seen, s.fees, s.listed, s.looked, s.at, s.close, s.cap, s.gap, s.looks_from, s.tries, s.short, s.start, s.bond, s.thinned, changed ? 1 : 0, id)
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

/** True when the chain was never asked about this coin since there are candles, so one look is worth it. */
export const needsLook = (gameId: string) => !stateOf(gameId)?.start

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
  const start = s.start || (solUsd ? env().START_CAP_USD / solUsd : s.close)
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
