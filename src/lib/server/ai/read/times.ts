import { contestProblem, everyText, eventNeeds, EVENT_STEPS, isShort, lengthOf, LIMIT_WINDOW, mostShare, mostWinners, ROUND_LENGTH, SHORT, slotProblem, UNITS, usualShare, winnersAnHour, type Rhythm } from '../../../limits'
import { contestSchema, launchCupSchema, type Contest, type LaunchCup, type Rule } from '../../../types'
import { Clause, NUM, NUM_AT, toNumber } from './words'

// Times in a sentence: "every 30 minutes", "3 times in half an hour", "in the first hour after the launch", "for the next
// 2 hours", and the contests and events people describe with them.

const MINUTE = 60_000
/** A number that can stand right in front of its unit, as in "30min". */
const N = NUM_AT
const HALF = 'half an? hour|half hour|media hora|(?:une |la )?demi[- ]?heure|(?:eine[r]? |der )?halben? stunde|meia hora'
const MIN = 'minutes?|mins?|minutos?|minuten?', HOUR = 'hours?|hrs?|horas?|heures?|stunden?|std', DAY = 'days?|dias?|jours?|tage?n?', WEEK = 'weeks?|semanas?|semaines?|wochen?'
type Unit = keyof typeof UNITS
const unitOf = (word: string): Unit => (/^m/.test(word) ? 'minute' : /^(?:h|st)/.test(word) ? 'hour' : /^(?:d|j|t)/.test(word) ? 'day' : 'week')

/** "30 minutes", "half an hour", "2h" or just "hour". Three groups, which spanOf() reads. */
const span = (units: string) => `(?:(${HALF})|(?:${N}[ -]?)?(${units}|(?<=\\d ?)(?:h|m)))`
const [SHORT_SPAN, ANY_SPAN] = [span(`${MIN}|${HOUR}`), span(`${MIN}|${HOUR}|${DAY}|${WEEK}`)]
interface Span { n: number; unit: Unit; minutes: number }
function spanOf([half, n, unit]: (string | undefined)[]): Span | null {
  if (half) return { n: 30, unit: 'minute', minutes: 30 }
  if (!unit) return null
  const of = unitOf(unit), count = n ? toNumber(n) : 1
  return count > 0 && Number.isFinite(count) ? { n: count, unit: of, minutes: Math.round((count * UNITS[of]) / MINUTE) } : null
}
/** As the numbers of a contest or a limit: whole hours are hours, so that "60 minutes" and "an hour" are the same. */
const rhythm = (minutes: number): Rhythm => {
  const unit = (['week', 'day', 'hour'] as const).find((u) => (minutes * MINUTE) % UNITS[u] === 0) ?? 'minute', n = (minutes * MINUTE) / UNITS[unit]
  return { every: unit, ...(n === 1 ? {} : { step: n }) }
}

// ---- How often a rule can count -------------------------------------------------------

type Limit = Rule['limit']
const ONLY = '((?:only |just |max(?:imum)? |at most |up to |no more than |nur |hochstens |maximal |bis zu |solo |maximo |como maximo |hasta |seulement |maximum |au plus |jusqu\'a |apenas |so |no maximo |ate )*)'
const ONCE = 'once|one time|una vez|une fois|einmal|uma vez', TWICE = 'twice|two times|dos veces|deux fois|zweimal|duas vezes', MANY = `${NUM} (?:times|x|veces|fois|mal|vezes)`
/** "an hour", "every 30 minutes" */
const PER = '(?:per|every|each|for each|por|cada|a cada|par|a|chaque|tou(?:s|tes) les|pro|je|alle|jede[nr]?|in der|a la|na|an?)(?: (?:the|la|las|los|l\'|le|les|der|die|den))?'
/** "in 30 minutes" */
const WITHIN = '(?:in(?: any)?|within(?: any)?|en|dans|innerhalb von|em)'
const TIMES = `${ONLY}(?:(${ONCE})|(${TWICE})|${MANY})`
const OPENS = /(?<![a-z0-9])(?:whenever|when|if|as soon as|every ?time|each time|after|cuando|si|quand|lorsqu|wenn|falls|sobald|quando|se)(?![a-z0-9])/g

