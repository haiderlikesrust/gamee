import { closeSync, existsSync, mkdirSync, openSync, readSync, renameSync, rmSync, statSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite'
import type { Care } from '../director'
import type { OverWhy, RoomKind } from '../rooms'
import type { Builder, OrderStatus, PluginId, PluginMode, PotId } from '../types'
import { dataPath } from './env'
import { migrate, SCHEMA } from './schema'
import { holdPayoutsWhile } from './stops'

// One SQLite file shared by the web server and the worker. WAL mode lets both
// use it at once. Every write that touches money goes through ledger.ts.

type Row = Record<string, SQLInputValue>

const holder = globalThis as unknown as { __plootDb?: DatabaseSync }

export function db(): DatabaseSync {
  if (holder.__plootDb) return holder.__plootDb
  const file = dataPath('ploot.db')
  mkdirSync(path.dirname(file), { recursive: true })
  dropForeignWal(file)
  const d = new DatabaseSync(file)
  // busy_timeout first: switching to WAL needs a lock the other process may hold.
  d.exec('PRAGMA busy_timeout = 8000')
  toWal(d)
  // FULL: what is committed survives a power cut too. Measured, that costs about 0.8 ms per commit on an ordinary SSD.
  d.exec('PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON;')
  d.exec(SCHEMA)
  migrate(d)
  noticeCopy(d)
  return (holder.__plootDb = d)
}

/**
 * A new file, or one that was put back from a copy, is switched once. When two programs do that in the same moment, SQLite tells one
 * of them "locked" at once and does not wait, whatever busy_timeout says. So the website or the worker did not start.
 */
function toWal(d: DatabaseSync) {
  for (let tries = 0; ; tries++) {
    try { return d.exec('PRAGMA journal_mode = WAL') } catch (e) {
      // SQLITE_BUSY
      if (tries >= 100 || ((e as { errcode?: number }).errcode ?? 0) % 256 !== 5) { d.close(); throw e }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50)
    }
  }
}

/**
 * A site that dies leaves its newest changes in ploot.db-wal. When somebody then copies only ploot.db back, SQLite puts
 * those changes into the copy: pages of two databases in one, and the mark of a copy gone. A copy says in its header that
 * it has no such file, so one beside it belongs to another database and is moved away.
 */
function dropForeignWal(file: string) {
  // In this order: a site that is just starting writes the header before it makes the other file.
  if (!existsSync(`${file}-wal`) || !existsSync(file)) return
  const [fd, head] = [openSync(file, 'r'), Buffer.alloc(20)]
  try { if (readSync(fd, head, 0, 20, 0) < 20) return } finally { closeSync(fd) }
  if (!head.toString('latin1').startsWith('SQLite format 3') || head[18] !== 1) return
  try {
    // The website and the worker start together. When the other one was quicker, this is its new file.
    if (statSync(`${file}-wal`).mtimeMs > Date.now() - 1000) return
    renameSync(`${file}-wal`, `${file}-wal.other-${Date.now()}`)
    rmSync(`${file}-shm`, { force: true })
  } catch (e) {
    if (existsSync(`${file}-wal`)) throw new Error(`${file} was put back from a copy, but ${file}-wal is still there from before. Stop the site and the worker and delete that file.`, { cause: e })
  }
}

/** SQLite takes longer to read a question than to answer it, and a page asks forty. So the last few hundred are kept ready. */
const KEPT = 600
const asked = new WeakMap<DatabaseSync, Map<string, StatementSync>>()
function ready(sql: string): StatementSync {
  const d = db()
  let kept = asked.get(d)
  if (!kept) asked.set(d, kept = new Map())
  const known = kept.get(sql)
  if (known) return known
  const s = d.prepare(sql)
  // Some are written with one mark for each value, so there is no end of them. The oldest goes.
  if (kept.size >= KEPT) kept.delete(kept.keys().next().value!)
  kept.set(sql, s)
  return s
}
export const all = <T = Row>(sql: string, ...args: SQLInputValue[]) => ready(sql).all(...args) as T[]
export const get = <T = Row>(sql: string, ...args: SQLInputValue[]) => ready(sql).get(...args) as T | undefined
export const run = (sql: string, ...args: SQLInputValue[]) => ready(sql).run(...args)

