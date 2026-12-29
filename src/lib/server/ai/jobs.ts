import { existsSync } from 'node:fs'
import { nanoid } from 'nanoid'
import { DIRECT, fullPlan, isOwn, mostOf, NEW_CARD, priceOf, type Build, type BuildLimits, type Card, type CardFacts, type Care, type Step } from '../../director'
import { MILESTONES, USD, type Builder, type JobKind, type MilestoneId } from '../../types'
import { addEvent, all, get, kvGet, run, tx, type GameRow, type JobRow, type TryoutRow } from '../db'
import { budget, milestoneCost, type Budget } from '../ledger'
import { settingsOf } from '../lookup'
import { grownOf } from './grown'
import { partFailed } from './missing-part'
import { publicText } from './tools'
import { jobDir } from './versions'

// Life of a job: queued -> running (held by a lease) -> passed | failed | cancelled. Cancelled: its creator stopped it, or
// threw away what came out of it. A job that passed can still wait for its creator, see tryouts.ts.
// Money is reserved while a job is queued or running and freed when it ends.

export const LEASE_MS = 90_000
export const MAX_ATTEMPTS = 3
/** A smaller job could pay for reading the game, but not for changing it. tests/builder-cost.test.ts does the sum. */
export const MIN_JOB_USD = 250_000

/** Most that a bug fix or a repair may cost. */
export const FIX_BUDGET = USD
/** Wait before trying a failed step again. */
export const RETRY_AFTER = [0, 2 * 60_000, 10 * 60_000]
/** Why a job ended whose version was taken down under it. That was not its fault, so it is no failed try. */
export const MOVED = 'The live version changed during the build'

export const jobById = (id: string) => get<JobRow>('SELECT * FROM jobs WHERE id = ?', id)
export const milestoneName = (id: string | null) => MILESTONES.find((m) => m.id === id)?.name ?? 'This build'

/** The last version the bot itself saw a bug in. Browsers report crashes under the same name, and anybody can send such a report. */
export const seenByBot = (bugId: string) => `bug.bot.${bugId}`

/** Bug ids an autofix job was created for. */
export function jobBugs(job: JobRow): string[] {
  if (job.kind !== 'autofix' || !job.instructions) return []
  return (JSON.parse(job.instructions) as { bugs: string[] }).bugs
}

// ---- The plan of a creator, and what the books say about it ----------------------------------

export const LIMITS: BuildLimits = { minJob: MIN_JOB_USD, fix: FIX_BUDGET, tries: MAX_ATTEMPTS, retry: RETRY_AFTER }
export const buildOf = (g: Pick<GameRow, 'settings'>): Build | undefined => settingsOf(g).build
/** What every game goes through. Upkeep is no work of its own: it pays for repairs. */
export const stepsOf = (g: Pick<GameRow, 'target_usd'>): Step[] =>
  MILESTONES.filter((m) => m.id !== 'upkeep').map((m) => ({ id: m.id, name: m.name, cost: milestoneCost(g.target_usd, m.id), ...(m.id === 'playable' && { starter: true as const }) }))
export const planOf = (g: Pick<GameRow, 'target_usd' | 'settings'>): Card[] => fullPlan(buildOf(g), stepsOf(g))
/** Own cards have an id of their own, and a step is known by its name. */
const cardIs = (id: string) => (isOwn(id) ? 'card' : 'milestone')
/** Everything that went into a card, also what came to nothing. */
export const spentOn = (gameId: string, id: string) => get<{ s: number }>(`SELECT COALESCE(SUM(spent_usd), 0) s FROM jobs WHERE game_id = ? AND ${cardIs(id)} = ?`, gameId, id)!.s
export function factsOf(g: Pick<GameRow, 'id' | 'version_n' | 'target_usd' | 'settings'>): (id: string) => CardFacts {
  const known = new Map<string, CardFacts>()
  return (id) => {
    let f = known.get(id)
    if (!f) {
      const lost = takenDown(g.id, id)
      f = {
        built: isBuilt(g.id, id), lost: lost.length, repair: lost.length > 0 && lost[0]! > (g.version_n ?? 0), tries: failedTries(g.id, id), carried: paidBefore(g, id),
        failedAt: get<{ t: number | null }>(`SELECT MAX(finished_at) t FROM jobs WHERE game_id = ? AND ${cardIs(id)} = ? AND status = 'failed'`, g.id, id)?.t ?? 0,
      }
      known.set(id, f)
    }
    return f
  }
}

