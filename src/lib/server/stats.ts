import { COIN_DECIMALS, USD } from '../types'
import { all, get, kvGet, kvSet, type GameRow } from './db'
import { tradeFees } from './fees'
import { logError } from './http'
import { coinPriceUsd, solPriceUsd, utcDay } from './lookup'
import { platformMint } from './platform'
import { DAY, HOUR, MINUTE } from './rate'
import type { Recovered } from './recover'
import { hourOf } from './traded'

// The whole site in numbers. Everything is read from what the site wrote down anyway: the ledger, runs, versions, bugs
// and the hours of traded.ts. The worker works it out once a minute, and everybody gets the same answer until the next one.
//
// The ledger and the runs only ever get longer, so they are read once and then only what is new. That keeps a year of
// a busy site under a tenth of a second.

export const SPANS = ['24h', '7d', '30d', 'all'] as const
export type Span = (typeof SPANS)[number]
/** How long one bar is. Hours and quarters of a day are shown in the time of the reader, the longer ones are days in UTC. */
export type Step = 'hour' | 'quarter' | 'day' | 'week' | 'month'

/** now: in the chosen time. total: since the first coin. */
export interface Count { now: number; total: number }
export interface Series extends Count { bars: number[] }

export interface Ranked {
  mint: string; name: string; symbol: string; logo: string; platform: boolean
  /** Dollars, or players. */
  value: number
  /** Earned: coins in base units. Played: runs. */
  more: string
}

export interface SiteStats {
  /** When it was worked out. */
  at: number
  span: Span
  /** Null until the first coin is launched. Then nothing else in here says anything. */
  began: number | null
  step: Step
  /** Where each bar starts. The last one is still going. */
  starts: number[]
  solUsd: number
  /** since: the hour the recording began. early: what was traded before it, without a time. gaps: hours in each bar that nobody recorded. */
  traded: Series & { since: number | null; early: number; gaps: number[] }
  /** coins: base units of all coins together. wallets: different ones that were paid. */
  earned: Series & { coins: { now: string; total: string }; wallets: Count }
  players: Series
  launched: Series
  runs: Count
  bonded: Count
  versions: Count
  bugs: Count
  /** Dollars that the models really charged. */
  ai: Count
  burned: Count & { coins: { now: string; total: string } }
  /** What the treasuries hold at this moment: lamports, and everything together in dollars. */
  treasuries: { quote: string; usd: number }
  /**
   * Lamports. Everything that traders ever paid, and who got it. waiting: not collected from the pools yet. partly: a game
   * was put back from the chain alone, which may have forgotten old collections, so those are in waiting too.
   */
  fee: { total: string; treasury: string; building: string; meteora: string; waiting: string; partly: boolean }
  top: { traded: Ranked[]; earned: Ranked[]; played: Ranked[] }
}

const LISTED = 5
/** Another number when the shape changes, so nobody reads an answer from before. */
const KEY = 'stats.2'
/** The worker comes once a minute. When it does not, whoever asks works it out. */
const TOO_OLD = 2.5 * MINUTE

// ---- What is read once --------------------------------------------------------------

/** Coins by game and hour. */
type Coins = Map<string, Map<number, bigint>>
/** Somebody, and the hour of their last run. */
type Seen = Map<string, number>

interface Tally {
  /** How far both lists have been read. */
  ledger: number
  run: number
  banks: Map<string, { quote: bigint; coin: bigint }>
  fees: { treasury: bigint; building: bigint }
  paid: Coins
  burned: Coins
  paidWallets: Seen
  ai: Map<number, number>
  runs: Map<number, number>
  gameRuns: Map<string, Map<number, number>>
  /** gone: visitors from long ago. They are only a number, because a visitor has another name every day and never comes back. */
  people: Seen
  gone: number
  peopleIn: Map<string, { seen: Seen; gone: number }>
  /** Who played in an hour. After KEEP a day of them becomes the wallets and the number of the others. */
  hours: Map<number, Set<string>>
  days: Map<number, { wallets: Set<string>; others: number }>
}

