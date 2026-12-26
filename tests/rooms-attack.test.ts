import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { createBench, factsOf, formatFacts, pretendSite, type Bench, type JoinOptions } from '../rooms/kit/bench'
import { last, turns } from '../rooms/kit/games'
import { chance } from '../rooms/kit/time'
import { macOf, roomsKey } from '../rooms/key'
import { createLobby } from '../rooms/lobby'
import { createRoom } from '../rooms/room'
import { FIT, KNOWN, problemsOf, settle, type KnownId } from '../src/lib/match'
import { judge, partsOf, type Known } from '../src/lib/matches'
import { lastOf, LIMITS, readDown, roomMatchSchema, TIMES, TO_ALL, writeUp, type Facts, type FromProgram, type Receipt, type RoomLine, type Ticket, type Up } from '../src/lib/rooms'

// Somebody who wants to win without playing well, to spoil it for others, or to fill the program up. And honest people
// with a bad connection, who must not be thrown out for it. The network around it is in rooms-door.test.ts.

type P = ReturnType<Bench['join']>
const calm = last({ aims: false })
const body = (n = 1, fill = 7) => new Uint8Array(n).fill(fill)
const places = (r: Receipt) => lastOf(r.seats.map((s) => ({ side: s.side, out: s.done ?? s.out }))).places
const fall = (p: P) => { p.hands.send('fell'); p.hands.done() }

/** Friends in a match that has begun. ps[i] sits in seat i. */
function begun(n: number, o: JoinOptions & { minutes?: number } = {}, seed = 7) {
  const kind = o.kind ?? 'last', b = createBench({ seed, wire: { ping: 40 } }), facts = o.facts ?? factsOf(kind, { minutes: o.minutes ?? 0 }), ps: P[] = []
  for (let i = 0; i < n; i++) {
    ps.push(b.join({ kind, facts, met: 'link', room: ps[0]?.code ?? null, ...(kind === 'last' ? { game: calm } : {}), ...o }))
    b.time.until(() => ps[i]!.room?.people.find((x) => x.seat === i)?.state === 'here', 5000)
  }
  ps[0]!.say({ t: 'start' })
  b.time.until(() => ps.every((p) => p.room?.phase === 'match'), 10_000)
  return { b, ps, id: ps[0]!.asks[0]!.match }
}
/** A room and lines by hand, for what a pretend player would never do. */
interface Hand { texts: FromProgram[]; bin: Uint8Array[]; closed: number | null; behind: number; line: RoomLine; ticket: Ticket }
function bare(n: number, facts: Facts, o: { met?: 'open' | 'link'; of?: (i: number) => Partial<Ticket>; quiet?: boolean } = {}) {
  const site = pretendSite(macOf(roomsKey('only for tests')), () => 0), met = o.met ?? 'link', seen: string[] = []
  let now = 0
  const hand = (more: Partial<Ticket> = {}): Hand => {
    const h: Hand = { texts: [], bin: [], closed: null, behind: 0, ticket: site.ticket(facts, { met, ...more }), line: { text: (m) => h.texts.push(m), binary: (x) => h.bin.push(x), close: (c) => { h.closed = c }, behind: () => h.behind, ping: () => 20 } }
    return h
  }
  const hands = Array.from({ length: n }, (_, i) => hand(o.of?.(i)))
  const room = createRoom({ code: 'K7Q2M9XWTB', met, first: hands[0]!.ticket, now, random: chance(1), id: () => { seen.push(`match-${'x'.repeat(18)}${seen.length}`); return seen.at(-1)! } })
  hands.forEach((h, i) => { room.enter(h.ticket, h.line, now); room.text(i, { t: 'ready', load: 1 }, now) })
  /** Everybody but these says where he is, 10 times a second, as a game does. */
  const mute = new Set<number>()
  const t = {
    room, hands, hand, site, mute, ids: seen, get now() { return now },
    run(ms: number, each = (_: number) => {}) {
      for (const end = now + ms; now < end; now += 10) {
        each(now)
        if (now % 100 === 0) hands.forEach((h, i) => { if (h.closed === null && !mute.has(i)) t.up(i, { k: 'state', body: body(28) }) })
        if (now % 50 === 0) room.tick(now)
      }
    },
    up: (seat: number, m: Up) => room.binary(seat, writeUp(m), now),
    say: (seat: number, m: Parameters<typeof room.text>[1]) => room.text(seat, m, now),
    /** Match number `i` as the site hears of it. */
    match: (i = 0) => room.matches(now).find((m) => m.id === seen[i]) ?? null,
    items: (i: number) => hands[i]!.bin.flatMap((x) => readDown(x)!.items),
  }
  if (!o.quiet) { t.say(0, { t: 'start' }); t.run(met === 'open' ? 5200 : 3200) }
  return t
}
const event = (o: Partial<Extract<Up, { k: 'event' }>> = {}): Up => ({ k: 'event', to: TO_ALL, as: null, era: 0, open: null, body: body(20), ...o })

