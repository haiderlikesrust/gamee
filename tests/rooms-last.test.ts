import { describe, expect, it } from 'vitest'
import { createBench, factsOf, type Bench, type JoinOptions } from '../rooms/kit/bench'
import { last } from '../rooms/kit/games'
import { chance } from '../rooms/kit/time'
import { DOUBT, lastLength, lastOf, TIMES, type Receipt } from '../src/lib/rooms'

// Last one standing, in the real program. Point 3 of the tests in docs/MULTIPLAYER.md. Nobody is hit by accident here:
// the pretend game does not aim, so everybody falls when the test says so, or in the ring at the end.

type P = ReturnType<Bench['join']>
const calm = last({ aims: false })
/** Friends in a "last" that has begun. ps[i] sits in seat i. */
function begun(n: number, o: JoinOptions & { minutes?: number; side?: number; wires?: number[] } = {}, seed = 7) {
  const b = createBench({ seed, wire: { ping: 40 } }), facts = factsOf('last', { minutes: o.minutes ?? 0, side: o.side ?? 1 })
  const ps: P[] = []
  for (let i = 0; i < n; i++) {
    ps.push(b.join({ kind: 'last', facts, met: 'link', room: ps[0]?.code ?? null, game: calm, ...o, ...(o.wires ? { wire: { ping: o.wires[i]!, jitter: 0 } } : {}) }))
    b.time.until(() => ps[i]!.room?.people.find((x) => x.seat === i)?.state === 'here', 5000)
  }
  ps[0]!.say({ t: 'start' })
  b.time.until(() => ps.every((p) => p.room?.phase === 'match'), 10_000)
  return { b, ps, id: ps[0]!.asks[0]!.match }
}
const fall = (p: P) => { p.hands.send('fell'); p.hands.done() }
const over = (b: Bench, ps: P[]) => { expect(b.time.until(() => ps.some((p) => p.overs.length > 0), 400_000)).toBe(true); b.time.run(3500) }
/** The places the site gives, from the receipt alone. */
const places = (r: Receipt) => lastOf(r.seats.map((s) => ({ side: s.side, out: s.done ?? s.out }))).places

describe('Strangers who come while it runs', () => {
  const comes = (b: Bench) => { const p = b.join({ kind: 'last', facts: factsOf('last', { minutes: 0, side: 1 }), game: calm }); b.time.run(700); return p }
  const phase = (p: P) => p.room?.phase
  for (const when of ['countdown', 'match'] as const) it(`the third of three does not wait alone: he comes in the ${when}, watches, and is in the next one`, () => {
    const b = createBench({ seed: 3, wire: { ping: 40 } }), two = [comes(b), comes(b)]
    expect(b.time.until(() => two.every((p) => phase(p) === when), 10_000)).toBe(true)
    const third = comes(b)
    expect(third.code).toBe(two[0]!.code); expect(third.room!.people.find((x) => x.seat === third.seat)!.state).toMatch(/watching|loading/)
    b.time.until(() => phase(two[0]!) === 'match', 10_000); b.time.run(10_000); expect(third.room!.people.find((x) => x.seat === third.seat)!.state).toBe('watching')
    const id = two[0]!.asks[0]!.match; fall(two[1]!); over(b, two)
    // For that match he does not exist: no seat in the receipt, so no place, and nobody has beaten him.
    expect(b.receipt(id).seats).toHaveLength(2)
    expect(b.time.until(() => phase(third) === 'match', 30_000)).toBe(true)
    expect(two[0]!.match).toBe(2); expect(third.seats).toContain(third.seat)
  })
  it('a room that starts soon comes first, and nobody watches where all places are taken', () => {
    const b = createBench({ seed: 4, wire: { ping: 40 } }), eight = Array.from({ length: 8 }, () => comes(b))
    b.time.until(() => eight.every((p) => phase(p) === 'match'), 30_000)
    const nine = comes(b), ten = comes(b); expect(nine.code).not.toBe(eight[0]!.code); expect(ten.code).toBe(nine.code)
  })
})

