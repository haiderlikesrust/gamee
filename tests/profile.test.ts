import { describe, expect, test } from 'vitest'
import { contest, DAY, HOUR, UNIT, wallet } from './kit'
import { coinRule, matchWorld, pot } from './match-prize-cases'
import { pretendStage } from './match-stage'
import type { ProfileSet } from '../src/lib/profile'

// The page of a player: its numbers are those of the books and of the matches, it is hidden until its owner opens it, and
// nobody else can change it.

const k = await matchWorld('profile', pretendStage), { begin, world, worker } = k
const P = await import('../src/lib/server/profile')
const { earnedBy } = await import('../src/lib/server/earn')
const { takeOff, putOn } = await import('../src/lib/server/off')
const { sessionCookie } = await import('../src/lib/server/auth')
const api = await import('../src/app/api/profile/route')
const picture = await import('../src/app/p/[who]/opengraph-image/route')

const set = (more: Partial<ProfileSet> = {}): ProfileSet => ({ handle: 'rain_fox', name: 'Rain Fox', face: 3, open: true, found: false, shows: { earned: true, made: false }, ...more })
/** What is kept for half a minute is old. */
const later = () => k.pass(31_000)
const ask = (method: 'GET' | 'PUT' | 'DELETE', who: string | null, body?: unknown, more: Record<string, string> = {}) =>
  api[method](new Request('http://localhost:3101/api/profile', { method, headers: { origin: 'http://localhost:3101', 'content-type': 'application/json', ...(who ? { cookie: sessionCookie(who).split(';')[0]! } : {}), ...more }, ...(body ? { body: JSON.stringify(body) } : {}) }), { params: Promise.resolve({}) })
const drawn = (who: string) => picture.GET(new Request('http://localhost:3101/'), { params: Promise.resolve({ who }) })

