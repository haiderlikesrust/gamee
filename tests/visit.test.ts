import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { TapeShelf } from '../src/components/game/tapes'
import { Visit, type VisitWires } from '../src/components/game/visit'
import type { Seal } from '../src/lib/bridge'
import { ApiFailure } from '../src/lib/client'
import { ASK_EVERY, isSeed, isVisit, NO_SEED_LINE, readTapeQuery, TAPE_WITHIN, UNKNOWN_LINE, VISIT, type TapeAsk, type TapeSent } from '../src/lib/fair-wire'

// The page's side of seeds, seals and tapes, against a pretend server that remembers what it was told.

beforeEach(() => { vi.useFakeTimers({ now: 1_800_000_000_000 }) })
afterEach(() => { vi.useRealTimers() })
const soon = (ms = 0) => vi.advanceTimersByTimeAsync(ms)
const bytes = (n: number, size = 3) => new Uint8Array(size).fill(n)

/** Takes tapes the way the contract says: only while somebody stands on a paid place, and every one once. */
class Server {
  got = new Map<string, number>()
  /** visit -> the run on a paid place. */
  paid = new Map<string, number>()
  asked = 0
  down: ApiFailure[] = []
  ask(visit: string): TapeAsk | null {
    const upTo = this.paid.get(visit)
    if (!upTo) return null
    const have = Array.from({ length: upTo }, (_, i) => i + 1).filter((n) => this.got.has(`${visit}/${n}`))
    return have.length === upTo ? null : { visit, upTo, have, by: Date.now() + 60_000 }
  }
  private q(url: string) { return readTapeQuery(new URL(url, 'http://x').searchParams)! }
  put = async (url: string, b: Uint8Array): Promise<TapeSent> => {
    const failure = this.down.shift()
    if (failure) throw failure
    const { visit, nth } = this.q(url), a = this.ask(visit)
    if (!a || nth > a.upTo) throw new ApiFailure('No.', 409, 'not_asked')
    if (a.have.includes(nth)) throw new ApiFailure('Here already.', 409, 'have_it')
    this.got.set(`${visit}/${nth}`, b.length)
    return { tape: this.ask(visit) }
  }
  get = async (url: string): Promise<TapeSent> => { this.asked++; return { tape: this.ask(this.q(url).visit) } }
}

const seal = (n: number, why: Seal['why'] = 'time'): Seal => ({ n, t: n * 20_000, steps: n * 1200, sum: String(n).padStart(64, '0'), why })

function page({ wallet = 'ann' as string | null, fair = true } = {}) {
  const server = new Server(), shelf = new TapeShelf(server), told: unknown[] = [], loads: string[] = [], said: string[] = [], asked: string[] = [], seals: string[] = []
  let covered = false
  /** What the server does with the next questions for a seed, and with seals. */
  const down = { seed: [] as (ApiFailure | 'never' | null)[], seal: [] as ApiFailure[] }
  const wires: VisitWires = {
    coin: 'MINT', shelf, post: (m) => { told.push(m.t === 'seed' ? m.seed : m.t === 'luck' ? `${m.n}:${m.v}` : m.t) },
    seed: async ({ sessionId, visit, nth }, signal) => {
      asked.push(`${visit}/${nth}`)
      const f = down.seed.shift()
      if (f === 'never') await new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason)))
      if (f instanceof ApiFailure) throw f
      return { sessionId, ...(f !== null && { seed: 100 + new Set(asked).size }) }
    },
    seal: async (x) => { const f = down.seal.shift(); if (f) throw f; seals.push(`${x.seed}/${x.n} ${x.why}`); return { luck: x.why === 'time' ? x.n * 7 : null } },
    say: (text) => { said.push(text) }, reload: (why) => { loads.push(why); load() }, busy: () => covered,
  }
  const v = new Visit(wires)
  let session = 0
  const load = (who = wallet) => { v.load({ id: `s${++session}`, wallet: who, fair }) }
  const tape = (n: number, size?: number) => v.tape({ t: 'tape', i: 0, of: 1, data: bytes(n, size).buffer })
  /** Somebody presses Play, and the game begins as soon as it has a seed. */
  const start = async () => { v.play(); await soon(); return v.runStart() }
  /** One run from its start to its tape. paid: the server puts it on a paid place. */
  const run = async (o: { paid?: boolean; tape?: boolean; size?: number } = {}) => {
    const fair = await start()
    await soon(1000)
    v.runEnd()
    if (o.tape !== false) tape(fair.nth, o.size)
    if (o.paid) server.paid.set(fair.visit, fair.nth)
    v.told({ tape: server.ask(fair.visit) }, { visit: fair.visit, sessionId: `s${session}` }, true)
    await soon()
    return fair
  }
  return { v, server, shelf, told, said, loads, load, start, run, tape, down, seals, cover: (on: boolean) => { covered = on }, asked }
}

