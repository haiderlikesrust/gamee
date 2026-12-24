import { fork, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterAll, afterEach, beforeEach, expect, test } from 'vitest'

// Copies are made while the site runs, only ours are ever deleted, and a copy comes back without losing what is there now.

const ROOT = mkdtempSync(path.join(tmpdir(), 'ploot-backup-'))
const [DATA, PLACE, MIRROR] = [path.join(ROOT, 'data'), path.join(ROOT, 'copies'), path.join(ROOT, 'disk2', 'copies')]
Object.assign(process.env, { DATA_DIR: DATA, BACKUP_DIR: PLACE, BACKUP_MIRROR: MIRROR, CHAIN_MODE: 'demo', AI_MODE: 'demo', SITE_URL: 'http://localhost:3107' })
const D = await import('../src/lib/server/db')
const { backupState } = await import('../src/lib/server/backup-state')
const B = await import('../src/lib/server/backups')
const { payoutsHeld } = await import('../src/lib/server/stops')

const HOUR = 3_600_000
const T0 = Date.UTC(2027, 0, 13, 11, 30)
const holder = globalThis as unknown as { __plootDb?: DatabaseSync }
const close = () => { holder.__plootDb?.close(); delete holder.__plootDb }
const children: ChildProcess[] = []

function game(id: string, versions: number) {
  D.run(`INSERT OR IGNORE INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, economy, creator, treasury, target_usd, created_at) VALUES(?,?,'live','','racer','claude','G','G','','','{}','c','t',1,1)`, id, id)
  for (let n = 1; n <= versions; n++) version(id, n)
}
function version(id: string, n: number) {
  const dir = path.join(DATA, 'games', id, `v${n}`)
  mkdirSync(path.join(dir, 'src', 'deep'), { recursive: true })
  writeFileSync(path.join(dir, 'manifest.json'), `{"v":${n}}`)
  writeFileSync(path.join(dir, 'main.js'), `// ${id} ${n}`)
  writeFileSync(path.join(dir, 'src', 'deep', 'a.js'), `${n}`)
  D.run(`INSERT OR IGNORE INTO versions(game_id, n, status, notes, created_at) VALUES(?,?,'live','',1)`, id, n)
  D.run('UPDATE games SET version_n = ? WHERE id = ?', n, id)
}
const picture = (name: string) => { mkdirSync(path.join(DATA, 'uploads'), { recursive: true }); writeFileSync(path.join(DATA, 'uploads', name), name) }
const inode = (...p: string[]) => statSync(path.join(...p), { bigint: true }).ino
/** Another process with the database open, like the site. write: it also writes all the time. */
async function site(write: boolean): Promise<ChildProcess> {
  const file = path.join(ROOT, 'site.mjs')
  writeFileSync(file, `import { DatabaseSync } from 'node:sqlite'
    const d = new DatabaseSync(process.argv[2]); d.exec('PRAGMA busy_timeout = 8000; PRAGMA journal_mode = WAL')
    d.prepare('SELECT COUNT(*) FROM kv').get()
    let n = 0
    setInterval(() => { if (${write}) d.prepare('INSERT OR REPLACE INTO kv(key, value, updated_at) VALUES(?,?,0)').run('noise' + (n++ % 50), '"' + 'x'.repeat(3000) + '"') }, 2)
    process.send('open')`)
  const c = fork(file, [path.join(DATA, 'ploot.db')], { execArgv: [] })
  children.push(c)
  await new Promise((r) => c.once('message', r))
  return c
}
const gone = async (c: ChildProcess) => { const end = new Promise((r) => c.once('exit', r)); c.kill(); await end }

beforeEach(() => {
  mkdirSync(path.dirname(MIRROR), { recursive: true })
  D.db()
  game('one', 2)
  game('two', 1)
  picture('a.webp')
})
afterEach(async () => {
  for (const c of children.splice(0)) if (c.exitCode === null && c.signalCode === null) await gone(c)
  close()
  for (const n of readdirSync(ROOT)) rmSync(path.join(ROOT, n), { recursive: true, force: true, maxRetries: 5 })
})
afterAll(() => rmSync(ROOT, { recursive: true, force: true }))