/** A version of this card that was sent back. Its files are still there, and the work goes on with them. */
export function sentBack(gameId: string, id: string | null): TryoutRow | null {
  const t = get<TryoutRow>('SELECT * FROM tryouts WHERE game_id = ? AND card = ? ORDER BY made_at DESC, rowid DESC LIMIT 1', gameId, id)
  return t?.status === 'back' && t.version_n === null ? t : null
}
/** What went into versions of this card that were sent back, as long as its work goes on. */
export const spentSentBack = (gameId: string, id: string | null, but = '') =>
  get<{ s: number }>(`SELECT COALESCE(SUM(j.spent_usd), 0) s FROM jobs j WHERE j.game_id = ? AND j.id <> ? AND j.id IN (SELECT job_id FROM tryouts WHERE game_id = j.game_id AND card = ? AND status = 'back' AND version_n IS NULL)`, gameId, but, id)!.s
/** Paid already for work that the next job goes on with. */
function paidBefore(g: Pick<GameRow, 'id' | 'target_usd' | 'settings'>, id: string): number {
  const back = sentBack(g.id, id), before = isOwn(id) || id === 'playable' ? 0 : carried(g.id, id)?.spent ?? 0
  if (!back) return before
  const card = planOf(g).find((c) => c.id === id)
  // Only to be brought together with a repair, and that has a sum of its own.
  if (back.remarks?.startsWith(JOIN)) return card ? Math.max(0, mostOf(card, stepsOf(g), buildOf(g)) - DIRECT.least) : before
  return before + spentSentBack(g.id, id)
}
/** How the remark begins that the site writes itself, when another version went live in the meantime. */
export const JOIN = 'Another version went live while this one waited. '

/** A finished version waits for its creator. Nothing new is built until then. */
export const isOpenLook = (gameId: string) => get(`SELECT 1 FROM tryouts WHERE game_id = ? AND status = 'open'`, gameId) !== undefined
/** Under this name stands which older version is on its way back, see go-back.ts. */
export const backKey = (gameId: string) => `version.back.${gameId}`
/** For so long after it was stopped, a job can still get the bill for its last question. The money it frees is not given to the next one before that. */
const LAST_BILL = 60_000
export const isBusy = (gameId: string, now = Date.now()) =>
  kvGet(backKey(gameId)) !== undefined || get(`SELECT 1 FROM jobs WHERE game_id = ? AND (status IN ('queued','running') OR (status = 'cancelled' AND started_at IS NOT NULL AND finished_at > ?))`, gameId, now - LAST_BILL) !== undefined

/** Returns the new job id, or null when this game already has a job. */
export function createJob(j: { gameId: string; kind: JobKind; milestone?: MilestoneId; instructions?: string; budget: number; card?: string; care?: Care; maker?: Builder }): string | null {
  const id = nanoid()
  // The unique index on active jobs decides, so two callers cannot both win.
  const r = run('INSERT OR IGNORE INTO jobs(id, game_id, kind, milestone, instructions, status, budget_usd, created_at, card, care, maker) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
    id, j.gameId, j.kind, j.milestone ?? null, j.instructions ?? null, 'queued', Math.floor(j.budget), Date.now(), j.card ?? null, j.care ?? null, j.maker ?? null)
  return r.changes === 1 ? id : null
}

