import { describe, expect, it } from 'vitest'
import { shuffled } from '../rooms/deal'
import { createBench, factsOf, KINDS, type Bench, type JoinOptions, type Kind } from '../rooms/kit/bench'
import { race, team } from '../rooms/kit/games'
import { chance } from '../rooms/kit/time'
import { createRoom } from '../rooms/room'
import { LIMITS, readCard, readDown, TIMES, TO_ALL, TO_HOST, writeUp, type FromProgram, type Up } from '../src/lib/rooms'

// One room, on a pretend clock and with pretend connections. Points 6 and 7 of the tests in docs/MULTIPLAYER.md.

type P = ReturnType<Bench['join']>
const all = <T>(list: readonly T[], f: (x: T) => boolean) => list.every(f)
const phase = (p: P) => p.room?.phase
const stateOf = (p: P, seat: number) => p.room?.people.find((x) => x.seat === seat)?.state
const plays = (b: Bench, ps: P[]) => expect(b.time.until(() => all(ps, (p) => phase(p) === 'match'), 60_000), 'the match starts').toBe(true)
const ends = (b: Bench, ps: P[], n = 1) => { expect(b.time.until(() => all(ps, (p) => p.overs.length >= n), 2_000_000), 'the match ends').toBe(true); b.time.run(4000) }
const same = (ps: P[], match = 1) => new Set(ps.map((p) => p.overs.find((o) => o.match === match)!.digest))
const byRoom = (ps: P[]) => new Map([...new Set(ps.map((p) => p.code))].map((c) => [c, ps.filter((p) => p.code === c)]))
const body = (n = 1, fill = 7) => new Uint8Array(n).fill(fill)
const event = (o: Partial<Extract<Up, { k: 'event' }>> = {}): Up => ({ k: 'event', to: TO_ALL, as: null, era: 0, open: null, body: new TextEncoder().encode('["x",1,0]'), ...o })
function friends(b: Bench, n: number, o: JoinOptions = {}) {
  const first = b.join({ met: 'link', ...o })
  b.time.until(() => first.code !== null, 5000)
  const ps = [first, ...Array.from({ length: n - 1 }, () => b.join({ met: 'link', room: first.code, ...o }))]
  b.time.until(() => all(ps, (p) => p.room?.people.length === n && all(p.room.people, (x) => x.state === 'here')), 20_000)
  return ps
}
const start = (b: Bench, ps: P[]) => { ps[0]!.say({ t: 'start' }); plays(b, ps) }

describe('Order and time', () => {
  for (const ping of [50, 150, 300]) for (const kind of KINDS) it(`${kind} with ${ping} ms and 1% lost: the same start, order and end on every screen`, () => {
    const b = createBench({ seed: ping, wire: { ping, loss: 0.01, jitter: 0.2 } }), ps = Array.from({ length: kind === 'turns' ? 2 : 4 }, () => b.join({ kind, facts: factsOf(kind, { minutes: 1 }) }))
    plays(b, ps)
    expect(new Set(ps.map((p) => `${p.code} ${p.seed} ${p.seats}`)).size).toBe(1)
    // The clock of a screen is behind the program by the way there, and never ahead of it.
    const { ms } = b.ask(ps[0]!.asks[0]!.match)!
    b.time.run(3000)
    for (const p of ps) { const behind = ms + 3000 - p.clock(); expect(behind).toBeGreaterThanOrEqual(-1); expect(behind).toBeLessThan((ping / 2) * 1.2 + 5) }
    ends(b, ps)
    expect(same(ps).size).toBe(1)
    for (const p of ps) {
      expect(p.closed).toEqual([])
      expect(p.story.every((e, i) => i === 0 || (e.n > p.story[i - 1]!.n && e.at >= p.story[i - 1]!.at))).toBe(true)
      const trips = p.trips.toSorted((x, y) => x - y)
      // There, at most 50 ms of gathering, and back.
      if (trips.length > 20) expect(trips[trips.length >> 1]).toBeLessThan(ping * 1.2 + 55)
    }
    const r = b.receipt(ps[0]!.asks[0]!.match)
    const now = ps.toSorted((x, y) => x.seat - y.seat).map((p) => p.game!.score())
    // Time is the score of the last one standing here, and this pretended game counts on for a moment after its last word.
    if (kind === 'last') r.seats.forEach((s, i) => expect(Math.abs(s.score - now[i]!)).toBeLessThanOrEqual(3)); else expect(r.seats.map((s) => s.score)).toEqual(now)
    expect(r.seats.every((s) => s.in === 0 && s.away === 0 && (s.says !== null || kind === 'team'))).toBe(true)
  })

  it('eight people who all send at once hear the same list', () => {
    const b = createBench({ seed: 5, wire: { ping: 90, loss: 0.02, jitter: 0.5 } }), ps = Array.from({ length: 8 }, () => b.join({ kind: 'fight', facts: factsOf('fight', { minutes: 1 }) }))
    plays(b, ps)
    for (let i = 0; i < 100; i++) { for (const p of ps) p.hands.send('note', i); b.time.run(60) }
    b.time.run(2000)
    const list = (p: P) => p.story.filter((e) => e.name === 'note').map((e) => `${e.n} ${e.at} ${e.from} ${e.data}`).join()
    expect(new Set(ps.map(list)).size).toBe(1)
    expect(ps[0]!.story.filter((e) => e.name === 'note')).toHaveLength(800)
  })
})

