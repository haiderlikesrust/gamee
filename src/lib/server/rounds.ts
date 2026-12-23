import { SPLITS, type Contest, type CupInput, type SplitId, type Treasury } from '../types'
import { ranking } from './boards'
import { chain } from './chain'
import { addEvent, all, get, run, tx, type GameRow, type MoveRow, type RoundRow } from './db'
import { logError } from './http'
import { COIN_UNIT, economyOf, gameById, payoutsOn, utcDay } from './lookup'
import { DAY, HOUR, oneAtATime } from './rate'
import { roundId } from './schema'
import { buyCoins, DUST, free, least, MIN_PRIZE, percentOf, potOf, settleMove, shortage, wholeCoins } from './treasury'

// Rounds: a day or a week of a contest, an event, and a day of coins from rules. What counts is copied into the
// round when it starts, so nothing a creator saves later changes what players were promised.
//
//   waiting -> running -> paying -> done
//
// "paying" is entered in one step with the winners and the money, before a single coin moves. From there every
// step can be repeated: buy coins for the SOL, write down who gets what, and treasury.ts sends it.

const WEEK = 7 * DAY
/** Monday 00:00 UTC. The first day of 1970 was a Thursday. */
export const utcWeek = (ts: number) => Math.floor((ts - 4 * DAY) / WEEK) * WEEK + 4 * DAY

export type EventRules = Omit<CupInput, 'startsAt' | 'endsAt'>
export const rulesOf = <T extends Contest | EventRules>(r: RoundRow) => JSON.parse(r.rules) as T

interface Winner { wallet: string; rank: number; /** Their part of the prize is this much of all weights together. */ weight: string }
interface Plan { since: number; to: Winner[] }

// ---- Start -----------------------------------------------------------------

/**
 * Opens the rounds of today and of this week, and starts events that are due. Cheap when there is nothing to do.
 * The worker calls it, and so does everything that has to happen in the right round: a run that ends, a new plan.
 */
export function openRounds(gameId: string, now = Date.now()): void {
  const [today, week] = [utcDay(now), utcWeek(now)]
  const due = () => all<RoundRow>(`SELECT * FROM rounds WHERE game_id = ? AND kind = 'event' AND status = 'waiting' AND starts_at <= ? ORDER BY starts_at`, gameId, now)
  const behind = (row: GameRow) => (row.opened_day ?? 0) < today || (row.opened_week ?? 0) < week
  const seen = gameById(gameId)
  if (seen?.status !== 'live' || !payoutsOn() || (!behind(seen) && due().length === 0)) return
  tx(() => {
    const row = gameById(gameId)!
    if (behind(row)) {
      const { treasury, rules } = economyOf(row)
      for (const c of treasury.contests) {
        const [opened, period, length] = c.every === 'day' ? [row.opened_day, today, DAY] : [row.opened_week, week, WEEK]
        // One that was added in the middle of a round starts with the next one.
        if ((opened ?? 0) >= period) continue
        run(`INSERT OR IGNORE INTO rounds(id, game_id, kind, contest_id, rules, status, starts_at, ends_at, created_at) VALUES(?,?,'contest',?,?,'running',?,?,?)`,
          roundId(gameId, c.id, period), gameId, c.id, JSON.stringify(c), Math.max(period, row.launched_at ?? 0), period + length, now)
      }
      if (rules.some((r) => r.on && r.then.some((t) => t.do === 'coins'))) openRuleDay(gameId, today, treasury.rulePay)
      run('UPDATE games SET opened_day = ?, opened_week = ? WHERE id = ?', today, week, gameId)
    }
    for (const r of due()) {
      const { name, share } = rulesOf<EventRules>(r)
      const saved = free(gameId, 'events')
      const [quote, coin] = [percentOf(saved.quote, share), percentOf(saved.coin, share)]
      run(`UPDATE rounds SET status = 'running', quote = ?, coin = ? WHERE id = ?`, String(quote), String(coin), r.id)
      addEvent(gameId, 'good', 'round', `The event “${name}” has started. ${quote >= DUST || coin >= MIN_PRIZE ? 'Its prize is set aside.' : 'The savings for events are empty, so it has no prize.'}`)
    }
  })
}

