import { parseRoomMessage, type RoomFromGame, type RoomSetup, type RoomToGame } from './rooms'
import { readPicture, type Picture, type Pictures } from './picture'
import { saveProblem } from './saves'
import type { Signs } from './signs'
import { SMALL } from './tape-form'
import type { Economy, GamePlayer, Item, Manifest, PlayerState, Rule, Spot, SpotInfo, Then, Tier, When, Without } from './types'

// Messages between a game (sandboxed iframe, opaque origin, no network) and the
// Ploot page around it. The game is untrusted: it was written by an AI from a
// stranger's prompt. The host must treat every field below as hostile input.
//
// Rules the host enforces:
// - accept messages only from its own iframe's contentWindow
// - a "buy" message only opens a confirmation. It never signs anything by itself
// - prices, discounts, balances, tiers and score limits always come from the server
// - a "rule" message is a claim. Whether anything is given is decided by the server
// - "played" and "tape" are claims too. A tape is believed only after our own side played it again
// - a "spot" message only opens our sheet. The game never learns the price, or what a card is worth

export const BRIDGE_VERSION = 1

/** What the creator has set for every run. The game gets it before it builds anything. */
export interface GameSetup {
  /** Values for manifest.dials by key. Keys the game does not have are ignored. */
  dials: Record<string, number>
  look: { time?: Manifest['theme']['time']; weather?: Manifest['theme']['weather'] }
  /** Longest run. 0 is no limit. */
  minutes: number
}
/** Light and weather without the part a game does not have. The page, the server and the engine all ask here. */
export const lookIn = ({ time, weather }: GameSetup['look'], without: readonly Without[] = []): GameSetup['look'] =>
  ({ ...(time && !without.includes('time') && { time }), ...(weather && !without.includes('weather') && { weather }) })

type Kept = 'item' | 'badge' | 'coins' | 'buyback'
/** What a rule does inside the game. What the server keeps is left out, and words are a function the AI wrote. */
export type GameThen = Exclude<Then, { do: Kept | 'words' }> | { do: 'words' }
/** A won match is no part of it: only the site knows who has won. */
export type GameWhen = Exclude<When, { on: 'words' | 'won' }>

/** A rule that counts for this player now. It does not say why, or what the server gives for it. */
export interface GameRule {
  id: string
  when: GameWhen
  then: GameThen[]
  /** Most times in one run. */
  times: number
  /** The page has to hear when it happens: it gives something the player keeps, or it is counted over days. Never for what the server sees itself. */
  report: boolean
}

/** All a game hears about an opened pack. */
export interface OpenedCard { name: string; rarity: string }

/** What a person did in a run. See somebodyPlayed() in fair.ts. */
export interface Played {
  /** Presses, and seconds in which the mouse, a finger or a stick moved. */
  acts: number
  /** Minutes of play with at least one act, of all minutes of play that were begun. */
  minutes: number
  of: number
}

/** time: 20 seconds went by. pause, resume: it was stopped and went on. end: it is over. */
export const SEALS = ['time', 'pause', 'resume', 'end'] as const
/** The SHA-256 of a piece of the tape of a run. n counts from 1. t: milliseconds since the seed was there. steps: updates of the game so far. */
export interface Seal { n: number; t: number; steps: number; sum: string; why: (typeof SEALS)[number] }

/**
 * save: what this player has saved, see saves.ts. Null when there is nothing yet. Without it nothing is kept at all, as in a match.
 * picture: how sharp and rich the picture was here last time, see picture.ts.
 * signs: what stands on the posters and flags of the game, see signs.ts. Only looks, so it goes into no tape and no replay.
 */
export type FirstSetup = RoomSetup & { save?: string | null; signs?: Signs | null; picture?: Pictures }

