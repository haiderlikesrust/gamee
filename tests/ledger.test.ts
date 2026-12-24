import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { beforeAll, expect, test } from 'vitest'
import { blankEconomy } from '../src/lib/rules'

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'ploot-ledger-'))
process.env.CHAIN_MODE = 'demo'
process.env.OPS_HAIRCUT_BPS = '1000'

// Everything in this file runs on a database from before sessions had a visitor and reporters had a table.
const old = new DatabaseSync(path.join(process.env.DATA_DIR, 'ploot.db'), { enableForeignKeyConstraints: false })
old.exec(`
  CREATE TABLE sessions (id TEXT PRIMARY KEY, game_id TEXT NOT NULL REFERENCES games(id), version_n INTEGER NOT NULL, wallet TEXT, tier TEXT,
    started_at INTEGER NOT NULL, last_seen INTEGER NOT NULL, runs INTEGER NOT NULL DEFAULT 0, crashed INTEGER NOT NULL DEFAULT 0) STRICT;
  CREATE TABLE bugs (id TEXT PRIMARY KEY, game_id TEXT NOT NULL REFERENCES games(id), version_n INTEGER NOT NULL, source TEXT NOT NULL, signature TEXT NOT NULL,
    message TEXT NOT NULL, detail TEXT, count INTEGER NOT NULL DEFAULT 1, attempts INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'open',
    fixed_in INTEGER, first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL, UNIQUE (game_id, signature)) STRICT;
  CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL) STRICT;
  INSERT INTO sessions(id, game_id, version_n, wallet, started_at, last_seen) VALUES('s1', 'a', 1, 'walletA', 1, 1);
  INSERT INTO bugs(id, game_id, version_n, source, signature, message, first_seen, last_seen) VALUES('bug1', 'a', 1, 'auto', 'x', 'boom', 1, 1);
  INSERT INTO kv VALUES('bug.reporters.bug1', '{"sessions":["s1","s2"],"wallets":["walletA","walletB"]}', 7), ('bug.reporters.gone', '{"sessions":[],"wallets":["walletC"]}', 7), ('worker.lease', '1', 7);
`)
old.close()
const { all, run, tx, get } = await import('../src/lib/server/db')
const L = await import('../src/lib/server/ledger')
const { MILESTONES } = await import('../src/lib/types')

