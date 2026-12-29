import type { RoomStart } from '@/lib/rooms'
import { lastOf, sideOf, TIMES, type OverWhy } from '@/lib/rooms'
import { byGoals } from '@/lib/match-parts'

// Who came in where in a game without a coin. There no site decides it, so the page says only what the rooms program itself has
// told everybody, counted like the card in the game counts it. Whatever is not certain is null, and then the page says
// "The match is over." and nothing about places.

export interface LastMatch {
  /** Who was in it from the start, and the side of each. */
  seats: readonly number[]; sides: Readonly<Record<number, number>> | undefined
  /** When each of them was out in the last round, by seat. Whoever is missing stood until the end. */
  outs: ReadonlyMap<number, number>
  /** The winner of every round before the last one. */
  won: readonly (number | null)[]
  why: OverWhy
  /** When the end was told, on the same clock. */
  at: number
}
/** Two who fall within TIMES.tie share a place. This screen hears of it a little sooner or later than the program, so near that line it does not know. */
const UNSURE = 300
/** With one left the program waits for TIMES.tie, because he can still fall. When it ends sooner than this, he has, and nobody has said it yet. */
const STOOD = TIMES.tie - 40

/** The place of every seat after a "last one standing". null: not certain. */
export function lastPlaces({ seats, sides, outs, won, why, at }: LastMatch, { side, format }: Pick<RoomStart, 'side' | 'format'>): (number | null)[] | null {
  if (why !== 'last') return null
  const rows = seats.map((n, i) => ({ side: sides?.[n] ?? (format ? n : sideOf(i, side)), out: outs.get(n) ?? null })), all = [...new Set(rows.map((r) => r.side))]
  // Computers only on the other sides: who of them stood longer is only known in the game.
  if (all.length < 2) return null
  const { places, left, since } = lastOf(rows), ends = all.map((s) => Math.max(...rows.filter((r) => r.side === s).map((r) => r.out ?? Infinity))).toSorted((a, b) => b - a)
  // The match ended although two sides stood here: they fell or left in the last moment, and nobody has said who.
  if (left > 1 || (left === 1 && at - since! < STOOD) || (left === 0 && Math.abs(ends[0]! - ends[1]! - TIMES.tie) < UNSURE)) return null
  if ((format?.rounds.of ?? 1) > 1) {
    const first = [...new Set(rows.filter((_, i) => places[i] === 1).map((r) => r.side))], rounds = [...won, first.length === 1 ? first[0]! : null], wins = (s: number) => rounds.filter((w) => w === s).length
    return bySeat(seats, rows.map((r) => 1 + all.filter((s) => wins(s) > wins(r.side)).length))
  }
  return bySeat(seats, places)
}
const bySeat = (seats: readonly number[], places: readonly number[]) => { const out: (number | null)[] = []; seats.forEach((n, i) => { out[n] = places[i]! }); return Array.from(out, (p) => p ?? null) }

/** What the game itself has said about the places. In "last" it says nothing: all have the first one. And a draw by goals can be one goal that this screen could not confirm. */
export function saidPlaces(says: readonly number[], { as, format }: Pick<RoomStart, 'as' | 'format'>): (number | null)[] | null {
  const there = says.filter(Boolean)
  if (as === 'last' || (format && byGoals(format) && there.length > 1 && there.every((p) => p === 1))) return null
  return says.map((p) => p || null)
}
