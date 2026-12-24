import { describe, expect, test } from 'vitest'
import type { LobbyList } from '../src/lib/lobby'
import { matchWorld, pot } from './match-prize-cases'
import { ROOMS_URL } from './match-real'
import { pretendStage } from './match-stage'
import { whole } from './together-whole'

// Public lobbies from end to end, with the real page, the real site and the real rooms: the list everybody can read, somebody
// who opens a lobby where nobody is, and that a match in it is worth the same as one after pressing Play.

const k = await matchWorld('lobby-site', pretendStage, { ROOMS_URL }), W = await whole(k, k.M)
const { GET } = await import('../src/app/api/games/[slug]/rooms/lobbies/route')
const ask = async (id: string) => { const slug = k.row(id).mint!, res = await GET(new Request(`http://localhost:3101/api/games/${slug}/rooms/lobbies`), { params: Promise.resolve({ slug }) }); return { res, list: await res.json() as LobbyList } }

describe('public lobbies on the site', () => {
  test('nobody is there: Play is a run alone, and "Open a lobby" makes one that others find', async () => {
    const g = await k.world(3, pot()); W.open(g.id, 'race')
    // Nobody at all, also nobody who plays alone.
    k.run('UPDATE runs SET ended_at = ? WHERE game_id = ?', Date.now(), g.id)
    const [ada, bob] = [0, 1].map((i) => W.page(g.id, { w: g.ws[i]!, kind: 'race' }))
    ada!.link.enter({ want: 'any' }); await W.pass(1500); expect(ada!.link.view.out).toEqual({ is: 'alone', why: 'nobody' })
    const before = await ask(g.id); expect(before.res.status).toBe(200); expect(before.list.ways).toEqual([{ key: 'versus', lobbies: [], go: 'open' }])

    ada!.link.enter({ want: 'open', way: 'versus' }); expect(await W.pass(5000, () => ada!.link.view.step === 'in')).toBe(true); await W.pass(6000)
    expect(ada!.link.view).toMatchObject({ open: true, room: { phase: 'waiting', starts: [] } })
    const { list } = await ask(g.id); expect(list.ways).toEqual([{ key: 'versus', go: 'join', lobbies: [{ way: 'versus', people: 1, most: 8, phase: 'waits', ms: null, place: 'now' }] }])
    expect(Math.abs(list.at - Date.now())).toBeLessThan(1000)

    // Somebody else sees that a person is here, and Play leads to him.
    bob!.link.enter({ want: 'any' }); expect(await W.pass(5000, () => bob!.link.view.step === 'in')).toBe(true)
    expect(await W.pass(20_000, () => ada!.phase() === 'match' && bob!.phase() === 'match')).toBe(true); expect(bob!.link.view.code).toBe(ada!.link.view.code)
    expect(ada!.link.view.match!.worth).toMatchObject({ counts: 'all' }); expect(ada!.link.view.match!.worth!.prize).toBeGreaterThan(0); expect(k.all('SELECT DISTINCT met FROM matches WHERE game_id = ?', g.id)).toEqual([{ met: 'open' }])
  })
  test('the list may be kept by a cache, because it is the same for everybody and says nothing about anybody', async () => {
    const g = await k.world(2, pot()); W.open(g.id, 'race'); const [ada] = [W.page(g.id, { w: g.ws[0]!, kind: 'race' })]
    ada.link.enter({ want: 'open' }); await W.pass(6000); const { res, list } = await ask(g.id), told = JSON.stringify(list)
    expect(res.headers.get('cache-control')).toMatch(/^public/); expect(res.headers.get('x-now')).toBeNull(); expect(res.headers.get('set-cookie')).toBeNull()
    for (const secret of [ada.link.view.code!, g.ws[0]!, ada.link.view.session!.sessionId, ...ada.link.view.room!.people.map((p) => p.name)]) expect(told).not.toContain(secret)
  })
  test('a private lobby is not on it, and a game for one player has none', async () => {
    const g = await k.world(2, pot()); W.open(g.id, 'race'); const ada = W.page(g.id, { w: g.ws[0]!, kind: 'race' }); ada.link.enter({ want: 'friends' }); await W.pass(6000)
    expect(ada.link.view.step).toBe('in'); expect((await ask(g.id)).list.ways).toEqual([{ key: 'versus', lobbies: [], go: 'open' }])
    const alone = await k.world(1, pot()); expect((await ask(alone.id)).list.ways).toEqual([])
  })
  test('the program does not answer: no list, and no error either', async () => {
    const g = await k.world(1, pot()); W.open(g.id, 'race'); W.down(true); await W.pass(3000)
    const { res, list } = await ask(g.id); expect(res.status).toBe(200); expect(list.ways.every((w) => w.lobbies.length === 0)).toBe(true); W.down(false)
  })
})
