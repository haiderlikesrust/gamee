import { describe, expect, it } from 'vitest'
import { readTicket, socketUrl } from '../src/components/together/link'
import { ApiFailure } from '../src/lib/client'
import { LIMITS, readDown, writeUp, type MatchGot, type MatchWorth } from '../src/lib/rooms'
import { KNOWN, settle, type KnownId, type MatchDraft } from '../src/lib/match'
import { createBench, factsOf, formatFacts } from '../rooms/kit/bench'
import { createLobby } from '../rooms/lobby'
import { chance } from '../rooms/kit/time'
import { createPage, pass, type Page } from './together-kit'

// The page's end of a room, played against the real rooms.

const got = (o: Partial<MatchGot> = {}): MatchGot => ({ waits: false, place: 1, won: false, prize: 0, lines: [], why: null, ...o })
const seesEnd = (...pages: ReturnType<typeof createPage>[]) => () => pages.every((p) => p.link.view.match?.got && !p.link.view.match.got.waits)

describe('whoever is here', () => {
  it('two people meet, play, hear what it was worth, and play again', async () => {
    const b = createBench(), worth: MatchWorth = { counts: 'all', prize: 9800, why: null }
    const [ada, bob] = [createPage(b, { worth: () => worth, got: () => got({ won: true, prize: 9800 }) }), createPage(b)]
    ada.link.enter({ want: 'any' }); bob.link.enter({ want: 'any' })
    expect(ada.link.view.step).toBe('asking')
    expect(await pass(b, 5000, () => ada.phase() === 'countdown' && ada.link.view.room!.people.length === 2)).toBe(true)
    expect(ada.link.view).toMatchObject({ step: 'in', open: true })
    expect(ada.kept).toBe(ada.link.view.code)
    expect(await pass(b, 60_000, seesEnd(ada, bob))).toBe(true)
    // Something was played, with the same end on both screens, and there is a place for everybody.
    expect(ada.overs[0]!.digest.length).toBeGreaterThan(30)
    expect(ada.overs[0]!.digest).toBe(bob.overs[0]!.digest)
    expect(ada.link.view.match).toMatchObject({ n: ada.match, worth, got: { won: true, prize: 9800 } })
    expect(ada.link.view.match!.places!.filter(Boolean).length).toBeGreaterThanOrEqual(2)
    expect(Object.values(ada.link.view.match!.names).toSorted()).toEqual(ada.link.view.room!.people.map((p) => p.name).toSorted())
    // Asked once before and once after, for the same match and in the session that played it.
    const { id } = ada.link.view.match!
    expect(ada.asks.filter((a) => a.match === id)).toEqual([{ what: 'worth', match: id, sessionId: 'session-1' }, { what: 'got', match: id, sessionId: 'session-1' }])
    expect(ada.told).toEqual([{ got: got({ won: true, prize: 9800 }), current: true }])
    // A fresh ticket is what brings both into the next match, in the same frame.
    const first = ada.match
    expect(await pass(b, 20_000, () => ada.match === first + 1 && bob.match === first + 1)).toBe(true)
    expect(ada.frames).toBe(1)
    expect(ada.link.view.match).toMatchObject({ n: first + 1, got: null, over: null })
    expect(new Set(ada.runs).size).toBe(ada.runs.length)
  })

  it('a game that is played in step gets the clock of the program through the page, and nobody else does', async () => {
    const b = createBench(), [ada, bob] = [createPage(b), createPage(b)]
    for (const p of [ada, bob]) p.link.enter({ want: 'any' })
    expect(await pass(b, 8000, () => ada.phase() === 'match' && bob.phase() === 'match')).toBe(true)
    await pass(b, 1000)
    ada.net(writeUp({ k: 'beat', body: new Uint8Array([1]) }))
    await pass(b, 1000)
    // About twenty times a second.
    const beats = (p: Page) => p.frame.flatMap((m) => (m.t === 'net' ? readDown(new Uint8Array(m.b))!.items.filter((i) => i.k === 'beat') : [])).length
    expect(beats(ada)).toBeGreaterThan(12); expect(beats(ada)).toBeLessThan(26); expect(beats(bob)).toBe(0)
  })

  it('somebody who comes while it runs is told so, and in the next match he is one of them', async () => {
    const b = createBench(), pages = [createPage(b), createPage(b)], late = createPage(b)
    for (const p of pages) p.link.enter({ want: 'any' })
    expect(await pass(b, 8000, () => pages[0]!.phase() === 'match')).toBe(true)
    await pass(b, 2000); late.link.enter({ want: 'any' })
    expect(await pass(b, 5000, () => late.link.view.match !== null)).toBe(true)
    expect(late.link.view.code).toBe(pages[0]!.link.view.code)
    expect([...pages, late].map((p) => p.link.view.match!.midway)).toEqual([false, false, true])
    const n = late.match
    expect(await pass(b, 90_000, () => late.match === n + 1)).toBe(true)
    expect(late.link.view.match!.midway).toBe(false)
  })

  it('nobody is here: a run alone, and nothing was connected', async () => {
    const b = createBench(), ada = createPage(b, { nobody: () => true })
    ada.link.enter({ want: 'any' })
    await pass(b, 200)
    expect(ada.link.view).toMatchObject({ step: 'out', out: { is: 'alone', why: 'nobody' } })
    expect([ada.sent, ada.frames]).toEqual([0, 0])
  })

  it('the site has no answer, or the program has none within three seconds: a run alone', async () => {
    const b = createBench()
    const site = createPage(b, { broken: () => new ApiFailure('Nobody can be reached right now.', 503, 'room_down') })
    site.link.enter({ want: 'any' })
    await pass(b, 100)
    expect(site.out).toEqual({ is: 'alone', why: 'down' })
    const slow = createPage(b, { wire: { ping: 9000 } })
    slow.link.enter({ want: 'any' })
    await pass(b, 2900)
    expect(slow.link.view.step).toBe('asking')
    await pass(b, 200)
    expect(slow.out).toEqual({ is: 'alone', why: 'down' })
    // Nobody waits for him: what he said last reaches the program after his "enter".
    await pass(b, 12_000)
    expect(b.lobby.stats(b.time.now()).people).toBe(0)
  })

  it('a rest that comes while he is in it stops him after the match, in words of the site', async () => {
    const b = createBench()
    let off = false
    const broken = () => (off ? new ApiFailure('This game is for one player.', 409, 'room_off') : null)
    const [ada, bob] = [createPage(b, { broken }), createPage(b, { broken })]
    ada.link.enter({ want: 'any' }); bob.link.enter({ want: 'any' })
    await pass(b, 5000, () => ada.phase() === 'match')
    off = true
    expect(await pass(b, 60_000, () => ada.out !== null)).toBe(true)
    expect(ada.out).toEqual({ is: 'stopped', text: 'This game is for one player.', again: null })
    expect(ada.kept).toBeNull()
    expect(ada.told).toHaveLength(1)
  })
})

