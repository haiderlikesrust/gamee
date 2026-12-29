import { nanoid } from 'nanoid'
import { COIN_DECIMALS, COIN_SUPPLY, type Buyback, type Economy, type PotId } from '../types'
import { chain, ChainError } from './chain'
import { gentleFor, hardStopFor } from './chain/pump-math'
import { addEvent, all, get, kvGet, kvSet, run, tx, type GameRow, type MoveRow, type RoundRow } from './db'
import { logError } from './http'
import { cleared } from './fair/prizes'
import { creditBuild, post, pots, treasury, unsorted, type Money, type Parts } from './ledger'
import { COIN_UNIT, coinValueMicros, economyOf, feeBpsOf, forgetBalance, gameById, gameRef, payoutsOn, prizesOpen } from './lookup'
import { PAYMENTS_A_DAY, ruleOpenAt } from '../limits'
import { DAY, HOUR, MINUTE, oneAtATime, SECOND } from './rate'
import { chargeTo, compareBooks } from './reconcile'
import { payoutsHeld } from './stops'

// Everything that leaves a treasury. Each step is written down before the money moves and travels with an id of
// its own, so the worker can stop anywhere and pick it up again. Who gets a prize is decided in rounds.ts.
//
// Right before anything leaves, reconcile.ts reads what this treasury has done since the last look. That is one short
// question to the chain. So nothing is paid twice even when this database is older than it seems, or when somebody
// has paid by hand in the meantime.

/** Below this an on-chain move costs more in fees than it is worth. 0.001 SOL. */
export const DUST = 1_000_000n
/** The burn and build pots save up to this first, 0.01 SOL, and then move once an hour at most. */
const WORTH_MOVING = 10_000_000n
/** Nobody is sent less than one whole coin. */
export const MIN_PRIZE = COIN_UNIT
/**
 * Below this a prize waits until the winner has an account for the coin, 0.008 SOL. We would pay 0.002 SOL to open one,
 * and the winner could close it and keep that. With many wallets and tiny prizes it would be a way to empty our wallet.
 */
const WORTH_AN_ACCOUNT = 8_000_000

export const least = (a: bigint, b: bigint) => (a < b ? a : b)
export const atLeastZero = (n: bigint) => (n > 0n ? n : 0n)
export const percentOf = (amount: bigint, percent: number) => (atLeastZero(amount) * BigInt(Math.round(percent * 100))) / 10_000n
export const lamportsOf = (row: GameRow, coin: bigint) => (Number(coin) / 10 ** COIN_DECIMALS) * row.price_quote * 1e9
export const wholeCoins = (coin: bigint) => (Number(coin) / 10 ** COIN_DECIMALS).toLocaleString('en-US', { maximumFractionDigits: 0 })

// ---- What a pot can spend --------------------------------------------------

export const potOf = (r: Pick<RoundRow, 'kind'>): PotId => (r.kind === 'event' ? 'events' : 'prizes')

/** What is in a pot and not promised yet: to a winner, to a round, or to a move that may already be on its way. */
export function free(gameId: string, pot: PotId, inPot = pots(gameId)[pot]): Money {
  const taken = [
    ...all<{ quote: string; coin: string }>(`SELECT '0' quote, coin FROM rewards WHERE game_id = ? AND status = 'pending' AND pot = ?`, gameId, pot),
    ...all<RoundRow>(`SELECT * FROM rounds WHERE game_id = ? AND status IN ('running','paying')`, gameId).filter((r) => potOf(r) === pot),
    // A round has already set aside what its own move spends.
    ...all<{ quote: string; coin: string }>('SELECT quote, coin FROM moves WHERE game_id = ? AND pot = ? AND round_id IS NULL', gameId, pot),
  ]
  return {
    quote: atLeastZero(taken.reduce((n, t) => n - BigInt(t.quote), inPot.quote)),
    coin: atLeastZero(taken.reduce((n, t) => n - BigInt(t.coin), inPot.coin)),
  }
}

