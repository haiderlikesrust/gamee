import { hear } from '../director'
import { blankEconomy, describeBuyback, describeContest, describeRule, type Terms } from '../rules'
import { economySchema, type Contest, type Economy, type TemplateId } from '../types'
import { templateManifest } from './ai/plan'
import { readBuyback } from './ai/read/buyback'
import { readSentence } from './ai/read'

// The examples on /docs. A creator can copy every one of them, so none may promise something the site does not do. What
// "the site makes of it" is not written down here: it comes from the same code that reads the words of a creator.
// tests/docs.test.ts holds every example to that.

export const COIN = 'GLOW'

/** The shop, the ladder and the groups that the examples talk about. */
export const EXAMPLE: Economy = economySchema.parse({
  ...blankEconomy(),
  items: [
    { id: 'lamp', name: 'Brass lamp', description: 'A warm light on your belt. Only for the look.', price: 5000, kind: 'cosmetic', effect: { key: 'skin', value: 1 } },
    { id: 'boots', name: 'Quick boots', description: 'You run a little faster, in every run.', price: 60_000, kind: 'unlock', effect: { key: 'speed', value: 1.1 } },
    { id: 'spare', name: 'Spare lantern', description: 'One more life in your next run.', price: 2500, usd: 0.05, kind: 'consumable', effect: { key: 'lives', value: 1 } },
  ],
  tiers: [
    { id: 'everyone', name: 'Everyone', minHold: 0, perks: {} },
    { id: 'silver', name: 'Silver', minHold: 100_000, perks: { scoreMultiplier: 1.1, discount: 10 } },
    { id: 'gold', name: 'Gold', minHold: 1_000_000, perks: { scoreMultiplier: 1.25, extraLives: 1, discount: 25, unlocks: ['gold'], items: ['lamp'] } },
  ],
  groups: [
    { id: 'regulars', name: 'Regulars', who: { kind: 'days', days: 5 }, perks: { extraLives: 1 } },
    { id: 'first', name: 'First hundred', who: { kind: 'early', first: 100 }, perks: { items: ['lamp'] } },
    { id: 'champions', name: 'Champions', who: { kind: 'won', times: 1 }, perks: { discount: 20 } },
  ],
})

export const termsOf = (t: TemplateId): Terms => ({ symbol: COIN, economy: EXAMPLE, moments: templateManifest(t).moments })

export interface Said { said: string; into: string; /** The AI has to build it first. */ words: boolean }
/** One sentence of a creator, read the way the page of the rules reads it. */
export function ruleSaid(said: string, t: TemplateId): Said {
  const r = readSentence(said, termsOf(t))
  if (!r.rule) throw new Error(`No rule: ${said}: ${r.problem}`)
  return { said, into: describeRule(r.rule, termsOf(t)), words: r.words }
}

/** By what somebody wants. game: whose moments the sentence is about. */
export const RULES = [
  { title: 'Reward skill', rules: [
    { game: 'fps', said: 'Every headshot gives 50 points' },
    { game: 'slasher', said: 'When the golem is beaten, give the badge Giant slayer' },
    { game: 'racer', said: 'When a lap is finished without a crash, give 20% more speed for 10 seconds' },
  ] },
  { title: 'Pay players in your coin', rules: [
    { game: 'fps', said: 'When a boss is beaten, give 500 coins once a day' },
    { game: 'football', said: 'When a goal is scored, give 200 coins, 3 times a day' },
    { game: 'blocks', said: 'When a night is survived, give 250 coins once a day' },
  ] },
  { title: 'Bring people back', rules: [
    { game: 'slasher', said: 'When somebody plays 3 days in a row, give 1000 coins' },
    { game: 'fps', said: 'When a run reaches 10000 points, give 400 coins once a day' },
  ] },
  { title: 'Thank your holders', rules: [
    { game: 'slasher', said: 'Gold holders get an extra life when a run starts' },
  ] },
  { title: 'Make the launch special', rules: [
    { game: 'fps', said: 'In the first hour after the launch, when an enemy falls give 100 coins' },
  ] },
  { title: 'Change the mood', rules: [
    { game: 'racer', said: 'When the player takes the lead, it turns to night' },
    { game: 'fps', said: 'When somebody finds a hidden door, the lights go out for ten seconds' },
  ] },
] as const satisfies readonly { title: string; rules: readonly { game: TemplateId; said: string }[] }[]

