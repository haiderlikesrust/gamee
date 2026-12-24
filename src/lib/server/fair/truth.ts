import { gameRule } from '../../bridge'
import { alike, CLOCK, manyBreaks, slowMotion, tapeLie, type Truth } from '../../fair'
import { readEconomy } from '../../rules'
import type { Told } from '../../tape-tell'
import type { Economy, Tier } from '../../types'
import type { AgainRun } from '../ai/again'
import { all, get, type GameRow } from '../db'
import { COIN_UNIT } from '../lookup'
import { fairScore, plainScore } from '../play'
import { MINUTE, SECOND } from '../rate'
import type { RunRule } from '../rulebook'
import type { FairRun, ToldPlayer, Visit } from './runs'

// Does a tape say more than we told the page? A player who writes an item or a triple score into their tape gets a run
// that comes out the same on our side too. So everything the page said is compared with what we answered at that time.

/** A page that was opened this long before the game still counts: it has the shop and the rules of then. */
const EARLIER = 10 * MINUTE

/** The shops, tiers and rules the page can have had: the ones of now, and those that were changed since it was opened. */
function economiesOf(row: GameRow, from: number): Economy[] {
  return [row.economy, ...all<{ economy: string }>('SELECT economy FROM fair_past WHERE game_id = ? AND until >= ? ORDER BY until DESC LIMIT 50', row.id, from).map((p) => p.economy)].map(readEconomy)
}

/** Everything this wallet was told from a moment on, and the last thing before it. */
function playersOf(gameId: string, wallet: string, from: number): (ToldPlayer & { at: number })[] {
  const before = get<{ id: number }>('SELECT MAX(id) id FROM fair_told WHERE game_id = ? AND wallet = ? AND at <= ?', gameId, wallet, from)?.id ?? 0
  return all<{ at: number; player: string }>('SELECT at, player FROM fair_told WHERE game_id = ? AND wallet = ? AND id >= ? ORDER BY id LIMIT 5000', gameId, wallet, before).map((p) => ({ ...JSON.parse(p.player) as ToldPlayer, at: p.at }))
}

export interface SeenRun extends FairRun { score: number | null; plain: number | null; fair: number | null; boost: number; fair_boost: number | null; rules_then: string; started_at: number; ended_at: number | null }
/** What each run of a visit was, up to one of them, as far as we know. */
export const runsOf = (visit: string, upTo: number): (SeenRun | undefined)[] => {
  const rows = all<SeenRun>('SELECT f.*, r.score, r.plain, r.fair, r.boost, r.fair_boost, r.rules rules_then, r.started_at, r.ended_at FROM fair_runs f JOIN runs r ON r.id = f.run_id WHERE f.visit = ? AND f.nth <= ?', visit, upTo)
  return Array.from({ length: upTo }, (_, i) => rows.find((r) => r.nth === i + 1))
}

/** Frames in a second, on the fastest screens there are. A tape with more of them only keeps our machine busy. */
const FRAMES = 400
/** A tape that is longer than the time we saw go by. Before the first run somebody may have looked at the title for long, and one message may be late. */
function tooLong(v: Visit, told: Told, runs: (SeenRun | undefined)[]): string | null {
  let tape = 0, ours = v.started_at
  for (const [i, r] of told.runs.entries()) {
    const k = runs[i]
    if (!k?.ended_at) continue
    const took = r.end - tape, real = k.ended_at - ours
    if (took > real + MINUTE + real * CLOCK.part) return `The tape goes on for ${Math.round(took / SECOND)} seconds up to run ${i + 1}, and there were only ${Math.round(real / SECOND)}.`
    tape = r.end; ours = k.ended_at
  }
  return told.work > FRAMES * ((ours - v.started_at) / SECOND + 60) ? 'The tape has more frames than any screen can show.' : null
}

/** Why this cannot be the tape of the visit we saw, or null. Asked before it is played again, because it costs nothing. */
export function lieOf(row: GameRow, v: Visit, told: Told, upTo: number): string | null {
  const from = v.started_at - EARLIER, runs = runsOf(v.id, upTo)
  const players = playersOf(row.id, v.wallet, from), had = players.map((p) => p.tier).filter((t, i, a) => a.findIndex((x) => JSON.stringify(x) === JSON.stringify(t)) === i)
  const owned: Record<string, number> = {}
  for (const p of players) for (const [id, n] of Object.entries(p.inventory)) owned[id] = Math.max(owned[id] ?? 0, n)
  const same = {
    runs: runs.map((r) => (r && r.score !== null ? { seed: r.seed, score: r.score, tookMs: null } : null)),
    had: had as Tier[], groups: [...new Set(players.flatMap((p) => p.groups))], badges: [...new Set(players.flatMap((p) => p.badges))],
    balance: Math.max(0, ...players.map((p) => p.balance)), owned,
    packs: get<{ n: number }>(`SELECT COUNT(*) n FROM plugin_orders WHERE game_id = ? AND wallet = ? AND status = 'opened' AND updated_at >= ?`, row.id, v.wallet, from)!.n,
  }
  const economies = economiesOf(row, from), left = players.map((p) => p.rules)
  // The page puts the player of one answer together with the rules of another, so any pair of them is fine.
  const rules = economies.flatMap((e) => e.rules).flatMap((r) => [...new Set(left.map((l) => l[r.id] ?? 0))].filter((n) => n > 0).map((n) => gameRule(r, n)))
  // The shop it began with, or the one of now when it began with none of ours.
  const first = told.page[0]?.m, shop = economies.find((e) => alike(first?.items, e.items) && alike(first?.tiers, e.tiers)) ?? economies[0]!
  return tapeLie(told, { ...same, items: shop.items, tiers: shop.tiers, rules } satisfies Truth) ?? tooLong(v, told, runs)
}