/** The first version that the AI makes of a new coin. Until then its game is one of our starting games in the colours of the coin. */
const FIRST = "(kind = 'milestone' AND milestone = 'playable')"
/** In which order jobs are taken. Those with the same number go by their age. */
export const TURN = `CASE WHEN ${FIRST} THEN 0 WHEN kind = 'autofix' THEN 1 WHEN kind = 'request' THEN 2 ELSE 3 END`
/**
 * Takes one job. The first version of a new coin goes before everything, then fixes for broken games, then what creators asked for.
 * firsts: nothing but the first of these.
 */
export function claimJob(jobId?: string, firsts = false): JobRow | undefined {
  return tx(() => {
    const now = Date.now()
    const next = jobId
      ? get<{ id: string }>(`SELECT id FROM jobs WHERE id = ? AND status = 'queued'`, jobId)
      : get<{ id: string }>(`SELECT id FROM jobs WHERE status = 'queued' AND COALESCE(lease_until, 0) <= ? ${firsts ? `AND ${FIRST}` : ''}
          ORDER BY ${TURN}, created_at, rowid LIMIT 1`, now)
    if (!next) return undefined
    run(`UPDATE jobs SET status = 'running', attempt = attempt + 1, started_at = COALESCE(started_at, ?), lease_until = ? WHERE id = ?`, now, now + LEASE_MS, next.id)
    return jobById(next.id)
  })
}

/** False when the job is no longer ours to run. */
export const renewLease = (jobId: string) =>
  run(`UPDATE jobs SET lease_until = ? WHERE id = ? AND status = 'running'`, Date.now() + LEASE_MS, jobId).changes === 1

/** Puts a job back without counting it as a try. Its files and spending are kept. */
export function postpone(jobId: string, waitMs: number) {
  run(`UPDATE jobs SET status = 'queued', attempt = MAX(attempt - 1, 0), lease_until = ? WHERE id = ? AND status = 'running'`, Date.now() + waitMs, jobId)
}

/** Jobs whose worker died. After three crashes the job itself is the likely cause. */
export function requeueExpired(everything = false) {
  for (const j of all<JobRow>(`SELECT * FROM jobs WHERE status = 'running' AND (? OR COALESCE(lease_until, 0) < ?)`, everything ? 1 : 0, Date.now())) {
    if (j.attempt >= MAX_ATTEMPTS) failJob(j, 'The builder stopped unexpectedly three times.', 'The builder stopped unexpectedly.')
    else run(`UPDATE jobs SET status = 'queued', lease_until = NULL WHERE id = ? AND status = 'running'`, j.id)
  }
}

export const failedTries = (gameId: string, card: string) =>
  get<{ n: number }>(`SELECT COUNT(*) n FROM jobs WHERE game_id = ? AND ${cardIs(card)} = ? AND status = 'failed' AND COALESCE(error, '') <> ?`, gameId, card, MOVED)!.n

/** How many times this work waited because nobody could test it here, and since when. */
export interface Untested { since: number; times: number }
/** Under this name and the id of the job. */
export const UNTESTED = 'job.untested.'

/** Under this name stands which version a job began with, as long as its files are there. */
export const baseKey = (jobId: string) => `job.base.${jobId}`
/** Work on a milestone that ended because the version under it was taken down: the job with the files, and what was paid for them. */
export function carried(gameId: string, milestone: string): { job: string; base: number; spent: number } | null {
  const last = all<{ id: string; status: string; error: string | null; spent: number }>('SELECT id, status, error, spent_usd spent FROM jobs WHERE game_id = ? AND milestone = ? AND finished_at IS NOT NULL ORDER BY created_at DESC, rowid DESC', gameId, milestone)
  const end = last.findIndex((j) => j.status !== 'failed' || j.error !== MOVED)
  const moved = end < 0 ? last : last.slice(0, end)
  const base = moved[0] && kvGet<number>(baseKey(moved[0].id))
  if (!moved[0] || !base || !existsSync(jobDir(gameId, moved[0].id))) return null
  return { job: moved[0].id, base, spent: moved.reduce((s, j) => s + j.spent, 0) }
}

