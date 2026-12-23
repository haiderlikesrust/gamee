import { readFileSync } from 'node:fs'
import path from 'node:path'
import { expect, test, vi } from 'vitest'
import { ECONOMY, sandbox } from './builder-helpers'

const root = sandbox({ AI_MODE: 'demo' })
const pt = vi.hoisted(() => ({ results: [] as boolean[] }))
vi.mock('../src/lib/server/ai/playtest', async (original) => ({
  ...(await original<typeof import('../src/lib/server/ai/playtest')>()),
  requirePlaytest: async () => {},
  playtest: async () => { const ok = pt.results.shift() ?? true; return { screenshot: null, report: { ok, reasons: ok ? [] : ['No run ever started.'], errors: [], blocked: [], stands: [], fps: null } } },
}))
const D = await import('../src/lib/server/db')
const L = await import('../src/lib/server/ledger')
const V = await import('../src/lib/server/ai/versions')
const J = await import('../src/lib/server/ai/jobs')
const B = await import('../src/lib/server/ai/builder')
B.useFastPace()

let n = 0
async function launched() {
  const id = `demo${++n}`
  D.run(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, economy, creator, treasury, target_usd, created_at, launched_at)
         VALUES(?,?,'live','A shooter in the snow','fps','claude','Frost Line','FROST','Hold the line in the snow.','/brand/x.png',?,'c','t',100000000,1,1)`, id, id, JSON.stringify(ECONOMY))
  await V.publishTemplate(D.get('SELECT * FROM games WHERE id = ?', id)!)
  L.creditStarter(id)
  return id
}
const manifest = (id: string, v: number) => JSON.parse(readFileSync(path.join(root, 'data/games', id, `v${v}/manifest.json`), 'utf8')) as { title: string; theme: object; params: object; scoring: object }

test('the launch version carries the name, tagline and colours without AI, and publishing it twice changes nothing', async () => {
  const id = await launched()
  expect(manifest(id, 1)).toMatchObject({ title: 'Frost Line', tagline: 'Hold the line in the snow.', theme: { weather: 'snow' } })
  expect(await V.publishTemplate(D.get('SELECT * FROM games WHERE id = ?', id)!)).toBe(1)
  expect(D.all('SELECT n FROM versions WHERE game_id = ?', id)).toHaveLength(1)
})

test('a demo job takes the real path, charges a part of its budget and says it is a demo', async () => {
  const id = await launched()
  const job = J.createJob({ gameId: id, kind: 'milestone', milestone: 'playable', budget: 500_000 })!
  await B.runJob(job)
  const j = J.jobById(job)!
  expect(j.status).toBe('passed')
  expect(j.spent_usd).toBeGreaterThan(250_000)
  expect(j.spent_usd).toBeLessThan(500_000)
  expect(L.budget(id)).toMatchObject({ spent: j.spent_usd, reserved: 0 })
  expect(manifest(id, 2).theme).not.toEqual(manifest(id, 1).theme)
  expect(manifest(id, 2).scoring).toEqual(manifest(id, 1).scoring)
  for (const e of D.all<{ message: string }>(`SELECT message FROM events WHERE job_id = ? AND type = 'progress'`, job)) expect(e.message).toMatch(/^Demo builder: /)
  expect(D.get<{ notes: string }>('SELECT notes FROM versions WHERE game_id = ? AND n = 2', id)!.notes).toMatch(/^Demo builder: /)
})

test('demo: tuning that does not play is dropped, and a build that never plays fails', async () => {
  const id = await launched()
  pt.results = [false, true]
  await B.runJob(J.createJob({ gameId: id, kind: 'milestone', milestone: 'playable', budget: 500_000 })!)
  expect(manifest(id, 2).params).toEqual(manifest(id, 1).params)
  pt.results = [false, false]
  const job = J.createJob({ gameId: id, kind: 'milestone', milestone: 'core', budget: 9_000_000 })!
  await B.runJob(job)
  expect(J.jobById(job)!.status).toBe('failed')
  expect(D.get('SELECT version_n v FROM games WHERE id = ?', id)).toEqual({ v: 2 })
})

test('a job stopped by a shutdown goes back in the queue with its try intact', async () => {
  const id = await launched()
  const job = J.createJob({ gameId: id, kind: 'milestone', milestone: 'playable', budget: 500_000 })!
  await B.runJob(job, AbortSignal.abort())
  expect(J.jobById(job)).toMatchObject({ status: 'queued', attempt: 0 })
})
