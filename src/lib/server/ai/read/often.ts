import { KEPT_A_DAY } from '../../../limits'
import type { Rule } from '../../../types'
import { takeOften } from './times'
import { Clause, NUM, NUM_AT, toNumber } from './words'

// How often a rule can count: "once a day", "3x per run", "only once per wallet", "every time".

export type Limit = Rule['limit']

const DAY = '(?:day|dia|jour|tag)', RUN = '(?:run|game|match|round|race|try|partida|partie|runde|spiel|corrida|jogo|carrera)', LONG = '(?:week|month|minute|year|semana|mes|semaine|mois|woche|monat)'
const ONLY = '(?:only |just |max(?:imum)? |at most |up to |no more than |nur |hochstens |maximal |bis zu |solo |maximo |como maximo |hasta |seulement |maximum |au plus |jusqu\'a |apenas |so |no maximo |ate )*'
const ONCE = '(once|one time|una vez|une fois|einmal|uma vez)', TWICE = '(twice|two times|dos veces|deux fois|zweimal|duas vezes)', MANY = `${NUM_AT} ?(?:times|x|veces|fois|mal|vezes)`
const PER = '(?: (?:per|for each|for every|each|every|a) (?:player|person|wallet|account|user|one))?(?: (?:per|a|an|each|every|in a|al|a la|por|cada|par|chaque|pro|am|im|in der|jeden|ao|a cada|na))? '
const EVER = '(?:only|just) (?:once|one time)(?: ever)?|once ever|once and never again|once in total|one time only|(?:solo |una )?una (?:sola|unica) vez|solo una vez|une seule fois|seulement une fois|nur einmal|ein einziges mal|apenas uma vez|(?:so )?uma (?:unica|so) vez'
const DAILY = '(?:every|each) day|daily|todos los dias|cada dia|diario|diariamente|chaque jour|tous les jours|jeden tag|taglich|todos os dias|todo dia'

/** Takes "once a day" and the like out of the sentence. */
export function takeLimit(c: Clause, notes: string[]): Limit | null {
  for (const [unit, per] of [[DAY, 'day'], [RUN, 'run'], [LONG, null]] as const) {
    const once = c.take(`${ONLY}(?:${ONCE}|${TWICE}|${MANY})${PER}${unit}`)
    if (!once) continue
    if (per) return { times: once[1] ? 1 : once[2] ? 2 : toNumber(once[3]), per }
    notes.push('A rule can count per run, over some minutes (10 at least) or hours, per day, or for good. Pick what fits.')
    return null
  }
  if (c.take(EVER)) return { times: 1, per: 'ever' }
  // "Plays every day" is a streak, and "1000 points per run" is a limit.
  if (!c.has(`(?:play|plays|come|comes|log|logs|juega|joue|spielt|joga)\\w* (?:in |back )?(?:${DAILY})`) && !c.has(`(?:${DAILY}) (?:for|durante|pendant|por) `) && (c.take(DAILY) || c.take(`(?:per|a|al|por|par|pro|ao|of the|del|du|des|do) ${DAY}(?:es)?`))) return { times: 1, per: 'day' }
  // "Pro Runde 100 Punkte" says when, and not how often.
  return !new RegExp(`^\\W*(?:per|por|par|pro) ${RUN}`).test(c.low) && c.take(`(?:per|por|par|pro) ${RUN}`) ? { times: 1, per: 'run' } : null
}

/** As often as somebody can get something to keep. */
export const MOST_OFTEN: Limit = { times: KEPT_A_DAY, per: 'day' }
export const HELD = `Coins, items and badges can be given ${KEPT_A_DAY} times a day at most.`
/** Something to keep can be had a few times a day, whatever was asked for. Says so when that is less. */
export function held(limit: Limit, notes: string[]): Limit {
  if (limit.per !== 'run' && limit.times <= KEPT_A_DAY) return limit
  // "Once per run" can only be once a day, and that is less than was asked for.
  notes.push(limit.per === 'run' && limit.times <= KEPT_A_DAY ? `Coins, items and badges are counted per day and not per run, so this one is ${limit.times === 1 ? 'once' : limit.times === 2 ? 'twice' : `${limit.times} times`} a day.` : HELD)
  return { ...limit, times: Math.min(limit.times, KEPT_A_DAY), per: limit.per === 'run' ? 'day' : limit.per }
}

export const ONCE_A_DAY = 'With a time after the launch it starts as once a day. You can change how often.'
const EVERY_ONE = "(?:every|each|per)(?! (?:other|player|person|user|wallet|account|one(?! (?:you|they|i|we) )|day|week|month|hour|minute|\\d+ (?:minutes?|hours?|days?)))|every ?time|each time|any ?time|whenever|always|cada(?! (?:dia|semana|hora|jugador|jogador))|siempre|chaque(?! (?:jour|semaine|heure|joueur))|a chaque|toutes les|tous les|immer|jede[nrsm]?(?! (?:tag|woche|stunde|spieler|der|die))|ogni(?! (?:giorno|settimana|ora|giocatore))|pro(?! (?:tag|woche|stunde|spieler|players?|gamers?|mode|league|tips?|racers?|skaters?)(?![a-z]))|har(?! (?:din|hafte|ghante|player))|jedesmal|sempre|toda vez"
/** "Every wave", "each time", "per kill": it is meant to happen again and again. */
export const saysEvery = (text: string) => new Clause(text).has(EVERY_ONE)

