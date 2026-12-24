import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { ELSEWHERE, GuestSaves, Keeper, WITHOUT, type SaveNet } from '../src/components/game/keeper'
import { ApiFailure } from '../src/lib/client'
import { GUEST_SAVES, SAVE_EVERY_MS, type Saved } from '../src/lib/saves'

// The side of our page: it writes for the player, and nothing that goes wrong there may lose what he had or keep him from playing.

const T = (level: number) => JSON.stringify({ start: { level }, keep: {} })
const T0 = Date.UTC(2027, 0, 13, 11, 30)
beforeEach(() => { vi.useFakeTimers({ now: T0 }) })
afterEach(() => { vi.useRealTimers() })
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)

/** A storage like that of a browser. most: letters that fit. */
function shelf(most = Infinity) {
  const m = new Map<string, string>()
  return { map: m, get length() { return m.size }, key: (i: number) => [...m.keys()][i] ?? null, getItem: (k: string) => m.get(k) ?? null, removeItem: (k: string) => { m.delete(k) },
    setItem(k: string, v: string) { if ([...m].reduce((n, [a, b]) => n + (a === k ? 0 : b.length), v.length) > most) throw new Error('QuotaExceededError'); m.set(k, v) } }
}
/** A server like ours, with one row for the wallet. */
function server(saved: Saved | null = null) {
  const s = {
    row: saved, puts: [] as string[], closing: [] as boolean[], drops: 0, sessions: new Set(['s1']), slow: 0,
    /** What goes wrong next: before means that the server never heard it, after that only the answer got lost. */
    wrong: [] as ({ status: number; code: string } | 'before' | 'after')[],
    async put(_: string, b: { sessionId: string; rev: number; text: string }, closing: boolean) {
      s.puts.push(b.text); s.closing.push(closing)
      if (s.slow) await new Promise((r) => setTimeout(r, s.slow))
      const w = s.wrong.shift()
      if (w === 'before') throw new ApiFailure('offline', 0, 'offline')
      if (w && w !== 'after') throw new ApiFailure(`words for ${w.code}`, w.status, w.code)
      if (!s.sessions.has(b.sessionId)) throw new ApiFailure('', 404, 'no_session')
      if (s.row?.text !== b.text) {
        if (s.row && s.row.rev > b.rev) throw new ApiFailure('', 409, 'stale_save')
        s.row = { text: b.text, rev: Math.max(s.row?.rev ?? 0, b.rev, Date.now() - 1) + 1 }
      }
      if (w === 'after') throw new ApiFailure('offline', 0, 'offline')
      return { rev: s.row!.rev }
    },
    async drop() { s.drops++; if (s.wrong.length) { const w = s.wrong.shift(); if (w !== 'after') throw new ApiFailure('offline', 0, 'offline') } if (s.row) s.row = { text: '', rev: Math.max(s.row.rev + 1, Date.now()) } },
  }
  return s satisfies SaveNet
}
const fresh = () => { const box = shelf(); return new GuestSaves(() => box) }
function page(net: ReturnType<typeof server>, guests = fresh()) {
  const said: string[] = [], has: boolean[] = []
  let n = 1
  const k = new Keeper({ game: 'g', net, guests, say: (t) => said.push(t), has: (y) => has.push(y), renew: async () => { const id = `s${++n}`; net.sessions.add(id); return { id, wallet } } })
  let wallet: string | null = 'A'
  /** The game is loaded, like show() and "hello" in game-host.tsx. */
  const load = (w: string | null = 'A', version = 1, save: Saved | null | 'unread' = w ? net.row : null) => { wallet = w; k.load({ id: 's1', wallet: w, version, ...(save !== 'unread' && { save }) }); return k.setup() }
  return { k, said, load, guests, get has() { return has.at(-1) } }
}

