import { blankEconomy, describeLimit, describeThen, describeWhen, describeWho, type Terms } from '@/lib/rules'
import { ruleSchema, type Rule } from '@/lib/types'

// A pretend rulebook to show what a creator can write. The options are real rules: the same check
// that a saved rule goes through decides which of them fit together.

export type Part = 'when' | 'who' | 'then' | 'limit'
export const PARTS: Part[] = ['when', 'who', 'then', 'limit']
/** Which option stands at each part. */
export type Picked = Record<Part, number>

const everyone = blankEconomy().tiers[0]!
const none = { scoreMultiplier: 1, extraLives: 0, discount: 0, unlocks: [], items: [] }
/** The game the sentences are about. It is the same lamp oil game as the sample shop. */
export const SAMPLE_TERMS: Terms = {
  symbol: 'LAMP',
  economy: {
    items: [{ id: 'moth-jacket', name: 'Moth jacket', description: '', price: 750_000, kind: 'cosmetic', effect: { key: 'skin', value: 1 } }],
    tiers: [everyone, { id: 'keeper', name: 'Keeper', minHold: 250_000, perks: none }],
    groups: [
      { id: 'veteran', name: 'Veteran', who: { kind: 'days', days: 10 }, perks: none },
      { id: 'champion', name: 'Champion', who: { kind: 'won', times: 1 }, perks: none },
    ],
  },
  moments: [
    { key: 'boss', label: 'A boss is beaten' },
    { key: 'headshot', label: 'an enemy falls to a headshot' },
  ],
}

export const OPTIONS = {
  when: [
    { on: 'moment', key: 'boss', nth: 1 },
    { on: 'seconds', seconds: 300 },
    { on: 'moment', key: 'headshot', nth: 10 },
    { on: 'streak', days: 7 },
    { on: 'score', points: 25_000 },
    { on: 'words', text: 'somebody finds the lantern under the bridge' },
  ],
  who: [{}, { group: 'veteran' }, { tier: 'keeper' }, { group: 'champion' }],
  then: [
    { do: 'coins', coins: 500 },
    { do: 'boost', what: 'speed', times: 1.5, seconds: 20 },
    { do: 'look', time: 'night', weather: 'fog' },
    { do: 'badge', name: 'Lamplighter' },
    { do: 'item', item: 'moth-jacket' },
    { do: 'words', text: 'a storm rolls in and the moths go wild' },
    { do: 'life', lives: 1 },
  ],
  limit: [{ times: 1, per: 'day' }, { times: 1, per: 'run' }, { times: 3, per: 'day' }, { times: 1, per: 'ever' }],
} as const satisfies { when: Rule['when'][]; who: Rule['who'][]; then: Rule['then']; limit: Rule['limit'][] }

/** Null when these parts do not fit together, for example a longer life on a day without a run. */
export function ruleAt(p: Picked): Rule | null {
  const read = ruleSchema.safeParse({ id: 'sample', when: OPTIONS.when[p.when], who: OPTIONS.who[p.who], then: [OPTIONS.then[p.then]], limit: OPTIONS.limit[p.limit] })
  // A limit that goes without saying would leave a hole where that part stands.
  return read.success && describeLimit(read.data) ? read.data : null
}

/** Puts an option in. What does not fit it moves to the nearest option that does, the chosen part never. */
export function put(from: Picked, part: Part, at: number): Picked {
  const want = { ...from, [part]: at }
  if (ruleAt(want)) return want
  const rest = PARTS.filter((x) => x !== part && x !== 'who').reverse()
  const steps = (x: Part) => OPTIONS[x].map((_, i) => (from[x] + i) % OPTIONS[x].length)
  for (const first of rest) for (const i of steps(first)) if (ruleAt({ ...want, [first]: i })) return { ...want, [first]: i }
  for (const i of steps(rest[0]!)) for (const j of steps(rest[1]!)) {
    const both = { ...want, [rest[0]!]: i, [rest[1]!]: j }
    if (ruleAt(both)) return both
  }
  return from
}
export const next = (from: Picked, part: Part) => put(from, part, (from[part] + 1) % OPTIONS[part].length)

/** The sentence in the pieces that can be tapped. */
export function pieces(rule: Rule, g: Terms = SAMPLE_TERMS): Record<Part, string> {
  const who = describeWho(rule.who, g)
  const does = rule.then.map((t) => describeThen(t, g))
  return {
    when: `${describeWhen(rule.when, g, rule.limit)},`,
    who: does[0]!.get ? (who === 'everyone' ? 'the player gets' : `${who} get`) : `for ${who},`,
    then: `${does.map((d) => d.text).join(' and ')},`,
    limit: `${describeLimit(rule)}.`,
  }
}

/** One option on its own, for a list to choose from. */
export function optionText(part: Part, i: number, g: Terms = SAMPLE_TERMS): string {
  const text = part === 'when' ? describeWhen(OPTIONS.when[i]!, g) : part === 'who' ? describeWho(OPTIONS.who[i]!, g)
    : part === 'then' ? describeThen(OPTIONS.then[i]!, g).text : describeLimit({ limit: OPTIONS.limit[i]!, when: { on: 'score', points: 1 } })
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** Words of the creator are something the AI has to build first. Everything else works at once. */
/** When a rule begins to do something. */
export const worksWhen = (r: Rule) => (needsAi(r) ? 'In your own words, so the AI adds it to the game.' : r.then.some((t) => t.do === 'coins') ? 'Works without the AI, as soon as the first version is built.' : 'Works the moment you save it.')
export const needsAi = (r: Rule) => r.when.on === 'words' || r.then.some((t) => t.do === 'words')
