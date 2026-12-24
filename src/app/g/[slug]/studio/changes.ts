import { diffEconomy, diffPlugins, diffSettings } from '@/lib/rules'
import type { Book } from '@/components/rules/problems'
import type { DialView, Economy, Moment, Plugins, Rule } from '@/lib/types'

// What is different from the game as players have it, in the sentences they will read, sorted by when it counts.

export interface Work extends Book { plugins: Plugins }
export interface Changes { when: string; lines: string[] }
interface Known { symbol: string; moments: Moment[]; dials: DialView[]; /** When the payment of coins from rules ends that runs now. */ payEnds?: number; /** Whether a game can already do this rule. */ works: (r: Rule) => boolean }

/** The parts of an economy in the order diffEconomy goes through them. */
const PARTS = ['money', 'contests', 'rulePay', 'rules', 'tiers', 'groups', 'items'] as const
type EconomyPart = (typeof PARTS)[number]

/** The new economy with one part as it was. */
function without(part: EconomyPart, before: Economy, after: Economy): Economy {
  const { fees, shop, contests, rulePay } = before.treasury
  if (part === 'money') return { ...after, treasury: { ...after.treasury, fees, shop } }
  if (part === 'contests') return { ...after, treasury: { ...after.treasury, contests } }
  if (part === 'rulePay') return { ...after, treasury: { ...after.treasury, rulePay } }
  return { ...after, [part]: before[part] }
}

/** The sentences for each part. A sentence can name something that is gone, so they are all made from both sides at once and then dealt out. */
function byPart(before: Economy, after: Economy, g: Known): Record<EconomyPart, string[]> {
  const all = diffEconomy(before, after, g)
  let at = 0
  return Object.fromEntries(PARTS.map((p) => {
    const n = diffEconomy(without(p, before, after), after, g).length
    return [p, all.slice(at, at += n)]
  })) as Record<EconomyPart, string[]>
}

const NEXT_BUILD = /^(?:The AI has (?:a new wish|new words)|The wish for|The creator changed the list|The list of things)/
/** A contest that does not wait for the next midnight. */
const AT_ONCE = /^New contest, “.*?”, from now on\. /
/** The payment that runs keeps its plan. */
const NEXT_PAYMENT = /^(From the next payment, at .*? UTC): /
const NEWS = /^(?:News from the creator|The creator took the news)/

export function changesOf(before: Work, after: Work, g: Known): Changes[] {
  const e = byPart(before.economy, after.economy, g)
  const waits = (r: Rule) => r.on && !g.works(r)
  const old = new Map(before.economy.rules.map((r) => [r.id, JSON.stringify(r)]))
  const waiting = after.economy.rules.filter((r) => waits(r) && old.get(r.id) !== JSON.stringify(r))
  const waitingLines = new Set(waiting.length ? diffEconomy({ ...after.economy, rules: before.economy.rules.filter((r) => waiting.some((w) => w.id === r.id)) }, { ...after.economy, rules: waiting }, g) : [])
  const settings = diffSettings(before.settings, after.settings, g.dials)
  const packs = diffPlugins(before.plugins, after.plugins)
  return [
    { when: 'Right away', lines: [...e.contests.filter((x) => AT_ONCE.test(x)), ...e.rulePay.filter((x) => !NEXT_PAYMENT.test(x)), ...e.rules.filter((x) => !waitingLines.has(x)), ...e.tiers, ...e.groups, ...e.items, ...settings.filter((x) => NEWS.test(x)), ...packs.filter((x) => !NEXT_BUILD.test(x))] },
    ...e.rulePay.filter((x) => NEXT_PAYMENT.test(x)).map((x) => ({ when: NEXT_PAYMENT.exec(x)![1]!, lines: [x.replace(NEXT_PAYMENT, '')] })),
    { when: 'From the next trade and the next purchase', lines: e.money },
    { when: 'From the next round', lines: e.contests.filter((x) => !AT_ONCE.test(x)) },
    { when: 'The next time somebody opens the game', lines: settings.filter((x) => !NEWS.test(x) && !NEXT_BUILD.test(x)) },
    { when: 'With the next build of the AI', lines: [...waitingLines, ...settings.filter((x) => NEXT_BUILD.test(x)), ...packs.filter((x) => NEXT_BUILD.test(x))] },
  ].filter((c) => c.lines.length)
}