function asLimit(times: number, minutes: number): Limit | null {
  if (minutes * MINUTE < LIMIT_WINDOW.min || minutes * MINUTE > LIMIT_WINDOW.max || times < 1) return null
  const { every, step } = rhythm(minutes)
  return every === 'day' ? { times, per: 'hour', step: 24 } : { times, per: every as 'minute' | 'hour', ...(step ? { step } : {}) }
}

/**
 * Takes "once an hour" and "3 times in 30 minutes" out of the sentence. "When the boss is beaten 3 times in 10 minutes"
 * is no limit: that is something a player has to do.
 */
export function takeOften(c: Clause): Limit | null {
  for (const [link, counts] of [[PER, false], [WITHIN, true]] as const) {
    const at = c.copy(), m = at.take(`${TIMES} ${link} ${SHORT_SPAN}`)
    if (!m) continue
    const before = c.low.slice(0, m.index), opens = [...before.matchAll(OPENS)].at(-1)
    if (counts && !m[1] && !m[2] && opens && !/[,;:]/.test(before.slice(opens.index))) continue
    const every = spanOf(m.slice(5)), limit = every && asLimit(m[2] ? 1 : m[3] ? 2 : Math.round(toNumber(m[4])), every.minutes)
    if (!limit) continue
    c.low = at.low
    return limit
  }
  return null
}

const EACH = '(?:every|each|per|cada|a cada|tod[ao]s?(?: [ao]s| l[ao]s)?|chaque|tou(?:s|tes) les|alle|jede[nrs]?)'
/** Takes "every 30 minutes" and "hourly" out. It says how often something can be got, when the sentence has another "when". */
export function takeEvery(c: Clause): Limit | null {
  if (c.take('hourly|stundlich|(?:toutes les heures)')) return { times: 1, per: 'hour' }
  const at = c.copy(), m = at.take(`${EACH} ${SHORT_SPAN}(?! (?:of|alive|survived|you|they|a player|de|der|que))`), every = m && spanOf(m.slice(1))
  const limit = every && asLimit(1, every.minutes)
  if (limit) c.low = at.low
  return limit
}

// ---- When a rule is open ----------------------------------------------------------------

/** launched: null while the coin is not out yet. */
export interface Clock { now: number; launched: number | null }
const LAUNCH = "(?:(?:the |our |this |its |my |el |del |le |du |dem |der |den |des |o |do )?(?:(?:coin|token|game)(?:'s)? )?(?:launch(?:es)?|release|going live|goes live|lanzamiento|lancement|lancamento|verkaufsstart|marktstart))"
const SINCE = `(?:after|of|from|since|following|despues de|despues|tras|desde|apres|suivant|depuis|nach|ab|seit|apos|depois do|depois|desde o) ?${LAUNCH}`
const IN = '(?:(?:but |and )?(?:only |just |nur |solo |seulement |apenas |so )?(?:in|during|within|for|throughout|on|en|durante|por|pendant|dans|durant|wahrend|fur|na|nas|no|nos)(?: (?:the|la|las|los|el|les|le|l\'|der|den|die|dem|as|os|a|o))? )'
const FIRST = '(?:very )?(?:first|primer[ao]?s?|premieres?|premiers?|ersten?|primeir[ao]s?)', NEXT = '(?:next|coming|proxim[ao]s?|prochaine?s?|nachsten?|kommenden?)'
/** "the first 2 hours", and "les 2 premières heures" */
const both = (word: string, units: string) => [`${word} ${span(units)}`, `${N} ${word} ()()(${units})`]
const TIMED = `${MIN}|${HOUR}|${DAY}`

