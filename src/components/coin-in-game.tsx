'use client'

import { useEffect, useId, useSyncExternalStore, type ReactNode } from 'react'
import { coins } from '@/lib/client'
import { COIN_DECIMALS, type Item, type Tier } from '@/lib/types'
import { amountOf, Art, GameScreen, KIND, perkLine, Price, SAMPLE_GOODS, type Goods } from './coin-in-game-parts'
import { cx } from './ui'

// What a launched coin is for, said the same way everywhere: players spend it, hold it and win it.
//   CoinInGame         the home page section
//   CoinInGameTyped    the same, following what is typed into the coin box
//   CoinInGameDetails  the longer version for How it works
//   CoinInGameCard     next to the launch summary of the create page
//   CoinUse            under the buy panel of a game

/** Either part can be empty while somebody is still typing. */
export interface Coin { name: string; symbol: string }

/** The coin box has the same name and ticker as its placeholders. */
export const SAMPLE_COIN: Coin = { name: 'Lamp Oil', symbol: 'LAMP' }

// ---- The coin somebody is typing ---------------------------------------------
// The form and the section sit apart on a page made on the server, so they share
// one small value instead of a provider around everything between them.

let typed: Coin | null = null
const listeners = new Set<() => void>()
const share = (next: Coin | null) => { typed = next; listeners.forEach((l) => l()) }
const listen = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

/** Call where the coin is typed. It is forgotten again when that form leaves the page. */
export function useShareCoin(name: string, symbol: string) {
  useEffect(() => share(name.trim() || symbol ? { name: name.trim(), symbol } : null), [name, symbol])
  useEffect(() => () => share(null), [])
}

/** What is being typed, or null. Always null on the server, so the first render matches. */
export const useTypedCoin = (): Coin | null => useSyncExternalStore(listen, () => typed, () => null)

// ---- Home page ---------------------------------------------------------------

export function CoinInGameTyped({ payouts }: { payouts: boolean }) {
  const coin = useTypedCoin()
  return <CoinInGame {...(coin ?? SAMPLE_COIN)} sample={!coin} payouts={payouts} />
}

export function CoinInGame({ name, symbol, sample, payouts }: Coin & {
  /** Nobody chose this coin. The picture shows it, and the text only says "your coin". */
  sample?: boolean
  /** Whether daily rewards are paid on this site right now. */
  payouts: boolean
}) {
  const id = useId()
  const ticker = sample ? '' : symbol
  const yours = ticker || 'your coin'
  const life = SAMPLE_GOODS.items[0]!, tier = SAMPLE_GOODS.tiers[1]!
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="max-w-3xl text-4xl sm:text-5xl">Your coin is the money in your game</h2>
      <p className="mb-8 mt-4 max-w-2xl text-lg text-ink-2">You set the prices, and players pay in your coin. Every game is free to play without a wallet, and it must be possible to finish it without buying anything.</p>
      <div className="grid gap-x-12 gap-y-7 lg:grid-cols-[minmax(0,1fr)_330px]">
        <GameScreen name={name} symbol={symbol} sample={sample} />
        <ul className="grid content-start gap-x-8 gap-y-8 md:grid-cols-3 lg:grid-cols-1 lg:gap-y-10 lg:pt-11">
          <Fact title="Players spend it">In the sample, an extra life costs {amountOf(life.price, ticker)}. What players spend goes to the game&apos;s treasury.</Fact>
          <Fact title="Players hold it">In the sample, {amountOf(tier.minHold, ticker)} in a wallet gives {perkLine(tier)}. Holding is enough. Coins spent in the shop no longer count.</Fact>
          <Fact title={winTitle(payouts)}>{payouts ? `The best scores of the day can win ${yours}` : `${PAYOUTS_OFF} When they are on, the best scores of the day can win ${yours}`} from the game&apos;s treasury. The creator sets how much a winner must still hold.</Fact>
        </ul>
      </div>
    </section>
  )
}

function Fact({ title, children }: { title: string; children: ReactNode }) {
  return (
    <li>
      <h3 className="text-2xl">{title}</h3>
      <p className="num mt-2 text-[17px] text-ink-2 [overflow-wrap:anywhere] lg:text-lg">{children}</p>
    </li>
  )
}

