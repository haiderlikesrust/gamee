import path from 'node:path'
import { afterAll, beforeEach, expect, test, vi } from 'vitest'
import { HOUR, kit, SOL, wallet } from './kit'

// What the admin page says about copies and books, and when it says nothing.

const k = await kit('safety')
const { backupAlerts, pumpAlerts, rushAlerts, safetyView } = await import('../src/app/admin/safety-server')
const { BACKUP_STATE } = await import('../src/lib/server/backup-state')
const { demoSend } = await import('../src/lib/server/chain/demo')
const { comparePass } = await import('../src/lib/server/reconcile')
const { holdBooks } = await import('../src/lib/server/db')
const { env } = await import('../src/lib/server/env')
type State = Parameters<typeof backupAlerts>[0]

const T = Date.UTC(2027, 0, 13, 12)
const TO = { dir: 'D:/copies', mirror: 'E:/copies' }
const place = (is: 'data' | 'copies' | 'mirror', disk: string, free = 200e9) => ({ is, path: `${disk}:/${is}`, free, disk })
const good: State = {
  money: { name: 'x', at: T - HOUR }, files: { name: 'x', at: T - 20 * HOUR }, mirrored: { name: 'x', at: T - HOUR }, trouble: null, mirrorTrouble: null,
  places: [place('data', 'C'), place('copies', 'D'), place('mirror', 'E')], lookedAt: T,
}
const titles = (over: Partial<State>, to: { dir: string; mirror: string | null } = TO) => backupAlerts({ ...good, ...over }, to, T).map((a) => a.title)

beforeEach(() => { delete env().BACKUP_DIR })
afterAll(() => { delete env().BACKUP_DIR })

test('silent while all is well, and also in the first 26 hours after a copy', () => {
  expect(titles({})).toEqual([])
  expect(titles({ money: { name: 'x', at: T - 26 * HOUR } })).toEqual([])
})

test('old, missing and failed copies are said once, with what to do', () => {
  expect(titles({ money: { name: 'x', at: T - 27 * HOUR }, files: { name: 'x', at: T - 60 * HOUR } })).toEqual(['The newest backup is 27 hours old'])
  expect(titles({ files: { name: 'x', at: T - 60 * HOUR } })).toEqual(['The newest backup of all games is 3 days old'])
  expect(titles({ money: null, files: null, mirrored: null })).toEqual(['There is no backup yet'])
  expect(titles({ trouble: { at: T, message: 'No.' } })).toEqual(['The last backup failed'])
  expect(titles({ mirrorTrouble: { at: T, message: 'No.' } })).toEqual(['The second backup place does not work'])
})

test('two places that die together are no two places', () => {
  expect(titles({ places: [place('data', 'C'), place('copies', 'C')] }, { ...TO, mirror: null })).toEqual(['Every backup is on the same disk as the site'])
  expect(titles({ places: [place('data', 'C'), place('copies', 'C'), place('mirror', 'C')] })).toEqual(['Every backup is on the same disk as the site'])
  expect(titles({ places: [place('data', 'C'), place('copies', 'D'), place('mirror', 'D')] })).toEqual(['Both backup places are on the same disk'])
  // Copies beside the site are fine as long as the other ones are elsewhere.
  expect(titles({ places: [place('data', 'C'), place('copies', 'C'), place('mirror', 'E')] })).toEqual([])
})

test('a full disk is named', () => {
  const [a] = backupAlerts({ ...good, places: [place('data', 'C', 9.4e9), place('copies', 'D'), place('mirror', 'E')] }, TO, T)
  expect(a).toMatchObject({ title: 'The disk of the site has only 9.4 GB free', text: expect.stringContaining('C:/data') })
})

