import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { parseEnv } from 'node:util'
import { z } from 'zod'
import { urlProblem, type Where } from '../../../rooms/ask'
import { macOf, roomsKey } from '../../../rooms/key'
import { packIdSchema, type PluginId, type PluginState } from '../types'
// secret.ts needs this file too. Both only ask each other while they run, never while they load.
import { sessionSecret } from './secret'

// Next loads .env.local itself. The worker and scripts do not, so load it here.
// loadEnvFile never overrides variables that are already set.
const written: Record<string, string | undefined>[] = []
for (const file of ['.env.local', '.env']) {
  const full = path.join(/* turbopackIgnore: true */ process.cwd(), file)
  if (!existsSync(/* turbopackIgnore: true */ full)) continue
  process.loadEnvFile(full)
  written.push(parseEnv(readFileSync(/* turbopackIgnore: true */ full, 'utf8')))
}

/**
 * The website and the worker do not read every line of .env.local alike: for Next a $ begins the name of another setting,
 * for Node it is only a $. With such a seed the website would launch coins whose treasury the worker cannot open.
 */
const READ_ALIKE = /^[\w+/=.:-]*$/
/** Sentences about seeds with other signs in them, in the file or in the environment. Never the value itself. */
export const seedProblems = (from: Record<string, string | undefined>[] = [...written, process.env]): string[] =>
  ['TREASURY_SEED', 'TREASURY_SEED_OLD'].filter((name) => from.some((f) => !READ_ALIKE.test(f[name]?.trim() ?? '')))
    .map((name) => `${name} may only have letters, digits and + / = . : _ - in it, because the website and the worker read other signs differently`)

/** What a program needs to start, and nothing of ours. */
const FOR_CHILDREN = /^(path|pathext|systemroot|systemdrive|windir|comspec|temp|tmp|tmpdir|home|homedrive|homepath|userprofile|username|user|logname|shell|appdata|localappdata|programdata|(common)?program(files|w6432).*|allusersprofile|public|os|number_of_processors|processor_.*|lang|language|lc_.*|tz|display|wayland_display|xauthority|xdg_.*|dbus_session_bus_address|fontconfig_.*|ld_library_path)$/i
/** For every program that is started from here. Without it, the browser that plays untrusted games would get the seed and every API key. */
export const childEnv = (): Record<string, string> =>
  Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined && FOR_CHILDREN.test(e[0])))

/** The same for a library that starts its program by itself. fn has to do that before it returns. */
export function withoutSecrets<T>(fn: () => T): T {
  const [all, few] = [{ ...process.env }, childEnv()]
  for (const name of Object.keys(all)) if (!(name in few)) delete process.env[name]
  try { return fn() } finally { Object.assign(process.env, all) }
}

const blankAsUndefined = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v)
const str = () => z.preprocess(blankAsUndefined, z.string().trim().optional())
const num = (fallback: number, min: number, max: number) =>
  z.preprocess(blankAsUndefined, z.coerce.number().min(min).max(max).default(fallback))
const oneOf = <const T extends readonly [string, ...string[]]>(values: T, fallback: T[number]) =>
  z.preprocess(blankAsUndefined, z.enum(values).default(fallback as never)) as unknown as z.ZodType<T[number]>

const int = (fallback: number, min: number, max: number) =>
  z.preprocess(blankAsUndefined, z.coerce.number().int().min(min).max(max).default(fallback))
/** Comma separated. Left empty it is the fallback, never an empty list. */
const list = (item: z.ZodType<string>, fallback: string, clean = (v: string) => v) =>
  z.preprocess((v) => String(blankAsUndefined(v) ?? fallback).split(',').map((x) => clean(x.trim())).filter(Boolean), z.array(item).min(1))

/**
 * Countries where no pack is offered. The start is Jupiter's "Prohibited Localities" (terms of use, read 2026-12-22):
 * US with its territories, which have codes of their own. "Republic of China" can be read two ways, so CN, HK, MO and TW.
 * Crimea has no code and shows up as UA or RU. RU and BY are under sanctions. The rest is named there one by one.
 */
const BLOCKED = 'US,PR,GU,VI,AS,MP,UM,CN,HK,MO,TW,SG,MM,CI,CU,CD,IR,IQ,LY,ML,NI,KP,SO,SD,SY,YE,ZW,UA,RU,BY'