describe('Last one standing, when connections break', () => {
  it('two lose it in the same moment, and the program notices one of them 5 s later: they share it', () => {
    for (const [a, b] of [[10_200, 15_000], [15_000, 10_200], [14_000, 14_600]] as const) {
      const t = begun(2); t.b.time.run(20_000); t.ps[0]!.cut(1e9, a); t.ps[1]!.cut(1e9, b); t.b.time.run(40_000)
      const r = t.b.receipt(t.id); expect(r.why).toBe('last'); expect(places(r)).toEqual([1, 1]); for (const s of r.seats) expect(s.done).toBeLessThan(20_500)
    }
  })
  it('all eight lose it in the same moment, because it was our network: nobody wins it by luck', () => {
    const { b, ps, id } = begun(8), r = chance(3); b.time.run(30_000)
    for (const p of ps) p.cut(1e9, 10_000 + r() * 5000)
    b.time.run(60_000); expect(places(b.receipt(id))).toEqual(Array(8).fill(1))
  })
  it('all eight lose it for 6 s and come back: it goes on as if nothing had been', () => {
    const { b, ps } = begun(8), r = chance(4); b.time.run(30_000); for (const p of ps) p.cut(6000 + r() * 1000)
    b.time.run(9000); for (const p of ps) { expect(p.overs).toEqual([]); expect(p.connected()).toBe(true) }
  })
  it('whoever pulls his cable just before the other one falls has not won: he was out first', () => {
    const { b, ps, id } = begun(2); b.time.run(20_000); ps[1]!.cut(1e9); b.time.run(3000); fall(ps[0]!); b.time.run(40_000)
    const r = b.receipt(id); expect(places(r)).toEqual([1, 2]); expect(r.seats[1]!.done).toBeLessThan(20_500)
  })
  it('gone for a moment while the other one falls, and still standing when he is back: he has won', () => {
    const { b, ps, id } = begun(2); b.time.run(20_000); ps[1]!.cut(5000); b.time.run(2000); fall(ps[0]!)
    b.time.run(2500); expect(ps[0]!.overs).toEqual([]); b.time.run(2000); expect(ps[0]!.overs).toMatchObject([{ why: 'last' }]); b.time.run(3500); expect(places(b.receipt(id))).toEqual([2, 1])
  })
  it('beaten while his connection was gone: that counts from when it was gone, and it is said again when he is back', () => {
    const { b, ps, id } = begun(3); b.time.run(20_000); ps[1]!.cut(6000); b.time.run(1000); fall(ps[1]!); b.time.run(2000); fall(ps[0]!); b.time.run(1500); fall(ps[2]!); b.time.run(20_000)
    const r = b.receipt(id); expect(r.why).toBe('last'); expect(places(r)).toEqual([2, 3, 1]); expect(r.seats[1]!.done).toBeLessThan(20_500)
  })
  it('a connection that stands still for 1.4 s in the second in which both fall is no win', () => {
    for (const still of [0, 700, 1400, 3000]) {
      const { b, ps, id } = begun(2); b.time.run(10_000); ps[1]!.link()!.stall!(still); fall(ps[0]!); fall(ps[1]!); b.time.run(20_000)
      expect(places(b.receipt(id)), `${still} ms`).toEqual([1, 1])
    }
  })
  it('eight who fall within one second share it, with good and bad connections', () => {
    const r = chance(11)
    for (let seed = 1; seed <= 20; seed++) {
      const b = createBench({ seed }), facts = factsOf('last'), ps: P[] = []
      for (let i = 0; i < 8; i++) { ps.push(b.join({ kind: 'last', facts, met: 'link', room: ps[0]?.code ?? null, game: calm, wire: { ping: [20, 60, 150, 300, 500][Math.floor(r() * 5)]!, loss: 0.02, jitter: 0.3 } })); b.time.run(3000) }
      ps[0]!.say({ t: 'start' }); b.time.until(() => ps.every((p) => p.room?.phase === 'match'), 10_000); b.time.run(5000)
      for (const p of ps) fall(p)
      b.time.run(20_000); expect(places(b.receipt(ps[0]!.asks[0]!.match)), `seed ${seed}`).toEqual(Array(8).fill(1))
    }
  })
  it('a window that is open and says nothing at all holds up the end for seconds, not for ever', () => {
    const { b, ps } = begun(2); b.time.run(10_000); ps[1]!.freeze(); fall(ps[0]!); b.time.run(25_000); expect(ps[0]!.overs).toMatchObject([{ why: 'last' }])
  })
  it('a hidden last one does not hold it up either', () => {
    const { b, ps } = begun(2); b.time.run(10_000); ps[1]!.hide(true); b.time.run(500); fall(ps[0]!); b.time.run(1500); expect(ps[0]!.overs).toMatchObject([{ why: 'last' }])
  })
  it('a flood does not push somebody out who is gone for 3 s', () => {
    // 100 KB at once is what the program allows after a connection stood still.
    const t = bare(3, factsOf('last')); t.run(1000); t.room.lost(1, t.now); t.mute.add(1); t.run(500)
    for (let i = 0; i < 190; i++) t.up(2, event({ body: body(500) })); t.run(2500); expect(t.hands[2]!.closed).toBeNull()
    const again = t.hand({ p: t.hands[1]!.ticket.p }); t.hands[1] = again; t.room.enter(again.ticket, again.line, t.now, { match: 1, seen: 0 }); t.mute.delete(1); t.run(300)
    expect(t.items(1).filter((i) => i.k === 'event')).toHaveLength(190); expect(again.texts.findLast((m) => m.t === 'room')).toMatchObject({ room: { people: [{}, { state: 'playing' }, {}] } })
  })
})

