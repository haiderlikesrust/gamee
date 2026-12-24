import { readdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { newVisit, type FairView } from '../src/lib/fair-wire'
import type { Contest, Economy } from '../src/lib/types'
import { fairKit, playAgainHere, resetMachine } from './fair-kit'
import { contest, fees, HOUR, plan, wallet } from './kit'

// A copy of the site comes back while a run waits for the owner: nobody is paid twice and nobody is forgotten. And
// the two routes of the check, the way a browser calls them.

vi.mock('../src/lib/server/ai/again', async (real) => ({ ...(await real<object>()), playAgain: playAgainHere }))

const owner = wallet()
const k = await fairKit('fair-restore', { ADMIN_WALLETS: owner })
const { all, get } = k
const { comparePass } = await import('../src/lib/server/reconcile')
const { payoutsHeld } = await import('../src/lib/server/stops')
const B = await import('../src/lib/server/backups')
const auth = await import('../src/lib/server/auth')

const SECOND = 1000, PLACE = path.join(k.DATA, 'elsewhere')
const paying = (contests: Contest[]): Partial<Economy> => ({ treasury: plan({ fees: fees({ prizes: 100 }), contests }) })
const ten = contest({ id: 'ten', name: 'Ten minutes', every: 'minute', step: 10, share: 5, winners: 3 })

beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })
afterEach(() => { resetMachine(); vi.restoreAllMocks() })

interface Sent { memo: string | null; signed: boolean; others: { wallet: string; coin: string }[] }
const sent = () => all<{ tx: string }>('SELECT tx FROM demo_txs ORDER BY id').map((t) => JSON.parse(t.tx) as Sent).filter((t) => t.signed && t.memo?.startsWith('reward:')).map((t) => ({ id: t.memo!.slice(7), wallet: t.others[0]!.wallet }))
const TABLES = ['demo_pools', 'demo_balances', 'demo_txs']
/** The disk is gone, tapes and all, and the newest copy comes back. The chain goes on. */
async function disaster() {
  const kept = TABLES.map((t) => all<Record<string, string | number>>(`SELECT * FROM ${t}`))
  k.db().close()
  delete (globalThis as { __plootDb?: DatabaseSync }).__plootDb
  for (const n of readdirSync(k.DATA)) if (n !== 'elsewhere') rmSync(path.join(k.DATA, n), { recursive: true, maxRetries: 5 })
  await B.restoreCopy({ copy: (await B.listCopies(PLACE))[0]! })
  TABLES.forEach((t, i) => {
    k.run(`DELETE FROM ${t}`)
    for (const r of kept[i]!) k.run(`INSERT INTO ${t}(${Object.keys(r).join(',')}) VALUES(${Object.keys(r).map(() => '?').join(',')})`, ...Object.values(r))
  })
  expect(payoutsHeld()).toMatch('put back from a copy')
}

/** Four players, the first with a made-up score. Up to the end of the round. */
async function played() {
  k.on()
  const who = [wallet(), wallet(), wallet(), wallet()], g = await k.game(paying([ten]), { buyers: who })
  k.rounds.openRounds(g.id)
  const pages = []
  for (const [i, w] of who.entries()) { const p = await k.open(g.id, w); pages.push(p); await p.run(i ? { score: 100 } : { score: 900, tape: { score: 1 } }); await p.send() }
  return { g, who, pages }
}
const toEnd = (id: string) => { const r = get<{ ends_at: number }>(`SELECT ends_at FROM rounds WHERE game_id = ? AND status = 'running' ORDER BY ends_at LIMIT 1`, id)!; k.pass(r.ends_at + 11 * SECOND - Date.now()) }
const states = (id: string) => Object.fromEntries(k.rewards(id).map((r) => [r.wallet, r.status]))
const paid = (who: string[]) => Object.fromEntries(who.map((w) => [w, 'paid']))