const schema = z.object({
  CHAIN_MODE: oneOf(['demo', 'devnet', 'mainnet'], 'demo'),
  AI_MODE: oneOf(['demo', 'openrouter'], 'demo'),
  SITE_URL: z.preprocess(blankAsUndefined, z.url().default('http://localhost:3000')),
  SESSION_SECRET: str(),
  ADMIN_WALLETS: str(),
  OPS_WALLET: str(),
  OPENROUTER_API_KEY: str(),
  HIGGSFIELD_KEY_ID: str(),
  HIGGSFIELD_KEY_SECRET: str(),
  DEMO_AI_LIMIT_USD: num(5, 0, 1000),
  /** What short questions to a small model may cost in one day, for all visitors together: the plan of a new game, a rule in somebody's own words. After that the words alone decide. */
  PLANS_USD_PER_DAY: num(5, 0, 1000),
  /** on: before the first code of a new game the AI writes a plan for it, and the build is compared with its starting game, see design.ts and differs.ts. off: neither, also for games that have a plan. */
  DESIGN_FIRST: oneOf(['on', 'off'], 'on'),
  /** on: new coins get finished parts to take, protected files, and what no part does is built as a step of its own, see ai/parts.ts, where it is read, and ai/missing-part.ts. off: none of it for new coins. What is protected in a game stays so. */
  PARTS: oneOf(['on', 'off'], 'on'),
  MODEL_CLAUDE: z.preprocess(blankAsUndefined, z.string().default('anthropic/claude-opus-5.6')),
  MODEL_CHATGPT: z.preprocess(blankAsUndefined, z.string().default('openai/gpt-6.2-sol')),
  MODEL_PLANNER: z.preprocess(blankAsUndefined, z.string().default('anthropic/claude-haiku-5.5')),
  MODEL_FIXER: z.preprocess(blankAsUndefined, z.string().default('anthropic/claude-opus-5.6')),
  MODEL_IMAGE: z.preprocess(blankAsUndefined, z.string().default('openai/gpt-image-2.6-sunburst')),
  RPC_URL: str(),
  BROWSER_RPC_URL: str(),
  KEEPER_KEYPAIR_PATH: z.preprocess(blankAsUndefined, z.string().default('./keys/keeper.json')),
  TREASURY_SEED: str(),
  /** Only while games move to a new seed: the one before, so that treasuries which have not moved yet still open. */
  TREASURY_SEED_OLD: str(),
  PAYOUTS_ENABLED: z.preprocess((v) => String(v ?? '').trim().toLowerCase() === 'true', z.boolean()),
  TARGET_BUDGET_USD: num(30, 5, 100000),
  STARTER_BUDGET_USD: num(1, 0, 50),
  /** New games that get starter money and a picture in one day, for the whole site. The ones after that get it as soon as their own creator fees come in. */
  STARTERS_A_DAY: int(60, 0, 100_000),
  OPS_HAIRCUT_BPS: num(1000, 0, 9000),
  AUTOFIX_INTERVAL_MINUTES: num(60, 1, 10080),
  /** Browsers that the worker has open at the same time to test games. Without a graphics card each one takes all the processor it gets. */
  BROWSERS_AT_ONCE: int(2, 0, 8),
  /** Games that are built at the same time. Empty: two, and two more for each place where one can be tested, because a build mostly waits for the AI. */
  BUILDS_AT_ONCE: z.preprocess(blankAsUndefined, z.coerce.number().int().min(1).max(40).optional()),
  /** Test programs, with commas between them, like http://tester:3500. Each lends its browsers to the worker, also from another server. See tester/index.ts. */
  TESTERS: z.preprocess(blankAsUndefined, z.string().refine((v) => v.split(',').every((x) => /^https?:$/.test(URL.parse(x.trim())?.protocol ?? '')), 'must be addresses like http://tester:3500, with commas between them').optional()),
  /** The key of the test programs, the same on both sides. On one server a file will do, which the worker writes. */
  TESTERS_KEY: z.preprocess(blankAsUndefined, z.string().trim().regex(/^[\w-]{32,200}$/, 'must be 32 letters and digits or more').optional()),
  TESTERS_KEY_FILE: str(),
  DATA_DIR: z.preprocess(blankAsUndefined, z.string().default('./data')),
  // Where the worker puts its copies of DATA_DIR, and a second place on another disk. See backups.ts.
  BACKUP_DIR: str(),
  BACKUP_MIRROR: str(),
  /** Where the rooms program is, like https://rooms.example.com. Empty: nobody plays together here, and no page has a word about it. See docs/ROOMS.md. */
  ROOMS_URL: str(),
  /** Its key. Usually empty: then it is made from SESSION_SECRET, and "npm run rooms:key" prints the same one. Another number makes another key. */
  ROOMS_KEY: str(),
  ROOMS_KEY_NUMBER: int(1, 1, 1_000_000),
  /** The web server writes the key into this file when it starts, and the rooms program next to it reads it there. So nobody has to copy it. */
  ROOMS_KEY_FILE: str(),
  /**
   * on: whoever wins is played again before the payment. off: a score counts as the browser sent it, as before there were
   * tapes. Only for a machine that cannot start a browser. See docs/FAIR-PLAY.md.
   */
  FAIR_PLAY: oneOf(['on', 'off'], 'on'),
  /** Room for the tapes of players on the disk. When it is full no new ones are taken, and their prizes are looked at by hand. */
  FAIR_TAPES_MB: int(2048, 16, 1_000_000),
  COLLECTOR_CRYPT_MODE: oneOf(['off', 'link', 'live'], 'off'),
  COLLECTOR_CRYPT_API_KEY: str(),
  COLLECTOR_CRYPT_APPROVAL: str(),
  JUPITER_API_KEY: str(),
  JUPITER_APPROVAL: str(),
  COUNTRY_HEADER: z.preprocess(blankAsUndefined, z.string().trim().toLowerCase().regex(/^[a-z0-9-]+$/, 'must be the name of a request header').optional()),
  BLOCKED_COUNTRIES: list(z.string().regex(/^[A-Z]{2}$/, 'must be two letter country codes with commas between them'), BLOCKED, (v) => v.toUpperCase()),
  PACKS_ALLOWED: list(packIdSchema, 'pokemon_25,pokemon_50'),
  PACKS_PER_DAY: int(3, 0, 1000),
  PACK_USD_PER_DAY: num(100, 0, 100000),
})