// ---- In a description, where people write it shorter --------------------------------------

const CAP = "(?:(?:but |and |its |thats )*(?:only |just |max(?:imum|imal)? |at most |up to |not more th[ae]n |no more th[ae]n |limit(?:ed)?(?: to| is)? |capped at |cap |hochstens |maximo |au plus )+)"
const PERIOD = '(day|hour|hr|run|dia|hora|jour|heure|tag|stunde)s?', A = '(?: ?(?:a|an|per|each|every|al?|por|cada|par|pro|am|la|/))? ?'
/** The number, and which of its unit is meant. */
const SHORT: string[] = [
  `${CAP}?${NUM_AT} ?(?:x|times?|veces|fois|mal|vezes)${A}${PERIOD}(?: (?:max(?:imum)?|at most|only|tops))?`,
  // "max five wins a day count", "max 1 per hour"
  `${CAP}${NUM}(?: [a-z]+)? (?:a|an|per|each|every) ${PERIOD}(?: counts?)?`, `${NUM} (?:a|per) ${PERIOD} (?:max(?:imum)?|at most|tops|only)`,
]
const FOR_GOOD = `${CAP}?(?:once|one time|1 time|1x|1 x)(?: only)?(?: ever)?(?: (?:per|for each|for every|a) (?:wallet|person|player|account|user|one|guy))(?! (?:a|an|per|each|every) (?:day|hour|run|game|match|round|race)(?![a-z]))|(?:thats |its |but )*(?:only |just )?once ever(?: (?:per|for each) \\w+)?|(?:only )?(?:for )?(?:the )?(?:very )?first time(?: only| ever)?(?! (?:in|on) )|(?<=(?:get|gets|got|give|gives|earn|earns|win|wins|collect|collects|claim|claims) (?:it|this|that|them) )(?:only |just )?once(?! (?:a|an|per|every|each|in) (?:day|run|hour|game|match|round|race|\\d))|(?:one time|1 time|1x|once) only|only (?:1 time|1x)`
const EVERY = 'every (?:single )?time|each (?:single )?time|always|as often as (?:they|you) (?:want|like|can)|no limits?|unlimited|cada vez|a chaque fois|jedes mal|toda vez'

export interface LimitIn { at: number; limit: Limit | 'every'; /** When the site has to say less than was asked for. */ note?: string }
const LONGER = '(week|month|year|season|semana|mes|semaine|mois|woche|monat)s?'
/** Every "how often" of a sentence with its place. What was understood is blank afterwards. */
export function limitsIn(c: Clause): LimitIn[] {
  const out: LimitIn[] = []
  const add = (at: number, limit: Limit | 'every', note?: string) => { if (at >= 0) out.push({ at, limit, ...(note ? { note } : {}) }) }
  const once = () => {
    // The site cannot count weeks. Once a day would pay more than was asked for, so it is for good.
    const long = c.take(`(?:${CAP}|but |and |only )*(?:${ONCE}|${TWICE}|${MANY})${A}${LONGER}`)
    if (long) { const n = long[1] ? 1 : long[2] ? 2 : Math.max(1, Math.round(toNumber(long[3]))); return add(long.index, { times: Math.min(n, KEPT_A_DAY), per: 'ever' }, `A rule cannot count weeks or months, so each player can get this ${n === 1 ? 'once' : `${Math.min(n, KEPT_A_DAY)} times`}. You can change how often.`) }
    for (const p of SHORT) {
      const m = c.take(p)
      if (m) return add(m.index, { times: Math.max(1, Math.round(toNumber(m[1]))), per: /^(?:h|st)/.test(m[2]!) ? 'hour' : m[2] === 'run' ? 'run' : 'day' })
    }
    const good = c.take(FOR_GOOD)
    if (good) return add(good.index, { times: 1, per: 'ever' })
    const was = c.low, limit = takeOften(c) ?? takeLimit(c, [])
    if (limit) return add([...was].findIndex((ch, i) => ch !== c.low[i]), limit)
    // "Every time" opens a condition when it stands in front of one, and says how often when nothing follows.
    const each = c.take(`(?:${EVERY})(?=\\s*(?:$|[,.|?!():;]))`)
    if (each) add(each.index, 'every')
  }
  for (let i = 0; i < 6; i++) { const n = out.length; once(); if (out.length === n) break }
  return out.sort((a, b) => a.at - b.at)
}
