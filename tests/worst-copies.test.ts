import { fork } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest'

// Everything that can go wrong around the copies: a full disk, a killed worker, a wrong clock, other people's folders,
// files that somebody put back by hand, and a game that counts on from an older version.

/** The disk with the copies. */
const disk = vi.hoisted(() => ({ free: Infinity, broken: null as RegExp | null }))
vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof import('node:fs/promises')>()
  return {
    ...real,
    statfs: async (p: string) => (disk.free === Infinity ? real.statfs(p) : { bavail: disk.free, bsize: 1 }),
    copyFile: async (from: string, to: string, mode?: number) => {
      if (disk.broken?.test(to)) { await real.writeFile(to, 'half'); throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' }) }
      return real.copyFile(from, to, mode)
    },
  }
})

const ROOT = mkdtempSync(path.join(tmpdir(), 'coinop-worst-'))
const [DATA, PLACE, MIRROR] = [path.join(ROOT, 'data'), path.join(ROOT, 'copies'), path.join(ROOT, 'disk2', 'copies')]
const SECRETS = { TREASURY_SEED: 'the-seed-that-nobody-may-ever-see-0123456789', SESSION_SECRET: 'the-session-secret-that-stays-here-0123456789', OPENROUTER_API_KEY: 'sk-or-v1-not-a-real-key-0123456789' }
Object.assign(process.env, { DATA_DIR: DATA, BACKUP_DIR: PLACE, BACKUP_MIRROR: MIRROR, CHAIN_MODE: 'demo', AI_MODE: 'demo', SITE_URL: 'http://localhost:3108', ...SECRETS })
const D = await import('../src/lib/server/db')
const { backupState } = await import('../src/lib/server/backup-state')
const B = await import('../src/lib/server/backups')
const { payoutsHeld } = await import('../src/lib/server/stops')

const [MINUTE, HOUR] = [60_000, 3_600_000]
const DAY = 24 * HOUR
const T0 = Date.UTC(2027, 0, 13, 11, 30)
const close = () => { const h = globalThis as unknown as { __coinopDb?: DatabaseSync }; h.__coinopDb?.close(); delete h.__coinopDb }

/** Every version has as many bytes as the next one, as real builds sometimes do. at: when it was built. */
function version(id: string, n: number, what: string, at: number) {
  D.run(`INSERT OR IGNORE INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, economy, creator, treasury, target_usd, created_at) VALUES(?,?,'live','','racer','claude','G','G','','','{}','c','t',1,1)`, id, id)
  const dir = path.join(DATA, 'games', id, `v${n}`)
  mkdirSync(dir, { recursive: true })
  for (const [f, text] of [['main.js', `// ${what}`], ['manifest.json', '{}']] as const) { writeFileSync(path.join(dir, f), text); utimesSync(path.join(dir, f), new Date(at), new Date(at)) }
  D.run(`INSERT INTO versions(game_id, n, status, notes, created_at) VALUES(?,?,'live','',?)`, id, n, at)
  D.run('UPDATE games SET version_n = ? WHERE id = ?', n, id)
}
const code = (dir: string, id: string, n: number) => readFileSync(path.join(dir, 'games', id, `v${n}`, 'main.js'), 'utf8')
const restore = async (name: string, now = T0) => { close(); return B.restoreCopy({ copy: (await B.listCopies(PLACE)).find((c) => c.name === name)!, others: [PLACE], now }) }
const kinds = async (place = PLACE) => (await B.listCopies(place)).map((c) => c.paper.kind)

beforeEach(() => {
  mkdirSync(path.dirname(MIRROR), { recursive: true })
  D.db()
  version('one', 1, 'first', T0 - 9 * DAY)
})
afterEach(() => {
  Object.assign(disk, { free: Infinity, broken: null })
  close()
  for (const n of readdirSync(ROOT)) rmSync(path.join(ROOT, n), { recursive: true, force: true, maxRetries: 5 })
})
afterAll(() => rmSync(ROOT, { recursive: true, force: true }))

