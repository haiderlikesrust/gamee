import { createHmac, timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { nanoid } from 'nanoid'
import { DIRECT, liveAt, mostOf, type Action } from '../../director'
import { USD, type Builder, type JobKind } from '../../types'
import { sessionSecret } from '../secret'
import { moveBuilt, noteBuilt } from '../brief'
import { addEvent, all, booksHeld, get, run, tx, type GameRow, type JobRow, type TryoutRow } from '../db'
import { note } from '../diary'
import { cardOf, dropCard, nameOfJob, withPlan } from '../direct'
import { fail, logError } from '../http'
import { gameById, mustOwn } from '../lookup'
import { openPrizes } from '../prizes-open'
import { DAY, HOUR, MINUTE } from '../rate'
import type { Checked } from './brief-part'
import { carryOver } from './carry'
import { buildOf, JOIN, jobById, planOf, spentSentBack, stepsOf } from './jobs'
import { isFull, playtest, type PlaytestReport } from './playtest'
import { readManifest } from './policy'
import { roomsTested, testTogether } from './roomtest'
import { NOT_SAME, notSameDetail } from './same'
import { fileBug } from './scheduler'
import { secondNews } from './second'
import { PlaytestUnavailable } from './stage'
import { build, copySource, hashSource, moveDir, publish, removeDir, tryDir, versionDir, type Tested } from './versions'
import { droppedBy } from './wiring'

// A version that is finished and that players do not have yet. It is no row in versions and has no number, so no visit, no
// score, no contest, no rule and no coin can ever hang on it. It waits for its creator, or for the end of a contest. When
// it is taken it goes through the same publish() as every build, against the rules of that moment. Only the worker does
// that: the page writes down what was decided, and the worker acts on it a few seconds later.

/** What is needed again when it goes live. */
export interface Outcome { brief: Checked[]; /** The version that was taken down and is repaired by this. */ redo: number | null; /** What it was built on. */ from: number }
export interface Finished extends Outcome { src: string; notes: string; tested: Tested; maker: Builder }

export const openTryout = (gameId: string) => get<TryoutRow>(`SELECT * FROM tryouts WHERE game_id = ? AND status = 'open'`, gameId)
const reportOf = (t: TryoutRow) => JSON.parse(t.playtest!) as PlaytestReport
const srcOf = (t: TryoutRow) => path.join(tryDir(t.game_id, t.id), 'src')

// ---- A build is finished -----------------------------------------------------------------------

/** When rounds with places end that are running now. */
const roundEnds = (gameId: string) => all<{ e: number }>(`SELECT ends_at e FROM rounds WHERE game_id = ? AND kind IN ('contest','event') AND status = 'running'`, gameId).map((r) => r.e)
/** How long players wait for a version that is finished now. Null: not at all. asked: its creator can decide earlier. */
export function gateOf(g: GameRow, kind: JobKind, now = Date.now()): { ends: number; asked: boolean } | null {
  const plan = buildOf(g)
  if (kind === 'autofix') return null
  if (plan?.first) return { ends: now + plan.first.hours * HOUR, asked: true }
  const at = liveAt(plan, kind, now, roundEnds(g.id))
  return at > now ? { ends: at, asked: false } : null
}

/** Puts a build that has passed its tests aside, in place of making it live. onKept runs in the same transaction. */
export async function keep(g: GameRow, job: JobRow, f: Finished, gate: { ends: number; asked: boolean }, onKept: () => void): Promise<void> {
  const id = nanoid(), dir = tryDir(g.id, id)
  try {
    const { tested } = await stage(g.id, dir, f.src, f.tested)
    tx(() => {
      onKept()
      run('INSERT INTO tryouts(id, game_id, job_id, card, status, base_n, notes, playtest, rooms, made_at, ends_at, closed_at, outcome) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
        id, g.id, job.id, cardOf(job), 'open', g.version_n, f.notes, JSON.stringify(tested.report), roomsTested(tested.report.rooms), Date.now(), gate.ends, gate.asked ? null : Date.now(), JSON.stringify({ brief: f.brief, redo: f.redo, from: f.from } satisfies Outcome))
      const left = gate.ends - Date.now(), hours = Math.max(1, Math.round(left / HOUR))
      const when = left < 1.5 * HOUR ? 'an hour' : hours < 48 ? `${hours} hours` : `${Math.round(left / DAY)} days`
      addEvent(g.id, 'good', 'look', gate.asked ? `A new version has passed its tests and is with the creator. Without an answer it goes live after ${when}.` : 'A new version has passed its tests. It goes live when the running contest is over.', job.id)
    })
  } catch (e) {
    removeDir(dir)
    throw e
  }
  dropFiles(g.id, cardOf(job), id)
}

/** The same folder a published version has, so that it can be played and published. */
async function stage(gameId: string, dir: string, src: string, tested: Tested | null): Promise<{ tested: Tested }> {
  const next = `${dir}-next`
  removeDir(next)
  try {
    const built = await build(src, next, gameId)
    if ('problems' in built) throw new NotAsItIs(built.problems)
    copySource(src, path.join(next, 'src'))
    const t = tested && isFull(tested.report) && tested.hash === hashSource(src) ? tested : { hash: hashSource(src), ...await playtest(gameId, next, { twice: true }) }
    if (!t.report.ok) throw new NotAsItIs(t.report.reasons.join(' '))
    if (t.report.rooms === undefined) t.report.rooms = await testTogether(gameId, next)
    if (t.screenshot) writeFileSync(path.join(next, 'screenshot.jpg'), t.screenshot)
    removeDir(dir)
    moveDir(next, dir)
    return { tested: t }
  } finally {
    removeDir(next)
  }
}
/** The files themselves are the problem and not this machine. */
class NotAsItIs extends Error {}

/** Files of versions of this card that were sent back before, once there is a newer one. */
function dropFiles(gameId: string, card: string | null, but = '') {
  for (const t of all<{ id: string }>(`SELECT id FROM tryouts WHERE game_id = ? AND card IS ? AND id <> ? AND status IN ('back','gone')`, gameId, card, but)) removeDir(tryDir(gameId, t.id))
}
/** Its work is done or over, so what was sent back before counts for nothing any more. */
function closeCard(gameId: string, card: string | null, became: number) {
  dropFiles(gameId, card)
  run(`UPDATE tryouts SET version_n = ? WHERE game_id = ? AND card IS ? AND status = 'back' AND version_n IS NULL`, became, gameId, card)
}

// ---- It is live ---------------------------------------------------------------------------------

/** What it cost, with everything that was sent back before it. */
export const costOf = (job: JobRow) => jobById(job.id)!.spent_usd + spentSentBack(job.game_id, cardOf(job), job.id)

/** What follows when a new version reaches players, at once or after its creator has looked at it. Inside the transaction of publish(). */
export function wentLive(job: JobRow, n: number, f: Pick<Finished, 'notes' | 'brief' | 'redo' | 'from' | 'src'>): void {
  const id = job.game_id, card = cardOf(job)
  if (f.redo !== null && f.from === f.redo) moveBuilt(id, f.redo, n)
  noteBuilt(id, n, f.brief)
  if (f.redo !== null) run(`UPDATE bugs SET status = 'fixed', fixed_in = ? WHERE game_id = ? AND version_n = ? AND source = 'auto' AND status = 'open'`, n, id, f.redo)
  addEvent(id, 'good', 'published', `Version ${n} is live. ${f.notes}`, job.id)
  secondNews(job, n)
  noteScoring(id, job.id, f.from, f.src)
  if (card) { closeCard(id, card, n); dropCard(id, card) }
  // From here on trading fees are divided and coins can be won. In the same transaction, so there is no version without it.
  if (card === 'playable') openPrizes(id, Date.now())
}
/** Higher score limits change who can win rewards, so say so in public. */
export function noteScoring(gameId: string, jobId: string | null, from: number, dir: string) {
  const was = readManifest(path.join(versionDir(gameId, from), 'src')), now = readManifest(dir)
  if (!('manifest' in was) || !('manifest' in now)) return
  const [old, is] = [was.manifest.scoring, now.manifest.scoring]
  if (is.maxPerSecond > old.maxPerSecond || is.maxPerRun > old.maxPerRun) addEvent(gameId, 'info', 'scoring', `The highest possible score per run is now ${is.maxPerRun.toLocaleString('en-US')}.`, jobId)
}

/** Whether the same run comes out the same twice was tested before players had it, and a fault has to be repaired after. */
export function noteSame(gameId: string, n: number, again: PlaytestReport['again']) {
  if (again?.same === false) fileBug(gameId, n, NOT_SAME, notSameDetail(again.why))
  else if (again?.same) run(`UPDATE bugs SET status = 'fixed', fixed_in = ? WHERE game_id = ? AND message = ? AND status = 'open'`, n, gameId, NOT_SAME)
}

// ---- What its creator decides ---------------------------------------------------------------------

function mine(row: GameRow, wallet: string, id: string): TryoutRow {
  mustOwn(row, wallet)
  const t = openTryout(row.id)
  return t?.id === id ? t : fail(409, 'gone', 'This version is not waiting any more. Load the page again.')
}
/** Why players cannot get it as it is, in a sentence for its creator. Rules can be younger than the build. */
export function heldBy(t: TryoutRow): string | null {
  const m = readManifest(srcOf(t)), dir = tryDir(t.game_id, t.id), file = ['test.js', 'main.js'].map((f) => path.join(dir, f)).find((f) => existsSync(f))
  if ('error' in m || !file) return 'Its files are gone. Send it back, and the AI builds it again.'
  return droppedBy(t.game_id, m.manifest, readFileSync(file, 'utf8')).length ? 'It lacks something that your rules or settings use since then. Send it back, and the AI adds it.' : null
}
/** Gives it to the players, now or when the running contest is over. Returns when. */
export function take(row: GameRow, wallet: string, id: string, now = Date.now()): number {
  const t = mine(row, wallet, id), held = heldBy(t)
  if (held) fail(409, 'held', held)
  return tx(() => {
    const at = liveAt(buildOf(gameById(row.id)!), 'request', now, roundEnds(row.id))
    run(`UPDATE tryouts SET ends_at = ?, closed_at = ? WHERE id = ? AND status = 'open'`, at, now, t.id)
    note(row.id, 'creator', `You gave it to the players: ${nameOfJob(jobById(t.job_id)!)}`)
    return at
  })
}
const end = (t: TryoutRow, status: 'back' | 'gone', remarks: string | null) => {
  if (run(`UPDATE tryouts SET status = ?, remarks = ?, closed_at = ? WHERE id = ? AND status = 'open'`, status, remarks, Date.now(), t.id).changes !== 1) fail(409, 'gone', 'This version is not waiting any more. Load the page again.')
  run(`UPDATE jobs SET status = 'cancelled' WHERE id = ?`, t.job_id)
}
/** To the front of the plan, where the first own version always is. */
const first = (job: JobRow): Action[] => (job.milestone === 'playable' ? [] : [{ do: 'next', id: cardOf(job)! }])
/** What is left of the money of its card. */
export function leftOf(g: GameRow, t: TryoutRow): number {
  const card = planOf(g).find((c) => c.id === t.card)
  return card ? Math.max(0, mostOf(card, stepsOf(g), buildOf(g)) - costOf(jobById(t.job_id)!)) : 0
}
/** The AI goes on with these files, these remarks and what is left of the money of the card. add: more money for it. */
export function sendBack(row: GameRow, wallet: string, id: string, remarks: string, add = 0): void {
  const t = mine(row, wallet, id), job = jobById(t.job_id)!
  tx(() => {
    const left = leftOf(gameById(row.id)!, t)
    if (left + add < DIRECT.least / 2) fail(409, 'nothing_left', `The money of this card is used up. Add at least $${(DIRECT.least / USD).toFixed(2)}, or take it as it is.`)
    end(t, 'back', remarks)
    withPlan(row.id, `You sent it back: ${nameOfJob(job)}. ${remarks}`, (g) => {
      const card = planOf(g).find((c) => c.id === t.card)!
      return [...(add ? [{ do: 'change' as const, id: card.id, most: mostOf(card, stepsOf(g), buildOf(g)) + add }] : []), ...first(job)]
    })
    addEvent(row.id, 'info', 'look', 'The creator has played the new version and wants something changed before players get it.', t.job_id)
  })
}
/** Nobody gets it. Its card stays on the plan, left out, so nothing is built again by itself. */
export function throwAway(row: GameRow, wallet: string, id: string): void {
  const t = mine(row, wallet, id), job = jobById(t.job_id)!
  if (job.milestone === 'playable') fail(409, 'first', 'The first own version is what everything else is built on. Take it, or send it back.')
  tx(() => {
    end(t, 'gone', null)
    withPlan(row.id, `You threw it away: ${nameOfJob(job)}`, () => [{ do: 'skip', id: t.card! }])
    closeCard(row.id, t.card, 0)
    addEvent(row.id, 'info', 'look', `The creator did not take the new version. Version ${row.version_n} stays live.`, t.job_id)
  })
  removeDir(tryDir(row.id, t.id))
}

// ---- What the worker does ---------------------------------------------------------------------------

/** Looks after everything that waits: carries repairs in, and makes live what is due. */
export async function tendTryouts(signal?: AbortSignal): Promise<string | void> {
  if (booksHeld()) return
  const said: string[] = []
  for (const t of all<TryoutRow>(`SELECT * FROM tryouts WHERE status = 'open' ORDER BY ends_at`)) {
    if (signal?.aborted) return
    try {
      const done = await tend(t)
      if (done) said.push(`${t.game_id}: ${done}`)
    } catch (e) {
      // This machine cannot test right now. It is tried again on the next round.
      if (!(e instanceof PlaytestUnavailable)) logError(`tryout ${t.id}`, e)
    }
  }
  if (said.length) return said.join(', ')
}

async function tend(t: TryoutRow, now = Date.now()): Promise<string | void> {
  const g = gameById(t.game_id)!
  if (g.version_n !== t.base_n) return join(t, g)
  // Who gave it to the players and then chooses not to wait for contests any more does not wait for this one either. It never gets longer.
  const due = t.closed_at === null ? t.ends_at : Math.min(t.ends_at, liveAt(buildOf(g), 'request', now, roundEnds(g.id)))
  if (due > now || heldBy(t)) return
  // Nobody answered. It still waits for the end of a contest, but only once, because the next one can begin right after it.
  if (t.closed_at === null) {
    const at = liveAt(buildOf(g), 'request', now, roundEnds(g.id))
    run(`UPDATE tryouts SET ends_at = ?, closed_at = ? WHERE id = ? AND status = 'open'`, at, now, t.id)
    if (at > now) return
  }
  const src = srcOf(t), job = jobById(t.job_id)!, o = JSON.parse(t.outcome) as Outcome, shot = path.join(tryDir(g.id, t.id), 'screenshot.jpg')
  const n = await publish({
    // One without the whole test is played again by publish().
    gameId: g.id, src, jobId: job.id, notes: t.notes, tested: isFull(reportOf(t)) ? { hash: hashSource(src), report: reportOf(t), screenshot: existsSync(shot) ? readFileSync(shot) : null } : undefined, maker: (job.maker ?? g.builder) as Builder, base: t.base_n, cost: () => costOf(job),
    onLive(n) {
      // Two workers can be here for a moment, or its creator has just sent it back. Then nothing goes live.
      if (run(`UPDATE tryouts SET status = 'live', version_n = ? WHERE id = ? AND status = 'open'`, n, t.id).changes !== 1) throw new Error('It is live already')
      wentLive(job, n, { ...o, notes: t.notes, src })
    },
  })
  // From the version, because publish() may have played it again.
  noteSame(g.id, n, (JSON.parse(get<{ p: string }>('SELECT playtest p FROM versions WHERE game_id = ? AND n = ?', g.id, n)!.p) as PlaytestReport).again)
  removeDir(tryDir(g.id, t.id))
  return `version ${n} is live`
}

/** Another version is live than the one it was built on: a repair, or an older one that came back. Its files go on top of that one. */
async function join(t: TryoutRow, g: GameRow): Promise<string> {
  const work = `${tryDir(g.id, t.id)}-join`
  try {
    copySource(path.join(versionDir(g.id, g.version_n!), 'src'), work)
    const both = carryOver(srcOf(t), path.join(versionDir(g.id, t.base_n), 'src'), work)
    if (both.length) return giveBack(t, g, `Both changed ${both.slice(0, 4).join(', ')}.`)
    const { tested } = await stage(g.id, tryDir(g.id, t.id), work, null)
    run(`UPDATE tryouts SET base_n = ?, playtest = ?, rooms = ? WHERE id = ? AND status = 'open'`, g.version_n, JSON.stringify(tested.report), roomsTested(tested.report.rooms), t.id)
    return `carried on to version ${g.version_n}`
  } catch (e) {
    if (!(e instanceof NotAsItIs)) throw e
    return giveBack(t, g, 'Together they do not pass the tests.')
  } finally {
    removeDir(work)
  }
}
/** The AI has to bring the two together. That is a small job, see paidBefore() in jobs.ts. */
function giveBack(t: TryoutRow, g: GameRow, why: string): string {
  const job = jobById(t.job_id)!
  tx(() => {
    end(t, 'back', `${JOIN}${why} Put your work back in on top of the version that is live now, and keep what that one repaired.`)
    withPlan(g.id, `Version ${g.version_n} went live while “${nameOfJob(job)}” waited for you, and the two do not fit together. The AI brings them together for at most $${(DIRECT.least / USD).toFixed(2)}.`, () => first(job), 'site')
    addEvent(g.id, 'info', 'look', `The new version has to be brought together with version ${g.version_n} first.`, t.job_id)
  })
  return 'given back to the AI'
}

// ---- Who may see it ------------------------------------------------------------------------------------

const TICKET_MS = HOUR
const sign = (payload: string) => createHmac('sha256', sessionSecret()).update(`look.v1.${payload}`).digest('base64url')
/** For one try-out, one wallet and one hour. It stands in the address of the game's frame, which has no cookie. */
export function ticketFor(t: Pick<TryoutRow, 'id'>, wallet: string, now = Date.now()): string {
  // The same one for some minutes, so that a page that is loaded again finds its files in the browser.
  const payload = Buffer.from(JSON.stringify([t.id, wallet, Math.ceil((now + TICKET_MS) / (10 * MINUTE)) * 10 * MINUTE])).toString('base64url')
  return `${payload}.${sign(payload)}`
}
/** The folder it opens, or null. */
export function openTicket(ticket: string, now = Date.now()): { t: TryoutRow; dir: string } | null {
  const [payload, sig, more] = ticket.split('.')
  if (!payload || !sig || more !== undefined) return null
  const [a, b] = [Buffer.from(sig), Buffer.from(sign(payload))]
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  const [id, wallet, until] = JSON.parse(Buffer.from(payload, 'base64url').toString()) as [string, string, number]
  const t = until > now ? get<TryoutRow>(`SELECT * FROM tryouts WHERE id = ? AND status = 'open'`, id) : undefined
  const g = t && gameById(t.game_id)
  return t && g?.creator === wallet && !g.off_at ? { t, dir: tryDir(t.game_id, t.id) } : null
}