describe('Nobody can say who he is', () => {
  function two(kind: Kind = 'fight') {
    const b = createBench({ seed: 9, wire: { ping: 20 } }), ps = [b.join({ kind }), b.join({ kind }), b.join({ kind })]
    plays(b, ps); b.time.run(500)
    const host = ps.find((p) => p.host())!, guest = ps.find((p) => !p.host())!
    return { b, ps, host, guest, era: host.room!.era }
  }
  it('an event of somebody who is not the host in the name of another seat goes nowhere', () => {
    const { b, ps, host, guest, era } = two(), n = ps.map((p) => p.story.length)
    for (const p of ps) p.freeze()
    b.time.run(100)
    n.splice(0, 3, ...ps.map((p) => p.story.length))
    guest.up(event({ as: host.seat, era })); guest.up(event({ as: 7, era }))
    b.time.run(500)
    expect(ps.map((p) => p.story.length)).toEqual(n)
    expect(guest.closed).toEqual([])
    guest.up(event()); b.time.run(300)
    expect(host.story.at(-1)).toMatchObject({ from: guest.seat, as: null, name: 'x' })
  })
  it('the host speaks for a computer, but not for a person who is here', () => {
    const { b, host, guest, era } = two()
    host.up(event({ as: guest.seat, era, body: new TextEncoder().encode('["stolen",1,0]') })); host.up(event({ as: 7, era, body: new TextEncoder().encode('["computer",1,0]') }))
    b.time.run(300)
    expect(guest.story.filter((e) => e.name === 'stolen')).toEqual([])
    expect(guest.story.find((e) => e.name === 'computer')).toMatchObject({ from: host.seat, as: 7 })
  })
  it('he speaks for somebody who is away after 5 s, and not in "last"', () => {
    for (const kind of ['fight', 'last'] as const) {
      const { b, host, guest, era } = two(kind), third = (e: string) => host.up(event({ as: guest.seat, era, body: new TextEncoder().encode(`["${e}",1,0]`) }))
      guest.hide(true); b.time.run(3000); third('early'); b.time.run(2500); third('later'); b.time.run(300)
      expect(host.story.filter((e) => e.name === 'early' || e.name === 'later').map((e) => e.name)).toEqual(kind === 'last' ? [] : ['later'])
    }
  })
  it('what a host said before another one took over is thrown away, and does not close his connection', () => {
    const { b, host, guest, era } = two()
    host.hide(true); b.time.run(300)
    expect(host.room!.host).not.toBe(host.seat)
    host.up({ k: 'keep', era, body: body(3000) }); host.up(event({ as: 7, era, body: new TextEncoder().encode('["old",1,0]') })); host.up({ k: 'state', body: body(3000) })
    b.time.run(300)
    expect(host.closed).toEqual([]); expect(guest.story.some((e) => e.name === 'old')).toBe(false)
    expect(guest.states.get(host.seat)?.body.length ?? 0).toBeLessThan(1000)
    // Also much later: with a bad connection he may not have heard yet that he is no host any more.
    b.time.run(6000)
    host.up({ k: 'keep', era, body: body(3000) }); b.time.run(300)
    expect(host.closed).toEqual([])
  })
  it('only the host keeps the state of the room and answers for it', () => {
    const { b, host, guest, era } = two()
    b.time.run(500); expect(guest.keep).not.toBeNull()
    guest.up({ k: 'keep', era, body: body() }); b.time.run(300)
    expect(guest.closed).toEqual([4002]); expect(host.closed).toEqual([])
  })
  it('a parcel nobody has asked for goes to nobody', () => {
    const { b, host, guest, era } = two(), packets: string[] = []
    const old = guest.heard.length
    host.up({ k: 'parcel', era, to: guest.seat, part: 0, parts: 1, body: new TextEncoder().encode('{"n":1e9,"story":[]}') })
    b.time.run(300)
    expect(packets).toEqual([]); expect(guest.heard.length).toBeGreaterThanOrEqual(old)
    // If it had arrived, no event after it would count any more.
    const n = guest.story.length; b.time.run(2000); expect(guest.story.length).toBeGreaterThan(n)
  })
  it('a message to one seat reaches that one and the sender, and "to the host" whoever that is now', () => {
    const { b, ps, host, guest } = two(), third = ps.find((p) => p !== host && p !== guest)!
    const tag = (s: string) => new TextEncoder().encode(`["${s}",1,0]`), has = (p: P, s: string) => p.story.some((e) => e.name === s)
    guest.up(event({ to: TO_HOST, body: tag('to-host') })); guest.up(event({ to: third.seat, body: tag('to-third') })); b.time.run(300)
    expect([host, guest, third].map((p) => has(p, 'to-host'))).toEqual([true, true, false])
    expect([host, guest, third].map((p) => has(p, 'to-third'))).toEqual([false, true, true])
  })
  it('names and looks come from the ticket', () => {
    const b = createBench(), x = b.join({ animal: 0, looks: ['gold-car'] })
    b.time.run(300); const y = b.join({ animal: 25 }); b.time.run(2000)
    expect(y.room!.people).toMatchObject([{ seat: 0, name: 'Red Fox', looks: ['gold-car'] }, { seat: 1, name: 'Blue Finch', looks: [] }])
    expect(JSON.stringify(x.heard)).not.toContain(y.p)
  })
})