test('a copy is whole, checked and marked, also while the site writes and a build is going on', { timeout: 60_000 }, async () => {
  // Large enough that a copy in small steps would never end while somebody writes.
  D.tx(() => { for (let i = 0; i < 4000; i++) D.kvSet(`big${i}`, 'y'.repeat(4000)) })
  await site(true)
  // What a build leaves lying about, and changes all the time.
  for (const junk of ['.tmp-x', 'job-1', 'src', '.old-2']) { mkdirSync(path.join(DATA, 'games', 'one', junk), { recursive: true }); writeFileSync(path.join(DATA, 'games', 'one', junk, 'x.js'), '') }
  writeFileSync(path.join(DATA, 'uploads', 'half.webp.12ab.part'), '')

  const c = await B.makeCopy(PLACE, 'day', T0)
  expect(c.name).toBe('2027-01-13_11-30-00_day')
  expect(readdirSync(c.dir).sort()).toEqual(['copy.json', 'games', 'ploot.db', 'uploads'])
  expect(readdirSync(path.join(c.dir, 'games', 'one')).sort()).toEqual(['v1', 'v2'])
  expect(readdirSync(path.join(c.dir, 'uploads'))).toEqual(['a.webp'])
  expect(readFileSync(path.join(c.dir, 'games', 'one', 'v2', 'src', 'deep', 'a.js'), 'utf8')).toBe('2')
  expect(c.paper).toMatchObject({ by: 'ploot', kind: 'day', madeAt: T0, base: null, db: { games: 2 }, files: { count: 10 } })
  // The mark is inside the database, so it is there however the file comes back.
  const d = new DatabaseSync(path.join(c.dir, 'ploot.db'), { readOnly: true })
  expect(d.prepare(`SELECT value FROM kv WHERE key = 'db.copy'`).get()).toEqual({ value: JSON.stringify({ why: 'restored', madeAt: T0 }) })
  d.close()
  // The site itself is no copy.
  expect(D.kvGet('db.copy')).toBeUndefined()
  expect(payoutsHeld()).toBeNull()
})

test('the worker makes a daily copy, hourly ones with only what is new, and both again in the second place', async () => {
  expect(await B.backupRound(T0)).toBe('made the daily copy 2027-01-13_11-30-00_day in both places')
  expect(await B.backupRound(T0 + HOUR - 1)).toBeNull()
  version('one', 3)
  picture('b.webp')
  expect(await B.backupRound(T0 + HOUR)).toBe('made the hourly copy 2027-01-13_12-30-00_hour in both places')
  for (const place of [PLACE, MIRROR]) {
    const [hour, day] = await B.listCopies(place)
    expect([hour!.paper.kind, hour!.paper.base, day!.paper.kind]).toEqual(['hour', day!.name, 'day'])
    expect(readdirSync(path.join(hour!.dir, 'games', 'one'))).toEqual(['v3'])
    expect(existsSync(path.join(hour!.dir, 'games', 'two'))).toBe(false)
    expect(readdirSync(path.join(hour!.dir, 'uploads'))).toEqual(['b.webp'])
  }
  // The next day has everything, and what the first one had already takes no second place.
  await B.backupRound(T0 + 24 * HOUR)
  const [next] = await B.listCopies(PLACE)
  expect(next!.paper).toMatchObject({ kind: 'day', files: { count: 14 } })
  const main = path.join('games', 'one', 'v2', 'main.js')
  expect(inode(next!.dir, main)).toBe(inode(PLACE, '2027-01-13_11-30-00_day', main))
  expect(inode(next!.dir, main)).not.toBe(inode(DATA, main))
  expect(backupState()).toMatchObject({ money: { at: T0 + 24 * HOUR }, files: { at: T0 + 24 * HOUR }, mirrored: { at: T0 + 24 * HOUR }, trouble: null, mirrorTrouble: null })
  const { places } = backupState()
  expect(places.map((p) => p.is)).toEqual(['data', 'copies', 'mirror'])
  expect(new Set(places.map((p) => p.disk)).size).toBe(1)
  expect(places.every((p) => p.free! > 0)).toBe(true)
})

