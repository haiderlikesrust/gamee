import { z } from 'zod'
import { BRIEF_LIMITS, BUILD_STEPS, type Brief, type BuildStep } from './brief-shape'
import { lengthOf } from './limits'
import { isMeant, wishText } from './lock'
import { TEMPLATE_IDS, TEMPLATES, type Contest, type Rule, type TemplateId } from './types'

export * from './brief-shape'

// What the AI asks before the launch, and what comes out of it: the brief. Shared by the create page, the studio,
// the server and the builder. See docs/QUESTIONS.md. Everything in here is words about a game, never money.

/** Which build step a wish belongs to. The first one only changes names, light, numbers and words, so little fits into it. */
const STEP_WORDS: [BuildStep, RegExp][] = [
  ['polish', /\b(?:sounds?|music|songs?|voices?|soundtrack|menus?|touch|controller|animations?)\b/i],
  // A gift shop on the map is a place, nothing to buy with coins.
  ['world', /\b(?:the (?:map|world)|gift shop)\b/i],
  ['economy', /\b(?:shop|store|skins?|cosmetics?|buy|sell)\b/i],
  ['depth', /\b(?:boss(?:es)?|levels?|stages?|chapters?|modes?|unlock\w*|skill tree|finale|last fight|story|quests?|upgrades?|harder and harder|gets? harder|difficulty)\b/i],
  ['playable', /\b(?:looks? and feels?|mood|colou?rs?|easy|hard from|title|a run (?:lasts?|takes?))\b/i],
  ['world', /\b(?:takes? place|plays? in|set in|map|weather|rain|snow|fog|storm|night|city|town|island|forest|jungle|castle|desert|moon|planet|space|station|house|street|road|sky|sea|under ?water)\b/i],
]
export const stepFor = (text: string): BuildStep => STEP_WORDS.find(([, re]) => re.test(text))?.[0] ?? 'core'

/** More than this does not fit into the small budget of the first build. */
const FIRST_BUILD = 3
export const settleSteps = <T extends { step: BuildStep }>(lines: T[]): T[] => {
  let first = 0
  return lines.map((l) => (l.step === 'playable' && ++first > FIRST_BUILD ? { ...l, step: 'core' as const } : l))
}

/** The question how the two halves of a mix come together. Without a mix its answer means nothing. */
export const MEET_ID = 'meet'

// ---- What is asked -------------------------------------------------------------

/** In the order they are asked. "together" waits until the site can do it, see can.ts. "cannot": what takes the place of a wish that cannot be done. "clash": two wishes that cannot both be true. */
export const TOPICS = ['together', 'cannot', 'clash', 'play', 'end', 'coins', 'must', 'place', 'mood', 'hard', 'never', 'long'] as const
export type Topic = (typeof TOPICS)[number]

export const ASK_LIMITS = { questions: 5, more: 2, answers: 4, text: 160, answer: 80, own: 200, understood: 280, loose: 6 } as const

/** What an answer can lead to in step 3. It is only offered there, and the amounts are always the creator's. */
export type Offer =
  /** step: every so many of them, as in types.ts. share: only when the creator said how much of the pot. */
  | { kind: 'contest'; every: Contest['every']; step?: number; share?: number; winners: number; name: string }
  /** An event that starts so many minutes after the launch. */
  | { kind: 'event'; after: number; lasts: number; share: number; winners: number; name: string }
  | { kind: 'moment'; key: string; label: string }

const offerSchema = z.discriminatedUnion('kind', [
  // The limits stand in limits.ts. Whatever is added here is checked by them like everything typed by hand.
  z.object({ kind: z.literal('contest'), every: z.enum(['minute', 'hour', 'day', 'week']), step: z.number().int().min(2).max(1000).optional(), share: z.number().positive().max(100).optional(), winners: z.number().int().min(1).max(50), name: z.string().min(1).max(32) }),
  z.object({ kind: z.literal('event'), after: z.number().int().positive(), lasts: z.number().int().positive(), share: z.number().positive().max(100), winners: z.number().int().min(1).max(50), name: z.string().min(1).max(32) }),
  z.object({ kind: z.literal('moment'), key: z.string().max(80), label: z.string().max(80) }),
])

