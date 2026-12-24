import { CLOCK, clockFits, NOBODY_LINE, playedOnTape, somebodyPlayed } from '../../fair'
import { LONGEST, TapeError, unpack } from '../../tape-form'
import { tell, type Told } from '../../tape-tell'
import { mostFor, playAgain, type Again, type AgainRun, type Visit as Playable } from '../ai/again'
import { PlaytestUnavailable } from '../ai/stage'
import { mainOf, versionDir } from '../ai/versions'
import { all, get, kvGet, kvSet, run, tx } from '../db'
import { logError } from '../http'
import { gameById, publishedManifest } from '../lookup'
import { DAY, HOUR, SECOND } from '../rate'
import { copyOf, laterCopies, type Acts } from './copies'
import { noteCame } from './doubts'
import { markMissing, worked } from './places'
import { awayIn, proved, SEAL_WAIT, SEALING } from './proofs'
import { COPY, heldOver, isKnown, LATER, TAPE_WAIT, visitById, wantedFor, type FairRun, type Visit } from './runs'
import { engineFolder, fairOn } from './seeds'
import { tapesOf } from './tapes'
import { lieOf, runsOf, unfair, type SeenRun } from './truth'

// Plays the visits again that a payment depends on. The worker has one line for this with one browser of its own, so
// neither payments nor builds ever wait for it. Only what comes out is written down here. What it means for a place
// stands in places.ts.
//
// Somebody can come with hundreds of wallets and send a tape for each. So everything that can be seen without a browser is
// looked at first, and the line has an order in which a player we know is never behind a new wallet.

/** Visits in one browser. Opening it costs about as much as playing one of them. */
const AT_ONCE = 6
/** again.ts gives up by itself when a visit takes too long. This much later the browser is closed, for a page that hangs so that nobody can even ask it. */
const HANGS = 15 * SECOND
/** A browser can break for reasons of its own, so everything gets a second try. */
const TRIES = 2

export interface Trouble { since: number; message: string }
const TROUBLE = 'fair.trouble'
/** Why nothing can be played again on this machine right now. */
export const queueTrouble = () => kvGet<Trouble | null>(TROUBLE) ?? null
function trouble(message: string | null) {
  const now = queueTrouble()
  if (message === null ? now !== null : now?.message !== message) kvSet(TROUBLE, message === null ? null : { since: now?.since ?? Date.now(), message })
}

interface Due {
  visit: string; upTo: number; due: number; /** Since when we want it. */ asked: number; /** It broke before, so it comes after everybody who has not. */ tries: number; game_id: string; version_n: number; engine: string
  wallet: string; run: string; held: number | null; visitor: string | null; /** How long somebody had the game open, up to the end of this run. */ lasts: number; score: number
}
/** Visits with everything we need of them, the last seal too. until: whose time has come by then. */
const dueVisits = (until: number, most = 5000) => all<Due>(
  `SELECT f.visit, MAX(f.nth) upTo, MIN(f.due_at) due, MIN(f.asked_at) asked, MAX(f.tries) tries, v.game_id, v.version_n, v.engine, v.wallet, f.run_id run, MAX(f.held) held, s.visitor, MAX(r.ended_at) - v.started_at lasts, MAX(r.score) score
   FROM fair_runs f JOIN fair_visits v ON v.id = f.visit JOIN runs r ON r.id = f.run_id JOIN sessions s ON s.id = r.session_id
   WHERE f.asked = 1 AND f.again IS NULL AND f.due_at <= ? AND NOT ${SEALING} AND (SELECT COUNT(*) FROM fair_tapes t WHERE t.visit = f.visit AND t.nth <= f.nth) = f.nth
   GROUP BY f.visit ORDER BY due, tries, asked LIMIT ?`, until, Date.now() - SEAL_WAIT, most)
export const queueLength = (now = Date.now()) => dueVisits(now).length

