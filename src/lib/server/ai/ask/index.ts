import { createHash } from 'node:crypto'
import { asSentence, ASK_LIMITS, BRIEF_LIMITS, MEET_ID, stepFor, TOPICS, type Ask, type Loose, type Note, type Offer, type Question, type Topic } from '../../../brief'
import { lengthOf } from '../../../limits'
import { blankEconomy } from '../../../rules'
import type { Moment, TemplateId } from '../../../types'
import { linesOf } from '../../../match'
import { mixLine, mixName } from '../../../mix'
import type { SaidPart } from '../../../rooms'
import { get, run } from '../../db'
import { env } from '../../env'
import { oneAtATime } from '../../rate'
import { earningsIn, type Spoken } from '../read/earn'
import { buybackInPrompt } from '../read/buyback'
import { paysCoins, readPrompt } from '../read/prompt'
import { isDatedEvent, shortRhythm } from '../read/times'
import { besideWins, winsInPrompt } from '../read-together'
import { hitsSaid, kindInWords, mixSaid, templateFromWords, templateManifest } from '../plan'
import { saidTogether } from '../plan-together'
import { templatesOnDisk } from '../templates'
import { build, HARD, kindFor, KINDS, LENGTH, moodFor, NEVER, NEVER_CALM, type Kind as About } from './bank'
import { CAN, CAN_IDS, canHere, cannotIn, isMoney, madeHere, PLAIN, saysOf, viewIn, withoutLook, type Found, type Made } from './can'
import { HUNT_TOGETHER } from './cannot-hunt'
import { coinQuestions, contestsIn, heldToLimits, payFor, PRIZES } from './coins'
import { isPaidOut } from './locks'
import { questionsFromModel } from './model'
import { coinWishNotes, leftOver, SEEN_FROM } from './others'
import { coinLines, coinWishes, earningsLeft, isForFun, levelWishes, linesIn, overlaps, prizesLeft, readDescription, sayAgain, saysNoMore, wishesIn, within, type Kind, type Lines, type Reading } from './wishes'

// The questions before a launch. What the site cannot do and everything about money comes from us. A model that has
// read the description writes the rest, and without one the questions for this kind of game do. See docs/QUESTIONS.md.

type Shaped = Extract<SaidPart, { take: 'format' }>
/** The base a game starts from. close: it plays like what was described, as far as the plan can tell. chosen: the creator picked it, for example in place of a kind we do not have. */
export interface Start { template: TemplateId; close: boolean; chosen?: true; /** The description mixes two of ours, and this is the other one. */ second?: TemplateId; /** The same, and the creator wants to leave that one out. */ leftOut?: TemplateId }

/** The kind of game somebody described, or the one they chose instead. The base can be another one, when nothing closer is ready. */
export function kindOf(prompt: string, start: Start): Kind {
  // Of two that are mixed the one that leads is the kind of game. Which one that is has been said already.
  if (start.chosen || start.second || start.leftOut) return start.template
  const { template, clear } = templateFromWords(prompt)
  // "A top down shooter" starts from our shooter, and the questions are about the game they get.
  return clear ? (start.close && !templatesOnDisk().includes(template) && hitsSaid(prompt).hits.some((h) => h.name && h.side === start.template) ? start.template : template) : start.close ? start.template : kindInWords(prompt) ?? 'other'
}

export interface Desk {
  prompt: string
  kind: Kind
  about: About
  base: TemplateId
  /** From the start. */
  second?: TemplateId
  leftOut?: TemplateId
  moments: Moment[]
  /** How the base is drawn, and what it does not have. */
  made: Made
  read: Reading
  /** Questions that only we ask, because they are about what cannot be done or about coins. */
  ours: Question[]
  notes: Note[]
  /** What the page offers from the description by words alone, and the words it stands on. */
  offered: string[]
  /** The matches that were read in it. How one ends, how many play it and who is on which side is settled with them. */
  shaped: Shaped[]
  /** What it says about coins and nothing above has a word for. */
  loose: Spoken[]
}