const answerSchema = z.object({
  id: z.string().min(1).max(24),
  /** On the button. */
  text: z.string().min(1).max(ASK_LIMITS.answer),
  /** What it means for the game, as a line of the brief. Empty when nothing has to be built for it. */
  line: z.string().max(BRIEF_LIMITS.line).default(''),
  offers: z.array(offerSchema).max(3).default([]),
  /** Its line names something that must not be in the game. */
  never: z.literal(true).optional(),
  /** People play against each other, and whoever wins a match gets a part of the prize pot. The page sets both. */
  match: z.literal(true).optional(),
  /** The way to play together that comes closest to what they described. The page puts it into the game. */
  near: z.literal(true).optional(),
})
export type Answer = z.infer<typeof answerSchema>

const noteSchema = z.object({ wish: z.string().max(BRIEF_LIMITS.line), says: z.string().max(320), id: z.string().max(24) })
/** A wish that cannot be done, and an honest sentence about it. id: which entry of can.ts, or "rule" for one that belongs into step 3. */
export type Note = z.infer<typeof noteSchema>

const questionSchema = z.object({
  id: z.string().min(1).max(24),
  topic: z.enum(TOPICS),
  /** Something this site cannot do, said before it is asked what should happen instead, and its id in can.ts. No coin is launched before it has an answer. */
  says: z.string().max(320).optional(),
  cannot: z.string().max(24).optional(),
  /** Other wishes that the same answer settles. */
  also: z.array(noteSchema).max(8).optional(),
  /** The creator's own words that led to it. */
  quote: z.string().max(BRIEF_LIMITS.line).optional(),
  /** Where it stands, when that is not the description of the game. */
  where: z.string().max(240).optional(),
  text: z.string().min(1).max(ASK_LIMITS.text),
  answers: z.array(answerSchema).min(1).max(ASK_LIMITS.answers),
  step: z.enum(BUILD_STEPS).optional(),
  /** Only asked after one of these answers. */
  after: z.object({ question: z.string().max(24), answers: z.array(z.string().max(24)).min(1).max(4) }).optional(),
})
export type Question = z.infer<typeof questionSchema>

/** Words about coins that nothing was made of. coins: the number in them, when there is exactly one. */
const looseSchema = z.object({ words: z.string().min(1).max(BRIEF_LIMITS.line), coins: z.number().int().positive().optional() })
export type Loose = z.infer<typeof looseSchema>

const askSchema = z.object({
  /** The kind of game from types.ts, or "other". */
  kind: z.string().max(24),
  /** What the AI took from the description, in one or two sentences. */
  understood: z.string().max(ASK_LIMITS.understood),
  /** The same for the brief: the game, and single lines that stand in the description. */
  game: z.string().max(BRIEF_LIMITS.game),
  must: z.array(z.object({ text: z.string().max(BRIEF_LIMITS.line), step: z.enum(BUILD_STEPS) })).max(BRIEF_LIMITS.must),
  never: z.array(z.string().max(BRIEF_LIMITS.line)).max(BRIEF_LIMITS.never),
  notes: z.array(noteSchema).max(BRIEF_LIMITS.not),
  questions: z.array(questionSchema).max(ASK_LIMITS.questions + BRIEF_LIMITS.not),
  /** Contests that stand in the description, and moments that shall pay without a number. Rules in it are found by the plan. */
  offers: z.array(offerSchema).max(8).default([]),
  /** The line in `coins` that asks for the contest at the same place in `offers`. Empty when none does by itself. */
  offered: z.array(z.string().max(BRIEF_LIMITS.line)).max(8).optional(),
  /** Rules that only a model found in the description, with the words they stand on. Like all others they are offered, and nothing is paid before the creator adds one. */
  rules: z.array(z.object({ rule: z.unknown(), quote: z.string().max(400), note: z.string().max(400).optional() })).max(8).default([]),
  /** Ways to play together that only a model found, for example in another language. The page offers them like the ones from the words. */
  matches: z.array(z.unknown()).max(5).optional(),
  /** What it says about who earns coins, in the creator's words. That is for step 3, and not part of the brief. */
  coins: z.array(z.string().max(BRIEF_LIMITS.line)).max(BRIEF_LIMITS.coins).default([]),
  /** What it says about coins, and no rule, contest, note or question came from it. The page says it back and asks, and no launch waits for it. */
  loose: z.array(looseSchema).max(ASK_LIMITS.loose).default([]),
  /** What the description says already. An older answer to it does not count any more. */
  settled: z.array(z.enum(TOPICS)),
  /** Who wrote the questions: a model that read the description, or we, by the kind of game. */
  by: z.enum(['words', 'model']),
  /** What has to be settled before the launch, see lock.ts. */
  wishes: z.array(z.object({ id: z.string().max(24), quotes: z.array(z.string().max(BRIEF_LIMITS.line)).min(1).max(20), says: z.string().max(320), where: z.array(z.enum(['name', 'description', 'wishes', 'rules', 'names', 'lines'])).max(6).optional(), both: z.literal(true).optional(), promise: z.literal(true).optional() })).max(BRIEF_LIMITS.not).optional(),
  missing: z.object({ why: z.enum(['kind', 'unclear', 'nothing']), wish: z.string().max(BRIEF_LIMITS.line), says: z.string().max(320), close: z.array(z.enum(TEMPLATE_IDS)).max(40), unread: z.literal(true).optional() }).optional(),
})
export type Ask = z.infer<typeof askSchema>

