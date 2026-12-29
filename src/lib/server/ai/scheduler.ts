import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { nanoid } from 'nanoid'
import { repairNow } from '../../director'
import type { PlanView } from '../../plan-view'
import { MILESTONES, TEMPLATE_IDS, USD } from '../../types'
import { addEvent, all, booksHeld, get, kvGet, kvSet, run, tx, type GameRow } from '../db'
import { env } from '../env'
import { playerState } from '../games'
import { budget } from '../ledger'
import { bugIsCredible, bugSignature } from '../play'
import { DAY } from '../rate'
import { nextUp, returnCard, spentToday, startNext } from '../direct'
import { buildOf, createJob, FIX_BUDGET, isBusy as busy, MIN_JOB_USD, openRepair, seenByBot, takenDown } from './jobs'
import { doubtBase } from './base-state'
import { isGrown } from './grown'
import { aiPaused } from './openrouter'
import { errand } from './places'
import { playtest, type PlaytestReport } from './playtest'
import { readManifest } from './policy'
import { roomsTested, testTogether } from './roomtest'
import { TooSlowHere } from './stage'
import { templateDir } from './templates'
import { AGAIN, playsTogether, rollback, versionDir } from './versions'

// Decides what the builder works on next. Creates jobs, never runs them.

const usd = (micros: number) => `$${(Math.max(0, micros) / USD).toFixed(2)}`

/** Without those that came back from the chain alone, as long as their books do not say what they have spent already. */
const liveGames = () => all<GameRow>(`SELECT * FROM games WHERE status = 'live' AND off_at IS NULL AND version_n IS NOT NULL AND config IS NULL
  AND NOT EXISTS (SELECT 1 FROM kv WHERE key = 'recovered:' || games.id AND json_extract(value, '$.levelled') IS NULL) ORDER BY launched_at`)

// ---- The plan ---------------------------------------------------------------------

/** The next step of the plan that a game has paid for, if it can start now. An own card of the creator is not one. */
export function nextMilestone(g: GameRow) {
  const next = nextUp(g), milestone = next?.go && MILESTONES.find((m) => m.id === next.id)
  return milestone ? { milestone, budget: next.budget, tries: next.tries, lost: takenDown(g.id, milestone.id)[0] } : null
}

/** Queues what comes next on the plan of every game that has nothing running and can pay for it. */
export function scheduleBuilds(): void {
  // What the AI has cost since the copy was made is not in the books yet, and the same money would be spent twice.
  if (booksHeld()) return
  for (const g of liveGames()) {
    // One bad game must not stop the others.
    try { tx(() => startNext(g)) } catch (e) { console.error(`[scheduler] schedule for ${g.slug}: ${(e as Error).message}`) }
  }
}

// ---- Hourly check -----------------------------------------------------------------

/** What the bot saw before a fix is no proof that the bug is back. */
const isProven = (b: { id: string; version_n: number }) => (kvGet<number>(seenByBot(b.id)) ?? 0) >= b.version_n
/** When this game last paid for bugs that only players have seen. */
const lastTold = (gameId: string) => `autofix.told.${gameId}`

/** True for a bug that was found in a version nobody plays any more. */
const TAKEN_DOWN = `EXISTS (SELECT 1 FROM versions v WHERE v.game_id = bugs.game_id AND v.n = bugs.version_n AND v.status = 'rolled_back')`