/** With payouts off, the first thing said about winning is that it is off. */
const winTitle = (payouts: boolean) => (payouts ? 'Players win it' : 'Winning it is switched off')
const PAYOUTS_OFF = 'Payouts are switched off on this site right now.'

// ---- How it works --------------------------------------------------------------

interface Row { name: string; value: ReactNode; text: string }

const ITEMS: Row[] = SAMPLE_GOODS.items.map((i) => ({ name: i.name, value: <Price amount={i.price} unit="coins" />, text: `${KIND[i.kind]}. ${i.description}` }))
const PRIZES: Row[] = [
  { name: 'Paid each day', value: 'Up to 10%', text: 'Of the treasury, paid in the coin' },
  { name: 'Winners each day', value: '1 to 50', text: 'First place gets the most' },
  { name: 'Coins to hold', value: 'Creator decides', text: 'A winner must still have them at payout' },
]
const tierRow = (t: Tier): Row => ({ name: t.name, value: t.minHold ? <Price amount={t.minHold} unit="coins" /> : 'No coins needed', text: perkLine(t) || 'The full game' })

export function CoinInGameDetails({ payouts, tiers = SAMPLE_GOODS.tiers }: { payouts: boolean; tiers?: Tier[] }) {
  const id = useId()
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="text-3xl sm:text-4xl">The coin is the money in the game</h2>
      <p className="mt-3 max-w-2xl text-lg text-ink-2">Points in a run are a score, and they are separate from the coin. After launch the creator can change prices, items and tiers. The AI cannot.</p>
      <div className="mt-10 grid gap-x-10 gap-y-12 lg:grid-cols-3">
        <Detail title="Players spend it" label="Example items" rows={ITEMS}>The creator sets every price. The player approves each purchase in their wallet, and the coins go to that game&apos;s treasury. It must be possible to finish a run without buying anything. Once somebody owns an item, the creator cannot remove it or make it weaker.</Detail>
        <Detail title="Players hold it" label="Example tiers" rows={tiers.map(tierRow)}>A wallet with enough coins gets a tier with perks. Coinop reads the balance when somebody plays, and nothing is locked. The tier drops when the balance does, whether the coins were sold or spent in the shop.</Detail>
        <Detail title={winTitle(payouts)} label="Reward rules" rows={PRIZES}>{payouts ? 'Each day' : `${PAYOUTS_OFF} When they are on,`} the best scores share part of the treasury. The creator can switch this off for their game, and cannot win from it.</Detail>
      </div>
    </section>
  )
}

