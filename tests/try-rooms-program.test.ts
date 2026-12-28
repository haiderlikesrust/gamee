import { afterEach, describe, expect, it } from 'vitest'
import { askStats, socketUrl } from '../rooms/ask'
import { createBench, factsOf, pretendSite, type Bench, type JoinOptions } from '../rooms/kit/bench'
import type { MakeGame } from '../rooms/kit/games'
import { createPlayer, type Player } from '../rooms/kit/player'
import { realTime } from '../rooms/kit/time'
import { toProgram } from '../rooms/kit/wire'
import { macOf, roomsKey } from '../rooms/key'
import type { Guest } from '../rooms/lobby'
import { startProgram } from '../rooms/server'
import { LIMITS, type FromProgram, type Ticket } from '../src/lib/rooms'
import { isTry, TRY_LIMITS } from '../src/lib/try-rooms'
import { freePort } from './port'

// Rooms of the free try pages next to rooms of coin games, in one program: the two never meet, and whatever happens on the try
// pages takes nothing from people whose matches can bring them something.

type P = ReturnType<Bench['join']>
const TRY = 'try:racer', COIN = '7ab3k9x2m4q8w1zt'
const calm: MakeGame = (s) => ({ on() {}, think() {}, state: () => new Uint8Array(28), seen() {}, score: () => 0, places: () => Array.from({ length: 24 }, (_, i) => (s.seats.includes(i) ? 1 : 0)), digest: () => '' })
const come = (b: Bench, o: JoinOptions = {}, wait = 300): P => { const p = b.join({ game: calm, ...o }); b.time.run(wait); return p }
const isIn = (g: Guest | { no: number }): g is Guest => !('no' in g)

/** Somebody without a game: only his place counts. */
function sit(b: Bench, o: Partial<Ticket>, back?: { match: number; seen: number }) {
  const heard: FromProgram[] = [], closed: number[] = []
  const got = b.lobby.enter(b.site.seal(b.site.ticket(factsOf('race'), o)), back, { text: (m) => { heard.push(m) }, binary() {}, close: (no) => { closed.push(no) }, behind: () => 0, ping: () => 20 }, b.time.now())
  return { got, heard, closed, no: isIn(got) ? null : got.no, guest: isIn(got) ? got : null }
}

describe('two sorts of rooms', () => {
  it('the name of a try game can be no real game', () => {
    expect(isTry(TRY)).toBe(true); expect(isTry(COIN)).toBe(false); expect(/^[0-9a-z]{16}$/.test(TRY)).toBe(false)
  })
  it('strangers and friends never meet somebody of the other sort, also not with the same code', () => {
    const b = createBench({ seed: 1 }), [free, coin] = [come(b, { of: TRY, opens: true }), come(b, { of: COIN, opens: true })]
    expect(free.code).not.toBe(coin.code); expect(free.room!.people).toHaveLength(1); expect(coin.room!.people).toHaveLength(1)
    const both = [TRY, 'try:fps', COIN].map((of) => come(b, { of, met: 'link', room: 'ABCDEFGHJK' })); for (const p of both) { expect(p.code).toBe('ABCDEFGHJK'); expect(p.room!.people).toHaveLength(1) }
    // Whoever knows the code of a public room of the other sort gets into none.
    expect(sit(b, { game: COIN, room: free.code }).no).toBeNull(); expect(free.room!.people).toHaveLength(1)
    expect(b.lobby.look(COIN, 'ABCDEFGHJK', b.time.now()).people).toBe(1)
  })
  it('a ticket of one sort is worth nothing in a room of the other', () => {
    const b = createBench({ seed: 2 })
    for (const [here, other] of [[COIN, TRY], [TRY, COIN]] as const) {
      const p = `person-${here}-1234`, s = sit(b, { game: here, p, met: 'link', room: 'ABCDEFGHJK' })
      s.guest!.text({ t: 'ticket', ticket: b.site.seal(b.site.ticket(factsOf('race'), { game: other, p, met: 'link', room: 'ABCDEFGHJK' })) }, b.time.now())
      expect(s.closed).toEqual([4003])
    }
  })
  it('changed, used and old tickets of a try page do not get in, and a coin cannot be written into one', () => {
    const b = createBench({ seed: 3 }), line = { text() {}, binary() {}, close() {}, behind: () => 0, ping: () => 0 }, enter = (s: string) => b.lobby.enter(s, undefined, line, b.time.now())
    const t = b.site.ticket(factsOf('race'), { game: TRY }), good = b.site.seal(t), stamp = good.split('.')[1]!
    const forged = `${Buffer.from(JSON.stringify({ ...t, game: COIN })).toString('base64url')}.${stamp}`
    expect(enter(forged)).toEqual({ no: 4003 }); expect(isIn(enter(good))).toBe(true); expect(enter(good)).toEqual({ no: 4003 })
    const late = b.site.seal(b.site.ticket(factsOf('race'), { game: TRY })); b.time.run(61_000); expect(enter(late)).toEqual({ no: 4003 })
  })
})