export type HostToGame =
  /** The answer to "hello". */
  | ({ t: 'setup' } & FirstSetup)
  /** The picture of the logo has arrived after the setup. */
  | { t: 'signs'; signs: Signs | null }
  | RoomToGame
  | {
      t: 'init'
      v: typeof BRIDGE_VERSION
      symbol: string
      player: GamePlayer
      items: Item[]
      tiers: Tier[]
      muted: boolean
      /** True for signed-out players and playtests: runs are not ranked. */
      practice: boolean
      /** Where card packs are offered in this game. */
      spots: SpotInfo[]
      rules: GameRule[]
    }
  | { t: 'player'; player: GamePlayer }
  | { t: 'purchase'; requestId: string; ok: boolean; reason?: string }
  /** The spots changed while the game was open. Replaces the whole list. */
  | { t: 'spots'; spots: SpotInfo[] }
  /** Replaces the whole list. It counts from the next run, or at once between runs. */
  | { t: 'rules'; rules: GameRule[] }
  /** The server gave something for a rule. text says what, in a short line. */
  | { t: 'given'; ruleId: string; text: string }
  /** The answer to "play", and the run begins with it: where chance starts. A number from 1 to 2^32 - 1 that nobody knew before. */
  | { t: 'seed'; seed: number }
  /** The answer to the seal with this number: a fresh number from 0 to 2^32 - 1 that goes into all chance from here on. */
  | { t: 'luck'; n: number; v: number }
  /** Something the page knows first. Rules can wait for it. */
  | { t: 'bought'; itemId: string }
  | { t: 'packOpened'; card: OpenedCard }
  /** Carries out one rule now, whatever starts it. Only the playtest sends it. */
  | { t: 'try'; ruleId: string }
  | { t: 'pause' }
  | { t: 'resume' }
  | { t: 'mute'; muted: boolean }

export type GameToHost =
  /** Sent again and again until "setup" arrives, before anything is built. A game goes on without an answer after two seconds. */
  | { t: 'hello'; v: typeof BRIDGE_VERSION }
  /** How far it is with what it builds, 0 to 1. Only games that take a while say so. */
  | { t: 'loading'; share: number }
  | { t: 'ready'; v: typeof BRIDGE_VERSION }
  /** Somebody pressed Play. The run begins when "seed" is there. Not sent where no run counts: see practice in "init". */
  | { t: 'play' }
  /** carried: it goes on from saved progress. Such a run counts nowhere. */
  | { t: 'runStart'; carried?: true }
  /** Every 20 seconds of a run alone, when it is stopped and when it goes on: what was played since the last one can not be changed any more. See fair-wire.ts. */
  | { t: 'seal'; seal: Seal }
  /**
   * score is what the player saw. plain is what the game itself gave, before the boosts of tiers, items and rules.
   * rules is what each rule added to that, also before the boosts of tiers and items. widestScore() is the limit for score.
   * played is what a person did. parseGameMessage() always fills it in: a run that does not say it counts as one without a player.
   * seal is the last one, of the rest of the run.
   */
  | { t: 'runEnd'; score: number; durationMs: number; plain: number; rules: Record<string, number>; played?: Played; seal?: Seal; /** The game broke, and this run with it. */ broken?: true }
  /** The game fell over before a run began, so there is no run to end. */
  | { t: 'stuck' }
  /** The newest state of what the game keeps for this player. The page writes it when it is time. */
  | { t: 'save'; text: string }
  /** One piece of the tape of everything the player did since the last run ended, after "runEnd". See TapeBox. */
  | { t: 'tape'; i: number; of: number; data: ArrayBuffer }
  /** A rule with `report` happened in this run. */
  | { t: 'rule'; ruleId: string }
  | { t: 'buy'; requestId: string; itemId: string }
  /** The player wants to open a pack at this spot. When one was opened, "packOpened" follows. */
  | { t: 'spot'; spotId: string }
  | { t: 'open'; what: 'trade' | 'leaderboard' }
  /** One consumable was used in the current run. The server takes it from the player's inventory. */
  | { t: 'use'; itemId: string }
  /** The player pressed the game's own sound button. */
  | { t: 'muted'; muted: boolean }
  /** The quality this computer has settled at. */
  | ({ t: 'picture'; real: boolean } & Picture)
  | { t: 'error'; message: string; stack: string; phase: 'load' | 'setup' | 'update' | 'event' }
  | { t: 'perf'; fps: number; low: number; drawCalls: number; triangles: number }
  | RoomFromGame

/** The player without the wallet address. The fields are named one by one, so a new one stays out until somebody adds it here. */
export const gamePlayer = (p: PlayerState | GamePlayer): GamePlayer => ({ balance: p.balance, tier: p.tier, groups: p.groups, badges: p.badges, inventory: p.inventory })
/** The spot without the pack behind it. */
export const spotInfo = (s: Spot | SpotInfo): SpotInfo => ({ id: s.id, place: s.place, title: s.title, line: s.line })

