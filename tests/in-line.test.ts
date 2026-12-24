import { beforeEach, expect, test } from 'vitest'
import { ECONOMY, sandbox } from './builder-helpers'
import { about, startsLine, takesLine } from '../src/lib/in-line'

// The place of a build in the line, and when its turn comes.

sandbox()
const D = await import('../src/lib/server/db')
const J = await import('../src/lib/server/ai/jobs')
const { forgetUsual, inLine, noteAtOnce } = await import('../src/lib/server/ai/in-line')
const { go, stop } = await import('../src/lib/server/stops')

let n = 0
const MIN = 60_000
function job(kind: 'milestone' | 'request' | 'autofix', o: { milestone?: 'playable' | 'core'; status?: string; took?: number; rests?: number } = {}) {
  const id = `line${++n}`, at = 1000 + n
  D.run(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, economy, creator, treasury, target_usd, version_n, created_at, launched_at)
         VALUES(?,?,'live','A calm shooter','fps','claude','Frost Line','FROST','','/brand/x.png',?,'c','t',100000000,1,1,1)`, id, id, JSON.stringify(ECONOMY))
  const j = J.createJob({ gameId: id, kind, milestone: o.milestone, budget: 9 })!
  D.run('UPDATE jobs SET status = ?, created_at = ?, started_at = ?, finished_at = ?, lease_until = ? WHERE id = ?', o.status ?? 'queued', at, o.took ? 1000 : null, o.took ? 1000 + o.took : null, o.rests ? Date.now() + o.rests : null, j)
  return { id: j, kind, milestone: o.milestone ?? null, status: (o.status ?? 'queued') as 'queued' }
}
const first = (o = {}) => job('milestone', { milestone: 'playable', ...o })
const lease = (until: number) => D.kvSet('worker.lease', { id: 'x', until })

beforeEach(() => { D.run('DELETE FROM jobs'); forgetUsual(); lease(Date.now() + 20_000); noteAtOnce({ all: 4, others: 3 }) })

test('first versions are taken first, then repairs, then what creators asked for, then the plan', () => {
  const plan = job('milestone', { milestone: 'core' }), ask = job('request'), fix = job('autofix'), one = first(), two = first()
  expect([one, two, fix, ask, plan].map((j) => inLine(j).ahead)).toEqual([0, 1, 2, 3, 4])
  expect(Array.from({ length: 5 }, () => J.claimJob()!.id)).toEqual([one, two, fix, ask, plan].map((j) => j.id))
})

test('a place that is kept for first versions is taken by nothing else', () => {
  job('request')
  expect(J.claimJob(undefined, true)).toBeUndefined()
  const one = first()
  expect(J.claimJob(undefined, true)!.id).toBe(one.id)
})

test('nobody is told a time before three of them are done', () => {
  for (let i = 0; i < 4; i++) first({ status: 'running' })
  for (let i = 0; i < 2; i++) first({ status: 'passed', took: 4 * MIN })
  first()
  const mine = first()
  expect(inLine(mine)).toEqual({ ahead: 1, starts: null, takes: null })
  expect(startsLine(inLine(mine))).toBe('waits in line, with one other build before it')
})

test('the time is what the last ones took, shared by all that run at once', () => {
  for (const took of [2, 4, 4, 4, 60]) first({ status: 'passed', took: took * MIN })
  for (let i = 0; i < 4; i++) first({ status: 'running' })
  for (let i = 0; i < 10; i++) first()
  const mine = first()
  // Ten before it and four that are half done, four minutes each, four at once.
  expect(inLine(mine)).toEqual({ ahead: 10, starts: 12 * 60, takes: 240 })
  expect(startsLine(inLine(mine))).toBe('waits in line, with 10 other builds before it. Going by the last ones, it starts in about 15 minutes')
})

test('with a free place it starts in a moment, and one that rests says for how long', () => {
  for (let i = 0; i < 3; i++) first({ status: 'passed', took: 4 * MIN })
  first({ status: 'running' })
  expect(startsLine(inLine(first()))).toBe('starts in a moment')
  D.run(`DELETE FROM jobs WHERE status = 'queued'`)
  const rests = inLine(first({ rests: 5 * MIN }))
  expect(rests.starts).toBeGreaterThan(290)
  expect(startsLine(rests)).toBe('is the next one in line. Going by the last ones, it starts in about 5 minutes')
})

test('three places of four are for everything else, so that wait is longer', () => {
  for (let i = 0; i < 3; i++) job('request', { status: 'passed', took: 6 * MIN })
  for (let i = 0; i < 3; i++) job('request', { status: 'running' })
  job('request')
  expect(inLine(job('request'))).toEqual({ ahead: 1, starts: (1.5 * 360 + 360) / 3, takes: 360 })
})

test('without a worker nobody says a time', () => {
  for (let i = 0; i < 3; i++) first({ status: 'passed', took: 4 * MIN })
  lease(Date.now() - 1)
  expect(inLine(first())).toMatchObject({ ahead: 0, starts: null })
})

test('the words', () => {
  expect([10, 61, 550, 601, 3000, 3400, 5000, 8000].map(about)).toEqual(['about a minute', 'about 2 minutes', 'about 10 minutes', 'about 15 minutes', 'about 50 minutes', 'about an hour', 'about 1.5 hours', 'about 2.5 hours'])
  expect(startsLine(undefined)).toBe('starts in a moment')
  expect(takesLine({ ahead: 0, starts: 0, takes: 200 })).toBe(' The last ones took about 4 minutes.')
  expect(takesLine({ ahead: 0, starts: 0, takes: null })).toBe('')
})

test('nobody hears "in a moment" while nothing is started', () => {
  for (let i = 0; i < 3; i++) first({ status: 'passed', took: 4 * MIN })
  const mine = first()
  expect(startsLine(inLine(mine))).toBe('starts in a moment')
  // No worker, building switched off by the owner, or books that are being compared: it is the next one, and nobody knows when.
  const off: [() => void, () => void][] = [
    [() => lease(Date.now() - 1), () => lease(Date.now() + 20_000)],
    [() => stop('building', 'a test'), () => go('building')],
    [() => D.holdBooks({ why: 'restored', madeAt: 1 }), () => D.releaseBooks()],
  ]
  for (const [off1, on] of off) { off1(); expect(inLine(mine)).toMatchObject({ ahead: 0, starts: null }); expect(startsLine(inLine(mine))).toBe('is the next one in line'); on() }
  expect(startsLine(inLine(mine))).toBe('starts in a moment')
  // All places are taken, and too few are done to say for how long.
  D.run(`DELETE FROM jobs WHERE status = 'passed'`); forgetUsual()
  for (let i = 0; i < 4; i++) first({ status: 'running' })
  expect(startsLine(inLine(mine))).toBe('is the next one in line')
})