const blank = (): Tally => ({
  ledger: 0, run: 0, banks: new Map(), fees: { treasury: 0n, building: 0n }, paid: new Map(), burned: new Map(), paidWallets: new Map(), ai: new Map(),
  runs: new Map(), gameRuns: new Map(), people: new Map(), gone: 0, peopleIn: new Map(), hours: new Map(), days: new Map(),
})
/** Longer than the longest time with a number of its own. */
const KEEP = 35 * DAY
const AT_ONCE = 5000
/** Lets the process answer somebody else before the next piece. */
const breathe = () => new Promise<void>((resolve) => setImmediate(resolve))

const inside = <K, V>(m: Map<K, V>, key: K, make: () => V): V => { let v = m.get(key); if (v === undefined) m.set(key, (v = make())); return v }
const later = (m: Seen, who: string, hour: number) => { if ((m.get(who) ?? 0) < hour) m.set(who, hour) }
const plus = <K>(m: Map<K, number>, key: K, n: number) => m.set(key, (m.get(key) ?? 0) + n)
/** A visitor is "<day>.<hash>", and a session from before there were visitors is only itself. */
const isWallet = (who: string) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(who)

async function readLedger(t: Tally) {
  for (;;) {
    const rows = all<{ id: number; game: string; account: string; kind: string; usd: number; quote: string; coin: string; at: number; who: string | null }>(
      // What counts as spent after a recovery (see level() in reconcile.ts) was never charged by a model.
      `SELECT l.id, l.game_id game, l.account, CASE WHEN l.kind = 'ai_spend' AND l.ref = 'before:' || l.game_id THEN 'before' ELSE l.kind END kind, l.usd, l.quote, l.coin, l.created_at at, CASE WHEN l.kind = 'reward' THEN (SELECT wallet FROM rewards WHERE id = l.ref) END who
       FROM ledger l WHERE l.id > ? ORDER BY l.id LIMIT ${AT_ONCE}`, t.ledger)
    for (const r of rows) {
      const hour = hourOf(r.at)
      if (r.account === 'treasury') {
        const bank = inside(t.banks, r.game, () => ({ quote: 0n, coin: 0n }))
        bank.quote += BigInt(r.quote)
        bank.coin += BigInt(r.coin)
      }
      if (r.kind === 'treasury_fee') t.fees.treasury += BigInt(r.quote)
      else if (r.kind === 'ops_fee') t.fees.building += BigInt(r.quote)
      else if (r.kind === 'ai_spend') plus(t.ai, hour, -r.usd)
      else if (r.kind === 'reward' || r.kind === 'burn') {
        const hours = inside(r.kind === 'reward' ? t.paid : t.burned, r.game, () => new Map<number, bigint>())
        hours.set(hour, (hours.get(hour) ?? 0n) - BigInt(r.coin))
        if (r.who) later(t.paidWallets, r.who, hour)
      }
    }
    if (rows.length) t.ledger = rows.at(-1)!.id
    if (rows.length < AT_ONCE) return
    await breathe()
  }
}

async function readRuns(t: Tally, now: number) {
  for (;;) {
    const rows = all<{ id: number; at: number; game: string; who: string; room: number }>(
      `SELECT r.rowid id, r.started_at at, r.game_id game, COALESCE(s.wallet, s.visitor, s.id) who, s.room FROM runs r JOIN sessions s ON s.id = r.session_id
       WHERE r.rowid > ? ORDER BY r.rowid LIMIT ${AT_ONCE}`, t.run)
    for (const r of rows) {
      // Nothing in a private lobby counts, also not here.
      if (r.room === 2) continue
      const hour = hourOf(r.at)
      plus(t.runs, hour, 1)
      plus(inside(t.gameRuns, r.game, () => new Map<number, number>()), hour, 1)
      later(t.people, r.who, hour)
      later(inside(t.peopleIn, r.game, () => ({ seen: new Map<string, number>(), gone: 0 })).seen, r.who, hour)
      inside(t.hours, hour, () => new Set()).add(r.who)
    }
    const last = rows.at(-1)
    if (last) {
      t.run = last.id
      forget(t, Math.min(now, last.at))
    }
    if (rows.length < AT_ONCE) return
    await breathe()
  }
}

