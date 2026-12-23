import { createHash } from 'node:crypto'
import { asSentence, ASK_LIMITS, BRIEF_LIMITS, stepFor, TOPICS, type Ask, type Note, type Question, type Topic } from '../../../brief'
import type { Moment, TemplateId } from '../../../types'
import { get, run } from '../../db'
import { env } from '../../env'
import { oneAtATime } from '../../rate'
import { rulesInPrompt } from '../read/prompt'
import { shortRhythm } from '../read/times'
import { kindInWords, templateFromWords, templateManifest } from '../plan'
import { templatesOnDisk } from '../templates'
import { build, HARD, kindFor, LENGTH, moodFor, NEVER, NEVER_CALM, type Kind as About } from './bank'
import { CAN, CAN_IDS, cannotIn, PLAIN, withoutLook, type Found, type Made } from './can'
import { coinQuestions, contestsIn, heldToLimits, PRIZES } from './coins'
import { questionsFromModel } from './model'
import { coinLines, coinWishes, earningIn, isForFun, levelWishes, linesIn, readDescription, sayAgain, type Kind, type Lines, type Reading } from './wishes'

// The questions before a launch. What the site cannot do and everything about money comes from us. A model that has
// read the description writes the rest, and without one the questions for this kind of game do. See docs/QUESTIONS.md.

/** The base a game starts from. close: it plays like what was described, as far as the plan can tell. */
export interface Start { template: TemplateId; close: boolean }

/** The kind of game somebody described. The base can be another one, when nothing closer is ready. */
export function kindOf(prompt: string, start: Start): Kind {
  const { template, clear } = templateFromWords(prompt)
  return clear ? template : start.close ? start.template : kindInWords(prompt) ?? 'other'
}

export interface Desk {
  prompt: string
  kind: Kind
  about: About
  base: TemplateId
  moments: Moment[]
  /** How the base is drawn, and what it does not have. */
  made: Made
  read: Reading
  /** Questions that only we ask, because they are about what cannot be done or about coins. */
  ours: Question[]
  notes: Note[]
}

/** Other people as somebody to beat, or as somebody to play with. */
const AS_FRIENDS = /co ?-?op|together|friends?|amigos|amis|freund|team ?up|squad/i
export function togetherQuestion({ rivals }: Pick<About, 'rivals'>, quote: string, prompt: string): Question {
  const helpers = AS_FRIENDS.test(quote) && !/(?:against|versus|vs|beat|fight|contra|contre|gegen)/i.test(quote)
  const against: [string, string] = ['Yes, against the computer', `The player is up against ${rivals} run by the computer.`]
  const beside: [string, string] = ['Yes, with helpers run by the computer', 'Helpers run by the computer are at the side of the player.']
  const alone: [string, string] = ['No, the player is alone', 'The player is on their own.']
  const q = helpers
    ? build('together', 'together', ['Shall the computer take the part of the others for now?', beside, against, alone])
    : build('together', 'together', ['Shall it be against computer opponents for now?', against, ...(/team|squad|\d ?(?:v|vs) ?\d/i.test(prompt) ? [['Yes, team against team', `The player is in a team run by the computer, against another team of ${rivals}.`] as [string, string]] : []), alone])
  return { ...q, says: CAN.together.says, cannot: 'together', quote: quote.slice(0, 120), step: 'core' }
}

/** The description says itself whether people play alone, as a team or against each other. */
const SAYS_WHO = /\b(?:single ?player|solo|alone|pvp|versus|vs|\d ?v ?\d|co ?-?op|(?:against|with) (?:each other|others?|other (?:players|people)|(?:my |your )?friends)|as a team|last (?:one|man|player)(?: \w+)? (?:standing|survives?|to survive))\b/i
/** For the day when people can play together: from then on this is one of the questions, and nobody has to add it. */
const peopleQuestion = (): Question => ({ ...build('together', 'together', ['Can people play it together?',
  ['Alone', 'Every player is on their own.'], ['As a team', 'People play it together as a team.'], ['Against each other', 'People play it against each other.'], ['Both', 'People can play it as a team and against each other.']]), step: 'core' })

