import type { DatabaseSync } from 'node:sqlite'
import { OLD_CONTEST, readEconomy } from '../rules'
import { FAIR_TABLES } from './fair/tables'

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
  -- Null until the game has its own. A drawn one is shown until then, see first-cover.ts.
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
  -- config is only set for coins from before pump.fun. pool is the curve, damm_pool the pool on PumpSwap after the move.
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
  -- When a round that does not start at midnight is due next. 0: look now. Empty: there is none.
  next_round INTEGER,
  -- Events planned before the launch, as JSON. They get their times when the coin is there.
  launch_events TEXT,
  launch_signature TEXT,
  error TEXT,
  created_at INTEGER NOT NULL,
  launched_at INTEGER,
  -- When the AI's first version went live. Until then nobody can win coins here, and all creator fees pay the AI. Set once, see prizes-open.ts.
  prizes_at INTEGER,
  -- What a trade cost at the last look, and the creator's part of it. Hundredths of a percent.
  fee_bps INTEGER NOT NULL DEFAULT 0,
  creator_bps INTEGER NOT NULL DEFAULT 0,
  -- How the creator fees reach the treasury: 'own', or 'shared' after its wallet was changed, see move-treasuries.ts.
  fee_road TEXT NOT NULL DEFAULT 'own',
  -- 'registered': launched somewhere else and entered by the owner. Its creator fees are not the game's.
  origin TEXT NOT NULL DEFAULT 'launched',
  -- The second game of a mix of two of ours. Null: it is made from one.
  second TEXT
) STRICT;
CREATE INDEX IF NOT EXISTS games_status ON games(status, launched_at);
-- What changes with every trade, for explore.ts. A row is long, and this way it does not have to be read.
DROP INDEX IF EXISTS games_board;
CREATE INDEX IF NOT EXISTS games_marks ON games(status, id, market_cap_usd, volume_usd, quote_raised, version_n, graduated_at, cover);
-- For addresses that lost their capital letters on the way.
CREATE INDEX IF NOT EXISTS games_mint ON games(mint COLLATE NOCASE);

-- What the server worked out for a prompt, so the same prompt never pays for a model twice
-- and the launch uses exactly what the creator was shown.
CREATE TABLE IF NOT EXISTS plans (
  hash TEXT PRIMARY KEY,
  template TEXT NOT NULL,
  fit TEXT NOT NULL,
  economy TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('words','model')),
  created_at INTEGER NOT NULL,
  -- What a model found as the second half of a mix. Words that say it are read every time.
  second TEXT
) STRICT;

-- Questions a model wrote about a description, so the same description never pays twice. See ai/ask.
CREATE TABLE IF NOT EXISTS asks (hash TEXT PRIMARY KEY, ask TEXT NOT NULL, created_at INTEGER NOT NULL) STRICT;

-- What the AI is held to when it builds a game, see brief.ts. No row: the creator skipped the questions.
-- built is JSON: which version has a line in it, or why it could not be built.
CREATE TABLE IF NOT EXISTS briefs (
  game_id TEXT PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE,
  brief TEXT NOT NULL,
  built TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL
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
-- Whether a transaction is in the books: its signature is in one of the two.
CREATE INDEX IF NOT EXISTS ledger_ref ON ledger(game_id, ref);
CREATE INDEX IF NOT EXISTS ledger_note ON ledger(game_id, note);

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

-- One round of a contest, one event, or one day or a few hours of coins from rules.
CREATE TABLE IF NOT EXISTS rounds (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id),
  -- match: the prize of one match, its id is 'm-' and the id of the match.
  kind TEXT NOT NULL CHECK (kind IN ('contest','event','rules','match')),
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
  -- Rounds in a row, this one included, that could not pay and passed their prize on.
  passed INTEGER NOT NULL DEFAULT 0,
  -- 1: it counts towards what can leave the prize pot in 24 hours. 0 for rounds that started before there was that limit.
  capped INTEGER NOT NULL DEFAULT 0,
  -- What short contests and rules could take out of the pot in 24 hours when it started, percent. More than that is not taken from it later.
  beside REAL NOT NULL DEFAULT 0,
  -- When its winners were fixed, and what it took out of the pot for them. Stays when quote and coin are back to 0.
  settled_at INTEGER,
  took_quote TEXT NOT NULL DEFAULT '0',
  took_coin TEXT NOT NULL DEFAULT '0',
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
  finished_at INTEGER,
  -- The card of the plan, how careful, and which AI. See director.ts.
  card TEXT,
  care TEXT,
  maker TEXT
) STRICT;
CREATE INDEX IF NOT EXISTS jobs_status ON jobs(status, created_at);
CREATE INDEX IF NOT EXISTS jobs_game ON jobs(game_id, created_at);
-- Only one job may be active per game: two builders would overwrite each other.
CREATE UNIQUE INDEX IF NOT EXISTS jobs_one_active ON jobs(game_id) WHERE status IN ('queued','running');

