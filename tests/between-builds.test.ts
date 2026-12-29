import { existsSync } from 'node:fs'
import path from 'node:path'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import sharp from 'sharp'
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Brief } from '../src/lib/brief'
import { settingsSchema } from '../src/lib/types'
import { ECONOMY, FakeRouter, sandbox } from './builder-helpers'

// A version is taken down: what the repair costs, what comes first, what the page says, and what becomes of a build that was going.

sandbox({ DEMO_AI_LIMIT_USD: '1000' })
const pt = vi.hoisted(() => ({ shot: Buffer.alloc(0), ok: true }))
vi.mock('../src/lib/server/ai/stage', async (o) => ({ ...(await o<object>()), requirePlaytest: async () => {} }))
vi.mock('../src/lib/server/ai/playtest', async (o) => ({
  ...(await o<object>()),
  playtest: async () => ({ screenshot: pt.shot, report: { ok: pt.ok, reasons: pt.ok ? [] : ['Error (1x): wheel is not defined'], readyMs: 500, runStarted: true, runsEnded: 0, bestScore: 0, errors: pt.ok ? [] : [{ message: 'wheel is not defined', stack: '', count: 1 }], blocked: [], blank: false, fps: { average: 50, low: 40 }, drawCalls: 20, triangles: 900, stands: [], moments: [], rules: [], waiting: [], browser: 't', durationMs: 1, again: { same: true, runs: 1, other: 0 } } }),
}))
const D = await import('../src/lib/server/db')
const L = await import('../src/lib/server/ledger')
const O = await import('../src/lib/server/ai/openrouter')
const V = await import('../src/lib/server/ai/versions')
const J = await import('../src/lib/server/ai/jobs')
const S = await import('../src/lib/server/ai/scheduler')
const B = await import('../src/lib/server/brief')
const C = await import('../src/lib/server/creator')
const G = await import('../src/lib/server/games')
const { runJob } = await import('../src/lib/server/ai/builder')
const { doing, Steps } = await import('../src/components/game/build-steps')

const router = new FakeRouter()
beforeAll(async () => { await router.start(); pt.shot = await sharp({ create: { width: 96, height: 54, channels: 3, background: '#224466' } }).jpeg().toBuffer() })
afterAll(() => router.stop())
beforeEach(() => { pt.ok = true; router.chats = []; router.replies = []; O.useFakeOpenRouter(router.url); D.run(`UPDATE games SET status = 'failed'`) })

