import { readFileSync } from 'node:fs'
import {
  COIN_DECIMALS, COIN_SUPPLY, MILESTONES, TEMPLATES, USD, economySchema, manifestSchema,
  type BugView, type BuildEvent, type Economy, type GameCard, type GameDetail, type Item, type Manifest, type MilestoneId,
  type MilestoneView, type PlayerState, type ScoreRow, type Signable, type TemplateId, type Tier, type VersionView,
} from '../types'
import { createJob, isBuilt, MAX_ATTEMPTS, takenDown } from './ai/jobs'
import { effectProblems } from './ai/plan'
import { chain } from './chain'
import { extendIntent } from './chain/intents'
import type { GameRef } from './chain/types'
import { addEvent, all, get, run, tx, type GameRow, type JobRow } from './db'
import { dataPath, env } from './env'
import { fail, logError, parse } from './http'
import { budget, milestoneCost, post, treasury, usdMicros } from './ledger'
import { pluginsOf } from './plugins/settings'
import { DAY, HOUR, MINUTE } from './rate'

export const COIN_UNIT = 10n ** BigInt(COIN_DECIMALS)
export const utcDay = (ts: number) => Math.floor(ts / DAY) * DAY

// ---- Lookups --------------------------------------------------------------

export const gameById = (id: string) => get<GameRow>('SELECT * FROM games WHERE id = ?', id)
export const gameBySlug = (slug: string) => get<GameRow>('SELECT * FROM games WHERE slug = ?', slug)

/** A launched game, or a 404 the page can show. */
export function liveGame(slug: string): GameRow {
  const row = gameBySlug(slug)
  if (row?.status !== 'live') fail(404, 'not_found', 'There is no game at this address.')
  return row
}

export function gameRef(row: GameRow): GameRef {
  if (!row.mint || !row.pool || !row.config) fail(409, 'not_launched', 'This coin has not launched yet.')
  return { gameId: row.id, mint: row.mint, pool: row.pool, config: row.config, dammPool: row.damm_pool }
}

/** Validated when it was written, so reading it back is just a parse. */
export const economyOf = (row: Pick<GameRow, 'economy'>) => JSON.parse(row.economy) as Economy

/** Wide picture of the game: the template's until the game has its own. */
const coverOf = (row: GameRow) => row.cover ?? TEMPLATES[row.template as TemplateId].cover

export const coinPriceUsd = (row: GameRow) => row.market_cap_usd / COIN_SUPPLY
/** The SOL price the last sync used. Keeps page views off the network and consistent with the market cap shown. */
const solPriceUsd = (row: GameRow) => (row.price_quote > 0 ? coinPriceUsd(row) / row.price_quote : 0)
export const coinValueMicros = (row: GameRow, coin: bigint) => Math.round((Number(coin) / 10 ** COIN_DECIMALS) * coinPriceUsd(row) * USD)

const holder = globalThis as unknown as { __coinopManifests?: Map<string, Manifest>; __coinopBalances?: Map<string, { until: number; value: Promise<bigint> }> }
const manifests = (holder.__coinopManifests ??= new Map())
const balances = (holder.__coinopBalances ??= new Map())

/** The manifest of a published version. Published files never change, so one read is enough. */
export function publishedManifest(gameId: string, n: number): Manifest {
  const key = `${gameId}/${n}`
  let m = manifests.get(key)
  if (!m) {
    m = manifestSchema.parse(JSON.parse(readFileSync(/* turbopackIgnore: true */ dataPath('games', gameId, `v${n}`, 'manifest.json'), 'utf8')))
    if (manifests.size > 500) manifests.clear()
    manifests.set(key, m)
  }
  return m
}

// ---- Cards and pages ------------------------------------------------------