test('the page says that payouts wait after a restore, and what was moved by hand', async () => {
  // Play money without a folder for copies: nothing to complain about.
  expect(safetyView()).toMatchObject({ alerts: [], backups: null, real: false })
  const g = await k.game({}, { buyers: [wallet()] })
  holdBooks({ why: 'restored', madeAt: T })
  expect(safetyView().alerts).toEqual([{ bad: true, title: 'No treasury pays until the books are compared with the chain', text: expect.stringMatching(/^This site was put back from a copy of 13 January at 12:00 UTC\. .* 0 of 1 games are done\./) }])
  demoSend(k.row(g.id).mint!, k.row(g.id).treasury, wallet(), { quote: SOL / 100n, coin: 0n })
  await comparePass()
  const view = safetyView()
  expect(view.alerts).toEqual([])
  expect(view.books.byHand).toEqual([{ mint: k.row(g.id).mint, name: k.row(g.id).name, what: '0.01 SOL out', at: expect.any(Number) }])
  expect(view.books.report).toMatchObject({ found: { byHand: 1 }, doneAt: expect.any(Number) })

  // A wallet that this seed does not open.
  k.run('UPDATE games SET treasury = ? WHERE id = ?', wallet(), g.id)
  expect(safetyView().alerts).toEqual([])
  const demo = env()
  Object.assign(demo, { CHAIN_MODE: 'devnet', TREASURY_SEED: 't'.repeat(32) })
  // The worker compares the clock with the chain. As long as it has not, the page says so.
  expect(safetyView().alerts[0]!.title).toBe('No round starts or ends, because the clock may be wrong')
  k.kvSet('clock', { at: Date.now(), ahead: 0 })
  try { expect(safetyView().alerts.map((a) => a.title)).toEqual(['TREASURY_SEED does not open one treasury', 'There is no backup yet']) } finally { Object.assign(demo, { CHAIN_MODE: 'demo', TREASURY_SEED: undefined }) }
})

test('with a folder for copies the warnings are there too', () => {
  env().BACKUP_DIR = path.join(k.DATA, 'copies')
  k.run('INSERT INTO kv(key, value, updated_at) VALUES(?,?,?)', BACKUP_STATE, JSON.stringify({ ...good, money: { name: 'x', at: Date.now() - 30 * HOUR } }), 1)
  expect(safetyView().alerts.map((a) => a.title)).toContain('The newest backup is 30 hours old')
})

test('a test program that stays away is named, and it is only bad when no other one works', async () => {
  const { TESTERS_SAID } = await import('../src/lib/server/ai/browser-state'), { kvSet } = await import('../src/lib/server/db'), now = Date.now()
  const here = { url: 'http://172.18.0.4:3500', why: null, at: now - HOUR, most: 1 }, gone = { ...here, url: 'http://172.18.0.5:3500', why: 'It does not answer (ECONNREFUSED).' }
  const said = (...t: object[]) => { kvSet(TESTERS_SAID, t); return rushAlerts(now) }
  expect(said(here, here)).toEqual([])
  // An update takes them away for a moment.
  expect(said(here, { ...gone, at: now - 60_000 })).toEqual([])
  expect(said(here, gone)).toEqual([{ bad: false, title: 'One test program does not work', text: expect.stringMatching(/^The others go on.* 172\.18\.0\.5:3500: It does not answer/) }])
  expect(said(gone)).toMatchObject([{ bad: true, text: expect.stringMatching(/^The worker tests every game by itself/) }])
  expect(said()).toEqual([])
})

test('creator fees that pump.fun pays to somebody else are said, with the names of the games', async () => {
  const { kvSet } = await import('../src/lib/server/db'), { marketKey } = await import('../src/lib/server/fees')
  const fees = { totalBps: 125, creatorBps: 30, othersBps: 95 }, [a, b, c, off] = [await k.game({}), await k.game({}), await k.game({}), await k.game({})]
  const road = (g: { id: string }, way: string) => kvSet(marketKey(g.id), { fees, road: way })
  road(a, 'own'); road(b, 'shared')
  expect(pumpAlerts()).toEqual([])
  road(c, 'lost'); road(off, 'lost')
  // A coin that was launched somewhere else never paid this site.
  k.run(`UPDATE games SET origin = 'registered' WHERE id = ?`, off.id)
  expect(pumpAlerts()).toEqual([{ bad: true, title: 'pump.fun pays the creator fees of one game to somebody else', text: expect.stringContaining(k.row(c.id).name) }])
  k.run(`UPDATE games SET origin = 'launched' WHERE id = ?`, off.id)
  expect(pumpAlerts()[0]!.title).toBe('pump.fun pays the creator fees of 2 games to somebody else')
  k.run(`DELETE FROM kv WHERE key LIKE 'market:%'`)
})

