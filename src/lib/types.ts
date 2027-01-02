import { z } from 'zod'
import { briefSchema, fittingBrief } from './brief-shape'
import { buildSchema } from './director'
import { contestProblem, eventNeeds, KEPT_A_DAY, lasting, LIMIT_WINDOW, limitWindow, PAY_HOURS, SHORT, winnersAnHour, type PayHours } from './limits'
import { manifestMatchSchema, matchSettingsSchema } from './match-parts'
import { countsSchema, manifestRoomsSchema, matchPrizeSchema, togetherSchema, wonSchema, type CardTogether, type ConfigTogether, type DetailTogether, type PlanTogether } from './rooms'
import type { PrizeBack } from './fair-wire'
import type { InLine } from './in-line'
import type { Saved } from './saves'
import { SIGN_LINE } from './signs'
import type { Mix } from './mix'

// Shared by the browser, the API, the worker and the AI builder.
// USD is always an integer number of micros (1 USD = 1_000_000).
// Quote (SOL) and coin amounts are always base-unit integers as decimal strings.

export const BRAND = {
  name: 'Ploot',
  tagline: 'Launch a game. Players earn its coin.',
  description: 'Describe any kind of game, and an AI builds it in 3D for the browser. Every game has its own coin as its money, and players can earn it by playing.',
  /** Our own account on X, without the @. */
  x: 'plootgames',
} as const

export const COIN_DECIMALS = 6
export const COIN_SUPPLY = 1_000_000_000
export const QUOTE_DECIMALS = 9
export const USDC_DECIMALS = 6
export const USD = 1_000_000

/** The library. What the server knows about each one is in server/ai/genres.ts. Not all of them have to exist on disk yet. */
export const TEMPLATES = {
  fps: { name: 'Modern shooter', blurb: 'Take a town at war, street by street and room by room.', cover: '/brand/covers/fps.png' },
  slasher: { name: 'Myth slasher', blurb: 'Third-person combos, dodges and big bosses.', cover: '/brand/covers/slasher.png' },
  racer: { name: 'Drift racer', blurb: 'Boost, drift and beat the lap ghost.', cover: '/brand/covers/racer.png' },
  runner: { name: 'Sky runner', blurb: 'Jump between islands, grab coins, do not fall.', cover: '/brand/covers/runner.png' },
  survivors: { name: 'Horde night', blurb: 'Survive the swarm, level up, pick your powers.', cover: '/brand/covers/survivors.png' },
  royale: { name: 'Last island', blurb: 'Land, loot and be the last one standing.', cover: '/brand/covers/royale.png' },
  skies: { name: 'Sky aces', blurb: 'Dogfights in planes or starships.', cover: '/brand/covers/skies.png' },
  tanks: { name: 'Tank clash', blurb: 'Heavy guns, breakable cover, two teams.', cover: '/brand/covers/tanks.png' },
  fighter: { name: 'Rooftop duel', blurb: 'One on one: strike, block, throw, special.', cover: '/brand/covers/fighter.png' },
  dungeon: { name: 'Deep dungeon', blurb: 'Isometric rooms, loot and a boss at the bottom.', cover: '/brand/covers/dungeon.png' },
  horror: { name: 'Lights out', blurb: 'Find the keys, mind the battery, do not be seen.', cover: '/brand/covers/horror.png' },
  dash: { name: 'Rooftop dash', blurb: 'Three lanes over roofs and trains, a drone behind you.', cover: '/brand/covers/dash.png' },
  towers: { name: 'Valley defence', blurb: 'Build towers, stop the march.', cover: '/brand/covers/towers.png' },
  blocks: { name: 'Block frontier', blurb: 'Dig, build and last the night.', cover: '/brand/covers/blocks.png' },
  farm: { name: 'Little farm', blurb: 'Plant, fish and sell before the season ends.', cover: '/brand/covers/farm.png' },
  tycoon: { name: 'Workshop tycoon', blurb: 'Start with one machine, end with a factory.', cover: '/brand/covers/tycoon.png' },
  tactics: { name: 'Squad tactics', blurb: 'Four units, one grid, think before you move.', cover: '/brand/covers/tactics.png' },
  football: { name: 'Night match', blurb: 'Five against five under floodlights, most goals win.', cover: '/brand/covers/football.png' },
  carball: { name: 'Floodlight cup', blurb: 'Rocket cars, one big ball and two goals.', cover: '/brand/covers/carball.png' },
  motorsport: { name: 'Coast Lap', blurb: 'Eight fast cars, one road along the coast, two laps.', cover: '/brand/covers/motorsport.png' },
  gunrace: { name: 'Armed race', blurb: 'The coast road with a gun on the bonnet.', cover: '/brand/covers/gunrace.png' },
  boatrace: { name: 'Harbour Run', blurb: 'Eight power boats around the buoys below the cliffs, three laps.', cover: '/brand/covers/boatrace.png' },
  planerace: { name: 'Cape Race', blurb: 'Eight race planes low through eighteen gates, or free flight over the whole coast.', cover: '/brand/covers/planerace.png' },
  bikerace: { name: 'Knee Down', blurb: 'Eight superbikes on one coast road, two laps, knee on the ground.', cover: '/brand/covers/bikerace.png' },
  hunt: { name: 'Quiet Wood', blurb: 'Stalk deer and wild boars through an old forest where wolves hunt and a brown bear lives, one good shot at a time.', cover: '/brand/covers/hunt.png' },
  golf: { name: 'Tiny golf', blurb: 'Nine odd holes, as few strokes as you can.', cover: '/brand/covers/golf.png' },
  puzzle: { name: 'Gem trays', blurb: 'Match, chain and beat the goal.', cover: '/brand/covers/puzzle.png' },
  party: { name: 'Wobble run', blurb: 'Thirty racers, one obstacle course, few qualify.', cover: '/brand/covers/party.png' },
  rhythm: { name: 'Night beat', blurb: 'Hit the notes, keep the crowd dancing.', cover: '/brand/covers/rhythm.png' },
  city: { name: 'Open town', blurb: 'Drive, walk, deliver, get away.', cover: '/brand/covers/city.png' },
  cards: { name: 'Card duel', blurb: 'Build a deck, summon, outsmart.', cover: '/brand/covers/cards.png' },
} satisfies Record<string, { name: string; blurb: string; cover: string }>
export type TemplateId = keyof typeof TEMPLATES
export const TEMPLATE_IDS = Object.keys(TEMPLATES) as [TemplateId, ...TemplateId[]]
/** Not finished: only a server whose PLOOT_TEST_GAMES names one shows it anywhere. Take it out of this list to release it. See isHidden() in templates.ts. */
export const TEST_GAMES: readonly TemplateId[] = []

export const BUILDERS = ['claude', 'chatgpt'] as const
export type Builder = (typeof BUILDERS)[number]

// ---- Milestones -----------------------------------------------------------
// Shares of the target budget. They add up to 100.

export const MILESTONES = [
  { id: 'playable', name: 'First own version', share: 1, goal: 'Turn the closest template into this game: name, theme, tuning, controls. It must be fun for one minute.' },
  { id: 'core', name: 'Core gameplay', share: 9, goal: 'Replace template behaviour with the mechanics the creator asked for. Clear goal, clear fail state, tight controls.' },
  { id: 'world', name: 'World and art', share: 20, goal: 'Build the setting: level layout, props, lighting, sky, textures. It should look like its own game, not a template.' },
  { id: 'economy', name: 'Coin economy', share: 15, goal: 'Wire the coin in: shop, item effects, holder tier perks, rewards screen. Nothing paid may be required to finish a run.' },
  { id: 'depth', name: 'Depth and progression', share: 25, goal: 'More enemies, levels, a boss or finale, difficulty curve, and a reason to come back.' },
  { id: 'polish', name: 'Polish and sound', share: 20, goal: 'Animation, impact, camera, sound, menus, touch controls and performance.' },
  { id: 'upkeep', name: 'Upkeep fund', share: 10, goal: 'Pays for hourly bug fixes and creator change requests.' },
] as const
export type MilestoneId = (typeof MILESTONES)[number]['id']
/**
 * What one step may cost, in the same unit as target and starter. The first version may use all of the starter money, also
 * when the target is small: its share alone (30 cents of $30) is used up before the AI has written anything. The upkeep fund
 * gives the difference, so the steps still add up to the target.
 */
export function stepCost(target: number, starter: number, id: MilestoneId): number {
  const share = (x: MilestoneId) => (target * MILESTONES.find((m) => m.id === x)!.share) / 100
  const first = Math.min(Math.max(share('playable'), starter), share('playable') + share('upkeep'))
  return id === 'playable' ? first : id === 'upkeep' ? share('playable') + share('upkeep') - first : share(id)
}

// ---- Economy (creator controlled, never editable by the AI after launch) ----

