import { customAlphabet } from 'nanoid'
import { USDC_DECIMALS, type PackInfo, type PluginId, type PluginMode, type SpotOrder } from '../../types'
import { extendIntent, getIntent, type Intent } from '../chain/intents'
import { PLUGIN_INTENTS, STILL_OPEN } from '../chain/types'
import { all, get, run, tx, type PluginOrderRow } from '../db'
import { countryBlocked, env } from '../env'
import { fail, HttpError, logError } from '../http'
import { DAY, HOUR, MINUTE } from '../rate'
import { LINKS, OPEN_WITHIN } from './packs'

// The records behind every pack somebody opens, and the rules that need no
// network: one open order per wallet, the daily limit, consent and countries.
//
// The web server and the worker both change orders. Every change reads the row
// and writes it in one database transaction, so whoever comes second sees what
// the first one did.

const newId = customAlphabet('0123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz', 20)

const told = new Map<string, { text: string; at: number }>()
/** Logs a failure once, not every few seconds while it lasts. */
export function tell(where: string, e: unknown) {
  const text = e instanceof Error ? e.message : String(e)
  const last = told.get(where)
  if (last?.text === text && Date.now() - last.at < 10 * MINUTE) return
  if (told.size > 500) told.clear()
  told.set(where, { text, at: Date.now() })
  logError(where, e)
}

export interface Shown {
  /** Never changes. When price or odds move, the player gets a new order with the new numbers. */
  pack: PackInfo
  have: SpotOrder['have']
  swap: SpotOrder['swap']
  /** When `have` was read. */
  readAt: number
}

export interface Result {
  /** The last swap that arrived. */
  swap?: { intent: string; signature: string | null; usdc: string; at: number }
  pay?: { signature: string | null; at: number }
  card?: NonNullable<SpotOrder['card']>
  cardSignature?: string | null
  refund?: { signature: string | null; at: number }
  /** The card is in the player's wallet, or was. False means we looked and it is not there. Missing means nobody could tell yet. */
  arrived?: boolean
  openedAt?: number
  /** The player has seen how it ended. */
  seenAt?: number
  /** Link mode: cards that were in the wallet before. Null when they could not be read. */
  before?: { mints: string[]; complete: boolean } | null
  /** The order with the new numbers that took over from this one. */
  next?: string
  /** The last look at the seller's record, or after that at the wallet for the card. */
  checkedAt?: number
}

export interface Order extends Omit<PluginOrderRow, 'usdc' | 'shown' | 'result'> { usdc: bigint; shown: Shown; result: Result }

const read = (r: PluginOrderRow): Order => ({ ...r, usdc: BigInt(r.usdc), shown: JSON.parse(r.shown) as Shown, result: r.result ? JSON.parse(r.result) as Result : {} })

export function order(id: string): Order {
  const row = get<PluginOrderRow>('SELECT * FROM plugin_orders WHERE id = ?', id)
  return row ? read(row) : fail(404, 'no_order', 'We could not find this order.')
}

/** One that belongs to this wallet. Somebody else's looks like it does not exist. */
export function ownOrder(id: string, wallet: string): Order {
  const o = get<{ wallet: string }>('SELECT wallet FROM plugin_orders WHERE id = ?', id)
  return o?.wallet === wallet ? order(id) : fail(404, 'no_order', 'We could not find this order.')
}

/** At most one, because the database has a unique index on it. */
export function openOrder(wallet: string): Order | undefined {
  const row = get<PluginOrderRow>(`SELECT * FROM plugin_orders WHERE wallet = ? AND status IN ('quoted','swapping','paying','paid')`, wallet)
  return row && read(row)
}

type Patch = Partial<Pick<Order, 'status' | 'intent' | 'shown' | 'memo' | 'result' | 'error' | 'country' | 'deadline_at'>>

