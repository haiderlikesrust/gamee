import { KEPT_A_DAY, ruleOpenAt } from '@/lib/limits'
import { describeLimit, describeThen, describeWhen, describeWho, NOT_IN_GAME, ruleNotInGame, type Terms } from '@/lib/rules'
import type { Counts, RoomWay } from '@/lib/rooms'
import { KEPT_ACTIONS, type Economy, type Rule, type Then, type When, type Without } from '@/lib/types'
import type { Game } from './context'
import { paidWhen } from './lengths'

// A rule as a sentence with parts that can be tapped, and what each part can be changed into.

export type PartId = 'when' | 'who' | 'limit' | 'time' | 'where' | number

const dots = (s: string) => s.replace(/\bNaN\b/g, '...')
const low = (s: string) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s)

/** lead: the word in front that is not part of the button. */
export function whenPart(w: When, g: Terms): { lead: string; text: string } {
  if (w.on === 'words' && !w.text.trim()) return { lead: 'When', text: 'something you describe' }
  const said = dots(describeWhen(w, g))
  const lead = /^(?:When|For)(?= )/.exec(said)?.[0] ?? ''
  return { lead, text: lead ? said.slice(lead.length + 1) : said }
}
export const whoPart = (who: Rule['who'], g: Terms) => describeWho(who, g)
export function thenPart(t: Then, g: Terms): string {
  if ((t.do === 'words' && !t.text.trim())) return 'something you describe happens'
  if (t.do === 'say' && !t.text.trim()) return 'the game says something'
  if (t.do === 'badge' && !t.name.trim()) return 'give a badge without a name'
  const { get, text } = describeThen(t, g)
  return dots(get ? `give ${text}` : low(text))
}
export const limitPart = (r: Rule) => describeLimit(r) || 'every time'

// ---- What can be picked -----------------------------------------------------------

export interface Option { id: string; name: string; group: string; /** Why it cannot be picked right now. */ off?: string }

/** Only counts in matches, and nobody can play one like that as the game is set now. */
export const neverCounts = (counts: readonly Counts[] | undefined, ways: readonly { way: RoomWay }[]) => !!counts && !counts.includes('alone') && !ways.some((w) => counts.includes(w.way))
/** What happens outside of a run counts the same however somebody plays. */
export const canSayWhere = (w: When) => !['won', 'streak', 'buy', 'pack'].includes(w.on)

const isKept = (t: Then) => (KEPT_ACTIONS as readonly string[]).includes(t.do)
export const keeps = (r: Pick<Rule, 'then'>) => r.then.some(isKept)
/** Said under a rule that is as generous as one can be, so that "5 times a day" is no riddle for somebody who wrote "every time". */
export const atMost = (r: Rule) => (keeps(r) && r.limit.per === 'day' && r.limit.times === KEPT_A_DAY ? `${KEPT_A_DAY} times a day is the most for coins, items and badges.` : null)

export const whenId = (w: When | undefined) => (!w ? null : w.on === 'moment' ? `moment:${w.key}` : w.on === 'won' ? `won:${w.first}` : w.on)

/** versus: people can play it against each other. Only then somebody can win a match. */
export function whenOptions(game: Pick<Game, 'moments'>, e: Pick<Economy, 'items'>, packs: boolean, versus = false): Option[] {
  return [
    ...game.moments.map((m) => ({ id: `moment:${m.key}`, name: m.label, group: 'In your game' })),
    { id: 'start', name: 'a run starts', group: 'In every run' },
    { id: 'end', name: 'a run ends', group: 'In every run' },
    { id: 'score', name: 'a score is reached', group: 'In every run' },
    { id: 'seconds', name: 'a run has lasted some time', group: 'In every run' },
    ...(versus ? [
      { id: 'won:1', name: 'somebody wins a match', group: 'With others' },
      { id: 'won:2', name: 'somebody comes in first or second', group: 'With others' },
      { id: 'won:3', name: 'somebody comes in among the first three', group: 'With others' },
    ] : []),
    { id: 'streak', name: 'somebody plays several days in a row', group: 'Around the game' },
    { id: 'buy', name: 'somebody buys something in the shop', group: 'Around the game', ...(!e.items.length && { off: 'Your shop is empty.' }) },
    { id: 'pack', name: 'somebody opens a card pack', group: 'Around the game', ...(!packs && { off: 'Card packs are off.' }) },
  ]
}

