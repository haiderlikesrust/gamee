import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import sharp from 'sharp'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { FakeHiggsfield, FakeRouter, pictureFailed, pictureLost, pictureReply, sandbox, SUNBURST } from './builder-helpers'

// Pictures against scripted copies of both providers: who draws, who gets paid, and where the key goes.

const SECRET = 'hf-secret-for-tests'
sandbox({ HIGGSFIELD_KEY_ID: 'hf-id-for-tests', HIGGSFIELD_KEY_SECRET: SECRET, DEMO_AI_LIMIT_USD: '1' })
const D = await import('../src/lib/server/db')
const O = await import('../src/lib/server/ai/openrouter')
const H = await import('../src/lib/server/ai/higgsfield')
const { makeImage, ImageRefused } = await import('../src/lib/server/ai/images')
const { PictureLost, useIdleLimit } = await import('../src/lib/server/ai/openrouter-images')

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
  router.pictures = []; router.replies = []; router.painters = [SUNBURST]; router.generations = {}; router.lookups = 0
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
  expect([...hf.orders.values()][0]!.body).toEqual({ prompt: 'A frozen harbour', resolution: '1k', aspect_ratio: '16:9' })
  expect([...hf.orders.keys()][0]).toMatch(/^[0-9a-f-]{36}$/)
  for (const s of hf.seen) expect(s.auth).toBe(s.path.startsWith('/files/') ? undefined : `Key hf-id-for-tests:${SECRET}`)
  expect(router.pictures).toHaveLength(0)
  expect(trouble()).toBeUndefined()
})

test('a refused picture is not charged and not sent to the other provider', async () => {
  hf.states = ['queued', 'nsfw']
  await expect(draw()).rejects.toBeInstanceOf(ImageRefused)
  expect(charges).toEqual([])
  expect(router.pictures).toHaveLength(0)
  expect(trouble()).toBeUndefined()
})

test.each([
  [401, 'did not accept the key'], [403, 'balance is empty'], [423, 'not available (status 423)'], [503, 'not available (status 503)'],
])('status %i: OpenRouter draws instead and the operator is told once', async (status, words) => {
  hf.submits = Array.from({ length: 12 }, () => ({ status, body: { detail: 'No' } }))
  for (const id of ['gen-a', 'gen-b']) {
    router.replies = [pictureReply(png, 0.05, id)]
    expect((await draw()).provider).toBe('openrouter')
    expect(charges).toEqual([[id, 0.05, 'usage']])
  }
  expect(router.pictures[0]!.body).toMatchObject({ model: 'openai/gpt-image-2.6-sunburst', aspect_ratio: '16:9' })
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
  expect(charges).toEqual([[[...hf.orders.keys()][0], 0.01, 'unknown'], ['gen-img', 0.05, 'usage']])
})

test('a picture that never gets finished is charged as unknown and drawn by OpenRouter', async () => {
  hf.states = ['in_progress']
  router.replies = [pictureReply(png)]
  expect((await draw()).provider).toBe('openrouter')
  expect(charges).toEqual([[hf.first, 0.01, 'unknown'], ['gen-img', 0.05, 'usage']])
  expect(trouble()!.message).toContain('did not finish')
})

