import { endsItself } from '@/lib/base-limits'
import { describeContest, describeGroup, describeItem, describePerks, describeRule, describeSplit, describeTier, type Terms } from '@/lib/rules'
import { lookIn } from '@/lib/bridge'
import { MILESTONES, type Economy, type GamePlan, type MilestoneId, type Settings, type Without } from '@/lib/types'
import { newId, newRuleId } from './ids'
import type { Book, Chapter } from './problems'

// "Suggest something for my game." A suggestion is first read, then added, and it remembers
// what it added, so that one press takes exactly that away again.

/** What a suggestion put in. before: single values it replaced. */
interface Mark {
  ids?: string[]
  before?: { fees?: Economy['treasury']['fees']; shop?: Economy['treasury']['shop']; settings?: Partial<Settings> }
  after?: { fees?: Economy['treasury']['fees']; shop?: Economy['treasury']['shop']; settings?: Partial<Settings> }
}
export interface Suggestion { /** What it would add, in sentences. */ lines: string[]; book: Book; mark: Mark }
export type Suggested = Partial<Record<Chapter, Mark>>

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const lead = (name: string, text: string) => `${name}: ${text}`

/** Null when there is nothing left to suggest, because it is all there already. */
export function suggestion(chapter: Chapter, book: Book, plan: Pick<GamePlan, 'economy' | 'moments' | 'said'> & { without?: readonly Without[]; template?: string | null }, prompt: string, symbol: string): Suggestion | null {
  const { economy: e } = book
  const s = plan.economy
  const terms = (economy: Economy): Terms => ({ symbol, economy, moments: plan.moments })
  const done = (economy: Partial<Economy>, lines: (g: Terms) => string[], ids: string[], extra: Partial<Mark> = {}): Suggestion | null => {
    if (!ids.length && !extra.after) return null
    const next = { ...e, ...economy }
    return { lines: lines(terms(next)), book: { ...book, economy: next }, mark: { ids, ...extra } }
  }

  switch (chapter) {
    case 'money': {
      const { fees, shop } = s.treasury
      const contests = s.treasury.contests.filter((c) => !e.treasury.contests.some((x) => x.every === c.every && x.name === c.name)).map((c) => ({ ...c, id: newId() })).slice(0, 4 - e.treasury.contests.length)
      if (!contests.length && same(fees, e.treasury.fees)) return null
      const extra = { before: { fees: e.treasury.fees, shop: e.treasury.shop }, after: { fees, shop } }
      return done({ treasury: { ...e.treasury, fees, shop, contests: [...e.treasury.contests, ...contests] } },
        () => [describeSplit(fees, 'fees'), describeSplit(shop, 'shop'), ...contests.map((c) => lead(c.name, describeContest(c, symbol)))], contests.map((c) => c.id), extra)
    }
    case 'rules': {
      const sold = new Set(e.items.map((i) => i.id))
      // What somebody wrote into the description comes before our own ideas.
      const rules = [...plan.said, ...s.rules].map((r) => ({
        ...r, id: newRuleId(),
        // The gift of our own shop is only there when that suggestion was taken too.
        ...(r.then.some((t) => t.do === 'item' && !sold.has(t.item)) && { then: [{ do: 'badge' as const, name: 'Regular' }], limit: { times: 1, per: 'ever' as const } }),
      })).filter((r) => !e.rules.some((x) => same([x.when, x.then], [r.when, r.then]))).slice(0, 20 - e.rules.length)
      return done({ rules: [...e.rules, ...rules] }, (g) => rules.map((r) => describeRule(r, g)), rules.map((r) => r.id))
    }
    case 'players': {
      const tiers = s.tiers.slice(1).filter((t) => !e.tiers.some((x) => x.minHold === t.minHold || x.name === t.name)).slice(0, 6 - e.tiers.length).map((t) => ({ ...t, id: newId() }))
      const groups = s.groups.filter((x) => !e.groups.some((y) => y.who.kind === x.who.kind)).slice(0, 6 - e.groups.length).map((x) => ({ ...x, id: newId() }))
      return done({ tiers: [...e.tiers, ...tiers].toSorted((a, b) => a.minHold - b.minHold), groups: [...e.groups, ...groups] },
        (g) => [...tiers.map((t) => describeTier(t, g)), ...groups.map((x) => `${x.name}: ${lower(describeGroup(x, g))}. They get ${describePerks(x.perks, g)}.`)], [...tiers, ...groups].map((x) => x.id))
    }
    case 'shop': {
      const items = s.items.filter((i) => !e.items.some((x) => x.name === i.name)).slice(0, Math.min(3, 12 - e.items.length)).map((i) => ({ ...i, id: newId() }))
      return done({ items: [...e.items, ...items] }, (g) => items.map((i) => lead(i.name, describeItem(i, g))), items.map((i) => i.id))
    }
    case 'feel': return settingsSuggestion(book, feelFor(prompt, plan.without, plan.template), FEEL_WORDS)
    case 'notes': return settingsSuggestion(book, { wishes: { ...wishesFor(prompt), ...book.settings.wishes }, never: book.settings.never || NEVER }, (next) => [
      ...MILESTONES.flatMap((m) => (next.wishes?.[m.id] && next.wishes[m.id] !== book.settings.wishes[m.id] ? [lead(m.name, next.wishes[m.id]!)] : [])),
      ...(next.never && !book.settings.never ? [`Never: ${lower(next.never)}`] : []),
    ])
    default: return null
  }
}

