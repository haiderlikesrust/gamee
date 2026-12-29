import type { World } from '@/components/together/link'
import type { RoomGame } from '@/components/together/room-game'
import { api } from '@/lib/client'
import { readCode, TIMES, type RoomAnswer, type RoomLook } from '@/lib/rooms'
import { blankEconomy } from '@/lib/rules'
import type { TryGame } from '@/lib/try'
import { PRACTICE } from '@/lib/try'
import { tryRoomFrame, tryRoomGame, tryRoomPath } from '@/lib/try-rooms'
import { settingsSchema } from '@/lib/types'

// What stands around a room when the game has no coin. Our site gives out places and fetches reports, and that is all it does:
// it never hears that a match was played. So what a match was worth is answered right here, and it is always nothing.

/** What a window of the browser has to know to find its seat again after the page was loaded again. */
export interface Kept { code: string; sessionId: string }
const keyOf = (kind: string) => `ploot:try:${kind}`

export interface TryWorld extends Pick<World, 'enter' | 'worth' | 'got' | 'report' | 'keep' | 'free'> {
  /** The page goes away. code: of the room he is in. */
  leave(code: string): void
  /**
   * Reads it once. A copy of this tab that is opened later finds nothing, and is somebody else. link: the code in the address: whoever has
   * closed the tab and opens the same link again within the minute gets his old place too.
   */
  back(link?: string | null): Kept | null
}

export function tryWorld(kind: string, store: () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = () => sessionStorage, now: () => number = Date.now, ask: typeof api = api, shelf: () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = () => localStorage): TryWorld {
  const at = `/api/try/${kind}/rooms`
  /** The number of this window. Only our site makes one, and it keeps none. */
  let mine: string | null = null
  const read = (from: typeof store, want?: string | null): Kept | null => {
    try {
      const had = JSON.parse(from().getItem(keyOf(kind)) ?? 'null') as { code?: unknown; sessionId?: unknown; at?: unknown } | null, code = readCode(had?.code)
      return code && typeof had?.sessionId === 'string' && typeof had.at === 'number' && now() - had.at <= TIMES.gone && (want === undefined || want === code) ? { code, sessionId: had.sessionId } : null
    } catch { return null }
  }
  return {
    free: true,
    async enter(body) {
      const a = await ask<RoomAnswer>(at, { body: { ...body, ...(mine && { sessionId: mine }) } })
      if ('session' in a) mine = a.session.sessionId
      return a
    },
    worth: () => Promise.resolve({ counts: 'none', prize: 0, why: null }),
    got: () => Promise.resolve({ waits: false, place: null, won: false, prize: 0, lines: [], why: null }),
    report: (id, sessionId) => ask(`${at}/report`, { body: { id, sessionId } }),
    // leave() writes it, and only then.
    keep: () => {},
    leave(code) {
      for (const to of [store, shelf]) try { if (mine) to().setItem(keyOf(kind), JSON.stringify({ code, sessionId: mine, at: now() })) } catch { /* storage is blocked, so he comes back as somebody new */ }
    },
    back(link) {
      const here = read(store), kept = here ?? (link ? read(shelf, link) : null)
      // Nobody else takes the same place with it.
      for (const from of kept ? [store, shelf] : [store]) try { from().removeItem(keyOf(kind)) } catch { /* nothing was kept */ }
      if (kept) mine = kept.sessionId
      return kept
    },
  }
}

/** A starting game as the window of a room needs it. No shop, no tiers and no rules: practice coins are only for a run alone. */
export function tryRoomFor(game: TryGame, friends: () => void, /** By the link of a friend. */ came = false): RoomGame {
  const kind = game.id
  return {
    id: tryRoomGame(kind), mint: tryRoomGame(kind), name: game.name, symbol: PRACTICE, logo: game.cover, cover: game.clip?.still ?? game.cover, settings: settingsSchema.parse({}), economy: blankEconomy(),
    waitingRules: [], closedRules: [], rulePot: null, payoutsPaused: false, together: { ways: game.together ?? [], waits: [], rests: null },
    free: {
      frame: (version) => tryRoomFrame(kind, version), link: (code) => tryRoomPath(kind, code), friends, came,
      look: (code) => api<RoomLook>(`/api/try/${kind}/rooms/look`, { body: { code } }),
    },
  }
}
