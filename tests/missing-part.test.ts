import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Action } from '../src/lib/director'
import { settingsSchema } from '../src/lib/types'
import { ECONOMY, FakeRouter, MAIN, MANIFEST, sandbox } from './builder-helpers'

// What a creator asks for and no finished part does: it becomes one card right after the first version, it is built by itself
// within minutes, and whatever comes of it, players keep the version they have and the plan goes on. Scripted model, no browser.

const root = sandbox({ DEMO_AI_LIMIT_USD: '1000', DESIGN_FIRST: 'on' })
const pt = vi.hoisted(() => ({ next: [] as object[], usual: {} as object, seen: [] as { dir: string; seconds?: number }[], shot: Buffer.alloc(0), rooms: 0, together: 0, most: 0, wait: 0, hang: false }))
vi.mock('../src/lib/server/ai/stage', async (original) => ({ ...(await original<typeof import('../src/lib/server/ai/stage')>()), requirePlaytest: async () => {} }))
const busy = async () => { pt.together++; pt.most = Math.max(pt.most, pt.together); await new Promise((r) => setTimeout(r, pt.wait)); pt.together-- }
vi.mock('../src/lib/server/ai/playtest', async (original) => ({
  ...(await original<typeof import('../src/lib/server/ai/playtest')>()),
  playtest: async (_: string, dir: string, o: { seconds?: number; signal?: AbortSignal } = {}) => {
    pt.seen.push({ dir, seconds: o.seconds })
    if (pt.hang && !/[\\/]v\d+$/.test(dir)) await new Promise((_, no) => o.signal!.addEventListener('abort', () => no(new Error('Stopped')), { once: true }))
    if (o.seconds === 60) await busy()
    // The version that is live has nothing of the new part.
    const now = /[\\/]v\d+$/.test(dir) ? {} : { ...pt.usual, ...(o.seconds === 60 ? {} : pt.next.shift()) }
    return { screenshot: pt.shot, report: { ok: true, reasons: [], readyMs: 500, runStarted: true, runsEnded: 1, bestScore: 10, errors: [], blocked: [], blank: false, fps: { average: 60, low: 50 }, drawCalls: 50, triangles: 90_000, moments: [], rules: [], stands: [], waiting: [], software: false, browser: 'test', durationMs: 1, ...now } }
  },
}))
vi.mock('../src/lib/server/ai/roomtest', async (original) => ({ ...(await original<typeof import('../src/lib/server/ai/roomtest')>()), testTogether: async () => { pt.rooms++; await busy(); return [] } }))
const D = await import('../src/lib/server/db'), L = await import('../src/lib/server/ledger'), O = await import('../src/lib/server/ai/openrouter'), V = await import('../src/lib/server/ai/versions'), J = await import('../src/lib/server/ai/jobs')
const S = await import('../src/lib/server/ai/scheduler'), M = await import('../src/lib/server/ai/missing-part'), P = await import('../src/lib/server/direct'), K = await import('../src/lib/server/ai/design'), N = await import('../src/lib/server/building')
const { runJob } = await import('../src/lib/server/ai/builder')

const LIMITS = { ...M.PART }
const router = new FakeRouter()
beforeAll(async () => {
  await router.start(); O.useFakeOpenRouter(router.url); pt.shot = await sharp({ create: { width: 960, height: 540, channels: 3, background: '#224466' } }).jpeg().toBuffer()
  const label = (id: string, o: object) => { const dir = path.join(root, 'games/parts', id); mkdirSync(dir, { recursive: true }); writeFileSync(path.join(dir, 'part.json'), JSON.stringify({ id, v: 1, what: 'Something that this game can do.', look: ['soft'], tried: ['fps'], cost: 1, matches: true, touch: true, ...o })) }
  label('rules', { name: 'The rules', from: 'fps', how: 'set', files: ['rules.js'] })
  label('carry', { name: 'Carry a case', from: 'own', how: 'take', files: ['carry.js'], words: ['carry (?:a|the) case'] })
  writeFileSync(path.join(root, 'games/parts/carry/carry.js'), 'export const carry = 1\n')
})
afterAll(() => router.stop())
beforeEach(() => { vi.stubEnv('PARTS', 'on'); Object.assign(M.PART, LIMITS); Object.assign(pt, { next: [], usual: {}, seen: [], rooms: 0, most: 0, wait: 0, hang: false }); router.chats = []; router.replies = []; D.run(`UPDATE games SET status = 'failed'`); D.run(`DELETE FROM kv WHERE key = 'parts.times'`) })
afterEach(() => { vi.unstubAllEnvs() })