/**
 * How much less the wallet holds than the books say, for example because of a missed entry or the rent it has to keep.
 * Creator fees that no claim has divided yet lie there too and are in no pot, so they do not count as there.
 * Every pot leaves this much alone, so together they can never promise money that is not there. What is written down as
 * on its way may have left the wallet already. Its own pot has set it aside, so no other pot has to make up for it.
 */
export async function shortage(row: GameRow): Promise<Money> {
  const [quote, coin] = await Promise.all([chain().spendable(gameRef(row)), chain().coinBalance(row.treasury, gameRef(row).mint)])
  const books = treasury(row.id), others = unsorted(row.id)
  const sent = all<{ quote: string; coin: string }>(`SELECT quote, coin FROM moves WHERE game_id = ?1 UNION ALL SELECT '0', coin FROM rewards WHERE game_id = ?1 AND status = 'pending'`, row.id)
  return {
    quote: atLeastZero(sent.reduce((n, m) => n - BigInt(m.quote), books.quote + others - quote)),
    coin: atLeastZero(sent.reduce((n, m) => n - BigInt(m.coin), books.coin - coin)),
  }
}

// ---- Moves -----------------------------------------------------------------

/** The chain said no before sending anything, so nothing is left to check later. Not payouts_stopped: that one is only late. */
const NOT_SENT = new Set(['too_big', 'low_balance', 'payouts_off', 'bad_amount', 'graduating'])

/**
 * Writes a move that has arrived into the books and lets go of it. False when they had it already, and then nothing changes.
 * did: what the treasury gained, negative for what left it. to: only when its pot no longer holds that much.
 */
export function bookMove(row: GameRow, m: Pick<MoveRow, 'id' | 'kind' | 'pot'>, did: Money & { signature: string; solUsd: number; to?: Parts }): boolean {
  return tx(() => {
    const { signature, quote, coin, solUsd } = did
    const { round_id } = get<{ round_id: string | null }>('SELECT round_id FROM moves WHERE id = ?', m.id) ?? { round_id: null }
    run('DELETE FROM moves WHERE id = ?', m.id)
    const to = did.to ?? chargeTo(row.id, m.pot, did)
    if (m.kind === 'build') {
      if (!creditBuild(row.id, m.id, -quote, solUsd, signature, to)) return false
      addEvent(row.id, 'good', 'build_pot', `$${((Number(-quote) / 1e9) * solUsd).toFixed(2)} from the treasury now pays for building.`)
      return true
    }
    const buy = m.kind === 'buy'
    if (!post({ gameId: row.id, account: 'treasury', kind: buy ? 'buyback' : 'burn', usd: buy ? 0 : coinValueMicros(row, coin), quote, coin, ref: m.id, note: signature, to })) return false
    if (m.pot === 'burn') useUp(row, m, did)
    if (!buy) addEvent(row.id, 'good', 'burn', `The treasury took ${wholeCoins(-coin)} ${row.symbol} out of the supply for good.`)
    const round = buy && round_id ? get<RoundRow>('SELECT * FROM rounds WHERE id = ?', round_id) : undefined
    // took_quote: what left the pot in the end, which counts towards the limit of 24 hours.
    if (round) run(`UPDATE rounds SET quote = '0', coin = ?, took_quote = ? WHERE id = ?`, String(BigInt(round.coin) + coin), String(-quote), round.id)
    return true
  })
}

/**
 * Lets go of a move when its pot no longer has the money, and says so with true. The owner may have taken it out by
 * hand, or this database is an old copy and another move has used it. Then the wallet still holds enough at times, but
 * that belongs to other pots, for example to winners. Should the move arrive after all, reconcile.ts knows it by its id.
 */
export function letGo(row: GameRow, m: MoveRow): boolean {
  const [quote, coin, has] = [BigInt(m.quote), BigInt(m.coin), pots(row.id)[m.pot]]
  // A round has set aside what its own move spends. For the others: what nobody but this move was promised.
  const may = m.round_id ? has : free(row.id, m.pot, { quote: has.quote + quote, coin: has.coin + coin })
  if (may.quote >= quote && may.coin >= coin) return false
  run('DELETE FROM moves WHERE id = ?', m.id)
  return true
}