function milestoneViews(row: GameRow, earned: number): MilestoneView[] {
  const jobs = all<{ milestone: string | null; status: string; spent: number }>(
    'SELECT milestone, status, spent_usd spent FROM jobs WHERE game_id = ? ORDER BY created_at, rowid', row.id)
  let before = 0
  return MILESTONES.map((m) => {
    const cost = milestoneCost(row.target_usd, m.id)
    const funded = cost > 0 ? Math.min(Math.max((earned - before) / cost, 0), 1) : 1
    before += cost
    // Upkeep never has a build of its own. It pays for fixes and change requests.
    const mine = jobs.filter((j) => (m.id === 'upkeep' ? j.milestone === null : j.milestone === m.id))
    const failures = mine.filter((j) => j.status === 'failed').length
    const passed = mine.some((j) => j.status === 'passed')
    let state: MilestoneView['state'] = 'locked'
    if (m.id === 'upkeep') state = funded >= 1 ? 'done' : 'locked'
    // A build whose version was taken down is repaired once, so until then it is not done.
    else if (passed && isBuilt(row.id, m.id)) state = 'done'
    else if (mine.some((j) => j.status === 'running')) state = 'building'
    // The scheduler gives up after this many tries, or when the repair was taken down too. Until then a failed one is waiting for its next.
    else if (failures >= MAX_ATTEMPTS || (passed && takenDown(row.id, m.id).length > 1)) state = 'failed'
    else if (passed || failures > 0 || funded >= 1 || mine.some((j) => j.status === 'queued')) state = 'queued'
    return { id: m.id, name: m.name, goal: m.goal, costUsd: cost / USD, funded, state, spentUsd: mine.reduce((s, j) => s + j.spent, 0) / USD }
  })
}

function change24h(gameId: string, now: number): number | null {
  const last = get<{ ts: number; cap: number }>('SELECT ts, market_cap_usd cap FROM prices WHERE game_id = ? ORDER BY ts DESC LIMIT 1', gameId)
  // A coin younger than a day is measured from its first price.
  const base = get<{ ts: number; cap: number }>('SELECT ts, market_cap_usd cap FROM prices WHERE game_id = ? AND ts <= ? ORDER BY ts DESC LIMIT 1', gameId, now - DAY)
    ?? get<{ ts: number; cap: number }>('SELECT ts, market_cap_usd cap FROM prices WHERE game_id = ? ORDER BY ts LIMIT 1', gameId)
  if (!last || !base || base.ts === last.ts || base.cap <= 0) return null
  return (last.cap / base.cap - 1) * 100
}

function card(row: GameRow, milestones: MilestoneView[], earned: number): GameCard {
  const now = Date.now()
  const current = milestones.find((m) => m.state === 'building' || m.state === 'queued') ?? milestones.find((m) => m.state === 'locked') ?? milestones.at(-1)!
  const target = BigInt(row.quote_target)
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    symbol: row.symbol,
    description: row.description,
    logo: row.logo,
    cover: coverOf(row),
    template: row.template as TemplateId,
    creator: row.creator,
    mint: row.mint,
    status: row.status as GameCard['status'],
    marketCapUsd: row.market_cap_usd,
    change24h: change24h(row.id, now),
    volumeUsd: row.volume_usd,
    bondProgress: row.graduated_at ? 1 : target > 0n ? Math.min(Number((BigInt(row.quote_raised) * 10_000n) / target) / 10_000, 1) : 0,
    graduated: row.graduated_at !== null,
    budgetProgress: Math.min(earned / row.target_usd, 1),
    milestone: { id: current.id as MilestoneId, name: current.name, state: current.state === 'done' ? 'done' : current.state === 'building' || current.state === 'queued' ? 'building' : 'locked' },
    versionN: row.version_n,
    players24h: get<{ n: number }>('SELECT COUNT(DISTINCT COALESCE(wallet, visitor, id)) n FROM sessions WHERE game_id = ? AND started_at > ?', row.id, now - DAY)?.n ?? 0,
    createdAt: row.launched_at ?? row.created_at,
  }
}

export function gameCard(row: GameRow): GameCard {
  const { earned } = budget(row.id)
  return card(row, milestoneViews(row, earned), earned)
}

