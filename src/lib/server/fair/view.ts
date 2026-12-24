import { COUNTED_LINES, type DoubtView, type FairGame, type FairOrder, type FairView } from '../../fair-wire'
import { all, get, tx, type GameRow } from '../db'
import { fail } from '../http'
import { coinPriceUsd, COIN_UNIT } from '../lookup'
import { DAY } from '../rate'
import { COUNTED_AFTER } from '../rounds'
import { least } from '../treasury'
import { queueLength, queueTrouble } from './check'
import { asksOf, closeDoubt, doubtOf, inCoins, LOOK_DAYS, payDoubts, potNow, RULE_GONE, textOfDoubt, type Doubt } from './doubts'
import { visitById, type FairRun } from './runs'
import { mostBytes, tapesOnDisk } from './tapes'

// What the owner sees of the runs that would have won and were not paid, and what they can say about each.

const MB = 1024 * 1024
/** More than this part of the players whose runs differ, and it is the game. */
const FAULT = 1 / 5
/** A few differing runs are a few people. Below this many players nothing is said about a game. */
const PLAYERS = 5

/** More than this nobody reads one by one. The rest comes up when these are decided. */
const SHOWN = 100

/** Open lines, those first that only need a press. Never all of a flood: an order is about the same ones that the page counted. */
const open = () => all<Doubt>(`SELECT * FROM fair_doubts WHERE state = 'open' ORDER BY COALESCE(came, '') <> 'same', at, id LIMIT ${COUNTED_LINES}`)
const openOf = (gameId: string, version?: number) => open().filter((d) => d.game_id === gameId && (version === undefined || d.version_n === version))

const gameOf = (row: GameRow): DoubtView['game'] => ({ id: row.id, slug: row.slug, mint: row.mint ?? '', name: row.name, symbol: row.symbol })
const whole = (coin: string | bigint) => Number(BigInt(coin) / COIN_UNIT)

/**
 * How often runs of a version came out another way, by runs and by players, and our own test of it. Tapes that were changed,
 * clocks that do not fit and copies say nothing about the game. never: of the players whose runs differ, those with not one
 * run in this game that came out the same. When our own test is fine they can all be one person with many wallets.
 */
function differs(gameId: string, version: number) {
  const { same, ...d } = get<{ runs: number; other: number; players: number; differing: number; never: number; same: number | null }>(
    `SELECT COUNT(*) runs, COALESCE(SUM(f.out = 'other'), 0) other, COUNT(DISTINCT f.wallet) players, COUNT(DISTINCT CASE WHEN f.out = 'other' THEN f.wallet END) differing,
       COUNT(DISTINCT CASE WHEN f.out = 'other' AND NOT EXISTS (SELECT 1 FROM fair_runs x WHERE x.game_id = f.game_id AND x.wallet = f.wallet AND x.again = 'same') THEN f.wallet END) never,
       (SELECT same FROM fair_versions WHERE game_id = ?1 AND n = ?2) same
     FROM fair_runs f JOIN runs r ON r.id = f.run_id JOIN sessions s ON s.id = r.session_id WHERE f.game_id = ?1 AND s.version_n = ?2 AND (f.again = 'same' OR f.out = 'other') AND f.checked_at > ?3`, gameId, version, Date.now() - 30 * DAY)!
  return { ...d, tested: same === null ? null : same === 1 }
}
/** The same for a whole list, where one version comes up hundreds of times. */
function counted() {
  const known = new Map<string, ReturnType<typeof differs>>()
  return (id: string, version: number) => { const key = `${id}/${version}`, d = known.get(key) ?? differs(id, version); known.set(key, d); return d }
}
/** Counted by player, or somebody could send a hundred odd runs until the owner is told to pay everybody. */
const atFault = (d: ReturnType<typeof differs>) => d.tested === false || (d.players >= PLAYERS && d.differing > d.players * FAULT)

const runsOf = (d: Doubt) => (JSON.parse(d.runs) as string[]).flatMap((id) => get<FairRun & { score: number | null; ended_at: number | null }>('SELECT f.*, r.score, r.ended_at FROM fair_runs f JOIN runs r ON r.id = f.run_id WHERE f.run_id = ?', id) ?? [])
/**
 * Whether a game at fault explains all that speaks against this run: another score, or a rule that did not come true.
 * No tape, a tape that does not fit, or the presses of somebody else are never the fault of a game.
 */