/** How much each game has used of the line, half of it forgotten every hour. A game that takes long goes behind all that took less, so nobody can keep the line busy with games of their own. */
const spent = new Map<string, { at: number; ms: number }>()
const SHARE = 30 * SECOND
const usedBy = (gameId: string, now: number) => { const s = spent.get(gameId); return s ? s.ms * 0.5 ** (Math.max(0, now - s.at) / HOUR) : 0 }
const shares = (gameId: string, now: number) => Math.floor(usedBy(gameId, now) / SHARE)
const spend = (gameId: string, ms: number, now: number) => void spent.set(gameId, { at: now, ms: usedBy(gameId, now) + ms })

/** A wallet that has used this much of the machine in a day, in one game, goes behind the others like it. */
const OF_WALLET = 30 * SECOND
/** A connection with so many runs in a day that did not come out the same goes behind the others. */
const ODD = 2

/** 0: a round that is over waits for it. 1: its time has come. 2: somebody waits for the owner with it. 3: too early, but the machine has nothing else to do. */
const levelOf = (d: Pick<Due, 'due'>, now: number) => (d.due === 0 ? 0 : d.due <= now ? 1 : d.due === LATER ? 2 : 3)

/** What the order of the line goes by, the most important first. Smaller is sooner. */
function ranks(due: Due[], now: number): Map<Due, number[]> {
  const out = new Map<Due, number[]>(), since = now - DAY, seats = new Map<string, Set<string>>(), odd = new Map<string, number>()
  for (const d of due) {
    const known = isKnown(d.game_id, d.wallet, { id: d.run, held: d.held }), used = get<{ ms: number }>('SELECT COALESCE(SUM(spent), 0) ms FROM fair_runs WHERE game_id = ? AND wallet = ? AND COALESCE(checked_at, asked_at) > ?', d.game_id, d.wallet, since)!.ms
    let own: number[]
    if (known) {
      // Whoever has shown us a run, then those who have held the most coins for longest: a coin for each of hundreds of wallets costs next to nothing. With as many runs today that did not come out the same as others, they are the last of these.
      const same = get(`SELECT 1 FROM fair_runs WHERE game_id = ? AND wallet = ? AND again = 'same' AND out IS NULL LIMIT 1`, d.game_id, d.wallet) !== undefined
      const today = get<{ odd: number; same: number }>(`SELECT COALESCE(SUM(out IS NOT NULL), 0) odd, COALESCE(SUM(again = 'same' AND out IS NULL), 0) same FROM fair_runs WHERE game_id = ? AND wallet = ? AND checked_at > ?`, d.game_id, d.wallet, since)!
      const { over, last } = heldOver(d.game_id, d.wallet)
      own = [Number(today.odd > 0 && today.odd >= today.same), Number(!same), -over, -last]
    } else {
      // One wallet of each connection in turn. Whoever has none that we know of is one of their own.
      const from = `${d.game_id}/${d.visitor ?? d.wallet}`
      if (!seats.has(from)) {
        const seen = d.visitor === null ? [] : all<{ wallet: string; odd: number }>(`SELECT f.wallet, SUM(f.out IS NOT NULL) odd FROM sessions s JOIN runs r ON r.session_id = s.id JOIN fair_runs f ON f.run_id = r.id WHERE s.visitor = ? AND s.game_id = ? AND s.wallet IS NOT NULL AND f.checked_at > ? GROUP BY f.wallet`, d.visitor, d.game_id, since)
        seats.set(from, new Set(seen.map((x) => x.wallet)))
        odd.set(from, seen.reduce((n, x) => n + x.odd, 0))
      }
      const seat = seats.get(from)!, nth = seat.has(d.wallet) ? seat.size - 1 : seat.size
      seat.add(d.wallet)
      own = [Number(odd.get(from)! >= ODD), nth]
    }
    out.set(d, [Number(!known), d.tries, shares(d.game_id, now), Number(used >= OF_WALLET), ...own, d.lasts, -d.score, d.asked])
  }
  return out
}
const first = (a: number[], b: number[]) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!; return 0 }

