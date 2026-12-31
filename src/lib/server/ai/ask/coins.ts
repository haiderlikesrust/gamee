import { asSentence, type Answer, type Offer, type Question } from '../../../brief'
import { everyText, lengthOf, mostShare, mostWinners, usualShare, type Rhythm } from '../../../limits'
import { contestSchema, type Contest, type Moment, type Rule, type TemplateId, type Without } from '../../../types'
import { readPrompt } from '../read/prompt'
import { canPay, contestName, FIXED, placesNamed, readContest, readLaunchEvent, shortRhythm, timedInPrompt } from '../read/times'
import { toNumber } from '../read/words'
import type { Kind } from './bank'
import { CAN, cannotIn, evenly, sharesThePot, type CanId } from './can'
import { BEST_ABROAD } from './wishes'

// Who earns coins. No model ever writes this question or an answer to it: it is about money. An answer only leads to
// something the creator can add in step 3, and how much it pays is always left to them.

export const contest = (r: Rhythm, winners: number): Offer => ({ kind: 'contest', ...r, winners: Math.min(winners, mostWinners(r)), name: contestName(r) })
const DAY = { every: 'day' } as const, WEEK = { every: 'week' } as const
const asOffer = ({ every, step, share, winners, name }: Contest): Offer => ({ kind: 'contest', every, ...(step && { step }), ...(share !== usualShare({ every, step }) && { share }), winners, name })

/** Goals worth coins, for the finished games we have. A new one works without a line here. */
const GOALS: Partial<Record<TemplateId, string[]>> = {
  fps: ['boss-beaten', 'house-cleared', 'mission-cleared'],
  slasher: ['golem-beaten', 'beast-beaten', 'court-cleared'],
  racer: ['race-won', 'podium', 'clean-lap'],
  motorsport: ['race-won', 'podium', 'race-finished'],
  boatrace: ['race-won', 'podium', 'race-finished'],
  hunt: ['animal-taken', 'clean-shot', 'unseen-shot'],
  planerace: ['race-won', 'podium', 'race-finished'],
  bikerace: ['race-won', 'podium', 'race-finished'],
  gunrace: ['race-won', 'enemy-beaten', 'race-finished'],
  runner: ['camp-five', 'camp-reached', 'gem-found'],
  towers: ['boss-beaten', 'clean-wave', 'won'],
  cards: ['duel-won', 'full-health-win', 'last-rival'],
  puzzle: ['tray-done', 'three-stars', 'order-finished'],
  dash: ['goals-done', 'hall-reached', 'flawless-stretch'],
  carball: ['goal', 'match-won', 'hat-trick'],
  football: ['goal', 'match-won', 'hat-trick'],
  blocks: ['beacon', 'morning', 'beast-beaten'],
  royale: ['won', 'last-three', 'enemy-beaten'],
}
const RARE = /\b(?:boss|won|beaten without|finished|cleared|complete[d]?|reached|over|top|first|last|found|escapes?|solved|survives?)\b/
function goals(base: TemplateId, moments: Moment[]): Moment[] {
  const own = (GOALS[base] ?? []).flatMap((k) => moments.find((m) => m.key === k) ?? [])
  return [...own, ...moments.filter((m) => RARE.test(m.label)), ...moments].filter((m, i, all) => all.findIndex((x) => x.key === m.key) === i).slice(0, 3)
}

const pick = (id: string, text: string, offers: Offer[] = []): Answer => ({ id, text, line: '', offers })

/** A moment that shall pay. How much is left to the creator. */
export const payFor = (m: Moment): Offer => ({ kind: 'moment', key: m.key, label: m.label.slice(0, 80) })

/** Reasons to ask it that way: somebody wanted a prize that cannot be paid. */
export const PRIZES = ['pot', 'luck', 'first', 'othermoney', 'entry', 'holders'] as const satisfies readonly CanId[]

/** The question about earning, and what follows from its answers. own: the game it starts from is the kind that was described. quick: they wrote about something shorter than a day, so that is offered first. */
export function coinQuestions({ best }: Pick<Kind, 'best'>, { template, own }: { template: TemplateId; own: boolean }, moments: Moment[], wanted?: { id: CanId; quote: string }, quick: Rhythm | null = null): Question[] {
  const some = goals(template, moments)
  const goal = some.length > 1 ? [pick('goal', 'Everybody who reaches a goal')] : []
  const often = (who: string, winners: number) => [...(quick ? [pick('often', `${who} of ${everyText(quick)}`, [contest(quick, winners)])] : []), pick('day', `${who} of every day`, [contest(DAY, winners)]), ...(quick && goal.length ? [] : [pick('week', `${who} of every week`, [contest(WEEK, winners)])])]
  const first: Question = wanted
    ? { id: 'coins', topic: 'coins', says: CAN[wanted.id].says, cannot: wanted.id, quote: wanted.quote, text: 'Who should win coins instead?', answers: [...often('The best one', 1), ...goal, pick('none', 'Nobody, it is just for fun')] }
    : { id: 'coins', topic: 'coins', text: 'Who should earn coins by playing?', answers: [...often(best, 3), ...goal, pick('none', 'Nobody, it is just for fun')] }
  const which: Question = { id: 'goal', topic: 'coins', text: own ? 'Which goal should pay coins?' : 'Which goal should pay coins? The game starts with these.', answers: some.map((m) => pick(m.key.slice(0, 24), asSentence(m.label).replace(/\.$/, ''), [payFor(m)])), after: { question: 'coins', answers: ['goal'] } }
  return [first, ...(goal.length ? [which] : [])]
}