/** Two wishes that cannot both be true. A model finds more of them than these two. */
function clashes({ both, easyAndHard }: Reading): Question[] {
  const [, ...levels] = HARD
  return [
    ...(both ? [{ id: 'clash', topic: 'clash' as const, step: 'core' as const, text: `You want no ${both.what}, and you also write about ${both.what}. Which one counts?`, answers: [
      { id: 'a1', text: `No ${both.what} at all`, line: asSentence(both.what), offers: [], never: true as const },
      { id: 'a2', text: `With ${both.what}`, line: short(asSentence(both.wishes.join('. ')), BRIEF_LIMITS.line), offers: [] },
    ] }] : []),
    ...(easyAndHard ? [build('hard', 'hard', ['You wrote easy, and also hard. Which one counts?', ...levels], 'playable')] : []),
  ]
}

export function deskFor(prompt: string, start: Start, moments: Moment[], made: Made = PLAIN): Desk {
  const kind = kindOf(prompt, start)
  const about = kindFor(kind, prompt)
  const base = start.template
  // A wish for another look leaves the question about the mood open.
  const read = readDescription(withoutLook(prompt, made.look), kind, moments, made.without)
  read.cannot.push(...cannotIn(prompt, false, made.look).filter((f) => f.id === 'look'))
  const each = read.cannot.filter((f, i, all) => all.findIndex((x) => x.id === f.id && (f.id !== 'brands' || x.quote.toLowerCase() === f.quote.toLowerCase())) === i)
  const together = each.find((f) => f.id === 'together')
  const prize = read.said.has('coins') ? undefined : PRIZES.flatMap((id) => each.find((f) => f.id === id) ?? [])[0]
  const coins = read.said.has('coins') ? [] : coinQuestions(about, { template: base, own: kind === base }, moments, prize, prize ? shortRhythm(sentenceWith(prompt, prize.quote)) : null)
  if (together) {
    // Against whom they play is what happens minute by minute. How it ends has to be asked again when nobody else is there.
    if (!AS_FRIENDS.test(together.quote)) read.said.add('play')
  }
  const others = together && togetherQuestion(about, together.quote, prompt)
  const alone: Question[] = others && read.said.has('end') ? [{ ...build('alone', 'end', about.end), step: 'core', after: { question: others.id, answers: [others.answers.at(-1)!.id] } }] : []
  if (SAYS_WHO.test(prompt)) read.said.add('together')
  const people = CAN.together.can && !read.said.has('together') ? [peopleQuestion()] : []
  const ours = [...(others ? [others] : people), ...clashes(read), ...alone, ...coins]
  // Somebody said who earns coins, and neither the plan nor we could make an offer for step 3 from it.
  const paid = !isForFun(prompt) && !rulesInPrompt(prompt, moments, made.without).length && !contestsIn(prompt).length && read.said.has('coins') ? earningIn(prompt) : null
  const notes = [...notesFor(each.filter((f) => f !== together && f !== prize)), ...(paid ? [{ wish: short(paid, BRIEF_LIMITS.line), says: 'This is a rule. Write it down in the next step, where you also say how many coins it pays.', id: 'rule' }] : []),
    ...heldToLimits(prompt).map((n) => ({ wish: short(n.wish, BRIEF_LIMITS.line), says: n.says, id: 'rule' }))]
  return { prompt, kind, about, base, moments, made, read, ours, notes: notes.slice(0, BRIEF_LIMITS.not) }
}

/** What they wrote around a wish. */
const sentenceWith = (prompt: string, quote: string) => prompt.split(/(?<=[.!?;])\s+|\n+/).find((s) => s.includes(quote)) ?? quote

/** One sentence is said once, about every wish it belongs to. */
function notesFor(found: Found[]): Note[] {
  const ids = [...new Set(found.map((f) => f.id))]
  return ids.map((id) => ({ wish: found.filter((f) => f.id === id).map((f) => f.quote).join(', ').slice(0, BRIEF_LIMITS.line), says: CAN[id].says, id })).slice(0, BRIEF_LIMITS.not)
}

/** What makes a game. Once all of it is said, nothing is asked. */
const CORE: Topic[] = ['play', 'end', 'coins', 'place']
/** So few words leave more open than the core. */
const THIN = 14

