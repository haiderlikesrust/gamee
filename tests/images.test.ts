import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import sharp from 'sharp'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { FakeHiggsfield, FakeRouter, pictureReply, sandbox } from './builder-helpers'

// Pictures against scripted copies of both providers: who draws, who gets paid, and where the key goes.

const SECRET = 'hf-secret-for-tests'
sandbox({ HIGGSFIELD_KEY_ID: 'hf-id-for-tests', HIGGSFIELD_KEY_SECRET: SECRET, DEMO_AI_LIMIT_USD: '1' })
const D = await import('../src/lib/server/db')
const O = await import('../src/lib/server/ai/openrouter')
const H = await import('../src/lib/server/ai/higgsfield')
const { makeImage, ImageRefused } = await import('../src/lib/server/ai/images')

const router = new FakeRouter()
const hf = new FakeHiggsfield()
/** Belongs to somebody else. Must never be asked anything. */
const stranger = { hits: 0, url: '', server: undefined as unknown as Server }
let png: Buffer
const log: string[] = []

beforeAll(async () => {
  await Promise.all([router.start(), hf.start()])
  stranger.server = createServer((_req, res) => { stranger.hits++; res.end('{}') })
  await new Promise<void>((r) => stranger.server.listen(0, '127.0.0.1', r))
  stranger.url = `http://127.0.0.1:${(stranger.server.address() as AddressInfo).port}`
  png = await sharp({ create: { width: 90, height: 60, channels: 3, background: '#224466' } }).png().toBuffer()
  vi.spyOn(console, 'warn').mockImplementation((line: string) => { log.push(line) })
})
afterAll(() => { router.stop(); hf.stop(); stranger.server.close() })
beforeEach(() => {
  router.chats = []; router.replies = []
  hf.reset(); hf.picture = png
  stranger.hits = 0; log.length = 0
  D.run('DELETE FROM kv')
  O.useFakeOpenRouter(router.url)
  H.useFakeHiggsfield(hf.url)
})

const charges: [ref: string, usd: number, source: string][] = []
function draw(o: Partial<Parameters<typeof makeImage>[0]> = {}) {
  charges.length = 0
  return makeImage({ prompt: 'A frozen harbour', aspect: 'wide', provider: 'higgsfield', budgetUsd: () => 1, onCharge: (ref, usd, source) => { charges.push([ref, usd, source]) }, ...o })
}
const trouble = () => D.kvGet<{ ts: number; message: string }>('higgsfield.trouble')

test('Higgsfield draws: priced first, paid once, and the file is fetched without the key', async () => {
  const r = await draw()
  expect(r.provider).toBe('higgsfield')
  expect(await sharp(r.data).metadata()).toMatchObject({ format: 'png', width: 90, height: 60 })
  expect(charges).toEqual([[hf.first, 0.01, 'quoted']])
  expect(hf.seen.map((s) => `${s.method} ${s.path}`)).toEqual([
    'POST /estimate/meta/muse-image-2.0/text-to-image', 'POST /meta/muse-image-2.0/text-to-image',
    ...Array.from({ length: 3 }, () => `GET /requests/${hf.first}/status`), 'GET /files/picture.png',
  ])
  expect([...hf.orders.values()][0]!.body).toEqual({ prompt: 'A frozen harbour', resolution: '1k', aspect_ratio: '3:2' })
  expect([...hf.orders.keys()][0]).toMatch(/^[0-9a-f-]{36}$/)
  for (const s of hf.seen) expect(s.auth).toBe(s.path.startsWith('/files/') ? undefined : `Key hf-id-for-tests:${SECRET}`)
  expect(router.chats).toHaveLength(0)
  expect(trouble()).toBeUndefined()
})

test('a refused picture is not charged and not sent to the other provider', async () => {
  hf.states = ['queued', 'nsfw']
  await expect(draw()).rejects.toBeInstanceOf(ImageRefused)
  expect(charges).toEqual([])
  expect(router.chats).toHaveLength(0)
  expect(trouble()).toBeUndefined()
})

test.each([
  [401, 'did not accept the key'], [403, 'balance is empty'], [423, 'not available (status 423)'], [503, 'not available (status 503)'],
])('status %i: OpenRouter draws instead and the operator is told once', async (status, words) => {
  hf.submits = Array.from({ length: 12 }, () => ({ status, body: { detail: 'No' } }))
  for (const id of ['gen-a', 'gen-b']) {
    router.replies = [pictureReply(png, 0.039, id)]
    expect((await draw()).provider).toBe('openrouter')
    expect(charges).toEqual([[id, 0.039, 'usage']])
  }
  expect(router.chats[0]!.body).toMatchObject({ model: 'google/gemini-nano-banana-3', image_config: { aspect_ratio: '3:2' } })
  expect(trouble()!.message).toContain(words)
  expect(log).toHaveLength(1)
  // One order, however often it is sent.
  expect(new Set(hf.sent('/meta/').map((s) => s.key)).size).toBe(2)
  // The next picture that works clears the note.
  hf.submits = []
  expect((await draw({ aspect: 'square' })).provider).toBe('higgsfield')
  expect(trouble()).toBeUndefined()
})

