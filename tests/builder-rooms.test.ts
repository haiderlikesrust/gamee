import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import type { RoomTest, Together } from '../src/lib/rooms'
import { ECONOMY, FakeRouter, MANIFEST, sandbox } from './builder-helpers'

// What the room test of a build decides: only whether people can play it together. The browser is replaced, so each case
// says itself what the test found. tests/roomtest.test.ts uses real pages.

const root = sandbox({ DEMO_AI_LIMIT_USD: '1000', ROOMS_URL: 'http://localhost:3400' })
const pt = vi.hoisted(() => ({ rooms: [] as (string[] | Error)[], tested: 0, played: 0 }))
vi.mock('../src/lib/server/ai/stage', async (original) => ({ ...(await original<typeof import('../src/lib/server/ai/stage')>()), requirePlaytest: async () => {} }))
vi.mock('../src/lib/server/ai/playtest', async (original) => ({
  ...(await original<typeof import('../src/lib/server/ai/playtest')>()),
  playtest: async () => { pt.played++; return { screenshot: null, report: { ok: true, reasons: [], readyMs: 500, runStarted: true, runsEnded: 0, bestScore: 0, errors: [], blocked: [], blank: false, fps: null, drawCalls: 1, triangles: 1, stands: [], moments: [], rules: [], waiting: [], browser: 'x', durationMs: 1 } } },
}))
vi.mock('../src/lib/server/ai/roomtest', async (original) => ({
  ...(await original<typeof import('../src/lib/server/ai/roomtest')>()),
  testTogether: async (_id: string, dir: string): Promise<RoomTest[] | null> => {
    const { rooms = [] } = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as { rooms?: { way: 'versus'; as?: 'race' }[] }
    if (!rooms.length) return []
    pt.tested++
    const found = pt.rooms.shift() ?? []
    if (found instanceof Error) throw found
    return rooms.map((r) => ({ way: r.way, as: r.as ?? 'race', ok: !found.length, reasons: found }))
  },
}))
const RACE = { way: 'versus', as: 'race', most: 8, line: 'Up to {n} in one race.', bots: true }
const template = path.join(root, 'games/templates/fps')
const main = (more = '') => `import { defineGame } from '@ploot/engine'\nimport { speed } from './rules.js'\nexport default defineGame({ speed, startRun(ctx) { ctx.room.fill(4)${more} } })\n`
writeFileSync(path.join(root, 'games/docs/together.md'), 'All about ctx.room.')
mkdirSync(path.join(root, 'rooms'))
writeFileSync(path.join(root, 'rooms/room.ts'), 'one')

const D = await import('../src/lib/server/db')
const L = await import('../src/lib/server/ledger')
const O = await import('../src/lib/server/ai/openrouter')
const V = await import('../src/lib/server/ai/versions')
const J = await import('../src/lib/server/ai/jobs')
const S = await import('../src/lib/server/ai/scheduler')
const { runJob } = await import('../src/lib/server/ai/builder')
const router = new FakeRouter()
beforeAll(async () => { await router.start(); O.useFakeOpenRouter(router.url) })
afterAll(() => router.stop())
beforeEach(() => { router.chats = []; router.replies = []; pt.rooms = []; pt.tested = pt.played = 0; D.run(`UPDATE games SET status = 'failed'`) })

