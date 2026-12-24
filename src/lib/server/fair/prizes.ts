import { COIN_RULES_A_DAY } from '../../rules'
import { all, get, run, tx, type GameRow, type RoundRow } from '../db'
import { coinPriceUsd, COIN_UNIT } from '../lookup'
import type { Plan } from '../rounds'
import { doubtOf, laterRound, mayPayLater, putBack, reported, RULE_GONE } from './doubts'
import { markMissing, tick, timeUp } from './places'
import { byChance, carrying, RULES_USD, TAPE_WAIT, wantRun, type FairRun } from './runs'
import { fairOn, fairSince } from './seeds'

// The last look before a payment. treasury.ts asks cleared() which of the payments that are owed may go now, and that is
// the only door. Who wins was settled with proved runs before, see places.ts, so nearly everything goes at once.
//
//   ok     all runs behind it came out the same, or the owner said yes to it, or it needs none
//   soon   some of them are played again first. Only prizes from before places had to be proved can be like that
//   back   one of them did not come out after all. The coins are free in their pot, and the owner has a line in fair_doubts
//
// Two words are only on old lines: "hand" waited for the owner with its coins set aside, "pay" was the yes. See endDoubts().
// Nothing here writes the ledger and nothing here sends anything.

export interface FairPrize {
  reward_id: string; game_id: string; state: 'soon' | 'ok' | 'hand' | 'pay' | 'back'; version_n: number | null; runs: string; score: number | null; ours: number | null
  reasons: string; notes: string; opened_at: number; held_at: number | null; until: number | null; broken: number; decided_at: number | null; decided_by: string | null
}
interface Reward { id: string; game_id: string; round: string; wallet: string; rank: number; coin: string }

export const prizeOf = (id: string) => get<FairPrize>('SELECT * FROM fair_prizes WHERE reward_id = ?', id)
const game = (id: string) => get<GameRow>('SELECT * FROM games WHERE id = ?', id)!
const usdOf = (row: GameRow, coin: string) => (Number(coin) / Number(COIN_UNIT)) * coinPriceUsd(row)

// ---- What a payment stands on ------------------------------------------------------------

interface Stands { runs: string[]; /** Rules a run has to show, by run. */ rules?: Map<string, Record<string, number>> }

/** The runs of a wallet with coins from rules in one payment that were picked when they ended, and what each has to show. Those that this payment has left out are not asked again. */
function runsOfRules(row: GameRow, r: RoundRow, w: Reward): Stands {
  const not = new Set((JSON.parse(r.plan ?? 'null') as Plan | null)?.not)
  const hits = all<{ id: number; ref: string; rule_id: string; coin: string; asked: number | null; again: string | null }>(
    `SELECT h.id, h.ref, h.rule_id, h.coin, f.asked, f.again FROM rule_hits h LEFT JOIN fair_runs f ON f.run_id = h.ref WHERE h.game_id = ? AND h.wallet = ? AND h.day = ? AND h.coin <> '0' AND h.status IN ('counted','closed') ORDER BY h.id`, row.id, w.wallet, r.starts_at).filter((h) => !not.has(h.id))
  const sum = hits.reduce((n, h) => n + Number(h.coin), 0) / Number(COIN_UNIT) * coinPriceUsd(row), much = sum >= RULES_USD || usdOf(row, w.coin) >= RULES_USD || hits.length >= COIN_RULES_A_DAY
  // They were picked when they ended. When it is much, the last one was picked as well, because it brought the sum over the line.
  // One that was played again with the rest of its visit counts too.
  const runs = [...new Set(hits.filter((h) => h.asked !== null && (h.asked === 1 || h.again !== null || byChance('rules', h.ref))).map((h) => h.ref))]
  const rules = new Map<string, Record<string, number>>()
  for (const h of hits) if (runs.includes(h.ref)) { const of = rules.get(h.ref) ?? {}; of[h.rule_id] = (of[h.rule_id] ?? 0) + 1; rules.set(h.ref, of) }
  return { runs: much ? runs.slice(-40) : runs, rules }
}

/** Whether a place in this round was won with runs alone, at least in part. Who won only with matches has nothing that could be played again. */
const wonAlone = (r: RoundRow, wallet: string) => ((JSON.parse(r.plan ?? 'null') as Plan | null)?.to.find((w) => w.wallet === wallet)?.by ?? ['alone']).includes('alone')

/** Null: this payment needs no check. The prize of a match, and what somebody won with matches in a contest, is judged by the rooms program and has walls of its own, see TOGETHER.md. */
function standsOn(row: GameRow, r: RoundRow | undefined, w: Reward): Stands | null {
  // Which runs with coins from rules are looked at was settled when each of them ended.
  if (r?.kind === 'rules') { const s = runsOfRules(row, r, w); return s.runs.length ? s : null }
  return r && (r.kind === 'contest' || r.kind === 'event') && r.starts_at >= fairSince() && wonAlone(r, w.wallet) ? { runs: carrying(r, w.wallet, true) } : null
}

