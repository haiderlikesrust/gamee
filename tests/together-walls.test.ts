import { execFile } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { afterAll, describe, expect, test } from 'vitest'
import { childEnv } from '../src/lib/server/env'
import { migrate, SCHEMA } from '../src/lib/server/schema'

// The walls in the database around playing together: a run in a match counts only by a receipt, a win only between people
// of that match, and its prize only for somebody who won it. And how a database from before all of that gets there.

const dir = mkdtempSync(path.join(tmpdir(), 'ploot-walls-'))
afterAll(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }))

type Row = Record<string, SQLInputValue>
function open(file = ':memory:') {
  const d = new DatabaseSync(file)
  d.exec('PRAGMA foreign_keys = ON')
  d.exec(SCHEMA)
  migrate(d)
  const add = (table: string, row: Row) => d.prepare(`INSERT INTO ${table}(${Object.keys(row).join()}) VALUES(${Object.keys(row).map(() => '?').join()})`).run(...Object.values(row))
  return {
    d, add,
    all: (sql: string, ...a: SQLInputValue[]) => d.prepare(sql).all(...a).map((r) => ({ ...r })),
    sql: (s: string, ...a: SQLInputValue[]) => d.prepare(s).run(...a),
    game: (id: string) => add('games', { id, slug: id, prompt: '', template: 'fps', builder: 'claude', name: id, symbol: 'X', description: '', logo: '', economy: '{}', creator: 'c', treasury: 't', target_usd: 1, created_at: 1 }),
    session: (id: string, more: Row = {}) => add('sessions', { id, game_id: 'g', version_n: 1, started_at: 1, last_seen: 1, ...more }),
    run: (id: string, session_id: string, wallet: string | null = null, more: Row = {}) => add('runs', { id, session_id, game_id: 'g', wallet, started_at: 1, ...more }),
    round: (id: string, kind: string, status = 'done') => add('rounds', { id, game_id: 'g', kind, rules: '{}', status, starts_at: 1, ends_at: 2, created_at: 1 }),
    match: (id: string, more: Row = {}) => add('matches', { id, game_id: 'g', version_n: 1, way: 'versus', kind: 'last', met: 'open', began_at: 1, created_at: 1, ...more }),
    over: (id: string, why = 'last') => d.prepare('UPDATE matches SET ended_at = 9, why = ?, receipt = ? WHERE id = ?').run(why, '{}', id),
    seat: (run_id: string, match_id: string) => add('seats', { run_id, match_id, holds: 1 }),
    sat: (...ids: string[]) => { for (const id of ids) d.prepare('UPDATE seats SET ms = 8 WHERE run_id = ?').run(id) },
    beat: (run_id: string, winner: string, loser: string, more: Row = {}) => add('beats', { run_id, game_id: 'g', winner, loser, loser_from: '1.x', day: 1, points: 1, ...more }),
    counts: (id: string) => d.prepare('UPDATE runs SET accepted = 1, ended_at = 9, score = 7 WHERE id = ?').run(id),
  }
}

/** Two people of game g who have met, and a few who have not: L came by a link, E plays another game, D another version. */
function people() {
  const o = open()
  o.game('g'); o.game('h')
  for (const [id, more] of [['sa', { room: 1 }], ['sb', { room: 1 }], ['sc', { room: 2 }], ['sd', { room: 2 }], ['sl', { room: 2 }], ['v2', { room: 1, version_n: 2 }], ['other', { room: 1, game_id: 'h' }], ['solo', { room: 0 }]] as [string, Row][]) o.session(id, more)
  for (const [id, s, w] of [['ra', 'sa', 'A'], ['rb', 'sb', 'B'], ['rc', 'sc', 'C'], ['rd', 'sd', 'B'], ['r2', 'v2', 'D'], ['rz', 'sa', 'A'], ['rl', 'sl', 'L'], ['r-solo', 'solo', 'A']] as const) o.run(id, s, w)
  o.run('rh', 'other', 'E', { game_id: 'h' })
  return o
}
/** The same after a match of A and B that has ended well. */
function played() {
  const o = people()
  o.match('m1'); o.seat('ra', 'm1'); o.seat('rb', 'm1'); o.over('m1'); o.sat('ra', 'rb'); o.counts('ra'); o.counts('rb')
  return o
}

