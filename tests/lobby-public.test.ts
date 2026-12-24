import { describe, expect, it } from 'vitest'
import { createBench, factsOf, formatFacts, type Bench, type JoinOptions } from '../rooms/kit/bench'
import type { MakeGame } from '../rooms/kit/games'
import { chance } from '../rooms/kit/time'
import { inOrder, LOBBIES_TOLD, lobbyWays, lobbyWords, openLobbies, readLobbyHash, toTell, type OpenLobby } from '../src/lib/lobby'
import { queuesOf } from '../src/lib/match'
import { LIMITS, TIMES } from '../src/lib/rooms'
import { known } from './lobby-kit'

// Public lobbies: what the list says, how one that somebody has opened waits for people, and that opening one is no cheaper
// way to meet the own wallets than pressing Play.

type P = ReturnType<Bench['join']>
const calm: MakeGame = (s) => ({ on() {}, think() {}, state: () => new Uint8Array(28), seen() {}, score: () => 0, places: () => Array.from({ length: 24 }, (_, i) => (s.seats.includes(i) ? 1 : 0)), digest: () => '' })
const SOLO = known('solo'), TDM = known('team-deathmatch'), DUEL = known('duel')
const list = (b: Bench): OpenLobby[] => b.lobby.stats(b.time.now()).lobbies!.pretend ?? []
const come = (b: Bench, o: JoinOptions = {}, wait = 1500): P => { const p = b.join({ game: calm, ...o }); b.time.run(wait); return p }
/** Who sits together, as the codes of their rooms. */
const rooms = (ps: P[]) => new Set(ps.map((p) => p.code)).size

describe('a lobby that somebody has opened', () => {
  it('waits for people, begins 15 s after the second one, and then goes on like every other', () => {
    const b = createBench({ seed: 1 }), ada = come(b, { kind: 'race', opens: true })
    b.time.run(60_000)
    expect(ada.room).toMatchObject({ phase: 'waiting', left: null, starts: [], match: 0 }); expect(list(b)).toEqual([{ way: 'versus', people: 1, most: 8, phase: 'waits', ms: null, place: 'now' }])
    // Somebody presses Play and lands there.
    const bob = come(b, { kind: 'race' }); expect(rooms([ada, bob])).toBe(1); expect(bob.room!.left).toBeGreaterThan(12_000)
    expect(list(b)[0]).toMatchObject({ people: 2, phase: 'starts', place: 'now' }); expect(list(b)[0]!.ms).toBeGreaterThan(10_000)
    b.time.run(10_000); expect(ada.room!.phase).toBe('waiting'); expect(b.time.until(() => ada.room!.phase === 'match', 12_000)).toBe(true)
    expect(ada.room!.starts).toBeUndefined(); expect(list(b)[0]).toMatchObject({ phase: 'runs', ms: null })
    // The next match begins by itself, without waiting again.
    ada.hands.over(); bob.hands.over(); expect(b.time.until(() => ada.room!.phase === 'result', 200_000)).toBe(true); expect(b.time.until(() => ada.room!.match === 2, TIMES.results + TIMES.result + 6000)).toBe(true)
  })
  it('begins at once when all have pressed Start, and one alone can play against computers until somebody comes', () => {
    const b = createBench({ seed: 2 }), [ada, bob, eve] = [1, 2, 3].map(() => come(b, { kind: 'race', opens: true })) as [P, P, P]
    expect(rooms([ada, bob, eve])).toBe(1); ada.say({ t: 'start' }); bob.say({ t: 'start' }); b.time.run(500)
    expect(eve.room).toMatchObject({ phase: 'waiting' }); expect(eve.room!.starts!.toSorted()).toEqual([ada.seat, bob.seat].toSorted())
    eve.say({ t: 'start' }); b.time.run(500); expect(eve.room!.phase).toBe('countdown')
    const c = createBench({ seed: 3 }), one = come(c, { facts: formatFacts([TDM]), wants: TDM.id, opens: true }); c.time.run(20_000); expect(one.room!.phase).toBe('waiting')
    one.say({ t: 'start' }); c.time.run(1500); expect(one.room!.phase).toBe('match'); expect(one.more!.bots!.length).toBeGreaterThan(0)
    // A person comes, and that match takes him in.
    expect(list(c)[0]).toMatchObject({ phase: 'runs', place: 'now' }); const two = come(c, { facts: formatFacts([TDM]) }); expect(rooms([one, two])).toBe(1); expect(c.time.until(() => two.room!.people.find((x) => x.seat === two.seat)?.state === 'playing', 10_000)).toBe(true); expect(two.room!.match).toBe(1)
  })
  it('begins at once when it is full, and waits again when the second one leaves', () => {
    const b = createBench({ seed: 4 }), o = { facts: formatFacts([DUEL]), wants: DUEL.id, opens: true }, ada = come(b, o), bob = come(b, o, 3000)
    expect(ada.room!.phase).toBe('countdown'); expect(bob.code).toBe(ada.code); expect(list(b)[0]).toMatchObject({ place: 'full' })
    const c = createBench({ seed: 5 }), one = come(c, { kind: 'race', opens: true }), two = come(c, { kind: 'race' }, 8000); two.leave(); c.time.run(30_000)
    expect(one.room).toMatchObject({ phase: 'waiting', left: null }); come(c, { kind: 'race' }, 10_000); expect(one.room!.phase).toBe('waiting')
  })
  it('whoever comes after the second one has left is waited with again, also in a game that needs two', () => {
    const b = createBench({ seed: 7 }), ada = come(b, { kind: 'last', opens: true }), bob = come(b, { kind: 'last' }, 3000)
    expect(ada.room!.left).toBeGreaterThan(9000); bob.leave(); b.time.run(1000); expect(ada.room).toMatchObject({ phase: 'waiting', left: null })
    b.time.run(20_000); const eve = come(b, { kind: 'last' }, 2000); expect(eve.code).toBe(ada.code); expect(ada.room!.phase).toBe('waiting'); expect(ada.room!.left).toBeGreaterThan(10_000)
  })
  it('Start does nothing in a public lobby that nobody has opened, and nothing before the last match is over', () => {
    const b = createBench({ seed: 6 }), ada = come(b, { kind: 'last' }); ada.say({ t: 'start' }); b.time.run(3000)
    expect(ada.room!.starts).toBeUndefined(); expect(ada.room!.phase).toBe('waiting')
  })
})

