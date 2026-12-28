import type { LobbyWay } from './lobby'

// Playing the free games of /try/<kind> together. For the site, its pages and the rooms program: no Node and no page in here.
//
// A room of a try page is an ordinary room under a game name that no coin can have: the id of a real game is 16 letters and
// digits. So nobody comes from one sort into the other, and the program can tell them apart. A match in one brings nothing
// and is written down nowhere: no session, no run, no match, no points. Our site never asks how it went.

export const TRY = 'try:'
/** The name of a base game for the rooms program. */
export const tryRoomGame = (kind: string) => `${TRY}${kind}`
export const isTry = (game: string) => game.startsWith(TRY)

/**
 * What the program gives to try pages, counted apart from the players of coin games. load: above this part of its time it takes
 * nobody new from them. Players of coin games are taken up to 0.8, and above that a quarter of the rooms of try pages is closed
 * every second. calm, line: bytes a second that go out to all people of try pages together, over some seconds. Above calm nobody
 * new comes in, above line the rooms that send the most are closed until it fits. They share one line with coin games.
 */
export const TRY_LIMITS = { people: 300, perAddress: 16, rooms: 150, load: 0.5, calm: 5_000_000, line: 8_000_000, /** Chat reports the program keeps until our site has fetched them. */ reports: 100 } as const

/** GET /api/try/<kind>/rooms/lobbies. The same for everybody. */
export interface TryHere {
  /** Our clock, for `ms` in the lobbies. */
  at: number
  /** People can play this game together right now. false: show no way to do it. */
  on: boolean
  /** People in public lobbies of this game, in a match or waiting. Whoever plays alone or in a private lobby is not in it. */
  here: number
  ways: LobbyWay[]
}

// ---- Addresses -----------------------------------------------------------------------------

/** For friends. The code stands after #, so no server and no link preview ever sees it. readRoomHash() in rooms.ts reads it. */
export const tryRoomPath = (kind: string, code: string) => `/try/${kind}#room=${code}`

/** So many digits of the hash of the folder are in the address of a build and in the version of a room. As a number they are always exact. */
export const BUILD_DIGITS = 13
export const buildNumber = (hash: string) => Number.parseInt(hash, 16)
/** The game's frame in a room, for exactly the version the room plays. When the site has a newer one by now this is a 404 and never another version. */
export const tryRoomFrame = (kind: string, version: number) => `/api/play/try/${kind}/${version.toString(16).padStart(BUILD_DIGITS, '0')}/index.html?room=1`
