import type { Building, BuildGame, BuildLine, BuildPicture, DoneBuild, LiveBuild, NextBuild } from '../building'
import { partText, STEP_TEXT } from '../step-text'
import type { JobKind, MilestoneId } from '../types'
import { atWork, type AtWork } from './ai/at-work'
import { grownOf } from './ai/grown'
import { inLine } from './ai/in-line'
import { TURN } from './ai/jobs'
import { buildingLine, partInPublic, partOf } from './ai/missing-part'
import { isPlainFile } from './ai/plain-picture'
import { aiPaused } from './ai/openrouter'
import { versionFile } from './ai/versions'
import { all, type GameRow } from './db'
import { env } from './env'
import { coverOf } from './games'
import { stopped } from './stops'

// What the AI builds at this moment and what it has just finished, from jobs, versions and events. Only reads.
//
// Everybody may see this, so no sentence of anybody else goes through here. An event that somebody has worded, like what the
// AI says about its work or what a creator asked for, is left out, and so are the notes of a version, budgets and costs.

const LINES = 8, NEXT = 8, DONE = 12
/** One busy game must not fill the list. Its own page has the whole story. */
const EACH = 3

type Shown = Pick<GameRow, 'id' | 'slug' | 'mint' | 'name' | 'symbol' | 'logo' | 'cover' | 'version_n'>
interface Work { job: string; kind: JobKind; milestone: MilestoneId | null; status: 'queued' | 'running'; card: string | null; started: number | null; made: number }
const GAME = 'g.id, g.slug, g.mint, g.name, g.symbol, g.logo, g.cover, g.version_n'
/** The same coins that can be found on the site. */
const PUBLIC = `g.status = 'live' AND g.off_at IS NULL AND g.mint IS NOT NULL`
const WORK = 'j.id job, j.kind, j.milestone, j.status, j.card, j.started_at started, j.created_at made'

const gameOf = (r: Shown): BuildGame => ({ slug: r.slug, mint: r.mint!, name: r.name, symbol: r.symbol, logo: r.logo, cover: coverOf(r) })
const picture = (gameId: string, n: number | null): BuildPicture | null => (n !== null && versionFile(gameId, n, 'screenshot.jpg') ? { n, src: `/api/play/${gameId}/${n}/screenshot.jpg` } : null)

function whatOf(r: Pick<Work, 'kind' | 'milestone' | 'card'> & { id: string }): string {
  if (r.kind === 'autofix') return 'A repair of something that players or our test player ran into.'
  const part = r.kind === 'request' ? partOf(r.id, r.card) : null
  if (part) return `Something its creator asked for and no finished part does: ${partInPublic(part)}.`
  if (r.kind === 'request') return grownOf(r.id, r.card) ? 'A new part of its world that the AI thought of.' : 'A change that its creator asked for.'
  return r.milestone ? STEP_TEXT[r.milestone] : 'The next part of the game.'
}

// ---- What happened in a build -------------------------------------------------------------

/** What our own program writes while a test has to wait. Compared as a whole, so nothing that somebody else worded can pass. */
const WAITS = new Set([
  'The new build waits for its test. Another game is being tested right now.',
  'The new build is being played on a slow machine. This can take a few minutes.',
  'The server is busy right now, so testing the new build takes longer.',
  'The server is too busy to test the new build right now. It tries again in a few minutes. Nothing is lost.',
])
/** The builder without an AI only says fixed sentences. With a real one nothing that begins like this is shown. */
const isDemo = (text: string) => env().AI_MODE === 'demo' && /^Demo builder: [a-z ,]{3,80}\.$/.test(text)

function told(s: AtWork, before: AtWork | undefined, r: Work, gameId: string): Pick<BuildLine, 'tone' | 'text'> | null {
  const part = r.kind === 'request' ? partOf(gameId, r.card) : null
  if (part && s.held === undefined) {
    // A name that a model has written is not shown to everybody.
    if (s.step === 'write') return { tone: 'info', text: buildingLine(part.ours ? part : { ours: 'x', name: partInPublic(part) }) }
    if (s.step === 'test') return { tone: 'info', text: `Testing ${partInPublic(part)}.` }
  }
  switch (s.step) {
    case 'read': return { tone: 'info', text: before ? 'It goes on where it stopped.' : 'The AI reads the game as it is now.' }
    case 'test': return { tone: 'info', text: 'A new build is there, and our test player plays it.' }
    case 'live': return { tone: 'good', text: 'The work is done. The new version gets ready for players.' }
    case 'write':
      if (s.held === true) return { tone: 'good', text: 'The build held in the test.' }
      if (s.held === false) return { tone: 'bad', text: 'The test found a problem. The AI goes back to work on it.' }
      return { tone: 'info', text: r.kind === 'autofix' ? 'It starts with the repair.' : r.kind === 'request' ? 'It starts with the change.' : `It starts to work on ${partText(r.milestone)}.` }
  }
}