test('the worker rehearses in turns, says a change once, and the owner reads it until it works again', async () => {
  const { chain } = await import('../src/lib/server/chain'), { rehearseNext } = await import('../src/lib/server/pump-watch')
  type Said = Awaited<ReturnType<ReturnType<typeof chain>['rehearse']>>
  const g = await k.game({}), asked: string[] = [], says: Record<string, Said> = { curve: { ok: true }, pool: { ok: true }, claim: null }
  const spy = vi.spyOn(chain(), 'rehearse').mockImplementation(async (what, ref) => { asked.push(what + (ref ? ' ' + ref.gameId : '')); return says[what]! })
  const T0 = Date.now(), MIN = 60_000
  // Before a coin has moved there is only the curve. Then one question a time, and none until it is time again.
  k.run('UPDATE games SET graduated_at = NULL')
  expect(await rehearseNext(T0)).toBeNull()
  expect(await rehearseNext(T0 + MIN)).toBeNull()
  expect(asked).toEqual(['curve'])
  k.run('UPDATE games SET graduated_at = 5 WHERE id = ?', g.id)
  for (const s of [90, 120, 150, 180]) await rehearseNext(T0 + s * 1000)
  expect(asked).toEqual(['curve', `pool ${g.id}`, `claim ${g.id}`])
  expect(pumpAlerts()).toEqual([])

  says.curve = { ok: false, step: 'a buy', why: 'error 3005', changed: true }
  expect(await rehearseNext(T0 + 6 * MIN)).toMatch(/^a buy on the curve would fail now: error 3005\. pump\.fun changed something/)
  expect(pumpAlerts()).toEqual([{ bad: true, title: 'pump.fun changed something, and this site does not fit it any more', text: expect.stringMatching(/Coins on the curve: a buy fails since .*error 3005/) }])
  // Looked at again a minute later. It is said once. An answer that does not come changes nothing.
  asked.length = 0
  expect(await rehearseNext(T0 + 7 * MIN)).toBeNull()
  spy.mockRejectedValueOnce(new Error('offline'))
  await expect(rehearseNext(T0 + 20 * MIN)).rejects.toThrow('offline')
  says.curve = { ok: null, why: 'poor' }
  await rehearseNext(T0 + 21 * MIN); await rehearseNext(T0 + 21 * MIN + 1); await rehearseNext(T0 + 21 * MIN + 2)
  expect(pumpAlerts()).toHaveLength(1)
  says.curve = { ok: true }
  const lines = [await rehearseNext(T0 + 40 * MIN), await rehearseNext(T0 + 40 * MIN + 1), await rehearseNext(T0 + 40 * MIN + 2)].filter(Boolean)
  expect(lines).toEqual(['trades on the curve work again'])
  expect(pumpAlerts()).toEqual([])
  spy.mockRestore()
})

test('a long line of new coins is said before anybody has to ask', async () => {
  const { run, kvSet } = await import('../src/lib/server/db'), { forgetUsual } = await import('../src/lib/server/ai/in-line'), now = Date.now()
  // One game has at most one build that waits.
  const games: string[] = []
  for (let n = 0; n < 30; n++) games.push((await k.game({})).id)
  const job = (n: number, status: string, took: number) => run('INSERT INTO jobs(id, game_id, kind, milestone, status, budget_usd, created_at, started_at, finished_at) VALUES(?,?,?,?,?,?,?,?,?)', `rush-${status}-${n}`, games[n]!, 'milestone', 'playable', status, 1, now + n, took ? now - took : null, took ? now : null)
  for (let n = 0; n < 3; n++) job(n, 'passed', 10 * 60_000)
  kvSet('worker.lease', { until: now + HOUR }); kvSet('builds.at-once', { all: 4, others: 2 })
  for (let n = 0; n < 8; n++) job(n, 'queued', 0)
  forgetUsual()
  expect(rushAlerts()).toEqual([])
  for (let n = 8; n < 30; n++) job(n, 'queued', 0)
  expect(rushAlerts()).toEqual([{ bad: false, title: '30 new coins wait for the first version that the AI makes', text: expect.stringMatching(/^Everybody can play them already.* starts with the newest in about 1\.5 hours\./) }])
})
