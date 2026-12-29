import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeEach, describe, expect, test } from 'vitest'
import { readTicket } from '../src/components/together/link'
import { PRACTICE_LINE } from '../src/components/together/lines'
import { friendWords, PRACTICE_FRIENDS, resultOf } from '../src/components/together/room-words'
import { roomFoot, Choice } from '../src/components/try/try-together'
import { LinkCard } from '../src/components/together/link-card'
import { RoomSheet } from '../src/components/together/room-sheet'
import { doesWords, footSays, hereWords, type Does } from '../src/components/try/try-words'
import { tryRoomFor, tryWorld } from '../src/components/try/try-world'
import type { api } from '../src/lib/client'
import { TIMES, type RoomLook, type Person, type RoomEntryBody, type RoomInfo } from '../src/lib/rooms'
import { ENGINE_FILES, type Manifest } from '../src/lib/types'
import { matchWorld } from './match-prize-cases'
import { ROOMS_URL } from './match-real'
import { freshAddress, pretendStage } from './match-stage'
import { createPage } from './together-kit'
import { whole } from './together-whole'

// The page of a starting game when people play it together: what stands below the game in every moment, and that each button
// there does what it says. The link and the world of the page are the real ones, and so are our site and the rooms.

const k = await matchWorld('try-page', pretendStage, { ROOMS_URL }), W = await whole(k, k.M)
const T = await import('../src/lib/server/try-rooms'), { tryGame } = await import('../src/lib/server/try'), { templatesOnDisk } = await import('../src/lib/server/ai/templates'), H = await import('../src/lib/server/here')
const repo = process.cwd(), root = mkdtempSync(path.join(tmpdir(), 'ploot-trypage-'))
cpSync(path.join(repo, 'games'), path.join(root, 'games'), { recursive: true }); mkdirSync(path.join(root, 'public/engine/v1'), { recursive: true }); for (const f of Object.values(ENGINE_FILES)) writeFileSync(path.join(root, 'public/engine/v1', f), '')
process.chdir(root); afterAll(() => { process.chdir(repo); rmSync(root, { recursive: true, force: true }) })
beforeEach(async () => { W.restart(); W.down(false); await W.pass(2500); await H.lookAround(0) })

// Built once. Time only pretends to go by in here, and a bundler needs some of the real one.
for (const kind of ['racer', 'towers', 'dash']) await tryGame(kind)

/** What one tab keeps. */
function tab() { const m = new Map<string, string>(); return { m, store: () => ({ getItem: (key: string) => m.get(key) ?? null, setItem: (key: string, v: string) => void m.set(key, v), removeItem: (key: string) => void m.delete(key) }) } }
/** A window with the real world of the page. Its requests go to our site without a network. */
function sit(kind: string, { store, shelf, at = freshAddress(), now = Date.now }: { store?: ReturnType<typeof tab>['store']; /** What the browser keeps for all its tabs. */ shelf?: ReturnType<typeof tab>['store']; at?: string; now?: () => number } = {}) {
  const asked: string[] = [], bodies: RoomEntryBody[] = []
  const site = (async (url: string, { body }: { body: RoomEntryBody & { id: string } }) => { asked.push(url); if (url.endsWith('/report')) return T.reportTry(kind, body.id); bodies.push(body); return T.enterTry(kind, body, at) }) as unknown as typeof api
  const world = tryWorld(kind, store ?? tab().store, now, site, shelf ?? tab().store)
  const p = createPage(W.b, { kind: 'race', thinks: 120, ours: world })
  return Object.assign(p, { world, asked, bodies, says: () => { const v = p.link.view; return footSays(v, v.room?.phase === 'result' || (v.room?.phase === 'waiting' && v.match?.over) ? resultOf(v, tryRoomFor({ id: kind, name: kind } as never, () => {})) : null) } })
}
const inside = (...ps: ReturnType<typeof sit>[]) => W.pass(5000, () => ps.every((p) => p.link.view.step === 'in' && p.link.view.room !== null))
const over = (n: number, ...ps: ReturnType<typeof sit>[]) => W.pass(200_000, () => ps.every((p) => p.overs.length === n && p.link.view.match?.got !== null))

