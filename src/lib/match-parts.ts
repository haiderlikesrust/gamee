import { z } from 'zod'

// src/lib/match-parts.ts: the parts of one FORMAT, what makes no sense together, and what of it travels over the wire. It stands
// below rooms.ts, which puts it into tickets and receipts, and match.ts, which gives everything here on. Like both of them: no
// Node, no page, and every zod thing stands in a function that is called at once, so the engine does not pack zod.

// ---- Limits -----------------------------------------------------------------------------------------------

/** Measured, see docs/ROOMS.md "How many fit into one match". The wire itself could count to 250. */
export const FIT = {
  /** People in one match, in the kind of game that takes the most. ROOM_MOST is this. What one game takes stands in its manifest. */
  people: 24,
  /** On one side. */
  side: 12,
  /** One browser thinks for so many computer players at most. */
  computers: 12,
  /** What a player can choose from. More is a wall of buttons. */
  formats: 5,
  rounds: 15, roles: 3,
} as const

// ---- The parts ---------------------------------------------------------------------------------------------

export const GOALS = ['last', 'most', 'first', 'hold', 'carry', 'plant', 'finish', 'waves', 'reach', 'boss', 'game', 'own'] as const
export type GoalId = (typeof GOALS)[number]
/** The id of a format, and the name of a goal of its own. */
export const FORMAT_ID = /^[a-z0-9][a-z0-9-]{0,23}$/
const ID = FORMAT_ID

const goalShape = () => z.discriminatedUnion('is', [
  /** The last side, or the last one, that is still in. */
  z.object({ is: z.literal('last') }),
  /** Most of it when the time is up. time: the best time, so less is better. */
  z.object({ is: z.literal('most'), of: z.enum(['points', 'beaten', 'time', 'goals']) }),
  /** The first who has so many. */
  z.object({ is: z.literal('first'), of: z.enum(['points', 'beaten', 'goals']), to: z.number().int().min(1).max(1000) }),
  /** Stand in a place longer than the others. moves: after a while it is somewhere else. */
  z.object({ is: z.literal('hold'), seconds: z.number().int().min(10).max(900), places: z.number().int().min(1).max(3), moves: z.boolean() }),
  /** Take something from the others, or from the middle, and bring it home so often. */
  z.object({ is: z.literal('carry'), times: z.number().int().min(1).max(20), from: z.enum(['others', 'middle']) }),
  /** Side 0 plants, side 1 stops it. After so many seconds side 0 has won the round. */
  z.object({ is: z.literal('plant'), seconds: z.number().int().min(10).max(90) }),
  /** first: the best one of a side counts. all: the places of the side together. relay: one after the other, and the last one's time counts. */
  z.object({ is: z.literal('finish'), counts: z.enum(['first', 'all', 'relay']) }),
  z.object({ is: z.literal('waves'), n: z.number().int().min(1).max(50) }),
  /** Everybody has to get to one place. */
  z.object({ is: z.literal('reach') }),
  z.object({ is: z.literal('boss') }),
  /** What the game is about anyway, with others in it. That is what "as a team" has meant until now. */
  z.object({ is: z.literal('game') }),
  /** In the creator's own words. The AI builds it on ctx.room.goal(id). What it is worth: worthOf(). */
  z.object({ is: z.literal('own'), id: z.string().regex(ID), words: z.string().trim().min(1).max(200) }),
])
export type Goal = z.infer<ReturnType<typeof goalShape>>

const sidesShape = () => z.discriminatedUnion('as', [
  /** Everybody for himself. */
  z.object({ as: z.literal('each') }),
  /** count left out: as many sides as the people fill, two at least. */
  z.object({ as: z.literal('equal'), of: z.number().int().min(1).max(FIT.side), count: z.number().int().min(2).max(FIT.people).optional() }),
  /** One against seven is [1, 0]. 0 stands once and means: all others. */
  z.object({ as: z.literal('uneven'), sizes: z.array(z.number().int().min(0).max(FIT.side)).min(2).max(4) }),
  /** All against the computer. */
  z.object({ as: z.literal('together') }),
])
export type Sides = z.infer<ReturnType<typeof sidesShape>>

