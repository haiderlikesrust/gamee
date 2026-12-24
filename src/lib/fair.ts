import type { GameRule, Played } from './bridge'
import { KEEPS_UP } from './tape-form'
import type { Told, ToldRun } from './tape-tell'
import type { Item, Tier } from './types'

// Walls against made-up scores and idle runs. Everything here only decides: nothing
// reads the database, asks the chain or moves money. What each wall costs a cheater
// and what it costs honest players is in docs/FAIR-PLAY.md. The lines in here are
// what a player reads, so the page and the server say the same.

// ---- Somebody played ----------------------------------------------------------------

/** acts: presses, or seconds with movement. everyMinutes: longest time that may pass without one, on average. A slow puzzle and a player with one switch stay far above both. */
export const PLAYED = { acts: 3, everyMinutes: 5 } as const
export const somebodyPlayed = (p: Played) => p.acts >= PLAYED.acts && p.minutes * PLAYED.everyMinutes >= p.of
export const NOBODY_LINE = `Nobody played in this run, so it earns nothing. Press, tap or move at least ${PLAYED.acts} times, and at least once every ${PLAYED.everyMinutes} minutes.`

// ---- What a wallet has to hold ---------------------------------------------------------

export interface Holding { at: number; amount: bigint }
/**
 * The smallest amount a wallet held at any time from one moment to another. samples: what was seen, in any order.
 * What was seen last before the start still counts at the start. Without that nobody knows, and the answer is 0.
 */
export function leastHeld(samples: readonly Holding[], from: number, to: number): bigint {
  let before: Holding | undefined, least: bigint | undefined
  for (const s of samples) {
    if (s.at <= from) { if (!before || s.at > before.at) before = s } else if (s.at <= to && (least === undefined || s.amount < least)) least = s.amount
  }
  return !before ? 0n : least === undefined || before.amount < least ? before.amount : least
}

/** times: a prize is at most this many times what the coins of the winner are worth. minutes: how long coins must be held before a rule pays. */
export const HOLD = { times: 20n, minutes: 30 } as const
/** Most that one wallet can get, for coins worth this much. Both in lamports. */
export const mostFor = (worth: bigint) => (worth > 0n ? worth * HOLD.times : 0n)
/** What the coins of a winner must be worth for a whole prize. */
export const neededFor = (prize: bigint) => (prize > 0n ? (prize + HOLD.times - 1n) / HOLD.times : 0n)

/**
 * Prizes under the wall above. parts: what each place would get. most: the most each of them can get.
 * What is above goes to the other places, in the same proportion. What nobody can get stays in the pot.
 */
export function capped(parts: readonly bigint[], most: readonly bigint[]): bigint[] {
  const paid = parts.map(() => 0n)
  let open = parts.flatMap((p, i) => (p > 0n ? [i] : [])), left = open.reduce((n, i) => n + parts[i]!, 0n)
  while (open.length) {
    const sum = open.reduce((n, i) => n + parts[i]!, 0n), all = left
    const over = open.filter((i) => (all * parts[i]!) / sum > (most[i] ?? 0n))
    if (!over.length) { for (const i of open) paid[i] = (all * parts[i]!) / sum; break }
    for (const i of over) { paid[i] = most[i] ?? 0n; left -= paid[i]! }
    open = open.filter((i) => !over.includes(i))
  }
  return paid
}
/** prize and needed as the page writes amounts: "1.5 SOL". */
export const holdLine = (prize: string, needed: string) => `To win ${prize}, hold coins worth ${needed} from your run until the payment. With less you win up to ${HOLD.times} times what you hold.`

// ---- Winners somebody looks at first ------------------------------------------------------

/** What is known about the run a winner won with. */
export interface Finish {
  wallet: string
  score: number
  /** The highest score that this run could have, from widestScore(). */
  limit: number
  /** same: our side played the run again and it came out the same. other: it did not. none: there was no tape. */
  again: 'same' | 'other' | 'none'
  /** The score every five seconds, from the tape. */
  course: readonly number[]
  /** First time this wallet was seen here or on the chain, in milliseconds. */
  since: number
  /** The connection, as a keyed hash and never the address itself. */
  connection: string | null
  /** The wallet that paid the first SOL into this one. null for an exchange, which pays thousands. */
  paidFrom: string | null
}
export type SignId = 'again' | 'untaped' | 'limit' | 'copy' | 'new' | 'connection' | 'source'
/** text is for whoever looks, not for the player. */
export interface Sign { id: SignId; strong: boolean; text: string }

/** newMs: younger wallets are new. limit: part of the highest possible score. In our own nine games the best runs reach a fifth. */
export const SIGNS = { newMs: 3 * 86_400_000, limit: 0.5, marks: 6, alike: 0.9 } as const