/** Other people as somebody to beat, or as somebody to play with. */
const AS_FRIENDS = /co ?-?op|together|friends?|amigos|amis|freund|team ?up|squad/i
export function togetherQuestion({ rivals }: Pick<About, 'rivals'>, quote: string, prompt: string, /** The game it starts from. */ template?: string): Question {
  const helpers = AS_FRIENDS.test(quote) && !/(?:against|versus|vs|beat|fight|contra|contre|gegen)/i.test(quote)
  const against: [string, string] = ['Yes, against the computer', `The player is up against ${rivals} run by the computer.`]
  const beside: [string, string] = ['Yes, with helpers run by the computer', 'Helpers run by the computer are at the side of the player.']
  const alone: [string, string] = ['No, the player is alone', 'The player is on their own.']
  const q = template === 'hunt' ? build('together', 'together', [HUNT_TOGETHER.ask!, ...HUNT_TOGETHER.ways!.map(([text, line]) => [text, line] as [string, string])])
    : helpers ? build('together', 'together', ['Shall the computer take the part of the others for now?', beside, against, alone])
    : build('together', 'together', ['Shall it be against computer opponents for now?', against, ...(/team|squad|\d ?(?:v|vs) ?\d/i.test(prompt) ? [['Yes, team against team', `The player is in a team run by the computer, against another team of ${rivals}.`] as [string, string]] : []), alone])
  return { ...q, says: saysOf('together', undefined, template), cannot: 'together', quote: quote.slice(0, 120), step: 'core' }
}

/** The description says itself whether people play alone, as a team or against each other. */
/** What the page says itself when several people can play this game: whether they do, what the winner of a match gets, and which part of the wish nobody gets. So it is not asked or said here a second time. See plan-together.ts and SAID_NOT in rooms.ts. */
function onThePage(prompt: string, { rooms = [], match }: Made): { shaped: Shaped[]; /** Without a shape of its own, but the last one wins. */ last: boolean; ids: Set<Found['id']>; prize: boolean; /** The words it is said with. */ words: string[] } {
  const said = rooms.length ? saidTogether(prompt, rooms, match) : null
  const words = said?.parts.filter((p) => p.take === 'prize' || p.take === 'big').map((p) => p.said) ?? [], prize = words.length > 0, not = (why: string) => said?.not.some((n) => n.why === why)
  return { shaped: said?.parts.filter((p) => p.take === 'format') ?? [], last: !!said?.parts.some((p) => p.take === 'together' && p.together.as === 'last'), prize, words, ids: new Set<Found['id']>([...(rooms.length ? ['together' as const, 'write' as const] : []), ...(prize ? ['pot' as const] : []), ...(not('stake') ? ['entry' as const] : []), ...(not('sol') ? ['othermoney' as const] : [])]) }
}

/** Two wishes that cannot both be true. A model finds more of them than these two. */
function clashes({ both, easyAndHard, others }: Reading): Question[] {
  const [, ...levels] = HARD
  return [
    ...(both ? [{ id: 'clash', topic: 'clash' as const, step: 'core' as const, text: both.needs ? `You want no ${both.what}, and ${both.needs} lives from them. Which one counts?` : `You want no ${both.what}, and you also write about ${both.what}. Which one counts?`, answers: [
      { id: 'a1', text: `No ${both.what} at all`, line: asSentence(both.what), offers: [], never: true as const },
      { id: 'a2', text: `With ${both.what}`, line: short(asSentence(both.needs ? `There are ${both.what} in the game` : both.wishes.join('. ')), BRIEF_LIMITS.line), offers: [] },
    ] }] : []),
    ...(!both && others ? [{ id: 'clash', topic: 'clash' as const, step: 'core' as const, text: `${others.text} Which one counts?`, answers: others.answers.map(([text, line], i) => ({ id: `a${i + 1}`, text, line, offers: [] })) }] : []),
    ...(easyAndHard ? [build('hard', 'hard', ['You wrote easy, and also hard. Which one counts?', ...levels], 'playable')] : []),
  ]
}

const withoutBuybacks = (typed: string, moments: Moment[]) => buybackInPrompt(typed, { symbol: 'coins', economy: blankEconomy(), moments, without: [] }).rest

/** What only gets a note is said with all its words. A question needs one. */
const EACH_SAID = new Set<Found['id']>(['brands', 'look', 'files', 'admin'])

