import { z } from 'zod'
import type { GameRule, GameSetup, Played } from './bridge'
import { factsMore, FIT, FORMAT_ID, matchMore, OLD_SAYS, placesSchema, receiptMore, runsMore, saysShape, seatMore, ticketMore, type GoMore, type ManifestMatch, type MatchFormat } from './match-parts'
import { CHAT_KEYS, talkDown, talkUp, type ChatKey, type Kept } from './chat-wire'
import type { OpenLobby } from './lobby'
import type { GamePlayer, Item, PlaySession, PlaySettings, Tier } from './types'

// Playing together: every type, limit and parser that more than one part needs.
// The plan behind it is docs/MULTIPLAYER.md. The program itself is rooms/, and docs/ROOMS.md is about running it.
//
// Four sides talk to each other, and only neighbours do:
//   the game (sandboxed frame) <-> our page <-> the rooms program <-> our site
//
// Rules for this file:
// - No Node, no page, no value from types.ts or bridge.ts, only their types. Both import from here.
// - Everything with zod stands in a function marked PURE. The engine bundle gets this file through
//   bridge.ts, and without the mark every game would download zod.
// - Runs alone and matches with others both earn. The program only says what it saw, in a receipt, and only to our site,
//   which asks for it from server to server. What that is worth is decided by the site alone, in lib/matches.ts and
//   lib/limits.ts. No message to a game in a room, no ticket and no receipt names a wallet, a balance or a sum.

// ---- The basic words -----------------------------------------------------------

/** Most people in one room, in any game: measured, see docs/ROOMS.md. The number of one game stands in its manifest. */
export const ROOM_MOST: number = FIT.people
/** The most that one way of `rooms` in a manifest and settings.together can say. More people need a format, see match.ts. */
export const WAY_MOST = 8

/** team: together against the game. versus: against each other. */
export const ROOM_WAYS = ['team', 'versus'] as const
export type RoomWay = (typeof ROOM_WAYS)[number]
export const WAY_NAMES: Record<RoomWay, string> = { team: 'As a team', versus: 'Against each other' }

/**
 * How people meet in "versus".
 * race: side by side, nobody can hurt anybody. Also a puzzle on the same board.
 * fight: they can hit each other and come back after 3 s. Points decide.
 * last: they can hit each other and nobody comes back. The last person or side that is left wins.
 * turns: exactly two, one after the other.
 */
export const ROOM_KINDS = ['race', 'fight', 'last', 'turns'] as const
export type RoomKind = (typeof ROOM_KINDS)[number]
export const KIND_NAMES: Record<RoomKind, string> = { race: 'Side by side', fight: 'Fight for points', last: 'Last one standing', turns: 'Turn by turn' }

/**
 * How the people of a room met. open: the program put them together. link: they chose each other, so a win over each other
 * earns nothing. sessions.room says the same for every run (1 open, 2 link), and the database refuses a run in a match of
 * the other sort. So nobody can come into an open room by a link and win there.
 */
export const MET = ['open', 'link'] as const
export type Met = (typeof MET)[number]

export type WayOrBoth = RoomWay | 'both'

/**
 * False until one paid AI build has added a way to a game that did not have it, and it worked. Until then the
 * page only offers ways the game can do, and checkSettings refuses the others. Nothing says "the AI builds this".
 */
export const AI_BUILDS_ROOMS: boolean = false

// ---- What a creator decides: one more field in settingsSchema -------------------

/** Left out: nobody was asked, so one player. There is no default on purpose. The page always sends the whole object. */
export const togetherSchema = /* @__PURE__ */ (() => z.object({
  way: z.enum(['alone', 'team', 'versus', 'both']),
  /** Which kind of "versus". Left out: the first one the game can do. One kind at a time, so nobody has to choose before he plays. */
  as: z.enum(ROOM_KINDS).optional(),
  /** Most people in one game. Left out: as many as the game can take, also in a later version. */
  most: z.number().int().min(2).max(WAY_MOST).optional(),
}))()
export type Together = z.infer<typeof togetherSchema>

/** Where a contest, an event or a coin rule counts: `counts` in their schemas. Left out: everything this game can do. */
export const COUNTS = ['alone', 'team', 'versus'] as const
export type Counts = (typeof COUNTS)[number]
export const countsSchema = /* @__PURE__ */ (() => z.array(z.enum(COUNTS)).min(1).max(COUNTS.length)
  .refine((c) => new Set(c).size === c.length, 'counts lists the same thing twice'))()

/** A new "when" of a rule. The site knows it from the receipt, so no game can report it. first 3: in the first three, but never more than half of the people who can win. Without coins somebody is not one of them. */
export const wonSchema = /* @__PURE__ */ (() => z.object({ on: z.literal('won'), first: z.number().int().min(1).max(3).default(1) }))()

/** Nobody can win over somebody who holds less, whatever a creator sets. Without it a wallet would cost nothing. Whole coins. */
export const LEAST_HOLD = 10_000
/**
 * treasury.matchPrize: whoever wins a match against others gets a part of the prize pot. Left out: no such prize.
 * share: percent of the pot for one match with 7 others who can win. The limits stand in lib/limits.ts: matchTakes().
 */
export const matchPrizeSchema = /* @__PURE__ */ (() => z.object({ share: z.number().min(0.5).max(5), minHold: z.number().int().min(LEAST_HOLD).max(1_000_000_000).default(LEAST_HOLD), places: placesSchema.optional() }))()
export type MatchPrize = z.infer<typeof matchPrizeSchema>

/** Finished parts that were found in a prompt. The page shows each with its words and a button. Nothing goes in by itself. */
export type SaidPart = { said: string } & (
  | { take: 'together'; together: Together }
  /** A whole way to play, see match.ts. shown: what we took because nobody said it. near: the game cannot do all that was asked, and this is what comes closest. */
  | { take: 'format'; format: MatchFormat; shown: string[]; near?: true }
  /** The winner of a match gets a part of the prize pot. */
  | { take: 'prize'; share: number }
  /** New games send their fees into the event savings. For prizes of matches they have to go into the prize pot, for an event they stay there. */
  | { take: 'fees'; to: 'prizes' | 'events' }
  /** "No chat": people cannot write to each other. */
  | { take: 'quiet' }
  /** "Every friday at 8pm": an event that counts matches and "players beaten". Opens the form for events. */
  | { take: 'big'; share: number }
)
/** What the words ask for and nobody gets here like that. It is said, never left out without a word. */
export const SAID_NOT = {
  whole: 'No match pays the whole pot, or the next winner would get nothing. The winner gets up to 5% of it. Matches and short contests together pay at most 20% of it in 24 hours, so the more matches a day, the smaller each prize.',
  half: 'An event pays at most half of the event savings, so that there is something left for the next one.',
  crowd: 'Up to {n} people fit into one match. More can play in several matches at the same time, and an event counts all of them.',
  stake: 'Nobody pays to join, and nobody loses coins. Prizes come from the prize pot, and trading fills it.',
  sol: 'Prizes are paid in the coin of the game.',
  kind: 'This kind of game cannot do that yet.',
  format: 'This game cannot be played like that yet.',
} as const satisfies Record<string, string>
/** What the prompt says about playing together. parts: to accept. not: to read. Both empty is null in the plan. */
export interface TogetherSaid { parts: SaidPart[]; not: { said: string; why: keyof typeof SAID_NOT; /** The number for {n}. */ n?: number; /** The whole sentence, when it depends on the wish. */ text?: string }[] }

// ---- What a game can do: one more field in manifestSchema -----------------------

/** `rooms` in manifest.json. The code has to do every way that stands here. The engine has a copy of this check in manifest.ts. */
export const manifestRoomsSchema = /* @__PURE__ */ (() => z.array(z.object({
  way: z.enum(ROOM_WAYS),
  /** Only for versus. Left out: race. A game can list several kinds, and the creator picks one. */
  as: z.enum(ROOM_KINDS).optional(),
  /** Only for last: people on one side. Left out: everybody for himself. Then the last side that is left wins. */
  side: z.number().int().min(2).max(4).optional(),
  /** Most people with which it still plays well. */
  most: z.number().int().min(2).max(WAY_MOST),
  /** For the page. {n} becomes the number that counts: "Up to {n} drivers in one race." */
  line: z.string().trim().min(1).max(60),
  /** The game or the engine can play an empty place. */
  bots: z.boolean().default(false),
})).max(5).default([])
  .refine((r) => new Set(r.map((x) => `${x.way} ${x.way === 'versus' ? x.as ?? 'race' : ''}`)).size === r.length, 'rooms lists the same way twice')
  .refine((r) => r.every((x) => x.side === undefined || (x.as === 'last' && x.most >= x.side * 2)), '"side" is only for "last", with room for two sides')
  .refine((r) => r.every((x) => x.way === 'versus' || x.as === undefined), '"as" is only for the way "versus"')
  .refine((r) => r.every((x) => x.as !== 'turns' || x.most === 2), 'A game with turns is for exactly 2 people'))()
export type ManifestRoom = z.infer<typeof manifestRoomsSchema>[number]

/** `versions.rooms`: what our room test said about a version. null: it has no ways, or was never tested. */
export type RoomsTested = 'works' | 'broken' | null

// ---- What the pages show --------------------------------------------------------

export interface RoomWayView { way: RoomWay; as: RoomKind | null; most: number; /** People on one side. 1: everybody for himself. */ side: number; line: string; bots: boolean
  /** Only when the creator has shaped it: the id of the format, its name, and all of it in short sentences. */
  format?: string; name?: string; lines?: string[]; /** Against others, and a win brings no coins: see forPoints() in match.ts. */ points?: true }
/** GameDetail.together. null there: one player, or this site has no rooms program. */
export interface TogetherView {
  /** What players can choose right now. Empty while it rests. */
  ways: RoomWayView[]
  /** What the creator chose and the live version cannot do. It never offers another kind in its place. */
  waits: { way: RoomWay; as: RoomKind | null; name?: string }[]
  /** fault: our test found a problem in this version. away: the rooms program does not answer. */
  rests: 'fault' | 'away' | null
}

/**
 * The only place that decides whether and how a game can be played together. The server calls it for togetherOf(row),
 * the studio for what is not saved yet. A way works when the manifest has it and our own test has passed.
 */
export function waysOf(chosen: Together | undefined, rooms: readonly ManifestRoom[], tested: RoomsTested): TogetherView {
  if (!chosen || chosen.way === 'alone') return { ways: [], waits: [], rests: null }
  const { most: limit = WAY_MOST, way: wish } = chosen
  const wanted = wish === 'both' ? ROOM_WAYS : [wish]
  const kind = (r: ManifestRoom) => (r.way === 'versus' ? r.as ?? 'race' : null)
  const has = wanted.flatMap((w) => rooms.find((r) => r.way === w && (w === 'team' || !chosen.as || kind(r) === chosen.as)) ?? [])
  const ways = has.map((r): RoomWayView => {
    const side = r.side ?? 1, most = Math.max(2 * side, Math.min(r.most, limit))
    return { way: r.way, as: kind(r), most, side, line: r.line.replaceAll('{n}', String(most)), bots: r.bots }
  })
  return {
    ways: tested === 'works' ? ways : [], rests: has.length > 0 && tested !== 'works' ? 'fault' : null,
    waits: wanted.filter((w) => !has.some((r) => r.way === w)).map((way) => ({ way, as: way === 'versus' ? chosen.as ?? null : null })),
  }
}

