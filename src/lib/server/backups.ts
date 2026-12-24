import { createHash, randomUUID } from 'node:crypto'
import { constants, createReadStream, existsSync } from 'node:fs'
import { copyFile, link, lstat, mkdir, open, readdir, readFile, rename, rm, rmdir, stat, statfs, utimes, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'
import { Worker } from 'node:worker_threads'
import { BACKUP_STATE, backupPlaces, backupState, GB, type BackupState, type Place } from './backup-state'
import { kvGet, kvSet, markCopy, tx, type CopyMark } from './db'
import { dataPath, env } from './env'
import { gatherSpent } from './spent-file'

// Copies of the data folder, made by the worker while the site keeps running, and the way back.
//
//   hour  the database, and the game versions and pictures that are newer than the last daily copy
//   day   everything. A file that the day before had already is a hard link, so it takes no second place on the disk
//   hand  everything, made with "npm run backup". Nothing here ever deletes one of those
//
// Published versions and pictures never change, so only finished ones are copied and a build cannot get in the way.
// The working folders of the builder are left out: every build starts from the source inside the last version.
// Keys and the seed are never in a copy.

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

export const KEEP = { hour: 48, day: 30 } as const
/** That many hourly ones stay, however full the disk is. */
const STAY = 6
/** A copy is not even started when it would leave less than this. A full disk stops the whole site. */
const LEAVE_FREE = GB
/** After a failure. */
const TRY_AGAIN = 10 * MINUTE

export type CopyKind = 'hour' | 'day' | 'hand'
/** Lies in every copy as copy.json and says what it is. */
export interface CopyPaper {
  by: 'ploot'
  /** Which site made it. Two sites can share a folder, and neither deletes the other one's copies. */
  site: string
  chain: string
  kind: CopyKind
  madeAt: number
  /** Missing while the copy is being made. */
  db?: { bytes: number; sha256: string; games: number }
  files?: { count: number; bytes: number }
  /** What games keep for their players. Missing when it was left out: it is large, and everything else comes first. */
  saves?: { bytes: number; sha256: string }
  /** hour: the daily copy that has all the older files. */
  base: string | null
}
export interface Copy { name: string; dir: string; paper: CopyPaper }

const NAME = /^\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d_(hour|day|hand)(\.partial)?$/
const PARTS = new Set(['copy.json', 'ploot.db', 'ploot.db-journal', 'saves.db', 'saves.db-journal', 'games', 'uploads'])
/** Beside a database that was still being written when the worker was killed. */
const HALF_PARTS = new Set([...PARTS, 'ploot.db-wal', 'ploot.db-shm', 'saves.db-wal', 'saves.db-shm'])
/** The saved progress may take this part of what is still free, or a copy goes on without it. One made by hand takes it whenever it fits. */
const SAVES_SHARE: Record<CopyKind, number> = { hour: 0.01, day: 0.05, hand: 1 }
const nameOf = (at: number, kind: CopyKind) => `${new Date(at).toISOString().slice(0, 19).replace('T', '_').replaceAll(':', '-')}_${kind}`

/** The same for good, also in a database that was put back. */
const siteId = () => tx(() => {
  const id = kvGet<string>('site.id') ?? randomUUID()
  if (!kvGet('site.id')) kvSet('site.id', id)
  return id
})

const code = (e: unknown) => (e as NodeJS.ErrnoException).code
const isDir = (p: string) => lstat(p).then((s) => s.isDirectory(), () => false)

/** Windows keeps a folder busy for a moment after a scan or a read. */
async function move(from: string, to: string) {
  for (let i = 0; ; i++) {
    try { return await rename(from, to) } catch (e) {
      if (i >= 8 || !['EPERM', 'EBUSY', 'EACCES'].includes(code(e) ?? '')) throw e
      await new Promise((r) => setTimeout(r, 50 * (i + 1)))
    }
  }
}

async function sha256(file: string): Promise<string> {
  const h = createHash('sha256')
  for await (const part of createReadStream(file)) h.update(part as Buffer)
  return h.digest('hex')
}

/** So that a power cut right after cannot leave a copy that only looks finished. */
async function flush(file: string) {
  const f = await open(file, 'r+')
  try { await f.sync() } finally { await f.close() }
}

// Reading a whole database takes seconds when it is large, and the worker has other things to do meanwhile.
const CHECK = `const { parentPort, workerData } = require('node:worker_threads'); const { DatabaseSync } = require('node:sqlite')
const d = new DatabaseSync(workerData, { readOnly: true })
const state = d.prepare('PRAGMA integrity_check(3)').all().map((r) => r.integrity_check).join(' ')
const has = (t) => state === 'ok' && d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t)
parentPort.postMessage({ state, games: has('games') ? d.prepare("SELECT COUNT(*) n FROM games WHERE status = 'live'").get().n : 0, saves: !!has('saves') }); d.close()`

/** Reads every page of a database that nobody writes to. Throws when it is damaged. */
export async function checkDatabase(file: string): Promise<{ games: number; /** It is the one with the saved progress. */ saves: boolean }> {
  const { state, games, saves } = await new Promise<{ state: string; games: number; saves: boolean }>((resolve, reject) => {
    const w = new Worker(CHECK, { eval: true, workerData: file, execArgv: [] })
    w.once('message', resolve)
    w.once('error', reject)
    w.once('exit', () => reject(new Error('The check of the database stopped early.')))
  }).catch((e: unknown) => ({ state: (e as Error).message, games: 0, saves: false }))
  if (state !== 'ok') throw new Error(`The database in this copy is damaged: ${state}`)
  return { games, saves }
}

// ---- Files --------------------------------------------------------------------

interface Tally { count: number; bytes: number; /** Bytes that may still be written. */ room: number }

/**
 * Whether two files are the same one. After a restore a game counts on from an older version, so v4 of an earlier copy
 * and v4 of today can be different games. Copies keep the time of their files. Some disks round it to two seconds.
 */
const alike = async (a: string, b: string) => {
  const [x, y] = await Promise.all([stat(a), stat(b)]).catch(() => [])
  return !!x && !!y && x.size === y.size && Math.abs(x.mtimeMs - y.mtimeMs) < 2500
}

/** One file, as a hard link to an earlier copy when that has the same one. */
async function put(from: string, to: string, earlier: string | null, t: Tally) {
  const { size, atime, mtime } = await stat(from)
  if (!earlier || !(await alike(from, earlier)) || !(await link(earlier, to).then(() => true, () => false))) {
    if ((t.room -= size) < 0) throw new Error('There is not enough room for all games. Nothing was copied.')
    await copyFile(from, to, constants.COPYFILE_FICLONE)
    if ((await stat(to)).size !== size) throw new Error(`${path.basename(from)} was not copied completely.`)
    // Without the time it is only copied again next time.
    await utimes(to, atime, mtime).catch(() => {})
  }
  t.count++
  t.bytes += size
}

/** A finished version folder, all of it. False when it is gone, because a publish that failed takes its folder away again. */
async function putVersion(from: string, to: string, earlier: string | null, t: Tally): Promise<boolean> {
  const mine: Tally = { count: 0, bytes: 0, room: t.room }
  try {
    await mkdir(to, { recursive: true })
    for (const e of await readdir(from, { recursive: true, withFileTypes: true })) {
      const inside = path.join(path.relative(from, e.parentPath), e.name)
      if (e.isDirectory()) await mkdir(path.join(to, inside), { recursive: true })
      else if (e.isFile()) { await mkdir(path.dirname(path.join(to, inside)), { recursive: true }); await put(path.join(from, inside), path.join(to, inside), earlier && path.join(earlier, inside), mine) }
    }
  } catch (e) {
    if (code(e) !== 'ENOENT' || await isDir(from)) throw e
    await rm(to, { recursive: true, force: true })
    return false
  }
  t.count += mine.count
  t.bytes += mine.bytes
  t.room = mine.room
  return true
}

const names = async (dir: string) => readdir(dir).catch((e: unknown) => { if (code(e) === 'ENOENT') return [] as string[]; throw e })

/** Folders of a game that are finished: its versions, and those that wait for its creator or were sent back. See tryDir() in versions.ts. */
const FINISHED = /^(?:v\d+|try-[\w-]{21})$/

/** Everything that is finished in from. skip: leave out what the earlier copy has. */
async function putFiles(from: string, to: string, earlier: string | null, skip: boolean, room: number): Promise<Tally> {
  const t: Tally = { count: 0, bytes: 0, room }
  for (const game of await names(path.join(from, 'games'))) {
    for (const v of (await names(path.join(from, 'games', game)).catch(() => [] as string[])).filter((n) => FINISHED.test(n))) {
      const inside = path.join('games', game, v)
      const before = earlier && await isDir(path.join(earlier, inside)) ? path.join(earlier, inside) : null
      // Every build writes this file, so it tells one version from another with the same number.
      if (!(before && skip && await alike(path.join(from, inside, 'main.js'), path.join(before, 'main.js')))) await putVersion(path.join(from, inside), path.join(to, inside), before, t)
    }
  }
  await mkdir(path.join(to, 'uploads'), { recursive: true })
  for (const f of (await names(path.join(from, 'uploads'))).filter((n) => n.endsWith('.webp'))) {
    const before = earlier && existsSync(path.join(earlier, 'uploads', f)) ? path.join(earlier, 'uploads', f) : null
    if (!(before && skip)) await put(path.join(from, 'uploads', f), path.join(to, 'uploads', f), before, t)
  }
  return t
}

const measure = async (dir: string): Promise<Omit<Tally, 'room'>> => {
  const t = { count: 0, bytes: 0 }
  for (const part of ['games', 'uploads']) {
    for (const e of await readdir(path.join(dir, part), { recursive: true, withFileTypes: true }).catch(() => [])) {
      if (!e.isFile()) continue
      t.count++
      t.bytes += (await stat(path.join(e.parentPath, e.name))).size
    }
  }
  return t
}

// ---- Copies -------------------------------------------------------------------

/** Reads what a folder says about itself. Null when it is not a copy that this program made: a wrong name, a link, no paper, or something else in it. */
async function recognise(place: string, name: string): Promise<Copy | null> {
  const [, kind] = NAME.exec(name) ?? []
  const dir = path.join(place, name)
  if (!kind || !(await isDir(dir))) return null
  try {
    const allowed = name.endsWith('.partial') ? HALF_PARTS : PARTS
    if (!(await readdir(dir)).every((n) => allowed.has(n))) return null
    const paper = JSON.parse(await readFile(path.join(dir, 'copy.json'), 'utf8')) as CopyPaper
    return paper.by === 'ploot' && paper.kind === kind && typeof paper.site === 'string' && Number.isFinite(paper.madeAt) ? { name, dir, paper } : null
  } catch {
    return null
  }
}

/** Finished copies in a folder, newest first. */
export async function listCopies(place: string, site?: string): Promise<Copy[]> {
  const found = await Promise.all((await names(place)).filter((n) => NAME.test(n) && !n.endsWith('.partial')).map((n) => recognise(place, n)))
  return found.filter((c): c is Copy => !!c?.paper.db && (!site || c.paper.site === site)).sort((a, b) => b.paper.madeAt - a.paper.madeAt)
}

const writePaper = (dir: string, paper: CopyPaper) => writeFile(path.join(dir, 'copy.json'), JSON.stringify(paper, null, 2))

const leftAfter = async (place: string, bytes: number) => { const { bavail, bsize } = await statfs(place); return bavail * bsize - bytes - LEAVE_FREE }
/** Throws when bytes do not fit. Returns how much more may be written after them. */
async function roomFor(place: string, bytes: number): Promise<number> {
  const { bavail, bsize } = await statfs(place)
  const left = await leftAfter(place, bytes)
  if (left < 0) throw new Error(`There is not enough room in ${place}: ${(bavail * bsize / GB).toFixed(1)} GB are free. Nothing was copied.`)
  return left
}

/** Takes a half away that was made here just now, so that failed tries never fill the disk. The failure itself is what counts. */
const drop = (half: string) => rm(half, { recursive: true, force: true, maxRetries: 5 }).catch(() => {})

/**
 * What games keep for their players, beside a database that is copied already. Never a reason for a copy to fail: nobody loses
 * money with it, so when it is too large, busy or damaged the copy goes on without it, and says so.
 */
async function putSaves(partial: string, kind: CopyKind, room: number): Promise<CopyPaper['saves']> {
  const file = dataPath('saves.db'), to = path.join(partial, 'saves.db')
  try {
    if (!existsSync(file) || (await stat(file)).size > room * SAVES_SHARE[kind]) return undefined
    const live = new DatabaseSync(file, { readOnly: true })
    try { await backup(live, to, { rate: 2 ** 31 - 1 }) } finally { live.close() }
    const d = new DatabaseSync(to)
    try { d.exec('PRAGMA journal_mode = DELETE') } finally { d.close() }
    await flush(to)
    await checkDatabase(to)
    return { bytes: (await stat(to)).size, sha256: await sha256(to) }
  } catch (e) {
    console.error('[backups] this copy goes without the saved progress of players:', (e as Error).message)
    for (const end of ['', '-journal', '-wal', '-shm']) await rm(to + end, { force: true, maxRetries: 5 })
    return undefined
  }
}

/** Copies this site's data into place. The site and the worker can go on meanwhile. */
export async function makeCopy(place: string, kind: CopyKind, now = Date.now()): Promise<Copy> {
  const file = dataPath('ploot.db')
  if (!existsSync(file)) throw new Error(`There is no database at ${file} yet, so there is nothing to back up.`)
  await mkdir(place, { recursive: true })
  const room = await roomFor(place, (await stat(file)).size * 2)
  const site = siteId()
  const before = await listCopies(place, site)
  // An hourly copy without a daily one to stand on takes everything itself. It never stands on one made by hand, because somebody may take that away.
  const base = kind === 'hour' ? before.find((c) => c.paper.kind === 'day') ?? null : null
  const earlier = base ?? before.find((c) => c.paper.kind !== 'hour') ?? null
  const paper: CopyPaper = { by: 'ploot', site, chain: env().CHAIN_MODE, kind, madeAt: now, base: base?.name ?? null }

  const name = nameOf(now, kind)
  const target = path.join(place, name)
  // Only a finished copy gets its real name, so half of one is never mistaken for it.
  const partial = `${target}.partial`
  await mkdir(partial)
  try {
    await writePaper(partial, paper)
    const copied = path.join(partial, 'ploot.db')
    const live = new DatabaseSync(file, { readOnly: true })
    // All pages in one step: in smaller ones SQLite starts again whenever somebody writes, and on a busy site it never ends.
    // Writers do not wait for it.
    try { await backup(live, copied, { rate: 2 ** 31 - 1 }) } finally { live.close() }
    const d = new DatabaseSync(copied)
    try {
      // One plain file, without the two helper files a running site keeps beside it.
      d.exec('PRAGMA journal_mode = DELETE')
      markCopy(d, { why: 'restored', madeAt: now })
    } finally { d.close() }
    await flush(copied)
    const { games } = await checkDatabase(copied)
    paper.db = { bytes: (await stat(copied)).size, sha256: await sha256(copied), games }

    // After the database, so every version it knows has been published by now.
    const { count, bytes } = await putFiles(dataPath(), partial, earlier?.dir ?? null, base !== null, room)
    paper.files = { count, bytes }
    // Last, so it only takes what is left.
    const saves = await putSaves(partial, kind, await leftAfter(place, 0))
    if (saves) paper.saves = saves
    await writePaper(partial, paper)
    await flush(path.join(partial, 'copy.json'))
    await move(partial, target)
  } catch (e) {
    await drop(partial)
    throw e
  }
  return { name, dir: target, paper }
}

/** The same copy in the second place, read back from there. An hourly one brings along the daily one it stands on. */
export async function mirrorCopy(c: Copy, place: string): Promise<void> {
  // The folder is made, but nothing above it: an external disk that is not plugged in must not become a folder on this one.
  if (!(await isDir(path.dirname(place)))) throw new Error(`${path.dirname(place)} is not there. Is the disk connected?`)
  await mkdir(place, { recursive: true })
  const ours = async (name: string) => (await recognise(place, name))?.paper.site === c.paper.site
  const inTheWay = (name: string) => new Error(`${path.join(place, name)} is not a copy of this site, so it stays as it is. Move it away.`)
  if (existsSync(path.join(place, c.name))) {
    if (await ours(c.name)) return
    throw inTheWay(c.name)
  }
  if (c.paper.base && !(await ours(c.paper.base))) {
    const base = await recognise(path.dirname(c.dir), c.paper.base)
    if (base) await mirrorCopy(base, place)
  }
  const room = await roomFor(place, c.paper.db!.bytes)
  const half = `${c.name}.partial`
  const partial = path.join(place, half)
  // One from a try that was cut off. rmdir only takes an empty folder.
  if (existsSync(partial) && !(await rmdir(partial).then(() => true, () => false))) {
    if (!(await ours(half))) throw inTheWay(half)
    await rm(partial, { recursive: true, force: true, maxRetries: 5 })
  }
  await mkdir(partial)
  try {
    await writePaper(partial, c.paper)
    const earlier = c.paper.kind === 'hour' ? null : (await listCopies(place, c.paper.site)).find((x) => x.paper.kind !== 'hour')?.dir ?? null
    await copyFile(path.join(c.dir, 'ploot.db'), path.join(partial, 'ploot.db'))
    await flush(path.join(partial, 'ploot.db'))
    if ((await sha256(path.join(partial, 'ploot.db'))) !== c.paper.db!.sha256) throw new Error('The database arrived damaged.')
    const files = await putFiles(c.dir, partial, earlier, false, room)
    if (files.count !== c.paper.files!.count || files.bytes !== c.paper.files!.bytes) throw new Error('Some files did not arrive.')
    if (c.paper.saves) {
      const [from, to] = [c.dir, partial].map((d) => path.join(d, 'saves.db')) as [string, string]
      const whole = await leftAfter(place, c.paper.saves.bytes) >= 0 && await copyFile(from, to).then(() => flush(to)).then(() => sha256(to)).then((sum) => sum === c.paper.saves!.sha256, () => false)
      // The money is here, and that is what a second place is for.
      if (!whole) { await rm(to, { force: true }); await writePaper(partial, { ...c.paper, saves: undefined }) }
    }
    await move(partial, path.join(place, c.name))
  } catch (e) {
    await drop(partial)
    throw e
  }
}

/**
 * Deletes hourly and daily copies beyond what is kept, and halves that were left over. Only what this very site made.
 * Copies from the future neither count nor go: a clock was or is wrong, and nobody can tell which copies are the new ones.
 */
export async function pruneCopies(place: string, site: string, now = Date.now()): Promise<string[]> {
  const all = await listCopies(place, site)
  const copies = all.filter((c) => c.paper.madeAt <= now + HOUR)
  const hours = copies.filter((c) => c.paper.kind === 'hour')
  const kept = hours.slice(0, KEEP.hour)
  const stoodOn = new Set([...kept, ...all.filter((c) => !copies.includes(c))].map((c) => c.paper.base))
  const days = copies.filter((c) => c.paper.kind === 'day').slice(KEEP.day).filter((c) => !stoodOn.has(c.name))
  const halves = (await Promise.all((await names(place)).filter((n) => NAME.test(n) && n.endsWith('.partial')).map((n) => recognise(place, n))))
    .filter((c): c is Copy => c?.paper.site === site && c.paper.kind !== 'hand' && c.paper.madeAt < now - DAY)
  const gone: string[] = []
  for (const c of [...hours.slice(KEEP.hour), ...days, ...halves]) { await remove(c); gone.push(c.name) }
  return gone
}

async function remove(c: Copy) {
  // Its name goes first, so one that is half deleted is never mistaken for a copy.
  const dying = c.dir.endsWith('.partial') ? c.dir : `${c.dir}.partial`
  if (dying !== c.dir) await move(c.dir, dying)
  await rm(dying, { recursive: true, force: true, maxRetries: 5 })
}

/** On a full disk a new copy is worth more than one from two days ago. The oldest hourly ones go first, one at a time, and the newest always stay. */
async function makeRoom(place: string, bytes: number, now: number): Promise<void> {
  if (!existsSync(place)) return
  const hours = (await listCopies(place, siteId())).filter((c) => c.paper.kind === 'hour' && c.paper.madeAt <= now + HOUR)
  for (const c of hours.slice(STAY).reverse()) {
    if (await leftAfter(place, bytes) >= 0) return
    await remove(c)
  }
}

// ---- The worker's part ----------------------------------------------------------

async function look(is: Place['is'], where: string): Promise<Place> {
  try {
    // The folder may not be there yet. Then its parent says which disk it will be on.
    const at = existsSync(where) ? where : path.dirname(where)
    const [{ bavail, bsize }, { dev }] = await Promise.all([statfs(at), stat(at, { bigint: true })])
    return { is, path: where, free: bavail * bsize, disk: String(dev) }
  } catch {
    return { is, path: where, free: null, disk: null }
  }
}

/** Makes the copy that is due, if one is, and tidies up. The worker calls it every minute. Returns a line for its log. */
export async function backupRound(now = Date.now()): Promise<string | null> {
  const to = backupPlaces()
  if (!to) return null
  let s = backupState()
  const save = (more: Partial<BackupState>) => { s = { ...s, ...more }; kvSet(BACKUP_STATE, s) }
  const failed: unknown[] = []
  const attempt = async (key: 'trouble' | 'mirrorTrouble', fn: () => Promise<void>) => {
    if (s[key] && Math.abs(now - s[key].at) < TRY_AGAIN) return
    try {
      await fn()
      save({ [key]: null })
    } catch (e) {
      save({ [key]: { at: now, message: (e instanceof Error ? e.message : String(e)).split('\n')[0]!.slice(0, 300) } })
      failed.push(e)
    }
  }

  let made: CopyKind | null = null
  // One that somebody has deleted does not count, and neither does one from the future: the clock was wrong then.
  const last = (c: BackupState['money']) => (c && c.at <= now + HOUR && existsSync(path.join(to.dir, c.name)) ? c.at : 0)
  const moneyIsDue = now - last(s.money) >= HOUR
  const kind: CopyKind | null = now - last(s.files) >= DAY ? 'day' : moneyIsDue ? 'hour' : null
  const copy = async (k: CopyKind) => {
    const at = { name: (await makeCopy(to.dir, k, now)).name, at: now }
    save({ money: at, ...(k === 'day' ? { files: at } : {}) })
    made = k
  }
  if (kind) await attempt('trouble', async () => {
    // Before as well, because what a killed worker left behind may be what fills the disk.
    await pruneCopies(to.dir, siteId(), now)
    await makeRoom(to.dir, (await stat(dataPath('ploot.db'))).size * 2, now)
    try { await copy(kind) } catch (e) {
      // All files do not fit any more, or one cannot be read. The money is small and comes first.
      if (kind === 'day' && last(s.files) && moneyIsDue) await copy('hour')
      throw e
    }
    await pruneCopies(to.dir, siteId(), now)
  })
  if (to.mirror && s.money && s.mirrored?.name !== s.money.name) await attempt('mirrorTrouble', async () => {
    const c = await recognise(to.dir, s.money!.name)
    if (!c) return
    await makeRoom(to.mirror!, c.paper.db!.bytes, now)
    await mirrorCopy(c, to.mirror!)
    save({ mirrored: s.money })
    await pruneCopies(to.mirror!, siteId(), now)
  })
  if (made || failed.length || Math.abs(now - s.lookedAt) >= TRY_AGAIN) {
    save({ places: await Promise.all([look('data', dataPath()), look('copies', to.dir), ...(to.mirror ? [look('mirror', to.mirror)] : [])]), lookedAt: now, ...(to.mirror ? {} : { mirrored: null, mirrorTrouble: null }) })
  }
  if (failed.length) throw failed[0]
  return made && `made the ${made === 'day' ? 'daily' : 'hourly'} copy ${s.money!.name}${s.mirrored?.name === s.money!.name ? ' in both places' : ''}`
}

// ---- The way back -----------------------------------------------------------------

/** Whether a site or a worker has this database open right now. unreadable: it is damaged, so nobody can tell. */
export function databaseInUse(file: string): 'no' | 'yes' | 'unreadable' {
  if (!existsSync(file)) return 'no'
  let d: DatabaseSync | undefined
  try {
    // Every process that has it open holds a shared lock, also while it does nothing.
    d = new DatabaseSync(file, { timeout: 1500 })
    d.exec('PRAGMA locking_mode = EXCLUSIVE; BEGIN IMMEDIATE; ROLLBACK')
    return 'no'
  } catch (e) {
    const { errcode } = e as { errcode?: number }
    return errcode !== undefined && (errcode & 0xff) === 5 ? 'yes' : 'unreadable'
  } finally {
    try { d?.close() } catch { /* it never opened */ }
  }
}

/** A copy by its folder. One from before copies had papers, or files somebody put together by hand, are fine if the database is. */
export async function openCopy(dir: string): Promise<Copy> {
  const at = path.resolve(dir)
  if (path.basename(at).endsWith('.partial')) throw new Error('This copy was never finished. Take another one.')
  const known = await recognise(path.dirname(at), path.basename(at))
  if (known) return known
  if (!existsSync(path.join(at, 'ploot.db'))) throw new Error(`There is no copy at ${at}. It should hold a file named ploot.db.`)
  const { mtimeMs } = await stat(path.join(at, 'ploot.db'))
  return { name: path.basename(at), dir: at, paper: { by: 'ploot', site: '', chain: '', kind: 'hand', madeAt: Math.round(mtimeMs), base: null } }
}

export interface Restored {
  games: number
  madeAt: number
  /** Where the data is that was there before. Null when there was none. */
  aside: string | null
  /** Games that went back to an older version, because the newer one was in no copy. Name and page, for the owner to read. */
  older: string[]
  /** Games of which no version was found. The worker publishes their first version again. */
  bare: string[]
  /** What games keep for their players. kept: what was there is newer and stays. back: out of a copy. none: there is none anywhere, and everybody begins anew. */
  saves: 'kept' | 'back' | 'none'
}

/** What is replaced. Everything else in the data folder stays, above all the stop switches and spent.log. */
const REPLACED = ['ploot.db', 'ploot.db-wal', 'ploot.db-shm', 'games', 'uploads', 'cache']
const SAVES = ['saves.db', 'saves.db-wal', 'saves.db-shm']

/**
 * The saved progress of players has nothing to do with money, so the newest one that can be read is the right one, and that is
 * the one that is there. Only a new or broken disk takes it out of a copy: this one, or the newest other one that has it.
 */
async function fetchSaves(c: Copy, others: string[], data: string, to: string, room: number): Promise<Restored['saves']> {
  const whole = (file: string) => checkDatabase(file).then((d) => d.saves, () => false)
  const present = path.join(data, 'saves.db')
  if (existsSync(present) && databaseInUse(present) === 'no' && await whole(present)) return 'kept'
  const places = [...new Set([path.dirname(c.dir), ...others.map((p) => path.resolve(p))])]
  const more = (await Promise.all(places.map((p) => listCopies(p)))).flat().filter((x) => x.dir !== c.dir && (!c.paper.site || x.paper.site === c.paper.site))
  const file = path.join(to, 'saves.db')
  for (const { dir, paper } of [c, ...more]) {
    const from = path.join(dir, 'saves.db')
    if (!existsSync(from) || (await stat(from)).size > room) continue
    try {
      await copyFile(from, file)
      if (existsSync(`${from}-wal`)) await copyFile(`${from}-wal`, `${file}-wal`)
      const d = new DatabaseSync(file)
      try { d.exec('PRAGMA journal_mode = DELETE') } finally { d.close() }
      if ((!paper.saves || await sha256(from) === paper.saves.sha256) && await whole(file)) { await flush(file); return 'back' }
    } catch { /* the next one */ }
    for (const end of ['', '-journal', '-wal', '-shm']) await rm(file + end, { force: true, maxRetries: 5 })
  }
  return 'none'
}

/**
 * Puts a copy back. The data that is there now is moved into a folder beside it and never deleted. The database carries
 * the mark of a copy, so no treasury pays before its books have been compared with the chain.
 * others: more folders with copies, to look for files that this one does not have.
 */
export async function restoreCopy(o: { copy: Copy; others?: string[]; /** Somebody said that the site is off, although nobody can tell. */ surelyOff?: boolean; now?: number }): Promise<Restored> {
  const { copy: c, now = Date.now() } = o
  const data = dataPath()
  const present = path.join(data, 'ploot.db')
  const usedBy = databaseInUse(present)
  if (usedBy === 'yes') throw new Error('The site or the worker is still running. Stop both first, then try again. Nothing was changed.')
  if (usedBy === 'unreadable' && !o.surelyOff) throw new Error('The present database cannot be read, so nobody can tell whether the site is still running. Stop the site and the worker first.')
  if (c.paper.chain && c.paper.chain !== env().CHAIN_MODE) throw new Error(`This copy is from a site on ${c.paper.chain}, and this one is set to ${env().CHAIN_MODE}. Nothing was changed.`)

  const source = path.join(c.dir, 'ploot.db')
  await mkdir(data, { recursive: true })
  const room = await roomFor(data, (await stat(source)).size)
  if (c.paper.db && (await sha256(source)) !== c.paper.db.sha256) throw new Error('The database in this copy is not the one that was saved. The copy is damaged. Take another one. Nothing was changed.')
  if (c.paper.files) {
    const has = await measure(c.dir)
    if (has.count !== c.paper.files.count || has.bytes !== c.paper.files.bytes) throw new Error('Files are missing in this copy. Take another one. Nothing was changed.')
  }

  const stamp = nameOf(now, 'hand').slice(0, 19)
  const fresh = path.join(data, `.restoring-${stamp}`)
  await rm(fresh, { recursive: true, force: true })
  await mkdir(fresh)
  try {
    const file = path.join(fresh, 'ploot.db')
    await copyFile(source, file)
    // Somebody copied a running site by hand: the newest changes are in the file beside it.
    if (existsSync(`${source}-wal`)) await copyFile(`${source}-wal`, `${file}-wal`)
    const d = new DatabaseSync(file)
    const result: Restored = { games: 0, madeAt: c.paper.madeAt, aside: null, older: [], bare: [], saves: 'none' }
    try {
      d.exec('PRAGMA journal_mode = DELETE')
      const marked = d.prepare(`SELECT value FROM kv WHERE key = 'db.copy'`).get() as { value: string } | undefined
      if (marked) result.madeAt = (JSON.parse(marked.value) as CopyMark).madeAt ?? result.madeAt
      else markCopy(d, { why: 'restored', madeAt: result.madeAt })
      await fetchFiles(d, c, o.others ?? [], data, fresh, result, room)
    } finally { d.close() }
    result.games = (await checkDatabase(file)).games
    await flush(file)
    result.saves = await fetchSaves(c, o.others ?? [], data, fresh, await leftAfter(data, 0))

    // From here on only names change, and a failure puts them back.
    let aside = path.join(data, `before-restore-${stamp}`)
    // Never on top of what an earlier restore has saved.
    for (let i = 2; existsSync(aside); i++) aside = path.join(data, `before-restore-${stamp}-${i}`)
    const moved: [from: string, to: string][] = []
    try {
      // Broken saves move aside too, so the next start makes a new file.
      for (const n of result.saves === 'kept' ? REPLACED : [...REPLACED, ...SAVES]) if (existsSync(path.join(data, n))) {
        await mkdir(aside, { recursive: true })
        await move(path.join(data, n), path.join(aside, n))
        moved.push([path.join(data, n), path.join(aside, n)])
        result.aside = aside
      }
      for (const n of await readdir(fresh)) {
        await move(path.join(fresh, n), path.join(data, n))
        moved.push([path.join(fresh, n), path.join(data, n)])
      }
    } catch (e) {
      for (const [was, is] of moved.reverse()) await move(is, was)
      throw new Error(`Something still uses the data folder (${code(e) ?? 'unknown'}). Close the site, the worker and any window that shows ${data}. Everything is as it was before.`, { cause: e })
    }
    // What the AI has cost since then. On a new computer it lies only beside the copies.
    gatherSpent([path.dirname(c.dir), ...(o.others ?? [])])
    return result
  } finally {
    await rm(fresh, { recursive: true, force: true, maxRetries: 5 })
  }
}

/**
 * Versions that wait for their creator, and work that was sent back. Nothing else is built while one waits, so one whose files are
 * lost is given up and its card is built again, like everything that was in a lost version.
 */
async function fetchTryouts(d: DatabaseSync, from: string[], to: string, t: Tally) {
  if (!d.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'tryouts'`).get()) return
  for (const x of d.prepare(`SELECT id, game_id, job_id, status FROM tryouts WHERE status = 'open' OR (status = 'back' AND version_n IS NULL)`).all() as { id: string; game_id: string; job_id: string; status: string }[]) {
    const name = `try-${x.id}`, inside = path.join('games', x.game_id, name)
    const at = /^[\w-]{1,64}$/.test(x.game_id) && FINISHED.test(name) ? from.find((f) => existsSync(path.join(f, inside, 'manifest.json'))) : undefined
    if ((at && await putVersion(path.join(at, inside), path.join(to, inside), null, t)) || x.status !== 'open') continue
    const now = Date.now()
    d.prepare(`UPDATE tryouts SET status = 'gone', closed_at = ? WHERE id = ?`).run(now, x.id)
    // The diary would say that the creator threw it away.
    d.prepare(`UPDATE jobs SET status = 'cancelled', error = 'Lost with the old server' WHERE id = ?`).run(x.job_id)
    d.prepare(`INSERT INTO events(game_id, level, type, message, ts) VALUES(?,'warn','restored',?,?)`).run(x.game_id, 'A version that waited for its creator was lost with the old server. It is built again.', now)
  }
}

/** Gathers the files that this database knows: from the copy, the daily one it stands on, what is there now, and then any other copy. */
async function fetchFiles(d: DatabaseSync, c: Copy, others: string[], data: string, to: string, result: Restored, room: number) {
  const places = [...new Set([path.dirname(c.dir), ...others.map((p) => path.resolve(p))])]
  const more = (await Promise.all(places.map((p) => listCopies(p)))).flat().filter((x) => x.dir !== c.dir).sort((a, b) => Number(b.name === c.paper.base) - Number(a.name === c.paper.base) || b.paper.madeAt - a.paper.madeAt)
  const from = [c.dir, ...more.filter((x) => x.name === c.paper.base).map((x) => x.dir), data, ...more.filter((x) => x.name !== c.paper.base).map((x) => x.dir)]
  const t: Tally = { count: 0, bytes: 0, room }
  const have = new Set<string>()
  for (const { game_id: game, n } of d.prepare('SELECT game_id, n FROM versions ORDER BY game_id, n').all() as { game_id: string; n: number }[]) {
    if (!/^[\w-]{1,64}$/.test(game)) continue
    const inside = path.join('games', game, `v${n}`)
    const at = from.find((f) => existsSync(path.join(f, inside, 'manifest.json')))
    if (at && await putVersion(path.join(at, inside), path.join(to, inside), null, t)) have.add(`${game}/${n}`)
  }
  await fetchTryouts(d, from, to, t)
  // Games that launched after this copy was made. npm run recover finds their coins on the chain, and takes the files from here.
  const known = new Set((d.prepare('SELECT id FROM games').all() as { id: string }[]).map((g) => g.id))
  for (const f of from) for (const game of (await names(path.join(f, 'games'))).filter((n) => /^[\w-]{1,64}$/.test(n) && !known.has(n))) {
    for (const v of (await names(path.join(f, 'games', game)).catch(() => [] as string[])).filter((n) => /^v\d+$/.test(n))) {
      const inside = path.join('games', game, v)
      if (!existsSync(path.join(to, inside))) await putVersion(path.join(f, inside), path.join(to, inside), null, t)
    }
  }
  await mkdir(path.join(to, 'uploads'), { recursive: true })
  for (const f of from) for (const n of (await names(path.join(f, 'uploads'))).filter((x) => x.endsWith('.webp'))) {
    if (!existsSync(path.join(to, 'uploads', n))) await put(path.join(f, 'uploads', n), path.join(to, 'uploads', n), null, t)
  }

  const now = Date.now()
  for (const g of d.prepare(`SELECT id, slug, name, mint, version_n FROM games WHERE status = 'live' AND version_n IS NOT NULL`).all() as { id: string; slug: string; name: string; mint: string | null; version_n: number }[]) {
    if (have.has(`${g.id}/${g.version_n}`)) continue
    // Taken down, so that what the lost version had can be built again.
    const rows = (d.prepare('SELECT n FROM versions WHERE game_id = ? ORDER BY n DESC').all(g.id) as { n: number }[]).map((v) => v.n)
    const next = rows.find((n) => have.has(`${g.id}/${n}`)) ?? null
    for (const n of rows) if (!have.has(`${g.id}/${n}`) && (next === null || n > next)) d.prepare(`UPDATE versions SET status = 'rolled_back' WHERE game_id = ? AND n = ?`).run(g.id, n)
    if (next !== null) d.prepare(`UPDATE versions SET status = 'live' WHERE game_id = ? AND n = ?`).run(g.id, next)
    d.prepare('UPDATE games SET version_n = ? WHERE id = ?').run(next, g.id)
    d.prepare(`INSERT INTO events(game_id, level, type, message, ts) VALUES(?,'warn','restored',?,?)`)
      .run(g.id, next === null ? 'The files of this game were lost with the old server. It starts again from its first version.' : `Version ${g.version_n} was lost with the old server. Version ${next} is live again.`, now)
    ;(next === null ? result.bare : result.older).push(g.mint ? `${g.name} at /g/${g.mint}` : g.slug)
  }
}