/**
 * What is played next: visits of one game and one class that fit into one browser. Paid places before the rest, players we know
 * before new wallets, and a game whose runs take forever after the others. The more somebody has used of the machine, the later.
 */
function pick(now: number, tried: ReadonlySet<string>): Due[] {
  let due = dueVisits(now)
  // The rest is only looked for when nobody waits.
  if (!due.some((d) => !tried.has(d.visit))) due = dueVisits(LATER, 500)
  due = due.filter((d) => !tried.has(d.visit))
  const level = Math.min(...due.map((d) => levelOf(d, now))), some = due.filter((d) => levelOf(d, now) === level), rank = ranks(some, now), order = some.sort((a, b) => first(rank.get(a)!, rank.get(b)!)), top = order[0]
  return top ? order.filter((d) => d.game_id === top.game_id && d.version_n === top.version_n && d.engine === top.engine && d.tries === top.tries && rank.get(d)![0] === rank.get(top)![0]).slice(0, AT_ONCE) : []
}

// ---- What came out ------------------------------------------------------------------------

/** out: why the run takes no place, when that is not the same word as `again`. */
interface Verdict { again: 'same' | 'other' | 'lie'; ours: number | null; why: string | null; out?: FairRun['out']; /** Our clocks only fit without the time that the page says it lost. */ slept?: boolean }
const points = (n: number) => `${n.toLocaleString('en-US')} ${n === 1 ? 'point' : 'points'}`

/** score, tookMs: what we know. lost: what the page says about our time, see EndFair. away: how long our own server was gone in that time. told: what stands on the tape. a: what came out on our side. */
export function judge(known: { score: number; seed: number | null; tookMs: number; lost?: number; away?: number }, told: Told['runs'][number], a: AgainRun): Verdict {
  if (a.score !== known.score) return { again: 'other', ours: a.score, why: `Played again on our side it gave ${points(a.score)} and not ${points(known.score)}.` }
  const out = (why: string): Verdict => ({ again: 'lie', ours: a.score, why })
  // The seed of the last message is not always the one a run began with.
  if (known.seed !== null && a.seed !== undefined && a.seed !== known.seed) return out(told.seedAt >= (a.from ?? Infinity) ? 'It began before our seed was there, so its luck was not the one we gave.' : 'It began with another seed than the one we gave.')
  if (a.from === undefined) return { again: 'same', ours: a.score, why: null }
  // A clock that goes slower than ours makes any game easy. One that goes faster brings many runs into one hour. A phone that
  // sleeps during a call stops its clock, and in a tunnel the end of a run cannot be sent.
  const took = told.end - a.from, { tookMs, lost = 0, away = 0 } = known
  // The end of a run waits for our server. One that went on all the same has the whole time on its tape.
  const ours = Math.max(Math.min(took, tookMs), tookMs - away), fits = clockFits(took, ours), slept = !fits && lost > 0 && clockFits(took, ours - lost)
  if (!fits && !slept) return offClock(took, tookMs, a.score)
  if (!somebodyPlayed(playedOnTape({ ...told, seedAt: a.from }))) return out(NOBODY_LINE)
  return { again: 'same', ours: a.score, why: null, ...(slept && { slept }) }
}

/** The two clocks do not fit. That says less than another tape would: a phone can sleep, and a connection can break. So nobody is remembered for it. */
const offClock = (took: number, tookMs: number, ours: number | null): Verdict => ({ again: 'other', out: 'clock', ours, why: `It took ${Math.round(took / 1000)} seconds on the tape and ${Math.round(tookMs / 1000)} on our clock.` })

const note = (runId: string, v: Verdict, a?: AgainRun, acts?: Acts) => void run('UPDATE fair_runs SET again = ?, out = ?, ours = ?, why = ?, checked_at = ?, rules = ?, acts = ?, slept = ? WHERE run_id = ?',
  v.again, v.out !== undefined ? v.out : v.again === 'same' ? null : v.again, v.ours, v.why, Date.now(), a ? JSON.stringify(a.rules) : null, acts ? JSON.stringify(acts) : null, v.slept ? 1 : 0, runId)