describe('a copy that comes back', () => {
  test('with a run on the list of the owner: it is still there, and can be paid', { timeout: 60_000 }, async () => {
    const { g, who } = await played()
    toEnd(g.id); await k.work(g.id)
    expect(states(g.id)).toEqual(paid(who.slice(1)))
    await B.makeCopy(PLACE, 'hour')
    k.pass(HOUR)
    await disaster()
    await k.work(g.id)
    expect(sent().filter((s) => who.includes(s.wallet))).toHaveLength(3)
    await comparePass()
    await k.work(g.id, 3)
    await k.tapes.tidyTapes()
    expect(states(g.id)).toEqual(paid(who.slice(1)))
    const lines = k.view.fairView().doubts.filter((h) => h.game.id === g.id)
    expect(lines).toMatchObject([{ wallet: who[0], tape: null }])
    await k.view.fairOrder({ do: 'pay', id: lines[0]!.id }, owner)
    await k.work(g.id, 2)
    expect(sent().filter((s) => s.wallet === who[0])).toHaveLength(1)
    await k.walletFits(g.id)
  })

  test('from before the owner said "pay": the chain knows that it was sent, and it is not sent again', { timeout: 60_000 }, async () => {
    const { g, who } = await played()
    toEnd(g.id); await k.work(g.id)
    await B.makeCopy(PLACE, 'hour')
    const { id } = k.view.fairView().doubts.find((h) => h.game.id === g.id)!
    await k.view.fairOrder({ do: 'pay', id }, owner)
    await k.work(g.id)
    expect(sent().filter((s) => s.wallet === who[0])).toHaveLength(1)
    await disaster()
    await comparePass()
    await k.work(g.id, 3)
    expect(states(g.id)[who[0]!]).toBe('paid')
    expect(k.view.fairView().doubts.filter((h) => h.game.id === g.id)).toEqual([])
    await expect(k.view.fairOrder({ do: 'pay', id }, owner)).rejects.toThrow('decided')
    await k.work(g.id, 2)
    expect(sent().filter((s) => s.wallet === who[0])).toHaveLength(1)
    await k.walletFits(g.id)
  })

  test('from before the round was over: it is settled again, and the made-up score has no place again', { timeout: 60_000 }, async () => {
    const { g, who } = await played()
    await B.makeCopy(PLACE, 'hour')
    toEnd(g.id); await k.work(g.id)
    expect(sent().filter((s) => who.includes(s.wallet)).map((s) => s.wallet).sort()).toEqual(who.slice(1).sort())
    await disaster()
    await comparePass()
    await k.work(g.id, 2)
    // Without the tapes nothing can be played again.
    k.pass(80 * SECOND)
    await k.work(g.id, 2)
    expect(sent().filter((s) => s.wallet === who[0])).toEqual([])
    for (const w of who.slice(1)) expect(sent().filter((s) => s.wallet === w)).toHaveLength(1)
    await k.walletFits(g.id)
  })
})