/** Added to GameCard. */
export interface CardTogether {
  /** Most people in one game. null when it cannot be played together right now. */
  playWith: number | null
  /** People in rooms of this game right now. 0 below two, because "1 is waiting" helps nobody. */
  inRooms: number
}
/** Added to GameDetail. */
export interface DetailTogether {
  together: TogetherView | null
  /**
   * Other people who play this game now: in open rooms, and those with a run alone that began within TIMES.recent and
   * has not ended. Never the one who asks (wallet, or visitor when signed out). 0: Play starts a run alone, at once.
   */
  here: number
  /** What the winner of a match gets now, in whole coins, with everybody there and with one other. null: no such prize, or the pot is empty. */
  winNow: { most: number; least: number; /** With so many people in it a match has a prize. Only while the pot is too small for the smallest match. */ from?: number; /** The most for one winner in each format, by its id. */ by?: Record<string, number> } | null
}
/** Added to GamePlan. match: what this game can do when its creator shapes a format. */
export interface PlanTogether { rooms: ManifestRoom[]; match?: ManifestMatch; together: TogetherSaid | null }
/** Added to PublicConfig. False without ROOMS_URL: then no page has a word about playing together. */
export interface ConfigTogether { together: boolean }

// ---- People ---------------------------------------------------------------------

/** The colour belongs to the seat, so a name also says who that is on the screen. No black, white or brown: they read badly next to an animal. */
export const SEAT_COLORS = [
  { name: 'Red', hex: '#e5484d' }, { name: 'Blue', hex: '#3e7bfa' }, { name: 'Yellow', hex: '#f5c518' }, { name: 'Green', hex: '#30a46c' },
  { name: 'Purple', hex: '#8e4ec6' }, { name: 'Orange', hex: '#f76b15' }, { name: 'Pink', hex: '#ec5fa8' }, { name: 'Teal', hex: '#12a5a5' },
] as const

/** The animal belongs to the person. None that is an insult somewhere, and none from the market (bull, bear, whale). */
export const ANIMALS = [
  'Fox', 'Otter', 'Owl', 'Hare', 'Lynx', 'Heron', 'Badger', 'Seal', 'Panda', 'Koala', 'Falcon', 'Gecko', 'Moose', 'Puffin', 'Raven', 'Robin',
  'Stork', 'Swan', 'Tiger', 'Turtle', 'Wolf', 'Zebra', 'Beaver', 'Crane', 'Dolphin', 'Finch', 'Hedgehog', 'Ibis', 'Jaguar', 'Lemur', 'Penguin', 'Kiwi',
] as const

const colorName = (seat: number) => SEAT_COLORS[seat % SEAT_COLORS.length]!.name
/** "Red Fox". Nobody types a name. */
export const personName = (seat: number, animal: number) => `${colorName(seat)} ${ANIMALS[animal % ANIMALS.length]!}`
/** "Blue computer". A computer player is always called one. */
export const computerName = (seat: number) => `${colorName(seat)} computer`

/**
 * loading: the game is not ready yet. watching: comes in with the next match. out: beaten in a match where nobody comes back,
 * or finished. away: hidden or without a connection. A computer plays then if the game has one, but never in "last" and never in a duel.
 */
export type PersonState = 'loading' | 'here' | 'playing' | 'out' | 'watching' | 'away'
export interface Person {
  /** From 0. Stays the same until this person leaves the room. */
  seat: number
  name: string
  /** Only in a match of sides, and as soon as it is drawn. His colour and the colour in his name are the ones of the side. */
  side?: number
  /** Ids of the looks this person really owns, from the signed ticket. Never from a message. */
  looks: string[]
  state: PersonState
}

// ---- The room as everybody in it sees it ------------------------------------------

/**
 * waiting: friends, until somebody presses Start. Also a "last" with one person, a duel without a second person in a game that has no computer players,
 * and an open room with one person left after a match: nothing starts by itself then, and the large button is "Play alone",
 * because against computers only nobody can win anything. As soon as somebody comes, it goes on with the countdown.
 */
export type RoomPhase = 'waiting' | 'countdown' | 'match' | 'result'

/** The same for everybody but `seat`. The program sends it, the page hands it on to the game as it is. There is no code and no link in it. */
export interface RoomInfo {
  /** Your own. */
  seat: number
  people: Person[]
  way: RoomWay
  as: RoomKind | null
  most: number
  /** People on one side, 1 when everybody is for himself. Who is on which: sideOf(). */
  side: number
  bots: boolean
  phase: RoomPhase
  /** Milliseconds until the next phase. null: it waits for people, or a match without a set end. */
  left: number | null
  /** Who runs the enemies and the computer players. null only when everybody is hidden or away. */
  host: number | null
  /** 1 to 255, then 1 again. Goes up with every new host. What an old host still sends is thrown away. */
  era: number
  /** Counts the matches of this room, from 1. 0 before the first. */
  match: number
  /** The format that is played or comes next, see match.ts. Missing in a game without formats. */
  format?: string
  /** Only in a public lobby that somebody has opened, until its first match: it waits for people, and these seats have pressed Start. */
  starts?: number[]
}

/**
 * Who can come into a match that runs. now: at once. seat: takes a computer's place until the first has finished. next: waits, and watches.
 * For now and seat the host sends a parcel: what lives and where, and the STORY of the match. The story is every shared
 * call, every send() of the game to all, every death of a shared enemy, "left" and "joined", in their order, with n and at.
 * The new screen runs startRun and then the story through the same functions, without sound, effects, points and its own
 * sends, with nobody being `me` and ctx.time.now as it was. Then it sets what lives to its place. Every engine keeps the
 * story, so every host has it. A story that does not fit LIMITS.parcel: this person comes in with the next match.
 */
export const LATE: Record<'team' | RoomKind, 'now' | 'seat' | 'next'> = { team: 'now', fight: 'now', race: 'seat', last: 'next', turns: 'next' }
export const lateInto = (way: RoomWay, as: RoomKind | null) => LATE[way === 'team' ? 'team' : as ?? 'race']

/**
 * done: all have finished. last: one person or side is left. host: the game says so: as a team the host's, against each other
 * more than half of them, or a changed host could end it in the second in which he is ahead. Never in "last". joined: a duel
 * against the computer ended because a person came. gone: the other one of two stayed away. restart: the program goes down, so nobody has won.
 */
export const OVER_WHY = ['done', 'last', 'host', 'time', 'joined', 'gone', 'restart'] as const
export type OverWhy = (typeof OVER_WHY)[number]

// ---- Last one standing -------------------------------------------------------------
// The program, the engine, the site and every test use the same few lines here.
//
// Every browser says only "done": I am out. So everybody who is beaten has said it himself, and nobody has to believe the
// winner. The program puts its own clock on it and ends the match alone. Computers can stand in empty places, but they are
// never counted: when one person is left it is over, however many of them still stand.

/** Which side the place `i` of "go".seats is on. Computers fill up behind. */
export const sideOf = (i: number, side: number) => Math.floor(i / side)

/**
 * rows: one for each person who was in it from the start. out: when he was beaten or left for good, null while he is in.
 * left: sides that are still in. since: when it came down to one or none. places: for each row, 1 is the best.
 * Who is out within TIMES.tie of the very last one shares the first place with him.
 */
export function lastOf(rows: readonly { side: number; out: number | null }[]): { left: number; since: number | null; places: number[] } {
  const sides = new Map<number, number>()
  for (const r of rows) sides.set(r.side, Math.max(sides.get(r.side) ?? 0, r.out ?? Infinity))
  const outs = [...sides.values()].toSorted((a, b) => b - a), left = outs.filter((o) => o === Infinity).length
  const end = outs[0] ?? 0, first = (o: number) => (left > 0 ? o === Infinity : o >= end - TIMES.tie)
  const place = (o: number) => (first(o) ? 1 : 1 + outs.filter((x) => first(x) || x > o).length)
  return { left, since: left > 1 ? null : outs[1] ?? outs[0] ?? null, places: rows.map((r) => place(sides.get(r.side)!)) }
}
/** Whether the program ends the match now. It waits for TIMES.tie, because the last two can fall in the same moment. */
export function lastOver(rows: Parameters<typeof lastOf>[0], now: number): boolean {
  const { left, since } = lastOf(rows)
  return left === 0 || (left === 1 && since !== null && now >= since + TIMES.tie)
}

export interface Ring { x: number; z: number; r: number }
/** next: where it goes to. closing: it moves. hurt: how much of the whole health one second outside costs. */
export interface Zone extends Ring { next: Ring; closing: boolean; hurt: number }
/** Parts of the ground that are left after each of the four steps, and what a second outside costs in it. */
const RINGS = [1, 0.6, 0.35, 0.15, 0] as const, HURT = [0.03, 0.05, 0.1, 0.2] as const
/** The same numbers on every screen for the same seed. */
const dice = (seed: number, i: number) => { let t = Math.imul(seed ^ (i * 0x9e3779b1), 0x85ebca6b); t = Math.imul(t ^ (t >>> 13), 0xc2b2ae35); return ((t ^ (t >>> 16)) >>> 0) / 0x1_0000_0000 }
/**
 * The ring that brings the last ones together. at: match clock. length: of the match. ground: the largest ring.
 * The first fifth is quiet, then four steps: half of each the ring stands and shows where it goes, half of it it moves. At
 * `length` nothing is left, and everybody loses health until one stands. A game without a ground uses only `hurt`, from
 * the end of the quiet part. Nobody sends this over the wire: clock, seed and ground are the same everywhere.
 */
export function zoneAt(at: number, whole: number, seed: number, ground: Ring, pace: 'slow' | 'normal' | 'fast' = 'normal'): Zone {
  const length = pace === 'fast' ? whole * 0.6 : whole, quiet = pace === 'slow' ? length / 2 : length / 5, step = (length - quiet) / 4, passed = Math.max(0, at - quiet) / step
  const ring = (n: number): Ring => {
    let c = { ...ground }
    for (let i = 1; i <= n; i++) {
      const r = ground.r * RINGS[i]!, way = dice(seed, i * 2) * Math.PI * 2, far = Math.sqrt(dice(seed, i * 2 + 1)) * (c.r - r)
      c = { x: c.x + Math.cos(way) * far, z: c.z + Math.sin(way) * far, r }
    }
    return c
  }
  const i = Math.min(3, Math.floor(passed)), a = ring(i), next = ring(i + 1), p = Math.min(1, Math.max(0, (passed - i) * 2 - 1)), mix = (u: number, v: number) => u + (v - u) * p
  return { x: mix(a.x, next.x), z: mix(a.z, next.z), r: mix(a.r, next.r), next, closing: p > 0 && p < 1, hurt: at < quiet ? 0 : HURT[i]! }
}
/** How long a "last" is. After it the ring is closed, and TIMES.lastEnd later the program ends it: whoever still stands shares the first place. */
export const lastLength = (minutes: number) => (minutes > 0 ? minutes * 60_000 : TIMES.last)

// ---- Limits -----------------------------------------------------------------------

/** Bytes of one body, and how often. The page counts them for its own game, the program counts them again for everybody. */
export const LIMITS = {
  /** Newest wins. Above the rate it is dropped without a word. */
  state: { person: 1024, host: 4096, perSecond: 20 },
  /**
   * All arrive, in one order. The engine puts what happens within TIMES.gather for the same receiver into one message, so
   * a shotgun is one event. ctx.rng counts from the number of the message and the place in it. What is above the rate
   * waits in the engine and goes out later. The engine never drops an event, and the program closes with 4008 only far above it.
   */
  event: { person: 512, host: 2048, perSecond: 20 },
  /** room.state as a whole, newest wins. Host only. */
  keep: { person: 0, host: 4096, perSecond: 5 },
  /** For somebody who comes late: what lives, and the story of the match (see LATE). Host only, and only after "need". */
  parcel: { person: 0, host: 32_768, perSecond: 8, parts: 4 },
  /** Bytes per second: one person, a host, one room. */
  rate: { person: 12_288, host: 49_152, room: 65_536 },
  /** The match's events the program keeps, for somebody whose connection was gone. Older than that: he comes in like somebody late. */
  log: 65_536,
  /** One text message from a page. The ticket is the largest, also with five formats in it. */
  text: 8192,
  /** And from the program. "room" with 24 people and twelve looks each has up to 14 KB, and "load" carries the facts. */
  textDown: 32_768,
  /** ws closes above this before the message is complete. */
  frame: 33_792,
  /** Waiting to be sent to one person: from here states are skipped, from there the connection is closed. */
  behind: { skip: 65_536, close: 524_288 },
  piles: { least: 2, most: 8, cards: 120, names: 500 },
  looks: 12,
  /** The whole program, connections without a ticket (in all, per address), seats per address (in all, in one open room). */
  program: { people: 2000, unknown: 200, unknownPerAddress: 20, perAddress: 32, perAddressInOpenRoom: 2 },
} as const