/** Only the page knows of the time it lost, and one that was changed can say what it likes. So we believe it this often in a day, and only players we know. */
const SLEEPS = 2
function overslept(r: FairRun): string | null {
  if (!isKnown(r.game_id, r.wallet, { id: r.run_id, held: r.held })) return 'Its clock stood still or its connection broke for a while. We only believe that of a player who holds the coin or has shown us a run before.'
  const n = get<{ n: number }>('SELECT COUNT(*) n FROM fair_runs WHERE game_id = ? AND wallet = ? AND slept = 1 AND run_id <> ? AND checked_at > ?', r.game_id, r.wallet, r.run_id, Date.now() - DAY)!.n
  return n >= SLEEPS ? `Its clock stood still or its connection broke in ${SLEEPS + 1} runs today.` : null
}
function actsOf(r: Told['runs'][number], from: number): Acts {
  const times = (l: number[]) => l.filter((t) => t >= from).slice(0, 4000).map((t) => Math.round((t - from) / 10)), presses = times(r.presses)
  return presses.length >= COPY.acts ? presses : { moves: times(r.acts) }
}

/** never: what is wrong with the runs that have no end on our side. */
function write(of: Visit, upTo: number, told: Told, a: Pick<Extract<Again, { ok: true }>, 'runs'>, never = 'Played again on our side it never came to an end.') {
  const row = gameById(of.game_id)
  if (!row) return
  tx(() => {
    for (const [i, r] of runsOf(of.id, upTo).entries()) {
      const said = told.runs[i], came = a.runs[i]
      // One that was checked before stays as it is, and one that was never finished has nothing to compare.
      if (!r || r.again || r.score === null || !r.ended_at) continue
      if (!said || !came) { note(r.run_id, { again: 'other', ours: null, why: never }); continue }
      const v = judge({ score: r.score, seed: r.seed, tookMs: r.ended_at - r.started_at, lost: r.lost, away: awayIn(r.started_at, r.ended_at) }, said, came), acts = actsOf(said, came.from ?? said.seedAt)
      if (v.again !== 'same') { note(r.run_id, v, came, acts); continue }
      const unlike = unfair(row, of, told, i, r, came), slept = v.slept ? overslept(r) : null
      if (unlike) note(r.run_id, { ...v, again: 'lie', why: unlike }, came, acts)
      else if (slept) note(r.run_id, { ...v, again: 'other', out: 'clock', why: slept }, came, acts)
      else {
        const copy = copyOf(r, acts)
        note(r.run_id, copy ? { ...v, out: 'copy', why: copy } : v, came, acts)
        // The tape of the earlier run can come last. Then the later one falls out, unless it was paid already.
        if (!copy) laterCopies(r, acts)
      }
    }
    noteCame(of.game_id, of.wallet)
  })
}
/** Everything of a visit that waits for an answer gets this one. */
const verdictForAll = (visit: string, upTo: number, v: Verdict) => tx(() => {
  const f = all<FairRun>('SELECT * FROM fair_runs WHERE visit = ? AND nth <= ? AND asked = 1 AND again IS NULL', visit, upTo)
  for (const x of f) note(x.run_id, v)
  if (f[0]) noteCame(f[0].game_id, f[0].wallet)
})
/** False when it was the last try. */
function anotherTry(visit: string, upTo: number, why: string): boolean {
  run('UPDATE fair_runs SET tries = tries + 1 WHERE visit = ? AND nth <= ? AND asked = 1 AND again IS NULL', visit, upTo)
  if ((get<{ n: number }>('SELECT MAX(tries) n FROM fair_runs WHERE visit = ? AND nth <= ? AND asked = 1 AND again IS NULL', visit, upTo)?.n ?? 0) < TRIES) return true
  verdictForAll(visit, upTo, { again: 'other', ours: null, why })
  return false
}

