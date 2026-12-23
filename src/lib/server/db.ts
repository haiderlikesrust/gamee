import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import type { OrderStatus, PluginId, PluginMode } from '../types'
import { dataPath } from './env'

// One SQLite file shared by the web server and the worker. WAL mode lets both
// use it at once. Every write that touches money goes through ledger.ts.

const SCHEMA = /* sql */ `
CREATE TABLE IF NOT EXISTS games (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'draft',
  prompt TEXT NOT NULL,
  template TEXT NOT NULL,
  builder TEXT NOT NULL,
  name TEXT NOT NULL,
  symbol TEXT NOT NULL,
  description TEXT NOT NULL,
  logo TEXT NOT NULL,
  -- Null until the game has its own. The template's cover is shown instead.
  cover TEXT,
  higgsfield INTEGER NOT NULL DEFAULT 0,
  links TEXT NOT NULL DEFAULT '{}',
  economy TEXT NOT NULL,
  creator TEXT NOT NULL,
  mint TEXT UNIQUE,
  pool TEXT,
  config TEXT,
  damm_pool TEXT,
  treasury TEXT NOT NULL,
  target_usd INTEGER NOT NULL,
  version_n INTEGER,
  price_quote REAL NOT NULL DEFAULT 0,
  market_cap_usd REAL NOT NULL DEFAULT 0,
  volume_usd REAL NOT NULL DEFAULT 0,
  quote_raised TEXT NOT NULL DEFAULT '0',
  quote_target TEXT NOT NULL DEFAULT '0',
  graduated_at INTEGER,
  last_autofix_at INTEGER,
  last_reward_at INTEGER,
  launch_signature TEXT,
  error TEXT,
  created_at INTEGER NOT NULL,
  launched_at INTEGER
) STRICT;
CREATE INDEX IF NOT EXISTS games_status ON games(status, launched_at);

-- What the server worked out for a prompt, so the same prompt never pays for a model twice
-- and the launch uses exactly what the creator was shown.
CREATE TABLE IF NOT EXISTS plans (
  hash TEXT PRIMARY KEY,
  template TEXT NOT NULL,
  fit TEXT NOT NULL,
  economy TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('words','model')),
  created_at INTEGER NOT NULL
) STRICT;

-- Append only. usd is signed micros. (kind, ref) makes every entry idempotent.
CREATE TABLE IF NOT EXISTS ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id TEXT NOT NULL REFERENCES games(id),
  account TEXT NOT NULL CHECK (account IN ('ops','treasury')),
  kind TEXT NOT NULL,
  usd INTEGER NOT NULL,
  quote TEXT NOT NULL DEFAULT '0',
  coin TEXT NOT NULL DEFAULT '0',
  ref TEXT NOT NULL,
  note TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE (kind, ref)
) STRICT;
CREATE INDEX IF NOT EXISTS ledger_game ON ledger(game_id, account);

CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id),
  kind TEXT NOT NULL,
  milestone TEXT,
  instructions TEXT,
  status TEXT NOT NULL DEFAULT 'queued',
  budget_usd INTEGER NOT NULL,
  spent_usd INTEGER NOT NULL DEFAULT 0,
  attempt INTEGER NOT NULL DEFAULT 0,
  lease_until INTEGER,
  error TEXT,
  created_at INTEGER NOT NULL,
  started_at INTEGER,
  finished_at INTEGER
) STRICT;
CREATE INDEX IF NOT EXISTS jobs_status ON jobs(status, created_at);
CREATE INDEX IF NOT EXISTS jobs_game ON jobs(game_id, created_at);
-- Only one job may be active per game: two builders would overwrite each other.
CREATE UNIQUE INDEX IF NOT EXISTS jobs_one_active ON jobs(game_id) WHERE status IN ('queued','running');

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id TEXT NOT NULL,
  job_id TEXT,
  level TEXT NOT NULL,
  type TEXT NOT NULL,
  message TEXT NOT NULL,
  ts INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS events_game ON events(game_id, id);

CREATE TABLE IF NOT EXISTS versions (
  game_id TEXT NOT NULL REFERENCES games(id),
  n INTEGER NOT NULL,
  job_id TEXT,
  status TEXT NOT NULL,
  notes TEXT NOT NULL,
  playtest TEXT,
  sessions INTEGER NOT NULL DEFAULT 0,
  crashed_sessions INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (game_id, n)
) STRICT;

CREATE TABLE IF NOT EXISTS bugs (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id),
  version_n INTEGER NOT NULL,
  source TEXT NOT NULL,
  signature TEXT NOT NULL,
  message TEXT NOT NULL,
  detail TEXT,
  count INTEGER NOT NULL DEFAULT 1,
  attempts INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'open',
  fixed_in INTEGER,
  first_seen INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  UNIQUE (game_id, signature)
) STRICT;
CREATE INDEX IF NOT EXISTS bugs_open ON bugs(game_id, status);

-- The people who reported a bug, so that one person cannot make a game pay for a fix.
-- reporter is a wallet or a session's visitor value, never an address.
CREATE TABLE IF NOT EXISTS bug_reports (
  bug_id TEXT NOT NULL REFERENCES bugs(id),
  reporter TEXT NOT NULL,
  ts INTEGER NOT NULL,
  PRIMARY KEY (bug_id, reporter)
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id),
  version_n INTEGER NOT NULL,
  wallet TEXT,
  -- Tells visitors apart for one day without storing their address. Null when it is not known. See play.ts.
  visitor TEXT,
  tier TEXT,
  started_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  runs INTEGER NOT NULL DEFAULT 0,
  crashed INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX IF NOT EXISTS sessions_game ON sessions(game_id, started_at);

CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id),
  game_id TEXT NOT NULL,
  wallet TEXT,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  score INTEGER,
  accepted INTEGER NOT NULL DEFAULT 0,
  reason TEXT
) STRICT;
CREATE INDEX IF NOT EXISTS runs_board ON runs(game_id, accepted, ended_at);

CREATE TABLE IF NOT EXISTS purchases (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id),
  wallet TEXT NOT NULL,
  item_id TEXT NOT NULL,
  coin TEXT NOT NULL,
  signature TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS purchases_wallet ON purchases(game_id, wallet);

-- Consumables used up in runs. What a player still has = purchases minus uses.
CREATE TABLE IF NOT EXISTS item_uses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL REFERENCES runs(id),
  game_id TEXT NOT NULL,
  wallet TEXT NOT NULL,
  item_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS item_uses_wallet ON item_uses(game_id, wallet);

CREATE TABLE IF NOT EXISTS rewards (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id),
  round TEXT NOT NULL,
  wallet TEXT NOT NULL,
  rank INTEGER NOT NULL,
  coin TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  signature TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE (game_id, round, wallet)
) STRICT;

CREATE TABLE IF NOT EXISTS prices (
  game_id TEXT NOT NULL,
  ts INTEGER NOT NULL,
  price_usd REAL NOT NULL,
  market_cap_usd REAL NOT NULL,
  PRIMARY KEY (game_id, ts)
) STRICT, WITHOUT ROWID;

-- A thing the server prepared and is waiting for the user to sign.
CREATE TABLE IF NOT EXISTS intents (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  game_id TEXT,
  wallet TEXT NOT NULL,
  data TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  signature TEXT UNIQUE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS intents_wallet ON intents(wallet, created_at);

CREATE TABLE IF NOT EXISTS nonces (nonce TEXT PRIMARY KEY, wallet TEXT NOT NULL, expires_at INTEGER NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS rate_limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, reset_at INTEGER NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL) STRICT;

-- Plugins a creator switched on. A row means on. settings is this plugin's part of pluginsSchema, as JSON.
CREATE TABLE IF NOT EXISTS game_plugins (
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  plugin TEXT NOT NULL,
  settings TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (game_id, plugin)
) STRICT, WITHOUT ROWID;

-- Who agreed to which wording. A new wording asks again.
CREATE TABLE IF NOT EXISTS plugin_consents (
  wallet TEXT NOT NULL,
  plugin TEXT NOT NULL,
  wording TEXT NOT NULL,
  country TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (wallet, plugin, wording)
) STRICT, WITHOUT ROWID;

-- Every pack somebody started to open. Rows are never deleted.
-- usdc is the price in base units. shown is what the player saw (pack and odds), result what came out (signatures, card). Both JSON.
-- intent is the step that is waiting for a signature or for the chain.
CREATE TABLE IF NOT EXISTS plugin_orders (
  id TEXT PRIMARY KEY,
  plugin TEXT NOT NULL,
  game_id TEXT NOT NULL REFERENCES games(id),
  spot_id TEXT NOT NULL,
  wallet TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('demo','link','live')),
  -- A misspelt status would slip past the index below, so the database checks it.
  status TEXT NOT NULL CHECK (status IN ('quoted','swapping','paying','paid','opened','refund_due','refunded','closed')),
  intent TEXT,
  usdc TEXT NOT NULL,
  shown TEXT NOT NULL,
  memo TEXT UNIQUE,
  result TEXT,
  error TEXT,
  country TEXT,
  deadline_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;
-- One open order per wallet on the whole site, so nobody pays twice for one pack.
CREATE UNIQUE INDEX IF NOT EXISTS plugin_orders_one_open ON plugin_orders(wallet) WHERE status IN ('quoted','swapping','paying','paid');
CREATE INDEX IF NOT EXISTS plugin_orders_wallet ON plugin_orders(wallet, created_at);
CREATE INDEX IF NOT EXISTS plugin_orders_status ON plugin_orders(status, updated_at);

-- Demo chain state. Unused on devnet and mainnet.
CREATE TABLE IF NOT EXISTS demo_pools (mint TEXT PRIMARY KEY, state TEXT NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS demo_balances (owner TEXT NOT NULL, mint TEXT NOT NULL, amount TEXT NOT NULL, PRIMARY KEY (owner, mint)) STRICT;
`