describe('friends', () => {
  it('a room of their own: the link leads there, and nothing starts before somebody presses Start', async () => {
    const b = createBench(), ada = createPage(b)
    ada.link.enter({ want: 'friends' })
    await pass(b, 3000)
    const { code } = ada.link.view
    expect(ada.link.view).toMatchObject({ step: 'in', open: false })
    // The code stands in the address, so it is not kept a second time.
    expect(ada.kept).toBeNull()
    expect(ada.phase()).toBe('waiting')
    const bob = createPage(b)
    bob.link.enter({ want: 'friends', code: code! })
    await pass(b, 3000)
    expect(bob.link.view.code).toBe(code)
    expect(ada.link.view.room!.people).toHaveLength(2)
    expect(ada.phase()).toBe('waiting')
    bob.link.start()
    expect(await pass(b, 60_000, seesEnd(ada, bob))).toBe(true)
    expect(ada.overs[0]!.digest).toBe(bob.overs[0]!.digest)
    // The ticket for the next one is for this room again.
    expect(ada.entries.at(-1)).toMatchObject({ want: 'friends', code })
  })

  it('in the next room the first answer about a line is a new one, and the chat does not open by itself', async () => {
    const b = createBench(), facts = factsOf('race'), room = async (p: Page) => { p.link.enter({ want: 'friends' }); await pass(b, 3000) }, ada = createPage(b, { facts })
    await room(ada); ada.link.keys(true, false); ada.link.fromFrame({ t: 'chat', open: true, key: 'Enter' }); ada.link.chat('side', 'hello'); await pass(b, 500)
    const { code, talk } = ada.link.view; expect(talk).toMatchObject({ asked: 1, says: { n: 1, bad: true } })
    ada.link.leave(); await pass(b, 500); await room(ada); expect(ada.link.view.code).not.toBe(code); expect(ada.link.view.talk).toMatchObject({ asked: 1, lines: [], muted: [] })
    ada.link.chat('side', 'hello'); await pass(b, 500); expect(ada.link.view.talk.says).toMatchObject({ n: 2, bad: true })
  })

  it('a full room says so, and offers to try again', async () => {
    const b = createBench(), facts = factsOf('turns'), pages = [createPage(b, { kind: 'turns', facts }), createPage(b, { kind: 'turns', facts }), createPage(b, { kind: 'turns', facts })]
    pages[0]!.link.enter({ want: 'friends' })
    await pass(b, 1000)
    const code = pages[0]!.link.view.code!
    for (const p of pages.slice(1)) { p.link.enter({ want: 'friends', code }); await pass(b, 1000) }
    expect(pages[2]!.out).toEqual({ is: 'stopped', text: 'This room is full.', again: 'Try again' })
    pages[1]!.link.leave()
    await pass(b, 500)
    expect(pages[1]!.out).toEqual({ is: 'left' })
    pages[2]!.link.enter({ want: 'friends', code })
    await pass(b, 1000)
    expect(pages[2]!.link.view.step).toBe('in')
  })

  it('another window of the same person takes the place, and the old one says so', async () => {
    const b = createBench(), ada = createPage(b, { p: 'person-aaaaaaaaaaaaaaaa' })
    ada.link.enter({ want: 'friends' })
    await pass(b, 1500)
    const again = createPage(b, { p: 'person-aaaaaaaaaaaaaaaa' })
    again.link.enter({ want: 'friends', code: ada.link.view.code! })
    await pass(b, 1500)
    expect(again.link.view.step).toBe('in')
    expect(ada.out).toEqual({ is: 'stopped', text: 'You are in this room in another window.', again: 'Play here' })
  })
})