export function deskFor(typed: string, start: Start, moments: Moment[], made: Made = PLAIN): Desk {
  // What it says about buybacks is set beside the game, so nobody asks about it and no AI builds it.
  const prompt = withoutBuybacks(typed, moments)
  const page = onThePage(prompt, made), { shaped } = page, named = kindOf(prompt, start)
  // "Free for all" sounds like the last one wins, until the description says what does.
  const kind = named === 'royale' && shaped.length && !shaped.some((p) => p.format.goal.is === 'last') ? start.template : named
  const about = kindFor(kind, prompt)
  const base = start.template
  // A wish for another look leaves the question about the mood open.
  const read = readDescription(withoutLook(prompt, made.look, made.template), kind, moments, made.without)
  const wins = winsInPrompt(prompt, { moments, without: made.without }, made.rooms ?? []), book = besideWins(readPrompt(prompt, moments, made.without), wins)
  const offered = [...[...wins, ...book.said].filter((s) => paysCoins(s.rule)), ...book.open].map((s) => s.quote)
  read.cannot = read.cannot.filter((f) => !isPaidOut(f.id, f.quote, offered, prompt))
  read.cannot.push(...cannotIn(prompt, false, made.look).filter((f) => f.id === 'look'))
  offered.push(...page.words)
  if (shaped.length || page.last) read.said.add('end')
  if (shaped.some((p) => p.format.time.minutes)) read.said.add('long')
  // What a shooter, a sword game or a block world asks here is about playing against the computer.
  if ((kind === 'fps' || kind === 'slasher' || kind === 'blocks') && (page.last || shaped.some((p) => p.format.sides.as !== 'together'))) read.said.add('play')
  // Who earns coins is said as well: whoever wins a match.
  if (page.prize) read.said.add('coins')
  const each = read.cannot.filter((f) => !page.ids.has(f.id)).filter((f, i, all) => all.findIndex((x) => x.id === f.id && (!EACH_SAID.has(f.id) || x.quote.toLowerCase() === f.quote.toLowerCase())) === i)
  const together = each.find((f) => f.id === 'together')
  const prize = read.said.has('coins') ? undefined : PRIZES.flatMap((id) => each.find((f) => f.id === id) ?? [])[0]
  const coins = read.said.has('coins') ? [] : coinQuestions(about, { template: base, own: kind === base }, moments, prize, prize ? shortRhythm(sentenceWith(prompt, prize.quote)) : null)
  // Against whom they play is what happens minute by minute. How it ends has to be asked again when nobody else is there.
  const meet = read.cannot.find((f) => f.id === 'together')
  if (meet && !AS_FRIENDS.test(meet.quote)) read.said.add('play')
  const others = together && togetherQuestion(about, together.quote, prompt, made.template)
  const alone: Question[] = others && read.said.has('end') ? [{ ...build('alone', 'end', about.end), step: 'core', after: { question: others.id, answers: [others.answers.at(-1)!.id] } }] : []
  const ours = [...(others ? [others] : []), ...clashes(read), ...alone, ...coins]
  // Somebody said who earns coins, and neither the plan nor we could make an offer for step 3 from it.
  const left = isForFun(prompt) || (!offered.length && contestsIn(prompt).length) ? [] : [...book.unclear.filter((s) => !contestsIn(s).length && !cannotIn(s).some((f) => isMoney(f.id))), ...earningsLeft(prompt, [...offered, ...book.unclear])]
  const contests = [...contestNotes(prompt, offered), ...coinWishNotes(prompt, contestsIn(prompt).length > 0)]
  // All of it is said back with a button that makes a rule of it. What has no room there is a note.
  const all = [...left.filter((w) => !contests.some((n) => overlaps(n.wish, w))).map((w) => saidBack(w, moments)), ...book.loose].filter((l) => !FUN.test(l.words))
  const loose = all.slice(0, ASK_LIMITS.loose), rule = [...ruleNote(all.slice(ASK_LIMITS.loose).map((l) => l.words)), ...contests].slice(0, 8)
  // Neither of them stops anything, and the builder reads the words themselves.
  const view = !start.close ? null : viewIn(prompt, [SEEN_FROM[base], start.second && SEEN_FROM[start.second]])
  const beside: Note[] = [...(start.close && !start.chosen ? leftOver(prompt, base, start.second, start.leftOut) : []), ...(view ? [{ wish: view.quote, says: view.says, id: 'view' }] : [])]
  return { prompt, kind, about, base, ...(start.second && { second: start.second }), ...(start.leftOut && { leftOut: start.leftOut }), moments, made, read, ours, notes: [...beside, ...notesFor(each.filter((f) => f !== together && f !== prize), made.look, made.template).slice(0, BRIEF_LIMITS.not - rule.length - beside.length), ...rule], offered, shaped, loose }
}

