import { USD, type GameCard } from '../../types'
import { all, get, kvGet, run, tx, type GameRow } from '../db'
import { env } from '../env'
import { budget } from '../ledger'
import { aiPaused } from './openrouter'

// What is known about the picture of a coin: whether it may still be replaced, whether an AI has been asked to paint one,
// and what a page may say about it. Site and worker both use this. Who makes the pictures is in cover.ts and cover-queue.ts.

/** version: the last one whose title view was tried. image: what came out, so that it can be told from an AI's picture. */
export interface Shot { version: number; image: string | null }
export const shotKey = (gameId: string) => `cover.shot.${gameId}`

/** Whether the picture of this game may be replaced: it has none, or only one of ours. */
export const mayPaint = (g: Pick<GameRow, 'id' | 'cover'>) => g.cover === null || g.cover === kvGet<Shot>(shotKey(g.id))?.image

/** A row of `covers`. */
export interface Order {
  game_id: string; state: 'waiting' | 'painting' | 'done' | 'given_up'
  tries: number; paid: number; refused: number; held_usd: number
  asked: string | null; asked_at: number | null
  owner: string | null; lease_until: number; next_at: number; error: string | null; created_at: number; finished_at: number | null
}

/** Kept aside from the launch on, so that the first build leaves room for it. The dearest cover at today's prices costs $0.07. */
export const HOLD_USD = 0.08 * USD

/** Pictures cost money, so they are only painted with real AI. */
export const painting = () => env().AI_MODE === 'openrouter'
/** An AI paints this one next, and nothing has gone wrong so far. */
export const isOrdered = (gameId: string) => painting() && get(`SELECT 1 FROM covers WHERE game_id = ? AND state IN ('waiting','painting') AND error IS NULL`, gameId) !== undefined

/** For the transaction that makes a coin live. Does nothing the second time. */
export function orderCover(gameId: string) {
  const g = painting() && get<GameRow>(`SELECT * FROM games WHERE id = ? AND status = 'live'`, gameId)
  if (!g) return
  const wanted = mayPaint(g)
  const now = Date.now()
  run('INSERT OR IGNORE INTO covers(game_id, state, held_usd, next_at, created_at, finished_at) VALUES(?,?,?,?,?,?)',
    gameId, wanted ? 'waiting' : 'done', wanted ? Math.min(HOLD_USD, Math.max(0, budget(gameId).available)) : 0, now, now, wanted ? null : now)
}

/** Orders a picture for every live game that has none and has money for one. A coin that waits for its starter money gets both together, and one without a game has nothing to paint. */
export function orderMissing() {
  if (painting()) for (const { id } of all<{ id: string }>(`SELECT id FROM games WHERE status = 'live' AND config IS NULL AND version_n IS NOT NULL AND id NOT IN (SELECT game_id FROM covers)
    AND EXISTS (SELECT 1 FROM ledger l WHERE l.game_id = games.id AND l.account = 'ops' AND l.usd > 0)`)) tx(() => orderCover(id))
}

/** How the note of a cover begins that only waits for trading fees. */
export const NO_MONEY = 'Not enough'

/** For the admin page: how many covers could not be painted, and what was said about the last one. Not those that a filter refused or that wait for money. */
export function coverTrouble(): { coins: number; why: string } | null {
  const [last, ...more] = !painting() ? [] : all<{ error: string }>(`SELECT error FROM covers WHERE state IN ('waiting','given_up') AND tries > 0 AND error NOT LIKE ? ORDER BY COALESCE(finished_at, next_at) DESC`, `${NO_MONEY}%`)
  return last ? { coins: more.length + 1, why: last.error } : null
}

/**
 * What a page may promise. painting: an AI is at it, or its first try is next and the money for it is there. soon: a better
 * picture than the present one can be expected. Null when nothing will change, above all when no worker is running.
 */
export function coverComing(g: Pick<GameRow, 'id' | 'cover' | 'status' | 'version_n'>): GameCard['coverComing'] {
  const now = Date.now()
  if (g.status !== 'live' || !mayPaint(g) || (kvGet<{ until: number }>('worker.lease')?.until ?? 0) < now) return null
  const o = painting() ? get<Order>(`SELECT * FROM covers WHERE game_id = ? AND state IN ('waiting','painting')`, g.id) : undefined
  if (o) return aiPaused() === null && (o.state === 'painting' ? o.lease_until > now : o.tries === 0 && o.held_usd > 0) ? 'painting' : 'soon'
  return g.version_n !== null && kvGet<Shot>(shotKey(g.id))?.version !== g.version_n ? 'soon' : null
}