describe('Who is host', () => {
  it('leaves: another one is host at once, with a new era, and the match goes on', () => {
    const b = createBench({ wire: { ping: 100 } }), ps = [b.join({ kind: 'team' }), b.join({ kind: 'team' }), b.join({ kind: 'team' })]
    plays(b, ps); b.time.run(1500)
    const old = ps.find((p) => p.host())!, rest = ps.filter((p) => p !== old), { era } = old.room!
    old.leave(); b.time.run(250)
    expect(rest.filter((p) => p.host())).toHaveLength(1); expect(rest[0]!.room!.era).toBe(era + 1)
    ends(b, rest)
    expect(same(rest).size).toBe(1); expect(rest[0]!.overs[0]!.why).toBe('host')
  })
  it('goes silent: after 1.5 s another one, but not when all are quiet', () => {
    const b = createBench({ wire: { ping: 60 } }), ps = [b.join({ kind: 'team' }), b.join({ kind: 'team' })]
    plays(b, ps); b.time.run(1000)
    const old = ps.find((p) => p.host())!, other = ps.find((p) => p !== old)!
    old.freeze(); b.time.run(1300); expect(old.host()).toBe(true)
    b.time.run(700); expect(other.host()).toBe(true)
    const { era } = other.room!
    other.freeze(); b.time.run(20_000)
    expect(other.room).toMatchObject({ host: other.seat, era })
  })
  it('the one with a good connection, and among good ones the one who is here the longest', () => {
    const b = createBench(), [bad, good, better] = [400, 100, 10].map((ping) => { const p = b.join({ wire: { ping } }); b.time.run(450); return p }) as [P, P, P]
    plays(b, [bad, good, better]); expect(bad.room!.host).toBe(good.seat)
    // Too slow a computer: the next one takes over only after 5 s.
    good.slow(true); b.time.run(4000); expect(bad.room!.host).toBe(good.seat)
    b.time.run(2000); expect(bad.room!.host).toBe(better.seat)
    // Nobody is good: somebody is host all the same.
    better.leave(); b.time.run(500); expect(bad.room!.host).not.toBeNull()
  })
  it('as a team only his word ends the match, against each other more than half have to say it', () => {
    const b = createBench({ wire: { ping: 20 } }), ps = [b.join({ kind: 'team' }), b.join({ kind: 'team' })]
    plays(b, ps)
    const host = ps.find((p) => p.host())!, guest = ps.find((p) => !p.host())!
    guest.say({ t: 'over', era: 1 }); b.time.run(200); expect(host.overs).toEqual([])
    host.say({ t: 'over', era: 1 }); b.time.run(200); expect(guest.overs).toMatchObject([{ why: 'host' }])
    const fighters = Array.from({ length: 4 }, () => b.join({ kind: 'fight', of: 'other' }))
    plays(b, fighters)
    fighters[0]!.say({ t: 'over', era: 1 }); fighters[1]!.say({ t: 'over', era: 1 }); b.time.run(200); expect(fighters[2]!.overs).toEqual([])
    fighters[2]!.say({ t: 'over', era: 1 }); b.time.run(200); expect(fighters[3]!.overs).toMatchObject([{ why: 'host' }])
  })
  it('one of two cannot end it alone because the other one is away for a moment', () => {
    const b = createBench({ wire: { ping: 20 } }), ps = [b.join({ kind: 'fight' }), b.join({ kind: 'fight' })]
    plays(b, ps); ps[1]!.hide(true); b.time.run(6000); ps[0]!.say({ t: 'over', era: 1 }); b.time.run(20_000); expect(ps[0]!.overs).toEqual([])
    b.time.run(36_000); expect(ps[0]!.overs).toMatchObject([{ why: 'host' }])
  })
})

describe('Coming late', () => {
  const late = (kind: Kind, o: JoinOptions = {}, wait = 3000) => {
    const b = createBench({ seed: 4, wire: { ping: 80, loss: 0.01 } }), ps = friends(b, kind === 'turns' ? 1 : 3, { kind, ...o })
    start(b, ps); b.time.run(wait)
    return { b, ps, late: b.join({ kind, met: 'link', room: ps[0]!.code, ...o }) }
  }
  for (const kind of ['team', 'fight'] as const) it(`${kind}: plays at once, and sees the same as the others in the end`, () => {
    const { b, ps, late: p } = late(kind, { facts: factsOf(kind, { minutes: 1 }) })
    b.time.run(2500)
    expect(stateOf(ps[0]!, p.seat)).toBe('playing'); expect(p.story.length).toBeGreaterThan(5)
    ends(b, [...ps, p]); expect(same([...ps, p]).size).toBe(1); expect(p.overs[0]!.digest).not.toBeNull()
    const r = b.receipt(p.asks[0]!.match), row = r.seats.find((s) => s.seat === p.seat)!
    expect(row.in).toBeGreaterThan(3000); expect(r.seats).toHaveLength(4)
    // Who begins stays as it was at the start.
    expect(b.ask(r.id)!.runs).toHaveLength(3)
  })
  it('race: takes the place of a computer, but not when there is none, and not after the first has finished', () => {
    const one = late('race'); one.b.time.run(2500); expect(stateOf(one.ps[0]!, one.late.seat)).toBe('playing')
    const none = late('race', { facts: factsOf('race', { bots: false }) }); none.b.time.run(2500); expect(stateOf(none.ps[0]!, none.late.seat)).toBe('watching')
    const after = late('race', { game: race(100) }, 1000); after.ps[1]!.freeze(); after.b.time.until(() => after.ps[0]!.done, 9000)
    const next = after.b.join({ kind: 'race', met: 'link', room: after.ps[0]!.code }); after.b.time.run(2500)
    expect(stateOf(after.ps[0]!, next.seat)).toBe('watching'); expect(stateOf(after.ps[0]!, after.late.seat)).toBe('out')
  })
  it('last: watches, and plays the next one', () => {
    const { b, ps, late: p } = late('last', { facts: factsOf('last', { minutes: 1 }) }, 1500)
    b.time.run(2000); expect(stateOf(ps[0]!, p.seat)).toBe('watching')
    ends(b, ps); expect(b.receipt(ps[0]!.asks[0]!.match).seats).toHaveLength(3); expect(p.overs[0]!.digest).toBe(ps[0]!.overs[0]!.digest)
    ps[1]!.say({ t: 'start' }); b.time.run(4000)
    expect(p.seats).toHaveLength(4)
  })
  it('turns: a duel against the computer ends when a person comes, and theirs begins', () => {
    const { b, ps, late: p } = late('turns')
    b.time.run(2000)
    expect(ps[0]!.overs).toMatchObject([{ match: 1, why: 'joined' }]); expect(b.time.until(() => p.match === 2 && ps[0]!.match === 2, 6000)).toBe(true)
    ends(b, [p]); expect(p.seats).toHaveLength(2); expect(p.overs.at(-1)).toMatchObject({ match: 2, why: 'host' })
  })
  it('the host leaves while the parcel is on its way: the next host sends it', () => {
    const b = createBench({ seed: 8, wire: { ping: 200 } }), ps = friends(b, 3, { kind: 'team' })
    start(b, ps); b.time.run(3000)
    const p = b.join({ kind: 'team', met: 'link', room: ps[0]!.code, loads: 100 }), host = ps.find((x) => x.host())!, rest = ps.filter((x) => x !== host)
    host.freeze()
    b.time.until(() => host.heard.some((m) => m.t === 'need'), 5000)
    host.close()
    ends(b, [...rest, p]); expect(same([...rest, p]).size).toBe(1)
  })
  it('a story as large as it may be arrives in parts', () => {
    const b = createBench({ seed: 8, wire: { ping: 60 } }), ps = friends(b, 4, { kind: 'fight', facts: factsOf('fight', { minutes: 2 }) })
    start(b, ps)
    for (let i = 0; i < 200; i++) { for (const p of ps) p.hands.send('note', 'x'.repeat(20)); b.time.run(120) }
    const p = b.join({ kind: 'fight', facts: factsOf('fight', { minutes: 2 }), met: 'link', room: ps[0]!.code })
    b.time.run(2500)
    expect(p.story.filter((e) => e.name === 'note').length).toBe(800)
  })
})

