import { z } from 'zod'

// What the chat of a lobby sends between page, rooms program and site, and its limits. rooms.ts puts these messages next to its
// own. What a line may say is in chat.ts, apart from this, because the engine carries rooms.ts and has nothing to do with chat.

/** Of one line, in characters as people count them. */
export const LINE_MOST = 140
/** One line every two seconds, four at once. */
export const TALK = { perSecond: 0.5, atOnce: 4 } as const
/** The same line again within this is dropped. */
export const SAME_MS = 20_000
/** Some lines make sense only together, like a phrase of twelve words with one in each. So what somebody has said within this time is read again with his next line, and at most so many of his lines. */
export const LATELY = 60_000, SAID_KEPT = 11
/** The program remembers so many lines of a room, in memory only, for somebody who reports one. */
export const LINES_KEPT = 40
/** So many of them go with a report. */
export const REPORT_LINES = 20
/** A report is thrown away after this. */
export const REPORT_DAYS = 14

export const TALK_TO = ['all', 'side'] as const
export type TalkTo = (typeof TALK_TO)[number]

/** Lines for a press, without a keyboard. */
export const READY_LINES = ['Good game', 'Follow me', 'Wait for me'] as const

/** What opens the chat in a game. Another one than Enter where the game needs that itself. */
export const CHAT_KEYS = ['Enter', 'T', 'Y'] as const
export type ChatKey = (typeof CHAT_KEYS)[number]

// ---- Why a line does not go out ---------------------------------------------------------------

export const NOT_SENT = {
  empty: 'Write something first.',
  long: `A line has ${LINE_MOST} characters at most.`,
  link: 'Links, site names and phone numbers cannot be sent here. After a full stop, leave a space.',
  address: 'Addresses of wallets and coins cannot be sent here.',
  wallet: 'Nothing about wallets, secret words or sending money can be sent here. Nobody from Ploot ever asks for that.',
  words: 'This looks like the secret words of a wallet. Never write them down for anybody, not here and not anywhere else.',
  fast: 'Too fast. Wait a moment.',
  same: 'You have just said that.',
  side: 'You are on no side right now, so nobody got it.',
  off: 'The chat is off here.',
} as const satisfies Record<string, string>
export type NotSent = keyof typeof NOT_SENT

// ---- What goes over the wire ------------------------------------------------------------------------

const REPORT_ID = /^[A-Za-z0-9_-]{16,40}$/
/** Page to program. There is no field for the sender: the connection says who it is. */
export const talkUp = () => [
  z.object({ t: z.literal('chat'), to: z.enum(TALK_TO), text: z.string().min(1).max(600) }),
  /** n: of the line. The program keeps what this person has seen, and says under which number. */
  z.object({ t: z.literal('report'), n: z.number().int().positive() }),
] as const
/** n: goes up with every line of the room. who: this person in this room, a number that nobody else gets, also not whoever sits on his seat later. */
export interface ChatLine { n: number; seat: number; who: number; name: string; side?: number; to: TalkTo; text: string }
export const talkDown = () => [
  /** Whether people can write here now. A program from before never says it, and then there is no chat. sides: "my side" means something. */
  z.object({ t: z.literal('talk'), on: z.boolean(), sides: z.boolean() }),
  z.object({ t: z.literal('line'), n: z.number().int().positive(), seat: z.number().int().min(0).max(63), who: z.number().int(), name: z.string().max(40), side: z.number().int().optional(), to: z.enum(TALK_TO), text: z.string().max(600) }),
  z.object({ t: z.literal('unsaid'), why: z.enum(Object.keys(NOT_SENT) as [NotSent, ...NotSent[]]) }),
  /** The page hands this number to our site, which fetches the lines from the program. null: nothing was kept. */
  z.object({ t: z.literal('reported'), id: z.string().regex(REPORT_ID).nullable() }),
] as const

/** Behind the address of the question for numbers, while the owner has the chat off. A program from before does not look at it. */
export const CHAT_OFF = 'chat=off'
/** What the program gives our site for one report. No wallet: it does not know any. run: of the person whose line it is, which our site can look up. */
export interface Report { id: string; game: string; open: boolean; ago: number; run: string; by: string; n: number; lines: (ChatLine & { ago: number })[] }
export const reportSchema = /* @__PURE__ */ (() => z.object({
  id: z.string().regex(REPORT_ID), game: z.string().max(64), open: z.boolean(), ago: z.number().min(0), run: z.string().max(64), by: z.string().max(64), n: z.number().int(),
  lines: z.array(z.object({ n: z.number().int(), seat: z.number().int(), who: z.number().int(), name: z.string().max(40), side: z.number().int().optional(), to: z.enum(TALK_TO), text: z.string().max(600), ago: z.number().min(0) })).min(1).max(REPORT_LINES),
}))()
/** POST /api/games/[slug]/rooms/report */
export const reportBody = /* @__PURE__ */ (() => z.object({ id: z.string().regex(REPORT_ID), sessionId: z.string().max(40) }))()
/** What the rooms program puts away for one report, on its own clock. */
export type Kept = Omit<Report, 'id' | 'game' | 'ago' | 'lines'> & { at: number; lines: (ChatLine & { at: number })[] }
/** On the admin page. */
export interface ReportView { id: string; at: number; game: string; mint: string | null; open: boolean; /** Of the person whose line it is, when he was signed in. */ wallet: string | null; /** Reports about the same wallet that are still here. */ times: number; n: number; lines: Report['lines'] }