export function gameDetail(row: GameRow): GameDetail {
  const now = Date.now()
  const money = budget(row.id)
  const bank = treasury(row.id)
  const economy = economyOf(row)
  const milestones = milestoneViews(row, money.earned)
  const sol = solPriceUsd(row)
  let manifest: Manifest | null = null
  if (row.version_n) {
    try {
      manifest = publishedManifest(row.id, row.version_n)
    } catch (e) {
      // The coin and its page must stay reachable even when a build folder is damaged.
      logError(`manifest ${row.id} v${row.version_n}`, e)
    }
  }
  const job = get<Pick<JobRow, 'id' | 'kind' | 'milestone' | 'status'>>(`SELECT id, kind, milestone, status FROM jobs WHERE game_id = ? AND status IN ('queued','running')`, row.id)
  const paying = economy.rewards.enabled && economy.rewards.dailyTreasuryPercent > 0 && payoutsOn()
  return {
    ...card(row, milestones, money.earned),
    prompt: row.prompt,
    builder: row.builder as GameDetail['builder'],
    higgsfield: row.higgsfield === 1,
    activeJob: job ? { ...job } as GameDetail['activeJob'] : null,
    links: JSON.parse(row.links) as GameDetail['links'],
    economy,
    controls: manifest?.controls ?? [],
    scoreLabel: manifest?.scoring.label ?? 'Score',
    milestones,
    budget: { earnedUsd: money.earned / USD, spentUsd: money.spent / USD, availableUsd: money.available / USD, targetUsd: row.target_usd / USD },
    treasury: {
      address: row.treasury,
      usd: (Number(bank.quote) / 1e9) * sol + coinValueMicros(row, bank.coin) / USD,
      quote: String(bank.quote),
      coin: String(bank.coin),
      earnedUsd: bank.earnedUsd / USD,
    },
    pool: {
      address: row.pool,
      dammPool: row.damm_pool,
      priceUsd: coinPriceUsd(row),
      priceQuote: row.price_quote,
      quoteRaised: Number(row.quote_raised) / 1e9,
      quoteTarget: Number(row.quote_target) / 1e9,
    },
    versions: all<VersionView>(
      `SELECT v.n, v.status, v.notes, v.created_at createdAt, j.kind jobKind FROM versions v LEFT JOIN jobs j ON j.id = v.job_id
       WHERE v.game_id = ? ORDER BY v.n DESC LIMIT 30`, row.id).map((v) => ({ ...v })),
    bugs: all<BugView>(
      `SELECT id, message, source, count, status, fixed_in fixedIn, last_seen lastSeen FROM bugs
       WHERE game_id = ? AND status != 'ignored' ORDER BY status = 'fixed', last_seen DESC LIMIT 30`, row.id).map((b) => ({ ...b })),
    leaderboard: leaderboard(row, utcDay(now), 20),
    nextAutofixAt: row.version_n ? (row.last_autofix_at ?? row.launched_at ?? now) + env().AUTOFIX_INTERVAL_MINUTES * MINUTE : null,
    nextRewardAt: paying ? utcDay(now) + DAY : null,
    plugins: pluginsOf(row.id),
  }
}

export interface GameQuery { sort?: 'new' | 'top' | 'building'; q?: string; template?: TemplateId; creator?: string }

export function listGames({ sort = 'new', q, template, creator }: GameQuery = {}): GameCard[] {
  const where = ["status = 'live'"]
  const args: string[] = []
  if (template) { where.push('template = ?'); args.push(template) }
  if (creator) { where.push('creator = ?'); args.push(creator) }
  if (q?.trim()) {
    const like = `%${q.trim().replace(/^\$/, '').replace(/[\\%_]/g, '\\$&')}%`
    where.push(String.raw`(name LIKE ? ESCAPE '\' OR symbol LIKE ? ESCAPE '\' OR description LIKE ? ESCAPE '\' OR mint = ?)`)
    args.push(like, like, like, q.trim())
  }
  const order = {
    new: 'launched_at DESC',
    top: 'market_cap_usd DESC, launched_at DESC',
    // Games being worked on right now, then the ones that shipped most recently.
    building: `EXISTS (SELECT 1 FROM jobs j WHERE j.game_id = games.id AND j.status IN ('queued','running')) DESC,
      (SELECT MAX(created_at) FROM versions v WHERE v.game_id = games.id) DESC`,
  }[sort]
  return all<GameRow>(`SELECT * FROM games WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT 60`, ...args).map(gameCard)
}

/** Newest 60 without `after`, otherwise everything newer. Always oldest first. */
export function feed(gameId: string, after?: number): BuildEvent[] {
  const columns = 'id, ts, level, type, message, job_id jobId'
  const rows = after === undefined
    ? all<BuildEvent>(`SELECT ${columns} FROM events WHERE game_id = ? ORDER BY id DESC LIMIT 60`, gameId).reverse()
    : all<BuildEvent>(`SELECT ${columns} FROM events WHERE game_id = ? AND id > ? ORDER BY id LIMIT 100`, gameId, after)
  return rows.map((e) => ({ ...e }))
}

