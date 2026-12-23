import { z } from 'zod'

// Shared by the browser, the API, the worker and the AI builder.
// USD is always an integer number of micros (1 USD = 1_000_000).
// Quote (SOL) and coin amounts are always base-unit integers as decimal strings.

export const BRAND = {
  name: 'Coinop',
  tagline: 'Launch a coin. Get a game.',
  description: 'Launch a coin and get a 3D browser game that uses it as its currency. Trading fees pay an AI to build it.',
} as const

export const COIN_DECIMALS = 6
export const COIN_SUPPLY = 1_000_000_000
export const QUOTE_DECIMALS = 9
export const USDC_DECIMALS = 6
export const USD = 1_000_000

/** The library. What the server knows about each one is in server/ai/genres.ts. Not all of them have to exist on disk yet. */
export const TEMPLATES = {
  fps: { name: 'Arena shooter', blurb: 'First-person waves, weapons and headshots.', cover: '/brand/covers/fps.png' },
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
  dash: { name: 'Rooftop dash', blurb: 'Three lanes, endless speed, one more try.', cover: '/brand/covers/dash.png' },
  towers: { name: 'Valley defence', blurb: 'Build towers, stop the march.', cover: '/brand/covers/towers.png' },
  blocks: { name: 'Block frontier', blurb: 'Dig, build and last the night.', cover: '/brand/covers/blocks.png' },
  farm: { name: 'Little farm', blurb: 'Plant, fish and sell before the season ends.', cover: '/brand/covers/farm.png' },
  tycoon: { name: 'Workshop tycoon', blurb: 'Start with one machine, end with a factory.', cover: '/brand/covers/tycoon.png' },
  tactics: { name: 'Squad tactics', blurb: 'Four units, one grid, think before you move.', cover: '/brand/covers/tactics.png' },
  striker: { name: 'Cage football', blurb: 'Four against four, first touch to top corner.', cover: '/brand/covers/striker.png' },
  golf: { name: 'Tiny golf', blurb: 'Nine odd holes, as few strokes as you can.', cover: '/brand/covers/golf.png' },
  puzzle: { name: 'Gem trays', blurb: 'Match, chain and beat the goal.', cover: '/brand/covers/puzzle.png' },
  party: { name: 'Wobble run', blurb: 'Thirty racers, one obstacle course, few qualify.', cover: '/brand/covers/party.png' },
  rhythm: { name: 'Night beat', blurb: 'Hit the notes, keep the crowd dancing.', cover: '/brand/covers/rhythm.png' },
  city: { name: 'Open town', blurb: 'Drive, walk, deliver, get away.', cover: '/brand/covers/city.png' },
  cards: { name: 'Card duel', blurb: 'Build a deck, summon, outsmart.', cover: '/brand/covers/cards.png' },
} satisfies Record<string, { name: string; blurb: string; cover: string }>
export type TemplateId = keyof typeof TEMPLATES
export const TEMPLATE_IDS = Object.keys(TEMPLATES) as [TemplateId, ...TemplateId[]]

export const BUILDERS = ['claude', 'chatgpt'] as const
export type Builder = (typeof BUILDERS)[number]

// ---- Milestones -----------------------------------------------------------
// Shares of the target budget. They add up to 100.

export const MILESTONES = [
  { id: 'playable', name: 'First playable', share: 1, goal: 'Turn the closest template into this game: name, theme, tuning, controls. It must be fun for one minute.' },
  { id: 'core', name: 'Core gameplay', share: 9, goal: 'Replace template behaviour with the mechanics the creator asked for. Clear goal, clear fail state, tight controls.' },
  { id: 'world', name: 'World and art', share: 20, goal: 'Build the setting: level layout, props, lighting, sky, textures. It should look like its own game, not a template.' },
  { id: 'economy', name: 'Coin economy', share: 15, goal: 'Wire the coin in: shop, item effects, holder tier perks, rewards screen. Nothing paid may be required to finish a run.' },
  { id: 'depth', name: 'Depth and progression', share: 25, goal: 'More enemies, levels, a boss or finale, difficulty curve, and a reason to come back.' },
  { id: 'polish', name: 'Polish and sound', share: 20, goal: 'Animation, impact, camera, sound, menus, touch controls and performance.' },
  { id: 'upkeep', name: 'Upkeep fund', share: 10, goal: 'Pays for hourly bug fixes and creator change requests.' },
] as const
export type MilestoneId = (typeof MILESTONES)[number]['id']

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
  /** Whole coins, for example 2500. */
  price: z.number().int().positive().max(COIN_SUPPLY),
  kind: z.enum(['unlock', 'consumable', 'cosmetic']),
  /** What the game code reads. For example effect "damage" with value 1.25. */
  effect: z.object({ key: id, value: z.number().min(-1000).max(1000) }),
})
export type Item = z.infer<typeof itemSchema>