/** Every item effect the templates understand. Anything else would be sold without doing anything. */
export const EFFECTS = {
  damage: { label: 'More damage', hint: '1.25 means 25% more', min: 1.05, max: 1.5, start: 1.25, kind: 'unlock' },
  speed: { label: 'Faster movement', hint: '1.1 means 10% faster', min: 1.05, max: 1.3, start: 1.1, kind: 'unlock' },
  health: { label: 'More health', hint: '25 adds 25 health', min: 10, max: 100, start: 25, kind: 'unlock' },
  lives: { label: 'Extra lives', hint: '1 adds one life for the next run', min: 1, max: 3, start: 1, kind: 'consumable' },
  score: { label: 'Score boost', hint: '1.2 means 20% more score', min: 1.05, max: 1.5, start: 1.2, kind: 'consumable' },
  skin: { label: 'Look only', hint: 'Give each look its own number', min: 1, max: 9, start: 1, kind: 'cosmetic' },
} as const
export type EffectKey = keyof typeof EFFECTS

/** Tier unlocks every template reads. */
export const UNLOCKS = { gold: 'Gold look' } as const

const id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,31}$/, 'lowercase letters, numbers and dashes')

export const itemSchema = z.object({
  id,
  name: z.string().trim().min(1).max(40),
  description: z.string().trim().max(140),
  /** Whole coins, for example 2500. With `usd` set this is only the price at launch. */
  price: z.number().int().positive().max(COIN_SUPPLY),
  /** Keeps the item at this many dollars. The server turns it into coins at the current price, on every purchase. */
  usd: z.number().min(0.01).max(1000).optional(),
  /** How many can ever be sold, over all players. */
  stock: z.number().int().min(1).max(1_000_000).optional(),
  /** For sale from and until, in milliseconds. */
  from: z.number().int().positive().optional(),
  until: z.number().int().positive().optional(),
  /** Id of the lowest holder tier that can buy it. */
  tier: id.optional(),
  kind: z.enum(['unlock', 'consumable', 'cosmetic']),
  /** What the game code reads. For example effect "damage" with value 1.25. */
  effect: z.object({ key: id, value: z.number().min(-1000).max(1000) }),
})
export type Item = z.infer<typeof itemSchema>

/** What a tier or a group gives. */
export const perksSchema = z.object({
  scoreMultiplier: z.number().min(1).max(3).default(1),
  extraLives: z.number().int().min(0).max(5).default(0),
  /** Discount on in-game items, percent. */
  discount: z.number().int().min(0).max(90).default(0),
  /** Free-form unlock keys the game code checks, for example "gold-skin" or "night-mode". */
  unlocks: z.array(id).max(8).default([]),
  /** Shop items these players can use for free, for as long as they belong here. Never one that is used up. */
  items: z.array(id).max(12).default([]),
})
export type Perks = z.infer<typeof perksSchema>

export const tierSchema = z.object({
  id,
  name: z.string().trim().min(1).max(24),
  /** Whole coins a wallet must hold. The first tier is always 0. */
  minHold: z.number().int().min(0).max(COIN_SUPPLY),
  perks: perksSchema,
})
export type Tier = z.infer<typeof tierSchema>

/** A wallet address as people paste it. */
const walletSchema = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, 'Paste a Solana wallet address')
/** Another coin on this site: its address, or the short name from before pages had one. */
const OTHER_GAME = z.string().regex(/^(?:[1-9A-HJ-NP-Za-km-z]{32,44}|[a-z0-9][a-z0-9-]{0,63})$/, 'Pick a game')

/** Who belongs to a group. Everything here is known to the server, so a game cannot fake it. */
export const whoSchema = z.discriminatedUnion('kind', [
  /** Played on this many different days in the last 30. */
  z.object({ kind: z.literal('days'), days: z.number().int().min(2).max(30) }),
  /** Spent this many whole coins in this shop, ever. */
  z.object({ kind: z.literal('spent'), coins: z.number().int().min(1).max(COIN_SUPPLY) }),
  /** One of the first wallets that finished a run. */
  z.object({ kind: z.literal('early'), first: z.number().int().min(10).max(10_000) }),
  /** Won this many contests or events of this game. */
  z.object({ kind: z.literal('won'), times: z.number().int().min(1).max(20) }),
  /** Holds the coin of another game on this site. The server writes the address and the name when it saves, whatever was sent. */
  z.object({ kind: z.literal('holds'), game: OTHER_GAME, name: z.string().max(64).optional(), coins: z.number().int().min(1).max(COIN_SUPPLY) }),
  /** Wallets the creator picked by hand. The page shows how many, never which. */
  z.object({ kind: z.literal('wallets'), wallets: z.array(walletSchema).min(1).max(50) }),
])
export type Who = z.infer<typeof whoSchema>

/** A special kind of player, next to the ladder of holder tiers. Somebody can be in several. The best perk of each kind counts. */
export const groupSchema = z.object({ id, name: z.string().trim().min(1).max(24), who: whoSchema, perks: perksSchema })
export type Group = z.infer<typeof groupSchema>

// ---- The game treasury -------------------------------------------------------
// Two streams come in: SOL from trading fees, and coins from the shop. The creator
// decides how each is split. Money goes into its pot the moment it arrives and stays
// there: a later change of plan only counts for new money.

export const POTS = {
  prizes: { name: 'Prizes', blurb: 'Pays the winners of your contests, and the coins that a rule gives.' },
  events: { name: 'Events', blurb: 'Saved up for events you plan yourself.' },
  build: { name: 'Building', blurb: 'Goes to the AI, so the game grows faster.' },
  burn: { name: 'Buybacks', blurb: 'Buys coins back and burns them, so they are gone for good.' },
} as const
export type PotId = keyof typeof POTS
export const POT_IDS = Object.keys(POTS) as [PotId, ...PotId[]]

const share = z.number().int().min(0).max(100)
const adds = (x: Record<string, number>) => Object.values(x).reduce((n, v) => n + v, 0) === 100

/** How a prize is divided. ladder: 1, 1/2, 1/3 and so on. steep: every place gets half of the one above. */
export const SPLITS = { ladder: 'Most for first place', steep: 'Half as much for every place down', even: 'The same for everybody' } as const
export type SplitId = keyof typeof SPLITS

/** What decides who wins. Shared by contests and events. */
const contestRules = {
  name: z.string().trim().min(1).max(32),
  /** best: the best single run. total: all runs of the round added up. beaten: one point for each other player somebody has beaten, see rooms.ts. */
  measure: z.enum(['best', 'total', 'beaten']).default('best'),
  /** Which runs count: alone, as a team, against each other. Left out: everything this game can do. */
  counts: countsSchema.optional(),
  /** Whether score boosts from tiers, groups and items count. Off means everybody is ranked by the plain score. What hand-picked wallets get never counts. */
  boosts: z.boolean().default(false),
  winners: z.number().int().min(1).max(50).default(10),
  split: z.enum(['ladder', 'steep', 'even']).default('ladder'),
  /** Whole coins a wallet must hold to win. Raises the cost of farming with fresh wallets. */
  minHold: z.number().int().min(0).max(COIN_SUPPLY).default(10_000),
  /** Only players who reach this score can win. 0 is no limit. */
  minScore: z.number().int().min(0).max(1_000_000_000).default(0),
  /** A prize is at most 20 times what the winner holds, see HOLD in fair.ts. Left out: no. */
  holdCap: z.boolean().optional(),
}

/** Scores come from the player's browser, so one round never empties the pot. */
export const MAX_SHARE = { minute: SHORT.share, hour: SHORT.share, day: 20, week: 50, event: 50 } as const
/** How many places of a board are sent and shown. */
export const BOARD_ROWS = 20

export const contestSchema = z.object({
  id,
  ...contestRules,
  every: z.enum(['minute', 'hour', 'day', 'week']),
  /** "Every 30 minutes" is 30 of them. Left out: every one. */
  step: z.number().int().min(1).max(1440).optional(),
  /** Share of the prize pot paid out per round, percent. The most depends on the length, see limits.ts. */
  share: z.number().min(0.5).max(MAX_SHARE.week),
  /** A winner cannot win this contest again for this many rounds. */
  sitOut: z.number().int().min(0).max(7).default(0),
}).superRefine((c, ctx) => {
  const wrong = contestProblem(c)
  if (wrong) ctx.addIssue({ code: 'custom', message: wrong.text, path: [wrong.at] })
})
export type Contest = z.infer<typeof contestSchema>