let depth = 0
/** Runs fn inside BEGIN IMMEDIATE. fn must be synchronous. Nested calls join the outer transaction. */
export function tx<T>(fn: () => T): T {
  if (depth > 0) return fn()
  db().exec('BEGIN IMMEDIATE')
  depth++
  try {
    const out = fn()
    if (out instanceof Promise) throw new Error('tx() callback must be synchronous')
    db().exec('COMMIT')
    return out
  } catch (e) {
    db().exec('ROLLBACK')
    throw e
  } finally {
    depth--
  }
}

export function kvGet<T>(key: string): T | undefined {
  const row = get<{ value: string }>('SELECT value FROM kv WHERE key = ?', key)
  return row ? (JSON.parse(row.value) as T) : undefined
}
export function kvSet(key: string, value: unknown) {
  run('INSERT INTO kv(key, value, updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at', key, JSON.stringify(value), Date.now())
}

// ---- A database that is older than the chain -----------------------------------

/**
 * Money may have left the treasuries after a copy was made, and the copy does not know. So every copy carries this mark
 * inside, and whoever opens it as the site's database finds it, also when somebody put the files back by hand. From then
 * on no treasury pays until reconcile.ts has compared all of them with the chain.
 */
const COPY_MARK = 'db.copy'
const BOOKS_HELD = 'books.held'
/** recovered: made again from the chain, without any copy. madeAt is null then, because it knows nothing. */
export interface CopyMark { why: 'restored' | 'recovered'; madeAt: number | null }
export interface BooksHeld extends CopyMark { foundAt: number }

const put = (d: DatabaseSync, key: string, value: unknown) =>
  d.prepare('INSERT INTO kv(key, value, updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at').run(key, JSON.stringify(value), Date.now())

/** For a database file that no site uses yet. */
export const markCopy = (d: DatabaseSync, mark: CopyMark) => put(d, COPY_MARK, mark)
/** For the database that is open here. */
export const holdBooks = (mark: CopyMark) => put(db(), BOOKS_HELD, { ...mark, foundAt: Date.now() } satisfies BooksHeld)
/** Set while the books have not been compared with the chain yet. */
export const booksHeld = () => kvGet<BooksHeld>(BOOKS_HELD)
/** Only for reconcile.ts, when it has compared them. */
export const releaseBooks = () => void run('DELETE FROM kv WHERE key = ?', BOOKS_HELD)

function noticeCopy(d: DatabaseSync) {
  const marked = () => d.prepare('SELECT value FROM kv WHERE key = ?').get(COPY_MARK) as { value: string } | undefined
  if (!marked()) return
  d.exec('BEGIN IMMEDIATE')
  try {
    // The web server and the worker start together, and only one of them has to do it.
    const mark = marked()
    if (mark) {
      put(d, BOOKS_HELD, { ...(JSON.parse(mark.value) as CopyMark), foundAt: Date.now() } satisfies BooksHeld)
      // The worker with that lease ran in the time before.
      d.prepare(`DELETE FROM kv WHERE key IN (?, 'worker.lease')`).run(COPY_MARK)
    }
    d.exec('COMMIT')
  } catch (e) {
    d.exec('ROLLBACK')
    throw e
  }
}

// stops.ts has to work without a database, so it is told from here.
holdPayoutsWhile(() => (booksHeld() ? 'This site was put back from a copy, and its books are compared with the chain first.' : null))

export interface GameRow {
  id: string; slug: string; status: string; prompt: string; template: string; builder: string
  /** The second game of a mix, see secondOf() in ai/second.ts. */ second: string | null
  name: string; symbol: string; description: string; logo: string; cover: string | null; higgsfield: number; links: string; economy: string; settings: string
  creator: string; mint: string | null; pool: string | null; config: string | null; damm_pool: string | null
  treasury: string; target_usd: number; version_n: number | null
  price_quote: number; market_cap_usd: number; volume_usd: number; quote_raised: string; quote_target: string
  prizes_at: number | null; fee_bps: number; creator_bps: number; fee_road: 'own' | 'shared'; origin: 'launched' | 'registered'
  graduated_at: number | null; last_autofix_at: number | null; opened_day: number | null; opened_week: number | null; next_round: number | null; launch_events: string | null
  launch_signature: string | null; error: string | null; created_at: number; launched_at: number | null
  /** The owner took it off the site. */ off_at: number | null; off_why: string | null
}