/** Records something a playtest found, or counts it again if it is known. */
export function fileBug(gameId: string, version: number, message: string, detail: string) {
  const now = Date.now()
  const signature = bugSignature('auto', message, detail)
  tx(() => {
    const known = get<{ id: string; status: string; fixed_in: number | null }>('SELECT id, status, fixed_in FROM bugs WHERE game_id = ? AND signature = ?', gameId, signature)
    const id = known?.id ?? nanoid()
    kvSet(seenByBot(id), version)
    if (!known) {
      run('INSERT INTO bugs(id, game_id, version_n, source, signature, message, detail, first_seen, last_seen) VALUES(?,?,?,?,?,?,?,?,?)',
        id, gameId, version, 'auto', signature, message.slice(0, 300), detail.slice(0, 2000) || null, now, now)
    } else if (known.status === 'fixed' && version >= (known.fixed_in ?? 0)) {
      run(`UPDATE bugs SET status = 'open', fixed_in = NULL, count = count + 1, version_n = ?, last_seen = ? WHERE id = ?`, version, now, id)
    } else {
      // Just seen in this version, so it did not leave with the version it was first found in.
      run(`UPDATE bugs SET count = count + 1, last_seen = ?, version_n = CASE WHEN ${TAKEN_DOWN} THEN ? ELSE version_n END WHERE id = ?`, now, version, id)
    }
  })
}

function fileReport(gameId: string, version: number, r: PlaytestReport) {
  for (const e of r.errors) fileBug(gameId, version, e.message, e.stack)
  for (const reason of r.reasons) if (!reason.startsWith('Error (')) fileBug(gameId, version, reason.replace(/\d+(\.\d+)? frames/, 'too few frames'), '')
}

/** The base of this game may be broken, although it is on the list of those that were played. */
function doubt(g: GameRow, r: PlaytestReport) {
  const id = TEMPLATE_IDS.find((t) => t === g.template), m = id && readManifest(templateDir(id))
  if (id && m && 'manifest' in m) doubtBase(id, templateDir(id), m.manifest.look, r.reasons.join(' '))
}

/** Bugs worth fixing now, those the bot has seen itself first. */
function worthFixing(g: GameRow) {
  const mayAsk = Date.now() - (kvGet<number>(lastTold(g.id)) ?? 0) >= DAY
  return all<{ id: string; version_n: number; message: string }>(`SELECT id, version_n, message FROM bugs WHERE game_id = ? AND status = 'open' AND NOT ${TAKEN_DOWN} ORDER BY source = 'auto' DESC, count DESC, last_seen DESC`, g.id)
    .map((b) => ({ ...b, proven: isProven(b) })).filter((b) => b.proven || (mayAsk && bugIsCredible(b.id))).slice(0, 8)
}
/** What the bot says when nobody can play. */
const BREAKS = /^(?:The game (?:did not become ready|froze)|No run ever started|The screen is blank|The picture stands still|The browser page crashed|The graphics card gave up)/
/** Nobody can play it, or it stops for too many. Then no wish of its creator holds a repair back. */
const isBroken = (g: GameRow, bugs: ReturnType<typeof worthFixing>) => {
  const v = get<{ sessions: number; crashed: number }>('SELECT sessions, crashed_sessions crashed FROM versions WHERE game_id = ? AND n = ?', g.id, g.version_n)
  return bugs.some((b) => b.proven && BREAKS.test(b.message)) || (v !== undefined && v.sessions >= MIN_SESSIONS && v.crashed / v.sessions > MAX_CRASH_RATE)
}
/** What the creator decided about small bugs. */
const mayRepair = (g: GameRow, bugs: ReturnType<typeof worthFixing>, now = Date.now()) =>
  repairNow(buildOf(g)?.repair, { broken: isBroken(g, bugs), now, spentToday: spentToday(g.id, 'repairs', now).spentToday })
/** Bugs that would be repaired by now if the creator had not decided otherwise. */
export function heldRepairs(g: GameRow): Omit<PlanView['repairs'], 'most'> {
  const bugs = worthFixing(g), when = bugs.length ? mayRepair(g, bugs) : 'now'
  return when === 'now' ? { waiting: 0, why: null } : { waiting: bugs.length, why: when }
}

/**
 * Queues a fix when a game has bugs worth fixing and can pay for it. The other reports stay open and cost nothing.
 * A fix costs the game real money, so one report alone does not order one. Two wallets are easily made as well,
 * so what only players have seen is fixed once a day, all of it together. asked: the creator has just said yes.
 */