test('a second place that is not connected is reported and does not stop the first', async () => {
  rmSync(path.dirname(MIRROR), { recursive: true })
  await expect(B.backupRound(T0)).rejects.toThrow('Is the disk connected?')
  expect(backupState()).toMatchObject({ money: { at: T0 }, trouble: null, mirrored: null, mirrorTrouble: { at: T0 } })
  // Not every minute.
  expect(await B.backupRound(T0 + 60_000)).toBeNull()
  // It is back an hour later. The hourly copy brings the daily one along.
  mkdirSync(path.dirname(MIRROR))
  await B.backupRound(T0 + HOUR)
  expect((await B.listCopies(MIRROR)).map((c) => c.paper.kind)).toEqual(['hour', 'day'])
  expect(backupState().mirrorTrouble).toBeNull()
})

test('only old copies that this site made itself are deleted', async () => {
  const day = await B.makeCopy(PLACE, 'day', T0 - 40 * 24 * HOUR)
  const site = day.paper.site
  /** A copy that has only its paper, which is all that counts here. */
  const fake = (name: string, more: object, files: string[] = []) => {
    mkdirSync(path.join(PLACE, name))
    writeFileSync(path.join(PLACE, name, 'copy.json'), JSON.stringify({ ...day.paper, ...more }))
    for (const f of files) writeFileSync(path.join(PLACE, name, f), '')
  }
  const stamp = (at: number, kind: string) => `${new Date(at).toISOString().slice(0, 19).replace('T', '_').replaceAll(':', '-')}_${kind}`
  for (let i = 0; i < 60; i++) fake(stamp(T0 - i * HOUR, 'hour'), { kind: 'hour', madeAt: T0 - i * HOUR, base: i === 47 ? day.name : null })
  for (let i = 0; i < 32; i++) fake(stamp(T0 - i * 24 * HOUR - 1000, 'day'), { madeAt: T0 - i * 24 * HOUR - 1000 })
  const old = T0 - 400 * 24 * HOUR
  const strangers = [stamp(old, 'hand'), stamp(old + 1000, 'day'), stamp(old + 2000, 'day'), stamp(old + 3000, 'day'), stamp(old + 4000, 'hour'), 'holiday pictures', '2025-01-01_00-00-00_day.zip']
  fake(strangers[0]!, { kind: 'hand', madeAt: old })
  fake(strangers[1]!, { site: 'another site', madeAt: old })
  fake(strangers[2]!, { madeAt: old }, ['something of mine.txt'])
  mkdirSync(path.join(PLACE, strangers[3]!)); writeFileSync(path.join(PLACE, strangers[3]!, 'copy.json'), 'not json')
  fake(strangers[4]!, { kind: 'day', madeAt: old })
  fake(strangers[5]!, { madeAt: old })
  writeFileSync(path.join(PLACE, strangers[6]!), '')
  // Halves: an old one of ours goes, a fresh one may still be in the making.
  fake(`${stamp(T0 - 48 * HOUR + 5000, 'hour')}.partial`, { kind: 'hour', madeAt: T0 - 48 * HOUR + 5000 })
  fake(`${stamp(T0 - HOUR + 5000, 'hour')}.partial`, { kind: 'hour', madeAt: T0 - HOUR + 5000 })

  const deleted = await B.pruneCopies(PLACE, site, T0)
  const left = readdirSync(PLACE)
  for (const s of strangers) expect(left).toContain(s)
  // The oldest hourly copy that is kept stands on the very first daily one, so that one stays as well.
  expect(left).toContain(day.name)
  expect(left.filter((n) => n.endsWith('_hour') && !strangers.includes(n))).toHaveLength(48)
  expect(left.filter((n) => n.endsWith('_day') && !strangers.includes(n))).toHaveLength(31)
  expect(left.filter((n) => n.endsWith('.partial'))).toEqual([`${stamp(T0 - HOUR + 5000, 'hour')}.partial`])
  expect(deleted).toHaveLength(12 + 2 + 1)
  expect(await B.pruneCopies(PLACE, site, T0)).toEqual([])
})

