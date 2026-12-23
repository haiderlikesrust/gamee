import type { PackInfo, PluginId, PluginMode, Signable } from '../../types'
import type { GameRow } from '../db'
import { env } from '../env'
import { fail, logError } from '../http'
import { HOUR, MINUTE } from '../rate'
import * as collectorCrypt from './collector-crypt'
import { agree, change, order, ordersOf, ownOrder, soldIn, tell, view, waitingOrders, type Order, type OrderView } from './orders'
import { machine, packKeyWorks } from './packs'
import { linkedPack, samplePack } from './sample'
import { notePackKey, packKeyCheck } from './settings'

// The way into plugins for the routes and the worker. A plugin that sells
// something is a PluginModule. jupiter is not one: it only helps to pay, and
// lives in jupiter.ts.

export interface PluginModule {
  mode(): PluginMode
  /** A new order, or the one this wallet still has open. */
  open(row: GameRow, wallet: string, spotId: string, country: string | null, pack?: string): Promise<Order>
  /** A transaction for the wallet to sign. Nothing moves yet. */
  prepare(orderId: string, step: 'swap' | 'pay', country: string | null): Promise<Signable>
  signed(orderId: string, intentId: string, tx: string, country: string | null): Promise<Order>
  /** Repeatable, never charges. */
  advance(orderId: string): Promise<Order>
  /** For a page that asks again and again: advance() where it helps, and fresh balances. */
  look(orderId: string): Promise<Order>
  close(orderId: string): Promise<Order>
  /** Link mode: genuine cards in the wallet. */
  walletCards(o: Order): Promise<{ cards: collectorCrypt.WalletCard[]; complete: boolean }>
  /** The worker's extra round for payments that seemed lost. */
  checkOldPayments(): Promise<void>
}

const MODULES: Partial<Record<PluginId, PluginModule>> = { 'collector-crypt': collectorCrypt }
const moduleOf = (o: Pick<Order, 'plugin'>) => MODULES[o.plugin] ?? fail(409, 'no_plugin', 'This plugin is not available any more.')

// ---- For the routes. Every one of them checks that the order belongs to the wallet. ----

export const openSpot = async (row: GameRow, wallet: string, spotId: string, country: string | null, pack?: string): Promise<OrderView> =>
  view(await collectorCrypt.open(row, wallet, spotId, country, pack))

export async function lookAtOrder(id: string, wallet: string): Promise<OrderView> {
  return view(await moduleOf(ownOrder(id, wallet)).look(id))
}

export const myOrders = (wallet: string): OrderView[] => ordersOf(wallet).map(view)

/** The player confirmed the sentence in `ask`. */
export function consent(id: string, wallet: string, country: string | null): OrderView {
  const o = ownOrder(id, wallet)
  agree(wallet, o.plugin, country)
  return view(order(id))
}

export const prepareOrder = async (id: string, wallet: string, step: 'swap' | 'pay', country: string | null): Promise<Signable> =>
  moduleOf(ownOrder(id, wallet)).prepare(id, step, country)

export const orderSigned = async (id: string, wallet: string, intentId: string, tx: string, country: string | null): Promise<OrderView> =>
  view(await moduleOf(ownOrder(id, wallet)).signed(id, intentId, tx, country))

export const closeOrder = async (id: string, wallet: string): Promise<OrderView> => view(await moduleOf(ownOrder(id, wallet)).close(id))

/** The player has seen how this order ended, so no other browser shows it again. */
export const markSeen = (id: string, wallet: string): OrderView =>
  view(change(ownOrder(id, wallet).id, (now) => ((now.status === 'opened' || now.status === 'refunded') && !now.result.seenAt ? { result: { ...now.result, seenAt: Date.now() } } : null)))

export async function cardsFor(id: string, wallet: string) {
  const o = ownOrder(id, wallet)
  return moduleOf(o).walletCards(o)
}

/** Whether this visitor may see an offer at all. Somebody who cannot buy a pack never hears of one inside a game. */
export const maySeePacks = (country: string | null) => collectorCrypt.mode() !== 'off' && soldIn(collectorCrypt.mode(), country)

/** The packs a creator can pick, with what is known about them in this mode. Sold out ones too, because that changes by the hour. */
export async function offeredPacks(): Promise<PackInfo[]> {
  const now = collectorCrypt.mode()
  const codes = env().PACKS_ALLOWED
  if (now === 'off') return []
  if (now === 'demo') return codes.map(samplePack)
  if (now === 'link') return codes.map(linkedPack)
  const found = await Promise.allSettled(codes.map((c) => machine(c, MINUTE)))
  const packs = found.flatMap((r) => (r.status === 'fulfilled' ? [r.value.soldOut ? { ...r.value.info, soldOut: true } : r.value.info] : []))
  for (const r of found) if (r.status === 'rejected') tell('packs on offer', r.reason)
  return packs.length || !codes.length ? packs : fail(503, 'no_answer', 'We could not load the packs. Try again in a moment.')
}

// ---- For the worker ------------------------------------------------------------------------

/** Moves these orders on, a few at a time. One that fails is logged and skips only itself. */
async function moveOn(orders: Order[], signal?: AbortSignal) {
  const queue = [...orders]
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let o = queue.shift(); o && !signal?.aborted; o = queue.shift()) {
      try {
        await MODULES[o.plugin]?.advance(o.id)
      } catch (e) {
        tell(`order ${o.id}`, e)
      }
    }
  }))
}

/** One round of the worker. Orders with money in them never wait for the search after old payments. */
export async function sweepOrders(signal?: AbortSignal): Promise<void> {
  const first = waitingOrders()
  await moveOn(first, signal)
  for (const m of Object.values(MODULES)) {
    if (signal?.aborted) return
    try {
      await m.checkOldPayments()
    } catch (e) {
      tell('old payments', e)
    }
  }
  // What that search brought to light.
  const done = new Set(first.map((o) => o.id))
  await moveOn(waitingOrders().filter((o) => !done.has(o.id)), signal)
  await checkPackKey()
}

/** The pack service takes a wrong key without a word, so ask the one route that does not. */
async function checkPackKey() {
  const e = env()
  if (e.CHAIN_MODE !== 'mainnet' || e.COLLECTOR_CRYPT_MODE !== 'live') return
  const last = packKeyCheck()
  if (last && Date.now() - last.at < HOUR) return
  try {
    const ok = await packKeyWorks()
    if (!ok) logError('pack key', 'Collector Crypt refused COLLECTOR_CRYPT_API_KEY. Card packs are paused until it works.')
    notePackKey(ok)
  } catch (err) {
    // No answer says nothing about the key.
    tell('pack key', err)
  }
}