const RANGES = { '1h': HOUR, '1d': DAY, '1w': 7 * DAY } as const
export type PriceRange = keyof typeof RANGES | 'all'

export function priceHistory(row: GameRow, range: PriceRange): [number, number][] {
  const now = Date.now()
  const born = row.launched_at ?? row.created_at
  const from = range === 'all' ? born : Math.max(now - RANGES[range], born)
  const bucket = Math.max(1, Math.ceil((now - from) / 240))
  // With MAX(ts), SQLite takes the cap from that same row: the last price in each bucket.
  const points = all<{ ts: number; cap: number }>(
    'SELECT MAX(ts) ts, market_cap_usd cap FROM prices WHERE game_id = ? AND ts >= ? GROUP BY ts / ? ORDER BY ts', row.id, from, bucket)
  // Carry the price into a quiet window so its chart does not start in mid-air.
  const before = get<{ cap: number }>('SELECT market_cap_usd cap FROM prices WHERE game_id = ? AND ts < ? ORDER BY ts DESC LIMIT 1', row.id, from)
  return [...(before ? [[from, before.cap] as [number, number]] : []), ...points.map((p): [number, number] => [p.ts, p.cap])]
}

// ---- Leaderboard ----------------------------------------------------------

/** Best accepted score per wallet in the UTC day starting at `day`. Whoever got there first wins a tie. */
export function leaderboard(row: GameRow, day: number, limit: number): ScoreRow[] {
  const names = new Map(economyOf(row).tiers.map((t) => [t.id, t.name]))
  return all<{ wallet: string; score: number; tier: string | null; ts: number }>(
    `SELECT wallet, score, tier, ts FROM (
       SELECT r.wallet, r.score, s.tier, r.ended_at ts, ROW_NUMBER() OVER (PARTITION BY r.wallet ORDER BY r.score DESC, r.ended_at) best
       FROM runs r JOIN sessions s ON s.id = r.session_id
       WHERE r.game_id = ? AND r.accepted = 1 AND r.wallet IS NOT NULL AND r.score > 0 AND r.ended_at >= ? AND r.ended_at < ?
     ) WHERE best = 1 ORDER BY score DESC, ts LIMIT ?`, row.id, day, day + DAY, limit)
    .map((r) => ({ wallet: r.wallet, score: r.score, tier: names.get(r.tier ?? '') ?? r.tier ?? '', ts: r.ts }))
}

// ---- Players --------------------------------------------------------------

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

export function tierFor(economy: Economy, wholeCoins: number): Tier {
  return economy.tiers.findLast((t) => wholeCoins >= t.minHold) ?? economy.tiers[0]!
}

export async function playerState(row: GameRow, wallet: string | null): Promise<PlayerState> {
  const economy = economyOf(row)
  if (!wallet || !row.mint) return { wallet, balance: 0, tier: economy.tiers[0]!, inventory: {} }
  const balance = Number((await coinBalance(wallet, row.mint)) / COIN_UNIT)
  return { wallet, balance, tier: tierFor(economy, balance), inventory: inventoryOf(row, wallet) }
}

/** What a wallet still has: purchases minus uses. Items kept for good count once. */
export function inventoryOf(row: GameRow, wallet: string): Record<string, number> {
  const stack = new Set(economyOf(row).items.filter((i) => i.kind === 'consumable').map((i) => i.id))
  const inventory: Record<string, number> = {}
  for (const p of all<{ item: string; n: number }>(
    `SELECT item_id item, SUM(n) n FROM (
       SELECT item_id, 1 n FROM purchases WHERE game_id = ?1 AND wallet = ?2
       UNION ALL SELECT item_id, -1 FROM item_uses WHERE game_id = ?1 AND wallet = ?2
     ) GROUP BY item_id HAVING SUM(n) > 0`, row.id, wallet)) {
    inventory[p.item] = stack.has(p.item) ? p.n : 1
  }
  return inventory
}

export const owns = (row: GameRow, wallet: string, itemId: string) => (inventoryOf(row, wallet)[itemId] ?? 0) > 0

/** Price in base units after a tier discount. Rounds up to the nearest base unit. */
export const discounted = (item: Item, tier: Tier) => (BigInt(item.price) * COIN_UNIT * BigInt(100 - tier.perks.discount) + 99n) / 100n