/** What can make the treasury buy coins back. cap: every time the market cap stands so many dollars above where it was at the last buyback. */
export const BUYBACK_ON = ['minutes', 'volume', 'cap', 'runs', 'matches', 'players', 'spent'] as const
export type BuybackOn = (typeof BUYBACK_ON)[number]
/** The least and the most of each. A buyback is a trade that costs fees, so none comes more often than every ten minutes. */
export const BUYBACK_LIMITS: Record<BuybackOn, { min: number; max: number }> = {
  minutes: { min: 10, max: 40_320 }, volume: { min: 10, max: 100_000_000 }, cap: { min: 500, max: 100_000_000 }, runs: { min: 1, max: 1_000_000 },
  matches: { min: 1, max: 1_000_000 }, players: { min: 1, max: 1_000_000 }, spent: { min: 1, max: 1_000_000_000 },
}
const buybackShare = z.number().int().min(1).max(100).default(100)
/** "Every hour, use half of the money set aside for buybacks." The coins are burned. */
export const buybackSchema = z.object({ id, on: z.enum(BUYBACK_ON), every: z.number().int(), /** Percent of what is set aside at that moment. */ share: buybackShare }).superRefine((b, ctx) => {
  const { min, max } = BUYBACK_LIMITS[b.on]
  if (b.every < min || b.every > max) ctx.addIssue({ code: 'custom', message: b.on === 'minutes' ? 'A buyback can come every 10 minutes at most, and every 4 weeks at least' : `Pick a number from ${min.toLocaleString('en-US')} to ${max.toLocaleString('en-US')}`, path: ['every'] })
})
export type Buyback = z.infer<typeof buybackSchema>
/** What somebody wrote about buybacks. percent: of the money that comes in. rule: for "every 100 boss kills". note: what we did not understand. */
export interface BuybackSaid { said: string; percent?: number; buybacks: Omit<Buyback, 'id'>[]; rule?: Rule; note?: string }
/** text: the whole rule in a sentence. part: how far it is, from 0 to 1. next: the same in words. */
export interface BuybackView { id: string; text: string; part?: number; next?: string }

export const treasurySchema = z.object({
  /** Where the treasury's part of every trade goes. Whole percents that add up to 100. */
  fees: z.object({ prizes: share, events: share, build: share, burn: share }).refine(adds, 'The parts must add up to 100%'),
  /** Where the coins from the shop go. They cannot pay for building, because that would mean selling them. */
  shop: z.object({ prizes: share, events: share, burn: share }).refine(adds, 'The parts must add up to 100%'),
  contests: z.array(contestSchema).max(4).refine((cs) => winnersAnHour(cs) <= SHORT.winnersAnHour, `Contests shorter than a day can have ${SHORT.winnersAnHour} winners an hour together at most. Take fewer winners or longer rounds`),
  /** What rules may pay in coins. share: most of the prize pot in 24 hours, over all rules and players. hours: how often it is paid, once a day when it is left out. */
  rulePay: z.object({
    share: z.number().min(0).max(MAX_SHARE.day).default(10), minHold: z.number().int().min(0).max(COIN_SUPPLY).default(10_000),
    hours: z.literal(PAY_HOURS as unknown as [PayHours, ...PayHours[]]).optional(),
  }).prefault({}),
  /** What the winner of a match against others gets from the prize pot. */
  matchPrize: matchPrizeSchema.optional(),
  /** When what is set aside for buybacks is used. Without any, and without a rule that does it, it runs by itself. */
  buybacks: z.array(buybackSchema).max(4).optional(),
  /** The creator has said that everything is saved. Without it a new game that saves everything has decided nothing, and gets a plan that runs by itself. */
  own: z.literal(true).optional(),
})
export type Treasury = z.infer<typeof treasurySchema>

// ---- Rules -------------------------------------------------------------------
// "When this happens, for these players, do that." The ready-made parts work at once.
// Parts written in words are built by the AI, and the rule waits until they are.

/** What starts a rule. */
export const whenSchema = z.discriminatedUnion('on', [
  /** Something the game itself reports, from the list in its manifest. nth: only every nth time in a run. */
  z.object({ on: z.literal('moment'), key: id, nth: z.number().int().min(1).max(100).default(1) }),
  z.object({ on: z.literal('start') }),
  z.object({ on: z.literal('end') }),
  /** Won a match against others. The site knows it from the receipt, no game can report it. */
  wonSchema,
  z.object({ on: z.literal('score'), points: z.number().int().min(1).max(1_000_000_000) }),
  z.object({ on: z.literal('seconds'), seconds: z.number().int().min(5).max(3600) }),
  /** Played on this many days in a row. */
  z.object({ on: z.literal('streak'), days: z.number().int().min(2).max(60) }),
  /** Bought something in the shop. Without an item: anything. */
  z.object({ on: z.literal('buy'), item: id.optional() }),
  /** Opened a card pack. */
  z.object({ on: z.literal('pack') }),
  /** In the creator's own words. The AI adds the moment to the game. */
  z.object({ on: z.literal('words'), text: z.string().trim().min(4).max(200) }),
])
export type When = z.infer<typeof whenSchema>

/** What a rule does. The first group happens in the game, the second is kept by the server. */
export const thenSchema = z.discriminatedUnion('do', [
  z.object({ do: z.literal('points'), points: z.number().int().min(1).max(1_000_000) }),
  z.object({ do: z.literal('score'), times: z.number().min(1.1).max(3), seconds: z.number().int().min(5).max(120) }),
  z.object({ do: z.literal('life'), lives: z.number().int().min(1).max(3) }),
  z.object({ do: z.literal('heal'), percent: z.number().int().min(10).max(100) }),
  z.object({ do: z.literal('boost'), what: z.enum(['damage', 'speed']), times: z.number().min(1.05).max(2), seconds: z.number().int().min(5).max(120) }),
  z.object({ do: z.literal('say'), text: z.string().trim().min(1).max(80) }),
  z.object({ do: z.literal('look'), time: z.enum(['dawn', 'day', 'dusk', 'night']).optional(), weather: z.enum(['clear', 'fog', 'rain', 'snow', 'embers']).optional() }),
  /** Offers a card pack. Needs the Collector Crypt plugin. The player can always say no. */
  z.object({ do: z.literal('pack') }),
  /** In the creator's own words. The AI builds it. */
  z.object({ do: z.literal('words'), text: z.string().trim().min(4).max(300) }),
  /** A shop item for free. */
  z.object({ do: z.literal('item'), item: id }),
  /** A name that stands next to the player on the boards. Never sold. */
  z.object({ do: z.literal('badge'), name: z.string().trim().min(1).max(24) }),
  /** Whole coins from the prize pot, paid when the day is over or as often as the creator chose. Less for everybody if the limit is reached. */
  z.object({ do: z.literal('coins'), coins: z.number().int().min(1).max(COIN_SUPPLY) }),
  /** The treasury buys coins back and burns them, every so many times that this happens to anybody. Nobody gets anything. */
  z.object({ do: z.literal('buyback'), each: z.number().int().min(1).max(1_000_000).default(1), share: buybackShare }),
])
export type Then = z.infer<typeof thenSchema>
/** Actions the server carries out and keeps. */
export const KEPT_ACTIONS = ['item', 'badge', 'coins'] as const satisfies readonly Then['do'][]
const isKept = (t: Then) => (KEPT_ACTIONS as readonly string[]).includes(t.do)

export const ruleSchema = z.object({
  id,
  on: z.boolean().default(true),
  when: whenSchema,
  /** Which runs it counts in: alone, as a team, against each other. Left out: everything this game can do. */
  counts: countsSchema.optional(),
  /** All of them must be true. Empty: everybody. */
  who: z.object({ tier: id.optional(), group: id.optional() }).default({}),
  then: z.array(thenSchema).min(1).max(3),
  /** How often one player can get it. */
  limit: z.object({
    times: z.number().int().min(1).max(100), per: z.enum(['run', 'minute', 'hour', 'day', 'ever']),
    /** "3 times in 30 minutes" is 30 of them. Only for minutes and hours, and a day at most. */
    step: z.number().int().min(1).max(1440).optional(),
  }).default({ times: 1, per: 'run' }),
  /** first: only in the first so many minutes after the launch. until: only up to this moment. A run counts by its start. */
  time: z.object({ first: z.number().int().min(10).max(30 * 24 * 60).optional(), until: z.number().int().positive().optional() }).optional(),
}).superRefine((r, ctx) => {
  const wrong = (message: string, path: (string | number)[]) => ctx.addIssue({ code: 'custom', message, path })
  if (r.then.some(isKept) && (r.limit.per === 'run' || r.limit.times > KEPT_A_DAY)) wrong(`Coins, items and badges can be given ${KEPT_A_DAY} times a day at most`, ['limit'])
  if (r.limit.step && !['minute', 'hour'].includes(r.limit.per)) wrong('Only minutes and hours can be counted in steps', ['limit'])
  const window = limitWindow(r.limit)
  if (window && (window < LIMIT_WINDOW.min || window > LIMIT_WINDOW.max)) wrong('Counted by the minute or by the hour, a limit is for 10 minutes at least and 24 hours at most', ['limit'])
  // Bought luck must never turn into money or an advantage.
  if (r.when.on === 'pack' && r.then.some((t) => !['say', 'look', 'words', 'badge', 'buyback'].includes(t.do))) wrong('Opening a pack can change how things look, but never the score, the strength or a prize', ['then'])
  if (r.when.on === 'buy' && r.then.some((t) => t.do === 'coins')) wrong('Buying something cannot pay coins back', ['then'])
  // These happen outside a run, so there is no game to change.
  if (['streak', 'buy', 'end', 'won'].includes(r.when.on) && r.then.some((t) => ['points', 'score', 'life', 'heal', 'boost', 'look'].includes(t.do))) wrong('No run is going at that moment. Pick something the player keeps, a line of text or a pack', ['then'])
})
export type Rule = z.infer<typeof ruleSchema>