describe('A new version, new dials', () => {
  const facts = (version: number) => factsOf('team', { version })
  it('before the start: everybody loads again, and nobody starts with old ones', () => {
    const b = createBench(), ps = friends(b, 2, { kind: 'team', facts: facts(1) })
    b.site.newer()
    const p = b.join({ kind: 'team', facts: facts(2), met: 'link', room: ps[0]!.code })
    b.time.run(3000)
    for (const x of [...ps, p]) expect(x.load!.facts.version).toBe(2)
    // The other two still have tickets from before, so a match starts without them, after 20 s.
    ps[0]!.say({ t: 'start' }); b.time.run(2000); expect(phase(p)).toBe('waiting')
    for (const x of ps) { x.facts = facts(2); x.say({ t: 'ticket', ticket: b.site.seal(b.site.ticket(x.facts, { p: x.p, met: 'link', room: x.code })) }) }
    b.time.run(500); expect(phase(p)).toBe('countdown'); plays(b, ps); expect(p.seats).toHaveLength(3)
  })
  it('during a match: it goes on as it is, whoever comes with the new version watches, and after it all load the new one', () => {
    const b = createBench(), ps = friends(b, 2, { kind: 'team', facts: facts(1) })
    start(b, ps); b.time.run(1000); b.site.newer()
    const p = b.join({ kind: 'team', facts: facts(2), met: 'link', room: ps[0]!.code })
    b.time.run(2000)
    expect(p.load!.facts.version).toBe(1); expect(stateOf(ps[0]!, p.seat)).toBe('watching')
    for (const x of ps) x.facts = facts(2)
    ends(b, ps); b.time.run(2000)
    expect(b.receipt(ps[0]!.asks[0]!.match).version).toBe(1)
    for (const x of [...ps, p]) expect(x.load!.facts.version).toBe(2)
    start(b, [...ps, p]); expect(b.ask(p.asks.at(-1)!.match)!.version).toBe(2)
  })
  it('after a match, also when a version is taken down', () => {
    const b = createBench(), ps = friends(b, 2, { kind: 'team', facts: facts(5) })
    start(b, ps); b.time.run(1000); b.site.newer()
    for (const x of ps) x.facts = facts(4)
    ends(b, ps); b.time.run(2000)
    expect(ps.map((x) => x.load!.facts.version)).toEqual([4, 4]); start(b, ps)
    expect(b.ask(ps[0]!.asks.at(-1)!.match)!.version).toBe(4)
  })
  it('a page that gets no new ticket is in no next match', () => {
    const b = createBench(), ps = friends(b, 3, { kind: 'race' })
    start(b, ps); const p = ps[2]!, seal = b.site.seal
    b.time.run(1000); p.leave = p.leave
    // The site gives this person nothing any more.
    b.site.seal = (t) => (t.p === p.p ? 'nothing' : seal(t))
    ends(b, ps.slice(0, 2)); expect(p.closed[0]).toBe(4003)
    ps[0]!.say({ t: 'start' }); b.time.run(30_000)
    expect(ps[0]!.match).toBe(2); expect(ps[0]!.seats).not.toContain(p.seat)
  })
})