describe('a match of a try page', () => {
  it('is played to its end, and nobody can ask how it went', () => {
    const b = createBench({ seed: 4 }), run = (of: string) => { const ps = [1, 2].map(() => b.join({ kind: 'race', of })); expect(b.time.until(() => ps.every((p) => p.asks.some((a) => a.what === 'end')), 200_000)).toBe(true); return ps[0]!.asks.find((a) => a.what === 'end')!.match }
    const free = run(TRY); expect(b.lobby.matches([free], b.time.now())).toEqual([null]); expect(b.lobby.left(b.time.now())).toEqual({ running: 0, untold: 0 }); expect([...b.lobby.known()]).toEqual([])
    // The same in a coin game: there the program keeps it until the site has it.
    const coin = run(COIN); expect(b.lobby.left(b.time.now()).untold).toBe(1); expect(b.receipt(coin).game).toBe(COIN); expect([...b.lobby.known()]).toEqual([coin])
  })
})

describe('what try pages can use up', () => {
  const full = (b: Bench) => { for (let i = 0; i < TRY_LIMITS.people; i++) expect(sit(b, { game: TRY, a: `from-${i % 100}` }).no, `person ${i}`).toBeNull() }
  it(`at most ${TRY_LIMITS.people} people, and not one place of the others`, () => {
    const b = createBench({ seed: 5 }); full(b)
    expect(sit(b, { game: 'try:fps', a: 'somebody else' }).no).toBe(1013); expect(b.lobby.tries().people).toBe(TRY_LIMITS.people)
    for (let i = 0; i < LIMITS.program.people; i++) expect(sit(b, { game: COIN, a: `from-${i % 100}` }).no, `coin ${i}`).toBeNull()
    expect(sit(b, { game: COIN }).no).toBe(1013); expect(b.lobby.size().people).toBe(LIMITS.program.people + TRY_LIMITS.people)
  })
  it('people of coin games take none of theirs either', () => {
    const b = createBench({ seed: 6 }); for (let i = 0; i < LIMITS.program.people; i++) sit(b, { game: COIN, a: `from-${i % 100}` })
    expect(sit(b, { game: TRY }).no).toBeNull()
  })
  it(`at most ${TRY_LIMITS.perAddress} from one address, which still has all of its places in coin games`, () => {
    const b = createBench({ seed: 7 }), a = 'one house', n = (game: string) => { let k = 0; while (sit(b, { game, a, met: 'link', room: null }).no === null) k++; return k }
    expect(n(TRY)).toBe(TRY_LIMITS.perAddress); expect(n(COIN)).toBe(LIMITS.program.perAddress)
  })
  it(`at most ${TRY_LIMITS.rooms} rooms, and one that nobody is in makes room for the next`, () => {
    const b = createBench({ seed: 8 }), all = Array.from({ length: TRY_LIMITS.rooms }, () => sit(b, { game: TRY, met: 'link' })); expect(all.every((s) => s.no === null)).toBe(true)
    expect(sit(b, { game: TRY, met: 'link' }).no).toBe(1013); expect(sit(b, { game: 'try:fps' }).no).toBe(1013); expect(sit(b, { game: COIN, met: 'link' }).no).toBeNull()
    // Into a room that is there people still come.
    const code = (all[0]!.heard[0] as { code: string }).code; expect(sit(b, { game: TRY, met: 'link', room: code }).no).toBeNull()
    all[7]!.guest!.lost(b.time.now()); expect(sit(b, { game: TRY, met: 'link' }).no).toBeNull(); expect(b.lobby.tries().rooms).toBe(TRY_LIMITS.rooms); expect(all.filter((s) => s.closed.length)).toEqual([])
  })
  it('one address that opens a room after the other and leaves keeps nobody out', () => {
    const b = createBench({ seed: 9 }); for (let i = 0; i < 1000; i++) sit(b, { game: TRY, a: 'one house', met: 'link' }).guest!.lost(b.time.now())
    expect(b.lobby.tries()).toMatchObject({ people: 0, rooms: TRY_LIMITS.rooms }); expect(sit(b, { game: TRY, met: 'link' }).no).toBeNull()
  })
  it('reports from there never push out one of a coin game', () => {
    const b = createBench({ seed: 10 }), said = (s: ReturnType<typeof sit>) => s.heard.flatMap((m) => (m.t === 'line' ? [m] : [])), ids = (s: ReturnType<typeof sit>) => s.heard.flatMap((m) => (m.t === 'reported' && m.id ? [m.id] : []))
    const talk = (game: string, lines: number) => {
      const two = [1, 2].map(() => sit(b, { game, met: 'link', room: 'ABCDEFGHJK', chat: true, p: `person-${b.site.word(16)}` })), now = b.time.now()
      two.forEach((s, k) => { for (let i = 0; i < lines; i++) s.guest!.text({ t: 'chat', to: 'all', text: `hello ${'abc'[i]} from ${k ? 'here' : 'there'}` }, now) })
      two.forEach((s, k) => { for (const l of said(s)) if (l.seat !== k) s.guest!.text({ t: 'report', n: l.n }, now) })
      const got = two.flatMap(ids); for (const s of two) s.guest!.text({ t: 'leave' }, now); b.time.run(100); return got
    }
    const coin = talk(COIN, 1); expect(coin).toHaveLength(2)
    const free = Array.from({ length: 60 }, () => talk(TRY, 3)).flat(); expect(free.length).toBeGreaterThan(300)
    const there = (id: string) => b.lobby.report(id, b.time.now()) !== null
    expect(coin.every(there)).toBe(true); expect(free.filter(there)).toEqual(free.slice(-TRY_LIMITS.reports)); expect(b.lobby.report(free.at(-1)!, b.time.now())!.game).toBe(TRY)
  })
})

