import { DatabaseSync } from 'node:sqlite'
import path from 'node:path'
import { afterAll, beforeEach, describe, expect, test } from 'vitest'
import { SAVE_BYTES } from '../src/lib/saves'
import type { Manifest } from '../src/lib/types'
import { contest, event, fees, HOUR, kit, plan, rule, SOL as k_SOL, wallet } from './kit'

// What games keep for their players: only for the right one, never worth a coin, and never in the way of anything.

const k = await kit('saves')
const V = await import('../src/lib/server/saves')
const play = await import('../src/lib/server/play')
const boards = await import('../src/lib/server/boards')
const creator = await import('../src/lib/server/creator')
const auth = await import('../src/lib/server/auth')
const { PUT, DELETE } = await import('../src/app/api/games/[slug]/save/route')
const { POST: runRoute } = await import('../src/app/api/games/[slug]/run/route')
afterAll(() => V.closeSaves())
const LIMITS = { ...V.SAVE_LIMITS }
beforeEach(() => { Object.assign(V.SAVE_LIMITS, LIMITS); V.freshLimits() })

const T = (n: number, more: object = {}) => JSON.stringify({ start: { level: n }, keep: {}, ...more })
const refused = async (fn: () => unknown) => { try { await fn() } catch (e) { return (e as { code?: string }).code } return 'accepted' }
const put = (gameId: string, w: string, text: string, rev = 0, address = '1.1.1.1') => V.writeSave({ gameId, wallet: w, address, text, rev, version: 1 })
const file = () => new DatabaseSync(V.savesFile(), { readOnly: true })

