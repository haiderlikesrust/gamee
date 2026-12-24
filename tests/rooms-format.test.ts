import { describe, expect, it } from 'vitest'
import { createBench, formatFacts, type Bench, type JoinOptions } from '../rooms/kit/bench'
import type { MakeGame } from '../rooms/kit/games'
import { KNOWN, nextFormat, placeSides, roundsOver, roundWinner, settle, type KnownId, type MatchDraft, type MatchFormat } from '../src/lib/match'
import { TIMES, type Receipt } from '../src/lib/rooms'

// Formats in the real program: sides, friends, computers, rounds and wishes. The pretend game does nothing by itself, so
// everybody falls when the test says so.

type P = ReturnType<Bench['join']>
const calm: MakeGame = (s) => ({ on() {}, think() {}, state: () => new Uint8Array(28), seen() {}, score: () => 0, places: () => Array.from({ length: 24 }, (_, i) => (s.seats.includes(i) ? 1 : 0)), digest: () => '' })
const make = (id: string, known: KnownId | null, d: MatchDraft = {}): MatchFormat => settle({ ...(known ? KNOWN[known] : {}), ...d, id, name: id }).format
const DUO = make('duo', null, { sides: { as: 'equal', of: 2, count: 2 }, goal: { is: 'last' }, rounds: { of: 5, win: 'best', swap: false }, fill: 4, time: { minutes: 1, up: 'best' } })
const SQUADS = make('squads', 'squads', { fill: 12 }), SOLO = make('solo', 'solo'), GIANT = make('giant', 'juggernaut', { people: { least: 2, most: 8 }, fill: 6 })
const TDM = make('tdm', 'team-deathmatch', { sides: { as: 'equal', of: 4, count: 2 }, fill: 8 })

function strangers(b: Bench, formats: MatchFormat[], n: number, o: JoinOptions = {}) {
  return Array.from({ length: n }, () => { const p = b.join({ facts: formatFacts(formats), game: calm, ...o }); b.time.run(200); return p })
}
/** Friends in a room of their own who have pressed Start. */
function friends(b: Bench, formats: MatchFormat[], n: number, o: JoinOptions = {}) {
  const ps: P[] = []
  for (let i = 0; i < n; i++) { ps.push(b.join({ facts: formatFacts(formats), game: calm, met: 'link', room: ps[0]?.code ?? null, ...o })); b.time.until(() => ps[i]!.room?.people.some((x) => x.seat === ps[i]!.seat && x.state === 'here') ?? false, 5000) }
  return ps
}
const runs = (b: Bench, ps: P[], ms = 30_000) => expect(b.time.until(() => ps.every((p) => p.room?.phase === 'match'), ms)).toBe(true)
const fall = (p: P) => { p.hands.send('fell'); p.hands.done() }
const sideOf = (p: P) => p.more!.sides![p.seats.indexOf(p.seat)]!
/** The side of each place and whether it has won, from the receipt alone. */
const judged = (r: Receipt) => {
  const f = r.format!, rows = (outs: (number | null)[]) => r.seats.map((s, i) => ({ side: s.side, out: outs[i]!, left: s.out !== null, says: null, from: null }))
  if (!r.rounds) return placeSides(rows(r.seats.map((s) => s.done ?? s.out)), { by: 'fallen', timeUp: r.why === 'time', up: f.time.up })
  return roundsOver(f.rounds, r.rounds.map((x) => roundWinner(rows(x.outs), { by: 'fallen', timeUp: x.time, up: f.time.up })))
}