export const economySchema = z
  .object({ items: z.array(itemSchema).max(12), tiers: z.array(tierSchema).min(1).max(6), groups: z.array(groupSchema).max(6).default([]), rules: z.array(ruleSchema).max(20).default([]), treasury: treasurySchema })
  .superRefine((e, ctx) => {
    const wrong = (message: string, path: (string | number)[]) => ctx.addIssue({ code: 'custom', message, path })
    const unique = (xs: string[], label: string, at: string) => {
      if (new Set(xs).size !== xs.length) wrong(`${label} ids must be unique`, [at])
    }
    unique(e.items.map((i) => i.id), 'Item', 'items')
    unique([...e.tiers, ...e.groups].map((t) => t.id), 'Tier and group', 'tiers')
    unique(e.treasury.contests.map((c) => c.id), 'Contest', 'treasury')
    unique((e.treasury.buybacks ?? []).map((b) => b.id), 'Buyback', 'treasury')
    if (e.tiers[0]?.minHold !== 0) wrong('The first tier must be open to everyone (0 coins)', ['tiers', 0, 'minHold'])
    e.tiers.forEach((t, i) => {
      const prev = e.tiers[i - 1]
      if (prev && t.minHold <= prev.minHold) wrong(`${t.name} must need more coins than ${prev.name}`, ['tiers', i, 'minHold'])
    })
    const kept = new Map(e.items.map((i) => [i.id, i.kind !== 'consumable']))
    for (const [part, rows] of [['tiers', e.tiers], ['groups', e.groups]] as const) {
      rows.forEach((t, i) => t.perks.items.forEach((x) => {
        if (!kept.has(x)) wrong(`${t.name} gives an item that is not in the shop`, [part, i, 'perks', 'items'])
        else if (!kept.get(x)) wrong(`${t.name} cannot give an item that is used up`, [part, i, 'perks', 'items'])
      }))
    }
    unique(e.rules.map((r) => r.id), 'Rule', 'rules')
    e.rules.forEach((r, i) => {
      if (r.who.tier && !e.tiers.some((t) => t.id === r.who.tier)) wrong('This rule is for a tier that does not exist', ['rules', i, 'who'])
      if (r.who.group && !e.groups.some((g) => g.id === r.who.group)) wrong('This rule is for a group that does not exist', ['rules', i, 'who'])
      // Otherwise a creator could pay the treasury to wallets of their own.
      if (r.then.some((t) => t.do === 'coins') && e.groups.find((g) => g.id === r.who.group)?.who.kind === 'wallets') wrong('Coins cannot go to wallets you picked by hand', ['rules', i, 'who'])
      if (r.when.on === 'buy' && r.when.item && !kept.has(r.when.item)) wrong('This rule waits for an item that is not in the shop', ['rules', i, 'when'])
      for (const t of r.then) if (t.do === 'item' && !kept.has(t.item)) wrong('This rule gives an item that is not in the shop', ['rules', i, 'then'])
    })
    e.items.forEach((x, i) => {
      if (x.tier && !e.tiers.some((t) => t.id === x.tier)) wrong(`${x.name} is for a tier that does not exist`, ['items', i, 'tier'])
      if (x.from && x.until && x.until <= x.from) wrong(`${x.name} must end after it starts`, ['items', i, 'until'])
    })
  })
export type Economy = z.infer<typeof economySchema>

// ---- Game settings (creator controlled, free, no AI needed) ------------------

export const TIMES = ['dawn', 'day', 'dusk', 'night'] as const
export const WEATHERS = ['clear', 'fog', 'rain', 'snow', 'embers'] as const
/** The looks a game can have. Each is a finished engine of its own, and games of all three import '@ploot/engine'. */
export const LOOKS = ['soft', 'real', 'blocky'] as const
export type GameLook = (typeof LOOKS)[number]
/** The engine of a look, a file in public/engine/v1. The game page decides with it what '@ploot/engine' is. */
export const ENGINE_FILES: Record<GameLook, string> = { soft: 'engine.js', real: 'engine-real.js', blocky: 'engine-blocky.js' }
/** Folder of the engines with the test player in them. Never in public/. */
export const TESTER_ENGINE = 'engine-test'
export const RUN_MINUTES = [0, 2, 3, 5, 10, 15] as const
/**
 * What a rule can change in most games and what means nothing in some. A gem tray under a lamp has no weather
 * and no health. A game lists these in its manifest, and then the site does not offer them, the server does not
 * take them and the engine leaves them alone.
 */
export const WITHOUT = ['time', 'weather', 'life', 'heal', 'damage', 'speed'] as const
export type Without = (typeof WITHOUT)[number]

/** A number of the game that its creator can turn. It lives in the manifest, next to the params it is about. */
export const dialSchema = z.object({
  /** A number in the manifest's params. */
  key: z.string().regex(/^[A-Za-z][A-Za-z0-9]{0,39}$/),
  label: z.string().trim().min(1).max(32),
  hint: z.string().trim().max(80).default(''),
  min: z.number().finite(),
  max: z.number().finite(),
  step: z.number().positive().finite(),
})
export type Dial = z.infer<typeof dialSchema>
/** start: what the game itself uses. */
export type DialView = Dial & { start: number }

/** So many different things can happen in one game and start a rule. A hunt with many kinds of animals needs more than two dozen. The engine says the same in games/engine/manifest.ts. */
export const MOST_MOMENTS = 40
/** So many of its numbers can be turned by a creator without an AI. The engine says the same. */
export const MOST_DIALS = 24
export const momentSchema = z.object({
  /** "rule-<rule id>" is the moment the AI built for a rule in words. */
  key: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/),
  /** Ends the sentence "When ...", for example "a boss is beaten". */
  label: z.string().trim().min(1).max(48),
  /** Other ways to say it, as creators type it: "win the duel", "beat the last guy". Nobody sees them. They are how a wish in a description finds its moment. */
  also: z.array(z.string().trim().min(1).max(48)).max(12).optional(),
  /** It means that the player came in first, or in the first two or three, like "podium". In a match with others the receipt decides that, not the game. */
  place: z.number().int().min(1).max(3).optional(),
  /** It cannot be true before the finish of a race. In a match with others it only counts for who has finished there, by the receipt. */
  home: z.literal(true).optional(),
  /** Seconds of a race before it can be true for anybody, like a lap. In a match with others the receipt is asked. */
  after: z.number().int().min(1).max(3600).optional(),
})
export type Moment = z.infer<typeof momentSchema>

const lookSchema = z.object({ time: z.enum(TIMES).optional(), weather: z.enum(WEATHERS).optional() })
/** Only what differs from the game's own values. An unknown key is ignored, because a new version can drop a dial. */
const dialValues = z.record(z.string().regex(/^[A-Za-z][A-Za-z0-9]{0,39}$/), z.number().finite()).refine((d) => Object.keys(d).length <= 32, 'Too many dials')

/** The coin on posters, flags and lit bands in its own game, see signs.ts. */
export const signsSchema = z.object({
  on: z.boolean().default(true),
  /** A few words on the signs, next to the ticker. signLineProblem() says what cannot stand there. */
  line: z.string().trim().max(SIGN_LINE).default(''),
  /** Where the creator wants them, in their own words. The AI reads it at every build. */
  wish: z.string().trim().max(300).default(''),
})
export type SignSettings = z.infer<typeof signsSchema>