describe('opening is no cheaper than pressing Play', () => {
  it('never a second lobby while one of the same line has a place, whatever people press and in which order', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const r = chance(seed), b = createBench({ seed }), formats = [SOLO, TDM, DUEL], lines = queuesOf(formats), facts = formatFacts(formats), here: P[] = []
      const line = (id: string | undefined) => lines.findIndex((l) => l.some((f) => f.id === id))
      for (let i = 0; i < 18; i++) {
        if (here.length && r() < 0.2) { here.splice(Math.floor(r() * here.length), 1)[0]!.leave(); b.time.run(300) }
        const wants = formats[Math.floor(r() * 3)]!, before = list(b), opens = r() < 0.6
        const free = before.some((l) => l.place !== 'full' && line(l.format) === line(wants.id)), size = b.lobby.size().rooms
        const p = come(b, { facts, wants: wants.id, way: 'versus', opens }, Math.floor(r() * 9000) + 200); here.push(p)
        if (free) expect(b.lobby.size().rooms, `seed ${seed}, person ${i}`).toBeLessThanOrEqual(size)
        expect(line(p.room?.format)).toBe(line(wants.id))
      }
    }
  })
  it('eight that open at the same moment meet whoever is there already, and strangers who press Play come to them', () => {
    const b = createBench({ seed: 9 }), stranger = come(b, { kind: 'last' }), eight = Array.from({ length: 7 }, () => come(b, { kind: 'last', opens: true }, 100))
    expect(rooms([stranger, ...eight])).toBe(1)
    const c = createBench({ seed: 10 }), four = Array.from({ length: 4 }, () => come(c, { kind: 'last', opens: true }, 100)), other = come(c, { kind: 'last' }, 100)
    expect(other.code).toBe(four[0]!.code)
  })
  it('the limit for one address holds, and the code of a public lobby still lets nobody in', () => {
    const b = createBench({ seed: 11 }), most = LIMITS.program.perAddressInOpenRoom, ps = Array.from({ length: most + 1 }, () => come(b, { kind: 'last', opens: true, a: 'one-house' }, 100))
    expect(rooms(ps.slice(0, most))).toBe(1); expect(ps[most]!.code).not.toBe(ps[0]!.code)
    const outside = b.join({ kind: 'last', opens: true, room: ps[0]!.code, again: false }); b.time.run(1000); expect(outside.closed).toEqual([4005])
  })
  it('the list tells nothing that leads into one of them', () => {
    const b = createBench({ seed: 12 }), ps = Array.from({ length: 5 }, () => come(b, { facts: formatFacts([SOLO, TDM]), wants: SOLO.id, opens: true, p: `person-${b.site.word(20)}` }, 300)), told = JSON.stringify(list(b))
    for (const p of ps) { expect(told).not.toContain(p.code); expect(told).not.toContain(p.p); for (const x of p.room!.people) expect(told).not.toContain(x.name) }
    for (const l of list(b)) expect(Object.keys(l).toSorted()).toEqual(['format', 'most', 'ms', 'people', 'phase', 'place', 'way'])
    // A private lobby is nobody's business.
    const c = createBench({ seed: 13 }); come(c, { kind: 'race', met: 'link' }); expect(list(c)).toEqual([])
  })
})