/** The round in which coins from rules of this day add up. What rules may pay is fixed when the day starts, or by the first claim of a game that had no such rule yet. */
export function openRuleDay(gameId: string, day: number, pay: Treasury['rulePay']): void {
  run(`INSERT OR IGNORE INTO rounds(id, game_id, kind, rules, status, starts_at, ends_at, created_at) VALUES(?,?,'rules',?,'running',?,?,?)`,
    `${gameId}-r-${new Date(day).toISOString().slice(0, 10)}`, gameId, JSON.stringify(pay), day, day + DAY, Date.now())
}

/** The event that runs right now. By the clock, so nobody depends on how fast the worker is. */
export const activeEvent = (gameId: string, now = Date.now()) =>
  get<RoundRow>(`SELECT * FROM rounds WHERE game_id = ? AND kind = 'event' AND status IN ('waiting','running') AND starts_at <= ? AND ends_at > ?`, gameId, now, now)

// ---- Who wins ----------------------------------------------------------------

/** How far down the board to look for wallets that still hold enough. */
const MAX_CHECKED = 300

/** What each place weighs against the others. */
function weights(split: SplitId, places: number): bigint[] {
  const at: Record<SplitId, (i: number) => bigint> = { ladder: (i) => 1_000_000_000n / BigInt(i + 1), steep: (i) => 1n << BigInt(places - 1 - i), even: () => 1n }
  return Array.from({ length: places }, (_, i) => at[split in SPLITS ? split : 'ladder'](i))
}

/** Cuts a prize by weight, exact to the base unit. What rounding leaves over stays in the treasury. */
export function splitPot(pot: bigint, winners: number, split: SplitId = 'ladder'): bigint[] {
  if (pot <= 0n || winners < 1) return []
  const w = weights(split, winners)
  const sum = w.reduce((a, b) => a + b, 0n)
  return w.map((x) => (pot * x) / sum)
}

/** The winners of the last rounds of this contest, who sit this one out. */
function resting(r: RoundRow, rounds: number): Set<string> {
  if (!rounds) return new Set()
  return new Set(all<{ wallet: string }>(
    `SELECT wallet FROM rewards WHERE round IN (SELECT id FROM rounds WHERE game_id = ? AND contest_id = ? AND ends_at < ? AND status = 'done' ORDER BY ends_at DESC LIMIT ?)`,
    r.game_id, r.contest_id, r.ends_at, rounds).map((x) => x.wallet))
}

/** Can play, but not win: the creator, the treasury itself, and whoever sits this round out. */
export const barred = (row: GameRow, r: RoundRow): Set<string> =>
  new Set([row.creator, row.treasury, ...resting(r, r.kind === 'contest' ? rulesOf<Contest>(r).sitOut : 0)])

export const boardOf = (r: RoundRow) => {
  const { measure, boosts, minScore } = rulesOf<Contest | EventRules>(r)
  return { from: r.starts_at, to: r.ends_at, measure, boosts, minScore, ...(r.kind === 'event' ? { event: r.id } : {}) }
}

/** The best players who hold enough right now. */
async function winnersOf(row: GameRow, r: RoundRow): Promise<Winner[]> {
  const { minHold, winners, split } = rulesOf<Contest | EventRules>(r)
  const need = BigInt(minHold) * COIN_UNIT
  const out = barred(row, r)
  const to: string[] = []
  for (const { wallet } of ranking(row, boardOf(r), MAX_CHECKED)) {
    if (to.length >= winners) break
    if (!out.has(wallet) && (need === 0n || (await chain().coinBalance(wallet, row.mint!)) >= need)) to.push(wallet)
  }
  const w = weights(split, to.length)
  return to.map((wallet, i) => ({ wallet, rank: i + 1, weight: String(w[i]) }))
}