describe('with others', () => {
  test('nobody is here: it says so at once, and every way on works', async () => {
    const ada = sit('racer'); ada.link.enter({ want: 'open' }); expect(await W.pass(3000, () => ada.link.view.room !== null), JSON.stringify([ada.link.view.out, ada.link.view.step, ada.bodies])).toBe(true)
    expect(ada.says()).toEqual({ title: 'Nobody else is here right now.', text: 'Wait here and the next player joins you.', does: ['start', 'friends'] })
    await W.pass(2000); expect(doesWords('start', ada.link.view)).toBe('Start with computer players')
    ada.link.start(); await W.pass(100); expect(ada.says().does).not.toContain('start')
    expect(await W.pass(5000, () => ada.phase() === 'match')).toBe(true); expect(await over(1, ada)).toBe(true)
    // After a match alone the program waits for a second person, so Start would do nothing and is not there.
    expect(ada.says()).toMatchObject({ does: ['look', 'alone', 'launch'] }); await W.pass(TIMES.result + 1000); expect(ada.phase()).toBe('waiting'); expect(ada.says().does).toEqual(['look', 'alone', 'launch'])
    ada.link.start(); await W.pass(5000); expect(ada.phase()).toBe('waiting')
  })
  test('a way without computers says that he starts alone', async () => {
    const ada = sit('towers'); ada.link.enter({ want: 'open' }); await inside(ada); expect(doesWords('start', ada.link.view)).toBe('Start alone')
  })
  test('somebody comes: both read how many are here, Start of all begins at once, and the next match needs no press', async () => {
    const [ada, bob] = [sit('racer'), sit('racer')]; ada.link.enter({ want: 'open' }); await inside(ada); bob.link.enter({ want: 'open' }); await inside(bob); await W.pass(1500)
    for (const p of [ada, bob]) { expect(p.says()).toMatchObject({ title: '2 of 8 are here.', does: ['start'] }); p.link.start() }
    expect(await W.pass(TIMES.countdownPrize + 2500, () => ada.phase() === 'match' && bob.phase() === 'match')).toBe(true); expect(await over(1, ada, bob)).toBe(true)
    const [a, b] = [ada.says(), bob.says()]; expect(a.title).not.toBe(b.title)
    for (const s of [a, b]) expect(s).toMatchObject({ title: expect.stringMatching(/^You came in (first|second|third|fourth) of 4\.$/), text: 'Stay for the next match with the same people. It starts by itself.', does: ['alone', 'launch'] })
    expect(await W.pass(40_000, () => ada.link.view.match?.n === 2 && ada.phase() === 'match')).toBe(true)
    // Somebody who comes now reads that he has to wait, and can leave.
    bob.link.leave(); await W.pass(200); expect(bob.link.view.out).toEqual({ is: 'left' })
  })
})

describe('with friends', () => {
  test('the link leads to the same room, and Again is one more match with the same people', async () => {
    const [ada, bob] = [sit('dash'), sit('dash')]; ada.link.enter({ want: 'friends' }); await inside(ada); await W.pass(1500)
    expect(ada.says()).toMatchObject({ title: 'Send the link to your friends.', does: ['invite', 'start'] })
    const room = tryRoomFor((await tryGame('dash'))!, () => {}), link = room.free!.link(ada.link.view.code!); expect(link).toBe(`/try/dash#room=${ada.link.view.code}`)
    bob.link.enter({ want: 'friends', code: ada.link.view.code! }); await inside(bob); await W.pass(1500); expect(ada.says()).toMatchObject({ title: 'One friend is here.', does: ['start', 'invite'] })
    ada.link.start(); expect(await over(1, ada, bob)).toBe(true); expect(ada.says()).toMatchObject({ text: 'Again starts one more match with the same people.', does: ['again', 'alone', 'launch'] })
    await W.pass(20_000); expect(ada.link.view.match!.n).toBe(1); bob.link.start(); expect(await over(2, ada, bob)).toBe(true); expect(ada.link.view.room!.people).toHaveLength(2)
  })
})