test('after a restore a number is used again, and every later copy has the new version, not the old one with that number', async () => {
  const early = await B.makeCopy(PLACE, 'day', T0)
  version('one', 2, 'lost', T0 + HOUR)
  // This daily copy has the version that is about to be lost.
  const late = await B.makeCopy(PLACE, 'day', T0 + 2 * HOUR)
  await restore(early.name, T0 + 3 * HOUR)
  expect(D.get('SELECT version_n FROM games')).toEqual({ version_n: 1 })
  version('one', 2, 'good', T0 + 4 * HOUR)

  const hour = await B.makeCopy(PLACE, 'hour', T0 + 5 * HOUR)
  expect(hour.paper.base).toBe(late.name)
  expect(code(hour.dir, 'one', 2)).toBe('// good')
  const day = await B.makeCopy(PLACE, 'day', T0 + 6 * HOUR)
  expect([code(day.dir, 'one', 1), code(day.dir, 'one', 2)]).toEqual(['// first', '// good'])
  // What did not change still takes no second place on the disk.
  const first = path.join('games', 'one', 'v1', 'main.js')
  expect(statSync(path.join(day.dir, first), { bigint: true }).ino).toBe(statSync(path.join(late.dir, first), { bigint: true }).ino)

  for (const name of [hour.name, day.name]) {
    close()
    rmSync(DATA, { recursive: true })
    await restore(name)
    expect([code(DATA, 'one', 1), code(DATA, 'one', 2)]).toEqual(['// first', '// good'])
  }
})

test('a copy that fails leaves nothing behind, however often it is tried', async () => {
  disk.broken = /main\.js$/
  for (let i = 0; i < 4; i++) await expect(B.backupRound(T0 + i * 11 * MINUTE)).rejects.toThrow('ENOSPC')
  expect(readdirSync(PLACE)).toEqual([])
  expect(backupState()).toMatchObject({ money: null, trouble: { message: expect.stringContaining('ENOSPC') } })
  disk.broken = null
  await B.backupRound(T0 + HOUR)
  expect(await kinds()).toEqual(['day'])
  // The same in the second place.
  disk.broken = /disk2.*coinop\.db$/
  await expect(B.backupRound(T0 + 2 * HOUR)).rejects.toThrow('ENOSPC')
  expect(readdirSync(MIRROR).filter((n) => n.endsWith('.partial'))).toEqual([])
  expect(await kinds()).toEqual(['hour', 'day'])
})

test('when all games no longer fit, the money is still copied, and the disk is never filled', async () => {
  await B.backupRound(T0)
  const big = path.join(DATA, 'games', 'one', 'v1', 'main.js')
  version('one', 2, 'x'.repeat(3_000_000), T0 + HOUR)
  await B.backupRound(T0 + HOUR)
  // A gigabyte has to stay free for the site. The new daily copy needs the large file again, because somebody has touched it.
  utimesSync(path.join(DATA, 'games', 'one', 'v2', 'main.js'), new Date(T0 + 2 * HOUR), new Date(T0 + 2 * HOUR))
  await B.backupRound(T0 + 2 * HOUR)
  disk.free = 1_000_000_000 + 2_500_000
  D.kvSet('note', 'money of today')
  await expect(B.backupRound(T0 + 25 * HOUR)).rejects.toThrow('not enough room')
  expect(existsSync(big)).toBe(true)
  // Neither the daily one nor the hourly one that would need the large file. With a little more room the hourly one fits.
  expect(readdirSync(PLACE).filter((n) => n.endsWith('.partial'))).toEqual([])
  disk.free = 500_000_000
  await expect(B.backupRound(T0 + 26 * HOUR)).rejects.toThrow('0.5 GB are free')
  expect(readdirSync(PLACE).filter((n) => n.endsWith('.partial'))).toEqual([])
})

test('one file that cannot be read stops the daily copy, not the hourly one', async () => {
  await B.backupRound(T0)
  disk.broken = /_day\.partial.*main\.js$/
  // Touched, so that it has to be copied and not linked.
  utimesSync(path.join(DATA, 'games', 'one', 'v1', 'main.js'), new Date(T0), new Date(T0))
  await expect(B.backupRound(T0 + 24 * HOUR)).rejects.toThrow('ENOSPC')
  expect(await kinds()).toEqual(['hour', 'day'])
  expect(backupState()).toMatchObject({ money: { at: T0 + 24 * HOUR }, files: { at: T0 }, trouble: { at: T0 + 24 * HOUR } })
})

test('a clock that was wrong for a while stops no copy and deletes none', async () => {
  await B.backupRound(T0)
  // Three years ahead for more than two days.
  const ahead = T0 + 1000 * DAY
  for (let i = 0; i < 52; i++) await B.backupRound(ahead + i * HOUR)
  const wrong = (await B.listCopies(PLACE)).filter((c) => c.paper.madeAt >= ahead).length
  expect(wrong).toBeGreaterThan(48)
  // Right again. The very next minute makes a copy, and it is still there an hour later.
  D.kvSet('note', 'the real present')
  expect(await B.backupRound(T0 + 2 * HOUR)).toMatch(/^made the daily copy 2027-01-13_13-30-00_day/)
  expect(await B.backupRound(T0 + 3 * HOUR)).toMatch(/^made the hourly copy 2027-01-13_14-30-00_hour/)
  const names = (await B.listCopies(PLACE)).map((c) => c.name)
  expect(names).toEqual(expect.arrayContaining(['2027-01-13_13-30-00_day', '2027-01-13_14-30-00_hour']))
  expect(names.filter((n) => n.startsWith('2029'))).toHaveLength(wrong)
  // Years behind: copies are made, and the ones of today are not taken for old ones.
  const behind = T0 - 2000 * DAY
  for (let i = 0; i < 52; i++) await B.backupRound(behind + i * HOUR)
  const after = (await B.listCopies(PLACE)).map((c) => c.name)
  for (const n of names) expect(after).toContain(n)
  // A failure from the future is no reason to wait for that day.
  D.kvSet('backups.state', { ...backupState(), trouble: { at: ahead, message: 'x' } })
  expect(await B.backupRound(T0 + 4 * HOUR)).toMatch(/^made the/)
  expect(backupState().trouble).toBeNull()
})

