import type { OrderStatus, PackInfo, Signable } from '../../types'
import { chain, type ForeignRequest } from '../chain'
import { ChainError, closeIntent, getIntent } from '../chain/intents'
import { PLUGIN_INTENTS, STILL_OPEN } from '../chain/types'
import { tx, type GameRow } from '../db'
import { env } from '../env'
import { fail, HttpError, logError } from '../http'
import { hit, HOUR, MINUTE, oneAtATime, SECOND } from '../rate'
import { execute, swapOrder } from './jupiter'
import {
  arrivalOver, attempt, change, deadPayments, givenPayments, hasAgreed, hasRoom, missingSol, missingUsdc, mustBeInCountry, mustBeUnderLimit, mustHaveRoom, NewOffer, note, openOrder,
  order, replaceOrder, sentBackBy, SOL_KEPT, startOrder, strayPayments, tell, unansweredPayments, watchLatePayment, type Kept, type Order, type PayAttempt, type Shown, type SwapAttempt,
} from './orders'
import { generatePack, machine, NoAnswer, OPEN_WITHIN, openPack, packRecord, soldOut, submitPayment, type Opening, type PackRecord } from './packs'
import { drawCard, linkedPack, samplePack } from './sample'
import { pluginsOf, siteStates } from './settings'

// Opening a card pack, from the first look to the card.
//
//   quoted -> swapping -> quoted -> paying -> paid -> opened
//
// Three rules keep the player's money safe:
// 1. The wallet only signs. The order is locked first, then the signed bytes are
//    stored, then they are sent. So every payment belongs to an order.
// 2. An order accepts one payment. The next one is possible only when the chain
//    and the seller both say that the last one can never arrive.
// 3. advance() can run at any time, twice, or in two processes. It sends only
//    bytes that were signed already, and never asks for new money.
//
// Demo mode takes the same path. Only the seller and the money are pretend.

const PLUGIN = 'collector-crypt'
/** A second click gets the same transaction again, so it cannot become a second payment. */
const REUSE_WITHIN = 15 * SECOND
/** The same, when another payment is not possible yet. Later than this there is too little time left to sign it. */
const REUSE_ALONE = 45 * SECOND
/** A swap that nobody can say anything about does not block the wallet for longer than this. */
const SWAP_LOST_AFTER = 10 * MINUTE
/** How long an order waits for signed bytes that never came, because the server stopped at that moment. */
const LOST_AFTER = 30 * SECOND

type Step = 'swap' | 'pay'

export const mode = () => siteStates()[PLUGIN].mode

/** Play money is swapped in every game, because a demo player has no other way to get any. */
const swapsIn = (gameId: string) => {
  const { mode: now } = siteStates().jupiter
  return now === 'demo' || (now !== 'off' && pluginsOf(gameId).jupiter !== undefined)
}

/** A copy of a live database on a demo site must not touch real packs, and the other way round. */
const belongsHere = (o: Order) => o.mode !== 'link' && (o.mode === 'demo') === (env().CHAIN_MODE === 'demo')

// ---- Opening a spot --------------------------------------------------------------

/** A new order for this spot, or the one this wallet still has open. `pack` picks another allowed pack, for when the spot's own is sold out. */
export async function open(row: GameRow, wallet: string, spotId: string, country: string | null, pack?: string): Promise<Order> {
  // First of all, because no rule below may hide an order that money already went into.
  const running = openOrder(wallet)
  if (running && running.status !== 'quoted') return look(running.id)

  const now = mode()
  if (now === 'off') fail(409, 'no_plugin', 'Card packs are paused right now.')
  const spot = pluginsOf(row.id)[PLUGIN]?.spots.find((s) => s.id === spotId)
  if (!spot) fail(404, 'no_spot', 'There are no card packs here any more.')
  mustBeInCountry(now, country)
  const code = pack ?? spot.pack
  if (!env().PACKS_ALLOWED.includes(code)) fail(409, 'no_pack', 'This pack is not offered here. Pick another one.')

  const offer = { plugin: PLUGIN, gameId: row.id, spotId, wallet, mode: now, country } as const
  if (now === 'link') {
    const before = await chain().cards(wallet).then(({ cards, complete }) => ({ mints: cards.map((c) => c.mint), complete }), (e: unknown) => { logError('cards before a pack', e); return null })
    return startOrder({ ...offer, before, shown: { pack: linkedPack(code), have: { sol: '0', usdc: '0' }, swap: null, readAt: Date.now() } })
  }
  let info: PackInfo
  if (now === 'demo') info = samplePack(code)
  else {
    const m = await reach(() => machine(code, 5 * SECOND))
    if (m.soldOut) return soldOut()
    info = m.info
  }
  return startOrder({ ...offer, shown: { pack: info, ...(await funds(wallet, BigInt(info.usdc), swapsIn(row.id))) } })
}