export const settingsSchema = z.object({
  dials: dialValues.default({}),
  look: lookSchema.default({}),
  /** Longest run in minutes. 0 is no limit. */
  minutes: z.union([z.literal(0), z.literal(2), z.literal(3), z.literal(5), z.literal(10), z.literal(15)]).default(0),
  /** One line from the creator, shown next to the game. */
  news: z.string().trim().max(140).default(''),
  /** What the AI should do in each build step, in the creator's words. */
  wishes: z.partialRecord(z.enum(MILESTONES.map((m) => m.id)), z.string().trim().max(400)).default({}),
  /** What the AI must never put into this game. */
  never: z.string().trim().max(300).default(''),
  /** Whether people can play this game together, and how. Left out: nobody was asked, so it is for one player. */
  together: togetherSchema.optional(),
  /** How the creator directs the build. Left out: nobody was asked. Only act() in director.ts changes it, never the rulebook. */
  build: buildSchema.optional(),
  /** The formats the creator has shaped, see match.ts. With them `together` says only whether people meet at all. Left out: it is played as `together` says. */
  match: matchSettingsSchema.optional(),
  /** Left out: nobody was asked, so the coin is shown. */
  signs: signsSchema.optional(),
  /** false: people in a lobby cannot write to each other. Left out: they can. */
  chat: z.literal(false).optional(),
})
export type Settings = z.infer<typeof settingsSchema>

/** An event the creator plans. The game can play differently while it runs. */
export const cupSchema = z.object({
  ...contestRules,
  line: z.string().trim().max(120).default(''),
  startsAt: z.number().int().positive(),
  endsAt: z.number().int().positive(),
  /** Share of the event pot, percent. Set aside when the event starts. */
  share: z.number().min(1).max(MAX_SHARE.event),
  twist: z.object({ dials: dialValues.default({}), look: lookSchema.default({}) }).prefault({}),
})
export type CupInput = z.infer<typeof cupSchema>
/** Players must have time to hear about it. An hour is enough for every event. Smaller ones need less, see EVENT_STEPS in limits.ts. */
export const CUP_LIMITS = { noticeHours: 1, aheadDays: 60, minHours: 1, maxDays: 14, waiting: 5 } as const

/** An event that is planned together with the coin. It gets its real times when the launch goes through. */
export const launchCupSchema = cupSchema.omit({ startsAt: true, endsAt: true }).extend({
  /** Minutes after the launch. */
  after: z.number().int().min(10).max(CUP_LIMITS.aheadDays * 24 * 60),
  /** Minutes. */
  lasts: z.number().int().min(10).max(CUP_LIMITS.maxDays * 24 * 60),
}).superRefine((c, ctx) => {
  const need = eventNeeds(c.share), text = `An event that pays ${c.share}% needs ${lasting(need * 60_000)}`
  if (c.after < need) ctx.addIssue({ code: 'custom', message: `${text} after the launch before it starts`, path: ['after'] })
  if (c.lasts < need) ctx.addIssue({ code: 'custom', message: `${text} at least`, path: ['lasts'] })
})
export type LaunchCup = z.infer<typeof launchCupSchema>

// ---- Plugins (creator controlled, see docs/PLUGINS.md) ----------------------

export const PLUGIN_IDS = ['jupiter', 'collector-crypt'] as const
export type PluginId = (typeof PLUGIN_IDS)[number]

export const PLUGINS: Record<PluginId, { name: string; blurb: string }> = {
  jupiter: { name: 'Jupiter', blurb: 'Turns SOL into the USDC a card pack costs.' },
  'collector-crypt': { name: 'Collector Crypt', blurb: 'Adds places in your game where players can open packs of real graded cards.' },
}

/** demo: play money and invented cards. link: a link to the official site. live: swap, payment and reveal on our page. */
export type PluginMode = 'off' | 'demo' | 'link' | 'live'
/** What a plugin can do on this site right now. why: a sentence for the creator when it is off. */
export interface PluginState { mode: PluginMode; why: string | null }

/**
 * Whether games can draw pack spots. The engine, the builder and the page around the game all have to
 * know them first. Until then a creator cannot switch card packs on, and nothing says they work.
 */
export const GAMES_SHOW_SPOTS: boolean = true
export const NO_SPOTS_YET = 'Games cannot show card packs yet.'

/** The code Collector Crypt gives a pack, for example "pokemon_25". */
export const packIdSchema = z.string().regex(/^[a-z0-9_]{1,40}$/, 'lowercase letters, numbers and underscores')

/** One place in a game where a pack can be opened. */
export const spotSchema = z.object({
  id,
  pack: packIdSchema,
  /** world: shown in the shop until the AI has placed it. */
  /** moment: offered by a rule or by the game when something happens. */
  place: z.enum(['menu', 'shop', 'world', 'moment']),
  title: z.string().trim().min(1).max(24),
  /** One of SPOT_LINES, or nothing. */
  line: z.string().trim().max(80),
})
export type Spot = z.infer<typeof spotSchema>

/** What can stand under the title. Fixed, because a free line about chance and money always finds a way to promise something. */
export const SPOT_LINES = ['Open a pack of collectible cards.', 'For players who like to collect.', 'Packs cost USDC, not coins.', 'You can finish the game without one.'] as const

/** Words that promise, push, name an amount or speak for somebody else. In lower case without accents. */
const PUSHY = [
  'win|wins|won|winn\\w*|jackpots?|guarante\\w*|promis\\w*|profit\\w*|invest\\w*|rich\\w*|free|risk\\w*|sure|certain\\w*|luck\\w*|chances?|odds|prizes?|money|cash|double\\w*|triple\\w*|back|worth\\w*|valu\\w*|earn\\w*|bonus\\w*|rewards?|gifts?|giveaways?|airdrops?|claims?|refunds?',
  'last|hurry|today|tonight|now|soon|limited|only|ends?|ending|again|more|once|miss|missing|need\\w*|must|beat\\w*|unlock\\w*|boost\\w*|power\\w*|stronger|better|best|big|bigger|biggest|huge|hits?|easy|easily|everyone|everybody|always|never|every time|one in|[0-9]+ in [0-9]+|[0-9]+x|x[0-9]+',
  'cheap\\w*|price\\w*|deals?|sale|discount\\w*|bucks?|dollars?|euros?|usdc?|usdt|sol|solana|percent|psa|bgs|cgc|graded|rare\\w*|epic|legendary|mythic|grails?|bets?|betting|gambl\\w*|casino|slots?|spins?|roulette',
  'ploot|collector\\W*crypt|collectorcrypt|jupiter|phantom|solflare|official\\w*|support|help|verif\\w*|confirm\\w*|wallets?|error|seed|www|https?',
].join('|')
/** Figures that decorate the cards of other companies and are not in the lists of famous games. */
const CARD_NAMES = 'bulbasaur|ivysaur|venusaur|charmander|charmeleon|charizard|squirtle|wartortle|blastoise|caterpie|butterfree|beedrill|pidgey|pidgeot|rattata|arbok|pikachu|raichu|sandshrew|nidoking|nidoqueen|clefairy|clefable|vulpix|ninetales|jigglypuff|zubat|golbat|oddish|vileplume|venomoth|diglett|dugtrio|meowth|psyduck|golduck|mankey|primeape|growlithe|arcanine|poliwag|poliwrath|abra|kadabra|alakazam|machop|machoke|machamp|bellsprout|victreebel|tentacool|geodude|graveler|ponyta|rapidash|slowpoke|slowbro|magnemite|magneton|doduo|dodrio|dewgong|grimer|muk|shellder|cloyster|gastly|haunter|gengar|onix|drowzee|hypno|krabby|kingler|voltorb|electrode|exeggutor|cubone|marowak|hitmonlee|hitmonchan|lickitung|koffing|weezing|rhyhorn|rhydon|chansey|tangela|kangaskhan|horsea|seadra|goldeen|staryu|starmie|scyther|jynx|electabuzz|magmar|pinsir|tauros|magikarp|gyarados|lapras|ditto|eevee|vaporeon|jolteon|flareon|porygon|omanyte|omastar|kabuto|kabutops|aerodactyl|snorlax|articuno|zapdos|moltres|dratini|dragonair|dragonite|mewtwo|mew|chikorita|typhlosion|feraligatr|togepi|ampharos|espeon|umbreon|steelix|scizor|houndoom|tyranitar|lugia|ho-oh|celebi|gardevoir|metagross|rayquaza|kyogre|groudon|jirachi|deoxys|lucario|garchomp|leafeon|glaceon|sylveon|dialga|palkia|giratina|arceus|zoroark|reshiram|zekrom|greninja|mimikyu|pokemons?|pokeballs?|trainer gallery|luffy|zoro|nami|sanji|chopper|goku|vegeta|frieza|broly|gohan|naruto|yugioh|yu-gi-oh|exodia|blue-eyes|lorcana|riftbound|stitch|elsa'
const wholeWord = (list: string) => new RegExp(`(?<![a-z0-9])(?:${list})(?![a-z0-9])`)
const [PUSHY_RE, CARD_NAME_RE] = [wholeWord(PUSHY), wholeWord(CARD_NAMES)]
const STROKES: Record<string, string> = { ı: 'i', ł: 'l', ø: 'o', đ: 'd', ŧ: 't', ħ: 'h' }
const DIGITS: Record<string, string> = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't' }