export const tierSchema = z.object({
  id,
  name: z.string().trim().min(1).max(24),
  /** Whole coins a wallet must hold. The first tier is always 0. */
  minHold: z.number().int().min(0).max(COIN_SUPPLY),
  perks: z.object({
    scoreMultiplier: z.number().min(1).max(3).default(1),
    extraLives: z.number().int().min(0).max(5).default(0),
    /** Discount on in-game items, percent. */
    discount: z.number().int().min(0).max(90).default(0),
    /** Free-form unlock keys the game code checks, for example "gold-skin" or "night-mode". */
    unlocks: z.array(id).max(8).default([]),
  }),
})
export type Tier = z.infer<typeof tierSchema>

export const rewardsSchema = z.object({
  enabled: z.boolean().default(true),
  /** Share of the treasury paid out per daily round, percent. */
  dailyTreasuryPercent: z.number().min(0).max(10).default(3),
  winners: z.number().int().min(1).max(50).default(10),
  /** Whole coins a wallet must hold to win. Raises the cost of farming with fresh wallets. */
  minHoldToWin: z.number().int().min(0).max(COIN_SUPPLY).default(10_000),
})
export type Rewards = z.infer<typeof rewardsSchema>

export const economySchema = z
  .object({ items: z.array(itemSchema).max(12), tiers: z.array(tierSchema).min(1).max(6), rewards: rewardsSchema })
  .superRefine((e, ctx) => {
    const unique = (xs: string[], label: string) => {
      if (new Set(xs).size !== xs.length) ctx.addIssue({ code: 'custom', message: `${label} ids must be unique` })
    }
    unique(e.items.map((i) => i.id), 'Item')
    unique(e.tiers.map((t) => t.id), 'Tier')
    if (e.tiers[0]?.minHold !== 0) ctx.addIssue({ code: 'custom', message: 'The first tier must be open to everyone (0 coins)' })
    e.tiers.forEach((t, i) => {
      const prev = e.tiers[i - 1]
      if (prev && t.minHold <= prev.minHold) ctx.addIssue({ code: 'custom', message: `${t.name} must need more coins than ${prev.name}` })
    })
  })
export type Economy = z.infer<typeof economySchema>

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
  place: z.enum(['menu', 'shop', 'world']),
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
  'coinop|collector\\W*crypt|collectorcrypt|jupiter|phantom|solflare|official\\w*|support|help|verif\\w*|confirm\\w*|wallets?|error|seed|www|https?',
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
      spots: z.array(spotSchema).min(1).max(3)
        .refine((spots) => new Set(spots.map((s) => s.id)).size === spots.length, 'Spot ids must be unique'),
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
  title: z.string().trim().min(1).max(48),
  tagline: z.string().trim().max(120),
  controls: z.array(z.object({ keys: z.string().max(24), action: z.string().max(40) })).max(12),
  /** Score plausibility limits. The server rejects anything above them. */
  scoring: z.object({ label: z.string().max(20), maxPerSecond: z.number().positive().max(100_000), maxPerRun: z.number().positive().max(1e9) }),
  theme: z.object({
    primary: hex, secondary: hex, accent: hex, sky: hex, ground: hex, fog: hex,
    time: z.enum(['dawn', 'day', 'dusk', 'night']),
    weather: z.enum(['clear', 'fog', 'rain', 'snow', 'embers']),
  }),
  /** Template specific tuning. Each template documents its own keys. */
  params: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])),
})
export type Manifest = z.infer<typeof manifestSchema>

// ---- Draft (what the create page collects before launch) --------------------
// Two steps, in this order: the coin, then the game. The dev buy travels next to
// the draft. There is no template field on purpose: the server picks it, so
// nobody pays an AI to turn a racing base into a shooter.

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
  builder: z.enum(BUILDERS),
  /** Make this game's pictures with Higgsfield instead of the OpenRouter image model. */
  higgsfield: z.boolean().default(false),
  economy: economySchema,
  plugins: pluginsSchema.default({}),
})
export type Draft = z.infer<typeof draftSchema>

/** What the server works out from the prompt. Free for most prompts: a model is only asked when the words do not settle it. */
export interface GamePlan {
  template: TemplateId
  /** loose: nothing in the library is close, so the AI has more to rebuild. */
  fit: 'good' | 'loose'
  /** Suggested tiers, shop and rewards. The creator can edit them. */
  economy: Economy
}

// ---- Status enums ----------------------------------------------------------

