import { lookIn } from '@/lib/bridge'
import { describeRule, listed, type Terms } from '@/lib/rules'
import { MILESTONES, POT_IDS, POTS, type DialView, type Economy, type Plugins, type Rule } from '@/lib/types'
import type { Book, Chapter } from './problems'

// What each chapter is for, and what is set in it, in one sentence.

export interface ChapterText { id: Chapter; name: string; /** What it can do, in one sentence. */ can: string }
export const CHAPTERS: ChapterText[] = [
  { id: 'money', name: 'Money', can: 'Decide where the money of your game goes: to players, into events, to the AI, or out of the supply for good.' },
  { id: 'rules', name: 'Rules', can: 'Say what happens in your game and who gets what. Write a rule the way you would say it, then tap any part to change it.' },
  { id: 'players', name: 'Players', can: 'Give something to people who hold your coin, and to other kinds of players, like those who come back every week.' },
  { id: 'shop', name: 'Shop', can: 'Sell things for your coin. What players spend goes to the treasury, and nobody may need an item to finish a run.' },
  { id: 'feel', name: 'Feel', can: 'Turn the numbers the game runs on, and set its light, its weather and how long a run lasts.' },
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
export function chapterLine(id: Chapter, { economy: e, settings: s, events = [] }: Book, g: Terms, dials: DialView[], plugins?: Plugins): string | null {
  switch (id) {
    case 'money': {
      const { fees } = e.treasury
      const saves = fees.events === 100
      const contests = e.treasury.contests
      if (saves && !contests.length && !events.length && e.treasury.shop.events === 100) return null
      const parts = POT_IDS.filter((p) => fees[p]).toSorted((a, b) => fees[b] - fees[a]).map((p) => `${fees[p]}% ${POTS[p].name.toLowerCase()}`)
      return [`Of the trading fees ${listed(parts)}.`, ...(contests.length ? [`${many(contests.length, 'contest')}: ${names(contests, 'one without a name')}.`] : []), ...(events.length ? [`${many(events.length, 'event')} after the launch: ${names(events, 'one without a name')}.`] : [])].join(' ')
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
/** Rules from the description that are not in the rulebook yet. */
export const notTaken = (said: Rule[], rules: Rule[]) => said.filter((r) => !rules.some((x) => same(x, r)))

/** A sentence for a rule, also while a number in it is missing. */
export const ruleLine = (r: Economy['rules'][number], g: Terms) => describeRule(r, g).replace(/\bNaN\b/g, '...')
/** What a closed, empty chapter says. */
export const NOTHING: Record<Chapter, string> = {
  money: 'Everything is saved until you decide.',
  rules: 'No rules yet.',
  players: 'Everybody plays the same game.',
  shop: 'Nothing for sale.',
  feel: 'The game decides.',
  notes: 'The AI follows your prompt.',
  packs: 'Off.',
}
