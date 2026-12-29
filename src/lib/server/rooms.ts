import { createHmac, randomBytes } from 'node:crypto'
import { askLook, askReport, socketUrl } from '../../../rooms/ask'
import { putReport } from './chat-reports'
import { ANIMALS, CODE_LENGTH, CODE_LETTERS, looksOf, readCode, ROOM_ERRORS, sealTicket, TIMES, type MatchGot, type MatchWorth, type RoomAnswer, type RoomEntryBody, type RoomLook, type TogetherView } from '../rooms'
import { get, type GameRow } from './db'
import { roomsAt } from './env'
import { sessionSecret } from './secret'
import { factsFor, hereOf, lookAround, togetherOf } from './here'
import { fail, logError } from './http'
import { economyOf, gameById, settingsOf } from './lookup'
import { enterMatch, matchGot, overMatch, playedIn, runIn, startMatch, worthOfMatch } from './matches'
import { visitorOf } from './play'
import { HOUR, SECOND } from './rate'
import { stopped } from './stops'

// The door to playing together: tickets, codes and what a page asks before, during and after a match. A ticket says what
// is the same on every screen and which run it is, and nothing about the person: no wallet, no balance, no tier.
// Who is here stands in here.ts, and what a match is worth in matches.ts.

/** The program does not have this key, so it can neither find out a wallet nor make a code. */
const hash = (what: string, text: string) => createHmac('sha256', sessionSecret()).update(`rooms.${what}:${text}`).digest()

// ---- Codes -----------------------------------------------------------------------------------

const RANDOM = CODE_LENGTH - 3
const letters = (bytes: Uint8Array) => Array.from(bytes, (b) => CODE_LETTERS[b & 31]!).join('')
/** The last letters say that this site has made the code, for friends in this game. So a room of friends never has to be written down. */
const signed = (gameId: string, start: string) => start + letters(hash('code', `${gameId}:${start}`).subarray(0, CODE_LENGTH - RANDOM))
export const newFriendsCode = (gameId: string) => signed(gameId, letters(randomBytes(RANDOM)))
export const isFriendsCode = (gameId: string, code: string) => signed(gameId, code.slice(0, RANDOM)) === code

// ---- In -------------------------------------------------------------------------------------

/** What can be played together right now, or the reason why nothing can. */
function open(view: TogetherView | null): TogetherView {
  if (!view || (!view.ways.length && !view.rests)) fail(409, 'room_off', ROOM_ERRORS.room_off)
  if (view.rests === 'fault') fail(409, 'room_rests', ROOM_ERRORS.room_rests)
  if (!view.ways.length) fail(503, 'room_down', ROOM_ERRORS.room_down)
  return view
}
function where() { return roomsAt() ?? fail(409, 'room_off', ROOM_ERRORS.room_off) }

/** Under which number somebody sits when it is not the one of his wallet or session. Lost with a restart: then he gets a new seat once. */
const persons = new Map<string, string>()
const PERSONS = 10_000
/** Whether this wallet sits in a room of this game in another window. Asked before the run of this ticket begins, because that one ends all others. */
const sitsElsewhere = (row: GameRow, wallet: string | null, session: string | undefined) => wallet !== null && get(`SELECT 1 FROM runs r JOIN sessions s ON s.id = r.session_id
  WHERE r.game_id = ? AND r.wallet = ? AND r.ended_at IS NULL AND r.started_at > ? AND s.room <> 0 AND s.id IS NOT ?`, row.id, wallet, Date.now() - HOUR, session ?? null) !== undefined
/**
 * The person a ticket is for, as a number that says nothing. The program lets nobody change it on a seat, so somebody who
 * signs in between two matches, or whose session ends with a new version of the game, keeps the one he came with. A wallet
 * has one number at a time and so one seat, whichever window it comes from: the newer window gets it.
 */
function personOf(row: GameRow, wallet: string | null, visitor: string | null, session: string, before: string | undefined, elsewhere: boolean): Buffer {
  const number = (who: string) => persons.get(`${row.id}:${who}`) ?? hash('person', `${row.id}:${who}`).toString('base64url'), who = wallet ?? session
  const was = before === undefined || elsewhere ? undefined : get<{ wallet: string | null }>('SELECT wallet FROM sessions WHERE id = ? AND game_id = ? AND visitor IS ? AND room <> 0', before, row.id, visitor)
  const own = number(who), p = was ? number(was.wallet ?? before!) : own
  if (p !== own) persons.set(`${row.id}:${who}`, p)
  if (persons.size > PERSONS) persons.delete(persons.keys().next().value!)
  return Buffer.from(p, 'base64url')
}