describe('the file', () => {
  test('nobody gets what belongs to another wallet or another game', () => {
    const [a, b] = [wallet(), wallet()]
    const rev = put('g1', a, T(3))
    expect(V.savedFor('g1', a)).toEqual({ text: T(3), rev })
    expect(V.savedFor('g1', b)).toBeNull()
    expect(V.savedFor('g2', a)).toBeNull()
  })

  test('two tabs: the older one is told, and cannot bring its state back, not even after a start over', async () => {
    const w = wallet()
    const first = put('g1', w, T(1))
    // Both have read the same. The second tab writes, and the first one knows an old number.
    const second = put('g1', w, T(2), first)
    expect(second).toBeGreaterThan(first)
    expect(await refused(() => put('g1', w, T(9), first))).toBe('stale_save')
    expect(await refused(() => put('g1', w, T(9), 0))).toBe('stale_save')
    expect(V.savedFor('g1', w)!.text).toBe(T(2))

    V.dropSave('g1', w, '1.1.1.1')
    const gone = V.savedFor('g1', w)!
    expect(gone.text).toBe('')
    expect(await refused(() => put('g1', w, T(2), second))).toBe('stale_save')
    // Whoever has loaded the game again goes on.
    expect(put('g1', w, T(1), gone.rev)).toBeGreaterThan(gone.rev)
    // Starting over twice, or with nothing there, is fine.
    V.dropSave('g1', w, '1.1.1.1'); V.dropSave('g1', w, '1.1.1.1'); V.dropSave('g7', w, '1.1.1.1')
    expect(V.savedFor('g7', w)).toBeNull()
  })

  test('the same text twice is fine, because the answer to the first one can get lost', () => {
    const w = wallet(), rev = put('g1', w, T(1))
    expect(put('g1', w, T(1))).toBe(rev)
    const next = put('g1', w, T(2), rev)
    expect(put('g1', w, T(2), rev)).toBe(next)
  })

  test('a clock that goes back or a number nobody gave out does no harm', async () => {
    const w = wallet(), now = Date.now()
    const rev = V.writeSave({ gameId: 'g1', wallet: w, address: 'x', text: T(1), rev: 0, version: 1 }, now)
    expect(V.writeSave({ gameId: 'g1', wallet: w, address: 'x', text: T(2), rev, version: 1 }, now - 86_400_000)).toBe(rev + 1)
    expect(await refused(() => put('g2', w, T(1), now + 3 * 86_400_000))).toBe('invalid')
  })

  test('only text of the right form and size', async () => {
    const w = wallet()
    for (const bad of ['', 'x', '[]', '1', 'null', '{"start":1}', '{"start":{},"keep":[]}', '{"start":{},"keep":{},"more":{}}', '{"start":{}']) { V.freshLimits(); expect([bad, await refused(() => put('g1', w, bad))]).toEqual([bad, 'invalid']) }
    V.freshLimits()
    // Bytes are counted and not letters.
    const long = (n: number, c: string) => JSON.stringify({ start: {}, keep: { t: c.repeat(n) } })
    expect(await refused(() => put('g1', w, long(SAVE_BYTES, 'a')))).toBe('too_large')
    expect(await refused(() => put('g1', w, long(SAVE_BYTES / 2, 'ä')))).toBe('too_large')
    V.freshLimits()
    expect(await refused(() => put('g1', w, long(SAVE_BYTES - 40, 'a')))).toBe('accepted')
  })

  test('limits: six writes a minute, and 200 new ones a day from one address', async () => {
    const w = wallet()
    let rev = 0
    for (let i = 0; i < 6; i++) rev = put('g1', w, T(i), rev)
    expect(await refused(() => put('g1', w, T(99), rev))).toBe('rate_limited')
    k.pass(60_001)
    expect(put('g1', w, T(99), rev)).toBeGreaterThan(rev)
    V.freshLimits()
    Object.assign(V.SAVE_LIMITS, { fresh: 3 })
    for (let i = 0; i < 3; i++) put('g1', wallet(), T(1), 0, '2.2.2.2')
    expect(await refused(() => put('g1', wallet(), T(1), 0, '2.2.2.2'))).toBe('rate_limited')
    // Those that are there go on, and so does everybody else.
    expect(await refused(() => put('g1', w, T(100), V.savedFor('g1', w)!.rev, '2.2.2.2'))).toBe('accepted')
    expect(await refused(() => put('g1', wallet(), T(1), 0, '3.3.3.3'))).toBe('accepted')
  })

  test('a full disk takes no new ones, and the old ones go on', async () => {
    const w = wallet(), rev = put('g1', w, T(1))
    Object.assign(V.SAVE_LIMITS, { free: Number.MAX_SAFE_INTEGER })
    V.freshLimits()
    expect(await refused(() => put('g1', wallet(), T(1)))).toBe('saves_full')
    expect(put('g1', w, T(2), rev)).toBeGreaterThan(rev)
    // Starting over keeps the place.
    V.dropSave('g1', w, 'x')
    expect(await refused(() => put('g1', w, T(1), V.savedFor('g1', w)!.rev))).toBe('accepted')
    Object.assign(V.SAVE_LIMITS, { free: 0, most: 1 })
    V.freshLimits()
    expect(await refused(() => put('g1', wallet(), T(1)))).toBe('saves_full')
  })

  test('a year untouched and it is gone, a wallet or a game can be forgotten at once', () => {
    const [a, b] = [wallet(), wallet()]
    put('old', a, T(1)); put('new', a, T(1)); put('new', b, T(1))
    V.dropSave('old', b, 'x')
    k.pass(4 * 86_400_000)
    V.tidySaves(Date.now(), true)
    expect(V.savedFor('old', a)!.text).toBe(T(1))
    expect(V.forgetWallet(a)).toBe(2)
    expect([V.savedFor('old', a), V.savedFor('new', a)]).toEqual([null, null])
    expect(V.savedFor('new', b)!.text).toBe(T(1))
    V.forgetGame('new')
    expect(V.savedFor('new', b)).toBeNull()
    put('new', b, T(1))
    k.pass(366 * 86_400_000)
    expect(V.tidySaves()).toBeGreaterThan(0)
    expect(V.savedFor('new', b)).toBeNull()
    const d = file()
    expect(d.prepare('SELECT COUNT(*) n FROM saves').get()).toEqual({ n: 0 })
    d.close()
  })
})

