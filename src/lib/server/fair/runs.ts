import { createHmac } from 'node:crypto'
import { canon } from '../../fair'
import type { FairAnswer, StartFair, TapeAsk } from '../../fair-wire'
import type { Contest, PlaySettings, PlayerState } from '../../types'
import { runsBehind, standings, totalOf } from '../boards'
import { all, get, run, tx, type GameRow, type RoundRow } from '../db'
import { sessionSecret } from '../secret'
import { logError } from '../http'
import { cannotWin, coinPriceUsd, COIN_UNIT, publishedManifest } from '../lookup'
import { DAY, HOUR, MINUTE, SECOND } from '../rate'
import { barred, boardOf, COUNTED_AFTER, rulesOf, type EventRules } from '../rounds'
import { COIN_RULES_A_DAY } from '../../rules'
import { proved, sealing } from './proofs'
import { engineNow, fairOn, fairSince, proofsSince, sessionOfPlay, takeSeed } from './seeds'

// What play.ts tells us about sessions and runs, and which runs we want a tape of. Not of every run: only of those that
// stand on a place that is paid, and of some that brought coins from rules.

// ---- Sessions and runs ------------------------------------------------------------------

/** A session has begun. Remembers what its game is built with. True: every run needs a seed of ours, see fair-wire.ts. */
export function fairSession(row: GameRow, sessionId: string, version: number, settings: PlaySettings): boolean {
  if (!fairOn()) return false
  fairSince(); proofsSince()
  let engine = ''
  try { engine = engineNow(publishedManifest(row.id, version).look) } catch (e) { logError(`engine of ${row.slug}`, e) }
  run('INSERT OR IGNORE INTO fair_sessions(session_id, game_id, setup, engine, created_at) VALUES(?,?,?,?,?)', sessionId, row.id, JSON.stringify(settings), engine, Date.now())
  return true
}

interface Session { id: string; version_n: number; wallet: string | null; started_at: number }
export interface FairRun {
  run_id: string; game_id: string; wallet: string; visit: string | null; nth: number | null; seed: number | null; of: string | null; of_nth: number | null; seed_ok: number
  held: number | null; asked: number; asked_at: number | null; due_at: number | null; again: 'same' | 'other' | 'lie' | null; ours: number | null; why: string | null; checked_at: number | null
  rules: string | null; acts: string | null; tries: number; lost: number; slept: number
  /** none: with a sentence in why it was not handed in while it was played, and without one its tape never came. */
  out: 'none' | 'clock' | 'lie' | 'other' | 'copy' | 'lost' | null; spent: number; had: number
}
export interface Visit { id: string; game_id: string; wallet: string; version_n: number; setup: string; engine: string; started_at: number; last_at: number }
export const visitById = (id: string) => get<Visit>('SELECT * FROM fair_visits WHERE id = ?', id)
export const fairRun = (id: string) => get<FairRun>('SELECT * FROM fair_runs WHERE run_id = ?', id)

/** Two runs with the same course are one when nearly every press of the one has a press of the other this close to it, in hundredths of a second. ofGap: and never further than this part of the time between two presses. Below this many presses nothing is said. */
export const COPY = { near: 6, ofGap: 0.12, part: 0.85, acts: 20 } as const

/**
 * Whether the page has another game than everybody who opens it now: other settings, or a version that was replaced a while
 * ago. Somebody could keep it open from an easy hour of the game, and win with it a day later. now_: the settings of now.
 */
export function isStale(row: GameRow, session: Session, now_: PlaySettings, now: number): boolean {
  const s = fairOn() ? sessionOfPlay(session.id) : undefined
  return s !== undefined && ((session.version_n !== row.version_n && session.started_at < now - HOUR) || canon(JSON.parse(s.setup)) !== canon(now_))
}

/** Longest visit we keep tapes of. A page loads the game anew after VISIT.runs, this has some room. */
export const MOST_RUNS = 60

/** The visit this run is in, as long as everything about it can be true. A page can say what it likes, and then its run just has no tape. */
function visitFor(row: GameRow, session: Session, wallet: string, said: StartFair, now: number): Visit | null {
  let v = visitById(said.visit)
  if (!v) {
    const s = sessionOfPlay(session.id)
    if (!s) return null
    run('INSERT INTO fair_visits(id, game_id, wallet, version_n, setup, engine, started_at, last_at) VALUES(?,?,?,?,?,?,?,?)', said.visit, row.id, wallet, session.version_n, s.setup, s.engine, session.started_at, now)
    v = visitById(said.visit)!
  }
  const before = get<{ n: number | null }>('SELECT MAX(nth) n FROM fair_runs WHERE visit = ?', v.id)?.n ?? 0
  if (v.game_id !== row.id || v.wallet !== wallet || v.version_n !== session.version_n || said.nth <= before || said.nth > MOST_RUNS) return null
  run('UPDATE fair_visits SET last_at = ? WHERE id = ?', now, v.id)
  return v
}

