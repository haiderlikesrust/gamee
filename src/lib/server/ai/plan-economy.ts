import { fitPerks, sellsNothing } from '../../base-limits'
import { TREASURY_PLANS } from '../../rules'
import { EFFECTS, economySchema, type Economy, type Item, type Manifest, type Moment, type Rule, type TemplateId, type Tier } from '../../types'
import { seeded, settingFor } from './flavor'
import { GENRES } from './genres'

// A good start for the tiers, the shop, a few rules and the treasury of a game.
// Only a suggestion: a creator sees it when they ask for ideas, and nothing of it
// is used before they say so.

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/** Which moment of a game fits an idea, the best one first. Every game names its own. */
const BIG = [/^(?:boss|golem|beast|final|king|dragon).*(?:beaten|down|won)$/, /^(?:race-)?won$/, /^(?:match|level|game|floor|run|duel|mission)-(?:won|cleared|done)$/, /^(?:wave|court|camp|house|position|lap|night|day|round|level|floor|puzzle|goal|city|tray)-/]
const SKILL = [/^perfect-/, /^headshot/, /^parry/, /^(?:chain|combo|streak)-/, /^clean-/, /^(?:quick|drift|trick|overtake|close-call|gem-found|four|double)/]
const pick = (moments: readonly Moment[], order: RegExp[], not?: string) => order.flatMap((re) => moments.filter((m) => re.test(m.key) && m.key !== not))[0]?.key

function rulesFor(moments: readonly Moment[], items: Item[]): Rule[] {
  const big = pick(moments, BIG), skill = pick(moments, SKILL, big)
  const gift = items.find((i) => i.kind === 'consumable')
  const rules = [
    { id: 'big-win', when: big ? { on: 'moment', key: big } : { on: 'seconds', seconds: 180 }, then: [{ do: 'coins', coins: 5_000 }], limit: { times: 1, per: 'day' } },
    { id: 'skill', when: skill ? { on: 'moment', key: skill } : { on: 'seconds', seconds: 60 }, then: [{ do: 'score', times: 1.5, seconds: 10 }], limit: { times: skill ? 10 : 1, per: 'run' } },
    { id: 'come-back', when: { on: 'streak', days: 3 }, then: [gift ? { do: 'item', item: gift.id } : { do: 'badge', name: 'Regular' }], limit: { times: 1, per: gift ? 'day' : 'ever' } },
  ]
  return economySchema.shape.rules.parse(rules)
}

/** Everything around the tiers and the shop. `items` and `tiers` come from the words or from a model. */
export const suggested = (sold: Item[], ranks: Tier[], moments: readonly Moment[], /** The game it is for. */ { template, without }: Partial<Pick<Manifest, 'template' | 'without'>> = {}): Economy => { const items = sellsNothing(template) ? [] : sold; return economySchema.parse({
  items, tiers: ranks.map((t) => ({ ...t, perks: fitPerks(t.perks, template, without) })), rules: rulesFor(moments, items),
  groups: [{ id: 'loyal-players', name: 'Loyal players', who: { kind: 'days', days: 5 }, perks: fitPerks({ scoreMultiplier: 1, extraLives: 1, discount: 10, unlocks: [], items: [] }, template, without) }],
  treasury: TREASURY_PLANS.find((p) => p.id === 'players')!.treasury,
}) }

/** Tiers and a shop from the words of the prompt, for this kind of game. */
export function shopFromWords(text: string, genre: TemplateId): { items: Item[]; tiers: Tier[] } {
  const word = seeded(`plan:${genre}:${text}`).pick(settingFor(text).adjectives)
  const { shop, ranks: [second, third, top] } = GENRES[genre]
  return {
    items: economySchema.shape.items.parse(shop.map(([label, description, key, value, price]) => {
      const name = label.replace('{a}', word)
      return { id: slug(name), name, description, price, kind: EFFECTS[key].kind, effect: { key, value } }
    })),
    tiers: economySchema.shape.tiers.parse([
      { id: 'everyone', name: 'Everyone', minHold: 0, perks: {} },
      { id: slug(second), name: second, minHold: 250_000, perks: { scoreMultiplier: 1.1, discount: 5 } },
      { id: slug(third), name: third, minHold: 2_500_000, perks: { scoreMultiplier: 1.25, extraLives: 1, discount: 10 } },
      { id: slug(top), name: top, minHold: 10_000_000, perks: { scoreMultiplier: 1.5, extraLives: 2, discount: 20, unlocks: ['gold'] } },
    ]),
  }
}