describe('friends against strangers', () => {
  const own = (id: KnownId, more: MatchDraft = {}) => settle({ ...KNOWN[id], known: id, fill: 0, ...more }, 24).format
  const duos = own('duos', { sides: { as: 'equal', of: 2, count: 2 }, people: { least: 2, most: 4 } }), duel = own('duel')
  const go = (p: Page) => p.frame.findLast((m) => m.t === 'go') as { seats: number[]; more: { format: string; sides: number[] } } | undefined
  const sideOf = (p: Page) => { const g = go(p)!; return g.more.sides[g.seats.indexOf(p.link.view.room!.seat)] }

  it('one of them presses it, all leave their room, and they stand on one side of the way to play that was picked', async () => {
    const b = createBench(), facts = formatFacts([duel, duos], 1), page = () => createPage(b, { kind: 'last', facts })
    const [ada, bob, cid, dot] = [page(), page(), page(), page()]
    ada.link.enter({ want: 'friends' }); expect(await pass(b, 5000, () => ada.link.view.room !== null)).toBe(true)
    const code = ada.link.view.code!
    bob.link.enter({ want: 'friends', code }); expect(await pass(b, 5000, () => ada.link.view.room!.people.length === 2)).toBe(true)
    for (const p of [cid, dot]) p.link.enter({ want: 'any', way: 'versus', format: 'duos' })
    expect(await pass(b, 15_000, () => go(cid)?.more.format === 'duos')).toBe(true)
    // Two strangers are playing already. Two friends come, and the next match is all four.
    ada.link.way('versus', 'duos'); await pass(b, 500)
    expect(bob.link.view.room!.format).toBe('duos')
    ada.link.seek()
    expect(await pass(b, 4000, () => [ada, bob].every((p) => p.link.view.open && p.link.view.code === cid.link.view.code))).toBe(true)
    expect([ada, bob].map((p) => p.entries.at(-1))).toEqual([0, 1].map(() => expect.objectContaining({ want: 'any', party: code, format: 'duos' })))
    expect(await pass(b, 240_000, () => (go(cid)?.seats.length ?? 0) === 4)).toBe(true)
    await pass(b, 200)
    expect(sideOf(ada)).toBe(sideOf(bob)); expect(sideOf(cid)).toBe(sideOf(dot)); expect(sideOf(ada)).not.toBe(sideOf(cid))
    // Every one of the four frames was given the whole way to play, and not only its name.
    for (const p of [ada, bob, cid, dot]) expect(p.link.view.frame!.start).toMatchObject({ way: 'versus', as: 'last', format: { id: 'duos', sides: { as: 'equal', of: 2, count: 2 } } })
  })
  it('they stay together when the connection breaks, and a program that is gone brings nobody among strangers alone', async () => {
    const b = createBench(), facts = formatFacts([duos], 1), page = () => createPage(b, { kind: 'last', facts }), [ada, bob] = [page(), page()]
    ada.link.enter({ want: 'friends' }); await pass(b, 3000, () => ada.link.view.room !== null)
    bob.link.enter({ want: 'friends', code: ada.link.view.code! }); await pass(b, 3000, () => ada.link.view.room?.people.length === 2)
    const code = ada.link.view.code!
    bob.link.seek(); await pass(b, 3000, () => ada.link.view.open && bob.link.view.open)
    bob.cut(1500); await pass(b, 8000, () => bob.link.view.step === 'in' && bob.entries.length > 2)
    expect(bob.entries.at(-1)).toMatchObject({ want: 'any', party: code }); expect(bob.link.view.code).toBe(ada.link.view.code)
  })
})

