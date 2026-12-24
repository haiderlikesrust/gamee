import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, statfs, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { LARGEST_TAPE, type TapeAsk, type TapeSent, type TAPE_CODES } from '../../fair-wire'
import { all, get, run, tx, type GameRow } from '../db'
import { dataPath, env } from '../env'
import { fail, readBody } from '../http'
import { oneAtATime, DAY, HOUR, MINUTE } from '../rate'
import { forgetPlaces } from './places'
import { proved, tidyProofs } from './proofs'
import { askAgain, askFor, isKnown, LATER, MOST_RUNS, visitById, wantedFor, type FairRun } from './runs'
import { engineDir } from './seeds'

// Tapes as files. The page only sends what we asked for, so this is a few of all runs. A tape says what somebody did in
// a game and never who it was. It is deleted 7 days after its prize was paid or decided.

const MB = 1024 * 1024
/** Room that has to stay on the disk, because the database and the backups are on it too. */
const LEAVE = 1024 * MB
/** What one wallet can bring in a day. A visit of an hour with a mouse that never rests is 3 MB. */
const PER_WALLET = 64 * MB
/** And one game takes at most this part of all the room, or somebody could fill it with a game of their own and every winner of the site would wait. */
const PER_GAME = 1 / 4
/** What a tape can have, by how long somebody played. A mouse that never rests makes less than 1 KB a second. */
const FREE = 64 * 1024, PER_SECOND = 4 * 1024

/** The page makes up the name of a visit, and on Windows "a" and "A" are the same file. So the file has a name of our own. */
const fileOf = (visit: string, nth: number) => dataPath('tapes', `${createHash('sha256').update(visit).digest('hex').slice(0, 40)}-${nth}`)

const refuse = (status: number, code: (typeof TAPE_CODES)[number], text: string): never => fail(status, code, text)

export const tapesOnDisk = () => get<{ count: number; bytes: number }>('SELECT COUNT(*) count, COALESCE(SUM(bytes), 0) bytes FROM fair_tapes')!
export const mostBytes = () => env().FAIR_TAPES_MB * MB

/** Whether a tape of this size may stay. Looked at before a byte of it is read, and once more when it is written down. */
const room = (gameId: string, wallet: string, bytes: number) => ofWallet(wallet) + bytes <= PER_WALLET && over(gameId, bytes) <= 0
const ofWallet = (wallet: string) => get<{ n: number }>('SELECT COALESCE(SUM(t.bytes), 0) n FROM fair_visits v JOIN fair_tapes t ON t.visit = v.id WHERE v.wallet = ? AND v.last_at > ? AND t.created_at > ?', wallet, Date.now() - 2 * DAY, Date.now() - DAY)!.n
/** How many bytes there are too many once this tape is here. */
function over(gameId: string, bytes: number): number {
  const mine = get<{ n: number }>('SELECT COALESCE(SUM(bytes), 0) n FROM fair_tapes WHERE game_id = ?', gameId)!.n
  return Math.max(mine + bytes - mostBytes() * PER_GAME, tapesOnDisk().bytes + bytes - mostBytes())
}

/** The most bytes a tape can have. It goes from the end of the run before it to the end of its own. */
function longest(v: { id: string; started_at: number }, nth: number): number {
  const at = (where: string) => get<{ at: number | null }>(`SELECT MAX(r.ended_at) at FROM fair_runs f JOIN runs r ON r.id = f.run_id WHERE f.visit = ? AND f.nth ${where} ?`, v.id, nth)?.at
  const seconds = Math.max(0, (at('=') ?? Date.now()) - (at('<') ?? v.started_at)) / 1000
  return Math.min(LARGEST_TAPE, FREE + PER_SECOND * seconds)
}

/**
 * Somebody waits for the money, and tapes that were played again are only kept to look at. So those make room when there
 * is none: of the game that has most of them, those that were paid or decided first, and then the oldest. known: it is for a
 * player we know. Then tapes of new wallets make room too, or somebody could fill it with those and no winner could send one.
 */