export const CONTESTS = ['Every 30 minutes the best 3 share 4%', 'Every day the best 10 players share 10% of the prize pot', 'Every week the best 20 players share 30% of the prize pot'] as const
export function contestSaid(said: string): { said: string; into: string; contest: Contest } {
  const { contest } = readSentence(said, termsOf('fps'))
  if (!contest) throw new Error(`No contest: ${said}`)
  return { said, into: describeContest(contest, COIN), contest }
}

export const BUYBACKS = ['Use 30% of the fees for buybacks, every hour', 'Buy back after every $500 traded', 'No buybacks'] as const
export function buybackSaid(said: string): { said: string; into: string } {
  const b = readBuyback(said, termsOf('fps'), true)
  if (!b) throw new Error(`Nothing about buybacks: ${said}`)
  return { said, into: [b.percent === 0 ? 'No money is set aside for buybacks.' : b.percent !== undefined ? `${b.percent}% of the treasury’s fees are set aside for buybacks.` : '', ...b.buybacks.map((x) => describeBuyback(x, COIN))].filter(Boolean).join(' ') }
}

/** What somebody types into the box of the studio, and what becomes of it. */
export const STUDIO = [
  { said: 'Make the second boss slower, but let it throw rocks', is: 'add', becomes: 'A card on the plan. The AI builds it when its turn comes.' },
  { said: 'Do the graphics before the shop', is: 'next', becomes: 'A new order of the plan. Free.' },
  { said: 'Never change the colours', is: 'lock', becomes: 'A lock. The colours are compared after every build and put back. Free.' },
  { said: 'It must load in under 5 seconds', is: 'check', becomes: 'A test for every new version. Free.' },
  { said: 'Show me every new version first', is: 'set', becomes: 'New versions wait for your yes, a day at most. Free.' },
  { said: 'Spend at most $5 a day', is: 'set', becomes: 'A limit for new things a day. Free.' },
  { said: 'Pause building', is: 'pause', becomes: 'Nothing new starts until you say so. Repairs go on. Free.' },
  { said: 'Go back to version 4', is: 'versions', becomes: 'Opens your versions. You see what is different before anything happens. Free.' },
  { said: 'Send the building money to my wallet', is: 'cash', becomes: 'Refused. Money for building can only be spent on building.' },
] as const
export function studioSaid(said: string): string {
  const h = hear(said)
  return 'does' in h ? h.does[0]!.do : 'opens' in h ? h.opens : h.not
}

export interface GameExample { id: TemplateId; prompt: string }
/** One description for every game we have. The words alone have to lead to that game. */
export const PROMPTS: readonly GameExample[] = [
  { id: 'fps', prompt: 'A first-person shooter in a lighthouse town at night. Take it back house by house, find the four fuses, and hold the harbour until the boat comes. You lose when the big lamp goes out.' },
  { id: 'royale', prompt: 'A battle royale on a frozen lake. Everybody parachutes in with nothing, searches fishing huts for gear, and the ice breaks from the outside in. The last one standing wins.' },
  { id: 'slasher', prompt: 'A knight with a sword climbs a sleeping stone giant. Each blow wakes another part of it. Parry its hands, break the crystals, and finish it at the heart.' },
  { id: 'motorsport', prompt: 'A realistic car race above the sea with eight fast cars, two laps. The rivals brake late and leave no room. Your car is white with one gold stripe, and fans cheer behind the walls.' },
  { id: 'boatrace', prompt: 'A realistic power boat race around buoys below high cliffs, three laps. The sea is rough, the boats jump off the waves, and a crowd cheers from the harbour wall.' },
  { id: 'hunt', prompt: 'A realistic hunt for deer and wild boars in an old forest at sunrise. Read the wind, stay low, one good shot, then carry it to the camp for more points.' },
  { id: 'planerace', prompt: 'A realistic plane race through tall striped gates, low over the sea and along the mountains, three laps. In free flight everybody can take off and fly wherever they want.' },
  { id: 'bikerace', prompt: 'A realistic motorbike race on a road above the sea, eight riders and two laps. They lean until their knees touch the ground, and the last bend decides who wins. Your bike is black and yellow.' },
  { id: 'gunrace', prompt: 'Armed sports cars race over a coast road above the sea at dusk. Machine guns on every bonnet knock rivals out for a moment, and gates on the road fill the guns. Two laps, first over the line wins.' },
  { id: 'racer', prompt: 'Drift noodle carts down a mountain road at night, three laps, seven rivals. Every clean drift fills the boost. Spill the soup and you slow down.' },
  { id: 'football', prompt: 'A football game five against five on a beach at sunset. Barefoot players, a wooden stand full of fans, and big waves behind the goal.' },
  { id: 'carball', prompt: 'Rocket cars play football on the roof of a skyscraper in the rain. Glass walls, neon goals, four minutes, most goals win.' },
  { id: 'runner', prompt: 'A frog jumps from teacup to teacup up into the clouds. Some cups tip over, some shoot you up. A storm climbs behind you, and falling ends the run.' },
  { id: 'dash', prompt: 'Run over the roofs of a city made of paper, three lanes, always forward. Jump over chimneys, slide under washing lines, and stay ahead of the scissors.' },
  { id: 'towers', prompt: 'A tower defence game in a tea garden. Snails march to the teapot, and you build frogs, mushrooms and beehives beside the path. Ten waves, and a giant slug at the end.' },
  { id: 'blocks', prompt: 'A block world on a floating island. Dig for ore by day, build walls before dark, and light four beacons before the seventh night.' },
  { id: 'cards', prompt: 'A card duel between rival bakers in a village square. Dough creatures fight, a hot oven gives strength, and the last bakery with a chimney standing wins.' },
  { id: 'puzzle', prompt: 'A match three puzzle on a moonlit market stall. Swap gems to fill orders, chains light the lanterns, and every tray has a small twist. No timer.' },
]

