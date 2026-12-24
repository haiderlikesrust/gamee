import type { InLine } from '../../in-line'
import { all, get, kvGet, kvSet, type JobRow } from '../db'
import { TURN } from './jobs'
import { aiPaused } from './openrouter'

// The place of a job in the line, and when its turn comes. Every number is one of the last builds of this server, with
// the time they waited for a test browser, so it goes up by itself when many come at once.

/** Written by the worker: how many builds it makes at once, and how many of those can be something else than a first version. */
const KEY = 'builds.at-once'
interface AtOnce { all: number; others: number }
let told = ''
export function noteAtOnce(n: AtOnce) { const now = JSON.stringify(n); if (now !== told) kvSet(KEY, n); told = now }

/** Fewer of them say nothing. */
const ENOUGH = 3
const LAST = 20
const FRESH_MS = 15_000
const kept = new Map<string, { at: number; seconds: number | null }>()

const kindOf = (j: Pick<JobRow, 'kind' | 'milestone'>) => (j.milestone === 'playable' ? 'first' : j.kind)
/** The middle one of the last builds of this kind that worked out, from the moment the AI began until it was done, with every wait in between. */
function usually(kind: string): number | null {
  const known = kept.get(kind)
  if (known && Date.now() - known.at < FRESH_MS) return known.seconds
  const [where, ...args] = kind === 'first' ? [`milestone = 'playable'`] : [`kind = ? AND COALESCE(milestone, '') <> 'playable'`, kind]
  const took = all<{ s: number }>(`SELECT (finished_at - started_at) / 1000.0 s FROM jobs WHERE status = 'passed' AND finished_at > started_at AND ${where} ORDER BY created_at DESC LIMIT ${LAST}`, ...args).map((r) => r.s).sort((a, b) => a - b)
  const seconds = took.length >= ENOUGH ? took[Math.floor(took.length / 2)]! : null
  kept.set(kind, { at: Date.now(), seconds })
  return seconds
}
export const forgetUsual = () => kept.clear()

export function inLine(j: Pick<JobRow, 'id' | 'kind' | 'milestone' | 'status'>): InLine {
  const takes = usually(kindOf(j))
  if (j.status !== 'queued') return { ahead: 0, starts: 0, takes }
  const mine = get<{ t: number; at: number; r: number; until: number | null }>(`SELECT ${TURN} t, created_at at, rowid r, lease_until until FROM jobs WHERE id = ?`, j.id), now = Date.now()
  if (!mine) return { ahead: 0, starts: null, takes }
  // Whatever is taken before it. Work that rests for some minutes is not in the line.
  const before = all<{ kind: JobRow['kind']; milestone: JobRow['milestone']; n: number }>(`SELECT kind, milestone, COUNT(*) n FROM jobs WHERE status = 'queued' AND COALESCE(lease_until, 0) <= ? AND id <> ? AND (${TURN}, created_at, rowid) < (?, ?, ?) GROUP BY kind, milestone`, now, j.id, mine.t, mine.at, mine.r)
  const ahead = before.reduce((n, b) => n + b.n, 0), rests = Math.max(0, (mine.until ?? 0) - now) / 1000
  const most = kvGet<AtOnce>(KEY), lease = kvGet<{ until: number }>('worker.lease')
  // Nobody is at work, so nobody can say when it goes on. The page has words of its own for that.
  if (!most || !lease || lease.until < now || aiPaused()) return { ahead, starts: null, takes }
  const first = kindOf(j) === 'first', running = all<{ kind: JobRow['kind']; milestone: JobRow['milestone']; started_at: number | null }>(`SELECT kind, milestone, started_at FROM jobs WHERE status = 'running'`)
  const others = running.filter((r) => kindOf(r) !== 'first').length
  const free = first ? most.all - running.length : Math.min(most.all - running.length, most.others - others)
  if (free > ahead) return { ahead, starts: rests, takes }
  // One place is free again every (time of one build / places). The builds that run now are half done in the middle.
  let work = 0
  for (const b of [...before, ...running.map((r) => ({ ...r, n: 0.5 }))]) {
    const each = usually(kindOf(b)) ?? takes
    if (each === null) return { ahead, starts: null, takes }
    work += each * b.n
  }
  return { ahead, starts: Math.max(rests, work / (first ? most.all : most.others)), takes }
}
