import { createHash } from 'node:crypto'
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import bs58 from 'bs58'
import sharp from 'sharp'
import nacl from 'tweetnacl'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { blankEconomy } from '../src/lib/rules'
import type { Draft } from '../src/lib/types'
import { FakeRouter, pictureFailed, pictureLost, pictureReply, type Seen } from './builder-helpers'

// The painted cover of a coin: ordered when the coin is live, paid once, and never the same as somebody else's. The coins
// are launched for real on the demo chain. OpenRouter is scripted and the browser is pretend.

const DATA = mkdtempSync(path.join(tmpdir(), 'ploot-queue-'))
Object.assign(process.env, {
  DATA_DIR: DATA, CHAIN_MODE: 'demo', AI_MODE: 'openrouter', OPENROUTER_API_KEY: 'test-key-not-real', SESSION_SECRET: 'x'.repeat(40),
  SITE_URL: 'http://localhost:3101', STARTER_BUDGET_USD: '0.5', DEMO_AI_LIMIT_USD: '1000', STARTERS_A_DAY: '1000',
})
const stage = vi.hoisted(() => ({ view: null as unknown as (gameId: string) => Promise<Buffer>, taken: 0 }))
vi.mock('../src/lib/server/ai/stage', async (original) => ({
  ...(await original<typeof import('../src/lib/server/ai/stage')>()),
  onStage: (gameId: string) => { stage.taken++; return stage.view(gameId) },
}))
vi.spyOn(console, 'error').mockImplementation(() => {})
vi.spyOn(console, 'warn').mockImplementation(() => {})

const D = await import('../src/lib/server/db')
const L = await import('../src/lib/server/ledger')
const O = await import('../src/lib/server/ai/openrouter')
const C = await import('../src/lib/server/ai/cover')
const Orders = await import('../src/lib/server/ai/cover-orders')
const Q = await import('../src/lib/server/ai/cover-queue')
const F = await import('../src/lib/server/first-cover')
const S = await import('../src/lib/server/ai/scheduler')
const Stops = await import('../src/lib/server/stops')
const { PlaytestUnavailable } = await import('../src/lib/server/ai/stage')
const games = await import('../src/lib/server/games')
const launch = await import('../src/lib/server/launch')
const { imageFile, saveImage } = await import('../src/lib/server/uploads')
const { GET: news } = await import('../src/app/api/covers/route')
const { GET: drawn } = await import('../src/app/api/covers/[file]/route')
const { GET: shared } = await import('../src/app/g/[slug]/opengraph-image/route')
const { sharePicture } = await import('../src/lib/server/share')

const router = new FakeRouter()
/** Somebody new for each coin: a wallet gets the starter money at once for two coins a day only. */
const somebody = () => bs58.encode(nacl.sign.keyPair().publicKey), creator = somebody()
const never = new AbortController().signal
const hash = (b: Buffer | string) => createHash('sha256').update(b).digest('hex')
/** Shapes that belong to one text, so that no two look alike. */
async function picture(text: string, width = 192, height = 108) {
  const h = createHash('sha512').update(text).digest()
  const small = Buffer.from(Array.from({ length: 48 }, (_, i) => h[i]!))
  return sharp(small, { raw: { width: 4, height: 4, channels: 3 } }).resize(width, height, { kernel: 'nearest', fit: 'fill' }).png().toBuffer()
}
let logo = ''
let draft: Draft
beforeAll(async () => {
  await router.start()
  logo = await saveImage(await picture('logo', 256, 256), { width: 512, height: 512 })
  draft = {
    name: 'Neon Arena', symbol: 'NEON', logo, description: 'Waves of robots.', links: {}, prompt: 'A neon arena shooter with waves of robots', builder: 'claude', higgsfield: false, plugins: {},
    settings: { dials: {}, look: {}, minutes: 0, news: '', wishes: { core: 'A giant robot spider as the boss' }, never: '' }, economy: blankEconomy(),
  }
})
afterAll(() => { router.stop(); D.db().close(); rmSync(DATA, { recursive: true, force: true }) })

