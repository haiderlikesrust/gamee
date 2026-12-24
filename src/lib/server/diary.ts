import { canUndo, type Build, type DiaryLine } from '../director'
import type { DiaryEntry, DiaryView } from '../plan-view'
import { all, get, run, type DiaryRow, type GameRow, type JobRow } from './db'
import { milestoneName } from './ai/jobs'
import { DAY } from './rate'

// Everything that happened to a game, with every dollar the AI has cost. What people decide is written down here. What the
// AI did stands in the jobs, the versions and the books already, so it is read from there and never written twice.

const plan = (b: Build | undefined) => JSON.stringify(b ?? {})
const short = (t: string) => (t.length > 80 ? `${t.slice(0, 77)}...` : t)

/** One line. With the plan before and after it, so that it can be taken back as long as nothing was built on it. */
export function note(gameId: string, who: DiaryRow['who'], what: string, change?: { before: Build | undefined; after: Build | undefined }, now = Date.now()): void {
  run('INSERT INTO diary(game_id, ts, who, what, before, after) VALUES(?,?,?,?,?,?)', gameId, now, who, what.slice(0, 500), change ? plan(change.before) : null, change ? plan(change.after) : null)
}

export const lineOf = (d: DiaryRow): DiaryLine => ({ at: d.ts, who: d.who, what: d.what, ...(d.before !== null && d.after !== null && { undo: { before: JSON.parse(d.before) as Build, after: JSON.parse(d.after) as Build } }) })
/** The newest change of the plan, when it can still be taken back. */
export function lastChange(gameId: string, build: Build | undefined): DiaryRow | null {
  const d = get<DiaryRow>('SELECT * FROM diary WHERE game_id = ? AND after IS NOT NULL ORDER BY id DESC LIMIT 1', gameId)
  return d && canUndo(lineOf(d), build) ? d : null
}

type Worked = JobRow & { at: number; n: number | null; look: string | null }
function worked(j: Worked): string {
  const name = j.kind === 'request' ? short(j.instructions ?? 'A change') : j.kind === 'autofix' ? '' : milestoneName(j.milestone)
  if (j.kind === 'autofix') return j.status === 'passed' ? 'Repaired what was found.' : j.status === 'failed' ? 'A repair did not work out.' : 'Works on a repair.'
  switch (j.status) {
    case 'passed': return j.look === 'open' ? `Ready for you: ${name}` : `Built: ${name}`
    case 'failed': return `Did not work out: ${name}`
    case 'cancelled': return j.look === 'back' ? `Built, and you sent it back: ${name}` : j.look === 'gone' ? `Built, and ${j.error ? 'lost with the old server' : 'you threw it away'}: ${name}` : `Worked on it until you stopped it: ${name}`
    default: return `Works on it: ${name}`
  }
}
const COVER = 'cover picture%'
const spent = (gameId: string, where: string, ...args: (string | number)[]) => get<{ s: number }>(`SELECT COALESCE(-SUM(usd), 0) s FROM ledger WHERE game_id = ? AND account = 'ops' AND usd < 0 AND ${where}`, gameId, ...args)!.s

/** The newest lines, or those before a moment. Together, all of them hold every dollar in the books. */
export function diaryView(row: GameRow, build: Build | undefined, before = Number.MAX_SAFE_INTEGER, most = 60, now = Date.now()): DiaryView {
  const undo = lastChange(row.id, build)?.id
  const mine = all<DiaryRow>('SELECT * FROM diary WHERE game_id = ? AND ts < ? ORDER BY ts DESC, id DESC LIMIT ?', row.id, before, most + 1)
    .map((d): DiaryEntry => ({ key: `d${d.id}`, at: d.ts, who: d.who, what: d.what, ...(d.id === undo && { undo: d.id }) }))
  const jobs = all<Worked>(`SELECT * FROM (SELECT j.*, COALESCE(j.finished_at, j.started_at, j.created_at) at, v.n, t.status look FROM jobs j LEFT JOIN versions v ON v.game_id = j.game_id AND v.job_id = j.id
      LEFT JOIN tryouts t ON t.game_id = j.game_id AND t.job_id = j.id WHERE j.game_id = ? AND (j.spent_usd > 0 OR j.status <> 'queued')) WHERE at < ? ORDER BY at DESC, id LIMIT ?`, row.id, before, most + 1)
    .map((j): DiaryEntry => ({ key: `j${j.id}`, at: j.at, who: 'ai', what: worked(j), ...(j.spent_usd > 0 && { cost: j.spent_usd }), ...(j.n !== null && { version: j.n }) }))
  const covers = all<{ id: number; at: number; cost: number }>(`SELECT id, created_at at, -usd cost FROM ledger WHERE game_id = ? AND account = 'ops' AND usd < 0 AND note LIKE '${COVER}' AND created_at < ? ORDER BY created_at DESC, id DESC LIMIT ?`, row.id, before, most + 1)
    .map((c): DiaryEntry => ({ key: `l${c.id}`, at: c.at, who: 'ai', what: 'Painted the cover picture.', cost: c.cost }))
  const back = all<{ id: number; at: number; what: string }>(`SELECT id, ts at, message what FROM events WHERE game_id = ? AND type = 'rollback' AND ts < ? ORDER BY id DESC LIMIT ?`, row.id, before, most + 1)
    .map((e): DiaryEntry => ({ key: `e${e.id}`, at: e.at, who: 'site', what: e.what }))
  const lines = [...mine, ...jobs, ...covers, ...back].sort((a, b) => b.at - a.at)
  // What happened in the same moment stays on one page, or the next one could not say where it begins.
  const cut = lines[most]?.at, later = cut === undefined ? lines : lines.filter((l) => l.at > cut), page = later.length ? later : lines.slice(0, most)
  const everything = spent(row.id, '1 = 1'), more = cut === undefined ? null : later.length ? cut + 1 : cut
  if (more === null) {
    // Work from before our records were lost, for example. It stands at the end, so that the sum is always the one of the books.
    const other = everything - spent(row.id, `note LIKE '${COVER}'`) - get<{ s: number }>('SELECT COALESCE(SUM(spent_usd), 0) s FROM jobs WHERE game_id = ?', row.id)!.s
    if (other > 0) page.push({ key: 'other', at: row.launched_at ?? row.created_at, who: 'ai', what: 'Other work of the AI.', cost: other })
  }
  return { lines: page, more, week: spent(row.id, 'created_at > ?', now - 7 * DAY), all: everything }
}