/**
 * What is wrong with the title of a pack spot, as a sentence for the creator. The page and the server
 * both ask this. Players read the title inside the game. Our own sheet never shows it.
 */
export function spotTitleProblem(title: string): string | null {
  // Only plain Latin letters. Look-alikes from other alphabets, hidden marks and turned text have no place here.
  if (!/^[A-Za-z0-9À-ÖØ-öø-ſ '’&,.:-]*$/.test(title.normalize('NFC'))) return 'Use Latin letters, digits and simple punctuation only.'
  if (/[^\s][.:][^\s]/.test(title)) return 'Leave out web addresses.'
  const plain = title.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[ıłøđŧħ]/g, (c) => STROKES[c]!)
  if (/(?:(?<![a-z0-9])[a-z0-9](?![a-z0-9])[ '’&,.:-]*){3}/.test(plain)) return 'Write whole words.'
  // The second reading undoes digits in place of letters.
  for (const text of [plain, plain.replace(/[013457]/g, (c) => DIGITS[c]!)]) {
    const name = CARD_NAME_RE.exec(text)?.[0]
    if (name) return `“${name[0]!.toUpperCase()}${name.slice(1)}” belongs to someone else. Use your own words.`
    const word = PUSHY_RE.exec(text)?.[0]
    if (word) return `Leave out “${word}”. The title only says what this place is, for example “Card stand”.`
  }
  return null
}

/** A plugin that is present is on. */
export const pluginsSchema = z.object({
  jupiter: z.object({}).optional(),
  'collector-crypt': z
    .object({
      /** What packs do in this game, in the creator's own words. The AI works out where and when. Empty: it follows the game's prompt. */
      idea: z.string().trim().max(600).default(''),
      /** The packs the AI may use. Empty: the cheapest one on offer. */
      packs: z.array(packIdSchema).max(3).default([]),
    })
    .optional(),
})
export type Plugins = z.infer<typeof pluginsSchema>

/** What a game knows about a spot. Never the pack behind it: passing a whole Spot does not compile. */
export type SpotInfo = Omit<Spot, 'pack'> & { pack?: never }

/** chance is 0 to 1. from and to are what the cards of this tier are worth, in dollars. */
export interface PackOdds { tier: string; chance: number; from: number; to: number }
/** A pack a creator can pick. usdc is the price in base units. soldOut is only known in the list of packs on offer. */
export interface PackInfo { id: string; name: string; usdc: string; odds: PackOdds[]; soldOut?: boolean }

export const ORDER_STATUSES = ['quoted', 'swapping', 'paying', 'paid', 'opened', 'refund_due', 'refunded', 'closed'] as const
export type OrderStatus = (typeof ORDER_STATUSES)[number]

/** One attempt to open a pack, as our page sees it. Never sent to a game. */
export interface SpotOrder {
  id: string
  spotId: string
  mode: PluginMode
  status: OrderStatus
  /** What the player was shown. */
  pack: Omit<PackInfo, 'id'>
  /** Lamports and USDC base units. */
  have: { sol: string; usdc: string }
  /** Most lamports that can leave and least USDC base units that arrive. Null when no swap is needed. */
  swap: { solMax: string; usdcMin: string } | null
  /**
   * valueUsd is in dollars. An invented card has no mint and no image. tier is the name to show. It can be one
   * that is not in the odds, like "Grail". rarity is always one of the tiers in the odds.
   */
  card: { mint: string | null; name: string; grade: string; valueUsd: number; tier: string; rarity: string; image: string | null } | null
  /** A sentence for the player, shown as is. */
  note: string | null
}

// ---- Game manifest (lives next to the game code, editable by the AI) --------

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/)
export const manifestSchema = z.object({
  engine: z.literal(1),
  template: z.enum(TEMPLATE_IDS),
  /** Which engine the game runs on. Games from before there was a choice have none written down and are soft. */
  look: z.enum(LOOKS).default('soft'),
  title: z.string().trim().min(1).max(48),
  tagline: z.string().trim().max(120),
  controls: z.array(z.object({ keys: z.string().max(24), action: z.string().max(40) })).max(12),
  /** Score plausibility limits. The server rejects anything above them. */
  scoring: z.object({ label: z.string().max(20), maxPerSecond: z.number().positive().max(100_000), maxPerRun: z.number().positive().max(1e9), /** The same for a second of a match, where nothing multiplies. There the score is only what the player's own screen says. Left out: maxPerSecond. */ together: z.number().positive().max(100_000).optional() }),
  theme: z.object({
    primary: hex, secondary: hex, accent: hex, sky: hex, ground: hex, fog: hex,
    time: z.enum(TIMES),
    weather: z.enum(WEATHERS),
  }),
  /** Template specific tuning. Each template documents its own keys. */
  params: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])),
  /** The params a creator can turn without an AI. A range must stay playable from end to end. */
  dials: z.array(dialSchema).max(MOST_DIALS).default([]),
  /** Things that happen in this game and can start a rule. The game reports them with ctx.moment(key). */
  moments: z.array(momentSchema).max(MOST_MOMENTS).default([]),
  /** Where this game offers card packs. The AI writes it from the creator's words, the server checks every line and picks the pack. */
  packs: z.array(spotSchema.omit({ pack: true })).max(4).default([]),
  /** What makes no sense in this game, see WITHOUT. */
  without: z.array(z.enum(WITHOUT)).max(WITHOUT.length).default([]),
  /** How this game can be played with others. The code has to do every way that stands here. */
  rooms: manifestRoomsSchema,
  /** What this game can do when its creator shapes a format, see match.ts. Left out: only what `rooms` says. */
  match: manifestMatchSchema.optional(),
})
export type Manifest = z.infer<typeof manifestSchema>

// ---- Draft (what the create page collects before launch) --------------------
// Two steps, in this order: the coin, then the game. The dev buy travels next to
// the draft. The server picks the base game from the prompt, so nobody pays an
// AI to turn a racing base into a shooter. Only somebody who came from a base
// game brings one along, and hears it when the prompt asks for something else.

export const draftSchema = z.object({
  // Step 1: the coin
  name: z.string().trim().min(2).max(32),
  symbol: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,10}$/, '2 to 10 letters or numbers'),
  /** Square picture. Path returned by /api/upload. */
  logo: z.string().regex(/^\/uploads\/[\w-]+\.webp$/, 'Upload a logo'),
  description: z.string().trim().max(500),
  links: z.object({ x: z.string().max(200).optional(), telegram: z.string().max(200).optional(), website: z.string().max(200).optional() }).default({}),
  // Step 2: the game
  prompt: z.string().trim().min(8, 'Say a little more about the game').max(2000),
  /** The base game the creator chose to start from. Without it the prompt decides. */
  start: z.enum(TEMPLATE_IDS).optional(),
  /** What the creator pressed on the line about a mix of two games. Nothing: it is as the prompt says. See mix.ts. */
  mix: z.object({ lead: z.enum(TEMPLATE_IDS), only: z.boolean().optional() }).optional().catch(undefined),
  builder: z.enum(BUILDERS),
  /** Make this game's pictures with Higgsfield instead of the OpenRouter image model. */
  higgsfield: z.boolean().default(false),
  /** What came out of the questions about the game. Nobody has to answer them, and a line that does not fit is left out and never stops a launch. */
  brief: briefSchema.optional().catch((ctx) => fittingBrief(ctx.value)),
  economy: economySchema,
  settings: settingsSchema.omit({ build: true }).prefault({}),
  plugins: pluginsSchema.default({}),
  /** Events counted from the launch. */
  events: z.array(launchCupSchema).max(CUP_LIMITS.waiting).optional(),
})
export type Draft = z.infer<typeof draftSchema>

/** What the server works out from the prompt. Free for most prompts: a model is only asked when the words do not settle it. */
export interface GamePlan extends PlanTogether {
  template: TemplateId
  /** loose: the words do not settle it, or nothing in the library is close. A model is asked then. */
  fit: 'good' | 'loose'
  /** For the pages: what was described is a kind of game we have. Decided by the rule a launch is held to, see ask/kinds.ts. */
  ours?: boolean
  /** The creator chose this base, so the prompt did not decide. */
  chosen?: boolean
  /** The prompt clearly asks for another kind of game than the chosen one. This base is closer to it. */
  closer?: TemplateId
  /** The prompt mixes two of our games. template is its main one. */
  mix?: Mix
  /** Building blocks that the prompt asks for, in sentences for the creator: what is ready, what does not work in this game, and what the AI has to build because there is no block for it. See ask/parts.ts. */
  parts?: { ready?: string; no: string[]; build?: string }
  /** Suggested tiers, shop and treasury plan. The creator can edit them. */
  economy: Economy
  /** What can be turned in the game it starts from, and what happens in it. */
  dials: DialView[]
  moments: Moment[]
  /** What a rule cannot change in this game, because it is not in it. */
  without: Without[]
  /** The prompt asks for card packs. */
  packs: boolean
  /** Rules that stand in the prompt. They are only offered, because a creator says what is paid. */
  said: Rule[]
  /** What the site can only do in part, in a sentence, by the id of a rule in "said". */
  notes?: Record<string, string>
  /** Moments that shall pay coins, and the prompt does not say how many. */
  open?: Moment[]
  /** Contests and events that stand in the prompt with a time, offered the same way. */
  timed?: { contests: Contest[]; events: LaunchCup[] }
  /** Contests that the prompt asks for, however it says so. They count at the launch in place of our usual one, see runsByItself(). */
  asked?: Contest[]
  /** What the prompt says about buybacks, offered the same way. */
  buyback?: BuybackSaid
}