test('a folder of somebody else with the very name of our copy stays, and is not taken for ours', async () => {
  const name = '2027-01-13_11-30-00_day'
  for (const [n, file] of [[name, 'holiday.jpg'], [`${name}.partial`, 'thesis.docx']] as const) {
    const at = path.join(MIRROR, n)
    mkdirSync(at, { recursive: true })
    writeFileSync(path.join(at, file), 'mine')
    await expect(B.backupRound(T0)).rejects.toThrow('is not a copy of this site')
    expect(readFileSync(path.join(at, file), 'utf8')).toBe('mine')
    expect(backupState()).toMatchObject({ mirrored: null, mirrorTrouble: { message: expect.stringContaining('Move it away') } })
    rmSync(at, { recursive: true })
    D.kvSet('backups.state', { ...backupState(), mirrorTrouble: null })
  }
  // Another site of ours that shares the folder, copying in the same second.
  const [c] = await B.listCopies(PLACE)
  const other = path.join(MIRROR, `${name}.partial`)
  mkdirSync(other, { recursive: true })
  writeFileSync(path.join(other, 'copy.json'), JSON.stringify({ ...c!.paper, site: 'another site' }))
  await expect(B.mirrorCopy(c!, MIRROR)).rejects.toThrow('is not a copy of this site')
  // Our own half, and an empty one from a worker that was killed right away, are cleared.
  writeFileSync(path.join(other, 'copy.json'), JSON.stringify(c!.paper))
  await B.mirrorCopy(c!, MIRROR)
  expect(readdirSync(MIRROR)).toEqual([name])
})

test('a worker that is killed in the middle of a copy, again and again: no half counts, and the next one is whole', { timeout: 90_000 }, async () => {
  for (let i = 0; i < 300; i++) D.kvSet(`big${i}`, 'y'.repeat(20_000))
  for (let n = 2; n < 40; n++) version('one', n, `v${n}`, T0 - DAY)
  close()
  // The same code in a process of its own, as in the worker.
  const file = path.join(ROOT, 'copy.mts')
  writeFileSync(file, `import { makeCopy } from ${JSON.stringify(pathToFileURL(path.resolve('src/lib/server/backups.ts')).href)}
    process.send!('go'); await makeCopy(process.argv[2]!, 'day', Number(process.argv[3]))`)
  let halves = 0
  for (let i = 0; i < 8; i++) {
    const c = fork(file, [PLACE, String(T0 + i * MINUTE)], { execArgv: ['--import', import.meta.resolve('tsx')], stdio: 'ignore' })
    await new Promise((r, no) => { c.once('message', r); c.once('exit', () => no(new Error('It did not start.'))) })
    const end = new Promise((r) => c.once('exit', r))
    setTimeout(() => c.kill('SIGKILL'), 5 + i * 25)
    await end
    halves += readdirSync(PLACE).filter((n) => n.endsWith('.partial')).length > halves ? 1 : 0
  }
  expect(halves).toBeGreaterThan(0)
  for (const c of await B.listCopies(PLACE)) await B.checkDatabase(path.join(c.dir, 'coinop.db'))
  await B.backupRound(T0 + 2 * HOUR)
  const [c] = await B.listCopies(PLACE)
  expect(c!.paper).toMatchObject({ kind: 'day', madeAt: T0 + 2 * HOUR, files: { count: 78 } })
  // A day later the halves are gone too, also those that were killed while the database was written.
  await B.backupRound(T0 + 27 * HOUR)
  expect(readdirSync(PLACE).filter((n) => n.endsWith('.partial') && existsSync(path.join(PLACE, n, 'copy.json')))).toEqual([])
})