/** Everybody who earned coins from rules that day and still holds enough. One stack of coins cannot be in two wallets at this moment. */
async function claimantsOf(row: GameRow, r: RoundRow): Promise<Winner[]> {
  const need = BigInt((JSON.parse(r.rules) as Treasury['rulePay']).minHold) * COIN_UNIT
  const claims = new Map<string, bigint>()
  for (const h of all<{ wallet: string; coin: string }>(`SELECT wallet, coin FROM rule_hits WHERE game_id = ? AND day = ? AND status = 'counted' AND coin <> '0' ORDER BY id`, row.id, r.starts_at)) {
    claims.set(h.wallet, (claims.get(h.wallet) ?? 0n) + BigInt(h.coin))
  }
  const queue = [...claims].filter(([wallet]) => wallet !== row.creator && wallet !== row.treasury)
  const to: Winner[] = []
  for (let i = 0; i < queue.length; i += 8) {
    const batch = queue.slice(i, i + 8)
    const held = await Promise.all(batch.map(([wallet]) => (need === 0n ? need : chain().coinBalance(wallet, row.mint!))))
    batch.forEach(([wallet, coin], n) => { if (held[n]! >= need) to.push({ wallet, rank: 0, weight: String(coin) }) })
  }
  return to
}

// ---- End ---------------------------------------------------------------------

const sumOf = (to: Winner[]) => to.reduce((n, w) => n + BigInt(w.weight), 0n)
const WAIT_FOR_COINS = 2 * HOUR

function finished(row: GameRow, r: RoundRow, text: string | null) {
  // Whatever is left of what was set aside is free again.
  run(`UPDATE rounds SET status = 'done', quote = '0', coin = '0' WHERE id = ?`, r.id)
  if (r.kind === 'rules') run(`UPDATE rule_hits SET status = 'closed' WHERE game_id = ? AND day = ? AND status = 'counted' AND coin <> '0'`, row.id, r.starts_at)
  if (text) addEvent(row.id, 'good', 'round', text)
}

/** Fixes who wins and what they share. Returns the round as it is now, or null when nobody won. */
async function settleWinners(row: GameRow, r: RoundRow): Promise<RoundRow | null> {
  const to = r.kind === 'rules' ? await claimantsOf(row, r) : await winnersOf(row, r)
  const lack = await shortage(row)
  return tx(() => {
    if (to.length === 0) {
      finished(row, r, r.kind === 'event' ? `The event “${rulesOf<EventRules>(r).name}” is over. Nobody won, so its prize goes back into the savings for events.` : null)
      return null
    }
    let quote = BigInt(r.quote) - lack.quote
    let coin = BigInt(r.coin) - lack.coin
    if (r.kind !== 'event') {
      const { share } = JSON.parse(r.rules) as { share: number }
      const pot = free(row.id, 'prizes')
      quote = percentOf(pot.quote - lack.quote, share)
      coin = percentOf(pot.coin - lack.coin, share)
      if (r.kind === 'rules') {
        // Rules pay what was earned and no more, so buy only what is missing, with a little room for the price.
        // A few coins can cost less than the smallest purchase that makes sense. The rest of those stays in the pot.
        const earned = sumOf(to)
        coin = least(coin, earned)
        const cost = BigInt(Math.ceil((Number(earned - coin) / Number(COIN_UNIT)) * row.price_quote * 1e9 * 1.1))
        quote = cost === 0n ? 0n : least(quote, cost > DUST ? cost : DUST)
      }
    }
    const next: RoundRow = { ...r, status: 'paying', quote: String(quote > 0n ? quote : 0n), coin: String(coin > 0n ? coin : 0n), plan: JSON.stringify({ since: Date.now(), to } satisfies Plan) }
    run(`UPDATE rounds SET status = 'paying', quote = ?, coin = ?, plan = ? WHERE id = ?`, next.quote, next.coin, next.plan, r.id)
    return next
  })
}