async function makeRoom(gameId: string, bytes: number, known: boolean): Promise<void> {
  await oneAtATime('tapes:room', async () => {
    for (let need = over(gameId, bytes); need > 0; need = over(gameId, bytes)) {
      // A little more, so that not every tape has to do this.
      need += mostBytes() / 50
      const own = get<{ n: number }>('SELECT COALESCE(SUM(bytes), 0) n FROM fair_tapes WHERE game_id = ?', gameId)!.n + bytes > mostBytes() * PER_GAME
      const old = all<{ visit: string; bytes: number }>(`SELECT t.visit, SUM(t.bytes) bytes FROM fair_tapes t JOIN fair_visits v ON v.id = t.visit
        WHERE t.game_id = COALESCE(?1, t.game_id) AND NOT EXISTS (SELECT 1 FROM fair_runs f WHERE f.visit = t.visit AND f.asked = 1 AND f.again IS NULL)
        GROUP BY t.visit ORDER BY (SELECT SUM(x.bytes) FROM fair_tapes x WHERE x.game_id = t.game_id) DESC,
          EXISTS (SELECT 1 FROM fair_doubts d WHERE d.game_id = v.game_id AND d.wallet = v.wallet AND d.state = 'open')
            OR EXISTS (SELECT 1 FROM rewards w WHERE w.game_id = v.game_id AND w.wallet = v.wallet AND w.status = 'pending'), v.last_at LIMIT 200`, own ? gameId : null)
      if (!old.length && known) old.push(...all<{ visit: string; bytes: number; wallet: string; game_id: string }>(`SELECT t.visit, SUM(t.bytes) bytes, v.wallet, t.game_id FROM fair_tapes t JOIN fair_visits v ON v.id = t.visit WHERE t.game_id = COALESCE(?1, t.game_id)
        GROUP BY t.visit ORDER BY v.last_at DESC LIMIT 1000`, own ? gameId : null).filter((t) => !isKnown(t.game_id, t.wallet, { id: '' })).slice(0, 200))
      if (!old.length) return
      for (const t of old) { await remove(t.visit); if ((need -= t.bytes) <= 0) break }
    }
  })
}
async function remove(visit: string): Promise<number> {
  const tapes = all<{ nth: number }>('DELETE FROM fair_tapes WHERE visit = ? RETURNING nth', visit)
  for (const { nth } of tapes) await rm(fileOf(visit, nth), { force: true }).catch(() => {})
  return tapes.length
}

/** The visit of this player and session, or a refusal. */
function visitOf(row: GameRow, wallet: string | null, session: string, visit: string) {
  const v = visitById(visit), s = get<{ wallet: string | null }>('SELECT wallet FROM sessions WHERE id = ? AND game_id = ?', session, row.id)
  return v && s && wallet && s.wallet === wallet && v.wallet === wallet && v.game_id === row.id ? v : refuse(404, 'no_run', 'We do not know this visit.')
}

export const askTape = (row: GameRow, wallet: string | null, session: string, visit: string): TapeSent => ({ tape: askAgain(row, visitOf(row, wallet, session, visit).id) })

/** Takes one tape. Only the first one of a run counts, so nobody sends another when they have thought of a better one. */
export async function takeTape(row: GameRow, wallet: string | null, q: { session: string; visit: string; nth: number }, req: Request): Promise<TapeSent> {
  const v = visitOf(row, wallet, q.session, q.visit)
  const size = Number(req.headers.get('content-length') ?? 0)
  const check = (ask: TapeAsk | null, bytes: number) => {
    if (get('SELECT 1 FROM fair_tapes WHERE visit = ? AND nth = ?', v.id, q.nth)) refuse(409, 'have_it', 'This tape is here already.')
    if (!ask || q.nth > ask.upTo || q.nth > MOST_RUNS) refuse(409, 'not_asked', 'Nobody needs this tape.')
    if (bytes > longest(v, q.nth)) refuse(413, 'too_large', 'This tape is too large for its run.')
  }
  const fits = (bytes: number) => { if (!room(row.id, v.wallet, bytes)) refuse(409, 'full', 'There is no room for more tapes right now.') }
  if (size > LARGEST_TAPE) refuse(413, 'too_large', 'This tape is too large.')
  check(askAgain(row, v.id), size)
  if (!room(row.id, v.wallet, size) && ofWallet(v.wallet) + size <= PER_WALLET) await makeRoom(row.id, size, isKnown(row.id, v.wallet, { id: '' }))
  fits(size)
  const disk = await statfs(/* turbopackIgnore: true */ dataPath()).catch(() => null)
  if (disk && disk.bavail * disk.bsize < LEAVE) refuse(409, 'full', 'There is no room for more tapes right now.')
  const bytes = await readBody(req, LARGEST_TAPE)
  if (!bytes.length) fail(400, 'invalid', 'This tape is empty.')
  return oneAtATime(`tape:${v.id}`, async () => {
    check(askFor(v.id), bytes.length)
    const file = fileOf(v.id, q.nth), half = `${file}.${process.pid}.part`
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(/* turbopackIgnore: true */ half, bytes)
    await rename(half, file)
    return tx(() => {
      check(askFor(v.id), bytes.length)
      fits(bytes.length)
      run('INSERT INTO fair_tapes(visit, nth, game_id, bytes, created_at) VALUES(?,?,?,?,?)', v.id, q.nth, row.id, bytes.length, Date.now())
      run('UPDATE fair_visits SET last_at = ? WHERE id = ?', Date.now(), v.id)
      run('UPDATE fair_runs SET had = 1 WHERE visit = ? AND nth = ?', v.id, q.nth)
      cameAfterAll(row, v.id)
      return { tape: askFor(v.id) }
    })
  })
}

