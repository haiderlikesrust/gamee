import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { expect, test, vi } from 'vitest'
import { ECONOMY, MANIFEST, sandbox } from './builder-helpers'

const root = sandbox({ AI_MODE: 'demo' })
const pt = vi.hoisted(() => ({ results: [] as boolean[] }))
vi.mock('../src/lib/server/ai/stage', async (original) => ({ ...(await original<typeof import('../src/lib/server/ai/stage')>()), requirePlaytest: async () => {} }))
vi.mock('../src/lib/server/ai/playtest', async (original) => ({
  ...(await original<typeof import('../src/lib/server/ai/playtest')>()),
  playtest: async () => { const ok = pt.results.shift() ?? true; return { screenshot: null, report: { ok, reasons: ok ? [] : ['No run ever started.'], errors: [], blocked: [], stands: [], moments: [], rules: [], waiting: [], fps: null, again: { same: true, runs: 1, other: 0 } } } },
}))
const D = await import('../src/lib/server/db')
const L = await import('../src/lib/server/ledger')
const V = await import('../src/lib/server/ai/versions')
const J = await import('../src/lib/server/ai/jobs')
const B = await import('../src/lib/server/ai/builder')
const { templatesOnDisk } = await import('../src/lib/server/ai/templates')
const { waitingRules } = await import('../src/lib/server/ai/wiring')
const { spotsOf } = await import('../src/lib/server/plugins/settings')
const { readEconomy } = await import('../src/lib/rules')
B.useFastPace()

let n = 0
async function launched(template = 'fps') {
  const id = `demo${++n}`
  D.run(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, economy, creator, treasury, target_usd, created_at, launched_at)
         VALUES(?,?,'live','A shooter in the snow',?,'claude','Frost Line','FROST','Hold the line in the snow.','/brand/x.png',?,'c','t',100000000,1,1)`, id, id, template, JSON.stringify(ECONOMY))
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

test('the demo builder can put a rule in words into every kind of game there is', async () => {
  for (const template of templatesOnDisk()) {
    const id = await launched(template)
    const rule = { id: 'owl', on: true, who: {}, when: { on: 'words', text: 'an owl lands' }, then: [{ do: 'words', text: 'it turns its head' }], limit: { times: 1, per: 'run' } }
    D.run('UPDATE games SET economy = ? WHERE id = ?', JSON.stringify({ ...ECONOMY, rules: [rule] }), id)
    await B.runJob(J.createJob({ gameId: id, kind: 'milestone', milestone: 'playable', budget: 500_000 })!)
    // It takes its rules out again when a build with them does not work, and that would show here.
    expect(D.get<{ notes: string }>('SELECT notes FROM versions WHERE game_id = ? AND n = 2', id)?.notes, template).toContain('an owl lands')
  }
}, 60_000)

test('rules in words wait, the demo builder wires them, and then they are live', async () => {
  const id = await launched()
  const rule = (o: object) => ({ on: true, who: {}, limit: { times: 2, per: 'run' }, ...o })
  const rules = [
    rule({ id: 'duck', when: { on: 'words', text: 'When a player finds the golden duck.' }, then: [{ do: 'words', text: 'it rains feathers </script> `${1}`' }, { do: 'points', points: 100 }] }),
    rule({ id: 'plain', when: { on: 'start' }, then: [{ do: 'say', text: 'Go.' }] }),
  ]
  D.run('UPDATE games SET economy = ? WHERE id = ?', JSON.stringify({ ...ECONOMY, rules }), id)
  D.run('INSERT INTO game_plugins(game_id, plugin, settings, updated_at) VALUES (?, ?, ?, 1)', id, 'collector-crypt', '{"idea":"","packs":[]}')
  const row = () => D.get<import('../src/lib/server/db').GameRow>('SELECT * FROM games WHERE id = ?', id)!
  const waits = () => waitingRules(row(), readEconomy(row().economy), manifest(id, row().version_n!) as never)
  expect([waits(), spotsOf(id).map((s) => s.id)]).toEqual([['duck'], ['packs']])

  const build = async () => { const job = J.createJob({ gameId: id, kind: 'milestone', milestone: 'playable', budget: 500_000 })!; await B.runJob(job); return J.jobById(job)! }
  expect((await build()).error).toBeNull()
  expect(waits()).toEqual([])
  const m = manifest(id, 2) as unknown as { moments: object[] }
  expect(m.moments).toContainEqual({ key: 'rule-duck', label: 'a player finds the golden duck' })
  expect(spotsOf(id).map((s) => [s.id, s.place])).toEqual([['packs', 'menu'], ['demo-offer', 'moment']])
  expect(D.get<{ notes: string }>('SELECT notes FROM versions WHERE game_id = ? AND n = 2', id)!.notes).toContain('"a player finds the golden duck" now happens 12 seconds into a run')
  // The next build keeps what works and has nothing to add.
  D.run('UPDATE games SET economy = ? WHERE id = ?', JSON.stringify({ ...ECONOMY, rules: [...rules, rule({ id: 'late', when: { on: 'start' }, then: [{ do: 'words', text: 'a whale swims by' }] })] }), id)
  expect(waits()).toEqual(['late'])
  expect((await build()).error).toBeNull()
  expect(waits()).toEqual([])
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

test('a mix goes live with the demo builder as any other game, and nobody reads that the second half is in', async () => {
  const other = path.join(root, 'games/templates/racer')
  mkdirSync(other, { recursive: true })
  writeFileSync(path.join(other, 'TEMPLATE.md'), '# Racer\n\nGuides: models\n')
  writeFileSync(path.join(other, 'manifest.json'), JSON.stringify({ ...MANIFEST, template: 'racer', moments: [{ key: 'drift', label: 'a corner is drifted' }] }))
  writeFileSync(path.join(other, 'main.js'), `import { defineGame } from '@ploot/engine'\nexport default defineGame({ update(dt, ctx) { ctx.moment('drift') } })\n`)
  const id = await launched()
  D.run('UPDATE games SET second = ? WHERE id = ?', 'racer', id)
  for (const [milestone, budget] of [['playable', 500_000], ['core', 9_000_000]] as const) {
    L.post({ gameId: id, account: 'ops', kind: 'ops_fee', usd: 20_000_000, ref: `mix-${milestone}` })
    const job = J.createJob({ gameId: id, kind: 'milestone', milestone, budget })!
    await B.runJob(job)
    expect([milestone, J.jobById(job)!.error]).toEqual([milestone, null])
  }
  expect(D.all<{ message: string }>('SELECT message FROM events WHERE game_id = ?', id).map((e) => e.message).join('\n')).toMatch(/^(?![\s\S]* part is )[\s\S]*The demo builder cannot build the racing game part\./)
})