/** An approval note says who agreed and on which day. "yes", "pending" or a day that has not come yet is no approval. */
function agreed(note: string | undefined) {
  const day = note?.match(/\b20\d\d-\d\d-\d\d\b/)?.[0]
  if (!note || !day || !/\p{L}{2,}/u.test(note)) return false
  // One day of room, because the owner's calendar can be ahead of the server's.
  return Date.parse(day) <= Date.now() + 86_400_000
}

/** With the longest name and a first buy, a launch is then exactly as large as Solana allows. scripts/chain-prove.ts measures it. */
export const LONGEST_SITE = 28
/** Settings that meant something before coins launched on pump.fun. */
const GONE = ['TRADE_FEE_BPS', 'START_CAP_USD', 'BOND_CAP_USD', 'PLATFORM_MINT']

function load() {
  const env = schema.parse(process.env)
  const gone = GONE.filter((name) => process.env[name]?.trim())
  if (gone.length) console.warn(`[settings] ${gone.join(', ')} no longer ${gone.length === 1 ? 'does' : 'do'} anything and can go from .env.local. pump.fun sets the fees and the prices, and your own coin is chosen on the admin page.`)
  const problems: string[] = []
  if (env.AI_MODE === 'openrouter' && !env.OPENROUTER_API_KEY) problems.push('AI_MODE=openrouter needs OPENROUTER_API_KEY')
  if (!env.HIGGSFIELD_KEY_ID !== !env.HIGGSFIELD_KEY_SECRET) problems.push('HIGGSFIELD_KEY_ID and HIGGSFIELD_KEY_SECRET belong together: set both or neither')
  const rooms = env.ROOMS_URL ? urlProblem(env.ROOMS_URL) : null
  if (rooms) problems.push(rooms)
  if (env.ROOMS_KEY && !/^[\w-]{43}$/.test(env.ROOMS_KEY)) problems.push('ROOMS_KEY is not a key. Leave it out, and it is made from SESSION_SECRET')
  // The key in the source code would let anybody into the rooms. Without a program there is nothing to get into.
  // With a file for the key both programs are on one server, and there the site's own secret will do, see secret.ts.
  if (env.ROOMS_URL && !env.ROOMS_KEY && !env.ROOMS_KEY_FILE && !env.SESSION_SECRET && !/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|[^/:]+\.localhost)([:/]|$)/i.test(env.SITE_URL)) problems.push('ROOMS_URL needs SESSION_SECRET, because the key of the rooms program is made from it')
  if (env.CHAIN_MODE !== 'demo') {
    if (!env.OPS_WALLET) problems.push('OPS_WALLET is required: it receives the expenses fee')
    if (!env.TREASURY_SEED || env.TREASURY_SEED.length < 32) problems.push('TREASURY_SEED must be at least 32 characters')
    problems.push(...seedProblems())
    if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) problems.push('SESSION_SECRET must be at least 32 characters')
    if (env.CHAIN_MODE === 'mainnet') {
      if (!env.RPC_URL) problems.push('RPC_URL is required on mainnet')
      if (!env.SITE_URL.startsWith('https://')) problems.push('SITE_URL must be your public https domain on mainnet')
      if (new URL(env.SITE_URL).origin.length > LONGEST_SITE) problems.push(`SITE_URL may have ${LONGEST_SITE} characters at most, because the launch of every coin carries it and has to fit in one transaction`)
      if (env.COLLECTOR_CRYPT_MODE === 'live') {
        if (!env.COLLECTOR_CRYPT_API_KEY) problems.push('COLLECTOR_CRYPT_MODE=live needs COLLECTOR_CRYPT_API_KEY')
        if (!agreed(env.COLLECTOR_CRYPT_APPROVAL)) problems.push('COLLECTOR_CRYPT_MODE=live needs COLLECTOR_CRYPT_APPROVAL: who agreed in writing and when, for example "Jane Doe, 2027-01-15"')
        if (!env.COUNTRY_HEADER) problems.push('COLLECTOR_CRYPT_MODE=live needs COUNTRY_HEADER: the header your proxy puts the visitor\'s country in')
      }
    }
  }
  if (problems.length) throw new Error(`Ploot is not configured correctly:\n- ${problems.join('\n- ')}`)
  return env
}

