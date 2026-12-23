import { nanoid } from 'nanoid'
import { COIN_DECIMALS, type PotId } from '../types'
import { chain, ChainError } from './chain'
import { addEvent, all, get, run, tx, type GameRow, type MoveRow, type RoundRow } from './db'
import { logError } from './http'
import { creditBuild, post, pots, treasury, type Money } from './ledger'
import { COIN_UNIT, coinValueMicros, forgetBalance, gameById, gameRef, payoutsOn } from './lookup'
import { HOUR, oneAtATime } from './rate'

// Everything that leaves a treasury. Each step is written down before the money moves and travels with an id of
// its own, so the worker can stop anywhere and pick it up again. Who gets a prize is decided in rounds.ts.

/** Below this an on-chain move costs more in fees than it is worth. 0.001 SOL. */
export const DUST = 1_000_000n
/** The burn and build pots save up to this first, 0.01 SOL, and then move once an hour at most. */
const WORTH_MOVING = 10_000_000n
/** Nobody is sent less than one whole coin. */
export const MIN_PRIZE = COIN_UNIT

export const least = (a: bigint, b: bigint) => (a < b ? a : b)
const atLeastZero = (n: bigint) => (n > 0n ? n : 0n)
export const percentOf = (amount: bigint, percent: number) => (atLeastZero(amount) * BigInt(Math.round(percent * 100))) / 10_000n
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
 * Every pot leaves this much alone, so together they can never promise money that is not there.
 */
export async function shortage(row: GameRow): Promise<Money> {
  const [quote, coin] = await Promise.all([chain().spendable(row.id), chain().coinBalance(row.treasury, gameRef(row).mint)])
  const books = treasury(row.id)
  return { quote: atLeastZero(books.quote - quote), coin: atLeastZero(books.coin - coin) }
}

// ---- Moves -----------------------------------------------------------------

/** The chain said no before sending anything, so nothing is left to check later. */
const NOT_SENT = new Set(['too_big', 'low_balance', 'payouts_off', 'bad_amount', 'graduating'])

/**
 * Carries out a move that was written down, or finds out what became of it. False when the chain refused it and nothing
 * was sent: the money stays in its pot. Throws when the outcome is not known yet, and then the move stays open.
 */
export async function settleMove(row: GameRow, m: MoveRow): Promise<boolean> {
  const [quote, coin, ref] = [BigInt(m.quote), BigInt(m.coin), gameRef(row)]
  const close = (book: () => void) => tx(() => { book(); run('DELETE FROM moves WHERE id = ?', m.id) })
  // Before the transfer: with no price there is no way to record it.
  const solUsd = m.kind === 'build' ? await chain().solUsd() : 0
  try {
    if (m.kind === 'buy') {
      const { signature, coinOut } = await chain().buyback(ref, quote, m.id)
      close(() => {
        post({ gameId: row.id, account: 'treasury', kind: 'buyback', usd: 0, quote: -quote, coin: coinOut, ref: m.id, note: signature, to: m.pot })
        const round = m.round_id ? get<RoundRow>('SELECT * FROM rounds WHERE id = ?', m.round_id) : undefined
        if (round) run(`UPDATE rounds SET quote = '0', coin = ? WHERE id = ?`, String(BigInt(round.coin) + coinOut), round.id)
      })
    } else if (m.kind === 'burn') {
      const { signature } = await chain().burn(ref, coin, m.id)
      close(() => {
        post({ gameId: row.id, account: 'treasury', kind: 'burn', usd: -coinValueMicros(row, coin), coin: -coin, ref: m.id, note: signature, to: m.pot })
        addEvent(row.id, 'good', 'burn', `The treasury took ${wholeCoins(coin)} ${row.symbol} out of the supply for good.`)
      })
    } else {
      const { signature } = await chain().fundBuild(ref, quote, m.id)
      close(() => {
        creditBuild(row.id, m.id, quote, solUsd, signature)
        addEvent(row.id, 'good', 'build_pot', `$${((Number(quote) / 1e9) * solUsd).toFixed(2)} from the treasury now pays for building.`)
      })
    }
    return true
  } catch (e) {
    if (!(e instanceof ChainError && NOT_SENT.has(e.code))) throw e
    logError(`${m.kind} for ${row.slug}`, e)
    run('DELETE FROM moves WHERE id = ?', m.id)
    return false
  }
}