/** Which topics are still open, the most important first. */
export function openTopics({ read }: Pick<Desk, 'read'>): Topic[] {
  const open = (t: Topic) => !read.said.has(t)
  const core = CORE.filter(open)
  const more = (['must', 'mood', 'hard', 'never', 'long'] as const).filter(open)
  // A short description that says everything is still complete.
  return core.length ? [...core, ...(read.words < THIN ? more : more.filter((t) => t === 'must' || (t === 'mood' && core.length > 1)))] : []
}

const inOrder = (questions: Question[]) => questions.toSorted((a, b) => TOPICS.indexOf(a.topic) - TOPICS.indexOf(b.topic))

/** Ours and the others, never more than fit. What cannot be done comes first, then what matters most. */
export function together(d: Desk, others: Question[]): Question[] {
  const [first, after] = [[...d.ours, ...others].filter((q) => !q.after), [...d.ours, ...others].filter((q) => q.after)]
  const kept = [...first.filter((q) => q.says), ...inOrder(first.filter((q) => !q.says))].slice(0, ASK_LIMITS.questions)
  return [...inOrder(kept), ...after.filter((q) => kept.some((k) => k.id === q.after!.question))]
}

function byHand(d: Desk): Question[] {
  const k = d.about
  const all: Partial<Record<Topic, Question>> = {
    play: build('play', 'play', k.play, 'core'), end: build('end', 'end', k.end, 'core'), must: build('must', 'must', k.must), place: build('place', 'place', k.place, 'world'),
    mood: build('mood', 'mood', moodFor(d.made.look), 'playable'), hard: build('hard', 'hard', HARD, 'playable'), never: build('never', 'never', k.never ?? (k.calm ? NEVER_CALM : NEVER)), long: build('long', 'long', k.long ?? LENGTH, 'playable'),
  }
  const room = ASK_LIMITS.questions - d.ours.filter((q) => !q.after).length
  return openTopics(d).flatMap((t) => all[t] ?? []).slice(0, room)
}