describe('Ending a match while ahead', () => {
  const at = (i: number) => ({ a: ['his-home', 'his-home', 'another-one'][i]! })
  it('two windows behind one connection cannot outvote the third person in a match of strangers', () => {
    const t = bare(3, factsOf('fight'), { met: 'open', of: at }); t.run(40_000)
    t.say(0, { t: 'over', era: 1 }); t.say(1, { t: 'over', era: 1 }); t.run(4000); expect(t.match()!.phase).toBe('match')
    t.say(2, { t: 'over', era: 1 }); t.run(TIMES.results + 500); expect(t.match()!.receipt).toMatchObject({ why: 'host' }); expect(JSON.stringify(t.match())).not.toContain('home')
  })
  it('among friends each has his own vote, or a family of three could never end it', () => {
    const t = bare(4, factsOf('fight'), { of: (i) => ({ a: i < 3 ? 'one-home' : 'another-one' }) }); t.run(2000)
    for (const i of [0, 1, 2]) t.say(i, { t: 'over', era: 1 }); t.run(TIMES.results + 500); expect(t.match()!.receipt).toMatchObject({ why: 'host' })
  })
  it('"it is over" said before it has begun does not count', () => {
    const t = bare(2, factsOf('team'), { quiet: true }); t.say(0, { t: 'start' }); t.run(500); expect(t.match()!.phase).toBe('countdown')
    for (const i of [0, 1]) t.say(i, { t: 'over', era: 1 }); t.run(8000); expect(t.match()!.phase).toBe('match')
  })
  it('in a duel, whoever says "done" while he is ahead has no witness: the other screen had not finished', () => {
    const t = bare(2, factsOf('turns')); t.run(40_000); t.say(0, { t: 'done' }); t.run(11_000)
    // The honest screen says how it stands at this moment, and there he is ahead.
    const says = [1, 2, 0, 0, 0, 0, 0, 0]; for (const i of [0, 1]) t.say(i, { t: 'result', match: 1, score: 5, says }); t.run(300)
    expect(t.match()!.receipt).toMatchObject({ why: 'time', seats: [{ says }, { says: null }] })
    // Both say that it is over: then both are heard.
    const u = bare(2, factsOf('turns')); u.run(40_000); u.say(0, { t: 'done' }); u.run(300); u.say(1, { t: 'done' }); u.run(100); for (const i of [0, 1]) u.say(i, { t: 'result', match: 1, score: 5, says }); u.run(300)
    expect(u.match()!.receipt).toMatchObject({ why: 'done', seats: [{ says }, { says }] })
  })
  it('a duel in which both lose their connection in the same moment has no winner', () => {
    // Nobody says much in a duel, so the last word can be some seconds old.
    for (const first of [0, 1]) {
      const { b, ps, id } = begun(2, { kind: 'turns', game: turns(100) }); b.time.run(40_000); ps[first]!.cut(1e9); b.time.run(4000); ps[1 - first]!.cut(1e9); b.time.run(90_000)
      const r = b.receipt(id); expect(r.why).toBe('gone'); expect(r.seats.map((s) => s.out !== null)).toEqual([true, true])
    }
  })
})

describe('Cards', () => {
  it('nobody can look at the cards of somebody who is away for a moment, or play in his place', () => {
    const t = bare(2, factsOf('turns')), piles = [Array.from({ length: 30 }, (_, i) => i), Array.from({ length: 30 }, (_, i) => 100 + i)]
    for (const i of [0, 1]) t.say(i, { t: 'deal', piles }); t.run(100)
    t.say(1, { t: 'fit', hidden: true, slow: false }); t.run(6000)
    const { era } = (t.hands[0]!.texts.findLast((m) => m.t === 'room') as Extract<FromProgram, { t: 'room' }>).room
    for (let i = 0; i < 10; i++) t.up(0, event({ to: 0, as: 1, era, open: i })); t.up(0, event({ as: 1, era })); t.run(100)
    for (const i of [0, 1]) expect(t.items(i).filter((x) => x.k === 'event' && (x.card !== null || x.as !== null))).toEqual([])
  })
})