/** What the wallet holds, and the swap that would cover the rest. */
async function funds(wallet: string, price: bigint, swaps: boolean): Promise<Omit<Shown, 'pack'>> {
  const have = await balances(wallet)
  const need = price - have.usdc
  // Two percent on top, because Jupiter's price is not exactly the average one.
  const swap = swaps && need > 0n ? { solMax: String(((await chain().estimateSwap(need)).solMax * 102n) / 100n), usdcMin: String(need) } : null
  return { have: { sol: String(have.sol), usdc: String(have.usdc) }, swap, readAt: Date.now() }
}

async function balances(wallet: string) {
  try {
    const [sol, usdc] = await Promise.all([chain().quoteBalance(wallet), chain().usdcBalance(wallet)])
    return { sol, usdc }
  } catch (e) {
    logError('balances for a pack', e)
    return fail(503, 'balance_unavailable', 'We could not read your balance. Nothing was sent. Try again in a moment.')
  }
}

/** For questions that change nothing: no answer means try again. */
async function reach<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (e) {
    if (!(e instanceof NoAnswer)) throw e
    logError('packs', e)
    return fail(503, 'no_answer', 'The other side did not answer. Nothing was sent. Try again in a moment.')
  }
}

// ---- Preparing a transaction --------------------------------------------------------

/** Everything that must hold before the wallet is asked, and again when the signed bytes come back. */
function mayPay(o: Order, country: string | null, step: Step) {
  if (o.status === 'swapping' || o.status === 'paying') fail(409, 'waiting', 'Still confirming. Do not pay again.')
  if (o.status === 'paid' || o.status === 'refund_due') fail(409, 'paid', 'This pack is already paid. Do not pay again.')
  if (o.status !== 'quoted') fail(409, 'closed', 'This order is closed. Nothing was sent. Open the pack spot again.')
  if (o.mode === 'link') fail(409, 'link_only', 'This pack is sold on the official site.')
  if (mode() !== o.mode) fail(409, 'no_plugin', 'Card packs are paused right now. Nothing was sent.')
  if (!pluginsOf(o.game_id)[PLUGIN]?.spots.some((s) => s.id === o.spot_id)) fail(409, 'no_spot', 'There are no card packs here any more. Nothing was sent.')
  if (step === 'swap' && !swapsIn(o.game_id)) {
    // The page still offers it. The next look shows how much USDC is missing instead.
    stale(o)
    fail(409, 'no_plugin', 'Swapping is paused right now. Nothing was sent.')
  }
  mustBeInCountry(o.mode, country)
  if (!hasAgreed(o.wallet, o.plugin)) fail(409, 'ask', 'Confirm your age first.')
  mustBeUnderLimit(o)
}

/**
 * The chain said that an old payment can never arrive. Before the next one the seller
 * has to say the same. No answer means wait.
 */
async function noLatePayment(wallet: string) {
  for (const i of deadPayments(wallet)) {
    const came = await turnedUp(i).catch((e: unknown) => {
      logError(`late payment ${i.id}`, e)
      return fail(503, 'unsure', 'We could not check your last payment. Do not pay again yet. Try again in a moment.')
    })
    if (came) fail(409, 'paid', 'Your last payment arrived after all. Do not pay again. We are opening that pack.')
  }
}

/** True when it is paid after all. Its order knows by then. */
async function turnedUp(i: Kept<PayAttempt>): Promise<boolean> {
  const { paid } = await packRecord(i.data.memo)
  note(i.id, { checkedAt: Date.now() })
  if (paid) markPaid(i.id)
  return paid
}

/** Every payment that has no order gets its order back. */
function adoptStrays() {
  for (const i of strayPayments()) {
    if (i.data.final === 'landed') markPaid(i.id)
    else change(i.data.order, (now) => (now.status === 'quoted' ? locked('pay', i) : null))
  }
}

