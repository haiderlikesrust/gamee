'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { Button, cx, Pill, Sheet, Spinner } from '@/components/ui'
import { useWallet, WalletCancelled } from '@/components/wallet'
import { ApiFailure, coins, errorText, sol, usd } from '@/lib/client'
import type { PackInfo, Spot, SpotOrder } from '@/lib/types'
import { CardReveal } from './card-reveal'
import { closeOrder, codeOf, consent, forgetOrder, handOver, isLocked, isTemporary, markSeen, offeredPacks, openOrder, orderFirst, otherPacks, ownedCards, prepare, readOrder, remember, remembered, type OwnedCard, type PackOrder } from './spot-api'
import { PackArt } from './spot-cards'

// The place where a player opens a card pack. Drawn by Coinop, never by the game,
// which only says which spot. Every number comes from the server.
//
// The rules for this screen: price, odds and the warning are read before the button.
// Closing is as big and as near as paying. No clock, no "again", nothing that says the
// player almost had something better.

/** Clicks meant for the game must not land on the button that pays. */
const ARM_MS = 700
/** Stays in the wallet for network fees. The server keeps to the same amount. */
const SOL_KEPT = 10_000_000n
const HONEST = 'You can get a card worth less than you pay. You never need this to finish the game.'

const dollars = (n: number) => `$${n.toLocaleString('en-US', { maximumFractionDigits: n < 10 ? 2 : 0 })}`
const percent = (n: number) => `${(n * 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}%`
/** USDC has as many decimals as our coins, so the same formatter fits. */
const money = (units: string | bigint, mode: PackOrder['mode']) => `${coins(units)} ${mode === 'demo' ? 'play USDC' : 'USDC'}`
const solText = (lamports: string | bigint, mode: PackOrder['mode']) => `${sol(lamports)} ${mode === 'demo' ? 'play SOL' : 'SOL'}`

/** How things stand, for the moment somebody closes. used: they went to the official site or looked at their cards. */
interface Now { order: PackOrder | null; sending: boolean; used: boolean; /** The card has been turned over in this visit. */ shown: boolean }
type Card = NonNullable<PackOrder['card']>

/** seen: they looked at their card. sealed: it is still in its pack. waiting: the order goes on. */
export type SpotEnd = 'seen' | 'sealed' | 'waiting' | 'closed'
/** How the visit ended, and the order it is about. Null when the player only looked. card: the one they turned over just now. */
export type SpotClosed = (end: SpotEnd, orderId: string | null, card?: Card) => void

export function SpotSheet({ slug, spot, resume = null, muted, onClose }: {
  slug: string
  /** Null while closed. */
  spot: Spot | null
  /** An order from an earlier visit to show instead of a new one. */
  resume?: string | null
  muted: boolean
  onClose: SpotClosed
}) {
  const now = useRef<Now>({ order: null, sending: false, used: false, shown: false })
  /** What was fullscreen before we had to leave it for a wallet window or a new tab. */
  const full = useRef<Element | null>(null)

  const close = () => {
    // The dialog reports a second time once it is really gone.
    if (!spot) return
    const { order, sending, used, shown } = now.current
    const back = full.current
    now.current = { order: null, sending: false, used: false, shown: false }
    full.current = null
    // Only works right after a click. Escape leaves the window as it is.
    if (back?.isConnected && !document.fullscreenElement) back.requestFullscreen({ navigationUI: 'hide' }).catch(() => { /* the browser said no, and the game still fits its window */ })
    if (order?.status === 'opened') return onClose(order.seen || shown ? 'seen' : 'sealed', order.id, shown && order.card ? order.card : undefined)
    if (sending || isLocked(order)) return onClose('waiting', order?.id ?? null)
    // An order in link mode knows which cards were in the wallet before, so it stays open.
    if (order?.mode === 'link') return onClose('closed', used ? order.id : null)
    // Closing the order also makes an approval that is still open in the wallet worthless.
    if (order?.status === 'quoted') closeOrder(order.id).catch(() => { /* a new order takes its place */ })
    onClose('closed', null)
  }

  return (
    // Our own words only. What the creator calls this place is shown in the game, never next to a price.
    <Sheet open={spot !== null} onClose={close} title="Card pack" wide calm>
      {spot && <Visit key={`${spot.id} ${resume}`} slug={slug} spot={spot} resume={resume} muted={muted} close={close} now={now} full={full} />}
    </Sheet>
  )
}

