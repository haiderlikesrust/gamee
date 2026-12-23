import { COIN_DECIMALS } from '../types'
import { chain, ChainError } from './chain'
import { addEvent, all, kvGet, kvSet, run, tx, type GameRow } from './db'
import { COIN_UNIT, coinValueMicros, economyOf, forgetBalance, gameById, gameRef, leaderboard, payoutsOn, utcDay } from './games'
import { logError } from './http'
import { post, treasury } from './ledger'
import { DAY, HOUR, oneAtATime } from './rate'

/** Below this a buyback costs more in fees than it is worth. 0.001 SOL. */
const MIN_BUYBACK = 1_000_000n
/** How far down the board to look for wallets that still hold enough. */
const MAX_CHECKED = 300

/** Shares proportional to 1, 1/2, 1/3 and so on, exact to the base unit. Leftover dust stays in the treasury. */
export function splitPot(pot: bigint, winners: number): bigint[] {
  if (pot <= 0n || winners < 1) return []
  const weights = Array.from({ length: winners }, (_, i) => 1_000_000_000n / BigInt(i + 1))
  const total = weights.reduce((a, b) => a + b, 0n)
  return weights.map((w) => (pot * w) / total)
}

const percentOf = (amount: bigint, percent: number) => (amount > 0n ? (amount * BigInt(Math.round(percent * 100))) / 10_000n : 0n)
const least = (a: bigint, b: bigint) => (a < b ? a : b)
const roundName = (day: number) => new Date(day).toISOString().slice(0, 10)

/** The best players of a day who hold enough right now. The creator can play, but not win their own treasury. */
async function pickWinners(row: GameRow, day: number): Promise<string[]> {
  const { rewards } = economyOf(row)
  const need = BigInt(rewards.minHoldToWin) * COIN_UNIT
  const winners: string[] = []
  for (const s of leaderboard(row, day, MAX_CHECKED)) {
    if (winners.length >= rewards.winners) break
    if (s.wallet === row.creator || s.wallet === row.treasury) continue
    if ((await chain().coinBalance(s.wallet, row.mint!)) >= need) winners.push(s.wallet)
  }
  return winners
}

interface PendingBuyback { quote: string; since: number }
const pendingKey = (gameId: string) => `buyback-pending:${gameId}`
const boughtKey = (gameId: string, round: string) => `buyback-done:${gameId}:${round}`

/** The chain said no before sending anything, so nothing is left to check later. */
const NOT_SENT = new Set(['too_big', 'low_balance', 'payouts_off', 'bad_amount', 'graduating'])
const WAIT_FOR_BUYBACK = 2 * HOUR

/** The largest part of the amount that keeps the price within the chain's 5% limit. */
async function gentle(row: GameRow, quoteIn: bigint): Promise<bigint> {
  let amount = quoteIn
  for (let i = 0; i < 6 && amount >= MIN_BUYBACK; i++, amount /= 2n) {
    if ((await chain().quote(gameRef(row), 'buy', amount, 100)).priceImpact <= 0.045) return amount
  }
  return 0n
}

/**
 * Buys at most once per round. The amount is written down before the money
 * moves. If the outcome is unknown (crash, slow network), the next try repeats
 * the same amount, which the chain layer answers with the earlier purchase if
 * that one went through.
 */
async function buybackOnce(row: GameRow, round: string, share: bigint): Promise<bigint> {
  const done = kvGet<string>(boughtKey(row.id, round))
  if (done !== undefined) return BigInt(done)
  const before = kvGet<PendingBuyback>(pendingKey(row.id))
  const quoteIn = before ? BigInt(before.quote) : await gentle(row, share)
  if (quoteIn < MIN_BUYBACK) return 0n
  const pending: PendingBuyback = before ?? { quote: String(quoteIn), since: Date.now() }
  kvSet(pendingKey(row.id), pending)
  try {
    const { signature, coinOut } = await chain().buyback(gameRef(row), quoteIn)
    tx(() => {
      post({ gameId: row.id, account: 'treasury', kind: 'buyback', usd: 0, quote: -quoteIn, coin: coinOut, ref: signature, note: round })
      kvSet(boughtKey(row.id, round), String(coinOut))
      run('DELETE FROM kv WHERE key = ?', pendingKey(row.id))
    })
    return coinOut
  } catch (e) {
    logError(`buyback ${row.slug}`, e)
    if (e instanceof ChainError && NOT_SENT.has(e.code)) run('DELETE FROM kv WHERE key = ?', pendingKey(row.id))
    // Leaving the round open makes the worker try again on its next pass.
    else if (Date.now() - pending.since < WAIT_FOR_BUYBACK) throw e
    addEvent(row.id, 'warn', 'reward', "Today's buyback did not go through, so the rewards use only coins the treasury already holds.")
    return 0n
  }
}