/** Turns the round's SOL into coins. What the price cannot take stays in the pot. */
async function buyPrize(row: GameRow, r: RoundRow): Promise<void> {
  const open = get<MoveRow>('SELECT * FROM moves WHERE round_id = ?', r.id)
  const { since } = JSON.parse(r.plan!) as Plan
  let bought = false
  try {
    bought = open ? await settleMove(row, open) : await buyCoins(row, potOf(r), BigInt(r.quote), r.id)
  } catch (e) {
    // Unknown, so try again on the next pass. After a while the winners get the coins that are already there.
    if (Date.now() - since < WAIT_FOR_COINS) throw e
    logError(`coins for ${r.id}`, e)
    // It is still settled later, and then its coins stay in the pot.
    run('UPDATE moves SET round_id = NULL WHERE round_id = ?', r.id)
  }
  if (bought) return
  run(`UPDATE rounds SET quote = '0' WHERE id = ?`, r.id)
  if (BigInt(r.coin) < MIN_PRIZE && BigInt(r.quote) >= DUST) addEvent(row.id, 'warn', 'round', `The coins for “${titleOf(r)}” could not be bought, so the money stays in its pot.`)
}

export const titleOf = (r: RoundRow) => (r.kind === 'rules' ? 'Coins from rules' : rulesOf<Contest | EventRules>(r).name)

/** Writes down what everybody gets. From here on it is owed. */
function book(row: GameRow, r: RoundRow) {
  tx(() => {
    const { to } = JSON.parse(r.plan!) as Plan
    const sum = sumOf(to)
    const prize = r.kind === 'rules' ? least(BigInt(r.coin), sum) : BigInt(r.coin)
    let paid = 0
    let total = 0n
    to.forEach((w, i) => {
      const coin = (prize * BigInt(w.weight)) / sum
      if (coin < MIN_PRIZE) return
      run('INSERT OR IGNORE INTO rewards(id, game_id, round, pot, wallet, rank, coin, created_at) VALUES(?,?,?,?,?,?,?,?)', `${r.id}-${i + 1}`, row.id, r.id, potOf(r), w.wallet, w.rank, String(coin), Date.now())
      paid++
      total += coin
    })
    const coins = `${wholeCoins(total)} ${row.symbol}`
    finished(row, r, paid === 0 ? (r.kind === 'event' ? `The event “${titleOf(r)}” is over. There was no prize to pay out.` : null)
      : r.kind === 'rules' ? `Rules paid ${coins} to ${paid === 1 ? 'one player' : `${paid} players`}.`
        : `${titleOf(r)}: ${paid === 1 ? 'the winner gets' : `the ${paid} best players share`} ${coins}.`)
  })
}

/** Ends every round of a game that is over and books its prizes. Call it as often as you like: a round is paid once. */
export async function finishRounds(gameId: string): Promise<void> {
  if (!payoutsOn()) return
  return oneAtATime(`treasury:${gameId}`, async () => {
    openRounds(gameId)
    const row = gameById(gameId)
    if (row?.status !== 'live' || !row.mint) return
    let trouble: unknown
    const stuck = new Set<string | null>()
    // Rounds that already have their winners come first, because their money is set aside.
    for (const r of all<RoundRow>(`SELECT * FROM rounds WHERE game_id = ? AND (status = 'paying' OR (status = 'running' AND ends_at <= ?)) ORDER BY status = 'running', ends_at, created_at, id`, gameId, Date.now())) {
      // Who sits out the next round of a contest depends on this one.
      if (r.contest_id && stuck.has(r.contest_id)) continue
      try {
        const now = r.status === 'paying' ? r : await settleWinners(row, r)
        if (!now) continue
        if (BigInt(now.quote) > 0n) await buyPrize(row, now)
        book(row, get<RoundRow>('SELECT * FROM rounds WHERE id = ?', r.id)!)
      } catch (e) {
        trouble ??= e
        stuck.add(r.contest_id)
      }
    }
    if (trouble) throw trouble
  })
}