describe('Gone and back', () => {
  const going = (kind: Kind, o: JoinOptions = {}) => {
    const b = createBench({ seed: 6, wire: { ping: 70 } }), ps = friends(b, kind === 'turns' ? 2 : 3, { kind, facts: factsOf(kind, { minutes: 1 }), ...o })
    start(b, ps); b.time.run(2000)
    return { b, ps, p: ps[1]! }
  }
  for (const kind of KINDS) it(`${kind}: 3 s without a connection, and he has missed nothing`, () => {
    const { b, ps, p } = going(kind), n = p.story.length
    p.cut(3000); b.time.run(3500)
    expect(p.connected()).toBe(true); expect(p.heard.filter((m) => m.t === 'load')).toHaveLength(1)
    if (kind !== 'turns' && kind !== 'race') expect(p.story.length).toBeGreaterThan(n)
    ends(b, ps); expect(same(ps).size).toBe(1)
    const r = b.receipt(ps[0]!.asks[0]!.match), row = r.seats.find((s) => s.seat === p.seat)!
    expect(row.away).toBeGreaterThan(2000); expect(row.away).toBeLessThan(4000); expect(row.out).toBeNull()
  })
  for (const kind of ['race', 'team', 'fight', 'turns'] as const) it(`${kind}: loads the page again and is back in the match`, () => {
    const { b, ps, p } = going(kind)
    p.reload(); b.time.run(2500)
    expect(p.game).not.toBeNull(); expect(stateOf(ps[0]!, p.seat)).toBe('playing')
    ends(b, ps); expect(p.overs[0]!.digest).toBe(ps[0]!.overs[0]!.digest)
  })
  it('more was said in that time than the program keeps: he gets it from the host', () => {
    const { b, ps, p } = going('fight')
    p.cut(6000)
    for (let i = 0; i < 90; i++) { for (const x of ps) if (x !== p) x.hands.send('note', 'x'.repeat(450)); b.time.run(60) }
    b.time.run(2500)
    expect(ps[0]!.heard.concat(ps[2]!.heard).some((m) => m.t === 'need')).toBe(true)
    ends(b, ps); expect(same(ps).size).toBe(1)
  })
  it('a second window takes the seat, and the first one goes', () => {
    const { b, p } = going('team'), again = b.join({ kind: 'team', facts: p.facts, p: p.p, met: 'link', room: p.code })
    b.time.run(500); expect(p.closed).toEqual([4001]); expect(again.seat).toBe(p.seat)
  })
  it('after 60 s the seat is free, and the code of an open room is worth nothing any more', () => {
    const b = createBench(), ps = [b.join({ kind: 'fight' }), b.join({ kind: 'fight' }), b.join({ kind: 'fight' })], p = ps[0]!
    plays(b, ps); p.cut(70_000); b.time.run(69_000)
    expect(ps[1]!.room!.people).toHaveLength(2)
    b.time.run(3000); expect(p.closed).toEqual([4006])
    const stranger = b.join({ kind: 'fight', room: p.code }); b.time.run(500); expect(stranger.closed).toEqual([4005])
  })
  it('friends who wait keep the seat for ten minutes', () => {
    const b = createBench(), ps = friends(b, 2)
    ps[1]!.cut(400_000); b.time.run(402_000); expect(ps[1]!.closed).toEqual([]); expect(ps[1]!.connected()).toBe(true)
    ps[1]!.cut(700_000); b.time.run(690_000); expect(ps[0]!.room!.people).toHaveLength(1)
  })
  it('a hidden window is away after 5 s, and its time counts as away', () => {
    const { b, ps, p } = going('fight')
    p.hide(true); b.time.run(4500); expect(stateOf(ps[0]!, p.seat)).toBe('playing'); b.time.run(1000); expect(stateOf(ps[0]!, p.seat)).toBe('away')
    b.time.run(14_500); p.hide(false); b.time.run(200); expect(stateOf(ps[0]!, p.seat)).toBe('playing')
    ends(b, ps); const row = b.receipt(p.asks[0]!.match).seats.find((s) => s.seat === p.seat)!
    expect(row.away).toBeGreaterThan(19_500); expect(row.away).toBeLessThan(20_500)
  })
  it('in a duel the one who stays has then won', () => {
    const { b, ps, p } = going('turns', { facts: factsOf('turns') })
    p.close(); b.time.run(55_000); expect(ps[0]!.overs).toEqual([]); b.time.run(8000); expect(ps[0]!.overs).toMatchObject([{ why: 'gone' }])
    const r = b.receipt(ps[0]!.asks[0]!.match); expect(r.seats.map((s) => s.out === null)).toEqual([true, false])
  })
})

