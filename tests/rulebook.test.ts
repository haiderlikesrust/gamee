import { expect, test } from 'vitest'
import { blankEconomy, describeContest, describeGroup, describeItem, describeRule, describeRulePay, describeSplit, describeTier, diffEconomy, diffSettings, readEconomy, TREASURY_PLANS, type Terms } from '../src/lib/rules'
import { economySchema, settingsSchema, type Economy, type Group, type Item, type Rule } from '../src/lib/types'
import { contest, fees, plan, rule, tier } from './kit'

test('a new game has nothing decided for it', () => {
  const e = blankEconomy()
  expect([e.items, e.groups, e.rules, e.treasury.contests]).toEqual([[], [], [], []])
  expect(e.tiers.map((t) => t.name)).toEqual(['Everyone'])
  expect(e.treasury.fees).toEqual({ prizes: 0, events: 100, build: 0, burn: 0 })
})

test('an old game keeps its daily prizes', () => {
  const old = { items: [], tiers: [{ id: 'a', name: 'A', minHold: 0, perks: { scoreMultiplier: 1, extraLives: 0, discount: 0, unlocks: [] } }], rewards: { enabled: true, dailyTreasuryPercent: 3, winners: 7, minHoldToWin: 500 } }
  const e = readEconomy(JSON.stringify(old))
  expect(e.treasury.fees.prizes).toBe(100)
  expect(e.treasury.contests).toMatchObject([{ every: 'day', share: 3, winners: 7, minHold: 500, split: 'ladder', boosts: true }])
  expect(readEconomy(JSON.stringify(e))).toEqual(e)
  expect(readEconomy({ ...old, rewards: { ...old.rewards, enabled: false } }).treasury).toMatchObject({ fees: { events: 100, prizes: 0 }, contests: [] })
})

test('a coin rule cannot be aimed at wallets the creator picked', () => {
  const e = blankEconomy()
  const perks = e.tiers[0]!.perks
  const withGroup = (who: object, then: object) => economySchema.safeParse({
    ...e, groups: [{ id: 'g', name: 'Friends', who, perks }],
    rules: [{ id: 'r', when: { on: 'streak', days: 3 }, who: { group: 'g' }, then: [then], limit: { times: 1, per: 'day' } }],
  }).success
  const picked = { kind: 'wallets', wallets: ['11111111111111111111111111111111'] }
  expect(withGroup(picked, { do: 'coins', coins: 5 })).toBe(false)
  expect(withGroup(picked, { do: 'badge', name: 'Friend' })).toBe(true)
  expect(withGroup({ kind: 'days', days: 5 }, { do: 'coins', coins: 5 })).toBe(true)
})

// ---- Sentences ----------------------------------------------------------------------

const potion: Item = { id: 'potion', name: 'Healing potion', description: '', price: 1200, kind: 'consumable', effect: { key: 'health', value: 1.25 } }
const book: Economy = {
  ...blankEconomy(), items: [potion], tiers: [tier('everyone', 0), tier('veteran', 1000), tier('gold', 50_000)],
  groups: [{ id: 'g', name: 'Regulars', who: { kind: 'days', days: 5 }, perks: tier('x', 0).perks }],
}
const terms: Terms = { symbol: 'MOSS', economy: book, moments: [{ key: 'boss', label: 'A boss is beaten' }, { key: 'lap', label: 'a lap is finished' }] }

test.each<[string, Pick<Rule, 'when' | 'then'> & Partial<Rule>]>([
  ['When a boss is beaten, Veterans and above get up to 500 MOSS, once a day.', { when: { on: 'moment', key: 'boss', nth: 1 }, who: { tier: 'veteran' }, then: [{ do: 'coins', coins: 500 }] }],
  ['Every 3rd time in a run that a lap is finished, the player gets 100 points and 25% more speed for 10 seconds, up to 5 times a run.', { when: { on: 'moment', key: 'lap', nth: 3 }, then: [{ do: 'points', points: 100 }, { do: 'boost', what: 'speed', times: 1.25, seconds: 10 }], limit: { times: 5, per: 'run' } }],
  ['When a run starts, Regulars get an extra life.', { when: { on: 'start' }, who: { group: 'g' }, then: [{ do: 'life', lives: 1 }], limit: { times: 1, per: 'run' } }],
  ['When a run has lasted 2 minutes, it turns to night and it starts to rain, once a run.', { when: { on: 'seconds', seconds: 120 }, then: [{ do: 'look', time: 'night', weather: 'rain' }], limit: { times: 1, per: 'run' } }],
  ['When a run reaches 5,000 points, for players in Gold, the game says “Keep going”, once a day.', { when: { on: 'score', points: 5000 }, who: { tier: 'gold' }, then: [{ do: 'say', text: 'Keep going' }] }],
  ['When somebody has played 7 days in a row, Veterans and above who are also Regulars get the badge “Loyal”, only once.', { when: { on: 'streak', days: 7 }, who: { tier: 'veteran', group: 'g' }, then: [{ do: 'badge', name: 'Loyal' }], limit: { times: 1, per: 'ever' } }],
  ['When somebody buys Healing potion, the player gets double score for 1 minute, once a day.', { when: { on: 'buy', item: 'potion' }, then: [{ do: 'score', times: 2, seconds: 60 }] }],
  ['When somebody opens a card pack, the player gets Healing potion for free, up to 2 times in all.', { when: { on: 'pack' }, then: [{ do: 'item', item: 'potion' }], limit: { times: 2, per: 'ever' } }],
  ['When a duck sits on the finish line, fireworks go off, once a run.', { when: { on: 'words', text: 'When a duck sits on the finish line.' }, then: [{ do: 'words', text: 'Fireworks go off!' }], limit: { times: 1, per: 'run' } }],
  ['When a run ends, the player gets an offer to open a card pack, once a day.', { when: { on: 'end' }, then: [{ do: 'pack' }] }],
])('a rule reads: %s', (sentence, r) => {
  expect(describeRule(rule({ id: 'r', ...r }), terms)).toBe(sentence)
})