function writeDown(row: GameRow, m: Pick<MoveRow, 'kind' | 'pot'> & Partial<Money> & { round?: string }): MoveRow {
  const move: MoveRow = { id: nanoid(), game_id: row.id, kind: m.kind, pot: m.pot, round_id: m.round ?? null, quote: String(m.quote ?? 0n), coin: String(m.coin ?? 0n), created_at: Date.now() }
  run('INSERT INTO moves(id, game_id, kind, pot, round_id, quote, coin, created_at) VALUES(?,?,?,?,?,?,?,?)', move.id, move.game_id, move.kind, move.pot, move.round_id, move.quote, move.coin, move.created_at)
  return move
}

/** The largest part of the amount that keeps the price within the chain's 5% limit. */
async function gentle(row: GameRow, quoteIn: bigint): Promise<bigint> {
  let amount = quoteIn
  for (let i = 0; i < 6 && amount >= DUST; i++, amount /= 2n) {
    if ((await chain().quote(gameRef(row), 'buy', amount, 100)).priceImpact <= 0.045) return amount
  }
  return 0n
}

/** Turns SOL of a pot into coins of the same pot, as much as the price can take. False when nothing was bought. */
export async function buyCoins(row: GameRow, pot: PotId, quote: bigint, round?: string): Promise<boolean> {
  const amount = await gentle(row, quote)
  return amount >= DUST && settleMove(row, writeDown(row, { kind: 'buy', pot, quote: amount, round }))
}

/** Finishes what was interrupted, then empties the build and burn pots when there is enough in them. */
export async function workPots(gameId: string): Promise<void> {
  if (!payoutsOn()) return
  return oneAtATime(`treasury:${gameId}`, async () => {
    const row = gameById(gameId)
    if (row?.status !== 'live' || !row.mint) return
    // Moves of a round belong to rounds.ts until it lets go of them.
    for (const m of all<MoveRow>('SELECT * FROM moves WHERE game_id = ? AND round_id IS NULL', gameId)) await settleMove(row, m)

    const inPots = pots(gameId)
    if (inPots.build.quote < WORTH_MOVING && inPots.burn.quote < WORTH_MOVING && inPots.burn.coin <= 0n) return
    const lack = await shortage(row)
    const rested = (kind: string) => !get(`SELECT 1 FROM ledger WHERE game_id = ? AND account = 'treasury' AND kind = ? AND created_at > ?`, gameId, kind, Date.now() - HOUR)

    const forBuild = free(gameId, 'build').quote - lack.quote
    if (forBuild >= WORTH_MOVING && rested('build')) await settleMove(row, writeDown(row, { kind: 'build', pot: 'build', quote: forBuild }))

    if (!rested('burn')) return
    const forCoins = free(gameId, 'burn').quote - lack.quote
    if (forCoins >= WORTH_MOVING) await buyCoins(row, 'burn', forCoins)
    const coin = free(gameId, 'burn').coin - lack.coin
    if (coin > 0n && (Number(coin) / 10 ** COIN_DECIMALS) * row.price_quote * 1e9 >= Number(DUST)) await settleMove(row, writeDown(row, { kind: 'burn', pot: 'burn', coin }))
  })
}

// ---- Prizes ----------------------------------------------------------------

// Payments that keep failing go to the back of the queue so they cannot block the rest.
const tries = new Map<string, number>()

/** Sends what players are owed. The reward id travels with each payment, so a retry after a crash cannot pay twice. */
export async function payPending(): Promise<void> {
  if (!payoutsOn()) return
  return oneAtATime('pay-rewards', async () => {
    const due = all<{ id: string; game_id: string; pot: PotId; wallet: string; coin: string }>(`SELECT id, game_id, pot, wallet, coin FROM rewards WHERE status = 'pending' ORDER BY created_at, rank LIMIT 500`)
    due.sort((a, b) => (tries.get(a.id) ?? 0) - (tries.get(b.id) ?? 0))
    let failures = 0
    for (const r of due.slice(0, 100)) {
      try {
        const row = gameById(r.game_id)!
        const coin = BigInt(r.coin)
        const { signature } = await chain().payReward(gameRef(row), r.wallet, coin, r.id)
        tx(() => {
          run(`UPDATE rewards SET status = 'paid', signature = ? WHERE id = ? AND status = 'pending'`, signature, r.id)
          post({ gameId: r.game_id, account: 'treasury', kind: 'reward', usd: -coinValueMicros(row, coin), coin: -coin, ref: r.id, note: signature, to: r.pot })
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