describe('a run with others counts only by a receipt', () => {
  test('a run alone is as it always was', () => {
    const o = people()
    o.counts('r-solo'); o.sql('UPDATE sessions SET version_n = 2, last_seen = 9 WHERE id = ?', 'solo'); o.run('more', 'solo', 'A', { accepted: 1 })
    o.sql(`UPDATE runs SET started_at = 0 WHERE id = 'r-solo'`)
    expect(o.all('SELECT COUNT(*) n FROM runs WHERE accepted = 1')).toEqual([{ n: 2 }])
    // But it does not become one in a match.
    expect(() => o.sql(`UPDATE runs SET session_id = 'sa' WHERE id = 'r-solo'`)).toThrow(/stays with/)
  })
  test('no way around it', () => {
    const o = people()
    expect(() => o.run('x', 'sa', 'A', { accepted: 1 })).toThrow(/by its receipt/)
    expect(() => o.counts('ra')).toThrow(/by its receipt/)
    expect(() => o.sql(`INSERT OR REPLACE INTO runs(id, session_id, game_id, wallet, started_at, accepted) VALUES('ra','sa','g','A',1,1)`)).toThrow(/by its receipt/)
    expect(() => o.sql(`INSERT INTO runs(id, session_id, game_id, wallet, started_at) VALUES('ra','sa','g','A',1) ON CONFLICT(id) DO UPDATE SET accepted = 1`)).toThrow(/by its receipt/)
    expect(() => o.sql(`UPDATE sessions SET room = 0 WHERE id = 'sa'`)).toThrow(/what it is/)
    expect(() => o.sql(`UPDATE runs SET session_id = 'solo' WHERE id = 'ra'`)).toThrow(/stays with/)
    expect(() => o.sql(`UPDATE runs SET wallet = 'Z' WHERE id = 'ra'`)).toThrow(/stays with/)
    expect(() => o.sql(`UPDATE runs SET game_id = 'h' WHERE id = 'ra'`)).toThrow(/stays with/)
    expect(() => o.sql(`UPDATE runs SET started_at = 0 WHERE id = 'ra'`)).toThrow(/stays with/)
    o.match('m1'); o.seat('ra', 'm1'); o.seat('rb', 'm1')
    expect(() => o.counts('ra')).toThrow(/by its receipt/)
    // Over, but nobody has said how long this one played.
    o.over('m1'); o.sat('ra')
    expect(() => o.counts('rb')).toThrow(/by its receipt/)
    o.counts('ra')
    expect(o.all('SELECT id FROM runs WHERE accepted = 1')).toEqual([{ id: 'ra' }])
  })
  test('a match that the program no longer knows has no receipt, so nobody has played it', () => {
    const o = people()
    o.match('m1'); o.seat('ra', 'm1'); o.seat('rb', 'm1')
    o.sql(`UPDATE matches SET ended_at = 9, why = 'lost' WHERE id = 'm1'`); o.sat('ra', 'rb')
    expect(() => o.counts('ra')).toThrow(/by its receipt/)
  })
})

describe('who sits in a match', () => {
  test('only runs of this game and version that came the same way, each once', () => {
    const o = people()
    o.match('m1'); o.match('ml', { met: 'link' }); o.match('m2')
    expect(() => o.seat('rl', 'm1')).toThrow(/not in this match/)
    expect(() => o.seat('rz', 'ml')).toThrow(/not in this match/)
    expect(() => o.seat('r-solo', 'm1')).toThrow(/not in this match/)
    expect(() => o.seat('r2', 'm1')).toThrow(/not in this match/)
    expect(() => o.seat('rh', 'm1')).toThrow(/not in this match/)
    expect(() => o.seat('nobody', 'm1')).toThrow(/not in this match/)
    o.seat('ra', 'm1')
    expect(() => o.seat('ra', 'm2')).toThrow(/UNIQUE/)
    expect(() => o.match('m1')).toThrow(/UNIQUE/)
  })
  test('what was written about a match stays', () => {
    const o = played()
    expect(() => o.over('m1', 'done')).toThrow(/ends once/)
    expect(() => o.sql(`UPDATE seats SET ms = 999 WHERE run_id = 'ra'`)).toThrow(/written once/)
    for (const set of [`met = 'link'`, `way = 'team'`, `kind = 'fight'`, `began_at = 0`, `version_n = 2`, `game_id = 'h'`]) expect(() => o.sql(`UPDATE matches SET ${set} WHERE id = 'm1'`), set).toThrow(/written once/)
    o.match('m2')
    expect(() => o.sql(`UPDATE seats SET match_id = 'm2' WHERE run_id = 'ra'`)).toThrow(/written once/)
    expect(() => o.match('m3', { ended_at: 5 })).toThrow(/CHECK/)
    expect(() => o.match('m3', { way: 'duel' })).toThrow(/CHECK/)
  })
})

