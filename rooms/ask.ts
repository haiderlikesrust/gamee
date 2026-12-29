import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { ASK_MOST, PROGRAM_PATHS, readMatches, ROOM_MOST, ROOM_WAYS, type Mac, type RoomLook, type RoomMatch, type RoomStats } from '../src/lib/rooms'
import { CHAT_OFF, reportSchema, type Report } from '../src/lib/chat-wire'
import { openLobbies } from '../src/lib/lobby'
import { NONCE, PROOF, proofOf } from './key'

// The questions of our site to the program, from server to server. For src/lib/server/rooms.ts and for the tests.
// Every answer is null when there is none, when it makes no sense, and when it does not come from a program with our key or
// belongs to another question. That is never the same as "I do not know this match".

/** url: ROOMS_URL, without a path. mac: macOf(roomsKey(secret, number)). */
export interface Where { url: string; mac: Mac; /** Milliseconds. */ patience?: number }

/** What is wrong with ROOMS_URL, in one sentence, or null. Somebody between the two servers could invent results. */
export function urlProblem(url: string): string | null {
  const u = URL.parse(url)
  if (!u || !['http:', 'https:'].includes(u.protocol)) return 'ROOMS_URL has to look like https://rooms.example.com'
  if (u.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) return 'ROOMS_URL has to begin with https://, except on the same computer'
  return u.pathname === '/' && !u.search && !u.hash ? null : 'ROOMS_URL is only the address, without anything behind it'
}
/** Where a page connects. */
export const socketUrl = (url: string) => `${url.replace(/^http/, 'ws').replace(/\/$/, '')}${PROGRAM_PATHS.socket}`

async function ask({ url, mac, patience = 3000 }: Where, path: string, what: string, body?: object): Promise<string | null> {
  const nonce = randomBytes(18).toString('base64url')
  try {
    const res = await fetch(url.replace(/\/$/, '') + path, {
      method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${mac(what)}`, 'Content-Type': 'application/json', [NONCE]: nonce }, body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(patience), redirect: 'error', cache: 'no-store',
    })
    const text = res.ok ? await res.text() : null
    return text !== null && res.headers.get(PROOF) === proofOf(mac, nonce, text) ? text : null
  } catch {
    return null
  }
}
function parsed<T>(schema: z.ZodType<T>, text: string | null): T | null {
  try { return text === null ? null : schema.safeParse(JSON.parse(text)).data ?? null } catch { return null }
}
const whole = z.number().int().min(0)
const lookShape: z.ZodType<RoomLook> = z.object({ names: z.array(z.string().max(40)).max(ROOM_MOST), people: whole, most: whole, way: z.enum(ROOM_WAYS).nullable(), phase: z.enum(['waiting', 'countdown', 'match', 'result']), left: z.number().nullable(), late: z.enum(['now', 'seat', 'next']).optional() })
const statsShape = z.object({ people: whole, games: z.record(z.string(), whole), open: z.record(z.string(), whole), lobbies: openLobbies.optional().catch(undefined), tries: z.boolean().optional().catch(undefined) })
/** tries: this program has rooms for the try pages. One from before does not say it. */
export type Around = RoomStats & { open: Record<string, number>; tries?: boolean }

/** At most ASK_MOST at once. In the list null means: the program does not know this match, so it brings nothing. */
export async function askMatches(at: Where, ids: readonly string[]): Promise<(RoomMatch | null)[] | null> {
  if (ids.length > ASK_MOST) throw new Error(`Ask about at most ${ASK_MOST} matches at once`)
  const text = await ask(at, PROGRAM_PATHS.matches, 'matches', { ids })
  return text === null ? null : readMatches(text, ids)
}
export const askLook = async (at: Where, game: string, code: string) => parsed(lookShape, await ask(at, PROGRAM_PATHS.look, `look:${code}`, { game, code }))
/** games: everybody in rooms, for cards. open: those whom a stranger could meet, for `here`. */
export const askStats = async (at: Where, chatOff = false): Promise<Around | null> => parsed(statsShape, await ask(at, `${PROGRAM_PATHS.stats}${chatOff ? `?${CHAT_OFF}` : ''}`, 'stats'))
/** One report from the chat. The number comes from a page, and what is in it only from the program. */
export const askReport = async (at: Where, id: string): Promise<Report | null> => { const r = parsed(reportSchema, await ask(at, PROGRAM_PATHS.report, `report:${id}`, { id })); return r?.id === id ? r : null }