describe('sides', () => {
  it('duo against duo: two on each side, the same on every screen, and best of five ends at three', () => {
    const b = createBench({ seed: 5 }), ps = friends(b, [DUO], 4); ps[0]!.say({ t: 'start' }); runs(b, ps)
    const { more } = ps[0]!; for (const p of ps) { expect(p.more).toEqual(more); expect(p.room).toMatchObject({ format: 'duo', most: 4, as: 'last' }) }
    expect(more!.sides!.toSorted()).toEqual([0, 0, 1, 1]); expect(more!.bots).toEqual([]); expect(more!.round).toBe(0)
    // Who is on a side has its colour, and nobody has the name of somebody else.
    const { people } = ps[0]!.room!; expect(new Set(people.map((x) => x.name.split(' ')[0])).size).toBe(2); expect(new Set(people.map((x) => x.name)).size).toBe(4)
    const id = ps[0]!.asks[0]!.match, red = ps.filter((p) => sideOf(p) === 0), blue = ps.filter((p) => sideOf(p) === 1), seeds = new Set([ps[0]!.seed])
    const round = (losers: P[], n: number) => {
      const now = ps[0]!.more!.round!
      b.time.run(5000); fall(losers[0]!); b.time.run(2000); expect(ps[0]!.more!.round).toBe(now); fall(losers[1]!)
      if (n) { expect(b.time.until(() => ps.every((p) => p.more!.round === now + 1), 5000)).toBe(true); expect(ps[0]!.room!.phase).toBe('countdown'); seeds.add(ps[0]!.seed); expect(ps.every((p) => p.seed === ps[0]!.seed)).toBe(true); runs(b, ps); expect(Math.abs(ps[0]!.clock())).toBeLessThan(400) }
    }
    round(red, 1); expect(ps[0]!.more!.won).toEqual([1]); round(blue, 1); round(red, 1); expect(ps[0]!.more!.won).toEqual([1, 0, 1]); round(red, 0)
    b.time.run(9000); expect(ps[0]!.overs).toHaveLength(1); expect(seeds.size).toBe(4)
    const r = b.receipt(id); expect(r).toMatchObject({ why: 'last', format: { id: 'duo' } }); expect(r.rounds).toHaveLength(4); expect(judged(r)).toEqual({ over: true, first: 1 })
    expect(r.seats.map((s) => s.side)).toEqual(more!.sides); expect(b.ask(id)!.sides).toEqual(more!.sides); expect(r.rounds!.every((x, i) => i === 0 || x.from > r.rounds![i - 1]!.to)).toBe(true)
  })
  it('one against all: one person on the small side, somebody else the next time, and the role on every screen', () => {
    const b = createBench({ seed: 6 }), ps = friends(b, [GIANT], 4), small: number[] = []
    for (let i = 0; i < 4; i++) {
      ps[0]!.say({ t: 'start' }); runs(b, ps); const { sides, roles } = ps[0]!.more!
      expect(sides!.filter((s) => s === 0)).toHaveLength(1); expect(roles!.map((r, k) => (sides![k] === 0 ? r : null))).toEqual(roles); expect(roles!.filter((r) => r === 0)).toHaveLength(1)
      const giant = ps[0]!.seats[sides!.indexOf(0)]!; small.push(giant); b.time.run(4000); fall(ps.find((p) => p.seat === giant)!); expect(b.time.until(() => ps.every((p) => p.overs.length === i + 1), 5000)).toBe(true); b.time.run(9000)
    }
    expect(new Set(small).size).toBe(4)
  })
  it('three sides and more: the last side wins, also when only one of it is left', () => {
    const b = createBench({ seed: 8 }), ps = friends(b, [make('trio', null, { sides: { as: 'equal', of: 2, count: 3 }, goal: { is: 'last' }, fill: 0 })], 6); ps[0]!.say({ t: 'start' }); runs(b, ps)
    const id = ps[0]!.asks[0]!.match, of = (s: number) => ps.filter((p) => sideOf(p) === s)
    b.time.run(3000); fall(of(0)[0]!); b.time.run(2000); for (const p of of(1)) { fall(p); b.time.run(1500) }
    expect(ps[0]!.overs).toEqual([]); fall(of(2)[0]!); b.time.run(2000); expect(ps[0]!.overs).toEqual([]); fall(of(0)[1]!); b.time.run(9000)
    expect([...judged(b.receipt(id)) as Map<number, number>].toSorted()).toEqual([[0, 2], [1, 3], [2, 1]])
  })
})

