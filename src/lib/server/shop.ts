import { describeWho } from '../rules'
import { COIN_DECIMALS, COIN_SUPPLY, type Economy, type Item, type ShopItem, type Signable } from '../types'
import { chain } from './chain'
import { createIntent } from './chain/intents'
import { all, get, run, tx, type GameRow } from './db'
import { fail } from './http'
import { creditPurchase } from './ledger'
import { COIN_UNIT, coinBalance, coinPriceUsd, coinValueMicros, economyOf, gameById, gameRef } from './lookup'
import { owns, standingOf } from './players'
import { MINUTE } from './rate'

// The shop: what an item costs right now, whether it can be bought, and what players keep.

/** What a wallet has to pay for a signature. A payment that is on its way can still arrive a little after its request expired. */
const REQUEST_LASTS = 5 * MINUTE
const ARRIVES_WITHIN = 5 * MINUTE
/** Requests nobody has paid yet, per wallet and limited item. More would only keep pieces away from others. */
const OPEN_REQUESTS = 2

/** Whole coins, before any discount. A price in dollars follows the coin. */
export function priceOf(row: GameRow, item: Pick<Item, 'price' | 'usd'>): number {
  const usd = coinPriceUsd(row)
  return item.usd && usd > 0 ? Math.min(Math.max(Math.ceil(item.usd / usd), 1), COIN_SUPPLY) : item.price
}

/** In base units, rounded up. */
export const discounted = (coins: number, percent: number) => (BigInt(coins) * COIN_UNIT * BigInt(100 - percent) + 99n) / 100n

/** Requests that may still be paid, or are paid and not booked yet. */
const PROMISED = `kind = 'purchase' AND json_extract(data, '$.purchase.itemId') IS NOT NULL AND (status = 'done' OR expires_at > ?) AND id NOT IN (SELECT id FROM purchases)`

/** Pieces that are gone or promised to somebody, by item. */
function takenOf(gameId: string): Map<string, number> {
  return new Map(all<{ item: string; n: number }>(
    `SELECT item, COUNT(*) n FROM (
       SELECT item_id item FROM purchases WHERE game_id = ?1
       UNION ALL SELECT json_extract(data, '$.purchase.itemId') FROM intents WHERE game_id = ?1 AND ${PROMISED.replace('?', '?2')}
     ) GROUP BY item`, gameId, Date.now() - ARRIVES_WITHIN).map((r) => [r.item, r.n]))
}

const at = (ts: number) => `${new Date(ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })}, ${new Date(ts).toISOString().slice(11, 16)} UTC`

/** Why nobody can buy it right now, or null. */
function closedOf(item: Item, left: number | null, now = Date.now()): string | null {
  if (item.from && item.from > now) return `For sale from ${at(item.from)}.`
  if (item.until && item.until <= now) return 'No longer for sale.'
  return left === 0 ? 'Sold out.' : null
}

export function shopOf(row: GameRow, economy: Economy): ShopItem[] {
  const taken = economy.items.some((i) => i.stock) ? takenOf(row.id) : new Map<string, number>()
  return economy.items.map((i) => {
    const left = i.stock ? Math.max(i.stock - (taken.get(i.id) ?? 0), 0) : null
    return { ...i, price: priceOf(row, i), left, closed: closedOf(i, left) }
  })
}

/** The server decides item, price and discount, and writes them down before the wallet sees them. Price and piece are kept until the request expires. */
export async function preparePurchase(row: GameRow, wallet: string, itemId: string): Promise<{ signable: Signable; price: string }> {
  const economy = economyOf(row)
  const item = economy.items.find((i) => i.id === itemId)
  if (!item) fail(404, 'no_item', 'This item is no longer in the shop.')
  if (item.kind !== 'consumable' && owns(row, wallet, item)) fail(409, 'owned', `You already own ${item.name}.`)
  const ref = gameRef(row)
  const { balance, tier } = await standingOf(row, wallet, economy)
  const from = economy.tiers.find((t) => t.id === item.tier)
  if (from && balance < from.minHold) {
    fail(409, 'wrong_tier', `${item.name} is only for ${describeWho({ tier: from.id }, { symbol: row.symbol, economy, moments: [] })}. Hold ${from.minHold.toLocaleString('en-US')} ${row.symbol} to buy it.`)
  }
  const price = discounted(priceOf(row, item), tier.perks.discount)
  if ((await coinBalance(wallet, ref.mint)) < price) {
    fail(409, 'not_enough', `${item.name} costs ${(Number(price) / 10 ** COIN_DECIMALS).toLocaleString('en-US')} ${row.symbol}. Buy more ${row.symbol} first.`)
  }
  // Looking at the stock and taking a piece happen in one step, so the last one cannot be promised twice.
  const intent = tx(() => {
    const now = Date.now()
    // The creator may have saved the shop in the meantime. From here on keepSold sees this purchase.
    if (JSON.stringify(economyOf(gameById(row.id)!).items.find((i) => i.id === itemId)) !== JSON.stringify(item)) fail(409, 'shop_changed', 'The shop just changed. Look at the item again before you buy it.')
    const left = item.stock ? Math.max(item.stock - (takenOf(row.id).get(item.id) ?? 0), 0) : null
    const closed = closedOf(item, null, now)
    if (closed) fail(409, 'not_for_sale', closed)
    if (left === 0) fail(409, 'sold_out', lastPromised(row.id, item) ? `Somebody is buying the last ${item.name} right now. If they do not pay, it is back within ten minutes.` : 'Sold out.')
    if (left !== null && get<{ n: number }>(`SELECT COUNT(*) n FROM intents WHERE game_id = ? AND wallet = ? AND json_extract(data, '$.purchase.itemId') = ? AND status <> 'done' AND ${PROMISED}`, row.id, wallet, item.id, now - ARRIVES_WITHIN)!.n >= OPEN_REQUESTS) {
      fail(409, 'still_open', `You already have a request for ${item.name} open. Pay that one, or wait ten minutes.`)
    }
    return createIntent({ kind: 'purchase', gameId: row.id, wallet, ttlMs: REQUEST_LASTS, data: { purchase: { itemId: item.id, price: String(price) } } })
  })
  try {
    return { signable: await chain().preparePurchase(ref, wallet, price, intent), price: String(price) }
  } catch (e) {
    // The wallet never saw it, so nobody can pay it.
    run('DELETE FROM intents WHERE id = ?', intent)
    throw e
  }
}