export const prepare = (id: string, step: Step, country: string | null): Promise<Signable> => oneAtATime(`order:${id}`, async () => {
  adoptStrays()
  const o = order(id)
  if (o.status === 'closed' && o.result.next) throw new NewOffer(order(o.result.next))
  mayPay(o, country, step)
  const last = o.intent ? attempt(o.intent) : null
  const room = step === 'swap' || hasRoom(o)
  // The network would not let us see one with an unknown id arrive, so there is no other one next to it.
  const alone = step === 'pay' && !!last?.data.transaction && (!last.data.txid || !room)
  if (last?.kind === PLUGIN_INTENTS[step] && last.createdAt > Date.now() - (alone ? REUSE_ALONE : REUSE_WITHIN) && !tooLate(last)) return signable(last)
  if (!room) {
    // Those that can not arrive any more stop counting, and one that did arrive gets its order back.
    for (const { id: given } of givenPayments(o.wallet)) await maybe(`given payment ${given}`, () => chain().foreignState(given))
    adoptStrays()
    mayPay(order(id), country, step)
    mustHaveRoom(o)
  }
  if (o.mode === 'live') {
    await noLatePayment(o.wallet)
    // Money may only move for what the player saw, so this answer has to be fresh.
    const m = await reach(() => machine(o.shown.pack.id, 0))
    if (m.soldOut) return soldOut(kept(o))
    if (JSON.stringify(m.info) !== JSON.stringify(o.shown.pack)) throw new NewOffer(replaceOrder(o, m.info))
  }
  return step === 'swap' ? prepareSwap(o) : preparePayment(o)
})

const kept = (o: Order) => (o.result.swap ? ' Your USDC is in your wallet.' : '')
const tooLate = (i: Kept<SwapAttempt>) => Math.min(i.expiresAt, i.data.expiresAt ?? Infinity) <= Date.now()
const signable = (i: Kept): Signable => (i.data.transaction ? { kind: 'sign', base64: i.data.transaction, intent: i.id } : { kind: 'demo', intent: i.id })

/** The chain layer checks the transaction and keeps it. From then on only this one can be signed for this order. */
async function attach(o: Order, r: Pick<ForeignRequest, 'transaction' | 'promise'>, data: Partial<SwapAttempt & PayAttempt>): Promise<Signable> {
  const { step } = r.promise
  try {
    const { signable: s } = await chain().prepareForeign({ order: o.id, gameId: o.game_id, wallet: o.wallet, ...r })
    note(s.intent, data)
    change(o.id, (now) => (now.status === 'quoted' ? { intent: s.intent, error: null } : fail(409, 'waiting', 'This order is already on its way. Do not pay again.')))
    return s
  } catch (e) {
    if (!(e instanceof ChainError)) throw e
    // It knows of a payment this order has forgotten.
    if (step === 'pay' && (e.code === 'pending' || e.code === 'already_paid')) {
      adoptStrays()
      fail(409, 'waiting', 'Your last payment is still on its way. Do not pay again.')
    }
    if (e.code === 'already_swapped') stale(o)
    throw e
  }
}

function offerSwap(o: Order, swap: NonNullable<Shown['swap']>, have: Shown['have']): never {
  throw new NewOffer(change(o.id, (now) => (now.status === 'quoted' ? { shown: { ...now.shown, swap, have, readAt: Date.now() } } : null)))
}