/** Milliseconds. */
export const TIMES = {
  /** How long a ticket can be used. Once. */
  ticket: 30_000,
  /** To send the ticket after connecting. */
  enter: 5000,
  ping: 5000,
  /** No answer to a ping. */
  silent: 10_000,
  /** What is gathered for one packet. */
  gather: 50,
  /** Everybody has 20 s to load before a match starts without them. */
  load: 20_000,
  countdown: 3000,
  /** Against strangers, when a win can earn. In this time the site works out what the match is worth and sets the prize aside. */
  countdownPrize: 5000,
  /** Nobody waits for strangers: a match with one person starts at once. */
  countdownAlone: 500,
  /** The result in a room of strangers. Then the next match starts by itself, when at least two are there. */
  result: 12_000,
  /** Hidden or without a connection: then a computer player takes over. */
  away: 5000,
  /** Then the seat is free. While friends wait for a start it is awayWaiting. */
  gone: 60_000,
  awayWaiting: 600_000,
  /** Without a word from the host. Then another one is host. */
  hostSilent: 1500,
  /** After the first person is done, the others have this long. */
  doneRace: 45_000,
  doneTurns: 10_000,
  /** Somebody has asked for cards. Whoever stays silent for so long gets them all the same, or he could hold up a duel for ever. */
  deal: 10_000,
  /** Somebody says that a duel is over and the other one never agrees: so long, and then he is "done". Longer than gone, so whoever pulls his cable has lost by then. */
  agree: 75_000,
  /** One match when the creator has set no length. With one it is that length and a minute. */
  match: 1_800_000,
  /** A "last" when the creator has set no length, and how long after its length the program ends it. */
  last: 300_000,
  lastEnd: 30_000,
  /** Out within this of the last one: the same place. */
  tie: 1000,
  /** In "last" nobody plays for somebody whose connection is gone. After this, ALL HIS BREAKS IN THE MATCH TOGETHER, he is out, from the moment it was gone the last time. Else a cut in the right second would save him again and again. Hidden is not gone: his figure stands there. */
  lastAway: 10_000,
  /** A game says its own score so often, so that whoever leaves keeps his points. */
  score: 5000,
  /** After "over" the program waits so long for "result", then the receipt is ready. As long as a phone needs to come back after a short break. */
  results: 6000,
  /** The program keeps a receipt so long. So a site that is being updated loses nobody's prize. */
  receipt: 3_600_000,
  /** The site asks about every match that is not over so often. Prize money of a match nobody plays any more is free again after this. */
  askAgain: 10_000,
  /** So long after the start the site can still set a prize aside. Later somebody could know how it ends. */
  slip: 5000,
  /** An empty room is forgotten after this. Its link still works: whoever opens it next is the first one there. */
  empty: 60_000,
  /** Quick join waits for a match that starts within this, before it takes a running one. */
  soon: 15_000,
  /** A public lobby that somebody has opened begins so long after the second person has come, or at once when it is full or all have pressed Start. */
  opened: 15_000,
  /** After this without "welcome" the page sends "alone", and a normal run starts. The frame is still the one for one player. */
  giveUp: 3000,
  /** A run alone that began within this and has not ended counts as somebody who is here. Closed tabs leave such runs open, so it is short. */
  recent: 600_000,
} as const

/**
 * Below this ping and with frames shorter than this somebody is a good host. Among good ones the longest here wins. If
 * nobody is good, the best of those who are not hidden or away is host all the same: a slow host is better than enemies
 * that stand still, and in our own room test every picture is slow. A good one takes over only after 5 s of being better.
 */
export const HOST_FIT = { ping: 250, frame: 100 } as const

/** Lets `burst` through at once and `perSecond` over time. The clock comes from outside, so tests need no waiting. */
export function meter(perSecond: number, burst = perSecond) {
  let left = burst, last = -1
  return (now: number, n = 1): boolean => {
    if (last >= 0) left = Math.min(burst, left + (Math.max(0, now - last) / 1000) * perSecond)
    last = now
    if (left < n) return false
    left -= n
    return true
  }
}

// ---- Code and link ------------------------------------------------------------------

/** 32 letters and digits without I, L, O and U, so none can be mistaken for another. */
export const CODE_LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
export const CODE_LENGTH = 10
const CODE = /^[0-9A-HJKMNP-TV-Z]{10}$/
/** Also forgives small letters, and O, I and L for the digits they look like. */
export function readCode(text: unknown): string | null {
  if (typeof text !== 'string' || text.length > 40) return null
  const code = text.trim().toUpperCase().replaceAll('O', '0').replace(/[IL]/g, '1')
  return CODE.test(code) ? code : null
}
/** The code stands after #, which browsers never send to a server. So it is in no log and in no link preview. */
export const roomPath = (slug: string, code: string) => `/play/${slug}#room=${code}`
/** "Private lobby" on the page of a game opens one with this. */
export const friendsPath = (slug: string) => `/play/${slug}#friends`
export function readRoomHash(hash: string): { code: string } | 'friends' | null {
  if (hash === '#friends') return 'friends'
  const code = hash.startsWith('#room=') ? readCode(hash.slice(6)) : null
  return code ? { code } : null
}

// ---- Facts and tickets ----------------------------------------------------------------

/** What must be the same on every screen. Fixed while a match runs. */
export interface Facts {
  version: number
  /** The same object a solo session gets, with the twist of an event that is on. */
  settings: PlaySettings
  /** Never empty. The room's way is always one of these. */
  ways: Pick<RoomWayView, 'way' | 'as' | 'most' | 'side' | 'bots'>[]
  /** The formats of the creator. `ways` are then the old ways of them, for a program that does not know formats yet. */
  formats?: MatchFormat[]
  /** Seconds everybody has to load before a match starts without him, when the game needs more than TIMES.load. */
  load?: number
  /** Seconds in which nobody can have finished a race of this game. Whoever says so sooner does not hurry the others. */
  least?: number
}

/** Our site signs one for each person before each match. It has no wallet, no balance and no tier in it. */
export interface Ticket {
  v: 1
  /** The id of the run that the site has opened for this person and this match. Used once. The program remembers it until `until`. */
  id: string
  until: number
  game: string
  /** The code of a room. null: whoever is here. In an open room a code only brings back somebody who already has a seat there. */
  room: string | null
  /** How the people of this room meet. A room that is there keeps its own. */
  met: Met
  /** The way for a new room, or the one somebody looks for among open rooms. A room that is there keeps its own. */
  way: RoomWay
  facts: Facts
  /** When the site read the facts. The newest count, not the highest version, so that taking a version down works too. */
  made: number
  /** Who: a keyed hash of game and wallet, or of game and session when signed out. The same person gets the same seat. The key is not the program's. */
  p: string
  /** Where from: visitorOf(address) in play.ts, a new value every day. Only for the limits per address. */
  a: string | null
  animal: number
  looks: string[]
  /** The id of a format he picked, null: whatever comes. And with whom he came: everybody with the same one is on one side. */
  wants?: string | null
  party?: string | null
  /** He has pressed "Open a lobby" or "Join" on the list. He goes where Play would take him with this wish. Only when nobody of it has a place, a new lobby is made, and it waits for people. */
  opens?: boolean
  /** People can write to each other: the creator and the owner of the site have it on. A site from before never says it, and then there is no chat. */
  chat?: boolean
}

const factsShape = () => z.object({
  version: z.number().int().positive(),
  // The site has checked these, and the engine checks them again. The program only carries them.
  settings: z.object({ dials: z.record(z.string().max(40), z.number()), look: z.record(z.string().max(16), z.string().max(16)), minutes: z.number().min(0).max(60) }),
  ways: z.array(z.object({ way: z.enum(ROOM_WAYS), as: z.enum(ROOM_KINDS).nullable(), most: z.number().int().min(2).max(ROOM_MOST), side: z.number().int().min(1).max(4), bots: z.boolean() })).min(1).max(2),
  ...factsMore(),
}) as unknown as z.ZodType<Facts>

const RUN = /^[A-Za-z0-9_-]{16,40}$/
export const ticketSchema = /* @__PURE__ */ (() => z.object({
  v: z.literal(1), id: z.string().regex(RUN), until: z.number().int(), game: z.string().min(1).max(64), room: z.string().regex(CODE).nullable(),
  met: z.enum(MET),
  way: z.enum(ROOM_WAYS), facts: factsShape(), made: z.number().int(), p: z.string().min(16).max(64), a: z.string().max(80).nullable(),
  animal: z.number().int().min(0).max(ANIMALS.length - 1), looks: z.array(z.string().regex(/^[a-z0-9][a-z0-9-]{0,31}$/)).max(LIMITS.looks),
  ...ticketMore(),
}))()

/**
 * HMAC-SHA256 as base64url. The program gets one key, made from the site's secret: HMAC(secret, 'rooms.v1.<n>'). It opens
 * tickets and lets our site ask questions. IT CANNOT WRITE A RESULT: the site asks for results itself, at ROOMS_URL, so a
 * thief of the key can only sit in rooms. Whoever controls the program itself can invent results, inside the limits of a
 * day. ROOMS_URL has to be https, except on localhost, or somebody between the two servers could do the same.
 */
export type Mac = (text: string) => string
const same = (a: string, b: string) => { let d = a.length ^ b.length; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i % (b.length || 1)); return d === 0 }

function seal(what: unknown, mac: Mac): string {
  let raw = ''
  for (const b of new TextEncoder().encode(JSON.stringify(what))) raw += String.fromCharCode(b)
  const body = btoa(raw).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
  return `${body}.${mac(body)}`
}
function unseal<T>(schema: z.ZodType<T>, sealed: string, mac: Mac): T | null {
  if (sealed.length > LIMITS.text) return null
  const [body = '', given = '', rest] = sealed.split('.')
  if (rest !== undefined || !body || !same(mac(body), given)) return null
  try {
    const raw = atob(body.replaceAll('-', '+').replaceAll('_', '/'))
    const t = schema.safeParse(JSON.parse(new TextDecoder().decode(Uint8Array.from(raw, (c) => c.charCodeAt(0)))))
    return t.success ? t.data : null
  } catch {
    return null
  }
}
export const sealTicket = (t: Ticket, mac: Mac): string => seal(t, mac)
/** null: changed, too old, or not a ticket. The caller remembers used ids. */
export function openTicket(sealed: string, mac: Mac, now: number): Ticket | null {
  const t = unseal(ticketSchema, sealed, mac)
  return t && t.until > now ? t : null
}

// ---- What the program says about a match --------------------------------------------------
// Our site asks, the program answers, from server to server. Nothing about a result goes through a browser, so nobody can
// change it, bring it twice or keep it back because he has lost. A page only says which match it is time to ask about.

