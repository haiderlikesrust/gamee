import { createHash } from 'node:crypto'
import { SPOT_LINES, spotTitleProblem, type Manifest, type Spot, type Without } from '../../types'
import { GENRES, negatedIn, type Mood } from './genres'

// Turns a prompt into a look and a mood without a model. Everything is
// derived from the text, so the same prompt always gives the same result.

/** Stable numbers from text. */
export function seeded(text: string) {
  let block = createHash('sha256').update(text).digest()
  let i = 0
  const next = () => {
    if (i + 4 > block.length) { block = createHash('sha256').update(block).digest(); i = 0 }
    const n = block.readUInt32BE(i) / 2 ** 32
    i += 4
    return n
  }
  return { next, pick: <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)]! }
}

// ---- Names that belong to somebody else --------------------------------------

const NAMES = Object.values(GENRES).flatMap((g) => g.famous)

/** Every famous name in genres.ts, and names that do not stand for one kind of game. Matched as whole words. */
const FRANCHISES = [
  ...NAMES.flatMap(([, ...names]) => names),
  'nba(?: (?:jam|street|2k ?\\d*))?', '2k2\\d', 'nhl(?: \\d+)?', 'super bowl', 'nfl', 'madden(?: \\d+)?', 'retro bowl', 'blitz the league', 'haikyuu', 'dunkers', 'slam dunk anime', 'space jam', 'mighty ducks', 'lebron(?: james)?', 'michael jordan', 'kobe bryant', 'steph(?:en)? curry', 'shaq', 'gretzky',
  'league of legends', 'dota', 'flappy bird', 'angry birds', 'pac\\W?man', 'metroid', 'mega ?man', 'cuphead', 'among us', 'clash royale', 'clash of clans', 'tamagotchi', 'wordle', 'nintendo', 'playstation', 'xbox', 'steam',
  'overwatch', 'atreus', 'dante', 'bowser', 'link\'?s awakening', 'wow', 'formula (?:1|one)', 'ferrari', 'lamborghini', 'porsche', 'mustang', 'tesla',
  'jedi', 'sith', 'darth vader', 'lightsaber', 'star trek', 'marvel', 'avengers', 'spider-?man', 'iron ?man', 'hulk', 'thanos', 'batman', 'superman', 'joker', 'dc comics', 'gandalf', 'hobbit', 'john wick', 'james bond', '007', 'terminator', 'matrix', 'predator', 'jurassic park', 'ninja turtles', 'tmnt', 'sasuke', 'goku', '(?<!in |as )one piece', 'luffy', 'attack on titan', 'bleach', 'evangelion', 'roblox', 'disney', 'pixar', 'mickey', 'elsa', 'shrek', 'minions?', 'spongebob', 'simpsons', 'rick and morty', 'barbie', 'lego', 'stranger things', 'pepe',
]
const wholeWords = (names: string[], flags: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${names.join('|')})(?:'s)?(?![\\p{L}\\p{N}])`, flags)
const FRANCHISE = wholeWords(FRANCHISES, 'giu')

/** Words above that are also ordinary words. Alone they are fine in a description, never as a name. */
const COMMON = new Set(['destiny', 'halo', 'steam', 'matrix', 'predator', 'joker', 'minion', 'minions', 'bleach', 'doom', 'hades', 'mustang', 'burnout', 'quake', 'wow', 'apex', 'uncharted', 'dante', 'celeste', 'sonic', 'link', 'tesla', 'for honor', 'wipeout', 'pacific rim', 'civilization', 'into the breach', 'overcooked', 'just dance', 'osu', 'dnd',
  'satisfactory', 'conjuring', 'outrun', 'out run', 'zoro', 'poe', 'wot', 'scp', 'ddr', 'superhot', 'incredibox', 'it takes two', 'getting over it', 'chained together', 'sleeping dogs', 'dead cells', 'delta force', 'time crisis', 'killing floor', 'killer instinct', 'midnight club', 'road rash',
  'red baron', 'black flag', 'age of war', 'once human', 'green hell', 'cube world', 'coral island', 'lost ark', 'grim dawn', 'breaking bad', 'big ambitions', 'cut the rope', 'two dots', 'block blast', 'magic tiles', 'monster train', 'dungeon defenders', 'little nightmares', 'layers of fear', 'ice climber', 'ice climbers',
  'bed wars', 'bedwars', 'egg wars', 'eggwars', 'sky wars', 'skywars', 'sky block', 'skyblock', 'plate up', 'pizza tower', 'battle chess', 'auto chess', 'battle brothers', 'idle miner', 'supermarket simulator', 'gas station simulator', 'bus simulator', 'goat simulator', 'grow a garden', 'magic survival', 'blood strike', 'army of ruin', 'death must die', 'jump king', 'tower of hell', 'watermelon game', 'stranger things', 'triple town', 'world of goo', 'free fire', 'freefire', 'head soccer', 'top trumps', 'the long dark', 'cooking fever', 'cooking madness', 'big lebowski', 'project zero', 'space jam', 'dark and darker', 'solo leveling', 'crab game', 'schedule i', 'schedule 1',
  'far cry', 'neon white', 'neon abyss', 'risk of rain', 'rogue tower', 'tiny wings', 'color switch', 'royal match', 'rolling sky', 'score hero', 'duel masters', 'bad north', 'pavlov', 'dunkers', 'barony', 'starfield', 'sonic forces', 'fieldrunners', 'field runners', 'halo wars', 'police simulator', 'card shop simulator', 'car mechanic simulator', 'critical ops', 'diner dash'])

export function franchisesIn(text: string): string[] {
  return [...new Set([...text.matchAll(FRANCHISE)].map((m) => m[0].toLowerCase()))]
}
/** Names that must not appear in running text. */
export const strictFranchisesIn = (text: string) => franchisesIn(text).filter((f) => !COMMON.has(f))

/** What is wrong with a place the AI offers card packs at, as a sentence, or null. Players read both lines inside the game. */
export function placeProblem(p: Pick<Spot, 'title' | 'line'>): string | null {
  const name = strictFranchisesIn(p.title)[0]
  if (name) return `"${name}" in the title "${p.title}" belongs to someone else.`
  const wrong = spotTitleProblem(p.title)
  if (wrong) return `The title "${p.title}" does not work. ${wrong}`
  return p.line && !(SPOT_LINES as readonly string[]).includes(p.line) ? `The line "${p.line}" is not one of: ${SPOT_LINES.map((l) => `"${l}"`).join(', ')}.` : null
}

/** What somebody means when they name a famous game: a mood, never its content. */
const MOODS = NAMES.map(([mood, ...names]) => ({ mood, famous: wholeWords(names, 'giu') }))

// ---- Settings ----------------------------------------------------------------

type Theme = Manifest['theme']
interface Setting { id: Mood; words: RegExp; adjectives: string[]; theme: Theme }

/** Fire as something that burns. "You fire at the others" and "a fire truck" are not lava. */
const FIRE = '(?:(?<=\\b(?:shoots?|breathes?|spits?|throws?|of|with|on|the) )fire|(?<!\\b(?:you|i|we|they|he|she|to|can|guns?|weapons?|tanks?|ships?|cannons?|that|open|friendly|camp) )fire(?! (?:at|on|back|the|a|your|my|their|missiles?|rockets?|shots?|shells?|bullets?|cannons?|arrows?|guns?|by|trucks?|engines?|stations?|fighters?)\\b))'

const theme = (primary: string, secondary: string, accent: string, sky: string, ground: string, fog: string, time: Theme['time'], weather: Theme['weather']): Theme => ({ primary, secondary, accent, sky, ground, fog, time, weather })

const SETTINGS: Setting[] = [
  { id: 'ice', words: /\b(ice|icy|snow\w*|frozen|frost\w*|arctic|winter|glacier|norse|viking)\b/gi, adjectives: ['Frost', 'Rime', 'Glacier', 'Icicle', 'Winter'], theme: theme('#2f93d6', '#f2f7fc', '#ff9a3d', '#4f8fdc', '#dce9f7', '#a9cdf2', 'dawn', 'snow') },
  { id: 'fire', words: new RegExp(`\\b(lava|${FIRE}|volcan\\w*|hell|hellish|demon\\w*|inferno|ember\\w*|ash|burn\\w*|underworld)\\b`, 'gi'), adjectives: ['Ember', 'Cinder', 'Ashen', 'Scorch', 'Magma'], theme: theme('#e4572e', '#3a2a2a', '#ffc145', '#4a1f1a', '#2c2324', '#6b2c1f', 'dusk', 'embers') },
  { id: 'neon', words: /\b(neon|cyber\w*|synth\w*|retro|hacker|futur\w*|tokyo|android|robot\w*|mechs?|city)\b/gi, adjectives: ['Neon', 'Voltage', 'Cobalt', 'Static', 'Circuit'], theme: theme('#2de2e6', '#ff3864', '#f6f740', '#10122b', '#1b1d3a', '#231b46', 'night', 'rain') },
  { id: 'space', words: /\b(space\w*|planet\w*|galax\w*|stars?|starship\w*|moon|orbit\w*|alien\w*|asteroid\w*|cosmic|mars)\b/gi, adjectives: ['Orbit', 'Nova', 'Zenith', 'Comet', 'Parallax'], theme: theme('#8f7bff', '#c9d2ff', '#5fffc2', '#0b0d1e', '#2a2d45', '#171a33', 'night', 'clear') },
  { id: 'jungle', words: /\b(jungle|forest|tree\w*|swamp|garden|nature|elf|elves|fairy|dinosaur\w*|monkey|ape)\b/gi, adjectives: ['Moss', 'Thicket', 'Canopy', 'Fern', 'Verdant'], theme: theme('#2f9e57', '#ecc873', '#ff6f3c', '#5cc4d4', '#3f8a3c', '#9fdcc0', 'day', 'fog') },
  { id: 'desert', words: /\b(desert|sand\w*|dune\w*|egypt\w*|pharaoh|cowboy\w*|western|wasteland|canyon)\b/gi, adjectives: ['Dune', 'Mirage', 'Sirocco', 'Sandglass', 'Mesa'], theme: theme('#d4573a', '#fbe6bd', '#14a39a', '#5a9bd8', '#dd9f52', '#f7cb94', 'dusk', 'clear') },
  { id: 'sea', words: /\b(ocean|sea|pirate\w*|island\w*|beach|underwater|shark\w*|ships?|water|tropical)\b/gi, adjectives: ['Tide', 'Coral', 'Brine', 'Lagoon', 'Driftwood'], theme: theme('#0f8fd8', '#fff1cf', '#ff5a4a', '#2fa8f0', '#f0d080', '#9bdaf8', 'day', 'clear') },
  { id: 'dark', words: /\b(zombie\w*|horror|ghost\w*|vampire\w*|graveyard|haunted|undead|dark|night|scary|gothic|skeleton\w*)\b/gi, adjectives: ['Moonlit', 'Dusk', 'Shadow', 'Raven', 'Midnight'], theme: theme('#8aa36b', '#5a5f73', '#d64545', '#1b2030', '#2d3136', '#2a3140', 'night', 'fog') },
  { id: 'sweet', words: /\b(candy|cute|cozy|kawaii|cats?|kittens?|dogs?|pupp(?:y|ies)|frog\w*|duck\w*|bunny|pastel|toys?|food|cake)\b/gi, adjectives: ['Sugar', 'Pocket', 'Bubble', 'Button', 'Marzipan'], theme: theme('#ff6fa3', '#fff0d6', '#3fb4f5', '#74c4ff', '#86dc80', '#ffcfe4', 'day', 'clear') },
  { id: 'war', words: /\b(wars?|warfare|warzone|soldier\w*|military|army|sniper\w*|tanks?|battle\w*|commando|trench\w*|spec ops)\b/gi, adjectives: ['Iron', 'Outpost', 'Ridge', 'Sable', 'Flint'], theme: theme('#7c8a45', '#d3bd80', '#e85c1f', '#7f9dba', '#7d6d48', '#cdb68c', 'dawn', 'fog') },
]
const PLAIN: Omit<Setting, 'words'> = { id: 'plain', adjectives: ['Copper', 'Lantern', 'Ripple', 'Kite', 'Marble', 'Juniper', 'Signal'], theme: theme('#2f7fe0', '#fff1cf', '#ff8f2e', '#46aef0', '#6cc04c', '#a9d8fb', 'day', 'clear') }

/** The same colour a few degrees further round the colour wheel. It stays as strong as it was, which mixing two colours does not. */
function turnHue(hex: string, degrees: number) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min
  if (!d) return hex
  const h = (max === r ? (g - b) / d + 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 + degrees
  const light = (max + min) / 2, a = d / 2 // half the spread between the strongest and the weakest channel
  const channel = (n: number) => { const k = (((n + h / 30) % 12) + 12) % 12; return Math.round((light - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255).toString(16).padStart(2, '0') }
  return `#${channel(0)}${channel(8)}${channel(4)}`
}

/** The world the words describe. A famous name in the prompt only decides when nothing else does. */
export function settingFor(prompt: string): Omit<Setting, 'words'> {
  const text = prompt.replace(/['\u2019]/g, ' ').split(/[,;:!?()\n]+|\.(?=\s|$)/).map((s) => s.replace(/\s+/g, ' ').trim().toLowerCase()).join(' , ')
  const find = (re: RegExp) => [...text.matchAll(re)].map((m) => ({ at: m.index, end: m.index + m[0].length }))
  const names = MOODS.flatMap(({ mood, famous }) => find(famous).map((f) => ({ ...f, id: mood })))
  const owned = find(FRANCHISE)
  const words = SETTINGS.flatMap((s) => find(s.words).map((f) => ({ ...f, id: s.id }))).filter((w) => !owned.some((o) => o.at < w.end && w.at < o.end))
  const isNegated = negatedIn(text, [...words, ...owned])
  const wanted = words.filter((w) => !isNegated(w))
  const hits = (s: Setting) => wanted.filter((w) => w.id === s.id).length
  const best = SETTINGS.reduce((a, b) => hits(b) > hits(a) ? b : a)
  const implied = names.find((n) => !isNegated(n))?.id
  return (hits(best) ? best : SETTINGS.find((s) => s.id === implied)) ?? PLAIN
}

/**
 * A palette for this game. When the words name no setting it is the template's own, which was tuned by eye
 * for that scenery. Two games with the same setting differ a little in hue. A game that has no weather or no
 * time of day keeps its own: "clear the ice" is no reason for snow over a table.
 */
export function themeFor(text: string, seed: string, own?: Theme, without: readonly Without[] = []): Theme {
  const setting = settingFor(text)
  const base = setting.id === 'plain' && own ? own : setting.theme
  const r = seeded(`theme:${seed}`)
  const turn = (hex: string, most: number) => turnHue(hex, (r.next() * 2 - 1) * most)
  return { ...base, primary: turn(base.primary, 16), accent: turn(base.accent, 12), ground: turn(base.ground, 7), ...(own && without.includes('time') && { time: own.time }), ...(own && without.includes('weather') && { weather: own.weather }) }
}