async function prepareSwap(o: Order): Promise<Signable> {
  const have = await balances(o.wallet)
  const need = o.usdc - have.usdc
  if (need <= 0n || !swapsIn(o.game_id) || !o.shown.swap) {
    stale(o)
    return need <= 0n ? fail(409, 'no_swap_needed', 'You already have enough USDC. Nothing was swapped.') : fail(409, 'low_usdc', missingUsdc(need))
  }
  const promised = BigInt(o.shown.swap.solMax)
  if (have.sol < promised + SOL_KEPT) fail(409, 'low_sol', missingSol(promised + SOL_KEPT - have.sol))
  const nowHave = { sol: String(have.sol), usdc: String(have.usdc) }

  const e = await chain().estimateSwap(need)
  if (o.mode === 'demo') {
    if (e.solMax > promised) return offerSwap(o, { solMax: String((e.solMax * 102n) / 100n), usdcMin: String(need) }, nowHave)
    return attach(o, { transaction: null, promise: { step: 'swap', solIn: e.solIn, solMax: promised, usdcMin: need } }, {})
  }
  // Thrown away. It tells us before any SOL moves whether this wallet may buy packs at all.
  await reach(() => generatePack(o.wallet, o.shown.pack.id))
  // The market price comes from other sources, so a bad offer does not get through just because it is the only one.
  const most = (e.solIn * 105n) / 100n
  const ask = async (without?: string[]) => {
    const s = await reach(async () => swapOrder(o.wallet, need, e.solIn, most, without))
    return s.solMax > promised ? offerSwap(o, { solMax: String((s.solMax * 101n) / 100n), usdcMin: String(need) }, nowHave) : s
  }
  const keep = (s: Awaited<ReturnType<typeof swapOrder>>) => attach(o, { transaction: s.base64, promise: { step: 'swap', solIn: s.solIn, solMax: promised, usdcMin: need } },
    { requestId: s.requestId, lastValidBlockHeight: s.lastValidBlockHeight, expiresAt: s.expiresAt })
  const first = await ask()
  try {
    return await keep(first)
  } catch (e) {
    // This router does something we cannot check yet. Another one may be plainer.
    if (!(e instanceof ChainError) || e.code !== 'unknown' || !first.router) throw e
    return keep(await ask([first.router]))
  }
}

/** The balance on the page is not true any more. The next look reads it again. */
const stale = (o: Order) => change(o.id, (now) => (now.status === 'quoted' ? { shown: { ...now.shown, readAt: 0 } } : null))

async function preparePayment(o: Order): Promise<Signable> {
  const { usdc } = await balances(o.wallet)
  if (usdc < o.usdc) {
    stale(o)
    fail(409, 'low_usdc', missingUsdc(o.usdc - usdc))
  }
  const made = Date.now()
  if (o.mode === 'demo') return attach(o, { transaction: null, promise: { step: 'pay', usdc: o.usdc, memo: `demo:${o.id}` } }, { memo: `demo:${o.id}:${made}`, made })
  const p = await reach(() => generatePack(o.wallet, o.shown.pack.id, kept(o)))
  return attach(o, { transaction: p.base64, promise: { step: 'pay', usdc: o.usdc, memo: p.payMemo } }, { memo: p.memo, made })
}

// ---- After the wallet signed ----------------------------------------------------------

/** The order while one signed transaction is on its way. */
const locked = (step: Step, i: Kept) => (step === 'swap'
  ? { status: 'swapping' as const, intent: i.id, error: null }
  : { status: 'paying' as const, intent: i.id, error: null, memo: (i.data as PayAttempt).memo, deadline_at: (i.data as PayAttempt).made + OPEN_WITHIN })

/** Undoes that, for a transaction whose signature never got here. Nobody can have sent it. */
function unlock(id: string, intentId: string, error: string | null): Order {
  return change(id, (now) => {
    const { signed: bytes, final } = attempt(intentId).data
    if ((now.status !== 'swapping' && now.status !== 'paying') || now.intent !== intentId || bytes !== undefined || final !== undefined) return null
    return { status: 'quoted', memo: null, deadline_at: null, error }
  })
}

const tooSlow = () => fail(409, 'too_slow', 'That took too long, so nothing was sent. Press the button again.')

/**
 * Stores what the wallet signed and sends it. Once it is stored this never fails:
 * whatever happens next, the order says how it stands and the worker goes on with it.
 */