describe('Tickets', () => {
  const lobby = () => {
    let day = 1_800_000_000_000, now = 1000
    const mac = macOf(roomsKey('only for tests')), odd: string[] = [], site = pretendSite(mac, () => day), l = createLobby({ mac, today: () => day, random: chance(1), oops: (e) => { throw e }, odd: (what) => { odd.push(what) } })
    const line = () => { const x = { texts: [] as FromProgram[], closed: null as number | null, text: (m: FromProgram) => { x.texts.push(m) }, binary() {}, close(c: number) { x.closed = c }, behind: () => 0, ping: () => 20 }; return x }
    const t = {
      l, site, line, odd, get now() { return now }, set day(d: number) { day += d },
      run(ms: number) { for (const end = now + ms; now < end;) { now += 25; day += 25; l.tick(now) } },
      enter(o: Partial<Ticket> = {}, facts = factsOf('race'), back?: { match: number; seen: number }) { const sealed = site.seal(site.ticket(facts, o)); return { sealed, ...t.use(sealed, back) } },
      use(sealed: string, back?: { match: number; seen: number }) { const x = line(), got = l.enter(sealed, back, x, now); return { x, got, no: 'no' in got ? got.no : x.closed, seat: x.texts.find((m) => m.t === 'welcome')?.seat ?? null, code: x.texts.find((m) => m.t === 'welcome')?.code ?? null, open: x.texts.find((m) => m.t === 'welcome')?.open ?? null } },
    }
    return t
  }
  it('a used one is not good again when the clock of the computer jumps ahead and back', () => {
    const t = lobby(), one = t.enter(); expect(one.no).toBeNull(); t.day = 3_600_000; t.run(11_000); t.day = -3_600_000 - 11_000
    expect(t.use(one.sealed).no).toBe(4003); expect(t.odd).toEqual(['used'])
  })
  it('two servers whose clocks differ by half a minute still understand each other, and more than that is written down', () => {
    const t = lobby(), good = t.site.seal(t.site.ticket(factsOf('race'))), late = t.site.seal(t.site.ticket(factsOf('race')))
    t.day = TIMES.ticket + 25_000; expect(t.use(good).no).toBeNull(); expect(t.use(good).no).toBe(4003)
    t.day = 10_000; expect(t.use(late).no).toBe(4003); expect(t.use('x.y').no).toBe(4003); expect(t.odd).toEqual(['used', 'old', 'key'])
  })
  it('one for strangers does not open a room of friends, and one for friends no open room, also not for a new match', () => {
    const t = lobby(), friends = t.enter({ met: 'link' }), stranger = t.enter({ met: 'open', room: friends.code })
    expect(friends.open).toBe(false); expect(stranger.open).toBe(true); expect(stranger.code).not.toBe(friends.code)
    const { p } = JSON.parse(Buffer.from(stranger.sealed.split('.')[0]!, 'base64url').toString()) as Ticket
    // He sits there, but his run is one for friends, and our site would not count it.
    expect(t.enter({ met: 'link', room: stranger.code, p }).no).toBe(4005)
    const guest = stranger.got as Exclude<typeof stranger.got, { no: unknown }>
    guest.text({ t: 'ticket', ticket: t.site.seal(t.site.ticket(factsOf('race'), { p, met: 'link' })) }, t.now); expect(stranger.x.closed).toBe(4003)
  })
  it('one run is in one match, also when it has two tickets and two rooms', () => {
    const t = lobby(), facts = factsOf('race'), id = `run-${'r'.repeat(20)}`, two = ['0000000001', '0000000002'].map((room) => t.enter({ met: 'link', room, p: 'the-same-person-1', id }, facts))
    for (const { got } of two) if (!('no' in got)) { got.text({ t: 'ready', load: 1 }, t.now); got.text({ t: 'start' }, t.now) }
    t.run(25_000); expect(two.map(({ x }) => x.texts.filter((m) => m.t === 'go').length).toSorted()).toEqual([0, 1])
  })
  it('one with facts that the site has read later, on a clock that went back: the room does not wait for ever', () => {
    const t = lobby(), ps = [0, 1].map((i) => ({ p: `person-number-000${i}`, ...t.enter({ met: 'link', room: '0000000001', p: `person-number-000${i}`, made: 5000 }) }))
    for (const { x, got, p } of ps) {
      if ('no' in got) throw new Error('not in')
      got.text({ t: 'ready', load: 1 }, t.now)
      got.text({ t: 'ticket', ticket: t.site.seal(t.site.ticket(factsOf('race', { version: 2 }), { met: 'link', p, made: 4000 })) }, t.now); expect(x.closed).toBeNull()
    }
    const guest = ps[0]!.got as Exclude<(typeof ps)[0]['got'], { no: unknown }>; guest.text({ t: 'start' }, t.now); t.run(25_000)
    expect(ps[0]!.x.texts.findLast((m) => m.t === 'load')).toMatchObject({ facts: { version: 2 } })
  })
})

