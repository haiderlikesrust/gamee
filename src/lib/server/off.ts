import { addEvent, all, get, run, tx, type GameRow } from './db'
import { cleanKey } from './lookup'

// The owner of the site takes one game off it: something illegal, a fraud, a stolen name. The coin stays on Solana, nobody
// can take that away. Here its game, its pictures and its place in every list are gone at once, nobody can buy it, and the
// AI no longer works on it. Whoever holds the coin can still sell it on its page, and what players have won is still paid.

export interface OffGame { mint: string; name: string; symbol: string; at: number; why: string }

/** By the address of the coin, or by its short name. A name can be there twice, so only an exact one counts. */
export function namedGame(text: string): GameRow | undefined {
  const key = cleanKey(text)
  return get<GameRow>(`SELECT * FROM games WHERE status = 'live' AND mint = ?`, key) ?? get<GameRow>(`SELECT * FROM games WHERE status = 'live' AND slug = ?`, key.toLowerCase())
}

/** why: everybody who opens the page of the coin reads it. False when it was off already. */
export const takeOff = (row: Pick<GameRow, 'id'>, why: string): boolean => tx(() => {
  if (run('UPDATE games SET off_at = ?, off_why = ? WHERE id = ? AND off_at IS NULL', Date.now(), why, row.id).changes !== 1) return false
  // The builder looks at its job before it publishes anything. When the game is back, the plan goes on from where it stood.
  run(`UPDATE jobs SET status = 'cancelled', error = 'The owner took the game off the site', finished_at = ?, lease_until = NULL WHERE game_id = ? AND status IN ('queued','running')`, Date.now(), row.id)
  addEvent(row.id, 'warn', 'taken_off', `The owner of this site took the game off it. ${why}`)
  return true
})

export const putOn = (row: Pick<GameRow, 'id'>): boolean => tx(() => {
  if (run('UPDATE games SET off_at = NULL, off_why = NULL WHERE id = ? AND off_at IS NOT NULL', row.id).changes !== 1) return false
  addEvent(row.id, 'info', 'put_on', 'The game is back on the site.')
  return true
})

/** A picture that no other game uses. A fraud may have taken the logo of an honest coin, and that one keeps it. */
export function onlyOff(image: string): boolean {
  const off = get(`SELECT 1 FROM games WHERE off_at IS NOT NULL AND (logo = ?1 OR cover = ?1) LIMIT 1`, image)
  return !!off && !get(`SELECT 1 FROM games WHERE off_at IS NULL AND (logo = ?1 OR cover = ?1) LIMIT 1`, image)
}

export const offGames = (): OffGame[] => all<OffGame>(`SELECT mint, name, symbol, off_at at, off_why why FROM games WHERE status = 'live' AND off_at IS NOT NULL ORDER BY off_at DESC LIMIT 200`)