test('a copy comes back, the present data moves aside, and payouts wait', async () => {
  await B.makeCopy(PLACE, 'day', T0)
  version('one', 3)
  D.kvSet('note', 'before the crash')
  const hour = await B.makeCopy(PLACE, 'hour', T0 + HOUR)
  version('one', 4)
  D.kvSet('note', 'after the copy')
  D.kvSet('worker.lease', { id: 'x', until: Date.now() + 1e9 })
  mkdirSync(path.join(DATA, 'stop')); writeFileSync(path.join(DATA, 'stop', 'launches'), '')

  // Not while somebody has the database open.
  await expect(B.restoreCopy({ copy: hour, now: T0 })).rejects.toThrow('still running')
  close()
  const running = await site(false)
  await expect(B.restoreCopy({ copy: hour, now: T0 })).rejects.toThrow('still running')
  await gone(running)

  const done = await B.restoreCopy({ copy: hour, now: T0 })
  expect(done).toEqual({ games: 2, madeAt: T0 + HOUR, aside: path.join(DATA, 'before-restore-2027-01-13_11-30-00'), older: [], bare: [], saves: 'none' })
  expect(readdirSync(path.join(DATA, 'games', 'one')).sort()).toEqual(['v1', 'v2', 'v3'])
  expect(readdirSync(done.aside!).filter((n) => n !== 'ploot.db-shm').sort()).toEqual(['games', 'ploot.db', 'uploads'])
  expect(existsSync(path.join(done.aside!, 'games', 'one', 'v4', 'main.js'))).toBe(true)
  // The stop switches are not part of a copy and stay as they are.
  expect(readdirSync(DATA).sort()).toEqual(['before-restore-2027-01-13_11-30-00', 'games', 'ploot.db', 'stop', 'uploads'])

  expect(D.kvGet('note')).toBe('before the crash')
  expect(D.booksHeld()).toMatchObject({ why: 'restored', madeAt: T0 + HOUR })
  expect(payoutsHeld()).toMatch('put back from a copy')
  // The same when the files are only copied back by hand, and it holds after a restart too.
  close()
  rmSync(path.join(DATA, 'ploot.db'))
  writeFileSync(path.join(DATA, 'ploot.db'), readFileSync(path.join(hour.dir, 'ploot.db')))
  expect(payoutsHeld()).toMatch('put back from a copy')
  close()
  expect(payoutsHeld()).toMatch('put back from a copy')
  D.releaseBooks()
  close()
  expect(payoutsHeld()).toBeNull()
})

test('a new machine with one copy: what no copy has goes back to the last version there is', async () => {
  await B.makeCopy(PLACE, 'day', T0)
  version('one', 3)
  game('three', 1)
  // The owner is told where a game is: a page has the address of its coin.
  D.run(`UPDATE games SET mint = 'MintOfThree' WHERE id = 'three'`)
  const hour = await B.makeCopy(PLACE, 'hour', T0 + HOUR)
  close()
  // The disk is gone, and of the hourly copy only the database is left.
  rmSync(DATA, { recursive: true })
  const lone = path.join(ROOT, 'usb stick')
  mkdirSync(lone)
  writeFileSync(path.join(lone, 'ploot.db'), readFileSync(path.join(hour.dir, 'ploot.db')))
  rmSync(hour.dir, { recursive: true })

  const done = await B.restoreCopy({ copy: await B.openCopy(lone), others: [PLACE], now: T0 })
  expect(done).toMatchObject({ games: 3, madeAt: T0 + HOUR, aside: null, older: ['one'], bare: ['G at /g/MintOfThree'] })
  expect(D.all('SELECT id, version_n FROM games ORDER BY id')).toEqual([{ id: 'one', version_n: 2 }, { id: 'three', version_n: null }, { id: 'two', version_n: 1 }])
  expect(D.all(`SELECT n, status FROM versions WHERE game_id = 'one' ORDER BY n`)).toEqual([{ n: 1, status: 'live' }, { n: 2, status: 'live' }, { n: 3, status: 'rolled_back' }])
  expect(D.booksHeld()?.why).toBe('restored')
})

