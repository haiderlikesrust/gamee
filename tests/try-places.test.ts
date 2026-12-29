import { describe, expect, it } from 'vitest'
import { lastPlaces, saidPlaces, type LastMatch } from '../src/components/together/own-places'
import { canBeginAnew, present, resultOf, waitsFor } from '../src/components/together/room-words'
import { footSays } from '../src/components/try/try-words'
import { tryRoomFor } from '../src/components/try/try-world'
import { KNOWN, settle, type KnownId, type MatchDraft, type MatchFormat } from '../src/lib/match'
import { TIMES, type MatchGot, type PersonState, type RoomInfo, type RoomStart } from '../src/lib/rooms'
import { createBench, factsOf, formatFacts } from '../rooms/kit/bench'
import type { MakeGame, Scene } from '../rooms/kit/games'
import { createPage, pass, type Page } from './together-kit'

// What the page of a free game says about the end of a match. No site decides it there, and in "last one standing" the game gives
// everybody the first place. So the page counts from what the rooms program has told, or says nothing about places. And a match
// with rounds is one match from the first round to the last, with and without a coin.

const form = (id: KnownId, more: MatchDraft = {}): MatchFormat => settle({ ...KNOWN[id], known: id, ...more }, 24).format
const game = tryRoomFor({ id: 'fps', name: 'fps' } as never, () => {}), ALL = Array<number>(24).fill(1), NOTHING: MatchGot = { waits: false, place: null, won: false, prize: 0, lines: [], why: null }
const title = (p: Page) => resultOf(p.link.view, game)?.title
/** Beaten after so many milliseconds of a round, or never. Everybody gives all the first place, like the real games do in this kind. */
const falls = (when: (s: Scene) => number | null): MakeGame => (s) => {
  const at = when(s) ?? null; let out = false
  return { on() {}, think(now, hands) { if (!out && at !== null && now >= at) { out = true; hands.done() } }, state: () => new Uint8Array(28), seen() {}, score: () => 0, places: () => ALL, digest: () => '' }
}
const sideIn = (s: Scene) => s.more!.sides![s.seats.indexOf(s.me)]!

async function play(facts: ReturnType<typeof factsOf>, people: number, when: Parameters<typeof falls>[0], { free = true, got = () => NOTHING, seed = 3 }: { free?: boolean; got?: () => MatchGot; seed?: number } = {}) {
  const b = createBench({ seed }), all = Array.from({ length: people }, () => createPage(b, { kind: 'last', facts, game: falls(when), got, free }))
  all[0]!.link.enter({ want: 'friends' }); await pass(b, 3000, () => all[0]!.link.view.room !== null)
  for (const p of all.slice(1)) { p.link.enter({ want: 'friends', code: all[0]!.link.view.code! }); await pass(b, 1000) }
  expect(await pass(b, 5000, () => all.every((p) => p.link.view.room?.people.length === people))).toBe(true); await pass(b, 1500)
  all[0]!.link.start()
  expect(await pass(b, 400_000, () => all.every((p) => p.link.view.match?.over != null && p.link.view.match.got !== null)), 'the match never ended').toBe(true)
  return { b, all }
}