export type GameStatus = 'draft' | 'launching' | 'live' | 'failed'
export type JobKind = 'milestone' | 'autofix' | 'request'
export type JobStatus = 'queued' | 'running' | 'passed' | 'failed' | 'cancelled'
export type VersionStatus = 'live' | 'archived' | 'rejected' | 'rolled_back'
export type BugStatus = 'open' | 'fixing' | 'fixed' | 'ignored'
export type EventLevel = 'info' | 'good' | 'warn' | 'bad'

// ---- API shapes ------------------------------------------------------------

export interface PublicConfig {
  brand: typeof BRAND
  chainMode: 'demo' | 'devnet' | 'mainnet'
  aiMode: 'demo' | 'openrouter'
  /** Whether the Higgsfield option can be used on this site right now. */
  higgsfield: boolean
  rpcUrl: string | null
  /** Account rent and network fees of a launch, in lamports. */
  launchCost: string
  fees: { totalBps: number; meteoraBps: number; treasuryBps: number; opsBps: number }
  startCapUsd: number
  bondCapUsd: number
  targetBudgetUsd: number
  starterBudgetUsd: number
  solUsd: number
  autofixMinutes: number
  opsWallet: string | null
  payoutsEnabled: boolean
  plugins: Record<PluginId, PluginState>
}

export interface GameCard {
  id: string
  slug: string
  name: string
  symbol: string
  description: string
  /** Square coin picture. */
  logo: string
  /** Wide game picture: the template's until the game has its own. */
  cover: string
  template: TemplateId
  creator: string
  mint: string | null
  status: GameStatus
  marketCapUsd: number
  change24h: number | null
  volumeUsd: number
  bondProgress: number
  graduated: boolean
  /** 0 to 1: how much of the target budget has been earned. */
  budgetProgress: number
  milestone: { id: MilestoneId; name: string; state: 'locked' | 'building' | 'done' }
  versionN: number | null
  players24h: number
  createdAt: number
}

export interface MilestoneView {
  id: MilestoneId
  name: string
  goal: string
  costUsd: number
  /** 0 to 1: funding towards this milestone. */
  funded: number
  state: 'locked' | 'queued' | 'building' | 'done' | 'failed'
  spentUsd: number
}

export interface BuildEvent { id: number; ts: number; level: EventLevel; type: string; message: string; jobId: string | null }
export interface VersionView { n: number; status: VersionStatus; notes: string; createdAt: number; jobKind: JobKind | null }
export interface BugView { id: string; message: string; source: 'auto' | 'player'; count: number; status: BugStatus; fixedIn: number | null; lastSeen: number }
export interface ScoreRow { wallet: string; score: number; tier: string; ts: number }

export interface GameDetail extends GameCard {
  prompt: string
  builder: Builder
  higgsfield: boolean
  /** What the AI is working on or about to start. */
  activeJob: { id: string; kind: JobKind; milestone: MilestoneId | null; status: 'queued' | 'running' } | null
  links: Draft['links']
  economy: Economy
  controls: Manifest['controls']
  scoreLabel: string
  milestones: MilestoneView[]
  budget: { earnedUsd: number; spentUsd: number; availableUsd: number; targetUsd: number }
  treasury: { address: string; usd: number; quote: string; coin: string; earnedUsd: number }
  pool: { address: string | null; dammPool: string | null; priceUsd: number; priceQuote: number; quoteRaised: number; quoteTarget: number }
  versions: VersionView[]
  bugs: BugView[]
  leaderboard: ScoreRow[]
  nextAutofixAt: number | null
  nextRewardAt: number | null
  plugins: Plugins
}

export interface PlayerState {
  wallet: string | null
  /** Whole coins, rounded down. */
  balance: number
  tier: Tier
  /** itemId -> how many the player owns. Unlocks and cosmetics are 1. */
  inventory: Record<string, number>
}

/** What a game may know about its player. Never the wallet address: passing a whole PlayerState does not compile. */
export type GamePlayer = Omit<PlayerState, 'wallet'> & { wallet?: never }

/**
 * What the browser signs. In demo mode there is no chain, so it confirms an intent instead.
 * transaction: the wallet signs and sends it.
 * sign: the wallet only signs. The signed bytes go back to our server, which checks, stores and sends them.
 */
export type Signable =
  | { kind: 'transaction'; base64: string; intent: string }
  | { kind: 'sign'; base64: string; intent: string }
  | { kind: 'demo'; intent: string }

export interface QuoteView { side: 'buy' | 'sell'; amountIn: string; amountOut: string; minOut: string; feeQuote: string; priceImpact: number; newMarketCapUsd: number }

export interface ApiError { error: string; code?: string }