const row = (id: string) => D.get<import('../src/lib/server/db').GameRow>('SELECT * FROM games WHERE id = ?', id)!
const events = (id: string) => D.all<{ message: string }>('SELECT message FROM events WHERE game_id = ? ORDER BY id', id).map((e) => e.message)
const cards = (id: string) => P.planView(row(id)).rows.filter((r) => r.own)
const live = (id: string) => D.all<{ n: number }>(`SELECT n FROM versions WHERE game_id = ? AND status = 'live'`, id).map((v) => v.n)
type Parts = { name: string; is: 'here' | 'change' | 'missing'; note: string }[]
const PLAN = (parts: Parts, move = 'Tap swing') => ({
  title: 'Snow', world: 'A valley of snow with a village.', picture: 'A figure in the snow.', hands: 'Walk along the wall.', choice: 'Left or right.', move: { name: move, what: 'Hold the key near a corner to swing around it.', when: 'somebody swings', taught: 'At the start.', miss: 'Nothing.' },
  camera: '', handling: '', goal: 'Reach the top.', end: '', art: 'Soft snow and wood.', screen: '', sound: '', parts,
})
let count = 0
/** A new coin whose first version is just live, with this money for the AI. */
async function coin(prompt = 'A calm walk through a snowy valley with a grappling hook', o: { usd?: number; parts?: Parts; move?: string; settings?: object; first?: boolean } = {}) {
  const id = `miss${++count}`
  D.run(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, cover, economy, settings, creator, treasury, target_usd, created_at, launched_at, mint)
         VALUES(?,?,'live',?,'fps','claude','Frost Line','FROST','Snow.','/uploads/logo.webp','/uploads/cover.webp',?,?,'creator','treasury',100000000,?,?,?)`,
    id, id, prompt, JSON.stringify(ECONOMY), JSON.stringify(settingsSchema.parse(o.settings ?? {})), Date.now(), Date.now(), `mint-${id}`)
  expect(await V.publishTemplate(row(id))).toBe(1)
  if (o.parts) K.savePlan(id, { at: 1, design: PLAN(o.parts, o.move) })
  if (o.usd !== 0) L.post({ gameId: id, account: 'ops', kind: 'ops_fee', usd: (o.usd ?? 5) * 1e6, ref: `fee-${id}` })
  if (o.first !== false) D.run(`INSERT INTO jobs(id, game_id, kind, milestone, status, budget_usd, spent_usd, attempt, created_at, started_at, finished_at) VALUES(?,?,'milestone','playable','passed',1,1,1,1,1,2)`, `${id}-first`, id)
  return id
}
/** What the scheduler has put in the line. */
const next = (id: string) => { S.scheduleBuilds(); return D.get<import('../src/lib/server/db').JobRow>(`SELECT * FROM jobs WHERE game_id = ? AND status = 'queued'`, id) }

const write = (path: string, content: string): [string, Record<string, unknown>] => ['write_file', { path, content }]
const does = (...calls: [string, Record<string, unknown>][]) => router.tools(calls, { cost: 0.02 })
const HOOK = `export const hook = (ctx) => { if (ctx.input.pressed('hook')) ctx.moment('part-hook') }\n`
const JOINED = MAIN.replace("import { speed }", "import { hook } from './hook.js'\nimport { speed }").replace('{ speed })', '{ speed, update: hook })')
/** The new part as a good AI builds it. */
const built = (id: string, code = HOOK, m: object = {}): [string, Record<string, unknown>][] => {
  const now = JSON.parse(readFileSync(path.join(V.versionDir(id, row(id).version_n!), 'src/manifest.json'), 'utf8')) as { controls: object[] }
  return [write('hook.js', code), write('main.js', JOINED), write('manifest.json', JSON.stringify({ ...now, controls: [...now.controls, { keys: 'E', action: 'Throw the hook' }], moments: [{ key: 'part-hook', label: 'somebody swings on the hook' }], ...m }))]
}
const NOTES: [string, Record<string, unknown>] = ['finish', { notes: 'There is a hook now. Throw it at a tower and swing.' }]
const ends = (n = 4) => Array.from({ length: n }, () => does(NOTES))
const said = (i: number) => String(router.chats[i]!.body.messages.filter((m) => m.role === 'tool').at(-1)!.content)

// ---- The card ---------------------------------------------------------------------------------------------

describe('one card from the words of the creator', () => {
  test('directly after the first version, before the core step, and it starts by itself', async () => {
    const id = await coin(), job = next(id)
    expect(cards(id).map((c) => [c.name, c.most, c.state])).toEqual([['Build a missing part: grappling hook', 1_000_000, 'now']])
    expect(job).toMatchObject({ kind: 'request', budget_usd: 1_000_000, instructions: 'Build a missing part: grappling hook' })
    expect(events(id).join(' ')).toContain('The grappling hook comes next, because no finished part does it. It starts right away.')
    expect(P.planView(row(id)).rows.map((r) => r.id === job!.card ? 'part' : r.id).slice(0, 3)).toEqual(['playable', 'part', 'core'])
    // Asked again and again, it stays one.
    S.scheduleBuilds(); S.scheduleBuilds()
    expect(cards(id)).toHaveLength(1)
  })
  test('none for an idea that only the plan had, for what a part does, for a place, or for what the first version has', async () => {
    const parts: Parts = [{ name: 'Grappling hook', is: 'missing', note: 'Swing between towers.' }, { name: 'Carry a case', is: 'missing', note: '' }, { name: 'Village', is: 'missing', note: 'Wooden houses.' }, { name: 'Speed', is: 'missing', note: 'x' }]
    const id = await coin('A calm walk with some speed through a village, and I carry a case', { parts })
    expect(next(id)?.kind).not.toBe('request')
    expect(cards(id)).toEqual([])
  })
  test('one for a thing that is on no list of ours, when the plan and the creator both name it', async () => {
    const id = await coin('A calm walk where I play the flute to calm the wolves', { parts: [{ name: 'Flute', is: 'missing', note: 'Its tune makes wolves sleep.' }] })
    expect(next(id)).toMatchObject({ kind: 'request' })
    expect(cards(id)[0]!.name).toBe('Build a missing part: Flute')
    // Everybody reads what is built right now, and there stand only words of our own.
    D.run(`UPDATE jobs SET status = 'running', lease_until = NULL WHERE game_id = ? AND status = 'queued'`, id)
    const now = (await N.buildingNow()).now.find((b) => b.game.slug === id)!
    expect([now.what, now.takes]).toEqual(['Something its creator asked for and no finished part does: a part that was missing.', null])
  })
  test('none when the creator never wants it, when it is the special move, and none for a coin without parts', async () => {
    const never = await coin(undefined, { settings: { never: 'Grappling hooks' } }); expect(next(never)?.kind).not.toBe('request')
    const move = await coin(undefined, { parts: [], move: 'Grappling hook' })
    // The first version of the AI has it.
    cpSync(V.versionDir(move, 1), V.versionDir(move, 2), { recursive: true }); writeFileSync(path.join(V.versionDir(move, 2), 'manifest.json'), JSON.stringify({ ...MANIFEST, moments: [{ key: 'special-move', label: 'somebody swings' }] })); D.run('UPDATE games SET version_n = 2 WHERE id = ?', move); expect(next(move)?.kind).not.toBe('request')
    vi.stubEnv('PARTS', 'off'); const old = await coin(); vi.stubEnv('PARTS', 'on'); expect(next(old)?.kind).not.toBe('request')
    const first = await coin(undefined, { first: false }); expect(next(first)).toMatchObject({ milestone: 'playable' })
    for (const id of [never, move, old, first]) expect(cards(id)).toEqual([])
  })
  test('the first version is told to leave it alone, and an old coin is told nothing', async () => {
    const id = await coin(undefined, { first: false }), src = path.join(V.versionDir(id, 1), 'src')
    const c = { game: row(id), job: { kind: 'milestone', milestone: 'playable' }, from: 1, bugs: [], redo: null, resumed: false, orders: { locks: [], tests: [], before: {} }, ws: { root: src, original: { ...MANIFEST, moments: [], dials: [], rooms: [], without: [], look: 'soft' } } } as unknown as Parameters<typeof M.laterPart>[0]
    expect(M.laterPart(c).join()).toContain('- grappling hook')
    rmSync(path.join(src, 'parts.json'))
    expect(M.laterPart(c)).toEqual([])
  })
  test('half a dollar is enough to begin, and without it the page says how much is missing', async () => {
    const id = await coin(undefined, { usd: 0.2 })
    expect(next(id)).toBeUndefined()
    expect(events(id).at(-1)).toContain('It starts by itself as soon as $0.30 more in trading fees has come in.')
    expect(P.planView(row(id)).next).toMatchObject({ go: false, why: 'money', missing: 300_000 })
    L.post({ gameId: id, account: 'ops', kind: 'ops_fee', usd: 400_000, ref: `more-${id}` })
    expect(next(id)).toMatchObject({ kind: 'request', budget_usd: 600_000 })
  })
  test('one after the other, and more than two dollars only with a word of the creator', async () => {
    const id = await coin('A walk with a grappling hook, a jetpack and portal guns', { usd: 20 }), first = next(id)!
    expect(cards(id)).toHaveLength(1)
    D.run(`UPDATE jobs SET status = 'passed', spent_usd = 1700000, started_at = 1, finished_at = ? WHERE id = ?`, Date.now(), first.id)
    D.run(`INSERT INTO versions(game_id, n, status, notes, job_id, created_at) VALUES(?,2,'archived','A hook.',?,1)`, id, first.id)
    expect(next(id)?.kind).toBe('milestone')
    const card = cards(id).find((c) => c.name.includes('jetpack'))!
    expect(card.state).toBe('out')
    expect(events(id).join(' ')).toContain('It is in the game: the grappling hook.')
    expect(events(id).join(' ')).toContain('waits on the plan until the creator puts it back')
    D.run(`DELETE FROM jobs WHERE game_id = ? AND status = 'queued'`, id)
    P.direct(row(id), 'creator', [{ do: 'unskip', id: card.id } as Action])
    expect(next(id)).toMatchObject({ kind: 'request', card: card.id })
  })
})

// ---- Building it --------------------------------------------------------------------------------------------

describe('while it is built', () => {
  test('it goes live when everything holds, with its file written down, and the AI reads only what it needs', async () => {
    const id = await coin(undefined, { usd: 60 }), job = next(id)!
    pt.usual = { moments: ['part-hook'] }; pt.wait = 40
    router.replies = [does(...built(id), ['playtest', {}]), does(NOTES)]
    await runJob(job.id)
    expect(J.jobById(job.id)).toMatchObject({ status: 'passed', error: null })
    expect(row(id).version_n).toBe(2)
    expect(JSON.parse(readFileSync(path.join(V.versionDir(id, 2), 'src/parts.json'), 'utf8'))).toMatchObject({ parts: [{ id: 'rules' }, { id: 'own-grappling-hook', files: ['hook.js'] }] })
    // The long runs and the matches are tried at the same time, once for these files.
    expect([pt.most, pt.rooms, pt.seen.filter((s) => s.seconds === 60).length]).toEqual([3, 1, 2])
    // What our own note changed is not played again: two tests of the build at most, and one of the version before it.
    expect(pt.seen.filter((s) => s.seconds !== 60 && !/v1$/.test(s.dir))).toHaveLength(1)
    const task = JSON.stringify(router.chats[0]!.body.messages[1])
    for (const x of ['a part that is missing', 'You have 8 minutes', 'part-hook', '--- main.js ---', 'rules.js: Something that this game can do.']) expect(task).toContain(x)
    for (const x of ['--- rules.js ---', 'Shop items', 'Goal:']) expect(task).not.toContain(x)
    const told = events(id)
    expect(told.filter((e) => /grappling hook/.test(e))).toEqual([expect.stringContaining('comes next'), 'The grappling hook is funded with $1.00 and is next in line.', 'Building the grappling hook, this takes a few minutes.', 'Testing the grappling hook.', 'It is in the game: the grappling hook.'])
    expect(cards(id)).toEqual([])
    expect(next(id)).toMatchObject({ milestone: 'core' })
  })
  test('a moment that only the test player rings, an old file that changed or a build that nobody can use goes back to the AI', async () => {
    const id = await coin(), job = next(id)!
    pt.usual = { moments: ['part-hook'] }
    router.replies = [
      does(...built(id, 'export const hook = (ctx) => { if (ctx.bot.active) ctx.moment("part-hook") }\n'), ['playtest', {}]), does(NOTES),
      does(write('hook.js', 'export const hook = 1\n'), write('main.js', JOINED.replace('update: hook', "update: (ctx) => ctx.moment('part-hook')")), ['playtest', {}]), does(NOTES),
      does(...built(id, HOOK, { scoring: { label: 'Score', maxPerSecond: 900, maxPerRun: 50_000 } }), ['playtest', {}]), does(NOTES),
      does(...built(id), ['playtest', {}]), does(NOTES),
    ]
    await runJob(job.id)
    expect(said(2)).toContain('has to ring where a player does it')
    expect(said(4)).toContain('has to ring where a player does it')
    expect(said(6)).toContain('scoring limits')
    expect(J.jobById(job.id)!.status).toBe('passed')
  })
  test('a model that never comes to an end is a failed try, and the next one begins at once', async () => {
    const id = await coin(), job = next(id)!
    M.PART.model = 150
    router.replies = [{ ...router.tools([], { text: 'Hm' }), hang: true }]
    await runJob(job.id)
    expect(J.jobById(job.id)).toMatchObject({ status: 'failed' })
    expect(J.jobById(job.id)!.error).toContain('It used all its time')
    expect(events(id).at(-1)).toBe('The first try at the grappling hook did not work out. It used all its time before anything was ready. Version 1 stays live and unchanged. The AI tries it once more right away, and it knows what went wrong.')
    const second = next(id)!
    expect(second).toMatchObject({ kind: 'request', status: 'queued' }); expect(second.id).not.toBe(job.id)
    expect(cards(id)).toHaveLength(1)
  })
  test('the second try gets the files and the reason of the first', async () => {
    const id = await coin(), job = next(id)!
    router.replies = [does(...built(id), ['playtest', {}]), ...ends(3)]
    await runJob(job.id)
    expect(J.jobById(job.id)!.status).toBe('failed')
    expect(existsSync(V.jobDir(id, job.id))).toBe(true)
    router.chats = []; pt.usual = { moments: ['part-hook'] }
    router.replies = [does(write('hook.js', HOOK.replace('hook = ', 'hook = /* nearer */ ')), ['playtest', {}]), does(NOTES)]
    const second = next(id)!
    await runJob(second.id)
    const task = JSON.stringify(router.chats[0]!.body.messages[1])
    for (const x of ['The first try did not go live', 'Our test player never came', '--- hook.js ---']) expect(task).toContain(x)
    expect(J.jobById(second.id)!.status).toBe('passed')
    expect(existsSync(V.jobDir(id, job.id))).toBe(false)
  })
  test('after two failures its creator gets a clear answer with parts that are ready, nothing live has changed, and the plan goes on', async () => {
    const id = await coin(undefined, { usd: 60 }), was = readFileSync(path.join(V.versionDir(id, 1), 'main.js'), 'utf8')
    for (let i = 0; i < 2; i++) { router.replies = [does(...built(id), ['playtest', {}]), ...ends(3)]; await runJob(next(id)!.id) }
    const last = 'We could not build “grappling hook”. It never worked in our test. Version 1 stays live and unchanged. Close to it and ready: carry a case. Change the text of the card, take one of these, or leave it out.'
    expect(events(id).at(-1)).toBe(last)
    expect([row(id).version_n, live(id), readFileSync(path.join(V.versionDir(id, 1), 'main.js'), 'utf8')]).toEqual([1, [1], was])
    expect(cards(id)[0]).toMatchObject({ state: 'stuck', why: events(id).at(-1) })
    const core = next(id)!
    expect(core).toMatchObject({ milestone: 'core' })
    // Only its creator can start another one, and that is one try.
    J.failJob(core, 'x', 'x'); D.run(`DELETE FROM jobs WHERE id = ?`, core.id)
    P.direct(row(id), 'creator', [{ do: 'again', id: cards(id)[0]!.id } as Action])
    const more = D.tx(() => { M.tendMissing(row(id)); return cards(id)[0]! })
    expect(M.partOf(id, more.id)).toMatchObject({ left: 0 })
  })
  test('everything together ends after its minutes, also while a test hangs or waits for a place', async () => {
    const id = await coin(undefined, { usd: 60 }), job = next(id)!
    M.PART.end = 1200; pt.hang = true
    router.replies = [does(...built(id), ['playtest', {}]), ...ends(3)]
    const began = Date.now()
    await runJob(job.id)
    expect(Date.now() - began).toBeLessThan(5000)
    expect(J.jobById(job.id)).toMatchObject({ status: 'failed', error: 'It used all its time.' })
    expect(events(id).at(-1)).toContain('We could not build “grappling hook”. It used all its time. Version 1 stays live')
    expect(next(id)).toMatchObject({ milestone: 'core' })
    // One that nobody has taken from the line.
    const other = await coin(undefined, { usd: 60 }), waits = next(other)!
    D.run('UPDATE jobs SET created_at = created_at - 5000 WHERE id = ?', waits.id)
    expect(next(other)).toMatchObject({ milestone: 'core' })
    expect(J.jobById(waits.id)!.status).toBe('failed')
    expect(events(other).join(' ')).toContain('Our builders were busy with other games')
  })
  test('a worker that stops does not count as a try, and the time that is used stays used', async () => {
    const id = await coin(), job = next(id)!, stop = new AbortController()
    router.replies = [() => { setTimeout(() => stop.abort(), 50); return { ...router.tools([], { text: 'Hm' }), hang: true } }]
    await runJob(job.id, stop.signal)
    expect(J.jobById(job.id)!.status).toBe('queued')
    expect(cards(id)).toHaveLength(1)
  })
})

test('how long it takes is only said when it was measured', async () => {
  expect(M.buildingLine({ name: 'a jetpack', ours: 'jetpack' })).toBe('Building the jetpack, this takes a few minutes.')
  D.kvSet('parts.times', [240_000, 300_000, 900_000])
  expect(M.buildingLine({ name: 'a jetpack', ours: 'jetpack' })).toBe('Building the jetpack, usually about 5 minutes.')
})