const roleShape = () => z.object({
  name: z.string().trim().min(1).max(24),
  /** The side it belongs to in "uneven". Left out: on every side. */
  side: z.number().int().min(0).max(3).optional(),
  count: z.number().int().min(1).max(FIT.side),
  /** chance: the program draws it. turns: whoever has waited longest. best: whoever won the last match. Nobody picks a role that is better than the others. */
  given: z.enum(['chance', 'turns', 'best']),
  /** Times as much as everybody else. */
  health: z.number().min(0.1).max(20).optional(), strength: z.number().min(0.1).max(10).optional(), speed: z.number().min(0.5).max(2).optional(),
  /** false: he carries nothing to fight with. */
  armed: z.boolean().optional(),
})
export type Role = z.infer<ReturnType<typeof roleShape>>

/** The parts without the rules between them. */
const parts = () => ({
  sides: sidesShape(),
  people: z.object({ least: z.number().int().min(1).max(FIT.people), most: z.number().int().min(1).max(FIT.people) }),
  goal: goalShape(),
  /**
   * out: until the match or the round is over. back: after some seconds, endlessly or so often. side: he goes on with those who
   * have beaten him. help: he lies on the ground first, and a friend can get him up.
   */
  beaten: z.object({ then: z.enum(['out', 'back', 'side']), lives: z.number().int().min(2).max(20).optional(), after: z.number().int().min(1).max(30).optional(), help: z.boolean() }),
  /** best: whoever has won more than half of them. sum: points of all rounds. knockout: after each round the worse half is out, so the last round is a final. swap: the sides change places at half time. */
  rounds: z.object({ of: z.number().int().min(1).max(FIT.rounds), win: z.enum(['best', 'sum', 'knockout']), swap: z.boolean() }),
  /** slow: it stays open for half of the time. fast: it is closed long before the time is up. */
  ring: z.enum(['slow', 'normal', 'fast']).nullable(),
  friendlyFire: z.boolean(),
  roles: z.array(roleShape()).max(FIT.roles),
  /** Computers stand in empty places until so many bodies are there, never more than FIT.computers of them. 0: none. */
  fill: z.number().int().min(0).max(FIT.people),
  /** start: what everybody has in his hands, in words. find: more lies around. climb: the next one for everybody he beats, as in a gun game. */
  kit: z.object({ start: z.string().trim().max(80).optional(), find: z.boolean(), climb: z.boolean() }),
  /** minutes 0: until somebody has won. up: who wins when it is over: whoever is best, nobody, or this side. */
  time: z.object({ minutes: z.number().int().min(0).max(15), up: z.union([z.enum(['best', 'nobody']), z.number().int().min(0).max(3)]), /** Only with goals of a ball: a break after half of the time. */ halves: z.boolean().optional(), /** And a draw goes on until the next goal. Left out: yes. */ extra: z.boolean().optional() }),
  /** Whoever comes when it runs. next: he watches and is in the next one. */
  late: z.enum(['now', 'next']),
  /** People move one after the other, like with cards. */
  turns: z.boolean(),
  /** alone: strangers meet. party: friends come together and stay on one side. link: a room of their own, for fun. */
  join: z.array(z.enum(['alone', 'party', 'link'])).min(1).max(3),
})