// ---- Status enums ----------------------------------------------------------

export type GameStatus = 'draft' | 'launching' | 'live' | 'failed'
export type JobKind = 'milestone' | 'autofix' | 'request'
export type JobStatus = 'queued' | 'running' | 'passed' | 'failed' | 'cancelled'
export type VersionStatus = 'live' | 'archived' | 'rejected' | 'rolled_back'
export type BugStatus = 'open' | 'fixing' | 'fixed' | 'ignored'
export type EventLevel = 'info' | 'good' | 'warn' | 'bad'

// ---- API shapes ------------------------------------------------------------

export interface PublicConfig extends ConfigTogether {
  brand: typeof BRAND
  chainMode: 'demo' | 'devnet' | 'mainnet'
  aiMode: 'demo' | 'openrouter'
  /** Whether the Higgsfield option can be used on this site right now. */
  higgsfield: boolean
  rpcUrl: string | null
  /** What pump.fun takes of a trade and what of it goes to the game. steps: on the open market it falls with the market cap. toBuilding: percent of the game's part that pays the AI once prizes are open, before that it is all of it. */
  fees: { curve: FeeRate; steps: FeeStep[]; toBuilding: number }
  launch: LaunchTerms
  targetBudgetUsd: number
  starterBudgetUsd: number
  solUsd: number
  autofixMinutes: number
  opsWallet: string | null
  payoutsEnabled: boolean
  /** Stopped for a while, by the owner's hand or because the books are being checked. What is owed is paid later. */
  paused: { payouts: boolean; launches: boolean; building: boolean }
  plugins: Record<PluginId, PluginState>
}

export interface GameCard extends CardTogether {
  id: string
  /** The short name from before pages had the address of the coin. Links use `mint`. */
  slug: string
  name: string
  symbol: string
  description: string
  /** Square coin picture. */
  logo: string
  /** Wide game picture of its own, from the first second on. Never the one of its template, see first-cover.ts. */
  cover: string
  /** painting: an AI is painting a new cover right now. soon: a better one is expected. Null: this one stays. */
  coverComing: 'painting' | 'soon' | null
  template: TemplateId
  /** The other game of a mix of two of ours, see mix.ts. */
  second?: TemplateId
  /** Our test player has seen the part out of that one in the version that is live. Until then no page says that the game has it. */
  secondIn?: true
  creator: string
  /** The address of the coin. Its page is /g/<mint> and its game /play/<mint>. */
  mint: string
  /** The site's own coin. Decided on the server by its address. Show it with the pieces from components/gold.tsx. */
  platform: boolean
  status: GameStatus
  marketCapUsd: number
  change24h: number | null
  volumeUsd: number
  bondProgress: number
  graduated: boolean
  /** registered: launched somewhere else and entered by the owner of the site. Its trading fees are not the game's. */
  origin: 'launched' | 'registered'
  /** Whether there is anything to play. A registered coin has no game at first. */
  hasGame: boolean
  /** Coins can only be won once the AI has built the first version. Until then progress says how far it is, 0 to 1. */
  prizes: { open: true } | { open: false; progress: number; state: 'building' | 'waiting' | 'stopped' }
  /** 0 to 1: how much of the target budget has been earned. */
  budgetProgress: number
  milestone: { id: MilestoneId; name: string; state: 'locked' | 'building' | 'done' }
  versionN: number | null
  players24h: number
  /** What somebody can win right now, in dollars: the event that is on, otherwise the largest contest. */
  prize: { name: string; usd: number; endsAt: number; event: boolean } | null
  /** The most that one rule pays a player today, in whole coins and in dollars. Null when no rule pays coins here right now. */
  rulePay: { coins: number; usd: number; endsAt: number } | null
  createdAt: number
}

export interface MilestoneView {
  id: MilestoneId
  name: string
  goal: string
  costUsd: number
  /** 0 to 1: funding towards this milestone. */
  funded: number
  /** out: the creator has left it out. look: a version with it waits for the creator. */
  state: 'locked' | 'queued' | 'building' | 'done' | 'failed' | 'out' | 'look'
  spentUsd: number
  /** Trading fees that still have to come in before the next try at it can start. The scheduler counts the same. */
  missingUsd: number
  /** What has to be there for that try. Less than costUsd for the first build, for a repair, and for work that goes on. */
  needsUsd: number
}

export interface BuildEvent { id: number; ts: number; level: EventLevel; type: string; message: string; jobId: string | null }
export interface VersionView { n: number; status: VersionStatus; notes: string; createdAt: number; jobKind: JobKind | null; /** Which part of the plan it was built for. */ milestone: MilestoneId | null; /** A picture from its last test. */ picture: string | null; /** Its runs do not come out the same twice, so winners are checked by hand. See BY_HAND_LINE. */ byHand?: true
  /** Which AI wrote it. "creator": an older version that was put back. Missing for versions from before this was written down. */ maker?: Builder | 'creator'
  /** In dollars, with every try that was sent back before it. */ costUsd?: number
  /** A part of the world that the AI thought of by itself. */ part?: string }
export interface BugView { id: string; message: string; source: 'auto' | 'player'; count: number; status: BugStatus; fixedIn: number | null; lastSeen: number }
export interface ScoreRow { wallet: string; score: number; tier: string; ts: number; /** The newest badge this player was given. */ badge?: string }

/** Money in a pot. usd is what it is worth now, in dollars. */
export interface PotView { usd: number; quote: string; coin: string }
/** One round of a contest or one event, as everybody sees it. Its rules were fixed when it started. */
export interface ContestView extends Omit<Contest, 'every' | 'sitOut'> {
  every: Contest['every'] | 'event'
  sitOut: number
  /** Rounds in a row that could not pay and passed their prize on to this one. */
  passed?: number
  /** Contests shorter than a day: the most that all of them together can pay in 24 hours, an estimate like the prize. */
  dayUsd?: number
  /** false: as it stands, this is too little to send to its winners, so the round would pass it on. */
  pays?: boolean
  /** What a player should know about the prize right now, in a sentence. */
  note?: string | null
  /** With holdCap: what somebody has to hold for the first prize, in a sentence. It stands beside the prize. */
  holdLine?: string
  /** An event only. */
  line: string
  twist: CupInput['twist'] | null
  state: 'waiting' | 'running' | 'paying' | 'done' | 'called_off'
  /** A round that needs three players only: how many are there, with those who sit it out and up to a few more than it needs. */
  rivals?: number
  startsAt: number
  endsAt: number
  /** What the winners share. An estimate until the round has ended, or until an event has started. */
  prizeUsd: number
  board: ScoreRow[]
}
/** What rules can pay in coins today, from the money that is really there. An estimate until the day is over. */
export interface RulePot {
  /** The ids of the rules that pay coins and are switched on and built. */
  rules: string[]
  /** All rules together, in whole coins and in dollars. */
  coins: number
  usd: number
  /** What players have been promised of it so far today, in whole coins. It can be more than there is: then everybody gets a part. */
  promised: number
  /** What a player has to hold, now and when the day ends. */
  minHold: number
  endsAt: number
  /** How long the payment that runs now collects. It was fixed when it began, so a change of the creator counts from the next one. */
  hours?: number
  /** The rulebook says something else already, and it counts from the next payment. */
  older?: true
}
export interface RoundResult {
  id: string
  name: string
  endedAt: number
  /** Coins that rules paid. Nobody won against anybody: rank is 0, and whoever got the most stands first. */
  rules?: true
  /** A payment of its own for one run, after a person looked at it. Its end is the moment in which they said yes. */
  later?: true
  /** So many more were paid than are listed. waiting: how many of all of them do not have their coins yet. */
  more?: number
  waiting?: number
  /** When the last of these coins was sent. Null while some are on their way. */
  paidAt?: number | null
  /** So many more runs would have won, and a person looks at them. When winners is empty nobody else won. */
  looked?: number
  winners: {
    wallet: string; rank: number; coin: string; paid: boolean
    /** Still owed, but the treasury does not hold enough coins right now. */
    short?: true

    /** Of the payment on the chain. The demo has none. */
    signature?: string
  }[]
}
/** A round that ended while somebody was still playing. next: their run counts for the round that came after it. */
export interface RoundNews { name: string; next: boolean }
/** A change of the rules, in a sentence. */
export interface RuleChange { ts: number; text: string }
/** An item with what counts right now. price is already in coins of today. */
export interface ShopItem extends Item { /** How many can still be sold. */ left: number | null; /** Why nobody can buy it right now. */ closed: string | null }

