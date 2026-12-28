import type { RoomLook } from '@/lib/rooms'
import type { GameDetail } from '@/lib/types'

/** What the window of a room needs to know of a game. A game with a coin has all of it. free: a starting game of /try, which has none. */
export type RoomGame = Pick<GameDetail, 'id' | 'mint' | 'name' | 'symbol' | 'logo' | 'cover' | 'settings' | 'economy' | 'waitingRules' | 'closedRules' | 'rulePot' | 'payoutsPaused' | 'together'> & { free?: FreeRoom }

/** What is different without a coin: other addresses, other words, and nothing that could be won. Left out, everything is as for a coin. */
export interface FreeRoom {
  /** The address of the frame for exactly this version. */
  frame: (version: number) => string
  /** The path of the link for friends. */
  link: (code: string) => string
  look: (code: string) => Promise<RoomLook>
  /** He was sent a link, so he is not asked to send it on before he has played. */
  came: boolean
  /** Out of a public lobby and into a private one of his own. */
  friends: () => void
}