// ---- Seeds ----

test('nobody is asked for a seed before somebody presses Play, and every run has another one', async () => {
  const p = page()
  p.load()
  await soon(60_000)
  expect([p.told, p.asked]).toEqual([[], []])
  const first = await p.start()
  expect(first).toMatchObject({ nth: 1, seed: 101, sessionId: 's1' })
  expect(isVisit(first.visit)).toBe(true)
  expect([p.told, p.asked]).toEqual([[101], [`${first.visit}/1`]])
  p.v.runEnd()
  expect(p.told, 'the next one is not there before somebody wants it').toEqual([101])
  expect(await p.start()).toMatchObject({ nth: 2, seed: 102, visit: first.visit })
  expect(p.said).toEqual([])
})
test('a game that asks twice gets one seed, and none during a run', async () => {
  const p = page()
  p.load()
  p.v.play(); p.v.play()
  await soon()
  p.v.runStart(); p.v.play()
  await soon()
  expect([p.asked.length, p.told]).toEqual([1, [101]])
})
test('an answer that gets lost is asked for again, for the same run', async () => {
  const p = page()
  p.load()
  p.down.seed = [new ApiFailure('Offline', 0), new ApiFailure('Oops', 503)]
  p.v.play()
  await soon(2000)
  expect([new Set(p.asked).size, p.asked.length, p.told]).toEqual([1, 3, [101]])
})
test.each([
  ['is not there', Array.from({ length: 20 }, () => new ApiFailure('Offline', 0))], ['never answers', ['never' as const, 'never' as const]],
])('when the server %s for five seconds the game starts all the same, cannot win, and says so', async (_, down) => {
  const p = page()
  p.load()
  p.down.seed = [...down]
  p.v.play()
  await soon(4200)
  expect(p.told).toEqual([])
  await soon(900)
  expect(p.told).toEqual([expect.any(Number)])
  expect(p.said, 'not before the run is there, or it would be gone again').toEqual([])
  const r = p.v.runStart()
  expect(isSeed(r.seed)).toBe(true)
  expect(r).not.toHaveProperty('sessionId')
  expect(p.said).toEqual([NO_SEED_LINE])
  p.v.sealed(seal(1))
  await soon()
  expect(p.seals, 'nobody could do anything with it').toEqual([])
})
test('whoever cannot win waits for nobody', async () => {
  for (const p of [page({ wallet: null }), page({ fair: false })]) {
    p.load()
    p.v.play()
    expect(p.told).toEqual([expect.any(Number)])
    p.v.runStart(); p.v.sealed(seal(1))
    await soon()
    expect([p.asked, p.said, p.seals]).toEqual([[], [], []])
  }
})
test('somebody the server does not know hears that the run cannot win', async () => {
  const p = page()
  p.load()
  p.down.seed = [null]
  await p.start()
  expect(p.said).toEqual([UNKNOWN_LINE])
})

test('a question that goes out into nothing is asked a second time', async () => {
  const p = page()
  p.load()
  p.down.seed = ['never']
  p.v.play()
  await soon(2100)
  expect([p.told, p.said]).toEqual([[101], []])
})

// ---- Seals ----