describe('Filling the program up', () => {
  const crowd = () => {
    const mac = macOf(roomsKey('only for tests')); let now = 1000
    const site = pretendSite(mac, () => 0), l = createLobby({ mac, today: () => 0, random: chance(1), oops: (e) => { throw e } }), facts = factsOf('race')
    const line = (): RoomLine => ({ text() {}, binary() {}, close() {}, behind: () => 0, ping: () => 20 })
    return { l, get now() { return now }, run(ms: number) { for (const end = now + ms; now < end;) { now += 25; l.tick(now) } }, enter: (o: Partial<Ticket> = {}, back?: { match: number; seen: number }) => l.enter(site.seal(site.ticket(facts, o)), back, line(), now) }
  }
  it('rooms that were opened and left again are gone at once', () => {
    const t = crowd()
    for (let i = 0; i < 3000; i++) { const g = t.enter({ met: 'link' }); if ('no' in g) throw new Error('not in'); g.text({ t: 'leave' }, t.now); if (i % 10 === 0) t.run(25) }
    t.run(100); expect(t.l.size().rooms).toBe(0)
  })
  it('one person who starts match after match gets a pause, and the site is answered quickly all the same', () => {
    const t = bare(1, factsOf('race'), { quiet: true }), end = 600_000
    while (t.now < end) {
      t.say(0, { t: 'start' }); t.run(700); if (t.match(t.ids.length - 1)?.phase === 'match') t.say(0, { t: 'leave' })
      if (!t.room.people()) { t.hands[0] = t.hand({ p: t.hands[0]!.ticket.p }); t.room.enter(t.hands[0]!.ticket, t.hands[0]!.line, t.now); t.say(0, { t: 'ready', load: 1 }) }
    }
    expect(t.ids.length).toBeGreaterThan(20); expect(t.ids.length).toBeLessThan(100)
  })
  it('thousands of the smallest events do not take a megabyte in each room', () => {
    setFlagsFromString('--expose-gc'); const tidy = runInNewContext('gc') as () => void
    const used = () => { tidy(); const { heapUsed, arrayBuffers } = process.memoryUsage(); return heapUsed + arrayBuffers }
    const rooms = Array.from({ length: 20 }, () => bare(1, factsOf('team', { minutes: 15 }))), before = used(), small = writeUp(event({ body: body(1) }))
    for (const t of rooms) for (let i = 0; i < 6000; i++) { if (i % 20 === 0) { t.run(1000); t.hands[0]!.bin.length = 0 } t.room.binary(0, small, t.now) }
    for (const t of rooms) { t.run(100); t.hands[0]!.bin.length = 0; expect(t.hands[0]!.closed).toBeNull(); expect(t.match()!.phase).toBe('match') }
    const each = (used() - before) / 20 / 1024
    if (process.env.ROOMS_SAY) console.log(`${Math.round(each)} KB in each room`)
    expect(each).toBeLessThan(600)
  }, 60_000)
  it('whoever has a seat comes back when the program is full, and a stranger who only says so does not', () => {
    const t = crowd(), old = LIMITS.program.people, p = 'the-person-with-a-seat', set = (n: number) => { (LIMITS.program as { people: number }).people = n }
    const first = t.enter({ met: 'link', room: '0000000001', p }), other = t.enter({ met: 'link', room: '0000000001' }); expect('no' in first || 'no' in other).toBe(false)
    try {
      set(1); if (!('no' in first)) first.lost(t.now); t.run(1000)
      expect(t.enter({ met: 'link', room: '0000000001', p }, { match: 0, seen: 0 })).not.toHaveProperty('no')
      expect(t.enter({ met: 'link' }, { match: 0, seen: 0 })).toEqual({ no: 1013 })
    } finally { set(old) }
  })
  it('a friend who changes the way all the time does not make the others load without end', () => {
    const facts = { ...factsOf('race'), ways: [...factsOf('race').ways, ...factsOf('team').ways] }, t = bare(2, facts, { quiet: true })
    t.run(10_000, (now) => { if (now % 250 === 0) t.say(1, { t: 'way', way: (now / 250) % 2 ? 'team' : 'versus' }) })
    expect(t.hands[0]!.texts.filter((m) => m.t === 'load').length).toBeLessThan(12); expect(t.hands[1]!.closed).toBeNull()
  })
})