/** A payment we could not make a rule of, with its number when there is only one. */
function saidBack(words: string, moments: Moment[]): Loose {
  const { found, refused } = earningsIn(words, moments), [one, more] = refused
  return { words, ...(one && !more && !found.length && { coins: one.coins }) }
}

const FUN = /\b(?:just|only) for fun\b/i
/**
 * The last net. Nothing about coins is dropped without a word: what no rule, contest, note or question came from is said
 * back, and the creator makes a rule of it with a press or says that nothing is meant. It holds up no launch.
 */
function looseIn({ loose, prompt }: Pick<Desk, 'loose' | 'prompt'>, { notes, questions }: Pick<Ask, 'notes' | 'questions'>, offered: string[] = []): Loose[] {
  // A question about a headset says nothing about the coins in the same sentence. Only one about money does.
  const told = [...notes.map((n) => n.wish), ...questions.flatMap((q) => (q.cannot && isMoney(q.cannot) && q.quote ? [q.quote] : [])), ...offered]
  const asked = offered.length > 0 || contestsIn(prompt).length > 0 || questions.some((q) => q.topic === 'coins')
  return loose.filter(({ words, vague }) => !(vague && asked) && !told.some((t) => overlaps(t, words)) && !isOfContest(sentenceWith(prompt, words), words))
    .slice(0, ASK_LIMITS.loose).map(({ words, coins }) => ({ words: short(words, BRIEF_LIMITS.line), ...(coins !== undefined && { coins }) }))
}
/** The contest itself, or one of its places. "Every guest pays 8 coins and the best cook of the week gets 3000 coins": the guests are not part of it. */
function isOfContest(sentence: string, words: string): boolean {
  if (!contestsIn(sentence).length) return false
  const at = sentence.toLowerCase().indexOf(words.toLowerCase())
  return at < 0 || contestsIn(words).length > 0 || !contestsIn(sentence.slice(at + words.length)).length || !/(?:^|[^\p{L}])(?:every|each|per|cada|chaque|jede[nrsm]?|ogni|har|if|when|whoever|si|wenn|quand|se|jo) /iu.test(words)
}
/** What is said back stands in no second place. */
const without = (lines: string[], loose: Loose[]) => lines.filter((l) => !loose.some((x) => within(l, x.words)))

/** A prize for the best that has no time we can read, and a contest that cannot be quite what was promised. */
function contestNotes(prompt: string, offered: string[]): Note[] {
  const fun = isForFun(prompt)
  const wish = (of: string[]) => short(of.join('. '), BRIEF_LIMITS.line), dated = prompt.split(/(?<=[.!?;])\s+|\n+/).filter(isDatedEvent), best = fun ? [] : prizesLeft(prompt).filter((s) => !contestsIn(sentenceWith(prompt, s)).length && !dated.some((d) => d.includes(s)))
  return [
    ...(best.length ? [{ wish: wish(best), says: 'Prizes for the best players are a contest or an event. Add one in the next step, where you also say when it runs.', id: 'rule' }] : []),
    ...(dated.length ? [{ wish: wish(dated), says: 'An event on a day of the calendar can be added once the coin is out. In the next step you can add one that starts some time after the launch.', id: 'rule' }] : []),
    ...heldToLimits(prompt, (s) => !fun && !offered.some((o) => overlaps(o, s))).map((n) => ({ wish: wish([n.wish]), says: n.says, id: 'rule' })),
  ]
}

export const RULE = 'We could not make a rule from this. Write it down in the next step, where you also say what players do for it and how many coins it pays.'
/** What pays coins and could not be turned into an offer. It is never dropped without a word. */
export const ruleNote = (wishes: string[]): Note[] => (wishes.length ? [{ wish: short(wishes.join('. '), BRIEF_LIMITS.line), says: RULE, id: 'rule' }] : [])