/** A run has begun. held: whole coins, or null when nobody knows. Call it in the transaction that writes the run. */
export function fairStart(row: GameRow, session: Session, runId: string, wallet: string | null, held: number | null, said: Partial<StartFair>, now = Date.now()): void {
  if (wallet && held !== null) noteHeld(row.id, wallet, BigInt(Math.floor(held)) * COIN_UNIT, now)
  if (!fairOn() || !wallet) return
  const seed = said.seed ?? null, ours = takeSeed(session.id, seed, runId)
  const visit = said.visit && said.nth ? visitFor(row, session, wallet, { visit: said.visit, nth: said.nth, seed }, now) : null
  run('INSERT INTO fair_runs(run_id, game_id, wallet, visit, nth, seed, seed_ok, held) VALUES(?,?,?,?,?,?,?,?)', runId, row.id, wallet, visit?.id ?? null, visit ? said.nth! : null, seed, ours ? 1 : 0, held)
}

/** A run is over. counts: it was accepted. lost: see EndFair. Call it in the same transaction, after its rules have been settled. */
export function fairEnd(row: GameRow, session: Session, runId: string, wallet: string | null, counts: boolean, now = Date.now(), lost = 0): FairAnswer {
  const f = fairOn() && wallet ? fairRun(runId) : undefined
  if (!f) return {}
  if (f.visit) run('UPDATE fair_visits SET last_at = ? WHERE id = ?', now, f.visit)
  if (lost > 0) run('UPDATE fair_runs SET lost = ? WHERE run_id = ?', Math.floor(lost), runId)
  if (counts) wantRun(row, f, now)
  return { tape: f.visit ? askFor(f.visit, now) : null }
}

// ---- Who held what, and what the page was told ------------------------------------------------

export const noteHeld = (gameId: string, wallet: string, amount: bigint, at = Date.now()) => void run('INSERT OR IGNORE INTO fair_held(game_id, wallet, at, amount) VALUES(?,?,?,?)', gameId, wallet, at, String(amount))

export type ToldPlayer = Pick<PlayerState, 'balance' | 'tier' | 'groups' | 'badges' | 'inventory' | 'rules'>
/** The last thing each player was told, so that a page that asks every few seconds writes nothing. */
const told = new Map<string, string>()
/** Every answer about a player goes through here. The game hears of nothing else, so a tape that says more was changed. */
export function noteTold(row: GameRow, p: PlayerState): void {
  if (!p.wallet || !fairOn()) return
  const player = JSON.stringify({ balance: p.balance, tier: p.tier, groups: p.groups, badges: p.badges, inventory: p.inventory, rules: p.rules } satisfies ToldPlayer), key = `${row.id}/${p.wallet}`
  if (told.get(key) === player) return
  try {
    // Another process may have written it, and this one may be new.
    if (get<{ player: string }>('SELECT player FROM fair_told WHERE game_id = ? AND wallet = ? ORDER BY id DESC LIMIT 1', row.id, p.wallet)?.player !== player) {
      run('INSERT INTO fair_told(game_id, wallet, at, player) VALUES(?,?,?,?)', row.id, p.wallet, Date.now(), player)
    }
    if (told.size > 5000) told.clear()
    told.set(key, player)
  } catch (e) { logError(`player of ${row.slug}`, e) }
}

/** Before a creator changes shop, tiers or rules. Somebody may be playing with what is there now. */
export const notePast = (gameId: string, economy: string) => { if (fairOn()) run('INSERT OR REPLACE INTO fair_past(game_id, until, economy) VALUES(?,?,?)', gameId, Date.now(), economy) }

// ---- Which runs we want to see ------------------------------------------------------------------

/** After the end of a round a page has this long to send a tape. It asks once a minute whether one is wanted. */
export const TAPE_WAIT = 75 * SECOND
/** A run that has stood this long will probably stay, so it is played again before its round is over. */
const STANDS = 10 * MINUTE
/** And every one shortly before the end, so that the winners are known when the money is there. */
const BEFORE_END = 3 * MINUTE