describe('friends who go to strangers together', () => {
  it('they press one button in their room, land in one room with the others and always on one side', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const b = createBench({ seed }), others = strangers(b, [SQUADS], 3), own = friends(b, [SQUADS], 3), { code } = own[0]!
      runs(b, others); own[1]!.say({ t: 'seek' }); b.time.run(100)
      const said = own.map((p) => p.heard.find((m) => m.t === 'seek')); expect(said).toEqual(own.map(() => ({ t: 'seek', format: 'squads' })))
      // Every page fetches a new ticket from our site, one a little slower than the other.
      const now = own.map((p, i) => { p.leave(); b.time.run(400 * i + 300); return b.join({ facts: p.facts, p: p.p, game: calm, party: code, wants: 'squads' }) })
      b.time.run(2000); expect(new Set([...now, ...others].map((p) => p.code)).size).toBe(1); expect(now[0]!.code).not.toBe(code)
      // The match that runs goes on without them. They are in the next one.
      expect(now[0]!.room!.people.find((x) => x.seat === now[0]!.seat)!.state).toBe('watching'); const id = others[0]!.asks[0]!.match
      for (const p of others.filter((p) => sideOf(p) !== sideOf(others[0]!))) fall(p)
      b.time.run(TIMES.result + 25_000); runs(b, [...now, ...others])
      expect(new Set(now.map(sideOf)).size, `${seed}`).toBe(1); expect(b.receipt(id).seats.every((s) => s.party === null)).toBe(true)
      const next = b.ask(now[0]!.asks.find((a) => a.what === 'start')!.match)!; expect(next.parties!.filter((x) => x === 0)).toHaveLength(3); expect(next.parties!.filter((x) => x === null)).toHaveLength(3)
    }
  })
  it('a room waits a moment for the rest of them, and not longer', () => {
    const b = createBench({ seed: 9 }), own = friends(b, [DUO], 2), { code } = own[0]!; own[0]!.say({ t: 'seek' }); b.time.run(100)
    const first = b.join({ facts: own[0]!.facts, game: calm, party: code }); b.time.run(6000); expect(first.room!.phase).toBe('waiting'); const [one] = strangers(b, [DUO], 1)
    b.time.run(1000); expect(one!.code).toBe(first.code); expect(one!.room!.phase).toBe('waiting')
    runs(b, [first, one!], 20_000); expect(first.more!.sides).toHaveLength(2); expect(sideOf(first)).not.toBe(sideOf(one!))
  })
  it('three who come together never get into duos, and two windows of one house are no stranger to each other only as a party', () => {
    const b = createBench({ seed: 10 }), pair = strangers(b, [DUO, SQUADS], 1, { wants: 'duo' }); void pair
    const own = friends(b, [DUO, SQUADS], 3), { code } = own[0]!; own[0]!.say({ t: 'way', way: 'versus', format: 'squads' }); b.time.run(3000); expect(own[2]!.load!.format).toBe('squads'); own[0]!.say({ t: 'seek' }); b.time.run(100)
    const now = own.map((p) => b.join({ facts: p.facts, game: calm, party: code, wants: 'squads', a: 'one house' })); b.time.run(3000); expect(new Set(now.map((p) => p.code)).size).toBe(1); runs(b, now); expect(now[0]!.room!.format).toBe('squads'); expect(new Set(now.map(sideOf)).size).toBe(1)
    const alone = strangers(b, [DUO, SQUADS], 1, { a: 'one house', wants: 'squads' }); expect(alone[0]!.code).not.toBe(now[0]!.code)
  })
})

describe('computers', () => {
  it('they stand in empty places with a seat and a side that every screen hears, and one person begins at once', () => {
    const b = createBench({ seed: 11 }), [one] = strangers(b, [SQUADS], 1); runs(b, [one!], 6000)
    const { sides, bots } = one!.more!; expect(sides).toEqual([expect.any(Number)]); expect(bots).toHaveLength(11); expect(new Set([one!.seat, ...bots!.map((x) => x.seat)]).size).toBe(12)
    const all = [...sides!, ...bots!.map((x) => x.side)], on = [...new Set(all)].map((s) => all.filter((x) => x === s).length); expect(on).toEqual([4, 4, 4])
  })
  it('a person who comes ends a match against computers only, and both are in the next one', () => {
    const b = createBench({ seed: 12 }), [one] = strangers(b, [SQUADS], 1); runs(b, [one!], 6000); b.time.run(20_000)
    const [two] = strangers(b, [SQUADS], 1); expect(b.time.until(() => one!.overs.length === 1, 5000)).toBe(true); expect(one!.overs[0]!.why).toBe('joined'); b.time.run(500); runs(b, [one!, two!]); expect(sideOf(one!)).not.toBe(sideOf(two!))
  })
  it('all of them beaten: his screen says it is over. He is beaten: it is over too', () => {
    const b = createBench({ seed: 13 }), [one] = strangers(b, [SOLO], 1); runs(b, [one!], 6000); b.time.run(5000); one!.hands.over(); b.time.run(300); expect(one!.overs).toMatchObject([{ why: 'host' }])
    const [two] = strangers(createBench({ seed: 14 }), [SOLO], 1); expect(two).toBeDefined()
    const c = createBench({ seed: 14 }), [three] = strangers(c, [SOLO], 1); runs(c, [three!], 6000); fall(three!); c.time.run(300); expect(three!.overs).toMatchObject([{ why: 'last' }])
  })
  it('without computers a match waits for as many people as it needs', () => {
    const b = createBench({ seed: 15 }), f = make('four', null, { sides: { as: 'equal', of: 2, count: 2 }, goal: { is: 'last' }, fill: 0, people: { least: 4, most: 4 } }), ps = strangers(b, [f], 3); b.time.run(30_000); expect(ps[0]!.room!.phase).toBe('waiting'); ps.push(...strangers(b, [f], 1)); runs(b, ps)
  })
})