export function scheduleFix(g: GameRow, asked = false): string | null {
  return tx(() => {
    // A milestone that was taken down is repaired before anything new is published.
    if (busy(g.id) || booksHeld() || openRepair(g)) return null
    const bugs = worthFixing(g)
    if (!bugs.length || (!asked && mayRepair(g, bugs) !== 'now')) return null
    const { available } = budget(g.id)
    if (available < MIN_JOB_USD) {
      const day = new Date().toISOString().slice(0, 10)
      const key = `autofix.broke.${g.id}`
      if (kvGet<string>(key) !== day) {
        kvSet(key, day)
        addEvent(g.id, 'warn', 'no_funds', `${bugs.length === 1 ? 'One problem is' : `${bugs.length} problems are`} waiting to be fixed, but the game has only ${usd(available)} left. Trading fees will pay for the fix.`)
      }
      return null
    }
    // Paused jobs would only hold the budget. The next sweep picks these up.
    if (env().AI_MODE === 'openrouter' && aiPaused()) return null
    const id = createJob({ gameId: g.id, kind: 'autofix', instructions: JSON.stringify({ bugs: bugs.map((b) => b.id) }), budget: Math.min(FIX_BUDGET, available) })
    if (id && bugs.some((b) => !b.proven)) kvSet(lastTold(g.id), Date.now())
    return id
  })
}

/** Versions without a way to play together, or that could not be tested. Published files never change. */
const alone = new Set<string>()
/** This machine was too slow to say. One such test keeps the only browser busy for minutes, so the next try has to wait. */
const later = new Map<string, number>(), AGAIN_AFTER = 3_600_000
/** Goes up when the test itself gets better: then what it has called broken is tried once more. 2: it no longer takes a slow server for a broken game. 3: nor a large game that loads slowly. */
const TEST_NOW = 3
/**
 * Tests playing together where that has not been done: versions from before this site had a rooms program, and all of them
 * after the program has changed. And versions that went live before it, because
 * nobody plays them together, see publish(). One in each round, because it takes minutes. What it finds is no bug, so it orders no repair.
 * What worked with the old program goes on until its new test says no, or every update would leave all games without matches for hours.
 */
export async function testRoomsNext(signal?: AbortSignal): Promise<void> {
  if (!env().ROOMS_URL) return
  const parts = ['room.ts', 'deal.ts'].map((f) => path.resolve('rooms', f)).filter((f) => existsSync(f))
  const program = createHash('sha256').update(parts.map((f) => readFileSync(f, 'utf8')).join('\0')).digest('hex')
  if (kvGet<string>('rooms.program') !== program) tx(() => {
    run(`UPDATE versions SET rooms = NULL WHERE rooms = 'broken'`)
    kvSet(AGAIN, liveGames().map((g) => `${g.id}/${g.version_n}`)); kvSet('rooms.program', program)
  })
  // The test itself has learned something. What it has found to work is not in doubt.
  if (kvGet<number>('rooms.test') !== TEST_NOW) tx(() => { run(`UPDATE versions SET rooms = NULL WHERE rooms = 'broken'`); kvSet('rooms.test', TEST_NOW) })
  // Read again each time, because a version can go live while another one is tested.
  const listed = () => kvGet<string[]>(AGAIN) ?? [], again = new Set(listed()), settled = (key: string) => { const all = listed(); if (all.includes(key)) kvSet(AGAIN, all.filter((k) => k !== key)) }
  const games = liveGames(), now = new Set(games.map((g) => `${g.id}/${g.version_n}`))
  // Another version has taken its place since then.
  if (listed().some((k) => !now.has(k))) kvSet(AGAIN, listed().filter((k) => now.has(k)))
  const open = games.filter((g) => { const key = `${g.id}/${g.version_n}`; return !alone.has(key) && (later.get(key) ?? 0) <= Date.now() && (again.has(key) || !get<{ rooms: string | null }>('SELECT rooms FROM versions WHERE game_id = ? AND n = ?', g.id, g.version_n)?.rooms) })
  // Where people want to play together, somebody may be waiting for it.
  for (const g of open.map((g) => ({ g, wanted: playsTogether(g.id) })).sort((a, b) => Number(b.wanted) - Number(a.wanted)).map((x) => x.g)) {
    const n = g.version_n!, key = `${g.id}/${n}`
    if (busy(g.id)) continue
    const m = readManifest(versionDir(g.id, n))
    if ('error' in m || !m.manifest.rooms.length) { alone.add(key); settled(key); continue }
    // Not again before the next start of this program, or one broken folder would keep the others waiting.
    alone.add(key)
    const tests = await testTogether(g.id, versionDir(g.id, n), signal).catch((e: Error) => { if (signal?.aborted || e.name === 'PlaytestUnavailable') alone.delete(key); throw e })
    alone.delete(key)
    if (signal?.aborted) return
    const found = roomsTested(tests)
    if (!found) { later.set(key, Date.now() + AGAIN_AFTER); return }
    tx(() => {
      const old = get<{ playtest: string | null }>('SELECT playtest FROM versions WHERE game_id = ? AND n = ?', g.id, n)?.playtest
      settled(key)
      run('UPDATE versions SET rooms = ?, playtest = ? WHERE game_id = ? AND n = ?', found, old ? JSON.stringify({ ...(JSON.parse(old) as PlaytestReport), rooms: tests }) : null, g.id, n)
    })
    return
  }
}