describe('when there is much to do', () => {
  it('try pages are refused first, also when somebody says that he comes back, and whoever has a seat keeps it', () => {
    let much = false; const b = createBench({ seed: 11, loaded: () => much }), p = 'person-with-a-seat-1', ada = sit(b, { game: TRY, p, met: 'link', room: 'ABCDEFGHJK' }); much = true
    expect(sit(b, { game: TRY }).no).toBe(1013); expect(sit(b, { game: TRY }, { match: 1, seen: 1 }).no).toBe(1013); expect(sit(b, { game: COIN }).no).toBeNull()
    ada.guest!.lost(b.time.now()); expect(sit(b, { game: TRY, p, met: 'link', room: 'ABCDEFGHJK' }).no).toBeNull()
  })
  it('then rooms of try pages go one by one, the largest match first, and a match of a coin runs to its end', () => {
    const b = createBench({ seed: 12 }), coin = [1, 2].map(() => b.join({ kind: 'race', of: COIN })), small = [1, 2].map(() => b.join({ kind: 'race', of: 'try:dash' })), large = [1, 2, 3].map(() => b.join({ kind: 'race', of: TRY })), waits = b.join({ of: TRY, met: 'link' })
    expect(b.time.until(() => [...coin, ...small, ...large].every((p) => p.room?.phase === 'match'), 60_000)).toBe(true)
    const shut = () => [large, small, [waits]].map((ps) => ps.every((p) => p.closed.includes(1013)))
    expect(b.lobby.shed()).toBe(true); b.time.run(200); expect(shut()).toEqual([true, false, false])
    expect(b.lobby.shed()).toBe(true); b.time.run(200); expect(shut()).toEqual([true, true, false])
    expect(b.lobby.shed()).toBe(true); b.time.run(200); expect(shut()).toEqual([true, true, true])
    expect(b.lobby.shed()).toBe(false); expect(b.lobby.tries()).toEqual({ people: 0, rooms: 0, flow: 0 })
    expect(b.time.until(() => coin.every((p) => p.asks.some((a) => a.what === 'end')), 200_000)).toBe(true); expect(coin.flatMap((p) => p.closed)).toEqual([])
    const r = b.receipt(coin[0]!.asks.find((a) => a.what === 'end')!.match); expect(r.seats).toHaveLength(2); expect(r.seats.every((s) => s.out === null && s.says !== null)).toBe(true); expect(r.why).not.toBe('restart')
  })
})

