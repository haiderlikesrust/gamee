'use client'

import { useEffect, useId, useSyncExternalStore, type ReactNode } from 'react'
import { amountOf, Art, GameScreen, perkLine, SAMPLE_GOODS, type Goods } from './coin-in-game-parts'
import { cx } from './ui'

// What a launched coin is for, said the same way everywhere: players earn it, spend it and hold it.
//   CoinInGame         the home page section
//   CoinInGameTyped    the same, following the name that is typed at the top
//   CoinInGameCard     next to the launch summary of the create page

/** Either part can be empty while somebody is still typing. */
export interface Coin { name: string; symbol: string }

/** The field at the top has the same name as its placeholder. */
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

export function CoinInGameTyped({ payouts, paused }: { payouts: boolean; paused: boolean }) {
  const coin = useTypedCoin()
  return <CoinInGame {...(coin ?? SAMPLE_COIN)} sample={!coin} payouts={payouts} paused={paused} />
}

export function CoinInGame({ name, symbol, sample, payouts, paused }: Coin & {
  /** Nobody chose this coin. The picture shows it, and the text only says "your coin". */
  sample?: boolean
  /** Whether prizes are paid on this site right now. */
  payouts: boolean
  /** They are, but they stand still for a while. */
  paused: boolean
}) {
  const id = useId()
  const ticker = sample ? '' : symbol
  const yours = ticker || 'your coin'
  const life = SAMPLE_GOODS.items[0]!, tier = SAMPLE_GOODS.tiers[1]!
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="max-w-3xl text-4xl sm:text-5xl">Your coin is the money in your game</h2>
      <p className="mb-8 mt-4 max-w-2xl text-lg text-ink-2">Players earn it by playing and pay with it. Every game is free to play without a wallet, and it must be possible to finish it without buying anything.</p>
      <div className="grid gap-x-12 gap-y-7 lg:grid-cols-[minmax(0,1fr)_330px]">
        <GameScreen name={name} symbol={symbol} sample={sample} payouts={payouts} paused={paused} />
        <ul className="grid content-start gap-x-8 gap-y-8 md:grid-cols-3 lg:grid-cols-1 lg:gap-y-10 lg:pt-11">
          <Fact title={payouts ? 'Players earn it' : 'Earning it is switched off'}>{payouts ? `Contests, events and rules pay ${yours}` : `Payouts are switched off on this site right now. When they are on, contests, events and rules pay ${yours}`} to people who play, from the game&apos;s treasury. You decide which of them your game has. Trading fills the treasury, so little trading pays little.</Fact>
          <Fact title="Players spend it">In the sample, an extra life costs {amountOf(life.price, ticker)}. What players spend goes to the game&apos;s treasury, not to you.</Fact>
          <Fact title="Players hold it">In the sample, {amountOf(tier.minHold, ticker)} in a wallet gives {perkLine(tier)}. Holding is enough. Coins spent in the shop no longer count.</Fact>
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