/** One in five, and nobody can tell which before the run is over. */
export const SAMPLE = 5
export const byChance = (what: string, id: string, one = SAMPLE) => createHmac('sha256', sessionSecret()).update(`${what}:${id}`).digest().readUInt32BE(0) % one === 0
/** Coins from rules above this are always looked at, in dollars. */
export const RULES_USD = 3

/**
 * The list of a round that runs alone are on. A match with others is judged by the rooms program and never played again
 * here, so its runs decide nothing in this file. Null when only matches count.
 */
export function aloneIn(r: RoundRow) {
  const { measure, counts } = rulesOf<Contest | EventRules>(r)
  return measure !== 'beaten' && (counts ?? ['alone']).includes('alone') ? { ...boardOf(r), counts: ['alone'] as const } : null
}
/** The best runs decide a total. Of the others chance picks some. */
const BEST_OF_TOTAL = 12

/**
 * The runs alone of a wallet that its place in this round stands on, the best one first. counting: only those that can bring
 * a place now. Left out: also the next one of a wallet of which only runs count that came out the same, or it could never be asked for.
 */
export function carrying(r: RoundRow, wallet: string, counting = false): string[] {
  const board = aloneIn(r)
  return board ? runsBehind({ id: r.game_id }, counting ? board : { ...board, runs: 'asked' }, wallet).map((x) => x.id).filter((id, i) => i < BEST_OF_TOTAL || byChance('total', id)) : []
}

/** Whole coins a wallet held when we looked last. Null: we never did. */
const lastHeld = (gameId: string, wallet: string): number | null => {
  const h = get<{ amount: string }>('SELECT amount FROM fair_held WHERE game_id = ? AND wallet = ? ORDER BY at DESC LIMIT 1', gameId, wallet)
  return h ? Number(BigInt(h.amount) / COIN_UNIT) : null
}
/** The same where somebody has to hold enough. Unknown counts as enough, because the chain is asked before anybody is paid. */
export const heldBy = (gameId: string, wallet: string) => lastHeld(gameId, wallet) ?? Infinity

/**
 * How many coins a wallet has held, and for how long: coins times milliseconds. Between two looks only the smaller amount counts,
 * so the same coins do not count for every wallet they were sent on to. last: what it held when we looked last, for a wallet we have seen once.
 */
export function heldOver(gameId: string, wallet: string): { over: number; last: number } {
  const seen = all<{ at: number; amount: string }>('SELECT at, amount FROM fair_held WHERE game_id = ? AND wallet = ? ORDER BY at', gameId, wallet).map((h) => ({ at: h.at, coins: Number(h.amount) / Number(COIN_UNIT) }))
  return { over: seen.reduce((n, h, i) => (i ? n + Math.min(h.coins, seen[i - 1]!.coins) * (h.at - seen[i - 1]!.at) : 0), 0), last: seen.at(-1)?.coins ?? 0 }
}

/** A tape that was changed is remembered this long. */
export const REMEMBERED = 30 * DAY
/**
 * Whether we know this player: somebody who held a coin of this game when the run began and still does, or who has shown us a
 * run in it that came out the same. Many new wallets cost nothing, so a known player is never behind one of them, in the line
 * of the machine and on the way to a paid place. A changed tape ends that for thirty days. run: the one in question.
 */
export function isKnown(gameId: string, wallet: string, f: { id: string; held?: number | null }): boolean {
  const k = get<{ same: number; lie: number }>(`SELECT COALESCE(MAX(again = 'same' AND out IS NULL AND run_id <> ?), 0) same, COALESCE(MAX(again = 'lie' AND checked_at > ?), 0) lie FROM fair_runs WHERE game_id = ? AND wallet = ?`, f.id, Date.now() - REMEMBERED, gameId, wallet)!
  if (k.lie || k.same) return !k.lie
  const now = lastHeld(gameId, wallet) ?? 0, then = f.held === undefined ? get<{ held: number | null }>('SELECT held FROM fair_runs WHERE run_id = ?', f.id)?.held : f.held
  // Solana did not answer when it began, so what it says now is all there is.
  return now >= 1 && (then ?? now) >= 1
}

const allSame = (runs: string[]) => runs.length > 0 && runs.every((id) => get(`SELECT 1 FROM fair_runs WHERE run_id = ? AND again = 'same' AND out IS NULL`, id) !== undefined)

const bars = new Map<string, { until: number; score: number }>()
/**
 * The score from which on somebody can still win this round. There is room below the last paid place, because a winner may have
 * sold their coins by then. Only runs that came out the same push it up. With made-up scores nobody would ask the honest player
 * on rank 500 for a tape, and he is the one who wins when they fall out. Neither a coin in the wallet nor an honest run from
 * before is enough for this: both are had for next to nothing, and a tape that nobody asked for is gone when its page is closed.
 */