test('only coinop.db is copied back by hand, and beside it lies what the dead site wrote last', async () => {
  D.kvSet('note', 'before the copy')
  const c = await B.makeCopy(PLACE, 'day', T0)
  close()
  // A site that goes on and then dies without closing its database.
  const file = path.join(ROOT, 'site.mjs')
  writeFileSync(file, `import { DatabaseSync } from 'node:sqlite'
    const d = new DatabaseSync(process.argv[2]); d.exec('PRAGMA journal_mode = WAL')
    for (let i = 0; i < 200; i++) d.prepare('INSERT OR REPLACE INTO kv(key, value, updated_at) VALUES(?,?,0)').run(i ? 'k' + i : 'note', JSON.stringify('after the copy ' + 'x'.repeat(500)))
    process.send('done'); setInterval(() => {}, 1000)`)
  const site = fork(file, [path.join(DATA, 'coinop.db')], { execArgv: [] })
  await new Promise((r) => site.once('message', r))
  const end = new Promise((r) => site.once('exit', r))
  site.kill('SIGKILL')
  await end
  const wal = path.join(DATA, 'coinop.db-wal')
  expect(statSync(wal).size).toBeGreaterThan(100_000)
  copyFileSync(path.join(c.dir, 'coinop.db'), path.join(DATA, 'coinop.db'))
  utimesSync(wal, new Date(Date.now() - HOUR), new Date(Date.now() - HOUR))

  expect(D.kvGet('note')).toBe('before the copy')
  expect(D.kvGet('k5')).toBeUndefined()
  expect(payoutsHeld()).toMatch('put back from a copy')
  expect(D.get('PRAGMA integrity_check')).toEqual({ integrity_check: 'ok' })
  // It is kept, and the next start finds nothing to do.
  expect(readdirSync(DATA).filter((n) => n.includes('-wal.other-'))).toHaveLength(1)
  D.kvSet('note', 'the site goes on')
  close()
  expect(D.kvGet('note')).toBe('the site goes on')
  expect(readdirSync(DATA).filter((n) => n.includes('-wal.other-'))).toHaveLength(1)
})

test('restored twice, also in the same second: what was there before is kept both times', async () => {
  D.kvSet('note', 'one')
  const a = await B.makeCopy(PLACE, 'day', T0)
  D.kvSet('note', 'two')
  const b = await B.makeCopy(PLACE, 'day', T0 + HOUR)
  D.kvSet('note', 'three')
  const first = await restore(a.name)
  expect(D.kvGet('note')).toBe('one')
  const second = await restore(b.name)
  expect(D.kvGet('note')).toBe('two')
  expect(first.aside).not.toBe(second.aside)
  const aside = first.aside!
  // The first one can even be put back, straight from where it was moved to.
  close()
  await B.restoreCopy({ copy: await B.openCopy(aside), now: T0 })
  expect(D.kvGet('note')).toBe('three')
  expect(payoutsHeld()).toMatch('put back from a copy')
})

test('a game that launched after the copy keeps its files, so that recover finds more than its coin', async () => {
  const c = await B.makeCopy(PLACE, 'day', T0)
  version('newer', 1, 'template', T0 + MINUTE)
  version('newer', 2, 'built', T0 + 2 * MINUTE)
  await restore(c.name)
  expect(D.get(`SELECT 1 FROM games WHERE id = 'newer'`)).toBeUndefined()
  expect([code(DATA, 'newer', 1), code(DATA, 'newer', 2)]).toEqual(['// template', '// built'])
})

test('no secret is in a copy, and nothing in it names one', async () => {
  mkdirSync(path.join(ROOT, 'keys'), { recursive: true })
  await B.backupRound(T0)
  const { treasuryPair, treasurySecretKey, newCoin, treasuryAddress } = await import('../src/lib/server/chain/keys')
  const bs58 = (await import('bs58')).default
  const mint = newCoin().mint
  D.run(`UPDATE games SET mint = ?, treasury = ? WHERE id = 'one'`, mint, treasuryAddress(mint))
  await B.backupRound(T0 + HOUR)
  const key = treasurySecretKey(mint, treasuryAddress(mint))
  expect(key).toEqual(treasuryPair(SECRETS.TREASURY_SEED, mint).secretKey)
  const forbidden = [...Object.values(SECRETS), bs58.encode(key), Buffer.from(key).toString('hex'), JSON.stringify([...key])]
  let files = 0
  for (const place of [PLACE, MIRROR, DATA]) for (const e of readdirSync(place, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue
    files++
    const bytes = readFileSync(path.join(e.parentPath, e.name))
    for (const [i, f] of forbidden.entries()) expect(bytes.includes(f), `secret ${i} in ${e.name}`).toBe(false)
    expect(bytes.includes(Buffer.from(key)), `a key in ${e.name}`).toBe(false)
  }
  expect(files).toBeGreaterThan(10)
})
