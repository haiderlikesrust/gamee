import type { Contest, ScoreRow } from '../types'
import { all, type GameRow } from './db'
import { economyOf } from './lookup'
import { DAY } from './rate'

// Who played best in a stretch of time. The boards on the page and the winners of a round come from the same query.

export interface Board extends Partial<Pick<Contest, 'measure' | 'boosts' | 'minScore'>> {
  from: number
  to: number
  /** Only runs that were played for this event. It can change the game, so one that started before it does not count. */
  event?: string
}

/** Best first. Whoever got there first wins a tie. A total was reached with its last run. */
export function ranking(row: GameRow, b: Board, limit: number): ScoreRow[] {
  // Where boosts count, those of wallets that the creator picked by hand still do not: they would choose who wins.
  const points = b.boosts === undefined ? 'r.score' : b.boosts ? 'COALESCE(r.fair, r.score)' : 'COALESCE(r.plain, r.score)'
  const runs = `FROM runs r JOIN sessions s ON s.id = r.session_id
    WHERE r.game_id = ? AND r.accepted = 1 AND r.wallet IS NOT NULL AND ${points} > 0 AND r.ended_at >= ? AND r.ended_at < ?${b.event ? ' AND r.round_id = ?' : ''}`
  const each = b.measure === 'total'
    // SQLite takes the tier from the run with the highest ended_at.
    ? `SELECT r.wallet, SUM(${points}) score, s.tier, MAX(r.ended_at) ts ${runs} GROUP BY r.wallet`
    : `SELECT wallet, score, tier, ts FROM (
         SELECT r.wallet, ${points} score, s.tier, r.ended_at ts, ROW_NUMBER() OVER (PARTITION BY r.wallet ORDER BY ${points} DESC, r.ended_at) best ${runs}
       ) WHERE best = 1`
  const names = new Map(economyOf(row).tiers.map((t) => [t.id, t.name]))
  return all<{ wallet: string; score: number; tier: string | null; ts: number; badge: string | null }>(
    `SELECT b.*, (SELECT what FROM gifts g WHERE g.game_id = ? AND g.wallet = b.wallet AND g.kind = 'badge' ORDER BY g.id DESC LIMIT 1) badge
     FROM (${each}) b WHERE score >= ? ORDER BY score DESC, ts LIMIT ?`,
    row.id, row.id, b.from, b.to, ...(b.event ? [b.event] : []), b.minScore ?? 0, limit)
    .map((r) => ({ wallet: r.wallet, score: r.score, tier: names.get(r.tier ?? '') ?? r.tier ?? '', ts: r.ts, ...(r.badge ? { badge: r.badge } : {}) }))
}

/** The scores of one UTC day the way players saw them, boosts included. */
export const leaderboard = (row: GameRow, day: number, limit: number): ScoreRow[] => ranking(row, { from: day, to: day + DAY }, limit)
