import {
  MILESTONES, POT_IDS, TEMPLATES, USD,
  type BugView, type BuildEvent, type Contest, type ContestView, type Economy, type GameCard, type GameDetail, type MilestoneId,
  type MilestoneView, type PlayerState, type PotId, type PotView, type RoundResult, type TemplateId, type VersionView,
} from '../types'
import { isBuilt, MAX_ATTEMPTS, takenDown } from './ai/jobs'
import { waitingRules } from './ai/wiring'
import { leaderboard, ranking } from './boards'
import { CHANGE } from './creator'
import { all, get, type GameRow, type JobRow, type RoundRow } from './db'
import { env } from './env'
import { budget, done, milestoneCost, pots, treasury } from './ledger'
import { COIN_UNIT, coinPriceUsd, dialsOf, economyOf, liveManifest, payoutsOn, settingsOf, utcDay, worthUsd } from './lookup'
import { badgesOf, inventoryOf, standingOf } from './players'
import { pluginsOf, spotsOf } from './plugins/settings'
import { DAY, HOUR, MINUTE } from './rate'
import { barred, boardOf, rulesOf, titleOf, utcWeek, type EventRules } from './rounds'
import { comingTo, rulesLeft } from './rulebook'
import { shopOf } from './shop'
import { free, percentOf } from './treasury'

// What pages, routes and the worker read about games. What changes them is next door: creator.ts, play.ts, shop.ts.

export * from './lookup'

/** Wide picture of the game: the template's until the game has its own. */
const coverOf = (row: GameRow) => row.cover ?? TEMPLATES[row.template as TemplateId].cover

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

// ---- Rounds ----------------------------------------------------------------

const BOARD = 20

/** Today's and this week's contests and the events ahead, with who leads. A contest added in the middle of a round is already here, waiting for its first one. */
function contestViews(row: GameRow, economy: Economy, now: number): ContestView[] {
  if (!payoutsOn()) return []
  const inPots = pots(row.id)
  const share = (pot: PotId, percent: number) => { const f = free(row.id, pot, inPots[pot]); return worthUsd(row, { quote: percentOf(f.quote, percent), coin: percentOf(f.coin, percent) }) }
  const open = all<RoundRow>(`SELECT * FROM rounds WHERE game_id = ? AND kind <> 'rules' AND ends_at > ? AND status IN ('waiting','running') ORDER BY status = 'waiting', kind = 'event', starts_at, id`, row.id, now)
  const boardFor = (r: RoundRow) => {
    const out = barred(row, r)
    return ranking(row, boardOf(r), BOARD + out.size).filter((s) => !out.has(s.wallet)).slice(0, BOARD)
  }
  const views = open.map((r): ContestView => {
    if (r.kind === 'contest') {
      const c = rulesOf<Contest>(r)
      return { ...c, line: '', twist: null, state: 'running', startsAt: r.starts_at, endsAt: r.ends_at, prizeUsd: share('prizes', c.share), board: boardFor(r) }
    }
    const e = rulesOf<EventRules>(r)
    const running = r.starts_at <= now
    return {
      ...e, id: r.id, every: 'event', sitOut: 0, state: running ? 'running' : 'waiting', startsAt: r.starts_at, endsAt: r.ends_at,
      prizeUsd: r.status === 'running' ? worthUsd(row, { quote: BigInt(r.quote), coin: BigInt(r.coin) }) : share('events', e.share), board: running ? boardFor(r) : [],
    }
  })
  const next = economy.treasury.contests.filter((c) => !views.some((v) => v.id === c.id)).map((c): ContestView => {
    const [startsAt, length] = c.every === 'day' ? [utcDay(now) + DAY, DAY] : [utcWeek(now) + 7 * DAY, 7 * DAY]
    return { ...c, line: '', twist: null, state: 'waiting', startsAt, endsAt: startsAt + length, prizeUsd: share('prizes', c.share), board: [] }
  })
  return [...views, ...next]
}