let painted = 0
beforeEach(() => {
  router.chats = []; router.pictures = []; router.replies = []; router.generations = {}; router.lookups = 0
  O.useFakeOpenRouter(router.url)
  D.run(`UPDATE games SET status = 'failed'`); D.run('DELETE FROM covers'); D.run('DELETE FROM jobs'); D.run(`DELETE FROM kv WHERE key LIKE 'ai.%' OR key = 'worker.lease'`)
  stage.taken = 0
  stage.view = (id) => picture(`view ${id}`)
  router.paint = null
})
/** The painter answers every request with another picture. */
const paintAll = async (n: number, cost = 0.05) => { router.replies = await Promise.all(Array.from({ length: n }, async () => { const n = ++painted; return pictureReply(await picture(`painted ${n}`, 960, 540), cost, `gen-p${n}`) })) }

async function prepared(d: Partial<Draft> = {}) {
  // The same draft twice within an hour is one coin. These tests want a new one each time.
  D.run(`UPDATE intents SET created_at = 1 WHERE kind = 'launch'`)
  const creator = somebody(), p = await launch.prepareLaunch({ ...draft, ...d }, creator, 0n)
  return { id: p.gameId, pay: () => launch.settleIntent(p.signable.intent, `demo:${p.signable.intent}`, creator) }
}
async function coin(d: Partial<Draft> = {}) {
  const p = await prepared(d)
  await p.pay()
  // These are about the picture, and the first build holds all the rest of the money.
  D.run('DELETE FROM jobs WHERE game_id = ?', p.id)
  return p.id
}
const row = (id: string) => games.gameById(id)!
const order = (id: string) => D.get<import('../src/lib/server/ai/cover-orders').Order>('SELECT * FROM covers WHERE game_id = ?', id)
const spent = (id: string) => D.all<{ usd: number; ref: string; note: string }>(`SELECT usd, ref, note FROM ledger WHERE game_id = ? AND kind = 'ai_spend' ORDER BY id`, id)
const cover = (id: string) => games.coverOf(row(id))
const now = (id: string) => D.run('UPDATE covers SET next_at = 0, asked_at = asked_at - 60000 WHERE game_id = ?', id)
const bytes = async (id: string) => { const g = row(id); return readFileSync(g.cover ? imageFile(g.cover)! : await F.firstCoverFile(g)) }
const workerRuns = () => D.kvSet('worker.lease', { id: 'w', until: Date.now() + 60_000 })
const ask = async (...mints: string[]) => (await (await news(new Request(`http://localhost:3101/api/covers?of=${mints.join(',')}`), { params: Promise.resolve({}) })).json()) as { covers: Record<string, { cover: string; coverComing: string | null }> }