describe('the list on the page', () => {
  const l = (o: Partial<OpenLobby> = {}): OpenLobby => ({ way: 'versus', format: SOLO.id, people: 3, most: 8, phase: 'waits', ms: null, place: 'now', ...o })
  const ways = [SOLO, TDM, DUEL].map((f) => ({ way: 'versus' as const, format: f.id }))
  it('says for each way where the button leads: into a lobby of it, into one that shares its line, or into a new one', () => {
    const at = (open: OpenLobby[]) => Object.fromEntries(lobbyWays(ways, [SOLO, TDM, DUEL], open).map((w) => [w.key, [w.go, w.with ?? null]]))
    expect(at([])).toEqual({ [SOLO.id]: ['open', null], [TDM.id]: ['open', null], [DUEL.id]: ['open', null] })
    const near = queuesOf([SOLO, TDM, DUEL]).find((x) => x.some((f) => f.id === SOLO.id))!.some((f) => f.id === TDM.id)
    expect(at([l()])).toEqual({ [SOLO.id]: ['join', null], [TDM.id]: near ? ['join', SOLO.name] : ['open', null], [DUEL.id]: ['open', null] })
    expect(at([l({ place: 'full' })])[SOLO.id]).toEqual(['open', null])
    // Without formats the way itself is the key.
    expect(lobbyWays([{ way: 'team' }], undefined, [{ ...l({ way: 'team' }), format: undefined }])[0]).toMatchObject({ key: 'team', go: 'join' })
  })
  it('the fullest one with a place stands first, and in a rush only some are told', () => {
    const many = Array.from({ length: 300 }, (_, i) => l({ people: i % 9, place: i % 9 === 8 ? 'full' : i % 2 ? 'now' : 'next' }))
    expect(toTell(many)).toHaveLength(LOBBIES_TOLD); expect(toTell(many).every((x) => x.place === 'now' && x.people === 7)).toBe(true)
    expect(inOrder([l({ people: 8, place: 'full' }), l({ people: 2 }), l({ people: 5 })]).map((x) => x.people)).toEqual([5, 2, 8])
  })
  it('finished lines, with one person and with many', () => {
    expect([l({ people: 1 }), l(), l({ phase: 'starts', ms: 9000 }), l({ phase: 'runs' }), l({ phase: 'runs', place: 'next' }), l({ people: 8, phase: 'runs', place: 'full' })].map((x) => lobbyWords(x, x.ms ? '9s' : null))).toEqual([
      '1 of 8 is in and waits for others', '3 of 8 are in and wait for others', '3 of 8 are in. It starts in 9s', '3 of 8 are playing. You come in at once', '3 of 8 are playing. You come in with the next match', '8 of 8 are playing. Every place is taken',
    ])
  })
  it('one that nobody can read is left out, and a program from before sends none', () => {
    expect(openLobbies.parse({ g: [l(), { way: 'nonsense' }, 5] })).toEqual({ g: [l()] }); expect(openLobbies.optional().parse(undefined)).toBeUndefined()
    expect([readLobbyHash('#lobby=solo'), readLobbyHash('#lobby=<b>'), readLobbyHash('#room=K7Q2M9XWTB'), readLobbyHash('')]).toEqual(['solo', null, null, null])
  })
  it('an old program does not know "opens", and the ticket is still good', () => { const b = createBench(); expect(b.site.seal({ ...b.site.ticket(factsOf('race')), opens: true })).toBeTruthy() })
})
