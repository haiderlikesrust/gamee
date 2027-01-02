import { createHmac } from 'node:crypto'
import { isAddress } from './auth'
import { kvGet, kvSet } from './db'
import { env, LONGEST_SITE, seedGiven, seedProblems } from './env'
import { siteIsLocal } from './http'
import { keeperState, LOW_KEEPER } from './keeper'
import { sameSeed } from './launch'

// What is still missing in the settings before real visitors with real money come: /api/production. The site and the worker
// have settings of their own, so the worker writes down what it has found in its own when it starts, and the site puts both
// together. Nothing here ever holds or shows a value, only names and sentences.

const WORKER = 'settings.worker'
/** The same as without the line. With less, the first version of a game does not fit in, and a new coin waits for its first fees. */
const FIRST_VERSION_USD = 1
/** Both sides work with these, so they have to say the same. The seed is compared by sameSeed(). */
const SAME = ['CHAIN_MODE', 'AI_MODE', 'SITE_URL', 'SESSION_SECRET', 'OPS_WALLET', 'PAYOUTS_ENABLED', 'STARTER_BUDGET_USD', 'PARTS', 'DESIGN_FIRST'] as const

type Side = 'site' | 'worker'
/** missing: not without this. better: it runs, but worse. last: on the day it opens. */
type Level = 'missing' | 'better' | 'last'
interface Found { setting: string; level: Level; say: string }
interface Report { at: number; found: Found[]; checked: string[]; marks: Record<string, string> }

/** Whoever reads this one cannot work out the value, but the same value always has the same one. */
const markOf = (name: string, value: unknown) => createHmac('sha256', String(value ?? '')).update(`settings.v1.${name}`).digest('base64url').slice(0, 22)

/** The settings of the process that asks. */
export function lookAt(side: Side, now = Date.now()): Report {
  const e = env(), found: Found[] = [], checked = new Set<string>()
  const given = (name: string) => !!process.env[name]?.trim()
  const see = (setting: string, level: Level, wrong: boolean, say: string) => {
    checked.add(setting)
    if (wrong && !found.some((f) => f.setting === setting)) found.push({ setting, level, say })
  }
  see('CHAIN_MODE', 'missing', e.CHAIN_MODE !== 'mainnet', 'Set it to mainnet. Until then coins are play money or test money.')
  see('AI_MODE', 'missing', e.AI_MODE !== 'openrouter', 'Set it to openrouter. Until then no real AI builds anything.')
  see('OPENROUTER_API_KEY', 'missing', !e.OPENROUTER_API_KEY, 'The key from openrouter.ai. Without it no game is built.')
  see('SITE_URL', 'missing', siteIsLocal() || !e.SITE_URL.startsWith('https://'), 'The public address of the site, beginning with https://. Every coin points to it for good.')
  see('SITE_URL', 'missing', new URL(e.SITE_URL).origin.length > LONGEST_SITE, `It may have ${LONGEST_SITE} characters at most, or no launch fits into one transaction.`)
  see('SESSION_SECRET', 'missing', (e.SESSION_SECRET?.length ?? 0) < 32, 'It needs 32 random characters or more. It signs people in.')
  see('TREASURY_SEED', 'missing', !seedGiven(), 'It needs 32 random characters or more. It opens every treasury, so keep it on paper too, in two places.')
  see('TREASURY_SEED', 'missing', seedProblems().length > 0, 'It may only have letters, digits and + / = . : _ - in it.')
  see('OPS_WALLET', 'missing', !e.OPS_WALLET || !isAddress(e.OPS_WALLET), 'The address of your expenses wallet, never its key. It receives the part that pays the AI.')
  see('RPC_URL', 'missing', !e.RPC_URL, 'Your paid Solana connection.')
  see('PAYOUTS_ENABLED', 'better', !e.PAYOUTS_ENABLED, 'Set it to true once you have seen fees arrive. Until then no treasury pays prizes, buybacks or building.')
  see('STARTER_BUDGET_USD', 'better', e.STARTER_BUDGET_USD < FIRST_VERSION_USD, `Set it to ${FIRST_VERSION_USD}, or take the line out. With less, a new coin waits for its first fees before the AI starts.`)
  see('FAIR_PLAY', 'better', e.FAIR_PLAY === 'off', 'Take the line out. With off, a made-up score can win a prize.')
  see('ROOMS_URL', 'better', !e.ROOMS_URL, 'The address of the rooms program. Without it nobody can play together.')
  see('PLOOT_TEST_GAMES', 'better', given('PLOOT_TEST_GAMES'), 'Take the line out. It shows games that are not finished.')
  see('TREASURY_SEED_OLD', 'better', !!e.TREASURY_SEED_OLD, 'Take the line out when every treasury has moved to the new seed.')
  // Not wrong, but a line from the time of cheaper models is easily forgotten.
  for (const name of ['MODEL_CLAUDE', 'MODEL_CHATGPT', 'MODEL_PLANNER', 'MODEL_FIXER', 'MODEL_IMAGE']) if (given(name)) see(name, 'better', true, 'This line picks a model by hand. Take it out to get the one that the site has chosen.')
  if (side === 'site') {
    see('ADMIN_WALLETS', 'missing', !(e.ADMIN_WALLETS ?? '').split(',').some((w) => isAddress(w.trim())), 'The address of your own wallet. Without it nobody can open /admin and stop something.')
    see('BROWSER_RPC_URL', 'missing', !e.BROWSER_RPC_URL && (!e.RPC_URL || hasKey(e.RPC_URL)), 'A Solana connection that visitors may see. RPC_URL has a key in it or is empty, so no wallet can connect.')
    see('BROWSER_RPC_URL', 'better', hasKey(e.BROWSER_RPC_URL), 'It looks as if there is a key in it, and every visitor can read this address. Let the key work for your own domain only, where you got it.')
    see('SITE_PASSWORD', 'last', given('SITE_PASSWORD'), 'The site is locked. Empty it and press Deploy when everybody may come in.')
  } else {
    see('BACKUP_MIRROR', 'better', !e.BACKUP_MIRROR, 'A second place for the backups, on another disk. Without it they die with this one.')
  }
  return { at: now, found, checked: [...checked], marks: Object.fromEntries(SAME.map((name) => [name, markOf(name, e[name])])) }
}

