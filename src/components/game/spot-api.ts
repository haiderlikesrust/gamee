import { api, ApiFailure } from '@/lib/client'
import type { PackInfo, Signable, SpotOrder } from '@/lib/types'

// Everything the pack sheet asks our server for. Prices, odds, limits, the card and
// what the wallet signs all come from there. This page never works out any of them.

/** An order as the server shows it: OrderView in lib/server/plugins/orders.ts. */
export interface PackOrder extends SpotOrder {
  /** The code of the pack, as in PackInfo. */
  packId: string
  /** False while this order has ended and the player has not seen how. */
  seen: boolean
  /** The player should read about this order before the next pack. */
  news: boolean
  /** What the player has to confirm first, word for word. Null once that is done. */
  ask: string | null
  /** What this wallet may still buy in 24 hours. usdcLeft in base units. */
  today: { packsLeft: number; usdcLeft: string }
  links: { pack: string | null; card: string | null; proof: string | null }
}

/** One card in the player's wallet, as the chain names it. Link mode only. */
export interface OwnedCard { mint: string; name: string; isNew: boolean }

const post = <T,>(path: string, body: unknown = {}) => api<T>(path, { body })
const only = ({ order }: { order: PackOrder }) => order

/** Opens a new order or gives back the one that is still going. `pack` asks for another allowed pack when this one is sold out. */
export const openOrder = (slug: string, spotId: string, pack?: string) => post<{ order: PackOrder }>(`/api/games/${slug}/spots/${spotId}`, { pack }).then(only)
/** Also what to ask after a refusal: an order whose price moved answers with the one that has the new numbers. */
export const readOrder = (id: string) => api<{ order: PackOrder }>(`/api/orders/${id}`).then(only)
/** The player confirmed `ask`. */
export const consent = (id: string) => post<{ order: PackOrder }>(`/api/orders/${id}/consent`).then(only)
/** Something to sign, checked and simulated by the server a moment ago. */
export const prepare = (id: string, step: 'swap' | 'pay') => post<{ signable: Signable }>(`/api/orders/${id}/${step}`).then((r) => r.signable)
/** complete is false when our node cannot list every kind of card. */
export const ownedCards = (id: string) => post<{ cards: OwnedCard[]; complete: boolean }>(`/api/orders/${id}/cards`)
/** The player has seen how this one ended. Not worth a message when it fails: then they see it once more. */
export const markSeen = (id: string) => void post(`/api/orders/${id}/seen`).catch(() => {})
/** An order from any browser that goes before a new pack: first a card nobody has looked at, then one where something is missing. */
export const orderFirst = () => api<{ orders: PackOrder[] }>('/api/orders').then((r) => firstOf(r.orders))
export const firstOf = (orders: PackOrder[]) => orders.find((o) => o.news && !o.seen) ?? orders.find((o) => o.news) ?? null
/** Gives up an order nothing was paid for. */
export const closeOrder = (id: string) => post(`/api/orders/${id}/close`)
/** The packs this site offers, with price and odds. */
export const offeredPacks = () => api<{ packs: PackInfo[] }>('/api/packs').then((r) => r.packs)
/** What can be picked instead of a pack that is sold out or paused. */
export const otherPacks = (packs: PackInfo[], not: string | null) => packs.filter((p) => !p.soldOut && p.id !== not)

export const codeOf = (e: unknown) => (e instanceof ApiFailure ? e.code : undefined)

const RETRY_AFTER = [1000, 2500, 5000]
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
/** The connection broke or the server was busy, so nobody knows yet whether it arrived. */
export const isTemporary = (e: unknown) => e instanceof ApiFailure && (e.status === 0 || e.status === 429 || e.status >= 500)

/** Hands over the signed bytes. The same bytes can arrive twice without paying twice, so a lost answer is asked for again. */
export async function handOver(id: string, intent: string, tx: string): Promise<PackOrder> {
  for (let i = 0; ; i++) {
    try {
      return only(await post<{ order: PackOrder }>(`/api/orders/${id}/signed`, { intent, tx }))
    } catch (e) {
      const pause = RETRY_AFTER[i]
      if (!isTemporary(e) || pause === undefined) throw e
      await wait(pause)
    }
  }
}

/** Money is on its way or has arrived. The order must be watched, not started again. */
export const isLocked = (o: PackOrder | null) => o !== null && (o.status === 'swapping' || o.status === 'paying' || o.status === 'paid' || o.status === 'refund_due')

// ---- What this browser remembers --------------------------------------------
// Only a shortcut back to an order. The server and its worker finish it without this.

const ORDER_KEY = 'coinop:pack-order'
export interface Remembered { id: string; slug: string; spotId: string; wallet: string }

const read = () => { try { return JSON.parse(localStorage.getItem(ORDER_KEY) ?? 'null') as Remembered | null } catch { return null } }

/** An order with money in it that the player has not seen the end of. */
export const remembered = (wallet: string): Remembered | null => {
  const r = read()
  return r?.wallet === wallet && typeof r.id === 'string' ? r : null
}
export const remember = (r: Remembered) => { try { localStorage.setItem(ORDER_KEY, JSON.stringify(r)) } catch { /* storage is blocked: the server still knows the order */ } }
export const forgetOrder = (id: string) => { if (read()?.id === id) try { localStorage.removeItem(ORDER_KEY) } catch { /* as above */ } }