-- The picture an AI paints for a coin. A row is written in the moment the coin is live, see ai/cover-queue.ts.
CREATE TABLE IF NOT EXISTS covers (
  game_id TEXT PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE,
  -- waiting, painting, done or given_up
  state TEXT NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0,
  -- Pictures that cost money, and pictures that a safety filter refused.
  paid INTEGER NOT NULL DEFAULT 0,
  refused INTEGER NOT NULL DEFAULT 0,
  -- Building money that is kept aside for it, in micros.
  held_usd INTEGER NOT NULL DEFAULT 0,
  -- The last request, as long as nobody knows how it ended.
  asked TEXT,
  asked_at INTEGER,
  owner TEXT,
  lease_until INTEGER NOT NULL DEFAULT 0,
  next_at INTEGER NOT NULL,
  error TEXT,
  created_at INTEGER NOT NULL,
  finished_at INTEGER
) STRICT;
CREATE INDEX IF NOT EXISTS covers_open ON covers(next_at) WHERE state IN ('waiting','painting');

-- Where the time of a build went, one row for every request to the model and for every part of a test. See ai/times.ts.
CREATE TABLE IF NOT EXISTS job_times (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id TEXT NOT NULL,
  game_id TEXT NOT NULL,
  what TEXT NOT NULL,
  ms INTEGER NOT NULL,
  info TEXT NOT NULL,
  at INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS job_times_job ON job_times(job_id, at);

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
-- The few that are news for the home page. Nearly all others are fees that came in. The same types as in activity.ts.
CREATE INDEX IF NOT EXISTS events_news ON events(id) WHERE type IN ('launch','build_started','published','round','burn','bonded');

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
  -- What our room test said about playing it together. Null: it has no such way, or was never tested, and then nobody plays it together.
  rooms TEXT CHECK (rooms IN ('works','broken')),
  -- Which AI wrote it, or 'creator' for an older version that was put back. Null: from before this was written down.
  maker TEXT,
  -- What it cost, in micros, with everything that was sent back before it.
  cost INTEGER,
  -- For an older version that was put back: which one it is.
  back_to INTEGER,
  PRIMARY KEY (game_id, n)
) STRICT;

-- A version that waits for its creator. Only when it is taken does it become a row in versions.
CREATE TABLE IF NOT EXISTS tryouts (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id),
  job_id TEXT NOT NULL,
  card TEXT,
  status TEXT NOT NULL CHECK (status IN ('open','live','back','gone')),
  base_n INTEGER NOT NULL,
  notes TEXT NOT NULL,
  playtest TEXT,
  rooms TEXT,
  made_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  -- What its build said about the brief, and what it was built on, as JSON. It is needed again when it goes live.
  outcome TEXT NOT NULL DEFAULT '{}',
  remarks TEXT,
  closed_at INTEGER,
  version_n INTEGER
) STRICT;
-- One at a time, so nobody has to compare three.
CREATE UNIQUE INDEX IF NOT EXISTS tryouts_one ON tryouts(game_id) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS tryouts_due ON tryouts(ends_at) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS tryouts_game ON tryouts(game_id, made_at);

-- Parts of a world that the AI thought of by itself, see grow.ts. card: its card on the plan. What became of it stands in jobs and versions.
CREATE TABLE IF NOT EXISTS grown (
  game_id TEXT NOT NULL REFERENCES games(id),
  card TEXT NOT NULL,
  title TEXT NOT NULL,
  why TEXT NOT NULL,
  -- What it found out before it decided, in its own words. Only for the creator.
  seen TEXT NOT NULL,
  made_at INTEGER NOT NULL,
  PRIMARY KEY (game_id, card)
) STRICT;

-- What people decided about the build. before and after are the plan as JSON, for taking it back.
CREATE TABLE IF NOT EXISTS diary (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id TEXT NOT NULL REFERENCES games(id),
  ts INTEGER NOT NULL,
  who TEXT NOT NULL,
  what TEXT NOT NULL,
  before TEXT,
  after TEXT
) STRICT;
CREATE INDEX IF NOT EXISTS diary_game ON diary(game_id, id);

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
  -- The longest run the game was told to allow. 0 is no limit.
  minutes INTEGER NOT NULL DEFAULT 0,
  -- boost without groups that the creator picked by hand. Null when it is the same.
  fair REAL,
  -- Dials, look, length and what the items do, as JSON: how the game was opened. See toldOf() in play.ts.
  told TEXT,
  started_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  runs INTEGER NOT NULL DEFAULT 0,
  crashed INTEGER NOT NULL DEFAULT 0,
  -- 0: alone. In a match with others: 1 a public lobby, the rooms program put them together, 2 a private lobby, where nothing counts.
  room INTEGER NOT NULL DEFAULT 0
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
  -- The longest this run may count for, in minutes, by the settings at its start. 0 is no limit. Null for old runs.
  minutes INTEGER,
  -- boost without groups that the creator picked by hand, and the score without what those groups got. Null when it is the same.
  fair_boost REAL,
  fair INTEGER,
  -- The event this run counts for. The game was played with its twist.
  round_id TEXT,
  -- The rules that could raise the score of this run, as JSON. The creator may change them while it is going.
  rules TEXT NOT NULL DEFAULT '[]',
  accepted INTEGER NOT NULL DEFAULT 0,
  reason TEXT
) STRICT;
CREATE INDEX IF NOT EXISTS runs_open ON runs(session_id) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS runs_board ON runs(game_id, accepted, ended_at);
CREATE INDEX IF NOT EXISTS runs_wallet ON runs(game_id, wallet, ended_at);

