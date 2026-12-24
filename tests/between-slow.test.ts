import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest'
import { FakeRouter, MANIFEST, sandbox } from './builder-helpers'
import { ECONOMY } from './builder-helpers'

// A server without a graphics card and with few threads. Healthy games look slow there, and a fix costs the game $3.

const root = sandbox()
/** The machine: how long one look into the page takes, and what the game says. */
const pc = vi.hoisted(() => ({ software: true, eachMs: 40, readyAfter: 0, look: 'soft', picture: '', fps: (_: { dir: string }): number => 3, stopsAt: Infinity }))
vi.mock('../src/lib/server/ai/stage', async (original) => {
  const real = await original<typeof import('../src/lib/server/ai/stage')>()
  return {
    ...real, requirePlaytest: async () => {},
    async onStage(_id: string, dir: string, _view: unknown, _signal: unknown, visit: (s: unknown) => unknown) {
      const began = Date.now()
      let told = 0, said = false
      const slow = async <T,>(v: T) => { await real.sleep(pc.eachMs); if (Date.now() - began > pc.stopsAt) await new Promise(() => {}); return v }
      const page = {
        on() {}, frames: () => [{ evaluate: async (f: () => unknown) => slow(String(f).includes('toDataURL') ? pc.picture : {}) }], mainFrame: () => null, goto: () => slow(null), screenshot: () => slow(null),
        mouse: { click: () => slow(null), move: () => slow(null) }, keyboard: { press: () => slow(null), down: () => slow(null), up: () => slow(null) },
        async evaluate(f: () => unknown) {
          const s = String(f)
          if (s.includes('getContext')) return slow(pc.software)
          if (!s.includes('.take()')) return slow(null)
          const out: object[] = [], t = Date.now() - began
          if (t >= pc.readyAfter && !said) { said = true; out.push({ t: 'ready', v: 1 }, { t: 'runStart' }) }
          if (said && t - told > 5000) { told = t; const fps = pc.fps({ dir }); out.push({ t: 'perf', fps, low: fps, drawCalls: 10, triangles: 100 }) }
          return slow(JSON.stringify(out))
        },
      }
      return visit({ context: { newPage: async () => page }, blocked: new Set(), url: () => 'http://127.0.0.1/', manifest: { ...MANIFEST, look: pc.look, moments: [] }, browser: 'test' })
    },
  }
})
const realTimer = setTimeout
vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
const D = await import('../src/lib/server/db')
const L = await import('../src/lib/server/ledger')
const O = await import('../src/lib/server/ai/openrouter')
const V = await import('../src/lib/server/ai/versions')
const J = await import('../src/lib/server/ai/jobs')
const S = await import('../src/lib/server/ai/scheduler')
const { playtest } = await import('../src/lib/server/ai/playtest')
const { runJob } = await import('../src/lib/server/ai/builder')

const dir = path.join(root, 'one')
mkdirSync(dir)
writeFileSync(path.join(dir, 'main.js'), '')
pc.picture = `data:image/png;base64,${(await sharp({ create: { width: 96, height: 54, channels: 3, background: '#111', noise: { type: 'gaussian', mean: 128, sigma: 40 } } }).png().toBuffer()).toString('base64')}`
const router = new FakeRouter()
/** Lets the clock run until the work is over. */
async function through<T>(work: Promise<T>): Promise<T> {
  let over = false
  void work.then(() => { over = true }, () => { over = true })
  while (!over) { await vi.advanceTimersByTimeAsync(400); await new Promise((r) => realTimer(r, 1)) }
  return work
}
beforeEach(() => { Object.assign(pc, { software: true, eachMs: 40, readyAfter: 0, look: 'soft', fps: () => 3, stopsAt: Infinity }); D.run(`UPDATE games SET status = 'failed'`) })
afterEach(() => { router.replies = [] })
afterAll(() => { router.stop(); vi.useRealTimers() })
const played = async (seconds?: number) => (await through(playtest('one', dir, { economy: ECONOMY, seconds }))).report