const SPAN = { day: '(?:days?|daily|dias?|jours?|tag(?:es)?)', week: '(?:weeks?|weekly|semanas?|semaines?|woche)' }
const EVERY = '(?:every|each|per|of the|of each|a|cada|del?(?: la)?|por|chaque|par|du|jede[nrsm]?|pro|des|der|do|da)'
const BEST = `(?:best|top|highest|fastest|winners?|leaders?|first place|number one|${BEST_ABROAD})`
const PRIZE = '(?:contests?|tournaments?|cups?|competitions?|prizes?|leader ?boards?|ranking|rewards?)'
/** How many win, when it says so. */
function winnersIn(text: string): number {
  const low = evenly(text).replace(/ +/g, ' '), places = placesNamed(low)
  if (places) return places
  const top = new RegExp(`(?:top|best|first) (\\d+|three|five|ten|twenty)(?! *%)|(?:the|los|las|die|les|os|as) (\\d+|two|three|five|ten|dos|tres|cinco|diez|zwei|drei|funf|zehn|deux|trois|cinq|dix|dois|dez) ${BEST}`).exec(low)
  return Math.min(Math.max(top ? toNumber(top[1] ?? top[2]) || 3 : /(?:el|la|der|die|das|le|o|a) (?:mejor|mayor|beste|(?:schnell|hoch|lang|gross|weite)ste|meilleure?|melhor|maior|(?:mas|plus|mais) (?!de(?![a-z]))[a-z]+[^s])(?![a-z])/.test(low) || /(?:the )?(?:best|top|fastest|highest) (?:one|player|driver|shooter|score)(?!s)|(?:best|top|winner) of (?:the|every|each) (?:day|week) (?:wins|gets|earns|takes)/.test(low) ? 1 : 3, 1), 50)
}
const HOURLY = new RegExp(`(?<![a-z])(?:hourly (?:\\w+ )?${PRIZE}|${PRIZE} (?:every|each|once an?))(?![a-z])`)
/** Contests and events: "The best of every week win coins", "a daily tournament for the top 5", "every 30 minutes the best 3", "an hour after the launch a race for 30 minutes". */
export function contestsIn(text: string): Offer[] {
  const low = evenly(text).replace(/ +/g, ' ')
  const { contests, events } = timedInPrompt(text)
  const named = (['day', 'week'] as const).flatMap((every) => {
    const span = SPAN[every]
    const said = new RegExp(`(?<![a-z])(?:(?<!(?:own|your|ur|their|his|her|my|personal|last|old|previous) )${BEST} [^.!?\\n]{0,40}${EVERY} ${span}|(?:every|each|cada|chaque|jede[nrsm]?) ${span} [^.!?\\n]{0,30}${BEST}|${every === 'day' ? 'daily' : 'weekly'} (?:\\w+ )?${PRIZE}|${PRIZE} (?:every|each|per|of the) ${span})(?![a-z])`).test(low)
    return said && !contests.some((c) => lengthOf(c) === lengthOf({ every })) ? [contest({ every }, winnersIn(text))] : []
  })
  // "Hourly prizes" names neither a contest nor who wins it.
  const r = contests.length ? null : text.split(/[.!?;\n]+/).filter((s) => HOURLY.test(evenly(s))).map(shortRhythm).find((x) => x)
  return [...contests.map(asOffer), ...(r ? [contest(r, winnersIn(text))] : []), ...named, ...events.map(({ after, lasts, share, winners, name }): Offer => ({ kind: 'event', after, lasts, share, winners, name }))].slice(0, 4)
}
/** "Every guest pays 8 coins and the best cook of the week gets 3000 coins": only the second half is the contest. */
function contestOnly(s: string): string {
  const same = JSON.stringify(readContest(s)?.contest, (k, v) => (k === 'id' ? undefined : v))
  for (const cut of [...s.matchAll(/(?:,| and| but| plus| et| und| y| e| aur) (?=\p{L})/giu)].reverse()) {
    const [front, rest] = [s.slice(0, cut.index), s.slice(cut.index + cut[0].length)]
    if (/\d/.test(front) && JSON.stringify(readContest(rest)?.contest, (k, v) => (k === 'id' ? undefined : v)) === same) return rest
  }
  return s
}
/** Contests that are possible, only not quite as they stand there: "every 5 minutes the best 3" becomes every 10 minutes, and that is said. fixed: a number of coins in it is worth a word, because no rule was made of it. */
export const heldToLimits = (text: string, fixed: (sentence: string) => boolean = () => true): { wish: string; says: string }[] => text.split(/(?<=[.!?;])\s+|\n+/).filter(canPay).flatMap((s) => {
  const event = readLaunchEvent(s), contest = event ? null : readContest(s)
  const notes = [...(contest?.notes ?? []).flatMap((n) => (n !== FIXED ? [n] : fixed(s) ? [`${FIXED} You choose the part in the next step.`] : [])), ...(sharesThePot(s) ? [`That is ${(event ?? contest!.contest).share}% of the prize pot, never all of it. You can change it in the next step.`] : [])]
  return notes.length ? [{ wish: (contest ? contestOnly(s) : s).trim().replace(/[.!?;]$/, ''), says: notes.join(' ') }] : []
})
const WINS = new RegExp(`(?<![a-z])(?:${BEST}|${PRIZE})(?![a-z])`)
/** The same in an answer to "Who should earn coins?", where "the best of every hour" cannot be about anything else. */
function contestsSaid(text: string): Offer[] {
  const found = contestsIn(text), r = found.length ? null : shortRhythm(text)
  return r && WINS.test(evenly(text)) ? [contest(r, winnersIn(text))] : found
}