/**
 * Carries out a move that was written down, or finds out what became of it. False when it is not possible any more and
 * nothing was sent: the money stays in its pot. Throws when the outcome is not known yet, and then the move stays open.
 */
export async function settleMove(row: GameRow, m: MoveRow): Promise<boolean> {
  if (letGo(row, m)) return false
  const [quote, coin, ref] = [BigInt(m.quote), BigInt(m.coin), gameRef(row)]
  // Before the transfer: with no price there is no way to record it.
  const solUsd = m.kind === 'build' ? await chain().solUsd() : 0
  try {
    if (m.kind === 'buy') {
      const { signature, coinOut } = await chain().buyback(ref, quote, m.id)
      bookMove(row, m, { signature, quote: -quote, coin: coinOut, solUsd })
    } else if (m.kind === 'burn') {
      const { signature } = await chain().burn(ref, coin, m.id)
      bookMove(row, m, { signature, quote: 0n, coin: -coin, solUsd })
    } else {
      const { signature } = await chain().fundBuild(ref, quote, m.id)
      bookMove(row, m, { signature, quote: -quote, coin: 0n, solUsd })
    }
    return true
  } catch (e) {
    if (!(e instanceof ChainError && NOT_SENT.has(e.code))) throw e
    logError(`${m.kind} for ${row.slug}`, e)
    run('DELETE FROM moves WHERE id = ?', m.id)
    // Over in some seconds, so whoever asked tries again and nobody goes without their coins because of it.
    if (e.code === 'graduating') throw e
    return false
  }
}

/**
 * Two workers at once are not meant to be, but one that was asleep can wake up in the middle of something that a new one has
 * done already. So what a move spends has to be there at the moment it is written down, and a round has one purchase.
 */
function stillThere(row: GameRow, m: Pick<MoveRow, 'pot' | 'quote' | 'coin' | 'round_id'>): boolean {
  if (m.round_id) return get(`SELECT 1 FROM rounds r WHERE id = ? AND status = 'paying' AND quote <> '0' AND NOT EXISTS (SELECT 1 FROM moves WHERE round_id = r.id)`, m.round_id) !== undefined
  const has = free(row.id, m.pot)
  return has.quote >= BigInt(m.quote) && has.coin >= BigInt(m.coin)
}

/** due: what has set this buyback off. It belongs to this move from now on, and is used up in the step that books it. */
const writeDown = (row: GameRow, m: Pick<MoveRow, 'kind' | 'pot'> & Partial<Money> & { round?: string; due?: Due }): MoveRow => tx(() => {
  // The pot is part of the id, so it stands on the chain too.
  const move: MoveRow = { id: `${m.pot}.${nanoid()}`, game_id: row.id, kind: m.kind, pot: m.pot, round_id: m.round ?? null, quote: String(m.quote ?? 0n), coin: String(m.coin ?? 0n), created_at: Date.now() }
  if (!stillThere(row, move) || (m.due && !stillDue(row.id, m.due))) throw new Error(`Somebody else has done this ${m.kind} already.`)
  if (m.due?.used.length) {
    const marks = marksOf(row.id)
    kvSet(marksKey(row.id), { ...marks, ...Object.fromEntries(m.due.used.map((id) => [id, { ...marks[id]!, move: move.id }])) })
  }
  run('INSERT INTO moves(id, game_id, kind, pot, round_id, quote, coin, created_at) VALUES(?,?,?,?,?,?,?,?)', move.id, move.game_id, move.kind, move.pot, move.round_id, move.quote, move.coin, move.created_at)
  return move
})

/**
 * A part of the amount that keeps the price within the limit: all of it, half of it, a quarter, and so on. 0 when the market
 * takes nothing. The limit follows what a trade costs at this moment: the price moves by less than the fees of buying and
 * selling, so nobody earns by buying right before a purchase of ours and selling right after. The chain refuses a little more than that.
 */