describe('a bad connection', () => {
  it.each([800, 4000])('gone for %i ms: back in the same match, in the same frame, and nothing is missing', async (ms) => {
    const b = createBench({ seed: ms }), [ada, bob] = [createPage(b, { kind: 'fight', facts: factsOf('fight', { minutes: 1 }) }), createPage(b, { kind: 'fight', facts: factsOf('fight', { minutes: 1 }) })]
    ada.link.enter({ want: 'any' }); bob.link.enter({ want: 'any' })
    await pass(b, 20_000, () => ada.phase() === 'match')
    await pass(b, 5000)
    ada.cut(ms)
    expect(ada.link.view.step).toBe('lost')
    expect(await pass(b, 20_000, () => ada.link.view.step === 'in')).toBe(true)
    expect(await pass(b, 200_000, () => ada.overs.length > 0 && bob.overs.length > 0)).toBe(true)
    expect(ada.frames).toBe(1)
    expect(ada.overs[0]!.digest).toBe(bob.overs[0]!.digest)
  })

  it('the program crashes in the first match: all meet again, the next match is another one, and both hear about the lost one', async () => {
    const lost = got({ place: null, why: 'broke' }), b = createBench({ seed: 6 }), first: { id: string | null } = { id: null }
    const [ada, bob] = [0, 1].map(() => createPage(b, { got: (id, times) => id !== first.id ? got() : times < 2 ? got({ waits: true, why: 'waits' }) : lost })) as [Page, Page]
    ada.link.enter({ want: 'any' }); bob.link.enter({ want: 'any' })
    expect(await pass(b, 20_000, () => ada.phase() === 'match' && bob.phase() === 'match')).toBe(true); await pass(b, 3000)
    const before = ada.link.view.match!, runs = [...ada.runs]; first.id = before.id; expect(before).toMatchObject({ n: 1, over: null })
    // Nothing of it is left. The new one numbers its matches from 1 again.
    ada.cut(500); bob.cut(500)
    Object.assign(b, { lobby: createLobby({ mac: b.mac, today: b.today, random: chance(99) }) })
    const tick = () => { b.lobby.tick(b.time.now()); b.time.after(5, tick) }; tick()
    expect(await pass(b, 30_000, () => ada.phase() === 'match' && bob.phase() === 'match' && ada.link.view.match!.id !== before.id)).toBe(true)
    expect(ada.link.view.code).toBe(bob.link.view.code); expect(ada.link.view.match).toMatchObject({ n: 1, over: null, got: null })
    // What happens now is told for the run of this match, and not for the one that was lost.
    expect(ada.link.run()!.runId).toBe(ada.runs.at(-1)); expect(runs).not.toContain(ada.runs.at(-1))
    await pass(b, 6000)
    for (const p of [ada, bob]) expect(p.told).toEqual([{ got: lost, current: false }])
    // Asking about the lost one fetched no ticket in the middle of this one.
    expect(ada.entries).toHaveLength(2)
  })

  it('whatever is said while the new line is not up yet is lost, and breaks nothing. Leaving works in that second too', async () => {
    const b = createBench({ seed: 8 }), [ada, bob] = [createPage(b, { kind: 'fight', opens: 400 }), createPage(b, { kind: 'fight' })]
    ada.link.enter({ want: 'any' }); bob.link.enter({ want: 'any' })
    expect(await pass(b, 20_000, () => ada.phase() === 'match')).toBe(true); await pass(b, 2000)
    ada.cut(300)
    // The game goes on and speaks fifteen times a second.
    expect(await pass(b, 20_000, () => ada.link.view.step === 'in')).toBe(true)
    ada.cut(100); await pass(b, 700); expect(ada.link.view.step).toBe('lost')
    ada.from({ t: 'leave' }); expect(ada.link.view).toMatchObject({ step: 'out', out: { is: 'left' } })
  })

  it('gone for good: five tries, then a sentence and a way back', async () => {
    const b = createBench(), ada = createPage(b)
    ada.link.enter({ want: 'friends' })
    await pass(b, 1500)
    ada.cut(1e9)
    expect(await pass(b, 40_000, () => ada.out !== null)).toBe(true)
    expect(ada.out).toEqual({ is: 'stopped', text: 'The connection is gone, so your place is free again.', again: 'Join again' })
  })
})