/** Made by the program for one match, from the system's secure source. */
export const MATCH_ID = /^[A-Za-z0-9_-]{20,40}$/
const matchShape = () => ({
  id: z.string().regex(MATCH_ID), game: z.string().min(1).max(64), version: z.number().int().positive(),
  way: z.enum(ROOM_WAYS), as: z.enum(ROOM_KINDS).nullable(), side: z.number().int().min(1).max(FIT.side), met: z.enum(MET),
  ...matchMore(),
})
const MOST_MS = 3_660_000
/** Presses, and minutes with one, of all minutes in which he played himself: Played in bridge.ts. What it is worth: idle() in matches.ts. */
const playedShape = () => z.object({ acts: z.number().int().min(0).max(1e6), minutes: z.number().int().min(0).max(1440), of: z.number().int().min(1).max(1440) })

/** No name, no wallet, no address. Eight people are about 2 KB. No match is longer than half an hour and a minute, or the creator's length and a minute. */
export const receiptSchema = /* @__PURE__ */ (() => {
  const ms = z.number().int().min(0).max(MOST_MS)
  return z.object({
    ...matchShape(), length: z.number().int().min(1).max(MOST_MS), why: z.enum(OVER_WHY),
    /** Seconds nobody can be faster than, as our site has written it into the ticket. An older program does not send it. */
    least: z.number().min(1).max(36_000).optional(),
    /** Everybody who ever sat in this match, also those who left. A seat can be there twice when a second person took it. */
    seats: z.array(z.object({
      /** The ticket's id. */
      run: z.string().regex(RUN), seat: z.number().int().min(0).max(ROOM_MOST - 1),
      /** Side of a "last" with sides or of a format, else the row's own number. */
      side: z.number().int().min(0).max(ROOM_MOST - 1),
      /** Milliseconds after the start. out: when he left for good, null when he was there at the end. away: hidden or without a connection. */
      in: ms, out: ms.nullable(), away: ms,
      /** When his own browser said "done". In "last" that is when he was beaten or gone, and null only for those who stood at the end. */
      done: ms.nullable(),
      /** What his own browser says he has. */
      score: z.number().int().min(0).max(1e9),
      /**
       * The place of every seat on his screen, 1 is the best, the same number is a tie, 0 is an empty seat. null: his screen did not say.
       * In "last" the program knows the places, and a 0 for somebody who was there means: he should have been out. See DOUBT.
       */
      says: saysShape().nullable(),
      ...seatMore(),
      /** What his own browser says he did, until he was out or finished. Left out when it said nothing about it. */
      played: playedShape().optional(),
    })).min(1).max(ROOM_MOST * 3),
    ...receiptMore(),
  }).refine((r) => new Set(r.seats.map((s) => s.run)).size === r.seats.length, 'the same run twice')
    .refine((r) => r.seats.every((s) => s.in <= r.length && [s.out, s.done].every((t) => t === null || (t >= s.in && t <= r.length))), 'times')
})()
export type Receipt = z.infer<typeof receiptSchema>

/**
 * A browser that never says "I am out" would win every "last". So every engine counts for each other seat what it must have
 * lost: seconds outside the ring at the place it sent itself, and the own hits it neither took nor refused. Above `healths`
 * whole healths this screen says 0 for that seat. When so many others who can win say so, and more than half of them, the
 * site treats him as somebody who was not there, and the next one has won. Two friends cannot do that to a third one.
 */
export const DOUBT = { healths: 2, others: 3 } as const

/** What the program answers about one match. */
export const roomMatchSchema = /* @__PURE__ */ (() => z.object({
  ...matchShape(),
  /** countdown: starts in `ms`. match: began `ms` ago. over: ended `ms` ago. Never a time of day, so the clocks of two servers do not have to agree. */
  phase: z.enum(['countdown', 'match', 'over']), ms: z.number().int().min(0).max(2 * MOST_MS),
  /** Who begins, fixed when the countdown starts. Whoever comes later is only in the receipt. */
  runs: z.array(z.string().regex(RUN)).min(1).max(ROOM_MOST),
  /** Only when it is over, and complete: the results are in, or TIMES.results has passed. */
  receipt: receiptSchema.nullable(),
  ...runsMore(),
}).refine((m) => (m.phase === 'over') === (m.receipt !== null), 'a receipt when it is over')
  .refine((m) => !m.receipt || (['id', 'game', 'version', 'way', 'as', 'side', 'met'] as const).every((k) => m.receipt![k] === m[k]), 'another match')
  .refine((m) => new Set(m.runs).size === m.runs.length, 'the same run twice'))()
export type RoomMatch = z.infer<typeof roomMatchSchema>

/** POST PROGRAM_PATHS.matches, from our site only. */
export const ASK_MOST = 50
export const matchesBody = /* @__PURE__ */ (() => z.object({ ids: z.array(z.string().regex(MATCH_ID)).min(1).max(ASK_MOST) }))()
/**
 * The answer: one entry for every id, in the same order. null: the program does not know this match, because it never was or
 * because the program has started again since. Then it brings nothing, and what was set aside for it is free at once.
 * The whole thing is null when the answer makes no sense. Then nothing is known, nothing is freed, and the site asks again.
 */
export function readMatches(text: string, ids: readonly string[]): (RoomMatch | null)[] | null {
  try {
    const all = z.object({ matches: z.array(roomMatchSchema.nullable()).length(ids.length) }).safeParse(JSON.parse(text))
    return all.success && all.data.matches.every((m, i) => m === null || m.id === ids[i]) ? all.data.matches : null
  } catch {
    return null
  }
}

/** Two people can be in one match when this is equal. */
export const factsKey = (f: Facts): string => JSON.stringify(f, (_, v: unknown) =>
  (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).toSorted(([a], [b]) => (a < b ? -1 : 1))) : v))

// ---- Our site's answers -----------------------------------------------------------------

/**
 * POST /api/games/[slug]/rooms. want any: whoever is here. open: the same from the list of public lobbies, and with nobody here he is the first one. friends without a code: a new room. A code always wins. sessionId: the room session from before.
 * format: the one he picked. party: the code of the room of friends he comes from, so all of them get to one side.
 */
export const roomEntryBody = /* @__PURE__ */ (() => z.object({
  want: z.enum(['any', 'open', 'friends']),
  way: z.enum(ROOM_WAYS).optional(),
  format: z.string().regex(FORMAT_ID).optional(),
  code: z.string().max(40).optional(),
  party: z.string().max(40).optional(),
  sessionId: z.string().max(40).optional(),
}))()
export type RoomEntryBody = z.infer<typeof roomEntryBody>
/** The answer. nobody: only for "any", when the site and the program know of no other person. Then nothing was made, and the page sends "alone". */
export type RoomAnswer = RoomEntry | { nobody: true }
export interface RoomEntry {
  /** Where the program is. */
  url: string
  ticket: string
  /** A room session. The site has opened one run in it, and only a receipt can make that run count: the database refuses all else. session.player goes through roomPlayer() before a game sees it. */
  session: PlaySession
}

/**
 * POST /api/games/[slug]/rooms/start and /rooms/over, when the program has sent "ask". The match is only a hint: the site
 * asks the program about it and believes nothing else. Once or eight times, each hears about its own player. Answers:
 * MatchWorth and MatchGot. When no page asks, the worker does.
 */
export const askBody = /* @__PURE__ */ (() => z.object({ match: z.string().regex(MATCH_ID), sessionId: z.string().max(40) }))()

/** What one match is worth for one player, before it starts. The page writes both lines over the countdown. THEY NEVER GO TO A GAME: a game in a room could pass on who can earn. */
export interface MatchWorth {
  counts: 'all' | 'points' | 'none'
  /** Whole coins for him if he wins, set aside until the match is over. 0: none. */
  prize: number
  /** Why there is no prize for him, or why the win does not count. null: there is one, or this game has none. */
  why: BeforeWhy | null
  /** Whole coins he had to hold for THIS match, with the reasons that name them. The creator can change it from one match to the next, so what the page knows may be another number. */
  need?: number
}
export const WORTH_SAYS = { all: 'This match counts.', points: 'Points count. The win is for fun.', none: 'This match is for fun.', prize: 'This match counts. If you win, you get {n}.', midway: 'This match runs already, so it has no prize for you. The next one can have one.', signed: 'You are signed in. Your next match counts.' } as const
/**
 * EVERY REASON THERE IS, before a match and after it. Exactly one is shown, the first that fits, in this order. {n} is a
 * number of coins with their name, {t} a time. Nobody is accused, and nobody is told anything about one other person.
 */
export const BEFORE_WHY = {
  guest: 'Sign in and your next match counts.',
  rests: 'Matches bring no coins right now. Runs alone do.',
  link: 'This is a private lobby, so nothing in it counts.',
  goal: 'This match has a goal of its own, and we cannot check yet who wins it. So it has no prize.',
  own: 'This is your own game, so you cannot win its prizes.',
  coins: 'To win prizes you need {n}. You keep them.',
  // Nobody hears which of the others holds nothing or shares his connection.
  nobody: 'A prize needs somebody else here who can win too. Coins and another internet connection are needed for that.',
  before: 'Your last match is not over yet, so this one has no prize for you.',
  twice: 'You have won two prizes today. The next one is possible in {t}.',
  again: 'Everybody here has already counted for a prize today. New people bring a new one.',
  empty: 'The prize pot is still filling up. This match has no prize yet.',
  few: 'With more people in it, this match would have a prize. The pot is still small.',
  spent: 'The prizes for matches are used up for now. There is more in the next hours.',
  late: 'The check took too long, so this match has no prize. Points count.',
} as const satisfies Record<string, string>
export type BeforeWhy = keyof typeof BEFORE_WHY
export const AFTER_WHY = {
  midway: 'You came in while it was running, so it had no prize for you. The next match can have one.',
  waits: 'Your result is being checked. You can close this page.',
  broke: 'The connection was restarted, so this match brings nothing. It uses up none of your prizes today.',
  gone: 'You left before the end, so your points up to then count and nothing else.',
  brief: 'You were in it for less than 5 seconds, so it does not count.',
  idle: 'You did nothing in this match, so it brings you nothing. Press, tap or move at least 3 times, and at least once every 5 minutes.',
  high: 'That score is higher than this game allows, so it does not count.',
  other: 'You went on in another window, so this match ended for you there.',
  short: 'The match was over in less than 30 seconds, so nobody has won it. Points count.',
  away: 'You were away for more than half of the match, so the win does not count. Points do.',
  apart: 'A win needs 30 seconds in it together with somebody who can win too. This time it was less. Points count.',
  even: 'Somebody else has the same result as you, so nobody gets the win. Points count.',
  silent: 'A connection was too slow at the end, so nobody could see who has won. Nobody gets the win. Points count.',
  differ: 'The screens did not agree on the result, so nobody gets the win. Points count.',
  sold: 'You no longer hold {n}, so the prize stays in the pot.',
  tie: 'You were out in the same moment as somebody else, so you share the prize.',
  dear: 'The price went up while you played. The money set aside for you bought {n}, and that is worth more than what was promised.',
  stuck: 'The coins for your prize could not be bought, so the money stays in the pot. We are sorry.',
  taken: 'Our site had to start again from a copy, and the prize of this match had gone to somebody else by then. We are sorry.',
} as const satisfies Record<string, string>
export type AfterWhy = keyof typeof AFTER_WHY

/** What the match has brought one player. waits: not checked yet. lines: finished texts, the coins first. why: the one reason why something did not count, also one from before the match. Also only for the page. */
export interface MatchGot { waits: boolean; place: number | null; won: boolean; /** Whole coins on their way to him. */ prize: number; lines: string[]; why: AfterWhy | BeforeWhy | null; /** As in MatchWorth. */ need?: number }

/** POST /api/games/[slug]/rooms/look, for the card behind a link. */
export const roomLookBody = /* @__PURE__ */ (() => z.object({ code: z.string().max(40) }))()
/** people 0: nobody is there right now. That is no error, whoever goes in opens the room again. */
export interface RoomLook { names: string[]; people: number; most: number; way: RoomWay | null; phase: RoomPhase; left: number | null; /** When somebody new can play while they do. A program from before does not say it. */ late?: 'now' | 'seat' | 'next' }