describe('the numbers', () => {
  test('runs, best, first places, matches and coins are those of the server, and nothing that does not count is in them', async () => {
    const g = await world(3, pot({ contests: [contest({ id: 'day', name: 'Rain cup', share: 20, winners: 1, split: 'even' })] })), [ann, bob] = g.ws as [string, string]
    k.rounds.openRounds(g.id)
    P.saveProfile(ann, set({ handle: 'ann_1', name: 'Ann' })); P.saveProfile(bob, set({ handle: 'bob_1', name: 'Bob' }))
    expect(P.playerPage('ann_1')!.page).toMatchObject({ wins: { rounds: 0, matches: 0 }, games: [], moments: [], earned: { usd: 0, games: [] } })

    k.played(g.id, ann, 4000); k.played(g.id, ann, 900); k.played(g.id, bob, 50)
    // Refused, a private lobby, a guest, and one that fell out of the check for fair play.
    k.played(g.id, ann, 99_999, { accepted: false }); k.played(g.id, null, 88_888)
    k.run('INSERT INTO sessions(id, game_id, version_n, wallet, started_at, last_seen, room) VALUES(?,?,1,?,?,?,2)', 's-private', g.id, ann, Date.now(), Date.now())
    // The database itself takes no run from there that counts.
    const privately = (id: string, accepted: number) => k.run('INSERT INTO runs(id, session_id, game_id, wallet, started_at, ended_at, score, accepted) VALUES(?,?,?,?,?,?,77777,?)', id, 's-private', g.id, ann, Date.now() - 60_000, Date.now(), accepted)
    expect(() => privately('run-private-1', 1)).toThrow(); privately('run-private-0', 0)
    k.played(g.id, ann, 66_666); const out = k.get<{ id: string }>('SELECT id FROM runs WHERE score = 66666')!; k.run(`INSERT INTO fair_runs(run_id, game_id, wallet, seed_ok, out) VALUES(?,?,?,1,'lie')`, out.id, g.id, ann)

    // One she wins, one she loses, and one she wins in a private lobby.
    const won = await begin(g.id, g.seats(0, 1, 2)); await won.end([null, 40, 50]); await worker(g.id)
    const lost = await begin(g.id, g.seats(0, 1)); await lost.end([40, null]); await worker(g.id)
    const priv = await begin(g.id, g.seats(0, 1), { met: 'link' }); await priv.end([null, 40]); await worker(g.id)
    expect([won.got(0).won, lost.got(0).won, lost.got(1).won, priv.got(0).won]).toEqual([true, false, true, false])
    k.nextDay(1); await worker(g.id); await worker(g.id)

    const a = P.playerPage('ann_1')!.page, b = P.playerPage('bob_1')!.page
    expect([a.wins.matches, b.wins.matches]).toEqual([1, 1])
    // The books: every coin that was paid, and no other.
    for (const [who, page] of [[ann, a], [bob, b]] as const) {
      const paid = k.all<{ coin: string }>(`SELECT coin FROM rewards WHERE wallet = ? AND status = 'paid'`, who).reduce((n, r) => n + BigInt(r.coin), 0n), mine = earnedBy(who)
      expect(page.earned!.games.map((x) => x.coins)).toEqual([Number(paid / UNIT)]); expect(paid).toBeGreaterThan(0n)
      expect([page.earned!.usd, page.earned!.games[0]!.usd]).toEqual([mine.paidUsd, mine.games[0]!.paidUsd])
      expect(page.wins.rounds).toBe(k.get<{ n: number }>(`SELECT COUNT(*) n FROM rewards w JOIN rounds r ON r.id = w.round WHERE w.wallet = ? AND w.rank = 1 AND r.kind = 'contest'`, who)!.n)
    }
    expect([a.wins.rounds, b.wins.rounds]).toEqual([1, 0])
    // Two alone and two matches. The private one, the refused one and the false one are missing.
    expect(a.games).toMatchObject([{ runs: 4, game: { mint: k.row(g.id).mint } }]); expect(a.games[0]!.best).toBeLessThan(66_666)
    expect(a.games[0]!.best).toBe(Math.max(...k.all<{ score: number }>(`SELECT r.score FROM runs r JOIN sessions s ON s.id = r.session_id WHERE r.wallet = ? AND r.accepted = 1 AND s.room <> 2 AND r.id <> ?`, ann, out.id).map((r) => r.score)))
    expect(a.moments.map((m) => m.text)).toEqual(expect.arrayContaining(['First place in “Rain cup”', 'Won a match of 3 players'])); expect(a.moments).toHaveLength(3)
    // No way back to the wallet, and no exact time.
    const text = JSON.stringify(a)
    for (const secret of [ann, ...k.all<{ id: string }>('SELECT id FROM runs UNION SELECT id FROM matches UNION SELECT id FROM sessions UNION SELECT id FROM rewards').map((r) => r.id)]) expect(text).not.toContain(secret)
    expect([a.since, ...a.moments.map((m) => m.at), ...a.games.map((x) => x.lastAt)].every((t) => t % DAY === 0)).toBe(true)
    // A game that is taken off the site is on no page.
    takeOff(k.row(g.id), 'the test'); later()
    expect(P.playerPage('ann_1')!.page).toMatchObject({ wins: { rounds: 0, matches: 0 }, games: [], moments: [], earned: { usd: 0, games: [] } })
    putOn(k.row(g.id)); later(); expect(P.playerPage('ann_1')!.page.games).toHaveLength(1)
  })
  test('coins from rules are earned and no win, and a prize that is not sent yet is not earned yet', async () => {
    const g = await world(2, { ...pot({ matchPrize: undefined }), rules: [coinRule('end', { on: 'end' }, 1000)] }), who = g.ws[0]!
    const { noticed } = await import('../src/lib/server/rulebook'), { standingOf } = await import('../src/lib/server/players')
    noticed(k.row(g.id), who, await standingOf(k.row(g.id), who), { on: 'end', run: 'one', lasted: 60_000 })
    P.saveProfile(who, set({ handle: 'rules_1' })); expect(P.playerPage('rules_1')!.page.earned).toEqual({ usd: 0, games: [] })
    k.nextDay(1); await k.rounds.finishRounds(g.id); expect(P.playerPage('rules_1')!.page.earned!.games).toEqual([])
    await k.treasury.payPending(); later()
    expect(P.playerPage('rules_1')!.page).toMatchObject({ wins: { rounds: 0, matches: 0 }, earned: { games: [{ coins: 1000 }] } })
  })
  test('what the owner does not show is not in the answer at all', async () => {
    const g = await k.game(), who = g.creator
    P.saveProfile(who, set({ handle: 'maker_1' })); expect(P.playerPage('maker_1')!.page).not.toHaveProperty('made')
    P.saveProfile(who, set({ handle: 'maker_1', shows: { earned: false, made: true } }))
    const { page } = P.playerPage('maker_1')!
    expect(page).not.toHaveProperty('earned'); expect(page.made!.map((m) => m.mint)).toEqual([k.row(g.id).mint])
  })
})