describe('who has beaten whom', () => {
  test('only two of the same open match, once, and for one point at most', () => {
    const o = played()
    expect(() => o.beat('ra', 'A', 'A')).toThrow(/CHECK|nobody was beaten/)
    expect(() => o.beat('ra', 'A', 'C')).toThrow(/nobody was beaten/)
    expect(() => o.beat('ra', 'C', 'B')).toThrow(/nobody was beaten/)
    expect(() => o.beat('ra', 'A', 'B', { game_id: 'h' })).toThrow(/nobody was beaten/)
    expect(() => o.beat('ra', 'A', 'B', { points: 10 })).toThrow(/CHECK/)
    o.beat('ra', 'A', 'B')
    expect(() => o.beat('ra', 'A', 'B')).toThrow(/UNIQUE/)
    expect(() => o.sql(`UPDATE beats SET loser = 'C' WHERE run_id = 'ra'`)).toThrow(/written once/)
  })
  test('not when the run does not count', () => {
    const o = people()
    o.match('m1'); o.seat('ra', 'm1'); o.seat('rb', 'm1'); o.over('m1'); o.sat('ra', 'rb')
    expect(() => o.beat('ra', 'A', 'B')).toThrow(/nobody was beaten/)
  })
  test.each([
    ['a team', 1, { way: 'team', kind: null }, 'done'], ['a match that we have cut off ourselves', 1, {}, 'restart'],
  ])('not among %s', (_, room, more, why) => {
    const o = people()
    o.session('se', { room }); o.run('re', 'se', 'E'); o.session('sf', { room }); o.run('rf', 'sf', 'F')
    o.match('m4', more as Row); o.seat('re', 'm4'); o.seat('rf', 'm4'); o.over('m4', why); o.sat('re', 'rf'); o.counts('re'); o.counts('rf')
    expect(() => o.beat('re', 'E', 'F')).toThrow(/nobody was beaten/)
  })
})

describe('a private lobby', () => {
  /** L alone in a private match of this sort that is over with a receipt. */
  const over = (more: Row = {}, o = people()) => { o.match('ml', { met: 'link', ...more }); o.seat('rl', 'ml'); o.seat('rc', 'ml'); o.over('ml', 'done'); o.sat('rl', 'rc'); return o }
  const WAYS: Row[] = [{}, { kind: 'race' }, { kind: 'fight' }, { kind: 'turns' }, { way: 'team', kind: null }]
  const hit = (o: ReturnType<typeof open>, ref: string, more: Row = {}) => o.add('rule_hits', { game_id: 'g', rule_id: 'r', wallet: 'L', ref, status: 'waiting', gives: '[]', text: 'x', day: 1, created_at: 1, ...more })

  test('no run in it ever counts, whatever is played there, so nobody is beaten there either', () => {
    for (const w of WAYS) {
      const o = over(w)
      expect(() => o.counts('rl')).toThrow(/private lobby/)
      expect(() => o.beat('rl', 'L', 'C')).toThrow(/nobody was beaten/)
      expect(o.all('SELECT COUNT(*) n FROM runs WHERE accepted = 1')).toEqual([{ n: 0 }])
    }
  })
  test('no rule gives anything for it, and one from a public match does', () => {
    const o = over(), give = (ref: string) => o.sql(`UPDATE rule_hits SET status = 'counted' WHERE ref = ?`, ref)
    hit(o, 'rl'); hit(o, 'won:rl')
    for (const ref of ['rl', 'won:rl']) expect(() => give(ref)).toThrow(/private lobby/)
    // Taking away always works.
    o.sql(`UPDATE rule_hits SET status = 'void' WHERE ref = 'rl'`)
    hit(o, 'ra', { wallet: 'A' }); hit(o, 'r-solo', { wallet: 'A' }); hit(o, 'streak:5'); hit(o, 'buy:x'); for (const ref of ['ra', 'r-solo', 'streak:5', 'buy:x']) give(ref)
  })
  test('what ran while the update came ends as it was told, and nothing that began later', () => {
    for (const [w, counted] of [[{ kind: 'race' }, true], [{ way: 'team', kind: null }, true], [{}, false], [{ kind: 'fight' }, false], [{ kind: 'race', began_at: 50 }, false]] as [Row, boolean][]) {
      const o = people(); o.sql(`UPDATE kv SET value = '50' WHERE key = 'private.since'`); over(w, o)
      if (counted) { o.counts('rl'); hit(o, 'rl'); o.sql(`UPDATE rule_hits SET status = 'counted' WHERE ref = 'rl'`) } else expect(() => o.counts('rl')).toThrow(/private lobby/)
    }
  })
  test('the moment of the update is written down once: now for a site with matches, never for one without', () => {
    const file = path.join(dir, 'since.db'), since = (o: ReturnType<typeof open>) => Number(o.all(`SELECT value FROM kv WHERE key = 'private.since'`)[0]!.value)
    const o = open(file); expect(since(o)).toBe(0)
    o.game('g'); o.match('m1'); o.sql(`DELETE FROM kv WHERE key = 'private.since'`); o.d.close()
    const now = Date.now(), a = open(file), at = since(a); a.d.close()
    expect(at - now).toBeGreaterThanOrEqual(60_000); expect(at - now).toBeLessThan(90_000)
    const b = open(file); expect(since(b)).toBe(at); b.d.close()
  })
})