describe('last one standing', () => {
  it('the places are those of the program: whoever was out first is last', async () => {
    const b = createBench({ seed: 4 }), all = Array.from({ length: 4 }, () => createPage(b, { kind: 'last' }))
    for (const p of all) p.link.enter({ want: 'any' })
    // The first match can begin before all four are there.
    const four = () => all.every((p) => p.link.view.match?.got && p.link.view.match.places?.filter(Boolean).length === 4)
    expect(await pass(b, 1_200_000, four)).toBe(true)
    const places = all[0]!.link.view.match!.places!
    expect(places.filter((p) => p === 1).length).toBeGreaterThanOrEqual(1)
    expect(Math.max(...places.map((p) => p ?? 0))).toBe(4 - places.filter((p) => p === 4).length + 1)
    for (const p of all) expect(p.link.view.match!.places).toEqual(places)
    // What the game is told and what the page shows is one list.
    expect(all[0]!.overs.at(-1)!.places).toEqual(places.map((p) => p ?? 0))
    // And what our site hears says the same.
    const receipt = b.receipt(all[0]!.link.view.match!.id!), end = receipt.seats.toSorted((x, y) => (y.done ?? y.out ?? Infinity) - (x.done ?? x.out ?? Infinity))
    expect(places[end[0]!.seat]).toBe(1)
    expect(places[end.at(-1)!.seat]).toBe(Math.max(...places.map((p) => p ?? 0)))
  })
})