CREATE TABLE IF NOT EXISTS purchases (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id),
  wallet TEXT NOT NULL,
  item_id TEXT NOT NULL,
  coin TEXT NOT NULL,
  signature TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  -- 0 until the rules for buying have been looked at. The page does it right away, the worker does it when no page did.
  noticed INTEGER NOT NULL DEFAULT 1
) STRICT;
CREATE INDEX IF NOT EXISTS purchases_wallet ON purchases(game_id, wallet);

-- Consumables used up in runs. What a player still has = purchases minus uses.
CREATE TABLE IF NOT EXISTS item_uses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL REFERENCES runs(id),
  game_id TEXT NOT NULL,
  wallet TEXT NOT NULL,
  item_id TEXT NOT NULL,
  -- How strong it was in the game that used it. The creator may change the shop while a run is going. Null for old ones.
  value REAL,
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
  -- UTC day it counts towards. A run that ends after midnight moves its coins to the new day. With coins: the start of the
  -- round they are paid in, which is the same day unless the creator has them paid every few hours.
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
  -- 1: it is too small to open an account for, so it waits until the player holds the coin.
  -- 2: the treasury does not hold enough coins, for example because its owner moved them by hand.
  waits INTEGER NOT NULL DEFAULT 0,
  signature TEXT,
  created_at INTEGER NOT NULL,
  -- When it was sent. Empty on the ones from before this was kept.
  paid_at INTEGER,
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

-- What was traded, for the stats page. Only traded.ts writes these three, each trade once and in the hour in which it happened. Amounts are lamports.
-- One line per hour in which the site looked at the chain, with the volume of all coins. An hour without a line was not recorded. about: not every trade could be read.
CREATE TABLE IF NOT EXISTS site_hours (hour INTEGER PRIMARY KEY, quote TEXT NOT NULL DEFAULT '0', about INTEGER NOT NULL DEFAULT 0) STRICT;
-- The same by coin. A coin that nobody traded in an hour has no line, so quiet coins take no room.
CREATE TABLE IF NOT EXISTS traded (
  hour INTEGER NOT NULL,
  game_id TEXT NOT NULL,
  quote TEXT NOT NULL,
  about INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (hour, game_id)
) STRICT, WITHOUT ROWID;
-- All trades of a coin that were read, added up: volume, all fees, and the creator's part of the fees.
CREATE TABLE IF NOT EXISTS traded_until (game_id TEXT PRIMARY KEY, quote TEXT NOT NULL, fees TEXT NOT NULL, creator TEXT NOT NULL DEFAULT '0') STRICT, WITHOUT ROWID;

-- What the chart is made of, only written by candles.ts. Amounts are SOL, o to c the market cap. Without a trade there is no line.
CREATE TABLE IF NOT EXISTS candles (
  game_id TEXT NOT NULL,
  ts INTEGER NOT NULL,
  -- 0: from the trades themselves. 1: from what the site saw when it looked, kept only where the trades could not be read.
  look INTEGER NOT NULL,
  -- Minutes in this line. 1, and 15 or 60 once it is old.
  span INTEGER NOT NULL,
  o REAL NOT NULL, h REAL NOT NULL, l REAL NOT NULL, c REAL NOT NULL,
  -- Dollars per SOL at its end.
  sol_usd REAL NOT NULL,
  v REAL NOT NULL,
  -- 1: not every trade of this time is in it.
  rough INTEGER NOT NULL,
  PRIMARY KEY (game_id, ts, look)
) STRICT, WITHOUT ROWID;
-- How far the trades of a coin have been read. It changes together with the candles, so a restored backup reads on from its own place.
CREATE TABLE IF NOT EXISTS candle_state (
  game_id TEXT PRIMARY KEY,
  -- The newest transaction that was read: its list, its name, its slot and what else was read of that slot, as JSON.
  pool TEXT, signature TEXT, slot INTEGER NOT NULL DEFAULT 0, seen TEXT NOT NULL DEFAULT '[]',
  -- What the coin's account held after the last trade that was read, as "<curve or pool> <coins> <lamports>". Empty: nothing was read yet.
  known TEXT NOT NULL DEFAULT '',
  -- The creator fees that waited there when no trade was missing, and the last look at the account, as JSON. For working out what cannot be read.
  waited TEXT NOT NULL DEFAULT '', look TEXT NOT NULL DEFAULT '',
  -- When the last trade was, the market cap in SOL after it, and the one at the last look.
  at INTEGER NOT NULL DEFAULT 0, close REAL NOT NULL, cap REAL NOT NULL,
  -- Up to and with this minute not every trade is known.
  gap INTEGER NOT NULL DEFAULT 0,
  -- The first look that is only kept until the trades of its time are read.
  looks_from INTEGER,
  -- Looks in a row after which something was still missing.
  tries INTEGER NOT NULL DEFAULT 0,
  -- Market cap in SOL at launch and at bonding. 0 when the chain did not say.
  start REAL NOT NULL, bond REAL NOT NULL,
  -- Day up to which old minutes were put together.
  thinned INTEGER NOT NULL DEFAULT 0,
  -- Counts every change, so that an answer can be kept until the next one.
  rev INTEGER NOT NULL DEFAULT 0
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

-- ---- Playing together, see docs/MULTIPLAYER.md. What these may say is held by the walls at the end of this file. ----
CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY, game_id TEXT NOT NULL REFERENCES games(id), version_n INTEGER NOT NULL,
  way TEXT NOT NULL CHECK (way IN ('team','versus')), kind TEXT CHECK (kind IN ('race','fight','last','turns')),
  met TEXT NOT NULL CHECK (met IN ('open','link')),
  -- By the clock of this server. ended_at and why are null while it goes on. why is 'lost' when the program no longer knows it.
  began_at INTEGER NOT NULL, ended_at INTEGER, why TEXT,
  -- What each player was told before the start, by run, as JSON. The receipt is kept for thirty days, to answer questions.
  worth TEXT, receipt TEXT, created_at INTEGER NOT NULL, CHECK ((ended_at IS NULL) = (why IS NULL))
) STRICT;
CREATE TABLE IF NOT EXISTS seats (run_id TEXT PRIMARY KEY REFERENCES runs(id), match_id TEXT NOT NULL REFERENCES matches(id),
  -- holds: had the coins when it started, null for whoever came later. ms: how long he played, null until it is over.
  holds INTEGER, ms INTEGER) STRICT;