export async function gentle(row: GameRow, quoteIn: bigint): Promise<bigint> {
  let amount = quoteIn
  while (amount >= DUST) {
    const { priceImpact, amountIn, fees, fills } = await chain().quote(gameRef(row), 'buy', amount, 100), takes = BigInt(amountIn)
    // One that fills the curve would be carried out in two places at two prices.
    if (priceImpact <= gentleFor(fees.totalBps) && takes >= amount && !fills) return amount
    amount = least(amount, takes) / 2n
  }
  return 0n
}

/** Turns SOL of a pot into coins of the same pot, as much as the price can take. False when nothing was bought. */
export async function buyCoins(row: GameRow, pot: PotId, quote: bigint, round?: string): Promise<boolean> {
  const amount = await gentle(row, quote)
  return amount >= DUST && settleMove(row, writeDown(row, { kind: 'buy', pot, quote: amount, round }))
}

/** Coins that winners were promised and that a pot no longer has, because somebody moved them away by hand. */
function owedCoins(gameId: string, pot: PotId, inPot: Money): bigint {
  const owed = all<{ coin: string }>(`SELECT coin FROM rewards WHERE game_id = ? AND pot = ? AND status = 'pending'`, gameId, pot).reduce((n, r) => n + BigInt(r.coin), 0n)
  return atLeastZero(owed - inPot.coin)
}

// ---- When coins are bought back -------------------------------------------------

/** What has to happen before the next buyback. rule: one of the rulebook, whose times are counted over all players. */
interface Trigger extends Pick<Buyback, 'every' | 'share'> { id: string; on: Buyback['on'] | 'rule' }
/** A rule whose time is over never comes true again, so it holds nothing back. */
const triggersOf = (row: GameRow, { treasury: t, rules }: Economy = economyOf(row)): Trigger[] => [
  ...(t.buybacks ?? []),
  ...rules.flatMap((r) => (r.on && ruleOpenAt(r.time, Date.now(), row.launched_at) ? r.then.flatMap((x): Trigger[] => (x.do === 'buyback' ? [{ id: `rule:${r.id}`, on: 'rule', every: x.each, share: x.share }] : [])) : [])),
]
/** A trade costs fees and moves the price, so there is a pause after each. */
const BUYBACK_PAUSE = 10 * MINUTE
/**
 * Where each count stood when it was last used up. A new one begins at the moment the worker first sees it.
 * move: the buyback that it has set off. Whatever becomes of that one, the two always belong together.
 */
type Marks = Record<string, { on: Trigger['on']; from: number; move?: string }>
const marksKey = (gameId: string) => `buybacks:${gameId}`
const marksOf = (gameId: string) => kvGet<Marks>(marksKey(gameId)) ?? {}

/** The price of SOL that the last look at the chain used for this row. */
const solUsdOf = (row: GameRow) => (row.price_quote > 0 && row.market_cap_usd > 0 ? row.market_cap_usd / COIN_SUPPLY / row.price_quote : 1)
/** How much it takes, in what countOf() counts. */
const sizeOf = (row: GameRow, t: Trigger) => (t.on === 'volume' ? t.every / solUsdOf(row) : t.every)

function countOf(row: GameRow, t: Trigger): number {
  const n = (sql: string, ...args: string[]) => get<{ n: number | null }>(sql, row.id, ...args)!.n ?? 0
  switch (t.on) {
    case 'minutes': return Date.now() / MINUTE
    // In SOL. In dollars it would grow whenever SOL does, without a single trade.
    case 'volume': return row.volume_usd / solUsdOf(row)
    case 'cap': return row.market_cap_usd
    case 'runs': return n('SELECT COUNT(*) n FROM runs WHERE game_id = ? AND accepted = 1')
    // Nothing in a private lobby counts, so two friends cannot set off a buyback in there.
    case 'matches': return n(`SELECT COUNT(*) n FROM matches WHERE game_id = ? AND met = 'open' AND ended_at IS NOT NULL AND why <> 'lost'`)
    case 'players': return n('SELECT COUNT(DISTINCT wallet) n FROM runs WHERE game_id = ? AND accepted = 1')
    case 'spent': return n(`SELECT SUM(CAST(coin AS REAL)) / ${10 ** COIN_DECIMALS} n FROM purchases WHERE game_id = ?`)
    case 'rule': return n(`SELECT COUNT(*) n FROM rule_hits WHERE game_id = ? AND rule_id = ? AND status IN ('counted','closed')`, t.id.slice('rule:'.length))
  }
}

