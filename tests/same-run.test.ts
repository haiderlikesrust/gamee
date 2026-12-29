import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import type { SameTest } from '../src/lib/server/ai/same'
import { ECONOMY, FakeRouter, sandbox } from './builder-helpers'

// A build whose runs do not come out the same twice can go live, but the AI hears of it at once, it becomes a bug, and
// saying "fixed" is not enough. The browser is replaced here. scripts/again-check.ts and the playtest itself use a real one.

sandbox({ DEMO_AI_LIMIT_USD: '1000' })
const pt = vi.hoisted(() => ({ again: undefined as unknown, asked: [] as unknown[] }))
vi.mock('../src/lib/server/ai/stage', async (original) => ({ ...(await original<typeof import('../src/lib/server/ai/stage')>()), requirePlaytest: async () => {} }))
vi.mock('../src/lib/server/ai/playtest', async (original) => ({
  ...(await original<typeof import('../src/lib/server/ai/playtest')>()),
  playtest: async (_id: string, _dir: string, o: { twice?: boolean } = {}) => {
    pt.asked.push(o.twice)
    return { screenshot: null, report: { ok: true, reasons: [], readyMs: 500, runStarted: true, runsEnded: 1, bestScore: 0, errors: [], blocked: [], blank: false, fps: { average: 50, low: 40 }, software: false, drawCalls: 20, triangles: 900, stands: [], moments: [], rules: [], waiting: [], browser: 'test', durationMs: 1, ...(o.twice && { again: pt.again }) } }
  },
}))

const D = await import('../src/lib/server/db')
const L = await import('../src/lib/server/ledger')
const O = await import('../src/lib/server/ai/openrouter')
const V = await import('../src/lib/server/ai/versions')
const J = await import('../src/lib/server/ai/jobs')
const { runJob } = await import('../src/lib/server/ai/builder')
const { scheduleFix, autofixSweep } = await import('../src/lib/server/ai/scheduler')
const { baseHash, noteBase } = await import('../src/lib/server/ai/base-state')
const { byHandIn, describeSame, NOT_SAME } = await import('../src/lib/server/ai/same')

const router = new FakeRouter()
beforeAll(() => router.start())
afterAll(() => router.stop())
beforeEach(() => { router.chats = []; router.replies = []; pt.again = undefined; pt.asked = []; O.useFakeOpenRouter(router.url) })

