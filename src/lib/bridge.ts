import type { GamePlayer, Item, PlayerState, Spot, SpotInfo, Tier } from './types'

// Messages between a game (sandboxed iframe, opaque origin, no network) and the
// Coinop page around it. The game is untrusted: it was written by an AI from a
// stranger's prompt. The host must treat every field below as hostile input.
//
// Rules the host enforces:
// - accept messages only from its own iframe's contentWindow
// - a "buy" message only opens a confirmation. It never signs anything by itself
// - prices, discounts, balances, tiers and score limits always come from the server
// - a "spot" message only opens our sheet. The game never learns the price, the card,
//   what it is worth, or whether a pack was opened at all

export const BRIDGE_VERSION = 1

export type HostToGame =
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
      /** Pack spots that are on in this game. */
      spots: SpotInfo[]
    }
  | { t: 'player'; player: GamePlayer }
  | { t: 'purchase'; requestId: string; ok: boolean; reason?: string }
  /** The spots changed while the game was open. Replaces the whole list. */
  | { t: 'spots'; spots: SpotInfo[] }
  | { t: 'pause' }
  | { t: 'resume' }
  | { t: 'mute'; muted: boolean }

export type GameToHost =
  | { t: 'ready'; v: typeof BRIDGE_VERSION }
  | { t: 'runStart' }
  | { t: 'runEnd'; score: number; durationMs: number }
  | { t: 'buy'; requestId: string; itemId: string }
  /** The player wants to open a pack at this spot. There is no answer: a game that heard how it went could reward bought luck. */
  | { t: 'spot'; spotId: string }
  | { t: 'open'; what: 'trade' | 'leaderboard' }
  /** One consumable was used in the current run. The server takes it from the player's inventory. */
  | { t: 'use'; itemId: string }
  /** The player pressed the game's own sound button. */
  | { t: 'muted'; muted: boolean }
  | { t: 'error'; message: string; stack: string; phase: 'load' | 'setup' | 'update' | 'event' }
  | { t: 'perf'; fps: number; low: number; drawCalls: number; triangles: number }

/** The player without the wallet address. The fields are named one by one, so a new one stays out until somebody adds it here. */
export const gamePlayer = (p: PlayerState | GamePlayer): GamePlayer => ({ balance: p.balance, tier: p.tier, inventory: p.inventory })
/** The spot without the pack behind it. */
export const spotInfo = (s: Spot | SpotInfo): SpotInfo => ({ id: s.id, place: s.place, title: s.title, line: s.line })

/** Same shape as an id in types.ts. */
const SPOT_ID = /^[a-z0-9][a-z0-9-]*$/
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '')
const count = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(Math.max(v, 0), max) : 0)

/** Turns anything a game posts into a safe message, or null. */
export function parseGameMessage(data: unknown): GameToHost | null {
  if (typeof data !== 'object' || data === null) return null
  const m = data as Record<string, unknown>
  switch (m.t) {
    case 'ready':
      return { t: 'ready', v: BRIDGE_VERSION }
    case 'runStart':
      return { t: 'runStart' }
    case 'runEnd':
      return { t: 'runEnd', score: Math.floor(count(m.score, 1e9)), durationMs: Math.floor(count(m.durationMs, 86_400_000)) }
    case 'buy': {
      const requestId = text(m.requestId, 40)
      const itemId = text(m.itemId, 32)
      return requestId && itemId ? { t: 'buy', requestId, itemId } : null
    }
    case 'spot': {
      const spotId = text(m.spotId, 32)
      return SPOT_ID.test(spotId) ? { t: 'spot', spotId } : null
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