interface Refusal { code?: string; text: string }
interface Said { text: string; bad: boolean }

function Visit({ slug, spot, resume, muted, close, now, full }: {
  slug: string; spot: Spot; resume: string | null; muted: boolean; close: () => void
  now: { current: Now }
  full: { current: Element | null }
}) {
  const wallet = useWallet()
  const [order, setOrder] = useState<PackOrder | null>(null)
  const [refusal, setRefusal] = useState<Refusal | null>(null)
  const [said, setSaid] = useState<Said | null>(null)
  const [step, setStep] = useState<null | 'check' | 'wallet' | 'sending'>(null)
  /** The wallet signed, and the answer of our server got lost. Until it is found, nobody may pay again. */
  const [unsure, setUnsure] = useState(false)
  const [expired, setExpired] = useState(false)
  const session = expired ? null : wallet.session

  useEffect(() => { now.current = { ...now.current, order, sending: step === 'sending' || unsure } }, [now, order, step, unsure])

  const refuse = useCallback((e: unknown) => {
    if (e instanceof ApiFailure && e.status === 401) setExpired(true)
    else setRefusal({ code: codeOf(e), text: errorText(e) })
  }, [])

  /** pack: another one instead of the spot's own. past: the player has read about their earlier orders and wants to go on. */
  const start = useCallback(async ({ pack, past = false }: { pack?: string; past?: boolean } = {}) => {
    if (!session) return
    setRefusal(null)
    setSaid(null)
    try {
      // An order with money in it goes before a new one.
      const kept = pack || past ? null : resume ?? remembered(session)?.id
      const old = kept ? await readOrder(kept).catch((e: unknown) => { if (codeOf(e) === 'no_order') return null; throw e }) : null
      if (old && (isLocked(old) || ((old.status === 'opened' || old.status === 'refunded') && !old.seen))) return setOrder(old)
      if (kept) forgetOrder(kept)
      // They may have paid in another browser, or cleared this one.
      const first = pack || past ? null : await orderFirst()
      if (first) return setOrder(first)
      setOrder(await openOrder(slug, spot.id, pack))
    } catch (e) {
      refuse(e)
    }
  }, [session, resume, slug, spot.id, refuse])

  useEffect(() => { void start() }, [start])

  // A refund is read at once. A card counts as seen when it has been turned over.
  const news = order?.status === 'refunded' && !order.seen ? order.id : null
  useEffect(() => { if (news) { forgetOrder(news); markSeen(news) } }, [news])

  // ---- Watching an order that is on its way ------------------------------------------

  const id = order?.id
  const watching = isLocked(order) || unsure
  const slow = order?.status === 'refund_due'
  useEffect(() => {
    if (!id || !watching) return
    let timer: ReturnType<typeof setTimeout>
    let gone = false
    const began = Date.now()
    const look = async () => {
      try {
        const next = await readOrder(id)
        if (gone) return
        setOrder(next)
        if (unsure) {
          setUnsure(false)
          if (next.status === 'quoted') setSaid({ text: 'Your approval did not reach us, so nothing was sent. You can press the button again.', bad: true })
        }
      } catch (e) {
        // No answer says nothing about the order. Ask again.
        if (e instanceof ApiFailure && e.status === 401) setExpired(true)
      }
      if (!gone) timer = setTimeout(look, slow ? 15_000 : Date.now() - began < 60_000 ? 1500 : 5000)
    }
    timer = setTimeout(look, unsure ? 0 : 1200)
    return () => { gone = true; clearTimeout(timer) }
  }, [id, watching, slow, unsure])

  // ---- Presses -------------------------------------------------------------------------

  const reread = useCallback(async () => {
    if (!id) return
    try { setOrder(await readOrder(id)) } catch { /* the last known numbers stay, and the next press checks them again */ }
  }, [id])

  const here = useRef(true)
  useEffect(() => { here.current = true; return () => { here.current = false } }, [])

  const act = async (what: 'swap' | 'pay') => {
    if (!order || !session || step) return
    setSaid(null)
    setStep('check')
    let signed = false
    try {
      const signable = await prepare(order.id, what)
      // Closed in the meantime. A wallet window that opens now would come out of nowhere.
      if (!here.current) return
      // Wallet windows open behind a fullscreen page.
      if (signable.kind !== 'demo' && document.fullscreenElement) { full.current = document.fullscreenElement; await document.exitFullscreen() }
      if (what === 'pay') remember({ id: order.id, slug, spotId: spot.id, wallet: session })
      setStep('wallet')
      const tx = await wallet.sign(signable)
      // They closed the sheet and said yes in the wallet after that. Only our server sends anything, so this goes nowhere.
      if (!here.current) return forgetOrder(order.id)
      signed = true
      setStep('sending')
      setOrder(await handOver(order.id, signable.intent, tx))
    } catch (e) {
      if (e instanceof WalletCancelled) setSaid({ text: 'Nothing was sent.', bad: false })
      else if (signed && isTemporary(e)) setUnsure(true)
      else if (e instanceof ApiFailure && e.status === 401) setExpired(true)
      // Without a swap this pack can still be opened by somebody who has the USDC.
      else if (['sold_out', 'paused', 'country', 'no_spot'].includes(codeOf(e) ?? '') || (codeOf(e) === 'no_plugin' && what === 'pay')) refuse(e)
      else { setSaid({ text: errorText(e), bad: true }); await reread() }
    } finally {
      setStep(null)
    }
  }

  // ---- What to show ----------------------------------------------------------------------

  if (!session) return <SignIn expired={expired} onDone={() => setExpired(false)} close={close} />
  if (refusal?.code === 'sold_out' || refusal?.code === 'paused') return <SoldOut text={refusal.text} not={order?.packId ?? null} pick={(pack) => { setOrder(null); void start({ pack }) }} close={close} />
  if (refusal) {
    const final = ['country', 'no_plugin', 'no_spot', 'no_pack', 'limit'].includes(refusal.code ?? '')
    return (
      <Plain text={refusal.text} close={close} action={final ? undefined : <Button tone="ink" size="lg" className="w-full" onClick={() => void start()}>Try again</Button>}>
        {final && <p className="mt-2 text-[15px] text-ink-2">Everything else in the game works as before.</p>}
      </Plain>
    )
  }
  if (!order) return <p role="status" className="flex h-40 items-center justify-center gap-3 text-ink-2"><Spinner /> Getting the pack</p>
  if (order.ask) return <Ask wording={order.ask} onYes={async () => setOrder(await consent(order.id))} close={close} />
  if (order.mode === 'link') return <LinkOut order={order} onUse={() => { now.current.used = true; full.current ??= document.fullscreenElement }} close={close} />

  const goOn = <Button size="lg" className="w-full" onClick={() => { setOrder(null); void start({ past: true }) }}>See the pack at this spot</Button>
  const which = <>Order <span className="num select-all">{order.id}</span>, {money(order.pack.usdc, order.mode)}.</>
  // Seen before, and it is not in the wallet.
  if (order.status === 'opened' && order.seen) return <Plain text={order.note ?? 'You have seen this card.'} close={close} action={goOn}><p className="mt-2 text-[15px] text-ink-2">{order.card?.name}. {which}</p></Plain>
  if (order.status === 'paying' || order.status === 'paid' || order.status === 'opened') {
    return (
      <CardReveal card={order.status === 'opened' ? order.card : null} odds={order.pack.odds} muted={muted} onShown={() => { now.current.shown = true; forgetOrder(order.id); markSeen(order.id) }}
        below={
          <div className="text-center">
            <p role="status" className="flex items-center justify-center gap-3 font-semibold"><Spinner className="shrink-0" /> {order.note ?? 'One moment.'}</p>
            <p className="mt-1.5 text-[15px] text-ink-2">You can close this. We keep checking this order. Open this spot again to see how it stands.</p>
          </div>
        }
        details={<Details order={order} close={close} />} />
    )
  }
  if (order.status === 'refund_due' || order.status === 'refunded') {
    return (
      <Plain text={order.note ?? 'We are watching this order.'} close={close} action={goOn}>
        <p className="mt-2 text-[15px] text-ink-2">
          {order.status === 'refund_due' && 'Do not pay for this one again. You can close this and look again at any time. '}
          {which}
        </p>
      </Plain>
    )
  }
  if (order.status === 'closed') return <Plain text="This order was closed. Nothing was paid." close={close} action={<Button tone="ink" size="lg" className="w-full" onClick={() => { setOrder(null); void start() }}>Look at the pack again</Button>} />

  return <Quote key={`${order.id} ${order.pack.usdc}`} order={order} said={said} step={step} unsure={unsure} act={act} reread={reread} close={close} />
}