/** Whether a part of what is set aside is worth a trade. Coins that players spent are there already and are only burned. */
const worthTrade = (row: GameRow, has: Money, share: number) => percentOf(has.quote, share) >= WORTH_MOVING || lamportsOf(row, has.coin) >= Number(DUST)
/** There is money for a buyback, also when the creator sets nothing more aside. */
export const buybackMoney = (row: GameRow) => worthTrade(row, pots(row.id).burn, 100)
/** enough: what it uses is worth a trade right now. */
export interface BuybackNext extends Trigger { done: number; due: boolean; enough: boolean }
/** Every trigger of this game with how far it is. Without a mark it has not begun. */
export function buybacksNext(row: GameRow, economy = economyOf(row)): BuybackNext[] {
  const marks = marksOf(row.id), has = pots(row.id).burn
  return triggersOf(row, economy).map((t) => {
    const mark = marks[t.id], size = sizeOf(row, t), done = mark?.on === t.on ? Math.max(countOf(row, t) - mark.from, 0) / size : 0
    return { ...t, done: Math.min(done, 1) * t.every, due: done >= 1, enough: worthTrade(row, has, t.share) }
  })
}
/** Lets new ones begin and forgets those that are gone. A time that a wrong clock has left in the future begins again too, and so does a count of matches from when private lobbies were still in it. */
function markBuybacks(row: GameRow): void {
  const old = marksOf(row.id)
  const now: Marks = Object.fromEntries(triggersOf(row).map((t) => {
    const mark = old[t.id]
    return [t.id, mark?.on === t.on && !((t.on === 'minutes' || t.on === 'matches') && mark.from > countOf(row, t)) ? mark : { on: t.on, from: countOf(row, t) }]
  }))
  if (JSON.stringify(old) !== JSON.stringify(now)) kvSet(marksKey(row.id), now)
}

/**
 * A buyback is in the books, and in the same step whatever has set it off begins to count anew. So nothing sets off two of
 * them, wherever the worker stopped. An older copy of this database hears of it from the chain alone, and then it was for what is due.
 */
function useUp(row: GameRow, m: Pick<MoveRow, 'id' | 'kind'>, did: Money): void {
  const marks = marksOf(row.id), mine = Object.keys(marks).filter((id) => marks[id]!.move === m.id)
  const used = new Set(mine.length || m.kind !== 'buy' ? mine : buybacksNext(row).filter((t) => t.due).map((t) => t.id))
  // Its own purchase is no trading and no growth. Otherwise one buyback would set off the next, until the pot is empty.
  const [spent, grown] = m.kind === 'buy' ? [Number(-did.quote) / 1e9 / (1 + feeBpsOf(row) / 10_000), grownBy(row, did)] : [0, 0]
  const now: Marks = Object.fromEntries(triggersOf(row).flatMap((t) => {
    const mark = marks[t.id]
    if (mark?.on !== t.on) return []
    const count = countOf(row, t), size = sizeOf(row, t)
    // "Every hour" keeps its rhythm, and what has happened beyond the hundredth match counts for the next hundred. A market cap counts on from where it is.
    const from = !used.has(t.id) ? mark.from : t.on === 'cap' ? count : mark.from + Math.max(Math.floor((count - mark.from) / size), 0) * size
    return [[t.id, { on: t.on, from: from + (t.on === 'volume' ? spent : t.on === 'cap' ? grown : 0) }]]
  }))
  kvSet(marksKey(row.id), now)
}
/** By how many dollars a purchase has raised the market cap. The average price it paid lies halfway between the price before and after, as a factor. */
function grownBy(row: GameRow, { quote, coin }: Money): number {
  const fee = feeBpsOf(row), paid = Number(-quote) / 1e9 / (Number(coin) / 10 ** COIN_DECIMALS) / (1 + fee / 10_000)
  // The price in this row can be some seconds old. A buyback never does more than this.
  return row.market_cap_usd * (Math.min(Math.max((paid / row.price_quote) ** 2, 1), (1 + hardStopFor(fee)) ** 2) - 1 || 0)
}