/** The same wish, said badly and said well. */
/** Two of our games in one description. */
export const MIXED = 'A kart race on a frozen lake. Every kart has a gun on the roof, so you shoot the other drivers out of your way. Three laps, and the first one home wins.'

export const BETTER = [
  { weak: 'Make a fun game', strong: 'Climb a clock tower as a little ghost. Jump from gear to gear, catch bells for points, and do not get squashed. The run ends when you fall.', why: 'The first one names no game at all. The second says who you are, what you do and how it ends.' },
  { weak: 'A shooter with good graphics', strong: 'A first-person shooter in a flooded subway station. Slow, tense, few bullets. Something moves under the water. Get the generator running and reach the last train.', why: 'The AI cannot build “good”. It can build a place, a mood and a goal.' },
  { weak: 'A game like that famous one with the plumber', strong: 'Run and jump through a garden where the plants are bigger than you. Bounce on mushrooms, ride a snail, and rescue the gardener at the top.', why: 'Names and characters of others cannot be used. Say what you like about that game instead.' },
] as const

export interface Recipe { name: string; text: string; economy: Pick<Economy, 'treasury'>; says: readonly string[] }
const parse = (treasury: object) => ({ treasury: economySchema.shape.treasury.parse(treasury) })
const contest = (said: string, id: string) => ({ ...contestSaid(said).contest, id })
/** Whole setups, checked by the same schema as those of a creator. */
export const recipes = (): Recipe[] => [
  { name: 'Quick and loud', text: 'For the first evening. A new round every half hour, so there is always one that ends soon.',
    economy: parse({ fees: { prizes: 80, events: 0, build: 0, burn: 20 }, shop: { prizes: 80, events: 0, burn: 20 }, contests: [contest(CONTESTS[0], 'fast'), contest(CONTESTS[1], 'day')] }),
    says: ['When a run reaches 10000 points, give 400 coins once a day'] },
  { name: 'Slow and steady', text: 'For a game people come back to. One big prize a week, something small every day, and money for the AI.',
    economy: parse({ fees: { prizes: 50, events: 0, build: 40, burn: 10 }, shop: { prizes: 60, events: 0, burn: 40 }, contests: [contest(CONTESTS[2], 'week')] }),
    says: ['When somebody plays 3 days in a row, give 1000 coins', 'When a boss is beaten, give 500 coins once a day'] },
  { name: 'Big nights', text: 'For a community that meets. Most of it is saved until you plan an event.',
    economy: parse({ fees: { prizes: 20, events: 70, build: 0, burn: 10 }, shop: { prizes: 20, events: 70, burn: 10 }, contests: [contest(CONTESTS[1], 'day')] }),
    says: ['When the golem is beaten, give the badge Giant slayer'] },
]