export const TIME_LIMITS = { first: { min: 10, max: 30 * 1440 } } as const
export type TimeRead = { time: NonNullable<Rule['time']>; note?: string } | { problem: string } | null

/** Takes "in the first hour after the launch" or "for the next 2 hours" out of the sentence. */
export function takeTime(c: Clause, clock?: Clock): TimeRead {
  const minutesOf = (m: RegExpExecArray, turned: boolean) => spanOf(turned ? [undefined, m[1], m[4]] : m.slice(1))
  const first = (() => {
    for (const [i, p] of both(FIRST, TIMED).entries()) {
      const after = c.copy(), said = after.take(`(?:${IN}|the |la |las |los |die |der |den |les |as |os |a )?${p} ${SINCE}`)
      if (said) { c.low = after.low; return minutesOf(said, i === 1) }
      // Without the word launch only what is longer than a run can be meant, and not "the first hour of the day".
      const bare = c.copy(), hours = bare.take(`(?:${IN}|the |la |las |los |die |der |den |les |as |os |a )?${p}(?! (?:of|after|from|de|del|du|der|des|nach|apres|tras|do|da))`)
      const s = hours && minutesOf(hours, i === 1)
      if (s && s.unit !== 'minute') { c.low = bare.low; return s }
    }
    const m = c.take(`(?:for |within |in )?${span(TIMED)} ${SINCE}`)
    return m && spanOf(m.slice(1))
  })()
  const next = first ? null : (() => {
    for (const [i, p] of both(NEXT, TIMED).entries()) {
      const at = c.copy(), m = at.take(`${IN}${p}`), s = m && minutesOf(m, i === 1)
      // "Double score for the next 2 minutes" is how long the boost lasts.
      if (s && s.minutes >= TIME_LIMITS.first.min) { c.low = at.low; return s }
    }
    const at = c.copy(), m = at.take(`(?:for )?${span(TIMED)} from now(?: on)?`), s = m && spanOf(m.slice(1))
    if (s && s.minutes >= TIME_LIMITS.first.min) { c.low = at.low; return s }
    return null
  })()
  const s = first ?? next
  if (!s) return null
  const { min, max } = TIME_LIMITS.first
  if (s.minutes < min || s.minutes > max) return { problem: 'A rule can be for the first 10 minutes after the launch at least, and for the first 30 days at most.' }
  if (next && clock?.launched) return { time: { until: Math.ceil((clock.now + s.minutes * MINUTE) / MINUTE) * MINUTE } }
  if (first && clock?.launched && clock.now >= clock.launched + s.minutes * MINUTE) return { problem: 'That time is over already, so this rule could never work. Write for example "for the next 2 hours".' }
  return { time: { first: s.minutes }, ...(next ? { note: 'Your coin is not out yet, so the time counts from the launch.' } : {}) }
}

// ---- Contests and events --------------------------------------------------------------------