/** share: how much of what is set aside it uses, percent. used: what has set it off, nothing when it runs by itself. */
interface Due { share: number; used: string[] }
/** The buyback whose time has come. Null when there is none, or when the last one was a moment ago. */
function dueBuyback(row: GameRow): Due | null {
  const next = buybacksNext(row), due = next.filter((t) => t.due)
  if (next.length && !due.length) return null
  // Without a word from the creator it runs by itself, once an hour. Coins that are burned were bought a moment before. One of the two is missing when the other had nothing to do.
  const now = Date.now(), pause = next.length ? BUYBACK_PAUSE : HOUR
  if (get(`SELECT 1 FROM ledger WHERE game_id = ? AND account = 'treasury' AND kind IN ('buyback','burn') AND ref LIKE 'burn.%' AND created_at > ? AND created_at <= ?`, row.id, now - pause, now)) return null
  // Each one takes its part of what the one before has left.
  return { share: next.length ? 100 * (1 - due.reduce((left, t) => left * (1 - t.share / 100), 1)) : 100, used: due.map((t) => t.id) }
}
/** Asked again in the step that writes it down, because another worker may have done it while this one was asking for the price. */
function stillDue(gameId: string, { used }: Due): boolean {
  // One that is on its way counts too, whoever sent it.
  if (get(`SELECT 1 FROM moves WHERE game_id = ? AND pot = 'burn'`, gameId)) return false
  const now = dueBuyback(gameById(gameId)!)
  return now !== null && used.every((id) => now.used.includes(id)) && (used.length > 0 || now.used.length === 0)
}
/** Coins that were bought back and not burned yet, because the worker stopped in between. */
function unburned(gameId: string): boolean {
  const last = get<{ bought: number | null; burned: number | null }>(`SELECT MAX(CASE WHEN kind = 'buyback' AND ref LIKE 'burn.%' THEN id END) bought, MAX(CASE WHEN kind = 'burn' THEN id END) burned FROM ledger WHERE game_id = ? AND account = 'treasury'`, gameId)!
  return (last.bought ?? 0) > (last.burned ?? 0)
}
/** Whether what is set aside is worth a trade now. Too little of it waits, and whatever asks for it stays due until there is enough. */
function worthBuyback(row: GameRow, has = pots(row.id).burn): boolean {
  const burns = lamportsOf(row, has.coin) >= Number(DUST), due = has.quote >= WORTH_MOVING || burns ? dueBuyback(row) : null
  return due !== null && (burns || percentOf(has.quote, due.share) >= WORTH_MOVING) || (burns && unburned(row.id))
}

/** Buys coins back when it is time, and burns what is there. */
async function buyBack(row: GameRow, lack: Money): Promise<void> {
  const due = dueBuyback(row)
  let bought = false
  if (due) {
    const quote = percentOf(free(row.id, 'burn').quote - lack.quote, due.share)
    if (quote >= WORTH_MOVING) {
      const amount = await gentle(row, quote)
      bought = amount >= DUST && await settleMove(row, writeDown(row, { kind: 'buy', pot: 'burn', quote: amount, due }))
      // The market does not take it right now, so all of it waits.
      if (!bought && !unburned(row.id)) return
    }
  } else if (!unburned(row.id)) return
  const coin = free(row.id, 'burn').coin - lack.coin
  if (coin > 0n && lamportsOf(row, coin) >= Number(DUST)) await settleMove(row, writeDown(row, { kind: 'burn', pot: 'burn', coin, ...(due && !bought && { due }) }))
}