describe('Rooms of friends and of strangers', () => {
  it('friends: nothing starts until somebody presses Start, and nothing goes on by itself', () => {
    const b = createBench(), ps = friends(b, 2); b.time.run(60_000); expect(phase(ps[0]!)).toBe('waiting')
    start(b, ps); ends(b, ps); b.time.run(60_000); expect(phase(ps[0]!)).toBe('result'); start(b, ps); expect(ps[0]!.match).toBe(2)
  })
  it('strangers: it starts with one person at once, and after 12 s the next match when two are there', () => {
    const b = createBench(), one = b.join(); b.time.run(2000); expect(phase(one)).toBe('match')
    const two = b.join(); b.time.run(2000); expect(two.code).toBe(one.code)
    ends(b, [one, two]); expect(one.room).toMatchObject({ phase: 'result' })
    b.time.run(12_500); expect(one.room).toMatchObject({ phase: 'countdown' }); expect(two.match).toBe(2)
  })
  it('one person is left after a match: nothing starts, until somebody comes', () => {
    const b = createBench(), one = b.join(); ends(b, [one]); b.time.run(60_000); expect(one.room).toMatchObject({ phase: 'waiting', left: null })
    const two = b.join(); b.time.run(3000); expect(two.code).toBe(one.code); expect(one.match).toBe(2)
  })
  it('one who does not get his game loaded holds up the others for 20 s, not longer', () => {
    const b = createBench(), ps = friends(b, 2), slow = b.join({ met: 'link', room: ps[0]!.code, loads: 60_000 })
    b.time.run(500); ps[0]!.say({ t: 'start' }); b.time.run(19_000); expect(phase(ps[0]!)).toBe('waiting'); expect(ps[0]!.room!.left).toBeGreaterThan(0)
    b.time.run(1500); expect(phase(ps[0]!)).toBe('countdown'); expect(ps[0]!.seats).not.toContain(slow.seat)
  })
  it('full, the code of an open room, and the code of another game', () => {
    const b = createBench(), ps = friends(b, 4, { kind: 'team' }), five = b.join({ kind: 'team', met: 'link', room: ps[0]!.code })
    b.time.run(500); expect(five.closed).toEqual([4004])
    const open = b.join(); b.time.run(500)
    const friend = b.join({ met: 'link', room: open.code }); b.time.run(500); expect(friend.closed).toEqual([4005])
    const other = b.join({ met: 'link', room: ps[0]!.code, of: 'another' }); b.time.run(500); expect(other.room!.people).toHaveLength(1)
  })
  it('an old link opens the room again under the same code', () => {
    const b = createBench(), p = b.join({ met: 'link', room: 'K7Q2M9XWTB' }); b.time.run(500); expect(p).toMatchObject({ code: 'K7Q2M9XWTB', open: false })
    p.close(); b.time.run(70_000); expect(b.lobby.size().rooms).toBe(0)
  })
  it('strangers fill one room, then the next one, and never a room of friends', () => {
    const b = createBench(); friends(b, 2, { kind: 'fight' })
    const ps = Array.from({ length: 10 }, () => { const p = b.join({ kind: 'fight' }); b.time.run(300); return p })
    b.time.run(1000); const rooms = byRoom(ps)
    expect([...rooms.values()].map((x) => x.length)).toEqual([8, 2])
  })
  it('one address has at most two seats in an open room', () => {
    const b = createBench(), ps = Array.from({ length: 5 }, () => { const p = b.join({ kind: 'fight', a: 'same' }); b.time.run(300); return p })
    b.time.run(1000); expect([...byRoom(ps).values()].map((x) => x.length)).toEqual([2, 2, 1])
  })
  it('friends change the way between two matches, and all load again', () => {
    const facts = { ...factsOf('team'), ways: [...factsOf('team').ways, ...factsOf('race').ways] }
    const b = createBench(), ps = friends(b, 2, { facts, kind: 'team' })
    ps[1]!.say({ t: 'way', way: 'versus' }); b.time.run(2000)
    expect(ps[0]!.room).toMatchObject({ way: 'versus', as: 'race', most: 8 }); expect(ps[0]!.load).toMatchObject({ way: 'versus', load: 2 })
    start(b, ps); ps[1]!.say({ t: 'way', way: 'team' }); b.time.run(500); expect(ps[0]!.room!.way).toBe('versus')
  })
})

describe('Cards', () => {
  it('each sees his own pile, and a card that is played is shown to all', () => {
    const b = createBench({ seed: 2 }), ps = friends(b, 2, { kind: 'turns' }); start(b, ps); b.time.run(600)
    const piles = ps.map((p) => p.heard.find((m) => m.t === 'dealt')!.piles!)
    expect(piles[0]![1]!.every((c) => c === null)).toBe(true); expect(piles[1]![0]!.every((c) => c === null)).toBe(true)
    expect(piles[0]![0]!.toSorted((x, y) => x! - y!)).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
    ends(b, ps)
    expect(ps[1]!.story.filter((e) => e.name === 'play' && e.from === 0).map((e) => readCard(e.card!))).toEqual(piles[0]![0]!.map((name, place) => ({ name, place })))
  })
  it('alone against the computer the host sees its pile too, because he thinks for it', () => {
    const b = createBench(), p = b.join({ kind: 'turns' }); ends(b, [p])
    expect(p.heard.find((m) => m.t === 'dealt')!.piles![1]!.every((c) => c !== null)).toBe(true); expect(p.overs).toMatchObject([{ why: 'host' }])
  })
  it('when they ask for different piles, nothing is dealt', () => {
    const quiet = () => ({ ...race()({ me: 0, seats: [], seed: 1, way: 'versus', as: 'race', most: 2, side: 1, bots: false, minutes: 0 }), think() {} })
    const b = createBench(), ps = friends(b, 2, { kind: 'turns', game: quiet }); start(b, ps)
    ps[0]!.say({ t: 'deal', piles: [[1, 2], [3, 4]] }); b.time.run(200); expect(ps[0]!.heard.some((m) => m.t === 'dealt')).toBe(false)
    ps[1]!.say({ t: 'deal', piles: [[1, 2], [3, 5]] }); b.time.run(200)
    for (const p of ps) expect(p.heard.at(-1)).toEqual({ t: 'dealt', piles: null })
  })
  it('nobody holds up a duel by not asking for cards, and nobody gets new ones by asking alone', () => {
    const quiet = () => ({ ...race()({ me: 0, seats: [], seed: 1, way: 'versus', as: 'race', most: 2, side: 1, bots: false, minutes: 0 }), think() {} })
    const b = createBench(), ps = friends(b, 2, { kind: 'turns', game: quiet }), dealt = (p: (typeof ps)[number]) => p.heard.filter((m) => m.t === 'dealt'); start(b, ps)
    ps[0]!.say({ t: 'deal', piles: [[1, 2], [3, 4]] }); b.time.run(TIMES.deal - 500); expect(dealt(ps[0]!)).toHaveLength(0)
    b.time.run(1500); expect(dealt(ps[0]!)).toHaveLength(1); expect(dealt(ps[1]!)[0]!.piles![0]).toEqual([null, null])
    ps[1]!.say({ t: 'deal', piles: [[1, 2], [3, 4]] }); b.time.run(TIMES.deal * 2); expect(dealt(ps[0]!)).toHaveLength(1)
  })
  it('the opening has what was asked for, also when the piles have hardly any of it', () => {
    const r = chance(3)
    for (let i = 0; i < 2000; i++) {
      const pile = Array.from({ length: 30 }, (_, k) => k), [p] = shuffled({ piles: [pile, pile], opening: { cards: 5, least: 2, of: [7, 8, 9] } }, r)
      expect(p!.toSorted((x, y) => x - y)).toEqual(pile); expect(p!.slice(0, 5).filter((c) => c >= 7 && c <= 9).length).toBeGreaterThanOrEqual(2)
    }
    expect(shuffled({ piles: [[1, 2], [3]], opening: { cards: 5, least: 3, of: [1] } }, r).map((p) => p.length)).toEqual([2, 1])
  })
  it('every order of a pile is as likely as the others', () => {
    const r = chance(11), n = new Map<string, number>()
    for (let i = 0; i < 6000; i++) { const k = shuffled({ piles: [[1, 2, 3], [1]] }, r)[0]!.join(''); n.set(k, (n.get(k) ?? 0) + 1) }
    expect(n.size).toBe(6); for (const c of n.values()) expect(Math.abs(c - 1000)).toBeLessThan(150)
  })
})

