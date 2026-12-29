import {
  BOARD_ROWS, MILESTONES, POT_IDS, TEMPLATES, USD,
  type BugView, type Builder, type BuildEvent, type Contest, type ContestView, type Economy, type GameCard, type GameDetail, type MilestoneId,
  type MilestoneView, type Place, type PlayerState, type PotId, type PotView, type RoundResult, type TemplateId, type VersionView,
} from '../types'
import { besideOf, byCalendar, isShort, lengthOf, ruleOpenAt, SHORT, startOfNext } from '../limits'
import { fullPlan, isOwn, mostOf, publicBuild, type Build } from '../director'
import type { MatchFormat } from '../match'
import { buybackAlone, buybackLeft, describeBuyback, describePrize, describeRule } from '../rules'
import { coverComing } from './ai/cover-orders'
import { inLine } from './ai/in-line'
import { secondShown } from './ai/second'
import { buildOf, isBuilt, MAX_ATTEMPTS, MOVED, stepPrice, stepsOf, takenDown } from './ai/jobs'
import { versionFile } from './ai/versions'
import { waitingRules } from './ai/wiring'
import { leaderboard } from './boards'
import { all, CHANGE, get, type GameRow, type JobRow, type RoundRow, type TryoutRow } from './db'
import { bestRule, comingFor, eventPrize, mayBePaid, payable, rulePot, waiting, winnersOver, winNow } from './earn'
import { env } from './env'
import { holdLineOf } from './fair/hold'
import { doubtsOf, isLater, lookedAt } from './fair/doubts'
import { clockOf, offBoards } from './fair/places'
import { noteTold } from './fair/runs'
import { isByHand } from './fair/view'
import { firstCover } from './first-cover'
import { marketOf } from './fees'
import { hereOf, inRoomsOf, togetherOf, type Asker } from './here'
import { budget, done, milestoneCost, pots, starterOf, treasury, type Budget } from './ledger'
import { COIN_UNIT, coinPriceUsd, dialsOf, economyOf, feeBpsOf, liveManifest, payoutsPaused, prizesOpen, settingsOf, utcDay, worthUsd } from './lookup'
import { isPlatform } from './platform'
import { badgesOf, inventoryOf, standingOf } from './players'
import { pluginsOf, spotsOf } from './plugins/settings'
import { DAY, HOUR, MINUTE } from './rate'
import { boardView, contestPrizes, minuteOf, restsOf, rivalsNow, rulesOf, taken, titleOf, tooLittle, type EventRules } from './rounds'
import { coinRulesLeft, rulesLeft, termsOf } from './rulebook'
import { shopOf } from './shop'
import { stopped } from './stops'
import { buybackMoney, buybacksNext, NO_COINS, percentOf } from './treasury'
import { crashIsPublic } from './wording'

// What pages, routes and the worker read about games. What changes them is next door: creator.ts, play.ts, shop.ts.
// Lists of them, for searching and sorting, are in explore.ts.

export * from './lookup'

/** Wide picture of the game. Never the one of its template, because then many coins would share it. */
export const coverOf = (row: Pick<GameRow, 'id' | 'cover' | 'version_n'>) => row.cover ?? firstCover(row)

// ---- Cards and pages ------------------------------------------------------

