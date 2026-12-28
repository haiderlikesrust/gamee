import { askStats, type Around } from '../../../rooms/ask'
import { lobbyWays, type LobbyList, type OpenLobby } from '../lobby'
import { factsWays, meetOf } from '../match'
import { TIMES, type Facts, type RoomsTested, type TogetherView } from '../rooms'
import type { Manifest } from '../types'
import { get, type GameRow } from './db'
import { roomsAt } from './env'
import { liveManifest, settingsOf } from './lookup'
import { SECOND } from './rate'
import { stopped } from './stops'

// Whether a game can be played together right now, and who is there. games.ts shows it, and rooms.ts opens the door with it.

// ---- What the program says about everybody ---------------------------------------------

/** at: when it was asked last. good: when it answered last. */
let seen: { at: number; good: number; is: Around | null } = { at: -Infinity, good: -Infinity, is: null }
let asking: Promise<void> | null = null
const since = (t: number) => Math.abs(Date.now() - t)
/** Asks the program who is in its rooms, once for everybody who wants to know at the same time. */
export function lookAround(older = 5 * SECOND): Promise<void> {
  const at = roomsAt()
  if (!at || since(seen.at) < older) return Promise.resolve()
  return asking ??= askStats(at, stopped('chat')).then((is) => { seen = { at: Date.now(), good: is ? Date.now() : seen.good, is } }).finally(() => { asking = null })
}
/** The owner has just switched the chat off or on. Every question says so, so one that is on its way already would come too early. */
export async function tellChat(): Promise<void> { await asking; await lookAround(0) }
/** For a page, which must not wait long when the program does not answer. */
export async function lookQuickly(older?: number): Promise<void> {
  const asks = lookAround(older)
  if (asking) await Promise.race([asks, new Promise<void>((done) => { setTimeout(done, 400).unref() })])
}

/** The last answer, also when it is some seconds old. Pages of all games read it, so it is never waited for here. */
function around(): Around | null {
  void lookAround()
  return seen.is && since(seen.good) < 30 * SECOND ? seen.is : null
}
/** One question that got lost is not the end. */
const away = () => seen.at > -Infinity && seen.is === null && since(seen.good) > 15 * SECOND
/** People in public lobbies of this game: only those whom a stranger could meet. Who sits in a private one is nobody's business. */
export const inRoomsOf = (gameId: string) => { const all = around()?.open; return all && Object.hasOwn(all, gameId) ? all[gameId]! : 0 }

/**
 * Public lobbies of a base game on /try, by its name for the program (tryRoomGame). null: the program does not answer, or this site has none.
 * old: it answers and is from before there were such rooms, so nobody is sent there.
 */
export function tryAround(game: string): { here: number; lobbies: readonly OpenLobby[] } | 'old' | null {
  const all = roomsAt() && around()
  if (!all) return null
  return all.tries ? { here: inRoomsOf(game), lobbies: all.lobbies && Object.hasOwn(all.lobbies, game) ? all.lobbies[game]! : [] } : 'old'
}

// ---- One game ------------------------------------------------------------------------------

const testedOf = (row: GameRow): RoomsTested => get<{ rooms: RoomsTested }>('SELECT rooms FROM versions WHERE game_id = ? AND n = ?', row.id, row.version_n)?.rooms ?? null
const playsOf = (row: GameRow, manifest?: Manifest | null) => (manifest === undefined ? liveManifest(row) : manifest) ?? { rooms: [] }
/** For a ticket: what togetherOf() shows, as the program needs it. */
export const factsFor = (row: GameRow): Pick<Facts, 'ways' | 'formats' | 'load' | 'least'> => factsWays(settingsOf(row), playsOf(row), testedOf(row))

/** GameDetail.together. Null: this site has no program, or the creator wants it for one player. */
export function togetherOf(row: GameRow, manifest?: Manifest | null): TogetherView | null {
  if (!roomsAt()) return null
  const settings = settingsOf(row)
  if (!settings.together || settings.together.way === 'alone') return null
  const view = meetOf(settings, playsOf(row, manifest), testedOf(row))
  void around()
  return view.ways.length && away() ? { ...view, ways: [], rests: 'away' } : view
}

/** The public lobbies of one game, and where a press on each way leads. Null: nobody can play it together now. */
export async function lobbiesOf(row: GameRow): Promise<LobbyList | null> {
  await lookQuickly(2 * SECOND)
  const view = togetherOf(row)
  if (!view?.ways.length) return null
  const all = around()?.lobbies
  return { at: Date.now(), ways: lobbyWays(view.ways, factsFor(row).formats, all && Object.hasOwn(all, row.id) ? all[row.id]! : []) }
}

/** Whoever has just been given a ticket is on his way, and the program does not know him yet. Two who press the button in the same second should meet. */
const ON_THE_WAY = 10 * SECOND

/** visitor: visitorOf() of his address. */
export interface Asker { wallet: string | null; visitor: string | null }
/**
 * Other people who play this game now: those in open rooms, and those with a run alone that began a moment ago. Never the
 * one who asks. Signed in he is his wallet, because two people can share a connection.
 */
export function hereOf(row: GameRow, { wallet, visitor }: Asker = { wallet: null, visitor: null }): number {
  const now = Date.now()
  /** His runs, also from before he signed in. */
  const his = `(s.wallet IS ?1 AND ?1 IS NOT NULL) OR (s.visitor IS ?2 AND ?2 IS NOT NULL AND (?1 IS NULL OR s.wallet IS NULL))`
  const others = (room: 0 | 1, since: number) => get<{ n: number }>(`SELECT COUNT(DISTINCT COALESCE(s.wallet, s.visitor, s.id)) n FROM runs r JOIN sessions s ON s.id = r.session_id
    WHERE r.game_id = ?3 AND r.started_at > ?4 AND r.ended_at IS NULL AND s.room = ?5 AND NOT (${his})`, wallet, visitor, row.id, now - since, room)!.n
  const mine = get(`SELECT 1 FROM runs r JOIN sessions s ON s.id = r.session_id WHERE r.game_id = ?3 AND r.started_at > ?4 AND r.ended_at IS NULL AND s.room = 1 AND (${his}) LIMIT 1`, wallet, visitor, row.id, now - TIMES.recent) ? 1 : 0
  return others(0, TIMES.recent) + Math.max(inRoomsOf(row.id) - mine, others(1, ON_THE_WAY))
}