const short = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 3).replace(/\s+\S*$/, '')}...`)

/** The kind of game in front of the creator's own words, unless they say it themselves. */
function inShort({ kind, about, read }: Desk, said: string): string {
  if (kind === 'other') return said || (read.cannot.some((f) => f.id === 'brands') ? 'A game of the kind you named, with a name, a world and characters of its own.' : 'Only a rough idea so far.')
  const bare = said.replace(/[^\p{L}\p{N}]+/gu, '').toLowerCase()
  // "fps" and "shooter" are said with the kind of game already.
  const nothing = bare.length < 5 || about.noun.toLowerCase().replace(/\W+/g, '').includes(bare)
  const words = about.noun.toLowerCase().split(' ')
  const telling = words.slice(words.at(-1) === 'game' ? -2 : -1).join(' ')
  const same = telling.length > 3 && said.toLowerCase().includes(telling)
  return same ? said : nothing ? `${about.noun}.` : `${about.noun}. ${said}`
}

/** As many whole sentences as fit. Only a single long one is cut. */
function whole(text: string, max: number): string {
  if (text.length <= max) return text
  const all = text.match(/[^.!?]+[.!?]+["”']?\s*/g) ?? [text]
  let out = ''
  for (const s of all) { if ((out + s).trim().length > max - 4) break; out += s }
  return out ? `${out.trim()} ...` : short(text, max)
}

/** What fits into the brief beside the answers that are still to come. */
export const roomFor = (questions: Question[]) => ({
  must: BRIEF_LIMITS.must - questions.filter((q) => !['coins', 'never'].includes(q.topic)).length,
  never: BRIEF_LIMITS.never - questions.filter((q) => ['clash', 'never'].includes(q.topic)).length,
})

const coinsIn = (prompt: string) => (isForFun(prompt) ? [] : coinLines(prompt).filter((w) => !cannotIn(w).length).slice(0, BRIEF_LIMITS.coins).map((w) => short(w.replace(/^(?:and|but|also|y|e|et|und|o)\s+/i, ''), BRIEF_LIMITS.line)))

export function askFromWords(typed: string, start: Start, moments: Moment[], made: Made = PLAIN): Ask {
  const d = deskFor(typed, start, moments, made)
  const prompt = withoutLook(typed, made.look)
  const questions = together(d, byHand(d))
  const room = roomFor(questions)
  // A wish that is asked about is no line before it is answered.
  const all = linesIn(prompt)
  const clashing = (l: string) => d.read.both !== null && l === asSentence(d.read.both.what)
  const lines: Lines = { must: all.must.slice(0, room.must), never: all.never.filter((l) => !clashing(l)).slice(0, room.never), from: all.from }
  const kept = [...lines.must, ...lines.never]
  // What has no room as a line stays in the text about the game.
  const coins = coinWishes(prompt)
  const fits = (w: string) => { const own = linesIn(w); return [...own.must, ...own.never].every((l) => kept.includes(l) || clashing(l)) }
  const elsewhere = [...coins, ...all.from.filter(fits), ...(d.read.both?.wishes ?? []), ...(d.read.easyAndHard ? levelWishes(prompt) : [])]
  const said = inShort(d, sayAgain(prompt))
  const game = inShort(d, sayAgain(prompt, elsewhere) || sayAgain(prompt))
  return {
    kind: d.kind,
    understood: whole(said, ASK_LIMITS.understood),
    game: whole(game, BRIEF_LIMITS.game),
    must: lines.must.map((text) => ({ text: short(text, BRIEF_LIMITS.line), step: stepFor(text) })),
    never: lines.never.map((text) => short(asSentence(text), BRIEF_LIMITS.line)),
    notes: d.notes, questions, offers: contestsIn(prompt), coins: coinsIn(prompt), settled: [...d.read.said], by: 'words',
  }
}

// ---- With a model, once per description ------------------------------------------------

const madeOf = (base: TemplateId): Made => { const { look, without } = templateManifest(base); return { look, without } }
const normal = (prompt: string) => prompt.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}%]+/gu, ' ').trim()
/** Another base, another list of what can be done, or a new way of asking gives a description new questions. */
const hashOf = (prompt: string, start: Start, { look, without } = madeOf(start.template)) => createHash('sha256').update(`ask:v5:${start.template}:${start.close}:${look}:${without}:${CAN_IDS.filter((id) => CAN[id].can)}:${normal(prompt)}`).digest('hex')
/** Our own questions in place of an answer that was paid for and could not be used. The model gets another chance a day later. */
const GIVEN_UP_MS = 24 * 3_600_000
function known(hash: string): Ask | null {
  const row = get<{ ask: string; created_at: number }>('SELECT ask, created_at FROM asks WHERE hash = ?', hash)
  const ask = row && JSON.parse(row.ask) as Ask
  return ask && (ask.by === 'model' || Date.now() - row.created_at < GIVEN_UP_MS) ? ask : null
}

/** True when asking about this description cannot cost anything. */
export const askIsFree = (prompt: string, start: Start) => env().AI_MODE !== 'openrouter' || known(hashOf(prompt, start)) !== null

/** Everything a model has said about these words, whichever of our games it was asked for. Empty when it was never asked. */
export const askedBefore = (prompt: string): Ask[] => (env().AI_MODE !== 'openrouter' ? [] : templatesOnDisk().flatMap((template) => [true, false].flatMap((close) => known(hashOf(prompt, { template, close })) ?? [])))

export async function askFor(prompt: string, start: Start, { mayUseModel }: { mayUseModel: boolean }): Promise<Ask> {
  const { moments } = templateManifest(start.template), made = madeOf(start.template)
  const hash = hashOf(prompt, start)
  const kept = known(hash)
  if (kept) return kept
  const words = () => askFromWords(prompt, start, moments, made)
  if (!mayUseModel || env().AI_MODE !== 'openrouter') return words()
  // Two clicks wait for one answer.
  return oneAtATime(`ask:${hash}`, async () => {
    const already = known(hash)
    if (already) return already
    const d = deskFor(prompt, start, moments, made)
    const { answer, paid } = await questionsFromModel(d, d.ours.some((q) => q.topic === 'clash') ? openTopics(d) : ['clash', ...openTopics(d)])
    if (!answer && !paid) return words()
    const ask: Ask = answer ? { kind: d.kind, ...answer, offers: contestsIn(prompt), coins: coinsIn(prompt), settled: [...d.read.said], by: 'model' } : words()
    run('INSERT OR REPLACE INTO asks(hash, ask, created_at) VALUES(?,?,?)', hash, JSON.stringify(ask), Date.now())
    return ask
  })
}