// ---- The conversation, as the create page keeps it --------------------------------

/** One answer. The question comes with it, so it still makes sense when the questions change. */
export interface Given {
  question: Question
  /** Id of the answer that was tapped. */
  pick?: string
  own?: string
  /** "You decide" */
  you?: true
  /** "I did not mean it that way" */
  meant?: true
  /** What the server found in the own words: something that cannot be done, or rules for step 3. */
  says?: string
  cannot?: string
  offers?: Offer[]
  rules?: Rule[]
}
export interface Edit { of: string; text: string | null; /** For when the line it belongs to is gone. */ side?: 'must' | 'never' }
export interface Talk {
  /** The description these questions belong to. */
  prompt: string
  /** The base game the creator chose, when they did. Another one gets other questions. */
  start?: TemplateId
  /** What they had pressed about a mix of two games when it was read, see choiceKey() in mix.ts. */
  mix?: string
  ask: Ask
  given: Given[]
  /** They wanted to go on without answering the rest. */
  skipped: boolean
  /** Lines the creator changed or took out, by the key of the line. */
  edits: Record<string, Edit>
  /** Lines they added. */
  extra: { key: string; side: 'must' | 'never'; text: string }[]
  /** Words in lines of their own that sound like something impossible and are not meant that way. */
  meant?: { id: string; wish: string }[]
  /** Words about coins that they made a rule of, or said that nothing is meant. */
  heard?: string[]
}

const HEARD = 40
const givenSchema = z.object({
  question: questionSchema, pick: z.string().max(24).optional(), own: z.string().max(ASK_LIMITS.own).optional(), you: z.literal(true).optional(), meant: z.literal(true).optional(), says: z.string().max(400).optional(), cannot: z.string().max(24).optional(),
  offers: z.array(offerSchema).max(4).optional(), rules: z.array(z.unknown()).max(4).optional(),
})
const talkSchema = z.object({
  prompt: z.string().max(4000), start: z.enum(TEMPLATE_IDS).optional(), mix: z.string().max(40).optional(), ask: askSchema, given: z.array(givenSchema).max(40), skipped: z.boolean(),
  edits: z.record(z.string().max(240), z.object({ of: z.string().max(2000), text: z.string().max(2000).nullable(), side: z.enum(['must', 'never']).optional() })),
  extra: z.array(z.object({ key: z.string().max(40), side: z.enum(['must', 'never']), text: z.string().max(400) })).max(20),
  meant: z.array(z.object({ id: z.string().max(24), wish: z.string().max(BRIEF_LIMITS.line) })).max(BRIEF_LIMITS.not).optional(),
  heard: z.array(z.string().max(BRIEF_LIMITS.line)).max(HEARD).optional(),
})
/** What this browser remembers, or null when it does not fit any more. Rules in it are checked again where they are added. */
export const readTalk = (raw: unknown): Talk | null => (talkSchema.safeParse(raw).data as Talk | undefined) ?? null

const answered = (g: Given) => !!(g.pick || g.own || g.you || g.meant)
/** A question about something that cannot be done. Nobody can skip it, and it always finds room. */
export const isLock = (q: Question) => !!q.cannot
const holds = (q: Question, given: Given[]) => !q.after || given.some((g) => g.question.id === q.after!.question && !!g.pick && q.after!.answers.includes(g.pick))

