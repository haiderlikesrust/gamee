import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest'

// What games keep for their players is copied and put back as well. It never stops a copy of the money, and an old state
// of it never takes the place of a newer one.

const disk = vi.hoisted(() => ({ free: 0 }))
vi.mock('node:fs/promises', async (real) => {
  const fs = await real<typeof import('node:fs/promises')>()
  return { ...fs, statfs: async (p: string) => { const s = await fs.statfs(p); return disk.free ? { ...s, bsize: 1, bavail: disk.free } : s } }
})

const ROOT = mkdtempSync(path.join(tmpdir(), 'ploot-backup-saves-'))
const [DATA, PLACE, MIRROR] = [path.join(ROOT, 'data'), path.join(ROOT, 'copies'), path.join(ROOT, 'disk2', 'copies')]
Object.assign(process.env, { DATA_DIR: DATA, BACKUP_DIR: PLACE, BACKUP_MIRROR: MIRROR, CHAIN_MODE: 'demo', AI_MODE: 'demo', SITE_URL: 'http://localhost:3107' })
const D = await import('../src/lib/server/db')
const B = await import('../src/lib/server/backups')
const V = await import('../src/lib/server/saves')

const HOUR = 3_600_000, GB = 1024 ** 3
const T0 = Date.UTC(2027, 0, 13, 11, 30)
const holder = globalThis as unknown as { __plootDb?: DatabaseSync }
const close = () => { holder.__plootDb?.close(); delete holder.__plootDb; V.closeSaves() }
const T = (n: number) => JSON.stringify({ start: { level: n }, keep: {} })
const put = (n: number, wallet = 'ada', text = T(n)) => { V.freshLimits(); return V.writeSave({ gameId: 'g', wallet, address: 'x', text, rev: V.savedFor('g', wallet)?.rev ?? 0, version: 1 }) }
const level = (wallet = 'ada') => { const s = V.savedFor('g', wallet); return s ? (JSON.parse(s.text) as { start: { level: number } }).start.level : null }

beforeEach(() => { disk.free = 0; mkdirSync(path.dirname(MIRROR), { recursive: true }); D.db(); vi.spyOn(console, 'error').mockImplementation(() => {}) })
afterEach(() => { vi.restoreAllMocks(); close(); for (const n of readdirSync(ROOT)) rmSync(path.join(ROOT, n), { recursive: true, force: true, maxRetries: 5 }) })
afterAll(() => rmSync(ROOT, { recursive: true, force: true }))

test('every kind of copy has it, whole and checked, also while players write, and so has the second place', async () => {
  put(3)
  let n = 3, busy = true
  const writes = (async () => { while (busy) { put(++n); await new Promise((r) => setTimeout(r, 1)) } })()
  const day = await B.makeCopy(PLACE, 'day', T0), hour = await B.makeCopy(PLACE, 'hour', T0 + HOUR)
  busy = false
  await writes
  for (const c of [day, hour]) {
    expect(c.paper.saves).toEqual({ bytes: expect.any(Number), sha256: expect.stringMatching(/^[0-9a-f]{64}$/) })
    expect(readdirSync(c.dir).sort()).toEqual(['copy.json', 'games', 'ploot.db', 'saves.db', 'uploads'].filter((f) => existsSync(path.join(c.dir, f))))
    expect(await B.checkDatabase(path.join(c.dir, 'saves.db'))).toMatchObject({ saves: true })
  }
  await B.mirrorCopy(hour, MIRROR)
  for (const c of await B.listCopies(MIRROR)) expect([c.name, existsSync(path.join(c.dir, 'saves.db')), !!c.paper.saves]).toEqual([c.name, true, true])
  expect((await B.listCopies(MIRROR)).length).toBe(2)
})

test('a site where nobody has saved anything has none in its copies, and nothing makes the file', async () => {
  const c = await B.makeCopy(PLACE, 'day', T0)
  expect([c.paper.saves, existsSync(path.join(c.dir, 'saves.db')), existsSync(V.savesFile())]).toEqual([undefined, false, false])
  V.forgetWallet('ada'); V.tidySaves(T0, true); V.forgetGame('g')
  expect([V.savedFor('g', 'ada'), existsSync(V.savesFile())]).toEqual([null, false])
})