export interface JobRow {
  id: string; game_id: string; kind: string; milestone: string | null; instructions: string | null
  status: string; budget_usd: number; spent_usd: number; attempt: number; lease_until: number | null
  error: string | null; created_at: number; started_at: number | null; finished_at: number | null
  /** The card of the plan it works on, and how. Null: a job from before there was a plan, or a repair. */
  card: string | null; care: Care | null; maker: Builder | null
}

/** A version that is ready and not live. It is no row in versions, so no visit, score, prize or coin can come from it. */
export interface TryoutRow {
  id: string; game_id: string; job_id: string; card: string | null; status: 'open' | 'live' | 'back' | 'gone'
  /** The version it was built on. A repair that goes live meanwhile is carried in, and then this is the repair. */ base_n: number
  notes: string; playtest: string | null; rooms: string | null; made_at: number; ends_at: number
  /** What the creator said when it was sent back. */ remarks: string | null; /** When it was decided. An open one that has this goes live when ends_at has come. */ closed_at: number | null; /** The version its work has become, 0 when it was thrown away. */ version_n: number | null
  /** See Outcome in tryouts.ts. */ outcome: string
}
/** A part of the world that was the idea of the AI. */
export interface GrownRow { game_id: string; card: string; title: string; why: string; seen: string; made_at: number }
/** What somebody decided about the build, in the order it happened. What the AI did stands in jobs and versions already. */
export interface DiaryRow { id: number; game_id: string; ts: number; who: 'creator' | 'site'; what: string; before: string | null; after: string | null }

export interface MoveRow { id: string; game_id: string; kind: 'buy' | 'burn' | 'build'; pot: PotId; round_id: string | null; quote: string; coin: string; created_at: number }

export interface RoundRow {
  id: string; game_id: string; kind: 'contest' | 'event' | 'rules' | 'match'; contest_id: string | null; rules: string
  status: 'waiting' | 'running' | 'paying' | 'done' | 'called_off'; starts_at: number; ends_at: number
  quote: string; coin: string; plan: string | null; created_at: number
  passed: number; capped: number; beside: number; settled_at: number | null; took_quote: string; took_coin: string
}

export interface RuleHitRow {
  id: number; game_id: string; rule_id: string; wallet: string; ref: string; status: 'waiting' | 'counted' | 'void' | 'closed'
  gives: string; coin: string; text: string; day: number; created_at: number
}

/** A match with others. Written when it begins, closed once with the receipt of the rooms program. The walls in schema.ts hold what it may say. */
export interface MatchRow {
  id: string; game_id: string; version_n: number; way: 'team' | 'versus'; kind: RoomKind | null; met: 'open' | 'link'
  began_at: number; ended_at: number | null; /** lost: the program no longer knows it, or this database came back without it. */ why: OverWhy | 'lost' | null
  /** What each player was told before the start, by run, as JSON, and the receipt, for thirty days. */
  worth: string | null; receipt: string | null; created_at: number
}
export interface SeatRow { run_id: string; match_id: string; holds: number | null; ms: number | null }
/** Everybody the prize of a match was worked out with. */
export interface PrizeSeatRow { match_id: string; game_id: string; wallet: string; came: string; day: number; won: number | null }
/** One player beat another. points: 0 when the two have met too often that day. */
export interface BeatRow { run_id: string; game_id: string; winner: string; loser: string; loser_from: string; day: number; points: number }

export interface GamePluginRow { game_id: string; plugin: PluginId; settings: string; updated_at: number }

export interface PluginConsentRow { wallet: string; plugin: PluginId; wording: string; country: string | null; created_at: number }

export interface PluginOrderRow {
  id: string; plugin: PluginId; game_id: string; spot_id: string; wallet: string
  mode: Exclude<PluginMode, 'off'>; status: OrderStatus; intent: string | null
  usdc: string; shown: string; memo: string | null; result: string | null; error: string | null
  country: string | null; deadline_at: number | null; created_at: number; updated_at: number
}

/** The type of the events that make up the public list of changes. */
export const CHANGE = 'rules'
/** Writes into the public list what the creator changed, in the sentences the pages use. */
export const publishChanges = (gameId: string, sentences: string[]) => { for (const s of sentences) addEvent(gameId, 'info', CHANGE, s, null, 1500) }

export function addEvent(gameId: string, level: string, type: string, message: string, jobId: string | null = null, max = 500) {
  run('INSERT INTO events(game_id, job_id, level, type, message, ts) VALUES(?,?,?,?,?,?)', gameId, jobId, level, type, message.length > max ? `${message.slice(0, max - 3)}...` : message, Date.now())
}