test('seals go to the server one after the other, and its numbers into the game', async () => {
  const p = page()
  p.load()
  await p.start()
  p.v.sealed(seal(1)); p.v.sealed(seal(2, 'pause')); p.v.sealed(seal(3))
  await soon()
  p.v.runEnd(seal(4, 'end'))
  await soon()
  expect(p.seals).toEqual(['101/1 time', '101/2 pause', '101/3 time', '101/4 end'])
  expect(p.told).toEqual([101, '1:7', '3:21'])
})
test('a connection that is gone for a while keeps their order, and is tried often', async () => {
  const p = page()
  p.load()
  await p.start()
  p.down.seal = Array.from({ length: 4 }, () => new ApiFailure('Offline', 0))
  p.v.sealed(seal(1)); p.v.sealed(seal(2))
  await soon(6900)
  expect(p.seals).toEqual([])
  await soon(200)
  expect(p.seals).toEqual(['101/1 time', '101/2 time'])
  p.down.seal = [new ApiFailure('Offline', 0)]
  p.v.sealed(seal(3)); await soon()
  p.v.online(); await soon()
  expect(p.seals.length, 'at once when the connection is back').toBe(3)
})
test('a number that comes after its run is not for the next one', async () => {
  const p = page()
  p.load()
  await p.start()
  p.down.seal = [new ApiFailure('Offline', 0)]
  p.v.sealed(seal(1)); await soon()
  p.v.runEnd(seal(2, 'end'))
  await p.start()
  await soon(3000)
  expect(p.seals).toEqual(['101/1 time', '101/2 end'])
  expect(p.told).toEqual([101, 102])
})
test('after a refusal nothing more of that run is sent, but of the next one', async () => {
  const p = page()
  p.load()
  await p.start()
  p.down.seal = [new ApiFailure('No.', 409, 'order')]
  p.v.sealed(seal(1)); p.v.sealed(seal(2)); await soon()
  p.v.runEnd(seal(3, 'end')); await soon()
  expect(p.seals).toEqual([])
  await p.start()
  p.v.sealed(seal(1)); await soon()
  expect(p.seals).toEqual(['102/1 time'])
})

// ---- Tapes ----

test('a run on a paid place sends every tape of the visit up to it, the earliest first, at once', async () => {
  const p = page()
  p.load()
  const { visit } = await p.run()
  await p.run()
  expect(p.server.got.size, 'nobody asked for those').toBe(0)
  await p.run({ paid: true })
  expect([...p.server.got.keys()]).toEqual([1, 2, 3].map((n) => `${visit}/${n}`))
  expect(p.shelf.count).toBe(0)
})
test('the answer can come before the tape is packed', async () => {
  const p = page()
  p.load()
  const a = p.v.runStart()
  p.v.runEnd()
  p.server.paid.set(a.visit, 1)
  p.v.told({ tape: p.server.ask(a.visit) }, { visit: a.visit, sessionId: 's1' })
  await soon(300)
  expect(p.server.got.size).toBe(0)
  p.tape(1)
  await soon()
  expect([...p.server.got.keys()]).toEqual([`${a.visit}/1`])
})
test('a run that comes onto a paid place later is sent too, even after the game was closed', async () => {
  const p = page()
  p.load()
  const { visit } = await p.run()
  p.v.stop()
  await soon(ASK_EVERY)
  expect([p.server.asked, p.server.got.size]).toEqual([1, 0])
  p.server.paid.set(visit, 1)
  await soon(ASK_EVERY)
  expect([...p.server.got.keys()]).toEqual([`${visit}/1`])
  const { asked } = p.server
  await soon(ASK_EVERY * 5)
  expect(p.server.asked, 'nothing is left to ask about').toBe(asked)
})
test('no connection and a busy server are tried again, a refusal is not', async () => {
  const p = page()
  p.load()
  p.server.down = [new ApiFailure('Offline', 0, 'offline'), new ApiFailure('Slow down', 429), new ApiFailure('Oops', 503)]
  await p.run({ paid: true })
  expect(p.server.got.size).toBe(0)
  await soon(2000 + 5000 + 15_000)
  expect(p.server.got.size).toBe(1)

  p.server.down = [new ApiFailure('Too large', 413, 'too_large')]
  await p.run({ paid: true })
  await soon(ASK_EVERY * 10)
  expect(p.server.got.size).toBe(1)
  expect(p.shelf.count).toBe(0)
})
test('a tape nobody wants right now stays for the next question, but not for ever', async () => {
  const p = page()
  p.load()
  const a = await p.run()
  p.server.paid.set(a.visit, 1)
  p.server.down = [new ApiFailure('Full', 409, 'full')]
  await soon(ASK_EVERY)
  expect([p.server.got.size, p.shelf.count]).toEqual([0, 1])
  await soon(ASK_EVERY)
  expect(p.server.got.size).toBe(1)

  const b = await p.run()
  p.server.paid.set(b.visit, 2)
  p.server.down = [1, 2, 3].map(() => new ApiFailure('Not asked', 409, 'not_asked'))
  await soon(ASK_EVERY * 10)
  expect([p.server.got.size, p.shelf.count]).toEqual([1, 0])
})
test('a closing page still sends what was asked for and is small', async () => {
  const p = page()
  p.load()
  p.server.down = [new ApiFailure('Offline', 0)]
  await p.run({ paid: true })
  expect(p.server.got.size).toBe(0)
  p.shelf.flush()
  await soon()
  expect(p.server.got.size).toBe(1)
})
test('without a wallet nothing is kept, sent, asked for or loaded anew', async () => {
  const p = page({ wallet: null })
  p.load()
  await p.run(); await p.run({ tape: false })
  await soon(VISIT.minutes * 60_000 * 2)
  expect([p.shelf.count, p.server.asked, p.loads.length, p.asked.length]).toEqual([0, 0, 0, 0])
})

