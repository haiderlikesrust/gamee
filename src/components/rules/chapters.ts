import { lookIn } from '@/lib/bridge'
import type { Read } from '@/lib/brief'
import type { ManifestMatch } from '@/lib/match'
import type { ManifestRoom } from '@/lib/rooms'
import { togetherLine } from '../together/words'
import { buybackWhen, describeRule, listed, type Terms } from '@/lib/rules'
import { MILESTONES, POT_IDS, POTS, ruleSchema, type DialView, type Economy, type GamePlan, type Plugins, type Rule } from '@/lib/types'
import { readyFrom } from './rule-parts'
import type { Book, Chapter } from './problems'

// What each chapter is for, and what is set in it, in one sentence.

export interface ChapterText { id: Chapter; name: string; /** What it can do, in one sentence. */ can: string }
export const CHAPTERS: ChapterText[] = [
  { id: 'money', name: 'Money', can: 'Decide where the money of your game goes: to players, into events, to the AI, or out of the supply for good.' },
  { id: 'rules', name: 'Rules', can: 'Say what happens in your game and who gets what. Write a rule the way you would say it, then tap any part to change it.' },
  { id: 'players', name: 'Players', can: 'Give something to people who hold your coin, and to other kinds of players, like those who come back every week.' },
  { id: 'together', name: 'Playing together', can: 'Let people play your game with each other. Everybody can still play alone, and both can earn your coin.' },
  { id: 'shop', name: 'Shop', can: 'Sell things for your coin. What players spend goes to the treasury, and nobody may need an item to finish a run.' },
  { id: 'feel', name: 'Feel', can: 'Turn the numbers the game runs on, set its light, its weather and how long a run lasts, and say where your coin hangs in it.' },
  { id: 'notes', name: 'Notes for the AI', can: 'Tell the AI what you want from each step of the build, and what it must never add.' },
  { id: 'packs', name: 'Card packs', can: 'Let players open packs of real collectible cards in your game. You say in words where they fit, the AI does the rest.' },
]