export type Env = ReturnType<typeof load>

let cached: Env | undefined
/** Validated settings. Throws with every problem listed, so a half-configured mainnet never starts. */
export function env(): Env {
  return (cached ??= load())
}

/** Whether there is a seed that is long enough, for code that has no business with the seed itself. */
export const seedGiven = () => (env().TREASURY_SEED?.length ?? 0) >= 32

export function dataPath(...parts: string[]) {
  return path.resolve(/* turbopackIgnore: true */ process.cwd(), env().DATA_DIR, ...parts)
}

/** The key of the rooms program. It opens tickets and lets this site ask questions, and nothing else. */
export const programKey = () => env().ROOMS_KEY ?? roomsKey(sessionSecret(), env().ROOMS_KEY_NUMBER)

/** Where to ask the rooms program, for the questions in rooms/ask.ts. Null: this site has none, and then every game is for one player. */
export function roomsAt(): Where | null {
  const url = env().ROOMS_URL
  return url ? { url, mac: macOf(programKey()) } : null
}

/**
 * What the settings allow right now. The plugin code can only take away from this
 * (the admin off switch, a site that is down), never add to it.
 */
export function pluginStates(): Record<PluginId, PluginState> {
  const e = env()
  const off = (why: string): PluginState => ({ mode: 'off', why })
  // Play money first, whatever the other settings say: a demo site must never reach a real pack.
  if (e.CHAIN_MODE === 'demo') return { jupiter: { mode: 'demo', why: null }, 'collector-crypt': { mode: 'demo', why: null } }

  const packs = e.COLLECTOR_CRYPT_MODE
  if (packs === 'off') return { jupiter: off('Swaps only pay for card packs, and card packs are off.'), 'collector-crypt': off('Card packs are not switched on for this site yet.') }
  if (packs === 'link') return {
    jupiter: off('Players pay for their pack on the official site, so there is nothing to swap here.'),
    // The official site sells real packs, and a test wallet can neither buy nor show one. Unknown countries are blocked. Without the header that is everybody.
    'collector-crypt': e.CHAIN_MODE !== 'mainnet' ? off('The official site only sells for real money, and this site runs on the test network.')
      : e.COUNTRY_HEADER ? { mode: 'link', why: null } : off('Card packs need a country check, and it is not set up on this site yet.'),
  }
  return {
    jupiter: e.CHAIN_MODE === 'devnet' ? off('Swaps have no test network, so they are off here.')
      : e.JUPITER_API_KEY && agreed(e.JUPITER_APPROVAL) ? { mode: 'live', why: null }
      : off('Jupiter has not agreed yet. Until then players bring their own USDC.'),
    'collector-crypt': { mode: 'live', why: null },
  }
}

/** The visitor's country as our proxy reports it, or null when it is not known. */
export function countryOf(headers: Headers): string | null {
  const name = env().COUNTRY_HEADER
  const code = name ? headers.get(name)?.trim().toUpperCase() : undefined
  // Proxies send XX, ZZ or T1 (Tor) when they do not know.
  return code && /^[A-Z]{2}$/.test(code) && code !== 'XX' && code !== 'ZZ' ? code : null
}

/** An unknown country is blocked. Do not ask this in demo mode or for test money on devnet: there it would block everybody. */
export function countryBlocked(country: string | null): boolean {
  return country === null || env().BLOCKED_COUNTRIES.includes(country)
}

export function isAdmin(wallet: string | null | undefined) {
  if (!wallet) return false
  return (env().ADMIN_WALLETS ?? '').split(',').map((w) => w.trim()).filter(Boolean).includes(wallet)
}