/** Errors of both routes, as {error, code}. */
export const ROOM_ERRORS = {
  room_off: 'This game is for one player.',
  room_rests: 'Playing with others rests right now, because our check found a problem.',
  room_down: 'Nobody can be reached right now.',
  room_code: 'This link is not complete. Ask for it again.',
} as const

/** Only our site asks this, with the header Authorization: Bearer <mac('stats'), mac('look:' + code) or mac('matches')>. "look" is a POST with {game, code}. GET /rooms/health answers anybody, with 200, or with 503 while the program is stopping. */
/** games: everybody who is in a room, by game. open: only those a stranger could still meet, for "here" on the page of a game. */
export interface RoomStats { people: number; games: Record<string, number>; open: Record<string, number>; /** For the list of public lobbies, by game. A program from before has none. */ lobbies?: Record<string, OpenLobby[]> }
export const PROGRAM_PATHS = { socket: '/rooms', health: '/rooms/health', stats: '/rooms/stats', look: '/rooms/look', matches: '/rooms/matches', /** One report from the chat, see chat-wire.ts. */ report: '/rooms/report' } as const

// ---- Page and program: text ---------------------------------------------------------------

const dealShape = () => z.object({
  /** Numbers of cards. Both games number the names of their cards the same way, so no text goes over the wire. */
  piles: z.array(z.array(z.number().int().min(0).max(LIMITS.piles.names - 1)).min(1).max(LIMITS.piles.cards)).min(LIMITS.piles.least).max(LIMITS.piles.most),
  /** Among the first `cards` of each pile at least `least` are from `of`. */
  opening: z.object({ cards: z.number().int().min(1).max(20), least: z.number().int().min(1).max(20), of: z.array(z.number().int().min(0).max(LIMITS.piles.names - 1)).min(1).max(LIMITS.piles.cards) }).optional(),
})
export type Deal = z.infer<ReturnType<typeof dealShape>>

export const toProgramSchema = /* @__PURE__ */ (() => z.discriminatedUnion('t', [
  /** Always first. back: the game is still open and knows everything of this match up to event `seen`. */
  z.object({ t: z.literal('enter'), ticket: z.string().max(LIMITS.text), back: z.object({ match: z.number().int().min(0), seen: z.number().int().min(0) }).optional() }),
  /** A fresh one after each match. Without it nobody is in the next one. That is how a game that was switched off comes to rest. */
  z.object({ t: z.literal('ticket'), ticket: z.string().max(LIMITS.text) }),
  /** The game stands with what "load" said. */
  z.object({ t: z.literal('ready'), load: z.number().int().min(0) }),
  /** Start, and Play again among friends. Anybody can press it. */
  z.object({ t: z.literal('start') }),
  /** Not while a match runs. It has to be one of facts.ways. format: one of facts.formats, then the way is the one of the format. */
  z.object({ t: z.literal('way'), way: z.enum(ROOM_WAYS), format: z.string().regex(FORMAT_ID).optional() }),
  /** Friends, before a match: all of us go to strangers now, as one party. Everybody hears "seek" and comes with a fresh ticket for an open room. */
  z.object({ t: z.literal('seek') }),
  /** hidden comes from the page, slow from the game. */
  z.object({ t: z.literal('fit'), hidden: z.boolean(), slow: z.boolean() }),
  /** This person has finished. Counts once per match. */
  z.object({ t: z.literal('done') }),
  /** The game says it is over. As a team only the host's word counts. Against each other every engine says it for itself, and more than half of those who play have to. Not in "last": there the program counts who is left. */
  z.object({ t: z.literal('over'), era: z.number().int().min(1).max(255) }),
  /** The own score, and what he did himself, every TIMES.score. Newest wins. */
  z.object({ t: z.literal('score'), score: z.number().int().min(0).max(1e9), played: playedShape().optional() }),
  /** The answer to "over", within TIMES.results. says: the place of every seat on this screen, in "last" the doubts (see DOUBT). null when it did not see the end. */
  z.object({ t: z.literal('result'), match: z.number().int().positive(), score: z.number().int().min(0).max(1e9), says: saysShape().nullable(), played: playedShape().optional() }),
  dealShape().extend({ t: z.literal('deal') }),
  z.object({ t: z.literal('leave') }),
  ...talkUp(),
]))()
export type ToProgram = z.infer<typeof toProgramSchema>

export const fromProgramSchema = /* @__PURE__ */ (() => z.discriminatedUnion('t', [
  /**
   * open: strangers can come in. The page keeps the code, so a reload leads back: by link in its address, of an open room only in
   * sessionStorage. Else somebody would share it, and his friends could not get in: see CLOSED 4005.
   */
  z.object({ t: z.literal('welcome'), code: z.string().regex(CODE), open: z.boolean(), seat: z.number().int().min(0).max(ROOM_MOST - 1) }),
  /** Build the game with these. After entering, and between two matches when something has changed. Answer with "ready" and the same number. */
  z.object({ t: z.literal('load'), load: z.number().int(), facts: factsShape(), way: z.enum(ROOM_WAYS), format: z.string().regex(FORMAT_ID).optional() }),
  z.object({ t: z.literal('seek'), format: z.string().regex(FORMAT_ID).nullable() }),
  z.object({ t: z.literal('room'), room: z.custom<RoomInfo>((v) => typeof v === 'object' && v !== null) }),
  /**
   * seed: ctx.rng starts with it. in: milliseconds until the match clock is 0, below 0 for somebody who comes late.
   * seats: who is in it from the start. The same list on every screen, so room.fill() makes the same places.
   */
  z.object({
    t: z.literal('go'), match: z.number().int().positive(), seed: z.number().int().min(0).max(0xffff_ffff), in: z.number(),
    seats: z.array(z.number().int().min(0).max(ROOM_MOST - 1)).max(ROOM_MOST),
    /** Only with a format, see GoMore. The same match with the next round is a new start with a new seed. */
    more: z.custom<GoMore>((v) => typeof v === 'object' && v !== null).optional(),
  }),
  z.object({ t: z.literal('need'), seat: z.number().int() }),
  /** Your own pile with numbers, the others with null. piles null: the others asked for something else, so nothing was dealt. */
  z.object({ t: z.literal('dealt'), piles: z.array(z.array(z.number().int().nullable())).nullable() }),
  z.object({ t: z.literal('over'), match: z.number().int(), why: z.enum(OVER_WHY) }),
  /** For the page, never for the game: ask the site about this match now, when the countdown starts and when the receipt is ready. After "end" before the next ticket. */
  z.object({ t: z.literal('ask'), what: z.enum(['start', 'end']), match: z.string().regex(MATCH_ID) }),
  /** The chat. For the page, never for the game. */
  ...talkDown(),
]))()
export type FromProgram = z.infer<typeof fromProgramSchema>

function readText<T>(schema: z.ZodType<T>, text: string, most: number): T | null {
  if (text.length > most) return null
  try {
    const m = schema.safeParse(JSON.parse(text))
    return m.success ? m.data : null
  } catch {
    return null
  }
}
export const readToProgram = (text: string): ToProgram | null => readText(toProgramSchema, text, LIMITS.text)
/** The page reads what the program sends the same careful way. A wrong message is dropped, not guessed. */
export const readFromProgram = (text: string): FromProgram | null => readText(fromProgramSchema, text, LIMITS.textDown)

/** Why the program closed a connection. again: the page tries again by itself, with a fresh ticket, after 0.5, 1, 2, 4 and 8 seconds. */
export const CLOSED = {
  4000: { name: 'late', again: true, text: 'The connection was too slow to start.' },
  4001: { name: 'elsewhere', again: false, text: 'You are in this room in another window.' },
  4002: { name: 'broken', again: false, text: 'The game sent something that nobody could read.' },
  4003: { name: 'ticket', again: true, text: 'Your place could not be confirmed.' },
  4004: { name: 'full', again: false, text: 'This room is full.' },
  4005: { name: 'open', again: false, text: 'This is an open match, so nobody comes in by a link. Press Play, or open a private lobby for your friends.' },
  4006: { name: 'gone', again: false, text: 'You were away, so your place is free again.' },
  4008: { name: 'flood', again: false, text: 'The game sent far too much.' },
  4009: { name: 'slow', again: true, text: 'Your connection could not keep up.' },
  1009: { name: 'large', again: false, text: 'The game sent far too much.' },
  1012: { name: 'restart', again: true, text: 'The connection was restarted. Press Start to go on.' },
  1013: { name: 'busy', again: false, text: 'Too many people are playing together right now.' },
} as const
export type CloseCode = keyof typeof CLOSED

// ---- Game, page and program: binary -----------------------------------------------------------
// The engine packs, the page checks and passes on, the program checks again, stamps and gathers. Neither
// of the two looks into a body. Numbers are little endian.
//
//   up    1 state   | body
//         2 event   | to u8 | as u8 | era u8 | open u8 | body
//         3 keep    | era u8 | body
//         4 parcel  | era u8 | to u8 | part u8 | parts u8 | body
//   down  5         | clock u32 | items: kind u8, head, length u16, body
//         1 state   head: from u8
//         2 event   head: from u8 | as u8 | n u32 | at u32 | card u16
//         3 keep    head: none
//         4 parcel  head: part u8 | parts u8

export const TO_HOST = 254
export const TO_ALL = 255
const NONE = 255
const NO_CARD = 0xffff
/** The card of an event: its name, and from which place of the pile it is. Both come from the program, so nobody plays a card as another one that he holds. */
export const packCard = (name: number, place: number) => place * LIMITS.piles.names + name
export const readCard = (card: number) => ({ name: card % LIMITS.piles.names, place: Math.floor(card / LIMITS.piles.names) })
type Bytes = Uint8Array<ArrayBuffer>

export type Up =
  | { k: 'state'; body: Bytes }
  /** as: the host speaks for a computer. open: place in the pile of `as` or of the sender. era 0: not as the host. */
  | { k: 'event'; to: number; as: number | null; era: number; open: number | null; body: Bytes }
  | { k: 'keep'; era: number; body: Bytes }
  | { k: 'parcel'; era: number; to: number; part: number; parts: number; body: Bytes }
  /** This game is played in step (room.inStep) and needs the clock with every packet, also when nothing else is said. */
  | { k: 'beat'; body: Bytes }

export type DownItem =
  | { k: 'state'; from: number; body: Bytes }
  /** n: place in the order of the match, from 1. at: match clock when it reached the program. card: what the program opened. */
  | { k: 'event'; from: number; as: number | null; n: number; at: number; card: number | null; body: Bytes }
  | { k: 'keep'; body: Bytes }
  | { k: 'parcel'; part: number; parts: number; body: Bytes }
  /** For whoever plays in step: every event that came before the clock of this packet is in it or in an earlier one. */
  | { k: 'beat'; body: Bytes }
export interface Down { clock: number; items: DownItem[] }

const isSeat = (n: number) => n < ROOM_MOST

export function writeUp(m: Up): Bytes {
  const head = m.k === 'state' ? [1]
    : m.k === 'event' ? [2, m.to, m.as ?? NONE, m.era, m.open ?? NONE]
      : m.k === 'keep' ? [3, m.era] : m.k === 'beat' ? [5] : [4, m.era, m.to, m.part, m.parts]
  const out = new Uint8Array(head.length + m.body.length)
  out.set(head)
  out.set(m.body, head.length)
  return out
}