describe('Honest people with a bad connection', () => {
  it('fires without a pause, stands still for 15 s and then delivers all of it: that is no flood', () => {
    const t = bare(2, factsOf('fight')); t.run(1000); t.mute.add(1); t.run(15_000)
    for (let i = 0; i < 300; i++) { t.up(1, event({ body: body(60) })); t.up(1, { k: 'state', body: body(28) }) }
    t.mute.delete(1); t.run(2000, (now) => { if (now % 50 === 0) t.up(1, event({ body: body(60) })) }); expect(t.hands[1]!.closed).toBeNull()
    expect(t.items(0).filter((i) => i.k === 'event')).toHaveLength(340)
  })
  it('was host, lost his connection, comes back and still sends what a host sends: that is dropped, and he stays', () => {
    const t = bare(3, factsOf('fight')); t.run(1000); const first = t.hands[0]!
    expect(first.texts.findLast((m) => m.t === 'room')).toMatchObject({ room: { host: 0 } })
    t.room.lost(0, t.now); t.mute.add(0); t.run(8000); expect(t.hands[1]!.texts.findLast((m) => m.t === 'room')).toMatchObject({ room: { host: 1 } })
    const again = t.hand({ p: first.ticket.p }); t.hands[0] = again; t.room.enter(again.ticket, again.line, t.now, { match: 1, seen: 0 })
    for (let i = 0; i < 5; i++) t.up(0, { k: 'state', body: body(3000) }); t.run(200); expect(again.closed).toBeNull()
    // Who never was one has no such excuse.
    t.up(2, { k: 'state', body: body(3000) }); expect(t.hands[2]!.closed).toBe(4002)
  })
  it('somebody whose game never gets ready does not leave the other one with a countdown that stands at 0', () => {
    const t = bare(2, factsOf('race'), { met: 'open' }); t.run(2000); for (const i of [0, 1]) t.say(i, { t: 'done' }); t.run(3500)
    // Only one of them gets a new ticket.
    t.room.renew(0, t.site.ticket(factsOf('race'), { met: 'open', p: t.hands[0]!.ticket.p }), t.now); t.run(40_000)
    expect(t.hands[0]!.texts.findLast((m) => m.t === 'room')).toMatchObject({ room: { phase: 'waiting', left: null } })
  })
  it('evenings of "last" with connections that break and stand still: nobody wins who was out first', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const r = chance(seed * 31), n = 2 + Math.floor(r() * 6), { b, ps, id } = begun(n, { minutes: 2 }, seed), fell = new Map<number, number>()
      const t0 = b.time.now()
      while (!ps.every((p) => p.overs.length || !p.connected()) && b.time.now() - t0 < 200_000) {
        b.time.run(r() * 4000); const p = ps[Math.floor(r() * n)]!, what = r()
        if (what < 0.25 && p.connected()) p.cut(r() * 5000, 10_000 + r() * 5000); else if (what < 0.4) p.link()?.stall?.(r() * 2500)
        else if (what < 0.7 && !fell.has(p.seat) && fell.size < n - 1) { fell.set(p.seat, b.time.now()); fall(p) }
      }
      b.time.run(30_000); const got = b.receipt(id), place = places(got), winners = got.seats.filter((_, i) => place[i] === 1).map((s) => s.seat), stood = ps.filter((p) => !fell.has(p.seat)).map((p) => p.seat)
      // Whoever fell for real, more than a break and a second before the last other one, is no winner.
      const end = stood.length ? Infinity : Math.max(...fell.values()); for (const w of winners) if (fell.has(w)) expect(fell.get(w)!, `seed ${seed}`).toBeGreaterThan(end === Infinity ? t0 : end - 8000)
      expect(winners.length, `seed ${seed}`).toBeGreaterThan(0)
    }
  })
  it('pretend games of every kind still agree when all of that happens', () => {
    for (const kind of ['fight', 'race', 'team', 'last'] as const) {
      const b = createBench({ seed: 5, wire: { ping: 120, loss: 0.03 } }), facts = factsOf(kind, { minutes: 1 }), ps = [0, 1, 2].map(() => b.join({ kind, facts }));
      b.time.until(() => ps.every((p) => p.room?.phase === 'match'), 60_000); b.time.run(3000); ps[0]!.link()!.stall!(4000); ps[1]!.cut(3000); b.time.run(100_000)
      expect(new Set(ps.map((p) => p.overs[0]!.digest)).size, kind).toBe(1)
    }
  })
})