test('a damaged copy is refused and changes nothing', async () => {
  const c = await B.makeCopy(PLACE, 'day', T0)
  close()
  const before = readdirSync(DATA).sort()
  const file = path.join(c.dir, 'ploot.db')
  const good = readFileSync(file)
  const bad = Buffer.from(good)
  bad.fill(7, 5000, 9000)
  writeFileSync(file, bad)
  await expect(B.restoreCopy({ copy: c, now: T0 })).rejects.toThrow('not the one that was saved')
  await expect(B.checkDatabase(file)).rejects.toThrow('damaged')
  writeFileSync(file, good)
  rmSync(path.join(c.dir, 'games', 'one', 'v1', 'main.js'))
  await expect(B.restoreCopy({ copy: c, now: T0 })).rejects.toThrow('Files are missing')
  renameSync(c.dir, `${c.dir}.partial`)
  await expect(B.openCopy(`${c.dir}.partial`)).rejects.toThrow('never finished')
  expect(readdirSync(DATA).sort()).toEqual(before)
  expect(D.booksHeld()).toBeUndefined()

  // Nobody can tell whether a site uses a database that cannot be read, so somebody has to say so.
  close()
  writeFileSync(path.join(DATA, 'ploot.db'), 'broken'.repeat(999))
  expect(B.databaseInUse(path.join(DATA, 'ploot.db'))).toBe('unreadable')
  rmSync(`${c.dir}.partial`, { recursive: true })
  const other = path.join(ROOT, 'other')
  mkdirSync(other)
  writeFileSync(path.join(other, 'ploot.db'), good)
  await expect(B.restoreCopy({ copy: await B.openCopy(other), now: T0 })).rejects.toThrow('cannot be read')
  const done = await B.restoreCopy({ copy: await B.openCopy(other), surelyOff: true, now: T0 })
  expect(done.madeAt).toBe(T0)
  expect(readFileSync(path.join(done.aside!, 'ploot.db'), 'utf8')).toMatch(/^broken/)
  expect(D.booksHeld()).toMatchObject({ madeAt: T0 })
})

// It is in the database, and the next card waits for it. Without its files it could never go live, and the AI never built anything on this game again.
test('a version that waits for its creator comes back with its files, and one whose files are lost holds nothing up', { timeout: 60_000 }, async () => {
  const [open, back, lost] = ['V1StGXR8_Z5jdHi6B-myT', 'V1StGXR8_Z5jdHi6B-my2', 'V1StGXR8_Z5jdHi6B-my3'], at = (n: string) => path.join(DATA, 'games', 'one', n)
  for (const n of [`try-${open}`, `try-${back}`, `try-${open}-next`, `try-${open}-join`]) { mkdirSync(path.join(at(n), 'src'), { recursive: true }); for (const f of ['src/main.js', 'main.js', 'manifest.json']) writeFileSync(path.join(at(n), f), n) }
  for (const [id, game, status] of [[open, 'one', 'open'], [back, 'one', 'back'], [lost, 'two', 'open']] as const) {
    D.run(`INSERT INTO jobs(id, game_id, kind, status, budget_usd, created_at) VALUES(?,?,'milestone','passed',1,1)`, `job ${id}`, game)
    D.run(`INSERT INTO tryouts(id, game_id, job_id, card, status, base_n, notes, made_at, ends_at) VALUES(?,?,?,'core',?,1,'',1,1)`, id, game, `job ${id}`, status)
  }
  await B.makeCopy(PLACE, 'hand')
  close(); rmSync(DATA, { recursive: true, force: true })
  await B.restoreCopy({ copy: (await B.listCopies(PLACE))[0]! })
  for (const id of [open, back]) expect(readFileSync(path.join(at(`try-${id}`), 'src/main.js'), 'utf8')).toBe(`try-${id}`)
  // What was only half done is not.
  expect(readdirSync(path.join(DATA, 'games', 'one')).toSorted()).toEqual([`try-${back}`, `try-${open}`, 'v1', 'v2'])
  expect(D.all('SELECT id, status FROM tryouts ORDER BY id')).toEqual([{ id: back, status: 'back' }, { id: lost, status: 'gone' }, { id: open, status: 'open' }])
  expect(D.get(`SELECT status, error FROM jobs WHERE id = ?`, `job ${lost}`)).toEqual({ status: 'cancelled', error: 'Lost with the old server' })
  const { diaryView } = await import('../src/lib/server/diary')
  expect(diaryView(D.get<import('../src/lib/server/db').GameRow>(`SELECT * FROM games WHERE id = 'two'`)!, undefined).lines.map((e) => e.what)).toEqual([expect.stringContaining('Built, and lost with the old server')])
})