CREATE INDEX IF NOT EXISTS seats_match ON seats(match_id);
CREATE INDEX IF NOT EXISTS matches_open ON matches(game_id) WHERE ended_at IS NULL;
-- Everybody a prize was worked out with. Counts from the start of the match, and is taken back when nobody won it.
CREATE TABLE IF NOT EXISTS prize_seats (
  match_id TEXT NOT NULL REFERENCES matches(id), game_id TEXT NOT NULL, wallet TEXT NOT NULL, came TEXT NOT NULL, day INTEGER NOT NULL,
  -- Null while it goes on, 1 for whoever won it.
  won INTEGER, PRIMARY KEY (match_id, wallet)
) STRICT, WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS prize_seats_day ON prize_seats(game_id, day, wallet);
CREATE TABLE IF NOT EXISTS beats (
  run_id TEXT NOT NULL REFERENCES seats(run_id), game_id TEXT NOT NULL, winner TEXT NOT NULL, loser TEXT NOT NULL, loser_from TEXT NOT NULL, day INTEGER NOT NULL,
  points INTEGER NOT NULL CHECK (points BETWEEN 0 AND 1), PRIMARY KEY (run_id, loser), CHECK (winner <> loser)
) STRICT, WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS beats_pair ON beats(game_id, winner, day);

