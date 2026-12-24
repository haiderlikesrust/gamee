import { SAVE_BYTES, saveProblem } from '../../saves'
import { get } from '../db'

// With what a build is opened again when it keeps something for its players: what it saved itself a moment ago, what the live
// version saves, and a save somebody has edited. The engine makes every value fit its default, so the kind is always right.
// How much it is, is not: a level of a million is a number too.

type Json = Record<string, unknown>
const isRecord = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
/** The same names with values nobody reaches by playing. */
function edited(v: unknown): unknown {
  if (typeof v === 'number') return v > 0 ? 999_999 : v < 0 ? -999_999.5 : 7.5
  if (typeof v === 'string') return v ? `${v.slice(0, 40)}<b>;,` : 'nobody'
  if (typeof v === 'boolean') return true
  if (Array.isArray(v)) return [...v.map(edited), 'nobody', -1]
  return isRecord(v) ? { ...Object.fromEntries(Object.entries(v).map(([k, x]) => [k, edited(x)])), nobody: true } : v
}

export interface SaveToTry { save: string; /** Comes after "Opened again". */ what: string }
/** own: what this build saved. The first one that goes wrong ends the test, so the plainest comes first. */
export function savesToTry(gameId: string, own: string): SaveToTry[] {
  const live = get<{ playtest: string | null }>(`SELECT v.playtest FROM games g JOIN versions v ON v.game_id = g.id AND v.n = g.version_n WHERE g.id = ?`, gameId)?.playtest
  const before = live ? (JSON.parse(live) as { save?: unknown }).save : undefined
  const { start, keep } = JSON.parse(own) as Record<'start' | 'keep', Json>, odd = JSON.stringify({ start: edited(start), keep: edited(keep) })
  return [
    { save: own, what: 'with what it has saved itself' },
    ...(before !== own && saveProblem(before) === null ? [{ save: before as string, what: 'with what players have saved in the live version. A key that means something new needs a new name' }] : []),
    ...(new TextEncoder().encode(odd).length <= SAVE_BYTES ? [{ save: odd, what: 'with a save that somebody has edited. Keep what you read from ctx.save inside its limits' }] : []),
  ]
}

/** For the builder, after every test. Nobody can prove that all advantages are in `start`, so it is asked each time. */
export function describeSave(save: string): string {
  const parts = JSON.parse(save) as Record<'start' | 'keep', Json>, names = (o: Json) => Object.keys(o).slice(0, 30).join(', ') || 'nothing'
  return `kept for a player: in start ${names(parts.start)}, in keep ${names(parts.keep)}. Before you finish: does anything in keep make a run easier, longer or worth more, or does the code hold on to a value of start from an earlier run? Then a ranked run is not fair yet`
}
