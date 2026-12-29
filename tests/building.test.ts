import { mkdirSync, utimesSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { beforeEach, expect, test, vi } from 'vitest'
import { ECONOMY, sandbox } from './builder-helpers'

// What the page "Building now" says to everybody. Above all: nothing that somebody has worded gets through.

const root = sandbox({ AI_MODE: 'demo' })
const pt = vi.hoisted(() => ({ results: [] as boolean[], seen: [] as (() => Promise<void>)[], shot: null as Buffer | null }))
vi.mock('../src/lib/server/ai/stage', async (original) => ({ ...(await original<typeof import('../src/lib/server/ai/stage')>()), requirePlaytest: async () => {} }))
vi.mock('../src/lib/server/ai/playtest', async (original) => ({
  ...(await original<typeof import('../src/lib/server/ai/playtest')>()),
  playtest: async () => { await pt.seen.shift()?.(); const ok = pt.results.shift() ?? true; return { screenshot: pt.shot ?? Buffer.from('picture'), report: { ok, reasons: ok ? [] : ['No run ever started.'], errors: [], blocked: [], stands: [], moments: [], rules: [], waiting: [], fps: null, again: { same: true, runs: 1, other: 0 } } } },
}))
const D = await import('../src/lib/server/db')
const L = await import('../src/lib/server/ledger')
const V = await import('../src/lib/server/ai/versions')
const J = await import('../src/lib/server/ai/jobs')
const B = await import('../src/lib/server/ai/builder')
const { atWork, atWorkKey, noteStep } = await import('../src/lib/server/ai/at-work')
const { buildingNow } = await import('../src/lib/server/building')
const { beforePicture } = await import('../src/lib/server/ai/before-picture')
const { stop, go } = await import('../src/lib/server/stops') as unknown as Record<string, (id: string, who: string) => void>
B.useFastPace()

const SECRET = 'the hidden owl temple'
let n = 0
async function launched() {
  const id = `build${++n}`
  D.run(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, economy, creator, treasury, mint, target_usd, created_at, launched_at)
         VALUES(?,?,'live',?,'fps','claude','Frost Line','FROST','Hold the line.','/brand/x.png',?,'creatorwallet','treasurywallet',?,100000000,1,1)`, id, id, SECRET, JSON.stringify(ECONOMY), `mint${n}`)
  await V.publishTemplate(D.get('SELECT * FROM games WHERE id = ?', id)!)
  L.creditStarter(id)
  return id
}
const job = (gameId: string) => J.createJob({ gameId, kind: 'milestone', milestone: 'playable', budget: 500_000 })!
const picture = (id: string, v: number) => { const dir = path.join(root, 'data/games', id, `v${v}`); mkdirSync(dir, { recursive: true }); writeFileSync(path.join(dir, 'screenshot.jpg'), 'picture') }

beforeEach(() => { D.run('DELETE FROM events'); D.run('DELETE FROM versions'); D.run('DELETE FROM jobs') })

test('an empty site has nothing to show, and says nothing else', async () => {
  expect(await buildingNow()).toEqual({ now: [], next: [], done: [], paused: false })
})

test('a build goes through its steps while it runs, and ends with a picture before and after', async () => {
  const id = await launched(), j = job(id)
  picture(id, 1)
  expect(await buildingNow()).toMatchObject({ now: [], next: [{ id: j, ahead: 0, game: { name: 'Frost Line', mint: `mint${n}` } }], done: [] })
  const during: Awaited<ReturnType<typeof buildingNow>>[] = []
  pt.results = [false, true]
  pt.seen = [async () => { during.push(await buildingNow()) }, async () => { during.push(await buildingNow()) }]
  await B.runJob(j)
  expect(during).toHaveLength(2)
  for (const b of during) expect(b).toMatchObject({ next: [], done: [], now: [{ id: j, step: 'test', kind: 'milestone', milestone: 'playable', before: { n: 1, src: `/api/play/${id}/1/screenshot.jpg` } }] })
  const lines = during[1]!.now[0]!.lines
  expect(lines[0]!.text).toBe('The AI reads the game as it is now.')
  expect(lines.map((l) => l.text)).toContain('The test found a problem. The AI goes back to work on it.')
  expect(lines.some((l) => l.text.startsWith('Demo builder: '))).toBe(true)
  expect(new Set(lines.map((l) => l.id)).size).toBe(lines.length)
  const after = (await buildingNow())
  expect(after).toMatchObject({ now: [], next: [], done: [{ kind: 'milestone', milestone: 'playable', before: { n: 1 }, after: { n: 2, src: `/api/play/${id}/2/screenshot.jpg` } }] })
  // The first version of a launch was not built by the AI, so it is no build of its own.
  expect(after.done).toHaveLength(1)
  expect(D.kvGet(atWorkKey(j))).toBeUndefined()
})

test('the game a coin starts with gets its picture while the AI works on the first version, once', async () => {
  const id = await launched(), j = job(id)
  D.run(`UPDATE jobs SET status = 'running', started_at = ? WHERE id = ?`, Date.now(), j)
  expect((await buildingNow()).now[0]!.before).toBeNull()
  expect(await beforePicture()).toBe(`${id}, version 1`)
  expect((await buildingNow()).now[0]!.before).toEqual({ n: 1, src: `/api/play/${id}/1/screenshot.jpg` })
  expect(await beforePicture()).toBeNull()
  D.run('DELETE FROM jobs WHERE id = ?', j)
  // Too late for the build itself, and still in time for what comes after it.
  const late = await launched()
  await B.runJob(job(late))
  expect((await buildingNow()).done[0]).toMatchObject({ before: null, after: { n: 2 } })
  expect(await beforePicture()).toBe(`${late}, version 1`)
  expect((await buildingNow()).done[0]).toMatchObject({ before: { n: 1 }, after: { n: 2 } })
})

test('nothing that a creator, the AI or a test has worded, and no cost, is in the answer', async () => {
  const id = await launched(), j = J.createJob({ gameId: id, kind: 'request', instructions: `Please add ${SECRET}`, budget: 500_000 })!
  D.run(`UPDATE jobs SET status = 'running', started_at = ?, spent_usd = 424242, error = ? WHERE id = ?`, Date.now(), SECRET, j)
  for (const type of ['progress', 'request', 'build_started']) D.addEvent(id, 'info', type, `Now I add ${SECRET}`, j)
  // Looks like one of ours, and is not.
  D.addEvent(id, 'info', 'progress', `Demo builder: ${SECRET}. Key sk-or-v1-123.`, j)
  D.addEvent(id, 'info', 'progress', 'The new build waits for its test. Another game is being tested right now.', j)
  noteStep(j, 'read'); noteStep(j, 'write')
  D.run(`INSERT INTO versions(game_id, n, job_id, status, notes, created_at) VALUES(?,7,?,'live',?,?)`, id, j, SECRET, Date.now())
  const said = JSON.stringify(await buildingNow())
  expect((await buildingNow()).now[0]!.lines.map((l) => l.text)).toEqual(expect.arrayContaining(['It starts with the change.', 'The new build waits for its test. Another game is being tested right now.']))
  expect((await buildingNow()).done).toHaveLength(1)
  for (const word of [SECRET, 'owl', '424242', 'sk-or', 'creatorwallet', 'treasurywallet', 'spent', 'budget', 'prompt', 'instructions', 'notes']) expect(said).not.toContain(word)
})

test('a game that was taken off the site, a version that was taken down and one that was put back are not shown', async () => {
  const id = await launched(), j = job(id)
  await B.runJob(j)
  expect((await buildingNow()).done).toHaveLength(1)
  D.run(`INSERT INTO versions(game_id, n, job_id, status, notes, created_at, back_to) VALUES(?,3,NULL,'live','',?,1)`, id, Date.now())
  expect((await buildingNow()).done).toHaveLength(1)
  D.run(`UPDATE versions SET status = 'rolled_back' WHERE game_id = ? AND n = 2`, id)
  expect((await buildingNow()).done).toHaveLength(0)
  D.run(`UPDATE versions SET status = 'live' WHERE game_id = ? AND n = 2`, id)
  job(id)
  expect((await buildingNow()).next).toHaveLength(1)
  D.run('UPDATE games SET off_at = 1 WHERE id = ?', id)
  expect(await buildingNow()).toMatchObject({ now: [], next: [], done: [] })
})

test('the steps keep their numbers when there are too many of them, and a broken note never stops a build', () => {
  for (let i = 0; i < 30; i++) { noteStep('long', 'test'); noteStep('long', 'write', false) }
  expect(atWork('long')).toMatchObject({ first: 20 })
  expect(atWork('long').steps).toHaveLength(40)
  noteStep('long', 'write')
  expect(atWork('long').steps).toHaveLength(40)
  expect(() => noteStep(undefined as never, 'read')).not.toThrow()
})

test('a build whose worker was stopped in the middle is not said to be at work', async () => {
  const id = await launched(), j = job(id)
  D.run(`UPDATE jobs SET status = 'running', started_at = ?, lease_until = ? WHERE id = ?`, Date.now(), Date.now() + 60_000, j)
  expect(await buildingNow()).toMatchObject({ now: [{ id: j }], next: [] })
  D.run('UPDATE jobs SET lease_until = ? WHERE id = ?', Date.now() - 1, j)
  expect(await buildingNow()).toMatchObject({ now: [], next: [{ id: j, ahead: 0, starts: null }] })
})

test('one busy game does not fill the list, and a stop of the owner is said', async () => {
  const id = await launched()
  for (let v = 2; v < 8; v++) { const j = `old${v}`; D.run(`INSERT INTO jobs(id, game_id, kind, status, budget_usd, created_at, started_at, finished_at) VALUES(?,?,'request','passed',1,1,1000,61000)`, j, id); D.run(`INSERT INTO versions(game_id, n, job_id, status, notes, created_at) VALUES(?,?,?,'archived','',?)`, id, v, j, v) }
  expect((await buildingNow()).done.map((d) => [d.at, d.took, d.after])).toEqual([[7, 60, null], [6, 60, null], [5, 60, null]])
  stop!('building', 'a test')
  expect((await buildingNow()).paused).toBe(true)
  go!('building', 'a test')
  expect((await buildingNow()).paused).toBe(false)
})

test('a picture of nothing but a wall is not kept and not shown', async () => {
  const wall = await sharp({ create: { width: 960, height: 540, channels: 3, background: '#6d6a60' } }).composite([{ input: { create: { width: 240, height: 90, channels: 3, background: '#ffffff' } }, left: 30, top: 420 }]).jpeg().toBuffer()
  const noise = Buffer.alloc(960 * 540 * 3); for (let i = 0; i < noise.length; i++) noise[i] = (i * 7919 + (i >> 5) * 31) % 256
  const id = await launched(), j = job(id)
  D.run(`UPDATE jobs SET status = 'running', started_at = ? WHERE id = ?`, Date.now(), j)
  pt.shot = wall
  expect(await beforePicture()).toBeNull()
  expect((await buildingNow()).now[0]!.before).toBeNull()
  // The next moment is a better one.
  pt.shot = await sharp(noise, { raw: { width: 960, height: 540, channels: 3 } }).jpeg().toBuffer()
  expect(await beforePicture()).toBe(`${id}, version 1`)
  expect((await buildingNow()).now[0]!.before).toMatchObject({ n: 1 })
  // One that came from the test of a build.
  writeFileSync(path.join(root, 'data/games', id, 'v1/screenshot.jpg'), wall)
  utimesSync(path.join(root, 'data/games', id, 'v1/screenshot.jpg'), 1, 1)
  expect((await buildingNow()).now[0]!.before).toBeNull()
  pt.shot = null
})