/** What they wrote around a wish. */
const sentenceWith = (prompt: string, quote: string) => prompt.split(/(?<=[.!?;])\s+|\n+/).find((s) => s.includes(quote)) ?? quote

/** One sentence is said once, about every wish it belongs to. */
function notesFor(found: Found[], look: Made['look'], template?: string): Note[] {
  const ids = [...new Set(found.map((f) => f.id))]
  return ids.map((id) => ({ wish: found.filter((f) => f.id === id).map((f) => f.quote).join(', ').slice(0, BRIEF_LIMITS.line), says: saysOf(id, look, template), id })).slice(0, BRIEF_LIMITS.not)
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

/** The description says itself how the two halves meet. */
const MEET = /\b(?:while|between|during|after|before|then|instead|whenever|every|each|on (?:them|it|top|the)|in between|at the same time|that (?:move|summon|open|shoot|call|spawn|send)|in (?:a|an|the))\b/i
/**
 * The questions for a mix of two. What the main game asks about its own play could take the second half out again ("The
 * fights are with bare hands and magic"), so the one about how the two meet stands there instead.
 */
function mixed(d: Desk, all: Partial<Record<Topic, Question>>): Question[] {
  const [one, two] = [mixName(d.base).part, mixName(d.second!).part].map((n) => n.replace(/^the /, ''))
  const meet = build(MEET_ID, 'play', ['How do the two games come together?', ['Both at the same time', `Both happen at the same time: the ${two} is part of the ${one} from the first minute.`],
    ['One after the other', `They take turns: a stretch of the ${one}, then a stretch of the ${two}.`], ['The second one now and then', `The ${one} is what players do most. The ${two} comes now and then, as something special.`]], 'core')
  const fights = ![d.base, d.second!].every((t) => KINDS[t].calm)
  const topics = openTopics(d).filter((t) => t !== 'play' && t !== 'must')
  // The answer "Fights and weapons" would forbid half of what they asked for.
  return [...(MEET.test(d.prompt) ? [] : [meet]), ...topics.flatMap((t) => (t === 'never' && fights ? build('never', 'never', NEVER) : all[t]) ?? [])]
}

function byHand(d: Desk): Question[] {
  const k = d.about
  const all: Partial<Record<Topic, Question>> = {
    play: build('play', 'play', k.play, 'core'), end: build('end', 'end', k.end, 'core'), must: build('must', 'must', k.must), place: build('place', 'place', k.place, 'world'),
    mood: build('mood', 'mood', moodFor(d.made.look), 'playable'), hard: build('hard', 'hard', HARD, 'playable'), never: build('never', 'never', k.never ?? (k.calm ? NEVER_CALM : NEVER)), long: build('long', 'long', k.long ?? LENGTH, 'playable'),
  }
  const room = ASK_LIMITS.questions - d.ours.filter((q) => !q.after).length
  if (d.second) return mixed(d, all).slice(0, room)
  return openTopics(d).flatMap((t) => all[t] ?? []).slice(0, room)
}

const short = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 3).replace(/\s+\S*$/, '')}...`)

/** The kind of game in front of the creator's own words, unless they say it themselves. */
function inShort({ kind, about, read, base, second, leftOut }: Desk, said: string): string {
  if (kind === 'other') return said || (read.cannot.some((f) => f.id === 'brands') ? 'A game of the kind you named, with a name, a world and characters of its own.' : 'Only a rough idea so far.')
  const bare = said.replace(/[^\p{L}\p{N}]+/gu, '').toLowerCase()
  // "fps" and "shooter" are said with the kind of game already.
  const nothing = bare.length < 5 || about.noun.toLowerCase().replace(/\W+/g, '').includes(bare)
  const words = about.noun.toLowerCase().split(' ')
  const telling = words.slice(words.at(-1) === 'game' ? -2 : -1).join(' ')
  const same = telling.length > 3 && said.toLowerCase().includes(telling)
  if (second) return nothing ? `${mixLine({ main: base, second })}.` : `${mixLine({ main: base, second })}. ${said}`
  // Their words still speak of the half that stays out, so it is said right before them.
  if (leftOut) return `${about.noun} without parts of ${mixName(leftOut).part}.${nothing ? '' : ` ${said}`}`
  return same ? said : nothing ? `${about.noun}.` : `${about.noun}. ${said}`
}

/** "Duo vs duo, best of 5" without its first half would be "Best of 5." alone. The whole match stands there in our words, see below. */
function withoutHalves(d: Desk, said: string): string {
  const lost = lostIn(d, said).map((p) => bare(p.said))
  return lost.length ? said.split(/(?<=[.!?])\s+/).filter((s) => !lost.some((p) => p.includes(bare(s)))).join(' ') : said
}
const bare = (s: string) => ` ${s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `
const lostIn = ({ shaped }: Desk, said: string) => shaped.filter((p) => !p.near && !bare(said).includes(bare(p.said)))
/** The matches, when the text about the game has lost their words. Other people are left out of it, because they are asked about on their own. */
function withMatches(d: Desk, said: string): string {
  const lost = lostIn(d, said)
  return lost.length > 1 ? `${said} Ways to play: ${lost.map((p) => p.format.name).join(', ')}.` : lost[0] ? `${said} ${lost[0].format.name}: ${linesOf(lost[0].format).slice(0, 2).join(' ')}` : said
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

/** "Beat the boss, win 500": a wish ends at a comma, and what a rule was read from says what the coins are for. It stands for the wish when no word is missing in it. */
function withItsDeed(lines: string[], quotes: string[]): string[] {
  const edge = (q: string, line: string) => { const w = q.split(/\s+/); return within(w.slice(0, 3).join(' '), line) || within(w.slice(-2).join(' '), line) }
  return [...new Set(lines.flatMap((line) => {
    const its = quotes.filter((q) => overlaps(q, line)), more = quotes.filter((q) => its.includes(q) || edge(q, line))
    return [its, more].find((some) => saysNoMore(line, some)) ?? [line]
  }))]
}

/** offered: the words that rules on offer stand on. "30 coins a race" is one of them and no entry fee. */
const coinsIn = (prompt: string, moments: Moment[], offered: string[]) => (isForFun(prompt) ? [] : withItsDeed(coinLines(prompt, moments), earningsIn(prompt, moments).found.map((f) => f.quote)).filter((w) => cannotIn(w).every((c) => isPaidOut(c.id, c.quote, offered, prompt))).slice(0, BRIEF_LIMITS.coins).map((w) => short(w.replace(/^(?:and|but|also|y|e|et|und|o)\s+/i, ''), BRIEF_LIMITS.line)))

/** The offers of a description, and the line about coins that each contest among them stands on, so the page says both in one place. */
function offersWith(offers: Offer[], coins: string[]): Pick<Ask, 'offers' | 'offered'> {
  const asks = coins.map((line) => contestsIn(line).flatMap((o) => (o.kind === 'contest' ? [lengthOf(o)] : [])))
  const offered = offers.map((o) => (o.kind === 'contest' ? coins[asks.findIndex((all) => all.includes(lengthOf(o)))] ?? '' : ''))
  return { offers, ...(offered.some(Boolean) && { offered }) }
}

export function askFromWords(typed: string, start: Start, moments: Moment[], made: Made = PLAIN): Ask {
  const d = deskFor(typed, start, moments, made)
  const prompt = withoutLook(withoutBuybacks(typed, moments), made.look, made.template)
  const questions = together(d, byHand(d))
  const room = roomFor(questions)
  // A wish that is asked about is no line before it is answered.
  const all = linesIn(prompt)
  const clashing = (l: string) => d.read.both !== null && l === asSentence(d.read.both.what)
  const lines: Lines = { must: all.must.slice(0, room.must), never: all.never.filter((l) => !clashing(l)).slice(0, room.never), from: all.from }
  const kept = [...lines.must, ...lines.never]
  // What has no room as a line stays in the text about the game.
  const coins = coinWishes(prompt, moments)
  const fits = (w: string) => { const own = linesIn(w); return [...own.must, ...own.never].every((l) => kept.includes(l) || clashing(l)) }
  const told = coinWishNotes(prompt).map((n) => n.wish), elsewhere = [...coins, ...wishesIn(prompt).filter((w) => told.some((t) => w.includes(t)) && w.split(/\s+/).length < 14), ...all.from.filter(fits), ...(d.read.both?.wishes ?? []), ...(d.read.easyAndHard ? levelWishes(prompt) : [])]
  const again = (without?: string[]) => withoutHalves(d, sayAgain(prompt, without))
  const said = inShort(d, again())
  const game = inShort(d, again(elsewhere) || again())
  const loose = looseIn(d, { notes: d.notes, questions }), earn = without(coinsIn(prompt, moments, d.offered), loose)
  return {
    kind: d.kind,
    understood: whole(withMatches(d, said), ASK_LIMITS.understood),
    game: whole(game, BRIEF_LIMITS.game),
    must: lines.must.map((text) => ({ text: short(text, BRIEF_LIMITS.line), step: stepFor(text) })),
    never: lines.never.map((text) => short(asSentence(text), BRIEF_LIMITS.line)),
    notes: d.notes, questions, ...offersWith(contestsIn(prompt), earn), rules: [], coins: earn, loose, settled: [...d.read.said], by: 'words',
  }
}

// ---- With a model, once per description ------------------------------------------------

const madeOf = (base: TemplateId): Made => { const { template, look, without, rooms, match } = madeHere(templateManifest(base)); return { template, look, without, rooms, ...(match && { match }) } }
const normal = (prompt: string) => prompt.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}%]+/gu, ' ').trim()
/** Another base, another list of what can be done, or a new way of asking gives a description new questions. */
const hashOf = (prompt: string, start: Start, made = madeOf(start.template)) => createHash('sha256').update(`ask:v15:${start.template}:${start.chosen ? 'chosen' : start.close}${start.second ? `:with-${start.second}` : ''}${start.leftOut ? `:without-${start.leftOut}` : ''}:${made.look}:${made.without}:${[...CAN_IDS.filter((id) => canHere(id, made)), ...(made.rooms ?? []).map((r) => `${r.way}-${r.as ?? ''}`), ...(made.match ? [JSON.stringify(made.match)] : [])]}:${normal(prompt)}`).digest('hex')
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
export const askedBefore = (prompt: string): Ask[] => (env().AI_MODE !== 'openrouter' ? [] : [...templatesOnDisk().flatMap((template) => [{ close: true }, { close: false }, { close: true, chosen: true as const }].flatMap((s) => known(hashOf(prompt, { template, ...s })) ?? [])), ...askedOfMix(prompt)])
/** The same for a mix: either of the two can lead, and the other one is in it or left out. */
function askedOfMix(prompt: string): Ask[] {
  const mix = mixSaid(prompt)
  return !mix ? [] : [[mix.main, mix.second], [mix.second, mix.main]].flatMap(([template, other]) => [{ second: other! }, { leftOut: other! }].flatMap((o) => [{}, { chosen: true as const }].flatMap((c) => known(hashOf(prompt, { template: template!, close: true, ...o, ...c })) ?? [])))
}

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
    const { answer, paid } = await questionsFromModel(d, d.ours.some((q) => q.topic === 'clash') ? openTopics(d) : ['clash', ...openTopics(d)], words)
    if (!answer && !paid) return words()
    const { earned, ...written } = answer ?? { earned: null }, loose = answer && earned ? looseIn(d, answer, earned.said.map((s) => s.quote)) : []
    const earn = without(coinsIn(d.prompt, moments, d.offered), loose)
    const ask: Ask = answer && earned ? {
      kind: d.kind, ...(written as Omit<typeof answer, 'earned'>), ...offersWith([...contestsIn(d.prompt), ...earned.open.map(payFor)].slice(0, 8), earn), rules: earned.said.map(({ rule, quote, notes }) => ({ rule, quote, ...(notes.length && { note: notes.join(' ') }) })),
      coins: earn, loose, settled: [...new Set([...d.read.said, ...(earned.said.length + earned.open.length ? ['coins' as const] : [])])], by: 'model',
    } : words()
    run('INSERT OR REPLACE INTO asks(hash, ask, created_at) VALUES(?,?,?)', hash, JSON.stringify(ask), Date.now())
    return ask
  })
}
