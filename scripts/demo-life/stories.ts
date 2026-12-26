import { blankEconomy } from '../../src/lib/rules'
import type { Contest, CupInput, Economy, Item, MilestoneId, Rule, Settings, Tier } from '../../src/lib/types'

// What happened to each demo game in its first days, as data. demo-life.ts plays it back
// through the site's own functions. A page has to look right for all of them: a coin that
// bonded, one that nobody has traded yet, a build that failed.

const HOUR = 3_600_000
const DAY = 24 * HOUR

/** How long ago, in hours. */
type Ago = number

export interface Build {
  at: Ago
  /** Hours from start to end. Left out: it is still going. */
  took?: number
  milestone?: MilestoneId
  /** The creator's own request, or null for a fix. */
  request?: string | null
  steps: string[]
  /** Dollars the AI used. */
  cost: number
  notes: string
  /** Why it did not work out. Then there is no new version. */
  failed?: string
  theme?: { time?: 'dawn' | 'day' | 'dusk' | 'night'; weather?: 'clear' | 'fog' | 'rain' | 'snow' | 'embers' }
}

export interface Story {
  slug: string
  /** Days since the launch. */
  days: number
  /** drift: which way the price wants to go, from -1 to 1. size: a usual trade in SOL. last: the exact hours of the trades instead of a number. */
  trades: { n: number; drift: number; size: number } | { last: Ago[]; size: number }
  /** Small trades by strangers between them, see crowd.ts. */
  crowd?: number
  players: number
  /** Runs over the whole time. */
  runs: number
  /** Points per second of a good player. */
  pace: number
  rulebook?: { at: Ago; economy: Partial<Economy> }[]
  settings?: { at: Ago; set: Partial<Settings> }[]
  events?: { at: Ago; starts: Ago; hours: number; event: Partial<CupInput> & { name: string } }[]
  /** How many players buy something from the shop. */
  buyers?: number
  builds?: Build[]
  bugs?: { at: Ago; text: string; by: number }[]
}

const perks = blankEconomy().tiers[0]!.perks
const tier = (id: string, name: string, minHold: number, more: Partial<Tier['perks']> = {}): Tier => ({ id, name, minHold, perks: { ...perks, ...more } })
const item = (x: Partial<Item> & Pick<Item, 'id' | 'name' | 'description' | 'price' | 'kind' | 'effect'>): Item => x
const rule = (r: Pick<Rule, 'id' | 'when' | 'then'> & Partial<Rule>): Rule => ({ on: true, who: {}, limit: { times: 1, per: 'day' }, ...r })
const contest = (c: Partial<Contest> & Pick<Contest, 'id' | 'name' | 'every' | 'share'>): Contest => ({ measure: 'best', boosts: false, winners: 10, split: 'ladder', minHold: 10_000, minScore: 0, sitOut: 0, ...c })
const event = (e: Partial<CupInput> & { name: string }) => ({ measure: 'best' as const, boosts: false, winners: 5, split: 'ladder' as const, minHold: 10_000, minScore: 0, line: '', share: 50, ...e })
const saving = { share: 10, minHold: 10_000 }