const BRIEF: Brief = { game: 'A shooter in an old mall.', must: [{ id: 'm1', text: 'The lamps flicker.', step: 'playable' }, { id: 'm2', text: 'The last wave has a giant rat.', step: 'core' }], never: [], not: [], coins: [] }
let n = 0
async function make(earned: number) {
  const id = `b${++n}`
  D.run(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, cover, economy, settings, creator, treasury, target_usd, created_at, launched_at, last_autofix_at) VALUES(?,?,'live','A shooter in an old mall','fps','claude','Mall Watch','MALL','','/x.webp','/x.webp',?,?,'creator','treasury',100000000,?,?,?)`, id, id, JSON.stringify(ECONOMY), JSON.stringify(settingsSchema.parse({})), Date.now(), Date.now(), Date.now())
  await V.publishTemplate(row(id))
  if (earned) fees(id, earned)
  B.saveBrief(id, BRIEF)
  return id
}
const fees = (g: string, usd: number) => L.post({ gameId: g, account: 'ops', kind: 'ops_fee', usd: Math.round(usd * 1e6), ref: `f${Math.random()}` })
const row = (g: string) => D.get<import('../src/lib/server/db').GameRow>('SELECT * FROM games WHERE id = ?', g)!
const queued = (g: string) => D.get<{ id: string; kind: string; milestone: string; budget_usd: number }>(`SELECT id, kind, milestone, budget_usd FROM jobs WHERE game_id = ? AND status = 'queued'`, g)
const write = (file: string, content: string): [string, Record<string, unknown>] => ['write_file', { path: file, content }]
/** A first version is not taken while main.js uses nothing of it. */
const used: [string, Record<string, unknown>] = ['edit_file', { path: 'main.js', old: 'defineGame({ speed })', new: 'defineGame({ speed, lamps: 3 })' }]
const finish = (checklist: object[] = []): [string, Record<string, unknown>] => ['finish', { notes: 'New things for players.', checklist }]
const inGame = (g: string, file: string) => existsSync(path.join(V.versionDir(g, row(g).version_n!), 'src', file))
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
const page = (g: string) => text(renderToStaticMarkup(h('p', null, doing(G.gameDetail(row(g))))))
const steps = (g: string) => text(renderToStaticMarkup(h(Steps, { game: G.gameDetail(row(g)) })))
const build = async (g: string, replies: typeof router.replies) => { S.scheduleBuilds(); const j = queued(g)!; router.replies = replies; await runJob(j.id); return J.jobById(j.id)! }
async function toCore(g: string, cost: number) {
  expect((await build(g, [router.tools([write('lamps.js', 'export const lamps = 3\n'), used, finish([{ id: 'm1', ok: true, note: 'lamps.js' }])], { cost: 0.3 })])).status).toBe('passed')
  expect(await build(g, [router.tools([write('rat.js', 'export const rat = 1\n'), finish([{ id: 'm2', ok: true, note: 'rat.js' }])], { cost })])).toMatchObject({ status: 'passed', milestone: 'core' })
}
const repaired = () => [router.tools([write('fix.js', 'export const fix = 1\n'), finish()], { cost: 0.2 }), router.tools([finish()], { cost: 0.01 })]

describe('a step that was taken down', () => {
  test('its repair starts with what a small job costs, and the page asks for exactly that', async () => {
    const g = await make(9.95)
    fees(g, 0.05)
    await toCore(g, 9.6)
    expect(L.budget(g).available).toBe(100_000)
    V.rollback(g, 'It crashed.')
    expect(S.nextMilestone(row(g))).toBeNull()
    expect(page(g)).toBe('Core mechanics did not work out yet. $0.15 more in trading fees pays for another try.'.replace('Core mechanics', J.milestoneName('core')))
    fees(g, 0.15)
    expect(S.nextMilestone(row(g))).toMatchObject({ milestone: { id: 'core' }, budget: 250_000, lost: 3 })
    expect(page(g)).toContain('tries again in a few minutes')
  })

  test('nothing else is published before the repair, or the step would be paid for again', async () => {
    const g = await make(10.7)
    await toCore(g, 9.6)
    V.rollback(g, 'It crashed.')
    expect(() => C.requestChange(row(g), 'creator', 'Make the doors of the mall red.', 0.5)).toThrow('the AI repairs that first')
    S.fileBug(g, 2, 'door is not defined', '')
    expect(S.scheduleFix(row(g))).toBeNull()
    // The same for a job that was already in line when the version was taken down.
    const early = J.createJob({ gameId: g, kind: 'request', instructions: 'Make the doors red.', budget: 500_000 })!
    await runJob(early)
    expect(J.jobById(early)).toMatchObject({ status: 'failed', error: J.MOVED, spent_usd: 0 })
    expect(row(g).version_n).toBe(2)
    expect(await build(g, repaired())).toMatchObject({ status: 'passed', milestone: 'core', spent_usd: 200_000 })
    expect(inGame(g, 'rat.js')).toBe(true)
    // Afterwards both may come.
    expect(S.scheduleFix(row(g))).not.toBeNull()
  })

  test('what it had built for the brief is in the game again', async () => {
    const g = await make(60)
    await toCore(g, 8.5)
    const states = () => Object.fromEntries(B.briefView(row(g)).must.map((m) => [m.id, m.state]))
    const before = states()
    V.rollback(g, 'It crashed.')
    expect(states()).not.toEqual(before)
    await build(g, repaired())
    expect(row(g).version_n).toBe(4)
    expect(states()).toEqual(before)
    // The next step is not told to build them once more.
    router.chats = []
    await build(g, [router.tools([write('world.js', 'export const world = 1\n'), finish()], { cost: 0.4 }), router.tools([finish()], { cost: 0.1 })])
    const task = JSON.stringify(router.chats[0]!.body.messages[1])
    expect(task.indexOf('giant rat')).toBeGreaterThan(task.indexOf('# Already in the game'))
    expect(task).not.toMatch(/# Must be in the game after[^#]*giant rat/)
  })
})

test('a rollback in the middle of the next step: no try is lost, and its work and its price go on', async () => {
  const g = await make(60)
  await toCore(g, 8.5)
  const stopped = await build(g, [
    router.tools([write('world.js', 'export const world = 1\n'), ['edit_file', { path: 'rules.js', old: 'speed = 3', new: 'speed = 4' }]], { cost: 5 }),
    () => { V.rollback(g, 'It crashed.'); return router.tools([write('trees.js', 'export const trees = 1\n')], { cost: 2 }) },
  ])
  expect(stopped).toMatchObject({ milestone: 'world', status: 'failed', error: J.MOVED, spent_usd: 7_000_000 })
  const price = stopped.budget_usd
  expect(J.failedTries(g, 'world')).toBe(0)
  expect(D.get(`SELECT message FROM events WHERE game_id = ? AND type = 'build_waits'`, g)).toMatchObject({ message: expect.stringContaining('What it has so far is kept') })
  // First the repair, which changes a file that the stopped step had changed as well.
  expect(await build(g, [router.tools([['edit_file', { path: 'rules.js', old: 'speed = 3', new: 'speed = 2' }], finish()], { cost: 0.2 })])).toMatchObject({ milestone: 'core', status: 'passed' })
  expect(S.nextMilestone(row(g))).toMatchObject({ milestone: { id: 'world' }, budget: price - 7_000_000, tries: 0 })
  router.chats = []
  expect(await build(g, [router.tools([finish()], { cost: 0.1 }), router.tools([finish()], { cost: 0.1 })])).toMatchObject({ milestone: 'world', status: 'passed', budget_usd: price - 7_000_000 })
  expect([inGame(g, 'world.js'), inGame(g, 'trees.js'), inGame(g, 'rat.js')]).toEqual([true, true, true])
  const task = JSON.stringify(router.chats[0]!.body.messages[1])
  expect(task).toContain('have to be made again: rules.js.')
  expect(task).toContain('speed = 2')
  // Nothing of the stopped job is left behind.
  expect(existsSync(V.jobDir(g, stopped.id))).toBe(false)
  expect(D.get('SELECT 1 FROM kv WHERE key = ?', J.baseKey(stopped.id))).toBeUndefined()
})

test('a first build that fails and has too little left says what another try needs, and names no try that never comes', async () => {
  const g = await make(0)
  L.creditStarter(g)
  L.recordSpend(g, null, `cover-${g}`, 0.05, 'cover')
  const e = await build(g, [router.tools([write('a.js', 'export const a = 1\n')], { cost: 0.2 }), ...Array.from({ length: 12 }, () => router.tools([['read_file', { path: 'main.js' }]], { cost: 0.03 }))].map((r, i) => { if (i === 1) pt.ok = false; return r }))
  expect(e.status).toBe('failed')
  D.run('UPDATE jobs SET finished_at = 1 WHERE game_id = ?', g)
  const left = L.budget(g).available
  expect([left > 100_000, left < J.MIN_JOB_USD]).toEqual([true, true])
  S.scheduleBuilds()
  expect(queued(g)).toBeUndefined()
  const more = `$${((J.MIN_JOB_USD - left) / 1e6).toFixed(2)}`
  expect(page(g)).toContain(`${more} more in trading fees pays for another try.`)
  expect(steps(g)).not.toContain('Will be tried again')
  expect(G.gameCard(row(g)).milestone.state).toBe('locked')
  expect(D.get(`SELECT message FROM events WHERE game_id = ? AND type = 'build_failed'`, g)).toMatchObject({ message: expect.stringContaining(`It tries again when ${more} more in trading fees has come in, 2 tries left.`) })
  fees(g, 0.3)
  expect(page(g)).toContain('tries again in a few minutes')
  S.scheduleBuilds()
  expect(queued(g)).toMatchObject({ milestone: 'playable' })
})