describe('the window that somebody has', () => {
  test('loading the page again leads back to the own seat, once, and a copy of the tab is somebody else', async () => {
    const t = tab(), ada = sit('racer', t), bob = sit('racer'); ada.link.enter({ want: 'open' }); await inside(ada); bob.link.enter({ want: 'open' }); await inside(bob); await W.pass(500)
    const { code, room } = ada.link.view; expect(t.m.size).toBe(0); expect(sit('racer', t).world.back()).toBeNull()
    // The browser throws the page away, and nobody says goodbye.
    ada.world.leave(code!); ada.cut(1e9); await W.pass(500); expect(t.m.size).toBe(1)
    const again = sit('racer', t), had = again.world.back()!; expect(had.code).toBe(code); expect(again.world.back()).toBeNull(); expect(sit('racer', t).world.back()).toBeNull()
    again.link.enter({ want: 'any', code: had.code }); expect(await inside(again)).toBe(true); expect(again.link.view.code).toBe(code); expect(again.bodies[0]!.sessionId).toBe(had.sessionId); expect(again.link.view.room!.seat).toBe(room!.seat); expect(again.link.view.room!.people).toHaveLength(2)
    // Later than a minute the seat is free.
    let now = 1e12; const old = tab(), eve = sit('racer', { ...old, now: () => now }); eve.link.enter({ want: 'friends' }); await inside(eve); eve.world.leave(eve.link.view.code!); now += TIMES.gone + 1; expect(eve.world.back()).toBeNull()
    // A browser that keeps nothing is no reason to fall over, and neither is something strange in there.
    const shut = sit('racer', { store: () => { throw new Error('blocked') } }); shut.link.enter({ want: 'open' }); await inside(shut); shut.world.leave('abc'); expect(shut.world.back()).toBeNull()
    for (const odd of ['{', '1', 'null', '{"code":5}', '{"code":"x","sessionId":1,"at":1}']) { const w = tab(); w.m.set('ploot:try:racer', odd); expect(sit('racer', w).world.back()).toBeNull() }
  })
  test('a closed tab: the link of the same friends leads back to the own seat, once, and no other link does', async () => {
    let now = 1e12; const browser = tab(), o = { shelf: browser.store, now: () => now }, ada = sit('racer', o); ada.link.enter({ want: 'friends' }); await inside(ada); const code = ada.link.view.code!, seat = ada.link.view.room!.seat
    ada.world.leave(code); ada.cut(1e9); await W.pass(500)
    // Without the link, or with another one, he is somebody new.
    for (const link of [undefined, null, 'ABCDEFGHJK']) expect(sit('racer', o).world.back(link)).toBeNull()
    const again = sit('racer', o), had = again.world.back(code)!; expect(had.code).toBe(code); expect(sit('racer', o).world.back(code)).toBeNull()
    again.link.enter({ want: 'friends', code }); expect(await inside(again)).toBe(true); expect(again.bodies[0]!.sessionId).toBe(had.sessionId); expect(again.link.view.room!.seat).toBe(seat); expect(again.link.view.room!.people).toHaveLength(1)
    // The page that comes back by itself takes its seat off the shelf too, so nobody else can sit on it.
    again.world.leave(code); expect(again.world.back()).not.toBeNull(); expect(browser.m.size).toBe(0)
    again.world.leave(code); now += TIMES.gone + 1; expect(sit('racer', o).world.back(code)).toBeNull()
  })
  test('it keeps one number for all its rooms, and asks only addresses of the try page', async () => {
    const ada = sit('racer'); ada.link.enter({ want: 'open' }); await inside(ada); const mine = ada.link.view.session!.sessionId; ada.link.enter({ want: 'friends' }); await inside(ada)
    expect(ada.link.view.session!.sessionId).toBe(mine); ada.link.start(); expect(await over(1, ada)).toBe(true); expect(new Set(ada.asked)).toEqual(new Set(['/api/try/racer/rooms']))
    expect(ada.link.view.match).toMatchObject({ worth: { counts: 'none', prize: 0, why: null }, got: { won: false, prize: 0, lines: [], why: null } }); expect(readTicket((await T.enterTry('racer', { want: 'open' }, freshAddress())).ticket)).not.toBeNull()
  })
})