describe('last one standing without a coin', () => {
  it('for himself: the winner reads that he was first, the loser that he was second, and never a draw', async () => {
    const { all } = await play(factsOf('last'), 2, (s) => (s.me === 1 ? 4000 : null))
    expect(all.map(title)).toEqual(['You came in first of 2.', 'You came in second of 2.'])
    // The game still hears what it always did.
    expect(all[0]!.overs[0]!.places!.slice(0, 2)).toEqual([1, 2])
  })
  it('three of them in a format, one after the other. The game hears of no places, as before', async () => {
    const { all } = await play(formatFacts([form('battle-royale', { fill: 0 })]), 3, (s) => [9000, null, 4000][s.me]!)
    expect(all.map(title)).toEqual(['You came in second of 3.', 'You came in first of 3.', 'You came in third of 3.']); expect(all[0]!.overs[0]!.places).toBeNull()
  })
  it.each([0, 200, 700])('both fall within %i ms, so they share the place. The program has not said that to anybody, so the page names no winner', async (ms) => {
    const { all } = await play(formatFacts([form('battle-royale', { fill: 0 })]), 2, (s) => 4000 + s.me * ms)
    expect(all.map(title)).toEqual(Array(2).fill('The match is over.'))
  })
  it.each([1500, 4000])('the second one falls %i ms after the first: the match is over by then and he has won', async (ms) => {
    const { all } = await play(formatFacts([form('battle-royale', { fill: 0 })]), 2, (s) => 4000 + s.me * ms); expect(all.map(title)).toEqual(['You came in second of 2.', 'You came in first of 2.'])
  })
  it('sides: whoever has fallen wins with the friend who stands', async () => {
    const duos = form('duos', { sides: { as: 'equal', of: 2, count: 2 }, people: { least: 4, most: 4 }, fill: 0 })
    const { all } = await play(formatFacts([duos]), 4, (s) => (sideIn(s) === 1 ? 6000 : s.me === s.seats.find((_, i) => s.more!.sides![i] === 0) ? 3000 : null))
    for (const p of all) expect(title(p)).toBe(p.link.view.match!.sides![p.link.view.room!.seat] === 0 ? 'Your side was first.' : 'Your side came in second.')
  })
  it('people among computers have their places among each other, like on the card of the game. Alone among computers the page says none', async () => {
    const two = await play(formatFacts([form('battle-royale', { fill: 8 })]), 2, (s) => (s.me === 0 ? 5000 : null)); expect(two.all.map(title)).toEqual(['You came in second of 2.', 'You came in first of 2.'])
    const one = await play(formatFacts([form('battle-royale', { fill: 8 })]), 1, () => 5000); expect(title(one.all[0]!)).toBe('The match is over.'); expect(one.all[0]!.link.view.match!.places).toBeNull()
  })
  it('a game with a coin says what it said before', async () => {
    const { all } = await play(formatFacts([form('battle-royale', { fill: 0 })]), 2, (s) => (s.me === 1 ? 4000 : null), { free: false, got: () => ({ ...NOTHING, place: 1, won: true }) })
    expect(all[0]!.link.view.match!.places!.filter(Boolean)).toEqual(ALL); expect(title(all[0]!)).toBe('You won.')
  })
})

describe('the places themselves', () => {
  const start = (format?: MatchFormat): Pick<RoomStart, 'side' | 'format'> => ({ side: 1, ...(format && { format }) })
  const m = (outs: [number, number][], more: Partial<LastMatch> = {}): LastMatch => ({ seats: [0, 1, 2], sides: undefined, outs: new Map(outs), won: [], why: 'last', at: 11_000, ...more })
  const rounds = (n: number) => ({ ...form('duel'), rounds: { of: n, win: 'best' as const, swap: false } })
  it('one stands: certain. Two stand, or two fell almost within the time in which they would share it: not certain', () => {
    expect(lastPlaces(m([[1, 5000], [2, 900]]), start())).toEqual([1, 2, 3]); expect(lastPlaces(m([[2, 900]]), start())).toBeNull()
    const both = (gap: number) => lastPlaces(m([[0, 9000], [1, 9000 - gap], [2, 100]]), start()); expect(both(0)).toEqual([1, 1, 3]); expect(both(TIMES.tie - 200)).toBeNull(); expect(both(TIMES.tie + 200)).toBeNull(); expect(both(TIMES.tie + 400)).toEqual([1, 2, 3])
  })
  it('any other end says nothing', () => { for (const why of ['time', 'host', 'done', 'gone', 'joined', 'restart'] as const) expect(lastPlaces(m([[1, 5000], [2, 900]], { why }), start())).toBeNull() })
  it('seats that are not in a row keep their number', () => expect(lastPlaces(m([[7, 5000]], { seats: [3, 7], sides: { 3: 1, 7: 0 } }), start(form('battle-royale')))).toEqual([null, null, null, 1, null, null, null, 2]))
  it('rounds: whoever has won more of them, also when he fell in the last one', () => {
    const at = (won: (number | null)[], fell: number) => lastPlaces({ seats: [0, 1], sides: { 0: 0, 1: 1 }, outs: new Map([[fell, 4000]]), won, why: 'last', at: 5100 }, start(rounds(3)))
    expect(at([0], 1)).toEqual([1, 2]); expect(at([0, 1], 0)).toEqual([2, 1]); expect(at([1, null], 1)).toEqual([1, 1])
  })
  it('by goals: a side that is ahead is believed, and a draw is not told, because it can be one goal that this screen could not confirm', () => {
    const goals = { as: 'fight' as const, format: form('three-on-three') }; expect('of' in goals.format.goal && goals.format.goal.of).toBe('goals')
    expect(saidPlaces([1, 1, 2, 2, 0], goals)).toEqual([1, 1, 2, 2, null]); expect(saidPlaces([1, 1, 1, 1, 0], goals)).toBeNull()
    // By points a draw is one, and in "last" the game never knows.
    expect(saidPlaces([1, 1, 0], { as: 'race', format: form('race') })).toEqual([1, 1, null]); expect(saidPlaces(ALL, { as: 'last' })).toBeNull()
  })
})