export function whenOf(id: string, before: When | undefined): When {
  if (before && whenId(before) === id) return before
  if (id.startsWith('moment:')) return { on: 'moment', key: id.slice(7), nth: 1 }
  if (id.startsWith('won:')) return { on: 'won', first: Number(id.slice(4)) }
  switch (id) {
    case 'score': return { on: 'score', points: 1000 }
    case 'seconds': return { on: 'seconds', seconds: 60 }
    case 'streak': return { on: 'streak', days: 3 }
    case 'words': return { on: 'words', text: '' }
    default: return { on: id } as When
  }
}

const NO_RUN = 'No run is going at that moment.'
const NO_LUCK = 'Opening a pack never gives an advantage.'

export function thenOptions(when: When | undefined, e: Pick<Economy, 'items'>, packs: boolean, without: readonly Without[] = []): Option[] {
  /** Greyed out when the game has none of these. */
  const none = (...parts: Without[]) => (parts.every((p) => without.includes(p)) ? NOT_IN_GAME[parts[0]!] : undefined)
  const inRun = when?.on === 'pack' ? NO_LUCK : when && ['streak', 'buy', 'end', 'won'].includes(when.on) ? NO_RUN : undefined
  const kept = when?.on === 'pack' ? NO_LUCK : undefined
  const row = (id: Then['do'], name: string, group: string, off?: string): Option => ({ id, name, group, ...(off && { off }) })
  return [
    row('points', 'give points', 'In the run', inRun),
    row('score', 'give more score for a while', 'In the run', inRun),
    row('life', 'give an extra life', 'In the run', none('life') ?? inRun),
    row('heal', 'give health back', 'In the run', none('heal') ?? inRun),
    row('boost', 'make them stronger or faster', 'In the run', none('damage', 'speed') ?? inRun),
    row('look', 'change the light or the weather', 'In the run', none('time', 'weather') ?? (when?.on === 'pack' ? undefined : inRun)),
    row('say', 'say something', 'In the run'),
    row('coins', 'give coins from the prize pot', 'To keep', kept ?? (when?.on === 'buy' ? 'Buying never pays coins back.' : undefined)),
    row('item', 'give an item from the shop', 'To keep', kept ?? (e.items.length ? undefined : 'Your shop is empty.')),
    row('badge', 'give a badge', 'To keep'),
    row('buyback', 'buy coins back and burn them', 'For the coin'),
    row('pack', 'offer a card pack', 'To keep', when?.on === 'pack' ? 'One pack never leads to the next.' : packs ? undefined : 'Card packs are off.'),
  ]
}

export function thenOf(id: Then['do'], e: Pick<Economy, 'items'>, before?: Then, without: readonly Without[] = []): Then {
  if (before?.do === id) return before
  switch (id) {
    case 'points': return { do: 'points', points: 500 }
    case 'score': return { do: 'score', times: 2, seconds: 10 }
    case 'life': return { do: 'life', lives: 1 }
    case 'heal': return { do: 'heal', percent: 50 }
    case 'boost': return { do: 'boost', what: without.includes('speed') ? 'damage' : 'speed', times: 1.25, seconds: 10 }
    case 'say': return { do: 'say', text: '' }
    case 'look': return without.includes('time') ? { do: 'look', weather: 'fog' } : { do: 'look', time: 'night' }
    case 'coins': return { do: 'coins', coins: 500 }
    case 'item': return { do: 'item', item: e.items[0]?.id ?? '' }
    case 'badge': return { do: 'badge', name: '' }
    case 'pack': return { do: 'pack' }
    case 'buyback': return { do: 'buyback', each: 100, share: 100 }
    case 'words': return { do: 'words', text: '' }
  }
}

/** Something a player keeps cannot be given in every run, so the limit follows. */
export function withLimit(r: Rule): Rule {
  if (!keeps(r)) return r
  const badge = r.then.every((t) => t.do === 'badge')
  if (r.limit.per === 'run') return { ...r, limit: badge ? { times: 1, per: 'ever' } : { times: 1, per: 'day' } }
  return r.limit.times > 5 ? { ...r, limit: { ...r.limit, times: 5 } } : r
}

// ---- Does it work? -------------------------------------------------------------------

export type Status = { is: 'works' | 'waits' | 'never' | 'off'; why: string }