describe('try pages never stand in the way of a player of a coin game', () => {
  /** Sends as much as the program allows: a large state and an event of the largest size, about 19 times a second. */
  const greedy = (state: number, event: number): MakeGame => (s) => ({ on() {}, think(_, hands) { if (event) hands.send('x', 'y'.repeat(event)) }, state: () => new Uint8Array(state), seen() {}, score: () => 0, places: () => null, digest: () => '' + s.me })
  it('too busy, and rooms of try pages are open: one of them goes for each new player of a coin game, who gets in at once', () => {
    let much = false; const b = createBench({ seed: 21, crowded: () => much, loaded: () => much }), free = Array.from({ length: 3 }, () => sit(b, { game: TRY, met: 'link' })); much = true
    for (let n = 1; n <= 3; n++) { expect(sit(b, { game: COIN }).no, `newcomer ${n}`).toBeNull(); expect(free.filter((s) => s.closed.includes(1013))).toHaveLength(n) }
    // Now nothing is left to make room with.
    expect(sit(b, { game: COIN }).no).toBe(1013)
  })
  it('an empty room of a try page is no room to make', () => {
    let much = false; const b = createBench({ seed: 22, crowded: () => much }); sit(b, { game: TRY, met: 'link' }).guest!.lost(b.time.now()); much = true
    expect(b.lobby.shed()).toBe(false); expect(sit(b, { game: COIN }).no).toBe(1013)
  })
  it('a quarter of their rooms goes at once', () => {
    const b = createBench({ seed: 23 }); for (let i = 0; i < 40; i++) sit(b, { game: TRY, met: 'link' })
    const left = [30, 22, 16]; for (const n of left) { expect(b.lobby.shed(1 / 4)).toBe(true); expect(b.lobby.tries().rooms).toBe(n) }
  })
  it('a planned stop closes their rooms at once and waits only for matches of coins', async () => {
    const b = createBench({ seed: 24 }), free = [1, 2].map(() => b.join({ kind: 'race', of: TRY })), coin = [1, 2].map(() => b.join({ kind: 'race', of: COIN }))
    expect(b.time.until(() => [...free, ...coin].every((p) => p.room?.phase === 'match'), 60_000)).toBe(true); expect(b.lobby.left(b.time.now()).running).toBe(2)
    b.lobby.rest(); expect(b.lobby.left(b.time.now()).running).toBe(1); b.time.run(200); expect(free.every((p) => p.closed.includes(1012))).toBe(true); expect(coin.flatMap((p) => p.closed)).toEqual([])
    expect(b.time.until(() => coin.every((p) => p.asks.some((a) => a.what === 'end')), 200_000)).toBe(true)
    const only = createBench({ seed: 25 }), two = [1, 2].map(() => only.join({ kind: 'race', of: TRY })); expect(only.time.until(() => two.every((p) => p.room?.phase === 'match'), 60_000)).toBe(true); only.lobby.rest(); expect(only.lobby.left(only.time.now())).toEqual({ running: 0, untold: 0 })
  })
  it('what goes out to them has a limit of its own, although it costs the program little work: first nobody new comes in, then the rooms that send the most go', () => {
    const b = createBench({ seed: 26, wire: { ping: 0 } }), facts = factsOf('race', { most: 24 }), room = (of: string, game: MakeGame) => Array.from({ length: 24 }, () => b.join({ of, facts, game }))
    const small = room('try:dash', greedy(28, 0)), coin = room(COIN, greedy(1000, 400)); expect(b.time.until(() => [...small, ...coin].every((p) => p.room?.phase === 'match'), 60_000)).toBe(true); b.time.run(8000)
    // People who play normally are far below it, and what a coin game sends is not counted at all.
    const normal = b.lobby.tries().flow; expect(normal).toBeGreaterThan(100_000); expect(normal).toBeLessThan(TRY_LIMITS.calm / 5); expect(sit(b, { game: TRY }).no).toBeNull()
    const large = ['try:fps', 'try:royale', 'try:slasher'].map((of) => room(of, greedy(1000, 400))); let refused = false, most = 0
    for (let i = 0; i < 60 && !large.some((r) => r.every((p) => p.closed.includes(1013))); i++) { b.time.run(500); most = Math.max(most, b.lobby.tries().flow); if (b.lobby.tries().flow > TRY_LIMITS.calm && !refused) { refused = sit(b, { game: 'try:towers' }).no === 1013; expect(sit(b, { game: COIN }).no).toBeNull() } }
    // Whoever was sent away does not come back at once to send as much again. Players of coin games come in all the time.
    b.time.run(6000); expect(sit(b, { game: 'try:towers' }).no).toBe(1013); expect(sit(b, { game: COIN }).no).toBeNull(); expect(refused).toBe(true); expect(large.flat().some((p) => p.closed.includes(1013))).toBe(true); expect(b.lobby.tries().flow).toBeLessThanOrEqual(TRY_LIMITS.line); expect([...small, ...coin].flatMap((p) => p.closed)).toEqual([])
    // And later it is as before.
    let back = false; for (let i = 0; i < 80 && !back; i++) { b.time.run(5000); back = sit(b, { game: 'try:towers' }).no === null }
    expect(back).toBe(true)
  }, 120_000)
})