test('failed and canceled cost nothing', async () => {
  for (const state of ['failed', 'canceled']) {
    hf.states = [state]
    router.replies = [pictureReply(png)]
    expect((await draw()).provider).toBe('openrouter')
    expect(charges).toEqual([['gen-img', 0.05, 'usage']])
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
  expect(charges).toEqual([['gen-img', 0.05, 'usage']])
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
  expect(router.pictures).toHaveLength(0)
})

test('bytes that are not a picture are not passed on', async () => {
  hf.picture = Buffer.from('<svg onload=alert(1)>')
  router.replies = [pictureReply(png)]
  expect((await draw()).provider).toBe('openrouter')
  expect(charges.map((c) => c[1])).toEqual([0.01, 0.05]) // both were made and billed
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

// ---- OpenRouter's own door for pictures -----------------------------------------------

const paint = (o: Partial<Parameters<typeof makeImage>[0]> = {}) => draw({ provider: 'openrouter', ...o })
const jpeg = () => sharp({ create: { width: 1024, height: 576, channels: 3, background: '#885522' } }).jpeg().toBuffer()

test('OpenRouter paints from words and a picture, always with a quality, and is paid once', async () => {
  router.replies = [pictureReply(png, 0.0487, 'gen-1')]
  const r = await paint({ prompt: (has) => `A harbour, with a picture: ${has}`, reference: await jpeg(), quality: 'high' })
  expect(await sharp(r.data).metadata()).toMatchObject({ format: 'png', width: 90, height: 60 })
  const { body } = router.pictures[0]!
  expect(body).toMatchObject({ model: 'openai/gpt-image-2.6-sunburst', prompt: 'A harbour, with a picture: true', aspect_ratio: '16:9', quality: 'high' })
  const [, base64] = body.input_references![0]!.image_url.url.split('data:image/jpeg;base64,')
  expect(await sharp(Buffer.from(base64!, 'base64')).metadata()).toMatchObject({ width: 1024, height: 576 })
  expect(charges).toEqual([['gen-1', 0.0487, 'usage']])
  expect(D.kvGet('ai.holds')).toEqual({})
  // The real one refuses to stream a picture that goes by another one. From words alone it streams.
  expect(body).not.toHaveProperty('stream')
  router.replies = [pictureReply(png)]
  await paint()
  expect(router.pictures[1]!.body).toMatchObject({ stream: true })
})

test('a picture is not asked for unless its worst case fits the budget, in every quality', async () => {
  const reference = await jpeg()
  // The words are 1,000 letters, so about 485 tokens counted carefully.
  const prompt = 'x'.repeat(1000)
  const worst = async (o: object) => {
    router.pictures = []
    let [low, high] = [0, 1]
    for (let i = 0; i < 12; i++) {
      const budget = (low + high) / 2
      router.replies = [pictureReply(png, 0.01)]
      await paint({ prompt, budgetUsd: () => budget, ...o }).then(() => { high = budget }, (e) => { expect(e).toBeInstanceOf(O.BudgetError); low = budget })
    }
    return high
  }
  D.kvSet('ai.spend.loose', -9_000_000)
  // 1,372 tokens of picture and 10 percent more, 1,600 for the reference and the words.
  expect(await worst({ quality: 'high', reference })).toBeCloseTo(0.0453 + 0.0128 + 0.0024, 3)
  expect(await worst({ quality: 'high' })).toBeCloseTo(0.0453 + 0.0024, 3)
  expect(await worst({ aspect: 'square' })).toBeCloseTo(0.0478 + 0.0024, 3)
})

test('a model without quality, streaming or references gets only what it knows', async () => {
  router.painters = [{ ...SUNBURST, supports_streaming: false, supported_parameters: { aspect_ratio: { type: 'enum', values: ['1:1', '16:9'] }, resolution: { type: 'enum', values: ['1K', '4K'] } }, pricing: [{ billable: 'output_image', unit: 'token', cost_usd: 0.00003 }] }]
  router.replies = [{ headers: { 'x-generation-id': 'gen-whole' }, body: { created: 1, data: [{ b64_json: png.toString('base64'), media_type: 'image/png' }], usage: { cost: 0.039 } } }]
  await paint({ prompt: (has) => `with a picture: ${has}`, reference: await jpeg(), quality: 'high' })
  expect(router.pictures[0]!.body).toEqual({ model: 'openai/gpt-image-2.6-sunburst', prompt: 'with a picture: false', aspect_ratio: '16:9', resolution: '1K' })
  expect(charges).toEqual([['gen-whole', 0.039, 'usage']])
})

test('prices are asked once a day, old ones do, and without any nothing is sent', async () => {
  router.replies = [pictureReply(png), pictureReply(png)]
  await paint()
  const known = D.kvGet<Record<string, { at: number }>>('openrouter.pictures')!
  router.painters = []
  known['openai/gpt-image-2.6-sunburst']!.at -= 30 * 86_400_000
  D.kvSet('openrouter.pictures', known)
  await paint()
  D.run("DELETE FROM kv WHERE key = 'openrouter.pictures'")
  await expect(paint()).rejects.toThrow('no picture model')
  expect(router.pictures).toHaveLength(2)
})

test('a failure is not billed, so the same picture is asked for again, but not for ever', async () => {
  router.replies = [{ status: 503, body: { error: { code: 503, message: 'Busy' } } }, pictureFailed('Upstream error'), pictureReply(png, 0.05, 'gen-3')]
  await paint()
  expect(charges).toEqual([['gen-3', 0.05, 'usage']])
  router.pictures = []
  router.replies = Array.from({ length: 9 }, () => pictureFailed('Upstream error'))
  await expect(paint()).rejects.toThrow('Upstream error')
  expect([router.pictures.length, charges]).toEqual([3, []])
})

test('a lost line is never answered with a second picture: its price is looked up by its id', async () => {
  router.replies = [pictureLost('gen-lost')]
  router.generations = { 'gen-lost': 0.047 }
  await expect(paint()).rejects.toBeInstanceOf(PictureLost)
  expect([router.pictures.length, charges]).toEqual([1, [['gen-lost', 0.047, 'generation']]])
  // No record means that it was not billed.
  router.replies = [pictureLost('gen-gone')]
  await expect(paint()).rejects.toBeInstanceOf(PictureLost)
  expect([router.pictures.length, charges]).toEqual([2, []])
  // Whoever keeps the id does that himself, and later.
  const sent: string[] = []
  router.replies = [pictureLost('gen-lost')]
  router.lookups = 0
  await expect(paint({ onSent: (id) => { sent.push(id) } })).rejects.toBeInstanceOf(PictureLost)
  expect([sent, charges, router.lookups]).toEqual([['gen-lost'], [], 0])
})

test('a picture that goes by another one has no id before it is there: when the line breaks, it is booked once at the most it can have cost', async () => {
  // Nothing at all is heard, not even the headers.
  router.replies = [{ silent: true }]
  await expect(paint({ reference: await jpeg() })).rejects.toBeInstanceOf(PictureLost)
  expect(router.pictures).toHaveLength(1)
  expect(charges).toEqual([[expect.stringMatching(/^unknown-/), expect.any(Number), 'unknown']])
  // Nobody was there to hear it, so there is nothing to pay.
  O.useFakeOpenRouter('http://127.0.0.1:9')
  await expect(paint({ reference: await jpeg() })).rejects.toThrow(/did not answer/)
  expect(charges).toEqual([])
  O.useFakeOpenRouter(router.url)
})

test('no sign of life ends the wait', async () => {
  useIdleLimit(150)
  router.replies = [{ headers: { 'x-generation-id': 'gen-slow' }, sse: [], cut: false, hang: true }]
  await expect(paint()).rejects.toThrow('timed out')
  useIdleLimit(60_000)
})

test('a picture without a price is looked up, and otherwise booked at the most it can have cost', async () => {
  router.replies = [pictureReply(png, null, 'gen-a'), pictureReply(png, null, 'gen-b')]
  router.generations = { 'gen-a': 0.044 }
  await paint()
  expect(charges).toEqual([['gen-a', 0.044, 'generation']])
  await paint({ quality: 'high' })
  expect(charges).toEqual([['gen-b', expect.closeTo(0.0458, 3), 'estimate']])
})

test('a refused picture is refused by both filters in the same way, and not asked for again', async () => {
  router.replies = [pictureFailed('Your request was rejected by the safety system.', 'moderation_blocked')]
  await expect(paint()).rejects.toBeInstanceOf(ImageRefused)
  expect([router.pictures.length, charges]).toEqual([1, []])
})

test('no credit stops all AI work, and so does a wrong key', async () => {
  for (const status of [402, 401]) {
    D.run("DELETE FROM kv WHERE key = 'ai.pause'")
    router.replies = [{ status, body: { error: { code: status, message: 'No' } } }]
    await expect(paint()).rejects.toBeInstanceOf(O.AiPausedError)
    expect(O.aiPaused()).not.toBeNull()
  }
})

test('Higgsfield gets the reference as an address from its own store, without the key', async () => {
  const picture = await jpeg()
  const r = await draw({ prompt: (has) => `with a picture: ${has}`, reference: picture })
  expect(r.provider).toBe('higgsfield')
  expect(hf.uploads[0]!.equals(picture)).toBe(true)
  expect(hf.sent('/store/')[0]!.auth).toBeUndefined()
  expect(hf.sent('/meta/').map((s) => s.path)).toEqual(['/meta/muse-image-2.0/edit'])
  expect([...hf.orders.values()][0]!.body).toEqual({ prompt: 'with a picture: true', image_urls: ['https://store.test/ref.jpeg'], resolution: '1k', aspect_ratio: '16:9' })
  expect(charges).toEqual([[hf.first, 0.01, 'quoted']])
  // When the store does not work, the words have to do.
  hf.reset(); hf.storeWorks = false
  await draw({ prompt: (has) => `with a picture: ${has}`, reference: picture })
  expect([...hf.orders.values()][0]!.body).toEqual({ prompt: 'with a picture: false', resolution: '1k', aspect_ratio: '16:9' })
})