/** The only way to change an order. `fn` gets the row as it is now and says what to change, or null for nothing. */
export function change(id: string, fn: (now: Order) => Patch | null): Order {
  return tx(() => {
    const now = order(id)
    const patch = fn(now)
    if (!patch) return now
    const o = { ...now, ...patch, updated_at: Date.now() }
    run('UPDATE plugin_orders SET status = ?, intent = ?, shown = ?, memo = ?, result = ?, error = ?, country = ?, deadline_at = ?, updated_at = ? WHERE id = ?',
      o.status, o.intent, JSON.stringify(o.shown), o.memo, JSON.stringify(o.result), o.error, o.country, o.deadline_at, o.updated_at, id)
    return o
  })
}

export interface Offer { plugin: PluginId; gameId: string; spotId: string; wallet: string; mode: Exclude<PluginMode, 'off'>; country: string | null; shown: Shown; before?: Result['before'] }

function insert(o: Offer & { status?: Order['status']; memo?: string; deadline?: number; result?: Result }): string {
  const id = newId()
  const now = Date.now()
  run(`INSERT INTO plugin_orders(id, plugin, game_id, spot_id, wallet, mode, status, usdc, shown, memo, result, country, deadline_at, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id, o.plugin, o.gameId, o.spotId, o.wallet, o.mode, o.status ?? 'quoted', o.shown.pack.usdc, JSON.stringify(o.shown), o.memo ?? null,
    JSON.stringify(o.result ?? (o.before === undefined ? {} : { before: o.before })), o.country, o.deadline ?? null, now, now)
  return id
}

const samePack = (a: PackInfo, b: PackInfo) => JSON.stringify(a) === JSON.stringify(b)

/**
 * A new order, or the one this wallet already has. One that is past `quoted` is always
 * resumed, wherever it was started. Two tabs with the same offer share one order.
 */
export function startOrder(o: Offer): Order {
  return tx(() => {
    const open = openOrder(o.wallet)
    if (open && open.status !== 'quoted') return open
    if (open && open.plugin === o.plugin && open.game_id === o.gameId && open.spot_id === o.spotId && open.mode === o.mode && samePack(open.shown.pack, o.shown.pack)) {
      return change(open.id, () => ({ shown: o.shown, country: o.country, error: null }))
    }
    if (open) change(open.id, () => ({ status: 'closed', intent: null }))
    return order(insert(o))
  })
}

/** Price or odds moved: the old order closes and a new one shows the new numbers. Whoever still looks at the old ones cannot pay. */
export function replaceOrder(old: Order, pack: PackInfo): Order {
  return tx(() => {
    const now = order(old.id)
    if (now.status !== 'quoted') return now
    change(old.id, () => ({ status: 'closed', intent: null }))
    const id = insert({ plugin: old.plugin, gameId: old.game_id, spotId: old.spot_id, wallet: old.wallet, mode: old.mode, country: old.country, shown: { ...now.shown, pack, readAt: 0 } })
    change(old.id, (o) => ({ result: { ...o.result, next: id } }))
    return order(id)
  })
}

/** A payment that turned up after its order moved on gets a record of its own, outside the one-open-order rule, so it is watched to the end. */
export function watchLatePayment(o: Order, memo: string, deadline: number, signature: string | null) {
  if (get('SELECT 1 FROM plugin_orders WHERE memo = ?', memo)) return
  insert({ plugin: o.plugin, gameId: o.game_id, spotId: o.spot_id, wallet: o.wallet, mode: o.mode, country: o.country, shown: o.shown, status: 'refund_due', memo, deadline, result: { pay: { signature, at: Date.now() } } })
}

// ---- What the wallet signed ----------------------------------------------------
// One intent per prepared transaction. chain/foreign.ts makes them and keeps the
// signed bytes and the outcome. They are never deleted, so together they are the
// list of every transaction this site ever prepared for an order.

interface Attempt {
  // Written by the chain layer. A txid of null means nobody can know the id before the player has signed.
  order: string
  step: 'swap' | 'pay'
  transaction?: string
  signed?: string
  txid?: string | null
  final?: 'landed' | 'failed' | 'expired'
  // Written here.
  /** When its order started to wait for it. */
  acceptedAt?: number
  sentAt?: number
  checkedAt?: number
}
/** made is when the seller's two hours began. */
export interface PayAttempt extends Attempt { memo: string; made: number }
export interface SwapAttempt extends Attempt { requestId?: string; lastValidBlockHeight?: string | null; expiresAt?: number | null; hint?: string }
export type Kept<T extends Attempt = Attempt> = Omit<Intent, 'data'> & { data: T }

export function attempt<T extends Attempt = Attempt>(id: string | null): Kept<T> {
  const i = id ? getIntent(id) : undefined
  if (!i) throw new Error(`An order points at intent ${id}, which does not exist.`)
  return i as unknown as Kept<T>
}

/** Adds to an intent that is still open. The worker may have finished it a moment ago, and then nothing is left to add. */
export const note = (id: string, data: Partial<SwapAttempt>) => tx(() => { if (getIntent(id)?.status === 'open') extendIntent(id, { ...data }) })

/** Longer than any payment could still turn up. */
const LOOK_BACK = 3 * HOUR

/** Payments that were signed and never seen on the chain. One of the two sources could have been wrong about that. */
export function deadPayments(wallet?: string): Kept<PayAttempt>[] {
  const rows = all<{ id: string; wallet: string }>(
    `SELECT id, wallet FROM intents WHERE kind = ? AND status = 'open' AND created_at > ? AND json_extract(data, '$.final') = 'expired' AND json_extract(data, '$.signed') IS NOT NULL`,
    PLUGIN_INTENTS.pay, Date.now() - LOOK_BACK)
  return rows.filter((r) => wallet === undefined || r.wallet === wallet).map((r) => attempt<PayAttempt>(r.id))
}

/**
 * Prepared payments whose signature never came back, now that they can not arrive any more. Nearly
 * always the player closed the wallet. But a wallet can also send on its own when it was asked to sign.
 * The one that waited longest comes first, and no wallet gets more than two places, so nobody can fill the list.
 */
export const unansweredPayments = (): string[] => all<{ id: string }>(
  `SELECT id FROM (
     SELECT id, created_at, COALESCE(json_extract(data, '$.checkedAt'), 0) seen, ROW_NUMBER() OVER (PARTITION BY wallet ORDER BY COALESCE(json_extract(data, '$.checkedAt'), 0), created_at) place
     FROM intents WHERE kind = ? AND status = 'open' AND created_at BETWEEN ? AND ? AND json_extract(data, '$.final') IS NULL AND json_extract(data, '$.signed') IS NULL)
   WHERE place <= 2 ORDER BY seen, created_at LIMIT 20`, PLUGIN_INTENTS.pay, Date.now() - LOOK_BACK, Date.now() - 3 * MINUTE).map((r) => r.id)

/** Real payments this wallet was given and nobody has seen end. A wallet can send one on its own, so each of them may still be a purchase. */
export const givenPayments = (wallet: string, except = ''): { id: string; usdc: number }[] => all<{ id: string; usdc: number }>(
  `SELECT i.id, CAST(o.usdc AS INTEGER) usdc FROM intents i JOIN plugin_orders o ON o.id = json_extract(i.data, '$.order')
   WHERE i.wallet = ? AND i.kind = ? AND i.status = 'open' AND i.created_at > ? AND i.id != ? AND o.mode = 'live'
     AND json_extract(i.data, '$.transaction') IS NOT NULL AND json_extract(i.data, '$.final') IS NULL
     AND NOT EXISTS (SELECT 1 FROM plugin_orders p WHERE p.memo = json_extract(i.data, '$.memo'))`,
  wallet, PLUGIN_INTENTS.pay, Date.now() - LOOK_BACK, except)

/**
 * Payments that no order knows about, though they are signed or even arrived. This takes a crash
 * at the worst moment, or a wallet that sends on its own when it was only asked to sign.
 */
export const strayPayments = (): Kept<PayAttempt>[] => all<{ id: string }>(
  `SELECT i.id FROM intents i JOIN plugin_orders o ON o.id = json_extract(i.data, '$.order')
   WHERE i.kind = ? AND i.created_at > ? AND json_extract(i.data, '$.memo') IS NOT NULL
     AND (json_extract(i.data, '$.final') = 'landed' OR (o.status = 'quoted' AND json_extract(i.data, '$.signed') IS NOT NULL AND json_extract(i.data, '$.final') IS NULL AND i.status = 'open'))
     AND NOT EXISTS (SELECT 1 FROM plugin_orders p WHERE p.memo = json_extract(i.data, '$.memo'))`,
  PLUGIN_INTENTS.pay, Date.now() - LOOK_BACK).map((r) => attempt<PayAttempt>(r.id))

// ---- Rules ---------------------------------------------------------------------

export interface Today { packsLeft: number; usdcLeft: string }

/** What this wallet may still buy. Counts the last 24 hours, so midnight does not double the limit. */
export function today(wallet: string, mode: PluginMode): Today {
  const e = env()
  // deadline_at is the time of the payment plus the time to open it, and only a payment sets it.
  const used = get<{ n: number; usdc: number }>(
    `SELECT COUNT(*) n, COALESCE(SUM(CAST(usdc AS INTEGER)), 0) usdc FROM plugin_orders
     WHERE wallet = ? AND mode = ? AND status IN ('paying','paid','opened','refund_due') AND deadline_at > ?`, wallet, mode, Date.now() - DAY + OPEN_WITHIN)!
  const left = Math.round(e.PACK_USD_PER_DAY * 10 ** USDC_DECIMALS) - used.usdc
  return { packsLeft: Math.max(0, e.PACKS_PER_DAY - used.n), usdcLeft: String(Math.max(0, left)) }
}

/** When enough earlier packs are a day old for this one, in words. Empty when it never fits. */
function nextPack(o: Pick<Order, 'wallet' | 'mode' | 'usdc'>): string {
  const e = env()
  const paid = all<{ usdc: number; deadline_at: number }>(
    `SELECT CAST(usdc AS INTEGER) usdc, deadline_at FROM plugin_orders
     WHERE wallet = ? AND mode = ? AND status IN ('paying','paid','opened','refund_due') AND deadline_at > ? ORDER BY deadline_at`, o.wallet, o.mode, Date.now() - DAY + OPEN_WITHIN)
  let n = paid.length
  let room = Math.round(e.PACK_USD_PER_DAY * 10 ** USDC_DECIMALS) - paid.reduce((s, p) => s + p.usdc, 0)
  for (const p of paid) {
    n--
    room += p.usdc
    if (n >= e.PACKS_PER_DAY || room < Number(o.usdc)) continue
    const minutes = Math.max(1, Math.ceil((p.deadline_at - OPEN_WITHIN + DAY - Date.now()) / 60_000))
    const hours = Math.ceil(minutes / 60)
    return minutes < 60 ? ` The next one is possible in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.` : ` The next one is possible in about ${hours} ${hours === 1 ? 'hour' : 'hours'}.`
  }
  return ''
}

function overLimit(o: Pick<Order, 'wallet' | 'mode' | 'usdc'>): string | null {
  const t = today(o.wallet, o.mode)
  const e = env()
  if (t.packsLeft < 1) return `The limit is ${e.PACKS_PER_DAY} ${e.PACKS_PER_DAY === 1 ? 'pack' : 'packs'} in 24 hours. You have reached it.${nextPack(o)}`
  if (BigInt(t.usdcLeft) < o.usdc) return `The limit is ${e.PACK_USD_PER_DAY} USDC for packs in 24 hours. You have ${usdcText(BigInt(t.usdcLeft))} left, and this pack costs ${usdcText(o.usdc)}.${nextPack(o)}`
  return null
}
export function mustBeUnderLimit(o: Pick<Order, 'wallet' | 'mode' | 'usdc'>) {
  const why = overLimit(o)
  if (why) fail(409, 'limit', why)
}

/** Whether this payment fits under the limit even if every other one this wallet was given arrives. */
export function hasRoom(o: Pick<Order, 'wallet' | 'mode' | 'usdc'>, except?: string): boolean {
  if (o.mode !== 'live') return true
  const given = givenPayments(o.wallet, except)
  const t = today(o.wallet, o.mode)
  return given.length < t.packsLeft && BigInt(t.usdcLeft) - BigInt(given.reduce((s, g) => s + g.usdc, 0)) >= o.usdc
}
export const mustHaveRoom = (o: Parameters<typeof hasRoom>[0], except?: string) => void (hasRoom(o, except) || fail(409, 'still_open', STILL_OPEN))

/** What a player confirms before the first pack. It is stored word for word, so a new wording asks everybody again. */
export const AGE_WORDING = 'I am 18 or older.'
export const hasAgreed = (wallet: string, plugin: PluginId) => get('SELECT 1 FROM plugin_consents WHERE wallet = ? AND plugin = ? AND wording = ?', wallet, plugin, AGE_WORDING) !== undefined
export const agree = (wallet: string, plugin: PluginId, country: string | null) =>
  void run('INSERT OR IGNORE INTO plugin_consents(wallet, plugin, wording, country, created_at) VALUES(?,?,?,?,?)', wallet, plugin, AGE_WORDING, country, Date.now())

/** Play money and the test network are open to everybody. The link goes to the real site even from there. */
/** Whether somebody from here may buy a pack at all. Play money and test money are for everybody. */
export const soldIn = (mode: PluginMode, country: string | null) => mode === 'demo' || (mode === 'live' && env().CHAIN_MODE === 'devnet') || !countryBlocked(country)
export function mustBeInCountry(mode: PluginMode, country: string | null) {
  if (soldIn(mode, country)) return
  fail(403, 'country', country === null ? 'We cannot tell which country you are in, so card packs are not offered here.' : 'Card packs are not offered in your country.')
}

/** Price or odds are not what the player saw. Carries the order with the new numbers. */
export class NewOffer extends HttpError {
  constructor(readonly order: Order) { super(409, 'changed', 'The price or the odds changed. Look at the new numbers, then press again.') }
}

// ---- What the page gets ---------------------------------------------------------

/** Everything our page shows about an order. A game never gets any of it. */
export interface OrderView extends SpotOrder {
  /** The code of the pack, as in PackInfo. */
  packId: string
  /** False while this order has ended and the player has not seen how. */
  seen: boolean
  /** The player should read about this order before the next pack: it has just ended, or something is still missing. */
  news: boolean
  /** What the player has to confirm first, word for word. Null once that is done. */
  ask: string | null
  today: Today
  links: {
    /** Link mode, after the player confirmed: the pack on the official site. */
    pack: string | null
    card: string | null
    /** The fairness proof. It is complete about 6 minutes after opening. */
    proof: string | null
  }
}

/** Lamports that stay in the wallet for fees. */
export const SOL_KEPT = 10_000_000n
const amount = (v: number, digits: number) => v.toLocaleString('en-US', { maximumFractionDigits: digits })
export const usdcText = (v: bigint) => amount(Math.floor(Number(v) / 10 ** (USDC_DECIMALS - 2)) / 100, 2)
/** Rounded up, for amounts that are missing. */
const missing = (v: bigint, decimals: number, digits: number) => amount(Math.ceil(Number(v) / 10 ** (decimals - digits)) / 10 ** digits, digits)

export const missingSol = (v: bigint) => `You need ${missing(v, 9, 3)} more SOL. ${amount(Number(SOL_KEPT) / 1e9, 3)} SOL stays in your wallet for fees.`
export const missingUsdc = (v: bigint) => `You need ${missing(v, USDC_DECIMALS, 2)} more USDC in this wallet.`

function noteOf(o: Order): string | null {
  if (o.error) return o.error
  switch (o.status) {
    case 'quoted': {
      if (o.mode === 'link') return 'You buy this pack on the official site. It shows the current price and odds.'
      const limit = overLimit(o)
      if (limit) return limit
      const short = o.usdc - BigInt(o.shown.have.usdc)
      if (short <= 0n) return o.result.swap ? 'Your USDC is in your wallet.' : null
      if (!o.shown.swap) return missingUsdc(short)
      const sol = BigInt(o.shown.swap.solMax) + SOL_KEPT - BigInt(o.shown.have.sol)
      return sol > 0n ? missingSol(sol) : null
    }
    case 'swapping': return 'Still confirming the swap. You do not need to do anything.'
    case 'paying': return 'Still confirming. Do not pay again.'
    case 'paid': return Date.now() - (o.result.pay?.at ?? o.updated_at) < 60_000 ? 'Paid. Opening your pack.' : 'Paid, but not opened yet. We are watching this order. Do not pay again.'
    case 'refund_due': return 'Paid, but not opened. We are watching this order.'
    case 'refunded': return 'This pack was not opened. The seller sent your USDC back.'
    case 'opened':
      if (o.mode === 'demo') return 'Demo. Nothing was bought. This card does not exist.'
      if (!cardMissing(o)) return null
      return arrivalOver(o) ? 'We never saw this card in your wallet. Ask Collector Crypt about it.' : 'We do not see this card in your wallet yet. We keep checking.'
    case 'closed': return null
  }
}

/** The seller says it sent the card, and we looked and did not find it. Two minutes are normal. */
const cardMissing = (o: Order) => o.status === 'opened' && o.mode === 'live' && o.result.arrived === false && Date.now() - (o.result.openedAt ?? 0) >= 2 * MINUTE
/** How long we look for it. */
const ARRIVES_WITHIN = 7 * DAY
export const arrivalOver = (o: Order) => Date.now() - (o.result.openedAt ?? 0) > ARRIVES_WITHIN

/** An ending the player may have missed, because the page was closed or on another device. */
const NEWS_FOR = 7 * DAY
const unseen = (o: Order) => (o.status === 'opened' || o.status === 'refunded') && !o.result.seenAt && Date.now() - (o.result.openedAt ?? o.result.refund?.at ?? 0) < NEWS_FOR

export function view(o: Order): OrderView {
  const { id: packId, ...pack } = o.shown.pack
  const ask = hasAgreed(o.wallet, o.plugin) ? null : AGE_WORDING
  const card = o.result.card ?? null
  return {
    id: o.id, spotId: o.spot_id, mode: o.mode, status: o.status, packId, seen: !unseen(o), news: unseen(o) || o.status === 'refund_due' || (cardMissing(o) && !arrivalOver(o)), pack, have: o.shown.have,
    swap: o.status === 'quoted' ? o.shown.swap : null, card, note: noteOf(o), ask, today: today(o.wallet, o.mode),
    links: {
      pack: o.mode === 'link' && !ask ? LINKS.pack(o.shown.pack.id) : null,
      // Their site only knows the real cards.
      card: o.mode === 'live' && env().CHAIN_MODE === 'mainnet' && card?.mint ? LINKS.card(card.mint) : null,
      proof: o.mode === 'live' && card && o.memo ? LINKS.proof(o.memo) : null,
    },
  }
}

/** The wallet's latest orders, for a player who comes back. */
export const ordersOf = (wallet: string, limit = 20): Order[] =>
  all<PluginOrderRow>(`SELECT * FROM plugin_orders WHERE wallet = ? AND status != 'closed' ORDER BY created_at DESC LIMIT ?`, wallet, limit).map(read)

/** Orders that wait for something outside this site. Those that hold money come first, then cards that are still on their way. */
export const waitingOrders = (): Order[] => [
  ...all<PluginOrderRow>(`SELECT * FROM plugin_orders WHERE status IN ('swapping','paying','paid','refund_due') ORDER BY updated_at`),
  ...all<PluginOrderRow>(`SELECT * FROM plugin_orders WHERE status = 'opened' AND updated_at > ? AND mode = 'live' AND json_extract(result, '$.openedAt') > ? AND COALESCE(json_extract(result, '$.arrived'), 0) = 0 ORDER BY updated_at`, Date.now() - ARRIVES_WITHIN, Date.now() - ARRIVES_WITHIN),
].map(read)

/** USDC that orders of this wallet already count as sent back by one transaction. */
export const sentBackBy = (signature: string, wallet: string): bigint => all<{ usdc: string }>(
  `SELECT usdc FROM plugin_orders WHERE wallet = ? AND status = 'refunded' AND json_extract(result, '$.refund.signature') = ?`, wallet, signature).reduce((s, r) => s + BigInt(r.usdc), 0n)