test('everything else a player reads', () => {
  expect(describeSplit({ prizes: 70, events: 30, build: 0, burn: 0 }, 'fees')).toBe('70% of the treasury’s fees go to prizes and 30% into the savings for events.')
  expect(describeSplit({ burn: 100 }, 'shop')).toBe('All of the coins from the shop go into buybacks, which take coins out of the supply for good.')
  expect(describeContest(contest({ share: 3, winners: 10, minHold: 1000, sitOut: 1 }), 'MOSS')).toBe('Every day the 10 best players share 3% of the prize pot. The best run of each player counts. First place gets the most. Score boosts from tiers, groups and items do not count. Winners must hold 1,000 MOSS. A winner sits out the next day.')
  expect(describeContest(contest({ every: 'week', share: 30, winners: 1, measure: 'total', boosts: true }), 'MOSS')).toBe('Every week the best player gets 30% of the prize pot. All runs of a player are added up. Score boosts from tiers, groups and items count, but never those of wallets the creator picked by hand.')
  expect(describeTier(tier('veteran', 1000, { scoreMultiplier: 1.2, extraLives: 1, discount: 10, unlocks: ['gold'], items: ['potion'] }), terms)).toMatch(/^Veteran: hold 1,000 MOSS\. 20% more score, an extra life, 10% off in the shop, the .+ and Healing potion for free\.$/)
  expect(describeTier(book.tiers[0]!, terms)).toBe('Everyone: open to everyone. No perks.')
  expect(describeItem({ ...potion, usd: 2, stock: 100, tier: 'veteran', until: Date.UTC(2027, 1, 3) }, terms)).toMatch(/^\$2\.00 in MOSS, 100 in all, until 3 February and only for Veterans and above\. .+ for one run\.$/)
  expect(describeGroup({ who: { kind: 'wallets', wallets: [] } }, terms, 3)).toBe('3 players picked by the creator')
  expect(describeRulePay(plan({ rulePay: { share: 5, minHold: 0 } }), 'MOSS')).toBe('Rules pay 5% of the prize pot a day at most, over all players. If they add up to more, everybody gets the same fraction. No holding is needed.')
})

test('ideas for the treasury are valid, and each says something else', () => {
  for (const p of TREASURY_PLANS) expect(economySchema.parse({ ...blankEconomy(), treasury: p.treasury }).treasury).toEqual(p.treasury)
  expect(new Set(TREASURY_PLANS.map((p) => p.text)).size).toBe(TREASURY_PLANS.length)
})

test('what changed is said in sentences, and nothing is said when nothing changed', () => {
  const g = { symbol: 'MOSS', moments: terms.moments }
  expect(diffEconomy(book, structuredClone(book), g)).toEqual([])
  const boss = rule({ id: 'boss', when: { on: 'moment', key: 'boss', nth: 1 }, then: [{ do: 'coins', coins: 500 }] })
  const picked: Group = { id: 'p', name: 'Testers', who: { kind: 'wallets', wallets: ['a', 'b'] }, perks: tier('x', 0, { discount: 20 }).perks }
  const next: Economy = {
    ...book, items: [{ ...potion, price: 900 }], tiers: [book.tiers[0]!, { ...book.tiers[1]!, name: 'Old hand' }], groups: [picked], rules: [boss],
    treasury: plan({ fees: fees({ prizes: 60, burn: 40 }), contests: [contest({ share: 5, winners: 1 })] }),
  }
  expect(diffEconomy(book, next, g)).toEqual([
    'New plan for what comes in from now on: 60% of the treasury’s fees go to prizes and 40% into buybacks, which take coins out of the supply for good.',
    'New contest, “Best of the day”, from the next round. Every day the best player gets 5% of the prize pot. The best run of each player counts. Score boosts from tiers, groups and items do not count.',
    'New rule: When a boss is beaten, the player gets up to 500 MOSS, once a day.',
    'The tier Gold is gone.', 'The tier Veteran is now called Old hand.',
    'The group Regulars is gone.', 'New group. Testers: 2 players picked by the creator. They get 20% off in the shop.',
    expect.stringMatching(/^Healing potion costs 900 MOSS\. /),
  ])
  expect(diffEconomy(next, { ...next, rules: [{ ...boss, on: false }] }, g)).toEqual(['Rule switched off: When a boss is beaten, the player gets up to 500 MOSS, once a day.'])
  expect(diffEconomy(next, { ...next, rules: [], treasury: { ...next.treasury, contests: [] } }, g)).toEqual(['The contest “Best of the day” ends after its current round.', 'Rule removed: When a boss is beaten, the player gets up to 500 MOSS, once a day.'])

  const before = settingsSchema.parse({})
  const dial = { key: 'speed', label: 'Speed', hint: '', min: 1, max: 3, step: 1, start: 1 }
  expect(diffSettings(before, before, [dial])).toEqual([])
  expect(diffSettings(before, { ...before, dials: { speed: 2 }, look: { weather: 'snow' }, minutes: 5, wishes: { core: 'a secret boss' } }, [dial])).toEqual([
    'Speed is now 2, it was 1.', 'The weather is always snow now.', 'A run ends after 5 minutes now.', expect.stringMatching(/^The AI has a new wish from the creator for the step “.+”\.$/),
  ])
})