describe('a match with rounds', () => {
  const duel = { ...form('duel', { fill: 0 }), rounds: { of: 3, win: 'best' as const, swap: false } }
  it.each([['a free game', true], ['a game with a coin', false]])('%s: three rounds are one match. After its end there is one new ticket each, and the next match starts', async (_, free) => {
    // The one on side 0 wins the first and the last round.
    const { b, all } = await play(formatFacts([duel]), 2, (s) => (sideIn(s) === (s.more!.round === 1 ? 0 : 1) ? 3000 : null), { free, got: () => (free ? NOTHING : { ...NOTHING, place: 1 }) })
    const gos = all[0]!.frame.filter((m) => m.t === 'go') as { match: number; more: { round: number } }[]; expect(gos.map((g) => [g.match, g.more.round])).toEqual([[1, 0], [1, 1], [1, 2]])
    if (free) for (const p of all) expect(title(p)).toBe(p.link.view.match!.sides![p.link.view.room!.seat] === 0 ? 'You came in first of 2.' : 'You came in second of 2.')
    await pass(b, 8000)
    // One to come in and one after the end. The result was asked for once, in the end, and it has arrived.
    for (const p of all) { const { id } = p.link.view.match!; expect(p.entries).toHaveLength(2); expect(p.asks.map((a) => [a.what, a.match])).toEqual([['worth', id], ['got', id]]); expect(p.told).toHaveLength(1); expect(p.told[0]!.current).toBe(true) }
    all[1]!.link.start(); expect(await pass(b, 20_000, () => all.every((p) => p.link.view.match!.n === 2 && p.phase() === 'match'))).toBe(true)
    for (const p of all) expect(p.link.run()!.runId).toBe(p.runs.at(-1))
  })
  it('the run and the worth of the match stay the same in every round', async () => {
    const b = createBench({ seed: 5 }), all = [0, 1].map(() => createPage(b, { kind: 'last', facts: formatFacts([duel]), game: falls((s) => (sideIn(s) === 1 ? 3000 : null)), worth: () => ({ counts: 'all', prize: 50, why: null }) }))
    all[0]!.link.enter({ want: 'friends' }); await pass(b, 2000); all[1]!.link.enter({ want: 'friends', code: all[0]!.link.view.code! }); await pass(b, 3000); all[0]!.link.start()
    expect(await pass(b, 20_000, () => all[0]!.phase() === 'match')).toBe(true); const run = all[0]!.link.run(), { id } = all[0]!.link.view.match!
    expect(await pass(b, 60_000, () => all[0]!.frame.filter((m) => m.t === 'go').length === 2 && all[0]!.phase() === 'match')).toBe(true)
    expect(all[0]!.link.run()).toEqual(run); expect(all[0]!.link.view.match).toMatchObject({ n: 1, id, over: null, worth: { prize: 50 } })
  })
  it('somebody asks for the result already when the end is told: the next match still gets its ticket', async () => {
    // The page was gone for the end of the match and is back before the receipt is there.
    const b = createBench({ seed: 9 }), all = [0, 1].map(() => createPage(b, { kind: 'race' })); all[0]!.link.enter({ want: 'friends' }); await pass(b, 2000); all[1]!.link.enter({ want: 'friends', code: all[0]!.link.view.code! }); await pass(b, 3000); all[0]!.link.start()
    expect(await pass(b, 60_000, () => all.every((p) => p.link.view.match?.got != null))).toBe(true); await pass(b, 6000); all[0]!.link.start(); expect(await pass(b, 20_000, () => all.every((p) => p.link.view.match!.n === 2))).toBe(true)
  })
})