describe('the prize of a match', () => {
  const reward = (o: ReturnType<typeof open>, wallet: string, id = 'm-m1-1') => o.add('rewards', { id, game_id: 'g', round: 'm-m1', pot: 'prizes', wallet, rank: 1, coin: '5', created_at: 1 })
  const pays = `UPDATE rounds SET status = 'paying' WHERE id = 'm-m1'`

  test('waits for the end of the match', () => {
    const o = people()
    o.match('m1'); o.seat('ra', 'm1'); o.seat('rb', 'm1'); o.round('m-m1', 'match', 'running')
    expect(() => o.sql(pays)).toThrow(/not over/)
    o.over('m1'); o.sql(pays)
  })
  test('is never paid for a team, for friends by link, or for a match that nobody knows', () => {
    for (const more of [{ way: 'team', kind: null }, { met: 'link' }] as Row[]) {
      const o = people()
      o.match('m1', more); o.over('m1'); o.round('m-m1', 'match', 'running')
      expect(() => o.sql(pays)).toThrow(/not over/)
    }
    const o = people()
    o.round('m-m1', 'match', 'running')
    expect(() => o.sql(pays)).toThrow(/not over/)
  })
  test('goes to whoever won, once', () => {
    const o = played()
    o.round('m-m1', 'match', 'running'); o.sql(pays)
    o.add('prize_seats', { match_id: 'm1', game_id: 'g', wallet: 'A', came: 'x', day: 1, won: 1 }); o.add('prize_seats', { match_id: 'm1', game_id: 'g', wallet: 'B', came: 'y', day: 1, won: 0 })
    expect(() => reward(o, 'B')).toThrow(/did not win/)
    expect(() => reward(o, 'C')).toThrow(/did not win/)
    reward(o, 'A')
    expect(() => reward(o, 'A')).toThrow(/UNIQUE/)
    expect(() => reward(o, 'A', 'm-m1-2')).toThrow(/UNIQUE/)
    // Contests, events and rules are paid as before.
    o.round('g-c-day', 'contest')
    o.add('rewards', { id: 'g-c-day-1', game_id: 'g', round: 'g-c-day', wallet: 'C', rank: 1, coin: '5', created_at: 1 })
  })
})

test('taking away always works: a wrong run is struck out, and an old receipt goes', () => {
  const o = played()
  o.beat('ra', 'A', 'B')
  o.sql(`UPDATE runs SET accepted = 0, reason = 'struck out' WHERE id = 'ra'`); o.sql(`DELETE FROM beats WHERE run_id = 'ra'`); o.sql(`UPDATE matches SET receipt = NULL WHERE id = 'm1'`)
  expect(() => o.counts('ra')).toThrow(/by its receipt/)
  expect(() => o.sql(`UPDATE matches SET receipt = '{}' WHERE id = 'm1'`)).toThrow(/ends once/)
})

test('a launch that nobody signed is forgotten, and a game that people have played is not', () => {
  const o = played()
  o.game('n')
  o.sql(`DELETE FROM games WHERE id = 'n'`)
  expect(() => o.sql(`DELETE FROM games WHERE id = 'g'`)).toThrow(/FOREIGN KEY/)
  // A match alone holds it too, without any run.
  o.game('m'); o.match('mm', { game_id: 'm' })
  expect(() => o.sql(`DELETE FROM games WHERE id = 'm'`)).toThrow(/FOREIGN KEY/)
})