/** One format, complete. That is what is saved, sent to the program and given to the game. */
export const formatSchema = /* @__PURE__ */ (() => z.object({
  id: z.string().regex(ID), name: z.string().trim().min(1).max(24),
  /** Which ready-made setting it began as. Only for a picture and for the studio. */
  known: z.string().regex(ID).optional(),
  /** What it is played with, in a game that has several kinds of match on one map: 'car', 'boat'. One of `variants` in the manifest. Strangers of two kinds never meet. */
  variant: z.string().regex(ID).optional(),
  ...parts(),
}).superRefine((f, c) => { for (const problem of problemsOf(f as MatchFormat)) c.addIssue({ code: 'custom', message: problem }) }))()
export type MatchFormat = {
  id: string; name: string; known?: string; variant?: string; sides: Sides; people: { least: number; most: number }; goal: Goal; beaten: { then: 'out' | 'back' | 'side'; lives?: number; after?: number; help: boolean }
  rounds: { of: number; win: 'best' | 'sum' | 'knockout'; swap: boolean }; ring: 'slow' | 'normal' | 'fast' | null; friendlyFire: boolean; roles: Role[]; fill: number; kit: { start?: string; find: boolean; climb: boolean }
  time: { minutes: number; up: 'best' | 'nobody' | number; halves?: boolean; extra?: boolean }; late: 'now' | 'next'; turns: boolean; join: ('alone' | 'party' | 'link')[]
}
/** What the words of a creator, the AI or a button say. Everything that is not said is missing, and settle() asks or shows it. */
export const draftSchema = /* @__PURE__ */ (() => z.object({ id: z.string().regex(ID), name: z.string().trim().min(1).max(24), known: z.string().regex(ID), variant: z.string().regex(ID), ...parts() }).partial())()
export type MatchDraft = Partial<MatchFormat>

/** settings.match. Left out: settings.together decides, like before. */
export const matchSettingsSchema = /* @__PURE__ */ (() => z.object({ formats: z.array(formatSchema).min(1).max(FIT.formats) })
  .refine((m) => new Set(m.formats.map((f) => f.id)).size === m.formats.length, 'Two ways to play have the same name'))()
export type MatchSettings = z.infer<typeof matchSettingsSchema>

/** What makes no sense together, one sentence for each. Empty: fine. */
export function problemsOf(f: MatchFormat): string[] {
  const no: string[] = [], { sides, goal, people, rounds, beaten, time } = f, all = sides.as === 'together', fixed = sides.as === 'uneven' ? sides.sizes : null
  if (people.least > people.most) no.push('The fewest people are more than the most.')
  if (sides.as === 'equal' && people.most < sides.of * (sides.count ?? 2)) no.push(`${sides.count ?? 2} sides of ${sides.of} need room for ${sides.of * (sides.count ?? 2)} people.`)
  if (sides.as === 'equal' && sides.of === 1 && sides.count === undefined) no.push('Sides of one are "everybody for himself".')
  if (fixed && (fixed.filter((n) => n === 0).length > 1 || fixed.reduce((a, b) => a + b, 0) >= people.most)) no.push('The sides do not fit into the match.')
  if (all !== TOGETHER.includes(goal.is) && goal.is !== 'game' && goal.is !== 'own') no.push(all ? 'All together against the computer needs a goal for all: waves, a boss, a place to reach.' : 'This goal is one for all together, so there are no sides in it.')
  if (goal.is === 'game' && !all) no.push('The goal of the game itself is played together. Against each other a match needs its own goal.')
  if (goal.is === 'plant' && (sides.as !== 'equal' || sides.count !== 2) && fixed?.length !== 2) no.push('One side plants and one stops it, so there are two sides.')
  if (goal.is === 'last' && beaten.then === 'back' && beaten.lives === undefined) no.push('Where everybody always comes back, nobody is ever the last one.')
  if (beaten.lives !== undefined && beaten.then !== 'back') no.push('Several lives are for those who come back.')
  if (beaten.help && (sides.as === 'each' || beaten.then === 'side')) no.push('Only a friend can help somebody up.')
  if (byGoals(f)) {
    if (sides.as === 'each' || (sides.as === 'equal' && sides.count === undefined) || (sides.as === 'equal' && (sides.count ?? 2) > 4)) no.push('With goals there are two sides, or up to four.')
    if (beaten.then !== 'back' || beaten.lives !== undefined) no.push('Nobody is out in a match for goals.')
  } else if (time.halves !== undefined || time.extra !== undefined) no.push('Halves and overtime are for matches with goals.')
  if (goal.is === 'most' && time.minutes === 0) no.push('"Most points" needs a time at which it is over.')
  if (typeof time.up === 'number' && time.up >= (fixed?.length ?? (sides.as === 'equal' ? sides.count ?? 2 : 0))) no.push('Nobody is on the side that wins when the time is up.')
  if (rounds.win === 'knockout' && (all || rounds.of > 5)) no.push('Going out round by round is for people against each other, and five rounds are enough for everybody.')
  if (rounds.win === 'best' && rounds.of % 2 === 0) no.push('"Best of" needs an odd number, so that somebody has more than half.')
  if (rounds.swap && (rounds.of < 2 || (sides.as !== 'uneven' && !(sides.as === 'equal' && sides.count === 2)))) no.push('Changing sides needs two sides and more than one round.')
  if (f.turns && (people.most !== 2 || goal.is === 'finish')) no.push('One after the other is for exactly two people.')
  if (f.late === 'now' && (goal.is === 'last' || rounds.win === 'knockout' || f.turns)) no.push('Whoever comes late would have an advantage here. He is in the next one.')
  if (f.join.includes('party') && (sides.as === 'each' || f.turns)) no.push('Friends who come together need a side of their own.')
  return no
}
/** Goals of a ball decide it. */
export const byGoals = (f: Pick<MatchFormat, 'goal'>) => 'of' in f.goal && f.goal.of === 'goals'
/** A match for goals stands still for kick-offs, a break and overtime, and all screens count that together. After this the program ends it in any case, in milliseconds. */
export const goalsLength = (minutes: number) => (minutes * 1.6 + 5) * 60_000
/** Minutes of one round: what the format says, else what the creator has set for every run. */
export const minutesOf = (f: Pick<MatchFormat, 'time'> | null | undefined, minutes: number) => f?.time.minutes || minutes
export const TOGETHER: readonly GoalId[] = ['waves', 'reach', 'boss', 'game']

