'use client'

import Image from 'next/image'
import { useEffect, useRef, useState } from 'react'
import { coins } from '@/lib/client'
import { describePerks } from '@/lib/rules'
import { EFFECTS, type Economy, type Item, type Tier } from '@/lib/types'
import { Button, CoinMark, cx } from './ui'

export type Goods = Pick<Economy, 'items' | 'tiers'>

/**
 * The shop and tiers of the pretend game. Prices and amounts to hold are the planner's, and the
 * perks are never better, so nobody gets less than the sample showed. The first paid tier leaves
 * out the planner's 5% discount, which keeps the prices round.
 */
export const SAMPLE_GOODS: Goods = {
  items: [
    { id: 'spare-wick', name: 'Spare wick', description: 'An extra life for your next run.', price: 25_000, kind: 'consumable', effect: { key: 'lives', value: 1 } },
    { id: 'bright-flame', name: 'Bright flame', description: 'Your lamp does 25% more damage.', price: 450_000, kind: 'unlock', effect: { key: 'damage', value: 1.25 } },
    { id: 'moth-jacket', name: 'Moth jacket', description: 'A blue jacket for your character.', price: 750_000, kind: 'cosmetic', effect: { key: 'skin', value: 1 } },
  ],
  tiers: [
    { id: 'everyone', name: 'Everyone', minHold: 0, perks: { scoreMultiplier: 1, extraLives: 0, discount: 0, unlocks: [], items: [] } },
    { id: 'keeper', name: 'Keeper', minHold: 250_000, perks: { scoreMultiplier: 1.1, extraLives: 0, discount: 0, unlocks: [], items: [] } },
    { id: 'night-watch', name: 'Night watch', minHold: 2_500_000, perks: { scoreMultiplier: 1.25, extraLives: 1, discount: 10, unlocks: [], items: [] } },
  ],
}
/** Enough to buy one of everything, which costs the player their tier. */
const PRETEND_BALANCE = 1_300_000

/** What the rule of the pretend game pays for a boss, once a day. */
const BOSS_PAYS = 10_000

/** "25% more score, an extra life and 10% off in the shop". */
export const perkLine = (tier: Tier, items: Item[] = []) => describePerks(tier.perks, { economy: { items, tiers: [], groups: [] } })

/** How long an item lasts. Never "for good": a creator can still change or remove it. */
export const KIND: Record<Item['kind'], string> = { unlock: 'Bought once', consumable: 'One use', cosmetic: 'Looks only' }

/** An amount in a sentence. Without a ticker it is just coins. */
export const amountOf = (n: number, symbol: string) => `${coins(n)} ${symbol || 'coins'}`

/** What an item does, as a picture. "gold" is the crown that stands for tiers. */
export function Art({ of, className }: { of: string; className?: string }) {
  const known = of === 'gold' || Object.hasOwn(EFFECTS, of)
  return <Image src={`/game-assets/icons/${known ? of : 'empty'}.png`} alt="" width={112} height={112} className={cx('shrink-0', className)} />
}

/** An amount next to the coin itself. A ticker that does not fit moves under the number. */
export function Price({ amount, unit, className }: { amount: number; unit: string; className?: string }) {
  return (
    <span className={cx('num flex min-w-0 items-baseline gap-1.5 font-display font-semibold leading-tight', className)}>
      <CoinMark className="relative top-[0.22em] -mt-[0.3em] size-[1.15em] shrink-0" />
      <span className="flex min-w-0 flex-wrap gap-x-[0.28em]"><span>{coins(amount)}</span>{unit && <>{' '}<span className="max-w-full truncate">{unit}</span></>}</span>
    </span>
  )
}