// ---- Rules -------------------------------------------------------------------

/** The moment the AI adds to a game for a "when" in words. For a won match it is a moment that never comes: the server knows about it, and the game hears nothing. */
export const wordsMoment = (ruleId: string) => `rule-${ruleId}`

/**
 * A rule the way a game gets it. left: how often this player can still get it, for a rule counted per day or for good.
 * Only for rules that are on, open to this player, and live: see waitingRules in GameDetail.
 */
export function gameRule(r: Rule, left = r.limit.times): GameRule {
  const then = r.then.flatMap((t): GameThen[] => (t.do === 'words' ? [{ do: 'words' }] : t.do === 'item' || t.do === 'badge' || t.do === 'coins' || t.do === 'buyback' ? [] : [t]))
  return {
    id: r.id,
    when: r.when.on === 'words' || r.when.on === 'won' ? { on: 'moment', key: wordsMoment(r.id), nth: 1 } : r.when,
    then,
    times: Math.min(r.limit.times, left),
    report: !['end', 'won', 'streak', 'buy', 'pack'].includes(r.when.on) && (r.limit.per !== 'run' || then.length < r.then.length),
  }
}

/** Rules everybody gets without a wallet: nothing that is kept, and nothing for a tier or a group. */
export const practiceRules = (economy: Pick<Economy, 'rules'>, waiting: readonly string[]): GameRule[] =>
  economy.rules.filter((r) => r.on && !r.who.tier && !r.who.group && !waiting.includes(r.id)).map((r) => ({ ...gameRule(r), report: false })).filter((r) => r.then.length > 0)

/**
 * The highest honest score of a run. The game's own limits hold for its own points, and rules come on top:
 * the strongest score boost over the whole run, and the points of every rule as often as it can happen.
 * The engine never sends more, and the server refuses more. rules: those the player had in this run.
 */
export function widestScore(scoring: Pick<Manifest['scoring'], 'maxPerRun' | 'maxPerSecond'>, rules: readonly GameRule[], seconds: number): number {
  let boost = 1, given = 0
  for (const r of rules) for (const t of r.then) if (t.do === 'score') boost = Math.max(boost, t.times); else if (t.do === 'points') given += t.points * r.times
  return Math.min(MAX_SCORE, Math.floor(Math.min(scoring.maxPerRun, scoring.maxPerSecond * seconds) * boost + given))
}
export const MAX_SCORE = 1e9

// ---- What a game posts ---------------------------------------------------------

/** Same shape as an id in types.ts. */
const ID = /^[a-z0-9][a-z0-9-]{0,31}$/
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '')
const count = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(Math.max(v, 0), max) : 0)
const whole = (v: unknown, max: number) => Math.floor(count(v, max))
/** A creator can have 20 rules. */
function perRule(v: unknown): Record<string, number> {
  if (typeof v !== 'object' || v === null) return {}
  const out: Record<string, number> = Object.create(null)
  for (const [id, n] of Object.entries(v).slice(0, 20)) { const points = whole(n, MAX_SCORE); if (ID.test(id) && points > 0) out[id] = points }
  return { ...out }
}

/** Bytes of a tape in one message, and in one whole tape. The engine makes no more, and what is more is thrown away. */
export const TAPE_PIECE = 60_000, TAPE_BYTES = SMALL
const PIECES = Math.ceil(TAPE_BYTES / TAPE_PIECE)

/** A day of play has no more seals than this. */
const MOST_SEALS = 10_000
function sealOf(v: unknown): Seal | null {
  const s = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>, n = whole(s.n, MOST_SEALS), why = SEALS.find((w) => w === s.why)
  return n >= 1 && why && typeof s.sum === 'string' && /^[0-9a-f]{64}$/.test(s.sum) ? { n, t: whole(s.t, 86_400_000), steps: whole(s.steps, 1e8), sum: s.sum, why } : null
}

/** Nothing that is missing or strange counts as playing. */
function playedOf(v: unknown): Played {
  const p = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>, of = Math.max(1, whole(p.of, 1440))
  return { acts: whole(p.acts, 1e6), minutes: whole(p.minutes, of), of }
}