describe('a public lobby of a try page', () => {
  it('nobody is put beside somebody who has closed the page. In a coin game it is as it was', () => {
    for (const [game, same] of [[TRY, false], [COIN, true]] as const) {
      const b = createBench({ seed: 31 }), code = (s: ReturnType<typeof sit>) => (s.heard[0] as { code: string }).code, ada = sit(b, { game, opens: true }); b.time.run(200); ada.guest!.lost(b.time.now()); b.time.run(1000)
      expect(code(sit(b, { game, opens: true })) === code(ada), game).toBe(same)
    }
  })
  it('whoever waits in a lobby of his own and looks at another page is still found', () => {
    const b = createBench({ seed: 32 }), code = (s: ReturnType<typeof sit>) => (s.heard[0] as { code: string }).code, ada = sit(b, { game: TRY, opens: true }); ada.guest!.text({ t: 'fit', hidden: true, slow: false }, b.time.now()); b.time.run(8000)
    expect(code(sit(b, { game: TRY, opens: true }))).toBe(code(ada))
  })
  /** One address writes six lines at once and comes back as somebody new, again and again. A stranger reads. */
  const loud = (game: string, met: 'open' | 'link') => {
    const b = createBench({ seed: 33 }), at = { game, met, chat: true, ...(met === 'link' ? { room: 'ABCDEFGHJK' } : { opens: true }) } as const, reader = sit(b, { ...at, a: 'another house' }), who = () => reader.heard.flatMap((m) => (m.t === 'line' ? [m] : []))
    for (let i = 0; i < 12; i++) { const s = sit(b, { ...at, a: 'one house' }); for (let k = 0; k < 6; k++) s.guest!.text({ t: 'chat', to: 'all', text: `hello number ${'abcdefghijkl'[i]} ${'abcdef'[k]}` }, b.time.now()); s.guest!.text({ t: 'leave' }, b.time.now()); b.time.run(290) }
    return { lines: who().length, people: new Set(who().map((l) => l.who)).size }
  }
  it('coming back as somebody new brings no new lines, and a mute holds', () => {
    // Four at once, and then one in two seconds.
    const { lines, people } = loud(TRY, 'open'); expect(lines).toBeGreaterThanOrEqual(4); expect(lines).toBeLessThanOrEqual(6); expect(people).toBe(1)
  })
  it('among friends and in coin games everybody is counted for himself, as before', () => { expect(loud(TRY, 'link').lines).toBeGreaterThan(40); expect(loud(COIN, 'open').lines).toBeGreaterThan(40) })
  it('words that make sense only together are read together, also when somebody new says each', () => {
    const b = createBench({ seed: 34 }), at = { game: TRY, chat: true, opens: true } as const, reader = sit(b, { ...at, a: 'another house' }), said = () => reader.heard.flatMap((m) => (m.t === 'line' ? [m.text] : []))
    const parts = ['abandon ability', 'able about', 'above absent', 'absorb abstract', 'absurd abuse', 'access accident']; for (const text of parts) { const s = sit(b, { ...at, a: 'one house' }); s.guest!.text({ t: 'chat', to: 'all', text }, b.time.now()); s.guest!.text({ t: 'leave' }, b.time.now()); b.time.run(2100) }
    expect(said().length).toBeLessThan(parts.length)
  })
})