describe('Last one standing', () => {
  it('ends by itself one second after the last but one is out, and nobody has to say who has won', () => {
    const { b, ps, id } = begun(4)
    b.time.run(10_000); fall(ps[2]!); b.time.run(3000); fall(ps[0]!); b.time.run(5000); fall(ps[3]!)
    b.time.run(900); expect(ps[1]!.overs).toEqual([]); b.time.run(300); expect(ps[1]!.overs).toMatchObject([{ why: 'last' }])
    b.time.run(3500); const r = b.receipt(id)
    expect(places(r)).toEqual([3, 1, 4, 2]); expect(r.seats.map((s) => s.done === null)).toEqual([false, true, false, false])
  })
  it('two who fall together share the first place, also with very different connections', () => {
    const { b, ps, id } = begun(3, { wires: [20, 300, 50] })
    b.time.run(10_000); fall(ps[2]!); b.time.run(4000); fall(ps[0]!); fall(ps[1]!); over(b, ps)
    const r = b.receipt(id); expect(r.why).toBe('last'); expect(places(r)).toEqual([1, 1, 3])
    expect(Math.abs(r.seats[0]!.done! - r.seats[1]!.done!)).toBeLessThan(200)
  })
  it('the last one falls within the second after the other: they share it. Later it is his', () => {
    for (const [wait, want] of [[700, [1, 1]], [1300, [2, 1]]] as const) {
      const { b, ps, id } = begun(2); b.time.run(5000); fall(ps[0]!); b.time.run(wait); fall(ps[1]!); over(b, ps); expect(places(b.receipt(id))).toEqual(want)
    }
  })
  it('both connections gone: it ends, both were out from that moment, and they share', () => {
    const { b, ps, id } = begun(2); b.time.run(20_000)
    for (const p of ps) p.cut(1e9)
    b.time.run(30_000); const r = b.receipt(id)
    expect(r.why).toBe('last'); expect(places(r)).toEqual([1, 1]); for (const s of r.seats) { expect(s.done).toBeGreaterThan(19_500); expect(s.done).toBeLessThan(20_500) }
  })
  it('one connection gone: 10 s to come back, else he was out from the moment it broke', () => {
    const back = begun(2); back.b.time.run(5000); back.ps[1]!.cut(8000); back.b.time.run(9000); expect(back.ps[0]!.overs).toEqual([]); expect(back.ps[1]!.connected()).toBe(true)
    fall(back.ps[0]!); over(back.b, back.ps); expect(places(back.b.receipt(back.id))).toEqual([2, 1])
    const gone = begun(2); gone.b.time.run(5000); gone.ps[1]!.cut(16_000); over(gone.b, gone.ps)
    const r = gone.b.receipt(gone.id); expect(places(r)).toEqual([1, 2]); expect(r.seats[1]!.done).toBeLessThan(6000)
  })
  it('cut again and again in the right second: all breaks count together', () => {
    const { b, ps, id } = begun(2); let cuts = 0
    for (; cuts < 20 && !ps[0]!.overs.length; cuts++) { ps[1]!.cut(3000); b.time.run(8000) }
    b.time.run(3500); expect(cuts).toBe(4); const r = b.receipt(id); expect(places(r)).toEqual([1, 2]); expect(r.seats[1]!.done).toBeGreaterThan(23_000)
  })
  it('a browser that says nothing and then comes back over a new connection has saved no time', () => {
    const { b, ps, id } = begun(2); b.time.run(3000)
    for (let i = 0; i < 3; i++) { ps[1]!.freeze(); b.time.run(4500); ps[1]!.freeze(false); ps[1]!.cut(0); b.time.run(500) }
    b.time.run(5000); expect(places(b.receipt(id))).toEqual([1, 2])
  })
  it('loading the page again does not heal anybody: he is out', () => {
    const { b, ps, id } = begun(3); b.time.run(5000); ps[1]!.reload(); b.time.run(3000); fall(ps[2]!); over(b, ps)
    const r = b.receipt(id); expect(places(r)).toEqual([1, 3, 2]); expect(r.seats[1]!.done).toBeLessThan(6000)
  })
  it('leaving is being beaten', () => {
    const { b, ps, id } = begun(3); b.time.run(5000); ps[0]!.leave(); b.time.run(3000); ps[1]!.leave(); over(b, [ps[2]!])
    const r = b.receipt(id); expect(places(r)).toEqual([3, 2, 1]); expect(r.seats[0]).toMatchObject({ done: r.seats[0]!.out }); expect(r.why).toBe('last')
  })
  it('a hidden window is no lost connection: he stands there, and only after a minute his seat is free', () => {
    const { b, ps, id } = begun(2); b.time.run(5000); ps[1]!.hide(true); b.time.run(50_000); expect(ps[0]!.overs).toEqual([])
    ps[1]!.hide(false); b.time.run(1000); ps[1]!.hide(true); b.time.run(62_000); expect(ps[0]!.overs).toMatchObject([{ why: 'last' }])
    b.time.run(3500); expect(places(b.receipt(id))).toEqual([1, 2]); expect(b.receipt(id).seats[1]!.away).toBeGreaterThan(49_000)
  })
  it('the host leaves in the middle: it goes on, and he is out', () => {
    const { b, ps, id } = begun(4, { game: last() }); b.time.run(2000); const host = ps.find((p) => p.host())!, rest = ps.filter((p) => p !== host)
    host.leave(); over(b, rest); const r = b.receipt(id); expect(r.why).toBe('last'); expect(places(r)[host.seat]).toBe(4)
    expect(new Set(rest.map((p) => p.overs[0]!.digest)).size).toBe(1)
  })
  it('a host who lies ends nothing, beats nobody and is not out for others', () => {
    const { b, ps, id } = begun(3); b.time.run(3000); const host = ps.find((p) => p.host())!, other = ps.find((p) => p !== host)!, { era } = host.room!
    for (let i = 0; i < 5; i++) host.say({ t: 'over', era })
    host.hands.send('fell', null, { as: other.seat }); b.time.run(2000)
    for (const p of ps) { expect(p.overs).toEqual([]); expect(p.story.some((e) => e.name === 'fell')).toBe(false) }
    expect(b.ask(id)!.phase).toBe('match')
    // All three say it. Still only the program counts who stands.
    for (const p of ps) p.say({ t: 'over', era }); b.time.run(2000); expect(host.overs).toEqual([])
  })
  it('a browser that never says "I am out": the ring ends it in time, and the screens of the others doubt him', () => {
    const b = createBench({ seed: 3 }), facts = factsOf('last', { minutes: 1 }), ps: P[] = []
    for (let i = 0; i < 5; i++) { ps.push(b.join({ kind: 'last', facts, met: 'link', room: ps[0]?.code ?? null, game: last({ liar: i === 2, aims: i !== 2 }) })); b.time.run(2000) }
    ps[0]!.say({ t: 'start' }); over(b, ps)
    const r = b.receipt(ps[0]!.asks[0]!.match), liar = ps[2]!.seat, doubts = r.seats.filter((s) => s.seat !== liar && s.says![liar] === 0)
    // He is the last one, so the program has to say that he stands. The site hears that the others do not believe it.
    expect(places(r)[liar]).toBe(1); expect(doubts.length).toBeGreaterThanOrEqual(DOUBT.others)
    for (const s of r.seats) for (const p of ps) if (p.seat !== liar) expect(s.says![p.seat]).toBe(1)
  })
  it('nobody ever falls: it is over 30 s after its length, and all who stand share it', () => {
    for (const minutes of [0, 1]) {
      const { b, ps, id } = begun(2, { minutes, game: last({ liar: true, aims: false }) }); over(b, ps); const r = b.receipt(id)
      expect(r.why).toBe('time'); expect(r.length).toBe(lastLength(minutes) + TIMES.lastEnd); expect(places(r)).toEqual([1, 1])
    }
  })
  it('sides: the last side that is left wins, all of it', () => {
    const { b, ps, id } = begun(4, { side: 2 }); expect(ps[0]!.seats).toEqual([0, 1, 2, 3]); b.time.run(3000)
    fall(ps[0]!); b.time.run(2000); fall(ps[2]!); b.time.run(2000); expect(ps[0]!.overs).toEqual([]); fall(ps[3]!); over(b, ps)
    const r = b.receipt(id); expect(r.seats.map((s) => s.side)).toEqual([0, 0, 1, 1]); expect(places(r)).toEqual([1, 1, 2, 2])
  })
  it('one person alone does not start, and neither does one side', () => {
    const b = createBench(), one = b.join({ kind: 'last' }); b.time.run(60_000); expect(one.room).toMatchObject({ phase: 'waiting', left: null })
    b.join({ kind: 'last' }); b.time.run(8000); expect(one.room!.phase).toBe('match')
    const sides = factsOf('last', { side: 2 }), two = [0, 1].map(() => b.join({ kind: 'last', facts: sides, of: 'sides' })); b.time.run(60_000); expect(two[0]!.room!.phase).toBe('waiting')
  })
  it('who is out can leave at once and has lost nothing: his result stays in the receipt', () => {
    const { b, ps, id } = begun(3); b.time.run(5000); ps[1]!.say({ t: 'score', score: 77 }); fall(ps[1]!); b.time.run(200); ps[1]!.leave(); b.time.run(4000); fall(ps[0]!); over(b, [ps[2]!])
    expect(b.receipt(id).seats[1]).toMatchObject({ score: 77 }); expect(places(b.receipt(id))).toEqual([2, 3, 1])
  })
  it('whoever is beaten hits nobody any more, but as the host he still speaks for the computers', () => {
    const { b, ps } = begun(3); b.time.run(3000); const host = ps.find((p) => p.host())!, other = ps.find((p) => p !== host)!
    fall(host); b.time.run(1500); host.hands.send('hit', { to: other.seat, by: 99 }); host.hands.send('computer', 1, { as: 7 }); b.time.run(300)
    expect(host.host()).toBe(true); expect(other.story.map((e) => e.name)).toEqual(['fell', 'computer'])
  })
  it('"done" counts once, and nobody comes back into the match', () => {
    const { b, ps, id } = begun(3); b.time.run(5000); fall(ps[1]!); b.time.run(3000); ps[1]!.hands.done(); ps[1]!.cut(100); b.time.run(3000); fall(ps[0]!); over(b, ps)
    expect(b.receipt(id).seats[1]!.done).toBeLessThan(5500)
  })
  it('many matches with real hits and bad connections: the program and the screens count the same', () => {
    const r = chance(99)
    for (let seed = 1; seed <= 40; seed++) {
      const n = 2 + Math.floor(r() * 7), { b, ps, id } = begun(n, { game: last({ deadly: 30 }), wires: Array.from({ length: n }, () => [50, 150, 300][Math.floor(r() * 3)]!), minutes: 1 }, seed)
      over(b, ps); const got = b.receipt(id), order = (JSON.parse(ps[0]!.overs[0]!.digest!) as [number, number][]).map(([seat]) => seat)
      expect(new Set(ps.map((p) => p.overs[0]!.digest)).size).toBe(1); expect(got.length).toBeLessThanOrEqual(90_000)
      // The order in which the screens saw them fall is the order in which the program put them out.
      expect(got.seats.filter((s) => s.done !== null).toSorted((x, y) => x.done! - y.done! || order.indexOf(x.seat) - order.indexOf(y.seat)).map((s) => s.seat)).toEqual(order)
      expect(places(got).filter((p) => p === 1).length).toBeGreaterThan(0)
    }
  })
})
