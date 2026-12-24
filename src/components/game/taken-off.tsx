'use client'

import { Page } from '@/components/shell'
import { ButtonLink } from '@/components/ui'
import type { GameDetail } from '@/lib/types'
import { TradePanel } from './trade-panel'
import { usePlayer } from './use-player'

/** What is left of a game that the owner took off the site: why, and a way out for everybody who holds the coin. */
export function TakenOff({ game, why }: { game: GameDetail; why: string }) {
  const { account, refresh } = usePlayer(game.mint)
  return (
    <Page className="grid gap-10 pt-10 lg:grid-cols-[1fr_400px] lg:gap-16 lg:pt-16">
      <div>
        <h1 className="text-4xl text-balance">This game is no longer on this site</h1>
        <p className="mt-4 max-w-[60ch] text-lg text-pretty wrap-anywhere">{why}</p>
        <p className="mt-4 max-w-[60ch] text-pretty text-ink-2">The coin is on Solana, and nobody can take that away. If you hold it, you can sell it here at the price of the market. What you have won in the game is still paid.</p>
        <p className="mt-4 text-[15px] text-ink-2">Address of the coin: <span className="num break-all text-ink">{game.mint}</span></p>
        <ButtonLink href="/explore" tone="ink" className="mt-7">See other games</ButtonLink>
      </div>
      <TradePanel game={game} account={account} onDone={() => void refresh()} sellOnly />
    </Page>
  )
}
