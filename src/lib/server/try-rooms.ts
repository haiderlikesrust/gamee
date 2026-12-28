import { createHmac, randomBytes } from 'node:crypto'
import { askLook, askReport, socketUrl } from '../../../rooms/ask'
import { inOrder, lobbyWays } from '../lobby'
import { ANIMALS, readCode, ROOM_ERRORS, sealTicket, TIMES, type RoomEntry, type RoomEntryBody, type RoomLook } from '../rooms'
import { buildNumber, tryRoomGame, type TryHere } from '../try-rooms'
import type { PlayerState, PlaySettings, TemplateId } from '../types'
import { putReport } from './chat-reports'
import { roomsAt } from './env'
import { lookAround, lookQuickly, tryAround } from './here'
import { fail, HttpError, logError } from './http'
import { DAY, SECOND } from './rate'
import { isFriendsCode, newFriendsCode } from './rooms'
import { sessionSecret } from './secret'
import { starterOf } from './starters'
import { stopped } from './stops'
import { baseGame } from './try'
import { tryWays } from './try-ways'

// The door to playing a base game of /try/<kind> together. NOTHING IN HERE WRITES INTO THE DATABASE, and it must stay like that:
// no session, no run and no match means that nothing a match brings can ever be asked for, with whatever number. What the page
// of a coin asks our site before and after a match, the page of a try game answers itself: it is for fun. Only a line of the
// chat that somebody reports is kept, as a file.

/** Only our site can make these. The rooms program, which gets the results, does not have the key. */
const hash = (what: string, text: string) => createHmac('sha256', sessionSecret()).update(`try.${what}:${text}`).digest()

const kindOf = (kind: string): TemplateId => starterOf(kind)?.id ?? fail(404, 'not_found', 'There is no such game to try.')

/** The files of the folder are looked at again only after this. Many people come in at the same time. */
const FRESH = 2 * SECOND
const builds = new Map<TemplateId, { at: number; build: ReturnType<typeof baseGame> }>()
async function buildOf(kind: TemplateId) {
  let b = builds.get(kind)
  if (!b || Math.abs(Date.now() - b.at) > FRESH) builds.set(kind, b = { at: Date.now(), build: baseGame(kind) })
  return b.build.catch((e: unknown) => {
    logError(`base game ${kind}`, e)
    throw new HttpError(503, 'not_ready', 'This game cannot be opened right now. Try again in a few minutes.')
  })
}

const off = () => fail(409, 'room_off', 'This game can only be played alone right now.')
const down = () => fail(503, 'room_down', ROOM_ERRORS.room_down)
/** The rooms program, or the reason why nobody can play together. */
async function where() {
  const at = roomsAt() ?? off()
  await lookAround(SECOND)
  const around = tryAround('')
  return around === 'old' ? off() : around ? at : down()
}

/** Everybody without a wallet, on every page. */
const guest = (): PlayerState => ({
  wallet: null, balance: 0, tier: { id: 'everyone', name: 'Everyone', minHold: 0, perks: { scoreMultiplier: 1, extraLives: 0, discount: 0, unlocks: [], items: [] } },
  groups: [], badges: [], inventory: {}, rules: {}, coming: [],
})

/** The number of one window. We make it and keep it nowhere: the page brings it back, so that this window finds its seat again. */
const WINDOW = /^[A-Za-z0-9_-]{24}$/

/**
 * A ticket for the next match. Never "nobody": without a code he comes to whoever is here, and when nobody is, he opens a public lobby
 * that others find. address: only so that one connection cannot fill the rooms. It goes to the program as a number that says nothing.
 */
export async function enterTry(said: string, { want, way, format, code: given, party: from, sessionId: before }: RoomEntryBody, address: string): Promise<RoomEntry> {
  const kind = kindOf(said), game = tryRoomGame(kind), at = await where()
  // The newest version counts for the whole room, so it is read after this moment and not before.
  const made = Date.now(), { hash: build, manifest } = await buildOf(kind), { ways, facts } = tryWays(kind, manifest) ?? off()
  const code = given === undefined ? null : readCode(given) ?? fail(400, 'room_code', ROOM_ERRORS.room_code)
  const friends = code !== null && isFriendsCode(game, code), link = want === 'friends' || friends
  if (want === 'friends' && code !== null && !friends) fail(400, 'room_code', ROOM_ERRORS.room_code)
  const party = !link && from !== undefined ? readCode(from) : null, together = party && isFriendsCode(game, party) ? party : null

  const wanted = ways.find((w) => (format !== undefined ? w.format === format : way !== undefined && w.way === way))
  // The program only looks among lobbies of the same sort, as a team or against each other. So whoever takes whatever comes goes where most people are.
  const around = tryAround(game), full = !wanted && !link && around && around !== 'old' ? inOrder(around.lobbies).find((l) => l.place !== 'full')?.way : undefined
  const picked = wanted ?? ways.find((w) => w.way === full) ?? ways[0]!
  const sessionId = before !== undefined && WINDOW.test(before) ? before : randomBytes(18).toString('base64url')
  const p = hash('person', `${game}:${sessionId}`), version = buildNumber(build), settings: PlaySettings = { dials: {}, look: {}, minutes: 0 }
  return {
    url: socketUrl(at.url), session: { sessionId, version, player: guest(), settings },
    ticket: sealTicket({
      v: 1, id: randomBytes(18).toString('base64url'), until: Date.now() + TIMES.ticket, game, met: link ? 'link' : 'open', room: link ? code ?? newFriendsCode(game) : code, way: picked.way,
      facts: { version, settings, ...facts }, made, ...(facts.formats && { wants: format !== undefined && wanted ? format : null, party: together }), ...(!link && code === null && { opens: true }), chat: !stopped('chat'),
      // Not visitorOf(): that one writes a line into the database every day.
      p: p.toString('base64url'), a: hash('from', `${Math.floor(Date.now() / DAY)}:${address}`).toString('base64url').slice(0, 22), animal: p[0]! % ANIMALS.length, looks: [],
    }, at.mac),
  }
}

/** For the card behind a link of a friend. */
export async function lookIntoTry(said: string, given: string): Promise<RoomLook> {
  const game = tryRoomGame(kindOf(said)), at = await where(), code = readCode(given)
  if (!code || !isFriendsCode(game, code)) fail(400, 'room_code', ROOM_ERRORS.room_code)
  return await askLook(at, game, code) ?? down()
}

/** Who is here. The same for everybody, and one question to the program for all who ask at the same time. */
export async function tryHere(said: string): Promise<TryHere> {
  const kind = kindOf(said), game = tryRoomGame(kind)
  await lookQuickly(FRESH)
  const around = tryAround(game), can = around && around !== 'old' ? tryWays(kind, (await buildOf(kind)).manifest) : null
  if (!can || !around || around === 'old') return { at: Date.now(), on: false, here: 0, ways: [] }
  return { at: Date.now(), on: true, here: around.here, ways: lobbyWays(can.ways, can.facts.formats, around.lobbies) }
}

/** A line of the chat was reported. The page only has a number, and what was said comes from the program. There is no wallet to go with it. */
export async function reportTry(said: string, id: string): Promise<{ ok: true }> {
  const game = tryRoomGame(kindOf(said)), r = await askReport(await where(), id)
  if (!r || r.game !== game) fail(404, 'no_report', 'This line could not be reported. Try it once more.')
  putReport(r, null)
  return { ok: true }
}