/** Finishes what was interrupted, then empties the build and burn pots when there is enough in them. Coins that players spent before prizes are open lie there until then, and no buyback counts anything yet. */
export async function workPots(gameId: string): Promise<void> {
  if (!payoutsOn() || payoutsHeld()) return
  return oneAtATime(`treasury:${gameId}`, async () => {
    const row = gameById(gameId)
    if (row?.status !== 'live' || !row.mint || !prizesOpen(row)) return
    markBuybacks(row)
    // Moves of a round belong to rounds.ts until it lets go of them.
    const open = () => all<MoveRow>('SELECT * FROM moves WHERE game_id = ? AND round_id IS NULL', gameId)
    const enough = (p: Record<PotId, Money>) => p.build.quote >= WORTH_MOVING || worthBuyback(row, p.burn) || (['prizes', 'events'] as const).some((pot) => p[pot].quote >= DUST && owedCoins(gameId, pot, p[pot]) > 0n)
    if (open().length === 0 && !enough(pots(gameId))) return
    await compareBooks(gameId)
    try {
      for (const m of open()) await settleMove(row, m)
      if (enough(pots(gameId))) await spendPots(row)
    } catch (e) {
      // The coin is on its way from the curve to the open market, which takes some seconds. The next look does it.
      if (!(e instanceof ChainError && e.code === 'graduating')) throw e
    }
  })
}
async function spendPots(row: GameRow): Promise<void> {
  const gameId = row.id, inPots = pots(gameId), lack = await shortage(row)
  // Winners first: money that came in after their coins were gone buys them new ones.
  for (const pot of ['prizes', 'events'] as const) {
    const cost = BigInt(Math.ceil(lamportsOf(row, owedCoins(gameId, pot, inPots[pot])) * 1.1))
    if (cost > 0n) await buyCoins(row, pot, least(free(gameId, pot).quote - lack.quote, cost > DUST ? cost : DUST))
  }
  const rested = (kind: string) => !get(`SELECT 1 FROM ledger WHERE game_id = ? AND account = 'treasury' AND kind = ? AND created_at > ? AND created_at <= ?`, gameId, kind, Date.now() - HOUR, Date.now())

  const forBuild = free(gameId, 'build').quote - lack.quote
  if (forBuild >= WORTH_MOVING && rested('build')) await settleMove(row, writeDown(row, { kind: 'build', pot: 'build', quote: forBuild }))

  await buyBack(row, lack)
}

// ---- Prizes ----------------------------------------------------------------

/** rewards.waits: the treasury does not hold enough coins for it. */
export const NO_COINS = 2
/** Payments that failed or have to wait, and when to try them again. They must not block the rest, nor be asked about every few seconds. */
const tries = new Map<string, { n: number; at: number }>()
/** The second try comes at once, and every further one a little later. */
const later = (id: string, wait: number) => { const n = (tries.get(id)?.n ?? 0) + 1; tries.set(id, { n, at: Date.now() + Math.min(n - 1, 10) * wait }) }
/** At the same time. The chain confirms a payment in about a second, and winners should not wait for each other. */
const LANES = 8

/**
 * How many payments of coins from rules a game has sent in 24 hours, and with those it still owes. We pay for each of them.
 * Winners are not counted, because winnersAnHour already says how many there can be, and they must not wait for the crowd.
 */
export const paymentsOf = (gameId: string, owed = false) => get<{ n: number }>('SELECT COUNT(*) n FROM rewards WHERE game_id = ? AND rank = 0 AND paid_at > ?', gameId, Date.now() - DAY)!.n
  + (owed ? get<{ n: number }>(`SELECT COUNT(*) n FROM rewards WHERE status = 'pending' AND game_id = ? AND rank = 0 AND waits = 0`, gameId)!.n : 0)