describe('a session', () => {
  const MANIFEST: Partial<Manifest> = { moments: [{ key: 'boss', label: 'a boss is beaten' }] }
  test('says what is saved, and only the wallet of the session can write', async () => {
    const g = await k.game({}), [a, b] = [wallet(), wallet()]
    const guest = await play.startSession(k.row(g.id), null), mine = await play.startSession(k.row(g.id), a)
    expect([guest.save, mine.save]).toEqual([null, null])
    const rev = play.keepSave(k.row(g.id), a, 'x', { sessionId: mine.sessionId, rev: 0, text: T(4) })
    expect((await play.startSession(k.row(g.id), a)).save).toEqual({ text: T(4), rev })
    expect((await play.startSession(k.row(g.id), b)).save).toBeNull()
    expect(await refused(() => play.keepSave(k.row(g.id), b, 'x', { sessionId: mine.sessionId, rev, text: T(9) }))).toBe('other_wallet')
    expect(await refused(() => play.keepSave(k.row(g.id), a, 'x', { sessionId: guest.sessionId, rev, text: T(9) }))).toBe('other_wallet')
    // A session of another game is none of this one.
    const other = await k.game({})
    expect(await refused(() => play.keepSave(k.row(other.id), a, 'x', { sessionId: mine.sessionId, rev, text: T(9) }))).toBe('no_session')
    expect(V.savedFor(g.id, a)!.text).toBe(T(4))
  })

  test('a match with others gets no save and writes none', async () => {
    const g = await k.game({}), a = wallet()
    put(g.id, a, T(4))
    const s = await play.startSession(k.row(g.id), a, null, 1)
    expect('save' in s).toBe(false)
    expect(await refused(() => play.keepSave(k.row(g.id), a, 'x', { sessionId: s.sessionId, rev: 0, text: T(9) }))).toBe('in_a_match')
  })

  test('a file that cannot be read stops no game, and the page is told nothing, so it does not write over it', async () => {
    const g = await k.game({}), a = wallet()
    V.closeSaves()
    const holder = globalThis as unknown as { __plootSaves?: unknown }
    holder.__plootSaves = { db: { prepare: () => { throw new Error('disk I/O error') }, close() {} }, counts: new Map(), roomAt: 0, full: false }
    const s = await play.startSession(k.row(g.id), a)
    expect(s.sessionId).toBeTruthy()
    expect('save' in s).toBe(false)
    delete holder.__plootSaves
  })

  test('a run that goes on is on no board, in no contest or event, and earns no coins or items', async () => {
    const boss = { on: 'moment' as const, key: 'boss', nth: 1 }
    const g = await k.game({
      treasury: plan({ fees: fees({ prizes: 50, events: 50 }), contests: [contest({ share: 20 })], rulePay: { share: 20, minHold: 1000 } }),
      rules: [
        rule({ id: 'paid', when: boss, then: [{ do: 'coins', coins: 50 }], limit: { times: 5, per: 'day' } }),
        rule({ id: 'badge', when: boss, then: [{ do: 'badge', name: 'Dragon friend' }] }),
        rule({ id: 'points', when: { on: 'score', points: 50 }, then: [{ do: 'badge', name: 'Fifty' }] }),
      ],
    }, { manifest: MANIFEST }), a = wallet()
    await k.trade(g.id, a, 'buy', k_SOL)
    creator.planEvent(k.row(g.id), g.creator, event(HOUR, 6 * HOUR))
    k.rounds.openRounds(g.id)
    k.pass(2 * HOUR)
    await k.rounds.finishRounds(g.id)
    const from = Date.now()

    const one = async (carried: boolean, score: number) => {
      const s = await play.startSession(k.row(g.id), a), { runId } = await play.startRun(k.row(g.id), s.sessionId, a, carried ? { carried } : {})
      k.pass(120_000)
      const hits: number[] = []
      for (const id of ['paid', 'badge']) hits.push((await play.ruleInRun(k.row(g.id), s.sessionId, runId, id)).hits.length)
      k.pass(60_000)
      const end = () => play.endRun(k.row(g.id), s.sessionId, runId, { score })
      return { hits, end: await end(), again: await end(), runId }
    }
    const seen = async () => {
      const d = await k.games.gameDetail(k.row(g.id)), p = await k.games.playerState(k.row(g.id), a)
      return { board: boards.ranking(k.row(g.id), { from, to: from + 24 * HOUR }, 10).map((r) => r.score), contest: d.contests.map((c) => c.board.map((r) => r.score)), badges: p.badges.length, hits: k.get<{ n: number }>('SELECT COUNT(*) n FROM rule_hits WHERE game_id = ?', g.id)!.n }
    }
    const nothing = await seen()
    expect(nothing.contest.length).toBeGreaterThan(1)
    const carried = await one(true, 9000)
    expect(carried).toMatchObject({ hits: [0, 0], end: { accepted: false, reason: play.CARRIED }, again: { accepted: false, reason: play.CARRIED } })
    expect(await seen()).toEqual(nothing)
    // The very same from the start does all of it, so the lines above look in the right places.
    const ranked = await one(false, 100)
    expect(ranked).toMatchObject({ hits: [1, 1], end: { accepted: true } })
    const then = await seen()
    expect(then.board).toEqual([100])
    expect(then.contest.every((c) => c.length === 1 && c[0] === 100)).toBe(true)
    expect(then.hits).toBeGreaterThan(1)
  })
})