/**
 * CREATE TABLE IF NOT EXISTS leaves a table from an earlier version as it is, so new columns are added here.
 * A table that is new, like the plugin tables, needs nothing: SCHEMA creates it in an older database too.
 * The reporters of a bug used to be a list in kv. Its wallets move over, its session ids say nothing about people.
 */
function migrate(d: DatabaseSync) {
  const done = () => d.prepare(`SELECT 1 FROM pragma_table_info('sessions') WHERE name = 'visitor'`).get() !== undefined
  if (!done()) {
    d.exec('BEGIN IMMEDIATE')
    try {
      // The web server and the worker start together, so look again now that the other one has to wait.
      if (!done()) {
        d.exec(`ALTER TABLE sessions ADD COLUMN visitor TEXT;
          INSERT OR IGNORE INTO bug_reports(bug_id, reporter, ts)
            SELECT b.id, w.value, kv.updated_at FROM bugs b JOIN kv ON kv.key = 'bug.reporters.' || b.id, json_each(kv.value, '$.wallets') w;
          DELETE FROM kv WHERE key LIKE 'bug.reporters.%';`)
      }
      d.exec('COMMIT')
    } catch (e) {
      d.exec('ROLLBACK')
      throw e
    }
  }
  // Which wallets signed in from where. Not in SCHEMA, because there an older table does not have the column yet.
  d.exec('CREATE INDEX IF NOT EXISTS sessions_visitor ON sessions(visitor, wallet) WHERE wallet IS NOT NULL')
}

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
  name: string; symbol: string; description: string; logo: string; cover: string | null; higgsfield: number; links: string; economy: string
  creator: string; mint: string | null; pool: string | null; config: string | null; damm_pool: string | null
  treasury: string; target_usd: number; version_n: number | null
  price_quote: number; market_cap_usd: number; volume_usd: number; quote_raised: string; quote_target: string
  graduated_at: number | null; last_autofix_at: number | null; last_reward_at: number | null
  launch_signature: string | null; error: string | null; created_at: number; launched_at: number | null
}

export interface JobRow {
  id: string; game_id: string; kind: string; milestone: string | null; instructions: string | null
  status: string; budget_usd: number; spent_usd: number; attempt: number; lease_until: number | null
  error: string | null; created_at: number; started_at: number | null; finished_at: number | null
}

export interface GamePluginRow { game_id: string; plugin: PluginId; settings: string; updated_at: number }

export interface PluginConsentRow { wallet: string; plugin: PluginId; wording: string; country: string | null; created_at: number }

export interface PluginOrderRow {
  id: string; plugin: PluginId; game_id: string; spot_id: string; wallet: string
  mode: Exclude<PluginMode, 'off'>; status: OrderStatus; intent: string | null
  usdc: string; shown: string; memo: string | null; result: string | null; error: string | null
  country: string | null; deadline_at: number | null; created_at: number; updated_at: number
}

export function addEvent(gameId: string, level: string, type: string, message: string, jobId: string | null = null) {
  run('INSERT INTO events(game_id, job_id, level, type, message, ts) VALUES(?,?,?,?,?,?)', gameId, jobId, level, type, message.slice(0, 500), Date.now())
}