/** Sold out only because of requests that are not paid yet. */
const lastPromised = (gameId: string, item: Item) => get<{ n: number }>('SELECT COUNT(*) n FROM purchases WHERE game_id = ? AND item_id = ?', gameId, item.id)!.n < item.stock!

/** Gives the item and credits the treasury together, or neither. Safe to repeat for the same intent: only the first call returns true. */
export function recordPurchase(row: GameRow, intentId: string, wallet: string, itemId: string, price: bigint, signature: string): boolean {
  return tx(() => {
    // The intent id is the purchase id, so one payment can never deliver twice.
    const added = run('INSERT OR IGNORE INTO purchases(id, game_id, wallet, item_id, coin, signature, created_at, noticed) VALUES(?,?,?,?,?,?,?,0)',
      intentId, row.id, wallet, itemId, String(price), signature, Date.now()).changes === 1
    if (!added) {
      const other = get<{ id: string }>('SELECT id FROM purchases WHERE signature = ?', signature)
      if (other && other.id !== intentId) fail(409, 'signature_used', 'That payment already bought another item.')
      return false
    }
    creditPurchase(row.id, signature, price, coinValueMicros(row, price), itemId)
    return true
  })
}

/** Players paid for these items or earned them, so they stay and never get weaker. One that is used up counts until then. Whoever bought one of five bought it because there are only five. */
export function keepSold(row: GameRow, next: Economy): void {
  const taken = takenOf(row.id)
  const owners = new Map(all<{ item: string; owners: number }>(
    `SELECT item, COUNT(*) owners FROM (
       SELECT item_id item, wallet, SUM(n) have FROM (
         SELECT item_id, wallet, 1 n FROM purchases WHERE game_id = ?1
         UNION ALL SELECT what, wallet, 1 FROM gifts WHERE game_id = ?1 AND kind = 'item'
         UNION ALL SELECT item_id, wallet, -1 FROM item_uses WHERE game_id = ?1
       ) GROUP BY item_id, wallet
     ) WHERE have > 0 GROUP BY item`, row.id).map((r) => [r.item, r.owners]))
  const buying = new Set(all<{ item: string }>(
    `SELECT json_extract(data, '$.purchase.itemId') item FROM intents WHERE game_id = ? AND ${PROMISED}`, row.id, Date.now() - ARRIVES_WITHIN).map((r) => r.item))
  for (const old of economyOf(gameById(row.id)!).items) {
    const item = next.items.find((i) => i.id === old.id), sold = taken.get(old.id) ?? 0
    if (item && sold && old.stock && old.stock !== item.stock && (!item.stock || item.stock > old.stock)) fail(409, 'stock_promised', `"${old.name}" was sold as one of ${old.stock.toLocaleString('en-US')}, so there cannot be more of them now.`)
    if (item && item.stock && item.stock < sold && item.stock !== old.stock) fail(409, 'stock_sold', `${sold.toLocaleString('en-US')} of "${old.name}" are sold already, so there cannot be fewer than that.`)
    if (item && item.kind === old.kind && item.effect.key === old.effect.key && item.effect.value >= old.effect.value) continue
    const n = owners.get(old.id) ?? 0
    if (n) fail(409, 'item_sold', `"${old.name}" belongs to ${n === 1 ? 'a player' : `${n} players`} who paid for it or earned it, so it cannot be removed or made weaker. You can change its name and price.`)
    if (buying.has(old.id)) fail(409, 'item_selling', `Somebody is buying "${old.name}" right now. Try again in ten minutes.`)
  }
}