describe('Limits', () => {
  /** A room with pretend lines, for what a pretend player would never send. */
  function bare(n = 3) {
    const b = createBench(), facts = factsOf('fight'), log = Array.from({ length: n }, () => ({ texts: [] as FromProgram[], bin: [] as Uint8Array[], closed: null as number | null, behind: 0 }))
    const ticket = () => b.site.ticket(facts, { met: 'link' }), first = ticket()
    let now = 0, id = 0
    const room = createRoom({ code: 'K7Q2M9XWTB', met: 'link', first, now, random: chance(1), id: () => `match-${'x'.repeat(18)}${id++}` })
    log.forEach((l, i) => { room.enter(i ? ticket() : first, { text: (m) => l.texts.push(m), binary: (x) => l.bin.push(x), close: (c) => { l.closed = c }, behind: () => l.behind, ping: () => 20 }, now); room.text(i, { t: 'ready', load: 1 }, now) })
    const run = (ms: number, each = (_: number) => {}) => { for (const end = now + ms; now < end; now += 10) { each(now); if (now % 50 === 0) room.tick(now) } }
    room.text(0, { t: 'start' }, now); run(3100)
    return { room, log, run, up: (seat: number, m: Up) => room.binary(seat, writeUp(m), now), get now() { return now } }
  }
  const count = (l: { bin: Uint8Array[] }, k: string) => l.bin.flatMap((x) => readDown(x)!.items).filter((i) => i.k === k).length

  it('states above the rate are dropped, the newest one wins, and nobody is put out for it', () => {
    const t = bare(); let i = 0
    t.run(5000, () => { t.up(0, { k: 'state', body: body() }); t.up(1, { k: 'state', body: body(1024, i++ % 250) }) })
    expect(t.log[1]!.closed).toBeNull(); expect(count(t.log[0]!, 'state')).toBeLessThan((LIMITS.rate.person * 6) / 1024 + 1); expect(count(t.log[0]!, 'state')).toBeGreaterThan(50)
  })
  it('thousands of small events end the connection, and the others hear few of them', () => {
    const t = bare(); let sent = 0
    t.run(3000, () => { for (let i = 0; i < 20; i++) { t.up(1, event({ body: body(3) })); sent++ } })
    expect(sent).toBeGreaterThan(5000); expect(t.log[1]!.closed).toBe(4008); expect(count(t.log[0]!, 'event')).toBeLessThanOrEqual(330)
    expect(t.log[0]!.closed).toBeNull()
  })
  it('a connection that stood still for some seconds and then delivers everything is no flood', () => {
    const t = bare()
    for (let round = 0; round < 3; round++) { t.run(9000); for (let i = 0; i < 180; i++) { t.up(1, event({ body: body(24) })); t.up(1, { k: 'state', body: body(40) }) } }
    t.run(200); expect(t.log[1]!.closed).toBeNull(); expect(count(t.log[0]!, 'event')).toBe(540)
  })
  it('twenty events of the largest size a second are allowed, and all of them arrive', () => {
    const t = bare()
    t.run(10_000, (now) => { if (now % 50 === 0) t.up(1, event({ body: body(512) })) })
    t.run(100); expect(t.log[1]!.closed).toBeNull(); expect(count(t.log[0]!, 'event')).toBe(200)
  })
  it('whoever cannot take it all gets no states, then no connection', () => {
    const t = bare(); t.log[2]!.behind = LIMITS.behind.skip + 1
    t.run(1000, (now) => { t.up(1, { k: 'state', body: body(40) }); if (now % 200 === 0) t.up(1, event()) })
    expect(count(t.log[2]!, 'state')).toBe(0); expect(count(t.log[2]!, 'event')).toBe(5); expect(count(t.log[0]!, 'state')).toBeGreaterThan(10)
    t.log[2]!.behind = LIMITS.behind.close + 1; t.run(100, () => t.up(1, event())); expect(t.log[2]!.closed).toBe(4009); expect(t.log[0]!.closed).toBeNull()
  })
  it('the state of the room goes out at most five times a second, and the last one always', () => {
    const t = bare(); let i = 0
    t.run(2000, () => t.up(0, { k: 'keep', era: 1, body: body(10, i++ % 250) })); t.run(500)
    expect(count(t.log[1]!, 'keep')).toBeLessThanOrEqual(11); expect(count(t.log[1]!, 'keep')).toBeGreaterThan(8)
    const seen = t.log[1]!.bin.flatMap((x) => readDown(x)!.items).filter((x) => x.k === 'keep'); expect(seen.at(-1)!.body[0]).toBe((i - 1) % 250)
  })
  it('broken messages end only the connection they came from', () => {
    const r = chance(5)
    for (let round = 0; round < 60; round++) {
      const t = bare()
      for (let i = 0; i < 100 && t.log[1]!.closed === null; i++) { const b = Uint8Array.from({ length: Math.floor(r() * 60) }, () => Math.floor(r() * 256)); b[0] = Math.floor(r() * 6); t.room.binary(1, b, t.now) }
      t.run(200); expect([0, 2].map((i) => t.log[i]!.closed)).toEqual([null, null]); expect(t.log[1]!.closed).not.toBeNull()
      for (const x of t.log[0]!.bin) expect(readDown(x)).not.toBeNull()
    }
  })
  it('a packet never is larger than one frame', () => {
    const t = bare()
    for (let i = 0; i < 40; i++) for (const s of [0, 1, 2]) t.up(s, event({ body: body(s ? 512 : 2048), era: 0 }))
    t.run(100); expect(t.log[1]!.bin.length).toBeGreaterThan(1); for (const x of t.log[1]!.bin) expect(x.length).toBeLessThanOrEqual(LIMITS.frame)
    expect(count(t.log[1]!, 'event')).toBe(120)
  })
  it('text messages without end close the connection too', () => {
    const t = bare(); for (let i = 0; i < 200; i++) t.room.text(1, { t: 'score', score: i }, t.now); expect(t.log[1]!.closed).toBe(4008)
  })
})