test('when it is large and the disk is not, the money is copied without it', async () => {
  for (let i = 0; i < 200; i++) put(i, `w${i}`, JSON.stringify({ start: {}, keep: { t: 'x'.repeat(30_000) + i } }))
  V.closeSaves()
  // Six megabytes: more than a hundredth of what is left after the last gigabyte, and less than a twentieth.
  disk.free = GB + 300 * 1024 ** 2
  expect((await B.makeCopy(PLACE, 'day', T0)).paper.saves).toBeTruthy()
  const hour = await B.makeCopy(PLACE, 'hour', T0 + HOUR)
  expect([hour.paper.saves, existsSync(path.join(hour.dir, 'saves.db')), hour.paper.db!.bytes > 0]).toEqual([undefined, false, true])
  expect((await B.makeCopy(PLACE, 'hand', T0 + 2 * HOUR)).paper.saves).toBeTruthy()
})

test('a broken file stops no copy', async () => {
  put(1); V.closeSaves()
  for (const n of ['saves.db', 'saves.db-wal', 'saves.db-shm']) rmSync(path.join(DATA, n), { force: true })
  writeFileSync(V.savesFile(), 'this is no database, and it is long enough to look like one. '.repeat(100))
  const c = await B.makeCopy(PLACE, 'day', T0)
  expect([c.paper.saves, readdirSync(c.dir).some((n) => n.startsWith('saves'))]).toEqual([undefined, false])
  // And neither does it stop a restore: it moves aside, and everybody begins anew.
  close()
  const done = await B.restoreCopy({ copy: c, now: T0 })
  expect(done.saves).toBe('none')
  expect(existsSync(path.join(done.aside!, 'saves.db'))).toBe(true)
  put(2)
  expect(level()).toBe(2)
})

test('a restore on the same machine keeps the newer state', async () => {
  put(3)
  const c = await B.makeCopy(PLACE, 'day', T0)
  put(9); close()
  const done = await B.restoreCopy({ copy: c, now: T0 })
  expect([done.saves, level(), existsSync(path.join(done.aside!, 'saves.db'))]).toEqual(['kept', 9, false])
})

test('on a new disk it comes out of the copy, and a player who had more goes on without a word', async () => {
  put(3)
  const c = await B.makeCopy(PLACE, 'day', T0)
  const later = put(9)
  close(); rmSync(DATA, { recursive: true })
  expect(await B.restoreCopy({ copy: c, now: T0 })).toMatchObject({ saves: 'back', aside: null })
  expect(level()).toBe(3)
  // His page is still open and knows a newer number than we do.
  V.freshLimits()
  expect(V.writeSave({ gameId: 'g', wallet: 'ada', address: 'x', text: T(10), rev: later, version: 1 })).toBeGreaterThan(later)
  expect(level()).toBe(10)
})

test('a copy without it, or with a damaged one, comes back all the same, with the newest one another copy has', async () => {
  put(3)
  const old = await B.makeCopy(PLACE, 'day', T0)
  put(4)
  const mid = await B.makeCopy(PLACE, 'hour', T0 + HOUR)
  const c = await B.makeCopy(PLACE, 'hour', T0 + 2 * HOUR)
  close(); rmSync(DATA, { recursive: true })
  writeFileSync(path.join(c.dir, 'saves.db'), 'broken')
  expect(await B.restoreCopy({ copy: c, now: T0 })).toMatchObject({ saves: 'back' })
  expect(level()).toBe(4)

  // One made before there were saves.
  close(); rmSync(DATA, { recursive: true })
  for (const x of [old, mid]) rmSync(path.join(x.dir, 'saves.db'))
  const lone = path.join(ROOT, 'usb stick')
  mkdirSync(lone); copyFileSync(path.join(old.dir, 'ploot.db'), path.join(lone, 'ploot.db'))
  expect(await B.restoreCopy({ copy: await B.openCopy(lone), now: T0 })).toMatchObject({ saves: 'none', games: 0 })
  expect(level()).toBeNull()
  put(1)
  expect(level()).toBe(1)
})