describe('the route', () => {
  const at = { params: Promise.resolve({ slug: '' }) }
  const call = async (fn: typeof PUT, slug: string, w: string | null, method: string, body?: unknown) => {
    const res = await fn(new Request(`http://localhost:3101/api/games/${slug}/save`, { method, headers: { origin: 'http://localhost:3101', 'content-type': 'application/json', ...(w && { cookie: auth.sessionCookie(w).split(';')[0]! }) }, body: body === undefined ? undefined : JSON.stringify(body) }), { ...at, params: Promise.resolve({ slug }) })
    return { status: res.status, body: await res.json() as Record<string, unknown> }
  }
  test('writes, answers with words when it cannot, and starts over', async () => {
    const g = await k.game({}), a = wallet(), s = await play.startSession(k.row(g.id), a)
    expect((await call(PUT, g.slug, null, 'PUT', { sessionId: s.sessionId, rev: 0, text: T(1) })).status).toBe(401)
    const ok = await call(PUT, g.slug, a, 'PUT', { sessionId: s.sessionId, rev: 0, text: T(1) })
    expect(ok).toEqual({ status: 200, body: { rev: expect.any(Number) } })
    expect(await call(PUT, g.slug, a, 'PUT', { sessionId: s.sessionId, rev: 0, text: T(2) })).toMatchObject({ status: 409, body: { code: 'stale_save' } })
    expect(await call(PUT, g.slug, a, 'PUT', { sessionId: 'nope', rev: 0, text: T(2) })).toMatchObject({ status: 404, body: { code: 'no_session' } })
    expect((await call(PUT, g.slug, a, 'PUT', { sessionId: s.sessionId, rev: 'x', text: T(2) })).status).toBe(400)
    // A large one with many quotes still fits through the door, and one that is too large gets the right answer.
    const quotes = (n: number) => JSON.stringify({ start: {}, keep: { t: '"'.repeat(n) } })
    expect((await call(PUT, g.slug, a, 'PUT', { sessionId: s.sessionId, rev: ok.body.rev, text: quotes(16_000) })).status).toBe(200)
    expect((await call(PUT, g.slug, a, 'PUT', { sessionId: s.sessionId, rev: ok.body.rev, text: quotes(17_000) })).status).toBe(413)
    V.freshLimits()
    expect(await call(DELETE, g.slug, a, 'DELETE')).toEqual({ status: 200, body: { ok: true } })
    expect(V.savedFor(g.id, a)!.text).toBe('')
    expect((await call(DELETE, g.slug, null, 'DELETE')).status).toBe(401)
  })
  test('a page can say that a run goes on, and nothing else about it', async () => {
    const g = await k.game({}), a = wallet(), s = await play.startSession(k.row(g.id), a)
    const start = await call(runRoute as never, g.slug, a, 'POST', { sessionId: s.sessionId, action: 'start', carried: true })
    expect(start.status).toBe(200)
    k.pass(60_000)
    expect(await call(runRoute as never, g.slug, a, 'POST', { sessionId: s.sessionId, action: 'end', runId: start.body.runId, score: 50 })).toMatchObject({ body: { accepted: false, reason: play.CARRIED } })
    // Saying that it does not carry on changes nothing: then it is played again on our side, see saves-again.test.ts.
    const other = await call(runRoute as never, g.slug, a, 'POST', { sessionId: s.sessionId, action: 'start', carried: 'yes' })
    expect(other.status).toBe(200)
  })
})

test('the file lies beside the books and never in them', () => {
  expect(V.savesFile()).toBe(path.join(k.DATA, 'saves.db'))
  expect(k.all(`SELECT name FROM sqlite_master WHERE name LIKE '%save%'`)).toEqual([])
})