/** The tapes of a run had not come in time, so it stood on no board. Now they are here, and it is back on every board of a round that was not settled yet. */
function cameAfterAll(row: GameRow, visit: string) {
  for (const f of all<FairRun>(`SELECT * FROM fair_runs f WHERE visit = ? AND again IS NULL AND out IN ('none','lost') AND (SELECT COUNT(*) FROM fair_tapes t WHERE t.visit = f.visit AND t.nth <= f.nth) = f.nth`, visit)) {
    if (proved(f.run_id)?.kind === 'none') continue
    run('UPDATE fair_runs SET out = NULL, why = NULL, due_at = ? WHERE run_id = ?', wantedFor(row, f)?.due ?? LATER, f.run_id)
  }
}

/** All tapes of a visit up to a run, as they were sent. Null when one of them is not there. */
export async function tapesOf(visit: string, upTo: number): Promise<Buffer[] | null> {
  const out: Buffer[] = []
  for (let n = 1; n <= upTo; n++) {
    const b = await readFile(/* turbopackIgnore: true */ fileOf(visit, n)).catch(() => null)
    if (b) { out.push(b); continue }
    // For example in a copy of the site, because tapes are in no backup.
    run('DELETE FROM fair_tapes WHERE visit = ? AND nth = ?', visit, n)
    return null
  }
  return out
}

// ---- Deleting ---------------------------------------------------------------------------

/** How long a tape stays after its prize was paid, or after somebody decided about it. */
export const TAPES_STAY = 7 * DAY
/** And how long the rest does: what was asked for, and then nothing came of it. */
const NOTHING_CAME = 2 * HOUR

/** Whether anything still needs the tapes of this visit. */
function needed(visit: string, now: number): boolean {
  const v = visitById(visit)
  if (!v) return false
  if (v.last_at > now - NOTHING_CAME) return true
  // A prize that waits, or one that was paid or decided a few days ago.
  if (get(`SELECT 1 FROM fair_runs f JOIN fair_prizes p ON p.game_id = f.game_id JOIN rewards w ON w.id = p.reward_id AND w.wallet = f.wallet, json_each(p.runs) j
    WHERE f.visit = ?1 AND j.value = f.run_id AND ((w.status = 'pending' AND p.state <> 'back') OR COALESCE(p.decided_at, 0) > ?2 OR COALESCE(w.paid_at, 0) > ?2) LIMIT 1`, visit, now - TAPES_STAY)) return true
  // Whoever would have won and waits for the owner, or got an answer a few days ago.
  if (get(`SELECT 1 FROM fair_doubts d JOIN fair_runs f ON f.game_id = d.game_id AND f.wallet = d.wallet, json_each(d.runs) j WHERE f.visit = ? AND j.value = f.run_id AND (d.state = 'open' OR d.decided_at > ?) LIMIT 1`, visit, now - TAPES_STAY)) return true
  const row = get<GameRow>('SELECT * FROM games WHERE id = ?', v.game_id)
  // A contest of four weeks can still be won with a run of its first day.
  return !!row && all<FairRun>('SELECT * FROM fair_runs WHERE visit = ? AND asked = 1', visit).some((f) => wantedFor(row, f, now) !== null)
}