const addGame = (id: string) =>
  run(`INSERT INTO games(id, slug, prompt, template, builder, name, symbol, description, logo, economy, creator, treasury, target_usd, created_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, id, id, 'p', 'fps', 'claude', 'N', 'SYM', '', '/brand/x.png', JSON.stringify(blankEconomy()), 'c', 't', 100_000_000, 1)

beforeAll(() => { addGame('a'); addGame('b') })

test('fees are credited once per signature, with the haircut on ops only', () => {
  L.creditFees('a', 'sig1', 1_000_000_000n, 1_000_000_000n, 50)
  L.creditFees('a', 'sig1', 1_000_000_000n, 1_000_000_000n, 50)
  expect(L.budget('a')).toEqual({ earned: 45_000_000, spent: 0, reserved: 0, available: 45_000_000 })
  expect(L.treasury('a')).toEqual({ quote: 1_000_000_000n, coin: 0n, earnedUsd: 50_000_000 })
})

test("one game's income never reaches another game", () => {
  expect(L.budget('b').available).toBe(0)
})

test('active jobs reserve what they have not spent yet, and spend is recorded once', () => {
  run(`INSERT INTO jobs(id, game_id, kind, status, budget_usd, created_at) VALUES('j1','a','milestone','running',9000000,1)`)
  L.recordSpend('a', 'j1', 'gen1', 1.234567, 'core')
  L.recordSpend('a', 'j1', 'gen1', 1.234567, 'core')
  const b = L.budget('a')
  expect(b.spent).toBe(1_234_567)
  expect(b.reserved).toBe(9_000_000 - 1_234_567)
  expect(b.available).toBe(45_000_000 - 9_000_000)
})

test('a second active job for the same game is refused by the database', () => {
  expect(() => run(`INSERT INTO jobs(id, game_id, kind, status, budget_usd, created_at) VALUES('j2','a','autofix','queued',1,1)`)).toThrow()
})

test('coin balances stay exact beyond double precision', () => {
  L.post({ gameId: 'b', account: 'treasury', kind: 'purchase', usd: 0, coin: 9_007_199_254_740_993n, ref: 'p1', to: 'prizes' })
  L.post({ gameId: 'b', account: 'treasury', kind: 'reward', usd: 0, coin: -1n, ref: 'r1', to: 'prizes' })
  expect(L.treasury('b').coin).toBe(9_007_199_254_740_992n)
  expect(L.pots('b').prizes.coin).toBe(9_007_199_254_740_992n)
})

test('an amount is divided to the last base unit, and the largest part gets what is left over', () => {
  expect(L.divide(100n, { prizes: 33, events: 34, build: 33 })).toEqual({ prizes: 33n, events: 34n, build: 33n })
  expect(L.divide(101n, { prizes: 33, events: 34, burn: 33 })).toEqual({ prizes: 33n, events: 35n, burn: 33n })
  expect(L.divide(1n, { prizes: 1, events: 1, build: 1, burn: 97 })).toEqual({ prizes: 0n, events: 0n, build: 0n, burn: 1n })
  for (const n of [0n, 7n, 99n, 1_000_000_007n]) expect(Object.values(L.divide(n, { prizes: 41, events: 29, build: 17, burn: 13 })).reduce((a, b) => a + b, 0n)).toBe(n)
})

test('money goes into its pots by the plan of that moment, and a repeat adds nothing', () => {
  addGame('c')
  const plan = (fees: object, shop: object) => run('UPDATE games SET economy = ? WHERE id = ?', JSON.stringify({ ...blankEconomy(), treasury: { ...blankEconomy().treasury, fees, shop } }), 'c')
  plan({ prizes: 50, events: 0, build: 25, burn: 25 }, { prizes: 0, events: 0, burn: 100 })
  L.creditFees('c', 'c1', 0n, 1001n, 50)
  plan({ prizes: 0, events: 100, build: 0, burn: 0 }, { prizes: 100, events: 0, burn: 0 })
  L.creditFees('c', 'c1', 0n, 1001n, 50)
  L.creditFees('c', 'c2', 0n, 10n, 50)
  expect(L.creditPurchase('c', 'buy1', 77n, 5, 'hat')).toBe(true)
  expect(L.creditPurchase('c', 'buy1', 77n, 5, 'hat')).toBe(false)
  expect(L.pots('c')).toEqual({ prizes: { quote: 501n, coin: 77n }, events: { quote: 10n, coin: 0n }, build: { quote: 250n, coin: 0n }, burn: { quote: 250n, coin: 0n } })
  expect(L.treasury('c')).toMatchObject({ quote: 1011n, coin: 77n })
})

test('what the build pot pays reaches the AI budget once, minus the usual haircut', () => {
  const before = L.budget('c').available
  L.creditBuild('c', 'm1', 200n * 10_000_000n, 100, 'sig')
  L.creditBuild('c', 'm1', 200n * 10_000_000n, 100, 'sig')
  expect(L.budget('c').available - before).toBe(180_000_000)
  expect(L.done('c')).toMatchObject({ buildUsd: 200_000_000, burned: 0n })
})

test('tx rolls everything back on failure', () => {
  expect(() => tx(() => { L.post({ gameId: 'b', account: 'ops', kind: 'starter', usd: 5, ref: 'x' }); throw new Error('no') })).toThrow('no')
  expect(get('SELECT 1 FROM ledger WHERE ref = ?', 'x')).toBeUndefined()
})

test('milestone shares cover exactly the whole target', () => {
  expect(MILESTONES.reduce((s, m) => s + m.share, 0)).toBe(100)
  expect(L.milestoneThreshold(100_000_000, 'upkeep')).toBe(100_000_000)
  expect(L.milestoneThreshold(100_000_000, 'core')).toBe(10_000_000)
})

test('a database from an earlier version gets the new column and keeps the wallets that reported a bug', () => {
  expect(get(`SELECT id, wallet, visitor FROM sessions WHERE id = 's1'`)).toEqual({ id: 's1', wallet: 'walletA', visitor: null })
  expect(all('SELECT * FROM bug_reports ORDER BY reporter')).toEqual([{ bug_id: 'bug1', reporter: 'walletA', ts: 7 }, { bug_id: 'bug1', reporter: 'walletB', ts: 7 }])
  // private.since: from when on nothing counts in a private lobby. A match that ran during the update keeps what it was promised.
  expect(all('SELECT key FROM kv ORDER BY key')).toEqual([{ key: 'private.since' }, { key: 'worker.lease' }])
  expect(get(`SELECT 1 one FROM sqlite_schema WHERE type = 'index' AND name = 'sessions_visitor'`)).toEqual({ one: 1 })
})