/** Hostile input: a changed browser can send anything. Checks form and size, not whether the sender may say it. The bodies are copies. */
export function readUp(b: Uint8Array): Up | null {
  const [k, a = 0, c = 0, d = 0, e = 0] = b
  const body = (from: number, most: number): Bytes | null => (b.length > from && b.length <= from + most ? new Uint8Array(b.subarray(from)) : null)
  if (k === 1) { const s = body(1, LIMITS.state.host); return s && { k: 'state', body: s } }
  if (k === 2) {
    const s = body(5, LIMITS.event.host)
    if (!s || !(isSeat(a) || a === TO_HOST || a === TO_ALL) || !(isSeat(c) || c === NONE) || !(e < LIMITS.piles.cards || e === NONE)) return null
    return { k: 'event', to: a, as: c === NONE ? null : c, era: d, open: e === NONE ? null : e, body: s }
  }
  if (k === 3) { const s = body(2, LIMITS.keep.host); return s && a > 0 ? { k: 'keep', era: a, body: s } : null }
  if (k === 4) {
    const s = body(5, LIMITS.parcel.host)
    return s && a > 0 && isSeat(c) && e >= 1 && e <= LIMITS.parcel.parts && d < e ? { k: 'parcel', era: a, to: c, part: d, parts: e, body: s } : null
  }
  if (k === 5) { const s = body(1, 1); return s && { k: 'beat', body: s } }
  return null
}
/** Whether somebody may send a body of this size. readUp only knows the larger limit of a host. */
export const fitsRole = (m: Up, host: boolean) => m.k === 'beat' || m.body.length <= LIMITS[m.k][host ? 'host' : 'person']

export function writeDown({ clock, items }: Down): Bytes {
  const head = { state: 2, event: 13, keep: 1, parcel: 3, beat: 1 } as const
  const out = new Uint8Array(items.reduce((n, i) => n + head[i.k] + 2 + i.body.length, 5))
  const v = new DataView(out.buffer)
  v.setUint8(0, 5)
  v.setUint32(1, clock, true)
  let p = 5
  for (const i of items) {
    if (i.k === 'state') { v.setUint8(p, 1); v.setUint8(p + 1, i.from) } else if (i.k === 'event') {
      v.setUint8(p, 2); v.setUint8(p + 1, i.from); v.setUint8(p + 2, i.as ?? NONE)
      v.setUint32(p + 3, i.n, true); v.setUint32(p + 7, i.at, true); v.setUint16(p + 11, i.card ?? NO_CARD, true)
    } else if (i.k === 'keep' || i.k === 'beat') v.setUint8(p, i.k === 'keep' ? 3 : 5)
    else { v.setUint8(p, 4); v.setUint8(p + 1, i.part); v.setUint8(p + 2, i.parts) }
    p += head[i.k]
    v.setUint16(p, i.body.length, true)
    out.set(i.body, p + 2)
    p += 2 + i.body.length
  }
  return out
}

/** null when anything in it is wrong. The engine still checks every number inside a body, because that comes from another player. */
export function readDown(b: Uint8Array): Down | null {
  if (b.length < 5 || b[0] !== 5) return null
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), items: DownItem[] = []
  let p = 5
  while (p < b.length) {
    const k = b[p]!, head = k === 1 ? 2 : k === 2 ? 13 : k === 3 || k === 5 ? 1 : k === 4 ? 3 : 0
    if (!head || p + head + 2 > b.length) return null
    const from = p + head + 2, to = from + v.getUint16(p + head, true)
    if (to > b.length) return null
    const body = new Uint8Array(b.subarray(from, to))
    if (k === 1 || k === 2) {
      const who = b[p + 1]!
      if (!isSeat(who)) return null
      if (k === 1) items.push({ k: 'state', from: who, body })
      else {
        const as = b[p + 2]!, card = v.getUint16(p + 11, true)
        if (!(isSeat(as) || as === NONE)) return null
        items.push({ k: 'event', from: who, as: as === NONE ? null : as, n: v.getUint32(p + 3, true), at: v.getUint32(p + 7, true), card: card === NO_CARD ? null : card, body })
      }
    } else if (k === 3 || k === 5) items.push({ k: k === 3 ? 'keep' : 'beat', body })
    else items.push({ k: 'parcel', part: b[p + 1]!, parts: b[p + 2]!, body })
    p = to
  }
  return { clock: v.getUint32(1, true), items }
}

/** Text inside a body has to look like an id. The engine that receives it drops the whole event otherwise, so nobody can write to anybody. */
export const WIRE_WORD = /^[a-z0-9-]{1,24}$/

// ---- Page and game: what bridge.ts gets ----------------------------------------------------------
// A frame is for one player or for a room, for its whole life. The page makes a new frame element when somebody
// goes into a room or out of it, so nothing the game knew comes along, not even through window.name.
// The price is a whole download: a sandboxed frame shares no cache with the one before it (critic-check/cache.mjs).
// So the page connects first and makes the new frame only after "welcome", and it keeps the frame from match to match.
// A new frame has had no press yet. A game that holds the mouse needs one before the match, so the page's card or the
// engine's countdown says "Click to look around", and "ready" is sent only after it.

/** `setup` in bridge.ts gets `room?: RoomStart`. Without it the game is for one player and ctx.room is a room with one seat. */
export interface RoomStart { way: RoomWay; as: RoomKind | null; most: number; side: number; seat: number; format?: MatchFormat }
export type RoomSetup = GameSetup & { room?: RoomStart }

/**
 * What the menu of a game for one player offers next to Play. The engine draws it. The lines come finished from our page:
 * what this way of playing can earn this player now, like "Up to 500 MOSS for a boss", "The winner gets 12,400 MOSS" or "For fun".
 */
export interface TogetherMenu {
  ways: (Pick<RoomWayView, 'way' | 'as' | 'most' | 'format' | 'name'> & { /** Under its button, when two ways stand there. */ line: string | null })[]
  /** DetailTogether.here, fresh with every poll. 0: Play is a run alone at once, without a message to the page. Above 0 Play asks for a room, and the menu says so before the press. */
  here: number
  /** Where Play leads. together: only when somebody is here, and only when that earns or alone does not earn either. */
  play: 'alone' | 'together'
  /** Lines under Play, "Alone" (or "With others" when Play is alone), "Private lobby" and "Public lobbies". null: no line. */
  lines: { play: string | null; other: string | null; friends: string | null; lobbies?: string | null }
  /** One line below all buttons that is about this player: "Free to play. Sign in to earn MOSS." */
  own: string | null
}

/** Added to HostToGame. */
export type RoomToGame =
  /** Only to a frame for one player. null: only Play, as before. */
  | { t: 'together'; menu: TogetherMenu | null }
  /** The answer to "together" when there is no room to go to: start a run alone now, and show why. */
  | { t: 'alone'; why: 'nobody' | 'down' }
  // From here on only to a frame for a room.
  | { t: 'room'; room: RoomInfo }
  | { t: 'go'; match: number; seed: number; in: number; seats: number[]; more?: GoMore }
  /** A packet of the program as it came. The page does not look into it. Read it with readDown(). */
  | { t: 'net'; b: ArrayBuffer }
  /** You are the host. Send this seat what it needs to come in. */
  | { t: 'need'; seat: number }
  | { t: 'dealt'; piles: (number | null)[][] | null }
  /** Answer with "result". places: the end of a "last" as the program counted it, for every seat. null otherwise: then each screen has its own. */
  | { t: 'over'; match: number; why: OverWhy; places: number[] | null }
  /** Only the room test sends it. */
  | { t: 'prove' }
  /** can: people can write to each other here, so Enter opens the chat of the page. on: the page has the keyboard for it now. The game hears nothing else about the chat. */
  | { t: 'talk'; can: boolean; on: boolean }
  // "pause" and "resume" go to a room as well. There they only mean that a sheet of the page lies over the game: the body stands, the match goes on.

/** Added to GameToHost. */
export type RoomFromGame =
  /** From a room: the key for the chat, and whether it was pressed just now. The page opens its chat over the game then. */
  | { t: 'chat'; open: boolean; key: ChatKey }
  /** Only from a frame for one player. The page takes it only while no run goes on, the frame has the focus and navigator.userActivation.isActive. */
  | { t: 'together'; want: 'any' | 'friends' | /** The page shows the public lobbies. */ 'list'; way: RoomWay | null; format?: string }
  // From here on only from a frame for a room.
  /** One message of writeUp(), as its own ArrayBuffer. */
  | { t: 'net'; b: ArrayBuffer }
  | { t: 'start' }
  | { t: 'leave' }
  | { t: 'slow'; slow: boolean }
  | { t: 'done' }
  | { t: 'over'; era: number }
  | { t: 'score'; score: number; played?: Played }
  | { t: 'result'; match: number; score: number; says: number[] | null; played?: Played }
  | ({ t: 'deal' } & Deal)
  | ({ t: 'proof' } & RoomProof)

/**
 * All a frame for a room may say. The page drops everything else from it: no purchase, no item used up, no pack, no end of a
 * run. "rule" is in it: the page reports a moment like in a run alone, and it waits for the receipt.
 */
export const ROOM_FRAME_SAYS: ReadonlySet<string> = /* @__PURE__ */ new Set(['hello', 'loading', 'ready', 'error', 'perf', 'picture', 'muted', 'net', 'start', 'leave', 'slow', 'done', 'over', 'score', 'result', 'rule', 'deal', 'proof', 'chat'])

const whole = (v: unknown, least: number, most: number): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= least && v <= most ? v : null)
const wayOf = (v: unknown): RoomWay | null => (v === 'team' || v === 'versus' ? v : null)
function wholes(v: unknown, least: number, most: number, top: number): number[] | null {
  if (!Array.isArray(v) || v.length < least || v.length > most) return null
  // Copied one by one. A list from a game can be missing places.
  const out = Array.from(v, (x) => whole(x, 0, top))
  return out.includes(null) ? null : out as number[]
}
/** Nothing where nothing was said. What is strange counts as not playing, like in a run alone. */
function playedOf(v: unknown): { played?: Played } {
  if (typeof v !== 'object' || v === null) return {}
  const p = v as Record<string, unknown>, of = whole(p.of, 1, 1440)
  return { played: { acts: whole(p.acts, 0, 1e6) ?? 0, minutes: Math.min(whole(p.minutes, 0, 1440) ?? 0, of ?? 0), of: of ?? 1 } }
}
function dealOf(m: Record<string, unknown>): Deal | null {
  const { least, most, cards, names } = LIMITS.piles
  if (!Array.isArray(m.piles) || m.piles.length < least || m.piles.length > most) return null
  const piles = Array.from(m.piles, (p) => wholes(p, 1, cards, names - 1))
  if (piles.includes(null)) return null
  if (m.opening === undefined) return { piles: piles as number[][] }
  const o = (typeof m.opening === 'object' && m.opening !== null ? m.opening : {}) as Record<string, unknown>
  const first = whole(o.cards, 1, 20), low = whole(o.least, 1, 20), of = wholes(o.of, 1, cards, names - 1)
  return first && low && of ? { piles: piles as number[][], opening: { cards: first, least: low, of } } : null
}