const MOSS: Partial<Economy> = {
  tiers: [tier('everyone', 'Everyone', 0), tier('trader', 'Trader', 100_000, { discount: 10 }), tier('elder', 'Elder', 1_000_000, { scoreMultiplier: 1.2, extraLives: 1, discount: 20, items: ['bark-coat'] })],
  groups: [
    { id: 'regulars', name: 'Regular', who: { kind: 'days', days: 4 }, perks: { ...perks, extraLives: 1 } },
    { id: 'first', name: 'Founder', who: { kind: 'early', first: 25 }, perks: { ...perks, unlocks: ['gold'] } },
  ],
  items: [
    item({ id: 'whetstone', name: 'Whetstone', description: 'Sharpens the axe for good.', price: 240_000, kind: 'unlock', effect: { key: 'damage', value: 1.25 } }),
    item({ id: 'second-wind', name: 'Second wind', description: 'Get up once more in your next run.', price: 20_000, usd: 0.15, kind: 'consumable', effect: { key: 'lives', value: 1 } }),
    item({ id: 'bark-coat', name: 'Bark coat', description: 'A coat grown on the oldest tree of the market.', price: 180_000, kind: 'cosmetic', effect: { key: 'skin', value: 2 } }),
    item({ id: 'storm-mantle', name: 'Storm mantle', description: 'Only forty were ever made.', price: 420_000, stock: 40, kind: 'cosmetic', effect: { key: 'skin', value: 5 } }),
    item({ id: 'runner-boots', name: 'Runner boots', description: 'Light on snow. For people who stay a while.', price: 300_000, tier: 'trader', kind: 'unlock', effect: { key: 'speed', value: 1.1 } }),
  ],
  rules: [
    rule({ id: 'golem', when: { on: 'moment', key: 'golem-beaten', nth: 1 }, who: { tier: 'trader' }, then: [{ do: 'coins', coins: 4_000 }, { do: 'say', text: 'The market owes you.' }] }),
    rule({ id: 'winter', when: { on: 'moment', key: 'winter', nth: 1 }, then: [{ do: 'heal', percent: 50 }, { do: 'look', weather: 'embers' }], limit: { times: 3, per: 'run' } }),
    rule({ id: 'streak', when: { on: 'streak', days: 3 }, then: [{ do: 'badge', name: 'Moss regular' }], limit: { times: 1, per: 'ever' } }),
    rule({ id: 'parry', when: { on: 'moment', key: 'parry', nth: 5 }, who: { group: 'regulars' }, then: [{ do: 'boost', what: 'damage', times: 1.5, seconds: 20 }], limit: { times: 5, per: 'run' } }),
    rule({ id: 'lantern', when: { on: 'words', text: 'somebody beats a pack of enemies without using the axe' }, then: [{ do: 'words', text: 'every lantern on the market lights up and the traders cheer' }], limit: { times: 1, per: 'run' } }),
  ],
  treasury: {
    fees: { prizes: 50, events: 25, build: 15, burn: 10 }, shop: { prizes: 60, events: 0, burn: 40 },
    contests: [contest({ id: 'day', name: 'Best of the day', every: 'day', share: 12 }), contest({ id: 'week', name: 'The long hunt', every: 'week', share: 30, measure: 'total', winners: 20, sitOut: 1 })],
    rulePay: saving,
  },
}

