import { readFileSync } from 'node:fs'
import { readEconomy } from '../rules'
import { COIN_DECIMALS, COIN_SUPPLY, manifestSchema, settingsSchema, USD, type DialView, type Economy, type Manifest, type Settings } from '../types'
import { chain } from './chain'
import type { GameRef } from './chain/types'
import { all, get, type GameRow } from './db'
import { dataPath, env } from './env'
import { withGuards } from './guards'
import { fail, logError } from './http'
import { DAY } from './rate'
import { payoutsHeld } from './stops'

// How the rest of the server finds a game, what its creator decided, and what coins are worth.
// Routes and pages get all of this from games.ts.

export const COIN_UNIT = 10n ** BigInt(COIN_DECIMALS)
export const utcDay = (ts: number) => Math.floor(ts / DAY) * DAY

// ---- Games ----------------------------------------------------------------

export const gameById = (id: string) => get<GameRow>('SELECT * FROM games WHERE id = ?', id)
/** Only for the short name itself. What comes in from outside goes through findGame. */
export const gameBySlug = (slug: string) => get<GameRow>('SELECT * FROM games WHERE slug = ?', slug)

/** off: those that the owner took off the site. Everything else on the site knows only the others. */
const live = (where: string, key: string, off = false) => all<GameRow>(`SELECT * FROM games WHERE ${where} AND status = 'live' AND off_at IS ${off ? 'NOT ' : ''}NULL LIMIT 2`, key)

/** A Solana address has 32 to 44 letters and numbers. Its capitals may have been lost on the way here. */
export const looksLikeAddress = (text: string) => /^[A-Za-z0-9]{32,44}$/.test(text)

/** The live coin with this address. One that only differs in capital letters counts as long as it is the only one. */
export function gameByAddress(address: string, off = false): GameRow | undefined {
  if (!looksLikeAddress(address)) return undefined
  const [exact] = live('mint = ?', address, off)
  if (exact) return exact
  const [near, another] = live('mint = ? COLLATE NOCASE', address, off)
  return another ? undefined : near
}

/** People paste addresses with a space, a bracket or the full stop of a sentence, and apps put invisible characters in. */
export function cleanKey(text: string): string {
  let t = text.slice(0, 200)
  try { t = decodeURIComponent(t) } catch { /* a lone percent sign: take it as it is */ }
  return t.replace(/[\s\p{Cf}]+/gu, '').replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '')
}

/**
 * The live game that the last part of an address on this site means. A coin's page has the address of the coin. The short
 * names from before still work, but only when no coin has this address, so nobody can call a coin like the address of another.
 */
export function findGame(text: string, off = false): GameRow | undefined {
  const key = cleanKey(text)
  if (!key) return undefined
  return gameByAddress(key, off) ?? (looksLikeAddress(key) ? undefined : live('slug = ?', key.toLowerCase(), off)[0])
}

/** Wallets that can play and never win anything of this game, whatever the way: no prize, no place, no coins from a rule. Everything that pays somebody asks here. */
export const cannotWin = (row: Pick<GameRow, 'id' | 'creator' | 'treasury'>): ReadonlySet<string> =>
  // Whoever entered the coin of this site by hand decides about its game like a creator.
  new Set([row.creator, row.treasury, ...all<{ w: string }>('SELECT by_wallet w FROM platform_coin WHERE game_id = ?', row.id).map((r) => r.w)])

/** A launched game, or a 404 the page can show. */
export const liveGame = (address: string): GameRow => findGame(address) ?? fail(404, 'not_found', 'There is no game at this address.')

/** For whoever holds the coin of a game that the owner took off the site. They can sell it, and nobody can buy it any more. */
export function tradedGame(address: string, side: 'buy' | 'sell' | null): GameRow {
  const off = findGame(address) ? undefined : findGame(address, true)
  if (off && side === 'buy') fail(409, 'taken_off', `${off.name} was taken off this site, so nobody can buy it here. You can still sell it.`)
  return off ?? liveGame(address)
}

/** A coin from before this site used pump.fun. Its page stays, and nothing is traded or claimed. */
export const isOlder = (row: Pick<GameRow, 'config'>) => row.config !== null

export function gameRef(row: GameRow): GameRef {
  if (!row.mint || !row.pool) fail(409, 'not_launched', 'This coin has not launched yet.')
  if (isOlder(row)) fail(409, 'older_coin', 'This coin is from an older test. It cannot be traded here any more.')
  return { gameId: row.id, mint: row.mint, pool: row.pool, ammPool: row.damm_pool, treasury: row.treasury, road: row.fee_road, origin: row.origin }
}

export function mustOwn(row: GameRow, wallet: string) {
  if (row.creator !== wallet) fail(403, 'not_creator', `Only the wallet that launched ${row.name} can change it.`)
}