// ---- The line -----------------------------------------------------------------------------

/**
 * What can be seen without a browser, the cheapest first: whether the run was proved while it was played, our clock, its
 * chance, whether anybody played, what else stands on the tape, and whether these are the presses of another run. Answers the
 * runs of the visit that a payment waits for and that are still open after it. One that fell out never comes back into the line.
 */
function cheap(d: Due, v: Visit, told: Told, raw: Uint8Array[]): number {
  const row = gameById(d.game_id)!, runs = runsOf(v.id, d.upTo), open = runs.filter((r): r is SeenRun => !!r && r.asked === 1 && r.again === null)
  const fits = lieOf(row, v, told, d.upTo)
  tx(() => {
    for (const r of open) {
      const said = told.runs[r.nth! - 1], proof = said ? proved(r.run_id, { run: said, raw: raw[r.nth! - 1]! }) : null
      const is = verdictOf(r, said, proof, fits)
      if (is) note(r.run_id, is)
      // Whoever comes after it with the same presses is found by these, before any of them is played.
      else if (said) run('UPDATE fair_runs SET acts = ? WHERE run_id = ? AND acts IS NULL', JSON.stringify(actsOf(said, said.seedAt)), r.run_id)
    }
    if (open.some((r) => get('SELECT 1 FROM fair_runs WHERE run_id = ? AND again IS NOT NULL', r.run_id))) noteCame(d.game_id, d.wallet)
  })
  return get<{ n: number }>('SELECT COUNT(*) n FROM fair_runs WHERE visit = ? AND nth <= ? AND asked = 1 AND again IS NULL', v.id, d.upTo)!.n
}
function verdictOf(r: SeenRun, said: Told['runs'][number] | undefined, proof: ReturnType<typeof proved>, fits: string | null): Verdict | null {
  const other = (out: FairRun['out'], why: string): Verdict => ({ again: 'other', out, ours: null, why })
  if (proof && !proof.ok) return proof.kind === 'lie' ? { again: 'lie', ours: null, why: proof.why ?? 'Its tape is not the one that was played.' } : other(proof.kind ?? 'none', proof.why ?? (proof.kind === 'clock' ? 'We lost sight of this run for too long.' : 'Nothing reached us while this run was played.'))
  if (proof?.slept) { const why = overslept(r); if (why) return other('clock', why) }
  if (said && r.score !== null && r.ended_at) {
    // What is on the tape after the seed can only be longer than the run. When even that is too short, the run was slowed down.
    const took = said.end - said.seedAt, tookMs = r.ended_at - r.started_at
    if (took < tookMs - r.lost - awayIn(r.started_at, r.ended_at) - CLOCK.ms - tookMs * CLOCK.part) return offClock(took, tookMs, null)
  }
  if (!r.seed_ok) return other('lie', 'It began with a chance that we did not give for this run.')
  if (said && !somebodyPlayed(playedOnTape(said))) return { again: 'lie', ours: null, why: NOBODY_LINE }
  if (fits) return { again: 'lie', ours: null, why: fits }
  // Two hundred copies of one tape are found here, without playing any of them.
  const copy = said && copyOf(r, actsOf(said, said.seedAt), true)
  return copy ? other('copy', copy) : null
}