export const STORIES: Story[] = [
  {
    slug: 'frost-oath', days: 12, trades: { n: 900, drift: 0.3, size: 0.6 }, crowd: 7000, players: 34, runs: 260, pace: 60, buyers: 14,
    rulebook: [{ at: 285, economy: {
      tiers: [tier('everyone', 'Everyone', 0), tier('sworn', 'Sworn', 250_000, { scoreMultiplier: 1.1 }), tier('oathkeeper', 'Oathkeeper', 2_000_000, { scoreMultiplier: 1.25, extraLives: 1 })],
      items: [
        item({ id: 'runed-edge', name: 'Runed edge', description: 'Hits harder until the end of time.', price: 350_000, kind: 'unlock', effect: { key: 'damage', value: 1.2 } }),
        item({ id: 'wolf-cloak', name: 'Wolf cloak', description: 'Looks only. Warm, though.', price: 90_000, kind: 'cosmetic', effect: { key: 'skin', value: 3 } }),
      ],
      treasury: { fees: { prizes: 80, events: 0, build: 0, burn: 20 }, shop: { prizes: 100, events: 0, burn: 0 }, contests: [contest({ id: 'week', name: 'Oath of the week', every: 'week', share: 35, winners: 5, split: 'steep' })], rulePay: { ...saving, share: 0 } },
    } }],
    builds: [
      { at: 280, took: 0.5, milestone: 'playable', cost: 0.9, steps: ['Reading the game and the prompt.', 'Giving the axe its own weight.'], notes: 'The axe is heavier, the hall is colder and the first court is easier to read.' },
      { at: 262, took: 1.4, milestone: 'core', cost: 7.4, steps: ['Planning the oath: three promises you pick at the gate.', 'Building the gate and the first promise.', 'Playing it through in a real browser.'], notes: 'Swear an oath at the gate. Each one makes the run harder and is worth more.' },
      { at: 214, took: 2.6, milestone: 'world', cost: 17.2, theme: { time: 'night', weather: 'snow' }, steps: ['Laying out the frozen hall.', 'Lighting it with braziers.', 'Checking the speed on a slow phone.'], notes: 'A frozen hall with braziers that light up as you win ground.' },
      { at: 170, took: 1.2, milestone: 'economy', cost: 9.8, steps: ['Wiring the shop and the tiers.', 'Showing prices in the coin.'], notes: 'The shop opens at every fire, and Oathkeepers start with a spare life.' },
      { at: 120, took: 2.2, milestone: 'depth', cost: 21.5, theme: { time: 'dusk', weather: 'fog' }, steps: ['A second golem that learns.', 'Two new courts.', 'A finale on the ice.'], notes: 'Two new courts and a finale on the ice.' },
      { at: 60, took: 1.8, milestone: 'polish', cost: 15.1, theme: { time: 'dawn', weather: 'snow' }, steps: ['Sound for every surface.', 'Touch controls with bigger targets.'], notes: 'Better sound, bigger touch buttons and a calmer camera.' },
    ],
    bugs: [{ at: 118, text: 'The golem stood still after the second phase', by: 4 }],
  },
  {
    slug: 'moss-market', days: 9, trades: { n: 1300, drift: 0.1, size: 0.3 }, crowd: 7500, players: 40, runs: 420, pace: 70, buyers: 22,
    rulebook: [
      { at: 212, economy: { ...MOSS, groups: [], rules: MOSS.rules!.slice(1, 3), items: MOSS.items!.slice(0, 3), tiers: [MOSS.tiers![0]!, MOSS.tiers![1]!, { ...MOSS.tiers![2]!, perks: { ...MOSS.tiers![2]!.perks, items: [] } }] } },
      { at: 122, economy: { ...MOSS, rules: MOSS.rules!.slice(0, 4) } },
      { at: 5, economy: MOSS },
    ],
    settings: [
      { at: 100, set: { dials: { golemHealth: 3000 }, news: 'The golem got a little tougher. Tell me if it is too much.' } },
      { at: 6, set: { news: 'Axe only weekend is on. The best five share the event pot.' } },
    ],
    events: [
      { at: 150, starts: 108, hours: 30, event: event({ name: 'First frost', line: 'It snows, and everything is a little faster.', twist: { dials: { enemySpeed: 1.2 }, look: { weather: 'snow', time: 'night' } } }) },
      { at: 30, starts: 20, hours: 47, event: event({ name: 'Axe only weekend', line: 'Your axe hits much harder. So do they.', share: 40, twist: { dials: { axePower: 1.6, enemyDamage: 1.5 }, look: { time: 'dusk', weather: 'embers' } } }) },
      { at: 4, starts: -78, hours: 24, event: event({ name: 'Night of the golem', line: 'One golem, more health than ever, five winners.', share: 50, twist: { dials: { golemHealth: 3800 }, look: { time: 'night' } } }) },
    ],
    builds: [
      { at: 210, took: 0.4, milestone: 'playable', cost: 0.8, steps: ['Reading the game and the prompt.', 'Hanging lanterns over the first court.'], notes: 'Lanterns over the first court, and moss that grows back where you fought.' },
      { at: 186, took: 1.6, milestone: 'core', cost: 8.1, steps: ['Building the market: every court ends with a trader.', 'Testing parries against three enemies at once.'], notes: 'Every court ends at a trader. Parries now open the shield of the next enemy too.' },
      { at: 140, took: 2.8, milestone: 'world', cost: 18.6, theme: { time: 'dusk', weather: 'fog' }, steps: ['Growing the market street.', 'Moss, stalls and hanging cloth.', 'Looking at every court in a real browser.'], notes: 'The market street is there: stalls, hanging cloth and moss on everything.' },
      { at: 96, took: 0.3, request: null, cost: 0.4, steps: ['Reading the reports.', 'Found it: the door opened before the trader was ready.'], notes: 'Fixed: the door of the third court could stay shut.' },
      { at: 70, took: 1.1, milestone: 'economy', cost: 11.2, theme: { time: 'dusk', weather: 'embers' }, steps: ['Putting the shop at the traders.', 'Wiring four of your rules.'], notes: 'Traders sell your items. The rules for golems, winters, parries and streaks work.' },
      { at: 26, took: 0.7, request: 'Make the traders say something when you walk by, and let them react when you wear the storm mantle.', cost: 1.9, steps: ['Writing lines for six traders.'], notes: 'Traders greet you, and they notice the storm mantle.' },
      { at: 1.2, milestone: 'depth', cost: 4.2, steps: ['Planning two new courts and a finale.', 'Building the flooded court.', 'Wiring the rule about the lanterns.', 'Playing it through in a real browser.'], notes: '' },
    ],
    bugs: [{ at: 98, text: 'The door of the third court stays shut', by: 5 }, { at: 3, text: 'The trader walks through the well sometimes', by: 2 }],
  },
  {
    slug: 'hollow-quarter', days: 6, trades: { n: 210, drift: 0.28, size: 0.35 }, crowd: 2600, players: 18, runs: 120, pace: 60, buyers: 5,
    rulebook: [{ at: 140, economy: {
      tiers: [tier('everyone', 'Everyone', 0), tier('squad', 'Squad', 150_000, { scoreMultiplier: 1.1 }), tier('old-hand', 'Old hand', 1_500_000, { scoreMultiplier: 1.25, extraLives: 1, unlocks: ['gold'] })],
      items: [
        item({ id: 'match-barrel', name: 'Match barrel', description: 'Every gun does a quarter more damage, for good.', price: 220_000, kind: 'unlock', effect: { key: 'damage', value: 1.25 } }),
        item({ id: 'plated-vest', name: 'Plated vest', description: 'Start every run with 25 more health.', price: 160_000, kind: 'unlock', effect: { key: 'health', value: 25 } }),
        item({ id: 'field-dressing', name: 'Field dressing', description: 'Get back up once more. Works at once when you buy it in a run.', price: 15_000, kind: 'consumable', effect: { key: 'lives', value: 1 } }),
        item({ id: 'winter-paint', name: 'Winter paint', description: 'Looks only. White paint for your guns.', price: 60_000, kind: 'cosmetic', effect: { key: 'skin', value: 5 } }),
      ],
      rules: [
        rule({ id: 'house', when: { on: 'moment', key: 'house-cleared', nth: 1 }, then: [{ do: 'heal', percent: 100 }, { do: 'say', text: 'The house is clear. Take a breath.' }], limit: { times: 1, per: 'run' } }),
        rule({ id: 'counter', when: { on: 'moment', key: 'counter-attack', nth: 1 }, then: [{ do: 'boost', what: 'damage', times: 1.4, seconds: 25 }], limit: { times: 2, per: 'run' } }),
        rule({ id: 'gunner', when: { on: 'moment', key: 'boss-beaten', nth: 1 }, then: [{ do: 'coins', coins: 2_500 }], limit: { times: 1, per: 'day' } }),
        rule({ id: 'heads', when: { on: 'moment', key: 'headshot', nth: 25 }, then: [{ do: 'badge', name: 'Steady hand' }], limit: { times: 1, per: 'ever' } }),
      ],
      treasury: { fees: { prizes: 60, events: 0, build: 40, burn: 0 }, shop: { prizes: 100, events: 0, burn: 0 }, contests: [contest({ id: 'week', name: 'Best operation of the week', every: 'week', share: 30, winners: 3 })], rulePay: saving },
    } }],
    settings: [{ at: 40, set: { dials: { grenades: 4 }, news: 'One more grenade for everybody since this morning. The house is still the hard part.' } }],
    builds: [
      { at: 138, took: 0.6, milestone: 'playable', cost: 0.9, steps: ['Reading the game and the prompt.', 'Walking the street from the tent to the yard.'], notes: 'The first men notice you later, so there is time to look around.' },
      { at: 80, took: 1.6, milestone: 'core', cost: 8.4, steps: ['Planning a second way into the house.', 'Playing the counter attack three times in a real browser.'], notes: 'The counter attack comes from two sides now, and the gunner arrives last.' },
      { at: 0.6, milestone: 'world', cost: 2.8, steps: ['Drawing the way back at night.', 'Checking that every goal can be reached.'], notes: '' },
    ],
    bugs: [{ at: 30, text: 'A soldier stood in the doorway of the house and did not move', by: 3 }],
  },
  {
    slug: 'drift-harbour', days: 5, trades: { n: 95, drift: 0.24, size: 0.3 }, crowd: 1000, players: 14, runs: 90, pace: 40, buyers: 3,
    rulebook: [{ at: 110, economy: {
      tiers: [tier('everyone', 'Everyone', 0), tier('crew', 'Crew', 200_000, { unlocks: ['gold'] })],
      items: [item({ id: 'harbour-paint', name: 'Harbour paint', description: 'A deep blue coat for your kart.', price: 60_000, kind: 'cosmetic', effect: { key: 'skin', value: 4 } })],
      rules: [rule({ id: 'overtake', when: { on: 'moment', key: 'overtake', nth: 3 }, then: [{ do: 'boost', what: 'speed', times: 1.2, seconds: 5 }], limit: { times: 5, per: 'run' } })],
      treasury: { fees: { prizes: 0, events: 100, build: 0, burn: 0 }, shop: { prizes: 0, events: 100, burn: 0 }, contests: [], rulePay: saving },
    } }],
    settings: [{ at: 20, set: { news: 'Night race tomorrow, five hours along the water. Eight drivers win.' } }],
    events: [{ at: 20, starts: -22, hours: 5, event: event({ name: 'Night race', line: 'Lights out along the water. Top speed is up.', winners: 8, twist: { dials: { topSpeed: 40 }, look: { time: 'night', weather: 'clear' } } }) }],
    builds: [{ at: 100, took: 0.6, milestone: 'playable', cost: 0.8, theme: { time: 'dusk' }, steps: ['Reading the game and the prompt.', 'Moving the track to the water.'], notes: 'The track runs along the harbour now, and drifting charges a little faster.' }],
  },
  {
    slug: 'copper-cup', days: 3.5, trades: { n: 88, drift: 0.23, size: 0.3 }, crowd: 900, players: 12, runs: 76, pace: 30, buyers: 3,
    rulebook: [{ at: 80, economy: {
      tiers: [tier('everyone', 'Everyone', 0), tier('squad', 'Squad', 150_000, { scoreMultiplier: 1.1, unlocks: ['gold'] })],
      items: [
        item({ id: 'big-tank', name: 'Big tank', description: 'Your car holds 40 more boost.', price: 90_000, kind: 'unlock', effect: { key: 'health', value: 40 } }),
        item({ id: 'one-more-try', name: 'One more try', description: 'Play a lost match again in your next cup.', price: 20_000, kind: 'consumable', effect: { key: 'lives', value: 1 } }),
      ],
      rules: [rule({ id: 'three-goals', when: { on: 'moment', key: 'hat-trick', nth: 1 }, then: [{ do: 'points', points: 1000 }, { do: 'say', text: 'Three goals in one match.' }], limit: { times: 1, per: 'day' } })],
      treasury: { fees: { prizes: 60, events: 0, build: 40, burn: 0 }, shop: { prizes: 100, events: 0, burn: 0 }, contests: [contest({ id: 'day', name: 'Best cup of the day', every: 'day', share: 15, winners: 3 })], rulePay: saving },
    } }],
    settings: [{ at: 24, set: { dials: { gravity: 0.8 }, news: 'A little less gravity from today. Your jumps carry further.' } }],
    builds: [{ at: 72, took: 0.6, milestone: 'playable', cost: 0.9, steps: ['Reading the game and the prompt.', 'Painting the two ends copper and green.'], notes: 'Copper cars against green ones, and the boost fields fill a little sooner.' }],
  },
  {
    slug: 'five-lamps', days: 2.5, trades: { n: 82, drift: 0.23, size: 0.3 }, crowd: 850, players: 12, runs: 70, pace: 30, buyers: 3,
    rulebook: [{ at: 56, economy: {
      tiers: [tier('everyone', 'Everyone', 0), tier('bench', 'The bench', 150_000, { scoreMultiplier: 1.1, unlocks: ['gold'] })],
      items: [
        item({ id: 'light-boots', name: 'Light boots', description: 'Your side runs 8% faster.', price: 95_000, kind: 'unlock', effect: { key: 'speed', value: 1.08 } }),
        item({ id: 'second-leg', name: 'Second leg', description: 'Play a lost match again in your next cup.', price: 20_000, kind: 'consumable', effect: { key: 'lives', value: 1 } }),
      ],
      rules: [rule({ id: 'from-far', when: { on: 'moment', key: 'far-goal', nth: 1 }, then: [{ do: 'points', points: 800 }, { do: 'say', text: 'That one came from far away.' }], limit: { times: 1, per: 'day' } })],
      treasury: { fees: { prizes: 60, events: 0, build: 40, burn: 0 }, shop: { prizes: 100, events: 0, burn: 0 }, contests: [contest({ id: 'day', name: 'Best cup of the day', every: 'day', share: 15, winners: 3 })], rulePay: saving },
    } }],
    settings: [{ at: 18, set: { dials: { shotPower: 1.1 }, news: 'Shots are a little harder from today. The keepers have been told.' } }],
    builds: [{ at: 50, took: 0.6, milestone: 'playable', cost: 0.9, steps: ['Reading the game and the prompt.', 'Giving the home side its amber shirts.'], notes: 'Amber against everybody, and the lamps throw longer shadows.' }],
  },
  {
    slug: 'deep-acre', days: 4.5, trades: { n: 150, drift: 0.22, size: 0.3 }, crowd: 1600, players: 16, runs: 70, pace: 45, buyers: 5,
    rulebook: [{ at: 100, economy: {
      tiers: [tier('everyone', 'Everyone', 0), tier('digger', 'Digger', 150_000, { scoreMultiplier: 1.1 }), tier('keeper', 'Keeper of the fire', 1_500_000, { scoreMultiplier: 1.25, extraLives: 1, unlocks: ['gold'] })],
      items: [
        item({ id: 'steel-edge', name: 'Steel edge', description: 'You dig and hit a fifth faster and harder.', price: 220_000, kind: 'unlock', effect: { key: 'damage', value: 1.2 } }),
        item({ id: 'bedroll', name: 'Bedroll', description: 'One more life in your next run.', price: 18_000, kind: 'consumable', effect: { key: 'lives', value: 1 } }),
        item({ id: 'winter-coat', name: 'Winter coat', description: 'Looks only. It does look warm.', price: 60_000, kind: 'cosmetic', effect: { key: 'skin', value: 5 } }),
      ],
      rules: [
        rule({ id: 'second-fire', when: { on: 'moment', key: 'beacon', nth: 2 }, then: [{ do: 'heal', percent: 100 }, { do: 'say', text: 'Two fires. The land is getting warmer.' }], limit: { times: 1, per: 'run' } }),
        rule({ id: 'last-blow', when: { on: 'moment', key: 'beast-beaten', nth: 1 }, then: [{ do: 'points', points: 5000 }], limit: { times: 1, per: 'day' } }),
      ],
      treasury: { fees: { prizes: 50, events: 0, build: 40, burn: 10 }, shop: { prizes: 100, events: 0, burn: 0 }, contests: [contest({ id: 'week', name: 'Best run of the week', every: 'week', share: 30, winners: 5 })], rulePay: saving },
    } }],
    settings: [{ at: 30, set: { dials: { nightCreatures: 5 }, news: 'The nights got a little busier. Bring torches.' } }],
    builds: [
      { at: 98, took: 0.5, milestone: 'playable', cost: 0.9, steps: ['Reading the game and the prompt.', 'Naming the four lands after your words.'], notes: 'The first pick comes sooner, and the camp has a chest with bread and torches.' },
      { at: 40, took: 1.5, milestone: 'core', cost: 8.2, steps: ['Checking that every ore can be reached with the pick you have.', 'Playing three nights through in a real browser.'], notes: 'Every beacon you light makes you a little stronger for the next land.' },
    ],
    bugs: [{ at: 12, text: 'My hut was gone after the second night', by: 1 }],
  },
  {
    slug: 'cloud-hopper', days: 4, trades: { n: 42, drift: -0.05, size: 0.25 }, crowd: 260, players: 8, runs: 40, pace: 25,
    rulebook: [{ at: 90, economy: { treasury: { fees: { prizes: 40, events: 0, build: 0, burn: 60 }, shop: { prizes: 0, events: 0, burn: 100 }, contests: [contest({ id: 'day', name: 'Highest of the day', every: 'day', share: 15, winners: 3, minHold: 1_000 })], rulePay: { ...saving, share: 0 } } } }],
    builds: [{ at: 60, took: 0.4, milestone: 'playable', cost: 0.7, steps: ['Reading the game and the prompt.'], notes: 'Softer landings and a glider that carries a second longer.' }],
  },
  {
    slug: 'moth-lantern', days: 2, trades: { last: [40, 31, 6], size: 1.4 }, players: 4, runs: 9, pace: 22,
    builds: [{ at: 28, took: 0.4, milestone: 'playable', cost: 0.4, steps: ['Reading the game and the prompt.'], notes: '', failed: 'The moths flew through the ground in the last test.' }],
  },
  {
    slug: 'last-parcel', days: 2.5, trades: { n: 64, drift: 0.26, size: 0.3 }, crowd: 700, players: 11, runs: 58, pace: 110, buyers: 3,
    rulebook: [{ at: 50, economy: {
      rules: [
        rule({ id: 'goals', when: { on: 'moment', key: 'goals-done', nth: 1 }, then: [{ do: 'coins', coins: 3_000 }] }),
        rule({ id: 'clean', when: { on: 'moment', key: 'flawless-stretch', nth: 1 }, then: [{ do: 'score', times: 1.5, seconds: 12 }], limit: { times: 6, per: 'run' } }),
        rule({ id: 'close', when: { on: 'moment', key: 'drone-near', nth: 1 }, then: [{ do: 'heal', percent: 30 }, { do: 'say', text: 'Not tonight, drone.' }], limit: { times: 1, per: 'run' } }),
        rule({ id: 'dawn', when: { on: 'moment', key: 'hall-reached', nth: 1 }, then: [{ do: 'look', time: 'dawn', weather: 'fog' }], limit: { times: 1, per: 'run' } }),
        rule({ id: 'courier', when: { on: 'moment', key: 'half-kilometre', nth: 4 }, then: [{ do: 'badge', name: 'Night courier' }], limit: { times: 1, per: 'ever' } }),
      ],
      treasury: { fees: { prizes: 70, events: 0, build: 20, burn: 10 }, shop: { prizes: 80, events: 0, burn: 20 }, contests: [contest({ id: 'day', name: 'Shift of the day', every: 'day', share: 15, winners: 5 })], rulePay: saving },
    } }],
    builds: [{ at: 48, took: 0.6, milestone: 'playable', cost: 0.7, theme: { time: 'dusk', weather: 'rain' }, steps: ['Reading the game and the prompt.', 'Playing the first roof in a real browser.'], notes: 'The shift starts at dusk now, and it rains.' }],
  },
  {
    slug: 'iron-toll', days: 3.5, trades: { n: 120, drift: 0.25, size: 0.3 }, crowd: 1300, players: 15, runs: 64, pace: 50, buyers: 4,
    rulebook: [{ at: 78, economy: {
      tiers: [tier('everyone', 'Everyone', 0), tier('watch', 'Night watch', 150_000, { scoreMultiplier: 1.1 }), tier('warden', 'Warden', 1_500_000, { scoreMultiplier: 1.2, extraLives: 1, unlocks: ['gold'] })],
      items: [
        item({ id: 'barbed-bolts', name: 'Barbed bolts', description: 'Every tower does a fifth more damage.', price: 240_000, kind: 'unlock', effect: { key: 'damage', value: 1.2 } }),
        item({ id: 'spare-gate', name: 'Spare gate', description: 'When the gate falls, a new one stands, once in your next run.', price: 18_000, kind: 'consumable', effect: { key: 'lives', value: 1 } }),
        item({ id: 'red-banners', name: 'Red banners', description: 'Looks only. Every tower flies your color.', price: 70_000, kind: 'cosmetic', effect: { key: 'skin', value: 2 } }),
      ],
      rules: [
        rule({ id: 'gate-low', when: { on: 'moment', key: 'gate-low', nth: 1 }, then: [{ do: 'heal', percent: 40 }, { do: 'say', text: 'The masons are here. Hold the road.' }], limit: { times: 1, per: 'run' } }),
        rule({ id: 'boss', when: { on: 'moment', key: 'boss-beaten', nth: 1 }, then: [{ do: 'boost', what: 'speed', times: 1.5, seconds: 20 }], limit: { times: 5, per: 'run' } }),
        rule({ id: 'ten-waves', when: { on: 'moment', key: 'wave-beaten', nth: 10 }, then: [{ do: 'coins', coins: 2_500 }], limit: { times: 1, per: 'day' } }),
      ],
      treasury: { fees: { prizes: 60, events: 0, build: 30, burn: 10 }, shop: { prizes: 100, events: 0, burn: 0 }, contests: [contest({ id: 'day', name: 'Best toll of the day', every: 'day', share: 15, winners: 5 })], rulePay: saving },
    } }],
    settings: [{ at: 26, set: { dials: { foeNumber: 1.2 }, news: 'More guests on the road since this morning. Build early.' } }],
    builds: [{ at: 76, took: 0.6, milestone: 'playable', cost: 0.9, theme: { time: 'dawn', weather: 'fog' }, steps: ['Reading the game and the prompt.', 'Playing the first ten waves in a real browser.'], notes: 'The horn is louder, the first wave is easier to read, and fog lies in the valley.' }],
  },
  {
    slug: 'tallow-house', days: 2.8, trades: { n: 70, drift: 0.24, size: 0.3 }, crowd: 800, players: 12, runs: 48, pace: 40, buyers: 3,
    rulebook: [{ at: 60, economy: {
      tiers: [tier('everyone', 'Everyone', 0), tier('regular', 'Regular', 120_000, { extraLives: 1 }), tier('host', 'Host', 1_200_000, { scoreMultiplier: 1.2, extraLives: 1, unlocks: ['gold'] })],
      items: [
        item({ id: 'long-wick', name: 'Long wick', description: 'Start every duel with 20 more health.', price: 200_000, kind: 'unlock', effect: { key: 'health', value: 20 } }),
        item({ id: 'blue-backs', name: 'Blue backs', description: 'Looks only. New backs for your cards.', price: 50_000, kind: 'cosmetic', effect: { key: 'skin', value: 2 } }),
      ],
      rules: [
        rule({ id: 'quick', when: { on: 'moment', key: 'quick-win', nth: 1 }, then: [{ do: 'score', times: 1.5, seconds: 60 }], limit: { times: 3, per: 'run' } }),
        rule({ id: 'dawn', when: { on: 'moment', key: 'duel-won', nth: 4 }, then: [{ do: 'heal', percent: 25 }, { do: 'look', time: 'dawn' }], limit: { times: 1, per: 'run' } }),
        rule({ id: 'last', when: { on: 'moment', key: 'last-rival', nth: 1 }, then: [{ do: 'badge', name: 'Last one at the table' }], limit: { times: 1, per: 'ever' } }),
      ],
      treasury: { fees: { prizes: 70, events: 0, build: 30, burn: 0 }, shop: { prizes: 60, events: 0, burn: 40 }, contests: [contest({ id: 'week', name: 'Six in one night', every: 'week', share: 30, winners: 5 })], rulePay: saving },
    } }],
    builds: [{ at: 58, took: 0.5, milestone: 'playable', cost: 0.8, steps: ['Reading the game and the prompt.', 'Giving the six strangers their names.'], notes: 'The strangers talk more, and the first duel explains itself.' }],
  },
  {
    slug: 'carat-row', days: 3.2, trades: { n: 96, drift: 0.24, size: 0.3 }, crowd: 1000, players: 14, runs: 72, pace: 480, buyers: 4,
    rulebook: [{ at: 70, economy: {
      tiers: [tier('everyone', 'Everyone', 0), tier('apprentice', 'Apprentice', 120_000, { scoreMultiplier: 1.1 }), tier('master', 'Master', 1_200_000, { scoreMultiplier: 1.2, extraLives: 1, unlocks: ['gold'] })],
      items: [
        item({ id: 'fine-chisel', name: 'Fine chisel', description: 'Special stones pay a fifth more and break two layers.', price: 230_000, kind: 'unlock', effect: { key: 'damage', value: 1.2 } }),
        item({ id: 'second-tray', name: 'Second tray', description: 'Out of moves? Go on once more in your next run.', price: 16_000, kind: 'consumable', effect: { key: 'lives', value: 1 } }),
        item({ id: 'smoke-cut', name: 'Smoke cut', description: 'Looks only. Every stone in another colour.', price: 65_000, kind: 'cosmetic', effect: { key: 'skin', value: 3 } }),
      ],
      rules: [
        rule({ id: 'chain', when: { on: 'moment', key: 'chain-reaction', nth: 3 }, then: [{ do: 'boost', what: 'damage', times: 1.5, seconds: 20 }, { do: 'say', text: 'Steady hands.' }], limit: { times: 5, per: 'run' } }),
        rule({ id: 'three-orders', when: { on: 'moment', key: 'tray-done', nth: 3 }, then: [{ do: 'coins', coins: 2_000 }], limit: { times: 1, per: 'day' } }),
        rule({ id: 'close-call', when: { on: 'moment', key: 'last-move', nth: 1 }, then: [{ do: 'life', lives: 1 }, { do: 'badge', name: 'Down to the last move' }], limit: { times: 1, per: 'day' } }),
      ],
      treasury: { fees: { prizes: 60, events: 0, build: 30, burn: 10 }, shop: { prizes: 70, events: 0, burn: 30 }, contests: [contest({ id: 'day', name: 'Best bench of the day', every: 'day', share: 15, winners: 5 })], rulePay: saving },
    } }],
    settings: [{ at: 22, set: { dials: { spareMoves: 7 }, news: 'A spare tray gives seven moves now instead of five.' } }],
    builds: [{ at: 68, took: 0.5, milestone: 'playable', cost: 0.8, steps: ['Reading the game and the prompt.', 'Playing the first five trays in a real browser.'], notes: 'The first orders explain themselves, and the lamp is a little warmer.' }],
  },
  { slug: 'tin-comet', days: 1, trades: { last: [9], size: 0.6 }, players: 2, runs: 3, pace: 20 },
  { slug: 'paper-harbour', days: 0.05, trades: { last: [], size: 0 }, players: 0, runs: 0, pace: 20 },
  // The site's own coin. It is not the biggest one here, so a list shows whether it is pinned.
  {
    slug: 'ploot', days: 3.5, trades: { n: 38, drift: 0.15, size: 0.3 }, crowd: 700, players: 9, runs: 34, pace: 25,
    rulebook: [{ at: 80, economy: { treasury: { fees: { prizes: 100, events: 0, build: 0, burn: 0 }, shop: { prizes: 100, events: 0, burn: 0 }, contests: [contest({ id: 'day', name: 'Best of the day', every: 'day', share: 15, winners: 3, minHold: 1_000 })], rulePay: { ...saving, share: 0 } } } }],
    builds: [{ at: 50, took: 0.4, milestone: 'playable', cost: 0.7, steps: ['Reading the game and the prompt.'], notes: 'The first gaps are easier, and coins show the way.' }],
  },
]

export { DAY, HOUR }
