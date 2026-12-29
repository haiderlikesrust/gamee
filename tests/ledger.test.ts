import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { beforeAll, describe, expect, test } from 'vitest'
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
const { all, kvSet, run, tx, get } = await import('../src/lib/server/db')
const { env } = await import('../src/lib/server/env')
const L = await import('../src/lib/server/ledger')
const { MILESTONES, stepCost } = await import('../src/lib/types')
/** A claim that has landed. income: what it divides, collected: what came in with it. */
const claim = (signature: string, side: 'build' | 'split', income: bigint, collected = income) => {
  const ops = side === 'build' ? income : income / 2n
  return { signature, terms: { id: signature, side, income, ops }, collected, ops }
}

const addGame = (id: string) =>
  run(`INSERT INTO games(id, slug, prompt, template, builder, name, symbol, description, logo, economy, creator, treasury, target_usd, created_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, id, id, 'p', 'fps', 'claude', 'N', 'SYM', '', '/brand/x.png', JSON.stringify(blankEconomy()), 'c', 't', 100_000_000, 1)

beforeAll(() => { addGame('a'); addGame('b') })

test('fees are credited once per signature, with the haircut on ops only', () => {
  expect(L.bookClaim('a', claim('sig1', 'split', 2_000_000_000n), 50)).toBe(true)
  expect(L.bookClaim('a', claim('sig1', 'split', 2_000_000_000n), 50)).toBe(false)
  expect(L.budget('a')).toEqual({ earned: 45_000_000, spent: 0, reserved: 0, available: 45_000_000 })
  expect(L.treasury('a')).toEqual({ quote: 1_000_000_000n, coin: 0n, earnedUsd: 50_000_000 })
})

test('until the first version is out a claim pays the AI alone, and nothing reaches the pots', () => {
  addGame('early')
  L.bookClaim('early', claim('e1', 'build', 1_000_000_000n), 50)
  expect(L.budget('early').available).toBe(45_000_000)
  expect(L.treasury('early')).toEqual({ quote: 0n, coin: 0n, earnedUsd: 0 })
  expect(all('SELECT 1 FROM pots WHERE game_id = ?', 'early')).toEqual([])
})

test('fees that somebody else collected are nobody\'s until a claim divides them, once, also when the claim is read first', () => {
  addGame('u')
  expect(L.bookCollected('u', { signature: 's1', quote: 500n, at: 1 })).toBe(true)
  expect(L.bookCollected('u', { signature: 's1', quote: 500n, at: 1 })).toBe(false)
  expect(L.bookCollected('u', { signature: 's0', quote: 0n, at: 1 })).toBe(false)
  expect([L.unsorted('u'), L.treasury('u').quote, L.budget('u').earned]).toEqual([500n, 0n, 0])
  // It divides those 500 and 100 that it brings itself.
  L.bookClaim('u', claim('c1', 'split', 600n, 100n), 50)
  expect([L.unsorted('u'), L.treasury('u').quote]).toEqual([0n, 300n])
  // This one has divided 40 that a stranger brought a second before, and the books hear of that later.
  L.bookClaim('u', claim('c2', 'split', 50n, 10n), 50)
  expect([L.unsortedFees('u'), L.unsorted('u'), L.treasury('u').quote]).toEqual([-40n, 0n, 325n])
  L.bookCollected('u', { signature: 's2', quote: 40n, at: 2 })
  expect([L.unsortedFees('u'), L.isBooked('u', 's2'), L.isBooked('u', 'c2'), L.isBooked('a', 's2')]).toEqual([0n, true, true, false])
})

test('a claim that says it gave away more than it divided is refused and leaves nothing behind', () => {
  expect(() => L.bookClaim('u', { ...claim('bad', 'split', 10n), ops: 11n }, 50)).toThrow(/gave away more/)
  expect(L.isBooked('u', 'bad')).toBe(false)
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
  L.bookClaim('c', { ...claim('p1', 'split', 1001n), ops: 0n }, 50)
  plan({ prizes: 0, events: 100, build: 0, burn: 0 }, { prizes: 100, events: 0, burn: 0 })
  L.bookClaim('c', { ...claim('p1', 'split', 1001n), ops: 0n }, 50)
  L.bookClaim('c', { ...claim('p2', 'split', 10n), ops: 0n }, 50)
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

describe('starter money', () => {
  const usd = 0.5 * 1e6, by = (id: string, creator: string) => { addGame(id); run('UPDATE games SET creator = ? WHERE id = ?', creator, id); return L.creditStarter(id) }
  const starter = (id: string) => all<{ usd: number }>(`SELECT usd FROM ledger WHERE game_id = ? AND kind = 'starter'`, id).map((l) => l.usd)
  test('two coins of a wallet in a day have it at once, the third earns it first, once', () => {
    expect([by('w1', 'w'), by('w2', 'w')]).toEqual([true, true])
    expect(L.starterNow('w')).toBe(false)
    expect([by('w3', 'w'), by('x1', 'x')]).toEqual([false, true])
    // Asked again it is not paid again.
    expect(L.creditStarter('w1')).toBe(true)
    expect(['w1', 'w3'].map(starter)).toEqual([[usd], []])
    expect(L.lateStarter('w3')).toBe(false)
    // 0.2 dollars of its own fees are too little, 0.3 are enough. The haircut is counted too.
    L.bookClaim('w3', claim('w3a', 'build', 4_000_000n), 50)
    expect(L.lateStarter('w3')).toBe(false)
    L.bookClaim('w3', claim('w3b', 'build', 2_000_000n), 50)
    expect([L.lateStarter('w3'), L.lateStarter('w3'), starter('w3')]).toEqual([true, false, [usd]])
    // A day later the wallet has its two again.
    run(`UPDATE ledger SET created_at = created_at - 90000000 WHERE kind = 'starter'`)
    expect(L.starterNow('w')).toBe(true)
  })
  test('so many a day for the whole site, and the coin of the site takes none of them', () => {
    const most = env().STARTERS_A_DAY
    let i = 0
    for (; i < most; i++) expect(by(`m${i}`, `mm${i}`)).toBe(true)
    expect([L.starterNow('new'), by('late', 'new')]).toEqual([false, false])
    addGame('own')
    run(`UPDATE games SET origin = 'registered' WHERE id = 'own'`)
    expect([L.creditStarter('own'), starter('own')]).toEqual([true, [usd]])
  })
  test('a game that was put back from the chain alone had its own long ago', () => {
    addGame('back')
    kvSet('recovered:back', { at: 1 })
    L.bookClaim('back', claim('b1', 'build', 1_000_000_000n), 50)
    expect(L.lateStarter('back')).toBe(false)
    run(`DELETE FROM kv WHERE key = 'recovered:back'`)
  })
})

test('tx rolls everything back on failure', () => {
  expect(() => tx(() => { L.post({ gameId: 'b', account: 'ops', kind: 'starter', usd: 5, ref: 'x' }); throw new Error('no') })).toThrow('no')
  expect(get('SELECT 1 FROM ledger WHERE ref = ?', 'x')).toBeUndefined()
})

test('the first step may use all of the starter money, and the steps still add up', () => {
  for (const [target, starter] of [[30, 0.5], [100, 0.5], [30, 0], [5, 0.5], [30, 50]] as const) {
    const cost = (id: (typeof MILESTONES)[number]['id']) => stepCost(target, starter, id)
    expect(MILESTONES.reduce((s, m) => s + cost(m.id), 0)).toBeCloseTo(target, 9)
    expect(cost('playable')).toBeGreaterThanOrEqual(Math.min(starter, target * 0.11 - 1e-9))
    for (const m of MILESTONES) expect(cost(m.id)).toBeGreaterThanOrEqual(0)
  }
  expect(stepCost(30, 0.5, 'playable')).toBe(0.5)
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