// ---- The decision ------------------------------------------------------------------------------

/** What we know about the runs of a payment by now. Runs that are missing are taken off the boards as well. */
function outcome(w: Reward, s: Stands, now: number): { state: 'ok' | 'soon' } | { state: 'back'; reasons: string[] } {
  const reasons = new Set<string>(), read = () => s.runs.map((id) => get<FairRun>('SELECT * FROM fair_runs WHERE run_id = ?', id)), isOpen = (f: FairRun | undefined) => f?.again === null && f.out === null
  let runs = read()
  if (!s.runs.length || runs.some((f) => !f)) reasons.add('There is no tape of this run, so it could not be played again.')
  if (runs.some(isOpen)) {
    // It has a clock of its own, that stands still like the one of a round.
    const c = tick(w, now)
    if (c.waited_ms >= TAPE_WAIT) for (const f of runs) if (f && isOpen(f)) markMissing(f.run_id)
    runs = read()
    if (runs.some(isOpen)) { if (!timeUp(c, true)) return { state: 'soon' }; reasons.add('We did not get to this run in time.') }
  }
  for (const f of runs) {
    if (!f || isOpen(f)) continue
    if (f.again !== 'same' || f.out !== null) { reasons.add(f.why ?? (f.out === 'lost' ? 'We had the tape of this run and lost it.' : 'There is no tape of this run, so it could not be played again.')); continue }
    const came = JSON.parse(f.rules ?? '{}') as Record<string, number>
    for (const [rule, n] of Object.entries(s.rules?.get(f.run_id) ?? {})) if (reported(w.game_id, rule) && (came[rule] ?? 0) < n) reasons.add(RULE_GONE)
  }
  return reasons.size ? { state: 'back', reasons: [...reasons] } : { state: 'ok' }
}

/** Looks at one payment, the first time and as long as it waits. Answers whether it may go. */
function decide(w: Reward, now: number): boolean {
  const row = game(w.game_id), r = get<RoundRow>('SELECT * FROM rounds WHERE id = ?', w.round), later = laterRound(w.game_id, w.round)
  const note = (state: FairPrize['state'], runs: string[]) => {
    const first = runs[0], of = first ? get<{ score: number | null; version_n: number; ours: number | null }>('SELECT r.score, s.version_n, f.ours FROM runs r JOIN sessions s ON s.id = r.session_id LEFT JOIN fair_runs f ON f.run_id = r.id WHERE r.id = ?', first) : undefined
    run(`INSERT INTO fair_prizes(reward_id, game_id, state, version_n, runs, score, ours, opened_at, decided_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9)
      ON CONFLICT(reward_id) DO UPDATE SET state = ?3, ours = ?7, decided_at = ?9`, w.id, w.game_id, state, of?.version_n ?? null, JSON.stringify(runs), w.rank > 0 ? of?.score ?? null : null, of?.ours ?? null, now, state === 'soon' ? null : now)
  }
  if (later) {
    // The owner has said yes to this one, and there is no other way to such a payment.
    if (!mayPayLater(w.game_id, w.round)) return false
    note('ok', JSON.parse(doubtOf(later.doubt)?.runs ?? '[]') as string[])
    return true
  }
  const s = standsOn(row, r, w), is = s ? outcome(w, s, now) : { state: 'ok' as const }
  if (is.state === 'back') { note('soon', s!.runs); putBack(w, s!.runs, is.reasons, now); return false }
  note(is.state, s?.runs ?? [])
  // Now that there is a line, they are first in the queue.
  if (is.state === 'soon') for (const id of s!.runs) wantRun(row, { run_id: id, wallet: w.wallet }, now)
  return is.state === 'ok'
}

/**
 * Which of the payments that are owed may be sent now. Called every second, right before they are sent, and nothing is
 * sent that has not come through here. Those that wait for something never hold up the others.
 */
export function cleared<T extends { id: string }>(waiting: T[]): T[] {
  if (!waiting.length) return waiting
  const now = Date.now(), ids = new Set(waiting.map((w) => w.id))
  const list = all<Reward & { state: FairPrize['state'] | null }>(`SELECT w.id, w.game_id, w.round, w.wallet, w.rank, w.coin, p.state FROM rewards w LEFT JOIN fair_prizes p ON p.reward_id = w.id WHERE w.status = 'pending'`).filter((w) => ids.has(w.id))
  const go = new Set(list.filter((w) => w.state === 'ok' || w.state === 'pay').map((w) => w.id)), look = list.filter((w) => w.state === null || w.state === 'soon')
  // Switched off, only what the owner has to say yes to is still looked at.
  if (look.length) tx(() => { for (const w of look) if ((!fairOn() && !laterRound(w.game_id, w.round)) || decide(w, now)) go.add(w.id) })
  return waiting.filter((w) => go.has(w.id))
}