/** Sends what players are owed. The reward id travels with each payment, so a retry after a crash cannot pay twice. */
export async function payPending(): Promise<void> {
  if (!payoutsOn() || payoutsHeld()) return
  return oneAtATime('pay-rewards', async () => {
    // The winners of a round come before coins from rules, because there can be thousands of those at midnight.
    // Only what was looked at. What waits for its check or for the owner stays owed and holds nobody up.
    const waiting = cleared(all<{ id: string; game_id: string; pot: PotId; wallet: string; coin: string; rank: number }>(`SELECT id, game_id, pot, wallet, coin, rank FROM rewards WHERE status = 'pending' AND game_id IN (SELECT id FROM games WHERE config IS NULL) ORDER BY rank = 0, created_at, rank`))
    const left = new Map<string, number>()
    const queue = waiting.filter((r) => {
      if ((tries.get(r.id)?.at ?? 0) > Date.now()) return false
      if (r.rank > 0) return true
      const n = left.get(r.game_id) ?? PAYMENTS_A_DAY - paymentsOf(r.game_id)
      left.set(r.game_id, n - 1)
      return n > 0
    }).sort((a, b) => (tries.get(a.id)?.n ?? 0) - (tries.get(b.id)?.n ?? 0)).slice(0, 100)
    let failures = 0
    /**
     * What each treasury holds without what is on its way in this pass. Null when its books could not be compared with the
     * chain, and then it pays nothing now. Asked once, however many payments wait: the lanes share the answer.
     */
    const holds = new Map<string, Promise<{ coin: bigint; sending: Record<PotId, bigint> } | null>>()
    const look = (row: GameRow) => {
      const asked = holds.get(row.id) ?? (async () => {
        await compareBooks(row.id)
        return { coin: await chain().coinBalance(row.treasury, row.mint!), sending: { prizes: 0n, events: 0n, build: 0n, burn: 0n } }
      })().catch((e: unknown) => { logError(`prizes of ${row.slug}`, e); failures++; return null })
      holds.set(row.id, asked)
      return asked
    }
    // Several in a row means the network is down, not one odd wallet.
    await Promise.all(Array.from({ length: LANES }, async () => { for (let r = queue.shift(); r && failures < 5; r = queue.shift()) await pay(r) }))

    async function pay(r: (typeof waiting)[number]) {
      if (payoutsHeld()) return
      let sent = () => {}
      try {
        const row = gameById(r.game_id)!
        const coin = BigInt(r.coin)
        const has = await look(row)
        if (!has) return later(r.id, 10 * SECOND)
        // It may just have been found on the chain, or its place went to somebody else.
        if (!get(`SELECT 1 FROM rewards WHERE id = ? AND wallet = ? AND status = 'pending'`, r.id, r.wallet)) return
        const before = get<{ note: string; created_at: number }>(`SELECT note, created_at FROM ledger WHERE kind = 'reward' AND ref = ?`, r.id)
        if (before) return void run(`UPDATE rewards SET status = 'paid', signature = ?, paid_at = ? WHERE id = ?`, before.note, before.created_at, r.id)
        if (least(has.coin, pots(row.id)[r.pot].coin - has.sending[r.pot]) < coin) {
          // The owner has moved the coins away. It is paid when there are enough again, and nobody has to hear about it every minute.
          run('UPDATE rewards SET waits = ? WHERE id = ?', NO_COINS, r.id)
          return later(r.id, MINUTE)
        }
        // Set aside before anything is asked, because the other lanes pay from the same treasury.
        has.coin -= coin
        has.sending[r.pot] += coin
        sent = () => { has.sending[r.pot] -= coin; sent = () => {} }
        if (lamportsOf(row, coin) < WORTH_AN_ACCOUNT && (await chain().opensAccount(r.wallet, row.mint!))) {
          run('UPDATE rewards SET waits = 1 WHERE id = ?', r.id)
          has.coin += coin
          return later(r.id, MINUTE)
        }
        const { signature } = await chain().payReward(gameRef(row), r.wallet, coin, r.id)
        tx(() => {
          run(`UPDATE rewards SET status = 'paid', signature = ?, paid_at = ? WHERE id = ? AND status = 'pending'`, signature, Date.now(), r.id)
          post({ gameId: r.game_id, account: 'treasury', kind: 'reward', usd: -coinValueMicros(row, coin), coin: -coin, ref: r.id, note: signature, to: chargeTo(r.game_id, r.pot, { quote: 0n, coin: -coin }) })
        })
        tries.delete(r.id)
        forgetBalance(r.wallet, row.mint)
        failures = 0
      } catch (e) {
        later(r.id, 10 * SECOND)
        logError(`reward ${r.id}`, e)
        failures++
      } finally {
        // In the books, or not sent. When nobody knows, has.coin stays lower until the next pass.
        sent()
      }
    }
  })
}