describe('Anything at all', () => {
  it('whatever browsers send and whenever: nothing breaks, every answer can be read, and the room comes to its end', () => {
    for (let seed = 1; seed <= Number(process.env.ROOMS_EVENINGS ?? 20); seed++) {
      const r = chance(seed * 104_729), any = <T>(l: readonly T[]) => l[Math.floor(r() * l.length)]!, n = (most: number) => Math.floor(r() * (most + 1))
      const kind = any(['race', 'team', 'fight', 'last', 'turns'] as const), met = any(['open', 'link'] as const), minutes = any([0, 1, 60]), side = kind === 'last' ? any([1, 2]) : 1
      const one = factsOf(kind, { minutes, side, bots: r() < 0.5 }), facts: Facts = { ...one, ways: kind === 'team' ? one.ways : [...one.ways, ...factsOf('team').ways] }, newer = { ...facts, version: 2 }
      const t = bare(1, facts, { met, quiet: true }), people = Array.from({ length: 10 }, (_, i) => ({ p: `somebody-number-${i}`, hand: null as Hand | null, seat: -1 }))
      const pile = () => Array.from({ length: 1 + n(5) }, () => n(999))
      for (let step = 0; step < 400; step++) {
        const x = any(people), { hand, seat } = x, what = r()
        if (!hand || hand.closed !== null) {
          const h = t.hand({ p: x.p, facts: r() < 0.9 ? facts : newer, made: 1 + n(3), a: any([null, 'here', 'there']), room: r() < 0.5 ? 'K7Q2M9XWTB' : null, met: r() < 0.95 ? met : 'open' })
          const got = t.room.enter(h.ticket, h.line, t.now, r() < 0.5 ? { match: n(3), seen: n(40) } : undefined)
          if ('seat' in got) { x.hand = h; x.seat = got.seat; if (r() < 0.8) t.say(got.seat, { t: 'ready', load: (h.texts.findLast((m) => m.t === 'load') as { load: number } | undefined)?.load ?? 1 }) }
        } else if (what < 0.05) { t.room.lost(seat, t.now - n(5000)); x.hand = null }
        else if (what < 0.08) { t.say(seat, { t: 'leave' }); x.hand = null }
        else if (what < 0.2) t.room.renew(seat, t.site.ticket(r() < 0.9 ? facts : newer, { p: r() < 0.95 ? x.p : 'somebody-else-000', met, made: 1 + n(5) }), t.now)
        else if (what < 0.5) t.say(seat, any([
          { t: 'ready', load: 1 + n(6) }, { t: 'start' }, { t: 'way', way: any(['team', 'versus']) }, { t: 'fit', hidden: r() < 0.3, slow: r() < 0.5 }, { t: 'done' }, { t: 'over', era: 1 + n(5) }, { t: 'score', score: n(1e9) },
          { t: 'result', match: 1 + n(3), score: n(1e9), says: r() < 0.3 ? null : Array.from({ length: 8 }, () => n(8)) }, { t: 'deal', piles: [pile(), pile(), pile()], ...(r() < 0.5 ? { opening: { cards: 1 + n(19), least: 1 + n(19), of: pile() } } : {}) }, { t: 'deal', piles: [[1], [2]] },
        ]) as never)
        else if (what < 0.9) t.up(seat, any<Up>([{ k: 'state', body: body(1 + n(1100)) }, event({ to: any([0, 1, 5, 254, 255]), as: any([null, 0, 1, 7]), era: n(4), open: any([null, 0, 3, 119]), body: body(1 + n(500)) }), { k: 'keep', era: 1 + n(4), body: body(1 + n(4000)) }, { k: 'parcel', era: 1 + n(4), to: n(7), part: n(1), parts: 2, body: body(1 + n(9000)) }]))
        t.run(any([0, 50, 50, 200, 1000, 7000, 30_000]))
        for (const m of t.room.matches(t.now)) expect(roomMatchSchema.safeParse(m).success, `seed ${seed}, step ${step}: ${JSON.stringify(m)}`).toBe(true)
        t.room.look(t.now); t.room.suits(t.site.ticket(facts), t.now)
      }
      for (const { hand } of people) for (const b of hand?.bin ?? []) expect(readDown(b)).not.toBeNull()
      // They all go. What still runs comes to its end, and the room is forgotten.
      if (t.hands[0]!.closed === null) t.room.lost(0, t.now)
      for (const x of people) if (x.hand?.closed === null) t.room.lost(x.seat, t.now)
      t.run(200_000); expect(t.room.busy(), `seed ${seed}`).toBe(false); expect(t.room.forgotten(t.now), `seed ${seed}, ${t.room.people()} people with a line, ${met}, ${kind}`).toBe(true)
    }
  }, 600_000)

  // The same with the ways to play that creators shape: other numbers of people, sides, rounds, friends who come with a code, and a creator
  // who changes all of it in the middle. Whatever comes out, the site can read it and judge it, and nobody gets more than all of the prize.
  it('the same with formats, and every receipt can be judged', () => {
    const ids = Object.keys(KNOWN) as KnownId[]; let judged = 0
    for (let seed = 1; seed <= Number(process.env.ROOMS_EVENINGS ?? 20); seed++) {
      const r = chance(seed * 15_485_863), any = <T>(l: readonly T[]) => l[Math.floor(r() * l.length)]!, n = (most: number) => Math.floor(r() * (most + 1))
      // Only those the settings of a game take.
      const all = [8, FIT.people].flatMap((most) => ids.map((id) => settle({ ...KNOWN[id], id, name: id }, most).format)).filter((f) => !problemsOf(f).length)
      const shape = (v: number): Facts => ({ ...formatFacts([...new Map(Array.from({ length: 1 + n(2) }, () => any(all)).map((f) => [f.id, f])).values()], any([0, 1])), version: v })
      const met = any(['open', 'open', 'link'] as const), facts = shape(1), newer = [shape(1), shape(2)], t = bare(1, facts, { met, quiet: true })
      const people = Array.from({ length: 16 }, (_, i) => ({ p: `somebody-number-${i}`, party: r() < 0.4 ? any(['K7Q2M9XWTB', 'P7Q2M9XWTB']) : null, hand: null as Hand | null, seat: -1 }))
      for (let step = 0; step < 400; step++) {
        const x = any(people), { hand, seat } = x, what = r(), now = r() < 0.93 ? facts : any(newer), formats = now.formats!.map((f) => f.id)
        if (!hand || hand.closed !== null) {
          const h = t.hand({ p: x.p, facts: now, made: 1 + n(3), a: any([null, 'here', 'there']), room: r() < 0.5 ? 'K7Q2M9XWTB' : null, met, party: x.party, wants: r() < 0.5 ? any(formats) : null } as never)
          const got = t.room.enter(h.ticket, h.line, t.now, r() < 0.5 ? { match: n(3), seen: n(40) } : undefined)
          if ('seat' in got) { x.hand = h; x.seat = got.seat; if (r() < 0.9) t.say(got.seat, { t: 'ready', load: (h.texts.findLast((m) => m.t === 'load') as { load: number } | undefined)?.load ?? 1 }) }
        } else if (what < 0.03) { t.room.lost(seat, t.now - n(5000)); x.hand = null }
        else if (what < 0.06) { t.say(seat, { t: 'leave' }); x.hand = null }
        else if (what < 0.2) t.room.renew(seat, t.site.ticket(now, { p: x.p, met, made: 1 + n(5), party: x.party } as never), t.now)
        else if (what < 0.6) t.say(seat, any([
          { t: 'ready', load: (hand.texts.findLast((m) => m.t === 'load') as { load: number } | undefined)?.load ?? 1 }, { t: 'start' }, { t: 'way', way: any(['team', 'versus']), format: any([...formats, 'nobody-knows-it']) }, { t: 'seek' }, { t: 'fit', hidden: r() < 0.3, slow: r() < 0.5 }, { t: 'done' }, { t: 'done' }, { t: 'over', era: 1 + n(5) }, { t: 'score', score: n(1e9) },
          { t: 'result', match: 1 + n(3), score: n(1e9), says: r() < 0.3 ? null : Array.from({ length: FIT.people }, () => n(FIT.people)) },
        ]) as never)
        t.run(any([0, 50, 50, 200, 1000, 7000, 30_000]))
        for (const m of t.room.matches(t.now)) {
          const read = roomMatchSchema.safeParse(m); expect(read.error?.issues, `seed ${seed}, step ${step}: ${JSON.stringify(m)}`).toBeUndefined()
          const { receipt } = read.data!; if (!receipt?.format) continue
          judged++
          const known = receipt.seats.map((s, i): Known | null => (i % 5 === 4 ? null : { wallet: `w${s.seat}`, from: `f${i % 7}`, holds: i % 6 !== 5, barred: false })), j = judge(receipt, known)
          const parts = partsOf(receipt, j, any([undefined, [60, 30, 10], [50, 50]]))
          expect(parts.every((p) => p >= 0) && parts.reduce((a, b) => a + b, 0) <= 1_000_000, `seed ${seed}, step ${step}: ${JSON.stringify([parts, receipt])}`).toBe(true)
          for (const b of j.beats) expect(receipt.seats[b.winner]!.side, `seed ${seed}, step ${step}`).not.toBe(receipt.seats[b.loser]!.side)
        }
        t.room.look(t.now)
      }
      for (const x of people) if (x.hand?.closed === null) t.room.lost(x.seat, t.now)
      if (t.hands[0]!.closed === null) t.room.lost(0, t.now)
      t.run(200_000); expect(t.room.busy(), `seed ${seed}`).toBe(false); expect(t.room.forgotten(t.now), `seed ${seed}, ${t.room.people()} people with a line, ${met}`).toBe(true)
    }
    expect(judged).toBeGreaterThan(100)
  }, 600_000)
})