/**
 * The milestone whose version was taken down and waits for its one repair. The repair goes on with the files of that version,
 * so it has to come before anything else is published, or the whole milestone would be paid for again. When its creator has
 * left it out or paused the building, nothing waits for it: what players have right now is repaired all the same.
 */
export function openRepair(g: Pick<GameRow, 'id' | 'version_n' | 'settings'>): MilestoneId | null {
  const build = buildOf(g)
  if (build?.paused) return null
  return MILESTONES.find((m) => {
    if (m.id === 'upkeep' || build?.cards?.some((c) => c.id === m.id && c.skip) || isBuilt(g.id, m.id)) return false
    const lost = takenDown(g.id, m.id)
    return lost.length === 1 && lost[0]! > (g.version_n ?? 0) && failedTries(g.id, m.id) < MAX_ATTEMPTS
  })?.id ?? null
}

/** What the next try at a milestone may cost, and what has to be there before it starts. The scheduler and every page ask here. tried: it had a job before. */
export function stepPrice(g: Pick<GameRow, 'id' | 'version_n' | 'target_usd' | 'settings'>, id: MilestoneId, b: Budget = budget(g.id), tried = true, build = buildOf(g)): { budget: number; needs: number; missing: number; lost?: number } {
  const steps = stepsOf(g)
  // Pays for fixes and requests as they come, so it is only about what was earned.
  if (id === 'upkeep') {
    const needs = milestoneCost(g.target_usd, id), before = fullPlan(build, steps).filter((c) => !c.skip && !isOwn(c.id)).reduce((n, c) => n + mostOf(c, steps, build), 0)
    return { budget: 0, needs, missing: Math.max(0, before + needs - b.earned) }
  }
  const [lost] = tried ? takenDown(g.id, id) : []
  const facts = { ...NEW_CARD, repair: lost !== undefined && lost > (g.version_n ?? 0), carried: tried ? paidBefore(g, id) : 0 }
  return { ...priceOf(id, fullPlan(build, steps), steps, b, facts, LIMITS, build), ...(lost !== undefined && { lost }) }
}

/** Versions that finished this milestone or card and had to be taken down again, newest first. */
export const takenDown = (gameId: string, card: string) =>
  all<{ n: number }>(`SELECT v.n FROM versions v JOIN jobs j ON j.id = v.job_id WHERE j.game_id = ? AND j.${cardIs(card)} = ? AND v.status = 'rolled_back' ORDER BY v.n DESC`, gameId, card).map((v) => v.n)

/** The versions that the live one was made from. Going back leaves out what came after. Null: nobody ever went back, so it is all of them. */
function madeFrom(gameId: string): Set<number> | null {
  const back = new Map(all<{ n: number; t: number }>('SELECT n, back_to t FROM versions WHERE game_id = ? AND back_to IS NOT NULL', gameId).map((v) => [v.n, v.t]))
  if (!back.size) return null
  const line = new Set<number>()
  for (let n = get<{ n: number | null }>('SELECT version_n n FROM games WHERE id = ?', gameId)?.n ?? 0; n > 0; n = back.get(n) ?? n - 1) line.add(n)
  return line
}
/**
 * It is done when a build for it passed, was not taken down later, does not wait for its creator to look at it, and is still
 * in the game after somebody went back. The first own version counts as done in any case, because it cannot be left out.
 */
export function isBuilt(gameId: string, card: string): boolean {
  const passed = all<{ n: number | null }>(`SELECT (SELECT MAX(v.n) FROM versions v WHERE v.game_id = j.game_id AND v.job_id = j.id) n FROM jobs j WHERE j.game_id = ? AND j.${cardIs(card)} = ? AND j.status = 'passed'
    AND NOT EXISTS (SELECT 1 FROM versions v WHERE v.game_id = j.game_id AND v.job_id = j.id AND v.status = 'rolled_back')
    AND NOT EXISTS (SELECT 1 FROM tryouts t WHERE t.game_id = j.game_id AND t.job_id = j.id AND t.status = 'open')`, gameId, card)
  const line = passed.length && card !== 'playable' ? madeFrom(gameId) : null
  return line ? passed.some((v) => v.n === null || line.has(v.n)) : passed.length > 0
}