function linesOf(gameId: string, r: Work): BuildLine[] {
  const { first, steps } = atWork(r.job)
  const ours = steps.flatMap((s, i): BuildLine[] => {
    const t = told(s, steps[i - 1] ?? (first ? s : undefined), r, gameId)
    // Numbers below zero, so they never meet the number of an event.
    return t ? [{ id: -(first + i + 1), at: s.at, ...t }] : []
  })
  const others = all<{ id: number; ts: number; message: string }>(`SELECT id, ts, message FROM events WHERE game_id = ? AND job_id = ? AND type = 'progress' ORDER BY id DESC LIMIT 60`, gameId, r.job)
    .filter((e) => WAITS.has(e.message) || isDemo(e.message)).map((e): BuildLine => ({ id: e.id, at: e.ts, tone: 'info', text: e.message }))
  return [...ours, ...others].sort((a, b) => a.at - b.at).slice(-LINES)
}

/** The worker says every few seconds that it is still at it. One that was stopped in the middle says nothing, and its build goes on later. */
const AT_IT = `j.status = 'running' AND COALESCE(j.lease_until, 9e15) > ?`

// ---- The page -------------------------------------------------------------------------------

function running(): LiveBuild[] {
  return all<Shown & Work>(`SELECT ${GAME}, ${WORK} FROM jobs j JOIN games g ON g.id = j.game_id WHERE ${AT_IT} AND ${PUBLIC} ORDER BY j.started_at DESC, j.rowid DESC`, Date.now()).map((r) => ({
    id: r.job, game: gameOf(r), kind: r.kind, milestone: r.milestone, what: whatOf(r), startedAt: r.started ?? r.made,
    // Another kind of work: what a change usually takes says nothing about it.
    takes: r.kind === 'request' && partOf(r.id, r.card) ? null : inLine({ id: r.job, kind: r.kind, milestone: r.milestone, status: r.status }).takes,
    step: atWork(r.job).steps.at(-1)?.step ?? 'read', lines: linesOf(r.id, r), before: picture(r.id, r.version_n),
  }))
}

function waiting(): NextBuild[] {
  return all<Shown & Work>(`SELECT ${GAME}, ${WORK} FROM jobs j JOIN games g ON g.id = j.game_id WHERE j.status IN ('queued','running') AND NOT (${AT_IT}) AND ${PUBLIC} ORDER BY j.status = 'running' DESC, ${TURN}, j.created_at, j.rowid LIMIT ${NEXT}`, Date.now()).map((r) => {
    const { ahead, starts } = inLine({ id: r.job, kind: r.kind, milestone: r.milestone, status: r.status })
    return { id: r.job, game: gameOf(r), what: whatOf(r), ahead, starts: r.status === 'running' ? null : starts }
  })
}

function finished(): DoneBuild[] {
  // From the newest row back, so it does not matter how many versions there are. One that a creator put back was not built, and
  // one that was taken down is nothing to show.
  const rows = all<Shown & Work & { n: number; at: number; took: number | null; old: number | null }>(
    `SELECT ${GAME}, ${WORK}, v.n, v.created_at at, (j.finished_at - j.started_at) / 1000 took,
       (SELECT MAX(p.n) FROM versions p WHERE p.game_id = v.game_id AND p.n < v.n AND p.status IN ('live','archived')) old
     FROM (SELECT rowid r, * FROM versions WHERE job_id IS NOT NULL AND status IN ('live','archived') ORDER BY rowid DESC LIMIT 200) v
     JOIN jobs j ON j.id = v.job_id JOIN games g ON g.id = v.game_id WHERE ${PUBLIC} ORDER BY v.r DESC`)
  const count = new Map<string, number>()
  return rows.filter((r) => { const n = (count.get(r.id) ?? 0) + 1; count.set(r.id, n); return n <= EACH }).slice(0, DONE).map((r) => ({
    id: `${r.job}-${r.n}`, game: gameOf(r), kind: r.kind, milestone: r.milestone, what: whatOf(r), at: r.at, took: r.took !== null && r.took > 0 ? Math.round(r.took) : null,
    before: picture(r.id, r.old), after: picture(r.id, r.n),
  }))
}

/** Without a picture that shows only a wall. Then the cover stands there, or the picture after it alone. */
async function good(gameId: string, p: BuildPicture | null): Promise<BuildPicture | null> {
  const file = p && versionFile(gameId, p.n, 'screenshot.jpg')
  return file && !(await isPlainFile(file)) ? p : null
}

export async function buildingNow(): Promise<Building> {
  const id = (p: BuildPicture | null) => p?.src.split('/')[3] ?? ''
  const [now, done] = await Promise.all([
    Promise.all(running().map(async (b) => ({ ...b, before: await good(id(b.before), b.before) }))),
    Promise.all(finished().map(async (d) => ({ ...d, before: await good(id(d.before), d.before), after: await good(id(d.after), d.after) }))),
  ])
  return { now, next: waiting(), done, paused: stopped('building') || aiPaused() !== null }
}
