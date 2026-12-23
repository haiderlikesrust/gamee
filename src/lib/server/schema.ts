import type { DatabaseSync } from 'node:sqlite'
import { OLD_CONTEST, readEconomy } from '../rules'

// What the database looks like, and how one from an earlier version gets there. Only db.ts uses it.

export const SCHEMA = /* sql */ `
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
  -- settingsSchema as JSON. Only what differs from the game's own values.
  settings TEXT NOT NULL DEFAULT '{}',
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
  -- Start of the newest day and week whose contests were opened. A contest that is added later waits for the next one.
  opened_day INTEGER,
  opened_week INTEGER,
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

-- How each treasury entry is divided over the four pots. Written by ledger.ts together with the entry, and the parts add up to it.
CREATE TABLE IF NOT EXISTS pots (
  ledger_id INTEGER NOT NULL REFERENCES ledger(id),
  game_id TEXT NOT NULL,
  pot TEXT NOT NULL CHECK (pot IN ('prizes','events','build','burn')),
  quote TEXT NOT NULL,
  coin TEXT NOT NULL,
  PRIMARY KEY (ledger_id, pot)
) STRICT, WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS pots_game ON pots(game_id, pot);

-- Money that leaves a pot on-chain, other than prizes. The row is written before anything is sent and goes away when the
-- ledger has it. The id travels with the move, so a repeat after a crash finds the first one instead of sending again.
CREATE TABLE IF NOT EXISTS moves (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id),
  -- buy: SOL for coins that stay in the pot. burn: coins out of the supply. build: SOL to the expenses address.
  kind TEXT NOT NULL CHECK (kind IN ('buy','burn','build')),
  pot TEXT NOT NULL CHECK (pot IN ('prizes','events','build','burn')),
  -- The round that this pays for. Its money is already set aside there.
  round_id TEXT,
  quote TEXT NOT NULL DEFAULT '0',
  coin TEXT NOT NULL DEFAULT '0',
  created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS moves_game ON moves(game_id);

-- One round of a contest, one event, or one day of coins from rules.
CREATE TABLE IF NOT EXISTS rounds (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id),
  kind TEXT NOT NULL CHECK (kind IN ('contest','event','rules')),
  contest_id TEXT,
  -- What was agreed when it started, as JSON. Nothing the creator saves later changes it.
  rules TEXT NOT NULL,
  -- paying: it is over, the winners are known and their coins are on the way.
  status TEXT NOT NULL CHECK (status IN ('waiting','running','paying','done','called_off')),
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  -- Set aside for it in its pot. An event does that at its start, the others when they are over.
  quote TEXT NOT NULL DEFAULT '0',
  coin TEXT NOT NULL DEFAULT '0',
  -- Who gets which part, as JSON. Fixed before the first coin moves.
  plan TEXT,
  created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS rounds_game ON rounds(game_id, status, ends_at);
CREATE INDEX IF NOT EXISTS rounds_contest ON rounds(game_id, contest_id, ends_at);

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
  -- The score boost of the player's tier and groups that the game was told.
  boost REAL NOT NULL DEFAULT 1,
  -- The event that was on when the game was opened. The game plays with its twist.
  round_id TEXT,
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
  -- The score without the boosts of tiers, groups, items and rules that are not open to everybody. Null for old runs.
  plain INTEGER,
  boost REAL NOT NULL DEFAULT 1,
  -- The event this run counts for. The game was played with its twist.
  round_id TEXT,
  -- The rules that could raise the score of this run, as JSON. The creator may change them while it is going.
  rules TEXT NOT NULL DEFAULT '[]',
  accepted INTEGER NOT NULL DEFAULT 0,
  reason TEXT
) STRICT;
CREATE INDEX IF NOT EXISTS runs_board ON runs(game_id, accepted, ended_at);
CREATE INDEX IF NOT EXISTS runs_wallet ON runs(game_id, wallet, ended_at);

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

-- Every time a rule came true for a player and the server had to know it: to give something, or to count how often it did.
CREATE TABLE IF NOT EXISTS rule_hits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id TEXT NOT NULL REFERENCES games(id),
  rule_id TEXT NOT NULL,
  wallet TEXT NOT NULL,
  -- The run, purchase or pack it happened in.
  ref TEXT NOT NULL,
  -- waiting: the run is still going. counted: it holds. void: the run did not count. closed: its coins are booked or lapsed.
  status TEXT NOT NULL CHECK (status IN ('waiting','counted','void','closed')),
  -- The item, badge and coins of the rule at that moment, as JSON.
  gives TEXT NOT NULL,
  coin TEXT NOT NULL DEFAULT '0',
  -- Why, for the player. The rule can be gone by the time the coins arrive.
  text TEXT NOT NULL,
  -- UTC day it counts towards. A run that ends after midnight moves its coins to the new day.
  day INTEGER NOT NULL,
  created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS rule_hits_wallet ON rule_hits(game_id, wallet, rule_id);
CREATE INDEX IF NOT EXISTS rule_hits_ref ON rule_hits(ref);
CREATE INDEX IF NOT EXISTS rule_hits_day ON rule_hits(game_id, day, status);

-- Items and badges that rules gave. They stay, also when the rule is gone.
CREATE TABLE IF NOT EXISTS gifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id TEXT NOT NULL REFERENCES games(id),
  wallet TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('item','badge')),
  -- The id of the item, or the name of the badge.
  what TEXT NOT NULL,
  hit_id INTEGER NOT NULL REFERENCES rule_hits(id),
  created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS gifts_wallet ON gifts(game_id, wallet);

-- Coins that a treasury owes a player. One row per player and round, so nobody is paid twice for the same thing.
CREATE TABLE IF NOT EXISTS rewards (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id),
  -- The round's id. Before there were rounds: the day.
  round TEXT NOT NULL,
  pot TEXT NOT NULL DEFAULT 'prizes',
  wallet TEXT NOT NULL,
  -- 0 for coins from rules.
  rank INTEGER NOT NULL,
  coin TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  signature TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE (game_id, round, wallet)
) STRICT;
CREATE INDEX IF NOT EXISTS rewards_pending ON rewards(game_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS rewards_wallet ON rewards(game_id, wallet);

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
 */
export function migrate(d: DatabaseSync) {
  const has = (table: string, column: string) => d.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get(table, column) !== undefined
  const step = (needed: () => boolean, fn: () => void) => {
    if (!needed()) return
    d.exec('BEGIN IMMEDIATE')
    try {
      // The web server and the worker start together, so look again now that the other one has to wait.
      if (needed()) fn()
      d.exec('COMMIT')
    } catch (e) {
      d.exec('ROLLBACK')
      throw e
    }
  }

  // The reporters of a bug used to be a list in kv. Its wallets move over, its session ids say nothing about people.
  step(() => !has('sessions', 'visitor'), () => d.exec(`ALTER TABLE sessions ADD COLUMN visitor TEXT;
    INSERT OR IGNORE INTO bug_reports(bug_id, reporter, ts)
      SELECT b.id, w.value, kv.updated_at FROM bugs b JOIN kv ON kv.key = 'bug.reporters.' || b.id, json_each(kv.value, '$.wallets') w;
    DELETE FROM kv WHERE key LIKE 'bug.reporters.%';`))

  const missing = () => RULEBOOK.filter(([table, column]) => !has(table, column.split(' ')[0]!))
  step(() => missing().length > 0, () => {
    const before = !has('games', 'settings')
    for (const [table, column] of missing()) d.exec(`ALTER TABLE ${table} ADD COLUMN ${column}`)
    if (before) rulebook(d)
  })

  // Which wallets signed in from where. Not in SCHEMA, because there an older table does not have the column yet.
  d.exec('CREATE INDEX IF NOT EXISTS sessions_visitor ON sessions(visitor, wallet) WHERE wallet IS NOT NULL')
}

/** What the rulebook added to older tables. */
const RULEBOOK: [table: string, column: string][] = [
  ['games', "settings TEXT NOT NULL DEFAULT '{}'"], ['games', 'opened_day INTEGER'], ['games', 'opened_week INTEGER'],
  ['sessions', 'boost REAL NOT NULL DEFAULT 1'], ['sessions', 'round_id TEXT'],
  ['runs', 'plain INTEGER'], ['runs', 'boost REAL NOT NULL DEFAULT 1'], ['runs', 'round_id TEXT'], ['runs', "rules TEXT NOT NULL DEFAULT '[]'"],
  ['rewards', "pot TEXT NOT NULL DEFAULT 'prizes'"],
]

/**
 * From one treasury with daily rewards to pots, contests and rules. economy itself is translated when it is read, see
 * readEconomy() in rules.ts. This is the only place besides ledger.ts that writes pots: it divides what was already booked.
 */
function rulebook(d: DatabaseSync) {
  const now = Date.now()
  const today = Math.floor(now / 86_400_000) * 86_400_000
  const games = d.prepare(`SELECT id, status, launched_at, last_reward_at, json_extract(economy, '$.rewards') rewards FROM games`).all() as
    { id: string; status: string; launched_at: number | null; last_reward_at: number | null; rewards: string | null }[]
  for (const g of games) {
    const r = JSON.parse(g.rewards ?? '{}') as { enabled?: boolean; dailyTreasuryPercent?: number; winners?: number; minHoldToWin?: number }
    const paying = !!r.enabled && (r.dailyTreasuryPercent ?? 0) > 0
    // Rewards that were booked but not sent, and a purchase for them that was cut off, still come out of this money.
    const cutOff = d.prepare('SELECT value, updated_at FROM kv WHERE key = ?').get(`buyback-pending:${g.id}`) as { value: string; updated_at: number } | undefined
    const owed = cutOff !== undefined || d.prepare(`SELECT 1 FROM rewards WHERE game_id = ? AND status = 'pending'`).get(g.id) !== undefined
    d.prepare(`INSERT INTO pots(ledger_id, game_id, pot, quote, coin) SELECT id, game_id, ?, quote, coin FROM ledger WHERE game_id = ? AND account = 'treasury'`)
      .run(paying || owed ? 'prizes' : 'events', g.id)
    // The chain layer knows that purchase by the game's id, so the move that finishes it has the same one.
    if (cutOff) {
      d.prepare(`INSERT INTO moves(id, game_id, kind, pot, quote, created_at) VALUES(?,?,'buy','prizes',?,?)`)
        .run(g.id, g.id, (JSON.parse(cutOff.value) as { quote: string }).quote, cutOff.updated_at)
    }
    // The players of yesterday were promised a prize, and the old rules may not have paid it yet.
    if (g.status === 'live' && paying && (g.last_reward_at ?? 0) < today && (g.launched_at ?? now) < today) {
      const day = today - 86_400_000
      const { treasury } = readEconomy({ items: [], tiers: [{ id: 'everyone', name: 'Everyone', minHold: 0, perks: {} }], rewards: r })
      d.prepare(`INSERT INTO rounds(id, game_id, kind, contest_id, rules, status, starts_at, ends_at, created_at) VALUES(?,?,'contest',?,?,'running',?,?,?)`)
        .run(roundId(g.id, OLD_CONTEST, day), g.id, OLD_CONTEST, JSON.stringify(treasury.contests[0]), day, today, now)
    }
  }
  d.exec(`DELETE FROM kv WHERE key LIKE 'buyback-pending:%' OR key LIKE 'buyback-done:%'; ALTER TABLE games DROP COLUMN last_reward_at;`)
}

/** What a contest's round is called: one per contest and period, whoever opens it. */
export const roundId = (gameId: string, contestId: string, period: number) => `${gameId}-c-${contestId}-${new Date(period).toISOString().slice(0, 10)}`