function byGame(d: Doubt, runs = runsOf(d)): boolean {
  return d.why === 'other' && runs.length > 0 && runs.every((r) => r.out === 'other' || (r.out === null && r.again === 'same')) && (runs.some((r) => r.out === 'other') || (JSON.parse(d.reasons) as string[]).includes(RULE_GONE))
}
/** So many new players with another score, in a version that comes out the same in our own test, are more likely one person with many wallets than the game. */
const CROWD = 20
const crowded = (d: ReturnType<typeof differs>) => d.tested === true && d.never >= CROWD
/**
 * Whether nothing at all speaks for this run: it could not be believed, and this wallet has never shown us a real one in this
 * game. While we are only late with it, it is our turn. crowd: another score is enough, see crowded().
 */
const unproven = (d: Doubt, crowd: boolean) => d.why !== 'lost' && d.came !== 'same' && (d.why === 'late' ? crowd && d.came === 'other' : crowd || !byGame(d)) && get(`SELECT 1 FROM fair_runs WHERE game_id = ? AND wallet = ? AND again = 'same' AND out IS NULL LIMIT 1`, d.game_id, d.wallet) === undefined

function shown(d: Doubt, row: GameRow, count: ReturnType<typeof counted>, now: number): DoubtView {
  const coins = whole(d.coins_then), runs = runsOf(d), first = runs[0], v = first?.visit ? visitById(first.visit) : undefined
  const tape = v && get<{ bytes: number | null; n: number }>('SELECT SUM(bytes) bytes, COUNT(*) n FROM fair_tapes WHERE visit = ?', v.id)
  const notes = JSON.parse(d.notes) as string[], reasons = JSON.parse(d.reasons) as string[]
  // It can have come after its round. That pays nothing by itself, but it is worth knowing.
  if (d.came === 'other') for (const r of runs) if (r.checked_at !== null && r.checked_at > d.at && r.why && !reasons.includes(r.why)) notes.unshift(`We have played it since then. ${r.why}`)
  const { runs: n, other } = count(row.id, d.version_n ?? 0)
  return {
    id: d.id, game: gameOf(row), version: d.version_n ?? 0, wallet: d.wallet, text: textOfDoubt(d), coins, usd: coins * coinPriceUsd(row), now,
    score: d.score, ours: first?.ours ?? d.ours, reasons, notes, came: d.came,
    tape: tape?.n ? { kb: Math.ceil((tape.bytes ?? 0) / 1024), minutes: Math.max(1, Math.round(((first!.ended_at ?? v!.last_at) - v!.started_at) / 60_000)), runs: tape.n } : null,
    differs: { runs: n, other }, at: d.at, until: d.at + LOOK_DAYS * DAY,
  }
}

