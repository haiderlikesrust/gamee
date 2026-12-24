// What fair play has to remember. Made by migrate() in schema.ts, also in an older database.
// Every table goes with its game, and all of them are in the backups. The tapes themselves are files
// in data/tapes and data/engines, and those are not: see docs/FAIR-PLAY.md, "What is kept".

export const FAIR_TABLES = `
-- What the page of a session was given: the settings the game was built with, and the engine.
CREATE TABLE IF NOT EXISTS fair_sessions (
  session_id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  setup TEXT NOT NULL,
  engine TEXT NOT NULL,
  -- Not used any more: from when seeds were given before a run. Now they are in fair_seeds.
  seeds TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS fair_sessions_old ON fair_sessions(created_at);

-- A seed for one run, given when somebody pressed Play. The time of the run begins here.
CREATE TABLE IF NOT EXISTS fair_seeds (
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
CREATE UNIQUE INDEX IF NOT EXISTS fair_seeds_seed ON fair_seeds(session_id, seed);
CREATE INDEX IF NOT EXISTS fair_seeds_place ON fair_seeds(session_id, place);
CREATE UNIQUE INDEX IF NOT EXISTS fair_seeds_run ON fair_seeds(run_id) WHERE run_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS fair_seeds_wallet ON fair_seeds(game_id, wallet, id);
CREATE INDEX IF NOT EXISTS fair_seeds_old ON fair_seeds(at);

-- What the page handed in while the run was played: the SHA-256 of every piece of its tape, and the number we answered.
CREATE TABLE IF NOT EXISTS fair_seals (
  seed_id INTEGER NOT NULL REFERENCES fair_seeds(id) ON DELETE CASCADE,
  n INTEGER NOT NULL,
  -- Our clock. t and steps are what the page says: milliseconds since the seed was there, and updates of the game.
  at INTEGER NOT NULL, t INTEGER NOT NULL, steps INTEGER NOT NULL,
  why TEXT NOT NULL CHECK (why IN ('time','pause','resume','end')),
  sum TEXT NOT NULL,
  luck INTEGER,
  PRIMARY KEY (seed_id, n)
) STRICT, WITHOUT ROWID;

-- One load of the game with all its runs. Only a whole visit can be played again.
CREATE TABLE IF NOT EXISTS fair_visits (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  wallet TEXT NOT NULL,
  version_n INTEGER NOT NULL,
  setup TEXT NOT NULL,
  engine TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS fair_visits_old ON fair_visits(last_at);

CREATE TABLE IF NOT EXISTS fair_runs (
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
CREATE UNIQUE INDEX IF NOT EXISTS fair_runs_visit ON fair_runs(visit, nth) WHERE visit IS NOT NULL;
CREATE INDEX IF NOT EXISTS fair_runs_of ON fair_runs(of, wallet) WHERE of IS NOT NULL;
CREATE INDEX IF NOT EXISTS fair_runs_due ON fair_runs(due_at) WHERE asked = 1 AND again IS NULL;
CREATE INDEX IF NOT EXISTS fair_runs_game ON fair_runs(game_id, wallet);

-- The tapes on the disk. One for every run of a visit that somebody asked for.
CREATE TABLE IF NOT EXISTS fair_tapes (
  visit TEXT NOT NULL,
  nth INTEGER NOT NULL,
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  bytes INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (visit, nth)
) STRICT, WITHOUT ROWID;

-- Runs we did not get to in time. They take no place in this round. In another one that still goes on they count as before.
CREATE TABLE IF NOT EXISTS fair_late (
  round_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  PRIMARY KEY (round_id, run_id)
) STRICT, WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS fair_late_game ON fair_late(game_id);

-- The clock of a round that is over and whose paid places are not proved yet. It only goes on while payouts run and the machine works.
CREATE TABLE IF NOT EXISTS fair_rounds (
  round_id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  seen_at INTEGER NOT NULL,
  waited_ms INTEGER NOT NULL DEFAULT 0,
  -- What the machine did for this round since its end, and how long it could do nothing.
  machine_ms INTEGER NOT NULL DEFAULT 0, broken_ms INTEGER NOT NULL DEFAULT 0,
  -- Runs that would have won and got no line in fair_doubts, because there were too many of them.
  more INTEGER NOT NULL DEFAULT 0
) STRICT;

-- Runs that would have won and were not paid, with what they would have won. No coins are set aside for them. The owner looks at them,
-- and "pay" is a new payment out of the same pot. The id follows from round and wallet, so nobody can be paid twice for one place.
CREATE TABLE IF NOT EXISTS fair_doubts (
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
CREATE INDEX IF NOT EXISTS fair_doubts_open ON fair_doubts(state, at) WHERE state = 'open';
CREATE INDEX IF NOT EXISTS fair_doubts_game ON fair_doubts(game_id, wallet, at);

-- What we decided about a payment before it goes out. A payment without a line here has not been looked at.
CREATE TABLE IF NOT EXISTS fair_prizes (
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
CREATE INDEX IF NOT EXISTS fair_prizes_open ON fair_prizes(state, until) WHERE state IN ('soon','hand');
CREATE INDEX IF NOT EXISTS fair_prizes_game ON fair_prizes(game_id, version_n);

-- What the page was told about a player, written down whenever it changes. A tape may not say more than this.
CREATE TABLE IF NOT EXISTS fair_told (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  wallet TEXT NOT NULL,
  at INTEGER NOT NULL,
  -- balance, tier, groups, badges, inventory, rules
  player TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS fair_told_wallet ON fair_told(game_id, wallet, at);

-- What a wallet held, for prizes that are at most 20 times that. amount is in base units.
CREATE TABLE IF NOT EXISTS fair_held (
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  wallet TEXT NOT NULL,
  at INTEGER NOT NULL,
  amount TEXT NOT NULL,
  PRIMARY KEY (game_id, wallet, at)
) STRICT, WITHOUT ROWID;

-- Shops, tiers and rules a game had until a creator changed them.
CREATE TABLE IF NOT EXISTS fair_past (
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  until INTEGER NOT NULL,
  economy TEXT NOT NULL,
  PRIMARY KEY (game_id, until)
) STRICT, WITHOUT ROWID;

-- Our own test of a version: does a run come out the same when it is played again? code: hash of the game and its engine.
CREATE TABLE IF NOT EXISTS fair_versions (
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
CREATE INDEX IF NOT EXISTS fair_versions_code ON fair_versions(code);
`
