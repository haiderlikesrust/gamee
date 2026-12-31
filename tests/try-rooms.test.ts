import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeEach, describe, expect, test } from 'vitest'
import { fits, queuesOf } from '../src/lib/match'
import { LIMITS, openTicket, type RoomEntryBody, type Ticket } from '../src/lib/rooms'
import { buildNumber, tryRoomFrame, tryRoomGame, tryRoomPath, type TryHere } from '../src/lib/try-rooms'
import { readRoomHash } from '../src/lib/rooms'
import { ENGINE_FILES, type Manifest } from '../src/lib/types'
import { matchWorld, pot } from './match-prize-cases'
import { ROOMS_URL } from './match-real'
import { freshAddress, pretendStage } from './match-stage'
import { createPage, type PageOptions } from './together-kit'
import { whole } from './together-whole'

// The free games of /try played together, from end to end: the real link of the page, the real site with its database, and the
// real rooms. What counts most here is what does NOT happen: a whole match leaves the database exactly as it was, and
// nothing that belongs to it can be used in the game of a real coin.

const k = await matchWorld('try-rooms', pretendStage, { ROOMS_URL }), W = await whole(k, k.M)
const T = await import('../src/lib/server/try-rooms'), { tryGame, serveTry, baseGame } = await import('../src/lib/server/try'), { tryWays } = await import('../src/lib/server/try-ways'), { templatesOnDisk } = await import('../src/lib/server/ai/templates')
const C = await import('../src/lib/server/chat-reports'), H = await import('../src/lib/server/here'), R = W.R
const enterRoute = (await import('../src/app/api/try/[kind]/rooms/route')).POST, lookRoute = (await import('../src/app/api/try/[kind]/rooms/look/route')).POST, listRoute = (await import('../src/app/api/try/[kind]/rooms/lobbies/route')).GET, reportRoute = (await import('../src/app/api/try/[kind]/rooms/report/route')).POST
const coin = { rooms: (await import('../src/app/api/games/[slug]/rooms/route')).POST, look: (await import('../src/app/api/games/[slug]/rooms/look/route')).POST, lobbies: (await import('../src/app/api/games/[slug]/rooms/lobbies/route')).GET, start: (await import('../src/app/api/games/[slug]/rooms/start/route')).POST, over: (await import('../src/app/api/games/[slug]/rooms/over/route')).POST, report: (await import('../src/app/api/games/[slug]/rooms/report/route')).POST }
// A game is only offered when the engine of its look was built, and none runs here. So all twelve are in a folder of their own, with empty engines.
const repo = process.cwd(), root = mkdtempSync(path.join(tmpdir(), 'ploot-tryrooms-'))
cpSync(path.join(repo, 'games'), path.join(root, 'games'), { recursive: true }); mkdirSync(path.join(root, 'public/engine/v1'), { recursive: true }); for (const f of Object.values(ENGINE_FILES)) writeFileSync(path.join(root, 'public/engine/v1', f), '')
process.chdir(root); afterAll(() => { process.chdir(repo); rmSync(root, { recursive: true, force: true }) })
const O = 'http://localhost:3101', kinds = templatesOnDisk().filter((id) => id !== 'gunrace' && id !== 'hunt'), folder = path.join(k.DATA, 'chat'), files = () => (existsSync(folder) ? readdirSync(folder).sort() : [])