test('three frames per second without a graphics card says nothing about the game, and with one it does', async () => {
  expect(await played()).toMatchObject({ ok: true, reasons: [], software: true, fps: { average: 3 } })
  pc.software = false
  expect((await played()).reasons).toEqual(['The game runs at 3.0 frames per second. It needs at least 5.'])
})

test('a slow machine gets more time, and a game that stopped is still found', async () => {
  // Everything takes seconds, so twenty seconds of play and two pictures do not fit into the usual time.
  Object.assign(pc, { eachMs: 2500, readyAfter: 20_000 })
  const slow = await played()
  expect(slow.reasons).toEqual([])
  expect(slow.durationMs).toBeGreaterThan(50_000)
  Object.assign(pc, { eachMs: 40, readyAfter: 0, stopsAt: 12_000 })
  expect((await played()).reasons).toEqual(['The game froze and stopped answering. Look for an endless loop.'])
})

test('a realistic game loads its photos first, and is not called frozen while it does', async () => {
  Object.assign(pc, { look: 'real', readyAfter: 100_000 })
  expect(await played()).toMatchObject({ ok: true, reasons: [], look: 'real' })
  // With a graphics card 45 seconds are enough for anything that will ever start.
  Object.assign(pc, { software: false, fps: () => 50, readyAfter: 40_000 })
  expect((await played()).reasons).toEqual([])
  pc.readyAfter = 60_000
  expect((await played()).reasons.join()).toContain('did not become ready within 45 seconds')
  Object.assign(pc, { look: 'soft', readyAfter: 40_000 })
  expect((await played()).reasons.join()).toContain('did not become ready within 15 seconds')
})

let count = 0
async function newGame() {
  const id = `slow${++count}`
  D.run(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, cover, economy, creator, treasury, target_usd, created_at, launched_at)
         VALUES(?,?,'live','A calm shooter in the snow','fps','claude','Frost Line','FROST','','/uploads/logo.webp','/uploads/cover.webp',?,'c','t',100000000,1,1)`, id, id, JSON.stringify(ECONOMY))
  expect(await V.publishTemplate(D.get('SELECT * FROM games WHERE id = ?', id)!)).toBe(1)
  L.post({ gameId: id, account: 'ops', kind: 'ops_fee', usd: 60_000_000, ref: `fee-${id}` })
  return id
}

test('the regular check on such a machine orders no fix', async () => {
  const id = await newGame()
  await through(S.autofixSweep())
  expect(D.all('SELECT message FROM bugs WHERE game_id = ?', id)).toEqual([])
  expect(D.all('SELECT kind FROM jobs WHERE game_id = ?', id)).toEqual([])
  expect(D.all<{ type: string }>(`SELECT type FROM events WHERE game_id = ? AND type LIKE 'check%'`, id)).toEqual([{ type: 'check_ok' }])
})

test('a build is only too slow when the version before it runs much better on the same machine', async () => {
  await router.start()
  O.useFakeOpenRouter(router.url)
  const build = async (now: number, before: number) => {
    const id = await newGame()
    pc.fps = ({ dir }) => dir.endsWith('v1') ? before : now
    router.chats = []
    router.replies = [router.tools([['edit_file', { path: 'rules.js', old: 'speed = 3', new: 'speed = 4' }], ['finish', { notes: 'Faster movement.' }]]), router.tools([], { text: 'Hm' }), router.tools([], { text: 'Hm' }), router.tools([], { text: 'Hm' }), router.tools([], { text: 'Hm' })]
    const job = J.createJob({ gameId: id, kind: 'milestone', milestone: 'core', budget: 1_000_000 })!
    await through(runJob(job, new AbortController().signal))
    return { status: J.jobById(job)!.status, said: JSON.stringify(router.chats.slice(1).map((c) => c.body.messages)) }
  }
  expect(await build(3, 3.4)).toMatchObject({ status: 'passed' })
  const heavy = await build(1, 4)
  expect(heavy.said).toContain('The game runs at 1.0 frames per second here, and the version it began from at 4.0. Make it lighter.')
  expect(heavy.status).not.toBe('passed')
})
