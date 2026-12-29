import { describe, expect, test } from 'vitest'
import type { Brief } from '../src/lib/brief'
import { blankEconomy } from '../src/lib/rules'
import { draftSchema, type Draft } from '../src/lib/types'
import { kit, wallet } from './kit'

const k = await kit('brief')
const { all, get, kvSet, run } = await import('../src/lib/server/db')
const B = await import('../src/lib/server/brief')
const { CAN, saysOf } = await import('../src/lib/server/ai/ask/can')
const { sessionCookie } = await import('../src/lib/server/auth')
const { saveImage } = await import('../src/lib/server/uploads')
const { default: sharp } = await import('sharp')
const route = await import('../src/app/api/games/[slug]/brief/route')
const game = await import('../src/app/api/games/[slug]/route')

const must = (id: string, text: string, step: Brief['must'][number]['step'] = 'core') => ({ id, text, step })
const BRIEF: Brief = { game: 'A shooter in an old mall.', must: [must('m1', 'The lamps flicker.', 'playable'), must('m2', 'The last wave has a giant rat.')], never: ['Blood.'], not: [{ wish: 'multiplayer', id: 'together' }], coins: [] }

describe('what is kept', () => {
  test('every line is plain text, once, and nothing impossible stands among what must be in', () => {
    const b = B.settleBrief({
      game: 'A shooter\u202E in\n\na mall.', never: ['Blood.', 'blood.', ' '], not: [{ wish: 'hats', id: 'nonsense' }], coins: [],
      must: [must('m1', 'The  lamps\tflicker.'), must('m1', 'A second line with the same id.'), must('m3', 'Players join over the internet with their friends.')],
    })
    expect(b.game).toBe('A shooter in a mall.')
    expect(b.never).toEqual(['Blood.'])
    expect(b.must.map((m) => m.text)).toEqual(['The lamps flicker.', 'A second line with the same id.'])
    expect(new Set(b.must.map((m) => m.id)).size).toBe(2)
    expect(b.not).toEqual([{ wish: 'Players join over the internet with their friends.', id: 'together' }])
  })
  test('new words are a new line to build, old words keep their place', () => {
    const b = B.settleBrief({ ...BRIEF, must: [must('m1', 'The lamps are red.'), BRIEF.must[1]!] }, BRIEF)
    expect(b.must[0]!.id).not.toBe('m1')
    expect(b.must[1]).toEqual(BRIEF.must[1])
  })
})

describe('with a launch', () => {
  const draft = async (more: Partial<Draft> = {}): Promise<Draft> => ({
    name: 'Mall Watch', symbol: 'MALL', description: '', links: {}, prompt: 'A shooter in an old mall, with waves of robots', builder: 'claude', higgsfield: false, plugins: {},
    logo: await saveImage(await sharp({ create: { width: 200, height: 200, channels: 3, background: '#2a9fd6' } }).png().toBuffer(), { width: 512, height: 512 }),
    economy: blankEconomy(), settings: { dials: {}, look: {}, minutes: 0, news: '', wishes: {}, never: '' }, ...more,
  })
  const launched = async (d: unknown, who = wallet()) => {
    const p = await k.launch.prepareLaunch(d, who, 0n)
    await k.launch.settleIntent(p.signable.intent, `demo:${p.signable.intent}`, who)
    return p.gameId
  }
  test('it stays with the game, and is not in the public answer', async () => {
    const who = wallet()
    const id = await launched(await draft({ brief: BRIEF }), who)
    expect(B.storedBrief(id)).toEqual(BRIEF)
    const row = k.row(id)
    const open = JSON.stringify(await (await (game.GET as unknown as (r: Request, c: unknown) => Promise<Response>)(new Request('http://localhost:3101/api/x'), { params: Promise.resolve({ slug: row.slug }) })).json())
    expect(open).not.toContain('giant rat')
    expect(open).not.toContain('Blood')
  })
  test('without one everything is as before', async () => {
    const id = await launched(await draft())
    expect(all('SELECT * FROM briefs WHERE game_id = ?', id)).toEqual([])
    expect(k.row(id).status).toBe('live')
  })
  test('a broken one never stops a launch', async () => {
    const d = { ...await draft(), brief: { game: 5, must: 'x' } }
    expect(draftSchema.parse(d).brief).toBeUndefined()
    expect(k.row(await launched(d)).status).toBe('live')
  })
  test('a launch nobody signed leaves none behind', async () => {
    const p = await k.launch.prepareLaunch(await draft({ brief: BRIEF }), wallet(), 0n)
    expect(B.storedBrief(p.gameId)).not.toBeNull()
    run(`DELETE FROM intents WHERE game_id = ?`, p.gameId)
    for (const t of ['versions', 'events']) run(`DELETE FROM ${t} WHERE game_id = ?`, p.gameId)
    run('DELETE FROM games WHERE id = ?', p.gameId)
    expect(B.storedBrief(p.gameId)).toBeNull()
  })
})