describe('the real program', () => {
  const undo: (() => unknown)[] = []; afterEach(async () => { for (const f of undo.splice(0).reverse()) await f() })
  const until = async (what: () => boolean, most = 15_000) => { for (const end = Date.now() + most; !what();) { if (Date.now() > end) throw new Error('It never happened'); await new Promise((r) => setTimeout(r, 10)) } }
  it('takes nobody from a try page at 60% and closes their rooms at 90%, while coin games go on, and says that it knows try pages', async () => {
    const KEY = roomsKey('only for tests'), mac = macOf(KEY), ORIGIN = 'https://site.example', port = await freePort(), site = pretendSite(mac, Date.now, 5); let part = 0.1
    const p = await startProgram({ key: KEY, origins: [ORIGIN], port, busy: () => part }); undo.push(() => p.stop(0, undefined, 0))
    const at = { url: `http://127.0.0.1:${port}`, mac }, player = (game: string): Player => {
      const who = `person-${site.word(16)}`, me = createPlayer({ loads: 50, game: calm, time: realTime, connect: toProgram(socketUrl(at.url), ORIGIN, realTime, { ping: 0 }, Math.random() * 1e9), ticket: (room) => site.seal(site.ticket(factsOf('race'), { p: who, room, game })) })
      me.enter(null); undo.push(() => me.close()); return me
    }
    const free = player(TRY), coin = player(COIN); await until(() => free.room !== null && coin.room !== null)
    expect(await askStats(at)).toMatchObject({ tries: true, open: { [TRY]: 1, [COIN]: 1 } })
    part = 0.6; const [second, more] = [player(TRY), player(COIN)]; await until(() => second.closed.length > 0 && more.room !== null); expect(second.closed).toEqual([1013]); expect(free.closed).toEqual([])
    part = 0.9; await until(() => free.closed.length > 0); expect(free.closed).toEqual([1013]); await new Promise((r) => setTimeout(r, 1500)); expect([coin, more].map((x) => x.connected())).toEqual([true, true])
  })
})