/** The server decides item, price and discount, and writes them into the intent before the wallet sees it. */
export async function preparePurchase(row: GameRow, wallet: string, itemId: string): Promise<{ signable: Signable; price: string }> {
  const item = economyOf(row).items.find((i) => i.id === itemId)
  if (!item) fail(404, 'no_item', 'This item is no longer in the shop.')
  if (item.kind !== 'consumable' && owns(row, wallet, item.id)) fail(409, 'owned', `You already own ${item.name}.`)
  const ref = gameRef(row)
  const { tier } = await playerState(row, wallet)
  const price = discounted(item, tier)
  if ((await coinBalance(wallet, ref.mint)) < price) {
    fail(409, 'not_enough', `${item.name} costs ${(Number(price) / 10 ** COIN_DECIMALS).toLocaleString('en-US')} ${row.symbol}. Buy more ${row.symbol} first.`)
  }
  const signable = await chain().preparePurchase(ref, wallet, price, `coinop:${row.slug}:${item.id}`)
  extendIntent(signable.intent, { purchase: { itemId: item.id, price: String(price) } })
  // The creator may have saved the shop in the meantime. From here on keepSold sees this purchase.
  const now = economyOf(gameById(row.id)!).items.find((i) => i.id === itemId)
  if (JSON.stringify(now) !== JSON.stringify(item)) fail(409, 'shop_changed', 'The shop just changed. Look at the item again before you buy it.')
  return { signable, price: String(price) }
}

/** Gives the item and credits the treasury together, or neither. Safe to repeat for the same intent. */
export function recordPurchase(row: GameRow, intentId: string, wallet: string, itemId: string, price: bigint, signature: string): void {
  tx(() => {
    // The intent id is the purchase id, so one payment can never deliver twice.
    const added = run('INSERT OR IGNORE INTO purchases(id, game_id, wallet, item_id, coin, signature, created_at) VALUES(?,?,?,?,?,?,?)',
      intentId, row.id, wallet, itemId, String(price), signature, Date.now()).changes === 1
    if (!added) {
      const other = get<{ id: string }>('SELECT id FROM purchases WHERE signature = ?', signature)
      if (other && other.id !== intentId) fail(409, 'signature_used', 'That payment already bought another item.')
      return
    }
    post({ gameId: row.id, account: 'treasury', kind: 'purchase', usd: coinValueMicros(row, price), coin: price, ref: signature, note: itemId })
  })
}

// ---- Creator controls -----------------------------------------------------

function mustOwn(row: GameRow, wallet: string) {
  if (row.creator !== wallet) fail(403, 'not_creator', `Only the wallet that launched ${row.name} can change it.`)
}

/** Selling something games do not understand would take a player's coins for nothing. */
export function checkEffects(economy: Economy): void {
  const problem = effectProblems(economy.items)[0]
  if (problem) fail(400, 'bad_effect', problem)
}

/** Players paid for these items, so they stay and never get weaker. A consumable counts until it is used up. */
function keepSold(row: GameRow, next: Economy): void {
  const owners = new Map(all<{ item: string; owners: number }>(
    `SELECT item, COUNT(*) owners FROM (
       SELECT item_id item, wallet, SUM(n) have FROM (
         SELECT item_id, wallet, 1 n FROM purchases WHERE game_id = ?1
         UNION ALL SELECT item_id, wallet, -1 FROM item_uses WHERE game_id = ?1
       ) GROUP BY item_id, wallet
     ) WHERE have > 0 GROUP BY item`, row.id).map((r) => [r.item, r.owners]))
  // A payment that is on its way can still arrive a little after its request expired.
  const buying = new Set(all<{ item: string | null }>(
    `SELECT json_extract(data, '$.purchase.itemId') item FROM intents WHERE game_id = ? AND kind = 'purchase' AND status <> 'done' AND expires_at > ?`,
    row.id, Date.now() - 5 * MINUTE).map((r) => r.item))
  for (const old of economyOf(gameById(row.id)!).items) {
    const item = next.items.find((i) => i.id === old.id)
    if (item && item.kind === old.kind && item.effect.key === old.effect.key && item.effect.value >= old.effect.value) continue
    const n = owners.get(old.id) ?? 0
    if (n) fail(409, 'item_sold', `"${old.name}" belongs to ${n === 1 ? 'a player' : `${n} players`} who paid for it, so it cannot be removed or made weaker. You can change its name and price.`)
    if (buying.has(old.id)) fail(409, 'item_selling', `Somebody is buying "${old.name}" right now. Try again in ten minutes.`)
  }
}