/** The first visitor of a day makes the site write a key for it. Not here: so it has to be missing before and after. */
const newDay = () => k.run(`DELETE FROM kv WHERE key = 'visitor.key'`)
/** Every row of every table. */
const tables = k.all<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'table'`).map((t) => t.name)
const books = () => Object.fromEntries(tables.map((t) => [t, JSON.stringify(k.all(`SELECT * FROM "${t}"`), (_, v: unknown) => (typeof v === 'bigint' ? String(v) : v))]))
const code = (p: Promise<unknown>) => p.then(() => 'taken', (e: { code?: string }) => e.code)
async function ask(fn: (req: Request, c: never) => Promise<Response>, params: Record<string, string>, body?: object, from = '30.0.0.1') {
  const res = await fn(new Request(`${O}/x`, { method: body ? 'POST' : 'GET', headers: { origin: O, 'x-forwarded-for': from, 'content-type': 'application/json' }, body: body && JSON.stringify(body) }), { params: Promise.resolve(params) } as never)
  return { status: res.status, headers: res.headers, body: await res.json() as Record<string, unknown> }
}
/** The page of a base game, as it has to be: everything about money it says itself. */
function page(kind: string, o: PageOptions & { from?: string } = {}) {
  const at = o.from ?? freshAddress()
  return createPage(W.b, { kind: 'race', thinks: 120, ...o, ours: {
    enter: (body) => T.enterTry(kind, body, at), worth: async () => ({ counts: 'none', prize: 0, why: null }), got: async () => ({ waits: false, place: null, won: false, prize: 0, lines: [], why: null }), report: (id) => T.reportTry(kind, id),
  } })
}
const ticketOf = async (kind: string, body: RoomEntryBody, from = freshAddress()) => { const e = await T.enterTry(kind, body, from); return { ...e, t: openTicket(e.ticket, W.b.mac, Date.now())! } }
const inside = (...ps: ReturnType<typeof page>[]) => W.pass(5000, () => ps.every((p) => p.link.view.step === 'in'))
beforeEach(async () => { W.restart(); W.down(false); await W.pass(2500); await H.lookAround(0) })

describe('the ways of every base game', () => {
  const COUNT: Record<string, number> = { bikerace: 1, blocks: 5, boatrace: 1, carball: 5, cards: 1, dash: 3, football: 5, fps: 5, motorsport: 1, planerace: 1, puzzle: 1, racer: 1, royale: 3, runner: 3, slasher: 5, towers: 1 }
  test('all but the armed race and the hunt can be played together, and all of theirs work in the game that is there now', async () => {
    // They are for one player only, and their page offers nothing else.
    for (const id of ['gunrace', 'hunt']) expect((await tryGame(id))!.together).toBeNull()
    expect(kinds.toSorted()).toEqual(Object.keys(COUNT))
    for (const kind of kinds) {
      const m = JSON.parse(readFileSync(`games/templates/${kind}/manifest.json`, 'utf8')) as Manifest, w = tryWays(kind, m)!
      expect(w.ways, kind).toHaveLength(COUNT[kind]!); expect(w.facts.formats?.length ?? 0).toBe(kind === 'towers' ? 0 : COUNT[kind])
      for (const f of w.facts.formats ?? []) expect(fits(f, m.match!), `${kind} ${f.id}`).toMatchObject({ can: 'now' })
      expect(new Set(w.ways.map((x) => x.name ?? x.way)).size).toBe(w.ways.length); expect(queuesOf(w.facts.formats ?? []).flat()).toHaveLength(w.facts.formats?.length ?? 0)
      expect(JSON.stringify(w.ways)).not.toMatch(/prize|coin|points":true|\bSOL\b/i)
      const g = (await tryGame(kind))!; expect(g.together).toEqual(w.ways); expect(g.src).toBe(tryRoomFrame(kind, g.version).split('?')[0])
      // The ticket is read by the program, and no longer than it may be, with a friends' code and everything in it.
      const { ticket, t } = await ticketOf(kind, { want: 'any', format: w.ways.at(-1)!.format }); expect(t.game).toBe(`try:${kind}`); expect(ticket.length).toBeLessThan(LIMITS.text * 0.6); expect(t.facts.version).toBe(g.version)
    }
  }, 180_000)
  test('a way that a changed game cannot do any more is left out, and a new game without a list of ours shows its own', () => {
    const m = JSON.parse(readFileSync('games/templates/fps/manifest.json', 'utf8')) as Manifest
    expect(tryWays('fps', { rooms: m.rooms, match: { ...m.match!, goals: m.match!.goals.filter((g) => g.is !== 'first') } })!.ways.map((w) => w.format)).toEqual(['team', 'battle-royale', 'free-for-all', 'squads'])
    expect(tryWays('hunt', m)!.ways.length).toBeGreaterThan(0); expect(tryWays('constructor', m)!.ways).toEqual(tryWays('hunt', { ...m })!.ways); expect(tryWays('fps', { rooms: [] })).toBeNull()
  })
  test('whoever is alone can start every one of them, with computers where the game has them', async () => {
    for (const kind of kinds) for (const w of (await tryGame(kind))!.together!) {
      const ada = page(kind); ada.link.enter({ want: 'open', way: w.way, ...(w.format && { format: w.format }) }); expect(await inside(ada), kind).toBe(true); await W.pass(2000); expect(ada.phase()).toBe('waiting')
      ada.link.start(); expect(await W.pass(4000, () => ada.phase() === 'match'), `${kind} ${w.name ?? w.way}`).toBe(true); expect(ada.link.view.room!.bots).toBe(w.bots); if (w.format) expect(ada.link.view.room!.format).toBe(w.format)
      ada.link.leave(); W.restart()
    }
  }, 120_000)
})

describe('a whole match', () => {
  test('two windows without anything meet, play twice, write and report, and not one row in the database is another one', async () => {
    const g = await k.world(2, pot()); W.open(g.id, 'race'); newDay(); const before = books(), had = files()
    const [ada, bob] = [page('racer'), page('racer')]
    ada.link.enter({ want: 'open' }); expect(await inside(ada)).toBe(true); bob.link.enter({ want: 'open' }); expect(await inside(bob)).toBe(true); expect(bob.link.view.code).toBe(ada.link.view.code)
    ada.link.chat('all', 'hello there'); await W.pass(500); bob.link.report(bob.link.view.talk.lines[0]!.n); await W.pass(500)
    for (const n of [1, 2]) { expect(await W.pass(60_000, () => ada.link.view.match?.n === n && ada.phase() === 'match'), `match ${n}`).toBe(true); expect(await W.pass(200_000, () => [ada, bob].every((p) => p.link.view.match!.got !== null && p.overs.length === n)), `end ${n}`).toBe(true) }
    expect(ada.overs.map((o) => o.digest)).toEqual(bob.overs.map((o) => o.digest)); expect(new Set([...ada.runs, ...bob.runs]).size).toBe(ada.runs.length + bob.runs.length); expect(ada.runs.length).toBeGreaterThan(1)
    // The worker looks for matches too, and finds nothing.
    await k.M.watchMatches(); const after = books(); for (const t of tables) expect(after[t], t).toBe(before[t])
    for (const t of ['sessions', 'runs', 'matches', 'rewards', 'ledger']) expect(tables).toContain(t)
    expect(files().filter((f) => !had.includes(f))).toEqual([expect.stringMatching(/^\d{13}-try_[\w-]{24}\.json$/)])
  })
  test('through the routes: 50 entries, the card, the list and wrong questions leave no row either', async () => {
    const mint = k.row((await k.world(1)).id).mint!; newDay(); const before = books()
    const first = await ask(enterRoute, { kind: 'racer' }, { want: 'friends' }); expect(first.status).toBe(200); expect(first.headers.get('cache-control')).toMatch(/no-store/); expect(first.headers.get('set-cookie')).toBeNull()
    const t = openTicket(first.body.ticket as string, W.b.mac, Date.now())!; expect(t.met).toBe('link')
    for (let i = 0; i < 50; i++) expect((await ask(enterRoute, { kind: 'racer' }, { want: 'any', sessionId: 'x'.repeat(i % 40) })).status).toBe(200)
    expect(await ask(lookRoute, { kind: 'racer' }, { code: t.room! })).toMatchObject({ status: 200, body: { people: 0 } })
    expect(await ask(listRoute, { kind: 'racer' })).toMatchObject({ status: 200, body: { on: true, here: 0 } })
    expect(await ask(reportRoute, { kind: 'racer' }, { id: 'x'.repeat(24), sessionId: '' })).toMatchObject({ status: 404, body: { code: 'no_report' } })
    for (const kind of ['nope', '', '..', 'constructor', '__proto__', 'try:racer', mint]) for (const [fn, body] of [[enterRoute, { want: 'any' }], [lookRoute, { code: t.room! }], [listRoute], [reportRoute, { id: 'x'.repeat(24), sessionId: '' }]] as const) {
      expect(await ask(fn, { kind }, body, freshAddress()), kind).toMatchObject({ status: 404, body: { code: 'not_found' } })
    }
    const after = books(); for (const t of tables) expect(after[t], t).toBe(before[t])
  })
})

describe('nothing of it is good for a coin, and the other way round', () => {
  test('the number of a try match, its session and its code open nothing in the game of a coin', async () => {
    const g = await k.world(3, pot()); W.open(g.id, 'race'); const row = k.row(g.id)
    const free = [page('racer'), page('racer')], mine = W.page(g.id, { w: g.ws[0]!, kind: 'race' })
    free[0]!.link.enter({ want: 'friends' }); await inside(free[0]!); free[1]!.link.enter({ want: 'friends', code: free[0]!.link.view.code! }); await inside(free[1]!); mine.link.enter({ want: 'open' }); await inside(mine)
    expect(free[1]!.link.view.code).toBe(free[0]!.link.view.code); free.forEach((p) => p.link.start()); expect(await W.pass(60_000, () => free[0]!.link.view.match?.id != null)).toBe(true)
    const match = free[0]!.link.view.match!.id!, session = mine.link.view.session!.sessionId, theirs = free[0]!.link.view.session!.sessionId, before = books()
    // Somebody who really plays this coin's game with others asks for a win in the try match.
    for (let i = 0; i < 3; i++) { expect(await R.worthFor(row, match, session)).toMatchObject({ prize: 0 }); expect(await R.gotFrom(row, match, session)).toMatchObject({ won: false, prize: 0, why: 'broke' }); await W.pass(60_000) }
    expect(k.all('SELECT 1 FROM matches WHERE id = ?', match)).toEqual([]); expect(k.all(`SELECT 1 FROM matches WHERE game_id LIKE 'try%'`)).toEqual([])
    expect(await code(R.worthFor(row, match, theirs))).toBe('no_session'); expect(await code(R.gotFrom(row, match, theirs))).toBe('no_session'); expect(await code(R.reportFrom(row, 'x'.repeat(24), theirs))).toBe('no_session')
    for (const t of ['rewards', 'ledger', 'matches', 'rounds']) expect(books()[t], t).toBe(before[t])
    const c = free[0]!.link.view.code!; expect(await code(R.lookInto(row, c))).toBe('room_code'); expect(await code(R.enterRoom(row, { want: 'friends', code: c }, null, freshAddress()))).toBe('room_code')
  })
  test('a name like try:racer is no game on any route of a coin', async () => {
    const id = 'x'.repeat(24)
    for (const slug of ['try:racer', 'racer', 'try%3Aracer']) for (const [fn, body] of [[coin.rooms, { want: 'any' }], [coin.look, { code: 'ABCDEFGHJK' }], [coin.lobbies], [coin.start, { match: id, sessionId: id }], [coin.over, { match: id, sessionId: id }], [coin.report, { id, sessionId: id }]] as const) expect((await ask(fn, { slug }, body, freshAddress())).status, slug).toBe(404)
  })
  test('a code is good in the one game it was made for', async () => {
    const g = await k.world(1, pot()); W.open(g.id, 'race')
    const mine = (await ticketOf('racer', { want: 'friends' })).t.room!, theirs = R.newFriendsCode(g.id)
    expect((await ticketOf('racer', { want: 'any', code: mine.toLowerCase() })).t).toMatchObject({ met: 'link', room: mine })
    for (const [kind, c] of [['fps', mine], ['racer', theirs], ['racer', 'ABCDEFGHJK']] as const) { expect(await code(T.enterTry(kind, { want: 'friends', code: c }, '1.1.1.1')), `${kind} ${c}`).toBe('room_code'); expect(await code(T.lookIntoTry(kind, c))).toBe('room_code') }
    // Any other code only brings back somebody who sits there, and a party of another game is none.
    expect((await ticketOf('racer', { want: 'any', code: theirs })).t).toMatchObject({ met: 'open', room: theirs }); expect((await ticketOf('racer', { want: 'open', party: theirs })).t.party).toBeNull(); expect((await ticketOf('racer', { want: 'open', party: mine })).t.party).toBe(mine)
    expect(await code(T.enterTry('racer', { want: 'any', code: 'short' }, '1.1.1.1'))).toBe('room_code')
  })
  test('a report from a coin game cannot be handed in here, and one from here not there', async () => {
    const g = await k.world(2, pot()); W.open(g.id, 'race'); const had = files().length
    const [ada, bob] = [W.page(g.id, { w: g.ws[0]!, kind: 'race' }), W.page(g.id, { w: null, kind: 'race' })]; ada.link.enter({ want: 'open' }); await inside(ada); bob.link.enter({ want: 'open' }); await inside(bob)
    const [cat, dan] = [page('racer'), page('racer')]; cat.link.enter({ want: 'open' }); await inside(cat); dan.link.enter({ want: 'open' }); await inside(dan); await W.pass(300)
    ada.link.chat('all', 'one coin'); cat.link.chat('all', 'one try'); await W.pass(500); const seen: string[] = []
    // The pages are stopped from handing it in themselves.
    const real = W.b.lobby.report; W.b.lobby.report = () => null; bob.link.report(bob.link.view.talk.lines[0]!.n); dan.link.report(dan.link.view.talk.lines[0]!.n); await W.pass(600); seen.push(bob.reports[0]!, dan.reports[0]!); W.b.lobby.report = real; expect(files()).toHaveLength(had)
    expect(await code(T.reportTry('racer', seen[0]!))).toBe('no_report'); expect(await code(T.reportTry('fps', seen[1]!))).toBe('no_report'); expect(await code(R.reportFrom(k.row(g.id), seen[1]!, bob.link.view.session!.sessionId))).toBe('no_report'); expect(files()).toHaveLength(had)
    await T.reportTry('racer', seen[1]!); await T.reportTry('racer', seen[1]!); expect(files()).toHaveLength(had + 1)
    expect(C.reportsView().reports.find((r) => r.id === `try_${seen[1]}`)).toMatchObject({ game: 'Drift racer, try page', mint: null, wallet: null, open: true, lines: [{ text: 'one try' }] })
  })
  test('hundreds of reports from here leave every report of a coin game, also on the page of the owner', () => {
    const r = { game: 'g', open: true, ago: 0, run: 'r', by: 'b', n: 1, lines: [{ n: 1, seat: 0, who: 1, name: 'Red Fox', to: 'all' as const, text: 'x', ago: 0 }] }, now = Date.now(), id = (s: string, i: number) => `${s}${String(i).padStart(24 - s.length, '0')}`
    for (let i = 0; i < 450; i++) C.putReport({ ...r, id: id('coin', i) }, null, now - 10_000 + i)
    for (let i = 0; i < 260; i++) C.putReport({ ...r, game: 'try:fps', id: id('free', i) }, null, now + i)
    expect(files().filter((f) => f.includes('-coin'))).toHaveLength(450); expect(files().filter((f) => f.includes('-try_free'))).toHaveLength(100); expect(files().some((f) => f.includes(id('free', 259)))).toBe(true)
    const { reports, more } = C.reportsView(); expect(reports.filter((x) => x.id.startsWith('coin'))).toHaveLength(100); expect(reports.filter((x) => x.id.startsWith('try_'))).toHaveLength(20); expect(more).toBe(files().length - 120)
    expect(reports.map((x) => x.at)).toEqual(reports.map((x) => x.at).toSorted((a, b) => b - a)); C.dropReport(`try_${id('free', 259)}`); expect(files().some((f) => f.includes(id('free', 259)))).toBe(false)
  })
})

describe('who somebody is', () => {
  test('one window keeps its number, two windows are two people, and the ticket says nothing about anybody', async () => {
    const at = '203.0.113.77', one = await ticketOf('racer', { want: 'open' }, at), again = await ticketOf('racer', { want: 'open', sessionId: one.session.sessionId }, at), two = await ticketOf('racer', { want: 'open' }, at), other = await ticketOf('fps', { want: 'open', sessionId: one.session.sessionId }, at)
    expect(again.session.sessionId).toBe(one.session.sessionId); expect(again.t.p).toBe(one.t.p); expect(again.t.id).not.toBe(one.t.id); expect(two.t.p).not.toBe(one.t.p); expect(other.t.p).not.toBe(one.t.p)
    // The same connection counts as one, and nobody can read which.
    expect(two.t.a).toBe(one.t.a); expect((await ticketOf('racer', { want: 'open' })).t.a).not.toBe(one.t.a); expect(JSON.stringify(one.t)).not.toContain(at); expect(JSON.stringify(one.t)).not.toContain(one.session.sessionId)
    const g = await k.world(1, pot()); W.open(g.id, 'race'); const c = await R.enterRoom(k.row(g.id), { want: 'open' }, null, at) as { ticket: string }, ct = openTicket(c.ticket, W.b.mac, Date.now())!; expect(ct.a).not.toBe(one.t.a)
    expect(one.session.player).toMatchObject({ wallet: null, balance: 0, tier: { id: 'everyone' }, inventory: {}, rules: {}, coming: [] }); expect(one.t.looks).toEqual([])
    // A number that is not one of ours gets a new one instead.
    for (const odd of ['', 'short', '../../..', 'x'.repeat(40)]) expect((await ticketOf('racer', { want: 'open', sessionId: odd })).session.sessionId).toMatch(/^[\w-]{24}$/)
  })
  test('the third one of a house gets a public lobby of his own, and friends of one house all sit together', async () => {
    const from = '203.0.113.9', ps = [1, 2, 3].map(() => page('racer', { from })); for (const p of ps) { p.link.enter({ want: 'open' }); await inside(p) }
    expect(new Set(ps.map((p) => p.link.view.code)).size).toBe(2)
    const fs = [1, 2, 3, 4].map(() => page('racer', { from })); fs[0]!.link.enter({ want: 'friends' }); await inside(fs[0]!); for (const p of fs.slice(1)) { p.link.enter({ want: 'friends', code: fs[0]!.link.view.code! }); await inside(p) }
    expect(await W.pass(3000, () => fs[0]!.link.view.room!.people.length === 4)).toBe(true); expect(readRoomHash(new URL(O + tryRoomPath('racer', fs[0]!.link.view.code!)).hash)).toEqual({ code: fs[0]!.link.view.code })
  })
})

describe('who is here', () => {
  test('the list counts people in public lobbies, says where a press leads, and nothing that leads into one of them', async () => {
    const list = async () => { await H.lookAround(0); return (await ask(listRoute, { kind: 'fps' }, undefined, freshAddress())) as unknown as { body: TryHere; headers: Headers } }
    expect((await list()).body).toMatchObject({ on: true, here: 0 }); expect((await list()).body.ways.every((w) => w.go === 'open')).toBe(true)
    const ada = page('fps'), hid = page('fps'); hid.link.enter({ want: 'friends' }); ada.link.enter({ want: 'open', format: 'free-for-all' }); await inside(ada, hid); await W.pass(300)
    const { body, headers } = await list(); expect(body.here).toBe(1); expect(body.ways.find((w) => w.key === 'free-for-all')).toMatchObject({ go: 'join', lobbies: [{ people: 1, place: 'now' }] }); expect(headers.get('cache-control')).toMatch(/^public/); expect(JSON.stringify(body)).not.toContain(ada.link.view.code)
    // The first way of this game is as a team. Whoever takes what comes still goes to the one person who waits.
    const bob = page('fps'); bob.link.enter({ want: 'open' }); await inside(bob); expect(bob.link.view.code).toBe(ada.link.view.code)
    // And whoever has chosen gets what he has chosen.
    const eve = page('fps'); eve.link.enter({ want: 'open', format: 'team', way: 'team' }); await inside(eve); await W.pass(300); expect(eve.link.view.code).not.toBe(ada.link.view.code); expect(eve.link.view.room).toMatchObject({ way: 'team', format: 'team' })
  })
  test('the owner can switch the chat off for try pages too', async () => {
    const ada = page('racer'); ada.link.enter({ want: 'open' }); await inside(ada); await W.pass(200); expect(ada.link.view.talk.on).toBe(true)
    k.stops.stop('chat', 'the test'); expect((await ticketOf('racer', { want: 'open' })).t.chat).toBe(false); await H.tellChat(); await W.pass(200); expect(ada.link.view.talk.on).toBe(false)
  })
})

describe('no rooms', () => {
  test('a program from before, one that does not answer, and one that is back', async () => {
    const real = W.b.lobby.stats; W.b.lobby.stats = (now) => { const { tries: _, ...old } = real(now); return old as ReturnType<typeof real> }; await H.lookAround(0)
    expect((await tryGame('racer'))!.together).toBeNull(); expect(await T.tryHere('racer')).toMatchObject({ on: false, here: 0, ways: [] }); expect(await code(T.enterTry('racer', { want: 'any' }, '1.1.1.1'))).toBe('room_off')
    // Games of coins do not care.
    const g = await k.world(1, pot()); W.open(g.id, 'race'); expect(H.togetherOf(k.row(g.id))!.ways).toHaveLength(1)
    W.b.lobby.stats = real; W.down(true); await W.pass(31_000); await H.lookAround(0)
    expect((await tryGame('racer'))!.together).toBeNull(); expect((await T.tryHere('racer')).on).toBe(false); expect(await ask(enterRoute, { kind: 'racer' }, { want: 'any' }, freshAddress())).toMatchObject({ status: 503, body: { code: 'room_down' } })
    W.down(false); await W.pass(3000); await H.lookAround(0); expect((await tryGame('racer'))!.together).toHaveLength(1); expect((await T.tryHere('racer')).on).toBe(true)
  })
  test('there is a limit for one address, counted in memory', async () => {
    const before = books().rate_limits
    // Ten times as many on a site with play money, see handler.ts.
    const from = '203.0.113.200', all = await Promise.all(Array.from({ length: 31 }, () => ask(reportRoute, { kind: 'racer' }, { id: 'x'.repeat(24), sessionId: '' }, from)))
    expect(all.map((r) => r.status).filter((s) => s === 429)).toHaveLength(1); expect(all.at(-1)!.body.code).toBe('rate_limited'); expect((await ask(reportRoute, { kind: 'racer' }, { id: 'x'.repeat(24), sessionId: '' }, '203.0.113.201')).status).toBe(404)
    expect(books().rate_limits).toBe(before)
  })
})

describe('a base game changes while people play it', () => {
  test('nobody in the match loads anew, a newcomer waits, and the next match has the new version for all', async () => {
    const main = path.join(root, 'games/templates/racer/main.js'), was = readFileSync(main, 'utf8')
    try {
      const old = (await tryGame('racer'))!, hash = (await baseGame('racer')).hash; expect(buildNumber(hash)).toBe(old.version); expect(Number.isSafeInteger(old.version)).toBe(true)
      const [ada, bob] = [page('racer'), page('racer')]; ada.link.enter({ want: 'open' }); await inside(ada); bob.link.enter({ want: 'open' }); await inside(bob); expect(await W.pass(60_000, () => ada.phase() === 'match')).toBe(true); const frames = [ada.frames, bob.frames]
      writeFileSync(main, `${was}\n// A new line`); await W.pass(3000); const now = (await tryGame('racer'))!; expect(now.version).not.toBe(old.version)
      // The frame of a room is this version or nothing. Whoever plays alone goes on to the new one.
      const open = (g: typeof old, room: boolean) => serveTry(O, 'racer', g.src.split('/')[5]!, ['index.html'], room); expect((await open(now, true)).status).toBe(200); expect((await open(old, false)).status).toBe(307); await expect(open(old, true)).rejects.toMatchObject({ status: 404 })
      const { GET } = await import('../src/app/api/play/try/[kind]/[build]/[...path]/route'), get = async (url: string) => { const [, , , , kind, build] = url.split('/'); return (await GET(new Request(O + url), { params: Promise.resolve({ kind, build, path: ['index.html'] }) } as never)).status }
      expect([await get(tryRoomFrame('racer', now.version)), await get(tryRoomFrame('racer', old.version)), await get(old.src)]).toEqual([200, 404, 307])
      const eve = page('racer'); eve.link.enter({ want: 'open' }); await inside(eve); await W.pass(3000); expect([ada.frames, bob.frames]).toEqual(frames); expect(ada.link.view.frame!.facts.version).toBe(old.version)
      expect(await W.pass(250_000, () => ada.phase() === 'match' && (ada.link.view.match?.n ?? 0) === 2)).toBe(true); expect([ada, bob].map((p) => p.link.view.frame!.facts.version)).toEqual([now.version, now.version])
    } finally { writeFileSync(main, was) }
  }, 90_000)
})

test('the ticket has only what the program needs', async () => {
  const { t } = await ticketOf('racer', { want: 'open' }); expect(Object.keys(t).toSorted()).toEqual(['a', 'animal', 'chat', 'facts', 'game', 'id', 'looks', 'made', 'met', 'opens', 'p', 'party', 'room', 'until', 'v', 'wants', 'way'] satisfies (keyof Ticket)[]); expect(tryRoomGame('racer')).toBe(t.game)
})