/** Runs a number to its new value, so spending is something you see happen. */
function useRunning(to: number) {
  const [shown, setShown] = useState(to)
  const last = useRef(to)
  useEffect(() => {
    const from = last.current
    if (from === to) return
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
    const start = performance.now()
    let frame = requestAnimationFrame(function step(now) {
      const k = calm ? 1 : Math.min(1, Math.max(0, (now - start) / 600))
      last.current = k === 1 ? to : Math.round(from + (to - from) * (1 - (1 - k) ** 3))
      setShown(last.current)
      if (k < 1) frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [to])
  return shown
}

const { items, tiers } = SAMPLE_GOODS
const tierAt = (balance: number) => tiers.findLast((t) => balance >= t.minHold)!

/**
 * A pretend game: what a player earns in it, what they hold, and what that buys. Earning and buying work,
 * because watching the balance move explains it faster than text.
 */
export function GameScreen({ name, symbol, sample, payouts, paused }: {
  name: string
  /** Empty while somebody has typed a name but no ticker. Amounts then stand next to the coin alone. */
  symbol: string
  /** Nobody chose this coin, so the text does not mention it. */
  sample?: boolean
  /** False: nothing is paid on this site, so the sample does not pretend it is. */
  payouts: boolean
  /** Payouts stand still for a while, so no time is named. */
  paused: boolean
}) {
  const [bought, setBought] = useState<Record<string, number>>({})
  const [earned, setEarned] = useState(false)
  const [said, setSaid] = useState('')
  const shop = useRef<HTMLUListElement>(null)
  const left = items.reduce((sum, i) => sum - i.price * (bought[i.id] ?? 0), PRETEND_BALANCE + (earned ? BOSS_PAYS : 0))
  const shown = useRunning(left)
  const tier = tierAt(left)
  const long = symbol.length > 7

  const buy = (item: Item) => {
    const rest = left - item.price
    if (rest < 0) return setSaid(`You have ${amountOf(left, symbol)} left. ${item.name} costs ${amountOf(item.price, symbol)}.`)
    setBought((b) => ({ ...b, [item.id]: (b[item.id] ?? 0) + 1 }))
    setSaid([
      `${item.name} bought for ${amountOf(item.price, symbol)}. You have ${coins(rest)} left.`,
      Object.keys(bought).length === 0 && 'In a real game your wallet asks first.',
      tierAt(rest) !== tier && `That is too little to stay ${tier.name}.`,
    ].filter(Boolean).join(' '))
  }

  const beat = () => {
    setEarned(true)
    setSaid(`You earned ${amountOf(BOSS_PAYS, symbol)}. In a real game it is paid ${paused ? 'when payouts run again' : 'once a day or more often'}, and it can be less when the pot is small.`)
  }

  const reset = () => {
    setBought({})
    setEarned(false)
    setSaid('')
    // The reset button goes away, so the keyboard continues at the first item.
    shop.current?.querySelector('button')?.focus()
  }

  return (
    <div className="@container flex min-w-0 flex-col">
      <p className="mb-3 text-ink-2">{payouts ? 'Beat the boss, then spend what you earned' : 'Try the shop'}{!sample && symbol && ` in ${symbol}`}. These coins are pretend.</p>
      <div className="relative isolate flex min-h-[520px] flex-1 flex-col justify-between gap-8 overflow-hidden rounded-card p-3 @2xl:p-4">
        <Image src="/brand/shop-scene.webp" alt="" fill sizes="(min-width: 640px) 860px, 900px" className="-z-10 object-cover object-[64%_40%]" />
        {/* The name gives way first. Only when almost nothing of it is left does the balance move under it. */}
        <div className="flex flex-wrap items-start justify-between gap-2">
          <p className="flex min-h-11 min-w-0 max-w-max grow basis-28 items-center rounded-[22px] bg-surface px-4.5 font-display text-lg font-semibold"><span className="truncate">{name || 'Your game'}</span></p>
          <p className="flex max-w-full shrink-0 items-center gap-2.5 rounded-[22px] bg-surface py-2 pl-2.5 pr-4.5 @2xl:gap-3 @2xl:pl-3">
            <CoinMark className="size-8 shrink-0 @2xl:size-9" />
            <span className="min-w-0">
              <span className="block text-[13px] leading-tight text-ink-2">You have </span>
              <span className={cx('num block truncate font-display font-semibold leading-tight', long ? 'text-[15px] @2xl:text-[22px]' : 'text-lg @2xl:text-[22px]')}>{coins(shown)} {symbol}</span>
            </span>
            {tier !== tiers[0] && <span className="ml-2 shrink-0 text-[15px] text-ink-2 @max-2xl:hidden">{tier.name} tier</span>}
          </p>
        </div>
        {payouts && (
          // It stands under the giant in the picture.
          <div className="flex max-w-full items-center gap-3 self-end rounded-[22px] bg-surface py-2.5 pl-4 pr-2.5 max-@2xl:mt-24">
            <span className="min-w-0">
              <span className="block text-[13px] leading-tight text-ink-2">When a boss is beaten</span>
              <span className="mt-0.5 flex min-w-0 items-baseline gap-1.5 font-display text-[17px] font-semibold">up to <Price amount={BOSS_PAYS} unit={symbol} /></span>
            </span>
            <Button size="sm" tone="ink" aria-disabled={earned || undefined} className={cx('h-10! shrink-0', earned && 'cursor-default! bg-transparent! px-2! text-up!')} onClick={() => { if (!earned) beat() }}>{earned ? 'Earned today' : 'Beat it'}</Button>
          </div>
        )}
        <ul ref={shop} aria-label="Sample shop" className="grid gap-2 @2xl:grid-cols-3 @2xl:gap-3">
          {items.map((item) => {
            const count = bought[item.id] ?? 0
            const owned = count > 0 && item.kind !== 'consumable'
            return (
              <li key={item.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 rounded-[22px] bg-surface p-3 @2xl:gap-x-2.5 @2xl:gap-y-3.5 @2xl:p-4">
                <Art of={item.effect.key} className="size-14 @max-2xl:row-span-2 @2xl:size-12" />
                <div className="min-w-0 @2xl:col-span-2">
                  <h3 className="truncate text-[15px] leading-snug tracking-normal">{item.name}</h3>
                  <p className="num text-[13px] leading-snug text-ink-2">{count > 0 && !owned ? `You have ${count}` : KIND[item.kind]}</p>
                </div>
                <Price amount={item.price} unit={symbol} className={cx('@max-2xl:col-start-2 @2xl:col-span-2', long ? 'text-[15px] @3xl:text-base' : 'text-[17px] @3xl:text-lg')} />
                <Button size="sm" aria-disabled={owned || undefined} aria-label={owned ? `${item.name} is yours` : `Buy ${item.name} for ${symbol ? `${amountOf(item.price, symbol)}, pretend coins` : `${coins(item.price)} pretend coins`}`} onClick={() => { if (!owned) buy(item) }}
                  className={cx('h-10! @max-2xl:col-start-3 @max-2xl:row-span-2 @max-2xl:row-start-1', owned && 'cursor-default! bg-transparent! px-1! text-up!')}>
                  {owned ? 'Yours' : 'Buy'}
                </Button>
              </li>
            )
          })}
        </ul>
      </div>
      <div className={cx('flex items-center justify-between gap-4 px-1 text-[15px] lg:mt-2 lg:min-h-12', said && 'max-lg:mt-2')}>
        <p role="status" className="num">{said}</p>
        {said && <Button tone="ghost" size="sm" className="-mr-1 h-10!" onClick={reset}>Start again</Button>}
      </div>
    </div>
  )
}