function barOf(row: GameRow, r: RoundRow, now: number): number {
  const known = bars.get(r.id)
  // An old one that is too high asks for a tape too few. The page asks again within a minute.
  if (known && known.until > now && known.until < now + MINUTE) return known.score
  const { winners, minHold } = rulesOf<Contest | EventRules>(r), out = barred(row, r)
  let open = winners + Math.max(2, Math.ceil(winners / 2)), score = 0
  // Empty wallets with high scores cost nothing. They do not win, so they push nobody off the list either.
  for (const { who: s, run: f } of standings(row, aloneIn(r)!, 5000)) {
    if (out.has(s.wallet) || (minHold && heldBy(row.id, s.wallet) < minHold) || !(f ? f.same : allSame(carrying(r, s.wallet, true)))) continue
    if (--open === 0) { score = s.score; break }
  }
  if (bars.size > 2000) bars.clear()
  bars.set(r.id, { until: now + 5 * SECOND, score })
  return score
}

/** A time that never comes: these are played again when there is nothing else to do. */
export const LATER = 8_640_000_000_000_000

/** When this run should be played again, or null when nothing depends on it. by: until when a tape is of use. */
export function wantedFor(row: GameRow, f: Pick<FairRun, 'run_id' | 'wallet'>, now = Date.now()): { due: number; by: number } | null {
  const r = get<{ ended_at: number | null; accepted: number; score: number; plain: number | null; fair: number | null }>('SELECT ended_at, accepted, score, plain, fair FROM runs WHERE id = ?', f.run_id)
  if (!r?.ended_at || !r.accepted) return null
  // A payment that waits for it.
  const prize = get<{ opened_at: number }>(`SELECT p.opened_at FROM fair_prizes p JOIN rewards w ON w.id = p.reward_id, json_each(p.runs) j
    WHERE w.game_id = ? AND w.wallet = ? AND w.status = 'pending' AND p.state = 'soon' AND j.value = ? ORDER BY p.opened_at LIMIT 1`, row.id, f.wallet, f.run_id)
  if (prize) return { due: 0, by: prize.opened_at + TAPE_WAIT }
  let due = Infinity, by = 0
  for (const x of all<RoundRow>(`SELECT * FROM rounds WHERE game_id = ? AND kind IN ('event','contest') AND status IN ('waiting','running','paying') AND starts_at <= ? AND ends_at > ?`, row.id, r.ended_at, r.ended_at)) {
    const { boosts, measure, minScore } = rulesOf<Contest | EventRules>(x), board = aloneIn(x)
    if (!board) continue
    // The same number as in pointsOf(). Only a contest that does not say anything about boosts goes by the score itself.
    const has = measure === 'total' ? totalOf(row, { ...board, runs: 'asked' }, f.wallet) : boosts === undefined ? r.score : (boosts ? r.fair : r.plain) ?? r.score
    // All runs together grow. Whoever wins with them has begun far below the others, and nobody has those tapes later.
    const bar = measure === 'total' ? barOf(row, x, now) / 4 : Math.max(minScore, barOf(row, x, now))
    if (has < Math.max(1, bar) || !carrying(x, f.wallet).includes(f.run_id) || barred(row, x).has(f.wallet)) continue
    due = Math.min(due, Math.max(r.ended_at, Math.min(r.ended_at + STANDS, x.ends_at - BEFORE_END)))
    by = Math.max(by, x.ends_at + COUNTED_AFTER + TAPE_WAIT, x.ends_at <= now ? now + TAPE_WAIT : 0)
  }
  if (due === Infinity && forCoins(row, f, r.ended_at)) { due = r.ended_at + STANDS; by = now + STANDS }
  // It would have won, and the owner has not decided yet. Whatever comes out helps them.
  if (due === Infinity && get(`SELECT 1 FROM fair_doubts d, json_each(d.runs) j WHERE d.game_id = ? AND d.wallet = ? AND d.state = 'open' AND j.value = ? LIMIT 1`, row.id, f.wallet, f.run_id)) { due = LATER; by = now + 30 * DAY }
  return due === Infinity ? null : { due, by }
}

/**
 * Coins from rules: one run in five, and every run of a day on which a wallet got a few dollars or as often as it can. Also
 * every run of a wallet that has never shown us a real one in this game, or many wallets with one made-up run each would be
 * paid four times out of five. And every run of one that sent us a changed tape.
 */