/** Visitors from long ago become a number, so this does not grow with everybody who ever came by. */
function forget(t: Tally, now: number) {
  const before = utcDay(now - KEEP)
  const drop = (seen: Seen) => { let n = 0; for (const [who, hour] of seen) if (hour < before && !isWallet(who)) { seen.delete(who); n++ } return n }
  const old = [...t.hours].filter(([hour]) => hour < before)
  if (old.length === 0) return
  t.gone += drop(t.people)
  for (const g of t.peopleIn.values()) g.gone += drop(g.seen)
  const days = new Map<number, Set<string>>()
  for (const [hour, who] of old) {
    const day = inside(days, utcDay(hour), () => new Set())
    for (const w of who) day.add(w)
    t.hours.delete(hour)
  }
  for (const [day, who] of days) {
    const kept = inside(t.days, day, () => ({ wallets: new Set<string>(), others: 0 }))
    for (const w of who) if (isWallet(w)) kept.wallets.add(w); else kept.others++
  }
}

/** Different players from one moment to another. */
function playersBetween(t: Tally, from: number, to: number): number {
  const who = new Set<string>()
  let others = 0
  for (let day = utcDay(from); day < to; day += DAY) {
    const kept = t.days.get(day)
    if (kept) { others += kept.others; for (const w of kept.wallets) who.add(w) }
  }
  for (const [hour, set] of t.hours) if (hour >= from && hour < to) for (const w of set) who.add(w)
  return who.size + others
}

// ---- Bars -----------------------------------------------------------------------------

const QUARTER = 6 * HOUR
/** Weeks start on Monday, like the contests. */
const weekOf = (ts: number) => utcDay(ts) - ((new Date(ts).getUTCDay() + 6) % 7) * DAY
const START: Record<Step, (ts: number) => number> = {
  hour: hourOf, quarter: (ts) => Math.floor(ts / QUARTER) * QUARTER, day: utcDay, week: weekOf,
  month: (ts) => Date.UTC(new Date(ts).getUTCFullYear(), new Date(ts).getUTCMonth()),
}
const NEXT: Record<Step, (start: number) => number> = {
  hour: (s) => s + HOUR, quarter: (s) => s + QUARTER, day: (s) => s + DAY, week: (s) => s + 7 * DAY,
  month: (s) => Date.UTC(new Date(s).getUTCFullYear(), new Date(s).getUTCMonth() + 1),
}
/** Where a time begins. It includes the hour or the day that is still going, so the bars add up to the number above them. */
const FROM: Record<Span, (now: number) => number> = { '24h': (now) => hourOf(now) - 23 * HOUR, '7d': (now) => START.quarter(now) - 27 * QUARTER, '30d': (now) => utcDay(now) - 29 * DAY, all: () => 0 }

/** A site that is younger than the chosen time starts with its first coin and gets shorter bars, never an empty stretch in front. */
export function barsFor(span: Span, began: number, now: number): { step: Step; starts: number[] } {
  const from = Math.max(FROM[span](now), began)
  const length = now - from
  const step: Step = length <= 36 * HOUR ? 'hour' : length <= 9 * DAY ? 'quarter' : length <= 62 * DAY ? 'day' : length <= 420 * DAY ? 'week' : 'month'
  const starts: number[] = []
  for (let s = START[step](from); s <= now; s = NEXT[step](s)) starts.push(s)
  return { step, starts }
}

/** Which bar a moment is in, or -1 when it is before all of them. */
function barOf(starts: number[], ts: number): number {
  let lo = 0, hi = starts.length
  while (lo < hi) { const mid = (lo + hi) >> 1; if (starts[mid]! <= ts) lo = mid + 1; else hi = mid }
  return lo - 1
}

// ---- The answer -------------------------------------------------------------------------

type Coin = Pick<GameRow, 'id' | 'mint' | 'price_quote' | 'market_cap_usd' | 'volume_usd' | 'graduated_at'> & { launched: number }

const middle = (xs: number[]) => { const s = xs.sort((a, b) => a - b); return s[s.length >> 1] ?? 0 }
const total = (m: Map<unknown, number>) => { let n = 0; for (const v of m.values()) n += v; return n }
const big = (n: bigint) => String(n)