/** People on the side that takes "all others". */
export const restOf = (sizes: readonly number[], people: number) => people - sizes.reduce((a, b) => a + b, 0)

// ---- What a game can do ----------------------------------------------------------------------------------------------

/** relay: one after the other. all: the places of a side count together. goals: "most" and "first" can count goals of a shared ball (ctx.room.ball). */
export const ABLE = ['help', 'rounds', 'ring', 'uneven', 'roles', 'bots', 'climb', 'find', 'turns', 'relay', 'all', 'goals'] as const
/** `match` in manifest.json, next to `rooms`. The code has to do all of it, and the room test plays it. The engine brings what is not a place or a thing of the game. */
export const manifestMatchSchema = /* @__PURE__ */ (() => z.object({
  most: z.number().int().min(2).max(FIT.people),
  /** The largest side for which there is room at the start. */
  side: z.number().int().min(1).max(FIT.side),
  /** People who can play it together against the computer, when that is less. */
  together: z.number().int().min(1).max(FIT.people).optional(),
  goals: z.array(z.object({ is: z.enum(GOALS), /** Only for "own": which one. */ id: z.string().regex(ID).optional() })).min(1).max(20),
  beaten: z.array(z.enum(['out', 'back', 'side'])).max(3).default([]),
  /** Everything else that is not there by itself. */
  has: z.array(z.enum(ABLE)).max(ABLE.length).default([]),
  /** Kinds of match on one map, like cars and boats. Every format belongs to one of them, to the first when it says nothing. Only list what is built. name: one of it, "Car". */
  variants: z.array(z.object({ id: z.string().regex(ID), name: z.string().trim().min(1).max(16) })).min(1).max(FIT.formats).optional(),
  /** Seconds everybody has to load before a match of strangers starts without him. Left out: TIMES.load. Only for a game that is large. */
  load: z.number().int().min(20).max(60).optional(),
  /** Seconds in which nobody can have finished such a match, for each of what the param `per` counts, like laps. Whoever says so sooner does not end it for the others. Only for a race. */
  least: z.object({ seconds: z.number().int().min(1).max(3600), per: z.string().regex(/^[A-Za-z][A-Za-z0-9]{0,39}$/).optional(),
    /** The most points for each of them: home for who has finished, out for who has not. The server refuses more in a match, where the score is only what a screen says. */
    points: z.object({ home: z.number().int().min(1).max(1e8), out: z.number().int().min(0).max(1e8) }).optional() }).optional(),
}).refine((m) => m.goals.every((g) => (g.is === 'own') === (g.id !== undefined)), 'match: a goal of its own needs a name, and only that one')
  .refine((m) => new Set(m.variants?.map((v) => v.id)).size === (m.variants?.length ?? 0), 'match.variants lists the same one twice'))()