/** Deletes tapes nobody needs, engines without tapes, and what was remembered for them. The worker calls it every few minutes. */
export async function tidyTapes(now = Date.now()): Promise<number> {
  let gone = 0
  for (const { visit } of all<{ visit: string }>('SELECT DISTINCT visit FROM fair_tapes')) {
    if (needed(visit, now)) continue
    gone += await remove(visit)
  }
  await strays(now)
  await oldEngines()
  tidyProofs(now)
  forget(now)
  return gone
}

/** Files without a line, from a request that was cut off or a game that is gone. And lines without a file: a copy of the site brings no tapes back. */
async function strays(now: number) {
  const lines = all<{ visit: string; nth: number }>('SELECT visit, nth FROM fair_tapes'), names = await readdir(/* turbopackIgnore: true */ dataPath('tapes')).catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return [] as string[]; throw e }), there = new Set(names)
  const known = new Set(lines.map((t) => path.basename(fileOf(t.visit, t.nth))))
  // The file is written before its line, so one that is missing now is gone.
  for (const t of lines) if (!there.has(path.basename(fileOf(t.visit, t.nth)))) run('DELETE FROM fair_tapes WHERE visit = ? AND nth = ?', t.visit, t.nth)
  for (const n of names) {
    if (known.has(n)) continue
    const file = dataPath('tapes', n), { mtimeMs } = await import('node:fs/promises').then((f) => f.stat(file)).catch(() => ({ mtimeMs: Infinity }))
    // One that is being written right now has no line yet.
    if (mtimeMs < Math.min(now, realNow()) - 10 * MINUTE) await rm(file, { force: true }).catch(() => {})
  }
}
/** The clock of the disk, which tests cannot turn. */
const realNow = () => performance.timeOrigin + performance.now()

/** An old engine stays as long as a tape needs it. The one of today is made again when it is missing. */
async function oldEngines() {
  const names = await readdir(/* turbopackIgnore: true */ dataPath('engines')).catch(() => [] as string[])
  for (const n of names) {
    if (!/^[a-f0-9]{32}$/.test(n) || get('SELECT 1 FROM fair_visits v JOIN fair_tapes t ON t.visit = v.id WHERE v.engine = ?', n)) continue
    // Whoever plays with it right now may still send a tape.
    if (get('SELECT 1 FROM fair_sessions WHERE engine = ? AND created_at > ? LIMIT 1', n, Date.now() - 2 * DAY)) continue
    await rm(engineDir(n), { recursive: true, force: true }).catch(() => {})
  }
}

/** Longest round, thirty days in which somebody can look at a run of it, and some room. */
const REMEMBER = 62 * DAY
/** Lines about players and sessions go when no tape can need them any more. What was checked and decided stays with its game. */
function forget(now: number) {
  run('DELETE FROM fair_sessions WHERE created_at < ?', now - 2 * DAY)
  // The last line of everybody stays: it is what they were told until something changes.
  run('DELETE FROM fair_told WHERE at < ?1 AND id < (SELECT MAX(x.id) FROM fair_told x WHERE x.game_id = fair_told.game_id AND x.wallet = fair_told.wallet)', now - REMEMBER)
  run('DELETE FROM fair_past WHERE until < ?', now - REMEMBER)
  run('DELETE FROM fair_held WHERE at < ?', now - REMEMBER)
  forgetPlaces(now)
  // Of runs whose tapes are gone the presses are of no use. Their result is what the admin page counts.
  // The times of presses show how somebody moves, like a tape. They only serve to find copies in a round that is not paid yet.
  run(`UPDATE fair_runs SET acts = NULL WHERE acts IS NOT NULL AND checked_at < ? AND NOT EXISTS (SELECT 1 FROM rounds r WHERE r.game_id = fair_runs.game_id AND r.starts_at <= fair_runs.checked_at AND r.status IN ('waiting','running','paying'))`, now - TAPES_STAY)
}