describe('writing', () => {
  test('the first at once, then at most every 30 seconds, and only the newest', async () => {
    const net = server(), p = page(net)
    expect(p.load()).toEqual({ save: null })
    p.k.hear(T(1)); await pass(0)
    p.k.hear(T(2)); await pass(9000); p.k.hear(T(3)); await pass(9000); p.k.hear(T(4))
    expect(net.puts).toEqual([T(1)])
    await pass(SAVE_EVERY_MS)
    expect(net.puts).toEqual([T(1), T(4)])
    p.k.hear(T(4)); await pass(SAVE_EVERY_MS * 3)
    expect(net.puts).toHaveLength(2)
    expect([p.said, p.has]).toEqual([[], true])
  })
  test('whoever closes the page takes the newest state along', async () => {
    const net = server(), p = page(net)
    p.load(); p.k.hear(T(1)); await pass(0)
    p.k.hear(T(2)); p.k.flush(); await pass(0)
    expect(net.row!.text).toBe(T(2))
    expect(net.closing).toEqual([false, true])
  })
  test('a game that never asked, or whose answer never came, writes nothing', async () => {
    const net = server({ text: T(5), rev: 5 }), p = page(net)
    // Loaded, and the frame has not said hello.
    p.k.load({ id: 's1', wallet: 'A', version: 1, save: net.row })
    p.k.hear(T(1)); p.k.flush(); await pass(SAVE_EVERY_MS)
    expect(net.puts).toEqual([])
    // The server could not read it. Then nobody may write over it.
    expect(p.load('A', 1, 'unread')).toEqual({})
    p.k.hear(T(1)); p.k.flush(); await pass(SAVE_EVERY_MS)
    expect([net.puts, net.row!.text, p.has]).toEqual([[], T(5), false])
  })
  test('without a connection it is tried again, and an answer that got lost is no second tab', async () => {
    const net = server(), p = page(net)
    p.load()
    net.wrong = ['before']
    p.k.hear(T(1)); await pass(0)
    expect(net.row).toBeNull()
    await pass(SAVE_EVERY_MS)
    expect(net.row!.text).toBe(T(1))
    // This one arrives, and the page never hears of it. Meanwhile the game goes on.
    net.wrong = ['after']
    p.k.hear(T(2)); await pass(SAVE_EVERY_MS)
    expect(net.row!.text).toBe(T(2))
    p.k.hear(T(3)); await pass(SAVE_EVERY_MS)
    expect([net.row!.text, p.said]).toEqual([T(3), []])
    expect(net.puts).toEqual([T(1), T(1), T(2), T(2), T(3)])
  })
  test('a session the server has forgotten is opened again', async () => {
    const net = server(), p = page(net)
    p.load(); net.sessions.clear()
    p.k.hear(T(1)); await pass(0)
    expect([net.row!.text, p.said]).toEqual([T(1), []])
  })
  test('no room left: said once, and the game goes on', async () => {
    const net = server(), p = page(net)
    p.load(); net.wrong = [{ status: 507, code: 'saves_full' }]
    p.k.hear(T(1)); await pass(0); p.k.hear(T(2)); await pass(SAVE_EVERY_MS * 3); p.k.flush()
    expect(p.said).toEqual(['words for saves_full'])
    expect(net.puts).toHaveLength(1)
  })
  test('signed out or somebody else in another tab: nothing more is written', async () => {
    const net = server(), p = page(net)
    p.load(); net.wrong = [{ status: 401, code: 'other_wallet' }]
    p.k.hear(T(1)); await pass(0); p.k.hear(T(2)); await pass(SAVE_EVERY_MS)
    expect([net.puts.length, p.said]).toEqual([1, []])
  })
})