export type ManifestMatch = z.infer<typeof manifestMatchSchema>

// ---- The prize of a match -----------------------------------------------------------------------------------------------

/** treasury.matchPrize.places: what first, second and third get of the prize, percent. Left out: the first one gets all of it, like before. */
export const placesSchema = /* @__PURE__ */ (() => z.array(z.number().int().min(5).max(100)).min(1).max(3)
  .refine((p) => p.reduce((a, b) => a + b, 0) === 100 && p.every((n, i) => i === 0 || n <= p[i - 1]!), 'Together it has to be 100, and nobody gets more than the one before him'))()

// ---- Wire and receipt ------------------------------------------------------------------------------------------------------

// Only additions. Whoever does not send them gets a room like today. rooms.ts puts these fields into its own schemas.

/** facts.formats. facts.ways stays next to it, so an old program still opens a room. */
export const factsMore = () => ({ formats: z.array(formatSchema).min(1).max(FIT.formats).optional(), /** Seconds to load, see manifestMatchSchema. */ load: z.number().int().min(20).max(60).optional(), /** Seconds nobody can be faster than, see `least` there. */ least: z.number().min(1).max(36_000).optional() })
/** In the ticket. wants: the format he picked, null: whatever comes. party: signed by the site, so nobody can say that he came with somebody. */
export const ticketMore = () => ({ /** He opens a public lobby, see `opens` in rooms.ts. */ opens: z.boolean().optional(), chat: z.boolean().optional(), wants: z.string().regex(ID).nullable().optional(), party: z.string().regex(/^[A-Za-z0-9_-]{8,32}$/).nullable().optional() })
/**
 * In "go". sides and roles: for each of `seats`. bots: the computers, everyone with a seat and a side. round: from 0. won: the side that has
 * won each round so far. Everything is drawn by the program, and every screen gets the same.
 */
export interface GoMore { format?: string; sides?: number[]; roles?: (number | null)[]; bots?: { seat: number; side: number; role?: number }[]; round?: number; won?: (number | null)[]; /** Your own side, when you come into a match that runs. */ you?: number }

const atMost = (n: number) => z.number().int().min(0).max(n)
/** What a match was played as. Whole, because the creator can change his formats while it runs. Without it a match is judged like before. */
export const matchMore = () => ({ format: formatSchema.optional() })
/** Known from the countdown on: the side of each of `runs`, and with whom he came, a number for this match only. */
export const runsMore = () => ({ sides: z.array(atMost(FIT.people - 1)).max(FIT.people).optional(), parties: z.array(atMost(FIT.people - 1).nullable()).max(FIT.people).optional() })
/** Every round but one that was cut off. at: when it began and ended, on the clock of the match. time: the time was up. outs: when each row of `seats` was beaten in it, null: he stood. */
export const receiptMore = () => ({
  rounds: z.array(z.object({ from: atMost(3_660_000), to: atMost(3_660_000), time: z.boolean(), outs: z.array(atMost(3_660_000).nullable()).max(FIT.people * 3) })).max(FIT.rounds).optional(),
})
/** Added to each seat of the receipt. */
export const seatMore = () => ({ party: atMost(FIT.people - 1).nullable().optional(), role: atMost(FIT.roles - 1).nullable().optional() })

/** `says` of a page or a receipt from before had eight places. Both lengths are good, and an old one is filled up. */
export const OLD_SAYS = 8
export const saysShape = () => z.union([z.array(atMost(FIT.people)).length(FIT.people), z.array(atMost(FIT.people)).length(OLD_SAYS)]).transform((l) => (l.length === FIT.people ? l : [...l, ...Array<number>(FIT.people - l.length).fill(0)]))