describe('coming and going', () => {
  it('whoever comes into a team deathmatch takes the place of a computer on the side with fewer people', () => {
    const b = createBench({ seed: 16 }), two = strangers(b, [TDM], 2); runs(b, two); b.time.run(5000)
    const before = two[0]!.more!, more = strangers(b, [TDM], 4); b.time.run(3000); const { people } = two[0]!.room!
    for (const p of more) { expect(p.code).toBe(two[0]!.code); expect(before.bots!.find((x) => x.seat === p.seat)!.side).toBe(people.find((x) => x.seat === p.seat)!.side); expect(people.find((x) => x.seat === p.seat)!.state).toBe('playing') }
    expect([0, 1].map((s) => people.filter((x) => x.side === s).length)).toEqual([3, 3])
  })
  it('a duel of rounds in which one leaves is over, and the one who stays has it', () => {
    const b = createBench({ seed: 17 }), ps = friends(b, [make('duel', 'duel')], 2); ps[0]!.say({ t: 'start' }); runs(b, ps); const id = ps[0]!.asks[0]!.match
    b.time.run(3000); fall(ps[0]!); expect(b.time.until(() => ps[1]!.more!.round === 1, 5000)).toBe(true); b.time.run(1000); ps[1]!.leave(); b.time.run(9000)
    expect(ps[0]!.overs).toMatchObject([{ why: 'last' }]); const r = b.receipt(id); expect(r.rounds).toHaveLength(1); expect(r.seats.map((s) => s.out === null)).toEqual([true, false])
  })
  it('a break in the pause between two rounds costs nothing, and one in a round only this round', () => {
    const b = createBench({ seed: 18, wire: { ping: 40, loss: 0.01 } }), ps = friends(b, [DUO], 4); ps[0]!.say({ t: 'start' }); runs(b, ps); const red = ps.filter((p) => sideOf(p) === 0), blue = ps.filter((p) => sideOf(p) === 1)
    b.time.run(4000); for (const p of red) fall(p); b.time.until(() => ps[0]!.more!.round === 1, 5000); blue[0]!.cut(3000); red[0]!.reload(); b.time.run(9000)
    for (const p of [blue[0]!, red[0]!]) expect(p.room!.people.find((x) => x.seat === p.seat)!.state).toBe('playing')
    blue[0]!.reload(); b.time.run(3000); expect(ps[1]!.room!.people.find((x) => x.seat === blue[0]!.seat)!.state).toBe('out'); fall(blue[1]!); b.time.run(9000); expect(ps[1]!.more!.won).toEqual([1, 0]); expect(ps[1]!.room!.people.find((x) => x.seat === blue[0]!.seat)!.state).toBe('playing')
  })
})

describe('several formats of one game', () => {
  it('strangers meet in one room, everybody gets his wish in turn, and the game is loaded again for it', () => {
    const b = createBench({ seed: 19 }), menu = [SQUADS, SOLO], ps = [...strangers(b, menu, 2, { wants: 'squads' }), ...strangers(b, menu, 1, { wants: 'solo' })], played: string[] = []
    expect(new Set(ps.map((p) => p.code)).size).toBe(1)
    for (let i = 0; i < 5; i++) { b.time.until(() => ps.every((p) => p.room!.phase === 'match'), 60_000); played.push(ps[0]!.room!.format!); expect(ps.every((p) => p.load!.format === ps[0]!.room!.format)).toBe(true); for (const p of ps.slice(1)) { b.time.run(1500); fall(p) } b.time.run(4000) }
    expect(played.filter((f) => f === 'solo').length).toBeGreaterThan(0); expect(played.filter((f) => f === 'squads').length).toBeGreaterThan(1); expect(nextFormat(menu, [{ party: null, wants: 'solo', waited: 0 }])!.id).toBe('solo')
  })
  it('friends choose what they like, and a duel does not stand in one line with a match for many', () => {
    const b = createBench({ seed: 20 }), menu = [SQUADS, make('duel', 'duel')], ps = friends(b, menu, 2); expect(ps[0]!.room!.format).toBe('squads'); ps[1]!.say({ t: 'way', way: 'versus', format: 'duel' }); b.time.run(3000); expect(ps[0]!.room).toMatchObject({ format: 'duel', most: 2 })
    ps[0]!.say({ t: 'way', way: 'versus', format: 'nothing' }); b.time.run(300); expect(ps[0]!.room!.format).toBe('duel')
    const [x] = strangers(b, menu, 1, { wants: 'duel' }), [y] = strangers(b, menu, 1, { wants: 'squads' }); expect(x!.code).not.toBe(y!.code); expect(x!.room!.format).toBe('duel')
  })
  it('twenty-four fit into one room, and the next one opens another', () => {
    const b = createBench({ seed: 21 }), ps = strangers(b, [SQUADS], 25); expect(new Set(ps.slice(0, 24).map((p) => p.code)).size).toBe(1); expect(ps[24]!.code).not.toBe(ps[0]!.code); b.time.run(90_000)
    expect(ps[0]!.room!.people).toHaveLength(24)
  }, 60_000)
})