function Detail({ title, label, rows, children }: { title: string; label: string; rows: Row[]; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-x-10 gap-y-6 md:max-lg:grid md:max-lg:grid-cols-2">
      <div>
        <h3 className="text-2xl">{title}</h3>
        <p className="mt-2 max-w-[58ch] text-[17px] text-ink-2">{children}</p>
      </div>
      <div className="mt-auto rounded-card bg-surface p-5 sm:p-6">
        <h4 className="mb-4 text-sm font-semibold text-ink-3">{label}</h4>
        <dl className="space-y-4">
          {rows.map((r) => (
            <div key={r.name} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4">
              <dt className="truncate font-display text-[17px] font-semibold">{r.name}</dt>
              <dd className="num font-display text-[17px] font-semibold">{r.value}</dd>
              <dd className="col-span-2 text-[15px] text-ink-2">{r.text}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  )
}

// ---- Create page -----------------------------------------------------------------

/** What the coin does in this game, as a title. Only calls it money when something is for sale. */
const roleOf = (coin: string, place: string, { items, tiers }: Goods) =>
  items.length > 0 ? `${coin} is the money in ${place}` : tiers.length > 1 ? `Holding ${coin} gives a tier in ${place}` : null

/** What a creator is about to launch, seen from inside the game. It reads a form that is still being filled in. */
export function CoinInGameCard({ name, symbol, economy, className }: Coin & { economy: Goods; className?: string }) {
  const id = useId()
  const place = name.trim() || 'your game'
  const items = economy.items.slice(0, 2)
  const more = economy.items.length - items.length
  const tier = economy.tiers[1]
  // An empty number field is NaN.
  const amount = (n: number, before = '') => (n > 0 ? before + amountOf(n, symbol) : 'No amount yet')
  const role = roleOf(symbol || 'your coin', place, economy) ?? `${place} has no shop or tiers`
  return (
    <section aria-labelledby={id} className={cx('rounded-card bg-surface p-5 sm:p-6', className)}>
      <h2 id={id} className="text-xl [overflow-wrap:anywhere]">{role.charAt(0).toUpperCase() + role.slice(1)}</h2>
      {(items.length > 0 || tier) && (
        <dl className="num mt-4 space-y-2.5 text-[15px]">
          {items.map((i) => <Priced key={i.id} art={i.effect.key} label={i.name || 'Item without a name'} value={amount(i.price)} />)}
          {tier && <Priced art="gold" label={`${tier.name || 'First'} tier`} value={amount(tier.minHold, 'Hold ')} />}
        </dl>
      )}
      {more > 0 && <p className="mt-3 text-sm text-ink-2">The shop has {more} more.</p>}
      {items.length === 0 && <p className="mt-3 text-sm text-ink-2">{tier ? 'Nothing is for sale. You can add items now or after launch.' : 'Add an item or a tier to give the coin a use in the game.'}</p>}
    </section>
  )
}

/** Name and amount on one line, or under each other when they do not fit. */
function Priced({ art, label, value }: { art: string; label: string; value: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3">
      <dt className="flex min-w-0 max-w-full items-center gap-2.5 text-ink-2"><Art of={art} className="size-8" /><span className="min-w-0 [overflow-wrap:anywhere]">{label}</span></dt>
      <dd className="ml-auto min-w-0 text-right font-semibold [overflow-wrap:anywhere]">{value}</dd>
    </div>
  )
}

// ---- Game page ---------------------------------------------------------------------

/** What an item costs in this tier, in base units and rounded up, like the shop and the server do. */
const priceIn = (item: Item, tier: Tier | undefined) => (BigInt(item.price) * 10n ** BigInt(COIN_DECIMALS) * BigInt(100 - (tier?.perks.discount ?? 0)) + 99n) / 100n

/** What the coin does here, for somebody about to buy it. The page needs elements with the ids "shop" and "tiers". */
export function CoinUse({ symbol, economy, tier, onGo, className }: {
  symbol: string
  economy: Goods
  /** The tier of the connected wallet, so the lowest price is the one the shop shows. */
  tier?: Tier
  /** Called just before the jump, for a page that keeps those parts behind a tab. */
  onGo?: () => void
  className?: string
}) {
  const id = useId()
  const cheapest = economy.items.toSorted((a, b) => a.price - b.price)[0]
  const first = economy.tiers[1]
  const links = [
    ...(cheapest ? [{ part: 'shop', title: 'Spend in the shop', from: coins(priceIn(cheapest, tier)) }] : []),
    ...(first ? [{ part: 'tiers', title: 'Hold for a tier', from: coins(first.minHold) }] : []),
  ]
  return (
    <section aria-labelledby={id} className={cx('rounded-card bg-surface p-5 sm:p-6', className)}>
      <h2 id={id} className="text-lg leading-snug tracking-normal">{roleOf(symbol, 'this game', economy) ?? 'This game has no shop or tiers right now'}</h2>
      {links.length > 0 && (
        <ul className="-mx-2 -mb-2 mt-1">
          {links.map((l) => (
            <li key={l.part}>
              <a href={`#${l.part}`} onClick={onGo} className="flex min-h-11 items-center gap-3 rounded-xl px-2 py-1.5 text-[15px] transition hover:bg-sunken dark:hover:bg-line/60">
                <span className="shrink-0 font-semibold">{l.title}</span>
                <span className="num ml-auto min-w-0 text-right text-ink-2 [overflow-wrap:anywhere]">From {l.from} {symbol}</span>
                {/* On a phone those parts are in another tab, on a wide screen they are further down. */}
                <svg viewBox="0 0 16 16" className="size-4 shrink-0 text-ink-3 max-lg:-rotate-90" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M8 3.5v9m4-4-4 4-4-4" /></svg>
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