export function updateEconomy(row: GameRow, wallet: string, input: unknown): Economy {
  mustOwn(row, wallet)
  const economy = parse(economySchema, input)
  checkEffects(economy)
  tx(() => {
    keepSold(row, economy)
    run('UPDATE games SET economy = ? WHERE id = ?', JSON.stringify(economy), row.id)
    addEvent(row.id, 'info', 'economy', 'The creator updated the shop, holder tiers or rewards.')
  })
  return economy
}

export const MIN_REQUEST_USD = 0.5

export function requestChange(row: GameRow, wallet: string, instructions: string, budgetUsd: number): string {
  mustOwn(row, wallet)
  if (!row.version_n) fail(409, 'no_version', 'The first version is still being published. Try again in a minute.')
  const micros = usdMicros(budgetUsd)
  if (micros < usdMicros(MIN_REQUEST_USD)) fail(400, 'too_small', `Give the AI at least $${MIN_REQUEST_USD.toFixed(2)} for a change.`)
  const busy = () => fail(409, 'builder_busy', 'The AI is already working on this game. Ask again when it is done.')
  return tx(() => {
    if (get(`SELECT 1 FROM jobs WHERE game_id = ? AND status IN ('queued','running')`, row.id)) busy()
    const { available } = budget(row.id)
    if (available < micros) {
      fail(409, 'no_budget', `This game has $${(Math.max(0, Math.floor(available / 10_000)) / 100).toFixed(2)} ready to spend. Trading fees add more.`)
    }
    const id = createJob({ gameId: row.id, kind: 'request', instructions, budget: micros })
    if (!id) return busy()
    addEvent(row.id, 'info', 'request', `The creator asked for a change: ${instructions.length > 160 ? `${instructions.slice(0, 157)}...` : instructions}`, id)
    return id
  })
}

// ---- Operator -------------------------------------------------------------

/** One line per game on the admin page. All money in dollars. */
export interface AdminGame {
  id: string
  slug: string
  name: string
  symbol: string
  launchedAt: number | null
  versionN: number | null
  marketCapUsd: number
  volumeUsd: number
  earnedUsd: number
  spentUsd: number
  availableUsd: number
  treasuryEarnedUsd: number
  openBugs: number
  job: { kind: string; milestone: string | null; status: string; budgetUsd: number; spentUsd: number } | null
}

export function adminGames(): AdminGame[] {
  return all<GameRow>(`SELECT * FROM games WHERE status = 'live' ORDER BY launched_at DESC LIMIT 500`).map((row) => {
    const money = budget(row.id)
    const job = get<JobRow>(`SELECT * FROM jobs WHERE game_id = ? AND status IN ('queued','running')`, row.id)
    return {
      id: row.id, slug: row.slug, name: row.name, symbol: row.symbol, launchedAt: row.launched_at,
      marketCapUsd: row.market_cap_usd, volumeUsd: row.volume_usd,
      earnedUsd: money.earned / USD, spentUsd: money.spent / USD, availableUsd: money.available / USD,
      treasuryEarnedUsd: treasury(row.id).earnedUsd / USD,
      versionN: row.version_n,
      openBugs: get<{ n: number }>(`SELECT COUNT(*) n FROM bugs WHERE game_id = ? AND status IN ('open','fixing')`, row.id)?.n ?? 0,
      job: job ? { kind: job.kind, milestone: job.milestone, status: job.status, budgetUsd: job.budget_usd / USD, spentUsd: job.spent_usd / USD } : null,
    }
  })
}

/** Demo coins are free. Real ones only move once the operator has turned payouts on. */
export const payoutsOn = () => env().CHAIN_MODE === 'demo' || env().PAYOUTS_ENABLED

/** The scripted builder makes no pictures, so there it costs nothing to say yes. */
export const higgsfieldOn = () => env().AI_MODE === 'demo' || (env().HIGGSFIELD_KEY_ID !== undefined && env().HIGGSFIELD_KEY_SECRET !== undefined)
