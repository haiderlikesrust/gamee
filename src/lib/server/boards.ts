import { COUNTS, ROOM_WAYS, type Counts } from '../rooms'
import type { Contest, ScoreRow } from '../types'
import { all, get, type GameRow } from './db'
import { economyOf } from './lookup'
import { DAY } from './rate'

// Who played best in a stretch of time. The boards on the page and the winners of a round come from the same query. A run
// alone that did not come out the same on our side, or that nobody could play again, stands on none of them: see fair/places.ts.

export interface Board extends Partial<Pick<Contest, 'measure' | 'boosts' | 'minScore'>> {
  from: number
  to: number
  /** Only runs that were played for this event. It can change the game, so one that started before it does not count. */
  event?: string
  /** Only runs alone, as a team or against each other. Left out: all of them. */
  counts?: readonly Counts[]
  /** The round it belongs to. Runs that we did not get to in time have no place in that round. */
  round?: string
  /**
   * Which runs stand on it. Left out: those that can have a place. asked: also those of a wallet of which only runs that came
   * out the same count, because one of them may. all: also those that are out, to see what they would have won.
   */
  runs?: 'asked' | 'all'
}

/** A session is for runs alone or for matches, and the match says which way it was. The words come from ROOM_WAYS, never from a player. */
function played(counts: Board['counts']): string {
  if (!counts || COUNTS.every((c) => counts.includes(c))) return ''
  const ways = ROOM_WAYS.filter((w) => counts.includes(w)), alone = counts.includes('alone') ? ['s.room = 0'] : []
  return ` AND (${[...alone, ...(ways.length ? [`(SELECT m.way FROM seats q JOIN matches m ON m.id = q.match_id WHERE q.run_id = r.id) IN (${ways.map((w) => `'${w}'`).join(',')})`] : [])].join(' OR ') || '0'})`
}

/**
 * What a run is worth in a contest. Where boosts count, those of wallets that the creator picked by hand still do not: they would
 * choose who wins. fair/runs.ts asks here too, so what wins and what is played again before the payment are never two things.
 */
export const pointsOf = (boosts: boolean | undefined) => (boosts === undefined ? 'r.score' : boosts ? 'COALESCE(r.fair, r.score)' : 'COALESCE(r.plain, r.score)')

/** So many runs of a wallet may fall out of a round. From then on only those count that came out the same, or one wallet could keep us busy with one odd run after the other. */
export const FALLS = 3
/** Of these wallets only runs count that came out the same. Its values are the game, from and to. In a sum one changed or missing tape is enough, because nobody plays all of its runs again. */
const BURNT = (sum: boolean) => `SELECT x.wallet FROM fair_runs x JOIN runs y ON y.id = x.run_id WHERE x.game_id = ? AND x.out IS NOT NULL AND y.ended_at >= ? AND y.ended_at < ?
  GROUP BY x.wallet HAVING SUM(x.out <> 'lost') >= ${FALLS}${sum ? ` OR MAX(x.out IN ('lie','none')) = 1` : ''}`

/** What a run brings on a board, and which runs stand on it. values: for `where`, in its order. */
function runsOf(game: Pick<GameRow, 'id'>, b: Board) {
  // Who has beaten whom is written down with its points: once a day over the same person, however many wallets he has. See lib/matches.ts.
  const beaten = b.measure === 'beaten', points = beaten ? 'x.points' : pointsOf(b.boosts)
  const from = `FROM runs r JOIN sessions s ON s.id = r.session_id LEFT JOIN fair_runs f ON f.run_id = r.id${beaten ? ' JOIN beats x ON x.run_id = r.id' : ''}`
  const values: (string | number)[] = [game.id, b.from, b.to]
  let where = `r.game_id = ? AND r.accepted = 1 AND r.wallet IS NOT NULL AND ${points} > 0 AND r.ended_at >= ? AND r.ended_at < ?`
  // A run from before coins could be won in this game wins none, also when it ends after that.
  if (b.round) { where += ' AND r.started_at >= COALESCE((SELECT prizes_at FROM games WHERE id = ?), 0)'; values.push(game.id) }
  if (b.event) { where += ' AND r.round_id = ?'; values.push(b.event) }
  where += played(b.counts)
  // A run with others has no line in fair_runs. The rooms program has judged it, so nothing here takes it away.
  if (b.runs !== 'all' && !beaten) {
    where += ' AND f.out IS NULL'
    if (b.round) { where += ' AND NOT EXISTS (SELECT 1 FROM fair_late l WHERE l.round_id = ? AND l.run_id = r.id)'; values.push(b.round) }
    if (b.runs !== 'asked') { where += ` AND (f.run_id IS NULL OR f.again = 'same' OR r.wallet NOT IN (${BURNT(b.measure === 'total')}))`; values.push(game.id, b.from, b.to) }
  }
  return { points, from, where, values }
}

