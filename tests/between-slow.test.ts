import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest'
import { FakeRouter, MANIFEST, sandbox } from './builder-helpers'
import { ECONOMY } from './builder-helpers'

// A server without a graphics card and with few threads. Healthy games look slow there, and a fix costs the game $3.

const root = sandbox()
/** The machine: how long one look into the page takes, how long a picture, how many are drawn a second, and what the game says. hangs: which builds stop at stopsAt. gpu and loop: how much of a processor drawing takes, and the page itself once it has stopped answering. */
const FRESH = { software: true, eachMs: 40, readyAfter: 0, look: 'soft', fps: (_: { dir: string }): number => 3, stopsAt: Infinity, hangs: (_: { dir: string }): boolean => true, pictureMs: 0, endsAt: Infinity, ends: 0, /** Null: as many as the engine says. */ drawn: null as null | ((_: { dir: string }) => number), keeps: 1e7, gpu: 0.3, loop: 1, shaders: null as null | { tried: number; broken: string[] } }
const pc = vi.hoisted(() => ({ picture: '' })) as typeof FRESH & { picture: string }
Object.assign(pc, FRESH)
/** How many builds are being played. */
const stages = vi.hoisted(() => ({ open: 0, /** The stage whose picture is worked on in real time, so the clock must not run away. */ real: null as object | null }))
vi.mock('../src/lib/server/ai/stage', async (original) => {
  const real = await original<typeof import('../src/lib/server/ai/stage')>()
  const { Pulse } = await import('../src/lib/server/ai/pulse')
  return {
    ...real, requirePlaytest: async () => {},
    async onStage(_id: string, dir: string, _view: unknown, _signal: unknown, visit: (s: unknown) => unknown) {
      const began = Date.now()
      const mine = {}, goesOn = () => { if (stages.real === mine) stages.real = null }
      stages.open++
      let told = 0, said = false
      const slow = async <T,>(v: T) => { await real.sleep(pc.eachMs); if (Date.now() - began > pc.stopsAt && pc.hangs({ dir })) await new Promise(() => {}); return v }
      const look = (s: string) => (s.includes('toDataURL') ? (stages.real = mine, pc.picture) : s.includes('plootShaders') ? pc.shaders : s.includes('.frames') ? Math.floor((Date.now() - began) / 1000 * (pc.drawn ?? pc.fps)({ dir })) : {})
      const page = {
        on() { return page }, frames: () => [{ url: () => 'http://127.0.0.1/game', evaluate: async (f: () => unknown) => { if (String(f).includes('pictures')) goesOn(); if (String(f).includes('.raf(')) await real.sleep(pc.pictureMs); return slow(look(String(f))) } }], mainFrame: () => null, goto: () => slow(null), screenshot: () => slow(null),
        mouse: { click: () => slow(null), move: () => slow(null) }, keyboard: { press: () => slow(null), down: () => slow(null), up: () => slow(null) },
        async evaluate(f: () => unknown) {
          const s = String(f)
          goesOn()
          if (!s.includes('.take()')) return slow(null)
          const out: object[] = [], t = Date.now() - began
          if (t >= pc.readyAfter && !said) { said = true; out.push({ t: 'ready', v: 1 }, { t: 'runStart' }) }
          if (said && t - told > 5000) { told = t; const fps = pc.fps({ dir }); out.push({ t: 'perf', fps, low: fps, drawCalls: 10, triangles: 100 }) }
          return slow(JSON.stringify(out))
        },
      }
      // What the browser says about itself, also while the page hangs.
      const stopped = () => (pc.hangs({ dir }) ? Math.max(0, Date.now() - began - pc.stopsAt) / 1000 : 0)
      const line = {
        on(what: string, f: () => void) { if (what === 'Inspector.targetCrashed' && pc.endsAt < Infinity && pc.ends-- > 0) setTimeout(f, pc.endsAt) }, once() {},
        async send(what: string) {
          if (what === 'SystemInfo.getProcessInfo') return { processInfo: [{ type: 'browser', id: 1, cpuTime: 1 }, { type: 'renderer', id: 2, cpuTime: stopped() * pc.loop }, { type: 'GPU', id: 3, cpuTime: (Date.now() - began) / 1000 * pc.gpu }] }
          return what === 'Performance.getMetrics' ? { metrics: [{ name: 'ThreadTime', value: stopped() * pc.loop }, { name: 'JSHeapUsedSize', value: pc.keeps }] } : {}
        },
      }
      Object.assign(page, { context: () => ({ newCDPSession: async () => line }) })
      const pulse = new Pulse(line as never, page as never)
      try {
        return await visit({ context: { newPage: async () => page }, blocked: new Set(), url: () => 'http://127.0.0.1/', manifest: { ...MANIFEST, look: pc.look, moments: [] }, browser: 'test', software: pc.software, gone: () => false, watch: async () => pulse })
      } finally { pulse.stop(); goesOn(); stages.open-- }
    },
  }
})
const realTimer = setTimeout, atOnce = setImmediate
vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
const D = await import('../src/lib/server/db')
const L = await import('../src/lib/server/ledger')
const O = await import('../src/lib/server/ai/openrouter')
const V = await import('../src/lib/server/ai/versions')
const J = await import('../src/lib/server/ai/jobs')
const S = await import('../src/lib/server/ai/scheduler')
const { playtest } = await import('../src/lib/server/ai/playtest')
const { runJob } = await import('../src/lib/server/ai/builder')
const { safetyView } = await import('../src/app/admin/safety-server')