/** In the order of the plan. One that was left out takes no money, so what comes after it is reached sooner. */
function milestoneViews(row: GameRow, b: Budget, build: Build | undefined = buildOf(row)): MilestoneView[] {
  const { earned } = b, steps = stepsOf(row), plan = fullPlan(build, steps).filter((c) => !isOwn(c.id))
  const looks = get<{ m: string | null }>(`SELECT j.milestone m FROM tryouts t JOIN jobs j ON j.id = t.job_id WHERE t.game_id = ? AND t.status = 'open'`, row.id)?.m
  const jobs = all<{ milestone: string | null; status: string; error: string | null; spent: number }>(
    'SELECT milestone, status, error, spent_usd spent FROM jobs WHERE game_id = ? ORDER BY created_at, rowid', row.id)
  let before = 0
  return [...plan.map((c) => MILESTONES.find((m) => m.id === c.id)!), MILESTONES.find((m) => m.id === 'upkeep')!].map((m) => {
    const mineIs = plan.find((c) => c.id === m.id), cost = mineIs ? mostOf(mineIs, steps, build) : milestoneCost(row.target_usd, m.id)
    const funded = cost > 0 ? Math.min(Math.max((earned - before) / cost, 0), 1) : 1
    if (!mineIs?.skip) before += cost
    // Upkeep never has a build of its own. It pays for fixes and change requests.
    const mine = jobs.filter((j) => (m.id === 'upkeep' ? j.milestone === null : j.milestone === m.id))
    const failures = mine.filter((j) => j.status === 'failed' && j.error !== MOVED).length
    const tried = mine.some((j) => j.status === 'failed')
    const passed = mine.some((j) => j.status === 'passed')
    const built = passed && isBuilt(row.id, m.id)
    const { missing, needs } = built ? { missing: 0, needs: cost } : stepPrice(row, m.id, b, mine.length > 0, build)
    let state: MilestoneView['state'] = 'locked'
    if (m.id === 'upkeep') state = funded >= 1 ? 'done' : 'locked'
    // A build whose version was taken down is repaired once, so until then it is not done.
    else if (built) state = 'done'
    else if (mine.some((j) => j.status === 'running')) state = 'building'
    else if (looks === m.id) state = 'look'
    else if (mineIs?.skip) state = 'out'
    // The scheduler gives up after this many tries, or when the repair was taken down too. Until then a failed one is waiting for its next.
    else if (failures >= MAX_ATTEMPTS || (passed && takenDown(row.id, m.id).length > 1)) state = 'failed'
    // Without the money for it nothing is next, whatever was earned or tried before.
    else if (mine.some((j) => j.status === 'queued') || (missing === 0 && (passed || tried || funded >= 1))) state = 'queued'
    return { id: m.id, name: m.name, goal: m.goal, costUsd: cost / USD, funded, state, spentUsd: mine.reduce((s, j) => s + j.spent, 0) / USD, missingUsd: missing / USD, needsUsd: needs / USD }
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

function card(row: GameRow, milestones: MilestoneView[], earned: number, together = togetherOf(row)): GameCard {
  const now = Date.now(), second = secondShown(row)
  const ways = together?.ways ?? [], inRooms = ways.length ? inRoomsOf(row.id) : 0
  const current = milestones.find((m) => m.state === 'building' || m.state === 'queued' || m.state === 'look') ?? milestones.find((m) => m.state === 'locked') ?? milestones.at(-1)!
  const target = BigInt(row.quote_target)
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    symbol: row.symbol,
    description: row.description,
    logo: row.logo,
    cover: coverOf(row),
    coverComing: coverComing(row),
    template: row.template as TemplateId,
    ...(second && { second: second.template, ...(second.in && { secondIn: true as const }) }),
    creator: row.creator,
    // Only a launched coin has a page, and by then it has its address.
    mint: row.mint ?? '',
    platform: isPlatform(row),
    status: row.status as GameCard['status'],
    marketCapUsd: row.market_cap_usd,
    // Before the first trade only the price of SOL has moved, and that says nothing about this coin.
    change24h: row.volume_usd > 0 ? change24h(row.id, now) : null,
    volumeUsd: row.volume_usd,
    bondProgress: row.graduated_at ? 1 : target > 0n ? Math.min(Number((BigInt(row.quote_raised) * 10_000n) / target) / 10_000, 1) : 0,
    graduated: row.graduated_at !== null,
    origin: row.origin,
    hasGame: row.version_n !== null,
    prizes: prizesView(row, milestones),
    budgetProgress: Math.min(earned / row.target_usd, 1),
    milestone: { id: current.id as MilestoneId, name: current.name, state: current.state === 'done' ? 'done' : ['building', 'queued', 'look'].includes(current.state) ? 'building' : 'locked' },
    versionN: row.version_n,
    players24h: get<{ n: number }>('SELECT COUNT(DISTINCT COALESCE(wallet, visitor, id)) n FROM sessions WHERE game_id = ? AND started_at > ? AND runs > 0 AND room <> 2', row.id, now - DAY)?.n ?? 0,
    prize: largestPrize(row, now),
    rulePay: bestRule(row, now),
    createdAt: row.launched_at ?? row.created_at,
    playWith: ways.length ? Math.max(...ways.map((w) => w.most)) : null,
    // "1 is waiting" helps nobody.
    inRooms: inRooms > 1 ? inRooms : 0,
  }
}

/** Whether coins can be won, or how far the first version is that this waits for. */
function prizesView(row: GameRow, milestones: MilestoneView[]): GameCard['prizes'] {
  if (row.prizes_at !== null) return { open: true }
  const first = milestones.find((m) => m.id === 'playable')
  if (!first || row.version_n === null) return { open: false, progress: 0, state: 'waiting' }
  const works = first.state === 'building' || first.state === 'look', stands = first.state === 'failed' || (!works && first.state === 'queued' && stopped('building'))
  return { open: false, progress: works || first.missingUsd <= 0 ? 1 : first.funded, state: works ? 'building' : stands ? 'stopped' : 'waiting' }
}

/** For a card: the event that is on, as long as it pays something, otherwise the contest with the most to win. */
function largestPrize(row: GameRow, now: number): GameCard['prize'] {
  if (!prizesOpen(row)) return null
  const open = all<RoundRow>(`SELECT * FROM rounds WHERE game_id = ? AND kind NOT IN ('rules','match') AND status IN ('waiting','running') AND starts_at <= ? AND ends_at > ?`, row.id, now, now)
  if (open.length === 0) return null
  const { left, before } = waiting(row, now)
  const prizes = contestPrizes(row.id, left, { before })
  return open.map((r) => {
    const event = r.kind === 'event'
    const { name } = rulesOf<Contest | EventRules>(r)
    const money = event ? eventPrize(row, r, now) : prizes.get(r.id)!
    // A short round that has too little to send passes it on, so there is nothing to win in it yet.
    const nothing = !event && isShort(rulesOf<Contest>(r)) && tooLittle(row, money, rulesOf<Contest>(r).winners)
    return { name, usd: nothing ? 0 : worthUsd(row, payable(row, money)), endsAt: r.ends_at, event }
  }).sort((a, b) => Number(b.event && b.usd >= 0.01) - Number(a.event && a.usd >= 0.01) || b.usd - a.usd || Number(b.event) - Number(a.event))[0]!
}

export function gameCard(row: GameRow): GameCard {
  const money = budget(row.id)
  return card(row, milestoneViews(row, money), money.earned)
}

// ---- Rounds ----------------------------------------------------------------

/** Next to a board on which not everybody plays the same way. */
const SEVERAL = 'Runs alone, teams and matches against others each have a list of their own. The more people are on a list, the more of the prize it gets.'

/** Today's and this week's contests and the events ahead, with who leads. A contest added in the middle of a round is already here, waiting for its first one. */
function contestViews(row: GameRow, economy: Economy, now: number): ContestView[] {
  if (!prizesOpen(row)) return []
  // Rounds that are over and wait for their coins come first. What they take is not shown again.
  const { left, before } = waiting(row, now)
  const open = all<RoundRow>(`SELECT * FROM rounds WHERE game_id = ? AND kind NOT IN ('rules','match') AND ends_at > ? AND status IN ('waiting','running') ORDER BY status = 'waiting', kind = 'event', starts_at, id`, row.id, now)
  const beside = besideOf(economy)
  const next = economy.treasury.contests.filter((c) => !open.some((r) => r.contest_id === c.id)).map((c) => {
    // One of minutes or hours starts at once, so it is only here for the moment until somebody looks after it.
    const starts_at = !byCalendar(c) ? now : startOfNext(c, now)
    return { id: `next-${c.id}-${minuteOf(starts_at)}`, contest_id: c.id, rules: JSON.stringify(c), starts_at, ends_at: starts_at + lengthOf(c), capped: 1, beside }
  })
  const pays = contestPrizes(row.id, left, { later: next, before })
  /** The same number that would be paid if the round ended now, and what stands next to it. */
  const prizeOf = (r: Pick<RoundRow, 'id' | 'ends_at'>, c: Contest): Pick<ContestView, 'prizeUsd' | 'passed' | 'dayUsd' | 'pays' | 'note'> => {
    const { r: { passed }, held, ...prize } = pays.get(r.id)!
    if (!isShort(c)) return { prizeUsd: worthUsd(row, payable(row, prize)), note: held && describePrize(prize.quote + prize.coin > 0n ? 'pays' : 'limit', 0, held) }
    const took = taken(row.id, r.ends_at, before)
    const day = { quote: percentOf(left.quote + took.all.quote, SHORT.aDay), coin: percentOf(left.coin + took.all.coin, SHORT.aDay) }
    // Too little to send to everybody who could win: because the 24 hours are used up, or because there is not much in the pot yet.
    const enough = !tooLittle(row, prize, c.winners)
    return { prizeUsd: worthUsd(row, payable(row, prize)), dayUsd: worthUsd(row, payable(row, day)), passed, pays: enough, note: describePrize(enough ? 'pays' : held ? 'limit' : 'little', passed, held) }
  }
  const boardFor = (r: RoundRow, note: string | null = null): Pick<ContestView, 'board' | 'rivals' | 'note'> => {
    const { board, lists } = boardView(row, r, BOARD_ROWS), text = [note, lists > 1 ? SEVERAL : null].filter(Boolean).join(' '), rivals = rivalsNow(row, r)
    return { board, ...(rivals !== undefined && { rivals }), ...(text ? { note: text } : {}) }
  }
  const views = open.map((r): ContestView => {
    if (r.kind === 'contest') {
      const c = rulesOf<Contest>(r)
      const prize = prizeOf(r, c)
      return { ...c, line: '', twist: null, state: 'running', startsAt: r.starts_at, endsAt: r.ends_at, ...prize, ...boardFor(r, prize.note), ...holdLineOf(row, c, payable(row, pays.get(r.id)!)) }
    }
    const e = rulesOf<EventRules>(r)
    const running = r.starts_at <= now, money = eventPrize(row, r, now)
    return {
      ...e, id: r.id, every: 'event', sitOut: 0, state: running ? 'running' : 'waiting', startsAt: r.starts_at, endsAt: r.ends_at,
      prizeUsd: worthUsd(row, payable(row, money)), ...(running ? boardFor(r) : { board: [] }), ...holdLineOf(row, e, payable(row, money)),
    }
  })
  return [...views, ...next.map((r): ContestView => {
    const c = JSON.parse(r.rules) as Contest
    return { ...c, line: '', twist: null, state: 'waiting', startsAt: r.starts_at, endsAt: r.ends_at, ...prizeOf(r, c), board: [], ...holdLineOf(row, c, payable(row, pays.get(r.id)!)) }
  })]
}

/**
 * Over, and not booked yet. That takes some seconds: runs that ended in the last moment, the balances, and buying the coins.
 * While payouts are stopped it takes as long as that, and then those that have nothing to give are left out.
 */
const counting = (row: GameRow, now: number): GameDetail['counting'] =>
  mayBePaid() ? [] : all<RoundRow>(`SELECT * FROM rounds WHERE game_id = ? AND status IN ('running','paying','waiting') AND kind NOT IN ('rules','match') AND (status = 'paying' OR ends_at <= ?) ORDER BY ends_at DESC LIMIT 50`, row.id, now)
    .filter((r) => r.status === 'paying' || now - r.ends_at < MINUTE || (r.kind === 'event' ? winnersOver(row, r, now) > 0 : waiting(row, now).each.has(r.id))).slice(0, 5)
    .map((r) => ({ id: r.id, name: titleOf(r), endedAt: r.ends_at, ...(r.status === 'running' && now - r.ends_at > CHECKING && clockOf(r.id) && { checking: true as const }) }))
/** After this long it is worth a word that runs are played again, and that this is why it takes longer. */
const CHECKING = 15_000

/** How many payments of rules are listed beside the last twelve rounds. Rules can pay every hour, and must not push the winners out. */
const RULES_LISTED = 4
/** How many players of such a payment. There can be hundreds. */
const PAID_LISTED = 50
/** Everybody who was paid last, the newest first: the winners of rounds, and players who did what a rule says. */
const results = (row: GameRow): RoundResult[] => [...roundsWon(row), ...paidByRules(row)].sort((a, b) => b.endedAt - a.endedAt)

type Reward = { id: string; wallet: string; rank: number; coin: string; status: string; waits: number; paid_at: number | null; signature: string | null }
/** Without those that went back into their pot. */
const REWARD = `SELECT id, wallet, rank, coin, status, waits, paid_at, signature FROM rewards WHERE game_id = ? AND round = ? AND status <> 'back'`
const paidAt = (won: Reward[]) => (won.every((w) => w.paid_at) ? Math.max(...won.map((w) => w.paid_at!)) : null)
const toWinner = (w: Reward): RoundResult['winners'][number] => ({
  wallet: w.wallet, rank: w.rank, coin: w.coin, paid: w.status === 'paid',
  ...(w.status === 'pending' && w.waits === NO_COINS && { short: true as const }),

  ...(w.signature && env().CHAIN_MODE !== 'demo' && { signature: w.signature }),
})

/** What rules paid the last times. A time in which they paid nobody is not in it. */
function paidByRules(row: GameRow): RoundResult[] {
  const last = all<RoundRow>(`SELECT * FROM rounds r WHERE game_id = ? AND kind = 'rules' AND settled_at IS NOT NULL AND EXISTS (SELECT 1 FROM rewards w WHERE w.game_id = r.game_id AND w.round = r.id AND w.status <> 'back') ORDER BY settled_at DESC LIMIT ${RULES_LISTED}`, row.id)
  return last.map((r) => {
    const won = all<Reward>(REWARD, row.id, r.id).sort((a, b) => Number(BigInt(b.coin) - BigInt(a.coin)) || a.wallet.localeCompare(b.wallet)), waiting = won.filter((w) => w.status !== 'paid').length
    return {
      id: r.id, name: titleOf(r), endedAt: r.ends_at, rules: true, ...(isLater(r) && { later: true as const }), paidAt: paidAt(won), winners: won.slice(0, PAID_LISTED).map(toWinner),
      ...(won.length > PAID_LISTED && { more: won.length - PAID_LISTED }), ...(waiting > 0 && { waiting }),
    }
  })
}

/** The last rounds somebody won, or would have won with a run that a person looks at. */
function roundsWon(row: GameRow): RoundResult[] {
  // A round has 50 winners at most, so the last 600 are enough for twelve rounds, however many there have been.
  const last = all<{ round: string }>(`SELECT round FROM (SELECT round, created_at FROM rewards WHERE game_id = ? AND rank > 0 AND status <> 'back' AND round NOT IN (SELECT id FROM rounds WHERE game_id = rewards.game_id AND kind = 'match') ORDER BY created_at DESC LIMIT 600) GROUP BY round ORDER BY MAX(created_at) DESC LIMIT 12`, row.id)
  const nobody = all<{ round: string }>(`SELECT DISTINCT d.round_id round FROM fair_doubts d JOIN rounds r ON r.id = d.round_id WHERE d.game_id = ? AND d.kind = 'place' AND d.state = 'open' AND NOT EXISTS (SELECT 1 FROM rewards w WHERE w.game_id = d.game_id AND w.round = d.round_id AND w.status <> 'back') ORDER BY r.ends_at DESC LIMIT 4`, row.id)
  return [...last, ...nobody].map(({ round: id }): RoundResult => {
    const r = get<RoundRow>('SELECT * FROM rounds WHERE id = ?', id)
    const won = all<Reward>(`${REWARD} ORDER BY rank`, row.id, id), looked = lookedAt(id)
    // Before there were rounds, a round was a day.
    return { id, name: r ? titleOf(r) : 'Best of the day', endedAt: r?.ends_at ?? Date.parse(id) + DAY, paidAt: won.length ? paidAt(won) : null, winners: won.map(toWinner), ...(r && isLater(r) && { later: true as const }), ...(looked && { looked }) }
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

/** Nothing while treasuries are locked, or before the first version is out: then no page may promise a buyback. */
function buybackViews(row: GameRow, economy: Economy): Pick<GameDetail, 'buybacks'> {
  const { fees, shop } = economy.treasury
  // What is left from before is still used when nothing more is set aside.
  if (!prizesOpen(row) || (fees.burn === 0 && shop.burn === 0 && !buybackMoney(row))) return {}
  const next = buybacksNext(row, economy), paused = payoutsPaused(), later = 'When payouts run again'
  if (!next.length) return { buybacks: [{ id: 'itself', text: buybackAlone(row.symbol), ...(paused && { next: later }) }] }
  return { buybacks: next.map((n) => ({ id: n.id, text: n.on === 'rule' ? describeRule(economy.rules.find((r) => `rule:${r.id}` === n.id)!, termsOf(row, economy)) : describeBuyback({ on: n.on, every: n.every, share: n.share }, row.symbol), part: n.done / n.every, next: paused && (n.due || n.on === 'minutes') ? later : buybackLeft(n, row.symbol) })) }
}

/** Between the last coin of the curve and the pool on the open market nobody can trade for some seconds. */
function placeOf(row: GameRow): Place {
  const [has, needs] = [BigInt(row.quote_raised), BigInt(row.quote_target)]
  return row.damm_pool || row.graduated_at ? 'pool' : needs > 0n && has >= needs ? 'moving' : 'curve'
}

/** asker: whoever looks at it is not one of the others who are here. */
export function gameDetail(row: GameRow, asker?: Asker): GameDetail {
  const now = Date.now()
  const money = budget(row.id)
  const economy = economyOf(row)
  const { build, ...settings } = settingsOf(row), told = publicBuild(build)
  const milestones = milestoneViews(row, money, build)
  const look = get<Pick<TryoutRow, 'ends_at'> & { milestone: MilestoneId | null }>(`SELECT t.ends_at, j.milestone FROM tryouts t JOIN jobs j ON j.id = t.job_id WHERE t.game_id = ? AND t.status = 'open'`, row.id)
  const manifest = liveManifest(row)
  const together = togetherOf(row, manifest)
  const against = together?.ways.filter((w) => w.way === 'versus') ?? []
  const active = get<Pick<JobRow, 'id' | 'kind' | 'milestone' | 'status' | 'card'>>(`SELECT id, kind, milestone, status, card FROM jobs WHERE game_id = ? AND status IN ('queued','running')`, row.id)
  const { card: working, ...job } = active ?? { card: null }
  const ideas = build?.cards?.filter((c) => isOwn(c.id) && !c.skip && c.id !== working).length ?? 0
  return {
    ...card(row, milestones, money.earned, together),
    prompt: row.prompt,
    builder: row.builder as GameDetail['builder'],
    higgsfield: row.higgsfield === 1,
    activeJob: active ? { ...job as NonNullable<GameDetail['activeJob']>, line: inLine(active) } : null,
    links: JSON.parse(row.links) as GameDetail['links'],
    // Which wallets a creator picked is between the creator and them.
    economy: { ...economy, groups: economy.groups.map((g) => (g.who.kind === 'wallets' ? { ...g, who: { ...g.who, wallets: [] } } : g)) },
    handPicked: Object.fromEntries(economy.groups.flatMap((g) => (g.who.kind === 'wallets' ? [[g.id, g.who.wallets.length]] : []))),
    shop: shopOf(row, economy),
    settings: { ...settings, ...(told && Object.keys(told).length > 0 && { build: told }) },
    ...(ideas > 0 && { ideas }), ...(look && { tryout: { milestone: look.milestone, live: look.ends_at } }),
    dials: dialsOf(manifest),
    moments: manifest?.moments ?? [],
    without: manifest?.without ?? [],
    waitingRules: waitingRules(row, economy, manifest),
    closedRules: economy.rules.filter((r) => !ruleOpenAt(r.time, now, row.launched_at)).map((r) => r.id),
    controls: manifest?.controls ?? [],
    scoreLabel: manifest?.scoring.label ?? 'Score',
    milestones,
    budget: { earnedUsd: money.earned / USD, starterUsd: starterOf(row.id) / USD, spentUsd: money.spent / USD, availableUsd: money.available / USD, targetUsd: row.target_usd / USD },
    treasury: treasuryView(row),
    ...buybackViews(row, economy),
    contests: contestViews(row, economy, now),
    rulePot: rulePot(row, economy, now),
    payoutsPaused: payoutsPaused(),
    counting: prizesOpen(row) ? counting(row, now) : [],
    results: results(row),
    changes: all<{ ts: number; text: string }>('SELECT ts, message text FROM events WHERE game_id = ? AND type = ? ORDER BY id DESC LIMIT 100', row.id, CHANGE).map((c) => ({ ...c })),
    fees: marketOf(row.id)?.fees ?? { totalBps: feeBpsOf(row), creatorBps: row.creator_bps || 30, protocolBps: feeBpsOf(row) - (row.creator_bps || 30), lpBps: 0 },
    pool: {
      address: row.pool,
      ammPool: row.damm_pool,
      place: placeOf(row),
      priceUsd: coinPriceUsd(row),
      priceQuote: row.price_quote,
      quoteRaised: Number(row.quote_raised) / 1e9,
      quoteTarget: Number(row.quote_target) / 1e9,
    },
    versions: all<Omit<VersionView, 'picture' | 'maker' | 'costUsd' | 'part'> & { maker: Builder | 'creator' | null; cost: number | null; part: string | null }>(
      `SELECT v.n, v.status, v.notes, v.created_at createdAt, j.kind jobKind, j.milestone, v.maker, COALESCE(v.cost, j.spent_usd) cost, w.title part FROM versions v LEFT JOIN jobs j ON j.id = v.job_id LEFT JOIN grown w ON w.game_id = v.game_id AND w.card = j.card
       WHERE v.game_id = ? ORDER BY v.n DESC LIMIT 30`, row.id).map(({ maker, cost, part, ...v }) => ({ ...v, ...(part && { part }), ...(maker && { maker }), ...(cost !== null && { costUsd: cost / USD }), ...(v.n === row.version_n && isByHand(row.id, v.n) ? { byHand: true } : {}), picture: versionFile(row.id, v.n, 'screenshot.jpg') ? `/api/play/${row.id}/${v.n}/screenshot.jpg` : null })),
    bugs: all<BugView>(
      `SELECT id, message, source, count, status, fixed_in fixedIn, last_seen lastSeen FROM bugs
       WHERE game_id = ? AND status != 'ignored' ORDER BY status = 'fixed', last_seen DESC LIMIT 30`, row.id)
      .map((b) => ({ ...b, message: b.source === 'player' || crashIsPublic(b.message) ? b.message : 'The game stopped with an error. The AI has the details.' })),
    leaderboard: leaderboard(row, utcDay(now), 20),
    nextAutofixAt: row.version_n ? (row.last_autofix_at ?? row.launched_at ?? now) + env().AUTOFIX_INTERVAL_MINUTES * MINUTE : null,
    plugins: pluginsOf(row.id),
    spots: spotsOf(row.id),
    together,
    here: together?.ways.length ? hereOf(row, asker) : 0,
    winNow: against[0] ? winNow(row, against[0], now, settings.match?.formats.filter((f) => against.some((w) => w.format === f.id)) as MatchFormat[] | undefined) : null,
  }
}

/** Newest 60 without `after`, otherwise everything newer. Always oldest first. */
export function feed(gameId: string, after?: number): BuildEvent[] {
  const columns = 'id, ts, level, type, message, job_id jobId'
  const rows = after === undefined
    ? all<BuildEvent>(`SELECT ${columns} FROM events WHERE game_id = ? ORDER BY id DESC LIMIT 60`, gameId).reverse()
    : all<BuildEvent>(`SELECT ${columns} FROM events WHERE game_id = ? AND id > ? ORDER BY id LIMIT 100`, gameId, after)
  return rows.map((e) => ({ ...e }))
}


// ---- Players --------------------------------------------------------------

/** Everything a page shows about a player, and what the game around them needs. Several short queries, and one balance that is kept for ten seconds. */
export async function playerState(row: GameRow, wallet: string | null): Promise<PlayerState> {
  const economy = economyOf(row)
  const who = await standingOf(row, wallet, economy)
  const rests = wallet ? restsOf(row, wallet) : {}, off = wallet ? offBoards(row.id, wallet) : null, back = wallet ? doubtsOf(row, wallet) : []
  const state: PlayerState = {
    ...(Object.keys(rests).length > 0 && { rests }), ...(off && { off }), ...(back.length > 0 && { back }),
    wallet, balance: who.balance, tier: who.tier, groups: who.groups.map((g) => g.name),
    inventory: inventoryOf(row, wallet, who.tier.perks, economy),
    ...(wallet ? { badges: badgesOf(row.id, wallet), rules: rulesLeft(row, wallet, who, economy), coinRules: coinRulesLeft(row, wallet), coming: comingFor(row, wallet) } : { badges: [], rules: {}, coming: [] }),
  }
  noteTold(row, state)
  return state
}

// ---- Operator -------------------------------------------------------------

/** One line per game on the admin page. All money in dollars. */
export interface AdminGame {
  id: string
  mint: string
  name: string
  symbol: string
  launchedAt: number | null
  versionN: number | null
  /** False for a coin that was only entered here. */ hasGame: boolean
  marketCapUsd: number
  volumeUsd: number
  earnedUsd: number
  /** What this site put in at the start, part of earnedUsd. */ starterUsd: number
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
      id: row.id, mint: row.mint ?? '', name: row.name, symbol: row.symbol, launchedAt: row.launched_at,
      marketCapUsd: row.market_cap_usd, volumeUsd: row.volume_usd,
      earnedUsd: money.earned / USD, starterUsd: starterOf(row.id) / USD, spentUsd: money.spent / USD, availableUsd: money.available / USD,
      treasuryEarnedUsd: treasury(row.id).earnedUsd / USD,
      versionN: row.version_n, hasGame: row.template !== 'none',
      openBugs: get<{ n: number }>(`SELECT COUNT(*) n FROM bugs WHERE game_id = ? AND status IN ('open','fixing')`, row.id)?.n ?? 0,
      job: job ? { kind: job.kind, milestone: job.milestone, status: job.status, budgetUsd: job.budget_usd / USD, spentUsd: job.spent_usd / USD } : null,
    }
  })
}