export async function signed(id: string, intentId: string, given: string, country: string | null): Promise<Order> {
  await oneAtATime(`order:${id}`, async () => {
    const o = order(id)
    const step = (['swap', 'pay'] as const).find((s) => PLUGIN_INTENTS[s] === getIntent(intentId)?.kind)
    const i = step && attempt(intentId)
    if (!step || i?.data.order !== id || i.wallet !== o.wallet) return fail(404, 'no_intent', 'We could not find this request. Nothing was sent. Press the button again.')
    // A second click, or the same answer sent twice.
    if (i.data.signed !== undefined || i.status === 'done') return
    if (i.data.final !== undefined) tooSlow()
    // Locked for this one already: the server stopped before it could store the signature, and the page tries again.
    const mine = o.intent === intentId && (o.status === 'swapping' || o.status === 'paying')
    if (!mine) {
      const check = (now: Order) => {
        mayPay(now, country, step)
        if (now.intent !== intentId) fail(409, 'replaced', 'This was prepared again in the meantime. Nothing was sent. Press the button again.')
        if (tooLate(i)) tooSlow()
        if (step === 'pay') mustHaveRoom(now, intentId)
      }
      check(o)
      if (step === 'pay' && o.mode === 'live') await noLatePayment(o.wallet)
      tx(() => {
        // Another tab or the worker may have been faster.
        check(order(id))
        note(intentId, { acceptedAt: Date.now() })
        change(id, () => ({ ...locked(step, i), country }))
      })
    }
    try {
      await chain().acceptForeign(intentId, given)
    } catch (e) {
      unlock(id, intentId, null)
      throw e
    }
    // If this process slept in between, the worker may have unlocked it.
    change(id, (now) => (now.status === 'quoted' ? locked(step, i) : null))
  })
  await patiently(id, advance(id))
  const now = order(id)
  // After a swap the page needs the new balance at once.
  return now.status === 'quoted' ? refresh(now) : now
}

/** The chain can take a minute. The page asks again on its own, so no request waits that long. */
function patiently(id: string, work: Promise<unknown>, ms = 8 * SECOND): Promise<void> {
  let timer: ReturnType<typeof setTimeout>
  return Promise.race([
    work.then(() => {}, (e: unknown) => tell(`order ${id}`, e)),
    new Promise<void>((resolve) => { timer = setTimeout(resolve, ms) }),
  ]).finally(() => clearTimeout(timer))
}

export const close = (id: string): Promise<Order> => oneAtATime(`order:${id}`, async () => change(id, (now) => (now.status === 'quoted' ? { status: 'closed', intent: null } : null)))

// ---- Moving an order forward --------------------------------------------------------------

/** Next bundles every route on its own, so this has to live outside the module. */
const holder = globalThis as unknown as { __coinopOrders?: Set<string> }
const working = (holder.__coinopOrders ??= new Set())

/** The order for the page. Moves it on when nobody else is doing that, at most once a second. */
export async function look(id: string): Promise<Order> {
  const o = order(id)
  if (o.status === 'closed' && o.result.next) return look(o.result.next)
  if (o.status === 'quoted') return refresh(o)
  if (!STEPS[o.status] || !belongsHere(o) || working.has(id) || hit(`order:${id}`, 1, SECOND) > 0) return o
  await patiently(id, advance(id))
  return order(id)
}

/** Balances and the swap estimate, at most five seconds old. */
async function refresh(o: Order): Promise<Order> {
  if (!belongsHere(o) || Date.now() - o.shown.readAt < 5 * SECOND) return o
  try {
    const f = await funds(o.wallet, o.usdc, swapsIn(o.game_id))
    // What the player reads and what they agree to must stay the same thing while the wallet is open.
    return change(o.id, (now) => (now.status === 'quoted' && now.shown.readAt === o.shown.readAt ? { shown: { ...now.shown, ...f, swap: f.swap && sameSwap(now.shown.swap, f.swap) } } : null))
  } catch (e) {
    tell(`balances for order ${o.id}`, e)
    return o
  }
}

/**
 * Small moves of the SOL price do not change the number on the page. It may also stay higher than our
 * estimate, because then it came from a real offer. It is only the most a swap may take.
 */
const sameSwap = (old: Shown['swap'], now: NonNullable<Shown['swap']>) => {
  const ratio = old && old.usdcMin === now.usdcMin ? Number(old.solMax) / Number(now.solMax) : 0
  return ratio > 0.99 && ratio < 1.1 ? old! : now
}

const STEPS: Partial<Record<OrderStatus, (o: Order) => Promise<Order>>> = { swapping: stepSwap, paying: stepPayment, paid: stepOpen, refund_due: stepWatch, opened: stepArrival }