/** The last case of parseGameMessage() in bridge.ts. Without zod, because the engine bundle carries bridge.ts. */
export function parseRoomMessage(m: Record<string, unknown>): RoomFromGame | null {
  switch (m.t) {
    case 'together':
      return m.want === 'any' || m.want === 'friends' || m.want === 'list' ? { t: 'together', want: m.want, way: wayOf(m.way), ...(typeof m.format === 'string' && FORMAT_ID.test(m.format) && { format: m.format }) } : null
    case 'net': {
      // Only an ArrayBuffer is as large as it says. A Uint8Array of 10 bytes can carry a hidden megabyte through postMessage.
      if (!(m.b instanceof ArrayBuffer) || m.b.byteLength > LIMITS.frame) return null
      // A copy, so nothing the game does later changes what is sent.
      const b = m.b.slice(0)
      return readUp(new Uint8Array(b)) ? { t: 'net', b } : null
    }
    case 'start':
    case 'leave':
    case 'done':
      return { t: m.t }
    case 'chat':
      return { t: 'chat', open: m.open === true, key: CHAT_KEYS.find((k) => k === m.key) ?? 'Enter' }
    case 'slow':
      return { t: 'slow', slow: m.slow === true }
    case 'over': {
      const era = whole(m.era, 1, 255)
      return era === null ? null : { t: 'over', era }
    }
    case 'score': {
      const score = whole(m.score, 0, 1e9)
      return score === null ? null : { t: 'score', score, ...playedOf(m.played) }
    }
    case 'result': {
      const match = whole(m.match, 1, Number.MAX_SAFE_INTEGER), score = whole(m.score, 0, 1e9), says = m.says === null ? null : wholes(m.says, OLD_SAYS, ROOM_MOST, ROOM_MOST)
      return match === null || score === null || (says === null && m.says !== null) ? null : { t: 'result', match, score, says, ...playedOf(m.played) }
    }
    case 'deal': {
      const d = dealOf(m)
      return d && { t: 'deal', ...d }
    }
    case 'proof': {
      const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
      const moved = Array.isArray(m.moved) ? Array.from(m.moved.slice(0, ROOM_MOST), n) : []
      return { t: 'proof', match: n(m.match), begun: n(m.begun), alive: n(m.alive), moved, heard: n(m.heard), refused: n(m.refused) }
    }
    default:
      return null
  }
}

// ---- Who somebody is inside a match -----------------------------------------------------------------

/** Unlocks of a tier that are only a look: UNLOCKS in types.ts. A creator's own keys can mean strength, so they stay out of "versus". */
const LOOK_UNLOCKS: readonly string[] = ['gold']
const isLook = (i: Item) => i.kind === 'cosmetic' && i.effect.key === 'skin'

/** The items a game in a room hears about. There is no shop in it. One-use items are left out, so none can be used up. */
export const roomItems = (items: readonly Item[], way: RoomWay): Item[] => items.filter((i) => (way === 'team' ? i.kind !== 'consumable' : isLook(i)))

/**
 * What a game in a room hears about its own player, in "init" and in every "player". The page has one function that posts
 * either of them, and it goes through here for a room. Holders are public, so a balance or a small tier would be a name,
 * and in a room the game can pass it on. So neither is told, only what the tier unlocks. As a team what somebody owns
 * counts, against each other only looks do: nobody buys a win over a person.
 */
export function roomPlayer(p: Pick<GamePlayer, 'tier' | 'inventory'>, items: readonly Item[], way: RoomWay): GamePlayer {
  const owned = roomItems(items, way).flatMap((i): [string, number][] => ((p.inventory[i.id] ?? 0) > 0 ? [[i.id, 1]] : []))
  const none: Tier['perks'] = { scoreMultiplier: 1, extraLives: 0, discount: 0, unlocks: [], items: [] }
  const unlocks = way === 'team' ? p.tier.perks.unlocks : p.tier.perks.unlocks.filter((u) => LOOK_UNLOCKS.includes(u))
  const tier: Tier = { id: 'everyone', name: 'Everyone', minHold: 0, perks: { ...none, unlocks } }
  return { balance: 0, tier, groups: [], badges: [], inventory: Object.fromEntries(owned) }
}

/**
 * The rules a game in a room hears about, made with gameRule() of bridge.ts from the rules that are on, are for everybody
 * (no tier, no group) and count in this way. The same list for all, also for a guest, or a game would learn who holds what.
 * Without packs, because nothing is bought in a match, and without rules in words, because that function runs on one screen
 * only. Coins and badges are no part of `then` anywhere, only `report` says that the page wants to hear of it. In "init"
 * `tiers` and `spots` are empty.
 */
export const roomRules = (rules: readonly GameRule[]): GameRule[] =>
  rules.flatMap((r) => {
    const then = r.then.filter((t) => t.do !== 'pack' && t.do !== 'words')
    return then.length > 0 || r.report ? [{ ...r, then }] : []
  })

/** The looks for the ticket: what this person owns or may use, in the order of the shop. */
export const looksOf = (p: Pick<GamePlayer, 'inventory'>, items: readonly Item[]): string[] =>
  items.filter((i) => isLook(i) && (p.inventory[i.id] ?? 0) > 0).map((i) => i.id).slice(0, LIMITS.looks)

// ---- One room, without a network and without a clock of its own -------------------------------------------

/** What a room needs from a connection. */
export interface RoomLine {
  text(m: FromProgram): void
  binary(b: Bytes): void
  close(code: CloseCode): void
  /** Bytes that wait to be sent, and the last measured time to the browser and back. */
  behind(): number
  ping(): number
}
/**
 * rooms/room.ts makes it with createRoom(). Three things run the same code: the program with sockets, the bench of the
 * engine with a pretend wire, and the room test of a build with two pages. tick() is called every TIMES.gather.
 */
export interface RoomCore {
  readonly code: string
  readonly met: Met
  /** The seat, or why not. The caller has opened the ticket and knows that it was not used before. */
  enter(ticket: Ticket, line: RoomLine, now: number, back?: { match: number; seen: number }): { seat: number } | { no: CloseCode }
  text(seat: number, m: ToProgram, now: number): void
  binary(seat: number, b: Uint8Array, now: number): void
  /** A fresh ticket of somebody who is in. False: it is for another person or game. */
  renew(seat: number, ticket: Ticket, now: number): boolean
  /** The connection is gone. The seat stays for TIMES.gone. */
  lost(seat: number, now: number): void
  tick(now: number): void
  look(now: number): RoomLook
  /** What the site may ask about: the match that counts down or runs, and those that ended within TIMES.receipt. */
  matches(now: number): readonly RoomMatch[]
  /** For quick join: a free seat, the same way and facts, and when this person would play. null: not this room. */
  suits(ticket: Ticket, now: number): { people: number; inMs: number; /** What it plays now or next, and how many fit in. */ format?: string; most?: number } | null
  /** Nobody has been here for TIMES.empty. The program forgets the room. */
  forgotten(now: number): boolean
}
/** The bench and the room test have no site that asks them, so their matches are worth nothing. */
export interface RoomOptions {
  code: string; met: Met; first: Ticket; now: number; /** 0 to 1, from the system's secure source. */ random: () => number; /** A new MATCH_ID. */ id: () => string
  /** So many people come together with this party. Left out: whoever is here. */
  expect?: (party: string) => number
  /** Friends in this room go to strangers now, so many of them, as the party with this code. */
  seek?: (party: string, people: number) => void
  /** The owner of the site has switched the chat off. */
  quiet?: () => boolean
  /** Puts away what somebody has reported, until our site has fetched it. */
  keep?: (r: Kept) => string | null
}
export type CreateRoom = (o: RoomOptions) => RoomCore

// ---- What a game sees: ctx.room -----------------------------------------------------------------------------
// The engine fills in its own types: export type Room = RoomApi<Player, Player | Vehicle, Character>.

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json }

export interface Seat<Body = unknown> {
  /** From 0, the same for the whole match. Alone you are 0. */
  readonly n: number
  readonly name: string
  readonly color: string
  readonly me: boolean
  /** A computer plays it. Can change in the middle of a match. */
  readonly bot: boolean
  /** Has finished or is beaten, and only watches. In "last" nobody comes back: the engine says "done" when your own figure is beaten. */
  readonly out: boolean
  /** Whoever has the same number is on your side. Everybody for himself: the same as n, or another number that nobody else has. */
  readonly side: number
  /** Name of his role in the creator's format, like "Juggernaut". null: none. The engine gives him the health, strength and speed of it. */
  readonly role: string | null
  /** People and computers of other sides that he has beaten in this round. */
  readonly beats: number
  readonly score: number
  /** Only for a computer in a race: the game writes down after how many seconds it has come in, and the places at the end show it. */
  came: number | null
  /** The figure or vehicle. For your own seat it is ctx.player. null only in games without one: when somebody leaves, it stays where it was, unseen, until the seat is taken again. */
  readonly player: Body | null
  /** Like ctx.coin.bonus(key), for the looks of this person. */
  look(key: string): number
}

export interface SendOptions<Body = unknown> {
  /** Everybody when left out. */
  to?: 'all' | 'host'
  /** Runs here at once, not a second time, and for the others when it arrives. Only for what nobody else can do at the same time. */
  now?: boolean
  /** The host speaks for a computer player. */
  as?: Seat<Body>
  /** Place in the own pile of the card to show. */
  open?: number
  /** Only for whoever is here now, like a swing or a jump. Somebody who comes late never hears of it, so nothing that stays may come from it. */
  brief?: boolean
}

/**
 * Always there. Alone it is a room with one seat, and everything works the same. on, shared, body, bind and fill belong into
 * startRun: a new run forgets the ones before, and anywhere else they throw with a sentence that says so.
 *
 * The engine carries these by itself: firstPerson, thirdPerson, runner, vehicle, mobs, waves, pickups. Not yet: top-down,
 * flyer, armor, duel, crowd, walkers on a path, balls. unwired() refuses "rooms" in the manifest of a game that uses one of those.
 */