/** A run and a ticket for the next match. Nobody else is here: then nothing is made, and he plays alone, unless he opens a public lobby. */
export async function enterRoom(was: GameRow, { want, way, format, code: said, party: from, sessionId }: RoomEntryBody, wallet: string | null, address: string): Promise<RoomAnswer> {
  const at = where()
  await lookAround(SECOND)
  // The ticket with the newest facts counts for the whole room, so they are read after this moment and not before.
  const made = Date.now(), row = gameById(was.id)!, { ways } = open(togetherOf(row))
  const code = said === undefined ? null : readCode(said) ?? fail(400, 'room_code', ROOM_ERRORS.room_code)
  const friends = code !== null && isFriendsCode(row.id, code), link = want === 'friends' || friends
  // Friends would land among strangers with it, or somebody has typed half of it.
  if (want === 'friends' && code !== null && !friends) fail(400, 'room_code', ROOM_ERRORS.room_code)
  // The code of a room of friends, which only somebody has who was in it. With it all of them get to one side, and without it nobody is anybody's friend.
  const party = !link && from !== undefined ? readCode(from) : null, together = party && isFriendsCode(row.id, party) ? party : null
  const visitor = visitorOf(address)
  if (want === 'any' && code === null && !together && hereOf(row, { wallet, visitor }) === 0) return { nobody: true }

  const elsewhere = sitsElsewhere(row, wallet, sessionId), { session, runId } = await enterMatch(row, wallet, address, link, sessionId)
  const p = personOf(row, wallet, visitor, session.sessionId, sessionId, elsewhere), { ways: old, formats, ...times } = factsFor(row)
  const wants = formats?.some((f) => f.id === format) ? format! : null, picked = ways.find((w) => (wants ? w.format === wants : w.way === way)) ?? ways[0]!
  return {
    url: socketUrl(at.url), session,
    ticket: sealTicket({
      v: 1, id: runId, until: Date.now() + TIMES.ticket, game: row.id, met: link ? 'link' : 'open', room: link ? code ?? newFriendsCode(row.id) : code,
      way: picked.way,
      facts: { version: session.version, settings: session.settings, ways: old, ...(formats && { formats }), ...times }, made, ...(formats && { wants, party: together }), ...(want === 'open' && code === null && { opens: true }), chat: settingsOf(row).chat !== false && !stopped('chat'),
      p: p.toString('base64url'), a: visitor, animal: p[0]! % ANIMALS.length, looks: looksOf(session.player, economyOf(row).items),
    }, at.mac),
  }
}

/** For the card behind a link. */
export async function lookInto(row: GameRow, said: string): Promise<RoomLook> {
  const at = where(), code = readCode(said)
  open(togetherOf(row))
  if (!code || !isFriendsCode(row.id, code)) fail(400, 'room_code', ROOM_ERRORS.room_code)
  return await askLook(at, row.id, code) ?? fail(503, 'room_down', ROOM_ERRORS.room_down)
}

// ---- Before and after a match -------------------------------------------------------------------

/** Only somebody with a room session of this game can make us ask the program. */
function inside(row: GameRow, sessionId: string) {
  if (!get('SELECT 1 FROM sessions WHERE id = ? AND game_id = ? AND room <> 0', sessionId, row.id)) fail(404, 'no_session', 'This play session has ended. Reload the game to start a new one.')
}
/** In the countdown: what this match is worth for him. */
export async function worthFor(row: GameRow, match: string, sessionId: string): Promise<MatchWorth> {
  inside(row, sessionId)
  // Without a price or an answer the match goes on without a prize, and he hears that.
  await startMatch(row, match).catch((e: unknown) => logError(`start of match ${match}`, e))
  return worthOfMatch(match, runIn(match, sessionId), sessionId)
}
/** Somebody has reported a line of the chat. His page only has the number of the report, and what was said comes from the program. */
export async function reportFrom(row: GameRow, id: string, sessionId: string): Promise<{ ok: true }> {
  inside(row, sessionId)
  const r = await askReport(where(), id)
  if (!r || r.game !== row.id) fail(404, 'no_report', 'This line could not be reported. Try it once more.')
  putReport(r, get<{ wallet: string | null }>('SELECT s.wallet FROM runs r JOIN sessions s ON s.id = r.session_id WHERE r.id = ? AND r.game_id = ?', r.run, row.id)?.wallet ?? null)
  return { ok: true }
}
/** Afterwards: what it has brought him. waits: ask again a little later, or let the worker do it. */
export async function gotFrom(row: GameRow, match: string, sessionId: string): Promise<MatchGot> {
  inside(row, sessionId)
  const over = await overMatch(row, match).catch((e: unknown) => { logError(`end of match ${match}`, e); return false })
  // Neither the program nor we have ever heard of it.
  if (over === null) return { waits: false, place: null, won: false, prize: 0, lines: [], why: 'broke' }
  return matchGot(match, runIn(match, sessionId), playedIn(match, sessionId))
}