/** The runs a wallet has its place on a board with, the best one first: one, or all of them where they are added up. */
export function runsBehind(game: Pick<GameRow, 'id'>, b: Board, wallet: string): { id: string; at: number }[] {
  const { points, from, where, values } = runsOf(game, b)
  return all<{ id: string; at: number }>(`SELECT r.id, r.started_at at ${from} WHERE ${where} AND r.wallet = ? GROUP BY r.id ORDER BY SUM(${points}) DESC, r.ended_at LIMIT ?`, ...values, wallet, b.measure === 'total' || b.measure === 'beaten' ? 5000 : 1)
}
/** The points of a wallet on a board that adds them up. */
export function totalOf(game: Pick<GameRow, 'id'>, b: Board, wallet: string): number {
  const { points, from, where, values } = runsOf(game, b)
  return get<{ n: number }>(`SELECT COALESCE(SUM(${points}), 0) n ${from} WHERE ${where} AND r.wallet = ?`, ...values, wallet)!.n
}
/** The run of a wallet in the best match of a team that it has a place with. */
export function runInTeam(game: Pick<GameRow, 'id'>, b: Board, wallet: string): { id: string; at: number } | undefined {
  const { points, from, where, values } = runsOf(game, { ...b, counts: undefined })
  return get<{ id: string; at: number }>(
    `SELECT mine.id, mine.started_at at FROM runs mine JOIN seats h ON h.run_id = mine.id JOIN (
       SELECT m.id, SUM(${points}) total, MAX(r.ended_at) ts, m.began_at, m.ended_at ${from} JOIN seats q ON q.run_id = r.id JOIN matches m ON m.id = q.match_id WHERE ${where} AND m.way = 'team' GROUP BY m.id
     ) t ON t.id = h.match_id WHERE mine.wallet = ? AND mine.accepted = 1 AND h.ms * 2 >= t.ended_at - t.began_at ORDER BY t.total DESC, t.ts LIMIT 1`, ...values, wallet)
}

interface Best { wallet: string; score: number; tier: string | null; ts: number; badge: string | null; run?: string; again?: string | null; held?: number | null; fair?: number }
/** The newest badge of a player b. Its values are the game. */
const BADGE = `(SELECT what FROM gifts g WHERE g.game_id = ? AND g.wallet = b.wallet AND g.kind = 'badge' ORDER BY g.id DESC LIMIT 1) badge`
function shown(row: GameRow): (r: Best) => ScoreRow {
  const names = new Map(economyOf(row).tiers.map((t) => [t.id, t.name]))
  return (r) => ({ wallet: r.wallet, score: r.score, tier: names.get(r.tier ?? '') ?? r.tier ?? '', ts: r.ts, ...(r.badge ? { badge: r.badge } : {}) })
}

/** Best first. Whoever got there first wins a tie. A total was reached with its last run. */
function best(row: GameRow, b: Board, limit: number): Best[] {
  const { points, from, where, values } = runsOf(row, b)
  const each = b.measure === 'total' || b.measure === 'beaten'
    // SQLite takes the tier from the run with the highest ended_at.
    ? `SELECT r.wallet, SUM(${points}) score, s.tier, MAX(r.ended_at) ts ${from} WHERE ${where} GROUP BY r.wallet`
    : `SELECT wallet, score, tier, ts, run, again, held, fair FROM (
         SELECT r.wallet, ${points} score, s.tier, r.ended_at ts, r.id run, f.again, f.held, f.run_id IS NOT NULL fair, ROW_NUMBER() OVER (PARTITION BY r.wallet ORDER BY ${points} DESC, r.ended_at) best ${from} WHERE ${where}
       ) WHERE best = 1`
  return all<Best>(`SELECT b.*, ${BADGE} FROM (${each}) b WHERE score >= ? ORDER BY score DESC, ts LIMIT ?`, row.id, ...values, b.minScore ?? 0, limit)
}
export const ranking = (row: GameRow, b: Board, limit: number): ScoreRow[] => best(row, b, limit).map(shown(row))

/** The same for fair/places.ts, with the run a place stands on. No page may see that. run null: it stands on several of them. held: whole coins when the run began, null when nobody knows. */
export interface Standing { who: ScoreRow; run: { id: string; same: boolean; held: number | null; /** From before runs were played again. */ old: boolean } | null }
export function standings(row: GameRow, b: Board, limit: number): Standing[] {
  const show = shown(row)
  return best(row, b, limit).map((x) => ({ who: show(x), run: x.run === undefined ? null : { id: x.run, same: x.again === 'same', held: x.held ?? null, old: !x.fair } }))
}

/** A place on a list: one player, or a team. of: people who share it, also those who cannot win. */
export interface Place { who: ScoreRow[]; of: number }

/**
 * The best matches as a team. Everybody's points are added up, and whoever was in it for at least half of the time shares the
 * place. Somebody without a wallet is one of those who share it, so nobody gets more because of him. His points do not
 * count, as in a run alone.
 */
export function teams(row: GameRow, b: Board, limit: number): Place[] {
  const { points, from, where, values } = runsOf(row, { ...b, counts: undefined }), show = shown(row)
  const best = all<{ id: string; total: number; ts: number; of: number }>(
    `SELECT m.id, SUM(${points}) total, MAX(r.ended_at) ts, (SELECT COUNT(*) FROM seats h WHERE h.match_id = m.id AND h.ms * 2 >= m.ended_at - m.began_at) "of"
     ${from} JOIN seats q ON q.run_id = r.id JOIN matches m ON m.id = q.match_id WHERE ${where} AND m.way = 'team' GROUP BY m.id HAVING total >= ? ORDER BY total DESC, ts LIMIT ?`, ...values, b.minScore ?? 0, limit)
  return best.flatMap((m): Place[] => {
    const who = all<Best>(`SELECT b.*, ${BADGE} FROM (SELECT r.wallet, ? score, s.tier, ? ts FROM seats h JOIN matches m ON m.id = h.match_id JOIN runs r ON r.id = h.run_id JOIN sessions s ON s.id = r.session_id
      WHERE h.match_id = ? AND h.ms * 2 >= m.ended_at - m.began_at AND r.accepted = 1 AND r.wallet IS NOT NULL ORDER BY r.score DESC, r.id) b`, row.id, m.total, m.ts, m.id)
    return who.length ? [{ who: who.map(show), of: m.of }] : []
  })
}

/** The scores of one UTC day the way players saw them, boosts included. */
export const leaderboard = (row: GameRow, day: number, limit: number): ScoreRow[] => ranking(row, { from: day, to: day + DAY }, limit)