/** The questions of this conversation, in order. Answers from before stay in front, and there are never more than five and two, except for what has to be settled. */
export function questionsOf(t: Pick<Talk, 'ask' | 'given'>): Question[] {
  const mine = new Map(t.given.filter(answered).map((g) => [g.question.id, g.question]))
  const first = t.ask.questions.filter((q) => !q.after)
  const older = [...mine.values()].filter((q) => !q.after && !first.some((x) => x.id === q.id))
  const [locks, rest] = [first.filter(isLock), first.filter((q) => !isLock(q))]
  const room = Math.max(ASK_LIMITS.questions - older.length - locks.length, 0)
  // One that has an answer is never the one that has no room.
  const kept = new Set([...locks, ...[...rest.filter((q) => mine.has(q.id)), ...rest.filter((q) => !mine.has(q.id))].slice(0, room)].map((q) => q.id))
  const more = [...t.ask.questions, ...mine.values()].filter((q, i, all) => q.after && all.findIndex((x) => x.id === q.id) === i && holds(q, t.given)).slice(0, ASK_LIMITS.more)
  return [...older, ...first.filter((q) => kept.has(q.id)).map((q) => mine.get(q.id) ?? q)].flatMap((q) => [q, ...more.filter((m) => m.after!.question === q.id)])
}
export const givenTo = (t: Pick<Talk, 'given'>, id: string) => t.given.find((g) => g.question.id === id && answered(g))
export const openQuestions = (t: Pick<Talk, 'ask' | 'given'>) => questionsOf(t).filter((q) => !givenTo(t, q.id))

/** An answer in place of the old one. Follow-ups of another answer go with it. */
export function answer(t: Talk, g: Given): Talk {
  const given = [...t.given.filter((x) => x.question.id !== g.question.id), g]
  return { ...t, given: given.filter((x) => holds(x.question, given)) }
}

/** Topics that mean the same in every kind of game. */
const ANYWHERE: Topic[] = ['mood', 'hard', 'long', 'never']

/** The wishes one question is about, by their ids. */
const idsOf = (q: Question) => [...(q.cannot ? [q.cannot] : []), ...(q.also ?? []).map((n) => n.id)]
/** An answer to "that cannot be done" counts for what it was given to. It goes when the thing has become possible, and when the text now asks for something else that cannot be done either. */
function stillSettles(g: Given, now: Question, next: Ask): boolean {
  const before = idsOf(g.question)
  if (before.length && !isLock(now) && (now.topic !== 'coins' || g.meant)) return false
  if (idsOf(now).some((id) => !before.includes(id))) return false
  const was = [{ id: g.question.cannot ?? '', wish: g.question.quote ?? '' }, ...(g.question.also ?? [])].map((n) => ({ id: n.id, wish: n.wish, how: 'meant' as const }))
  return !g.meant || idsOf(now).every((id) => isMeant(id, next.wishes?.find((w) => w.id === id)?.quotes ?? [], was))
}

/** The answers that still fit when the description was changed. What it says itself now needs no answer, and what was about another kind of game is gone. */
export function keepAnswers(old: Talk, next: Ask, mix?: string): Given[] {
  // The other game of a mix leads now, or one of them is left out.
  const same = old.ask.kind === next.kind && (old.mix ?? '') === (mix ?? '')
  const kept = old.given.filter(answered).flatMap((g): Given[] => {
    const q = next.questions.find((x) => x.id === g.question.id)
    if (q) {
      if (!stillSettles(g, q, next)) return []
      if (g.you || g.own || g.meant) return [{ ...g, question: q }]
      const [was] = g.question.answers.filter((a) => a.id === g.pick)
      // The answers about coins are ours and mean the same everywhere, only their words belong to a kind of game.
      const now = q.answers.find((a) => a.text === was?.text) ?? (q.topic === 'coins' ? q.answers.find((a) => a.id === was?.id) : undefined)
      return now ? [{ ...g, question: q, pick: now.id }] : same ? [g] : []
    }
    if (g.question.id === MEET_ID) return []
    // A question about something that cannot be done goes when the wish is gone, and so does one about two wishes that did not fit together.
    if (g.question.says || g.question.topic === 'clash' || next.settled.includes(g.question.topic)) return []
    return same || ANYWHERE.includes(g.question.topic) ? [g] : []
  })
  return kept.filter((g) => holds(g.question, kept))
}