describe('a friend who comes while the other one plays against computers', () => {
  const people = (...states: PersonState[]) => states.map((state, seat) => ({ seat, name: 'Red Fox', looks: [], state }))
  const info = (o: Partial<RoomInfo>): RoomInfo => ({ seat: 0, people: people('here'), way: 'versus', as: 'race', most: 8, side: 1, bots: true, phase: 'match', left: null, host: 0, era: 1, match: 1, ...o })
  it('both hear of each other, and one press starts a match with both', async () => {
    const b = createBench({ seed: 6 }), facts = formatFacts([form('race')]), [ada, bob] = [0, 1].map(() => createPage(b, { kind: 'race', facts, free: true, game: falls(() => null), got: () => NOTHING })) as [Page, Page]
    ada.link.enter({ want: 'friends' }); await pass(b, 3000); ada.link.start(); expect(await pass(b, 10_000, () => ada.phase() === 'match')).toBe(true); await pass(b, 3000)
    bob.link.enter({ want: 'friends', code: ada.link.view.code! }); expect(await pass(b, 8000, () => bob.link.view.room?.people.find((p) => p.seat === bob.link.view.room!.seat)?.state === 'watching')).toBe(true)
    expect(footSays(bob.link.view, null)).toMatchObject({ title: 'Your friend is in a race.', text: expect.stringMatching(/^You start together after it\./) })
    expect(waitsFor(ada.link.view.room)?.text).toBe('Your friend is here and waits for the next match.'); expect(canBeginAnew(ada.link.view.room!, null)).toBe(true)
    ada.link.anew(); expect(await pass(b, 20_000, () => ada.link.view.match!.n === 2 && bob.phase() === 'match' && ada.phase() === 'match')).toBe(true)
    expect((ada.frame.findLast((m) => m.t === 'go') as { seats: number[] }).seats).toEqual([0, 1])
  })
  it('after a match he only waited for, he reads that they can play now, and whoever has played reads "again"', async () => {
    const result = { title: 'You came in first of 2.', lines: [], why: null, guest: false, waits: false }, room = info({ phase: 'result', people: people('here', 'here') }), match = (played: boolean) => ({ n: 1, id: null, names: {}, worth: null, got: null, over: 'done' as const, places: null, midway: true, played })
    expect(footSays({ step: 'in', open: false, room, match: match(false) }, result)).toMatchObject({ title: 'Now you can play together.', does: ['together', 'alone', 'launch'] })
    expect(footSays({ step: 'in', open: false, room, match: match(true) }, result)).toMatchObject({ title: result.title, does: ['again', 'alone', 'launch'] })
  })
  it('with a second person in the match, or with rounds, nobody can end it alone', () => {
    expect(canBeginAnew(info({ people: people('playing', 'watching') }), null)).toBe(true); expect(canBeginAnew(info({ people: people('playing', 'playing', 'watching') }), null)).toBe(false); expect(canBeginAnew(info({ people: people('playing', 'away', 'watching') }), null)).toBe(false)
    expect(canBeginAnew(info({ people: people('playing', 'watching') }), { ...form('duel'), rounds: { of: 3, win: 'best', swap: false } })).toBe(false); expect(waitsFor(info({ people: people('playing', 'loading') }))).toBeNull()
  })
  it('without a connection nothing is promised that is not so: the page tries for some seconds, and not for a minute', () => expect(footSays({ step: 'lost', open: true, room: info({}), match: null }, null)).toMatchObject({ title: 'Connection lost. Coming back', text: 'We are trying to bring you back.' }))
  it('how long it still takes is said only for a match that has an end', () => {
    const at = (o: Partial<RoomInfo>) => footSays({ step: 'in', open: false, room: info({ seat: 1, people: people('playing', 'watching'), ...o }), match: null }, null).text
    expect(at({ left: 100_000 })).toBe('You start together after it. That takes 2 more minutes at most.'); expect(at({ left: 40_000 })).toBe('You start together after it. That takes 1 more minute at most.'); expect(at({ left: null })).toBe('You start together after it.'); expect(at({ left: 3000, phase: 'countdown' })).toBe('You start together after it.')
  })
  it('somebody who has closed the page is not here any more', () => {
    const says = (o: Partial<RoomInfo>) => footSays({ step: 'in', open: true, room: info({ phase: 'waiting', seat: 1, people: people('away', 'here'), starts: [], ...o }), match: null }, null)
    expect(present(info({ seat: 1, people: people('away', 'here') })).people).toHaveLength(1); expect(says({})).toMatchObject({ title: 'Nobody else is here right now.', does: ['start', 'friends'] })
    expect(says({ phase: 'match', people: people('away', 'watching') })).toMatchObject({ title: 'Nobody else is here right now.', does: ['look', 'friends', 'alone'] })
  })
})