/** The same, in whatever order the parts of an object were written. */
const sameParts = (a: unknown, b: unknown): boolean => typeof a !== 'object' || a === null || typeof b !== 'object' || b === null ? a === b
  : [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => sameParts((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))

const quote = (text: string) => `“${text.trim().replace(/[.!?\s]+$/, '')}”`

/** Under a rule that gives coins and nothing else, before prizes are open. */
export const FROM_FIRST = 'Begins when the AI has built the first version.'
/** Under a rule that is only offered so far. */
export const readyFrom = (r: Rule, open = false) => (!open && r.then.length > 0 && r.then.every((t) => t.do === 'coins') ? FROM_FIRST : 'Works from the first run.')

/** Whether a rule does something from the first minute on, and why not if it does not. ways: how people can play it together. */
export function ruleStatus(r: Rule, game: Pick<Game, 'moments' | 'without' | 'live'>, packs: boolean, /** Something goes to prizes, so coins can be paid. */ pays: boolean, /** Between two payments. */ hours = 24, ways: readonly { way: RoomWay }[] = []): Status {
  if (!r.on) return { is: 'off', why: 'Switched off.' }
  if (!ruleOpenAt(r.time, Date.now(), game.live?.createdAt ?? Date.now())) return { is: 'never', why: 'Its time is over.' }
  if (!packs && (r.when.on === 'pack' || r.then.some((t) => t.do === 'pack'))) return { is: 'never', why: 'Card packs are off, so this never happens.' }
  if (r.when.on === 'won' && !ways.some((w) => w.way === 'versus')) return { is: 'never', why: 'Nobody can play this game against each other now, so this never happens.' }
  if (r.when.on !== 'won' && neverCounts(r.counts, ways)) return { is: 'never', why: 'It only counts with others, and nobody can play this game like that now.' }
  const lack = ruleNotInGame(r, game.without)
  if (lack) return { is: 'never', why: `${NOT_IN_GAME[lack]} ${r.then.length > 1 ? 'So a part of this rule does nothing.' : 'So this rule does nothing.'}` }
  const coins = r.then.some((t) => t.do === 'coins')
  if (coins && !pays) return { is: 'never', why: 'Nothing goes to prizes yet, so there are no coins to give.' }
  // Before a launch, and until the AI has built the first version, no rule gives coins. What else it does works all the same.
  const shut = coins && (!game.live || game.live.prizes?.open === false), only = r.then.every((t) => t.do === 'coins')
  const later = coins ? `${shut && !only ? ' The coins begin when the AI has built the first version.' : ''} The coins are paid ${paidWhen(hours, game.live?.payoutsPaused)}.` : ''
  const words = [...(r.when.on === 'words' ? [r.when.text] : []), ...r.then.flatMap((t) => (t.do === 'words' ? [t.text] : []))].filter((t) => t.trim())
  const { when: w } = r
  const missing = w.on === 'moment' && !game.moments.some((m) => m.key === w.key)
  // A rule in words that is not among the waiting ones has been built, as long as nobody changed its words since.
  const same = (a: Rule) => JSON.stringify([a.when.on === 'words' ? a.when.text : 0, a.then.map((t) => (t.do === 'words' ? t.text : 0))]) === JSON.stringify([w.on === 'words' ? w.text : 0, r.then.map((t) => (t.do === 'words' ? t.text : 0))])
  const saved = game.live?.economy.rules.find((x) => x.id === r.id)
  // Changed in a part that needs no building. It works like this only once it is saved.
  const asSaved = (a: Rule) => [a.on, a.when, a.who, a.then, a.limit, a.counts].every((x, i) => sameParts(x, [r.on, w, r.who, r.then, r.limit, r.counts][i]))
  if (saved && same(saved) && game.live && !game.live.waitingRules.includes(r.id)) return { is: 'works', why: `${!asSaved(saved) ? 'Works as soon as you save.' : shut && only ? FROM_FIRST : 'Works now.'}${later}` }
  if (words.length) return { is: 'waits', why: `Waits for the AI. It has to build ${words.map(quote).join(' and ')} first.` }
  if (missing) return { is: 'waits', why: 'Waits for the AI. This game does not have that moment yet.' }
  return { is: 'works', why: `${shut && only ? FROM_FIRST : game.live ? 'Works as soon as you save.' : w.on === 'won' ? 'Works from the first match.' : 'Works from the first run.'}${later}` }
}
