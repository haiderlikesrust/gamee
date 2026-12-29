import type { GameCard } from './types'

// The page of one player. Nobody has one until he switches it on himself, and its address is a name he picks, never his wallet.
// Nothing in PlayerPage may lead to the wallet: no address, no id of a run, session, match or reward.

/** The last part of the address: /p/name. */
export const HANDLE = /^[a-z0-9_]{3,20}$/
export const NAME_MOST = 24
/** Pictures are made by us, one of these, see faces.ts. Nobody uploads anything. */
export const FACES = 24
export const profilePath = (handle: string) => `/p/${handle}`

/** What the owner of a page chooses to show. */
export interface ProfileShows { earned: boolean; /** Games of coins he launched himself. It ties the name to his wallet, so it is off until he wants it. */ made: boolean }
export const SHOWS_FIRST: ProfileShows = { earned: true, made: false }

/** What the signed-in owner reads and writes, GET and PUT /api/profile. */
export interface ProfileSet {
  handle: string
  name: string
  face: number
  /** Everybody with the address can see it. Off: the address answers as if it had never been there. */
  open: boolean
  /** Search engines may list it. Off until the owner wants it. */
  found: boolean
  shows: ProfileShows
}
export interface MyProfile { set: ProfileSet | null; /** What others would see, also while it is closed. */ page: PlayerPage | null; /** The owner of the site has closed it. */ off: string | null }

type OfGame = Pick<GameCard, 'slug' | 'mint' | 'name' | 'symbol' | 'logo' | 'cover'>
export interface PlayedGame { game: OfGame; /** Runs that counted, in public. */ runs: number; best: number; scoreLabel: string; lastAt: number }
/** coins: whole coins that have reached the wallet. usd: at the price of today. */
export interface EarnedGame { game: OfGame; coins: number; usd: number }
export interface BestMoment { at: number; game: OfGame; kind: 'first' | 'match' | 'badge' | 'score'; /** One sentence of ours. */ text: string }

export interface PlayerPage {
  handle: string
  name: string
  face: number
  since: number
  /** First places in rounds and matches won in public lobbies, as the server decided them. Never private lobbies and never free try pages. */
  wins: { rounds: number; matches: number }
  games: PlayedGame[]
  /** Missing when the owner does not show it. */
  earned?: { usd: number; games: EarnedGame[] }
  made?: OfGame[]
  /** Six at most, the newest first. */
  moments: BestMoment[]
}
