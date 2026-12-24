import path from 'node:path'
import { afterAll, beforeEach, expect, test } from 'vitest'
import { HOUR, kit, SOL, wallet } from './kit'

// What the admin page says about copies and books, and when it says nothing.

const k = await kit('safety')
const { backupAlerts, safetyView } = await import('../src/app/admin/safety-server')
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