/** Writes and reads small numbers in few bytes, see games/engine/wire.ts. What was written first is read first. */
export interface Packer { u8(x: number): Packer; u16(x: number): Packer; u32(x: number): Packer; f32(x: number): Packer; word(s: string): Packer; value(v: unknown): Packer }
export interface Unpacker { u8(): number; u16(): number; u32(): number; f32(): number; word(): string; value(): unknown; readonly bad: boolean }
export interface RoomApi<Body = unknown, Thing = unknown, Figure = unknown> {
  /** False alone. Never changes while the game is open. */
  readonly together: boolean
  readonly way: RoomWay | null
  readonly as: RoomKind | null
  /** This browser runs the enemies and the computer players. Always true alone. Can change at any moment. */
  readonly host: boolean
  readonly seats: readonly Seat<Body>[]
  readonly me: Seat<Body>
  /** Only in "last": people or sides that are still in, computers not counted. Else 0. */
  readonly left: number
  /**
   * The format its creator has shaped, or null: an old way, and alone. The engine does all of it: sides, computers with a side, the ring, coming back,
   * lives, helping friends up, rounds, roles, and what "most" and "first" count. A game reads goal, kit (find, climb, start) and the words of a goal of its own.
   */
  readonly format: MatchFormat | null
  /** Which round it is, from 0, and the side that has won each one before. Every round is a new startRun. */
  readonly round: number
  readonly won: readonly (number | null)[]
  /** Only in "last": the ring on the ground, see zoneAt(). The engine draws it and takes the health of whoever is outside. ground(): the largest ring, in startRun, and with `on` where it may close, like only on dry land. Left out: everybody loses health near the end. */
  readonly zone: Zone | null
  /** r Infinity: there is no ring, and the game brings its own end, like a storm that rises. how: where it may close, or from: share of the time that stays quiet, 0.5 is half, and middle: it closes on this very place, not somewhere inside. */
  ground(x: number, z: number, r: number, how?: ((x: number, z: number) => boolean) | { from?: number; middle?: boolean }): void
  /** Minutes its creator has set for a match, 0 when that is left to the game. */
  readonly settingMinutes: number
  /** For a race, set in startRun: whether this screen believes that somebody else is at the goal after so many seconds. Nobody is believed about himself. */
  arrived: ((seat: Seat<Body>, time: number) => boolean) | null
  /** How many minutes a match for points takes when its creator has set none. In startRun. Without it: five. */
  lasting(minutes: number): void
  /** Only in "last": seconds the match takes at most, else 0. */
  readonly lastSeconds: number
  /**
   * Whoever is beaten comes back by himself after so many seconds, in every way, as long as while() says yes on every screen. Then nobody has to help him up.
   * at: where, else far from the others. In "last" somebody for whom while() says no is out. In startRun.
   */
  comeBack(o?: { after?: number; at?: (seat: Seat<Body>) => unknown; while?: (seat: Seat<Body>) => boolean }): void
  /**
   * For what changes too often to be told again to somebody who comes late, like a world people dig in. Send it with brief: true. save() writes how it
   * stands on the host's screen, load() reads it on the screen of whoever comes, after startRun and everything that has happened. In startRun.
   */
  carry(save: (w: Packer) => void, load: (r: Unpacker) => void): void
  /**
   * You counted something of somebody else, like a heart that every blow of yours has long broken, and his own screen never says so.
   * Whoever more than half of the others doubt cannot win. Say it only after a few seconds: a bad line says things late.
   */
  doubt(seat: Seat<Body>): void
  /** Adds computer players until there are n seats, the same list on every screen. In startRun. Without `bots` in the manifest nobody is added when people play together. */
  fill(n: number): readonly Seat<Body>[]
  /** This thing belongs to that seat. also: names of its own numbers and booleans that travel with it. */
  bind<T extends Thing>(thing: T, seat: Seat<Body>, also?: readonly string[]): T
  /**
   * How many points somebody has, counted by the game on every screen from what he did. In startRun. The places and the table of the
   * match come from it then. Without it everybody says his own points, and a computer has none.
   * shown: the game shows the points of the sides itself, and the engine leaves out its line with them.
   */
  count(points: (seat: Seat<Body>) => number, o?: { shown?: boolean }): void
  /** Whether this browser moves it: your own things, and those of computer players when you are the host. */
  mine(thing: Seat<Body> | Thing): boolean
  /** Another figure for the others than the one the engine picks. */
  body(make: (seat: Seat<Body>) => Figure): void
  /** How computers on foot play, when they should not walk and shoot like those of the engine. step() runs on the host only and moves figure. In startRun. */
  brain(make: (seat: Seat<Body>, figure: Body) => { step(dt: number): void }): void
  /** This computer stands with a friend who is down and helps him up. Once an update, for some seconds. */
  helps(from: Seat<Body>, to: Seat<Body>, dt: number): void
  /**
   * WHAT THE HOST COUNTS in update, like a clock or the health of a gate. Only the host writes. At most 4 KB as JSON. Never
   * change it inside on(): when the host leaves in that moment, the change is gone. What follows from an event goes into a
   * variable of the game that on() changes on every screen. Whoever comes late gets both.
   */
  readonly state: { [k: string]: Json }
  /** WHAT APPEARS. The host calls it, and it runs on every screen with the same arguments and the same ctx.rng. Elsewhere it does nothing and returns null. */
  shared<A extends Json[], T>(name: string, fn: (...a: A) => T, o?: { /** See SendOptions. */ brief?: boolean }): (...a: A) => T | null
  /** WHAT HAPPENS ONCE. One order for everybody, and the sender hears it too. At most 512 bytes. Text in data has to look like an id. */
  send(name: string, data?: Json, o?: SendOptions<Body>): void
  /**
   * It runs on every screen in the same order, also later for somebody who comes late. So a variable that only on() changes is
   * the same for everybody. Points and texts only `if (from.me)`. The engine itself calls "dealt", "timeup", "joined" and
   * "left". Whoever leaves drops nothing by himself: a game in which somebody can hold something needs on('left').
   */
  on<D = Json>(name: string, fn: (data: D, from: Seat<Body>, card: string | null, place: number | null) => void): void
  /** One pile per seat, shuffled by the program. Everybody must ask for the same. on('dealt', (piles) => ...): your own with names, the others with null. */
  deal(piles: string[][], opening?: { cards: number; least: number; of: string[] }): void
  /**
   * In on(): the match clock when this reached the program, the same number on every screen. ctx.time.now is not: one screen
   * hears it later, and in a hidden tab it stands still. Ask this whenever a time decides whether something counts.
   */
  readonly at: number
  /** Shows whose turn it is. When the time is up, on('timeup') runs on the screen of that seat. line: false when the game shows it itself. */
  turn(seat: Seat<Body> | null, seconds?: number, line?: boolean): void
  /**
   * A GAME THAT EVERYBODY PLAYS IN STEP, for hundreds of things that walk and shoot by themselves: an army on a road, a colony, a factory. Every
   * screen counts all of it, in the same steps, and only orders travel. In startRun. Call run() of what it returns once in update.
   */
  inStep(game: StepGame<Body>): InStep
}
/**
 * What is played in step has to come out the same on every screen: chance only from ctx.rng, time only from dt, nothing that hangs on the player here,
 * the picture or ctx.time.now. Points, sounds and effects may be different.
 */
export interface StepGame<Body = unknown> {
  /** One sixtieth of a second for everything in it. With others the paths wait for this: call path.walk(dt) of each one first. Alone the engine moves them. */
  step(dt: number): void
  /** What somebody can order, by name. It runs on every screen in the same step. data came from another browser: check it. "joined" and "left" are called by the engine. */
  orders: { [name: string]: (data: any, by: Seat<Body>) => void }
  /** Made with ctx.path. */
  paths?: { held: boolean }[]
  /** Somebody comes late: what cannot be sent, like a shot in the air with a function in it, arrives now. */
  settle?(): void
  /** Everything that decides how it goes on, as plain lists and numbers, lists with at most 255 places. And back. */
  save(): Json
  load(data: any): void
}
export interface InStep {
  /** Alone it runs at once. With others about a fifth of a second later, on every screen. */
  order(name: string, data?: Json): void
  run(): void
  /** Steps played so far. */
  readonly at: number
  /** This screen has no game yet, or has to get it again. */
  readonly waits: boolean
}
/** Names a game cannot use with send(). */
export const ROOM_EVENTS = ['dealt', 'timeup', 'left', 'joined'] as const

// ---- The room test of a build -------------------------------------------------------------------------------------

/** What one screen has seen, for the room test. It decides nothing about players or money, so a game that lies here only fools itself. */
export interface RoomProof {
  match: number
  /** A number made from ctx.rng, the enemies and the rounded places of everything solid, right after startRun. Different on two screens: startRun depends on the player or uses Math.random. */
  begun: number
  /** Living enemies and pickups that lie there. A screen that comes late has to reach the number of the others within 5 s. */
  alive: number
  /** Metres that the figure of each seat has moved on this screen. */
  moved: number[]
  /** Events and shared calls that came from others. */
  heard: number
  /** Messages the engine did not send, because they were too large or too many. */
  refused: number
}
/** Added to the playtest's report, one per way and kind. One that fails is a reason for the next build and makes playing together rest. It is never filed as a bug, so it orders no paid repair. */
export interface RoomTest { way: RoomWay; as: RoomKind | null; /** What a shaped match was like, for the few that are tried besides the ways. */ like?: string; ok: boolean; reasons: string[]; /** It did not work, and this machine was too slow to say whose fault that is. */ unsure?: true }
/** The sentences for the model, so that builder, playtest and bench say the same. */
export const ROOM_TEST_SAYS = {
  start: 'With two players the match did not start on both screens.',
  begun: 'After startRun the two screens differ. Use ctx.rng, and nothing about the own player, for what both must have.',
  moved: 'The first player does not see the second one move. Give his figure to the engine with room.bind, or use ctx.firstPerson, ctx.thirdPerson or ctx.vehicle.',
  heard: 'Nothing that one player does reaches the other one. Use room.send or room.shared.',
  host: 'The game stopped when the player who led the room left. Count what follows from an event inside room.on, on every screen, and what he held must be free again in room.on("left").',
  late: 'A player who came in later did not see the same game. Change what everybody shares only inside room.on or a room.shared function.',
  again: 'After a match no second one can be started.',
  round: 'After the first round the next one did not begin on every screen. Every round is a new startRun with the same match: put everything back there, and leave the end of a round to the engine.',
  last: 'Somebody who was beaten could play on. In "last" nobody comes back. Leave beating and watching to the engine.',
  result: 'A screen did not say its score and the places at the end. Set the score with ctx.game, and end the match with it.',
  refused: 'The game sends more than a room allows. Share fewer things.',
} as const satisfies Record<string, string>

// ---- What the program does where the lines above leave it open -----------------------------------------------------------
// Only for whoever builds the engine and the page. No type and no limit changes by it. rooms/room.ts is the program.
//
// go           The same match number can come a second time, to somebody whose connection or page was gone. He starts it anew.
// go, in < 0   A parcel follows, and all events that come before it is complete have to wait. A parcel with parts 0 means:
//              none will come, because everything from the first event on is in the same packet. Until one of the two is
//              there, "back" says seen 0. Part 0 begins a new parcel, because the host can change in between.
// parcel       The host writes into it up to which n his story reaches. Events with a smaller or the same n do not count again.
// n            Has gaps on every screen, because an event to one seat goes only to that seat and to its sender.
// to: 'host'   Is lost when the host leaves in that moment. Say it again when "era" changes and nothing has come of it.
// dealt        Can come again, with the same piles. Alone against computers the host sees their piles.
// last         Loading the page again is being out. Events of somebody who is out are dropped after TIMES.tie, except what
//              he says as the host. His states still go on, so the others have to leave them out.
// room.left    In a match: until the program ends it. That is a minute after the creator's length, in "last" half a minute.
// load         Its facts can differ from those in the ticket. Then the page fetches a fresh ticket, or nobody is in the next match.
// leave        The program closes with 1000. A fresh ticket for the same run brings a person back to his seat.
//
// Against cheating and for bad connections:
// done         In "last" say it at once, also when hidden. Beaten while the connection was gone: say it again right behind "enter".
//              Within a second after a silence or a break it counts from that time, so a cut cable wins nothing.
// last         Is over when only one side is left and that side was heard at least TIMES.tie later. With no line nobody wins.
// turns        Whoever says "done" while the other has not agreed that it is over gets no witness: what the other says is null in
//              the receipt. An engine that thinks the duel is over too has to say "over" or "done". The turn timer has to run on
//              both screens, or whoever never moves makes the other one leave and stays as the winner.
// over         Among strangers all who sit behind one connection have one vote. Counts only while the match runs, not in the countdown.
// open cards   From somebody else's pile they are shown to all, so nobody can look into a hand alone.
// keep, parcel Of the size only a host may send: dropped from a former host. He may not know yet that he is none any more.
// way          One change in two seconds, a few at once.
// room.left    null when the time to wait is over and the room still waits, for example for somebody who loads.
// ticket.met   Has to be the sort of the room. "any" with a code is a room of friends only when the site made that code for friends.
//              Else the run is opened as 'open', and the program ignores the code of a room of friends.
// a run        Is in one match. For the next one the page fetches a fresh ticket.
// ticket.until Is good 30 s longer, because the clocks of two servers differ. Used once all the same.
//
// The site asks only through rooms/ask.ts. Each question carries a new number and each answer a proof made from it and from the
// key. An answer without it, or a repeated one, is null: "nobody answered", which is not "I do not know this match".
// RoomCore     createRoom() takes played?: Map<run, time>, shared by all rooms, and a Room has has(p) and one(match) besides.

// ---- Where the rest of it is -----------------------------------------------------------------------------------------------
// types.ts     settings.together, manifest.rooms, moment.place, counts, measure 'beaten', the "when" won, treasury.matchPrize, and what plan, card,
//              page of a game and /api/config say about playing together
// bridge.ts    the messages: setup is RoomSetup, HostToGame has RoomToGame, GameToHost has RoomFromGame, and parseGameMessage ends in parseRoomMessage
// schema.ts    matches, seats, beats, prize_seats, sessions.room, versions.rooms, rounds of the kind 'match', and the walls around all of them
// env.ts       ROOMS_URL, and roomsAt() for the questions in rooms/ask.ts
// manifest.ts  (engine) manifestRoomsSchema again by hand, kept alike by tests/engine-manifest.test.ts
// Who builds what comes next, and from which draft: docs/TOGETHER.md.