test('a launch that nobody pays for costs nothing. A live coin orders its cover before any build and keeps the money for it', async () => {
  const p = await prepared()
  Orders.orderMissing()
  await C.coverSweep()
  expect(await Q.paintNext(never)).toBe(false)
  expect([order(p.id), stage.taken, router.pictures.length]).toEqual([undefined, 0, 0])

  // The site gives a dollar. The other tests here go by half of one, which is too little for a build.
  const { env } = await import('../src/lib/server/env')
  env().STARTER_BUDGET_USD = 1
  try { await p.pay() } finally { env().STARTER_BUDGET_USD = 0.5 }
  expect(order(p.id)).toMatchObject({ state: 'waiting', held_usd: 80_000, paid: 0 })
  // The first build is in line at once and takes what is there, but not that.
  expect(L.budget(p.id)).toMatchObject({ earned: 1_000_000, spent: 0, reserved: 1_000_000, available: 0 })
  expect(D.get('SELECT milestone, budget_usd FROM jobs WHERE game_id = ?', p.id)).toEqual({ milestone: 'playable', budget_usd: 920_000 })

  // The painter waits for the title view, because that is what he goes by.
  await paintAll(1, 0.0487)
  expect(await Q.paintNext(never)).toBe(false)
  await C.coverSweep()
  const view = cover(p.id)
  expect(view).toMatch(/^\/uploads\//)
  expect(await Q.paintNext(never)).toBe(true)
  expect(cover(p.id)).not.toBe(view)
  expect(await sharp(await bytes(p.id)).metadata()).toMatchObject({ format: 'webp', width: 1536, height: 864 })
  expect(spent(p.id)).toEqual([{ usd: -48_700, ref: 'gen-p1', note: 'cover picture' }])
  expect(order(p.id)).toMatchObject({ state: 'done', held_usd: 0, paid: 1, asked: null, tries: 0 })
  // What was not needed is free again.
  expect(L.budget(p.id)).toMatchObject({ spent: 48_700, reserved: 920_000, available: 31_300 })
  const { body } = router.pictures[0]!
  expect(body).toMatchObject({ model: 'openai/gpt-image-2.6-sunburst', quality: 'high', aspect_ratio: '16:9' })
  for (const words of ['neon arena shooter', 'giant robot spider']) expect(body.prompt).toContain(words)
  const seen = Buffer.from(body.input_references![0]!.image_url.url.split(',')[1]!, 'base64')
  expect(await sharp(seen).metadata()).toMatchObject({ format: 'jpeg', width: 1024, height: 576 })
  expect(D.all(`SELECT message FROM events WHERE game_id = ? AND type = 'cover'`, p.id)).toEqual([{ message: 'The game has its own cover picture now.' }])
  // Settled a second time, looked for a second time: still one picture.
  await launch.confirmLaunch(p.id, 'x'); Orders.orderMissing(); Q.resetPainters(); await C.coverSweep()
  expect(await Q.paintNext(never)).toBe(false)
  expect(router.pictures).toHaveLength(1)
}, 60_000)

test('the painter goes by the brief of the questions, and never tells what it says about coins', async () => {
  const id = await coin({
    prompt: 'A neon arena shooter with waves of robots. The best 3 share 5% of the pot every hour',
    settings: { ...draft.settings, never: 'Sudden loud noises.' },
    brief: { game: 'A first-person shooter. Robots march through a flooded arcade.', must: [{ id: 'm1', text: 'The weapons are strange inventions.', step: 'core' }], never: ['Spider webs.'], not: [{ wish: 'crossplay with a console', id: 'together' }], coins: ['The best 3 share 5% of the pot every hour'] },
  })
  await C.coverSweep()
  await paintAll(1)
  expect(await Q.paintNext(never)).toBe(true)
  const { prompt } = router.pictures[0]!.body
  for (const words of ['Robots march through a flooded arcade.', 'Also wanted: The weapons are strange inventions.', '<without>\nSpider webs\nSudden loud noises\n</without>', 'giant robot spider']) expect(prompt).toContain(words)
  expect(prompt).not.toMatch(/waves of robots|share|5%|console/)
}, 60_000)

test('the lock comes first: what it refuses orders no picture, and a live coin has its version, its brief and its order', async () => {
  const count = () => ['games', 'versions', 'briefs', 'covers', 'intents'].map((t) => D.get<{ n: number }>(`SELECT COUNT(*) n FROM ${t}`)!.n)
  const before = count()
  const chess = { prompt: 'Chess against a slow old owl in a tree house' }
  await expect(launch.prepareLaunch({ ...draft, ...chess }, creator, 0n)).rejects.toMatchObject({ status: 409, code: 'open_kind' })
  await expect(launch.prepareLaunch({ ...draft, prompt: 'A neon arena shooter where everybody talks over voice chat' }, creator, 0n)).rejects.toMatchObject({ status: 409, code: 'open_wish' })
  Orders.orderMissing()
  await C.coverSweep()
  expect([count(), stage.taken, router.pictures.length]).toEqual([before, 0, 0])

  // With a game picked in its place it starts, and everything a cover needs is there in the moment the coin is live.
  const p = await prepared({ ...chess, start: 'puzzle' })
  expect([row(p.id).version_n, order(p.id)]).toEqual([1, undefined])
  await p.pay()
  expect(row(p.id)).toMatchObject({ status: 'live', version_n: 1, template: 'puzzle' })
  expect(order(p.id)).toMatchObject({ state: 'waiting', held_usd: 80_000 })
  expect(JSON.parse(D.get<{ brief: string }>('SELECT brief FROM briefs WHERE game_id = ?', p.id)!.brief).not).toMatchObject([{ id: 'kind', how: 'instead' }])

  await C.coverSweep()
  await paintAll(1)
  expect(await Q.paintNext(never)).toBe(true)
  const { prompt } = router.pictures[0]!.body
  expect(prompt).toContain('slow old owl')
  expect(prompt).toContain('The stranger asked for another kind of game, which cannot be made')
}, 60_000)

test('30 coins of one kind launched at once have 30 different pictures at every step', async () => {
  // The same name, words and logo, which is the hardest case.
  const ids = await Promise.all(Array.from({ length: 30 }, (_, i) => coin({ links: { website: `https://example.com/${i}` } })))
  expect(new Set(ids.map((id) => row(id).template)).size).toBe(1)
  const step = async () => {
    expect(ids.map(cover).filter((c) => c.startsWith('/brand/'))).toEqual([])
    expect(new Set(ids.map(cover)).size).toBe(30)
    expect(new Set((await Promise.all(ids.map(bytes))).map(hash)).size).toBe(30)
  }
  await step()
  expect(ids.map(cover).every(F.isFirstCover)).toBe(true)

  // All title views look the same, as they can in the first days. One coin gets it, the others keep what they have.
  stage.view = () => picture('the same for everybody')
  for (const _ of ids) await C.coverSweep()
  await step()
  expect(ids.filter((id) => row(id).cover !== null)).toHaveLength(1)

  await paintAll(30)
  await Promise.all(Array.from({ length: 4 }, async () => { while (await Q.paintNext(never)); }))
  await step()
  expect(ids.every((id) => order(id)!.state === 'done')).toBe(true)
  expect(router.pictures).toHaveLength(30)
  // The camera, the moment and the light are drawn by lot for each, also when all the words of the creators are the same.
  // Two in thirty can draw the same. Each had a picture to go by.
  expect(new Set(router.pictures.map((p: Seen) => p.body.prompt)).size).toBeGreaterThan(24)
  expect(router.pictures.every((p: Seen) => p.body.input_references?.length === 1)).toBe(true)
  for (const id of ids) expect(spent(id)).toHaveLength(1)
}, 180_000)

test('two workers at once: one picture', async () => {
  const id = await coin()
  await C.coverSweep()
  await paintAll(5)
  const did = await Promise.all(Array.from({ length: 5 }, () => Q.paintNext(never)))
  expect(did.filter(Boolean)).toHaveLength(1)
  expect([router.pictures.length, spent(id).length, order(id)!.paid]).toEqual([1, 1, 1])
})

test('a worker that lost its place stops and changes nothing any more', async () => {
  const id = await coin()
  await C.coverSweep()
  router.replies = [{ headers: { 'x-generation-id': 'gen-slow' }, sse: [], hang: true }]
  const stop = new AbortController()
  const first = Q.paintNext(stop.signal)
  await vi.waitFor(() => expect(order(id)!.asked).toBe('gen-slow'))
  // It hangs, its lease runs out, and somebody else takes over. The request was finished and billed after all.
  D.run('UPDATE covers SET lease_until = 0')
  router.generations = { 'gen-slow': 0.05 }
  await paintAll(1)
  expect(await Q.paintNext(never)).toBe(true)
  const after = { order: order(id), cover: cover(id), spent: spent(id) }
  expect(after).toMatchObject({ order: { state: 'done', paid: 2 }, spent: [{ ref: 'gen-slow' }, { usd: -50_000 }] })
  stop.abort()
  await first
  expect({ order: order(id), cover: cover(id), spent: spent(id) }).toEqual(after)
})

test('a crash while a picture is being made: its price is looked up first, booked once, and there is one more try at most', async () => {
  const id = await coin()
  await C.coverSweep()
  // Killed right after the request was sent, twice in a row. Both were billed.
  for (const [i, gen] of ['gen-c1', 'gen-c2'].entries()) {
    D.run(`UPDATE covers SET state = 'painting', owner = 'dead', lease_until = ?, asked = ?, asked_at = ?, next_at = 0 WHERE game_id = ?`, Date.now() + 80_000, gen, Date.now() - 5000, id)
    // Until the lease is over or a new worker starts, nobody touches it.
    expect(await Q.paintNext(never)).toBe(false)
    Q.resetPainters()
    router.generations[gen] = 0.05
    if (i === 0) {
      router.replies = [pictureLost('gen-c2')]
      await Q.paintNext(never)
      expect(order(id)).toMatchObject({ state: 'waiting', paid: 1, asked: 'gen-c2', tries: 1 })
    }
  }
  await Q.paintNext(never)
  expect(order(id)).toMatchObject({ state: 'given_up', paid: 2, held_usd: 0 })
  expect(router.pictures).toHaveLength(1)
  expect(spent(id).map((s) => [s.usd, s.ref])).toEqual([[-50_000, 'gen-c1'], [-50_000, 'gen-c2']])
  // Also not after a restart. The title view stays.
  Q.resetPainters()
  expect(await Q.paintNext(never)).toBe(false)
  expect(cover(id)).toMatch(/^\/uploads\//)
})

test('a restart in the middle: the request that was cut off was not billed, so the picture is made once', async () => {
  const id = await coin()
  await C.coverSweep()
  router.replies = [{ headers: { 'x-generation-id': 'gen-r1' }, sse: [], hang: true }]
  const stop = new AbortController()
  const work = Q.paintNext(stop.signal)
  await vi.waitFor(() => expect(order(id)!.asked).toBe('gen-r1'))
  stop.abort()
  await work
  expect(order(id)).toMatchObject({ state: 'waiting', asked: 'gen-r1', tries: 0, paid: 0 })
  Q.resetPainters()
  await paintAll(1)
  // There is no record yet. It may only be late, so nothing is sent for a minute.
  await Q.paintNext(never)
  expect(router.pictures).toHaveLength(1)
  now(id)
  await Q.paintNext(never)
  expect(order(id)).toMatchObject({ state: 'done', paid: 1 })
  expect([router.pictures.length, spent(id).length]).toEqual([2, 1])
})

test('an unclear answer is never followed by a second picture before its price is known', async () => {
  const id = await coin()
  await C.coverSweep()
  router.replies = [pictureLost('gen-u1')]
  await Q.paintNext(never)
  expect(order(id)).toMatchObject({ state: 'waiting', asked: 'gen-u1', tries: 1 })
  // Nobody answers the question about the price, for hours.
  const url = router.url
  O.useFakeOpenRouter('http://127.0.0.1:1')
  for (let i = 0; i < 4; i++) { now(id); await Q.paintNext(never) }
  expect(order(id)).toMatchObject({ state: 'waiting', asked: 'gen-u1', tries: 1, paid: 0 })
  expect(spent(id)).toEqual([])
  // After a day it is booked at the most it can have been, and the second and last try starts.
  D.run('UPDATE covers SET next_at = 0, asked_at = asked_at - 90000000')
  await Q.paintNext(never)
  expect(spent(id)).toEqual([{ usd: -80_000, ref: 'gen-u1', note: 'cover picture (no answer, so the full price is assumed)' }])
  O.useFakeOpenRouter(url)
  await paintAll(1)
  now(id)
  await Q.paintNext(never)
  expect(order(id)).toMatchObject({ state: 'done', paid: 2 })
})

test('a database put back from a copy paints again at most once, and its books say so', async () => {
  const id = await coin()
  await C.coverSweep()
  const [file, old, late] = [path.join(DATA, 'ploot.db'), path.join(DATA, 'old.db'), path.join(DATA, 'late.db')]
  D.db().exec(`VACUUM INTO '${old.replaceAll('\\', '/')}'`)
  await paintAll(3)
  await Q.paintNext(never)
  D.db().exec(`VACUUM INTO '${late.replaceAll('\\', '/')}'`)
  const put = (copy: string) => {
    D.db().close(); delete (globalThis as { __plootDb?: unknown }).__plootDb
    for (const end of ['-wal', '-shm']) rmSync(file + end, { force: true })
    copyFileSync(copy, file)
    Q.resetPainters(); Orders.orderMissing()
  }
  // A copy from after the picture knows it.
  put(late)
  expect(await Q.paintNext(never)).toBe(false)
  // One from before does not, and neither do its books. It pays once more and then knows.
  put(old)
  await C.coverSweep()
  expect(await Q.paintNext(never)).toBe(true)
  expect(await Q.paintNext(never)).toBe(false)
  expect([router.pictures.length, spent(id).length, order(id)!.paid]).toEqual([2, 1, 1])
})

test('a refused picture is tried without a fight, then without the words of the creator, and then the title view stays', async () => {
  const id = await coin({ prompt: 'An arena shooter with something a filter does not like' })
  await C.coverSweep()
  const view = cover(id)
  router.replies = Array.from({ length: 3 }, () => pictureFailed('Rejected by the safety system.', 'moderation_blocked'))
  for (const refused of [1, 2]) {
    await Q.paintNext(never)
    expect(order(id)).toMatchObject({ state: 'waiting', refused, tries: 0, asked: null })
  }
  await Q.paintNext(never)
  expect(order(id)).toMatchObject({ state: 'given_up', refused: 3, held_usd: 0, paid: 0 })
  const asked = router.pictures.map((p) => p.body.prompt)
  expect(asked.map((p) => p.includes('a filter does not like'))).toEqual([true, true, false])
  expect(asked.map((p) => p.includes('There is no fight in this picture'))).toEqual([false, true, true])
  for (const words of ['neon arena', 'spider']) expect(asked.map((p) => p.includes(words))).toEqual([true, true, false])
  Q.resetPainters()
  expect(await Q.paintNext(never)).toBe(false)
  expect([cover(id), spent(id), L.budget(id).available]).toEqual([view, [], 500_000])
})

test('a failure is tried again with growing pauses, then the title view stays until the worker starts again', async () => {
  const id = await coin()
  await C.coverSweep()
  const view = cover(id)
  const waits: number[] = []
  for (let i = 0; i < 5; i++) {
    router.replies = Array.from({ length: 3 }, () => pictureFailed('Upstream error'))
    const from = Date.now()
    expect(await Q.paintNext(never)).toBe(true)
    waits.push(Math.round((order(id)!.next_at - from) / 1000 / 5) * 5)
    if (i < 4) expect(await Q.paintNext(never)).toBe(false)
    now(id)
  }
  expect(waits.slice(0, 4)).toEqual([30, 120, 600, 3600])
  expect(order(id)).toMatchObject({ state: 'given_up', tries: 5, paid: 0, held_usd: 0 })
  expect([cover(id), spent(id)]).toEqual([view, []])
  // A wrong setting is put right with a restart.
  Q.resetPainters()
  await paintAll(1)
  await Q.paintNext(never)
  expect(order(id)).toMatchObject({ state: 'done', paid: 1 })
})

test('without a browser the painter goes by the words alone, and at once', async () => {
  const id = await coin()
  stage.view = async () => { throw new PlaytestUnavailable('No browser here') }
  await expect(C.coverSweep()).rejects.toThrow('No browser')
  await paintAll(1)
  expect(await Q.paintNext(never)).toBe(true)
  const { body } = router.pictures[0]!
  expect(body.input_references).toBeUndefined()
  expect(body.prompt).not.toContain('attached picture')
  expect(order(id)!.state).toBe('done')
  // Nobody opens it again every three seconds.
  await C.coverSweep()
  expect(stage.taken).toBe(1)
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 11 * 60_000 })
  stage.view = (g) => picture(`view ${g}`)
  const next = await coin()
  await C.coverSweep()
  vi.useRealTimers()
  expect(row(next).cover).toMatch(/^\/uploads\//)
})

test('coins from before get a picture too, and one that was painted long ago keeps it', async () => {
  const [old, painted] = [await coin(), await coin()]
  D.run('DELETE FROM covers')
  D.run(`UPDATE games SET cover = '/uploads/long-ago.webp' WHERE id = ?`, painted)
  Orders.orderMissing(); Orders.orderMissing()
  expect([order(old)!.state, order(painted)!.state]).toEqual(['waiting', 'done'])
  await C.coverSweep()
  await paintAll(2)
  while (await Q.paintNext(never));
  expect([router.pictures.length, cover(painted)]).toEqual([1, '/uploads/long-ago.webp'])
  expect(order(old)!.state).toBe('done')
})

test('a game spends only what it has: without money the cover waits, takes nothing from the build, and is painted when fees come in', async () => {
  const id = await coin()
  await C.coverSweep()
  D.run('DELETE FROM covers')
  L.recordSpend(id, null, 'gen-before', 0.47, 'a build')
  Orders.orderMissing()
  expect(order(id)!.held_usd).toBe(30_000)
  await Q.paintNext(never)
  expect(order(id)).toMatchObject({ state: 'waiting', held_usd: 0, tries: 0 })
  expect(router.pictures).toHaveLength(0)
  expect(L.budget(id).available).toBe(30_000)
  L.post({ gameId: id, account: 'ops', kind: 'ops_fee', usd: 1_000_000, ref: 'fees' })
  now(id)
  await paintAll(1)
  await Q.paintNext(never)
  expect(order(id)!.state).toBe('done')
  expect(L.budget(id)).toMatchObject({ spent: 520_000, reserved: 0 })
})

test('a page only promises a cover when one is being painted, and the news about it are one small answer', async () => {
  const id = await coin()
  const { mint } = row(id)
  const state = () => Orders.coverComing(row(id))
  // No worker, so nobody paints.
  expect(state()).toBeNull()
  workerRuns()
  expect(state()).toBe('painting')
  expect(games.gameCard(row(id))).toMatchObject({ coverComing: 'painting', cover: F.firstCover(row(id)) })
  O.pauseAi('No credit')
  expect(state()).toBe('soon')
  D.run(`DELETE FROM kv WHERE key = 'ai.pause'`)
  Stops.stop('building', 'the test')
  expect(state()).toBe('soon')
  rmSync(path.join(DATA, 'stop'), { recursive: true })
  expect(state()).toBe('painting')
  router.replies = Array.from({ length: 3 }, () => pictureFailed('Upstream error'))
  await C.coverSweep(); await Q.paintNext(never)
  // It failed and waits for its next try, so nobody is painting right now.
  expect(state()).toBe('soon')
  now(id)
  await paintAll(1)
  await Q.paintNext(never)
  expect(await ask(mint!, 'nobody', mint!)).toEqual({ covers: { [mint!]: { cover: row(id).cover, coverComing: null } } })
})

test('the drawn picture is served without a worker, and an address from an older version is not kept', async () => {
  const id = await coin()
  const get = (file: string) => drawn(new Request(`http://localhost:3101/covers/${file}`), { params: Promise.resolve({ file }) })
  const file = path.basename(cover(id))
  const res = await get(file)
  expect([res.status, res.headers.get('cache-control')]).toEqual([200, 'public, max-age=31536000, immutable'])
  expect(await sharp(Buffer.from(await res.arrayBuffer())).metadata()).toMatchObject({ format: 'webp', width: 1200, height: 800 })
  expect((await get(file.replace('.1.', '.7.'))).headers.get('cache-control')).toBe('public, max-age=60')
  for (const bad of ['nobody-1.1.webp', '..%2f..%2fploot.db', `${id}.webp`]) expect((await get(bad)).status).toBe(404)
})

test('the picture for chats follows the cover, under a new address each time, and is not kept for long before the last one', async () => {
  const id = await coin()
  const { slug } = row(id)
  const look = async () => {
    // Asked at the address from the very beginning every time, like a chat that has read the page before.
    const res = await shared(new Request(`http://localhost:3101/g/${slug}/opengraph-image?v=old`), { params: Promise.resolve({ slug }) })
    return { at: sharePicture(`/g/${slug}`, games.gameCard(row(id))).url, kept: res.headers.get('cache-control'), hash: hash(Buffer.from(await res.arrayBuffer())) }
  }
  workerRuns()
  const seen = [await look()]
  await C.coverSweep(); seen.push(await look())
  await paintAll(1); await Q.paintNext(never); seen.push(await look())
  expect(seen.map((s) => s.kept)).toEqual(['public, max-age=60', 'public, max-age=60', 'public, max-age=3600'])
  expect(new Set(seen.map((s) => s.at)).size).toBe(3)
  expect(new Set(seen.map((s) => s.hash)).size).toBe(3)
})

test('what is no picture is never hung: rubbish, one colour, a stamp. A game pays for two of those at most, and a giant one is made small', async () => {
  const flat = (width: number, height: number, background: string) => sharp({ create: { width, height, channels: 3, background } }).png().toBuffer()
  for (const [i, wrong] of [Buffer.from('not a picture'), await flat(1536, 864, '#000'), await picture('a stamp', 16, 9), await sharp(await picture('cut off', 1536, 864)).png().toBuffer().then((b) => b.subarray(0, b.length / 2))].entries()) {
    const id = await coin()
    await C.coverSweep()
    const view = cover(id)
    router.replies = [pictureReply(wrong, 0.05, `gen-w${i}a`), pictureReply(wrong, 0.05, `gen-w${i}b`)]
    await Q.paintNext(never)
    expect(order(id)).toMatchObject({ state: 'waiting', paid: 1, tries: 1, asked: null })
    now(id)
    await Q.paintNext(never)
    expect(order(id)).toMatchObject({ state: 'given_up', paid: 2, held_usd: 0 })
    expect([cover(id), spent(id).map((s) => s.usd)]).toEqual([view, [-50_000, -50_000]])
    Q.resetPainters()
    expect(await Q.paintNext(never)).toBe(false)
  }
  const id = await coin()
  await C.coverSweep()
  router.replies = [pictureReply(await picture('giant', 7680, 4320), 0.05, 'gen-giant')]
  await Q.paintNext(never)
  expect(order(id)).toMatchObject({ state: 'done', paid: 1 })
  expect(await sharp(await bytes(id)).metadata()).toMatchObject({ width: 1536, height: 864 })
})

test('a database that fails while a picture is painted does not take the worker down', async () => {
  const id = await coin()
  D.run('UPDATE covers SET created_at = 1')
  const beats: (() => void)[] = []
  const timer = vi.spyOn(globalThis, 'setInterval').mockImplementation(((f: () => void) => { beats.push(f); return 0 }) as never)
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
  const good = pictureReply(await picture('beat', 960, 540), 0.05, 'gen-beat')
  router.replies = [() => {
    D.run('ALTER TABLE covers RENAME TO away')
    try { for (const beat of beats) expect(beat).not.toThrow() } finally { D.run('ALTER TABLE away RENAME TO covers') }
    return good
  }]
  try { await Q.paintNext(new AbortController().signal) } finally { timer.mockRestore(); quiet.mockRestore() }
  expect(beats.length).toBeGreaterThan(0)
  expect(order(id)).toMatchObject({ state: 'done' })
})

test('two coins that get the very same picture do not show the same one', async () => {
  const ids = [await coin(), await coin()]
  for (const _ of ids) await C.coverSweep()
  const same = await picture('the same for both', 960, 540)
  router.replies = [pictureReply(same, 0.05, 'gen-s1'), pictureReply(same, 0.05, 'gen-s2')]
  while (await Q.paintNext(never));
  expect(ids.map((id) => order(id)!.state)).toEqual(['done', 'done'])
  const [a, b] = await Promise.all(ids.map(async (id) => sharp(await bytes(id)).resize(24, 14, { fit: 'fill' }).raw().toBuffer()))
  expect(a!.reduce((n, v, i) => n + Math.abs(v - b![i]!), 0) / a!.length).toBeGreaterThan(11)
})

test.each(['gives up', 'has no money', 'is stopped by the owner'])('a title view like somebody else’s gets no second look while an AI is about to paint, and one as soon as that %s', async (why) => {
  const ids = [await coin(), await coin()]
  stage.view = () => picture('the same for everybody')
  for (const _ of ids) await C.coverSweep()
  expect(stage.taken).toBe(2)
  const drawn = ids.find((id) => row(id).cover === null)!
  D.run('UPDATE covers SET tries = ?, held_usd = 0, next_at = 0 WHERE game_id = ?', why === 'gives up' ? 9 : 0, drawn)
  if (why === 'has no money') L.recordSpend(drawn, null, 'gen-all', 0.5, 'a build')
  if (why === 'is stopped by the owner') Stops.stop('building', 'the test')
  D.run(`UPDATE covers SET next_at = 9e15 WHERE game_id <> ?`, drawn)
  await Q.paintNext(never)
  rmSync(path.join(DATA, 'stop'), { recursive: true, force: true })
  expect(router.pictures).toHaveLength(0)
  expect(order(drawn)!.state).toBe(why === 'gives up' ? 'given_up' : 'waiting')
  // The first look is the same as before, the second one is of somebody playing.
  let looks = 0
  stage.view = () => picture(looks++ ? 'playing' : 'the same for everybody')
  await C.coverSweep()
  expect([looks, cover(drawn).startsWith('/uploads/')]).toEqual([2, true])
  // Being tried again and again does not bring more looks.
  now(drawn)
  if (why === 'has no money') await Q.paintNext(never)
  await C.coverSweep()
  expect(looks).toBe(2)
})

test('the admin page hears about covers that fail, but not about those that a filter refused or that wait for money', async () => {
  expect(Orders.coverTrouble()).toBeNull()
  const [failed, refused, poor] = [await coin(), await coin(), await coin()]
  D.run(`UPDATE covers SET state = 'given_up', tries = 5, error = 'OpenRouter has no picture model "x/y".' WHERE game_id = ?`, failed)
  D.run(`UPDATE covers SET state = 'given_up', refused = 3, error = 'The safety filter refused this picture.' WHERE game_id = ?`, refused)
  D.run(`UPDATE covers SET tries = 1, error = ? WHERE game_id = ?`, `${Orders.NO_MONEY} money yet.`, poor)
  expect(Orders.coverTrouble()).toEqual({ coins: 1, why: 'OpenRouter has no picture model "x/y".' })
})
