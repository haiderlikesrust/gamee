import type { Economy, GamePlayer, Item, Manifest, PlayerState, Rule, Spot, SpotInfo, Then, Tier, When, Without } from './types'

// Messages between a game (sandboxed iframe, opaque origin, no network) and the
// Coinop page around it. The game is untrusted: it was written by an AI from a
// stranger's prompt. The host must treat every field below as hostile input.
//
// Rules the host enforces:
// - accept messages only from its own iframe's contentWindow
// - a "buy" message only opens a confirmation. It never signs anything by itself
// - prices, discounts, balances, tiers and score limits always come from the server
// - a "rule" message is a claim. Whether anything is given is decided by the server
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

type Kept = 'item' | 'badge' | 'coins'
/** What a rule does inside the game. What the server keeps is left out, and words are a function the AI wrote. */
export type GameThen = Exclude<Then, { do: Kept | 'words' }> | { do: 'words' }
export type GameWhen = Exclude<When, { on: 'words' }>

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

export type HostToGame =
  /** The answer to "hello". */
  | ({ t: 'setup' } & GameSetup)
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
  | { t: 'ready'; v: typeof BRIDGE_VERSION }
  | { t: 'runStart' }
  /**
   * score is what the player saw. plain is what the game itself gave, before the boosts of tiers, items and rules.
   * rules is what each rule added to that, also before the boosts of tiers and items. widestScore() is the limit for score.
   */
  | { t: 'runEnd'; score: number; durationMs: number; plain: number; rules: Record<string, number> }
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
  | { t: 'error'; message: string; stack: string; phase: 'load' | 'setup' | 'update' | 'event' }
  | { t: 'perf'; fps: number; low: number; drawCalls: number; triangles: number }

/** The player without the wallet address. The fields are named one by one, so a new one stays out until somebody adds it here. */
export const gamePlayer = (p: PlayerState | GamePlayer): GamePlayer => ({ balance: p.balance, tier: p.tier, groups: p.groups, badges: p.badges, inventory: p.inventory })
/** The spot without the pack behind it. */
export const spotInfo = (s: Spot | SpotInfo): SpotInfo => ({ id: s.id, place: s.place, title: s.title, line: s.line })

// ---- Rules -------------------------------------------------------------------

/** The moment the AI adds to a game for a "when" in words. */
export const wordsMoment = (ruleId: string) => `rule-${ruleId}`

/**
 * A rule the way a game gets it. left: how often this player can still get it, for a rule counted per day or for good.
 * Only for rules that are on, open to this player, and live: see waitingRules in GameDetail.
 */
export function gameRule(r: Rule, left = r.limit.times): GameRule {
  const then = r.then.flatMap((t): GameThen[] => (t.do === 'words' ? [{ do: 'words' }] : t.do === 'item' || t.do === 'badge' || t.do === 'coins' ? [] : [t]))
  return {
    id: r.id,
    when: r.when.on === 'words' ? { on: 'moment', key: wordsMoment(r.id), nth: 1 } : r.when,
    then,
    times: Math.min(r.limit.times, left),
    report: !['end', 'streak', 'buy', 'pack'].includes(r.when.on) && (r.limit.per !== 'run' || then.length < r.then.length),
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

/** Turns anything a game posts into a safe message, or null. */
export function parseGameMessage(data: unknown): GameToHost | null {
  if (typeof data !== 'object' || data === null) return null
  const m = data as Record<string, unknown>
  switch (m.t) {
    case 'hello':
      return { t: 'hello', v: BRIDGE_VERSION }
    case 'ready':
      return { t: 'ready', v: BRIDGE_VERSION }
    case 'runStart':
      return { t: 'runStart' }
    case 'runEnd': {
      const score = whole(m.score, MAX_SCORE)
      return { t: 'runEnd', score, durationMs: whole(m.durationMs, 86_400_000), plain: typeof m.plain === 'number' ? whole(m.plain, score) : score, rules: perRule(m.rules) }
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
    case 'error': {
      const phase = m.phase === 'load' || m.phase === 'setup' || m.phase === 'event' ? m.phase : 'update'
      return { t: 'error', message: text(m.message, 300) || 'Unknown error', stack: text(m.stack, 2000), phase }
    }
    case 'perf':
      return { t: 'perf', fps: count(m.fps, 1000), low: count(m.low, 1000), drawCalls: count(m.drawCalls, 1e6), triangles: count(m.triangles, 1e9) }
    default:
      return null
  }
}