/**
 * Pays yesterday's best players. Runs at most once per UTC day per game and can
 * be called as often as you like. It only books the rewards;
 * payPendingRewards() sends them.
 */
export async function runRewardRound(gameId: string): Promise<void> {
  if (!payoutsOn()) return
  return oneAtATime(`reward:${gameId}`, async () => {
    const row = gameById(gameId)
    if (row?.status !== 'live' || !row.mint) return
    const now = Date.now()
    const today = utcDay(now)
    const day = today - DAY
    const { rewards } = economyOf(row)
    if (!rewards.enabled || rewards.dailyTreasuryPercent <= 0) return
    if ((row.last_reward_at ?? 0) >= today || (row.launched_at ?? now) >= today) return

    const round = roundName(day)
    const winners = await pickWinners(row, day)
    if (winners.length === 0) {
      run('UPDATE games SET last_reward_at = ? WHERE id = ?', now, gameId)
      return
    }

    // Spend from whichever is smaller, the books or the wallet, so a missed
    // entry can never make the treasury promise coins it does not have.
    const books = treasury(gameId)
    const [quoteHeld, coinHeld] = await Promise.all([chain().quoteBalance(row.treasury), chain().coinBalance(row.treasury, row.mint)])
    const owed = all<{ coin: string }>(`SELECT coin FROM rewards WHERE game_id = ? AND status = 'pending'`, gameId).reduce((s, r) => s + BigInt(r.coin), 0n)
    const boughtBefore = BigInt(kvGet<string>(boughtKey(gameId, round)) ?? 0)
    const fromCoins = percentOf(least(books.coin, coinHeld) - owed - boughtBefore, rewards.dailyTreasuryPercent)
    const bought = await buybackOnce(row, round, percentOf(least(books.quote, quoteHeld), rewards.dailyTreasuryPercent))

    const pot = fromCoins + bought
    const shares = splitPot(pot, winners.length)
    tx(() => {
      let paid = 0
      winners.forEach((wallet, i) => {
        const coin = shares[i] ?? 0n
        if (coin <= 0n) return
        run('INSERT OR IGNORE INTO rewards(id, game_id, round, wallet, rank, coin, created_at) VALUES(?,?,?,?,?,?,?)', `${gameId}-${round}-${i + 1}`, gameId, round, wallet, i + 1, String(coin), now)
        paid++
      })
      run('UPDATE games SET last_reward_at = ? WHERE id = ?', now, gameId)
      run('DELETE FROM kv WHERE key = ?', boughtKey(gameId, round))
      if (paid > 0) {
        const total = (Number(pot) / 10 ** COIN_DECIMALS).toLocaleString('en-US', { maximumFractionDigits: 0 })
        addEvent(gameId, 'good', 'reward', `${paid === 1 ? "Yesterday's best player wins" : `Yesterday's top ${paid} players share`} ${total} ${row.symbol}.`)
      }
    })
  })
}

// Rewards that keep failing go to the back of the queue so they cannot block the rest.
const tries = new Map<string, number>()

/** Sends booked rewards. The reward id travels with each payment, so a retry after a crash cannot pay twice. */
export async function payPendingRewards(): Promise<void> {
  if (!payoutsOn()) return
  return oneAtATime('pay-rewards', async () => {
    const due = all<{ id: string; game_id: string; wallet: string; coin: string }>(`SELECT id, game_id, wallet, coin FROM rewards WHERE status = 'pending' ORDER BY created_at, rank LIMIT 500`)
    due.sort((a, b) => (tries.get(a.id) ?? 0) - (tries.get(b.id) ?? 0))
    let failures = 0
    for (const r of due.slice(0, 100)) {
      try {
        const row = gameById(r.game_id)!
        const coin = BigInt(r.coin)
        const { signature } = await chain().payReward(gameRef(row), r.wallet, coin, r.id)
        tx(() => {
          run(`UPDATE rewards SET status = 'paid', signature = ? WHERE id = ? AND status = 'pending'`, signature, r.id)
          post({ gameId: r.game_id, account: 'treasury', kind: 'reward', usd: -coinValueMicros(row, coin), coin: -coin, ref: r.id, note: signature })
        })
        tries.delete(r.id)
        forgetBalance(r.wallet, row.mint)
        failures = 0
      } catch (e) {
        tries.set(r.id, (tries.get(r.id) ?? 0) + 1)
        logError(`reward ${r.id}`, e)
        // Several in a row means the network is down, not one odd wallet.
        if (++failures >= 5) return
      }
    }
  })
}