/**
 * Plays every live game that is due, files what breaks, and queues a fix the game can afford. One check takes about a
 * minute, so with many games it takes longer than an hour until all of them had their turn: those that somebody has
 * played since come first, and then the one that waits longest.
 */
export async function autofixSweep(signal?: AbortSignal): Promise<void> {
  const due = Date.now() - env().AUTOFIX_INTERVAL_MINUTES * 60_000
  const turn = liveGames().map((g) => ({ g, last: g.last_autofix_at ?? g.launched_at ?? g.created_at })).filter((x) => x.last <= due)
    .map((x) => ({ ...x, played: get('SELECT 1 FROM sessions WHERE game_id = ? AND started_at > ? LIMIT 1', x.g.id, x.last) !== undefined }))
    .sort((a, b) => Number(b.played) - Number(a.played) || a.last - b.last)
  for (const { g } of turn) {
    if (signal?.aborted) return
    if (busy(g.id)) continue
    const n = g.version_n!
    try {
      const { report } = await playtest(g.id, versionDir(g.id, n), { signal })
      if (signal?.aborted) return
      run('UPDATE games SET last_autofix_at = ? WHERE id = ?', Date.now(), g.id)
      // It may have been replaced while it was being played.
      if (get<{ n: number }>('SELECT version_n n FROM games WHERE id = ?', g.id)?.n !== n) continue
      if (report.ok) addEvent(g.id, 'good', 'check_ok', `Played version ${n} for the regular check. No problems found.`)
      else {
        fileReport(g.id, n, report)
        addEvent(g.id, 'warn', 'check_failed', `The regular check found a problem in version ${n}.`)
        // Nobody asked for a part that the AI thought of, so it is taken out again and not repaired. Seen twice, because one test can be wrong.
        if (isGrown(g.id, n)) {
          const second = await playtest(g.id, versionDir(g.id, n), { signal })
          // A test that was cut off says nothing.
          if (signal?.aborted) return
          if (get<{ n: number }>('SELECT version_n n FROM games WHERE id = ?', g.id)?.n !== n) continue
          if (!second.report.ok && rollback(g.id, 'The regular check found a problem in the new part of the world.') !== null) continue
        }
        // Nobody has changed anything in it, so others would start from the same fault.
        if (n === 1) doubt(g, report)
      }
      scheduleFix(g)
    } catch (e) {
      if (signal?.aborted) return
      // Nobody could tell. That is no news about the game, and the next one gets its turn.
      if (e instanceof TooSlowHere) { run('UPDATE games SET last_autofix_at = ? WHERE id = ?', Date.now(), g.id); console.error(`[scheduler] check of ${g.slug}: ${e.message}`); continue }
      if ((e as Error).name === 'PlaytestUnavailable') throw e
      // Move on, or one unplayable folder would be retried every minute forever.
      run('UPDATE games SET last_autofix_at = ? WHERE id = ?', Date.now(), g.id)
      console.error(`[scheduler] check of ${g.slug}: ${(e as Error).message}`)
    }
  }
}