/** The last rounds somebody won. */
function results(row: GameRow): RoundResult[] {
  const last = all<{ round: string }>('SELECT round FROM rewards WHERE game_id = ? AND rank > 0 GROUP BY round ORDER BY MAX(created_at) DESC LIMIT 12', row.id)
  return last.map(({ round: id }) => {
    const r = get<RoundRow>('SELECT * FROM rounds WHERE id = ?', id)
    return {
      // Before there were rounds, a round was a day.
      id, name: r ? titleOf(r) : 'Best of the day', endedAt: r?.ends_at ?? Date.parse(id) + DAY,
      winners: all<{ wallet: string; rank: number; coin: string; status: string }>('SELECT wallet, rank, coin, status FROM rewards WHERE game_id = ? AND round = ? ORDER BY rank', row.id, id)
        .map((w) => ({ wallet: w.wallet, rank: w.rank, coin: w.coin, paid: w.status === 'paid' })),
    }
  })
}

function treasuryView(row: GameRow): GameDetail['treasury'] {
  const bank = treasury(row.id)
  const inPots = pots(row.id)
  const did = done(row.id)
  return {
    address: row.treasury,
    usd: worthUsd(row, bank),
    quote: String(bank.quote),
    coin: String(bank.coin),
    earnedUsd: bank.earnedUsd / USD,
    pots: Object.fromEntries(POT_IDS.map((p): [PotId, PotView] => [p, { usd: worthUsd(row, inPots[p]), quote: String(inPots[p].quote), coin: String(inPots[p].coin) }])) as Record<PotId, PotView>,
    done: { prizeCoins: Number(did.prizes / COIN_UNIT), burnedCoins: Number(did.burned / COIN_UNIT), buildUsd: did.buildUsd / USD },
  }
}

export function gameDetail(row: GameRow): GameDetail {
  const now = Date.now()
  const money = budget(row.id)
  const economy = economyOf(row)
  const milestones = milestoneViews(row, money.earned)
  const manifest = liveManifest(row)
  const job = get<Pick<JobRow, 'id' | 'kind' | 'milestone' | 'status'>>(`SELECT id, kind, milestone, status FROM jobs WHERE game_id = ? AND status IN ('queued','running')`, row.id)
  return {
    ...card(row, milestones, money.earned),
    prompt: row.prompt,
    builder: row.builder as GameDetail['builder'],
    higgsfield: row.higgsfield === 1,
    activeJob: job ? { ...job } as GameDetail['activeJob'] : null,
    links: JSON.parse(row.links) as GameDetail['links'],
    // Which wallets a creator picked is between the creator and them.
    economy: { ...economy, groups: economy.groups.map((g) => (g.who.kind === 'wallets' ? { ...g, who: { ...g.who, wallets: [] } } : g)) },
    handPicked: Object.fromEntries(economy.groups.flatMap((g) => (g.who.kind === 'wallets' ? [[g.id, g.who.wallets.length]] : []))),
    shop: shopOf(row, economy),
    settings: settingsOf(row),
    dials: dialsOf(manifest),
    moments: manifest?.moments ?? [],
    waitingRules: waitingRules(row, economy, manifest),
    controls: manifest?.controls ?? [],
    scoreLabel: manifest?.scoring.label ?? 'Score',
    milestones,
    budget: { earnedUsd: money.earned / USD, spentUsd: money.spent / USD, availableUsd: money.available / USD, targetUsd: row.target_usd / USD },
    treasury: treasuryView(row),
    contests: contestViews(row, economy, now),
    results: results(row),
    changes: all<{ ts: number; text: string }>('SELECT ts, message text FROM events WHERE game_id = ? AND type = ? ORDER BY id DESC LIMIT 40', row.id, CHANGE).map((c) => ({ ...c })),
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
    plugins: pluginsOf(row.id),
    spots: spotsOf(row.id),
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

// ---- Players --------------------------------------------------------------

/** Everything a page shows about a player, and what the game around them needs. Several short queries, and one balance that is kept for ten seconds. */
export async function playerState(row: GameRow, wallet: string | null): Promise<PlayerState> {
  const economy = economyOf(row)
  const who = await standingOf(row, wallet, economy)
  return {
    wallet, balance: who.balance, tier: who.tier, groups: who.groups.map((g) => g.name),
    inventory: inventoryOf(row, wallet, who.tier.perks, economy),
    ...(wallet ? { badges: badgesOf(row.id, wallet), rules: rulesLeft(row, wallet, who, economy), coming: comingTo(row, wallet) } : { badges: [], rules: {}, coming: [] }),
  }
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