interface Totals { hours: { hour: number; quote: number }[]; tradedNow: Map<string, Record<Exclude<Span, 'all'>, bigint>>; tradedAll: Map<string, { quote: bigint; fees: bigint }> }

function readTraded(now: number, coins: Coin[], t: Tally): Totals {
  const since = SPANS.slice(0, 3).map((s) => FROM[s](now))
  const sum = (when: string) => `CAST(COALESCE(SUM(CASE WHEN hour >= ${when} THEN CAST(quote AS INTEGER) END), 0) AS TEXT)`
  const recent = all<{ id: string; a: string; b: string; c: string }>(`SELECT game_id id, ${sum('?1')} a, ${sum('?2')} b, ${sum('?3')} c FROM traded WHERE hour >= ?3 GROUP BY game_id`, ...since)
  const known = new Map(all<{ id: string; quote: string; fees: string }>('SELECT game_id id, quote, fees FROM traded_until').map((r) => [r.id, r]))
  return {
    hours: all<{ hour: number; quote: string }>('SELECT hour, quote FROM site_hours ORDER BY hour').map((h) => ({ hour: h.hour, quote: Number(h.quote) })),
    tradedNow: new Map(recent.map((r) => [r.id, { '24h': BigInt(r.a), '7d': BigInt(r.b), '30d': BigInt(r.c) }])),
    tradedAll: new Map(coins.map((c) => {
      const k = known.get(c.id)
      if (k) return [c.id, { quote: BigInt(k.quote), fees: BigInt(k.fees) }]
      // Not looked at since the recording began, so take what its page says.
      const sol = solPriceUsd(c)
      const quote = sol > 0 ? BigInt(Math.round((c.volume_usd / sol) * 1e9)) : 0n
      return [c.id, { quote, fees: (quote * BigInt(Math.round(tradeFees().totalBps * 100))) / 1_000_000n }]
    })),
  }
}

/** The rows of a list, best first. */
function best(values: [id: string, value: number, more: string][]): Ranked[] {
  return values.filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, LISTED).map(([id, value, more]) => {
    const g = get<Pick<GameRow, 'mint' | 'name' | 'symbol' | 'logo'>>('SELECT mint, name, symbol, logo FROM games WHERE id = ?', id)!
    return { mint: g.mint!, name: g.name, symbol: g.symbol, logo: g.logo, platform: g.mint === platformMint(), value, more }
  })
}