describe('in the studio', () => {
  type Handler = (req: Request, c: { params: Promise<never> }) => Promise<Response>
  const call = async (method: 'GET' | 'PUT', slug: string, who: string | null, body?: unknown) => {
    const res = await (route[method] as unknown as Handler)(new Request('http://localhost:3101/api/x', {
      method, ...(body === undefined ? {} : { body: JSON.stringify(body) }), headers: { origin: 'http://localhost:3101', ...(who ? { cookie: sessionCookie(who).split(';')[0]! } : {}) },
    }), { params: Promise.resolve({ slug }) as Promise<never> })
    return { status: res.status, body: await res.json() as never as ReturnType<typeof B.briefView> }
  }
  const news = (id: string) => k.games.gameDetail(k.row(id)).changes.map((c) => c.text)

  test('only the creator reads and changes it, and players hear that it changed, not what', async () => {
    const g = await k.game()
    B.saveBrief(g.id, BRIEF)
    expect((await call('GET', g.slug, null)).status).toBe(401)
    expect((await call('GET', g.slug, wallet())).status).toBe(403)
    expect((await call('PUT', g.slug, wallet(), BRIEF)).status).toBe(403)
    const seen = await call('GET', g.slug, g.creator)
    expect(seen.body).toMatchObject({ brief: BRIEF, fresh: false, not: [{ wish: 'multiplayer', says: CAN.together.says, possible: false }] })
    expect((await call('PUT', g.slug, g.creator, { ...BRIEF, never: ['Blood.', 'Clowns.'] })).body.brief.never).toEqual(['Blood.', 'Clowns.'])
    expect(news(g.id)).toEqual(['The creator changed the brief, which says what the AI should build. It counts from the next build step.'])
    await call('PUT', g.slug, g.creator, { ...BRIEF, never: ['Blood.', 'Clowns.'] })
    expect(news(g.id)).toHaveLength(1)
    expect((await call('PUT', g.slug, g.creator, { ...BRIEF, must: Array.from({ length: 13 }, (_, i) => must(`x${i}`, `Line ${i}`)) })).status).toBe(400)
  })

  test('it is found under the address of the coin, which is what the studio asks with', async () => {
    const g = await k.game()
    B.saveBrief(g.id, BRIEF)
    const mint = k.row(g.id).mint!
    expect((await call('GET', mint, g.creator)).body).toMatchObject({ brief: BRIEF, look: 'soft', recovered: false })
    expect((await call('PUT', mint, g.creator, { ...BRIEF, never: ['Clowns.'] })).body.brief.never).toEqual(['Clowns.'])
  })

  test('a line about another look is put aside with the reason, and the game says itself how it is drawn', async () => {
    const g = await k.game()
    const wants = { ...BRIEF, not: [], must: [must('m1', 'The lamps flicker.'), must('m2', 'It looks photorealistic.')] }
    B.saveBrief(g.id, wants)
    expect(B.briefView(k.row(g.id))).toMatchObject({ must: [{ text: 'The lamps flicker.' }], not: [{ wish: 'It looks photorealistic.', id: 'look', says: saysOf('look', 'soft'), possible: false }] })
    // Its base can get another look later. This game keeps the one its files have.
    k.publish(g.id, { look: 'real' })
    B.saveBrief(g.id, wants)
    expect(B.briefView(k.row(g.id))).toMatchObject({ look: 'real', must: [{ text: 'The lamps flicker.' }, { text: 'It looks photorealistic.' }], not: [] })
  })

  test('a game that was put back from the chain has lost its brief, and the page can say so', async () => {
    const g = await k.game()
    expect(B.briefView(k.row(g.id))).toMatchObject({ fresh: true, recovered: false })
    kvSet(`recovered:${g.id}`, { at: 1 })
    expect(B.briefView(k.row(g.id))).toMatchObject({ fresh: true, recovered: true })
  })

  test('a game from before starts with what its description says, and nothing is saved by looking', async () => {
    const g = await k.game()
    run('UPDATE games SET prompt = ? WHERE id = ?', 'A race through the rain. No blood. The car must be yellow. With friends online.', g.id)
    const { body } = await call('GET', g.slug, g.creator)
    expect(body).toMatchObject({ fresh: true, brief: { must: [{ text: 'The car must be yellow.' }], never: ['Blood.'], not: [{ id: 'together' }] } })
    expect(get('SELECT 1 FROM briefs WHERE game_id = ?', g.id)).toBeUndefined()
  })

  test('each line says where it stands', async () => {
    const g = await k.game()
    B.saveBrief(g.id, { ...BRIEF, must: [must('a', 'The car is yellow.', 'playable'), must('b', 'A bridge breaks.'), must('c', 'Night races.', 'world'), must('d', 'Quiet music.', 'polish')] })
    const states = () => Object.fromEntries(B.briefView(k.row(g.id)).must.map((m) => [m.id, [m.state, m.comes ?? m.version]]))
    expect(states()).toEqual({ a: ['next', 'playable'], b: ['next', 'core'], c: ['next', 'world'], d: ['next', 'polish'] })
    k.publish(g.id)
    const n = k.row(g.id).version_n!
    for (const m of ['playable', 'core']) run(`INSERT INTO jobs(id, game_id, kind, milestone, status, budget_usd, created_at, finished_at) VALUES(?,?,'milestone',?,'passed',1,1,1)`, `j-${m}`, g.id, m)
    B.noteBuilt(g.id, n, [{ id: 'a', ok: true }, { id: 'b', ok: false, why: 'There is no water in this game.' }])
    expect(states()).toMatchObject({ a: ['in', n], b: ['tried', 'world'], c: ['next', 'world'] })
    expect(B.briefView(k.row(g.id)).must[1]).toMatchObject({ why: 'There is no water in this game.' })
    // The version that brought it is taken down: it is not in the game any more.
    run(`UPDATE versions SET status = 'rolled_back' WHERE game_id = ? AND n = ?`, g.id, n)
    run('UPDATE games SET version_n = ? WHERE id = ?', n - 1, g.id)
    expect(states().a![0]).toBe('next')
  })
})