// ---- Rollback ---------------------------------------------------------------------

const MIN_SESSIONS = 20
const MAX_CRASH_RATE = 0.15
/** Holders whose browser has to say the same before it is believed without the bot. */
const MIN_WITNESSES = 3
const REPLAY_EVERY = 30 * 60_000

/** The live version of a game, when clearly more sessions report a crash than in the version before it. */
function suspect(g: GameRow): { n: number; rate: number } | null {
  const [now, before] = all<{ n: number; sessions: number; crashed_sessions: number }>(
    `SELECT n, sessions, crashed_sessions FROM versions WHERE game_id = ? AND status IN ('live','archived') AND n <= ? ORDER BY n DESC LIMIT 2`, g.id, g.version_n)
  // A new part that nobody asked for has to be better than that.
  const strict = now !== undefined && isGrown(g.id, now.n), [least, most] = strict ? [MIN_SESSIONS / 2, MAX_CRASH_RATE / 2] : [MIN_SESSIONS, MAX_CRASH_RATE]
  if (!now || !before || now.sessions < least) return null
  const rate = now.crashed_sessions / now.sessions
  const earlier = before.sessions ? before.crashed_sessions / before.sessions : 0
  return rate > most && rate > earlier * 2 ? { n: now.n, rate } : null
}

/** A crash report is one web request, and a new wallet is free. Owning the coin is not. */
async function enoughWitnesses(g: GameRow, n: number): Promise<boolean> {
  const wallets = all<{ wallet: string }>('SELECT DISTINCT wallet FROM sessions WHERE game_id = ? AND version_n = ? AND crashed = 1 AND wallet IS NOT NULL LIMIT 20', g.id, n)
  let holders = 0
  for (const { wallet } of wallets) if ((await playerState(g, wallet)).balance > 0 && ++holders >= MIN_WITNESSES) return true
  return false
}

/** Plays the version again. What breaks is filed, so the next build knows about it. */
async function botCrashes(g: GameRow, n: number, signal?: AbortSignal): Promise<boolean> {
  const key = `rollback.replay.${g.id}`
  const last = kvGet<{ n: number; at: number }>(key)
  if (last?.n === n && Date.now() - last.at < REPLAY_EVERY) return false
  // On a machine that is too slow to tell, the bot has seen nothing.
  const report = await playtest(g.id, versionDir(g.id, n), { signal }).then((r) => r.report, (e) => { if (e instanceof TooSlowHere) return null; throw e })
  kvSet(key, { n, at: Date.now() })
  if (report && !report.ok) fileReport(g.id, n, report)
  return report !== null && !report.ok
}

/**
 * Takes down a new version that crashes. Reports from browsers only raise the suspicion:
 * the bot has to see it too, or enough people who hold the coin.
 */
export async function rollbackCheck(signal?: AbortSignal): Promise<void> {
  for (const g of liveGames()) {
    if (signal?.aborted) return
    try {
      const s = suspect(g)
      if (!s || !((await enoughWitnesses(g, s.n)) || (await botCrashes(g, s.n, signal)))) continue
      // It may have been replaced while it was being played.
      if (get<{ n: number }>('SELECT version_n n FROM games WHERE id = ?', g.id)?.n !== s.n) continue
      if (rollback(g.id, `It crashed for ${Math.round(s.rate * 100)} percent of players.`) !== null) returnCard(g.id, s.n)
    } catch (e) {
      if (signal?.aborted) return
      console.error(`[scheduler] rollback for ${g.slug}: ${(e as Error).message}`)
    }
  }
}