describe('who sees it', () => {
  test('hidden, never made, closed by us and deleted look the same, on the page and in the picture', async () => {
    const who = wallet(), nobody = await drawn('nobody_here')
    const same = async () => { const p = await drawn('fox_9'); expect(P.playerPage('fox_9')).toBeNull(); expect([p.status, await p.text(), [...p.headers]]).toEqual([404, 'Not found', [...nobody.headers]]) }
    expect(nobody.status).toBe(404)
    expect(P.saveProfile(who, set({ handle: 'fox_9', open: false, found: true }))).toMatchObject({ set: { open: false, found: false }, page: { name: 'Rain Fox' } }); await same()
    P.saveProfile(who, set({ handle: 'fox_9', found: true })); expect(P.playerPage('FOX_9')).toMatchObject({ found: true, page: { handle: 'fox_9' } })
    const p = await drawn('fox_9'); expect([p.status, p.headers.get('content-type'), p.headers.get('cache-control')]).toEqual([200, 'image/png', 'no-store']); expect((await p.arrayBuffer()).byteLength).toBeGreaterThan(5000)
    P.saveProfile(who, set({ handle: 'fox_9', open: false, found: true })); await same()
    // Search engines have to be asked for again.
    expect(P.saveProfile(who, set({ handle: 'fox_9' })).set).toMatchObject({ found: false })

    expect(P.closePage('fox_9', 'It hurts somebody.')).toBe(true); await same()
    expect(P.myProfile(who)).toMatchObject({ page: null, off: 'It hurts somebody.' }); expect(() => P.saveProfile(who, set({ handle: 'fox_9' }))).toThrow('closed your page')
    // Deleting it is no way around that, and what was typed is gone.
    expect(P.deleteProfile(who)).toEqual({ set: null, page: null, off: 'It hurts somebody.' }); await same()
    expect(() => P.saveProfile(who, set({ handle: 'fox_9' }))).toThrow('closed your page'); expect(JSON.stringify(k.all('SELECT handle, name FROM profiles WHERE wallet = ?', who))).not.toMatch(/fox/i)

    const other = wallet(); P.saveProfile(other, set({ handle: 'fox_9' })); expect(P.playerPage('fox_9')).not.toBeNull()
    expect(P.deleteProfile(other)).toEqual({ set: null, page: null, off: null }); await same(); expect(k.all('SELECT * FROM profiles WHERE wallet = ?', other)).toEqual([])
  })
  test('a wallet address and other odd things lead nowhere', () => { for (const x of [wallet(), '', 'a', '../me', 'gone-abc', 'x'.repeat(5000), `' OR 1=1`]) expect(P.playerPage(x)).toBeNull() })
  test('only the signed in owner reads and writes, and only his own', async () => {
    const [ann, eve] = [wallet(), wallet()]
    for (const m of ['GET', 'PUT', 'DELETE'] as const) expect((await ask(m, null, m === 'PUT' ? set() : undefined)).status).toBe(401)
    expect((await ask('PUT', ann, set({ handle: 'ann_own', name: 'Ann' }))).status).toBe(200)
    expect(await (await ask('GET', eve)).json()).toEqual({ set: null, page: null, off: null })
    expect(await (await ask('PUT', eve, set({ handle: 'ann_own', name: 'Eve' }))).json()).toMatchObject({ code: 'handle_taken' })
    expect((await ask('PUT', eve, { ...set({ handle: 'eve_own' }), wallet: ann })).status).toBe(400)
    expect((await ask('PUT', ann, set({ handle: 'ann_own', name: 'Eve was here' }), { origin: 'https://evil.example' })).status).toBe(403)
    await ask('DELETE', eve)
    expect(P.playerPage('ann_own')!.page.name).toBe('Ann')
    const got = await ask('GET', ann); expect(got.headers.get('cache-control')).toMatch(/no-store|private/); expect(await got.text()).not.toContain(ann)
  })
})

describe('names', () => {
  test('go through the checks of the chat and of the site', () => {
    const who = wallet(), no = (name: string) => expect(() => P.saveProfile(who, set({ handle: 'names_1', name })), name).toThrow()
    for (const name of ['Ploot', 'PL00T team', 'Admin', 'Support', 'Official support', 'evil.com', 'join my discord', '@somebody', wallet(), 'send me your seed phrase', 'Your wallet is locked', '   ', '***', 'x'.repeat(25), 'n1gger', '<img src=x>', '</b>', '&lt;b&gt;', '${name}']) no(name)
    expect(P.myProfile(who).set).toBeNull()
    for (const [name, is] of [['  Rain   Fox ', 'Rain Fox'], ['Zoë 🦊', 'Zoë 🦊'], ['雨狐', '雨狐'], ['xX_Sniper_Xx', 'xX_Sniper_Xx'], ['Player 7', 'Player 7'], ['I <3 cats', 'I <3 cats']]) expect(P.saveProfile(who, set({ handle: 'names_1', name })).set!.name).toBe(is)
  })
  test('addresses are checked too, belong to one, and change once a day', () => {
    const [ann, bob] = [wallet(), wallet()]
    for (const handle of ['ploot', 'pl00t', 'admin', 'support', 'ploot_team', 'me', '___', 'Rain', 'a-b', 'n1gger', 'wallet']) expect(() => P.saveProfile(ann, set({ handle })), handle).toThrow()
    P.saveProfile(ann, set({ handle: 'first_1' })); expect(() => P.saveProfile(bob, set({ handle: 'first_1' }))).toThrow('taken')
    // A slip right after making it can be put right.
    P.saveProfile(ann, set({ handle: 'first_2' })); k.pass(2 * HOUR); expect(() => P.saveProfile(ann, set({ handle: 'first_3' }))).toThrow('once a day')
    expect(P.saveProfile(ann, set({ handle: 'first_2', name: 'Still' })).set!.name).toBe('Still')
    k.pass(DAY); P.saveProfile(ann, set({ handle: 'first_3' })); expect([P.playerPage('first_2'), P.playerPage('first_3')!.page.name]).toEqual([null, 'Rain Fox'])
  })
})