// ---- Before there is an order ---------------------------------------------------------------

/** Two buttons of the same size, one under the other. The way out is never smaller than the way in. */
function Buttons({ children, close, label = 'Close' }: { children?: ReactNode; close: () => void; label?: string }) {
  return <div className="mt-6 grid gap-2">{children}<Button size="lg" className="w-full" onClick={close}>{label}</Button></div>
}

function Plain({ text, children, action, close }: { text: string; children?: ReactNode; action?: ReactNode; close: () => void }) {
  return (
    <div>
      <p role="status" className="text-lg">{text}</p>
      {children}
      <Buttons close={close}>{action}</Buttons>
    </div>
  )
}

function SignIn({ expired, onDone, close }: { expired: boolean; onDone: () => void; close: () => void }) {
  const wallet = useWallet()
  const [error, setError] = useState<string | null>(null)
  return (
    <div>
      <p>{expired ? 'Your sign-in ran out. Sign in again to see this pack.' : 'Connect a wallet to see this pack, its price and its odds. Connecting costs nothing.'}</p>
      {error && <p role="alert" className="mt-3 text-[15px] text-down">{error}</p>}
      <Buttons close={close}>
        <Button tone="ink" size="lg" className="w-full" busy={wallet.connecting}
          onClick={() => { setError(null); wallet.signIn().then(onDone, (e: unknown) => { if (!(e instanceof WalletCancelled)) setError(errorText(e)) }) }}>
          {expired ? 'Sign in' : wallet.isDemo ? 'Use a demo wallet' : 'Connect wallet'}
        </Button>
      </Buttons>
    </div>
  )
}