let count = 0
async function newGame(together: Together | null, rooms: object[] = [RACE], params: object = MANIFEST.params) {
  const id = `rooms${++count}`
  writeFileSync(path.join(template, 'manifest.json'), JSON.stringify({ ...MANIFEST, params, ...(rooms.length && { rooms }) }))
  writeFileSync(path.join(template, 'main.js'), rooms.length ? main() : `import { defineGame } from '@ploot/engine'\nimport { speed } from './rules.js'\nexport default defineGame({ speed })\n`)
  D.run(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, cover, economy, settings, creator, treasury, target_usd, created_at, launched_at)
         VALUES(?,?,'live','A race','fps','claude','Frost Line','FROST','Race in the snow.','/x.webp','/x.webp',?,?,'c','t',100000000,1,1)`, id, id, JSON.stringify(ECONOMY), JSON.stringify(together ? { together } : {}))
  await V.publishTemplate(D.get('SELECT * FROM games WHERE id = ?', id)!)
  L.post({ gameId: id, account: 'ops', kind: 'ops_fee', usd: 60_000_000, ref: `fee-${id}` })
  return id
}
const rooms = (id: string) => D.all<{ rooms: string | null }>('SELECT rooms FROM versions WHERE game_id = ? ORDER BY n', id).map((v) => v.rooms)
const milestone = async (id: string, which: 'playable' | 'core' = 'core') => { const job = J.createJob({ gameId: id, kind: 'milestone', milestone: which, budget: 9_000_000 })!; await runJob(job); return J.jobById(job)! }
const faster = ['edit_file', { path: 'rules.js', old: 'speed = 3', new: 'speed = 4' }] as [string, Record<string, unknown>]
const done = ['finish', { notes: 'The karts are quicker now.' }] as [string, Record<string, unknown>]
const lastTool = (i: number) => String(router.chats[i]!.body.messages.filter((m) => m.role === 'tool').at(-1)!.content)
const task = (i = 0) => JSON.stringify(router.chats[i]!.body.messages[1])

test('a template that can do it starts as "works", and one for one player has nothing to say', async () => {
  expect(rooms(await newGame(null))).toEqual(['works'])
  expect(rooms(await newGame(null, []))).toEqual([null])
  expect(pt.tested).toBe(0)
})

test('a build that works: tested once, kept for publishing, and the task says keep it', async () => {
  const id = await newGame({ way: 'versus', as: 'race' })
  router.replies = [router.tools([faster]), router.tools([done])]
  expect((await milestone(id)).status).toBe('passed')
  expect(rooms(id)).toEqual(['works', 'works'])
  expect([pt.tested, pt.played]).toEqual([1, 1])
  expect(task()).toContain('# Playing together')
  expect(task()).toContain('Keep it.')
  expect(task()).not.toContain('All about ctx.room.')
})

test('somebody alone gets the match against computers, when the game has a param for it', async () => {
  const LAST = { ...RACE, as: 'last' }, params = { ...MANIFEST.params, aloneMatch: 0 }
  for (const which of ['playable', 'core'] as const) {
    router.chats = []; router.replies = [router.tools([faster]), router.tools([done])]
    await milestone(await newGame({ way: 'both', as: 'last' }, [LAST], params), which)
    expect(task()).toContain('If the match is what the creator asked for, set it to 1,')
  }
  router.chats = []; router.replies = [router.tools([faster]), router.tools([done])]
  await milestone(await newGame({ way: 'versus', as: 'last' }, [LAST]))
  expect(task()).toContain('# Playing together'); expect(task()).not.toContain('aloneMatch')
})

test('when matches are all the creator wants, version 1 plays them alone too', async () => {
  const LAST = { ...RACE, as: 'last', line: 'Up to {n} fight until one is left.' }, params = { ...MANIFEST.params, aloneMatch: 0 }
  const first = async (t: Together, list: object[]) => { const m = JSON.parse(readFileSync(path.join(V.versionDir(await newGame(t, list, params), 1), 'manifest.json'), 'utf8')) as { params: { aloneMatch: number }; tagline: string }; return [m.params.aloneMatch, m.tagline] }
  expect(await first({ way: 'versus', as: 'last' }, [LAST])).toEqual([1, 'Race in the snow.'])
  expect((await first({ way: 'versus', as: 'fight' }, [{ ...LAST, as: 'fight' }]))[0]).toBe(2)
  // Also a game for a team, a race, and a match without computers: the run alone stays as it is.
  expect((await first({ way: 'both', as: 'last' }, [LAST]))[0]).toBe(0)
  expect((await first({ way: 'versus', as: 'race' }, [RACE]))[0]).toBe(0)
  expect((await first({ way: 'versus', as: 'last' }, [{ ...LAST, bots: false }]))[0]).toBe(0)
})

test('one that does not work is told once, then goes live and rests', async () => {
  const id = await newGame({ way: 'versus' })
  pt.rooms = [['Nothing that one player does reaches the other one.']]
  router.replies = [router.tools([faster]), router.tools([done]), router.tools([done])]
  expect((await milestone(id)).status).toBe('passed')
  expect(lastTool(2)).toContain('Not accepted yet. playing together, against each other (race): does not work\n- Nothing that one player does')
  expect(rooms(id)).toEqual(['works', 'broken'])
  expect(D.get('SELECT version_n FROM games WHERE id = ?', id)).toEqual({ version_n: 2 })
  // No bug, so nobody pays for a repair that nobody ordered.
  expect(D.all('SELECT id FROM bugs WHERE game_id = ?', id)).toEqual([])

  // The next step reads the reason and the guide.
  router.chats = []
  router.replies = [router.tools([['edit_file', { path: 'rules.js', old: 'speed = 4', new: 'speed = 5' }]]), router.tools([done])]
  const next = J.createJob({ gameId: id, kind: 'milestone', milestone: 'world', budget: 9_000_000 })!
  await runJob(next)
  expect(J.jobById(next)!.status).toBe('passed')
  expect(task()).toContain('Our test with two players failed')
  expect(task()).toContain('- Nothing that one player does reaches the other one.')
  expect(task()).toContain('All about ctx.room.')
  expect(rooms(id)).toEqual(['works', 'broken', 'works'])
})

test('a wish the game cannot do yet comes with the guide, and never in the first build', async () => {
  const id = await newGame({ way: 'team' }, [])
  router.replies = [router.tools([faster]), router.tools([done])]
  expect((await milestone(id, 'playable')).status).toBe('passed')
  expect(task()).not.toContain('# Playing together')
  router.chats = []
  router.replies = [router.tools([['edit_file', { path: 'rules.js', old: 'speed = 4', new: 'speed = 5' }]]), router.tools([done])]
  expect((await milestone(id)).status).toBe('passed')
  expect(task()).toContain('It cannot do this yet, so people play alone until you have built it: as a team')
  expect(task()).toContain('All about ctx.room.')
  expect(rooms(id)).toEqual([null, null, null])
})

test('the first build of a game people play together is not told that there are no other people', async () => {
  const NOBODY = 'There are no other people in a game', system = () => JSON.stringify(router.chats[0]!.body.messages[0])
  for (const [wish, rooms] of [[{ way: 'versus', as: 'race' }, [RACE]], [null, [RACE]]] as [Together | null, object[]][]) {
    const id = await newGame(wish, rooms)
    router.chats = []
    router.replies = [router.tools([faster]), router.tools([done])]
    expect((await milestone(id, 'playable')).status).toBe('passed')
    expect([system().includes(NOBODY), task().includes('People can play this game together already')]).toEqual(wish ? [false, true] : [true, false])
  }
})

test('nobody asked: not a word about it', async () => {
  for (const wish of [null, { way: 'alone' } as Together]) {
    const id = await newGame(wish, [])
    router.chats = []
    router.replies = [router.tools([faster]), router.tools([done])]
    expect((await milestone(id)).status).toBe('passed')
    expect(JSON.stringify(router.chats[0]!.body.messages)).not.toMatch(/playing together|All about ctx\.room/i)
  }
})

test('a build that drops what people play is refused, and one that nobody uses may go', async () => {
  const without = (id: string) => { const src = path.join(root, `drop-${id}`); V.copySource(path.join(V.versionDir(id, 1), 'src'), src); writeFileSync(path.join(src, 'manifest.json'), JSON.stringify(MANIFEST)); writeFileSync(path.join(src, 'main.js'), `import { defineGame } from '@ploot/engine'\nimport { speed } from './rules.js'\nexport default defineGame({ speed })\n`); return V.build(src, `${src}-out`, id) }
  expect(await without(await newGame({ way: 'both', as: 'race' }))).toEqual({ problems: 'People play this game together: versus (race). This build no longer has it in rooms. Put it back, and keep it working.' })
  expect(await without(await newGame({ way: 'alone' }))).toHaveProperty('manifest')
})

test('the regular check fills in what was never tested, and all of it when the program has changed', async () => {
  const a = await newGame(null), b = await newGame(null), alone = await newGame(null, [])
  D.run(`DELETE FROM kv WHERE key = 'rooms.program'`)
  await S.testRoomsNext()
  expect([rooms(a), rooms(b), rooms(alone)]).toEqual([['works'], [null], [null]])
  pt.rooms = [['A screen did not say its score.']]
  await S.testRoomsNext()
  await S.testRoomsNext()
  expect([rooms(a), rooms(b), rooms(alone), pt.tested]).toEqual([['works'], ['broken'], [null], 2])
  writeFileSync(path.join(root, 'rooms/room.ts'), 'two')
  pt.rooms = [new Error('disk is full')]
  await expect(S.testRoomsNext()).rejects.toThrow('disk is full')
  expect([rooms(a), rooms(b)]).toEqual([[null], [null]])
  // The folder that could not be tested does not keep the next one waiting.
  await S.testRoomsNext()
  expect([rooms(a), rooms(b)]).toEqual([[null], ['works']])
})
