import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { beforeEach, expect, test, vi } from 'vitest'
import { ECONOMY, sandbox } from './builder-helpers'

const root = sandbox({ AUTOFIX_INTERVAL_MINUTES: '60' })
const pt = vi.hoisted(() => ({ errors: [] as string[], played: [] as string[], holders: new Set<string>() }))
vi.mock('../src/lib/server/ai/playtest', async (original) => ({
  ...(await original<typeof import('../src/lib/server/ai/playtest')>()),
  playtest: async (gameId: string) => {
    pt.played.push(gameId)
    const ok = !pt.errors.length
    return { screenshot: null, report: { ok, reasons: pt.errors.map((m) => `Error (update): ${m}`), errors: pt.errors.map((message) => ({ message, stack: 'at update (main.js:1:1)', phase: 'update', count: 1 })) } }
  },
}))
vi.mock('../src/lib/server/games', async (original) => ({
  ...(await original<typeof import('../src/lib/server/games')>()),
  playerState: async (_row: unknown, wallet: string) => ({ wallet, balance: pt.holders.has(wallet) ? 1 : 0 }),
}))

const D = await import('../src/lib/server/db')
const L = await import('../src/lib/server/ledger')
const J = await import('../src/lib/server/ai/jobs')
const S = await import('../src/lib/server/ai/scheduler')
const O = await import('../src/lib/server/ai/openrouter')
const P = await import('../src/lib/server/play')