const PEOPLE = '(?:players?|people|scores?|scorers?|runs?|jugadores|joueurs|spieler|jogadores)'
const CUP = "(?:contests?|competitions?|tournaments?|tourneys?|leader ?boards?|concursos?|torneos?|competicion(?:es)?|concours|tournois?|wettbewerbe?s?|turniere?s?|competic(?:ao|oes)|torneios?)"
const BEST = '(?:top|best|highest|mejores|meilleurs|besten|melhores)'
/** "A top speed of 200 miles per hour" has no winner. */
const WINNERS = [`${BEST} ${NUM}`, `first ${NUM} (?:places?|players?)`, `${NUM} (?:winners?|ganadores|gagnants|gewinner|vencedores|places?|platze)`, `(?!(?:an?|une?|una|eine?|uma?) )${NUM} ${BEST}`, `(?:los|die|les|os) ${NUM} (?:mejores|besten|meilleurs|melhores)`]
const ONE = `(?:the |one |single )?(?:best|top) (?:player|score|scorer|run)(?![a-z])|one winner|winner takes (?:it )?all|el mejor(?: jugador)?|le meilleur(?: joueur)?|der beste(?: spieler)?|o melhor(?: jogador)?|un ganador|un gagnant|ein gewinner|um vencedor`
/** "Whoever climbs the highest this week wins 20k", "most waves today = 5000 coins", "#1 at midnight gets coins". Only next to a prize, because "the fastest cars" are in many games. */
const FIRST_OF_ALL = '(?<!(?:own|your|their|his|her|my|personal|last|old|previous) )(?:the )?(?:fastest|quickest|highest|longest|furthest|farthest|biggest|best|(?<!at )most(?! of)|number one|last (?:one|man|player) standing|schnellste[nr]?|hochste[nr]?|(?:langst|grosst|groest|weitest)e[nr]?|meisten|plus (?!de(?![a-z]))[a-z]+|mas (?!de(?![a-z]))[a-z]+|mais (?!de(?![a-z]))[a-z]+|(?:el|la|o|a) (?:mayor|mejor|maior|melhor)|(?:le|la) meilleure?)'
const PRIZE = '(?:gets?|wins?|takes?|earns?|receives?|(?:is|are|get|gets) paid|splits?|shares?|crowned|bekommt|gewinnt|kriegt|gana|gagne|ganha|leva|coins?|prize|reward|pot)'
const PARTS_OF = { half: 50, third: 33, quarter: 25 }
const SHARE = `${NUM} ?(?:%|percent|prozent|por ciento|pour cent|por cento)|(half|third|quarter) (?:of )?(?:the |their |our )?(?:pot|savings|prize pot|treasury)`
const BY_NAME: [string, Rhythm][] = [
  ['half[- ]hourly', { every: 'minute', step: 30 }], ['hourly|stundlich\\w*', { every: 'hour' }], ['daily|taglich\\w*|diari[ao]s?|quotidien(?:ne)?s?', { every: 'day' }], ['weekly|wochentlich\\w*|semanal(?:es)?|semanais|hebdomadaires?', { every: 'week' }],
]