describe('two tabs', () => {
  test('the older one stops writing and says so', async () => {
    const net = server({ text: T(1), rev: 5 }), old = page(net), fresh = page(net)
    old.load(); fresh.load()
    fresh.k.hear(T(4)); await pass(0)
    old.k.hear(T(2)); await pass(0)
    expect(old.said).toEqual([ELSEWHERE])
    // Whoever builds on there for an hour hears it again, and not every ten seconds.
    const puts = net.puts.length
    for (let i = 0; i < 25; i++) { await pass(10_000); old.k.hear(T(20 + i)) }
    expect([old.said, net.puts.length]).toEqual([[ELSEWHERE, ELSEWHERE], puts])
    old.k.hear(T(3)); old.k.flush(); await pass(SAVE_EVERY_MS)
    expect([net.row!.text, old.said.length, fresh.said]).toEqual([T(4), 2, []])
    // Loaded again it has the newest and may write.
    expect(old.load()).toEqual({ save: T(4) })
    old.k.hear(T(5)); await pass(0)
    expect(net.row!.text).toBe(T(5))
  })
  test('also after a start over in the other one', async () => {
    const net = server({ text: T(6), rev: 5 }), old = page(net), fresh = page(net)
    old.load(); fresh.load()
    await fresh.k.startOver()
    old.k.hear(T(7)); await pass(0)
    expect([net.row!.text, old.said]).toEqual(['', [ELSEWHERE]])
  })
  test('and the same for somebody without a wallet', async () => {
    const box = shelf(), a = page(server(), new GuestSaves(() => box)), b = page(server(), new GuestSaves(() => box))
    a.load(null); b.load(null)
    a.k.hear(T(1)); await pass(5)
    b.k.hear(T(9)); await pass(5)
    expect([a.said, b.said]).toEqual([[], [ELSEWHERE]])
    expect(a.guests.read('g')!.text).toBe(T(1))
    await a.k.startOver()
    b.load(null)
    expect(b.k.setup()).toEqual({ save: null })
  })
})

describe('without a wallet, and then with one', () => {
  test('it stays in the browser and moves to the wallet, once', async () => {
    const net = server(), p = page(net)
    p.load(null); p.k.hear(T(3)); await pass(0)
    expect([net.puts, p.guests.read('g')!.text]).toEqual([[], T(3)])
    expect(p.load('A')).toEqual({ save: T(3) })
    await pass(0)
    expect([net.row!.text, p.guests.read('g')]).toEqual([T(3), null])
    // Another wallet in the same browser gets none of it.
    expect(p.load('B', 1, null)).toEqual({ save: null })
  })
  test('what the guest did last is written before he is somebody else', async () => {
    const net = server(), p = page(net)
    p.load(null); p.k.hear(T(1)); await pass(0); p.k.hear(T(2))
    expect(p.load('A')).toEqual({ save: T(2) })
  })
  test('a wallet that has something already keeps it, and what the guest had stays in the browser', async () => {
    const net = server({ text: T(8), rev: 5 }), p = page(net)
    p.load(null); p.k.hear(T(3)); await pass(0)
    expect(p.load('A')).toEqual({ save: T(8) })
    p.k.hear(T(9)); await pass(0)
    expect([net.row!.text, p.guests.read('g')!.text]).toEqual([T(9), T(3)])
    // Signed out again he finds his own.
    expect(p.load(null)).toEqual({ save: T(3) })
  })
  test('a wallet that has started over takes it', async () => {
    const net = server({ text: '', rev: 5 }), p = page(net)
    p.guests.write('g', { text: T(3), rev: 1 })
    expect(p.load('A')).toEqual({ save: T(3) })
    await pass(0)
    expect(net.row!.text).toBe(T(3))
  })
  test('when moving fails the game has it all the same, and it is tried again', async () => {
    const net = server(), p = page(net)
    p.guests.write('g', { text: T(3), rev: 1 })
    net.wrong = ['before']
    expect(p.load('A')).toEqual({ save: T(3) })
    await pass(0)
    expect(p.guests.read('g')!.text).toBe(T(3))
    await pass(SAVE_EVERY_MS)
    expect([net.row!.text, p.guests.read('g')]).toEqual([T(3), null])
  })
  test('a browser that blocks its storage keeps it as long as the page is open', async () => {
    const guests = new GuestSaves(() => { throw new Error('SecurityError') })
    const p = page(server(), new GuestSaves(() => null)), q = page(server(), guests)
    for (const x of [p, q]) {
      expect(x.load(null)).toEqual({ save: null })
      x.k.hear(T(3)); await pass(0)
      expect(x.load(null)).toEqual({ save: T(3) })
    }
  })
  test('60 games at most, the oldest goes first, and a full storage makes room', () => {
    const box = shelf(), g = new GuestSaves(() => box)
    box.setItem('something else', 'x')
    for (let i = 0; i < GUEST_SAVES + 5; i++) { vi.setSystemTime(T0 + i); g.write(`g${i}`, { text: T(i), rev: 1 }) }
    expect([box.map.size, g.read('g4'), g.read('g5')!.text]).toEqual([GUEST_SAVES + 1, null, T(5)])
    expect(box.getItem('something else')).toBe('x')
    const small = shelf(400), h = new GuestSaves(() => small)
    for (let i = 0; i < 12; i++) { vi.setSystemTime(T0 + i); h.write(`g${i}`, { text: T(i), rev: 1 }) }
    expect(h.read('g11')!.text).toBe(T(11))
    expect(small.map.size).toBeGreaterThan(1)
    // Broken by hand.
    box.setItem('ploot:save:bad', '{"text":7,"rev":"x"}')
    expect(g.read('bad')).toBeNull()
  })
})