async function workOut(t: Tally, now: number): Promise<Record<Span, SiteStats>> {
  await readLedger(t)
  await readRuns(t, now)
  await breathe()
  const coins = all<Coin>(`SELECT id, mint, price_quote, market_cap_usd, volume_usd, graduated_at, COALESCE(launched_at, created_at) launched FROM games WHERE status = 'live' AND off_at IS NULL`)
  await breathe()
  const traded = readTraded(now, coins, t)
  await breathe()
  // One price of SOL and one price per coin for the whole page, the ones the pages of the coins show.
  const solUsd = middle(coins.map(solPriceUsd).filter((p) => p > 0))
  const usdOf = (lamports: bigint | number) => (Number(lamports) / 1e9) * solUsd
  const priceOf = new Map(coins.map((c) => [c.id, coinPriceUsd(c) / 10 ** COIN_DECIMALS]))
  const worth = (id: string, coin: bigint) => Number(coin) * (priceOf.get(id) ?? 0)
  // A coin that was put back can have paid somebody before the day that stands here as its launch, when the chain no longer knows the real one.
  let began = coins.length ? Math.min(...coins.map((c) => c.launched)) : null
  if (began !== null) for (const c of coins) for (const hour of t.paid.get(c.id)?.keys() ?? []) if (hour + HOUR <= began) began = hour
  const everTraded = coins.reduce((n, c) => n + traded.tradedAll.get(c.id)!.quote, 0n)
  const recorded = traded.hours.reduce((n, h) => n + h.quote, 0)
  const since = traded.hours[0]?.hour ?? null
  const watched = new Set(traded.hours.map((h) => h.hour))
  const paid = coins.reduce((n, c) => n + traded.tradedAll.get(c.id)!.fees, 0n)
  const { meteoraBps, totalBps } = tradeFees()
  const meteora = (paid * BigInt(Math.round((meteoraBps / totalBps) * 10_000))) / 10_000n
  const waiting = paid - meteora - t.fees.treasury - t.fees.building
  const back = all<{ value: string }>(`SELECT value FROM kv WHERE key LIKE 'recovered:%'`).map((r) => JSON.parse(r.value) as Recovered)
  const [partly, ageless] = [back.length > 0, back.some((r) => r.ageless)]
  const held = coins.reduce((sum, c) => { const b = t.banks.get(c.id); return b ? { quote: sum.quote + b.quote, usd: sum.usd + usdOf(b.quote) + worth(c.id, b.coin) } : sum }, { quote: 0n, usd: 0 })
  const sincePer = SPANS.map((s) => FROM[s](now))
  const counts = (sql: string) => { const r = get<Record<string, number | null>>(sql, ...sincePer.slice(0, 3))!; return (span: Span, whole: boolean): Count => ({ now: whole ? r.n! : r[`s${span}`] ?? 0, total: r.n! }) }
  const spans = (at: string) => `COUNT(*) n, SUM(${at} >= ?1) "s24h", SUM(${at} >= ?2) "s7d", SUM(${at} >= ?3) "s30d"`
  // The first version of a game is a finished one from the library, so only those that a build made are counted.
  const versions = counts(`SELECT ${spans('created_at')} FROM versions WHERE job_id IS NOT NULL AND status <> 'rolled_back'`)
  const bugs = counts(`SELECT ${spans('v.created_at')} FROM bugs b JOIN versions v ON v.game_id = b.game_id AND v.n = b.fixed_in WHERE b.status = 'fixed'`)

  const answer = {} as Record<Span, SiteStats>
  for (const span of SPANS) {
    await breathe()
    const { step, starts } = barsFor(span, began ?? now, now)
    /** The chosen time holds everything, also what was traded before the hours were recorded. A day never does when a coin is older than anybody knows. */
    const whole = span === 'all' || (!ageless && starts[0]! <= (began ?? now))
    const from = whole ? 0 : starts[0]!
    const bars = () => starts.map(() => 0)
    const put = (to: number[], ts: number, n: number) => { const i = barOf(starts, ts); if (i >= 0) to[i]! += n }
    /** What players got, or what was burned: dollars at the price of today, and the coins themselves. */
    const coinsIn = (from_: Coins, into?: number[]) => {
      const out = { now: 0, total: 0, coins: { now: 0n, total: 0n }, by: new Map<string, bigint>() }
      for (const c of coins) for (const [hour, coin] of from_.get(c.id) ?? []) {
        const usd = worth(c.id, coin)
        out.total += usd
        out.coins.total += coin
        if (hour < from) continue
        out.now += usd
        out.coins.now += coin
        out.by.set(c.id, (out.by.get(c.id) ?? 0n) + coin)
        if (into) put(into, hour, usd)
      }
      return { ...out, coins: { now: big(out.coins.now), total: big(out.coins.total) } }
    }
    const [soldBars, paidBars, launchBars, gaps] = [bars(), bars(), bars(), bars()]
    for (const h of traded.hours) put(soldBars, h.hour, usdOf(h.quote))
    if (since !== null) for (let h = Math.max(since, starts[0]!); h < hourOf(now); h += HOUR) if (!watched.has(h)) put(gaps, h, 1)
    for (const c of coins) put(launchBars, c.launched, 1)
    const earned = coinsIn(t.paid, paidBars)
    const burned = coinsIn(t.burned)
    const count = (m: Map<unknown, number>) => { let n = 0; for (const hour of m.values()) if (hour >= from) n++; return n }
    const sum = (m: Map<number, number>) => { let n = 0; for (const [hour, v] of m) if (hour >= from) n += v; return n }
    const people = (seen: Seen, gone: number) => count(seen) + (whole ? gone : 0)
    const soldBy = (id: string) => (whole ? traded.tradedAll.get(id)!.quote : traded.tradedNow.get(id)?.[span as Exclude<Span, 'all'>] ?? 0n)
    answer[span] = {
      at: now, span, began, step, starts, solUsd,
      traded: {
        now: whole ? usdOf(everTraded) : usdOf(traded.hours.reduce((n, h) => n + (h.hour >= from ? h.quote : 0), 0)), total: usdOf(everTraded),
        bars: soldBars, since, early: usdOf(Math.max(Number(everTraded) - recorded, 0)), gaps,
      },
      earned: { now: earned.now, total: earned.total, bars: paidBars, coins: earned.coins, wallets: { now: count(t.paidWallets), total: t.paidWallets.size } },
      players: { now: people(t.people, t.gone), total: t.people.size + t.gone, bars: starts.map((s, i) => playersBetween(t, s, starts[i + 1] ?? now + 1)) },
      launched: { now: coins.filter((c) => c.launched >= from).length, total: coins.length, bars: launchBars },
      runs: { now: sum(t.runs), total: total(t.runs) },
      bonded: { now: coins.filter((c) => c.graduated_at !== null && c.graduated_at >= from).length, total: coins.filter((c) => c.graduated_at !== null).length },
      versions: versions(span, whole),
      bugs: bugs(span, whole),
      ai: { now: sum(t.ai) / USD, total: total(t.ai) / USD },
      burned: { now: burned.now, total: burned.total, coins: burned.coins },
      treasuries: { quote: big(held.quote), usd: held.usd },
      fee: { total: big(paid), treasury: big(t.fees.treasury), building: big(t.fees.building), meteora: big(meteora), waiting: big(waiting > 0n ? waiting : 0n), partly },
      top: {
        traded: best(coins.map((c) => [c.id, usdOf(soldBy(c.id)), ''])),
        earned: best([...earned.by].map(([id, coin]) => [id, worth(id, coin), big(coin)])),
        played: best(coins.flatMap((c): [string, number, string][] => { const p = t.peopleIn.get(c.id); return p ? [[c.id, people(p.seen, p.gone), String(sum(t.gameRuns.get(c.id)!))]] : [] })),
      },
    }
  }
  return answer
}