/** What the code of a tape's reader throws over things nobody thought of. Whoever sent it has to wait for the owner, and nobody else. */
const ofTape = (e: unknown) => e instanceof TapeError || e instanceof TypeError || e instanceof RangeError || e instanceof SyntaxError
/** Reads the tapes of a visit. Null when there is nothing to play: it says so itself, or nobody needs it any more. */
async function ready(d: Due, now: number): Promise<{ d: Due; v: Visit; told: Told; play: Playable } | null> {
  const v = visitById(d.visit), row = gameById(d.game_id)
  if (!v || !row) return null
  if (d.due > 0 && d.due < LATER) {
    // Not a winner yet. By now somebody may have been better.
    const open = all<FairRun>('SELECT * FROM fair_runs WHERE visit = ? AND nth <= ? AND asked = 1 AND again IS NULL', d.visit, d.upTo), still = open.filter((f) => wantedFor(row, f, now))
    for (const f of open) if (!still.includes(f)) run('UPDATE fair_runs SET asked = 0, due_at = NULL WHERE run_id = ?', f.run_id)
    if (!still.length) return null
  }
  const pieces = await tapesOf(d.visit, d.upTo)
  // They are asked for once more, and when nobody has them any more the prize is looked at by hand.
  if (!pieces) return null
  try {
    const raw: Uint8Array[] = []
    let n = 0
    for (const p of pieces) { const b = await unpack(p); n += b.length; if (n > LONGEST) throw new TapeError('The tape is too long'); raw.push(b) }
    const tape = new Uint8Array(Buffer.concat(raw)), told = tell(tape)
    if (!cheap(d, v, told, raw)) return null
    return { d, v, told, play: { tape, setup: JSON.parse(v.setup) as Playable['setup'], main: mainOf(v), lasts: told.runs.at(-1)!.end } }
  } catch (e) {
    if (!ofTape(e)) throw e
    if (!(e instanceof TapeError)) logError(`tape of ${row.slug}`, e)
    verdictForAll(d.visit, d.upTo, { again: 'lie', ours: null, why: e instanceof TapeError ? `${e.message}.` : 'The tape cannot be read.' })
    return null
  }
}

/** Runs whose tape did not come within a minute. Their places are free at once, and not only after the round. When the tape still comes, so does their place. */
function untaped(now: number) {
  for (const f of all<{ run_id: string }>(`SELECT f.run_id FROM fair_runs f WHERE f.asked = 1 AND f.again IS NULL AND f.out IS NULL AND f.due_at > 0 AND f.due_at <= ? AND f.asked_at <= ?
    AND NOT EXISTS (SELECT 1 FROM fair_tapes t WHERE t.visit = f.visit AND t.nth = f.nth) LIMIT 1000`, now, now - TAPE_WAIT)) markMissing(f.run_id)
}
/** So long tapes are only read in one go. Then it is the turn of those that have to be played. */
const READING = 5 * SECOND
/** Visits that were looked at without a browser and are fit to be played. After a restart they are looked at once more. */
const seen = new Set<string>()
/** Looks at everything that has come in since, the oldest first, so of many copies of one tape all but the first fall out. Answers how many visits are decided. */
async function sift(signal?: AbortSignal): Promise<number> {
  const start = performance.now(), now = Date.now(), key = (d: Due) => `${d.visit}/${d.upTo}`
  let fell = 0
  if (seen.size > 20_000) seen.clear()
  for (const d of dueVisits(LATER).filter((x) => !seen.has(key(x))).sort((a, b) => a.asked - b.asked)) {
    if (signal?.aborted || performance.now() - start > READING) break
    seen.add(key(d))
    if (!await ready(d, now)) fell++
  }
  return fell
}