describe('a save that breaks the game', () => {
  test('while it is built, or in the first ten seconds of a run: once more without it, and it stays as it was', async () => {
    for (const how of ['built', 'run'] as const) {
      const net = server({ text: T(5), rev: 5 }), p = page(net)
      expect(p.load()).toEqual({ save: T(5) })
      if (how === 'built') expect(p.k.broke()).toBe(true)
      else { p.k.runStart(); p.k.hear(T(0)); await pass(4000); expect(net.puts).toEqual([]); expect(p.k.runEnd(true)).toBe(true) }
      expect(p.load()).toEqual({})
      p.k.hear(T(1)); p.k.flush(); await pass(SAVE_EVERY_MS)
      expect([net.puts, net.row]).toEqual([[], { text: T(5), rev: 5 }])
      // It broke without it as well: the game itself is broken, and it is not loaded again and again.
      expect(p.k.broke()).toBe(false)
      expect(p.has).toBe(true)
      // The next version gets it again, and so does the next visit.
      expect(p.load('A', 2)).toEqual({ save: T(5) })
      expect(page(net).load()).toEqual({ save: T(5) })
    }
    expect(WITHOUT).toContain('still kept')
  })
  test('a crash later in a run is not blamed on it, and neither is one without a save', async () => {
    const net = server({ text: T(5), rev: 5 }), p = page(net)
    p.load(); p.k.runStart(); p.k.hear(T(6)); await pass(10_500)
    expect(net.row!.text).toBe(T(6))
    expect(p.k.runEnd(true)).toBe(false)
    const bare = page(server())
    bare.load(); bare.k.runStart()
    expect([bare.k.runEnd(true), bare.k.broke()]).toEqual([false, false])
  })
  test('a short run that ends well is saved', async () => {
    const net = server({ text: T(5), rev: 5 }), p = page(net)
    p.load(); p.k.runStart(); p.k.hear(T(6)); await pass(3000)
    expect(net.puts).toEqual([])
    expect(p.k.runEnd()).toBe(false)
    await pass(0)
    expect(net.row!.text).toBe(T(6))
  })
  test('starting over works also then, and also without a connection it says so and loses nothing', async () => {
    const net = server({ text: T(5), rev: 5 }), p = page(net)
    p.load(); p.k.broke(); p.load()
    net.wrong = ['before']
    await expect(p.k.startOver()).rejects.toThrow()
    expect([net.row!.text, p.has]).toEqual([T(5), true])
    await p.k.startOver()
    expect([net.row!.text, p.has]).toEqual(['', false])
    expect(p.load()).toEqual({ save: null })
    p.k.hear(T(1)); await pass(0)
    expect(net.row!.text).toBe(T(1))
  })
})

test('loading the game again waits for what is not written yet', async () => {
  const net = server(), p = page(net)
  p.load(); net.slow = 700
  p.k.hear(T(1)); await pass(0); p.k.hear(T(2))
  let done = false
  void p.k.settle().then(() => { done = true })
  await pass(100)
  expect(done).toBe(false)
  await pass(5000)
  expect(done).toBe(true)
  // Whatever did not get through in time is still known here.
  expect(p.load()).toEqual({ save: T(2) })
  await pass(SAVE_EVERY_MS)
  expect([net.row!.text, p.said]).toEqual([T(2), []])
})