const dir = path.join(root, 'one')
mkdirSync(dir)
writeFileSync(path.join(dir, 'main.js'), '')
pc.picture = `data:image/png;base64,${(await sharp({ create: { width: 96, height: 54, channels: 3, background: '#111', noise: { type: 'gaussian', mean: 128, sigma: 40 } } }).png().toBuffer()).toString('base64')}`
const router = new FakeRouter()
/** Lets the clock run until the work is over. */
async function through<T>(work: Promise<T>): Promise<T> {
  let over = false
  void work.then(() => { over = true }, () => { over = true })
  while (!over) { await vi.advanceTimersByTimeAsync(1000); await new Promise((r) => { if (stages.open && !stages.real) atOnce(r); else realTimer(r, 1) }) }
  return work
}
beforeEach(() => { Object.assign(pc, FRESH); D.run(`UPDATE games SET status = 'failed'`) })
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

test('a game that waits for its turn is not one that hangs: nobody is charged for that, and nothing is filed', async () => {
  // The same silence, but the page uses no processor time. Something else does.
  Object.assign(pc, { stopsAt: 3000, loop: 0, gpu: 0.1 })
  await expect(played()).rejects.toThrow(/too slow to finish a playtest in 8 minutes\. That says nothing about the game/)
  // Not ready after eight minutes, and still at work.
  Object.assign(pc, { stopsAt: Infinity, readyAfter: Infinity, gpu: 0.08, eachMs: 1500 })
  await expect(played()).rejects.toMatchObject({ name: 'PlaytestUnavailable' })
  // Nobody works on anything any more, or it has used more than any game needs: that is an answer.
  Object.assign(pc, { gpu: 0, eachMs: 40 })
  expect((await played()).reasons).toEqual(['The game did not become ready within 15 seconds.'])
  Object.assign(pc, { gpu: 1 })
  const busy = await played()
  expect(busy.reasons).toEqual(['The game did not become ready within 15 seconds.'])
  expect(busy.durationMs).toBeGreaterThan(55_000)
}, 120_000)

test('a game that works a little for ever and never gets ready is not blamed on the machine', async () => {
  // It answers at once and gets its pictures at once, so nobody keeps it waiting. Before, this took eight minutes and no answer came.
  Object.assign(pc, { readyAfter: Infinity, gpu: 0.08 })
  const report = await played()
  expect(report.reasons).toEqual(['The game did not become ready within 15 seconds.'])
  expect(report.durationMs).toBeLessThan(100_000)
  // The page answers at once here too, and still waits for whatever draws. That can be the machine.
  Object.assign(pc, { pictureMs: 4000 })
  await expect(played()).rejects.toMatchObject({ name: 'PlaytestUnavailable' })
}, 120_000)

test('the process of a game that has ended is not a slow machine, and its memory says why', async () => {
  // The page around it lives on. Before, it was waited for eight minutes, and then the machine was blamed. Once can be
  // another program that needed the memory, so it is played again.
  Object.assign(pc, { endsAt: 6000, ends: 1 })
  expect(await played()).toMatchObject({ ok: true, reasons: [] })
  Object.assign(pc, { ends: 2 })
  const twice = await played()
  expect(twice.reasons).toEqual([expect.stringMatching(/^The browser page crashed while playing/)])
  expect(twice.durationMs).toBeLessThan(20_000)
  Object.assign(pc, { ends: 2, keeps: 9e8 })
  expect((await played()).reasons).toEqual([expect.stringMatching(/^The game keeps more and more memory/)])
  // Nobody has to wait until it ends.
  Object.assign(pc, { endsAt: Infinity, keeps: 2e9 })
  const full = await played()
  expect(full.reasons).toEqual([expect.stringMatching(/^The game keeps more and more memory/)])
  expect(full.durationMs).toBeLessThan(20_000)
})

