'use client'

import { useEffect, useId, useSyncExternalStore } from 'react'
import { amountOf, Art, type Goods } from './coin-in-game-parts'
import { cx } from './ui'

// What a launched coin is for, said the same way everywhere: players earn it, spend it and hold it.
//   useShareCoin, useTypedCoin   the examples on the home page have the name that is typed at its top
//   CoinInGameCard               next to the launch summary of the create page

/** Either part can be empty while somebody is still typing. */
export interface Coin { name: string; symbol: string }

/** The field at the top has the same name as its placeholder. */
export const SAMPLE_COIN: Coin = { name: 'Lamp Oil', symbol: 'LAMP' }

// ---- The coin somebody is typing ---------------------------------------------
// The forms and the example sit apart on a page made on the server, so they share
// one small value instead of a provider around everything between them.

let typed: Coin | null = null
const listeners = new Set<() => void>()
const share = (next: Coin | null) => { typed = next; listeners.forEach((l) => l()) }
const listen = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

/** Call where the name is typed. null: nobody has typed here yet, so what stands in another field stays. It is forgotten again when the page is left. */
export function useShareCoin(name: string | null) {
  useEffect(() => { if (name !== null) share(name.trim() ? { name: name.trim(), symbol: '' } : null) }, [name])
  useEffect(() => () => share(null), [])
}

/** What is being typed, or null. Always null on the server, so the first render matches. */
export const useTypedCoin = (): Coin | null => useSyncExternalStore(listen, () => typed, () => null)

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