describe('the words', () => {
  const person = (seat: number, state: Person['state'] = 'here'): Person => ({ seat, name: 'Red Fox', looks: [], state })
  const info = (o: Partial<RoomInfo>): RoomInfo => ({ seat: 0, people: [person(0)], way: 'versus', as: 'race', most: 8, side: 1, bots: true, phase: 'waiting', left: null, host: 0, era: 1, match: 0, ...o })
  const rooms = [1, 2, 3].flatMap((n) => (['waiting', 'countdown', 'match', 'result'] as const).flatMap((phase) => [undefined, [], [0]].flatMap((starts) => [true, false].flatMap((bots) => ([['race', 1], ['last', 1], ['turns', 1]] as const).map(([as, side]) =>
    info({ people: Array.from({ length: n }, (_, i) => person(i)), phase, bots, as, side, ...(starts && { starts }) }))))))
  const views = rooms.flatMap((room) => (room.starts ? [true] : [true, false]).flatMap((open) => (['in', 'lost'] as const).map((step) => ({ step, open, room, match: null }))))
  const result = { title: 'You came in second of 4.', lines: [], why: null, guest: false, waits: false }
  test('in every moment there is a way out, never more than three buttons, and nothing that would do nothing', () => {
    // While he waits for a start the way out is Leave, in the bar. "Play alone" beside "Start alone" would sound the same and do something else.
    expect(views.length).toBeGreaterThan(200)
    for (const v of views) for (const r of [null, result]) {
      const s = footSays(v, r), { does } = s; if (v.room.phase === 'match' || v.room.phase === 'countdown' || r || v.step === 'lost') expect(does, JSON.stringify(v)).toContain('alone' satisfies Does); else expect(does).not.toContain('alone'); expect(does.length).toBeLessThanOrEqual(3); expect(new Set(does).size).toBe(does.length)
      if (does.includes('start')) { expect(['waiting', 'result']).toContain(v.room.phase); expect(v.room.starts?.includes(0)).not.toBe(true); if (v.open) expect(v.room.starts).toBeDefined() }
      if (does.includes('again')) expect(v.open).toBe(false)
      if (/Nobody else/.test(s.title)) expect(v.room.people).toHaveLength(1)
    }
  })
  test('they are short and plain, and promise nothing', async () => {
    const said = [...views.flatMap((v) => [null, result].flatMap((r) => { const s = footSays(v, r); return [s.title, s.text, ...s.does.map((d) => doesWords(d, v))] })), ...[0, 1, 2, 40].map(hereWords), PRACTICE_LINE, PRACTICE_FRIENDS]
    for (const s of new Set(said)) { expect(s).not.toMatch(/—|–| - |\bprize pot|reward|earn|\bSOL\b|undefined|NaN/); expect(s.length).toBeLessThan(90) }
    expect([0, 1, 2].map(hereWords)).toEqual(['Nobody else is here right now.', 'One person is here now.', '2 people are here now.'])
  })
  test('the line under the choice is the one of the game', async () => {
    for (const kind of templatesOnDisk()) {
      const g = (await tryGame(kind))!, m = JSON.parse(readFileSync(`games/templates/${kind}/manifest.json`, 'utf8')) as Manifest
      // For one player only, so there is no choice and no line under it.
      if (!m.rooms?.length) { expect([g.together, g.meet], kind).toEqual([null, null]); continue }
      const first = g.together![0]!
      if (g.together!.length > 1) { expect(g.meet, kind).toBe(`Up to ${Math.max(...g.together!.map((w) => w.most))} people. ${g.together!.length} ways to play.`); continue }
      const own = m.rooms.find((r) => r.way === first.way && (r.way === 'team' || (r.as ?? 'race') === first.as))!
      expect(g.meet, kind).toMatch(new RegExp(`^${own.line.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replaceAll('{n}', '\\d+')}$`)); expect(g.meet).not.toContain('{')
    }
    expect((await tryGame('racer'))!.meet).toBe('Up to 8 drivers in one race.')
    const real = W.b.lobby.stats; W.b.lobby.stats = (now) => { const { tries: _, ...old } = real(now); return old as ReturnType<typeof real> }; await H.lookAround(0); expect(await tryGame('racer')).toMatchObject({ together: null, meet: null }); W.b.lobby.stats = real; await H.lookAround(0)
  }, 180_000)
  test('the choice names its three buttons for a screen reader, and a number only when somebody is there', () => {
    const drawn = (here: number | null) => renderToStaticMarkup(createElement(Choice, { here, onAlone() {}, onOthers() {}, onFriends() {} })), text = (h: string) => h.replace(/<span class="max-xl:hidden">[^<]*<\/span>/g, '').replace(/<[^>]+>/g, '')
    // A large window has room for the whole words.
    for (const words of ['Play with others', 'Play with friends']) expect(drawn(0)).toContain(words)
    expect(drawn(3)).toContain('role="group" aria-label="How to play"'); expect(text(drawn(3))).toBe('AloneWith others, 3 here nowWith friends'); for (const none of [0, null]) expect(text(drawn(none))).toBe('AloneWith othersWith friends')
    const foot = roomFoot({ link: null, view: { step: 'in', open: true, room: info({ starts: [] }), match: null } as never, onAlone() {}, onLook() {}, onFriends() {}, launch: { wide: 'WIDE', side: 'SIDE' } }, null, () => {})
    expect(foot.says).toBe('Nobody else is here right now.'); expect(renderToStaticMarkup(foot.strip as never)).toContain('role="status"')
  })
  test('the card behind a link says who the friend is in here, and how many can still come', () => {
    const look = (o: Partial<RoomLook>): RoomLook => ({ names: ['Red Stork'], people: 1, most: 8, way: 'versus', phase: 'waiting', left: null, ...o })
    expect(friendWords(look({}), 'race')).toBe('Your friend is here as Red Stork. There is room for 7 more.'); expect(friendWords(look({ people: 3 }), 'race')).toBe('3 people are here. There is room for 5 more.')
    expect(friendWords(look({ people: 8 }), 'race')).toBe('8 people are here. Every place is taken right now.'); expect(friendWords(look({ phase: 'match' }), 'last')).toBe('Your friend is here as Red Stork. A match has begun. You come in with the next match.')
    expect(friendWords(look({ people: 0, names: [] }), 'race')).toContain('Nobody is there right now.')
    // The program knows better than the kind of the game when somebody new can play.
    expect(friendWords(look({ phase: 'match', late: 'next' }), 'race')).toBe('Your friend is here as Red Stork. A race has begun. You come in with the next race.'); expect(friendWords(look({ phase: 'match', late: 'now' }), 'last')).toContain('You come in at once.')
    expect(renderToStaticMarkup(createElement(LinkCard, { game: tryRoomFor({ id: 'racer', name: 'Drift racer', cover: '/x.jpg' } as never, () => {}), code: 'ABCDEFGHJK', onJoin() {}, onAlone() {} }))).toContain('Join')
  })
  test('the lobby of friends: the link first while he is by himself, Start first when somebody is there, and no press while the connection is gone', () => {
    const drawn = (n: number, step: 'in' | 'lost') => { const h = renderToStaticMarkup(createElement(RoomSheet, { open: true, onClose() {}, game: tryRoomFor({ id: 'racer', name: 'Drift racer', cover: '/x.jpg' } as never, () => {}), link: {} as never, view: { step, out: null, code: 'ABCDEFGHJK', open: false, room: info({ people: Array.from({ length: n }, (_, i) => person(i)) }), until: null, frame: null, session: null, match: null, talk: {} } as never })); return h }
    for (const n of [1, 2]) for (const step of ['in', 'lost'] as const) { const h = drawn(n, step); expect(h.length).toBeGreaterThan(500); expect(h.includes('Copy link')).toBe(step === 'in'); expect(h.includes('Connection lost. Coming back')).toBe(step === 'lost'); expect(h).not.toContain('friends cannot stay together') }
  })
  test('a game with a coin is not told apart by a word: only a game of the try page is free', async () => {
    const g = tryRoomFor((await tryGame('fps'))!, () => {}); expect(g.free).toBeDefined(); expect(g.economy.rules).toEqual([]); expect(g.economy.items).toEqual([]); expect(g.economy.treasury.matchPrize).toBeUndefined(); expect(g.rulePot).toBeNull(); expect(g.free!.frame(0xabc)).toBe('/api/play/try/fps/0000000000abc/index.html?room=1')
  })
})