/** The same conversation about a changed description. */
export const moveOn = (old: Talk | null, prompt: string, ask: Ask, /** See Talk.mix. */ mix?: string): Talk =>
  (old ? { ...old, prompt, ask, given: keepAnswers(old, ask, mix) } : { prompt, ask, given: [], skipped: false, edits: {}, extra: [] })

// ---- From the conversation to the brief ----------------------------------------------

export interface Drawn { key: string; side: 'game' | 'must' | 'never'; text: string; step: BuildStep }

const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
/** A line reads like a sentence, whoever wrote it. */
export const asSentence = (s: string) => { const t = s.trim().replace(/\s+/g, ' '); return t && (/[.!?…]["”']?$/.test(t) ? upper(t) : `${upper(t)}.`) }

/** The line an answer brings. Who earns coins is not in it: that is a rule or a contest, and the creator adds it in step 3. */
function lineOf(g: Given): string {
  if (g.question.topic === 'coins' || g.cannot || g.meant) return ''
  if (g.own) return asSentence(g.own)
  return chosen(g)?.line ?? ''
}
/** The answer that counts. Left to the AI, something that cannot be done gets the first one, and the page says so. */
const chosen = (g: Given) => (g.you && isLock(g.question) ? g.question.answers[0] : g.question.answers.find((a) => a.id === g.pick))
/** An answer to it is set up in step 3. */
export const isAboutCoins = (q: Question) => q.topic === 'coins' || q.answers.some((a) => a.offers.length > 0)
/** For something that cannot be done: it stays out, and nothing takes its place. */
export const LEFT_OUT = 'out'

/** What an answer makes of a wish that cannot be done. */
export function settledBy(g: Given): Pick<Brief['not'][number], 'how' | 'instead'> {
  if (g.meant) return { how: 'meant' }
  if (g.own) return { how: 'instead', instead: cut(asSentence(g.own), BRIEF_LIMITS.line) }
  // Who earns coins is never up to the AI.
  if (g.you && isAboutCoins(g.question)) return { how: 'you', instead: 'Nobody earns coins until you set it.' }
  const a = chosen(g)
  if (!a || a.id === LEFT_OUT || a.id === 'none') return { how: 'out' }
  return { how: g.you ? 'you' : 'instead', instead: cut(a.line || asSentence(a.text), BRIEF_LIMITS.line) }
}

const isNever = (g: Given) => g.question.topic === 'never' || !!chosen(g)?.never

/** Every line of the brief, with what the creator changed by hand. */
export function linesOf(t: Talk): Drawn[] {
  const asked = questionsOf(t).flatMap((q) => givenTo(t, q.id) ?? [])
  const all: Drawn[] = [
    { key: 'game', side: 'game', text: t.ask.game, step: 'playable' },
    ...t.ask.must.map((m): Drawn => ({ key: `t:${m.text}`, side: 'must', ...m })),
    ...asked.map((g): Drawn => { const text = lineOf(g); return { key: `q:${g.question.id}`, side: isNever(g) ? 'never' : 'must', text, step: g.question.step ?? stepFor(text) } }),
    ...t.ask.never.map((text): Drawn => ({ key: `t:${text}`, side: 'never', text, step: 'core' })),
    ...t.extra.map((x): Drawn => ({ ...x, step: stepFor(x.text) })),
  ]
  const seen = new Set<string>()
  return all.flatMap((l) => {
    const edit = t.edits[l.key]
    const text = edit && edit.of === l.text ? edit.text : l.text
    const words = `${l.side}:${text?.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()}`
    if (!text?.trim() || seen.has(words)) return []
    seen.add(words)
    return [{ ...l, text }]
  })
}

/** Lines the creator wrote over the text of a description that is another one now. They are offered again, and never dropped without a word. */
export function strayEdits(t: Talk): { key: string; side: 'game' | 'must' | 'never'; text: string }[] {
  const now = new Map(linesOf({ ...t, edits: {} }).map((l) => [l.key, l.text]))
  const there = new Set(linesOf(t).map((l) => `${l.side}:${l.text}`))
  return Object.entries(t.edits).flatMap(([key, e]) => {
    const side = key === 'game' ? 'game' : e.side ?? 'must'
    return e.text !== null && !key.startsWith('q:') && now.get(key) !== e.of && !there.has(`${side}:${e.text}`) ? [{ key, side, text: e.text }] : []
  })
}

const roots = (s: string) => (s.toLowerCase().match(/\p{L}{3,}/gu) ?? []).map((w) => w.replace(/(?:es|s)$/, ''))
/** What must never be in and stands in another line all the same: the word, or null. A longer line describes something, and one word of it proves nothing. */
export function alsoWanted(line: Drawn, all: Drawn[]): string | null {
  const words = line.text.match(/\p{L}{3,}/gu) ?? []
  if (line.side !== 'never' || words.length !== 1) return null
  const [root] = roots(line.text)
  return all.some((l) => l.side !== 'never' && roots(l.text).includes(root!)) ? words[0]!.toLowerCase() : null
}

/** Notes that tell something and put no wish aside: about a rule for coins, how the game is seen, and what is more than two games. */
const ONLY_SAID = ['rule', 'view', 'more']

export interface Told extends Note, Pick<Brief['not'][number], 'how' | 'instead'> {}
/** Wishes that cannot be done, with the sentence about each and what the creator made of it. */
export function notesOf(t: Talk): Told[] {
  const quote = (id: string | undefined) => { const w = t.ask.wishes?.find((x) => x.id === id); return w && wishText(w.quotes) }
  const asked = questionsOf(t).flatMap((q): Told[] => {
    const g = givenTo(t, q.id)
    return q.says ? [{ wish: q.quote ?? q.text, says: q.says, id: q.cannot ?? '' }, ...(q.also ?? [])].map((n) => ({ ...n, wish: quote(n.id) ?? n.wish, ...(g && settledBy(g)) })) : []
  })
  const own = t.given.flatMap((g): Told[] => (g.own && g.says && g.cannot ? [{ wish: g.own, says: g.says, id: g.cannot }] : []))
  // The kind of game they described is not there yet, and they said what it starts from.
  const { missing } = t.ask
  const kind: Told[] = missing?.why === 'kind' && t.start ? [{ wish: missing.wish, says: missing.says, id: 'kind', how: 'instead', instead: asSentence(TEMPLATES[t.start].name) }] : []
  return [...kind, ...asked, ...t.ask.notes, ...own].filter((n, i, all) => all.findIndex((x) => x.says === n.says) === i).slice(0, BRIEF_LIMITS.not)
}

/** What is still said back to them, see "loose". */
export const looseOf = (t: Pick<Talk, 'ask' | 'heard'>): Loose[] => t.ask.loose.filter((l) => !t.heard?.includes(l.words))
/** They made a rule of these words, or nothing is meant. They are not said again, also not when something else in the description changes. */
export const hear = (t: Talk, words: string): Talk => ({ ...t, heard: [words, ...(t.heard ?? []).filter((w) => w !== words)].slice(0, HEARD) })

/** Every contest that was asked for, once for each length, with the words that ask for it. The description and an answer can both want the best of a day. */
export function contestsOf(t: Talk): { offer: Extract<Offer, { kind: 'contest' }>; words: string[] }[] {
  const given = questionsOf(t).flatMap((q) => givenTo(t, q.id) ?? []).flatMap((g) => { const a = g.question.answers.find((x) => x.id === g.pick); return [...(g.offers ?? []), ...(a?.offers ?? [])].map((offer) => ({ offer, words: g.own ?? a?.text ?? '' })) })
  const out: ReturnType<typeof contestsOf> = []
  for (const { offer, words } of [...t.ask.offers.map((offer, i) => ({ offer, words: t.ask.offered?.[i] ?? '' })), ...given]) {
    if (offer.kind !== 'contest') continue
    const same = out.find((x) => lengthOf(x.offer) === lengthOf(offer))
    if (same) same.words.push(words)
    else out.push({ offer, words: [words] })
  }
  return out.map((x) => ({ ...x, words: x.words.filter((w, i, all) => w && all.indexOf(w) === i) }))
}

/** What was said about who earns coins, in the description and in the answers. It is set in step 3, or later in the studio. */
export function coinLinesOf(t: Talk): string[] {
  const given = questionsOf(t).flatMap((q) => (q.topic === 'coins' ? givenTo(t, q.id) ?? [] : [])).filter((g) => !g.you && !g.meant && g.pick !== 'none')
  const said = given.map((g) => g.own ?? g.question.answers.find((a) => a.id === g.pick)?.text ?? '')
  // "Everybody who reaches a goal" says little without the goal.
  const [who, goal] = [said[given.findIndex((g) => !g.question.after)], said[given.findIndex((g) => g.question.after)]]
  const more = t.given.flatMap((g) => { const a = g.question.topic !== 'coins' && isAboutCoins(g.question) ? g.question.answers.find((x) => x.id === g.pick) : undefined; return a?.offers.length ? [a.text] : [] })
  return [...t.ask.coins, ...looseOf(t).map((l) => l.words), ...(who ? [goal ? `${who}: ${goal.charAt(0).toLowerCase()}${goal.slice(1)}` : who] : []), ...more].filter((s) => s.trim().length > 1).slice(0, BRIEF_LIMITS.coins)
}

const cut = (s: string, max: number) => { const t = s.trim(); return t.length <= max ? t : `${t.slice(0, max - 3).replace(/\s+\S*$/, '')}...` }

/** What is sent with the launch. The server checks every line again. */
export function briefOf(t: Talk): Brief {
  const lines = linesOf(t)
  const meant = (t.meant ?? []).map((m) => ({ wish: cut(m.wish, BRIEF_LIMITS.line), id: m.id, how: 'meant' as const }))
  return {
    game: cut(lines.find((l) => l.side === 'game')?.text ?? '', BRIEF_LIMITS.game),
    must: settleSteps(lines.filter((l) => l.side === 'must')).slice(0, BRIEF_LIMITS.must).map((l, i) => ({ id: `m${i + 1}`, text: cut(l.text, BRIEF_LIMITS.line), step: l.step })),
    never: lines.filter((l) => l.side === 'never').slice(0, BRIEF_LIMITS.never).map((l) => cut(l.text, BRIEF_LIMITS.line)),
    not: [...notesOf(t).filter((n) => !ONLY_SAID.includes(n.id) && n.wish.trim().length > 1).map((n) => ({ wish: cut(n.wish, BRIEF_LIMITS.line), id: n.id, ...(n.how && { how: n.how }), ...(n.instead && { instead: n.instead }) })), ...meant].slice(0, BRIEF_LIMITS.not),
    coins: coinLinesOf(t).map((s) => cut(s, BRIEF_LIMITS.line)),
  }
}

/** The conversation counts once somebody answered something, wrote a line, or got to its end because nothing was open. */
export const counts = (t: Talk) => t.given.some(answered) || t.extra.length > 0 || Object.keys(t.edits).length > 0 || (!t.skipped && openQuestions(t).length === 0)

/** Whether a brief goes with the launch: when it says anything, or records which game they took in place of the one they described. */
export const hasBrief = (t: Talk) => counts(t) || (!!t.start && t.ask.missing?.why === 'kind')

/** A rule in the description that only a model found, with the words it stands on. */
export interface Read { rule: Rule; quote: string; note?: string }
export const readOf = (t: Talk) => t.ask.rules as Read[]

/** They picked the closest match this game can do. */
export const takesNear = (t: Pick<Talk, 'given'> | null) => !!t?.given.some((g) => g.question.answers.find((a) => a.id === g.pick)?.near)
/** They picked that whoever wins a match gets a part of the prize pot. */
export const paysMatches = (t: Pick<Talk, 'given'> | null) => !!t?.given.some((g) => g.question.answers.find((a) => a.id === g.pick)?.match)

/** What the answers offer for step 3. */
export function offersOf(t: Talk): { offers: Offer[]; rules: Rule[] } {
  const given = questionsOf(t).flatMap((q) => givenTo(t, q.id) ?? [])
  const offers = [...t.ask.offers, ...given.flatMap((g) => [...(g.offers ?? []), ...(g.question.answers.find((a) => a.id === g.pick)?.offers ?? [])])]
  return { offers: offers.filter((o, i) => offers.findIndex((x) => JSON.stringify(x) === JSON.stringify(o)) === i), rules: given.flatMap((g) => g.rules ?? []) }
}