test('a picture without an end is the game, and so is a shader that only fails on a graphics card', async () => {
  Object.assign(pc, { stopsAt: 3000, loop: 0, gpu: 2 })
  expect((await played()).reasons).toEqual(['The game froze in the middle of a picture. Look for an endless loop in a shader.'])
  Object.assign(pc, { ...FRESH, shaders: { tried: 12, broken: ["ERROR: 0:7: 'colour' : undeclared identifier"] } })
  expect(await played()).toMatchObject({ ok: false, shaders: 12, reasons: [expect.stringContaining("does not build on a graphics card, and what it should draw is missing there. ERROR: 0:7: 'colour'")] })
})

test('a realistic game loads its photos first, and is not called frozen while it does', async () => {
  Object.assign(pc, { look: 'real', readyAfter: 100_000 })
  expect(await played()).toMatchObject({ ok: true, reasons: [], look: 'real' })
  // With a graphics card 45 seconds are enough for anything that will ever start.
  Object.assign(pc, { software: false, gpu: 0.1, fps: () => 50, readyAfter: 40_000 })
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

test('a check that could not be finished files nothing, and the next game gets its turn', async () => {
  const [id, next] = [await newGame(), await newGame()]
  Object.assign(pc, { stopsAt: 3000, loop: 0, gpu: 0.1 })
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
  await through(S.autofixSweep())
  expect(quiet.mock.calls.flat().filter((l) => /too slow to finish/.test(String(l)))).toHaveLength(2)
  quiet.mockRestore()
  for (const g of [id, next]) {
    expect(D.all('SELECT message FROM bugs WHERE game_id = ?', g)).toEqual([])
    expect(D.all(`SELECT type FROM events WHERE game_id = ? AND type LIKE 'check%'`, g)).toEqual([])
    expect(D.get<{ at: number }>('SELECT last_autofix_at at FROM games WHERE id = ?', g)!.at).toBeGreaterThan(0)
  }
}, 120_000)

test('a build that nobody could test costs no try and no more money: it waits, and is tested before the model is asked again', async () => {
  await router.start()
  O.useFakeOpenRouter(router.url)
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
  const id = await newGame(), feed = () => D.all<{ message: string }>(`SELECT message FROM events WHERE game_id = ? AND type = 'progress' ORDER BY rowid`, id).map((e) => e.message)
  router.replies = [router.tools([['edit_file', { path: 'rules.js', old: 'speed = 3', new: 'speed = 4' }], ['finish', { notes: 'Faster movement.' }]])]
  Object.assign(pc, { stopsAt: 3000, loop: 0, gpu: 0.1 })
  const job = J.createJob({ gameId: id, kind: 'milestone', milestone: 'core', budget: 1_000_000 })!
  router.chats = []
  await through(runJob(job, new AbortController().signal))
  expect(J.jobById(job)).toMatchObject({ status: 'queued', attempt: 0 })
  expect(feed()).toEqual([
    'The new build is being played on a slow machine. This can take a few minutes.',
    'The server is busy right now, so testing the new build takes longer.',
    'The server is too busy to test the new build right now. It tries again in a few minutes. Nothing is lost.',
  ])
  const asked = router.chats.length, spent = J.jobById(job)!.spent_usd
  // Still too slow: the model is not asked, and the feed does not fill up.
  await through(runJob(job, new AbortController().signal))
  expect(J.jobById(job)).toMatchObject({ status: 'queued', attempt: 0, spent_usd: spent })
  expect(router.chats).toHaveLength(asked)
  expect(feed().filter((m) => /Nothing is lost/.test(m))).toHaveLength(1)
  // A better day. The files are still there.
  Object.assign(pc, FRESH)
  router.replies = [router.tools([['finish', { notes: 'Faster movement.' }]])]
  await through(runJob(job, new AbortController().signal))
  expect(J.jobById(job)).toMatchObject({ status: 'passed' })
  quiet.mockRestore(); router.stop()
}, 180_000)

test('a build that nobody can play is at fault when the version before it can be played at once', async () => {
  await router.start()
  O.useFakeOpenRouter(router.url)
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
  const id = await newGame()
  // It hangs without using the processor: that looks like a machine that gives it no turn.
  Object.assign(pc, { stopsAt: 3000, loop: 0, gpu: 0.1, hangs: ({ dir }: { dir: string }) => !dir.endsWith('v1') })
  router.chats = []
  router.replies = [router.tools([['edit_file', { path: 'rules.js', old: 'speed = 3', new: 'speed = 4' }], ['finish', { notes: 'Faster movement.' }]]), router.tools([], { text: 'Hm' }), router.tools([], { text: 'Hm' }), router.tools([], { text: 'Hm' }), router.tools([], { text: 'Hm' })]
  const job = J.createJob({ gameId: id, kind: 'milestone', milestone: 'core', budget: 1_000_000 })!
  await through(runJob(job, new AbortController().signal))
  // It does not wait for a better day for ever: the model hears what is wrong.
  expect(JSON.stringify(router.chats.slice(1).map((c) => c.body.messages))).toContain('could not be played to an end in two tries of eight minutes, and the version it began from could')
  expect(J.jobById(job)!.status).toBe('failed')
  expect(D.get('SELECT version_n n FROM games WHERE id = ?', id)).toEqual({ n: 1 })
  quiet.mockRestore(); router.stop()
}, 180_000)

test('a build that waits for a better day waits longer every time, and after an hour the admin hears of it', async () => {
  await router.start()
  O.useFakeOpenRouter(router.url)
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
  const id = await newGame(), waits: number[] = [], told = () => safetyView().alerts.map((a) => a.title).filter((t) => /too busy to test/.test(t))
  router.replies = [router.tools([['edit_file', { path: 'rules.js', old: 'speed = 3', new: 'speed = 4' }], ['finish', { notes: 'Faster movement.' }]])]
  Object.assign(pc, { stopsAt: 3000, loop: 0, gpu: 0.1 })
  const job = J.createJob({ gameId: id, kind: 'milestone', milestone: 'core', budget: 1_000_000 })!
  const before = L.budget(id)
  for (let i = 0; i < 6; i++) {
    await through(runJob(job, new AbortController().signal))
    waits.push(Math.round((J.jobById(job)!.lease_until! - Date.now()) / 60_000))
    if (!i) expect(told()).toEqual([])
  }
  expect(waits).toEqual([5, 10, 20, 40, 60, 60])
  expect(told()).toEqual(['One build waits because this server is too busy to test it'])
  // Nothing was spent on waiting, no try was used up, and the money is still set aside for this build.
  expect(J.jobById(job)).toMatchObject({ status: 'queued', attempt: 0 })
  expect(L.budget(id).spent).toBe(J.jobById(job)!.spent_usd)
  expect(L.budget(id).spent + L.budget(id).reserved).toBe(before.spent + before.reserved)
  Object.assign(pc, FRESH)
  router.replies = [router.tools([['finish', { notes: 'Faster movement.' }]])]
  await through(runJob(job, new AbortController().signal))
  expect(J.jobById(job)).toMatchObject({ status: 'passed' })
  expect(told()).toEqual([])
  quiet.mockRestore(); router.stop()
}, 240_000)

test('somebody waits for a first version, so it tries again within half a minute before it waits longer', async () => {
  await router.start()
  O.useFakeOpenRouter(router.url)
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
  const id = await newGame(), waits: number[] = []
  router.chats = []
  router.replies = [router.tools([['edit_file', { path: 'rules.js', old: 'speed = 3', new: 'speed = 4' }], ['finish', { notes: 'Faster movement.' }]])]
  Object.assign(pc, { stopsAt: 3000, loop: 0, gpu: 0.1 })
  const job = J.createJob({ gameId: id, kind: 'milestone', milestone: 'playable', budget: 500_000 })!
  for (let i = 0; i < 6; i++) {
    await through(runJob(job, new AbortController().signal))
    // To five seconds, because a busy machine is late with the look at it.
    waits.push(Math.round((J.jobById(job)!.lease_until! - Date.now()) / 5000) * 5)
  }
  expect(waits).toEqual([25, 25, 25, 25, 300, 600])
  // The model is not asked again for that.
  expect(router.chats).toHaveLength(1)
  expect(D.all(`SELECT 1 FROM events WHERE game_id = ? AND message LIKE '%It tries again in half a minute. Nothing is lost.'`, id)).toHaveLength(1)
  Object.assign(pc, FRESH)
  J.failJob(J.jobById(job)!, 'over', 'over')
  quiet.mockRestore(); router.stop()
}, 240_000)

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
  // Where the engine says one picture a second for both, because it cannot say less, the work for each still tells.
  pc.drawn = ({ dir }) => dir.endsWith('v1') ? 1 : 0.12
  const worse = await build(1, 1)
  expect(worse.said).toMatch(/One picture takes \d+ times as much work as in the version it began from\. Make it lighter\./)
  expect(worse.status).not.toBe('passed')
  pc.drawn = ({ dir }) => dir.endsWith('v1') ? 1 : 0.4
  expect(await build(1, 1)).toMatchObject({ status: 'passed' })
})