export interface GameDetail extends GameCard, DetailTogether {
  prompt: string
  builder: Builder
  higgsfield: boolean
  /** What the AI is working on or about to start. */
  activeJob: { id: string; kind: JobKind; milestone: MilestoneId | null; status: 'queued' | 'running'; line?: InLine } | null
  links: Draft['links']
  economy: Economy
  controls: Manifest['controls']
  scoreLabel: string
  milestones: MilestoneView[]
  budget: { earnedUsd: number; /** The part of it that this site put in at the start. */ starterUsd: number; spentUsd: number; availableUsd: number; targetUsd: number }
  shop: ShopItem[]
  /** Of what the creator decided about the build, only what everybody may read. */
  settings: Settings
  /** So many ideas of the creator wait on the plan. Their words are private until the AI starts. Missing when there are none. */
  ideas?: number
  /** A finished version the creator looks at before players get it. live: the moment in which it goes live by itself. */
  tryout?: { milestone: MilestoneId | null; live: number }
  dials: DialView[]
  moments: Moment[]
  /** What a rule cannot change in this game, because it is not in it. */
  without: Without[]
  /** Rules that wait for the AI, by id. */
  waitingRules: string[]
  /** Rules that were only for a while, and that time is over. */
  closedRules?: string[]
  /** How many wallets are in each hand-picked group, by group id. The wallets themselves are left out of `economy`. */
  handPicked: Record<string, number>
  treasury: {
    address: string; usd: number; quote: string; coin: string; earnedUsd: number
    pots: Record<PotId, PotView>
    /** What it has done so far. coins are whole coins. */
    done: { prizeCoins: number; burnedCoins: number; buildUsd: number }
  }
  /** When coins are bought back next, one line for each thing that starts it. Empty when nothing is set aside for it. */
  buybacks?: BuybackView[]
  /** What is running, then what waits: planned events, and contests whose first round has not started. Empty while treasuries are locked. */
  contests: ContestView[]
  /** Null when no rule pays coins right now. */
  rulePot: RulePot | null
  /** The owner of the site has stopped payouts for a while. What is won stays owed, but nobody knows when it is paid, so no page may name a time. */
  payoutsPaused: boolean
  /** Rounds that are over and whose winners are being worked out or whose coins are being bought. */
  counting?: { id: string; name: string; endedAt: number; /** Its best runs are being played again. */ checking?: true }[]
  results: RoundResult[]
  changes: RuleChange[]
  /** What a trade of this coin pays right now. */
  fees: FeeRate
  /** address: the curve on pump.fun. ammPool: its pool on PumpSwap, once it is there. */
  pool: { address: string | null; ammPool: string | null; place: Place; priceUsd: number; priceQuote: number; quoteRaised: number; quoteTarget: number }
  versions: VersionView[]
  bugs: BugView[]
  leaderboard: ScoreRow[]
  nextAutofixAt: number | null
  plugins: Plugins
  /** Where card packs are offered right now, worked out by the server from the live version. */
  spots: Spot[]
}

export interface PlayerState {
  wallet: string | null
  /** Whole coins, rounded down. */
  balance: number
  /** The holder tier. Its perks already include those of the player's groups. */
  tier: Tier
  /** Names of the groups the player belongs to, and badges they were given. */
  groups: string[]
  badges: string[]
  /** itemId -> how many the player owns or may use for free. Unlocks and cosmetics are 1. */
  inventory: Record<string, number>
  /**
   * Rules that can still count for this player, and how often: right tier, right group, limit not used up, built into the game.
   * The second argument of gameRule() in bridge.ts. A rule that is not here must not reach the game.
   */
  rules: Record<string, number>
  /** Coins on their way to this player. */
  coming: Coming[]
  /** How often rules can still pay this player coins today, over all rules together. */
  coinRules?: number
  /** Contests this player sits out because of a recent win: their id, and when they can win again. */
  rests?: Record<string, number>
  /** A run of the player that stands on no board, in a round that is not settled yet, and why, as a sentence. */
  off?: { score: number; line: string }
  /** Runs in this game that would have won and that a person looks at, or has looked at. As in EarnedIn.back. */
  back?: PrizeBack[]
}

export interface Coming {
  /** Why, as a sentence, for example "When a boss is beaten" or "Best of the day, place 2". */
  text: string
  /** Whole coins. */
  coins: number
  /** It can still become less: the run is not over, or the day's limit may be reached. */
  upTo: boolean
  /** When it is paid. */
  at: number
  /** What the player has to do first, or why it waits, as a sentence. */
  needs?: string
}

/** Coins that a treasury has sent to a player. */
export interface Payment { /** Why, for example "Best of the day, place 2". */ text: string; coins: number; at: number }
/** Everything one wallet has earned in one game. */
export interface EarnedIn {
  game: Pick<GameCard, 'slug' | 'mint' | 'name' | 'symbol' | 'logo'>
  /** What has been sent, in whole coins, and in dollars at the price of today. */
  paid: number
  paidUsd: number
  /** The newest first, five at most. */
  payments: Payment[]
  coming: Coming[]
  /** Runs of the last 30 days that would have won and did not come out the same, or that we could not play again in time. */
  back?: PrizeBack[]
}
/** What GET /api/earned answers, the game with the newest coins first. */
export interface Earned { games: EarnedIn[]; paidUsd: number }

/** What the server made of a rule that came true. The page around the game shows it and does the rest, like a line of text or the offer of a pack. */
export interface RuleHit {
  rule: string
  /** What the player got. coins are whole coins, paid when the day is over. */
  given: ({ do: 'item'; item: string; name: string } | { do: 'badge'; name: string } | { do: 'coins'; coins: number })[]
  /** Why something was not given, as a sentence for the player. */
  note: string | null
}

/** What a game may know about its player. Never the wallet address or money that is on its way: passing a whole PlayerState does not compile. */
export type GamePlayer = Omit<PlayerState, 'wallet' | 'rules' | 'coming' | 'off' | 'back'> & { wallet?: never; rules?: never; coming?: never; off?: never; back?: never }

export type PlaySettings = Pick<Settings, 'dials' | 'look' | 'minutes'>
/** What POST /api/games/[slug]/session answers. */
export interface PlaySession {
  sessionId: string
  version: number
  player: PlayerState
  /** The creator's values, with the twist of a running event on top. This is what the game plays with. */
  settings: PlaySettings
  /** Every run needs a seed of the server, and seals while it is played. See fair-wire.ts. */
  fair?: true
  /** What this player has saved in this game, see saves.ts. Null: nothing yet, or signed out. Missing: a match, or nobody could read it, and then nothing is written either. */
  save?: Saved | null
}

/**
 * What the browser signs. In demo mode there is no chain, so it confirms an intent instead.
 * transaction: the wallet signs and sends it.
 * sign: the wallet only signs. The signed bytes go back to our server, which checks, stores and sends them.
 */
export type Signable =
  | { kind: 'transaction'; base64: string; intent: string }
  | { kind: 'sign'; base64: string; intent: string }
  | { kind: 'demo'; intent: string }

/** Where a coin trades. moving: the curve is full and pump.fun has not opened the pool yet, so for a moment nobody can trade. */
export type Place = 'curve' | 'moving' | 'pool'
/** Hundredths of a percent of a trade. creator: the game's part. lp: stays in the pool. */
export interface FeeRate { totalBps: number; creatorBps: number; protocolBps: number; lpBps: number }
/** From this market cap on, in SOL. */
export interface FeeStep { capSol: number; creatorBps: number; totalBps: number }

/** What pump.fun gives every new coin today. The last four are whole units as text, for working out the first buy. */
export interface LaunchTerms {
  startCapSol: number
  /** The curve is full at this market cap, and the coin moves to the open market. */
  fullCapSol: number
  fees: FeeRate
  /** Taken on top of a buy in the same moment in which the coin is made, so also of the first buy. */
  firstSlotTaxBps: number
  vToken: string
  vQuote: string
  realToken: string
  /** Account rent and network fees of a launch, in lamports. */
  launchCost: string
}

/** fills: this buy empties the curve. */
export interface QuoteView { side: 'buy' | 'sell'; amountIn: string; amountOut: string; minOut: string; feeQuote: string; fees: FeeRate; priceImpact: number; fills: boolean }

export interface ApiError { error: string; code?: string }