/** Paid connections carry their key in the path or behind a question mark. */
function hasKey(url: string | undefined): boolean {
  const u = url ? URL.parse(url) : null
  return !!u && (!!u.search || !!u.username || !!u.password || u.pathname.length > 1)
}

/** Only for the worker, when it starts. */
export const noteSettings = () => kvSet(WORKER, lookAt('worker'))

interface Line { setting: string; where: string; todo: string }
export interface ProductionView {
  ready: boolean
  /** One sentence for somebody who only reads the first lines. */
  summary: string
  missing: Line[]
  better: Line[]
  last: Line[]
  /** Not in the settings, but nothing goes on without it. */
  alsoNeeded: string[]
  /** Looked at and right. */
  fine: string[]
  worker: { running: boolean; settingsReadAt: string | null }
}

export function productionView(now = Date.now()): ProductionView {
  const site = lookAt('site', now), worker = kvGet<Report>(WORKER) ?? null, lease = kvGet<{ until: number }>('worker.lease')
  const running = lease !== undefined && lease.until > now
  const lines: Record<Level, Line[]> = { missing: [], better: [], last: [] }
  const put = (level: Level, setting: string, where: string, todo: string) => { lines[level].push({ setting, where, todo }) }

  for (const f of site.found) put(f.level, f.setting, worker?.found.some((w) => w.setting === f.setting && w.say === f.say) ? 'site and worker' : 'site', f.say)
  for (const f of worker?.found ?? []) if (!site.found.some((s) => s.setting === f.setting && s.say === f.say)) put(f.level, f.setting, 'worker', f.say)
  if (worker) {
    const other = SAME.filter((name) => site.marks[name] !== worker.marks[name]) as string[]
    if (!sameSeed()) other.push('TREASURY_SEED')
    // Where one side has none or a bad one, there is a line about it already.
    for (const name of other) if (!Object.values(lines).flat().some((l) => l.setting === name)) put('missing', name, 'worker', 'The site and the worker have different values. Copy the one of the site to the worker and deploy the worker.')
  }

  const alsoNeeded: string[] = [], keeper = keeperState()
  if (!running) alsoNeeded.push('The worker is not running. Its log says why. Without it nothing is built and nothing is paid.')
  else if (!worker) alsoNeeded.push('The worker has not said anything about its settings yet. Deploy it once, so that it runs this version.')
  if (env().CHAIN_MODE !== 'demo') {
    if (keeper && keeper.sol < LOW_KEEPER) alsoNeeded.push(`Send 0.1 SOL to the keeper wallet ${keeper.address}. It pays the network fees.`)
    else if (!keeper && running) alsoNeeded.push('The worker has not seen its keeper wallet yet. If this stays, run "npm run chain:setup" in the worker.')
  }

  const bad = new Set(Object.values(lines).flat().map((l) => l.setting)), open = lines.missing.length + alsoNeeded.length
  return {
    ready: open === 0,
    summary: open ? `Not ready: ${open === 1 ? 'one thing is' : `${open} things are`} missing.` : lines.last.length ? 'Ready. Only the last step is left.' : 'Ready.',
    missing: lines.missing, better: lines.better, last: lines.last, alsoNeeded,
    fine: [...new Set([...site.checked, ...(worker?.checked ?? [])])].filter((name) => !bad.has(name)),
    worker: { running, settingsReadAt: worker ? new Date(worker.at).toISOString() : null },
  }
}
