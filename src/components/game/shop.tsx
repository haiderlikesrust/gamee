'use client'

import { Art } from '@/components/coin-in-game-parts'
import { Button, cx } from '@/components/ui'
import { coins, usd } from '@/lib/client'
import { serverNow } from '@/lib/clock'
import { describeWho } from '@/lib/rules'
import { EFFECTS, type EffectKey, type GameDetail, type Item, type PlayerState, type ShopItem, type Tier } from '@/lib/types'
import { CoinAmount, GoTo, SectionHead, TimeLeft } from './bits'
import { priceIn } from './prices'

/** How long an item lasts, and how many of it are left when it gets used up. */
export function lasts(item: Item, left: number): string {
  if (item.kind === 'consumable') return left > 0 ? `You have ${coins(left)} left. One is used up in your next run.` : 'Used up in your next run, win or lose.'
  return item.kind === 'cosmetic' ? 'Yours for good. Changes the look only.' : 'Yours for good.'
}

const effectOf = (i: Item) => EFFECTS[i.effect.key as EffectKey]?.label

export function ShopSection({ game, player, onBuy, narrow }: { game: GameDetail; player: PlayerState | null; onBuy: (item: ShopItem) => void; /** In a sheet: one below the other, and the sheet has the title. */ narrow?: boolean }) {
  const tier = player?.wallet ? player.tier : undefined
  const off = tier?.perks.discount ?? 0
  if (game.shop.length === 0) {
    return <SectionHead title="Nothing is for sale here">The creator has not set up a shop, so the whole game is free. If one opens, you pay in {game.symbol}.</SectionHead>
  }
  const offers = game.shop.map((item) => <Offer key={item.id} item={item} game={game} tier={tier} left={player?.inventory[item.id] ?? 0} onBuy={onBuy} narrow={narrow} />)
  if (narrow) return <ul className="-mb-2 divide-y divide-line">{offers}</ul>
  return (
    <section>
      <SectionHead title={`Pay with ${game.symbol}`}>
        Here or inside the game. What you spend goes to the treasury of the game, and nobody needs an item to finish a run.{off > 0 && ` As ${tier!.name} you pay ${off}% less.`}
      </SectionHead>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{offers}</ul>
    </section>
  )
}

function Offer({ item, game, tier, left, onBuy, narrow }: { item: ShopItem; game: GameDetail; tier: Tier | undefined; left: number; onBuy: (item: ShopItem) => void; narrow?: boolean }) {
  const owned = left > 0 && item.kind !== 'consumable'
  const price = priceIn(item, tier)
  const soon = item.until && item.until - serverNow() < 7 * 86_400_000 && !item.closed
  const facts = [
    item.left !== null && !item.closed && `${item.left.toLocaleString('en-US')} of ${item.stock!.toLocaleString('en-US')} left`,
    item.tier && `Only for ${describeWho({ tier: item.tier }, game)}`,
  ].filter(Boolean)
  return (
    <li className={cx('flex min-w-0 flex-col', narrow ? 'py-4 first:pt-0' : 'rounded-card bg-surface p-5')}>
      <div className="flex items-start gap-4">
        <Art of={item.effect.key} className="size-16 rounded-[18px] bg-sunken p-1.5 dark:bg-bg" />
        <div className="min-w-0">
          <h3 className="text-xl leading-tight [overflow-wrap:anywhere]">{item.name}</h3>
          <p className="mt-1 text-[15px] text-ink-2">{effectOf(item)}{item.kind === 'consumable' ? ' for one run' : item.kind === 'cosmetic' ? '' : ', for good'}</p>
        </div>
      </div>
      {item.description && <p className="mt-3 text-ink-2 [overflow-wrap:anywhere]">{item.description}</p>}
      <p className="num mb-4 mt-1.5 text-[15px] text-ink-3">{facts.join('. ')}{soon && <>{facts.length > 0 && '. '}Gone in <TimeLeft ts={item.until!} /></>}{left > 0 && !owned && `${facts.length || soon ? '. ' : ''}You have ${left}`}</p>
      <div className="mt-auto flex min-h-11 items-center justify-between gap-3">
        <span className="min-w-0">
          <CoinAmount logo={game.logo} amount={coins(price)} symbol={game.symbol} className="font-display text-lg" />
          {item.usd !== undefined && <span className="num block text-[13px] text-ink-3">Always {usd(item.usd)}</span>}
        </span>
        {owned ? <span className="text-[15px] font-semibold text-up">Yours</span>
          : item.closed ? <span className="text-right text-[15px] font-medium text-ink-2">{item.closed}</span>
          : <Button className="px-6!" aria-label={`Buy ${item.name}`} onClick={() => onBuy(item)}>{left > 0 ? 'Buy more' : 'Buy'}</Button>}
      </div>
    </li>
  )
}

/** For the overview: what the coin buys, in one row. */
export function ShopDigest({ game, player, onGo, className }: { game: GameDetail; player: PlayerState | null; onGo: () => void; className?: string }) {
  const items = game.shop.filter((i) => !i.closed).slice(0, 3)
  if (items.length === 0) return null
  return (
    <section className={className}>
      <SectionHead title={`What ${game.symbol} buys`} aside={<GoTo onClick={onGo}>{game.shop.length > items.length ? `All ${game.shop.length} items` : 'Open the shop'}</GoTo>} />
      <ul className="divide-y divide-line">
        {items.map((i) => (
          <li key={i.id} className="flex items-center gap-4 py-3 first:pt-0">
            <Art of={i.effect.key} className="size-12 rounded-[14px] bg-sunken p-1 dark:bg-surface" />
            <div className="min-w-0 flex-1"><h3 className="truncate text-lg leading-tight">{i.name}</h3><p className="truncate text-[15px] text-ink-2">{effectOf(i)}</p></div>
            <CoinAmount logo={game.logo} amount={coins(priceIn(i, player?.wallet ? player.tier : undefined))} className="font-display text-lg" />
          </li>
        ))}
      </ul>
    </section>
  )
}
