CREATE TABLE games (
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
  launched_at INTEGER
, off_at INTEGER, off_why TEXT) STRICT;
CREATE TABLE plans (
  hash TEXT PRIMARY KEY,
  template TEXT NOT NULL,
  fit TEXT NOT NULL,
  economy TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('words','model')),
  created_at INTEGER NOT NULL
) STRICT;
CREATE TABLE asks (hash TEXT PRIMARY KEY, ask TEXT NOT NULL, created_at INTEGER NOT NULL) STRICT;
CREATE TABLE briefs (
  game_id TEXT PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE,
  brief TEXT NOT NULL,
  built TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL
) STRICT;
CREATE TABLE ledger (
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
CREATE TABLE pots (
  ledger_id INTEGER NOT NULL REFERENCES ledger(id),
  game_id TEXT NOT NULL,
  pot TEXT NOT NULL CHECK (pot IN ('prizes','events','build','burn')),
  quote TEXT NOT NULL,
  coin TEXT NOT NULL,
  PRIMARY KEY (ledger_id, pot)
) STRICT, WITHOUT ROWID;
CREATE TABLE moves (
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
CREATE TABLE rounds (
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
CREATE TABLE jobs (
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
CREATE TABLE covers (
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
CREATE TABLE events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id TEXT NOT NULL,
  job_id TEXT,
  level TEXT NOT NULL,
  type TEXT NOT NULL,
  message TEXT NOT NULL,
  ts INTEGER NOT NULL
) STRICT;
CREATE TABLE versions (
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
CREATE TABLE tryouts (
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
CREATE TABLE grown (
  game_id TEXT NOT NULL REFERENCES games(id),
  card TEXT NOT NULL,
  title TEXT NOT NULL,
  why TEXT NOT NULL,
  -- What it found out before it decided, in its own words. Only for the creator.
  seen TEXT NOT NULL,
  made_at INTEGER NOT NULL,
  PRIMARY KEY (game_id, card)
) STRICT;
CREATE TABLE diary (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id TEXT NOT NULL REFERENCES games(id),
  ts INTEGER NOT NULL,
  who TEXT NOT NULL,
  what TEXT NOT NULL,
  before TEXT,
  after TEXT
) STRICT;
CREATE TABLE bugs (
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
CREATE TABLE bug_reports (
  bug_id TEXT NOT NULL REFERENCES bugs(id),
  reporter TEXT NOT NULL,
  ts INTEGER NOT NULL,
  PRIMARY KEY (bug_id, reporter)
) STRICT, WITHOUT ROWID;
CREATE TABLE sessions (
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
CREATE TABLE runs (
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
CREATE TABLE purchases (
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
CREATE TABLE item_uses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL REFERENCES runs(id),
  game_id TEXT NOT NULL,
  wallet TEXT NOT NULL,
  item_id TEXT NOT NULL,
  -- How strong it was in the game that used it. The creator may change the shop while a run is going. Null for old ones.
  value REAL,
  created_at INTEGER NOT NULL
) STRICT;
CREATE TABLE rule_hits (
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
CREATE TABLE gifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id TEXT NOT NULL REFERENCES games(id),
  wallet TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('item','badge')),
  -- The id of the item, or the name of the badge.
  what TEXT NOT NULL,
  hit_id INTEGER NOT NULL REFERENCES rule_hits(id),
  created_at INTEGER NOT NULL
) STRICT;
CREATE TABLE rewards (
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
CREATE TABLE prices (
  game_id TEXT NOT NULL,
  ts INTEGER NOT NULL,
  price_usd REAL NOT NULL,
  market_cap_usd REAL NOT NULL,
  PRIMARY KEY (game_id, ts)
) STRICT, WITHOUT ROWID;
CREATE TABLE site_hours (hour INTEGER PRIMARY KEY, quote TEXT NOT NULL DEFAULT '0') STRICT;
CREATE TABLE traded (
  hour INTEGER NOT NULL,
  game_id TEXT NOT NULL,
  quote TEXT NOT NULL,
  PRIMARY KEY (hour, game_id)
) STRICT, WITHOUT ROWID;
CREATE TABLE traded_until (game_id TEXT PRIMARY KEY, quote TEXT NOT NULL, fees TEXT NOT NULL) STRICT, WITHOUT ROWID;
CREATE TABLE candles (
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
CREATE TABLE candle_state (
  game_id TEXT PRIMARY KEY,
  -- The newest transaction that was read: its list, its name, its slot and what else was read of that slot, as JSON.
  pool TEXT, signature TEXT, slot INTEGER NOT NULL DEFAULT 0, seen TEXT NOT NULL DEFAULT '[]',
  -- Lifetime fees in lamports: of all trades up to there, at the last full look at the list, and at the last look at the pool.
  fees TEXT NOT NULL, listed TEXT NOT NULL DEFAULT '', looked TEXT NOT NULL,
  -- When the last trade was, the market cap in SOL after it, and the one at the last look.
  at INTEGER NOT NULL DEFAULT 0, close REAL NOT NULL, cap REAL NOT NULL,
  -- Up to and with this minute not every trade is known.
  gap INTEGER NOT NULL DEFAULT 0,
  -- The first look that is only kept until the trades of its time are read.
  looks_from INTEGER,
  -- Looks in a row after which something was still missing, and the least that was missing in one of them, as fees in lamports.
  tries INTEGER NOT NULL DEFAULT 0, short TEXT NOT NULL DEFAULT '0',
  -- Market cap in SOL at launch and at bonding. 0 when the chain did not say.
  start REAL NOT NULL, bond REAL NOT NULL,
  -- Day up to which old minutes were put together.
  thinned INTEGER NOT NULL DEFAULT 0,
  -- Counts every change, so that an answer can be kept until the next one.
  rev INTEGER NOT NULL DEFAULT 0
) STRICT, WITHOUT ROWID;
CREATE TABLE intents (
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
CREATE TABLE nonces (nonce TEXT PRIMARY KEY, wallet TEXT NOT NULL, expires_at INTEGER NOT NULL) STRICT;
CREATE TABLE rate_limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, reset_at INTEGER NOT NULL) STRICT;
CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL) STRICT;
CREATE TABLE game_plugins (
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  plugin TEXT NOT NULL,
  settings TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (game_id, plugin)
) STRICT, WITHOUT ROWID;
CREATE TABLE plugin_consents (
  wallet TEXT NOT NULL,
  plugin TEXT NOT NULL,
  wording TEXT NOT NULL,
  country TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (wallet, plugin, wording)
) STRICT, WITHOUT ROWID;
CREATE TABLE plugin_orders (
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
CREATE TABLE matches (
  id TEXT PRIMARY KEY, game_id TEXT NOT NULL REFERENCES games(id), version_n INTEGER NOT NULL,
  way TEXT NOT NULL CHECK (way IN ('team','versus')), kind TEXT CHECK (kind IN ('race','fight','last','turns')),
  met TEXT NOT NULL CHECK (met IN ('open','link')),
  -- By the clock of this server. ended_at and why are null while it goes on. why is 'lost' when the program no longer knows it.
  began_at INTEGER NOT NULL, ended_at INTEGER, why TEXT,
  -- What each player was told before the start, by run, as JSON. The receipt is kept for thirty days, to answer questions.
  worth TEXT, receipt TEXT, created_at INTEGER NOT NULL, format TEXT, CHECK ((ended_at IS NULL) = (why IS NULL))
) STRICT;
CREATE TABLE seats (run_id TEXT PRIMARY KEY REFERENCES runs(id), match_id TEXT NOT NULL REFERENCES matches(id),
  -- holds: had the coins when it started, null for whoever came later. ms: how long he played, null until it is over.
  holds INTEGER, ms INTEGER, side INTEGER CHECK (side BETWEEN 0 AND 23), party TEXT) STRICT;
CREATE TABLE prize_seats (
  match_id TEXT NOT NULL REFERENCES matches(id), game_id TEXT NOT NULL, wallet TEXT NOT NULL, came TEXT NOT NULL, day INTEGER NOT NULL,
  -- Null while it goes on, 1 for whoever won it.
  won INTEGER, side INTEGER CHECK (side BETWEEN 0 AND 23), party TEXT, place INTEGER CHECK (place BETWEEN 1 AND 3), PRIMARY KEY (match_id, wallet)
) STRICT, WITHOUT ROWID;
CREATE TABLE beats (
  run_id TEXT NOT NULL REFERENCES seats(run_id), game_id TEXT NOT NULL, winner TEXT NOT NULL, loser TEXT NOT NULL, loser_from TEXT NOT NULL, day INTEGER NOT NULL,
  points INTEGER NOT NULL CHECK (points BETWEEN 0 AND 1), PRIMARY KEY (run_id, loser), CHECK (winner <> loser)
) STRICT, WITHOUT ROWID;
CREATE TABLE demo_pools (mint TEXT PRIMARY KEY, state TEXT NOT NULL) STRICT;
CREATE TABLE demo_balances (owner TEXT NOT NULL, mint TEXT NOT NULL, amount TEXT NOT NULL, PRIMARY KEY (owner, mint)) STRICT;
CREATE TABLE demo_txs (id INTEGER PRIMARY KEY AUTOINCREMENT, treasury TEXT NOT NULL, signature TEXT NOT NULL, tx TEXT NOT NULL, at INTEGER NOT NULL) STRICT;
CREATE TABLE demo_trades (id INTEGER PRIMARY KEY AUTOINCREMENT, mint TEXT NOT NULL, price REAL NOT NULL, volume TEXT NOT NULL, fee TEXT NOT NULL, at INTEGER NOT NULL) STRICT;
CREATE TABLE fair_sessions (
  session_id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  setup TEXT NOT NULL,
  engine TEXT NOT NULL,
  -- Not used any more: from when seeds were given before a run. Now they are in fair_seeds.
  seeds TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL
) STRICT;
CREATE TABLE fair_seeds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL, wallet TEXT NOT NULL,
  seed INTEGER NOT NULL,
  -- "visit/nth" of the run it was asked for. Whoever asks for it again gets the same one with the same time.
  place TEXT NOT NULL,
  at INTEGER NOT NULL,
  -- The run that began with it. Null: none did.
  run_id TEXT,
  -- What its seals said, kept when they are deleted: Proved as JSON.
  said TEXT
) STRICT;
CREATE TABLE fair_seals (
  seed_id INTEGER NOT NULL REFERENCES fair_seeds(id) ON DELETE CASCADE,
  n INTEGER NOT NULL,
  -- Our clock. t and steps are what the page says: milliseconds since the seed was there, and updates of the game.
  at INTEGER NOT NULL, t INTEGER NOT NULL, steps INTEGER NOT NULL,
  why TEXT NOT NULL CHECK (why IN ('time','pause','resume','end')),
  sum TEXT NOT NULL,
  luck INTEGER,
  PRIMARY KEY (seed_id, n)
) STRICT, WITHOUT ROWID;
CREATE TABLE fair_visits (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  wallet TEXT NOT NULL,
  version_n INTEGER NOT NULL,
  setup TEXT NOT NULL,
  engine TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL
) STRICT;
CREATE TABLE fair_runs (
  run_id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  wallet TEXT NOT NULL,
  -- Null: the page said nothing about a visit, or something that cannot be.
  visit TEXT, nth INTEGER,
  seed INTEGER,
  -- of, of_nth: from when everybody in a round had the same seeds. seed_ok 0: it was not one we gave for this run.
  of TEXT, of_nth INTEGER, seed_ok INTEGER NOT NULL,
  -- Whole coins the wallet held when the run began. Null: Solana did not answer.
  held REAL,
  -- 1: we want its tape. From due_at on it is played again. 0 means at once.
  asked INTEGER NOT NULL DEFAULT 0, asked_at INTEGER, due_at INTEGER,
  -- What came out. same, other: it was played again and gave the same score, or not. lie: the tape cannot be of this run.
  -- ours is the score, why a sentence for whoever looks.
  again TEXT CHECK (again IN ('same','other','lie')), ours INTEGER, why TEXT, checked_at INTEGER,
  -- What the check saw: rules that came true by id, and when somebody pressed something, in hundredths of a second of the run.
  rules TEXT, acts TEXT,
  tries INTEGER NOT NULL DEFAULT 0,
  -- Milliseconds in which its clock stood still or its end could not be sent, as the page says. slept 1: without them the clocks do not fit.
  lost INTEGER NOT NULL DEFAULT 0, slept INTEGER NOT NULL DEFAULT 0,
  -- Why this run takes no place on any board. Null: it counts. none: no tape or no proof came. clock: we lost sight of it for too long.
  -- lie: its tape cannot be of this run. other: it gave another score. copy: the presses of another run. lost: we had its tape and lost it.
  out TEXT CHECK (out IN ('none','clock','lie','other','copy','lost')),
  -- Milliseconds our machine has spent on it. had 1: its tape was here once.
  spent INTEGER NOT NULL DEFAULT 0, had INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE TABLE fair_tapes (
  visit TEXT NOT NULL,
  nth INTEGER NOT NULL,
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  bytes INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (visit, nth)
) STRICT, WITHOUT ROWID;
CREATE TABLE fair_late (
  round_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  PRIMARY KEY (round_id, run_id)
) STRICT, WITHOUT ROWID;
CREATE TABLE fair_rounds (
  round_id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  seen_at INTEGER NOT NULL,
  waited_ms INTEGER NOT NULL DEFAULT 0,
  -- What the machine did for this round since its end, and how long it could do nothing.
  machine_ms INTEGER NOT NULL DEFAULT 0, broken_ms INTEGER NOT NULL DEFAULT 0,
  -- Runs that would have won and got no line in fair_doubts, because there were too many of them.
  more INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE TABLE fair_doubts (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  round_id TEXT NOT NULL,
  wallet TEXT NOT NULL,
  -- place: a place in a contest or an event. rules: coins that rules gave.
  kind TEXT NOT NULL CHECK (kind IN ('place','rules')),
  pot TEXT NOT NULL,
  version_n INTEGER,
  -- 0 for coins from rules.
  place INTEGER NOT NULL,
  runs TEXT NOT NULL DEFAULT '[]',
  score INTEGER, ours INTEGER,
  -- Their part of the prize as it was, in base units, and the same in coins at the price of that moment.
  quote TEXT NOT NULL, coin TEXT NOT NULL, coins_then TEXT NOT NULL,
  -- What the whole round could pay then, in coins. All that is paid later for one round is together never more than that. Empty: this part was set aside for this player alone.
  whole TEXT,
  -- What was set aside for it when the owner said yes, in coins of that moment.
  got TEXT NOT NULL DEFAULT '0',
  why TEXT NOT NULL CHECK (why IN ('other','none','lie','clock','copy','late','lost')),
  reasons TEXT NOT NULL DEFAULT '[]', notes TEXT NOT NULL DEFAULT '[]',
  -- What came out when it was played again after all.
  came TEXT CHECK (came IN ('same','other')),
  -- paid: the owner said yes, and a round "<game>-p-<id>" pays it. no: the owner said no. over: nobody decided in 30 days.
  state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open','paid','no','over')),
  at INTEGER NOT NULL,
  decided_at INTEGER, decided_by TEXT,
  UNIQUE (round_id, wallet)
) STRICT;
CREATE TABLE fair_prizes (
  reward_id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  -- soon: is being played again. ok: may go. back: did not come out the same, so its coins are free again and fair_doubts has a line.
  -- pay: the owner said yes. hand: waited for the owner. Both are from before there was fair_doubts, and no line gets them any more.
  state TEXT NOT NULL CHECK (state IN ('soon','ok','hand','pay','back')),
  version_n INTEGER,
  -- The runs it stands on, as a list of ids, the best one first.
  runs TEXT NOT NULL DEFAULT '[]',
  score INTEGER, ours INTEGER,
  reasons TEXT NOT NULL DEFAULT '[]', notes TEXT NOT NULL DEFAULT '[]',
  opened_at INTEGER NOT NULL,
  held_at INTEGER, until INTEGER,
  -- 1: it only waits because this machine could not play it again. When it can, that decides.
  broken INTEGER NOT NULL DEFAULT 0,
  -- Who pressed the button. Null: nobody, the seven days were over or nothing had to be decided.
  decided_at INTEGER, decided_by TEXT
) STRICT;
CREATE TABLE fair_told (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  wallet TEXT NOT NULL,
  at INTEGER NOT NULL,
  -- balance, tier, groups, badges, inventory, rules
  player TEXT NOT NULL
) STRICT;
CREATE TABLE fair_held (
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  wallet TEXT NOT NULL,
  at INTEGER NOT NULL,
  amount TEXT NOT NULL,
  PRIMARY KEY (game_id, wallet, at)
) STRICT, WITHOUT ROWID;
CREATE TABLE fair_past (
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  until INTEGER NOT NULL,
  economy TEXT NOT NULL,
  PRIMARY KEY (game_id, until)
) STRICT, WITHOUT ROWID;
CREATE TABLE fair_versions (
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  n INTEGER NOT NULL,
  code TEXT NOT NULL,
  -- Null: it could not be tested, for example because no run came to an end.
  same INTEGER,
  why TEXT,
  tries INTEGER NOT NULL DEFAULT 1,
  at INTEGER NOT NULL,
  PRIMARY KEY (game_id, n)
) STRICT, WITHOUT ROWID;
INSERT INTO "games"(id,slug,status,prompt,template,builder,name,symbol,description,logo,cover,higgsfield,links,economy,settings,creator,mint,pool,config,damm_pool,treasury,target_usd,version_n,price_quote,market_cap_usd,volume_usd,quote_raised,quote_target,graduated_at,last_autofix_at,opened_day,opened_week,next_round,launch_events,launch_signature,error,created_at,launched_at,off_at,off_why) VALUES('old1','old-1','live','A race in the rain','racer','claude','Old Line 1','OLD','','',NULL,0,'{}','{"items":[],"tiers":[{"id":"everyone","name":"Everyone","minHold":0,"perks":{"scoreMultiplier":1,"extraLives":0,"discount":0,"unlocks":[],"items":[]}}],"groups":[],"rules":[],"treasury":{"fees":{"prizes":60,"events":0,"build":20,"burn":20},"shop":{"prizes":0,"events":100,"burn":0},"contests":[{"id":"day","name":"Best of the day","every":"day","share":20,"measure":"best","boosts":false,"winners":2,"split":"ladder","minHold":0,"minScore":0,"sitOut":0}],"rulePay":{"share":10,"minHold":10000}}}','{}','FK66Nd9Dbwj5JuqSE5ikDHAXsU1EubCEvUCXAPyBTmWp','CkzGpx6TR7rXPaiTaCdFWaYe8X7uQkPMbMuSBZqBQMgG','9JXVGaFirDaqVsoH5EC2BWRciRgf6pukouHN8X94x1LL','8e4Cnb219jAeCjxf5HsLo1mDr2fJLqrk9CGKWQYuBw1X',NULL,'JAbBfRXqANmb4r8c6zDQ4GDYhisChRPbTP6a3bFT85CP',100000000,1,6.205472863199794e-8,9308.209294799692,2556.7100100000002,'16533391359','41042619231',NULL,NULL,1798416000000,1798416000000,NULL,NULL,NULL,NULL,1798284600000,1798284600000,NULL,NULL);
INSERT INTO "games"(id,slug,status,prompt,template,builder,name,symbol,description,logo,cover,higgsfield,links,economy,settings,creator,mint,pool,config,damm_pool,treasury,target_usd,version_n,price_quote,market_cap_usd,volume_usd,quote_raised,quote_target,graduated_at,last_autofix_at,opened_day,opened_week,next_round,launch_events,launch_signature,error,created_at,launched_at,off_at,off_why) VALUES('old2','old-2','live','A race in the rain','racer','claude','Old Line 2','OLD','','',NULL,0,'{}','{"items":[],"tiers":[{"id":"everyone","name":"Everyone","minHold":0,"perks":{"scoreMultiplier":1,"extraLives":0,"discount":0,"unlocks":[],"items":[]}}],"groups":[],"rules":[],"treasury":{"fees":{"prizes":60,"events":0,"build":20,"burn":20},"shop":{"prizes":0,"events":100,"burn":0},"contests":[{"id":"day","name":"Best of the day","every":"day","share":20,"measure":"best","boosts":false,"winners":2,"split":"ladder","minHold":0,"minScore":0,"sitOut":0}],"rulePay":{"share":10,"minHold":10000}}}','{}','4WWyrVtKN3YqEdiV8cr2fwqVqni1B4ttXwVjWKT8Yvdt','14QaiF3WyiYDgZQCfmTkXcLURPUPPJDLjUXnH2k8WToT','7bNSvHANNTquAw3tAHNQVf3sF1e2oNVed3chjupiKihJ','9VXEVbMTW9v8gwqDCcV95Xh73E2UEfVHKddLCrLytoBv','CxoxJDNdeApFHXQJgCyhikwm5GXnKSBMxZoFk8ymyJkr','FFsJcTepmFJdoAbRd4zkxN9ov2vo1EYCP7s5sKpiFY2L',100000000,1,3.3182087538105885e-7,49773.13130715883,8175.069475,'41042619231','41042619231',1798284600000,NULL,1798416000000,1798416000000,NULL,NULL,NULL,NULL,1798284600000,1798284600000,NULL,NULL);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(1,'old1','ops','ops_fee',8100000,'60000000','0','demo-claim:GGMwfnbvMY2SAdQNPxZPX6VwoWHLfexg6tPuCPXCHrFb','gross 9000000',1798284600000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(2,'old1','treasury','treasury_fee',9000000,'60000000','0','demo-claim:GGMwfnbvMY2SAdQNPxZPX6VwoWHLfexg6tPuCPXCHrFb',NULL,1798284600000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(3,'old2','ops','ops_fee',68545405,'507743744','0','demo-claim:2E8ZoKqXCJDhXTdiLA33KZePg1FR5jfhmpnpzkpsNrDB','gross 76161562',1798284600000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(4,'old2','treasury','treasury_fee',76161561,'507743743','0','demo-claim:2E8ZoKqXCJDhXTdiLA33KZePg1FR5jfhmpnpzkpsNrDB',NULL,1798284600000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(5,'old1','ops','ops_fee',1620000,'12000000','0','demo-claim:8SSm72nKfkJFeBubUC7B2Gdm3q2h9PP73SpfxPSmp6wU','gross 1800000',1798285200000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(6,'old1','treasury','treasury_fee',1800000,'12000000','0','demo-claim:8SSm72nKfkJFeBubUC7B2Gdm3q2h9PP73SpfxPSmp6wU',NULL,1798285200000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(7,'old1','ops','build_credit',1944000,'14400000','0','build.j_jn1ybtwNux-ClO_sl5T','gross 2160000',1798285200000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(8,'old1','treasury','build',-2160000,'-14400000','0','build.j_jn1ybtwNux-ClO_sl5T','demo-build:build.j_jn1ybtwNux-ClO_sl5T',1798285200000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(9,'old1','treasury','buyback',0,'-14400000','528516782466','burn.rQgZyjzDTomf7n1m07DID','demo-buyback:burn.rQgZyjzDTomf7n1m07DID',1798285200000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(10,'old1','treasury','burn',-2093745,'0','-528516782466','burn.uC8zNsEQQS9kgPhODxFJ2','demo-burn:burn.uC8zNsEQQS9kgPhODxFJ2',1798285200000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(11,'old2','ops','ops_fee',1620000,'12000000','0','demo-claim:4n2ivqTBgJKqhbP4VG7m4KYG1U2SvkeSaoqdKi9R9Vdp','gross 1800000',1798285200000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(12,'old2','treasury','treasury_fee',1800000,'12000000','0','demo-claim:4n2ivqTBgJKqhbP4VG7m4KYG1U2SvkeSaoqdKi9R9Vdp',NULL,1798285200000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(13,'old2','ops','build_credit',14033080,'103948748','0','build.racUcu6GCQz16RWFFWc1g','gross 15592312',1798285200000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(14,'old2','treasury','build',-15592312,'-103948748','0','build.racUcu6GCQz16RWFFWc1g','demo-build:build.racUcu6GCQz16RWFFWc1g',1798285200000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(15,'old2','treasury','buyback',0,'-103948748','479988209318','burn.uapyfw3g9-BKFOy90arMF','demo-buyback:burn.uapyfw3g9-BKFOy90arMF',1798285200000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(16,'old2','treasury','burn',-15088331,'0','-479988209318','burn.3llTEy2dKjeX15l1FINwU','demo-burn:burn.3llTEy2dKjeX15l1FINwU',1798285200000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(17,'old1','ops','ops_fee',1643328,'12172800','0','demo-claim:GBQpj2uaxDtZUmBWYDixh1c5jwD1moaGDF2eMEiBi2Dr','gross 1825920',1798285800000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(18,'old1','treasury','treasury_fee',1825920,'12172800','0','demo-claim:GBQpj2uaxDtZUmBWYDixh1c5jwD1moaGDF2eMEiBi2Dr',NULL,1798285800000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(19,'old2','ops','ops_fee',1788397,'13247386','0','demo-claim:HphgwSoaLLW7MoqSVwRNGfahYi7A9oR5e3QdQkaoANW5','gross 1987108',1798285800000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(20,'old2','treasury','treasury_fee',1987108,'13247385','0','demo-claim:HphgwSoaLLW7MoqSVwRNGfahYi7A9oR5e3QdQkaoANW5',NULL,1798285800000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(21,'old1','ops','ops_fee',1620000,'12000000','0','demo-claim:BkDAY3ywZ4LnSF8XATf8HQvvWUt8U88sDjkSg5QgTEvL','gross 1800000',1798286400000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(22,'old1','treasury','treasury_fee',1800000,'12000000','0','demo-claim:BkDAY3ywZ4LnSF8XATf8HQvvWUt8U88sDjkSg5QgTEvL',NULL,1798286400000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(23,'old2','ops','ops_fee',1620000,'12000000','0','demo-claim:Ghgubk1W7AdfuopFn4Nq6s6MS92K7YBFSavuqmH1sqRg','gross 1800000',1798286400000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(24,'old2','treasury','treasury_fee',1800000,'12000000','0','demo-claim:Ghgubk1W7AdfuopFn4Nq6s6MS92K7YBFSavuqmH1sqRg',NULL,1798286400000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(25,'old1','ops','ops_fee',1620000,'12000000','0','demo-claim:FU2u6f42kdaBrVTf1picVxwzZEB6ro8fTMkw8DYttmST','gross 1800000',1798287000000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(26,'old1','treasury','treasury_fee',1800000,'12000000','0','demo-claim:FU2u6f42kdaBrVTf1picVxwzZEB6ro8fTMkw8DYttmST',NULL,1798287000000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(27,'old2','ops','ops_fee',1620000,'12000000','0','demo-claim:EoS44jamzAjfE28ixKfxEM8YCmQL26wjxGtf49UaH2z1','gross 1800000',1798287000000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(28,'old2','treasury','treasury_fee',1800000,'12000000','0','demo-claim:EoS44jamzAjfE28ixKfxEM8YCmQL26wjxGtf49UaH2z1',NULL,1798287000000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(29,'old1','ops','ops_fee',1620000,'12000000','0','demo-claim:3Pui2cy8ogLD5E3UJpHsszizvPN4Sxp4mmaSiZJcCe5T','gross 1800000',1798287600000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(30,'old1','treasury','treasury_fee',1800000,'12000000','0','demo-claim:3Pui2cy8ogLD5E3UJpHsszizvPN4Sxp4mmaSiZJcCe5T',NULL,1798287600000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(31,'old2','ops','ops_fee',1620000,'12000000','0','demo-claim:5SV8gm4RtKbtRDc9tV4Ym9Z9Pp6MwG8F8qB67byjLi7n','gross 1800000',1798287600000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(32,'old2','treasury','treasury_fee',1800000,'12000000','0','demo-claim:5SV8gm4RtKbtRDc9tV4Ym9Z9Pp6MwG8F8qB67byjLi7n',NULL,1798287600000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(33,'old1','ops','ops_fee',1620000,'12000000','0','demo-claim:Am5VKZYqnaRNwGy25Q2TD2JL5wG3ir2zcu4p5x6Q822n','gross 1800000',1798288200000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(34,'old1','treasury','treasury_fee',1800000,'12000000','0','demo-claim:Am5VKZYqnaRNwGy25Q2TD2JL5wG3ir2zcu4p5x6Q822n',NULL,1798288200000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(35,'old2','ops','ops_fee',1620000,'12000000','0','demo-claim:4g7mqoTSxVe62WnZGVXh79j5kfAf5MGqwsKmC9ezu9bn','gross 1800000',1798288200000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(36,'old2','treasury','treasury_fee',1800000,'12000000','0','demo-claim:4g7mqoTSxVe62WnZGVXh79j5kfAf5MGqwsKmC9ezu9bn',NULL,1798288200000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(37,'old1','treasury','buyback',0,'-15860736','377456308524','prizes.IATJ6h-AekdN4LYMbuCg7','demo-buyback:prizes.IATJ6h-AekdN4LYMbuCg7',1798374600000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(38,'old2','treasury','buyback',0,'-69718935','257880028314','prizes.i87LN9CnRGJolNXLGrGU0','demo-buyback:prizes.i87LN9CnRGJolNXLGrGU0',1798374600000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(39,'old2','treasury','reward',-10129518,'0','-257880028314','old2-c-day-2026-12-26-1','demo-reward:old2-c-day-2026-12-26-1',1798374600000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(40,'old1','treasury','reward',-2306316,'0','-377456308524','old1-c-day-2026-12-26-1','demo-reward:old1-c-day-2026-12-26-1',1798374600000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(41,'old1','ops','ops_fee',1645694,'12190330','0','demo-claim:E82aGu3aADwFg5FsmGizBVUmDkrWm6h3rhkGLqPaPWNm','gross 1828549',1798375200000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(42,'old1','treasury','treasury_fee',1828549,'12190329','0','demo-claim:E82aGu3aADwFg5FsmGizBVUmDkrWm6h3rhkGLqPaPWNm',NULL,1798375200000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(43,'old1','ops','build_credit',1953804,'14472625','0','build.ePzR1cOfeyUSB5FwnQxF8','gross 2170894',1798375200000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(44,'old1','treasury','build',-2170894,'-14472625','0','build.ePzR1cOfeyUSB5FwnQxF8','demo-build:build.ePzR1cOfeyUSB5FwnQxF8',1798375200000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(45,'old1','treasury','buyback',0,'-14472625','318790276895','burn.dtL74OmN9_Nc-nErAS36j','demo-buyback:burn.dtL74OmN9_Nc-nErAS36j',1798375200000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(46,'old1','treasury','burn',-2104629,'0','-318790276895','burn.SEdIBqqZr9q58yn1xkJOA','demo-burn:burn.SEdIBqqZr9q58yn1xkJOA',1798375200000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(47,'old2','ops','ops_fee',1732944,'12836628','0','demo-claim:7pSrT1fuSVMi6pV4mdYY2FeiR827yaAhobF3qZcKtxF9','gross 1925494',1798375200000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(48,'old2','treasury','treasury_fee',1925494,'12836628','0','demo-claim:7pSrT1fuSVMi6pV4mdYY2FeiR827yaAhobF3qZcKtxF9',NULL,1798375200000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(49,'old2','ops','build_credit',2000268,'14816802','0','build.wJTcahVUgF1xH6Z5EO87H','gross 2222520',1798375200000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(50,'old2','treasury','build',-2222520,'-14816802','0','build.wJTcahVUgF1xH6Z5EO87H','demo-build:build.wJTcahVUgF1xH6Z5EO87H',1798375200000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(51,'old2','treasury','buyback',0,'-14816802','52521165507','burn.Gu10BkZVogL3661R4vO5Q','demo-buyback:burn.Gu10BkZVogL3661R4vO5Q',1798375200000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(52,'old2','treasury','burn',-2155199,'0','-52521165507','burn.fDut0dpGvFicVLKdy-lNh','demo-burn:burn.fDut0dpGvFicVLKdy-lNh',1798375200000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(53,'old1','ops','ops_fee',1643445,'12173672','0','demo-claim:Eyujh3J2qhLXjLRGQG4V9dk4WScRWt8qVcEQQVgZcY7','gross 1826051',1798375800000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(54,'old1','treasury','treasury_fee',1826051,'12173672','0','demo-claim:Eyujh3J2qhLXjLRGQG4V9dk4WScRWt8qVcEQQVgZcY7',NULL,1798375800000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(55,'old2','ops','ops_fee',1644003,'12177802','0','demo-claim:6LPM1MG3uksVStE5VsXd7WPqDCNE5zxoorkcShX1adtF','gross 1826670',1798375800000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(56,'old2','treasury','treasury_fee',1826670,'12177802','0','demo-claim:6LPM1MG3uksVStE5VsXd7WPqDCNE5zxoorkcShX1adtF',NULL,1798375800000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(57,'old1','ops','ops_fee',1620000,'12000000','0','demo-claim:32dcMAjAGQbQwVvQBmvkqa42ZnATk7NPFWDE1P97374g','gross 1800000',1798376400000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(58,'old1','treasury','treasury_fee',1800000,'12000000','0','demo-claim:32dcMAjAGQbQwVvQBmvkqa42ZnATk7NPFWDE1P97374g',NULL,1798376400000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(59,'old2','ops','ops_fee',1620000,'12000000','0','demo-claim:yPviRkd6prMZcwAgTZfiiWmE4mMbjBz46ShSBprfree','gross 1800000',1798376400000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(60,'old2','treasury','treasury_fee',1800000,'12000000','0','demo-claim:yPviRkd6prMZcwAgTZfiiWmE4mMbjBz46ShSBprfree',NULL,1798376400000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(61,'old1','ops','ops_fee',1620000,'12000000','0','demo-claim:FuKsGnaB8jVQND49BNYsi65vsY4gF4FXZ65UD3Dx95ur','gross 1800000',1798377000000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(62,'old1','treasury','treasury_fee',1800000,'12000000','0','demo-claim:FuKsGnaB8jVQND49BNYsi65vsY4gF4FXZ65UD3Dx95ur',NULL,1798377000000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(63,'old2','ops','ops_fee',1620000,'12000000','0','demo-claim:AnNyAy8UMHR89E7QwT5AWrW3bCwAnAmurj3NKe8bdTNy','gross 1800000',1798377000000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(64,'old2','treasury','treasury_fee',1800000,'12000000','0','demo-claim:AnNyAy8UMHR89E7QwT5AWrW3bCwAnAmurj3NKe8bdTNy',NULL,1798377000000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(65,'old1','ops','ops_fee',1620000,'12000000','0','demo-claim:6DnvYu8ypWxS8c6qGVCnAei4efDEuMCDMHyVtv2u3Aaa','gross 1800000',1798377600000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(66,'old1','treasury','treasury_fee',1800000,'12000000','0','demo-claim:6DnvYu8ypWxS8c6qGVCnAei4efDEuMCDMHyVtv2u3Aaa',NULL,1798377600000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(67,'old2','ops','ops_fee',1620000,'12000000','0','demo-claim:2Y4J181omGU5HaJXNQh8KbxfyZ8HTxFrsfSrNfJ3rZW6','gross 1800000',1798377600000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(68,'old2','treasury','treasury_fee',1800000,'12000000','0','demo-claim:2Y4J181omGU5HaJXNQh8KbxfyZ8HTxFrsfSrNfJ3rZW6',NULL,1798377600000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(69,'old1','ops','ops_fee',1620000,'12000000','0','demo-claim:DWkTUufbfYHyvFDqcBnvRgj6tPeB9VpBQ9mFdTHmAkKV','gross 1800000',1798378200000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(70,'old1','treasury','treasury_fee',1800000,'12000000','0','demo-claim:DWkTUufbfYHyvFDqcBnvRgj6tPeB9VpBQ9mFdTHmAkKV',NULL,1798378200000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(71,'old2','ops','ops_fee',1620000,'12000000','0','demo-claim:FGpFQAP2RTAqbSbxe87KQStBj2HhDjHPr4kGrZMk47sP','gross 1800000',1798378200000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(72,'old2','treasury','treasury_fee',1800000,'12000000','0','demo-claim:FGpFQAP2RTAqbSbxe87KQStBj2HhDjHPr4kGrZMk47sP',NULL,1798378200000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(73,'old1','treasury','buyback',0,'-21372269','333853110531','prizes.CEM4-0CLrYVeXqsDtK3sa','demo-buyback:prizes.CEM4-0CLrYVeXqsDtK3sa',1798464600000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(74,'old2','treasury','buyback',0,'-64536880','188435196308','prizes.3E9YcDKbY4_b2P4TrLBzv','demo-buyback:prizes.3E9YcDKbY4_b2P4TrLBzv',1798464600000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(75,'old1','treasury','reward',-3107575,'0','-333853110531','old1-c-day-2026-12-27-1','demo-reward:old1-c-day-2026-12-27-1',1798464600000);
INSERT INTO "ledger"(id,game_id,account,kind,usd,quote,coin,ref,note,created_at) VALUES(76,'old2','treasury','reward',-9379010,'0','-188435196308','old2-c-day-2026-12-27-1','demo-reward:old2-c-day-2026-12-27-1',1798464600000);
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(2,'old1','build','12000000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(2,'old1','burn','12000000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(2,'old1','prizes','36000000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(4,'old2','build','101548748','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(4,'old2','burn','101548748','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(4,'old2','prizes','304646247','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(6,'old1','build','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(6,'old1','burn','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(6,'old1','prizes','7200000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(8,'old1','build','-14400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(9,'old1','burn','-14400000','528516782466');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(10,'old1','burn','0','-528516782466');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(12,'old2','build','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(12,'old2','burn','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(12,'old2','prizes','7200000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(14,'old2','build','-103948748','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(15,'old2','burn','-103948748','479988209318');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(16,'old2','burn','0','-479988209318');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(18,'old1','build','2434560','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(18,'old1','burn','2434560','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(18,'old1','prizes','7303680','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(20,'old2','build','2649477','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(20,'old2','burn','2649477','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(20,'old2','prizes','7948431','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(22,'old1','build','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(22,'old1','burn','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(22,'old1','prizes','7200000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(24,'old2','build','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(24,'old2','burn','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(24,'old2','prizes','7200000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(26,'old1','build','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(26,'old1','burn','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(26,'old1','prizes','7200000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(28,'old2','build','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(28,'old2','burn','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(28,'old2','prizes','7200000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(30,'old1','build','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(30,'old1','burn','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(30,'old1','prizes','7200000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(32,'old2','build','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(32,'old2','burn','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(32,'old2','prizes','7200000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(34,'old1','build','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(34,'old1','burn','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(34,'old1','prizes','7200000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(36,'old2','build','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(36,'old2','burn','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(36,'old2','prizes','7200000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(37,'old1','prizes','-15860736','377456308524');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(38,'old2','prizes','-69718935','257880028314');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(39,'old2','prizes','0','-257880028314');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(40,'old1','prizes','0','-377456308524');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(42,'old1','build','2438065','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(42,'old1','burn','2438065','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(42,'old1','prizes','7314199','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(44,'old1','build','-14472625','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(45,'old1','burn','-14472625','318790276895');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(46,'old1','burn','0','-318790276895');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(48,'old2','build','2567325','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(48,'old2','burn','2567325','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(48,'old2','prizes','7701978','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(50,'old2','build','-14816802','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(51,'old2','burn','-14816802','52521165507');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(52,'old2','burn','0','-52521165507');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(54,'old1','build','2434734','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(54,'old1','burn','2434734','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(54,'old1','prizes','7304204','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(56,'old2','build','2435560','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(56,'old2','burn','2435560','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(56,'old2','prizes','7306682','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(58,'old1','build','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(58,'old1','burn','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(58,'old1','prizes','7200000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(60,'old2','build','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(60,'old2','burn','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(60,'old2','prizes','7200000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(62,'old1','build','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(62,'old1','burn','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(62,'old1','prizes','7200000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(64,'old2','build','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(64,'old2','burn','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(64,'old2','prizes','7200000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(66,'old1','build','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(66,'old1','burn','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(66,'old1','prizes','7200000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(68,'old2','build','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(68,'old2','burn','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(68,'old2','prizes','7200000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(70,'old1','build','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(70,'old1','burn','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(70,'old1','prizes','7200000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(72,'old2','build','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(72,'old2','burn','2400000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(72,'old2','prizes','7200000','0');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(73,'old1','prizes','-21372269','333853110531');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(74,'old2','prizes','-64536880','188435196308');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(75,'old1','prizes','0','-333853110531');
INSERT INTO "pots"(ledger_id,game_id,pot,quote,coin) VALUES(76,'old2','prizes','0','-188435196308');
INSERT INTO "moves"(id,game_id,kind,pot,round_id,quote,coin,created_at) VALUES('prizes.old1','old1','buy','prizes',NULL,'1000000','0',1798464600000);
INSERT INTO "moves"(id,game_id,kind,pot,round_id,quote,coin,created_at) VALUES('prizes.old2','old2','buy','prizes',NULL,'1000000','0',1798464600000);
INSERT INTO "rounds"(id,game_id,kind,contest_id,rules,status,starts_at,ends_at,quote,coin,plan,passed,capped,beside,settled_at,took_quote,took_coin,created_at) VALUES('old1-c-day-2026-12-26','old1','contest','day','{"id":"day","name":"Best of the day","measure":"best","boosts":false,"winners":2,"split":"ladder","minHold":0,"minScore":0,"every":"day","share":20,"sitOut":0}','done',1798284600000,1798329600000,'0','0','{"since":1798374600000,"to":[{"wallet":"56nc6RF59TtJFtPsSUkM7atUqwzfdCirMsggthaVQtdF","rank":1,"weight":"1000000000"}]}',0,1,0,1798374600000,'15860736','0',1798284600000);
INSERT INTO "rounds"(id,game_id,kind,contest_id,rules,status,starts_at,ends_at,quote,coin,plan,passed,capped,beside,settled_at,took_quote,took_coin,created_at) VALUES('old2-c-day-2026-12-26','old2','contest','day','{"id":"day","name":"Best of the day","measure":"best","boosts":false,"winners":2,"split":"ladder","minHold":0,"minScore":0,"every":"day","share":20,"sitOut":0}','done',1798284600000,1798329600000,'0','0','{"since":1798374600000,"to":[{"wallet":"CJBCD85KMWYPuj2VjW9TRQA9dRhceMWwHuDKdSEVrNhb","rank":1,"weight":"1000000000"}]}',0,1,0,1798374600000,'69718935','0',1798284600000);
INSERT INTO "rounds"(id,game_id,kind,contest_id,rules,status,starts_at,ends_at,quote,coin,plan,passed,capped,beside,settled_at,took_quote,took_coin,created_at) VALUES('old1-c-day-2026-12-27','old1','contest','day','{"id":"day","name":"Best of the day","measure":"best","boosts":false,"winners":2,"split":"ladder","minHold":0,"minScore":0,"every":"day","share":20,"sitOut":0}','done',1798329600000,1798416000000,'0','0','{"since":1798464600000,"to":[{"wallet":"HG8Xm41MjVpxGEPCvD7MqagYBUJCec3mMVFEyfozLhCf","rank":1,"weight":"1000000000"}]}',0,1,0,1798464600000,'21372269','0',1798374600000);
INSERT INTO "rounds"(id,game_id,kind,contest_id,rules,status,starts_at,ends_at,quote,coin,plan,passed,capped,beside,settled_at,took_quote,took_coin,created_at) VALUES('old2-c-day-2026-12-27','old2','contest','day','{"id":"day","name":"Best of the day","measure":"best","boosts":false,"winners":2,"split":"ladder","minHold":0,"minScore":0,"every":"day","share":20,"sitOut":0}','done',1798329600000,1798416000000,'0','0','{"since":1798464600000,"to":[{"wallet":"FvjVVurFmpqZmCSP7nyZHbcn2Q1iTdp25o4wzLhQLg9N","rank":1,"weight":"1000000000"}]}',0,1,0,1798464600000,'64536880','0',1798374600000);
INSERT INTO "rounds"(id,game_id,kind,contest_id,rules,status,starts_at,ends_at,quote,coin,plan,passed,capped,beside,settled_at,took_quote,took_coin,created_at) VALUES('old1-c-day-2026-12-28','old1','contest','day','{"id":"day","name":"Best of the day","measure":"best","boosts":false,"winners":2,"split":"ladder","minHold":0,"minScore":0,"every":"day","share":20,"sitOut":0}','running',1798416000000,1798502400000,'0','0',NULL,0,1,0,NULL,'0','0',1798464600000);
INSERT INTO "rounds"(id,game_id,kind,contest_id,rules,status,starts_at,ends_at,quote,coin,plan,passed,capped,beside,settled_at,took_quote,took_coin,created_at) VALUES('old2-c-day-2026-12-28','old2','contest','day','{"id":"day","name":"Best of the day","measure":"best","boosts":false,"winners":2,"split":"ladder","minHold":0,"minScore":0,"every":"day","share":20,"sitOut":0}','running',1798416000000,1798502400000,'0','0',NULL,0,1,0,NULL,'0','0',1798464600000);
INSERT INTO "jobs"(id,game_id,kind,milestone,instructions,status,budget_usd,spent_usd,attempt,lease_until,error,created_at,started_at,finished_at,card,care,maker) VALUES('job1','old2','milestone','playable',NULL,'passed',5,0,0,NULL,NULL,1798284600000,NULL,1798284660000,NULL,NULL,NULL);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(1,'old1',NULL,'good','fees','Trading fees came in: $9.00 for building and $9.00 for the game treasury.',1798284600000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(2,'old2',NULL,'good','bonded','OLD bonded. Its liquidity is now locked for good in a Meteora pool, and trades there keep funding the game.',1798284600000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(3,'old2',NULL,'good','fees','Trading fees came in: $76 for building and $76 for the game treasury.',1798284600000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(4,'old1',NULL,'good','fees','Trading fees came in: $1.80 for building and $1.80 for the game treasury.',1798285200000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(5,'old1',NULL,'good','build_pot','$2.16 from the treasury now pays for building.',1798285200000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(6,'old1',NULL,'good','burn','The treasury took 528,517 OLD out of the supply for good.',1798285200000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(7,'old2',NULL,'good','fees','Trading fees came in: $1.80 for building and $1.80 for the game treasury.',1798285200000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(8,'old2',NULL,'good','build_pot','$15.59 from the treasury now pays for building.',1798285200000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(9,'old2',NULL,'good','burn','The treasury took 479,988 OLD out of the supply for good.',1798285200000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(10,'old1',NULL,'good','fees','Trading fees came in: $1.83 for building and $1.83 for the game treasury.',1798285800000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(11,'old2',NULL,'good','fees','Trading fees came in: $1.99 for building and $1.99 for the game treasury.',1798285800000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(12,'old1',NULL,'good','fees','Trading fees came in: $1.80 for building and $1.80 for the game treasury.',1798286400000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(13,'old2',NULL,'good','fees','Trading fees came in: $1.80 for building and $1.80 for the game treasury.',1798286400000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(14,'old1',NULL,'good','fees','Trading fees came in: $1.80 for building and $1.80 for the game treasury.',1798287000000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(15,'old2',NULL,'good','fees','Trading fees came in: $1.80 for building and $1.80 for the game treasury.',1798287000000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(16,'old1',NULL,'good','fees','Trading fees came in: $1.80 for building and $1.80 for the game treasury.',1798287600000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(17,'old2',NULL,'good','fees','Trading fees came in: $1.80 for building and $1.80 for the game treasury.',1798287600000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(18,'old1',NULL,'good','fees','Trading fees came in: $1.80 for building and $1.80 for the game treasury.',1798288200000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(19,'old2',NULL,'good','fees','Trading fees came in: $1.80 for building and $1.80 for the game treasury.',1798288200000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(20,'old1',NULL,'good','round','Best of the day: the winner gets 377,456 OLD.',1798374600000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(21,'old2',NULL,'good','round','Best of the day: the winner gets 257,880 OLD.',1798374600000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(22,'old1',NULL,'good','fees','Trading fees came in: $1.83 for building and $1.83 for the game treasury.',1798375200000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(23,'old1',NULL,'good','build_pot','$2.17 from the treasury now pays for building.',1798375200000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(24,'old1',NULL,'good','burn','The treasury took 318,790 OLD out of the supply for good.',1798375200000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(25,'old2',NULL,'good','fees','Trading fees came in: $1.93 for building and $1.93 for the game treasury.',1798375200000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(26,'old2',NULL,'good','build_pot','$2.22 from the treasury now pays for building.',1798375200000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(27,'old2',NULL,'good','burn','The treasury took 52,521 OLD out of the supply for good.',1798375200000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(28,'old1',NULL,'good','fees','Trading fees came in: $1.83 for building and $1.83 for the game treasury.',1798375800000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(29,'old2',NULL,'good','fees','Trading fees came in: $1.83 for building and $1.83 for the game treasury.',1798375800000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(30,'old1',NULL,'good','fees','Trading fees came in: $1.80 for building and $1.80 for the game treasury.',1798376400000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(31,'old2',NULL,'good','fees','Trading fees came in: $1.80 for building and $1.80 for the game treasury.',1798376400000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(32,'old1',NULL,'good','fees','Trading fees came in: $1.80 for building and $1.80 for the game treasury.',1798377000000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(33,'old2',NULL,'good','fees','Trading fees came in: $1.80 for building and $1.80 for the game treasury.',1798377000000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(34,'old1',NULL,'good','fees','Trading fees came in: $1.80 for building and $1.80 for the game treasury.',1798377600000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(35,'old2',NULL,'good','fees','Trading fees came in: $1.80 for building and $1.80 for the game treasury.',1798377600000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(36,'old1',NULL,'good','fees','Trading fees came in: $1.80 for building and $1.80 for the game treasury.',1798378200000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(37,'old2',NULL,'good','fees','Trading fees came in: $1.80 for building and $1.80 for the game treasury.',1798378200000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(38,'old1',NULL,'good','round','Best of the day: the winner gets 333,853 OLD.',1798464600000);
INSERT INTO "events"(id,game_id,job_id,level,type,message,ts) VALUES(39,'old2',NULL,'good','round','Best of the day: the winner gets 188,435 OLD.',1798464600000);
INSERT INTO "versions"(game_id,n,job_id,status,notes,playtest,sessions,crashed_sessions,created_at,rooms,maker,cost,back_to) VALUES('old1',1,NULL,'live','',NULL,0,0,1798284600000,NULL,NULL,NULL,NULL);
INSERT INTO "versions"(game_id,n,job_id,status,notes,playtest,sessions,crashed_sessions,created_at,rooms,maker,cost,back_to) VALUES('old2',1,NULL,'live','',NULL,0,0,1798284600000,NULL,NULL,NULL,NULL);
INSERT INTO "sessions"(id,game_id,version_n,wallet,visitor,tier,boost,round_id,minutes,fair,told,started_at,last_seen,runs,crashed,room) VALUES('srun1','old1',1,'FK66Nd9Dbwj5JuqSE5ikDHAXsU1EubCEvUCXAPyBTmWp',NULL,'everyone',1,NULL,0,NULL,NULL,1798284600000,1798284600000,1,0,0);
INSERT INTO "sessions"(id,game_id,version_n,wallet,visitor,tier,boost,round_id,minutes,fair,told,started_at,last_seen,runs,crashed,room) VALUES('srun2','old1',1,'56nc6RF59TtJFtPsSUkM7atUqwzfdCirMsggthaVQtdF',NULL,'everyone',1,NULL,0,NULL,NULL,1798284600000,1798284600000,1,0,0);
INSERT INTO "sessions"(id,game_id,version_n,wallet,visitor,tier,boost,round_id,minutes,fair,told,started_at,last_seen,runs,crashed,room) VALUES('srun3','old2',1,'4WWyrVtKN3YqEdiV8cr2fwqVqni1B4ttXwVjWKT8Yvdt',NULL,'everyone',1,NULL,0,NULL,NULL,1798284600000,1798284600000,1,0,0);
INSERT INTO "sessions"(id,game_id,version_n,wallet,visitor,tier,boost,round_id,minutes,fair,told,started_at,last_seen,runs,crashed,room) VALUES('srun4','old2',1,'CJBCD85KMWYPuj2VjW9TRQA9dRhceMWwHuDKdSEVrNhb',NULL,'everyone',1,NULL,0,NULL,NULL,1798284600000,1798284600000,1,0,0);
INSERT INTO "sessions"(id,game_id,version_n,wallet,visitor,tier,boost,round_id,minutes,fair,told,started_at,last_seen,runs,crashed,room) VALUES('srun5','old1',1,'FK66Nd9Dbwj5JuqSE5ikDHAXsU1EubCEvUCXAPyBTmWp',NULL,'everyone',1,NULL,0,NULL,NULL,1798374600000,1798374600000,1,0,0);
INSERT INTO "sessions"(id,game_id,version_n,wallet,visitor,tier,boost,round_id,minutes,fair,told,started_at,last_seen,runs,crashed,room) VALUES('srun6','old1',1,'HG8Xm41MjVpxGEPCvD7MqagYBUJCec3mMVFEyfozLhCf',NULL,'everyone',1,NULL,0,NULL,NULL,1798374600000,1798374600000,1,0,0);
INSERT INTO "sessions"(id,game_id,version_n,wallet,visitor,tier,boost,round_id,minutes,fair,told,started_at,last_seen,runs,crashed,room) VALUES('srun7','old2',1,'4WWyrVtKN3YqEdiV8cr2fwqVqni1B4ttXwVjWKT8Yvdt',NULL,'everyone',1,NULL,0,NULL,NULL,1798374600000,1798374600000,1,0,0);
INSERT INTO "sessions"(id,game_id,version_n,wallet,visitor,tier,boost,round_id,minutes,fair,told,started_at,last_seen,runs,crashed,room) VALUES('srun8','old2',1,'FvjVVurFmpqZmCSP7nyZHbcn2Q1iTdp25o4wzLhQLg9N',NULL,'everyone',1,NULL,0,NULL,NULL,1798374600000,1798374600000,1,0,0);
INSERT INTO "runs"(id,session_id,game_id,wallet,started_at,ended_at,score,plain,boost,minutes,fair_boost,fair,round_id,rules,accepted,reason) VALUES('run1','srun1','old1','FK66Nd9Dbwj5JuqSE5ikDHAXsU1EubCEvUCXAPyBTmWp',1798284540000,1798284600000,100,100,1,NULL,NULL,NULL,NULL,'[]',1,NULL);
INSERT INTO "runs"(id,session_id,game_id,wallet,started_at,ended_at,score,plain,boost,minutes,fair_boost,fair,round_id,rules,accepted,reason) VALUES('run2','srun2','old1','56nc6RF59TtJFtPsSUkM7atUqwzfdCirMsggthaVQtdF',1798284540000,1798284600000,200,200,1,NULL,NULL,NULL,NULL,'[]',1,NULL);
INSERT INTO "runs"(id,session_id,game_id,wallet,started_at,ended_at,score,plain,boost,minutes,fair_boost,fair,round_id,rules,accepted,reason) VALUES('run3','srun3','old2','4WWyrVtKN3YqEdiV8cr2fwqVqni1B4ttXwVjWKT8Yvdt',1798284540000,1798284600000,300,300,1,NULL,NULL,NULL,NULL,'[]',1,NULL);
INSERT INTO "runs"(id,session_id,game_id,wallet,started_at,ended_at,score,plain,boost,minutes,fair_boost,fair,round_id,rules,accepted,reason) VALUES('run4','srun4','old2','CJBCD85KMWYPuj2VjW9TRQA9dRhceMWwHuDKdSEVrNhb',1798284540000,1798284600000,400,400,1,NULL,NULL,NULL,NULL,'[]',1,NULL);
INSERT INTO "runs"(id,session_id,game_id,wallet,started_at,ended_at,score,plain,boost,minutes,fair_boost,fair,round_id,rules,accepted,reason) VALUES('run5','srun5','old1','FK66Nd9Dbwj5JuqSE5ikDHAXsU1EubCEvUCXAPyBTmWp',1798374540000,1798374600000,500,500,1,NULL,NULL,NULL,NULL,'[]',1,NULL);
INSERT INTO "runs"(id,session_id,game_id,wallet,started_at,ended_at,score,plain,boost,minutes,fair_boost,fair,round_id,rules,accepted,reason) VALUES('run6','srun6','old1','HG8Xm41MjVpxGEPCvD7MqagYBUJCec3mMVFEyfozLhCf',1798374540000,1798374600000,600,600,1,NULL,NULL,NULL,NULL,'[]',1,NULL);
INSERT INTO "runs"(id,session_id,game_id,wallet,started_at,ended_at,score,plain,boost,minutes,fair_boost,fair,round_id,rules,accepted,reason) VALUES('run7','srun7','old2','4WWyrVtKN3YqEdiV8cr2fwqVqni1B4ttXwVjWKT8Yvdt',1798374540000,1798374600000,700,700,1,NULL,NULL,NULL,NULL,'[]',1,NULL);
INSERT INTO "runs"(id,session_id,game_id,wallet,started_at,ended_at,score,plain,boost,minutes,fair_boost,fair,round_id,rules,accepted,reason) VALUES('run8','srun8','old2','FvjVVurFmpqZmCSP7nyZHbcn2Q1iTdp25o4wzLhQLg9N',1798374540000,1798374600000,800,800,1,NULL,NULL,NULL,NULL,'[]',1,NULL);
INSERT INTO "rewards"(id,game_id,round,pot,wallet,rank,coin,status,waits,signature,created_at,paid_at) VALUES('old1-c-day-2026-12-26-1','old1','old1-c-day-2026-12-26','prizes','56nc6RF59TtJFtPsSUkM7atUqwzfdCirMsggthaVQtdF',1,'377456308524','pending',0,NULL,1798374600000,NULL);
INSERT INTO "rewards"(id,game_id,round,pot,wallet,rank,coin,status,waits,signature,created_at,paid_at) VALUES('old2-c-day-2026-12-26-1','old2','old2-c-day-2026-12-26','prizes','CJBCD85KMWYPuj2VjW9TRQA9dRhceMWwHuDKdSEVrNhb',1,'257880028314','pending',0,NULL,1798374600000,NULL);
INSERT INTO "rewards"(id,game_id,round,pot,wallet,rank,coin,status,waits,signature,created_at,paid_at) VALUES('old1-c-day-2026-12-27-1','old1','old1-c-day-2026-12-27','prizes','HG8Xm41MjVpxGEPCvD7MqagYBUJCec3mMVFEyfozLhCf',1,'333853110531','paid',0,'demo-reward:old1-c-day-2026-12-27-1',1798464600000,1798464600000);
INSERT INTO "rewards"(id,game_id,round,pot,wallet,rank,coin,status,waits,signature,created_at,paid_at) VALUES('old2-c-day-2026-12-27-1','old2','old2-c-day-2026-12-27','prizes','FvjVVurFmpqZmCSP7nyZHbcn2Q1iTdp25o4wzLhQLg9N',1,'188435196308','paid',0,'demo-reward:old2-c-day-2026-12-27-1',1798464600000,1798464600000);
INSERT INTO "prices"(game_id,ts,price_usd,market_cap_usd) VALUES('old1',1798374600000,0.000006110153349768167,6110.153349768167);
INSERT INTO "prices"(game_id,ts,price_usd,market_cap_usd) VALUES('old1',1798375200000,0.000006601922052337265,6601.922052337265);
INSERT INTO "prices"(game_id,ts,price_usd,market_cap_usd) VALUES('old1',1798375800000,0.000007112011068959716,7112.011068959716);
INSERT INTO "prices"(game_id,ts,price_usd,market_cap_usd) VALUES('old1',1798376400000,0.000007633398165500519,7633.398165500519);
INSERT INTO "prices"(game_id,ts,price_usd,market_cap_usd) VALUES('old1',1798377000000,0.000008173226901987448,8173.226901987448);
INSERT INTO "prices"(game_id,ts,price_usd,market_cap_usd) VALUES('old1',1798377600000,0.000008731497278420508,8731.49727842051);
INSERT INTO "prices"(game_id,ts,price_usd,market_cap_usd) VALUES('old1',1798378200000,0.000009308209294799692,9308.209294799692);
INSERT INTO "prices"(game_id,ts,price_usd,market_cap_usd) VALUES('old1',1798464600000,0.000009308209294799692,9308.209294799692);
INSERT INTO "prices"(game_id,ts,price_usd,market_cap_usd) VALUES('old2',1798374600000,0.00003927996464087655,39279.96464087655);
INSERT INTO "prices"(game_id,ts,price_usd,market_cap_usd) VALUES('old2',1798375200000,0.0000410348709462496,41034.870946249604);
INSERT INTO "prices"(game_id,ts,price_usd,market_cap_usd) VALUES('old2',1798375800000,0.00004273515662642127,42735.15662642127);
INSERT INTO "prices"(game_id,ts,price_usd,market_cap_usd) VALUES('old2',1798376400000,0.00004444437949229482,44444.379492294815);
INSERT INTO "prices"(game_id,ts,price_usd,market_cap_usd) VALUES('old2',1798377000000,0.000046187116227709006,46187.116227709004);
INSERT INTO "prices"(game_id,ts,price_usd,market_cap_usd) VALUES('old2',1798377600000,0.00004796336683266361,47963.36683266361);
INSERT INTO "prices"(game_id,ts,price_usd,market_cap_usd) VALUES('old2',1798378200000,0.00004977313130715883,49773.13130715883);
INSERT INTO "prices"(game_id,ts,price_usd,market_cap_usd) VALUES('old2',1798464600000,0.00004977313130715883,49773.13130715883);
INSERT INTO "site_hours"(hour,quote) VALUES(1798282800000,'51430327366');
INSERT INTO "site_hours"(hour,quote) VALUES(1798286400000,'8000000000');
INSERT INTO "site_hours"(hour,quote) VALUES(1798372800000,'4114869200');
INSERT INTO "site_hours"(hour,quote) VALUES(1798376400000,'8000000000');
INSERT INTO "site_hours"(hour,quote) VALUES(1798462800000,'0');
INSERT INTO "traded"(hour,game_id,quote) VALUES(1798282800000,'old1','7014400000');
INSERT INTO "traded"(hour,game_id,quote) VALUES(1798282800000,'old2','44415927366');
INSERT INTO "traded"(hour,game_id,quote) VALUES(1798286400000,'old1','4000000000');
INSERT INTO "traded"(hour,game_id,quote) VALUES(1798286400000,'old2','4000000000');
INSERT INTO "traded"(hour,game_id,quote) VALUES(1798372800000,'old1','2030333400');
INSERT INTO "traded"(hour,game_id,quote) VALUES(1798372800000,'old2','2084535800');
INSERT INTO "traded"(hour,game_id,quote) VALUES(1798376400000,'old1','4000000000');
INSERT INTO "traded"(hour,game_id,quote) VALUES(1798376400000,'old2','4000000000');
INSERT INTO "traded_until"(game_id,quote,fees) VALUES('old1','17044733400','511342002');
INSERT INTO "traded_until"(game_id,quote,fees) VALUES('old2','54500463166','1635013895');
INSERT INTO "candles"(game_id,ts,look,span,o,h,l,c,sol_usd,v,rough) VALUES('old1',1798284600000,0,1,13.333333446232805,23.92347013351609,13.333333446232805,23.92347013351609,150,5,0);
INSERT INTO "candles"(game_id,ts,look,span,o,h,l,c,sol_usd,v,rough) VALUES('old1',1798285200000,0,1,23.92347013351609,26.447039001438107,23.92347013351609,26.447039001438107,150,1.0144,0);
INSERT INTO "candles"(game_id,ts,look,span,o,h,l,c,sol_usd,v,rough) VALUES('old1',1798285800000,0,1,26.447039001438107,29.058613801559666,26.447039001438107,29.058613801559666,150,1,0);
INSERT INTO "candles"(game_id,ts,look,span,o,h,l,c,sol_usd,v,rough) VALUES('old1',1798286400000,0,1,29.058613801559666,31.79313286798875,29.058613801559666,31.79313286798875,150,1,0);
INSERT INTO "candles"(game_id,ts,look,span,o,h,l,c,sol_usd,v,rough) VALUES('old1',1798287000000,0,1,31.79313286798875,34.650596200725346,31.79313286798875,34.650596200725346,150,1,0);
INSERT INTO "candles"(game_id,ts,look,span,o,h,l,c,sol_usd,v,rough) VALUES('old1',1798287600000,0,1,34.650596200725346,37.631003799769466,34.650596200725346,37.631003799769466,150,1,0);
INSERT INTO "candles"(game_id,ts,look,span,o,h,l,c,sol_usd,v,rough) VALUES('old1',1798288200000,0,1,37.631003799769466,40.73435566512111,37.631003799769466,40.73435566512111,150,1,0);
INSERT INTO "candles"(game_id,ts,look,span,o,h,l,c,sol_usd,v,rough) VALUES('old1',1798374600000,0,1,40.73435566512111,40.78456756415527,40.73435566512111,40.78456756415527,150,0.015860736,0);
INSERT INTO "candles"(game_id,ts,look,span,o,h,l,c,sol_usd,v,rough) VALUES('old1',1798375200000,0,1,40.78456756415527,44.060437415766934,40.78456756415527,44.060437415766934,150,1.014472625,0);
INSERT INTO "candles"(game_id,ts,look,span,o,h,l,c,sol_usd,v,rough) VALUES('old1',1798375800000,0,1,44.060437415766934,47.413407126398106,44.060437415766934,47.413407126398106,150,1,0);
INSERT INTO "candles"(game_id,ts,look,span,o,h,l,c,sol_usd,v,rough) VALUES('old1',1798376400000,0,1,47.413407126398106,50.88932110333679,47.413407126398106,50.88932110333679,150,1,0);
INSERT INTO "candles"(game_id,ts,look,span,o,h,l,c,sol_usd,v,rough) VALUES('old1',1798377000000,0,1,50.88932110333679,54.48817934658299,50.88932110333679,54.48817934658299,150,1,0);
INSERT INTO "candles"(game_id,ts,look,span,o,h,l,c,sol_usd,v,rough) VALUES('old1',1798377600000,0,1,54.48817934658299,58.20998185613672,54.48817934658299,58.20998185613672,150,1,0);
INSERT INTO "candles"(game_id,ts,look,span,o,h,l,c,sol_usd,v,rough) VALUES('old1',1798378200000,0,1,58.20998185613672,62.05472863199794,58.20998185613672,62.05472863199794,150,1,0);
INSERT INTO "candles"(game_id,ts,look,span,o,h,l,c,sol_usd,v,rough) VALUES('old2',1798284600000,0,1,13.333333446232805,199.99999670787395,13.333333446232805,199.99999670787395,150,42.311978589,0);
INSERT INTO "candles"(game_id,ts,look,span,o,h,l,c,sol_usd,v,rough) VALUES('old2',1798285200000,0,1,199.99999670787395,210.57241765334632,199.99999670787395,210.57241765334632,150,1.103948748,0);
INSERT INTO "candles"(game_id,ts,look,span,o,h,l,c,sol_usd,v,rough) VALUES('old2',1798285800000,0,1,210.57241765334632,220.38436871663876,210.57241765334632,220.38436871663876,150,1,0);
INSERT INTO "candles"(game_id,ts,look,span,o,h,l,c,sol_usd,v,rough) VALUES('old2',1798286400000,0,1,220.38436871663876,230.41974557686768,220.38436871663876,230.41974557686768,150,1,0);
INSERT INTO "candles"(game_id,ts,look,span,o,h,l,c,sol_usd,v,rough) VALUES('old2',1798287000000,0,1,230.41974557686768,240.67854823403354,230.41974557686768,240.67854823403354,150,1,0);
INSERT INTO "candles"(game_id,ts,look,span,o,h,l,c,sol_usd,v,rough) VALUES('old2',1798287600000,0,1,240.67854823403354,251.16077668813702,240.67854823403354,251.16077668813702,150,1,0);
INSERT INTO "candles"(game_id,ts,look,span,o,h,l,c,sol_usd,v,rough) VALUES('old2',1798288200000,0,1,251.16077668813702,261.866430939177,251.16077668813702,261.866430939177,150,1,0);
INSERT INTO "candles"(game_id,ts,look,span,o,h,l,c,sol_usd,v,rough) VALUES('old2',1798374600000,0,1,261.866430939177,262.62114925195954,261.866430939177,262.62114925195954,150,0.069718935,0);
INSERT INTO "candles"(game_id,ts,look,span,o,h,l,c,sol_usd,v,rough) VALUES('old2',1798375200000,0,1,262.62114925195954,273.7296508672552,262.62114925195954,273.7296508672552,150,1.014816802,0);
INSERT INTO "candles"(game_id,ts,look,span,o,h,l,c,sol_usd,v,rough) VALUES('old2',1798375800000,0,1,273.7296508672552,284.90104417614174,273.7296508672552,284.90104417614174,150,1,0);
INSERT INTO "candles"(game_id,ts,look,span,o,h,l,c,sol_usd,v,rough) VALUES('old2',1798376400000,0,1,284.90104417614174,296.29586328196547,284.90104417614174,296.29586328196547,150,1,0);
INSERT INTO "candles"(game_id,ts,look,span,o,h,l,c,sol_usd,v,rough) VALUES('old2',1798377000000,0,1,296.29586328196547,307.9141081847267,296.29586328196547,307.9141081847267,150,1,0);
INSERT INTO "candles"(game_id,ts,look,span,o,h,l,c,sol_usd,v,rough) VALUES('old2',1798377600000,0,1,307.9141081847267,319.7557788844241,307.9141081847267,319.7557788844241,150,1,0);
INSERT INTO "candles"(game_id,ts,look,span,o,h,l,c,sol_usd,v,rough) VALUES('old2',1798378200000,0,1,319.7557788844241,331.82087538105884,319.7557788844241,331.82087538105884,150,1,0);
INSERT INTO "candle_state"(game_id,pool,signature,slot,seen,fees,listed,looked,at,close,cap,gap,looks_from,tries,short,start,bond,thinned,rev) VALUES('old1','9JXVGaFirDaqVsoH5EC2BWRciRgf6pukouHN8X94x1LL','31',31,'["31"]','511342002','511342002','511342002',1798378200000,62.05472863199794,62.05472863199794,0,NULL,0,'0',13.333333446232805,200.00000000000003,1798416000000,237295039411732);
INSERT INTO "candle_state"(game_id,pool,signature,slot,seen,fees,listed,looked,at,close,cap,gap,looks_from,tries,short,start,bond,thinned,rev) VALUES('old2','7bNSvHANNTquAw3tAHNQVf3sF1e2oNVed3chjupiKihJ','32',32,'["32"]','1635013895','1635013895','1635013895',1798378200000,331.82087538105884,331.82087538105884,0,NULL,0,'0',13.333333446232805,200.00000000000003,1798416000000,99818670305326);
INSERT INTO "intents"(id,kind,game_id,wallet,data,status,signature,created_at,expires_at) VALUES('0nDNJ61FdabJtaxCrBJd','launch','old1','FK66Nd9Dbwj5JuqSE5ikDHAXsU1EubCEvUCXAPyBTmWp','{"mint":"CkzGpx6TR7rXPaiTaCdFWaYe8X7uQkPMbMuSBZqBQMgG","treasury":"JAbBfRXqANmb4r8c6zDQ4GDYhisChRPbTP6a3bFT85CP","pool":"9JXVGaFirDaqVsoH5EC2BWRciRgf6pukouHN8X94x1LL","config":"8e4Cnb219jAeCjxf5HsLo1mDr2fJLqrk9CGKWQYuBw1X","name":"Old Line 1","symbol":"OLD","uri":"http://localhost:3101/api/metadata/CkzGpx6TR7rXPaiTaCdFWaYe8X7uQkPMbMuSBZqBQMgG","firstBuy":"0","minOut":"0","state":{"pool":"9JXVGaFirDaqVsoH5EC2BWRciRgf6pukouHN8X94x1LL","config":"8e4Cnb219jAeCjxf5HsLo1mDr2fJLqrk9CGKWQYuBw1X","feeBps":300,"curve":{"sqrtStartPrice":"67357985896478617","quoteTarget":"41042619231","baseFee":{"cliffFeeNumerator":"30000000","firstFactor":0,"secondFactor":"0","thirdFactor":"0","baseFeeMode":0},"points":[{"sqrtPrice":"260876356506655644","liquidity":"72169270403236014118760469794149"}]},"sqrtPrice":"67357985896478617","quoteReserve":"0","opsFees":"0","treasuryFees":"0","totalFees":"0","damm":null}}','done','demo:0nDNJ61FdabJtaxCrBJd',1798284600000,1798285200000);
INSERT INTO "intents"(id,kind,game_id,wallet,data,status,signature,created_at,expires_at) VALUES('Y3RE8CwSyJd4GgY0aPvz','swap','old1','FK66Nd9Dbwj5JuqSE5ikDHAXsU1EubCEvUCXAPyBTmWp','{"side":"buy","mint":"CkzGpx6TR7rXPaiTaCdFWaYe8X7uQkPMbMuSBZqBQMgG","pool":"9JXVGaFirDaqVsoH5EC2BWRciRgf6pukouHN8X94x1LL","amountIn":"5000000000","minOut":"135778274522188"}','done','demo:Y3RE8CwSyJd4GgY0aPvz',1798284600000,1798284900000);
INSERT INTO "intents"(id,kind,game_id,wallet,data,status,signature,created_at,expires_at) VALUES('QP7WEFYjULX6UKxDD8mw','launch','old2','4WWyrVtKN3YqEdiV8cr2fwqVqni1B4ttXwVjWKT8Yvdt','{"mint":"14QaiF3WyiYDgZQCfmTkXcLURPUPPJDLjUXnH2k8WToT","treasury":"FFsJcTepmFJdoAbRd4zkxN9ov2vo1EYCP7s5sKpiFY2L","pool":"7bNSvHANNTquAw3tAHNQVf3sF1e2oNVed3chjupiKihJ","config":"9VXEVbMTW9v8gwqDCcV95Xh73E2UEfVHKddLCrLytoBv","name":"Old Line 2","symbol":"OLD","uri":"http://localhost:3101/api/metadata/14QaiF3WyiYDgZQCfmTkXcLURPUPPJDLjUXnH2k8WToT","firstBuy":"0","minOut":"0","state":{"pool":"7bNSvHANNTquAw3tAHNQVf3sF1e2oNVed3chjupiKihJ","config":"9VXEVbMTW9v8gwqDCcV95Xh73E2UEfVHKddLCrLytoBv","feeBps":300,"curve":{"sqrtStartPrice":"67357985896478617","quoteTarget":"41042619231","baseFee":{"cliffFeeNumerator":"30000000","firstFactor":0,"secondFactor":"0","thirdFactor":"0","baseFeeMode":0},"points":[{"sqrtPrice":"260876356506655644","liquidity":"72169270403236014118760469794149"}]},"sqrtPrice":"67357985896478617","quoteReserve":"0","opsFees":"0","treasuryFees":"0","totalFees":"0","damm":null}}','done','demo:QP7WEFYjULX6UKxDD8mw',1798284600000,1798285200000);
INSERT INTO "intents"(id,kind,game_id,wallet,data,status,signature,created_at,expires_at) VALUES('hZADbR3vH3216FyNoK0w','swap','old2','4WWyrVtKN3YqEdiV8cr2fwqVqni1B4ttXwVjWKT8Yvdt','{"side":"buy","mint":"14QaiF3WyiYDgZQCfmTkXcLURPUPPJDLjUXnH2k8WToT","pool":"7bNSvHANNTquAw3tAHNQVf3sF1e2oNVed3chjupiKihJ","amountIn":"42311978589","minOut":"397393450233531"}','done','demo:hZADbR3vH3216FyNoK0w',1798284600000,1798284900000);
INSERT INTO "intents"(id,kind,game_id,wallet,data,status,signature,created_at,expires_at) VALUES('fNdFc6zqCz6niJhMrEwr','swap','old1','F3rvbZW5cws121QGPZBs9aVCuHgTqzT6vEEapksHvFDz','{"side":"buy","mint":"CkzGpx6TR7rXPaiTaCdFWaYe8X7uQkPMbMuSBZqBQMgG","pool":"9JXVGaFirDaqVsoH5EC2BWRciRgf6pukouHN8X94x1LL","amountIn":"1000000000","minOut":"19294909016057"}','done','demo:fNdFc6zqCz6niJhMrEwr',1798285200000,1798285500000);
INSERT INTO "intents"(id,kind,game_id,wallet,data,status,signature,created_at,expires_at) VALUES('KveqgwC5fCXrsXfLMvxe','swap','old2','GHGpC6dCx7zwvNbAxVgUqwLrrgj2NSxnGRqBuLQZpU7j','{"side":"buy","mint":"14QaiF3WyiYDgZQCfmTkXcLURPUPPJDLjUXnH2k8WToT","pool":"7bNSvHANNTquAw3tAHNQVf3sF1e2oNVed3chjupiKihJ","amountIn":"1000000000","minOut":"2369010908989"}','done','demo:KveqgwC5fCXrsXfLMvxe',1798285200000,1798285500000);
INSERT INTO "intents"(id,kind,game_id,wallet,data,status,signature,created_at,expires_at) VALUES('L3rNjf85kjvNu6S3YoTs','swap','old1','SBiHov2kAiZ2qNiAbhEwJ3rrCS24aAmaemrZBqZJSPy','{"side":"buy","mint":"CkzGpx6TR7rXPaiTaCdFWaYe8X7uQkPMbMuSBZqBQMgG","pool":"9JXVGaFirDaqVsoH5EC2BWRciRgf6pukouHN8X94x1LL","amountIn":"1000000000","minOut":"17495073212031"}','done','demo:L3rNjf85kjvNu6S3YoTs',1798285800000,1798286100000);
INSERT INTO "intents"(id,kind,game_id,wallet,data,status,signature,created_at,expires_at) VALUES('YFkK5jvmgb8rR12nsMN9','swap','old2','EwBNpumFZAE5F8KkP2YAFYgNFjtUcYZNdV7wuWjoJqjZ','{"side":"buy","mint":"14QaiF3WyiYDgZQCfmTkXcLURPUPPJDLjUXnH2k8WToT","pool":"7bNSvHANNTquAw3tAHNQVf3sF1e2oNVed3chjupiKihJ","amountIn":"1000000000","minOut":"2251389326990"}','done','demo:YFkK5jvmgb8rR12nsMN9',1798285800000,1798286100000);
INSERT INTO "intents"(id,kind,game_id,wallet,data,status,signature,created_at,expires_at) VALUES('4otzSbPxJ1hkw6GQPVZL','swap','old1','UsBcUZhXUJzrZyBQhHU5EpXJw9pAiMGSQqhGvpXrvTR','{"side":"buy","mint":"CkzGpx6TR7rXPaiTaCdFWaYe8X7uQkPMbMuSBZqBQMgG","pool":"9JXVGaFirDaqVsoH5EC2BWRciRgf6pukouHN8X94x1LL","amountIn":"1000000000","minOut":"15956499742722"}','done','demo:4otzSbPxJ1hkw6GQPVZL',1798286400000,1798286700000);
INSERT INTO "intents"(id,kind,game_id,wallet,data,status,signature,created_at,expires_at) VALUES('BsveLonL5ccVS0Qws76g','swap','old2','51tQrUemjHXou5nUCXptLQFUW7g55JMWuhNE1HkaTZPk','{"side":"buy","mint":"14QaiF3WyiYDgZQCfmTkXcLURPUPPJDLjUXnH2k8WToT","pool":"7bNSvHANNTquAw3tAHNQVf3sF1e2oNVed3chjupiKihJ","amountIn":"1000000000","minOut":"2152243962839"}','done','demo:BsveLonL5ccVS0Qws76g',1798286400000,1798286700000);
INSERT INTO "intents"(id,kind,game_id,wallet,data,status,signature,created_at,expires_at) VALUES('YehAHB7ir6tGNgkEipMM','swap','old1','7BfKWhix4JXuP2yAZYMNd8cr2CpYetyMesq84mJ3n3mK','{"side":"buy","mint":"CkzGpx6TR7rXPaiTaCdFWaYe8X7uQkPMbMuSBZqBQMgG","pool":"9JXVGaFirDaqVsoH5EC2BWRciRgf6pukouHN8X94x1LL","amountIn":"1000000000","minOut":"14612338368392"}','done','demo:YehAHB7ir6tGNgkEipMM',1798287000000,1798287300000);
INSERT INTO "intents"(id,kind,game_id,wallet,data,status,signature,created_at,expires_at) VALUES('aZyR76jMJFK5zJeAL6LU','swap','old2','1Gi3pyPyBKHoDkZdjaj2QPukLBLS4AyxwbTWsgh8zBG','{"side":"buy","mint":"14QaiF3WyiYDgZQCfmTkXcLURPUPPJDLjUXnH2k8WToT","pool":"7bNSvHANNTquAw3tAHNQVf3sF1e2oNVed3chjupiKihJ","amountIn":"1000000000","minOut":"2059506659660"}','done','demo:aZyR76jMJFK5zJeAL6LU',1798287000000,1798287300000);
INSERT INTO "intents"(id,kind,game_id,wallet,data,status,signature,created_at,expires_at) VALUES('WBUdJYbagbzvsanXLeGP','swap','old1','8row4QSLrYWc9vj2ARZKnGQkxwayPnYkkqEsqnBaBsa7','{"side":"buy","mint":"CkzGpx6TR7rXPaiTaCdFWaYe8X7uQkPMbMuSBZqBQMgG","pool":"9JXVGaFirDaqVsoH5EC2BWRciRgf6pukouHN8X94x1LL","amountIn":"1000000000","minOut":"13431158717715"}','done','demo:WBUdJYbagbzvsanXLeGP',1798287600000,1798287900000);
INSERT INTO "intents"(id,kind,game_id,wallet,data,status,signature,created_at,expires_at) VALUES('vtY1xKHej5EMuRdSSuvZ','swap','old2','2ryVhiBevY6qTUR32azDdN37xW7RFRxegE2vuBJj1j4i','{"side":"buy","mint":"14QaiF3WyiYDgZQCfmTkXcLURPUPPJDLjUXnH2k8WToT","pool":"7bNSvHANNTquAw3tAHNQVf3sF1e2oNVed3chjupiKihJ","amountIn":"1000000000","minOut":"1972636834462"}','done','demo:vtY1xKHej5EMuRdSSuvZ',1798287600000,1798287900000);
INSERT INTO "intents"(id,kind,game_id,wallet,data,status,signature,created_at,expires_at) VALUES('7XGUnq55Cf34fLHSCMXZ','swap','old1','2gqhMB4YHXjUMh99ptywDs9n6Qp1552ukySK9Q1e9KGy','{"side":"buy","mint":"CkzGpx6TR7rXPaiTaCdFWaYe8X7uQkPMbMuSBZqBQMgG","pool":"9JXVGaFirDaqVsoH5EC2BWRciRgf6pukouHN8X94x1LL","amountIn":"1000000000","minOut":"12387635314841"}','done','demo:7XGUnq55Cf34fLHSCMXZ',1798288200000,1798288500000);
INSERT INTO "intents"(id,kind,game_id,wallet,data,status,signature,created_at,expires_at) VALUES('TsNH7M8BbHBNvx5NdGMM','swap','old2','2s3z9LzUS9yqsMh6rr1Edd7BYfh93FRMJqRmPpnorYeV','{"side":"buy","mint":"14QaiF3WyiYDgZQCfmTkXcLURPUPPJDLjUXnH2k8WToT","pool":"7bNSvHANNTquAw3tAHNQVf3sF1e2oNVed3chjupiKihJ","amountIn":"1000000000","minOut":"1891149731229"}','done','demo:TsNH7M8BbHBNvx5NdGMM',1798288200000,1798288500000);
INSERT INTO "intents"(id,kind,game_id,wallet,data,status,signature,created_at,expires_at) VALUES('KfvZk6zrhSYVw1bYM8rU','swap','old1','4qreNhdTo7uwzH6greuAv78rMAwgW4bMLK1SwQvu1PnX','{"side":"buy","mint":"CkzGpx6TR7rXPaiTaCdFWaYe8X7uQkPMbMuSBZqBQMgG","pool":"9JXVGaFirDaqVsoH5EC2BWRciRgf6pukouHN8X94x1LL","amountIn":"1000000000","minOut":"11447331009378"}','done','demo:KfvZk6zrhSYVw1bYM8rU',1798375200000,1798375500000);
INSERT INTO "intents"(id,kind,game_id,wallet,data,status,signature,created_at,expires_at) VALUES('E0t05toPSGeNzXQbJwKc','swap','old2','DxLo1KSYYmEhDTGoY8Yvo8LyCZAEmXXn1gh4CRsbs3TF','{"side":"buy","mint":"14QaiF3WyiYDgZQCfmTkXcLURPUPPJDLjUXnH2k8WToT","pool":"7bNSvHANNTquAw3tAHNQVf3sF1e2oNVed3chjupiKihJ","amountIn":"1000000000","minOut":"1809447485736"}','done','demo:E0t05toPSGeNzXQbJwKc',1798375200000,1798375500000);
INSERT INTO "intents"(id,kind,game_id,wallet,data,status,signature,created_at,expires_at) VALUES('enkdsWCeUMbtX07m1XVJ','swap','old1','4ukkBHivroz95V5HnPcQtRuHJdhkmqbj3iBCNi5qjTaK','{"side":"buy","mint":"CkzGpx6TR7rXPaiTaCdFWaYe8X7uQkPMbMuSBZqBQMgG","pool":"9JXVGaFirDaqVsoH5EC2BWRciRgf6pukouHN8X94x1LL","amountIn":"1000000000","minOut":"10611255067966"}','done','demo:enkdsWCeUMbtX07m1XVJ',1798375800000,1798376100000);
INSERT INTO "intents"(id,kind,game_id,wallet,data,status,signature,created_at,expires_at) VALUES('BPq7z98YkAV0pyUKJAH5','swap','old2','3m6UKRxWzxdqb21rUtejKqN4ESzUMpshPAafxNBRDHUK','{"side":"buy","mint":"14QaiF3WyiYDgZQCfmTkXcLURPUPPJDLjUXnH2k8WToT","pool":"7bNSvHANNTquAw3tAHNQVf3sF1e2oNVed3chjupiKihJ","amountIn":"1000000000","minOut":"1736735958865"}','done','demo:BPq7z98YkAV0pyUKJAH5',1798375800000,1798376100000);
INSERT INTO "intents"(id,kind,game_id,wallet,data,status,signature,created_at,expires_at) VALUES('ZQHxcBbNFgxFJeoL9YQD','swap','old1','3KenP5kvX7nfeo9zA8cQS6zGkkGCVyFbq8xfBqF9b2x3','{"side":"buy","mint":"CkzGpx6TR7rXPaiTaCdFWaYe8X7uQkPMbMuSBZqBQMgG","pool":"9JXVGaFirDaqVsoH5EC2BWRciRgf6pukouHN8X94x1LL","amountIn":"1000000000","minOut":"9873652257116"}','done','demo:ZQHxcBbNFgxFJeoL9YQD',1798376400000,1798376700000);
INSERT INTO "intents"(id,kind,game_id,wallet,data,status,signature,created_at,expires_at) VALUES('w6KYuUHg8TMJwPyP0eU5','swap','old2','B2FxmVFsU7YHZv56DDD1r7jGim6G1QtTBZGYqBJTLsi1','{"side":"buy","mint":"14QaiF3WyiYDgZQCfmTkXcLURPUPPJDLjUXnH2k8WToT","pool":"7bNSvHANNTquAw3tAHNQVf3sF1e2oNVed3chjupiKihJ","amountIn":"1000000000","minOut":"1669290508657"}','done','demo:w6KYuUHg8TMJwPyP0eU5',1798376400000,1798376700000);
INSERT INTO "intents"(id,kind,game_id,wallet,data,status,signature,created_at,expires_at) VALUES('TJEckHsXV7kKv0KQcukN','swap','old1','7bYCmawsWt21gp9zBzVfgSLuDp7sUs3V8PgZpVZ2TAzN','{"side":"buy","mint":"CkzGpx6TR7rXPaiTaCdFWaYe8X7uQkPMbMuSBZqBQMgG","pool":"9JXVGaFirDaqVsoH5EC2BWRciRgf6pukouHN8X94x1LL","amountIn":"1000000000","minOut":"9210373914618"}','done','demo:TJEckHsXV7kKv0KQcukN',1798377000000,1798377300000);
INSERT INTO "intents"(id,kind,game_id,wallet,data,status,signature,created_at,expires_at) VALUES('NRHtqDHisbmedWFkkBcv','swap','old2','6o6u1mz5xX4FWfzduHBJnokY3LM2yUJyFnSBPTjHkzdQ','{"side":"buy","mint":"14QaiF3WyiYDgZQCfmTkXcLURPUPPJDLjUXnH2k8WToT","pool":"7bNSvHANNTquAw3tAHNQVf3sF1e2oNVed3chjupiKihJ","amountIn":"1000000000","minOut":"1605699050182"}','done','demo:NRHtqDHisbmedWFkkBcv',1798377000000,1798377300000);
INSERT INTO "intents"(id,kind,game_id,wallet,data,status,signature,created_at,expires_at) VALUES('nLjbMgBv0mGZpqVyAHRo','swap','old1','9LCdNPc26un8vKPSwpRFB4GDE5Bkhq3h7WWiVEfZX5Fv','{"side":"buy","mint":"CkzGpx6TR7rXPaiTaCdFWaYe8X7uQkPMbMuSBZqBQMgG","pool":"9JXVGaFirDaqVsoH5EC2BWRciRgf6pukouHN8X94x1LL","amountIn":"1000000000","minOut":"8611758815113"}','done','demo:nLjbMgBv0mGZpqVyAHRo',1798377600000,1798377900000);
INSERT INTO "intents"(id,kind,game_id,wallet,data,status,signature,created_at,expires_at) VALUES('ePrvUcxnST16pdDHVhy8','swap','old2','48t1rsv2N732znCGWWxqtyG4cZkdmJePui1d9veoCvxg','{"side":"buy","mint":"14QaiF3WyiYDgZQCfmTkXcLURPUPPJDLjUXnH2k8WToT","pool":"7bNSvHANNTquAw3tAHNQVf3sF1e2oNVed3chjupiKihJ","amountIn":"1000000000","minOut":"1545673437019"}','done','demo:ePrvUcxnST16pdDHVhy8',1798377600000,1798377900000);
INSERT INTO "intents"(id,kind,game_id,wallet,data,status,signature,created_at,expires_at) VALUES('QBqJ4WGrVkPgCfFdYjTJ','swap','old1','8PhSCZGFC399ideVZxyfXDBcL3mx3pVPirNKB7S7b9VB','{"side":"buy","mint":"CkzGpx6TR7rXPaiTaCdFWaYe8X7uQkPMbMuSBZqBQMgG","pool":"9JXVGaFirDaqVsoH5EC2BWRciRgf6pukouHN8X94x1LL","amountIn":"1000000000","minOut":"8069666119438"}','done','demo:QBqJ4WGrVkPgCfFdYjTJ',1798378200000,1798378500000);
INSERT INTO "intents"(id,kind,game_id,wallet,data,status,signature,created_at,expires_at) VALUES('CKPMsbPdw1eid5Rc4b9Q','swap','old2','ACh1tS5gtMKAciCQHPFKrDmVWKTHYaqPRkGNNVg6D6BM','{"side":"buy","mint":"14QaiF3WyiYDgZQCfmTkXcLURPUPPJDLjUXnH2k8WToT","pool":"7bNSvHANNTquAw3tAHNQVf3sF1e2oNVed3chjupiKihJ","amountIn":"1000000000","minOut":"1488951957974"}','done','demo:CKPMsbPdw1eid5Rc4b9Q',1798378200000,1798378500000);
INSERT INTO "kv"(key,value,updated_at) VALUES('private.since','0',1798284600000);
INSERT INTO "kv"(key,value,updated_at) VALUES('fee-bps:8e4Cnb219jAeCjxf5HsLo1mDr2fJLqrk9CGKWQYuBw1X','300',1798284600000);
INSERT INTO "kv"(key,value,updated_at) VALUES('claim:old1','{"signature":"demo-claim:DWkTUufbfYHyvFDqcBnvRgj6tPeB9VpBQ9mFdTHmAkKV","ops":"12000000","treasury":"12000000"}',1798378200000);
INSERT INTO "kv"(key,value,updated_at) VALUES('fee-bps:9VXEVbMTW9v8gwqDCcV95Xh73E2UEfVHKddLCrLytoBv','300',1798284600000);
INSERT INTO "kv"(key,value,updated_at) VALUES('claim:old2','{"signature":"demo-claim:FGpFQAP2RTAqbSbxe87KQStBj2HhDjHPr4kGrZMk47sP","ops":"12000000","treasury":"12000000"}',1798378200000);
INSERT INTO "kv"(key,value,updated_at) VALUES('chain.seen:JAbBfRXqANmb4r8c6zDQ4GDYhisChRPbTP6a3bFT85CP','{"wallet":"demo-buyback:prizes.CEM4-0CLrYVeXqsDtK3sa","coins":"demo-buyback:prizes.CEM4-0CLrYVeXqsDtK3sa","at":0}',1798464600000);
INSERT INTO "kv"(key,value,updated_at) VALUES('build:build.j_jn1ybtwNux-ClO_sl5T','{"signature":"demo-build:build.j_jn1ybtwNux-ClO_sl5T","quote":"14400000"}',1798285200000);
INSERT INTO "kv"(key,value,updated_at) VALUES('buyback:burn.rQgZyjzDTomf7n1m07DID','{"signature":"demo-buyback:burn.rQgZyjzDTomf7n1m07DID","quoteIn":"14400000","mint":"CkzGpx6TR7rXPaiTaCdFWaYe8X7uQkPMbMuSBZqBQMgG","coinOut":"528516782466"}',1798285200000);
INSERT INTO "kv"(key,value,updated_at) VALUES('buybacks:old1','{}',1798375200000);
INSERT INTO "kv"(key,value,updated_at) VALUES('burn:burn.uC8zNsEQQS9kgPhODxFJ2','{"signature":"demo-burn:burn.uC8zNsEQQS9kgPhODxFJ2","coin":"528516782466","mint":"CkzGpx6TR7rXPaiTaCdFWaYe8X7uQkPMbMuSBZqBQMgG"}',1798285200000);
INSERT INTO "kv"(key,value,updated_at) VALUES('chain.seen:FFsJcTepmFJdoAbRd4zkxN9ov2vo1EYCP7s5sKpiFY2L','{"wallet":"demo-buyback:prizes.3E9YcDKbY4_b2P4TrLBzv","coins":"demo-buyback:prizes.3E9YcDKbY4_b2P4TrLBzv","at":0}',1798464600000);
INSERT INTO "kv"(key,value,updated_at) VALUES('build:build.racUcu6GCQz16RWFFWc1g','{"signature":"demo-build:build.racUcu6GCQz16RWFFWc1g","quote":"103948748"}',1798285200000);
INSERT INTO "kv"(key,value,updated_at) VALUES('buyback:burn.uapyfw3g9-BKFOy90arMF','{"signature":"demo-buyback:burn.uapyfw3g9-BKFOy90arMF","quoteIn":"103948748","mint":"14QaiF3WyiYDgZQCfmTkXcLURPUPPJDLjUXnH2k8WToT","coinOut":"479988209318"}',1798285200000);
INSERT INTO "kv"(key,value,updated_at) VALUES('buybacks:old2','{}',1798375200000);
INSERT INTO "kv"(key,value,updated_at) VALUES('burn:burn.3llTEy2dKjeX15l1FINwU','{"signature":"demo-burn:burn.3llTEy2dKjeX15l1FINwU","coin":"479988209318","mint":"14QaiF3WyiYDgZQCfmTkXcLURPUPPJDLjUXnH2k8WToT"}',1798285200000);
INSERT INTO "kv"(key,value,updated_at) VALUES('fair.since','1798374600000',1798374600000);
INSERT INTO "kv"(key,value,updated_at) VALUES('buyback:prizes.IATJ6h-AekdN4LYMbuCg7','{"signature":"demo-buyback:prizes.IATJ6h-AekdN4LYMbuCg7","quoteIn":"15860736","mint":"CkzGpx6TR7rXPaiTaCdFWaYe8X7uQkPMbMuSBZqBQMgG","coinOut":"377456308524"}',1798374600000);
INSERT INTO "kv"(key,value,updated_at) VALUES('buyback:prizes.i87LN9CnRGJolNXLGrGU0','{"signature":"demo-buyback:prizes.i87LN9CnRGJolNXLGrGU0","quoteIn":"69718935","mint":"14QaiF3WyiYDgZQCfmTkXcLURPUPPJDLjUXnH2k8WToT","coinOut":"257880028314"}',1798374600000);
INSERT INTO "kv"(key,value,updated_at) VALUES('reward:old2-c-day-2026-12-26-1','{"signature":"demo-reward:old2-c-day-2026-12-26-1","to":"CJBCD85KMWYPuj2VjW9TRQA9dRhceMWwHuDKdSEVrNhb","coin":"257880028314","mint":"14QaiF3WyiYDgZQCfmTkXcLURPUPPJDLjUXnH2k8WToT"}',1798374600000);
INSERT INTO "kv"(key,value,updated_at) VALUES('reward:old1-c-day-2026-12-26-1','{"signature":"demo-reward:old1-c-day-2026-12-26-1","to":"56nc6RF59TtJFtPsSUkM7atUqwzfdCirMsggthaVQtdF","coin":"377456308524","mint":"CkzGpx6TR7rXPaiTaCdFWaYe8X7uQkPMbMuSBZqBQMgG"}',1798374600000);
INSERT INTO "kv"(key,value,updated_at) VALUES('stats.2','{"at":1798464600000,"spans":{"24h":{"at":1798464600000,"span":"24h","began":1798284600000,"step":"hour","starts":[1798380000000,1798383600000,1798387200000,1798390800000,1798394400000,1798398000000,1798401600000,1798405200000,1798408800000,1798412400000,1798416000000,1798419600000,1798423200000,1798426800000,1798430400000,1798434000000,1798437600000,1798441200000,1798444800000,1798448400000,1798452000000,1798455600000,1798459200000,1798462800000],"solUsd":150,"traded":{"now":0,"total":10731.7794849,"bars":[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],"since":1798282800000,"early":0,"gaps":[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0]},"earned":{"now":12.486584395270777,"total":28.835523225421213,"bars":[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,12.486584395270777],"coins":{"now":"522288306839","total":"1157624643677"},"wallets":{"now":2,"total":4}},"players":{"now":0,"total":6,"bars":[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]},"launched":{"now":0,"total":2,"bars":[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]},"runs":{"now":0,"total":8},"bonded":{"now":0,"total":1},"versions":{"now":0,"total":0},"bugs":{"now":0,"total":0},"ai":{"now":0,"total":0},"burned":{"now":0,"total":34.39157048095124,"coins":{"now":"0","total":"1379816434186"}},"treasuries":{"quote":"391777189","usd":58.766578349999996},"fee":{"total":"2146355897","treasury":"858542359","building":"858542362","meteora":"429271179","waiting":"0","partly":false},"top":{"traded":[],"earned":[{"mint":"14QaiF3WyiYDgZQCfmTkXcLURPUPPJDLjUXnH2k8WToT","name":"Old Line 2","symbol":"OLD","logo":"","platform":false,"value":9.379009768728334,"more":"188435196308"},{"mint":"CkzGpx6TR7rXPaiTaCdFWaYe8X7uQkPMbMuSBZqBQMgG","name":"Old Line 1","symbol":"OLD","logo":"","platform":false,"value":3.107574626542443,"more":"333853110531"}],"played":[]}},"7d":{"at":1798464600000,"span":"7d","began":1798284600000,"step":"quarter","starts":[1798264800000,1798286400000,1798308000000,1798329600000,1798351200000,1798372800000,1798394400000,1798416000000,1798437600000,1798459200000],"solUsd":150,"traded":{"now":10731.7794849,"total":10731.7794849,"bars":[7714.5491049,1200,0,0,0,1817.23038,0,0,0,0],"since":1798282800000,"early":0,"gaps":[0,5,6,6,6,4,6,6,6,1]},"earned":{"now":28.835523225421213,"total":28.835523225421213,"bars":[0,0,0,0,0,16.348938830150434,0,0,0,12.486584395270777],"coins":{"now":"1157624643677","total":"1157624643677"},"wallets":{"now":4,"total":4}},"players":{"now":6,"total":6,"bars":[4,0,0,0,0,4,0,0,0,0]},"launched":{"now":2,"total":2,"bars":[2,0,0,0,0,0,0,0,0,0]},"runs":{"now":8,"total":8},"bonded":{"now":1,"total":1},"versions":{"now":0,"total":0},"bugs":{"now":0,"total":0},"ai":{"now":0,"total":0},"burned":{"now":34.39157048095124,"total":34.39157048095124,"coins":{"now":"1379816434186","total":"1379816434186"}},"treasuries":{"quote":"391777189","usd":58.766578349999996},"fee":{"total":"2146355897","treasury":"858542359","building":"858542362","meteora":"429271179","waiting":"0","partly":false},"top":{"traded":[{"mint":"14QaiF3WyiYDgZQCfmTkXcLURPUPPJDLjUXnH2k8WToT","name":"Old Line 2","symbol":"OLD","logo":"","platform":false,"value":8175.0694749,"more":""},{"mint":"CkzGpx6TR7rXPaiTaCdFWaYe8X7uQkPMbMuSBZqBQMgG","name":"Old Line 1","symbol":"OLD","logo":"","platform":false,"value":2556.71001,"more":""}],"earned":[{"mint":"14QaiF3WyiYDgZQCfmTkXcLURPUPPJDLjUXnH2k8WToT","name":"Old Line 2","symbol":"OLD","logo":"","platform":false,"value":22.214506279494895,"more":"446315224622"},{"mint":"CkzGpx6TR7rXPaiTaCdFWaYe8X7uQkPMbMuSBZqBQMgG","name":"Old Line 1","symbol":"OLD","logo":"","platform":false,"value":6.6210169459263195,"more":"711309419055"}],"played":[{"mint":"CkzGpx6TR7rXPaiTaCdFWaYe8X7uQkPMbMuSBZqBQMgG","name":"Old Line 1","symbol":"OLD","logo":"","platform":false,"value":3,"more":"4"},{"mint":"14QaiF3WyiYDgZQCfmTkXcLURPUPPJDLjUXnH2k8WToT","name":"Old Line 2","symbol":"OLD","logo":"","platform":false,"value":3,"more":"4"}]}},"30d":{"at":1798464600000,"span":"30d","began":1798284600000,"step":"quarter","starts":[1798264800000,1798286400000,1798308000000,1798329600000,1798351200000,1798372800000,1798394400000,1798416000000,1798437600000,1798459200000],"solUsd":150,"traded":{"now":10731.7794849,"total":10731.7794849,"bars":[7714.5491049,1200,0,0,0,1817.23038,0,0,0,0],"since":1798282800000,"early":0,"gaps":[0,5,6,6,6,4,6,6,6,1]},"earned":{"now":28.835523225421213,"total":28.835523225421213,"bars":[0,0,0,0,0,16.348938830150434,0,0,0,12.486584395270777],"coins":{"now":"1157624643677","total":"1157624643677"},"wallets":{"now":4,"total":4}},"players":{"now":6,"total":6,"bars":[4,0,0,0,0,4,0,0,0,0]},"launched":{"now":2,"total":2,"bars":[2,0,0,0,0,0,0,0,0,0]},"runs":{"now":8,"total":8},"bonded":{"now":1,"total":1},"versions":{"now":0,"total":0},"bugs":{"now":0,"total":0},"ai":{"now":0,"total":0},"burned":{"now":34.39157048095124,"total":34.39157048095124,"coins":{"now":"1379816434186","total":"1379816434186"}},"treasuries":{"quote":"391777189","usd":58.766578349999996},"fee":{"total":"2146355897","treasury":"858542359","building":"858542362","meteora":"429271179","waiting":"0","partly":false},"top":{"traded":[{"mint":"14QaiF3WyiYDgZQCfmTkXcLURPUPPJDLjUXnH2k8WToT","name":"Old Line 2","symbol":"OLD","logo":"","platform":false,"value":8175.0694749,"more":""},{"mint":"CkzGpx6TR7rXPaiTaCdFWaYe8X7uQkPMbMuSBZqBQMgG","name":"Old Line 1","symbol":"OLD","logo":"","platform":false,"value":2556.71001,"more":""}],"earned":[{"mint":"14QaiF3WyiYDgZQCfmTkXcLURPUPPJDLjUXnH2k8WToT","name":"Old Line 2","symbol":"OLD","logo":"","platform":false,"value":22.214506279494895,"more":"446315224622"},{"mint":"CkzGpx6TR7rXPaiTaCdFWaYe8X7uQkPMbMuSBZqBQMgG","name":"Old Line 1","symbol":"OLD","logo":"","platform":false,"value":6.6210169459263195,"more":"711309419055"}],"played":[{"mint":"CkzGpx6TR7rXPaiTaCdFWaYe8X7uQkPMbMuSBZqBQMgG","name":"Old Line 1","symbol":"OLD","logo":"","platform":false,"value":3,"more":"4"},{"mint":"14QaiF3WyiYDgZQCfmTkXcLURPUPPJDLjUXnH2k8WToT","name":"Old Line 2","symbol":"OLD","logo":"","platform":false,"value":3,"more":"4"}]}},"all":{"at":1798464600000,"span":"all","began":1798284600000,"step":"quarter","starts":[1798264800000,1798286400000,1798308000000,1798329600000,1798351200000,1798372800000,1798394400000,1798416000000,1798437600000,1798459200000],"solUsd":150,"traded":{"now":10731.7794849,"total":10731.7794849,"bars":[7714.5491049,1200,0,0,0,1817.23038,0,0,0,0],"since":1798282800000,"early":0,"gaps":[0,5,6,6,6,4,6,6,6,1]},"earned":{"now":28.835523225421213,"total":28.835523225421213,"bars":[0,0,0,0,0,16.348938830150434,0,0,0,12.486584395270777],"coins":{"now":"1157624643677","total":"1157624643677"},"wallets":{"now":4,"total":4}},"players":{"now":6,"total":6,"bars":[4,0,0,0,0,4,0,0,0,0]},"launched":{"now":2,"total":2,"bars":[2,0,0,0,0,0,0,0,0,0]},"runs":{"now":8,"total":8},"bonded":{"now":1,"total":1},"versions":{"now":0,"total":0},"bugs":{"now":0,"total":0},"ai":{"now":0,"total":0},"burned":{"now":34.39157048095124,"total":34.39157048095124,"coins":{"now":"1379816434186","total":"1379816434186"}},"treasuries":{"quote":"391777189","usd":58.766578349999996},"fee":{"total":"2146355897","treasury":"858542359","building":"858542362","meteora":"429271179","waiting":"0","partly":false},"top":{"traded":[{"mint":"14QaiF3WyiYDgZQCfmTkXcLURPUPPJDLjUXnH2k8WToT","name":"Old Line 2","symbol":"OLD","logo":"","platform":false,"value":8175.0694749,"more":""},{"mint":"CkzGpx6TR7rXPaiTaCdFWaYe8X7uQkPMbMuSBZqBQMgG","name":"Old Line 1","symbol":"OLD","logo":"","platform":false,"value":2556.71001,"more":""}],"earned":[{"mint":"14QaiF3WyiYDgZQCfmTkXcLURPUPPJDLjUXnH2k8WToT","name":"Old Line 2","symbol":"OLD","logo":"","platform":false,"value":22.214506279494895,"more":"446315224622"},{"mint":"CkzGpx6TR7rXPaiTaCdFWaYe8X7uQkPMbMuSBZqBQMgG","name":"Old Line 1","symbol":"OLD","logo":"","platform":false,"value":6.6210169459263195,"more":"711309419055"}],"played":[{"mint":"CkzGpx6TR7rXPaiTaCdFWaYe8X7uQkPMbMuSBZqBQMgG","name":"Old Line 1","symbol":"OLD","logo":"","platform":false,"value":3,"more":"4"},{"mint":"14QaiF3WyiYDgZQCfmTkXcLURPUPPJDLjUXnH2k8WToT","name":"Old Line 2","symbol":"OLD","logo":"","platform":false,"value":3,"more":"4"}]}}}}',1798464600000);
INSERT INTO "kv"(key,value,updated_at) VALUES('build:build.ePzR1cOfeyUSB5FwnQxF8','{"signature":"demo-build:build.ePzR1cOfeyUSB5FwnQxF8","quote":"14472625"}',1798375200000);
INSERT INTO "kv"(key,value,updated_at) VALUES('buyback:burn.dtL74OmN9_Nc-nErAS36j','{"signature":"demo-buyback:burn.dtL74OmN9_Nc-nErAS36j","quoteIn":"14472625","mint":"CkzGpx6TR7rXPaiTaCdFWaYe8X7uQkPMbMuSBZqBQMgG","coinOut":"318790276895"}',1798375200000);
INSERT INTO "kv"(key,value,updated_at) VALUES('burn:burn.SEdIBqqZr9q58yn1xkJOA','{"signature":"demo-burn:burn.SEdIBqqZr9q58yn1xkJOA","coin":"318790276895","mint":"CkzGpx6TR7rXPaiTaCdFWaYe8X7uQkPMbMuSBZqBQMgG"}',1798375200000);
INSERT INTO "kv"(key,value,updated_at) VALUES('build:build.wJTcahVUgF1xH6Z5EO87H','{"signature":"demo-build:build.wJTcahVUgF1xH6Z5EO87H","quote":"14816802"}',1798375200000);
INSERT INTO "kv"(key,value,updated_at) VALUES('buyback:burn.Gu10BkZVogL3661R4vO5Q','{"signature":"demo-buyback:burn.Gu10BkZVogL3661R4vO5Q","quoteIn":"14816802","mint":"14QaiF3WyiYDgZQCfmTkXcLURPUPPJDLjUXnH2k8WToT","coinOut":"52521165507"}',1798375200000);
INSERT INTO "kv"(key,value,updated_at) VALUES('burn:burn.fDut0dpGvFicVLKdy-lNh','{"signature":"demo-burn:burn.fDut0dpGvFicVLKdy-lNh","coin":"52521165507","mint":"14QaiF3WyiYDgZQCfmTkXcLURPUPPJDLjUXnH2k8WToT"}',1798375200000);
INSERT INTO "kv"(key,value,updated_at) VALUES('buyback:prizes.CEM4-0CLrYVeXqsDtK3sa','{"signature":"demo-buyback:prizes.CEM4-0CLrYVeXqsDtK3sa","quoteIn":"21372269","mint":"CkzGpx6TR7rXPaiTaCdFWaYe8X7uQkPMbMuSBZqBQMgG","coinOut":"333853110531"}',1798464600000);
INSERT INTO "kv"(key,value,updated_at) VALUES('buyback:prizes.3E9YcDKbY4_b2P4TrLBzv','{"signature":"demo-buyback:prizes.3E9YcDKbY4_b2P4TrLBzv","quoteIn":"64536880","mint":"14QaiF3WyiYDgZQCfmTkXcLURPUPPJDLjUXnH2k8WToT","coinOut":"188435196308"}',1798464600000);
INSERT INTO "kv"(key,value,updated_at) VALUES('reward:old1-c-day-2026-12-27-1','{"signature":"demo-reward:old1-c-day-2026-12-27-1","to":"HG8Xm41MjVpxGEPCvD7MqagYBUJCec3mMVFEyfozLhCf","coin":"333853110531","mint":"CkzGpx6TR7rXPaiTaCdFWaYe8X7uQkPMbMuSBZqBQMgG"}',1798464600000);
INSERT INTO "kv"(key,value,updated_at) VALUES('reward:old2-c-day-2026-12-27-1','{"signature":"demo-reward:old2-c-day-2026-12-27-1","to":"FvjVVurFmpqZmCSP7nyZHbcn2Q1iTdp25o4wzLhQLg9N","coin":"188435196308","mint":"14QaiF3WyiYDgZQCfmTkXcLURPUPPJDLjUXnH2k8WToT"}',1798464600000);
INSERT INTO "fair_prizes"(reward_id,game_id,state,version_n,runs,score,ours,reasons,notes,opened_at,held_at,until,broken,decided_at,decided_by) VALUES('old1-c-day-2026-12-26-1','old1','ok',NULL,'[]',NULL,NULL,'[]','[]',1798374600000,NULL,NULL,0,1798374600000,NULL);
INSERT INTO "fair_prizes"(reward_id,game_id,state,version_n,runs,score,ours,reasons,notes,opened_at,held_at,until,broken,decided_at,decided_by) VALUES('old2-c-day-2026-12-26-1','old2','ok',NULL,'[]',NULL,NULL,'[]','[]',1798374600000,NULL,NULL,0,1798374600000,NULL);
INSERT INTO "fair_prizes"(reward_id,game_id,state,version_n,runs,score,ours,reasons,notes,opened_at,held_at,until,broken,decided_at,decided_by) VALUES('old1-c-day-2026-12-27-1','old1','ok',NULL,'[]',NULL,NULL,'[]','[]',1798464600000,NULL,NULL,0,1798464600000,NULL);
INSERT INTO "fair_prizes"(reward_id,game_id,state,version_n,runs,score,ours,reasons,notes,opened_at,held_at,until,broken,decided_at,decided_by) VALUES('old2-c-day-2026-12-27-1','old2','ok',NULL,'[]',NULL,NULL,'[]','[]',1798464600000,NULL,NULL,0,1798464600000,NULL);
CREATE INDEX games_status ON games(status, launched_at);
CREATE INDEX games_marks ON games(status, id, market_cap_usd, volume_usd, quote_raised, version_n, graduated_at, cover);
CREATE INDEX games_mint ON games(mint COLLATE NOCASE);
CREATE INDEX ledger_game ON ledger(game_id, account);
CREATE INDEX ledger_ref ON ledger(game_id, ref);
CREATE INDEX ledger_note ON ledger(game_id, note);
CREATE INDEX pots_game ON pots(game_id, pot);
CREATE INDEX moves_game ON moves(game_id);
CREATE INDEX rounds_game ON rounds(game_id, status, ends_at);
CREATE INDEX rounds_contest ON rounds(game_id, contest_id, ends_at);
CREATE INDEX jobs_status ON jobs(status, created_at);
CREATE INDEX jobs_game ON jobs(game_id, created_at);
CREATE UNIQUE INDEX jobs_one_active ON jobs(game_id) WHERE status IN ('queued','running');
CREATE INDEX covers_open ON covers(next_at) WHERE state IN ('waiting','painting');
CREATE INDEX events_game ON events(game_id, id);
CREATE INDEX events_news ON events(id) WHERE type IN ('launch','build_started','published','round','burn','bonded');
CREATE UNIQUE INDEX tryouts_one ON tryouts(game_id) WHERE status = 'open';
CREATE INDEX tryouts_due ON tryouts(ends_at) WHERE status = 'open';
CREATE INDEX tryouts_game ON tryouts(game_id, made_at);
CREATE INDEX diary_game ON diary(game_id, id);
CREATE INDEX bugs_open ON bugs(game_id, status);
CREATE INDEX sessions_game ON sessions(game_id, started_at);
CREATE INDEX runs_open ON runs(session_id) WHERE ended_at IS NULL;
CREATE INDEX runs_board ON runs(game_id, accepted, ended_at);
CREATE INDEX runs_wallet ON runs(game_id, wallet, ended_at);
CREATE INDEX purchases_wallet ON purchases(game_id, wallet);
CREATE INDEX item_uses_wallet ON item_uses(game_id, wallet);
CREATE INDEX rule_hits_wallet ON rule_hits(game_id, wallet, rule_id);
CREATE INDEX rule_hits_ref ON rule_hits(ref);
CREATE INDEX rule_hits_day ON rule_hits(game_id, day, status);
CREATE INDEX gifts_wallet ON gifts(game_id, wallet);
CREATE INDEX rewards_pending ON rewards(game_id) WHERE status = 'pending';
CREATE INDEX rewards_wallet ON rewards(game_id, wallet);
CREATE INDEX intents_wallet ON intents(wallet, created_at);
CREATE UNIQUE INDEX plugin_orders_one_open ON plugin_orders(wallet) WHERE status IN ('quoted','swapping','paying','paid');
CREATE INDEX plugin_orders_wallet ON plugin_orders(wallet, created_at);
CREATE INDEX plugin_orders_status ON plugin_orders(status, updated_at);
CREATE INDEX seats_match ON seats(match_id);
CREATE INDEX matches_open ON matches(game_id) WHERE ended_at IS NULL;
CREATE INDEX prize_seats_day ON prize_seats(game_id, day, wallet);
CREATE INDEX beats_pair ON beats(game_id, winner, day);
CREATE INDEX demo_txs_treasury ON demo_txs(treasury, id);
CREATE INDEX demo_trades_mint ON demo_trades(mint, id);
CREATE INDEX rounds_settled ON rounds(game_id, settled_at) WHERE settled_at IS NOT NULL;
CREATE INDEX rounds_open ON rounds(status, ends_at) WHERE status <> 'done';
CREATE INDEX rounds_empty ON rounds(ends_at) WHERE status = 'done' AND settled_at IS NULL;
CREATE INDEX games_next ON games(next_round) WHERE next_round IS NOT NULL;
CREATE INDEX rewards_paid ON rewards(game_id, paid_at) WHERE paid_at IS NOT NULL;
CREATE INDEX rewards_won ON rewards(game_id, created_at) WHERE rank > 0;
CREATE INDEX purchases_new ON purchases(created_at) WHERE noticed = 0;
CREATE INDEX rounds_rules ON rounds(game_id, settled_at) WHERE kind = 'rules' AND settled_at IS NOT NULL;
CREATE INDEX sessions_day ON sessions(started_at) WHERE runs > 0;
CREATE INDEX item_uses_run ON item_uses(run_id);
CREATE INDEX intents_game ON intents(game_id, kind) WHERE game_id IS NOT NULL;
CREATE INDEX fair_sessions_old ON fair_sessions(created_at);
CREATE UNIQUE INDEX fair_seeds_seed ON fair_seeds(session_id, seed);
CREATE INDEX fair_seeds_place ON fair_seeds(session_id, place);
CREATE UNIQUE INDEX fair_seeds_run ON fair_seeds(run_id) WHERE run_id IS NOT NULL;
CREATE INDEX fair_seeds_wallet ON fair_seeds(game_id, wallet, id);
CREATE INDEX fair_seeds_old ON fair_seeds(at);
CREATE INDEX fair_visits_old ON fair_visits(last_at);
CREATE UNIQUE INDEX fair_runs_visit ON fair_runs(visit, nth) WHERE visit IS NOT NULL;
CREATE INDEX fair_runs_of ON fair_runs(of, wallet) WHERE of IS NOT NULL;
CREATE INDEX fair_runs_due ON fair_runs(due_at) WHERE asked = 1 AND again IS NULL;
CREATE INDEX fair_runs_game ON fair_runs(game_id, wallet);
CREATE INDEX fair_late_game ON fair_late(game_id);
CREATE INDEX fair_doubts_open ON fair_doubts(state, at) WHERE state = 'open';
CREATE INDEX fair_doubts_game ON fair_doubts(game_id, wallet, at);
CREATE INDEX fair_prizes_open ON fair_prizes(state, until) WHERE state IN ('soon','hand');
CREATE INDEX fair_prizes_game ON fair_prizes(game_id, version_n);
CREATE INDEX fair_told_wallet ON fair_told(game_id, wallet, at);
CREATE INDEX fair_versions_code ON fair_versions(code);
CREATE INDEX fair_runs_out ON fair_runs(game_id, wallet) WHERE out IS NOT NULL;
CREATE INDEX sessions_visitor ON sessions(visitor, wallet) WHERE wallet IS NOT NULL;
CREATE INDEX jobs_card ON jobs(game_id, card) WHERE card IS NOT NULL;
CREATE TRIGGER room_stays BEFORE UPDATE OF room ON sessions WHEN NEW.room <> OLD.room
  BEGIN SELECT RAISE(ABORT, 'a session stays what it is'); END;
CREATE TRIGGER run_stays BEFORE UPDATE OF session_id, game_id, wallet, started_at ON runs
  WHEN (NEW.session_id <> OLD.session_id OR NEW.game_id <> OLD.game_id OR NEW.wallet IS NOT OLD.wallet OR NEW.started_at <> OLD.started_at)
    AND EXISTS (SELECT 1 FROM sessions WHERE id IN (OLD.session_id, NEW.session_id) AND room <> 0)
  BEGIN SELECT RAISE(ABORT, 'a run stays with its player'); END;
CREATE TRIGGER room_run_open BEFORE INSERT ON runs WHEN NEW.accepted <> 0 AND (SELECT room FROM sessions WHERE id = NEW.session_id) <> 0
  BEGIN SELECT RAISE(ABORT, 'a match counts by its receipt'); END;
CREATE TRIGGER room_run_counts BEFORE UPDATE OF accepted ON runs
  WHEN NEW.accepted <> 0 AND OLD.accepted = 0 AND (SELECT room FROM sessions WHERE id = NEW.session_id) <> 0 AND NOT EXISTS (SELECT 1 FROM seats x JOIN matches m ON m.id = x.match_id WHERE x.run_id = NEW.id AND x.ms IS NOT NULL AND m.receipt IS NOT NULL)
  BEGIN SELECT RAISE(ABORT, 'a match counts by its receipt'); END;
CREATE TRIGGER private_counts BEFORE UPDATE OF accepted ON runs
  WHEN NEW.accepted <> 0 AND OLD.accepted = 0 AND (SELECT room FROM sessions WHERE id = NEW.session_id) = 2
    AND NOT EXISTS (SELECT 1 FROM seats x JOIN matches m ON m.id = x.match_id WHERE x.run_id = NEW.id AND (m.way = 'team' OR m.kind = 'race') AND m.began_at < (SELECT CAST(value AS INTEGER) FROM kv WHERE key = 'private.since'))
  BEGIN SELECT RAISE(ABORT, 'nothing in a private lobby counts'); END;
CREATE TRIGGER private_hits BEFORE UPDATE OF status ON rule_hits
  WHEN NEW.status = 'counted' AND EXISTS (SELECT 1 FROM runs r JOIN sessions s ON s.id = r.session_id WHERE r.id = CASE WHEN NEW.ref LIKE 'won:%' THEN substr(NEW.ref, 5) ELSE NEW.ref END AND s.room = 2 AND r.accepted = 0)
  BEGIN SELECT RAISE(ABORT, 'nothing in a private lobby counts'); END;
CREATE TRIGGER seat_fits BEFORE INSERT ON seats
  WHEN NOT EXISTS (SELECT 1 FROM runs r JOIN sessions s ON s.id = r.session_id JOIN matches m ON m.id = NEW.match_id
                   WHERE r.id = NEW.run_id AND s.room = CASE m.met WHEN 'open' THEN 1 ELSE 2 END AND r.accepted = 0 AND r.game_id = m.game_id AND s.version_n = m.version_n)
  BEGIN SELECT RAISE(ABORT, 'this run was not in this match'); END;
CREATE TRIGGER beat_fits BEFORE INSERT ON beats
  WHEN NOT EXISTS (SELECT 1 FROM runs a JOIN seats x ON x.run_id = a.id JOIN matches m ON m.id = x.match_id JOIN seats y ON y.match_id = m.id JOIN runs b ON b.id = y.run_id
                   WHERE a.id = NEW.run_id AND a.accepted = 1 AND a.wallet = NEW.winner AND b.wallet = NEW.loser AND m.way = 'versus' AND m.met = 'open' AND m.why <> 'restart' AND a.game_id = NEW.game_id)
  BEGIN SELECT RAISE(ABORT, 'nobody was beaten here'); END;
CREATE TRIGGER match_stays BEFORE UPDATE OF id, game_id, version_n, way, kind, met, began_at ON matches BEGIN SELECT RAISE(ABORT, 'a match is written once'); END;
CREATE TRIGGER match_ends BEFORE UPDATE OF ended_at, why, receipt ON matches WHEN OLD.ended_at IS NOT NULL AND (NEW.ended_at IS NOT OLD.ended_at OR NEW.why IS NOT OLD.why OR NEW.receipt IS NOT NULL)
  BEGIN SELECT RAISE(ABORT, 'a match ends once'); END;
CREATE TRIGGER seat_stays BEFORE UPDATE ON seats WHEN OLD.ms IS NOT NULL OR NEW.run_id <> OLD.run_id OR NEW.match_id <> OLD.match_id OR NEW.holds IS NOT OLD.holds
  BEGIN SELECT RAISE(ABORT, 'a match is written once'); END;
CREATE TRIGGER prize_waits BEFORE UPDATE OF status ON rounds WHEN NEW.kind = 'match' AND NEW.status = 'paying' AND NOT EXISTS (SELECT 1 FROM matches WHERE 'm-' || id = NEW.id AND receipt IS NOT NULL AND way = 'versus' AND met = 'open')
  BEGIN SELECT RAISE(ABORT, 'this match is not over'); END;
CREATE TRIGGER prize_fits BEFORE INSERT ON rewards WHEN EXISTS (SELECT 1 FROM rounds WHERE id = NEW.round AND kind = 'match') AND NOT EXISTS (SELECT 1 FROM prize_seats WHERE 'm-' || match_id = NEW.round AND wallet = NEW.wallet AND won = 1)
  BEGIN SELECT RAISE(ABORT, 'this player did not win this match'); END;
CREATE TRIGGER beat_stays BEFORE UPDATE ON beats BEGIN SELECT RAISE(ABORT, 'a match is written once'); END;
CREATE TRIGGER side_known BEFORE INSERT ON seats WHEN NEW.side IS NULL AND (SELECT format FROM matches WHERE id = NEW.match_id) IS NOT NULL
  BEGIN SELECT RAISE(ABORT, 'nobody knows on which side he was'); END;
CREATE TRIGGER party_stays BEFORE INSERT ON seats WHEN NEW.party IS NOT NULL AND EXISTS (SELECT 1 FROM seats WHERE match_id = NEW.match_id AND party = NEW.party AND side IS NOT NEW.side)
  BEGIN SELECT RAISE(ABORT, 'friends who came together are on one side'); END;
CREATE TRIGGER side_stays BEFORE UPDATE OF side, party ON seats WHEN NEW.side IS NOT OLD.side OR NEW.party IS NOT OLD.party
  BEGIN SELECT RAISE(ABORT, 'a match is written once'); END;
CREATE TRIGGER format_stays BEFORE UPDATE OF format ON matches WHEN NEW.format IS NOT OLD.format
  BEGIN SELECT RAISE(ABORT, 'a match is written once'); END;
CREATE TRIGGER format_ends BEFORE UPDATE OF receipt ON matches WHEN OLD.format IS NOT NULL AND NEW.receipt IS NOT NULL AND OLD.receipt IS NULL AND json_extract(NEW.receipt, '$.format') IS NULL
  BEGIN SELECT RAISE(ABORT, 'this match has a format, and its receipt has none'); END;
CREATE TRIGGER beat_rivals BEFORE INSERT ON beats
  WHEN EXISTS (SELECT 1 FROM seats x JOIN seats y ON y.match_id = x.match_id JOIN runs b ON b.id = y.run_id
               WHERE x.run_id = NEW.run_id AND b.wallet = NEW.loser AND x.side IS NOT NULL AND (x.side = y.side OR x.party = y.party))
  BEGIN SELECT RAISE(ABORT, 'nobody was beaten here'); END;
CREATE TRIGGER prize_rivals BEFORE INSERT ON rewards
  WHEN EXISTS (SELECT 1 FROM rounds r JOIN matches m ON 'm-' || m.id = r.id WHERE r.id = NEW.round AND r.kind = 'match' AND m.format IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM prize_seats w JOIN prize_seats l ON l.match_id = w.match_id
                    WHERE 'm-' || w.match_id = NEW.round AND w.wallet = NEW.wallet AND w.won = 1 AND w.place IS NOT NULL AND l.side <> w.side AND l.came <> w.came
                      AND (l.party IS NULL OR w.party IS NULL OR l.party <> w.party) AND (l.place IS NULL OR l.place > w.place))
  BEGIN SELECT RAISE(ABORT, 'this player did not win this match'); END;
PRAGMA user_version = 0;