-- Creator fees that reached a treasury, one row for each transaction, whoever asked pump.fun for them. Written only by ledger.ts.
-- sorted: how much of it a claim has divided already. The rest is in no pot and nobody may spend it.
CREATE TABLE IF NOT EXISTS fees_in (
  signature TEXT NOT NULL, game_id TEXT NOT NULL REFERENCES games(id), quote TEXT NOT NULL, sorted TEXT NOT NULL DEFAULT '0', at INTEGER NOT NULL, PRIMARY KEY (signature, game_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS fees_in_game ON fees_in(game_id, at);

-- The coin of the site itself, one row or none. Pages pin it and show it in gold. Only a fresh signature of the owner writes it.
CREATE TABLE IF NOT EXISTS platform_coin (one INTEGER PRIMARY KEY CHECK (one = 1), mint TEXT NOT NULL, game_id TEXT NOT NULL REFERENCES games(id), by_wallet TEXT NOT NULL, at INTEGER NOT NULL) STRICT;

-- ---- Player pages, see profile.ts. A row is there only when a player has made one, and it goes away when he deletes it. ----
CREATE TABLE IF NOT EXISTS profiles (
  wallet TEXT PRIMARY KEY,
  -- The last part of its address. Small letters only, so two can never look the same.
  handle TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  face INTEGER NOT NULL DEFAULT 0,
  -- open: others can see it. found: search engines may list it. Both are off until the player wants them.
  open INTEGER NOT NULL DEFAULT 0, found INTEGER NOT NULL DEFAULT 0,
  -- ProfileShows as JSON.
  shows TEXT NOT NULL DEFAULT '{}',
  -- The owner of the site has closed it, and why.
  off_at INTEGER, off_why TEXT,
  made_at INTEGER NOT NULL, changed_at INTEGER NOT NULL,
  -- When the handle was last changed.
  named_at INTEGER NOT NULL
) STRICT;

-- Demo chain state. Unused on devnet and mainnet.
CREATE TABLE IF NOT EXISTS demo_pools (mint TEXT PRIMARY KEY, state TEXT NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS demo_balances (owner TEXT NOT NULL, mint TEXT NOT NULL, amount TEXT NOT NULL, PRIMARY KEY (owner, mint)) STRICT;
-- What touched each treasury, in the order it happened. tx is a TreasuryTx as JSON, see chain/history.ts.
CREATE TABLE IF NOT EXISTS demo_txs (id INTEGER PRIMARY KEY AUTOINCREMENT, treasury TEXT NOT NULL, signature TEXT NOT NULL, tx TEXT NOT NULL, at INTEGER NOT NULL) STRICT;
CREATE INDEX IF NOT EXISTS demo_txs_treasury ON demo_txs(treasury, id);
-- Every trade of the demo chain in its order. Amounts are lamports. more: its side and the reserves around it, as JSON.
CREATE TABLE IF NOT EXISTS demo_trades (id INTEGER PRIMARY KEY AUTOINCREMENT, mint TEXT NOT NULL, price REAL NOT NULL, volume TEXT NOT NULL, fee TEXT NOT NULL, more TEXT NOT NULL DEFAULT '{}', at INTEGER NOT NULL) STRICT;
CREATE INDEX IF NOT EXISTS demo_trades_mint ON demo_trades(mint, id);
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

  step(() => !knowsMatches(d), () => matchRounds(d))

  // Prizes used to start with the coin. Now they start with the first version the AI has built, and older games had theirs when that was done.
  step(() => !has('games', 'prizes_at'), () => d.exec(`ALTER TABLE games ADD COLUMN prizes_at INTEGER;
    UPDATE games SET prizes_at = (SELECT MIN(COALESCE(finished_at, created_at)) FROM jobs WHERE game_id = games.id AND kind = 'milestone' AND milestone = 'playable' AND status = 'passed');`))

  // Coins from before are not traded here any more, so the creator's part of their fees is what was collected.
  step(() => !has('traded_until', 'creator'), () => d.exec(`ALTER TABLE traded_until ADD COLUMN creator TEXT NOT NULL DEFAULT '0';
    UPDATE traded_until SET creator = (SELECT CAST(COALESCE(SUM(CAST(quote AS INTEGER)), 0) AS TEXT) FROM ledger WHERE game_id = traded_until.game_id AND kind IN ('ops_fee','treasury_fee'));`))

  // A game can mix two of ours. Null is every game from before, and an older version of the site never looks at it.
  step(() => !has('games', 'second'), () => d.exec('ALTER TABLE games ADD COLUMN second TEXT'))
  step(() => !has('plans', 'second'), () => d.exec('ALTER TABLE plans ADD COLUMN second TEXT'))

  // The place in the trades of a coin used to be a sum of fees. Coins from then are not read any more, and only their candles stay.
  step(() => has('candle_state', 'listed'), () => d.exec(`ALTER TABLE candle_state DROP COLUMN fees; ALTER TABLE candle_state DROP COLUMN listed; ALTER TABLE candle_state DROP COLUMN looked; ALTER TABLE candle_state DROP COLUMN short;
    ALTER TABLE candle_state ADD COLUMN known TEXT NOT NULL DEFAULT ''; ALTER TABLE candle_state ADD COLUMN waited TEXT NOT NULL DEFAULT ''; ALTER TABLE candle_state ADD COLUMN look TEXT NOT NULL DEFAULT '';`))

  // Not in SCHEMA, because there an older table does not have the columns yet.
  d.exec(`
    -- What left a pot in the last 24 hours.
    CREATE INDEX IF NOT EXISTS rounds_settled ON rounds(game_id, settled_at) WHERE settled_at IS NOT NULL;
    -- What the worker has to do next, over all games. Rounds that are done are not in it, however many there are.
    CREATE INDEX IF NOT EXISTS rounds_open ON rounds(status, ends_at) WHERE status <> 'done';
    CREATE INDEX IF NOT EXISTS rounds_empty ON rounds(ends_at) WHERE status = 'done' AND settled_at IS NULL;
    CREATE INDEX IF NOT EXISTS games_next ON games(next_round) WHERE next_round IS NOT NULL;
    CREATE INDEX IF NOT EXISTS rewards_paid ON rewards(game_id, paid_at) WHERE paid_at IS NOT NULL;
    CREATE INDEX IF NOT EXISTS rewards_won ON rewards(game_id, created_at) WHERE rank > 0;
    CREATE INDEX IF NOT EXISTS purchases_new ON purchases(created_at) WHERE noticed = 0;
    -- What rules paid last, for the list of everybody who earned something.
    CREATE INDEX IF NOT EXISTS rounds_rules ON rounds(game_id, settled_at) WHERE kind = 'rules' AND settled_at IS NOT NULL;
    -- How many people played on the whole site today, what one run has used up, and the launch of a coin.
    CREATE INDEX IF NOT EXISTS sessions_day ON sessions(started_at) WHERE runs > 0;
    CREATE INDEX IF NOT EXISTS item_uses_run ON item_uses(run_id);
    CREATE INDEX IF NOT EXISTS intents_game ON intents(game_id, kind) WHERE game_id IS NOT NULL;
  `)
  // Tapes, checks and prizes that wait for somebody to look.
  d.exec(FAIR_TABLES)
  // Time that a phone slept, or a page could not reach us.
  for (const c of ['lost', 'slept', 'spent', 'had']) step(() => !has('fair_runs', c), () => d.exec(`ALTER TABLE fair_runs ADD COLUMN ${c} INTEGER NOT NULL DEFAULT 0`))
  // A run that did not come out the same takes no place. Those that were found before this column was there take none from now on either.
  step(() => !has('fair_runs', 'out'), () => d.exec(`ALTER TABLE fair_runs ADD COLUMN out TEXT CHECK (out IN ('none','clock','lie','other','copy','lost'));
    UPDATE fair_runs SET out = again WHERE again IN ('other','lie');
    UPDATE fair_runs SET had = 1 WHERE visit IN (SELECT visit FROM fair_tapes);`))
  d.exec('CREATE INDEX IF NOT EXISTS fair_runs_out ON fair_runs(game_id, wallet) WHERE out IS NOT NULL')
  // Which wallets signed in from where.
  d.exec('CREATE INDEX IF NOT EXISTS sessions_visitor ON sessions(visitor, wallet) WHERE wallet IS NOT NULL')
  // What was already spent on a card of the plan.
  d.exec('CREATE INDEX IF NOT EXISTS jobs_card ON jobs(game_id, card) WHERE card IS NOT NULL')
  // Nothing in a private lobby counts. What had begun by now keeps what its people were told, and a minute more: the release before this one still tells it to some while it stops.
  const told = () => d.prepare(`SELECT 1 FROM kv WHERE key = 'private.since'`).get() !== undefined
  step(() => !told(), () => d.exec(`INSERT INTO kv(key, value, updated_at) SELECT 'private.since', CASE WHEN EXISTS (SELECT 1 FROM matches) THEN ${Date.now() + 60_000} ELSE 0 END, ${Date.now()}`))
  // Last: they need the new columns, and copying the rounds would take away the ones that stand on them.
  d.exec(ROOM_WALLS)
}

const roundsSql = (d: DatabaseSync) => (d.prepare(`SELECT sql FROM sqlite_schema WHERE type = 'table' AND name = 'rounds'`).get() as { sql: string }).sql
const knowsMatches = (d: DatabaseSync) => roundsSql(d).includes(`'match'`)

/** The list of kinds of an existing table cannot be changed, so an older one is copied once, with everything in it. No table points at rounds with a foreign key. */
function matchRounds(d: DatabaseSync) {
  const made = roundsSql(d), old = `kind IN ('contest','event','rules')`, name = /^CREATE TABLE "?rounds"?/
  if (!made.includes(old) || !name.test(made)) throw new Error('The table of rounds in this database is not one that Ploot has made. Nothing was changed.')
  const indexes = d.prepare(`SELECT sql FROM sqlite_schema WHERE type = 'index' AND tbl_name = 'rounds' AND sql IS NOT NULL`).all() as { sql: string }[]
  d.exec(made.replace(name, 'CREATE TABLE rounds_new').replace(old, `kind IN ('contest','event','rules','match')`))
  d.exec('INSERT INTO rounds_new SELECT * FROM rounds; DROP TABLE rounds; ALTER TABLE rounds_new RENAME TO rounds')
  for (const { sql } of indexes) d.exec(sql)
}

/**
 * What a match can never do, whatever a page, a game or a mistake of ours asks for. A run with others counts only by a
 * receipt, a win only between people who were in that match, and its prize only for somebody who won it. Taking away always works.
 */
const ROOM_WALLS = /* sql */ `
CREATE TRIGGER IF NOT EXISTS room_stays BEFORE UPDATE OF room ON sessions WHEN NEW.room <> OLD.room
  BEGIN SELECT RAISE(ABORT, 'a session stays what it is'); END;
-- Only for a run in a match, and so that none becomes one. Runs alone are as they always were.
CREATE TRIGGER IF NOT EXISTS run_stays BEFORE UPDATE OF session_id, game_id, wallet, started_at ON runs
  WHEN (NEW.session_id <> OLD.session_id OR NEW.game_id <> OLD.game_id OR NEW.wallet IS NOT OLD.wallet OR NEW.started_at <> OLD.started_at)
    AND EXISTS (SELECT 1 FROM sessions WHERE id IN (OLD.session_id, NEW.session_id) AND room <> 0)
  BEGIN SELECT RAISE(ABORT, 'a run stays with its player'); END;
CREATE TRIGGER IF NOT EXISTS room_run_open BEFORE INSERT ON runs WHEN NEW.accepted <> 0 AND (SELECT room FROM sessions WHERE id = NEW.session_id) <> 0
  BEGIN SELECT RAISE(ABORT, 'a match counts by its receipt'); END;
CREATE TRIGGER IF NOT EXISTS room_run_counts BEFORE UPDATE OF accepted ON runs
  WHEN NEW.accepted <> 0 AND OLD.accepted = 0 AND (SELECT room FROM sessions WHERE id = NEW.session_id) <> 0 AND NOT EXISTS (SELECT 1 FROM seats x JOIN matches m ON m.id = x.match_id WHERE x.run_id = NEW.id AND x.ms IS NOT NULL AND m.receipt IS NOT NULL)
  BEGIN SELECT RAISE(ABORT, 'a match counts by its receipt'); END;
-- Nothing in a private lobby counts: no run, so no points, no contest, no day, no prize, and nothing a rule gives. Only a match that ran while this wall was built ends as it was told.
CREATE TRIGGER IF NOT EXISTS private_counts BEFORE UPDATE OF accepted ON runs
  WHEN NEW.accepted <> 0 AND OLD.accepted = 0 AND (SELECT room FROM sessions WHERE id = NEW.session_id) = 2
    AND NOT EXISTS (SELECT 1 FROM seats x JOIN matches m ON m.id = x.match_id WHERE x.run_id = NEW.id AND (m.way = 'team' OR m.kind = 'race') AND m.began_at < (SELECT CAST(value AS INTEGER) FROM kv WHERE key = 'private.since'))
  BEGIN SELECT RAISE(ABORT, 'nothing in a private lobby counts'); END;
CREATE TRIGGER IF NOT EXISTS private_hits BEFORE UPDATE OF status ON rule_hits
  WHEN NEW.status = 'counted' AND EXISTS (SELECT 1 FROM runs r JOIN sessions s ON s.id = r.session_id WHERE r.id = CASE WHEN NEW.ref LIKE 'won:%' THEN substr(NEW.ref, 5) ELSE NEW.ref END AND s.room = 2 AND r.accepted = 0)
  BEGIN SELECT RAISE(ABORT, 'nothing in a private lobby counts'); END;
CREATE TRIGGER IF NOT EXISTS seat_fits BEFORE INSERT ON seats
  WHEN NOT EXISTS (SELECT 1 FROM runs r JOIN sessions s ON s.id = r.session_id JOIN matches m ON m.id = NEW.match_id
                   WHERE r.id = NEW.run_id AND s.room = CASE m.met WHEN 'open' THEN 1 ELSE 2 END AND r.accepted = 0 AND r.game_id = m.game_id AND s.version_n = m.version_n)
  BEGIN SELECT RAISE(ABORT, 'this run was not in this match'); END;
CREATE TRIGGER IF NOT EXISTS beat_fits BEFORE INSERT ON beats
  WHEN NOT EXISTS (SELECT 1 FROM runs a JOIN seats x ON x.run_id = a.id JOIN matches m ON m.id = x.match_id JOIN seats y ON y.match_id = m.id JOIN runs b ON b.id = y.run_id
                   WHERE a.id = NEW.run_id AND a.accepted = 1 AND a.wallet = NEW.winner AND b.wallet = NEW.loser AND m.way = 'versus' AND m.met = 'open' AND m.why <> 'restart' AND a.game_id = NEW.game_id)
  BEGIN SELECT RAISE(ABORT, 'nobody was beaten here'); END;
CREATE TRIGGER IF NOT EXISTS match_stays BEFORE UPDATE OF id, game_id, version_n, way, kind, met, began_at ON matches BEGIN SELECT RAISE(ABORT, 'a match is written once'); END;
CREATE TRIGGER IF NOT EXISTS match_ends BEFORE UPDATE OF ended_at, why, receipt ON matches WHEN OLD.ended_at IS NOT NULL AND (NEW.ended_at IS NOT OLD.ended_at OR NEW.why IS NOT OLD.why OR NEW.receipt IS NOT NULL)
  BEGIN SELECT RAISE(ABORT, 'a match ends once'); END;
CREATE TRIGGER IF NOT EXISTS seat_stays BEFORE UPDATE ON seats WHEN OLD.ms IS NOT NULL OR NEW.run_id <> OLD.run_id OR NEW.match_id <> OLD.match_id OR NEW.holds IS NOT OLD.holds
  BEGIN SELECT RAISE(ABORT, 'a match is written once'); END;
-- The prize of a match is a round 'm-<match>'. It is paid when the match is over with a receipt, and only to somebody who won it.
CREATE TRIGGER IF NOT EXISTS prize_waits BEFORE UPDATE OF status ON rounds WHEN NEW.kind = 'match' AND NEW.status = 'paying' AND NOT EXISTS (SELECT 1 FROM matches WHERE 'm-' || id = NEW.id AND receipt IS NOT NULL AND way = 'versus' AND met = 'open')
  BEGIN SELECT RAISE(ABORT, 'this match is not over'); END;
CREATE TRIGGER IF NOT EXISTS prize_fits BEFORE INSERT ON rewards WHEN EXISTS (SELECT 1 FROM rounds WHERE id = NEW.round AND kind = 'match') AND NOT EXISTS (SELECT 1 FROM prize_seats WHERE 'm-' || match_id = NEW.round AND wallet = NEW.wallet AND won = 1)
  BEGIN SELECT RAISE(ABORT, 'this player did not win this match'); END;
CREATE TRIGGER IF NOT EXISTS beat_stays BEFORE UPDATE ON beats BEGIN SELECT RAISE(ABORT, 'a match is written once'); END;
-- A match in a format of its creator knows the side of everybody. Friends who came together are on one side.
CREATE TRIGGER IF NOT EXISTS side_known BEFORE INSERT ON seats WHEN NEW.side IS NULL AND (SELECT format FROM matches WHERE id = NEW.match_id) IS NOT NULL
  BEGIN SELECT RAISE(ABORT, 'nobody knows on which side he was'); END;
CREATE TRIGGER IF NOT EXISTS party_stays BEFORE INSERT ON seats WHEN NEW.party IS NOT NULL AND EXISTS (SELECT 1 FROM seats WHERE match_id = NEW.match_id AND party = NEW.party AND side IS NOT NEW.side)
  BEGIN SELECT RAISE(ABORT, 'friends who came together are on one side'); END;
CREATE TRIGGER IF NOT EXISTS side_stays BEFORE UPDATE OF side, party ON seats WHEN NEW.side IS NOT OLD.side OR NEW.party IS NOT OLD.party
  BEGIN SELECT RAISE(ABORT, 'a match is written once'); END;
CREATE TRIGGER IF NOT EXISTS format_stays BEFORE UPDATE OF format ON matches WHEN NEW.format IS NOT OLD.format
  BEGIN SELECT RAISE(ABORT, 'a match is written once'); END;
-- While a new release comes up, the one before still runs beside it. It reads a receipt without the format, so it would get the sides wrong and leave a prize that nobody can be paid. It has to leave this match to us.
CREATE TRIGGER IF NOT EXISTS format_ends BEFORE UPDATE OF receipt ON matches WHEN OLD.format IS NOT NULL AND NEW.receipt IS NOT NULL AND OLD.receipt IS NULL AND json_extract(NEW.receipt, '$.format') IS NULL
  BEGIN SELECT RAISE(ABORT, 'this match has a format, and its receipt has none'); END;
-- Nobody is beaten by his own side or by a friend.
CREATE TRIGGER IF NOT EXISTS beat_rivals BEFORE INSERT ON beats
  WHEN EXISTS (SELECT 1 FROM seats x JOIN seats y ON y.match_id = x.match_id JOIN runs b ON b.id = y.run_id
               WHERE x.run_id = NEW.run_id AND b.wallet = NEW.loser AND x.side IS NOT NULL AND (x.side = y.side OR x.party = y.party))
  BEGIN SELECT RAISE(ABORT, 'nobody was beaten here'); END;
-- A prize needs somebody of another side who was in it and is behind him, over another connection. So a squad against computers alone never gets one.
CREATE TRIGGER IF NOT EXISTS prize_rivals BEFORE INSERT ON rewards
  WHEN EXISTS (SELECT 1 FROM rounds r JOIN matches m ON 'm-' || m.id = r.id WHERE r.id = NEW.round AND r.kind = 'match' AND m.format IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM prize_seats w JOIN prize_seats l ON l.match_id = w.match_id
                    WHERE 'm-' || w.match_id = NEW.round AND w.wallet = NEW.wallet AND w.won = 1 AND w.place IS NOT NULL AND l.side <> w.side AND l.came <> w.came
                      AND (l.party IS NULL OR w.party IS NULL OR l.party <> w.party) AND (l.place IS NULL OR l.place > w.place))
  BEGIN SELECT RAISE(ABORT, 'this player did not win this match'); END;
`

/** What the rulebook added to older tables. */
const RULEBOOK: [table: string, column: string][] = [
  ['games', "settings TEXT NOT NULL DEFAULT '{}'"], ['games', 'opened_day INTEGER'], ['games', 'opened_week INTEGER'],
  ['sessions', 'boost REAL NOT NULL DEFAULT 1'], ['sessions', 'round_id TEXT'], ['sessions', 'minutes INTEGER NOT NULL DEFAULT 0'],
  ['runs', 'plain INTEGER'], ['runs', 'boost REAL NOT NULL DEFAULT 1'], ['runs', 'round_id TEXT'], ['runs', "rules TEXT NOT NULL DEFAULT '[]'"],
  ['rewards', "pot TEXT NOT NULL DEFAULT 'prizes'"], ['rewards', 'waits INTEGER NOT NULL DEFAULT 0'],
  // Rounds shorter than a day.
  ['games', 'next_round INTEGER'], ['games', 'launch_events TEXT'],
  ['rounds', 'passed INTEGER NOT NULL DEFAULT 0'], ['rounds', 'capped INTEGER NOT NULL DEFAULT 0'], ['rounds', 'settled_at INTEGER'],
  ['rounds', "took_quote TEXT NOT NULL DEFAULT '0'"], ['rounds', "took_coin TEXT NOT NULL DEFAULT '0'"],
  ['rewards', 'paid_at INTEGER'], ['rounds', 'beside REAL NOT NULL DEFAULT 0'],
  // What a run is measured by, fixed when it starts.
  ['sessions', 'fair REAL'], ['sessions', 'told TEXT'], ['runs', 'minutes INTEGER'], ['runs', 'fair_boost REAL'], ['runs', 'fair INTEGER'], ['item_uses', 'value REAL'],
  ['purchases', 'noticed INTEGER NOT NULL DEFAULT 1'],
  // Playing together.
  ['sessions', 'room INTEGER NOT NULL DEFAULT 0'], ['versions', "rooms TEXT CHECK (rooms IN ('works','broken'))"],
  // The owner took it off the site, see off.ts.
  ['games', 'off_at INTEGER'], ['games', 'off_why TEXT'],
  // The creator directs the build.
  ['jobs', 'card TEXT'], ['jobs', 'care TEXT'], ['jobs', 'maker TEXT'], ['versions', 'maker TEXT'], ['versions', 'cost INTEGER'], ['versions', 'back_to INTEGER'],
  // Formats of a creator. place: only for somebody who gets a part of the prize.
  ['matches', 'format TEXT'], ['seats', 'side INTEGER CHECK (side BETWEEN 0 AND 23)'], ['seats', 'party TEXT'],
  ['prize_seats', 'side INTEGER CHECK (side BETWEEN 0 AND 23)'], ['prize_seats', 'party TEXT'], ['prize_seats', 'place INTEGER CHECK (place BETWEEN 1 AND 3)'],
  // pump.fun.
  ['demo_trades', "more TEXT NOT NULL DEFAULT '{}'"], ['site_hours', 'about INTEGER NOT NULL DEFAULT 0'], ['traded', 'about INTEGER NOT NULL DEFAULT 0'],
  ['games', 'fee_bps INTEGER NOT NULL DEFAULT 0'], ['games', 'creator_bps INTEGER NOT NULL DEFAULT 0'], ['games', "fee_road TEXT NOT NULL DEFAULT 'own'"], ['games', "origin TEXT NOT NULL DEFAULT 'launched'"],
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

/** What a contest's round is called: one per contest and period, whoever opens it. A round that is not a day or a week has the minute of its start in it, see rounds.ts. */
export const roundId = (gameId: string, contestId: string, period: number) => `${gameId}-c-${contestId}-${new Date(period).toISOString().slice(0, 10)}`