describe('what a game says', () => {
  it('goes on only in the form and the size of the contract, and never faster than allowed', async () => {
    const b = createBench(), ada = createPage(b)
    ada.link.enter({ want: 'friends' })
    await pass(b, 2000)
    const before = ada.sent, junk = (n: number) => new Uint8Array(n).fill(7)
    ada.net(junk(40)); ada.net(new Uint8Array([1])); ada.net(new Uint8Array([2, 99, 99, 9, 9, 1]))
    // Of a size that only a host may send, and somebody waiting alone is one. A larger one is nobody's.
    ada.net(writeUp({ k: 'state', body: junk(LIMITS.state.host) }))
    expect(ada.sent).toBe(before + 1)
    for (let i = 0; i < 500; i++) ada.net(writeUp({ k: 'state', body: junk(20) }))
    expect(ada.sent).toBeLessThanOrEqual(before + LIMITS.state.perSecond + 1)
    const texts = ada.sent
    for (let i = 0; i < 500; i++) ada.from({ t: 'score', score: i })
    expect(ada.sent - texts).toBeLessThanOrEqual(41)
    // Not for the program: a wish of a game for one player, and the answer of the room test.
    await pass(b, 20_000)
    const still = ada.sent
    ada.from({ t: 'together', want: 'any', way: null }); ada.from({ t: 'proof', match: 1, begun: 1, alive: 1, moved: [], heard: 0, refused: 0 })
    expect(ada.sent).toBe(still)
    expect(ada.link.view.step).toBe('in')
  })

  it('a rule belongs to the run of the match that is on, and to none in between', async () => {
    const b = createBench(), [ada, bob] = [createPage(b), createPage(b)]
    ada.link.enter({ want: 'any' }); bob.link.enter({ want: 'any' })
    expect(ada.link.run()).toBeNull()
    await pass(b, 20_000, () => ada.phase() === 'match')
    expect(ada.link.run()).toEqual({ runId: ada.runs[0], sessionId: 'session-1' })
    await pass(b, 60_000, seesEnd(ada, bob))
    expect(ada.link.run()).toBeNull()
    const last = ada.match
    await pass(b, 20_000, () => ada.match > last)
    expect(ada.link.run()?.runId).toBe(ada.runs.at(-1))
    expect(ada.runs.at(-1)).not.toBe(ada.runs[0])
  })
})

describe('what a match was worth', () => {
  it('is asked for again while it is being checked, and told late when the next match has begun', async () => {
    const b = createBench(), late = got({ won: true, prize: 500 })
    // The first match of each is checked for a while.
    let first = ''
    const slow = (match: string, times: number) => { first ||= match; return match === first && times < 6 ? got({ waits: true, why: 'waits' }) : match === first ? late : got() }
    const [ada, bob] = [createPage(b, { got: slow }), createPage(b)]
    ada.link.enter({ want: 'any' }); bob.link.enter({ want: 'any' })
    expect(await pass(b, 60_000, () => ada.link.view.match?.got?.waits === true)).toBe(true)
    const n = ada.link.view.match!.n
    expect(await pass(b, 40_000, () => ada.link.view.match!.n > n)).toBe(true)
    expect(await pass(b, 60_000, () => ada.told.length > 0)).toBe(true)
    expect(ada.told[0]).toEqual({ got: late, current: false })
    // It does not stand at the match that runs now.
    expect(ada.link.view.match!.got).toBeNull()
  })

  it('an answer that never comes promises nothing', async () => {
    const b = createBench(), [ada, bob] = [createPage(b, { worth: () => { throw new ApiFailure('no', 500) } }), createPage(b)]
    ada.link.enter({ want: 'any' }); bob.link.enter({ want: 'any' })
    await pass(b, 20_000, () => ada.phase() === 'match')
    expect(ada.link.view.match!.worth).toBeNull()
  })
})

it('newer facts in the room: the page builds the game again and fetches a ticket that fits', async () => {
  const b = createBench(), ada = createPage(b), next = factsOf('race', { version: 2 })
  ada.link.enter({ want: 'friends' })
  await pass(b, 2000)
  b.site.newer()
  const bob = createPage(b, { facts: next })
  bob.link.enter({ want: 'friends', code: ada.link.view.code! })
  ada.facts = next
  await pass(b, 4000)
  expect(ada.link.view.frame!.facts.version).toBe(2)
  expect(ada.frames).toBe(2)
  ada.link.start()
  expect(await pass(b, 60_000, seesEnd(ada, bob))).toBe(true)
  expect(ada.overs[0]!.digest).toBe(bob.overs[0]!.digest)
})

it('reads a ticket and an address without trusting them', () => {
  const b = createBench(), t = b.site.ticket(factsOf('race'))
  expect(readTicket(b.site.seal(t))).toEqual({ id: t.id, facts: t.facts })
  for (const wrong of ['', '.', 'x.y', btoa('null'), btoa('{"id":3}')]) expect(readTicket(wrong)).toBeNull()
  expect(socketUrl('http://localhost:3400')).toBe('ws://localhost:3400/rooms')
  expect(socketUrl('https://rooms.example.com/')).toBe('wss://rooms.example.com/rooms')
  expect(socketUrl('wss://example.com/rooms')).toBe('wss://example.com/rooms')
})
