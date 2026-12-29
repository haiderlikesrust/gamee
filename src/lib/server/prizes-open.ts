import { startLaunchEvents } from './creator'
import { addEvent, all, run, tx, type GameRow } from './db'
import { gameById } from './lookup'
import { HOUR } from './rate'
import { openRounds } from './rounds'
import { stopped } from './stops'

// Coins can be won as soon as the AI has built the first version of a game that people can really play, and not before. Until
// then every creator fee pays the AI, so that this moment comes soon.

/**
 * Called when the first version that the AI has built goes live, inside the transaction that publishes it. True only the first
 * time. It never closes again: taking a version down or building it once more changes nothing.
 */
export function openPrizes(gameId: string, now: number): boolean {
  return tx(() => {
    if (run('UPDATE games SET prizes_at = ? WHERE id = ? AND prizes_at IS NULL', now, gameId).changes !== 1) return false
    const row = gameById(gameId)!
    addEvent(gameId, 'good', 'prizes', `The AI has built the first version of ${row.name}. From now on trading fees also fill the prizes, and coins can be won.`)
    // Events that were planned for the launch count their times from now.
    startLaunchEvents(gameId, now)
    openRounds(gameId)
    return true
  })
}

/** Longer than a first version ever takes when nothing is wrong. */
const TOO_LONG = 6 * HOUR
export interface StuckBuild { id: string; name: string; mint: string; since: number; why: 'failed' | 'stopped' | 'waiting' }
/** Games whose players cannot win anything because their first version does not get done, for the admin page. */
export function stuckBuilds(now = Date.now()): StuckBuild[] {
  const rows = all<GameRow & { failed_at: number | null; tries: number }>(`
    SELECT g.*, j.failed_at, COALESCE(j.tries, 0) tries FROM games g
    LEFT JOIN (SELECT game_id, MAX(finished_at) failed_at, COUNT(*) tries FROM jobs WHERE kind = 'milestone' AND milestone = 'playable' AND status = 'failed' GROUP BY game_id) j ON j.game_id = g.id
    WHERE g.status = 'live' AND g.off_at IS NULL AND g.prizes_at IS NULL AND g.config IS NULL AND (g.origin = 'launched' OR g.version_n IS NOT NULL) ORDER BY g.launched_at`)
  return rows.flatMap((g): StuckBuild[] => {
    const since = g.launched_at ?? g.created_at, item = { id: g.id, name: g.name, mint: g.mint!, since: g.failed_at ?? since }
    if (g.tries >= 3) return [{ ...item, why: 'failed' }]
    if (now - since <= TOO_LONG) return []
    return [{ ...item, why: stopped('building') ? 'stopped' : 'waiting' }]
  })
}