function forCoins(row: GameRow, f: Pick<FairRun, 'run_id' | 'wallet'>, endedAt: number): boolean {
  if (cannotWin(row).has(f.wallet) || !get(`SELECT 1 FROM rule_hits WHERE ref = ? AND coin <> '0' AND status IN ('counted','closed')`, f.run_id)) return false
  if (byChance('rules', f.run_id)) return true
  const known = get<{ same: number; lie: number }>(`SELECT COALESCE(SUM(again = 'same'), 0) same, COALESCE(SUM(again = 'lie' AND checked_at > ?), 0) lie FROM fair_runs WHERE game_id = ? AND wallet = ? AND run_id <> ?`, endedAt - REMEMBERED, row.id, f.wallet, f.run_id)!
  if (!known.same || known.lie) return true
  const day = Math.floor(endedAt / 86_400_000) * 86_400_000
  const today = get<{ n: number; coin: number }>(`SELECT COUNT(*) n, COALESCE(SUM(CAST(coin AS REAL)), 0) coin FROM rule_hits WHERE game_id = ? AND wallet = ? AND coin <> '0' AND status IN ('counted','closed') AND day >= ?`, row.id, f.wallet, day)!
  return today.n >= COIN_RULES_A_DAY || (today.coin / Number(COIN_UNIT)) * coinPriceUsd(row) >= RULES_USD
}

/** So many tapes of players we know nothing about we wait for at once in a game. Whoever plays sends theirs within seconds, so the oldest ones are never coming. */
const WAITING = 200
/** Remembers that we want this one. */
export function wantRun(row: GameRow, f: Pick<FairRun, 'run_id' | 'wallet'>, now = Date.now()): boolean {
  const w = wantedFor(row, f, now)
  if (!w) return false
  // Nobody saw it being played, so its tape would prove nothing. The last seal can come a moment after the end.
  const proof = proved(f.run_id)
  if (proof?.kind === 'none' && !sealing(f.run_id, now)) { run(`UPDATE fair_runs SET out = 'none', why = ? WHERE run_id = ? AND again IS NULL`, proof.why ?? null, f.run_id); return false }
  run('UPDATE fair_runs SET asked = 1, asked_at = COALESCE(asked_at, ?1), due_at = MIN(COALESCE(due_at, ?2), ?2) WHERE run_id = ?3', now, w.due, f.run_id)
  if (!isKnown(row.id, f.wallet, { id: f.run_id })) {
    run(`UPDATE fair_runs SET asked = 0, asked_at = NULL, due_at = NULL WHERE run_id IN (SELECT f.run_id FROM fair_runs f WHERE f.game_id = ? AND f.asked = 1 AND f.again IS NULL AND f.out IS NULL AND f.due_at > 0 AND f.due_at < ? AND COALESCE(f.held, 0) < 1
      AND NOT EXISTS (SELECT 1 FROM fair_tapes t WHERE t.visit = f.visit AND t.nth = f.nth) AND NOT EXISTS (SELECT 1 FROM fair_runs s WHERE s.game_id = f.game_id AND s.wallet = f.wallet AND s.again = 'same') ORDER BY f.asked_at DESC, f.rowid DESC LIMIT -1 OFFSET ?)`, row.id, LATER, WAITING)
  }
  return true
}

/** What the page should send of a visit, or null. */
export function askFor(visit: string, now = Date.now()): TapeAsk | null {
  const last = get<{ nth: number; run_id: string; game_id: string; wallet: string }>('SELECT nth, run_id, game_id, wallet FROM fair_runs WHERE visit = ? AND asked = 1 AND again IS NULL ORDER BY nth DESC LIMIT 1', visit)
  if (!last) return null
  const have = all<{ nth: number }>('SELECT nth FROM fair_tapes WHERE visit = ? ORDER BY nth', visit).map((t) => t.nth)
  if (have.filter((n) => n <= last.nth).length >= last.nth) return null
  const row = get<GameRow>('SELECT * FROM games WHERE id = ?', last.game_id)!
  return { visit, upTo: last.nth, have, by: wantedFor(row, last, now)?.by ?? now + MINUTE }
}

/** Looks through a visit again: a run can come onto a paid place later, when others drop out or a prize is booked. */
export function askAgain(row: GameRow, visit: string, now = Date.now()): TapeAsk | null {
  return tx(() => {
    for (const f of all<FairRun>('SELECT * FROM fair_runs WHERE visit = ? AND asked = 0', visit)) wantRun(row, f, now)
    return askFor(visit, now)
  })
}
