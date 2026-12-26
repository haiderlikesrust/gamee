import type { Became, GrownView } from '../../grow'
import { all, get, type GameRow, type GrownRow } from '../db'
import { settingsOf } from '../lookup'

// What is written down about the parts that the AI thought of by itself. Only reads, so that everybody can ask here.

export const grownOf = (gameId: string, card: string | null): GrownRow | null => (card ? get<GrownRow>('SELECT * FROM grown WHERE game_id = ? AND card = ?', gameId, card) ?? null : null)
export const grownList = (gameId: string) => all<GrownRow>('SELECT * FROM grown WHERE game_id = ? ORDER BY made_at DESC, rowid DESC', gameId)
/** Whether this version is a part that the AI thought of. */
export const isGrown = (gameId: string, n: number) => get('SELECT 1 FROM versions v JOIN jobs j ON j.id = v.job_id JOIN grown w ON w.game_id = v.game_id AND w.card = j.card WHERE v.game_id = ? AND v.n = ?', gameId, n) !== undefined

export type Grown = GrownRow & { state: Became; version?: number; /** When that was decided. */ ended: number }
/** With what became of them, the newest first. */
export function grownStates(g: Pick<GameRow, 'id' | 'settings'>): Grown[] {
  const cards = settingsOf(g).build?.cards ?? []
  return grownList(g.id).map((w): Grown => {
    const v = get<{ n: number; status: string; at: number }>('SELECT v.n, v.status, v.created_at at FROM versions v JOIN jobs j ON j.id = v.job_id WHERE v.game_id = ? AND j.card = ? ORDER BY v.n DESC LIMIT 1', g.id, w.card)
    if (v) return { ...w, state: v.status === 'rolled_back' ? 'down' : 'live', version: v.n, ended: v.at }
    const j = get<{ status: string; at: number | null }>('SELECT status, finished_at at FROM jobs WHERE game_id = ? AND card = ? ORDER BY created_at DESC, rowid DESC LIMIT 1', g.id, w.card), ended = j?.at ?? w.made_at
    if (j?.status === 'failed') return { ...w, state: 'failed', ended }
    if (j?.status === 'queued' || j?.status === 'running' || get(`SELECT 1 FROM tryouts WHERE game_id = ? AND card = ? AND status = 'open'`, g.id, w.card)) return { ...w, state: 'waits', ended }
    const card = cards.find((c) => c.id === w.card)
    return { ...w, state: card && !card.skip ? 'waits' : 'no', ended }
  })
}
export const viewOf = ({ title, why, made_at, state, version }: Grown): GrownView => ({ title, why, at: made_at, state, ...(version !== undefined && { version }) })