/** Ends a job without a new version. `reason` is a plain sentence, `error` is for the operator. */
export function failJob(job: JobRow, error: string, reason: string) {
  tx(() => {
    const ended = run(`UPDATE jobs SET status = 'failed', error = ?, finished_at = ?, lease_until = NULL WHERE id = ? AND status IN ('queued','running')`, error.slice(0, 1000), Date.now(), job.id)
    if (ended.changes !== 1) return
    const live = get<{ n: number | null }>('SELECT version_n n FROM games WHERE id = ?', job.game_id)?.n
    const kept = live ? `Version ${live} stays live.` : ''
    let part: string | null = null
    if (job.kind === 'autofix') {
      releaseBugs(job, jobBugs(job))
      addEvent(job.game_id, 'warn', 'fix_failed', `A bug fix did not work out. ${reason} ${kept}`.trim(), job.id)
    } else if (job.kind === 'request' && error !== MOVED && grownOf(job.game_id, job.card)) {
      addEvent(job.game_id, 'warn', 'request_failed', `The new part “${grownOf(job.game_id, job.card)!.title}” did not work out, so nobody gets it. ${reason} ${kept} Unspent budget is back in the game's fund.`, job.id)
    } else if (job.kind === 'request' && error !== MOVED && (part = partFailed(job, error, reason, live ?? null)) !== null) {
      addEvent(job.game_id, 'warn', 'request_failed', part, job.id, 900)
    } else if (job.kind === 'request' && job.card && error === MOVED) {
      addEvent(job.game_id, 'warn', 'build_waits', 'A change stopped, because another version is live now than the one it was built on. It starts again.', job.id)
    } else if (job.kind === 'request') {
      addEvent(job.game_id, 'warn', 'request_failed', `The requested change did not work out. ${reason} ${kept} Unspent budget is back in the game's fund.`, job.id)
    } else if (error === MOVED) {
      addEvent(job.game_id, 'warn', 'build_waits', `${milestoneName(job.milestone)} stopped, because another version is live now than the one it was built on. What it has so far is kept, and it goes on from there.`, job.id)
    } else {
      const left = MAX_ATTEMPTS - failedTries(job.game_id, job.milestone ?? '')
      const game = get<GameRow>('SELECT * FROM games WHERE id = ?', job.game_id)
      const missing = game && job.milestone ? stepPrice(game, job.milestone as MilestoneId).missing : 0
      const again = missing > 0 ? `It tries again when $${(Math.ceil(missing / 10_000) / 100).toFixed(2)} more in trading fees has come in` : 'It will try again'
      const next = left > 0 ? `${again}, ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'That was the last try, so building moves on to the next milestone.'
      addEvent(job.game_id, left > 0 ? 'warn' : 'bad', 'build_failed', `${milestoneName(job.milestone)} did not pass. ${reason} ${kept} ${next}`, job.id)
    }
  })
}

/** Bugs a job did not fix go back in line, and are dropped after three tries. */
export function releaseBugs(job: JobRow, ids: string[]) {
  for (const id of ids) {
    const bug = get<{ message: string; attempts: number }>(`SELECT message, attempts FROM bugs WHERE id = ? AND game_id = ? AND status = 'fixing'`, id, job.game_id)
    if (!bug) continue
    const attempts = bug.attempts + 1
    const drop = attempts >= MAX_ATTEMPTS
    run('UPDATE bugs SET attempts = ?, status = ? WHERE id = ?', attempts, drop ? 'ignored' : 'open', id)
    // Reports are typed by strangers, so only plain sentences reach the public feed.
    const label = drop ? publicText(bug.message, 160) : null
    if (drop) addEvent(job.game_id, 'warn', 'bug_ignored', `Gave up on a bug after ${MAX_ATTEMPTS} tries${label ? `: ${label}` : '.'}`, job.id)
  }
}
