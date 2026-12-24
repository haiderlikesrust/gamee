import { existsSync } from 'node:fs'
import { nanoid } from 'nanoid'
import { MILESTONES, USD, type JobKind, type MilestoneId } from '../../types'
import { addEvent, all, get, kvGet, run, tx, type GameRow, type JobRow } from '../db'
import { budget, milestoneCost, milestoneThreshold, type Budget } from '../ledger'
import { publicText } from './tools'
import { jobDir } from './versions'

// Life of a job: queued -> running (held by a lease) -> passed | failed.
// Money is reserved while a job is queued or running and freed when it ends.

export const LEASE_MS = 90_000
export const MAX_ATTEMPTS = 3
/** A smaller job could pay for reading the game, but not for changing it. tests/builder-cost.test.ts does the sum. */
export const MIN_JOB_USD = 250_000

/** Most that a bug fix or a repair may cost. */
export const FIX_BUDGET = 3 * USD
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

/** Returns the new job id, or null when this game already has a job. */
export function createJob(j: { gameId: string; kind: JobKind; milestone?: MilestoneId; instructions?: string; budget: number }): string | null {
  const id = nanoid()
  // The unique index on active jobs decides, so two callers cannot both win.
  const r = run('INSERT OR IGNORE INTO jobs(id, game_id, kind, milestone, instructions, status, budget_usd, created_at) VALUES(?,?,?,?,?,?,?,?)',
    id, j.gameId, j.kind, j.milestone ?? null, j.instructions ?? null, 'queued', Math.floor(j.budget), Date.now())
  return r.changes === 1 ? id : null
}

/** Takes one job. Fixes for broken games go first, then what creators asked for. */
export function claimJob(jobId?: string): JobRow | undefined {
  return tx(() => {
    const now = Date.now()
    const next = jobId
      ? get<{ id: string }>(`SELECT id FROM jobs WHERE id = ? AND status = 'queued'`, jobId)
      : get<{ id: string }>(`SELECT id FROM jobs WHERE status = 'queued' AND COALESCE(lease_until, 0) <= ?
          ORDER BY CASE kind WHEN 'autofix' THEN 0 WHEN 'request' THEN 1 ELSE 2 END, created_at LIMIT 1`, now)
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

export const failedTries = (gameId: string, milestone: string) =>
  get<{ n: number }>(`SELECT COUNT(*) n FROM jobs WHERE game_id = ? AND milestone = ? AND status = 'failed' AND COALESCE(error, '') <> ?`, gameId, milestone, MOVED)!.n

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
 * so it has to come before anything else is published, or the whole milestone would be paid for again.
 */
export function openRepair(g: Pick<GameRow, 'id' | 'version_n'>): MilestoneId | null {
  return MILESTONES.find((m) => {
    if (m.id === 'upkeep' || isBuilt(g.id, m.id)) return false
    const lost = takenDown(g.id, m.id)
    return lost.length === 1 && lost[0]! > (g.version_n ?? 0) && failedTries(g.id, m.id) < MAX_ATTEMPTS
  })?.id ?? null
}

/** What the next try at a milestone may cost, and what has to be there before it starts. The scheduler and every page ask here. tried: it had a job before. */
export function stepPrice(g: Pick<GameRow, 'id' | 'version_n' | 'target_usd'>, id: MilestoneId, b: Budget = budget(g.id), tried = true): { budget: number; needs: number; missing: number; lost?: number } {
  const cost = milestoneCost(g.target_usd, id)
  // Pays for fixes and requests as they come, so it is only about what was earned.
  if (id === 'upkeep') return { budget: 0, needs: cost, missing: Math.max(0, milestoneThreshold(g.target_usd, id) - b.earned) }
  const [lost] = tried ? takenDown(g.id, id) : []
  const price = (most: number, needs: number, threshold = 0) => ({ budget: Math.min(most, Math.max(b.available, 0)), needs, missing: Math.max(0, needs - b.available, threshold - b.earned), ...(lost !== undefined && { lost }) })
  // The files are still there, so this is a repair and not a second build.
  if (lost !== undefined && lost > (g.version_n ?? 0)) return price(Math.min(cost, FIX_BUDGET), Math.min(cost, MIN_JOB_USD))
  // The starter credit pays for this one, so it runs with whatever is there.
  if (id === 'playable') return price(cost, MIN_JOB_USD)
  const rest = Math.max(cost - ((tried && carried(g.id, id)?.spent) || 0), Math.min(cost, MIN_JOB_USD))
  return price(rest, rest, milestoneThreshold(g.target_usd, id))
}

/** Versions that finished this milestone and had to be taken down again, newest first. */
export const takenDown = (gameId: string, milestone: string) =>
  all<{ n: number }>(`SELECT v.n FROM versions v JOIN jobs j ON j.id = v.job_id WHERE j.game_id = ? AND j.milestone = ? AND v.status = 'rolled_back' ORDER BY v.n DESC`, gameId, milestone).map((v) => v.n)

/** A milestone is done when a build for it passed and was not taken down later. */
export const isBuilt = (gameId: string, milestone: string) =>
  get(`SELECT 1 FROM jobs j WHERE j.game_id = ? AND j.milestone = ? AND j.status = 'passed'
    AND NOT EXISTS (SELECT 1 FROM versions v WHERE v.game_id = j.game_id AND v.job_id = j.id AND v.status = 'rolled_back')`, gameId, milestone) !== undefined

/** Ends a job without a new version. `reason` is a plain sentence, `error` is for the operator. */
export function failJob(job: JobRow, error: string, reason: string) {
  tx(() => {
    const ended = run(`UPDATE jobs SET status = 'failed', error = ?, finished_at = ?, lease_until = NULL WHERE id = ? AND status IN ('queued','running')`, error.slice(0, 1000), Date.now(), job.id)
    if (ended.changes !== 1) return
    const live = get<{ n: number | null }>('SELECT version_n n FROM games WHERE id = ?', job.game_id)?.n
    const kept = live ? `Version ${live} stays live.` : ''
    if (job.kind === 'autofix') {
      releaseBugs(job, jobBugs(job))
      addEvent(job.game_id, 'warn', 'fix_failed', `A bug fix did not work out. ${reason} ${kept}`.trim(), job.id)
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
