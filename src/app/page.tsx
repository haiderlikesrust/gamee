import Image from 'next/image'
import { CoinBox } from '@/components/coin-box'
import { CoinInGameTyped } from '@/components/coin-in-game'
import { GameList } from '@/components/game-card'
import { Page } from '@/components/shell'
import { ButtonLink } from '@/components/ui'
import { payoutsOn } from '@/lib/server/games'
import { FeeSplit } from './how/fee-split'

const ORDER = 'Launch your coin on Meteora, then describe the game. Your coin becomes the money in it, and trading fees pay an AI to build it.'

export default function Home() {
  return (
    <>
      <Page className="grid grid-cols-[minmax(0,1fr)_132px] items-center gap-x-4 pb-14 pt-4 sm:grid-cols-[minmax(0,1fr)_200px] lg:grid-cols-[minmax(0,1fr)_390px] lg:gap-x-16 lg:pb-9 lg:pt-1">
        <div>
          <h1 className="text-[44px] leading-[0.98] tracking-[-0.03em] sm:text-6xl lg:text-[76px]">Launch a coin.<br />Get a game.</h1>
          <p className="mt-4 hidden max-w-xl text-lg text-ink-2 sm:block">{ORDER}</p>
        </div>
        <Image src="/brand/hero-machine.png" alt="A white arcade machine with a yellow coin at its slot" width={847} height={1031} preload fetchPriority="high" sizes="(min-width: 1024px) 390px, (min-width: 640px) 200px, 132px" className="h-auto w-full lg:row-span-2" />
        <div className="col-span-2 mt-6 lg:col-span-1 lg:mt-6">
          <p className="mb-5 text-lg text-ink-2 sm:hidden">{ORDER}</p>
          <CoinBox />
        </div>
      </Page>

      <Page className="mt-6 sm:mt-10"><CoinInGameTyped payouts={payoutsOn()} /></Page>

      <Page className="mt-28"><GameList /></Page>

      <Page className="mt-28">
        <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-xl">
            <h2 className="text-3xl sm:text-4xl">Every trade pays for the game</h2>
            <p className="mt-3 text-lg text-ink-2">There is no launch fee and no subscription. A game is only built as far as its own coin has earned.</p>
          </div>
          <ButtonLink href="/how" className="self-start sm:self-auto">See how it works</ButtonLink>
        </div>
        <FeeSplit />
      </Page>
    </>
  )
}
