import { CoinInGameTyped } from '@/components/coin-in-game'
import { Front } from '@/components/home/front'
import { Games } from '@/components/home/games'
import { LaunchLine } from '@/components/home/launch-line'
import { StartGames } from '@/components/home/start-games'
import { PayoutsPaused } from '@/components/game/bits'
import { FeeBar } from '@/components/money-flow'
import { RuleTeaser } from '@/components/rule-sentence'
import { Page } from '@/components/shell'
import { ButtonLink } from '@/components/ui'
import { featured, justLaunched, kinds, lately } from '@/lib/server/activity'
import { roomsAt } from '@/lib/server/env'
import { tradeFees } from '@/lib/server/fees'
import { listGames, liveCards } from '@/lib/server/explore'
import { payoutsOn, payoutsPaused } from '@/lib/server/games'
import { ideasToday, PLACES, stage, worthTelling } from '@/lib/server/home'
import { starters } from '@/lib/server/starters'

export default async function Home() {
  const payouts = payoutsOn(), paused = payoutsPaused()
  const starts = starters(), top = featured(PLACES), total = liveCards().length, news = await lately()
  /** Not enough coins for the stage, so games to start from fill it and stand under the coins as well. */
  const few = top.length < PLACES
  return (
    <>
      <Page className="pb-7 pt-3 sm:pb-8 lg:pt-4">
        <div className="grid items-end gap-x-12 gap-y-6 lg:grid-cols-[minmax(0,1fr)_400px] xl:grid-cols-[minmax(0,1fr)_minmax(0,520px)]">
          <h1 className="text-[clamp(33px,9.4vw,60px)] leading-[0.98] tracking-[-0.03em] lg:text-[50px] xl:text-[68px]">Launch a game.<br />{payouts ? 'Players earn its coin.' : 'Its coin is the money.'}</h1>
          <div>
            <p className="mb-4 text-lg text-ink-2">Any kind of game, built by an AI from your words. The money in it is a real crypto coin of its own. {payouts ? 'Trading fees pay for what players earn and what the AI builds.' : 'Players cannot earn it yet, because payouts are switched off on this site right now.'}</p>
            <LaunchLine />
          </div>
        </div>
      </Page>

      {paused && <Page className="pb-7"><PayoutsPaused on /></Page>}
      <Front {...stage(top, starts)} ideas={ideasToday(starts)} news={worthTelling(news.latest) ? news : null} />
      {total > 0 && <Page className="mt-24 sm:mt-28"><Games fresh={few ? listGames({ sort: 'new', limit: PLACES }) : justLaunched(top)} kinds={kinds()} total={total} few={few} /></Page>}
      {few && <Page className="mt-24 sm:mt-28"><StartGames games={starts} alone={!total} /></Page>}

      <Page className="mt-28 sm:mt-36">
        <h2 className="text-4xl sm:text-5xl">Your game, your rules</h2>
        <p className="mt-4 max-w-2xl text-lg text-ink-2">Say what happens and who gets what. Tap any part of this rule to change it.</p>
        <div className="mt-8 rounded-[36px] bg-surface p-6 sm:p-10 lg:p-12"><RuleTeaser /></div>
        <div className="mt-6 flex flex-col gap-5 px-1 lg:flex-row lg:items-center lg:justify-between">
          <p className="max-w-3xl text-lg text-ink-2">You also decide {roomsAt() !== null && 'whether people play it together, '}where the game&apos;s money goes, what the shop sells, what holders get, when events run, and how hard, fast and dark the game is. Nothing is filled in for you.</p>
          <ButtonLink href="/how#rules" className="self-start lg:self-auto">Build a rule</ButtonLink>
        </div>
      </Page>

      <Page className="mt-28 sm:mt-36"><CoinInGameTyped payouts={payouts} paused={paused} /></Page>

      <Page className="mt-28 sm:mt-36">
        <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-xl">
            <h2 className="text-4xl sm:text-5xl">Every trade pays for the game</h2>
            <p className="mt-4 text-lg text-ink-2">Ploot takes no launch fee and no subscription. A game is only built as far as its own coin has earned.</p>
          </div>
          <ButtonLink href="/how" className="self-start sm:self-auto">See how it works</ButtonLink>
        </div>
        <FeeBar fees={tradeFees()} />
      </Page>
    </>
  )
}