/** What somebody means who answers the question about earning in their own words. */
export function coinsSaid(text: string, moments: Moment[], without: readonly Without[] = []): { rules: Rule[]; offers: Offer[]; says: string | null; cannot: CanId | null } {
  // "Whoever beats the master" reads as "When the player beats the master" on the page.
  const book = readPrompt(text, moments, without)
  const rules = book.said.map((s) => s.rule).slice(0, 3).map((r) => (r.when.on === 'words' && text.toLowerCase().includes(`whoever ${r.when.text.toLowerCase()}`) ? { ...r, when: { ...r.when, text: `the player ${r.when.text}` } } : r))
  const offers = [...contestsSaid(text), ...book.open.map((o) => payFor(o.moment))].slice(0, 4), less = [...new Set(book.said.slice(0, 3).flatMap((s) => s.notes))].join(' ')
  const [no] = cannotIn(text).filter((f) => f.id !== 'brands')
  const says = no ? CAN[no.id].says : rules.length || offers.length ? readContest(text)?.notes.join(' ') || less || null : 'Add it as a rule in the next step. There you also say how many coins it pays.'
  return { rules, offers, says, cannot: no?.id ?? null }
}

/** A sentence that is about money, or in which somebody simply wins. "The best gets a golden sword" is a part of the game. */
const FOR_COINS = /(?<![a-z])(?:coins?|tokens?|earn(?:s|ed)?|pays?|paid|prizes?|pot|treasury|fees?|contests?|tournaments?|competitions?|monedas?|munzen|pieces|moedas?|premios?|preis(?:e|geld)?|prix|concursos?|turnier(?:e)?|tournois?|torneos?)(?![a-z])|\$[a-z]|(?<![a-z])(?:wins?|gana|gagne|gewinnt|ganha)\s*$/
/** Words that turn it around, or put it off. Then it is only offered. */
const DOUBT = /(?<![a-z])(?:no|not|never|nobody|none|nothing|without|cannot|(?:do|does|did|is|are|was|wo|ca|should|would|could|must)n['’]?t|later|maybe|perhaps|some ?day|eventually|if|could|might|instead|skip|remove|kein(?:e[nrsm]?)?|nicht|nie|niemand|ohne|vielleicht|spater|sin|nunca|nadie|ningun[ao]?|quizas?|sans|pas|jamais|personne|sem|nao|ninguem|talvez)(?![a-z])/
/**
 * The contests that a description plainly asks for, ready for the rulebook: they count at the launch without another press.
 * That takes a sentence about coins, or two next to each other, with nothing in it that turns it around. The rest stays an offer.
 */
export function contestsAsked(text: string): Contest[] {
  const said = text.split(/(?<=[.!?;])\s+|\n+/).map((t) => ({ t, low: evenly(t).replace(/[.!?;\s]+$/, '') })), clear = said.map((x) => (DOUBT.test(x.low) ? null : x))
  const about = clear.flatMap((x, i) => { const y = clear[i + 1]; return [x && FOR_COINS.test(x.low) ? x.t : null, x && y && FOR_COINS.test(y.low) ? `${x.t} ${y.t}` : null].filter((t) => t !== null) })
  const sure = new Set(about.flatMap((t) => contestsIn(t)).flatMap((o) => (o.kind === 'contest' ? [lengthOf(o)] : [])))
  return contestsIn(clear.flatMap((x) => (x ? [x.t] : [])).join(' ')).flatMap((o, i) => (o.kind !== 'contest' || !sure.has(lengthOf(o)) ? [] : [contestSchema.parse({
    id: `said-${i + 1}`, name: o.name, every: o.every, ...(o.step && { step: o.step }), winners: Math.min(o.winners, mostWinners(o)), share: Math.min(o.share ?? usualShare(o), mostShare(o)),
  })]))
}
