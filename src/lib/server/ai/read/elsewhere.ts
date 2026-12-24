import type { Terms } from '../../../rules'
import { NUM, type Clause } from './words'

// What people ask a rule for, but a rule cannot do. Making a rule out of it would promise
// something else than what was said, so they hear where on the page it is, or that it does not exist.

const COINS = 'coins?|tokens?|monedas?|jetons?|munzen?|moedas?'
const SPAN = '(?:hour|day|week|month)', DAILY = '(?:hourly|daily|weekly|monthly)'
const BEST = '(?:players?|people|scorers?|scores?|runs?)'

const CONTEST = [
  `(?:top|best|highest|winners?)(?: \\w+){0,3} (?:(?:of|in|for|on) )?(?:the|each|every|a|this|per) ${SPAN}`, `(?:top|best) ${NUM} ${BEST}`, `(?:top|best|highest) ${BEST}(?: today| tonight)`,
  `${DAILY} (?:top|best|winners?|contests?|tournaments?|leaderboards?)`, 'leader ?boards?', 'tournaments?',
  'mejor(?:es)? (?:\\w+ ){0,3}(?:del dia|de la semana)', 'meilleure?s? (?:\\w+ ){0,3}(?:du jour|de la semaine)', 'beste[nrs]? (?:\\w+ ){0,3}(?:des tages|der woche)', 'melhor(?:es)? (?:\\w+ ){0,3}(?:do dia|da semana)',
].join('|')
const FIRST_ONE = `the (?:very )?first (?:${NUM} )?(?:persons?|players?|people|ones?|guys?|wallets?)|(?:be|is|are) (?:the )?first to`
const PRICE = '(?:price|market ?cap|mcap|chart|trading volume) (?:goes|go|hits?|reach(?:es)?|is|rises?|pumps?|moons?|doubles?|drops?|falls?|cross(?:es)?|pass(?:es)?)'
const LOGIN = `${DAILY} (?:log ?ins?|sign ?ins?|check ?ins?|visits?|bonus|reward)|log ?in (?:bonus|reward)|(?:log|logs|sign|signs|check|checks) in (?:every|each) day|come(?:s)? back (?:tomorrow|every day|each day|daily)`
const SELF = '\\d+ ?% (?:\\w+ ){0,6}(?:to|for) (?:me|myself|my \\w+|the (?:creator|dev|team))|(?:fees?|treasury) (?:\\w+ ){0,4}to (?:me|myself|my \\w+|the (?:creator|dev|team))|pay (?:me|myself|the (?:creator|dev|team))'

/** A contest somebody described can come with this answer, see readContest. */
export const IS_CONTEST = 'That is a contest. The best players of a round share what is in the prize pot, and a round lasts from 10 minutes to 4 weeks. You find contests in Money.'
export const IS_EVENT = 'That is an event, with a prize of its own and a time when it starts. You find events in Money.'
const EVENT = `(?:start|plan|make|run|hold|host|schedule) (?:an?|the) event|events? (?:tonight|tomorrow|in ${NUM}|this \\w+|next \\w+)`

/** Null when it can be a rule. names: the tiers and groups of the game, which have been taken out of the sentence already. */
export function elsewhere(c: Clause, g: Terms): string | null {
  const symbol = g.symbol.toLowerCase().replace(/[^a-z0-9]/g, '') || 'coins', unit = `(?:\\$?${symbol}|${COINS})`
  if (c.has(SELF)) return 'The wallet of the creator gets nothing from the treasury. What the money is for is decided in Money.'
  if (c.has(PRICE)) return 'A game does not know the price of its coin, so no rule can depend on it.'
  if (c.has('(?:pays?|paying|dividends?|interest|airdrops?) (?:\\w+ ){0,3}holders')) return `Nobody is paid for holding ${g.symbol}. Holders can get more score, extra lives or lower prices. That is in Players.`
  if (c.has(`(?:everybody |everyone |anybody |anyone )?holders|(?:holds?|holding|owns?|owning|has|have|having) (?:(?:at least|more than|over|a minimum of) )?${NUM} ?(?:of )?${unit}`)) return `What somebody gets for holding ${g.symbol} is in Players, as a step on the ladder. After that, a rule can be just for them.`
  if (c.has(CONTEST)) return IS_CONTEST
  if (c.has(EVENT)) return IS_EVENT
  // In a race the first one is the winner, and that can be a rule. A mission that is won is no race.
  if (c.has(FIRST_ONE) && !g.moments.some((m) => /\brace\b/.test(m.key))) return 'A rule counts for every player on their own, so nobody can be the first. In Players you can make a group of the first players who finished a run.'
  if (c.has(LOGIN) && !c.has('in a row|streak|for (?:a|one|\\d+) (?:week|days?)')) return `Opening the page is not enough to get something. Write what they have to do, for example "when a run ends, give them 100 ${g.symbol} once a day".`
  return null
}

const GIVE = '(?:gives?|gets?|getting|pays?|earns?|wins?|receives?|rewards?|awards?|sends?|gain?s?|da|dale|dar|recibe|gana|donne|recoit|gagne|gib|gibt|bekommt|erhalt|recebe|ganha)'
const SECOND = 'Put the rest into a second rule.', HOW_MANY = 'Say how many coins'
/** The sentence is about coins, and it was cut in the wrong place or says no number. Another way of reading it can still find one. */
export const isUnpaid = (problem: string | null) => !!problem && (problem.endsWith(SECOND) || problem.startsWith(HOW_MANY))
/** Coins that would stand in words. The AI builds those, and it can never pay anything. */
export function unpaid(c: Clause, g: Terms): string | null {
  const symbol = g.symbol.toLowerCase().replace(/[^a-z0-9]/g, '') || 'coins', unit = `(?:\\$?${symbol}|${COINS})`
  if (c.has(`${NUM} (?:\\w+ )?${unit}`)) return `Only the prize pot can pay coins, so they need a rule of their own, for example "give them 500 ${g.symbol}". ${SECOND}`
  return c.has(`${GIVE} (?:\\w+ ){0,3}${unit}`) ? `${HOW_MANY}, for example "give them 500 ${g.symbol}".` : null
}
