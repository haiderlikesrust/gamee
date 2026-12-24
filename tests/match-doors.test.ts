import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { ROOMS } from './match-real'
import { matchWorld, pot } from './match-prize-cases'
import { UNIT, wallet } from './kit'
import type { MakeGame } from '../rooms/kit/games'
import { createPlayer } from '../rooms/kit/player'
import { realTime } from '../rooms/kit/time'
import { toProgram } from '../rooms/kit/wire'
import { macOf } from '../rooms/key'
import { startProgram, type Program } from '../rooms/server'
import { KNOWN, settle, type ManifestMatch, type MatchDraft } from '../src/lib/match'
import { openTicket, ROOM_ERRORS, type MatchGot, type MatchWorth, type RoomEntry, type RoomLook, type Together } from '../src/lib/rooms'
import type { GameDetail as Detail, Settings } from '../src/lib/types'
import { freePort } from './port'

// The four routes of a match and what the page of a game says about others, with the real program of rooms/ on this
// computer: tickets over HTTP, players over real sockets, and at the end the coins in the wallet. The clock is the real one.

const PORT = await freePort(), URL_ = `http://127.0.0.1:${PORT}`, SITE = 'http://localhost:3101', realFetch = globalThis.fetch
const k = await matchWorld('match-doors', () => ({ reset() {} }) as never, { ROOMS_URL: URL_ })
const E = await import('../src/lib/server/env'), here = await import('../src/lib/server/here'), rooms = await import('../src/lib/server/rooms'), { sessionCookie } = await import('../src/lib/server/auth'), play = await import('../src/lib/server/play')
const { POST: enter } = await import('../src/app/api/games/[slug]/rooms/route'), { POST: start } = await import('../src/app/api/games/[slug]/rooms/start/route')
const { POST: over } = await import('../src/app/api/games/[slug]/rooms/over/route'), { POST: look } = await import('../src/app/api/games/[slug]/rooms/look/route')
const { POST: runRoute } = await import('../src/app/api/games/[slug]/run/route'), { GET: detail } = await import('../src/app/api/games/[slug]/route')
const mac = macOf(E.programKey())
let program: Program
beforeAll(async () => {
  vi.useRealTimers()
  // Nothing but that one port on this computer.
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => { if (!String(url).startsWith(`${URL_}/`)) throw new Error('offline'); return realFetch(url, init) })
  program = await startProgram({ key: E.programKey(), origins: [SITE], port: PORT })
})
afterAll(async () => { const t = setInterval(() => program.lobby.matches([...program.lobby.known()], performance.now()), 20); await program.stop(0); clearInterval(t) })
beforeEach(() => { k.run('DELETE FROM runs WHERE id NOT IN (SELECT run_id FROM seats)') })