/** Two runs that scored the same all the way. Short runs, and scores that hardly moved, say nothing. */
export function sameCourse(a: readonly number[], b: readonly number[]): boolean {
  const n = Math.min(a.length, b.length)
  if (n < SIGNS.marks || new Set(a.slice(0, n)).size < SIGNS.marks) return false
  let same = 0
  for (let i = 0; i < n; i++) if (a[i] === b[i]) same++
  return same >= n * SIGNS.alike
}

/** What is odd about a winner. others: the other winners of the same prize, and earlier runs worth comparing. */
export function signsOf(f: Finish, others: readonly Finish[], now: number): Sign[] {
  const out: Sign[] = [], rest = others.filter((o) => o.wallet !== f.wallet), add = (id: SignId, strong: boolean, text: string) => out.push({ id, strong, text })
  if (f.again === 'other') add('again', true, 'Played again on our side, the run gave another score.')
  if (f.again === 'none') add('untaped', true, 'There is no tape of this run, so it could not be played again.')
  // A run that came out the same on our side has earned its score, however high it is.
  if (f.again !== 'same') {
    if (f.limit > 0 && f.score >= f.limit * SIGNS.limit) add('limit', true, `The score is ${Math.round((f.score / f.limit) * 100)}% of the highest possible one.`)
    if (rest.some((o) => sameCourse(f.course, o.course))) add('copy', true, 'The points came at the same moments as in a run of another wallet.')
  }
  if (now - f.since < SIGNS.newMs) add('new', false, 'The wallet is new.')
  if (f.connection && rest.some((o) => o.connection === f.connection)) add('connection', false, 'Another winner uses the same connection.')
  if (f.paidFrom && rest.some((o) => o.paidFrom === f.paidFrom || o.wallet === f.paidFrom)) add('source', false, 'This wallet and another winner got their first SOL from the same place.')
  return out
}
/** One strong sign or two weak ones. Everybody else is paid at once. */
export const waits = (signs: readonly Sign[]) => signs.some((s) => s.strong) || signs.length >= 2

// ---- Does the tape fit what the server knows? -----------------------------------------------

/**
 * Differences between two clocks that mean nothing: messages under way, a slow start, clocks that drift. Somebody in a tunnel
 * brings a result ten seconds late, and must not wait for days because of that. Whoever slows a game down by this much has
 * won no more than with the pause menu.
 */
export const CLOCK = { ms: 15_000, part: 0.02 } as const
/** A game that was slowed down has a clock that went slower than ours. Both in milliseconds, from handing out the seed to getting the result. */
export const clockFits = (tapeMs: number, ourMs: number) => Math.abs(tapeMs - ourMs) <= CLOCK.ms + ourMs * CLOCK.part

/**
 * Slow motion with both clocks right: frames that take seconds, of which the engine makes up for a tenth. times: how much
 * slower than real, on average over these frames. A single one counts two seconds at most, because a computer can freeze.
 * seconds, part: how much of the game went by like that. A weak laptop with four frames a second is at 1.9.
 */
export const SLOW = { times: 3, seconds: 4, part: 1 / 3, frameMs: 2000 } as const
export function slowMotion(slow: ToldRun['slow'], from: number, seconds: number): string | null {
  const mine = slow.filter((s) => s.at >= from), made = mine.reduce((n, s) => n + (s.up ?? KEEPS_UP), 0), played = made / 1000
  if (played < SLOW.seconds || played < seconds * SLOW.part) return null
  const times = mine.reduce((n, s) => n + Math.min(s.ms, (SLOW.frameMs * (s.up ?? KEEPS_UP)) / KEEPS_UP), 0) / made
  return times < SLOW.times ? null : `About ${Math.round(played)} of its ${Math.round(seconds)} seconds were played in slow motion, ${Math.round(times)} times slower than the game goes. A very weak computer looks the same.`
}
/** Stopping a game gives time to think, and nobody minds that. Stopping it all the time makes slow motion. every: seconds of play for each, after the free ones. */
export const BREAKS = { free: 10, every: 6 } as const
export const manyBreaks = (breaks: number, seconds: number) => (breaks > BREAKS.free && breaks * BREAKS.every > seconds ? `It was stopped ${breaks} times in ${Math.round(seconds)} seconds of play.` : null)
/** What the server knows about the visit of a player. */
export interface Truth {
  /**
   * The runs of this visit in order: the seed we gave (null: none), the score that was sent in, and our own time from the one
   * to the other. tookMs null: it is compared later, when the run was played again and its beginning is known. A run that never
   * reached us is null, and nothing is known about it.
   */
  runs: ({ seed: number | null; score: number; tookMs: number | null } | null)[]
  items: Item[]; tiers: Tier[]
  /** Everything the page told the game about this player in this time: rules, and holder tiers with their perks as they were sent. */
  rules: GameRule[]; had: Tier[]; groups: string[]; badges: string[]; balance: number
  /** Most of each item the player could have at any time in this visit. */
  owned: Record<string, number>
  packs: number
}
/** The same text for the same content, whatever the order of the names. */
export function canon(v: unknown): string {
  if (typeof v !== 'object' || v === null) return JSON.stringify(v) ?? 'null'
  if (Array.isArray(v)) return `[${v.map(canon).join()}]`
  const o = v as Record<string, unknown>
  return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canon(o[k])}`).join()}}`
}
/** Same content, whatever the order of the names. */
export function alike(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false
  const x = a as Record<string, unknown>, y = b as Record<string, unknown>
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => alike(x[k], y[k]))
}
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