// ---- Loading anew ----

test('after half an hour the game is loaded anew, between runs and never during one', async () => {
  const p = page()
  p.load()
  const a = await p.run()
  p.v.runStart()
  await soon(VISIT.minutes * 60_000)
  expect(p.loads).toEqual([])
  p.v.runEnd(); p.tape(2)
  await soon(5000)
  expect(p.loads, 'the score screen can be read first').toEqual([])
  await soon(1100)
  expect(p.loads).toEqual(['time'])
  const b = p.v.runStart()
  expect(b.nth).toBe(1)
  expect(b.visit).not.toBe(a.visit)
  expect(p.shelf.count, 'the tapes of the visit before are still there').toBe(2)
})
test('whoever plays on at once is not interrupted, until it is really time', async () => {
  const p = page()
  p.load()
  for (let i = 0; i < VISIT.runs * 1.5 - 1; i++) { await p.run(); await soon(1000) }
  expect(p.loads).toEqual([])
  await p.run()
  await soon(1600)
  expect(p.loads).toEqual(['time'])
})
test('nothing is loaded under an open purchase', async () => {
  const p = page()
  p.load()
  p.cover(true)
  await soon(VISIT.minutes * 60_000 + 20_000)
  expect(p.loads).toEqual([])
  p.cover(false)
  await soon(6100)
  expect(p.loads).toEqual(['time'])
})
test('a run without a tape is a hole, so the game is loaded anew, twice at most', async () => {
  const p = page()
  p.load()
  await p.run({ tape: false })
  await soon(TAPE_WITHIN + 6100)
  expect(p.loads).toEqual(['tape'])
  await p.run({ tape: false })
  await soon(TAPE_WITHIN + 6100)
  await p.run({ tape: false })
  await soon(TAPE_WITHIN + 60_000)
  expect(p.loads, 'then it is the game itself').toEqual(['tape', 'tape'])
  await p.run()
  expect(p.shelf.count, 'after a hole nothing can be played again').toBe(0)
})
test('a tape that comes after the next run has begun belongs to the one before', async () => {
  const p = page()
  p.load()
  const a = p.v.runStart()
  p.v.runEnd()
  p.server.paid.set(a.visit, 1)
  p.v.told({ tape: p.server.ask(a.visit) }, { visit: a.visit, sessionId: 's1' })
  p.v.runStart()
  p.tape(1)
  await soon()
  expect([...p.server.got.keys()]).toEqual([`${a.visit}/1`])
})