/**
 * Puts the pieces of a tape together, one tape at a time. A game can send pieces for ever, in any order:
 * only the next piece of the tape that was begun counts, and never more is kept than one tape.
 */
export class TapeBox {
  private pieces: ArrayBuffer[] = []; private of = 0
  /** Returns the whole tape with its last piece, else null. */
  add(m: Extract<GameToHost, { t: 'tape' }>): Uint8Array<ArrayBuffer> | null {
    if (m.i === 0) { this.pieces = []; this.of = m.of }
    if (m.i !== this.pieces.length || m.of !== this.of) { this.clear(); return null }
    this.pieces.push(m.data)
    if (this.pieces.length < this.of) return null
    const all = new Uint8Array(this.pieces.reduce((n, p) => n + p.byteLength, 0))
    let at = 0
    for (const p of this.pieces) { all.set(new Uint8Array(p), at); at += p.byteLength }
    this.clear()
    return all.length <= TAPE_BYTES ? all : null
  }
  clear() { this.pieces = []; this.of = 0 }
}

/** Turns anything a game posts into a safe message, or null. */
export function parseGameMessage(data: unknown): GameToHost | null {
  if (typeof data !== 'object' || data === null) return null
  const m = data as Record<string, unknown>
  switch (m.t) {
    case 'hello':
      return { t: 'hello', v: BRIDGE_VERSION }
    case 'loading':
      return typeof m.share === 'number' && m.share >= 0 && m.share <= 1 ? { t: 'loading', share: m.share } : null
    case 'ready':
      return { t: 'ready', v: BRIDGE_VERSION }
    case 'play':
      return { t: 'play' }
    case 'runStart':
      return { t: 'runStart', ...(m.carried === true && { carried: true as const }) }
    case 'seal': {
      const seal = sealOf(m.seal)
      return seal && seal.why !== 'end' ? { t: 'seal', seal } : null
    }
    case 'stuck':
      return { t: 'stuck' }
    case 'save':
      return saveProblem(m.text) ? null : { t: 'save', text: m.text as string }
    case 'runEnd': {
      const score = whole(m.score, MAX_SCORE), seal = sealOf(m.seal)
      return { t: 'runEnd', score, durationMs: whole(m.durationMs, 86_400_000), plain: typeof m.plain === 'number' ? whole(m.plain, score) : score, rules: perRule(m.rules), played: playedOf(m.played), ...(seal?.why === 'end' && { seal }), ...(m.broken === true && { broken: true as const }) }
    }
    case 'tape': {
      const { i, of, data } = m
      if (!Number.isInteger(i) || !Number.isInteger(of) || !(data instanceof ArrayBuffer)) return null
      const n = i as number, all = of as number
      return n >= 0 && n < all && all <= PIECES && data.byteLength > 0 && data.byteLength <= TAPE_PIECE ? { t: 'tape', i: n, of: all, data } : null
    }
    case 'rule': {
      const ruleId = text(m.ruleId, 40)
      return ID.test(ruleId) ? { t: 'rule', ruleId } : null
    }
    case 'buy': {
      const requestId = text(m.requestId, 40)
      const itemId = text(m.itemId, 32)
      return requestId && itemId ? { t: 'buy', requestId, itemId } : null
    }
    case 'spot': {
      const spotId = text(m.spotId, 40)
      return ID.test(spotId) ? { t: 'spot', spotId } : null
    }
    case 'open':
      return m.what === 'trade' || m.what === 'leaderboard' ? { t: 'open', what: m.what } : null
    case 'use': {
      const itemId = text(m.itemId, 32)
      return itemId ? { t: 'use', itemId } : null
    }
    case 'muted':
      return { t: 'muted', muted: m.muted === true }
    case 'picture': {
      const p = readPicture(m)
      return p && { t: 'picture', real: m.real === true, ...p }
    }
    case 'error': {
      const phase = m.phase === 'load' || m.phase === 'setup' || m.phase === 'event' ? m.phase : 'update'
      return { t: 'error', message: text(m.message, 300) || 'Unknown error', stack: text(m.stack, 2000), phase }
    }
    case 'perf':
      return { t: 'perf', fps: count(m.fps, 1000), low: count(m.low, 1000), drawCalls: count(m.drawCalls, 1e6), triangles: count(m.triangles, 1e9) }
    default:
      return parseRoomMessage(m)
  }
}