function Ask({ wording, onYes, close }: { wording: string; onYes: () => Promise<void>; close: () => void }) {
  const [yes, setYes] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const go = async () => {
    setBusy(true)
    setError(null)
    try { await onYes() } catch (e) { setError(errorText(e)) } finally { setBusy(false) }
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (yes) void go() }}>
      <p>Card packs are for adults, because what is inside is down to chance.</p>
      <label className="mt-4 flex min-h-16 cursor-pointer items-center gap-4 rounded-[20px] bg-sunken px-5 py-4 text-[17px] font-semibold dark:bg-line/50">
        <input type="checkbox" checked={yes} onChange={(e) => setYes(e.target.checked)} className="size-6 shrink-0 accent-(--ink)" />
        {wording}
      </label>
      {error && <p role="alert" className="mt-3 text-[15px] text-down">{error}</p>}
      <Buttons close={close}><Button type="submit" tone="ink" size="lg" className="w-full" disabled={!yes} busy={busy}>Continue</Button></Buttons>
    </form>
  )
}

function SoldOut({ text, not, pick, close }: { text: string; not: string | null; pick: (pack: string) => void; close: () => void }) {
  const [packs, setPacks] = useState<PackInfo[] | null>(null)
  useEffect(() => { offeredPacks().then((all) => setPacks(otherPacks(all, not)), () => setPacks([])) }, [not])
  return (
    <div>
      <p role="status" className="text-lg">{text}</p>
      {packs === null ? <p className="mt-5 flex items-center gap-3 text-ink-2"><Spinner /> Looking for other packs</p>
        : packs.length > 0 && (
          <ul className="mt-5 space-y-2">
            {packs.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => pick(p.id)} className="flex min-h-16 w-full items-center justify-between gap-4 rounded-[20px] bg-sunken px-5 text-left font-semibold transition hover:bg-line dark:bg-line/50 dark:hover:bg-line">
                  <span className="min-w-0 truncate">{p.name}</span>
                  <span className="num shrink-0">{coins(p.usdc)} USDC</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      {packs?.length === 0 && <p className="mt-2 text-[15px] text-ink-2">There is no other pack right now.</p>}
      <Buttons close={close} />
    </div>
  )
}

// ---- Price, odds, buttons ----------------------------------------------------------------------

function Odds({ odds }: { odds: SpotOrder['pack']['odds'] }) {
  if (!odds.length) return null
  return (
    <table className="num mt-3 w-full text-[15px]">
      <caption className="sr-only">What can be inside, with the chance of each tier and what its cards are worth</caption>
      <thead>
        <tr className="text-[13px] text-ink-3 [&>th]:pb-1 [&>th]:font-normal"><th scope="col" className="text-left">Tier</th><th scope="col" className="text-right">Chance</th><th scope="col" className="text-right">Card is worth</th></tr>
      </thead>
      <tbody>
        {odds.map((o) => (
          <tr key={o.tier} className="border-t border-line [&>*]:py-1">
            <th scope="row" className="text-left font-semibold">{o.tier}</th>
            <td className="text-right font-semibold">{percent(o.chance)}</td>
            <td className="text-right">{dollars(o.from)} to {dollars(o.to)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const HALF = 'px-3! text-base!'
const DemoNote = () => <p className="mb-4 rounded-2xl bg-sunken px-4 py-2 text-[15px] dark:bg-line/50">Demo. Play money, invented cards.</p>
const Honest = () => <p className="mt-3 rounded-2xl bg-sunken px-4 py-3 text-[15px] font-medium dark:bg-line/50">{HONEST}</p>

function Quote({ order, said, step, unsure, act, reread, close }: {
  order: PackOrder; said: Said | null; step: null | 'check' | 'wallet' | 'sending'; unsure: boolean
  act: (what: 'swap' | 'pay') => Promise<void>; reread: () => Promise<void>; close: () => void
}) {
  const [armed, setArmed] = useState<'pay' | 'swap' | null>(null)
  const [checking, setChecking] = useState(false)

  const { mode, pack, have, swap, today } = order
  const price = BigInt(pack.usdc)
  const missing = price - BigInt(have.usdc)
  const overLimit = today.packsLeft < 1 || BigInt(today.usdcLeft) < price
  const swapping = order.status === 'swapping'
  const canSwap = missing > 0n && swap !== null && BigInt(have.sol) >= BigInt(swap.solMax) + SOL_KEPT
  const next = missing <= 0n ? 'pay' : 'swap'
  // Also when the swap is done, or a second click on it would pay for the pack.
  useEffect(() => { const t = setTimeout(() => setArmed(next), ARM_MS); return () => clearTimeout(t) }, [next])
  const busy = step !== null || swapping || unsure
  // The button that was pressed is gone after the swap. The keyboard goes to the news above the new one, not onto it.
  const news = useRef<HTMLParagraphElement>(null)
  useEffect(() => { if (armed === next && document.activeElement === document.body) news.current?.focus({ preventScroll: true }) }, [armed, next])
  // The server's own sentence about the order. A fresh answer to the last press goes before it.
  const note = unsure ? 'We lost the connection after you approved. Do not pay again. We are checking.' : said ?? order.note
  const text = typeof note === 'string' ? note : note?.text
  const bad = typeof note === 'object' && note !== null && note.bad

  const check = async () => { setChecking(true); await reread(); setChecking(false) }
  const waiting = step === 'wallet' && mode !== 'demo' ? 'Approve in wallet' : swapping || step === 'sending' || unsure ? 'Confirming' : step ? 'One moment' : null

  return (
    <div>
      {mode === 'demo' && <DemoNote />}
      <div className="sm:grid sm:grid-cols-[210px_1fr] sm:gap-6">
        <div className="hidden place-items-center self-stretch rounded-[24px] bg-sunken p-5 sm:grid dark:bg-line/40"><PackArt className="w-full" /></div>
        <div className="min-w-0">
          <div className="flex items-center gap-4">
            <PackArt className="w-14 shrink-0 sm:hidden" />
            <div className="min-w-0">
              <p className="text-[15px] text-ink-2">{pack.name}, {mode === 'demo' ? '1 card' : '1 card sent to your wallet'}</p>
              <p className="num font-display text-[28px] font-semibold leading-tight tracking-[-0.015em]">{money(price, mode)}</p>
            </div>
          </div>
          <Odds odds={pack.odds} />
          <Honest />
          <dl className="num mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 text-[15px]">
            <dt className="text-ink-2">You have</dt>
            <dd className="text-right">{money(have.usdc, mode)}, {solText(have.sol, mode)}</dd>
            <dt className="text-ink-2">Your limit</dt>
            <dd className="text-right">{today.packsLeft} more {today.packsLeft === 1 ? 'pack' : 'packs'}, {money(today.usdcLeft, mode)} in 24 hours</dd>
          </dl>

          {swap && canSwap && !overLimit && !swapping && (
            <p className="mt-3 text-[15px]">First swap up to {solText(swap.solMax, mode)} for the USDC you are missing. At least {money(swap.usdcMin, mode)} arrives. After that you decide about the pack.</p>
          )}
          <p ref={news} tabIndex={-1} role={bad ? 'alert' : 'status'} className={cx('text-[15px] font-medium outline-none [overflow-wrap:anywhere]', text && 'mt-3', bad && 'text-down')}>{text}</p>

          {/* Side by side, so that on a small screen one is never seen without the other. */}
          <div className="mt-5 grid auto-cols-fr grid-flow-col gap-2">
            <Button size="lg" className={HALF} onClick={close}>Close</Button>
            {overLimit ? null
              : next === 'swap' && !canSwap && !swapping ? <Button tone="ink" size="lg" className={HALF} busy={checking} onClick={check}>Check again</Button>
              : (
                <Button key={next} tone="ink" size="lg" className={HALF} busy={busy} disabled={armed !== next} onClick={() => act(next)}>
                  {waiting ?? (next === 'swap' ? 'Swap for USDC' : mode === 'demo' ? 'Open the pack' : `Open for ${coins(price)} USDC`)}
                </Button>
              )}
          </div>
          {mode === 'live' && <p className="mt-3 text-center text-[13px] text-ink-3">{next === 'swap' && swap ? 'Swap powered by Jupiter. Coinop takes no fee.' : 'Sold by Collector Crypt. Coinop takes no fee.'}</p>}
        </div>
      </div>
    </div>
  )
}

// ---- After the card is out ------------------------------------------------------------------------

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return <div className="min-w-0"><dt className="text-[13px] text-ink-3">{label}</dt><dd className="num truncate font-semibold">{children}</dd></div>
}

const OUT = 'inline-flex min-h-10 items-center font-semibold underline decoration-line decoration-2 underline-offset-4 hover:decoration-current'

function Details({ order, close }: { order: PackOrder; close: () => void }) {
  const card = order.card
  if (!card) return null
  return (
    <div>
      <h3 className={card.name.length > 26 ? 'text-xl' : 'text-[26px]'}>{card.name}</h3>
      {(order.note || order.mode === 'demo') && <p className="mt-1.5 text-[15px] text-ink-2">{order.note ?? 'Demo. Nothing was bought. This card does not exist.'}</p>}
      <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
        <Fact label="Tier">{card.tier}</Fact>
        <Fact label="Grade">{card.grade}</Fact>
        <Fact label={order.mode === 'demo' ? 'Pretend value' : 'Insured value'}>{usd(card.valueUsd)}</Fact>
        <Fact label={order.mode === 'demo' ? 'Pretend price' : 'You paid'}>{money(order.pack.usdc, order.mode)}</Fact>
      </dl>
      {(order.links.card || order.links.proof) && (
        <p className="mt-2 flex flex-wrap items-center gap-x-6 text-[15px]">
          {order.links.card && <a className={OUT} href={order.links.card} target="_blank" rel="noopener noreferrer">See the card</a>}
          {order.links.proof && <a className={OUT} href={order.links.proof} target="_blank" rel="noopener noreferrer">Check the draw</a>}
          {order.links.proof && <span className="text-[13px] text-ink-3">The proof is complete about 6 minutes after opening.</span>}
        </p>
      )}
      <Button tone="ink" size="lg" className="mt-5 w-full" onClick={close}>Back to the game</Button>
    </div>
  )
}

// ---- Link mode ------------------------------------------------------------------------------------------

function LinkOut({ order, onUse, close }: { order: PackOrder; onUse: () => void; close: () => void }) {
  const [found, setFound] = useState<{ cards: OwnedCard[]; complete: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const list = useRef<HTMLHeadingElement>(null)
  const show = async () => {
    onUse()
    setBusy(true)
    setError(null)
    try {
      const { cards, complete } = await ownedCards(order.id)
      // New ones first. That is what somebody who comes back is looking for.
      setFound({ cards: cards.sort((a, b) => Number(b.isNew) - Number(a.isNew)), complete })
      requestAnimationFrame(() => list.current?.focus({ preventScroll: true }))
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div>
      <p className="num text-lg font-semibold">{order.pack.name}, {coins(order.pack.usdc)} USDC</p>
      <p className="mt-1">{order.note ?? 'You buy this pack on the official site. It shows the current price and odds.'} It opens in a new tab, and your card goes to the wallet you use there.</p>
      <Honest />
      {found && <Cards {...found} title={list} />}
      {error && <p role="alert" className="mt-3 text-[15px] text-down">{error}</p>}
      <Buttons close={close} label={found ? 'Back to the game' : 'Close'}>
        {order.links.pack && (
          <a href={order.links.pack} target="_blank" rel="noopener noreferrer" onClick={onUse}
            className="flex h-14 items-center justify-center gap-2.5 rounded-[20px] bg-ink px-7 text-lg font-semibold text-bg transition hover:opacity-88">
            Go to collectorcrypt.com
            <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 11 11 5M6 5h5v5" /></svg>
          </a>
        )}
        <Button size="lg" className="w-full" busy={busy} onClick={show}>{found ? 'Look again' : 'Show my cards'}</Button>
      </Buttons>
    </div>
  )
}

function Cards({ cards, complete, title }: { cards: OwnedCard[]; complete: boolean; title: Ref<HTMLHeadingElement> }) {
  return (
    <section className="mt-5">
      <h3 ref={title} tabIndex={-1} className="text-lg outline-none">{cards.length ? `Your cards, ${cards.length}` : complete ? 'No cards yet' : 'No cards found'}</h3>
      {cards.length === 0 ? <p className="mt-1 text-[15px] text-ink-2">{complete ? 'There is no Collector Crypt card in this wallet. A new one can take a few minutes to show up.' : 'We could not find a card here. Some cards do not show up in this list. Look in your wallet or on the official site.'}</p> : (
        <ul className="mt-2 max-h-64 overflow-y-auto">
          {cards.map((c) => (
            <li key={c.mint} className="flex min-h-12 items-center justify-between gap-3 border-t border-line py-2 text-[15px]">
              <span className="min-w-0 [overflow-wrap:anywhere]">{c.name}</span>
              {c.isNew && <Pill tone="up">New in your wallet</Pill>}
            </li>
          ))}
        </ul>
      )}
      {cards.length > 0 && !complete && <p className="mt-2 text-[13px] text-ink-3">Some cards do not show up in this list. Look in your wallet or on the official site.</p>}
    </section>
  )
}
