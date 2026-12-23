'use client'

import { Button, Card, cx } from '@/components/ui'
import { coins } from '@/lib/client'
import { COIN_DECIMALS, type GameDetail, type Item, type PlayerState, type Tier } from '@/lib/types'

const COIN = 10n ** BigInt(COIN_DECIMALS)

/** What an item costs in this tier, in base units, for showing. The server works out what is really paid. */
const priceIn = (item: Item, tier: Tier | undefined) => (BigInt(item.price) * COIN * BigInt(100 - (tier?.perks.discount ?? 0)) + 99n) / 100n

/** How long an item lasts, and how many of it are left when it gets used up. */
export function lasts(item: Item, left: number): string {
  if (item.kind === 'consumable') return left > 0 ? `You have ${coins(left)} left. One is used up in your next run.` : 'Used up in your next run, win or lose.'
  return item.kind === 'cosmetic' ? 'Yours for good. Changes the look only.' : 'Yours for good.'
}

export function Shop({ game, player, onBuy }: { game: GameDetail; player: PlayerState | null; onBuy: (item: Item) => void }) {
  const tier = player?.wallet ? player.tier : undefined
  const off = tier?.perks.discount ?? 0
  return (
    <Card>
      {off > 0 && <p className="mb-6 text-[17px]">Prices are {off}% lower for you as {tier!.name}.</p>}
      <ul className={cx('grid gap-x-10 gap-y-7 sm:grid-cols-2', game.economy.items.length % 3 === 1 ? 'lg:grid-cols-4' : 'lg:grid-cols-3')}>
        {game.economy.items.map((item) => {
          const left = player?.inventory[item.id] ?? 0
          const owned = left > 0 && item.kind !== 'consumable'
          return (
            <li key={item.id} className="flex min-w-0 flex-col">
              <h3 className="text-lg [overflow-wrap:anywhere]">{item.name}</h3>
              {item.description && <p className="mt-1 text-[15px] text-ink-2 [overflow-wrap:anywhere]">{item.description}</p>}
              <p className="num mb-3 mt-1 text-[13px] text-ink-3">{lasts(item, left)}</p>
              <div className="mt-auto flex min-h-10 items-center justify-between gap-4">
                <span className="num min-w-0 truncate font-display text-[17px] font-semibold">{coins(priceIn(item, tier))} {game.symbol}</span>
                {owned ? <span className="text-sm font-semibold text-up">You own this</span>
                  : <Button size="sm" className="h-10!" aria-label={`Buy ${item.name}`} onClick={() => onBuy(item)}>Buy{left > 0 && ' more'}</Button>}
              </div>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