// ---- A database from before -----------------------------------------------------------------

const NEW = ['beats', 'prize_seats', 'seats', 'matches']
/** What this update added is taken away again, so the file is one from before it, with rows in it. */
function before(file: string) {
  const o = open(file)
  o.game('g')
  o.session('old', { runs: 1 }); o.run('r-old', 'old', 'A', { accepted: 1, score: 5, ended_at: 2 })
  o.round('g-c-day-2026-12-01', 'contest'); o.add('rounds', { id: 'g-e-1', game_id: 'g', kind: 'event', rules: '{"name":"Boss"}', status: 'waiting', starts_at: 5, ends_at: 9, quote: '77', plan: '{}', took_coin: '3', settled_at: 8, capped: 1, beside: 1.5, passed: 2, created_at: 4 })
  o.add('versions', { game_id: 'g', n: 1, status: 'live', notes: 'first', created_at: 1 })
  o.add('rewards', { id: 'g-c-day-2026-12-01-1', game_id: 'g', round: 'g-c-day-2026-12-01', wallet: 'A', rank: 1, coin: '5', created_at: 1 })
  for (const { name } of o.all(`SELECT name FROM sqlite_schema WHERE type = 'trigger'`)) o.d.exec(`DROP TRIGGER ${name}`)
  for (const t of NEW) o.d.exec(`DROP TABLE ${t}`)
  o.d.exec('ALTER TABLE sessions DROP COLUMN room; ALTER TABLE versions DROP COLUMN rooms')
  const made = (o.all(`SELECT sql FROM sqlite_schema WHERE name = 'rounds'`)[0] as { sql: string }).sql
  const indexes = o.all(`SELECT sql FROM sqlite_schema WHERE type = 'index' AND tbl_name = 'rounds' AND sql IS NOT NULL`) as { sql: string }[]
  o.d.exec(made.replace('CREATE TABLE rounds', 'CREATE TABLE was').replace(`,'match')`, ')'))
  o.d.exec('INSERT INTO was SELECT * FROM rounds; DROP TABLE rounds; ALTER TABLE was RENAME TO rounds')
  for (const { sql } of indexes) o.d.exec(sql)
  expect(() => o.round('x', 'match')).toThrow(/CHECK/)
  const rows = Object.fromEntries(['games', 'sessions', 'runs', 'rounds', 'versions', 'rewards'].map((t) => [t, o.all(`SELECT * FROM ${t}`)]))
  const kept = o.all(`SELECT name, sql FROM sqlite_schema WHERE type = 'index' AND sql IS NOT NULL ORDER BY name`).filter((x) => !/^(seats|matches|prize_seats|beats)/.test(x.name as string))
  o.d.close()
  return { rows, kept }
}
function same(o: ReturnType<typeof open>, was: ReturnType<typeof before>) {
  const more: Record<string, Row> = { sessions: { room: 0 }, versions: { rooms: null } }
  for (const [t, rows] of Object.entries(was.rows)) expect(o.all(`SELECT * FROM ${t}`), t).toEqual(rows.map((r) => ({ ...r, ...more[t] })))
  expect(o.all(`SELECT name, sql FROM sqlite_schema WHERE type = 'index' AND sql IS NOT NULL ORDER BY name`)).toEqual(expect.arrayContaining(was.kept))
  expect(o.all('PRAGMA foreign_key_check')).toEqual([])
  expect(o.all('PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }])
  expect(o.all(`SELECT COUNT(*) n FROM sqlite_schema WHERE type = 'trigger'`)).toEqual([{ n: 21 }])
  o.round(`m-${Math.random()}`, 'match')
  expect(() => o.round('x', 'gift')).toThrow(/CHECK/)
  expect(() => o.sql(`UPDATE sessions SET room = 1 WHERE id = 'old'`)).toThrow(/what it is/)
}

describe('a database from before', () => {
  test('keeps every row and every index, also when it is opened again and again', () => {
    const file = path.join(dir, 'old.db'), was = before(file)
    for (let i = 0; i < 3; i++) {
      const o = open(file)
      o.sql(`DELETE FROM rounds WHERE kind = 'match'`)
      same(o, was)
      o.d.close()
    }
  })
  test('nothing is lost when the update is cut off after the rounds, or before the walls', () => {
    const file = path.join(dir, 'cut.db'), was = before(file)
    const o = open(file)
    for (const { name } of o.all(`SELECT name FROM sqlite_schema WHERE type = 'trigger'`)) o.d.exec(`DROP TRIGGER ${name}`)
    o.d.close()
    const again = open(file)
    same(again, was)
    again.d.close()
  })
  test('a table of rounds that somebody has changed by hand stops the start, and stays as it is', () => {
    const o = open()
    o.d.exec('DROP TABLE rounds')
    o.d.exec(`CREATE TABLE rounds (id TEXT PRIMARY KEY, game_id TEXT NOT NULL, kind TEXT, contest_id TEXT, status TEXT, starts_at INTEGER, ends_at INTEGER, settled_at INTEGER, passed INTEGER, capped INTEGER, took_quote TEXT, took_coin TEXT, beside REAL) STRICT`)
    o.sql(`INSERT INTO rounds(id, game_id) VALUES('mine', 'g')`)
    expect(() => migrate(o.d)).toThrow(/Nothing was changed/)
    expect(o.all('SELECT id FROM rounds')).toEqual([{ id: 'mine' }])
  })
  test('the website and the worker start in the same moment', { timeout: 60_000 }, async () => {
    const data = mkdtempSync(path.join(dir, 'both-')), file = path.join(data, 'ploot.db'), was = before(file)
    const code = `import('./src/lib/server/db.ts').then(({ db }) => { db(); console.log('open') })`
    const start = () => promisify(execFile)(process.execPath, ['--import', pathToFileURL(path.resolve('node_modules/tsx/dist/loader.mjs')).href, '-e', code], { env: { ...childEnv(), DATA_DIR: data, CHAIN_MODE: 'demo', AI_MODE: 'demo', SITE_URL: 'http://localhost:3101' } as unknown as NodeJS.ProcessEnv })
    for (const { stdout } of await Promise.all([start(), start(), start()])) expect(stdout).toContain('open')
    const o = open(file)
    same(o, was)
    o.d.close()
  })
})

describe('formats of a creator', () => {
  const NEW: [string, string][] = [['matches', 'format'], ['seats', 'side'], ['seats', 'party'], ['prize_seats', 'side'], ['prize_seats', 'party'], ['prize_seats', 'place']]
  test('a database from before opens, its matches stay as they were, and the release before goes on writing next to the new one', () => {
    const o = played()
    // As it was before: without the walls and the columns of today.
    for (const t of ['side_known', 'party_stays', 'side_stays', 'format_stays', 'format_ends', 'beat_rivals', 'prize_rivals']) o.d.exec(`DROP TRIGGER ${t}`)
    for (const [table, column] of NEW) o.d.exec(`ALTER TABLE ${table} DROP COLUMN ${column}`)
    o.beat('ra', 'A', 'B')
    const before = o.all('SELECT * FROM matches'), seats = o.all('SELECT * FROM seats')
    o.d.exec(SCHEMA); migrate(o.d); migrate(o.d)
    expect(o.all('SELECT * FROM matches')).toEqual(before.map((m) => ({ ...m, format: null })))
    expect(o.all('SELECT * FROM seats')).toEqual(seats.map((s) => ({ ...s, side: null, party: null })))
    // It knows nothing of the new columns, and all it does still works: a match, its seats, the end, a win and a prize.
    o.session('sx', { room: 1 }); o.session('sy', { room: 1 }); o.run('rx', 'sx', 'X'); o.run('ry', 'sy', 'Y')
    o.match('m2'); o.seat('rx', 'm2'); o.seat('ry', 'm2'); o.over('m2'); o.sat('rx', 'ry'); o.counts('rx'); o.counts('ry'); o.beat('rx', 'X', 'Y')
    o.round('m-m2', 'match', 'running')
    for (const w of ['X', 'Y']) o.add('prize_seats', { match_id: 'm2', game_id: 'g', wallet: w, came: `1.${w}`, day: 1 })
    o.sql(`UPDATE prize_seats SET won = CASE wallet WHEN 'X' THEN 1 ELSE 0 END WHERE match_id = 'm2'`)
    o.sql(`UPDATE rounds SET status = 'paying' WHERE id = 'm-m2'`)
    o.add('rewards', { id: 'w', game_id: 'g', round: 'm-m2', wallet: 'X', rank: 1, coin: '1', created_at: 1 })
    expect(() => o.add('rewards', { id: 'l', game_id: 'g', round: 'm-m2', wallet: 'Y', rank: 1, coin: '1', created_at: 1 })).toThrow(/did not win/)
  })
})