/** Messages the page may send at any time, because they give nothing. "together" is the way to the matches on the title, and "alone" starts a run when nobody else is there. */
const FREE = new Set(['spots', 'given', 'pause', 'resume', 'mute', 'purchase', 'together', 'alone'])
/** A creator can have 20 rules. */
const MOST_RULES = 40
function pageLie(m: Record<string, unknown>, t: Truth, known: { rules: ReadonlySet<string>; had: ReadonlySet<string> }): string | null {
  const rules = (v: unknown) => (list(v).length <= MOST_RULES && list(v).every((r) => known.rules.has(canon(r))) ? null : 'The tape has a rule this player never had.')
  const player = (v: unknown): string | null => {
    const p = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>, tier = p.tier, owns = (typeof p.inventory === 'object' && p.inventory ? p.inventory : {}) as Record<string, unknown>
    if (!known.had.has(canon(tier))) return 'The tape has a holder tier this player never had.'
    if (Object.entries(owns).some(([id, n]) => !(Number(n) <= (Object.hasOwn(t.owned, id) ? t.owned[id]! : 0)))) return 'The tape has an item this player never had.'
    if (typeof p.balance !== 'number' || !(p.balance <= t.balance)) return 'The tape says the player held more coins than they did.'
    return list(p.groups).every((g) => t.groups.includes(g as string)) && list(p.badges).every((b) => t.badges.includes(b as string)) ? null : 'The tape has a group or a badge this player never had.'
  }
  // These are shown and not compared with anything. A game that takes a text for a piece of page would run what stands in it.
  if (FREE.has(m.t as string)) return JSON.stringify(m).includes('<') ? 'The tape has a text that is code.' : null
  if (m.t === 'init') return m.practice === true ? 'The tape is of a practice visit.' : !alike(m.items, t.items) || !alike(m.tiers, t.tiers) ? 'The shop or the tiers on the tape are not those of this game.' : rules(m.rules) ?? player(m.player)
  if (m.t === 'player') return player(m.player)
  if (m.t === 'rules') return rules(m.rules)
  if (m.t === 'bought') return typeof m.itemId === 'string' && Object.hasOwn(t.owned, m.itemId) && t.owned[m.itemId]! > 0 ? null : 'The tape has a purchase that never happened.'
  if (m.t === 'packOpened') return t.packs > 0 ? null : 'The tape has a pack that was never opened.'
  return `The tape has a message the page never sends (${typeof m.t === 'string' ? m.t.slice(0, 20) : 'without a name'}).`
}

/** Why this tape cannot be the visit the server saw, or null. Cheap: it is asked before a tape is played again. */
export function tapeLie(told: Told, t: Truth): string | null {
  if (told.runs.length !== t.runs.length) return `The tape has ${told.runs.length} runs, and we saw ${t.runs.length}.`
  for (const [i, r] of told.runs.entries()) {
    const k = t.runs[i]
    if (!k) continue
    if (r.seed !== (k.seed ?? 0)) return `Run ${i + 1} does not begin with the seed we gave.`
    if (r.score !== k.score) return `Run ${i + 1} ends with another score than the one that was sent in.`
    if (k.tookMs !== null && !clockFits(r.end - r.seedAt, k.tookMs)) return `Run ${i + 1} took ${Math.round((r.end - r.seedAt) / 1000)} seconds on the tape and ${Math.round(k.tookMs / 1000)} on our clock.`
  }
  if (told.page.filter((p) => p.m.t === 'init').length !== 1 || told.page[0]?.m.t !== 'init') return 'The tape does not begin the way a visit begins.'
  if (told.page.filter((p) => p.m.t === 'packOpened').length > t.packs) return 'The tape has a pack that was never opened.'
  const known = { rules: new Set(t.rules.map(canon)), had: new Set(t.had.map(canon)) }
  for (const p of told.page) { const lie = pageLie(p.m, t, known); if (lie) return lie }
  return null
}

/** What a person did in a run, counted from the tape and not from what the game says. */
export function playedOnTape(r: ToldRun): Played {
  const from = Math.max(r.seedAt, r.end - 86_400_000), of = Math.max(1, Math.ceil((r.end - from) / 60_000)), acts = r.acts.filter((a) => a >= from)
  return { acts: acts.length, minutes: new Set(acts.map((a) => Math.floor((a - from) / 60_000))).size, of }
}