describe('the routes', async () => {
  const { GET: ask, PUT: put } = await import('../src/app/api/games/[slug]/tape/route')
  const { GET: list, POST: say } = await import('../src/app/api/admin/fair/route')
  const { POST: runRoute } = await import('../src/app/api/games/[slug]/run/route')
  const { tapeUrl } = await import('../src/lib/fair-wire')
  const at = 'http://localhost:3101', head = (w: string | null) => ({ origin: at, ...(w ? { cookie: auth.sessionCookie(w).split(';')[0]! } : {}) })
  const answer = async (r: Response): Promise<Record<string, unknown>> => ({ status: r.status, ...(await r.json() as object) })

  test('a tape goes in as bytes, once, and only from its player', async () => {
    const { g, who, pages } = await played(), p = pages[1]!, mint = k.row(g.id).mint!
    const params = Promise.resolve({ slug: mint }), url = (nth: number) => at + tapeUrl(mint, p.sessionId, p.visit, nth)
    const send = async (nth: number, w: string | null, body: Uint8Array) => answer(await put(new Request(url(nth), { method: 'PUT', body: Buffer.from(body), headers: { ...head(w), 'content-type': 'application/octet-stream' } }), { params }))
    expect(await send(1, null, p.kept.get(1)!)).toMatchObject({ status: 401 })
    expect(await send(1, who[0]!, p.kept.get(1)!)).toMatchObject({ status: 404, code: 'no_run' })
    expect(await send(1, who[1]!, p.kept.get(1)!)).toMatchObject({ status: 409, code: 'have_it' })
    await p.run({ score: 400 })
    expect(await answer(await ask(new Request(url(0), { headers: head(who[1]!) }), { params }))).toMatchObject({ status: 200, tape: { visit: p.visit, upTo: 2, have: [1] } })
    expect(await send(2, who[1]!, p.kept.get(2)!)).toEqual({ status: 200, tape: null })
    expect(await answer(await ask(new Request(`${at}/api/games/${mint}/tape?session=x&visit=y&nth=1`, { headers: head(who[1]!) }), { params }))).toMatchObject({ status: 400 })
    // A request from another site is no request of this player.
    expect((await put(new Request(url(2), { method: 'PUT', body: 'x', headers: { ...head(who[1]!), origin: 'https://evil.example' } }), { params })).status).toBe(403)
  })

  test('a run says which visit it is in, and nonsense about it stops no run', async () => {
    const { g, who } = await played(), mint = k.row(g.id).mint!, params = Promise.resolve({ slug: mint })
    const s = await k.play.startSession(k.row(g.id), who[1]!)
    const post = async (body: unknown) => answer(await runRoute(new Request(`${at}/api/games/${mint}/run`, { method: 'POST', body: JSON.stringify(body), headers: { ...head(who[1]!), 'content-type': 'application/json' } }), { params }))
    const started = await post({ action: 'start', sessionId: s.sessionId, visit: 'short', nth: -4, seed: 'dice' })
    expect(started).toMatchObject({ status: 200, runId: expect.any(String) })
    k.pass(20 * SECOND)
    expect(await post({ action: 'end', sessionId: s.sessionId, runId: started.runId, score: 5, played: { acts: 0, minutes: 0, of: 1 } })).toMatchObject({ status: 200, accepted: false, reason: expect.stringContaining('Nobody played') })
    expect(await post({ action: 'seed', sessionId: s.sessionId })).toMatchObject({ status: 400 })
    expect(await post({ action: 'seed', sessionId: s.sessionId, visit: newVisit(), nth: 2 })).toMatchObject({ status: 200, seed: expect.any(Number) })
    // A page from before there were tapes.
    const old = await post({ action: 'start', sessionId: s.sessionId })
    k.pass(20 * SECOND)
    expect(await post({ action: 'end', sessionId: s.sessionId, runId: old.runId, score: 5 })).toMatchObject({ status: 200, accepted: true })
  })

  test('only the owner sees the list and presses its buttons', async () => {
    const { g, who } = await played()
    toEnd(g.id); await k.work(g.id)
    const params = Promise.resolve({}), url = `${at}/api/admin/fair`
    const post = async (w: string | null, body: unknown) => answer(await say(new Request(url, { method: 'POST', body: JSON.stringify(body), headers: { ...head(w), 'content-type': 'application/json' } }), { params }))
    expect((await list(new Request(url, { headers: head(who[0]!) }), { params })).status).toBe(403)
    expect((await list(new Request(url), { params })).status).toBe(401)
    const v = await (await list(new Request(url, { headers: head(owner) }), { params })).json() as FairView
    const mine = v.doubts.find((h) => h.game.id === g.id)!
    expect(mine).toMatchObject({ wallet: who[0], text: 'Ten minutes, place 1', score: 900, version: 1, tape: { runs: 1, minutes: 1 }, differs: { runs: 3, other: 0 } })
    expect(await post(who[0]!, { do: 'pay', id: mine.id })).toMatchObject({ status: 403 })
    expect(await post(owner, { do: 'steal', id: mine.id })).toMatchObject({ status: 400 })
    expect(await post(owner, { do: 'back', id: mine.id })).toMatchObject({ status: 400 })
    expect(await post(owner, { do: 'no', id: mine.id })).toMatchObject({ status: 200 })
    expect(await post(owner, { do: 'pay', id: mine.id })).toMatchObject({ status: 409, code: 'decided' })
    expect(get('SELECT decided_by, state FROM fair_doubts WHERE id = ?', mine.id)).toEqual({ decided_by: owner, state: 'no' })
  })
})