/** Repeatable at any time and from any process. Never charges. */
export const advance = (id: string): Promise<Order> => oneAtATime(`order:${id}`, async () => {
  working.add(id)
  try {
    let o = order(id)
    if (!belongsHere(o)) return o
    for (;;) {
      const before = o.status
      const step = STEPS[before]
      if (!step) return o
      o = await step(o)
      if (o.status === before || o.status === 'refund_due') return o
    }
  } finally {
    working.delete(id)
  }
})

/** For calls whose answer may get lost. The next round looks again. */
async function maybe<T>(where: string, fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn()
  } catch (e) {
    tell(where, e)
    return null
  }
}

/** The order is locked, but the signature never got here. True: nothing was sent, so there is nothing to follow. */
const unsigned = (i: Kept) => i.data.signed === undefined && i.data.final === undefined
const giveBack = (o: Order, i: Kept) => (Date.now() - (i.data.acceptedAt ?? 0) < LOST_AFTER ? o : unlock(o.id, i.id, 'That did not reach us. Nothing was sent. Press the button again.'))

async function stepSwap(o: Order): Promise<Order> {
  const i = attempt<SwapAttempt>(o.intent)
  if (unsigned(i)) return giveBack(o, i)
  const { signed: bytes, final, sentAt = 0, acceptedAt = 0, requestId, lastValidBlockHeight = null } = i.data
  const now = Date.now()
  // The same signed swap again is how Jupiter tells what became of it. They answer that for two minutes.
  if (requestId && bytes && !final && now - sentAt >= 3 * SECOND && now - acceptedAt < 2 * MINUTE) {
    note(i.id, { sentAt: now })
    const hint = await maybe(`swap of order ${o.id}`, () => execute({ signed: bytes, requestId, lastValidBlockHeight }))
    if (hint) note(i.id, { hint })
  }
  const state = await chain().foreignState(i.id, attempt<SwapAttempt>(i.id).data.hint)
  if (state.status === 'landed' && o.result.swap?.intent !== i.id) {
    const swap = { intent: i.id, signature: o.mode === 'demo' ? null : state.signature, usdc: String(state.moved?.usdc ?? 0n), at: Date.now() }
    o = change(o.id, (fresh) => ({ result: { ...fresh.result, swap } }))
  }
  if (state.status === 'failed') return endSwap(o, i, 'failed')
  // Read after the outcome, so that a swap which is over is also in this balance.
  if ((await chain().usdcBalance(o.wallet)) >= o.usdc) return endSwap(o, i, 'enough')
  if (state.status === 'expired') return endSwap(o, i, 'expired')
  // It landed, but this node does not show the money yet. Offering another swap now would swap twice.
  if (state.status === 'landed' && Date.now() - o.result.swap!.at > MINUTE) return endSwap(o, i, 'enough')
  if (state.status === 'waiting' && now - acceptedAt > SWAP_LOST_AFTER) return endSwap(o, i, 'unknown')
  return order(o.id)
}

const SWAP_ENDS = {
  enough: null,
  failed: 'The swap did not go through. Only the network fee was taken.',
  expired: 'The swap did not go through. No SOL was swapped.',
  unknown: 'We could not find out what became of your swap. Look at your wallet, then open the pack spot again.',
}
function endSwap(o: Order, i: Kept, how: keyof typeof SWAP_ENDS): Order {
  const { hint } = attempt<SwapAttempt>(i.id).data
  return change(o.id, (now) => {
    if (now.status !== 'swapping' || now.intent !== i.id) return null
    // The money can be there before our own node knows the transaction that brought it.
    const swap = how === 'enough' && hint && now.result.swap?.intent !== i.id ? { intent: i.id, signature: hint, usdc: '0', at: Date.now() } : now.result.swap
    return {
      status: how === 'unknown' ? 'closed' : 'quoted', intent: null, shown: { ...now.shown, readAt: 0 }, result: { ...now.result, swap },
      error: how === 'failed' && o.mode === 'demo' ? SWAP_ENDS.expired : SWAP_ENDS[how],
    }
  })
}