test('429 waits as long as it is told and sends the same order again', async () => {
  hf.submits = [{ status: 429, headers: { 'retry-after': '3' }, body: { detail: { code: 'account_queue_full', retry_after_seconds: 3 } } }]
  const started = Date.now()
  expect((await draw()).provider).toBe('higgsfield')
  expect(Date.now() - started).toBeGreaterThan(29) // three seconds, a hundred times faster
  const [a, b] = hf.sent('/meta/')
  expect(a!.key).toBe(b!.key)
  expect(charges).toHaveLength(1)
})

test('a lost answer: the same key asks again, so there is one order and one charge', async () => {
  hf.submits = ['lose', { status: 502 }]
  expect((await draw()).provider).toBe('higgsfield')
  expect(new Set(hf.sent('/meta/').map((s) => s.key)).size).toBe(1)
  expect(hf.sent('/meta/')).toHaveLength(3)
  expect(hf.orders.size).toBe(1)
  expect(charges).toEqual([[hf.first, 0.01, 'quoted']])
})

test('answers that never arrive are charged under the key, because the order may exist', async () => {
  hf.submits = ['lose', 'lose', 'lose', 'lose']
  router.replies = [pictureReply(png)]
  expect((await draw()).provider).toBe('openrouter')
  expect(charges).toEqual([[[...hf.orders.keys()][0], 0.01, 'unknown'], ['gen-img', 0.039, 'usage']])
})

test('a picture that never gets finished is charged as unknown and drawn by OpenRouter', async () => {
  hf.states = ['in_progress']
  router.replies = [pictureReply(png)]
  expect((await draw()).provider).toBe('openrouter')
  expect(charges).toEqual([[hf.first, 0.01, 'unknown'], ['gen-img', 0.039, 'usage']])
  expect(trouble()!.message).toContain('did not finish')
})

test('failed and canceled cost nothing', async () => {
  for (const state of ['failed', 'canceled']) {
    hf.states = [state]
    router.replies = [pictureReply(png)]
    expect((await draw()).provider).toBe('openrouter')
    expect(charges).toEqual([['gen-img', 0.039, 'usage']])
  }
})

test('the key goes nowhere else, whatever address an answer contains', async () => {
  hf.statusUrl = () => `${stranger.url}/requests/x/status`
  expect((await draw()).provider).toBe('higgsfield')
  hf.reset()
  hf.pictureUrl = () => `${stranger.url}/picture.png` // not https
  router.replies = [pictureReply(png)]
  expect((await draw()).provider).toBe('openrouter')
  expect(stranger.hits).toBe(0)
})

test('a machine that cannot be reached was not paid', async () => {
  H.useFakeHiggsfield('http://127.0.0.1:1')
  router.replies = [pictureReply(png)]
  expect((await draw()).provider).toBe('openrouter')
  expect(charges).toEqual([['gen-img', 0.039, 'usage']])
  expect(trouble()!.message).toContain('could not be reached')
})

test('nothing is ordered without the money for it, or at a strange price', async () => {
  await expect(draw({ budgetUsd: () => 0.005 })).rejects.toBeInstanceOf(O.BudgetError)
  hf.price = '4.00'
  router.replies = [pictureReply(png)]
  expect((await draw()).provider).toBe('openrouter')
  expect(trouble()!.message).toContain('$4.00')
  expect(hf.sent('/meta/')).toHaveLength(0)
})

test('stopped while waiting: the order may still be made, so it is charged', async () => {
  hf.states = ['in_progress']
  const stop = new AbortController()
  const drawing = draw({ signal: stop.signal })
  while (!hf.sent('/requests/').length) await new Promise((r) => setTimeout(r, 5))
  stop.abort()
  await expect(drawing).rejects.toBeInstanceOf(O.StoppedError)
  expect(charges).toEqual([[hf.first, 0.01, 'unknown']])
  expect(router.chats).toHaveLength(0)
})

test('bytes that are not a picture are not passed on', async () => {
  hf.picture = Buffer.from('<svg onload=alert(1)>')
  router.replies = [pictureReply(png)]
  expect((await draw()).provider).toBe('openrouter')
  expect(charges.map((c) => c[1])).toEqual([0.01, 0.039]) // both were made and billed
  expect(trouble()!.message).toContain('could not be read')
})

test('the demo limit covers Higgsfield too, and the key is never written down', async () => {
  for (let i = 0; i < 3; i++) await draw()
  expect(O.siteSpendUsd()).toBeCloseTo(0.03, 6)
  D.kvSet('ai.spend.loose', 995_000)
  await expect(draw()).rejects.toThrow()
  expect(hf.sent('/meta/')).toHaveLength(3)
  hf.submits = [{ status: 401 }]
  D.kvSet('ai.spend.loose', 0)
  router.replies = [pictureReply(png)]
  await draw()
  expect(log.join() + JSON.stringify(D.all('SELECT * FROM kv')) + JSON.stringify(charges)).not.toContain(SECRET)
})