describe('What the site hears', () => {
  it('countdown, match, over: who begins stands from the start, and the receipt only at the end', () => {
    const b = createBench({ wire: { ping: 10 } }), ps = friends(b, 2, { kind: 'race' })
    ps[0]!.say({ t: 'start' }); b.time.run(200)
    const id = ps[0]!.asks[0]!.match, before = b.ask(id)!
    expect(before).toMatchObject({ phase: 'countdown', met: 'link', way: 'versus', as: 'race', version: 1, receipt: null }); expect(before.runs).toHaveLength(2); expect(before.ms).toBeGreaterThan(2700)
    b.time.run(4000); expect(b.ask(id)).toMatchObject({ phase: 'match', runs: before.runs })
    ends(b, ps); const after = b.ask(id)!; expect(after.phase).toBe('over'); expect(after.receipt!.seats.map((s) => s.run)).toEqual(before.runs); expect(after.ms).toBeGreaterThan(3000)
    b.sleep(TIMES.receipt - 60_000); expect(b.ask(id)).not.toBeNull(); b.sleep(120_000); expect(b.ask(id)).toBeNull()
    expect(b.ask('never-was-there-at-all')).toBeNull()
  })
  it('somebody who does not say his result holds up nobody for longer than 3 s, and keeps the points he said before', () => {
    const b = createBench({ wire: { ping: 10 } }), ps = friends(b, 3, { kind: 'fight', facts: factsOf('fight', { minutes: 1 }) }); start(b, ps); b.time.run(20_000)
    const p = ps.find((x) => x.seat === 2)!, said = p.game!.score(); p.say({ t: 'score', score: said }); b.time.run(100); p.say = () => {}; p.cut(1e9)
    expect(b.time.until(() => ps[0]!.overs.length > 0, 200_000)).toBe(true); b.time.run(1000)
    const id = ps[0]!.asks[0]!.match; b.time.run(2500); const row = b.receipt(id).seats[2]!
    // Gone for less than a minute is not left for good, but he was away.
    expect(row).toMatchObject({ score: said, says: null, out: null }); expect(row.away).toBeGreaterThan(38_000)
  })
  it('whoever leaves is in it with the time he left, and his seat can be there twice', () => {
    const b = createBench({ wire: { ping: 10 } }), ps = friends(b, 4, { kind: 'team', game: team(8) }); start(b, ps); b.time.run(3000)
    ps.sort((x, y) => x.seat - y.seat); ps[3]!.leave(); b.time.run(200); const p = b.join({ kind: 'team', game: team(8), met: 'link', room: ps[0]!.code }); b.time.run(1500); expect(p.seat).toBe(3)
    ends(b, [...ps.slice(0, 3), p]); const r = b.receipt(ps[0]!.asks[0]!.match)
    expect(r.seats.map((s) => s.seat)).toEqual([0, 1, 2, 3, 3]); expect(r.seats[3]!.out).toBeLessThan(r.seats[4]!.in); expect(r.seats[4]!.out).toBeNull()
  })
  it('a countdown everybody leaves is over at once and has begun for nobody', () => {
    const b = createBench({ wire: { ping: 10 } }), ps = friends(b, 2); ps[0]!.say({ t: 'start' }); b.time.run(500); for (const p of ps) p.leave()
    b.time.run(500); expect(b.ask(ps[0]!.asks[0]!.match)).toMatchObject({ phase: 'over', receipt: { why: 'gone', length: 1 } })
  })
})