async function stepPayment(o: Order): Promise<Order> {
  const i = attempt<PayAttempt>(o.intent)
  if (unsigned(i)) return giveBack(o, i)
  const { signed: bytes, final, memo } = i.data
  const send = async () => {
    if (!bytes || final) return
    note(i.id, { sentAt: Date.now() })
    await maybe(`payment of order ${o.id}`, () => shop(o).submit(bytes))
  }
  if (!i.data.sentAt) await send()
  const state = await maybe(`chain for order ${o.id}`, () => chain().foreignState(i.id))
  if (state?.status === 'landed') return markPaid(i.id)
  const record = await maybe(`record of order ${o.id}`, () => shop(o).record(memo))
  if (record?.paid) return markPaid(i.id)
  if (state?.status === 'failed') return endPayment(o, i, 'failed')
  // Both must say no. If one of them is silent, the order stays locked.
  if (state?.status === 'expired') return record ? endPayment(o, i, 'expired') : order(o.id)
  if (Date.now() - (attempt(i.id).data.sentAt ?? 0) >= 5 * SECOND) await send()
  return order(o.id)
}

function endPayment(o: Order, i: Kept, how: 'failed' | 'expired'): Order {
  return tx(() => {
    note(i.id, { checkedAt: Date.now() })
    return change(o.id, (now) => (now.status !== 'paying' || now.intent !== i.id ? null : {
      status: 'quoted', intent: null, memo: null, deadline_at: null, shown: { ...now.shown, readAt: 0 },
      error: `The payment did not go through. ${how === 'failed' ? 'Only the network fee was taken.' : 'Nothing was paid.'}${kept(now)}`,
    }))
  })
}

/**
 * This payment arrived. Whatever its order did in the meantime, the pack behind it gets opened:
 * on its own order if that is free, otherwise on a record of its own.
 */
function markPaid(intentId: string): Order {
  return tx(() => {
    const i = attempt<PayAttempt>(intentId)
    const { memo, txid } = i.data
    const o = order(i.data.order)
    if (o.memo === memo && o.status !== 'paying') return o
    if (i.status === 'open') closeIntent(i.id, txid ?? `paid:${i.id}`)
    const signature = o.mode === 'demo' ? null : txid ?? null
    const deadline = i.data.made + OPEN_WITHIN
    const free = (o.status === 'paying' && o.intent === i.id) || o.status === 'quoted' || (o.status === 'closed' && !o.memo)
    if (!free) {
      watchLatePayment(o, memo, deadline, signature)
      return o
    }
    return change(o.id, (now) => ({
      // A closed order may not take the place of the one this wallet has open now.
      status: o.status === 'closed' ? 'refund_due' : 'paid', intent: null, memo, deadline_at: deadline, error: null,
      result: { ...now.result, pay: { signature, at: Date.now() } },
    }))
  })
}

async function stepOpen(o: Order): Promise<Order> {
  const r = await maybe(`opening order ${o.id}`, () => shop(o).open(o))
  if (r?.state === 'opened') return markOpened(o, r)
  return change(o.id, (now) => {
    if (now.status !== 'paid') return null
    if (Date.now() >= now.deadline_at!) return { status: 'refund_due', error: null }
    if (r?.state === 'not_covered') return { error: 'Paid, but this pack is out of cards right now. We are watching this order. Do not pay again.' }
    return r && now.error ? { error: null } : null
  })
}

const markOpened = (o: Order, r: Extract<Opening, { state: 'opened' }>) => change(o.id, (now) =>
  now.status === 'paid' || now.status === 'refund_due' ? { status: 'opened', error: null, result: { ...now.result, card: r.card, cardSignature: r.signature, openedAt: Date.now(), checkedAt: Date.now() } } : null)

/**
 * The seller says which card it sent. That it reached the player only shows on the chain, so we look there:
 * often at first, then less, for a week. The player sees the card in the meantime.
 */
async function stepArrival(o: Order): Promise<Order> {
  const { arrived, card, cardSignature = null, openedAt = 0, checkedAt = 0 } = o.result
  if (o.mode !== 'live' || arrived || !card?.mint || arrivalOver(o)) return o
  const age = Date.now() - openedAt
  if (Date.now() - checkedAt < (age < 2 * MINUTE ? 5 * SECOND : Math.min(Math.max(age / 20, MINUTE), 6 * HOUR))) return o
  const mint = card.mint
  const there = await maybe(`card of order ${o.id}`, () => chain().gotCard(o.wallet, mint, cardSignature))
  return change(o.id, (now) => ({ result: { ...now.result, checkedAt: Date.now(), ...(there !== null && { arrived: there }) } }))
}

