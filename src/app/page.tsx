import { PayoutsPaused } from '@/components/game/bits'
import { AllGames } from '@/components/home/all-games'
import { RollingCoin, Seat } from '@/components/home/coin'
import { Coins } from '@/components/home/coins'
import { Earn } from '@/components/home/earn'
import { End } from '@/components/home/end'
import { Fee } from '@/components/home/fee'
import { Hero } from '@/components/home/hero'
import { EDGE, GAP, Head } from '@/components/home/part'
import { Say } from '@/components/home/say'
import { Stars } from '@/components/home/stars'
import { RuleTeaser } from '@/components/rule-sentence'
import { cx } from '@/components/cx'
import { ButtonLink } from '@/components/ui'
import { featured, justLaunched, kinds, lately } from '@/lib/server/activity'
import { env, roomsAt } from '@/lib/server/env'
import { listGames, liveCards } from '@/lib/server/explore'
import { tradeFees } from '@/lib/server/fees'
import { payoutsOn, payoutsPaused } from '@/lib/server/games'
import { gamesCounted, ideasToday, PLACES, stage, worthTelling } from '@/lib/server/home'
import { stars as starGames } from '@/lib/server/stars'
import { starters } from '@/lib/server/starters'

export default async function Home() {
  const payouts = payoutsOn(), paused = payoutsPaused()
  const starts = starters(), stars = starGames(starts), top = featured(PLACES), total = liveCards().length, news = await lately()
  /** A game that is one of the three large windows does not stand between them once more. */
  const small = starts.filter((s) => !stars.some((x) => x.game?.tryPath === s.tryPath))
  const play = stars.find((s) => s.game)?.game?.tryPath ?? starts[0]?.tryPath ?? null
  const ideas = ideasToday(starts), arena = starts.find((s) => s.id === 'slasher') ?? starts[0]
  return (
    <>
      {paused && <div className={cx(EDGE, 'pb-4 pt-2')}><PayoutsPaused on /></div>}
      <Hero stars={stars} places={stage(top, small).places} payouts={payouts} play={play} notice={env().CHAIN_MODE !== 'mainnet'} />

      {total > 0 && <div className="mt-16 sm:mt-24"><Coins top={top} fresh={top.length < PLACES ? listGames({ sort: 'new', limit: PLACES }) : justLaunched(top)} total={total} news={worthTelling(news.latest) ? news : null} /></div>}

      <div className={GAP}><Stars stars={stars} /></div>

      {ideas.length > 0 && (
        <section aria-labelledby="say" className={cx(EDGE, GAP)}>
          <Head id="say" title="Say it. Play it."><p>One sentence is enough to begin. You see which game it starts from, and the AI builds yours from there.</p></Head>
          <div className="mt-9 sm:mt-14"><Say ideas={ideas} games={starts.map(({ id, name, cover, clip, tryPath }) => ({ id, name, cover, clip, tryPath }))} /></div>
        </section>
      )}

      {arena && (
        <section aria-labelledby="earn" className={cx(GAP, 'overflow-x-clip')}>
          <div className={EDGE}>
            <Head id="earn" title={payouts ? 'Players earn it by playing.' : 'Your coin is the money in your game.'}>
              <p>{payouts ? 'Contests, events and rules pay your coin to people who play, from the game’s treasury.' : 'Payouts are switched off on this site right now. When they are on, contests, events and rules pay your coin to people who play, from the game’s treasury.'} Trading fills it, so little trading pays little. Prizes start when the AI has built the first version of a game.</p>
            </Head>
          </div>
          <div className="mt-9 sm:mt-14"><Earn game={{ name: arena.name, cover: arena.cover, clip: arena.clip }} payouts={payouts} paused={paused} /></div>
          <p className={cx(EDGE, 'mt-6 text-lg text-ink-2')}><span className="block max-w-4xl">Players also spend the coin in the game’s shop, or hold it for extras. Playing is free without a wallet, and it must be possible to finish a game without buying anything.</span></p>
        </section>
      )}

      {starts.length > 0 && (
        <section id="starts" aria-labelledby="starts-title" className={cx(GAP, 'scroll-mt-6')}>
          <div className={cx(EDGE, 'mb-9 sm:mb-14')}><Head id="starts-title" title={<>{gamesCounted(starts.length)}. <br className="max-sm:hidden" />Free to play.</>}><p>Play one now, or take it as the start of yours. Your coin’s trading fees pay the AI to turn it into a game of its own.</p></Head></div>
          <AllGames games={starts} kinds={kinds()} />
        </section>
      )}

      <section aria-labelledby="rules" className={cx(EDGE, GAP, 'grid gap-x-10 gap-y-9 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]')}>
        <div className="lg:self-center">
          <h2 id="rules" className="loud text-[clamp(44px,6vw,108px)]">Your game, your rules<Seat id="rules" className="ml-[0.05em] size-[0.19em]" /></h2>
          <p className="mt-6 text-lg text-ink-2">Say what happens and who gets what. Tap any part to change it.</p>
        </div>
        <RuleTeaser />
        <div className="flex flex-col gap-5 lg:col-span-2 lg:flex-row lg:items-center lg:justify-between">
          <p className="max-w-3xl text-lg text-ink-2">You also decide {roomsAt() !== null && 'whether people play it together, '}where the game&apos;s money goes, what the shop sells, what holders get, when events run, and how hard, fast and dark the game is. Nothing is filled in for you.</p>
          <ButtonLink href="/how#rules" size="lg" className="self-start rounded-full! lg:self-auto">Build a rule</ButtonLink>
        </div>
      </section>

      <div className={GAP}><Fee fees={await tradeFees()} /></div>
      <div className={GAP}><End play={play} /></div>
      <RollingCoin />
    </>
  )
}