/** GET /api/admin/fair. */
export function fairView(): FairView {
  const rows = new Map<string, GameRow>(), rowOf = (id: string) => rows.get(id) ?? (rows.set(id, get<GameRow>('SELECT * FROM games WHERE id = ?', id)!), rows.get(id)!)
  const list = open(), games = new Map<string, FairGame>(), same = new Map<string, FairView['same'][number]>(), count = counted()
  const add = (id: string, version: number) => {
    const key = `${id}/${version}`
    if (!games.has(key)) { const d = count(id, version); games.set(key, { game: gameOf(rowOf(id)), version, ...d, atFault: atFault(d), waiting: 0, coins: 0, others: 0, unproven: { runs: 0, wallets: 0, coins: 0 } }) }
    return games.get(key)!
  }
  const wallets = new Set<string>(), asks = asksOf(list)
  for (const d of list) {
    const coins = whole(asks.get(d.id)!)
    if (d.came === 'same') {
      const s = same.get(d.game_id) ?? { game: gameOf(rowOf(d.game_id)), runs: 0, coins: 0 }
      s.runs++; s.coins += coins
      same.set(d.game_id, s)
      continue
    }
    const g = add(d.game_id, d.version_n ?? 0)
    if (byGame(d)) { g.waiting++; g.coins += coins } else g.others++
    if (!unproven(d, crowded(count(d.game_id, d.version_n ?? 0)))) continue
    const key = `${d.game_id}/${d.version_n}/${d.wallet}`
    g.unproven.runs++; g.unproven.coins += whole(d.coins_then)
    if (!wallets.has(key)) { wallets.add(key); g.unproven.wallets++ }
  }
  // Live versions that our own test says do not come out the same, also while nobody waits.
  for (const t of all<{ id: string; n: number }>(`SELECT g.id, v.n FROM fair_versions v JOIN games g ON g.id = v.game_id AND g.version_n = v.n WHERE v.same = 0 AND g.status = 'live' LIMIT 200`)) add(t.id, t.n)
  const pots = new Map<string, ReturnType<typeof potNow>>()
  const now = (d: Doubt) => {
    const key = `${d.game_id}/${d.pot}`, row = rowOf(d.game_id), of = pots.get(key) ?? potNow(row, d.pot)
    pots.set(key, of)
    return row.status === 'live' && row.mint ? whole(least(asksOf([d]).get(d.id)!, inCoins(row, of(d)))) : 0
  }
  const disk = tapesOnDisk(), trouble = queueTrouble()
  const over = get<{ n: number; since: number | null }>(`SELECT COUNT(*) n, MIN(r.ends_at) since FROM rounds r JOIN fair_rounds f ON f.round_id = r.id WHERE r.status = 'running' AND r.ends_at <= ?`, Date.now() - COUNTED_AFTER)!
  return {
    doubts: list.slice(0, SHOWN).map((d) => shown(d, rowOf(d.game_id), count, now(d))), total: get<{ n: number }>(`SELECT COUNT(*) n FROM fair_doubts WHERE state = 'open'`)!.n, more: get<{ n: number }>('SELECT COALESCE(SUM(more), 0) n FROM fair_rounds WHERE seen_at > ?', Date.now() - LOOK_DAYS * DAY)!.n,
    games: [...games.values()].sort((a, b) => Number(b.atFault) - Number(a.atFault) || b.waiting - a.waiting), same: [...same.values()],
    rounds: { waiting: over.n, since: over.since },
    tapes: { count: disk.count, mb: Math.round((disk.bytes / MB) * 10) / 10, mostMb: Math.round(mostBytes() / MB) },
    queue: { waiting: queueLength(), trouble: trouble?.message ?? null },
  }
}

const DECIDED = 'Somebody has decided about this run already, or its time is over.'
/** Nothing of a pot is free for somebody who comes after everybody else. */
const EMPTY = 'The pot can pay nothing of this right now, because what is in it was promised to other players, or the limit of 24 hours is reached. It stays on the list. Try again later.'
/** POST /api/admin/fair. by: the wallet of the owner, which is kept with the decision. */
export async function fairOrder(o: FairOrder, by: string): Promise<FairView> {
  if ('id' in o && o.do === 'no') {
    if (!closeDoubt(o.id, by)) fail(409, 'decided', DECIDED)
    return fairView()
  }
  if ('id' in o) {
    if (doubtOf(o.id)?.state !== 'open') fail(409, 'decided', DECIDED)
    const done = await payDoubts([o.id], by)
    if (!done.paid) fail(409, 'pot_empty', EMPTY)
    return { ...fairView(), done }
  }
  if (o.do === 'noGame') {
    const crowd = crowded(differs(o.game, o.version)), none = openOf(o.game, o.version).filter((d) => unproven(d, crowd))
    tx(() => { for (const d of none) closeDoubt(d.id, by) })
    return fairView()
  }
  if (o.do === 'payGame' && !atFault(differs(o.game, o.version))) fail(409, 'not_at_fault', 'This game is not at fault any more. Look at its runs one by one.')
  const list = o.do === 'paySame' ? openOf(o.game).filter((d) => d.came === 'same') : openOf(o.game, o.version).filter((d) => d.came !== 'same' && byGame(d))
  const done = await payDoubts(list.map((d) => d.id), by)
  if (list.length && !done.paid) fail(409, 'pot_empty', EMPTY)
  return { ...fairView(), done }
}

/** For the studio and the versions on the page of a game: winners of this one are checked by hand. */
export const isByHand = (gameId: string, version: number) => atFault(differs(gameId, version))