const many = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`
const names = (rows: { name: string }[], none: string) => {
  const all = rows.map((r) => r.name.trim() || none)
  return listed(all.length > 3 ? [...all.slice(0, 2), `${all.length - 2} more`] : all)
}
const num = (n: number) => (Number.isFinite(n) ? n.toLocaleString('en-US') : '...')

const SKY = { clear: 'a clear sky', fog: 'fog', rain: 'rain', snow: 'snow', embers: 'flying embers' } as const
const CLOCK = { dawn: 'dawn', day: 'daytime', dusk: 'dusk', night: 'night' } as const
/** "Always night with fog." */
const lookLine = (look: Book['settings']['look']) =>
  (look.time || look.weather ? `Always ${[look.time && CLOCK[look.time], look.weather && SKY[look.weather]].filter(Boolean).join(' with ')}.` : '')

/** text: what is set. Null when nothing is, so the page can say that in its own quiet way. */
export function chapterLine(id: Chapter, { economy: e, settings: s, events = [] }: Book, g: Terms, dials: DialView[], plugins?: Plugins, rooms: readonly ManifestRoom[] = [], match?: ManifestMatch): string | null {
  switch (id) {
    case 'money': {
      const { fees } = e.treasury
      const saves = fees.events === 100
      const contests = e.treasury.contests
      const prize = e.treasury.matchPrize
      const bought = e.treasury.buybacks ?? []
      if (saves && !contests.length && !events.length && !prize && !bought.length && e.treasury.shop.events === 100) return null
      const parts = POT_IDS.filter((p) => fees[p]).toSorted((a, b) => fees[b] - fees[a]).map((p) => `${fees[p]}% ${POTS[p].name.toLowerCase()}`)
      return [`Of the treasury’s fees ${listed(parts)}.`, ...(contests.length ? [`${many(contests.length, 'contest')}: ${names(contests, 'one without a name')}.`] : []), ...(prize ? [`The winner of a match gets up to ${num(prize.share)}% of the prize pot.`] : []), ...(bought.length ? [`Buybacks ${listed(bought.map((b) => buybackWhen(b, g.symbol).replace(/\bNaN\b/g, '...')))}.`] : []), ...(events.length ? [`${many(events.length, 'event')} after the launch: ${names(events, 'one without a name')}.`] : [])].join(' ')
    }
    case 'rules': {
      if (!e.rules.length) return null
      const rest = e.rules.length - 1
      return `${ruleLine(e.rules[0]!, g)}${rest ? ` And ${many(rest, 'more rule')}.` : ''}`
    }
    case 'players': {
      const steps = e.tiers.slice(1)
      if (!steps.length && !e.groups.length) return null
      return [
        ...(steps.length ? [`${names(steps, 'a tier without a name')}, from ${num(steps[0]!.minHold)} ${g.symbol}.`] : []),
        ...(e.groups.length ? [`${many(e.groups.length, 'group')}: ${names(e.groups, 'one without a name')}.`] : []),
      ].join(' ')
    }
    case 'together': return togetherLine(s, { rooms, match })
    case 'shop': {
      if (!e.items.length) return null
      const [cheap] = e.items.filter((i) => !i.usd).map((i) => i.price).toSorted((a, b) => a - b)
      return `${names(e.items, 'an item without a name')}${cheap ? `, from ${num(cheap)} ${g.symbol}` : ''}.`
    }
    case 'feel': {
      const turned = dials.filter((d) => s.dials[d.key] !== undefined && s.dials[d.key] !== d.start)
      const parts = [
        lookLine(lookIn(s.look, g.without)), ...(s.minutes ? [`A run ends after ${s.minutes} minutes.`] : []),
        ...(turned.length ? [turned.length < 3 ? `${listed(turned.map((d) => `${d.label} at ${num(s.dials[d.key]!)}`))}.` : `${turned.length} sliders moved.`] : []),
        ...(s.signs?.on === false ? ['No signs with your coin.'] : s.signs?.line.trim() ? [`The signs say “${s.signs.line.trim()}”.`] : s.signs?.wish.trim() ? ['A wish for the signs with your coin.'] : []),
        ...(s.news.trim() ? [`News: ${s.news.trim()}`] : []),
      ].filter(Boolean)
      return parts.length ? parts.join(' ') : null
    }
    case 'notes': {
      const steps = MILESTONES.filter((m) => s.wishes[m.id]?.trim()).map((m) => m.name)
      const parts = [...(steps.length ? [`Wishes for ${listed(steps.length > 3 ? [...steps.slice(0, 2), `${steps.length - 2} more steps`] : steps)}.`] : []), ...(s.never.trim() ? [`Never: ${s.never.trim()}`] : [])]
      return parts.length ? parts.join(' ') : null
    }
    case 'packs': {
      const on = plugins?.['collector-crypt']
      return on ? on.idea.trim() || 'On. The AI reads from your prompt where packs belong.' : null
    }
  }
}

const same = (a: Rule, b: Rule) => JSON.stringify([a.when, a.then]) === JSON.stringify([b.when, b.then])
/** The same, but for another number of coins: whoever took a rule and changed what it pays has it. */
const free = (r: Rule): Rule => ({ ...r, then: r.then.map((t) => (t.do === 'coins' ? { ...t, coins: 0 } : t)) })
/** Rules from the description that are not in the rulebook yet. also: others that are offered already. */
export const notTaken = (said: Rule[], rules: Rule[], also: Rule[] = []) => said.filter((r) => !rules.some((x) => same(free(x), free(r))) && !also.some((x) => same(x, r)))

/** Everything the description says, found by its words and by a model. notes: what has to be said about a rule, by its id. */
export function inDescription(plan: Pick<GamePlan, 'said' | 'notes' | 'moments'> | null, read: Read[]): { said: Rule[]; notes: Record<string, string> } {
  if (!plan) return { said: [], notes: {} }
  const notes = { ...plan.notes }
  const more = read.flatMap((r): Rule[] => {
    const rule = ruleSchema.safeParse(r.rule).data
    // This browser may remember it from another base game.
    if (!rule || (rule.when.on === 'moment' && !plan.moments.some((m) => m.key === (rule.when as { key: string }).key))) return []
    notes[rule.id] = [r.note, `You wrote “${r.quote}”.`].filter(Boolean).join(' ')
    return [rule]
  })
  // A rule that would wait for the AI gives way to the same one with a moment of the game.
  const coins = (r: Rule) => r.then.find((t) => t.do === 'coins')?.coins
  const better = (r: Rule) => r.when.on === 'words' && read.some((x) => more.some((m) => m.id === x.rule.id && m.when.on !== 'words' && coins(m) === coins(r)) && x.quote.toLowerCase().includes((r.when as { text: string }).text.toLowerCase()))
  const words = plan.said.filter((r) => !better(r))
  return { said: [...words, ...notTaken(more, [], words)], notes }
}

/** What stands under a rule from the description. */
export const aboutSaid = (r: Rule, notes: Record<string, string> = {}) => [r.when.on === 'words' ? 'The AI builds this moment into the game. Then the rule works.' : readyFrom(r), notes[r.id]].filter(Boolean).join(' ')

/** A sentence for a rule, also while a number in it is missing. */
export const ruleLine = (r: Economy['rules'][number], g: Terms) => describeRule(r, g).replace(/\bNaN\b/g, '...')
/** What a closed, empty chapter says. */
export const NOTHING: Record<Chapter, string> = {
  money: 'Everything is saved until you decide.',
  rules: 'No rules yet.',
  players: 'Everybody plays the same game.',
  together: 'Everybody plays alone.',
  shop: 'Nothing for sale.',
  feel: 'The game decides.',
  notes: 'The AI follows your prompt.',
  packs: 'Off.',
}