/** Plays some visits of one game again, those first that a payment waits for. Returns a line for the log, or null when there was nothing to do. */
export async function checkTapes(signal?: AbortSignal): Promise<string | null> {
  if (!fairOn()) return null
  untaped(Date.now())
  // Only what is left after that is played.
  const tried = new Set<string>(), start = performance.now()
  let read: Exclude<Awaited<ReturnType<typeof ready>>, null>[] = [], fell = await sift(signal)
  while (!read.length && !signal?.aborted && performance.now() - start < READING) {
    const now = Date.now(), batch = pick(now, tried)
    if (!batch.length) break
    for (const d of batch) tried.add(d.visit)
    read = (await Promise.all(batch.map((d) => ready(d, now)))).filter((x) => x !== null)
    fell += batch.length - read.length
  }
  if (!read.length) return fell ? `${fell === 1 ? 'one visit' : `${fell} visits`} decided without playing` : null
  // In the order of the line. Whoever is first in it is played for sure, also when the time of this game is up after a few of them.
  const list = read.slice(0, AT_ONCE), first = list[0]!.d
  const name = gameById(first.game_id)!.slug, dir = versionDir(first.game_id, first.version_n)
  let look: Parameters<typeof engineFolder>[1]
  try { look = publishedManifest(first.game_id, first.version_n).look } catch (e) {
    logError(`check of ${name}`, e)
    for (const { d } of list) anotherTry(d.visit, d.upTo, 'The files of this version cannot be read any more.')
    return null
  }
  const engine = engineFolder(first.engine, look)
  if (!engine) {
    for (const { d } of list) verdictForAll(d.visit, d.upTo, { again: 'other', ours: null, why: 'The engine this was played with is not here any more, so nobody can play it again.' })
    return `${name}: the engine of ${list.length === 1 ? 'a visit' : `${list.length} visits`} is gone`
  }

  // Whatever a page does, after a while its browser is closed.
  const stop = new AbortController(), began = performance.now()
  let at = 0, hung = false, mark = began
  const watch = () => setTimeout(() => { hung = true; stop.abort() }, mostFor(list[at]?.play.lasts) + HANGS)
  let timer = watch()
  /** Whose time that was: the game's, the player's, and the one of all rounds that wait for this run. */
  const took = (i: number) => {
    const ms = performance.now() - mark, { d } = list[Math.min(i, list.length - 1)]!
    mark = performance.now()
    spend(first.game_id, ms, Date.now())
    const f = get<{ run_id: string; ended_at: number | null }>('SELECT f.run_id, r.ended_at FROM fair_runs f JOIN runs r ON r.id = f.run_id WHERE f.visit = ? AND f.nth = ?', d.visit, d.upTo)
    if (!f) return
    run('UPDATE fair_runs SET spent = spent + ? WHERE run_id = ?', Math.round(ms), f.run_id)
    if (f.ended_at) worked(first.game_id, f.ended_at, ms)
  }
  const said = { same: 0, other: 0 }
  try {
    await playAgain(first.game_id, dir, list.map((x) => x.play), signal ? AbortSignal.any([signal, stop.signal]) : stop.signal, {
      engine, own: true,
      each: (i, a) => {
        const { d, v, told } = list[i]!
        at = i + 1
        took(i)
        clearTimeout(timer)
        timer = watch()
        // A run that goes on where it was over for the player does so every time. So a second try only takes the time of others, and the runs before it are what they are.
        if (a.ok || a.came) {
          if (a.ok) { write(v, d.upTo, told, a); said.same++ } else { write(v, d.upTo, told, { runs: a.came! }, a.why); said.other++ }
          // Its share is used up, and somebody else may be waiting.
          if (performance.now() - began > SHARE && at < list.length) stop.abort()
          return
        }
        said.other++
        anotherTry(d.visit, d.upTo, a.why)
        // It may have left something behind that disturbs the next one.
        stop.abort()
      },
    })
    trouble(null)
  } catch (e) {
    if (signal?.aborted) return null
    if (e instanceof PlaytestUnavailable) { trouble(e.message.slice(0, 300)); throw e }
    // Closed by us: because one could not be played, or because it hung.
    if (!stop.signal.aborted) { trouble((e as Error).message.split('\n')[0]!.slice(0, 300)); throw e }
    if (hung && at < list.length) { took(at); said.other++; anotherTry(list[at]!.d.visit, list[at]!.d.upTo, 'Played again on our side the game stood still.') }
    trouble(null)
  } finally { clearTimeout(timer) }
  return `${name}: ${at} of ${list.length} ${list.length === 1 ? 'visit' : 'visits'} played again in ${((performance.now() - began) / 1000).toFixed(1)} s${said.other ? `, ${said.other} could not be played` : ''}`
}