export const economyOf = (row: Pick<GameRow, 'economy'>): Economy => readEconomy(row.economy)
/** What the creator set. The hourly check and every playtest use these values too, because that is what players get. */
export const settingsOf = (row: Pick<GameRow, 'settings'>): Settings => settingsSchema.parse(JSON.parse(row.settings))

// ---- Versions -------------------------------------------------------------

const holder = globalThis as unknown as { __plootManifests?: Map<string, Manifest>; __plootBalances?: Map<string, { until: number; value: Promise<bigint> }> }
const manifests = (holder.__plootManifests ??= new Map())
const balances = (holder.__plootBalances ??= new Map())

/** The manifest of a published version. Published files never change, so one read is enough. */
export function publishedManifest(gameId: string, n: number): Manifest {
  const key = `${gameId}/${n}`
  let m = manifests.get(key)
  if (!m) {
    m = withGuards(manifestSchema.parse(JSON.parse(readFileSync(/* turbopackIgnore: true */ dataPath('games', gameId, `v${n}`, 'manifest.json'), 'utf8'))))
    if (manifests.size > 500) manifests.clear()
    manifests.set(key, m)
  }
  return m
}

/** The live version's manifest, or null when there is none yet. The coin and its page must stay reachable even when a build folder is damaged. */
export function liveManifest(row: Pick<GameRow, 'id' | 'version_n'>): Manifest | null {
  if (!row.version_n) return null
  try {
    return publishedManifest(row.id, row.version_n)
  } catch (e) {
    logError(`manifest ${row.id} v${row.version_n}`, e)
    return null
  }
}

/** The numbers a creator can turn, with what the game itself uses. */
export const dialsOf = (m: Pick<Manifest, 'dials' | 'params'> | null): DialView[] =>
  (m?.dials ?? []).flatMap((d) => { const start = m!.params[d.key]; return typeof start === 'number' ? [{ ...d, start }] : [] })

// ---- Money ----------------------------------------------------------------

/** What a trade of this coin cost at the last look, in hundredths of a percent. pump.fun starts every coin with this. */
export const feeBpsOf = (row: Pick<GameRow, 'fee_bps'>) => row.fee_bps || 125
export const coinPriceUsd = (row: Pick<GameRow, 'market_cap_usd'>) => row.market_cap_usd / COIN_SUPPLY
/** The SOL price the last sync used. Keeps page views off the network and consistent with the market cap shown. */
export const solPriceUsd = (row: Pick<GameRow, 'market_cap_usd' | 'price_quote'>) => (row.price_quote > 0 ? coinPriceUsd(row) / row.price_quote : 0)
export const coinValueMicros = (row: GameRow, coin: bigint) => Math.round((Number(coin) / 10 ** COIN_DECIMALS) * coinPriceUsd(row) * USD)
/** What SOL and coins together are worth, in dollars. */
export const worthUsd = (row: GameRow, m: { quote: bigint; coin: bigint }) => (Number(m.quote) / 1e9) * solPriceUsd(row) + coinValueMicros(row, m.coin) / USD

/** Real on-chain balance in base units, at most 10 seconds old. */
export function coinBalance(wallet: string, mint: string): Promise<bigint> {
  const key = `${mint}/${wallet}`
  const now = Date.now()
  const cached = balances.get(key)
  if (cached && cached.until > now) return cached.value
  if (balances.size > 5000) balances.clear()
  const value = chain().coinBalance(wallet, mint).catch((e: unknown) => {
    balances.delete(key)
    logError('coin balance', e)
    return fail(503, 'balance_unavailable', 'Could not read your coin balance from Solana. Try again in a moment.')
  })
  balances.set(key, { until: now + 10_000, value })
  return value
}

export const forgetBalance = (wallet: string, mint: string | null) => void balances.delete(`${mint}/${wallet}`)

/** Demo coins are free. Real ones only move once the operator has turned payouts on. Whether they are held up for the moment is payoutsHeld() in stops.ts. */
export const payoutsOn = () => env().CHAIN_MODE === 'demo' || env().PAYOUTS_ENABLED
/** They are on, and stand still for the moment. Then no page may say when something is paid. */
export const payoutsPaused = () => payoutsOn() && payoutsHeld() !== null

/** Whether coins can be won in this game at all: the AI has built its first version, and treasuries can pay. A run or match that began before that moment earns nothing, so compare its start with prizes_at too. */
export const prizesOpen = (row: Pick<GameRow, 'prizes_at' | 'config'>) => payoutsOn() && row.prizes_at !== null && !isOlder(row)

/** The same for something that began at this moment, like a run or a match. */
export const paysSince = (row: Pick<GameRow, 'prizes_at' | 'config'>, began: number) => prizesOpen(row) && began >= row.prizes_at!

/** The scripted builder makes no pictures, so there it costs nothing to say yes. */
export const higgsfieldOn = () => env().AI_MODE === 'demo' || (env().HIGGSFIELD_KEY_ID !== undefined && env().HIGGSFIELD_KEY_SECRET !== undefined)