// ---- Once a minute ------------------------------------------------------------------------

interface Kept { at: number; spans: Record<Span, SiteStats> }
const holder = globalThis as unknown as { __plootStats?: { tally: Tally; working?: Promise<Kept>; kept?: Kept; looked: number } }
const mine = () => (holder.__plootStats ??= { tally: blank(), looked: 0 })

/** Works everything out and leaves the answer for all processes. The worker calls it once a minute. */
export function prepareStats(): Promise<Kept> {
  const me = mine()
  return (me.working ??= (async () => {
    try {
      const now = Date.now()
      const kept = { at: now, spans: await workOut(me.tally, now) }
      kvSet(KEY, kept)
      me.kept = kept
      return kept
    } catch (e) {
      // Half a list may have been counted, so the next try starts again.
      me.tally = blank()
      throw e
    } finally {
      me.working = undefined
    }
  })())
}

const usable = (k: Kept | undefined, now: number) => (k?.spans?.all && k.at <= now + MINUTE ? k : undefined)

/** The same answer for everybody. Somebody who comes when it is old gets the old one, and a new one is on its way. */
export async function siteStats(span: Span): Promise<SiteStats> {
  const me = mine()
  const now = Date.now()
  if (now - me.looked > 5000 || now < me.looked || !me.kept) {
    me.kept = usable(kvGet<Kept>(KEY), now)
    me.looked = now
  }
  // The first coin of a site shows up at once.
  const first = me.kept?.spans.all.began === null && get(`SELECT 1 FROM games WHERE status = 'live' LIMIT 1`) !== undefined
  if (!me.kept || first) return (await prepareStats()).spans[span]
  if (now - me.kept.at > TOO_OLD) prepareStats().catch((e: unknown) => logError('stats', e))
  return me.kept.spans[span]
}

/** For tests: read everything again. */
export const forgetStats = () => { holder.__plootStats = undefined }
