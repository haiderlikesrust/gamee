import { z } from 'zod'
import { queuesOf, type MatchFormat } from './match'
import { ROOM_WAYS, type RoomWay } from './rooms'

// Public lobbies as everybody may see them: how many are in, and when it starts. People choose a way to play, and the program
// puts them into the best lobby of it. NOBODY CHOOSES ONE EXACT LOBBY, and nothing in here tells two of them apart: whoever
// could send eight wallets into the same one could win against himself, and a win can pay coins.

/** waits: for more people. starts: in `ms`. runs: a match is on. */
export const LOBBY_PHASES = ['waits', 'starts', 'runs'] as const
/** For whoever comes now. now: in the match that starts or runs. next: he watches until the next one. full: no place. */
export const LOBBY_PLACES = ['now', 'next', 'full'] as const
/** What the program tells our site about one of them. No code, no name, no number. */
export interface OpenLobby { way: RoomWay; format?: string; people: number; most: number; phase: (typeof LOBBY_PHASES)[number]; ms: number | null; place: (typeof LOBBY_PLACES)[number] }

/** So many of one way are told, the ones with a place first. In a rush there are hundreds, and nobody reads those. */
export const LOBBIES_TOLD = 6

const count = () => z.number().int().min(0)
/** One that we cannot read is left out, and the others are still shown. */
export const openLobbies = /* @__PURE__ */ (() => z.record(z.string(), z.array(z.object({
  way: z.enum(ROOM_WAYS), format: z.string().max(40).optional(), people: count(), most: count(), phase: z.enum(LOBBY_PHASES), ms: z.number().nullable(), place: z.enum(LOBBY_PLACES),
}).nullable().catch(null)).max(500).transform((l) => l.filter((x) => x !== null))))()

/** The fullest one with a place first, because that is where the next one goes. */
export const inOrder = (l: readonly OpenLobby[]): OpenLobby[] => l.toSorted((a, b) => LOBBY_PLACES.indexOf(a.place) - LOBBY_PLACES.indexOf(b.place) || b.people - a.people || (a.ms ?? 0) - (b.ms ?? 0))
/** Of every way the first ones. For the program, which knows all of them. */
export function toTell(all: readonly OpenLobby[]): OpenLobby[] {
  const told = new Map<string, number>()
  return inOrder(all).filter((l) => { const key = l.format ?? l.way, n = told.get(key) ?? 0; told.set(key, n + 1); return n < LOBBIES_TOLD })
}

/** One way to play on the list. key: the id of the format, or the old way. */
export interface LobbyWay {
  key: string
  lobbies: OpenLobby[]
  /** join: somebody is there and has a place. open: he is the first one, and others find him on the list. */
  go: 'join' | 'open'
  /** Nobody is in this way, but in this other one, and they share a lobby: its name. */
  with?: string
}
/** GET /api/games/<coin>/rooms/lobbies. The same for everybody, so it can be kept for a moment. at: our clock, for `ms`. */
export interface LobbyList { at: number; ways: LobbyWay[] }

/**
 * The list of one game. It says the same as the program does with somebody who comes: see tableFor() in match.ts. Ways of a
 * similar size are one line, so that ten people do not wait in five empty lobbies.
 */
export function lobbyWays(ways: readonly { way: RoomWay; format?: string }[], formats: readonly MatchFormat[] | undefined, open: readonly OpenLobby[]): LobbyWay[] {
  const lines = queuesOf(formats ?? []), some = (l: readonly OpenLobby[]) => l.some((x) => x.place !== 'full')
  return ways.map(({ way, format }) => {
    const key = format ?? way, lobbies = inOrder(open.filter((l) => (l.format ?? l.way) === key))
    if (some(lobbies)) return { key, lobbies, go: 'join' }
    const line = lines.find((l) => l.some((f) => f.id === format)) ?? []
    const near = inOrder(open).find((l) => l.place !== 'full' && line.some((f) => f.id === l.format)), name = near && line.find((f) => f.id === near.format)?.name
    return { key, lobbies, go: name ? 'join' : 'open', ...(name && { with: name }) }
  })
}

// ---- Links of our own pages, and the words ------------------------------------------------------------------

const KEY = /^[a-z0-9-]{1,40}$/
/** Into a public lobby of this way. Like Play it leads into a game and to nobody in particular, so anybody may have it. */
export const lobbyPath = (slug: string, key: string) => `/play/${slug}#lobby=${key}`
export function readLobbyHash(hash: string): string | null {
  const key = hash.startsWith('#lobby=') ? hash.slice(7) : ''
  return KEY.test(key) ? key : null
}

const are = (n: number) => (n === 1 ? 'is' : 'are')
/** One lobby in one line. begins: the time until its next match as text, null when nobody knows it. */
export function lobbyWords(l: OpenLobby, begins: string | null): string {
  const some = `${l.people} of ${l.most}`
  if (l.phase === 'waits') return `${some} ${are(l.people)} in and ${l.people === 1 ? 'waits' : 'wait'} for others`
  if (l.phase === 'starts') return `${some} ${are(l.people)} in. ${begins ? `It starts in ${begins}` : 'It starts now'}${l.place === 'next' ? ', and you come in with the one after it' : l.place === 'full' ? '. Every place is taken' : ''}`
  return `${some} ${are(l.people)} playing. ${l.place === 'now' ? 'You come in at once' : l.place === 'next' ? 'You come in with the next match' : 'Every place is taken'}`
}
/** Under a way in which nobody is. */
export const emptyWords = (w: Pick<LobbyWay, 'with'>) => (w.with ? `Nobody plays this right now. You start with the people of “${w.with}”, and the ways take turns.` : 'Nobody is in one right now. Open one, and others see it here.')
/** Above the list. The reason stands there, because everybody looks for the lobby of his friends first. */
export const LOBBY_LINE = 'Pick a way to play, and we put you into the best lobby of it. Nobody can pick one exact lobby, because wins there can pay coins.'