/** Takes away what a suggestion added. Whatever was changed by hand since then stays. */
export function withoutSuggested(book: Book, { ids = [], before, after }: Mark): Book {
  const gone = new Set(ids)
  const left = <T extends { id: string }>(xs: T[]) => xs.filter((x) => !gone.has(x.id))
  const { treasury: t } = book.economy
  const back = <T>(now: T, was: T | undefined, put: T | undefined) => (was !== undefined && same(now, put) ? was : now)
  const settings = { ...book.settings } as Record<string, unknown>
  for (const [k, put] of Object.entries(after?.settings ?? {})) settings[k] = back(settings[k], (before?.settings as Record<string, unknown> | undefined)?.[k], put as unknown)
  return {
    ...book,
    economy: {
      items: left(book.economy.items), tiers: left(book.economy.tiers), groups: left(book.economy.groups), rules: left(book.economy.rules),
      treasury: { ...t, contests: left(t.contests), fees: back(t.fees, before?.fees, after?.fees), shop: back(t.shop, before?.shop, after?.shop) },
    },
    settings: settings as Settings,
  }
}

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)

function settingsSuggestion(book: Book, next: Partial<Settings>, lines: (next: Partial<Settings>) => string[]): Suggestion | null {
  const keys = (Object.keys(next) as (keyof Settings)[]).filter((k) => !same(next[k], book.settings[k]))
  if (!keys.length) return null
  const pick = (from: Partial<Settings>) => Object.fromEntries(keys.map((k) => [k, from[k]])) as Partial<Settings>
  const said = lines(pick(next))
  return said.length ? { lines: said, book: { ...book, settings: { ...book.settings, ...next } }, mark: { before: { settings: pick(book.settings) }, after: { settings: pick(next) } } } : null
}

// ---- Feel, from the words of the prompt ----------------------------------------

const TIME: [Settings['look']['time'], RegExp][] = [['night', /\b(?:night|midnight|moon\w*|stars?|dark\w*|neon|lantern\w*)\b/i], ['dusk', /\b(?:dusk|sunset|evening|twilight)\b/i], ['dawn', /\b(?:dawn|sunrise|morning)\b/i], ['day', /\b(?:day(?:light)?|noon|sunny|summer)\b/i]]
const AIR: [Settings['look']['weather'], RegExp][] = [['fog', /\b(?:fog\w*|mist\w*|haze|swamp\w*|ghosts?)\b/i], ['rain', /\b(?:rain\w*|storm\w*|thunder\w*)\b/i], ['snow', /\b(?:snow\w*|ice|icy|frozen|frost\w*|winter\w*|norse)\b/i], ['embers', /\b(?:lava|fire|volcan\w*|ember\w*|hell|ash|forge)\b/i], ['clear', /\b(?:clear|desert|beach|space)\b/i]]

/** Light and weather when the prompt names them, and a length that makes scores easy to compare. */
function feelFor(prompt: string, without: readonly Without[] = [], template?: string | null): Partial<Settings> {
  const find = <T>(list: [T, RegExp][]) => list.find(([, re]) => re.test(prompt))?.[0]
  const { time, weather } = lookIn({ time: find(TIME), weather: find(AIR) }, without)
  return { ...((time || weather) && { look: { ...(time && { time }), ...(weather && { weather }) } }), ...(!endsItself(template) && { minutes: 5 }) }
}
const CLOCK = { dawn: 'dawn', day: 'daytime', dusk: 'dusk', night: 'night' } as const
const SKY = { clear: 'a clear sky', fog: 'fog', rain: 'rain', snow: 'snow', embers: 'flying embers' } as const
const FEEL_WORDS = ({ look, minutes }: Partial<Settings>) => [
  ...(look?.time || look?.weather ? [`Always ${[look.time && CLOCK[look.time], look.weather && SKY[look.weather]].filter(Boolean).join(' with ')}, because your prompt says so.`] : []),
  ...(minutes ? [`A run ends after ${minutes} minutes, so everybody has the same time for a high score.`] : []),
]

// ---- Notes, around what the prompt is about --------------------------------------

const NEVER = 'Real brands, real people, blood, or anything a player has to pay for to go on.'
/** The first sentence of the prompt, short enough to stand inside another one. */
function idea(prompt: string): string {
  const first = prompt.trim().split(/(?<=[.!?])\s/)[0]?.replace(/[.!?]+$/, '') ?? ''
  return first.length > 120 ? `${first.slice(0, 117).trimEnd()}...` : first
}
function wishesFor(prompt: string): Partial<Record<MilestoneId, string>> {
  const about = idea(prompt)
  return about ? {
    world: `Somebody who sees one picture of the game should know what it is about: “${about}”. Give the start, the middle and the end a look of their own.`,
    depth: 'Every few minutes something new, and an ending that is bigger than everything before it.',
  } : {}
}