/** "Every sunday", "on fridays": once a week. When its first round starts is said in the next step. */
const WEEKDAY = '(?:mon|tues|wednes|thurs|fri|satur|sun)days?|weekends?|domingos?|lunes|martes|miercoles|jueves|viernes|sabados?|dimanches?|samedis?|vendredis?|lundis?|(?:sonn|mon|diens|donners|frei|sams)tage?|mittwochs?|(?:segunda|terca|quarta|quinta|sexta)s?(?:[ -]feiras?)?'
function rhythmOf(c: Clause): Rhythm | null {
  if (c.take(`${EACH} (?:single )?(?:${WEEKDAY})(?: (?:night|evening|morning))?|(?:on )?(?:mon|tues|wednes|thurs|fri|satur|sun)days(?![a-z])`)) return { every: 'week' }
  for (const [name, r] of BY_NAME) if (c.take(name)) return r
  // "Whoever has the highest score when the day ends", "at the end of the week".
  const ends = c.take(`(?:at|by|until|till|every|each) (?:mid ?night)()|(?:um|jede) mitternacht()|a (?:la )?media ?noche()|a minuit()|(?:when|once|as soon as|before|until|till|by the time) (?:the|a|every|each) (day|week) (?:ends?|is over|is done|closes|finishes)|(?:at|by|on)? ?(?:the )?end of (?:the |every |each |a )?(day|week)|(?:am|zum) ende (?:des|der|jede[rs]) (tages|woche)|al final (?:del?|de cada|de la) (dia|semana)|(?:a la )?fin (?:de la |du |de chaque )(jour|journee|semaine)|no (?:fim|final) d[oae] (?:cada )?(dia|semana)`)
  if (ends) return { every: /^(?:w|s)/.test(ends.slice(1).find(Boolean) ?? 'day') ? 'week' : 'day' }
  const m = c.take(`(?:${EACH}|once an?|(?<=best )of(?: the| an?| each| every)?|of(?: the| each| every| an?)|del?(?: la)?|de la|du|der|des|d[ao]) ${ANY_SPAN}`) ?? c.take(`(?:a |an )?${N}[- ]?()()(${MIN}|${HOUR})(?=[ -]${CUP})`)
  if (!m) {
    // The round that is going on: "whoever wins the most duels today".
    if (c.take('today|tonight|at midnight|am tag|pro tag|al dia|por dia|par jour|heute|hoy|hoje')) return { every: 'day' }
    return c.take('this week|esta semana|cette semaine|diese woche|pro woche') ? { every: 'week' } : null
  }
  const s = m.length > 4 ? spanOf([undefined, m[1], m[4]]) : spanOf(m.slice(1))
  return s && rhythm(s.minutes)
}
/** "5000 for the best, 3000 for second and 1000 for third": as many win as places are named. */
export const placesNamed = (low: string) => (/(?<![a-z0-9])(?:3rd|third(?! (?:person|party|floor|level|wave|time))|dritte[rnsm]?|tercer[oa]?|troisieme|terceir[oa])(?![a-z0-9])/.test(low) && /(?<![a-z0-9])(?:2nd|second|zweite[rnsm]?|segund[oa]|deuxieme|second[oe]?)(?![a-z0-9])/.test(low) ? 3 : /(?<![a-z0-9])(?:2nd|second) (?:place|gets?|wins?|best)(?![a-z0-9])/.test(low) ? 2 : 0)
function winnersOf(c: Clause, otherwise: number): number {
  // "The three guards who lasted the longest"
  const who = c.take(`(?:the|die|los|las|les|os|as) ${N} (?!(?:hours?|days?|minutes?|weeks?)(?![a-z]))[a-z]+ (?:who|that|with|which|die|que|qui)`), places = placesNamed(c.low)
  if (who || places) return Math.min(Math.max(1, who ? Math.round(toNumber(who[1])) : 0, places), 50)
  for (const p of WINNERS) { const m = c.take(p); if (m) return Math.min(Math.max(1, Math.round(toNumber(m[1]))), 50) }
  return c.take(ONE) ? 1 : otherwise
}
const shareOf = (c: Clause) => { const m = c.take(SHARE); return m ? (m[2] ? PARTS_OF[m[2] as keyof typeof PARTS_OF] : toNumber(m[1])) : null }
export const contestName = (r: Rhythm) => (r.step ? `Best of ${r.step} ${r.every}s` : `Best of the ${r.every}`)
/** How often something happens in a sentence, when that is less than a day: "whoever is best every 30 minutes". */
export function shortRhythm(text: string): Rhythm | null {
  const r = rhythmOf(Clause.of(text))
  return r && isShort(r) ? rhythm(Math.max(lengthOf(r), ROUND_LENGTH.min) / MINUTE) : null
}

