import { diffEconomy, diffPlugins, diffSettings } from '@/lib/rules'
import { meetOf, type ManifestMatch } from '@/lib/match'
import type { ManifestRoom } from '@/lib/rooms'
import type { Book } from '@/components/rules/problems'
import type { DialView, Economy, Moment, Plugins, Rule } from '@/lib/types'

// What is different from the game as players have it, in the sentences they will read, sorted by when it counts.

export interface Work extends Book { plugins: Plugins }
export interface Changes { when: string; lines: string[] }
interface Known { symbol: string; moments: Moment[]; dials: DialView[]; /** When the payment of coins from rules ends that runs now. */ payEnds?: number; /** How people can play it together. */ rooms?: readonly ManifestRoom[]; match?: ManifestMatch; /** Whether a game can already do this rule. */ works: (r: Rule) => boolean }

/** The parts of an economy in the order diffEconomy goes through them. */
const PARTS = ['money', 'contests', 'matchPrize', 'rulePay', 'rules', 'tiers', 'groups', 'items'] as const
type EconomyPart = (typeof PARTS)[number]

/** The new economy with one part as it was. */
function without(part: EconomyPart, before: Economy, after: Economy): Economy {
  const { fees, shop, contests, matchPrize, rulePay } = before.treasury
  if (part === 'money') return { ...after, treasury: { ...after.treasury, fees, shop } }
  if (part === 'contests') return { ...after, treasury: { ...after.treasury, contests } }
  if (part === 'matchPrize') return { ...after, treasury: { ...after.treasury, matchPrize } }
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

/** What diffSettings says about playing together. */
const PLAYING = /^(?:From the next match: |People in a lobby can|New way to play |“.*” cannot be played |The game is for one player again)/

export function changesOf(before: Work, after: Work, known: Known): Changes[] {
  const made = { rooms: known.rooms ?? [], match: known.match }, meets = (w: Work) => meetOf(w.settings, made, 'works').ways.length > 0
  const g = { ...known, together: meets(after) }
  const e = byPart(before.economy, after.economy, g)
  const waits = (r: Rule) => r.on && !g.works(r)
  const old = new Map(before.economy.rules.map((r) => [r.id, JSON.stringify(r)]))
  const waiting = after.economy.rules.filter((r) => waits(r) && old.get(r.id) !== JSON.stringify(r))
  const waitingLines = new Set(waiting.length ? diffEconomy({ ...after.economy, rules: before.economy.rules.filter((r) => waiting.some((w) => w.id === r.id)) }, { ...after.economy, rules: waiting }, g) : [])
  const settings = diffSettings(before.settings, after.settings, g.dials, made)
  // Whoever switches it on changes contests that nobody touched, so that is said too.
  const joins = meets(after) && !meets(before) ? after.economy.treasury.contests.filter((c) => !c.counts && before.economy.treasury.contests.some((b) => b.id === c.id)).map((c) => `Matches with others count in “${c.name.trim()}” too.`) : []
  const packs = diffPlugins(before.plugins, after.plugins)
  return [
    { when: 'Right away', lines: [...e.contests.filter((x) => AT_ONCE.test(x)), ...e.rulePay.filter((x) => !NEXT_PAYMENT.test(x)), ...e.rules.filter((x) => !waitingLines.has(x)), ...e.tiers, ...e.groups, ...e.items, ...settings.filter((x) => NEWS.test(x)), ...packs.filter((x) => !NEXT_BUILD.test(x))] },
    ...e.rulePay.filter((x) => NEXT_PAYMENT.test(x)).map((x) => ({ when: NEXT_PAYMENT.exec(x)![1]!, lines: [x.replace(NEXT_PAYMENT, '')] })),
    { when: 'From the next trade and the next purchase', lines: e.money },
    { when: 'From the next match', lines: [...settings.filter((x) => PLAYING.test(x)), ...e.matchPrize] },
    { when: 'From the next round', lines: [...e.contests.filter((x) => !AT_ONCE.test(x)), ...joins] },
    { when: 'The next time somebody opens the game', lines: settings.filter((x) => !NEWS.test(x) && !NEXT_BUILD.test(x) && !PLAYING.test(x)) },
    { when: 'With the next build of the AI', lines: [...waitingLines, ...settings.filter((x) => NEXT_BUILD.test(x)), ...packs.filter((x) => NEXT_BUILD.test(x))] },
  ].filter((c) => c.lines.length)
}