/** Paid, but outside the normal way. Looks often at first, then less, and never stops before the card or the money is there. */
async function stepWatch(o: Order): Promise<Order> {
  const late = Date.now() - o.deadline_at!
  const wait = late < 0 ? 5 * SECOND : Math.min(Math.max(late / 20, MINUTE), 6 * HOUR)
  if (Date.now() - (o.result.checkedAt ?? 0) < wait) return o
  change(o.id, (now) => ({ result: { ...now.result, checkedAt: Date.now() } }))
  const record = await maybe(`record of order ${o.id}`, () => shop(o).record(o.memo!))
  if (record?.refunded) {
    const signature = record.refundSignature
    const back = signature !== null && await maybe(`refund of order ${o.id}`, () => chain().received(o.wallet, signature))
    return change(o.id, (now) => {
      if (now.status !== 'refund_due') return null
      // One transaction can bring back several packs. Each of them needs its own part of the money.
      const enough = back && back.at !== null && back.at >= now.deadline_at! - OPEN_WITHIN && back.usdc >= now.usdc + sentBackBy(signature!, now.wallet)
      return enough ? { status: 'refunded', error: null, result: { ...now.result, refund: { signature, at: Date.now() } } } : { error: 'The seller says it sent your USDC back. We are checking.' }
    })
  }
  const r = record?.sent || late < 0 ? await maybe(`opening order ${o.id}`, () => shop(o).open(o)) : null
  return r?.state === 'opened' ? markOpened(o, r) : order(o.id)
}

// ---- The seller -------------------------------------------------------------------------------

interface Shop {
  submit(signed: string): Promise<void>
  record(memo: string): Promise<PackRecord>
  open(o: Order): Promise<Opening>
}
const REAL: Shop = { submit: submitPayment, record: packRecord, open: (o) => openPack(o.memo!) }
const DEMO: Shop = {
  submit: async () => {},
  record: async () => ({ paid: false, sent: false, refunded: false, refundSignature: null }),
  open: async (o) => ({ state: 'opened', card: drawCard(o.shown.pack.odds), signature: null }),
}
const shop = (o: Order) => (o.mode === 'demo' ? DEMO : REAL)

// ---- For the worker -------------------------------------------------------------------------

/** Payments without an order, and payments that were given up on. Those it checks again after 1, 2, 4 and more minutes, for three hours. */
export async function checkOldPayments(): Promise<void> {
  if (env().CHAIN_MODE === 'demo') return adoptStrays()
  // One look each, because after that the chain layer knows for good how it ended.
  for (const id of unansweredPayments()) {
    await maybe(`unanswered payment ${id}`, () => chain().foreignState(id))
    // Also after a failure, so that one we cannot read does not keep its place at the front.
    note(id, { checkedAt: Date.now() })
  }
  adoptStrays()
  for (const i of deadPayments()) {
    const { acceptedAt = i.createdAt, checkedAt = 0 } = i.data
    if (Date.now() - checkedAt < Math.max(MINUTE, (Date.now() - acceptedAt) / 2)) continue
    if (await maybe(`late payment ${i.id}`, () => turnedUp(i))) logError('late payment', `Order ${i.data.order}: a payment that seemed lost arrived. Its pack is being opened.`)
  }
}

// ---- Cards of the wallet (link mode) -----------------------------------------------------------

export interface WalletCard { mint: string; name: string; isNew: boolean }

/** The cards in the wallet, by name only. New means it was not there when this order started. complete is false when some kinds of cards cannot be listed here. */
export async function walletCards(o: Order): Promise<{ cards: WalletCard[]; complete: boolean }> {
  if (o.mode !== 'link') fail(409, 'live_only', 'This order shows its card by itself.')
  if (!hasAgreed(o.wallet, o.plugin)) fail(409, 'ask', 'Confirm your age first.')
  const before = o.result.before
  try {
    const { cards, complete } = await chain().cards(o.wallet)
    // A shorter list before would make old cards look new.
    const known = before?.complete === complete ? before.mints : null
    return { cards: cards.map((c) => ({ mint: c.mint, name: c.name, isNew: !!known && !known.includes(c.mint) })), complete }
  } catch (e) {
    if (e instanceof HttpError) throw e
    logError('cards of a wallet', e)
    return fail(503, 'cards_unavailable', 'We could not read your cards. Try again in a moment.')
  }
}