export const FIXED = 'A contest pays a part of the prize pot, and not a fixed number of coins.'
/** A contest that somebody described, or null. "Every 30 minutes the best 3 players share 5% of the pot." Nothing is saved: a page shows it, and the creator decides. */
export function readContest(text: string, id = 'said'): { contest: Contest; notes: string[] } | null {
  // Who holds the most is no contest: nobody plays for it. can.ts says that nobody is paid for it.
  if (/(?<![a-z])(?:(?:top|biggest|largest|best) (?:\d+ )?(?:holders|wallets|hodlers)|holders (?:\w+ )?(?:get|earn|receive|share)|log(?:s|ging)?[ -]?ins?)(?![a-z])/i.test(text)) return null
  const c = Clause.of(text), often = rhythmOf(c), one = (c.has(FIRST_OF_ALL) || /#\s?1(?!\d)/.test(c.low)) && (c.has(PRIZE) || /=/.test(c.low))
  if (!often || !(one || c.has(`${CUP}|${WINNERS.join('|')}|${ONE}|(?:best|top) ${PEOPLE}`)) || lengthOf(often) < UNITS.minute) return null
  const notes: string[] = []
  // A round has a shortest and a longest length, and "every 5 minutes" is worth an answer.
  const minutes = lengthOf(often) / MINUTE, r = rhythm(Math.min(Math.max(minutes, ROUND_LENGTH.min / MINUTE), ROUND_LENGTH.max / MINUTE))
  if (lengthOf(r) !== lengthOf(often)) notes.push(`A round lasts at least 10 minutes and at most 4 weeks, so this one is ${everyText(r)}.`)
  const said = shareOf(c), share = Math.min(Math.max(said ?? usualShare(r), 0.5), mostShare(r))
  if (said !== null && said !== share) notes.push(`A contest ${everyText(r)} can pay ${mostShare(r)}% of the prize pot at most.`)
  // "The three fastest", and "the fastest" is one.
  const few = one ? c.take(`${N} (?:fastest|quickest|highest|longest|best|top)(?= )`) : null
  const wanted = few ? Math.min(Math.max(1, Math.round(toNumber(few[1]))), 50) : winnersOf(c, one && !c.has(CUP) ? 1 : 3), room = mostWinners(r)
  if (c.has(`${NUM} ?\\$?(?:coins?|tokens?|monedas?|munzen|pieces|moedas?)|(?:wins?|gets?|takes?(?: home)?|earns?|receives?) \\d[\\d.,]*k?(?![\\d.,k]| ?(?:dollars?|euros?|usdc?|usdt|eur|sol|bucks|points?|percent|%))`) || /\$[a-z]/.test(c.low)) notes.push(FIXED)
  if (wanted > room) notes.push(`A contest ${everyText(r)} can have ${room} winners at most.`)
  const contest = contestSchema.safeParse({ id, name: contestName(r), ...r, share, winners: Math.min(wanted, room) })
  return contest.success && !contestProblem(contest.data) ? { contest: contest.data, notes } : null
}

const EVENT = `(?:events?|evento?s?|evenements?|veranstaltung|${CUP}|race|party)`
/** "In der ersten Stunde nach dem Launch gibt jeder Boss 200 Punkte": without its time, the verb of a German sentence stands in front. */
export function inOrder(c: Clause): Clause {
  const m = /^([\s,]*)(gibt|bringt)(\s+)((?:jede[rsnm]?|der|die|das|eine?r?)\s+\S+)(\s)/.exec(c.low)
  if (!m) return c
  const from = m[1]!.length, to = m[0]!.length - 1
  const turn = (s: string) => { const [verb, subject] = [s.slice(from, from + m[2]!.length), s.slice(to - m[4]!.length, to)]; return `${s.slice(0, from)}${subject}${m[3]}${verb}${s.slice(to)}` }
  return new Clause(turn(c.raw), turn(c.low))
}

/** Takes something out of a sentence for good, so that it does not stand in the creator's own words either. */
export function without(c: Clause, was: string): Clause {
  return new Clause([...Array(c.raw.length).keys()].map((i) => (c.low[i] === ' ' && was[i] !== ' ' ? ' ' : c.raw[i])).join(''), c.low)
}

/** "Friday 8pm", "this sunday", "on new years eve": a day of the calendar. An event before the launch can only count from the launch. */
export const DATED = `(?:(?:this|next|on|coming|the) )?(?:${WEEKDAY})(?![a-z])|(?:new year'?s?(?: (?:eve|day))?|christmas|halloween|easter|valentine'?s?(?: day)?|black friday|tomorrow|this weekend|silvester|weihnachten|navidad|noel|natal)|\\d{1,2}(?::\\d\\d)? ?(?:am|pm|uhr|utc|gmt|est|pst|cet)|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]* \\d{1,2}(?:st|nd|rd|th)?|\\d{1,2}(?:st|nd|rd|th)? (?:of )?(?:january|february|march|april|may|june|july|august|september|october|november|december)`
/** An event on a day of the calendar, which the site cannot offer before there is a launch. */
export function isDatedEvent(text: string): boolean {
  const c = Clause.of(text)
  return c.has(DATED) && !readContest(text) && !readLaunchEvent(text) && (c.has(`${WINNERS.join('|')}|${ONE}|${SHARE}`) || (c.has(EVENT) && (c.has(PRIZE) || c.has(`${N} ?(?:${HOUR}|h)`))))
}

/** An event that somebody described with its time after the launch, or null. "30 minutes after the launch, a tournament for an hour." */
export function readLaunchEvent(text: string): LaunchCup | null {
  const c = Clause.of(text)
  const m = c.take(`(?:starting |starts? |begin(?:s|ning)? )?${span(TIMED)} (?:right )?${SINCE}`), at = m ? spanOf(m.slice(1)) : null
  // "Opening event right at launch, 1 hour": as early as its prize allows.
  const soon = !at && !!c.take(`(?:(?:right |directly |straight |immediately |exactly )?(?:at|on|with|when we|after|from) ${LAUNCH}(?: day)?|(?:launch|opening|release|grand opening)(?: day| night| party)?(?= (?:\\w+ )?${EVENT}))`)
  if ((!at && !soon) || !c.take(EVENT)) return null
  const long = c.take(`(?:for|lasting|lasts|that lasts|durante|que dura|por|pendant|qui dure|fur|lang) ${span(TIMED)}`) ?? c.take(span(TIMED)), lasts = long && spanOf(long.slice(1))
  if (!lasts) return null
  const after = at ?? { minutes: (() => { const wants = shareOf(c.copy()) ?? 5; return Math.min(lasts.minutes, eventNeeds(Math.min(Math.max(wants, 1), EVENT_STEPS.at(-1)!.share))) })() }
  const time = Math.min(after.minutes, lasts.minutes), room = [...EVENT_STEPS].reverse().find((s) => s.minutes <= time)
  if (!room) return null
  const said = shareOf(c), share = Math.round(Math.min(Math.max(said ?? room.share, 1), room.share))
  const cup = launchCupSchema.safeParse({ name: 'Launch event', after: after.minutes, lasts: lasts.minutes, share, winners: winnersOf(c, 3) })
  return cup.success && eventNeeds(share) <= time ? cup.data : null
}

/** Whether the contest or the event in a sentence can pay what is promised there. Null when there is neither. How long a round is and how many win can be held to the limits, but a bigger part of the pot is a promise nobody keeps. */
export function canPay(text: string): boolean | null {
  const paid = readLaunchEvent(text) ?? readContest(text)?.contest, said = paid && shareOf(Clause.of(text))
  return paid ? said == null || Math.floor(said) <= paid.share : null
}

/** Contests and events in the description of a game. The AI that builds the game cannot make them, so the page offers them. */
export function timedInPrompt(prompt: string): { contests: Contest[]; events: LaunchCup[] } {
  const contests: Contest[] = [], events: LaunchCup[] = []
  for (const s of prompt.split(/(?<=[.!?;])\s+|\n+/).filter((x) => x.length > 9 && x.length <= 300).slice(0, 20)) {
    const event = readLaunchEvent(s)
    if (event) {
      const slot = (e: LaunchCup) => ({ name: e.name, startsAt: e.after * MINUTE, endsAt: (e.after + e.lasts) * MINUTE, share: e.share })
      if (events.length < 2 && !slotProblem(slot(event), events.map(slot), event.after * MINUTE)) events.push({ ...event, name: events.length ? 'Second launch event' : event.name })
      continue
    }
    const contest = readContest(s, `said-${contests.length}`)?.contest
    if (contest && contests.length < 3 && !contests.some((x) => lengthOf(x) === lengthOf(contest)) && winnersAnHour([...contests, contest]) <= SHORT.winnersAnHour) contests.push(contest)
  }
  return { contests, events }
}
