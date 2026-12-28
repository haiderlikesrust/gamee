import type { GameCard } from '../types'
import type { Activity } from './activity'
import { ideas, type Idea } from './ideas'
import { DAY } from './rate'
import type { Starter } from './starters'

// What the home page shows while there are no coins, only a few, or many. Nothing here is made up to fill a place:
// what stands in for a coin is one of our finished games, and it is called that.

/** How many small windows the first screen has around the three large ones, and by how many ideas a day moves on. */
export const PLACES = 7, IDEAS_SHOWN = 6

/** A coin with its game, or a game without a coin that somebody can start from. */
export type Place = { id: string; coin: GameCard; start?: undefined } | { id: string; start: Starter; coin?: undefined }

/** Everybody sees the same one first all day, and tomorrow another one. */
const turned = <T>(list: readonly T[], now: number, step = 1) => list.map((_, i) => list[(Math.floor(now / DAY) * step + i) % list.length]!)

/**
 * The small windows are always full: real coins first, in the order they come in, then games to start from. Every new
 * coin takes the place of one of those. What has no place is in `rest`.
 */
export function stage(coins: GameCard[], starters: Starter[], now = Date.now()): { places: Place[]; rest: Place[] } {
  const all: Place[] = [...coins.slice(0, PLACES).map((coin) => ({ id: coin.id, coin })), ...turned(starters, now).map((start) => ({ id: `start-${start.id}`, start }))]
  return { places: all.slice(0, PLACES), rest: all.slice(PLACES) }
}

/** Ideas for the games that are there, with others in front every day. */
export const ideasToday = (starters: Starter[], now = Date.now()): Idea[] => turned(ideas(starters.map((s) => s.id)), now, IDEAS_SHOWN)

/** With less than this, news would only show how little there is. */
const NEWS = 4, COINS = 2
export const worthTelling = (latest: Activity[]) => latest.length >= NEWS && new Set(latest.map((a) => a.game.slug)).size >= COINS

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen', 'Twenty']
/** How many games there are, for a heading: "Twelve games". It counts the list and is written nowhere by hand. */
export const gamesCounted = (n: number) => `${WORDS[n] ?? n} ${n === 1 ? 'game' : 'games'}`