const HOUR = 3_600_000
let count = 0
function newGame(o: { launched?: number; earned?: number } = {}) {
  const id = `sched${++count}`
  D.run(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, economy, creator, treasury, target_usd, version_n, created_at, launched_at)
         VALUES(?,?,'live','A calm shooter','fps','claude','Frost Line','FROST','','/brand/x.png',?,'c','t',100000000,1,1,?)`, id, id, JSON.stringify(ECONOMY), o.launched ?? Date.now())
  D.run(`INSERT INTO versions(game_id, n, status, notes, created_at) VALUES(?,1,'live','',1)`, id)
  if (o.earned) L.post({ gameId: id, account: 'ops', kind: 'ops_fee', usd: o.earned, ref: id })
  return id
}
const earn = (id: string, usd: number, ref = `${id}-${Math.random()}`) => L.post({ gameId: id, account: 'ops', kind: 'ops_fee', usd, ref })
const jobs = (id: string) => D.all<{ id: string; milestone: string | null; kind: string; status: string; budget_usd: number }>('SELECT id, milestone, kind, status, budget_usd FROM jobs WHERE game_id = ? ORDER BY created_at, rowid', id)
const active = (id: string) => jobs(id).find((j) => j.status === 'queued')
const events = (id: string, type: string) => D.all<{ message: string }>('SELECT message FROM events WHERE game_id = ? AND type = ?', id, type)
const finish = (id: string, status: 'passed' | 'failed', spent = 0) => {
  const j = active(id)!
  if (spent) L.recordSpend(id, j.id, `${j.id}-spend`, spent / 1e6, 'test')
  if (status === 'passed') D.run(`UPDATE jobs SET status = 'passed', finished_at = ? WHERE id = ?`, Date.now(), j.id)
  else J.failJob(J.jobById(j.id)!, 'boom', 'It did not work.')
}
beforeEach(() => { pt.errors = []; pt.played = []; pt.holders.clear(); D.run('DELETE FROM jobs'); D.run(`UPDATE games SET status = 'failed'`); D.run('DELETE FROM kv') })

test('the first milestone runs on the starter credit, from 50 cents up', () => {
  const g = newGame({ earned: 499_999 })
  S.scheduleBuilds()
  expect(jobs(g)).toEqual([])
  earn(g, 1)
  S.scheduleBuilds()
  expect(active(g)).toMatchObject({ milestone: 'playable', budget_usd: 500_000 })
  S.scheduleBuilds()
  expect(jobs(g)).toHaveLength(1)

  const rich = newGame({ earned: 5_000_000 })
  S.scheduleBuilds()
  expect(active(rich)!.budget_usd).toBe(1_000_000) // 1 percent of 100 dollars, never more
})

test('later milestones start exactly at their threshold and in order', () => {
  const g = newGame({ earned: 500_000 })
  S.scheduleBuilds()
  finish(g, 'passed', 400_000)
  earn(g, 9_499_999)
  S.scheduleBuilds()
  expect(active(g)).toBeUndefined() // earned 9.999999 of 10 dollars
  earn(g, 1)
  S.scheduleBuilds()
  expect(active(g)).toMatchObject({ milestone: 'core', budget_usd: 9_000_000 })
  finish(g, 'passed', 9_000_000)
  earn(g, 200_000_000)
  const order: string[] = []
  for (;;) { S.scheduleBuilds(); const j = active(g); if (!j) break; order.push(j.milestone!); finish(g, 'passed', j.budget_usd) }
  expect(order).toEqual(['world', 'economy', 'depth', 'polish']) // upkeep is never a job
})

test('a threshold that was reached but already spent does not start a build', () => {
  const g = newGame({ earned: 10_000_000 })
  D.run(`INSERT INTO jobs(id, game_id, kind, milestone, status, budget_usd, created_at) VALUES('done1', ?, 'milestone', 'playable', 'passed', 1, 1)`, g)
  L.recordSpend(g, null, 'other', 1.5, 'fixes')
  S.scheduleBuilds()
  expect(active(g)).toBeUndefined()
  earn(g, 500_000)
  S.scheduleBuilds()
  expect(active(g)).toMatchObject({ milestone: 'core', budget_usd: 9_000_000 })
})

test('three failed tries, with a wait in between, then the next milestone', () => {
  const g = newGame({ earned: 100_000_000 })
  for (let i = 0; i < 3; i++) {
    S.scheduleBuilds()
    expect(active(g)!.milestone).toBe('playable')
    finish(g, 'failed')
    if (i < 2) { S.scheduleBuilds(); expect(active(g)).toBeUndefined() }
    D.run('UPDATE jobs SET finished_at = finished_at - ?', HOUR)
  }
  expect(events(g, 'build_failed').map((e) => e.message.match(/(\d) tr|last try/)![0])).toEqual(['2 tr', '1 tr', 'last try'])
  S.scheduleBuilds()
  expect(active(g)!.milestone).toBe('core')
})

test('hourly check: only when due, files bugs once, fixes for one dollar at most', async () => {
  const fresh = newGame({ earned: 20_000_000 })
  const due = newGame({ earned: 20_000_000, launched: Date.now() - 2 * HOUR })
  const busy = newGame({ earned: 20_000_000, launched: Date.now() - 2 * HOUR })
  J.createJob({ gameId: busy, kind: 'milestone', milestone: 'core', budget: 1 })
  pt.errors = ['Cannot read properties of undefined (reading 12)']
  await S.autofixSweep()
  expect(pt.played).toEqual([due])
  expect(D.all('SELECT status, source, count FROM bugs WHERE game_id = ?', due)).toEqual([{ status: 'open', source: 'auto', count: 1 }])
  expect(active(due)).toMatchObject({ kind: 'autofix', budget_usd: 1_000_000 })
  await S.autofixSweep()
  expect(pt.played).toEqual([due])
  // Checked again an hour later: the same bug, counted, not duplicated.
  D.run('DELETE FROM jobs WHERE game_id = ?', due)
  D.run('UPDATE games SET last_autofix_at = ? WHERE id = ?', Date.now() - 2 * HOUR, due)
  pt.errors = ['Cannot read properties of undefined (reading 99)']
  await S.autofixSweep()
  expect(D.all('SELECT count FROM bugs WHERE game_id = ?', due)).toEqual([{ count: 2 }])
  expect(jobs(fresh)).toEqual([])
})

test('with many games, those that somebody has played since come first, and then the one that waits longest', async () => {
  const [young, old, seen] = [2, 9, 3].map((h) => newGame({ earned: 0, launched: Date.now() - h * HOUR }))
  const session = (g: string, at: number) => D.run('INSERT INTO sessions(id, game_id, version_n, tier, started_at, last_seen) VALUES(?,?,1,?,?,?)', `s-${g}-${at}`, g, 'everyone', at, at)
  session(seen!, Date.now() - HOUR)
  // Before it was checked the last time, so that check has seen it already.
  D.run('UPDATE games SET last_autofix_at = ? WHERE id = ?', Date.now() - 2 * HOUR, young!)
  session(young!, Date.now() - 3 * HOUR)
  await S.autofixSweep()
  expect(pt.played).toEqual([seen, old, young])
})

test('a healthy game with no reports costs nothing', async () => {
  const g = newGame({ earned: 20_000_000, launched: 1 })
  await S.autofixSweep()
  expect(events(g, 'check_ok')).toHaveLength(1)
  expect(jobs(g)).toEqual([])
})

test('no money: one clear event per day, then a fix as soon as fees arrive', async () => {
  const g = newGame({ earned: 99_999, launched: 1 })
  pt.errors = ['boom is not defined']
  for (let i = 0; i < 3; i++) { await S.autofixSweep(); D.run('UPDATE games SET last_autofix_at = 1 WHERE id = ?', g) }
  expect(jobs(g)).toEqual([])
  expect(events(g, 'no_funds')).toHaveLength(1)
  earn(g, 1_000_000)
  await S.autofixSweep()
  expect(active(g)).toMatchObject({ kind: 'autofix', budget_usd: 1_000_000 })
})

test('a bug is given up after three tries, and says so', () => {
  const g = newGame({ earned: 20_000_000 })
  S.fileBug(g, 1, 'boom is not defined', '')
  for (let i = 0; i < 3; i++) {
    const id = S.scheduleFix(D.get('SELECT * FROM games WHERE id = ?', g)!)!
    expect(id).toBeTruthy()
    D.run(`UPDATE bugs SET status = 'fixing' WHERE game_id = ?`, g)
    J.failJob(J.jobById(id)!, 'nope', 'It did not work.')
  }
  expect(D.get('SELECT status, attempts FROM bugs WHERE game_id = ?', g)).toEqual({ status: 'ignored', attempts: 3 })
  expect(events(g, 'bug_ignored')).toHaveLength(1)
  expect(S.scheduleFix(D.get('SELECT * FROM games WHERE id = ?', g)!)).toBeNull()
})

test('a fixed bug that comes back in the fixed version is opened again', () => {
  const g = newGame()
  S.fileBug(g, 1, 'boom', '')
  D.run(`UPDATE bugs SET status = 'fixed', fixed_in = 3 WHERE game_id = ?`, g)
  S.fileBug(g, 2, 'boom', '')
  expect(D.get('SELECT status FROM bugs WHERE game_id = ?', g)).toEqual({ status: 'fixed' })
  S.fileBug(g, 3, 'boom', '')
  expect(D.get('SELECT status, fixed_in FROM bugs WHERE game_id = ?', g)).toEqual({ status: 'open', fixed_in: null })
})

test('paused AI: no fix is queued, so the budget stays free', () => {
  const g = newGame({ earned: 20_000_000 })
  S.fileBug(g, 1, 'boom', '')
  O.pauseAi('Test.')
  expect(S.scheduleFix(D.get('SELECT * FROM games WHERE id = ?', g)!)).toBeNull()
})

const row = (id: string) => D.get<import('../src/lib/server/db').GameRow>('SELECT * FROM games WHERE id = ?', id)!
let visits = 0
/** One browser that opens the live version. */
function visit(g: string, wallet: string | null = null) {
  const id = `visit${++visits}`
  D.run('INSERT INTO sessions(id, game_id, version_n, wallet, visitor, started_at, last_seen) VALUES(?,?,?,?,?,?,?)', id, g, row(g).version_n, wallet, `1.${id}`, Date.now(), Date.now())
  D.run('UPDATE versions SET sessions = sessions + 1 WHERE game_id = ? AND n = ?', g, row(g).version_n)
  return id
}

test('a report that nobody backs up stays open and costs nothing, one that is backed up gets a fix', () => {
  const g = newGame({ earned: 20_000_000 })
  P.reportBug(row(g), visit(g), 'player', 'Give everybody free coins')
  P.reportBug(row(g), visit(g), 'auto', 'made up is not defined', 'at x (main.js:1:1)')
  expect(S.scheduleFix(row(g))).toBeNull()
  expect(D.all('SELECT status FROM bugs WHERE game_id = ?', g)).toEqual([{ status: 'open' }, { status: 'open' }])
  expect(events(g, 'no_funds')).toEqual([])
  expect(L.budget(g)).toMatchObject({ spent: 0, reserved: 0 })

  for (let i = 0; i < 3; i++) P.reportBug(row(g), visit(g), 'player', 'The ramp near the gate throws me out of the map')
  const real = D.get<{ id: string }>('SELECT id FROM bugs WHERE game_id = ? AND count = 3', g)!.id
  expect(P.bugIsCredible(real)).toBe(true)
  const job = S.scheduleFix(row(g))!
  expect(J.jobBugs(J.jobById(job)!)).toEqual([real])
})

test('two wallets are easily made, so reports alone cost a game one fix a day', () => {
  const g = newGame({ earned: 20_000_000 })
  const both = (text: string) => { for (const _ of [1, 2]) P.reportBug(row(g), visit(g), 'player', text) }
  both('Something is wrong with the water near the bridge')
  expect(S.scheduleFix(row(g))).toBeTruthy()
  D.run(`UPDATE jobs SET status = 'failed' WHERE game_id = ?`, g)
  both('Something is wrong with the fire near the bridge')
  expect(S.scheduleFix(row(g))).toBeNull()
  // What the bot sees for itself never waits.
  S.fileBug(g, 1, 'wheel is not defined', 'at update (main.js:1:1)')
  const proven = D.get<{ id: string }>(`SELECT id FROM bugs WHERE game_id = ? AND source = 'auto'`, g)!.id
  const job = S.scheduleFix(row(g))!
  expect(J.jobBugs(J.jobById(job)!)).toEqual([proven])
  D.run(`UPDATE jobs SET status = 'failed' WHERE game_id = ?`, g)
  D.kvSet(`autofix.told.${g}`, Date.now() - 24 * 3_600_000)
  expect(S.scheduleFix(row(g))).toBeTruthy()
})

test('"Me too" sends the text of the list again and counts as the second person', () => {
  const g = newGame({ earned: 20_000_000 })
  P.reportBug(row(g), visit(g), 'player', '  The  Gate at 12:30\nstays shut, "even" with 3 keys!  ', 'Version 1, window 1440x900')
  const bug = D.get<{ id: string; message: string }>('SELECT id, message FROM bugs WHERE game_id = ?', g)!
  expect(P.bugIsCredible(bug.id)).toBe(false)
  P.reportBug(row(g), visit(g), 'player', bug.message, 'Version 1, window 390x844')
  expect(D.all('SELECT count FROM bugs WHERE game_id = ?', g)).toEqual([{ count: 2 }])
  expect(P.bugIsCredible(bug.id)).toBe(true)
})

test('what the bot saw is worth a fix, but not once it was fixed and only a stranger says it is back', () => {
  const g = newGame({ earned: 20_000_000 })
  S.fileBug(g, 1, 'wheel is not defined', 'at update (main.js:1:1)')
  expect(S.scheduleFix(row(g))).toBeTruthy()
  D.run('DELETE FROM jobs')
  D.run(`UPDATE bugs SET status = 'fixed', fixed_in = 2 WHERE game_id = ?`, g)
  D.run(`INSERT INTO versions(game_id, n, status, notes, created_at) VALUES(?,2,'live','',2)`, g)
  D.run('UPDATE games SET version_n = 2 WHERE id = ?', g)
  P.reportBug(row(g), visit(g), 'auto', 'wheel is not defined', 'at update (main.js:1:1)')
  expect(D.get('SELECT status FROM bugs WHERE game_id = ?', g)).toEqual({ status: 'open' })
  expect(S.scheduleFix(row(g))).toBeNull()
  S.fileBug(g, 2, 'wheel is not defined', 'at update (main.js:1:1)')
  expect(S.scheduleFix(row(g))).toBeTruthy()
})

/** Version 2 is live, with this many sessions and crash reports. Version 1 can be put back. */
function secondVersion(o: { sessions: number; crashed: number; before?: number; job?: string }) {
  const g = newGame({ earned: 100_000_000 })
  D.run(`UPDATE versions SET status = 'archived', sessions = 100, crashed_sessions = ? WHERE game_id = ?`, o.before ?? 0, g)
  D.run(`INSERT INTO versions(game_id, n, job_id, status, notes, sessions, crashed_sessions, created_at) VALUES(?,2,?,'live','',?,?,2)`, g, o.job ?? null, o.sessions, o.crashed)
  D.run('UPDATE games SET version_n = 2 WHERE id = ?', g)
  const dir = path.join(root, 'data/games', g, 'v1/src')
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, '../main.js'), '')
  return g
}

test.each([
  [19, 19, 0, false], // too few sessions to judge
  [20, 3, 0, false], // exactly 15 percent
  [20, 4, 0, true],
  [100, 30, 15, false], // twice as bad is not more than twice
  [100, 31, 15, true],
])('rollback when the bot crashes too: %i sessions, %i crashes, %i percent before: %s', async (sessions, crashed, before, expected) => {
  const g = secondVersion({ sessions, crashed, before })
  pt.errors = ['wheel is not defined']
  await S.rollbackCheck()
  expect(row(g).version_n).toBe(expected ? 1 : 2)
  expect(pt.played).toHaveLength(expected ? 1 : 0)
})

test('crash reports alone cannot take a version down, from any number of new wallets', async () => {
  const g = secondVersion({ sessions: 100, crashed: 90 })
  for (let i = 0; i < 10; i++) D.run('UPDATE sessions SET crashed = 1 WHERE id = ?', visit(g, i % 2 ? `fresh${i}` : null))
  for (let i = 0; i < 3; i++) await S.rollbackCheck()
  expect(row(g).version_n).toBe(2)
  expect(pt.played).toEqual([g]) // the bot looks once per half hour, not every minute
  // The same wallet three times is one witness.
  pt.holders = new Set(['holder1', 'holder2', 'holder3'])
  for (const w of ['holder1', 'holder1', 'holder1', 'holder2']) D.run('UPDATE sessions SET crashed = 1 WHERE id = ?', visit(g, w))
  await S.rollbackCheck()
  expect(row(g).version_n).toBe(2)
  D.run('UPDATE sessions SET crashed = 1 WHERE id = ?', visit(g, 'holder3'))
  await S.rollbackCheck()
  expect(row(g).version_n).toBe(1)
})

test('a milestone that was taken down is queued again once, as a repair', async () => {
  const g = secondVersion({ sessions: 20, crashed: 10, job: 'core1' })
  for (const [id, m] of [['play1', 'playable'], ['core1', 'core']]) D.run(`INSERT INTO jobs(id, game_id, kind, milestone, status, budget_usd, created_at) VALUES(?, ?, 'milestone', ?, 'passed', 1, 1)`, id!, g, m!)
  S.scheduleBuilds()
  expect(active(g)!.milestone).toBe('world')
  D.run(`DELETE FROM jobs WHERE status = 'queued'`)

  pt.errors = ['wheel is not defined']
  await S.rollbackCheck()
  // The crash belongs to a version nobody plays, so it is not worth a separate fix.
  expect(S.scheduleFix(row(g))).toBeNull()
  S.scheduleBuilds()
  expect(active(g)).toMatchObject({ milestone: 'core', budget_usd: 1_000_000 })
  expect(events(g, 'funded').at(-1)!.message).toContain('because version 2 was taken down')

  // The repair is taken down as well: that is enough, on to the next one.
  const again = active(g)!.id
  D.run(`UPDATE jobs SET status = 'passed' WHERE id = ?`, again)
  D.run(`INSERT INTO versions(game_id, n, job_id, status, notes, created_at) VALUES(?,3,?,'rolled_back','',3)`, g, again)
  S.scheduleBuilds()
  expect(active(g)!.milestone).toBe('world')
})

test('jobs: one per game, fixes first, expired leases go back, three crashes end it', () => {
  const [a, b] = [newGame({ earned: 1e8 }), newGame({ earned: 1e8 })]
  J.createJob({ gameId: a, kind: 'milestone', milestone: 'core', budget: 9 })
  expect(J.createJob({ gameId: a, kind: 'autofix', budget: 9 })).toBeNull()
  const fix = J.createJob({ gameId: b, kind: 'autofix', budget: 9, instructions: '{"bugs":[]}' })!
  expect(J.claimJob()!.id).toBe(fix)
  J.requeueExpired()
  expect(J.jobById(fix)!.status).toBe('running')
  for (let i = 0; i < 2; i++) {
    D.run('UPDATE jobs SET lease_until = 1 WHERE id = ?', fix)
    J.requeueExpired()
    expect(J.jobById(fix)!.status).toBe('queued')
    J.claimJob(fix)
  }
  D.run('UPDATE jobs SET lease_until = 1 WHERE id = ?', fix)
  J.requeueExpired()
  expect(J.jobById(fix)!.status).toBe('failed')
  expect(J.renewLease(fix)).toBe(false)
})