type GameDetail = Omit<Detail, 'status'>
interface Person { w?: string | null; from: string }
let n = 0
const person = (w: string | null = null): Person => ({ w, from: `60.0.${n >> 8}.${n++ & 255}` })
type Route = typeof enter
async function ask<T>(route: Route, game: string, who: Person, body?: unknown): Promise<T & { status: number; error?: string; code?: string }> {
  const headers: Record<string, string> = { origin: SITE, 'content-type': 'application/json', 'x-forwarded-for': who.from, ...(who.w ? { cookie: sessionCookie(who.w) } : {}) }
  const r = await route(new Request(`${SITE}/api/games/${game}`, { method: body === undefined ? 'GET' : 'POST', headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), { params: Promise.resolve({ slug: k.row(game).slug }) })
  return { ...(await r.json() as T & { error?: string; code?: string }), status: r.status }
}
const goIn = (game: string, who: Person, body: Record<string, unknown> = { want: 'any' }) => ask<RoomEntry & { nobody?: true }>(enter, game, who, body)
const opened = (t: RoomEntry) => openTicket(t.ticket, mac, Date.now())!
const set = (game: string, t: Together | undefined) => k.run('UPDATE games SET settings = ? WHERE id = ?', JSON.stringify({ ...(JSON.parse(k.row(game).settings) as Settings), together: t }), game)
async function shared(t: Together = { way: 'versus', as: 'last' }, economy = pot(), tested: string | null = 'works') {
  const g = await k.game(economy)
  k.publish(g.id, { rooms: ROOMS }); set(g.id, t)
  k.run('UPDATE versions SET rooms = ? WHERE game_id = ? AND n = ?', tested, g.id, k.row(g.id).version_n!)
  return g.id
}
/** Somebody plays alone right now. */
async function alone(game: string) {
  const s = await play.startSession(k.row(game), null, person().from)
  await play.startRun(k.row(game), s.sessionId, null)
}
/** A page: it goes in, and carries its ticket to the program. */
async function plays(game: string, who: Person, body: Record<string, unknown>, make: MakeGame = quiet) {
  const got = await goIn(game, who, body)
  expect(got).toMatchObject({ url: `ws://127.0.0.1:${PORT}/rooms` })
  let ticket: string | null = got.ticket
  const me = createPlayer({ time: realTime, connect: toProgram(got.url, SITE, realTime, { ping: 0 }, n), ticket: () => { const t = ticket; ticket = null; return t }, game: make, loads: 50 })
  me.enter(opened(got).room)
  return Object.assign(me, { got, who, sessionId: got.session.sessionId })
}
const quiet: MakeGame = () => ({ on() {}, seen() {}, digest: () => '', state: () => new Uint8Array(4), score: () => 5, places: () => null, think() {} })
const falls = (at: number): MakeGame => (s) => { let said = false; return { ...quiet(s), think(clock, hands) { if (clock >= at && !said) { said = true; hands.done() } } } }
async function until(what: () => boolean, most = 20_000) { for (const end = performance.now() + most; !what();) { if (performance.now() > end) throw new Error('It never happened'); await new Promise((r) => setTimeout(r, 10)) } }

describe('who gets in', () => {
  test('nobody when the creator wants one player, the check found a fault, or the game cannot do it', async () => {
    const off = await shared({ way: 'alone' })
    expect(await goIn(off, person())).toMatchObject({ status: 409, code: 'room_off', error: ROOM_ERRORS.room_off })
    set(off, undefined); expect(await goIn(off, person())).toMatchObject({ status: 409, code: 'room_off' })
    expect(await goIn(await shared(undefined, undefined, 'broken'), person())).toMatchObject({ status: 409, code: 'room_rests', error: ROOM_ERRORS.room_rests })
    const none = await k.game(); set(none.id, { way: 'both' })
    expect(await goIn(none.id, person())).toMatchObject({ status: 409, code: 'room_off' })
    for (const id of [off, none.id]) expect(k.all('SELECT 1 FROM sessions WHERE game_id = ? AND room <> 0', id)).toEqual([])
  })
  test('nobody else is here: he plays alone and nothing is made. Somebody plays alone right now: he goes in', async () => {
    const g = await shared(), me = person()
    expect(await goIn(g, me)).toEqual({ status: 200, nobody: true })
    expect(k.all('SELECT 1 FROM sessions WHERE game_id = ?', g)).toEqual([])
    await alone(g)
    expect(opened(await goIn(g, me))).toMatchObject({ met: 'open', room: null, way: 'versus', game: g })
  })
  test('he himself is nobody else, signed in or not, and with two windows', async () => {
    const g = await shared(), w = wallet(), guest = person(), signed = person(w)
    for (const p of [guest, signed]) { const s = await play.startSession(k.row(g), p.w ?? null, p.from); await play.startRun(k.row(g), s.sessionId, p.w ?? null) }
    const see = async (p: Person) => (await ask<GameDetail>(detail as Route, g, p)).here
    expect([await see(guest), await see(signed), await see(person()), await see({ w, from: person().from })]).toEqual([1, 1, 2, 1])
    // Half an hour later that is no longer now.
    k.run('UPDATE runs SET started_at = started_at - 1900000 WHERE game_id = ?', g)
    expect(await see(person())).toBe(0)
  })
})

test('two press the button in the same second: the second one finds the first, although the program has not seen him yet', async () => {
  const g = await shared(), ann = person(), bob = person(wallet())
  await alone(g); expect((await goIn(g, ann)).ticket).toBeTruthy()
  k.run('UPDATE runs SET ended_at = 1 WHERE game_id = ? AND session_id IN (SELECT id FROM sessions WHERE room = 0)', g)
  expect((await goIn(g, bob)).ticket).toBeTruthy(); expect((await goIn(g, ann)).ticket).toBeTruthy()
  // Neither of them came: after a moment nobody is here.
  const real = Date.now.bind(Date), clock = vi.spyOn(Date, 'now').mockImplementation(() => real() + 11_000)
  expect(await goIn(g, person())).toEqual({ status: 200, nobody: true })
  clock.mockRestore()
})

describe('the ticket', () => {
  test('says nothing about the person, is the same person in this game only, and carries the facts of the match', async () => {
    const [g, h] = [await shared({ way: 'both', most: 4 }), await shared()], w = wallet(); await alone(g); await alone(h)
    const got = await goIn(g, person(w), { want: 'any', way: 'team' }), t = opened(got), text = Buffer.from(got.ticket.split('.')[0]!, 'base64url').toString()
    for (const secret of [w, w.slice(0, 8), got.session.sessionId, k.row(g).creator, k.row(g).treasury]) expect(text).not.toContain(secret)
    expect(t).toMatchObject({ way: 'team', facts: { version: 2, ways: [{ way: 'team', as: null, most: 4, side: 1, bots: true }, { way: 'versus', as: 'last', most: 4 }] } })
    expect(text).not.toContain('Up to')
    expect(opened(await goIn(g, person(w))).p).toBe(t.p); expect(opened(await goIn(h, person(w))).p).not.toBe(t.p); expect(opened(await goIn(g, person(wallet()))).p).not.toBe(t.p)
    expect(t.a).not.toContain('60.0')
    // The run of the ticket is one of a match, and nobody else has it.
    expect(k.get('SELECT s.room, r.wallet FROM runs r JOIN sessions s ON s.id = r.session_id WHERE r.id = ?', t.id)).toEqual({ room: 1, wallet: w })
  })
  test('the next match goes on in the same session with another run, but not after a new version, and never with somebody else\'s', async () => {
    const g = await shared(), w = wallet(), me = person(w); await alone(g)
    const one = await goIn(g, me), sessionId = one.session.sessionId, two = await goIn(g, me, { want: 'any', sessionId })
    expect(two.session.sessionId).toBe(sessionId); expect(opened(two).id).not.toBe(opened(one).id)
    expect((await goIn(g, person(wallet()), { want: 'any', sessionId })).session.sessionId).not.toBe(sessionId)
    expect((await goIn(g, me, { want: 'friends', sessionId })).session.sessionId).not.toBe(sessionId)
    k.publish(g, { rooms: ROOMS }); k.run(`UPDATE versions SET rooms = 'works' WHERE game_id = ? AND n = 3`, g)
    const three = await goIn(g, me, { want: 'any', sessionId })
    expect(three.session.sessionId).not.toBe(sessionId); expect(opened(three).facts.version).toBe(3)
  })
})

test('whoever signs in between two matches, or plays on after a new version, is still the same person on his seat', async () => {
  const g = await shared(), guest = person(), w = wallet(), signed = { ...guest, w }; await alone(g)
  const one = await goIn(g, guest), sat = opened(one).p, id = (x: typeof one) => ({ want: 'any' as const, sessionId: x.session.sessionId })
  const two = await goIn(g, signed, id(one)), three = await goIn(g, signed, id(two))
  expect(k.get('SELECT wallet FROM sessions WHERE id = ?', two.session.sessionId)).toEqual({ wallet: w })
  expect([opened(two).p, opened(three).p]).toEqual([sat, sat])
  k.publish(g, { rooms: ROOMS }); k.run(`UPDATE versions SET rooms = 'works' WHERE game_id = ? AND n = 3`, g)
  const four = await goIn(g, signed, id(three)); expect(four.session.sessionId).not.toBe(three.session.sessionId); expect(opened(four).p).toBe(sat)
  // A session of somebody else is no seat of his. In another window he is the same person, so the newer window gets the seat.
  const other = await goIn(g, person(wallet()), id(four)); expect(opened(other).p).not.toBe(sat)
  expect(opened(await goIn(g, signed)).p).toBe(sat)
})

test('a guest who signs in with a wallet that sits in another window is that person, so nobody has two seats', async () => {
  const g = await shared(), w = wallet(), at = person(w); await alone(g)
  const seat = opened(await goIn(g, at)).p, guest = { ...at, w: null }, one = await goIn(g, guest); expect(opened(one).p).not.toBe(seat)
  expect(opened(await goIn(g, at, { want: 'any', sessionId: one.session.sessionId })).p).toBe(seat)
})

describe('friends', () => {
  test('one makes a room, the other one sees who is in it and comes with the code, however he writes it', async () => {
    const g = await shared(), ann = await plays(g, person(), { want: 'friends' }), code = opened(ann.got).room!
    expect(opened(ann.got).met).toBe('link'); expect(rooms.isFriendsCode(g, code)).toBe(true)
    await until(() => ann.room?.people.length === 1)
    expect(await ask<RoomLook>(look, g, person(), { code: code.toLowerCase() })).toMatchObject({ status: 200, people: 1, way: 'versus', phase: 'waiting', names: [expect.any(String)] })
    // "any" with a code of friends is a link too: whoever opens it wants to play with them.
    const bob = await plays(g, person(), { want: 'any', code })
    expect(opened(bob.got)).toMatchObject({ met: 'link', room: code })
    await until(() => ann.room?.people.length === 2)
    ann.close(); bob.close()
  })
  test('a code that is cut off, misspelt or from another game opens nothing, and looking there says so', async () => {
    const [g, h] = [await shared(), await shared()], code = rooms.newFriendsCode(g), other = (c: string) => (c === '2' ? '3' : '2')
    for (const bad of [code.slice(0, 7), code.slice(0, -1) + other(code.at(-1)!), other(code[0]!) + code.slice(1)]) {
      for (const r of [await goIn(g, person(), { want: 'friends', code: bad }), await ask(look, g, person(), { code: bad })]) expect(r).toMatchObject({ status: 400 })
    }
    expect(await goIn(h, person(), { want: 'friends', code })).toMatchObject({ status: 400, code: 'room_code', error: ROOM_ERRORS.room_code })
    expect(k.all('SELECT 1 FROM sessions WHERE room <> 0 AND game_id IN (?, ?)', g, h)).toEqual([])
    // Nobody guesses a room of friends: ten thousand tries, and hardly one is a code at all.
    let hits = 0
    for (let i = 0; i < 10_000; i++) if (rooms.isFriendsCode(g, rooms.newFriendsCode(h))) hits++
    expect(hits).toBeLessThan(5)
  })
})

describe('in a way to play that the creator has shaped', () => {
  const { match } = JSON.parse(readFileSync(path.join(import.meta.dirname, '../games/templates/fps/manifest.json'), 'utf8')) as { match: ManifestMatch }
  const make = (d: MatchDraft) => settle(d, match.most).format
  const DUOS = make({ id: 'duos', name: 'Duos', sides: { as: 'equal', of: 2 }, goal: { is: 'last' }, people: { least: 2, most: 8 }, fill: 0 }), FREE = make({ ...KNOWN['free-for-all'], id: 'free', name: 'Free for all' })
  const shaped = async () => { const g = await shared(); k.publish(g, { rooms: ROOMS, match }); k.run("UPDATE versions SET rooms = 'works' WHERE game_id = ?", g); k.run('UPDATE games SET settings = ? WHERE id = ?', JSON.stringify({ ...(JSON.parse(k.row(g).settings) as Settings), together: { way: 'versus' }, match: { formats: [DUOS, FREE] } }), g); return g }
  test('the ticket says which one he wants, and nothing that this game does not have', async () => {
    const g = await shaped()
    await alone(g)
    const t = opened(await goIn(g, person(), { want: 'any', format: 'free' }))
    expect(t.wants).toBe('free'); expect(t.facts.formats!.map((f) => f.id)).toEqual(['duos', 'free']); expect(t.party).toBeNull()
    // Somebody writes his own request: a format nobody has made, and a party with a code he has thought up.
    const made = opened(await goIn(g, person(), { want: 'any', format: 'giants', party: 'ABCDEFGH23' }))
    expect([made.wants, made.party]).toEqual([null, null])
  })
  test('a party is a room of friends of this game, with it they get in although nobody else is there, and they stand on one side', async () => {
    const g = await shaped(), code = rooms.newFriendsCode(g), other = rooms.newFriendsCode(await shaped())
    expect(await goIn(g, person(), { want: 'any', format: 'duos', party: other })).toEqual({ status: 200, nobody: true })
    const ann = await plays(g, person(), { want: 'any', format: 'duos', party: code }), bob = await plays(g, person(), { want: 'any', format: 'duos', party: code })
    // Strangers never see the code: it only stands in the tickets of the two.
    expect([opened(ann.got).party, opened(bob.got).party, opened(ann.got).met, opened(ann.got).room]).toEqual([code, code, 'open', null])
    const eve = await plays(g, person(), { want: 'any', format: 'duos' }), dan = await plays(g, person(), { want: 'any', format: 'duos' })
    expect([opened(eve.got).party, opened(dan.got).party]).toEqual([null, null])
    await until(() => ann.room?.people.length === 4 && ann.room.people.every((p) => p.side !== undefined))
    const side = (who: typeof ann) => ann.room!.people.find((p) => p.seat === who.room!.seat)!.side
    expect(ann.room!.format).toBe('duos')
    expect(side(ann)).toBe(side(bob)); expect(side(eve)).toBe(side(dan)); expect(side(ann)).not.toBe(side(eve))
    expect(JSON.stringify(eve.room)).not.toContain(code)
    for (const p of [ann, bob, eve, dan]) p.close()
  })
})

test('a session with others cannot end a run by itself, use things up or ask for a rule in the way of runs alone', async () => {
  const g = await shared(), w = wallet(), me = person(w); await alone(g)
  const got = await goIn(g, me), sessionId = got.session.sessionId, runId = opened(got).id
  for (const body of [{ action: 'start', sessionId }, { action: 'end', sessionId, runId, score: 900 }, { action: 'use', sessionId, runId, itemId: 'medkit' }]) {
    expect(await ask(runRoute as Route, g, me, body), body.action).toMatchObject({ status: 409, code: 'in_a_match' })
  }
  expect(k.get('SELECT accepted, ended_at FROM runs WHERE id = ?', runId)).toEqual({ accepted: 0, ended_at: null })
})

test('a stranger to a match hears nothing about it, and a made-up one costs nothing', async () => {
  const g = await shared(), me = person(wallet()); await alone(g)
  const { session: { sessionId } } = await goIn(g, me), match = 'A'.repeat(24)
  for (const route of [start, over]) expect(await ask(route, g, me, { match, sessionId: 'nobody' })).toMatchObject({ status: 404 })
  expect(await ask<MatchWorth>(start, g, me, { match, sessionId })).toMatchObject({ status: 200, prize: 0, why: 'late' })
  expect(await ask<MatchGot>(over, g, me, { match, sessionId })).toMatchObject({ status: 200, prize: 0, waits: false })
  expect(k.all('SELECT 1 FROM matches WHERE game_id = ?', g)).toEqual([])
})

test('from the button to the coins: two strangers, "last", the prize in the countdown and in the wallet afterwards', { timeout: 90_000 }, async () => {
  const [ann, bob] = [wallet(), wallet()], w = await k.world(0, pot(), 30), g = w.id
  for (const p of [ann, bob]) await k.trade(g, p, 'buy', 500_000_000n)
  k.publish(g, { rooms: ROOMS }); set(g, { way: 'versus', as: 'last' }); k.run(`UPDATE versions SET rooms = 'works' WHERE game_id = ?`, g)
  await here.lookAround(0); await alone(g)
  const shown = await ask<GameDetail>(detail as Route, g, person(ann))
  expect(shown).toMatchObject({ here: 1, playWith: 8, together: { rests: null, ways: [{ way: 'versus', as: 'last' }] } }); expect(shown.winNow!.most).toBeGreaterThan(0)
  const a = await plays(g, person(ann), { want: 'any' }, falls(36_000)), b = await plays(g, person(bob), { want: 'any' })
  await until(() => [a, b].every((x) => x.asks.some((q) => q.what === 'start')))
  const match = a.asks.find((q) => q.what === 'start')!.match
  // He falls well after the 30 seconds a match needs: the program does not count the time in which this computer stood still.
  // Both pages ask at the same moment, twice.
  const [wa, wb] = await Promise.all([a, b, a, b].map((x) => ask<MatchWorth>(start, g, x.who, { match, sessionId: x.sessionId })))
  expect(wa).toMatchObject({ counts: 'all', why: null }); expect(wb!.prize).toBeGreaterThan(0); expect(wb!.prize).toBeLessThanOrEqual(shown.winNow!.most)
  await here.lookAround(0)
  expect(await ask<GameDetail>(detail as Route, g, person())).toMatchObject({ inRooms: 2, here: 3 })
  await until(() => [a, b].every((x) => x.asks.some((q) => q.what === 'end' && q.match === match)), 60_000)
  const had = await k.held(bob, g), [ga] = await Promise.all([a, b, b].map((x) => ask<MatchGot>(over, g, x.who, { match, sessionId: x.sessionId })))
  expect(ga, JSON.stringify([ga, k.all('SELECT why, receipt FROM matches')])).toMatchObject({ won: false, place: 2, prize: 0 })
  await k.worker(g)
  expect(await ask<MatchGot>(over, g, b.who, { match, sessionId: b.sessionId })).toMatchObject({ waits: false, won: true, place: 1, prize: wb!.prize, why: null })
  expect(await k.held(bob, g)).toBe(had + BigInt(wb!.prize) * UNIT)
  // Nobody hears about another one: the session of Ann says what Ann has.
  expect(await ask<MatchGot>(over, g, b.who, { match, sessionId: a.sessionId })).toMatchObject({ won: false })
  a.close(); b.close()
  await k.walletFits(g)
})

test('the program is gone: the page says so, nobody waits for it, and no run is made', async () => {
  const g = await shared(); await alone(g)
  await here.lookAround(0)
  const t = setInterval(() => program.lobby.matches([...program.lobby.known()], performance.now()), 20); await program.stop(0); clearInterval(t)
  const seen = Date.now(), clock = vi.spyOn(Date, 'now').mockImplementation(() => seen + 40_000 + Math.floor(performance.now() % 1000))
  const before = performance.now(), row = await ask<GameDetail>(detail as Route, g, person())
  expect(performance.now() - before).toBeLessThan(3000)
  expect(row).toMatchObject({ together: { ways: [], rests: 'away' }, playWith: null, inRooms: 0, here: 0, winNow: null })
  expect(await goIn(g, person(), { want: 'friends' })).toMatchObject({ status: 503, code: 'room_down', error: ROOM_ERRORS.room_down })
  expect(k.all('SELECT 1 FROM sessions WHERE room <> 0 AND game_id = ?', g)).toEqual([])
  clock.mockRestore()
})
