import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import type { OrderStatus, PluginId, PluginMode, PotId } from '../types'
import { dataPath } from './env'
import { migrate, SCHEMA } from './schema'

// One SQLite file shared by the web server and the worker. WAL mode lets both
// use it at once. Every write that touches money goes through ledger.ts.

type Row = Record<string, SQLInputValue>

const holder = globalThis as unknown as { __coinopDb?: DatabaseSync }

export function db(): DatabaseSync {
  if (holder.__coinopDb) return holder.__coinopDb
  const file = dataPath('coinop.db')
  mkdirSync(path.dirname(file), { recursive: true })
  const d = new DatabaseSync(file)
  // busy_timeout first: switching to WAL needs a lock the other process may hold.
  d.exec('PRAGMA busy_timeout = 8000; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;')
  d.exec(SCHEMA)
  migrate(d)
  return (holder.__coinopDb = d)
}

export const all = <T = Row>(sql: string, ...args: SQLInputValue[]) => db().prepare(sql).all(...args) as T[]
export const get = <T = Row>(sql: string, ...args: SQLInputValue[]) => db().prepare(sql).get(...args) as T | undefined
export const run = (sql: string, ...args: SQLInputValue[]) => db().prepare(sql).run(...args)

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

export interface GameRow {
  id: string; slug: string; status: string; prompt: string; template: string; builder: string
  name: string; symbol: string; description: string; logo: string; cover: string | null; higgsfield: number; links: string; economy: string; settings: string
  creator: string; mint: string | null; pool: string | null; config: string | null; damm_pool: string | null
  treasury: string; target_usd: number; version_n: number | null
  price_quote: number; market_cap_usd: number; volume_usd: number; quote_raised: string; quote_target: string
  graduated_at: number | null; last_autofix_at: number | null; opened_day: number | null; opened_week: number | null
  launch_signature: string | null; error: string | null; created_at: number; launched_at: number | null
}

export interface JobRow {
  id: string; game_id: string; kind: string; milestone: string | null; instructions: string | null
  status: string; budget_usd: number; spent_usd: number; attempt: number; lease_until: number | null
  error: string | null; created_at: number; started_at: number | null; finished_at: number | null
}

export interface MoveRow { id: string; game_id: string; kind: 'buy' | 'burn' | 'build'; pot: PotId; round_id: string | null; quote: string; coin: string; created_at: number }

export interface RoundRow {
  id: string; game_id: string; kind: 'contest' | 'event' | 'rules'; contest_id: string | null; rules: string
  status: 'waiting' | 'running' | 'paying' | 'done' | 'called_off'; starts_at: number; ends_at: number
  quote: string; coin: string; plan: string | null; created_at: number
}

export interface RuleHitRow {
  id: number; game_id: string; rule_id: string; wallet: string; ref: string; status: 'waiting' | 'counted' | 'void' | 'closed'
  gives: string; coin: string; text: string; day: number; created_at: number
}

export interface GamePluginRow { game_id: string; plugin: PluginId; settings: string; updated_at: number }

export interface PluginConsentRow { wallet: string; plugin: PluginId; wording: string; country: string | null; created_at: number }

export interface PluginOrderRow {
  id: string; plugin: PluginId; game_id: string; spot_id: string; wallet: string
  mode: Exclude<PluginMode, 'off'>; status: OrderStatus; intent: string | null
  usdc: string; shown: string; memo: string | null; result: string | null; error: string | null
  country: string | null; deadline_at: number | null; created_at: number; updated_at: number
}

export function addEvent(gameId: string, level: string, type: string, message: string, jobId: string | null = null, max = 500) {
  run('INSERT INTO events(game_id, job_id, level, type, message, ts) VALUES(?,?,?,?,?,?)', gameId, jobId, level, type, message.length > max ? `${message.slice(0, max - 3)}...` : message, Date.now())
}