// ---- After it came out the same ---------------------------------------------------------------

/** Coins that were sold this long ago may still give their tier, because the game may not have heard of it. Same time as in play.ts. */
const SOLD_WITHIN = 5 * MINUTE

/** The tier of coins that are not there any more. The page is told within seconds, but nobody can make it say so to the game. */
function oldTier(row: GameRow, v: Visit, told: Told, i: number, r: SeenRun, from: number): string | null {
  // Solana did not answer when it began, so nobody knows.
  if (r.held === null) return null
  const start = r.started_at - SOLD_WITHIN, end = r.ended_at ?? r.started_at
  // What we saw ourselves in this time. An older answer proves nothing: whoever has sold does not ask again.
  const seen = all<{ amount: string }>('SELECT amount FROM fair_held WHERE game_id = ? AND wallet = ? AND at BETWEEN ? AND ?', row.id, v.wallet, start, end).map((h) => Number(BigInt(h.amount) / COIN_UNIT))
  const held = Math.max(r.held, ...seen, ...playersOf(row.id, v.wallet, start).filter((p) => p.at >= start && p.at <= end).map((p) => p.balance))
  const said = told.page.filter((p) => (p.m.t === 'init' || p.m.t === 'player') && p.at <= told.runs[i]!.end), before = said.findLast((p) => p.at <= from)
  for (const p of said) {
    if (p !== before && p.at <= from) continue
    const tier = (p.m.player as { tier?: Partial<Tier> } | undefined)?.tier
    if (Number(tier?.minHold ?? 0) > held) return `It was played as "${String(tier?.name).slice(0, 40)}", for ${Number(tier?.minHold).toLocaleString('en-US')} coins, and the wallet held ${Math.floor(held).toLocaleString('en-US')}.`
  }
  return null
}

/** Items that did their work in the run and were never taken from the player. */
function freeItems(row: GameRow, r: SeenRun, used: Record<string, number>): string | null {
  for (const [id, n] of Object.entries(used)) {
    const paid = get<{ n: number }>('SELECT COUNT(*) n FROM item_uses WHERE run_id = ? AND item_id = ?', r.run_id, id)!.n
    if (n > paid) return `It used "${(readEconomy(row.economy).items.find((x) => x.id === id)?.name ?? id).slice(0, 40)}" ${n === 1 ? 'once' : `${n} times`}, and we were told of ${paid === 0 ? 'none' : paid}.`
  }
  return null
}

/**
 * The score without boosts, which counts in contests where coins do not help, and the one without what only wallets got that the
 * creator picked by hand, which counts in all others. Both follow from what the browser said its rules brought, and that stands in no other place.
 */
function tooPlain(row: GameRow, v: Visit, r: SeenRun, a: AgainRun): string | null {
  const items = all<{ item_id: string; value: number | null }>('SELECT item_id, value FROM item_uses WHERE run_id = ?', r.run_id), rules = JSON.parse(r.rules_then) as RunRule[]
  const boostOf = (e: Economy) => items.reduce((n, u) => { const x = e.items.find((k) => k.id === u.item_id)?.effect; return x?.key === 'score' ? n * Math.min(Math.max(u.value ?? x.value, 1), 3) : n }, 1)
  const boosts = [...new Set(economiesOf(row, v.started_at - EARLIER).map(boostOf))]
  const over = (said: number | null, of: (boost: number) => number, words: string) => {
    if (said === null) return null
    const most = Math.max(...boosts.map(of))
    return said > most ? `${words} it is ${most.toLocaleString('en-US')} points, and ${said.toLocaleString('en-US')} were sent in.` : null
  }
  return (a.plain === undefined ? null : over(r.plain, (b) => plainScore({ score: a.score, plain: Math.min(a.plain!, a.score), rules: a.points }, r.boost * b, rules), 'Without boosts'))
    ?? (a.points === undefined ? null : over(r.fair, (b) => fairScore({ score: a.score, rules: a.points }, r.boost, r.fair_boost ?? r.boost, b, rules, Infinity), 'Without what the creator gave to single wallets'))
}

/** What speaks against a run that came out the same: it had more than its player has, or more time to think than a game gives. */
export function unfair(row: GameRow, v: Visit, told: Told, i: number, r: SeenRun, a: AgainRun): string | null {
  const said = told.runs[i]!, from = a.from ?? said.seedAt
  return freeItems(row, r, a.used) ?? oldTier(row, v, told, i, r, from) ?? tooPlain(row, v, r, a) ?? slowMotion(said.slow, from, said.seconds) ?? (a.breaks === undefined ? null : manyBreaks(a.breaks, said.seconds))
}