const OFF: SameTest = { same: false, runs: 4, other: 3, why: 'The score was 120, and 90 the second time. They went apart after about 4 seconds of play.' }
const SAME: SameTest = { same: true, runs: 2, other: 0 }
let count = 0
async function newGame() {
  const id = `twice${++count}`
  D.run(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, cover, higgsfield, economy, creator, treasury, target_usd, created_at, launched_at)
         VALUES(?,?,'live','A calm shooter in the snow','fps','claude','Frost Line','FROST','Hold the line in the snow.','/uploads/logo.webp','/uploads/cover.webp',0,?,'creator','treasury',100000000,?,?)`, id, id, JSON.stringify(ECONOMY), Date.now(), Date.now())
  expect(await V.publishTemplate(D.get('SELECT * FROM games WHERE id = ?', id)!)).toBe(1)
  L.post({ gameId: id, account: 'ops', kind: 'ops_fee', usd: 60_000_000, ref: `fee-${id}` })
  return id
}
const bug = (g: string) => D.get<{ id: string; status: string; attempts: number; fixed_in: number | null; version_n: number; detail: string }>('SELECT id, status, attempts, fixed_in, version_n, detail FROM bugs WHERE game_id = ? AND message = ?', g, NOT_SAME)
const reportOf = (g: string, n: number) => D.get<{ playtest: string | null }>('SELECT playtest FROM versions WHERE game_id = ? AND n = ?', g, n)!.playtest
let files = 0
const change = () => router.tools([['write_file', { path: `a${++files}.js`, content: `export const a = ${files}\n` }]])
const milestone = (g: string) => J.createJob({ gameId: g, kind: 'milestone', milestone: 'core', budget: 9_000_000 })!
/** It hears of it once, and says then that this is all it can do. */
const twiceDone = () => [router.tools([['finish', { notes: 'A small change for players.' }]]), router.tools([['finish', { notes: 'A small change for players.' }]])]
const said = () => JSON.stringify(router.chats.at(-1)!.body.messages)

test('it goes live, the AI is told what to look for, and it is a bug that a fix is ordered for', async () => {
  const g = await newGame()
  pt.again = OFF
  router.replies = [router.tools([['write_file', { path: 'a.js', content: 'export const a = 1\n' }], ['playtest', {}]]), ...twiceDone()]
  await runJob(milestone(g))
  expect(said()).toContain('THE SAME RUN TWICE: no. The score was 120, and 90 the second time.')
  // The test in the middle did not look at it.
  expect(pt.asked).toEqual([false, true])
  expect(JSON.stringify(router.chats[1]!.body.messages)).not.toContain('THE SAME RUN TWICE')
  expect(D.get('SELECT version_n FROM games WHERE id = ?', g)).toEqual({ version_n: 2 })
  expect([byHandIn(reportOf(g, 2)), byHandIn(reportOf(g, 1))]).toEqual([true, false])
  expect(bug(g)).toMatchObject({ status: 'open', attempts: 0, version_n: 2, detail: expect.stringContaining(OFF.why!) })
  const id = scheduleFix(D.get('SELECT * FROM games WHERE id = ?', g)!)
  expect(JSON.parse(J.jobById(id!)!.instructions!)).toEqual({ bugs: [bug(g)!.id] })
})
test('saying it is fixed does not close it, and after three tries nobody pays for more', async () => {
  const g = await newGame()
  pt.again = OFF
  router.replies = [change(), ...twiceDone()]
  await runJob(milestone(g))
  const { id } = bug(g)!
  for (const tries of [1, 2, 3]) {
    const job = scheduleFix(D.get('SELECT * FROM games WHERE id = ?', g)!)
    expect(job, `try ${tries}`).toBeTruthy()
    router.replies = [change(), router.tools([['finish', { notes: 'Runs are the same now.', fixed_bugs: [id] }]]), ...Array.from({ length: 6 }, () => router.tools([], { text: 'I am sure it is.' }))]
    await runJob(job!)
    expect(J.jobById(job!)!.status).toBe('failed')
    expect(JSON.stringify(router.chats.flatMap((c) => c.body.messages))).toContain('Not accepted. THE SAME RUN TWICE')
    expect(bug(g)).toMatchObject({ attempts: tries, status: tries < 3 ? 'open' : 'ignored' })
  }
  expect(scheduleFix(D.get('SELECT * FROM games WHERE id = ?', g)!)).toBeNull()
  // The next version still has it. That is no new bug, and it orders nothing.
  router.replies = [change(), ...twiceDone()]
  await runJob(milestone(g))
  expect(bug(g)!.status).toBe('ignored')
  expect(byHandIn(reportOf(g, D.get<{ n: number }>('SELECT version_n n FROM games WHERE id = ?', g)!.n))).toBe(true)
})
test('a version that comes out the same closes it, whoever built it', async () => {
  const g = await newGame()
  pt.again = OFF
  router.replies = [change(), ...twiceDone()]
  await runJob(milestone(g))
  pt.again = SAME
  router.replies = [change(), router.tools([['finish', { notes: 'Another change for players.' }]])]
  await runJob(milestone(g))
  expect(bug(g)).toMatchObject({ status: 'fixed', fixed_in: 3 })
  expect(byHandIn(reportOf(g, 3))).toBe(false)
})
test('the regular check of a live game does not play it twice', async () => {
  const g = await newGame()
  D.run('UPDATE games SET last_autofix_at = 1 WHERE id = ?', g)
  pt.asked = []
  await autofixSweep()
  expect(pt.asked.length).toBeGreaterThan(0)
  expect(pt.asked.every((x) => !x)).toBe(true)
})
test('version 1 takes the answer from the check of the starting games, as long as it was about the same files', async () => {
  const dir = V.templateDir('fps')
  noteBase('fps', { hash: baseHash(dir, 'soft'), state: 'opened', again: OFF })
  expect(byHandIn(reportOf(await newGame(), 1))).toBe(true)
  noteBase('fps', { hash: 'older', state: 'opened', again: OFF })
  expect(reportOf(await newGame(), 1)).toBeNull()
})
test('what nobody could find out is not held against a game', () => {
  expect([undefined, null, '', '{', 'null', '{"ok":true}', JSON.stringify({ again: { same: null } }), JSON.stringify({ again: SAME })].map(byHandIn)).toEqual(Array(8).fill(false))
  expect(byHandIn(JSON.stringify({ again: OFF }))).toBe(true)
  expect([undefined, SAME, { same: null, runs: 0, other: 0 }].map(describeSame)).toEqual([null, null, null])
})
