import type { CSSProperties } from 'react'
import type { Place } from '@/lib/server/home'
import type { Star } from '@/lib/server/stars'
import { PlayIcon } from '../game/icons'
import { cx } from '../cx'
import { Seat } from './coin'
import { LaunchLine } from './launch-line'
import { MotionButton } from './moving'
import { EDGE } from './part'
import { Wall } from './wall'

/**
 * The first screen: what this is in two lines as large as they fit, the three stars and the other games moving between
 * them, and under them a name for a coin and a game to play. --f is the size of the letters, and everything follows it.
 */
export function Hero({ stars, places, payouts, play, notice }: { stars: Star[]; places: Place[]; payouts: boolean; /** A line of the site stands over its header. */ notice: boolean; /** The game behind the large Play button. */ play: string | null }) {
  const line = 'loud text-[length:var(--f)] leading-none sm:whitespace-nowrap'
  return (
    <section aria-labelledby="hello" style={{ '--over': notice ? '108px' : '72px' } as CSSProperties} className="relative grid grid-cols-1 gap-y-3 overflow-x-clip pb-5 [--f:min(13.4vw,104px)] sm:[--f:min(9vw,15.5svh,200px)] lg:h-[calc(100svh-var(--over))] lg:max-h-[1360px] lg:min-h-[600px] lg:grid-rows-[auto_minmax(0,1fr)_auto_auto] lg:gap-y-3.5 lg:pb-7 side:max-h-[min(1500px,31vw)] side:min-h-[700px] side:grid-cols-[calc(var(--f)*8.9+80px)_minmax(0,1fr)] side:grid-rows-[1fr_auto_auto_auto_1fr] side:[--f:min(3.5vw,15.5svh,200px)]">
      <h1 id="hello" className="sr-only">Launch a game. {payouts ? 'Players earn its coin.' : 'Its coin is the money.'}</h1>
      <div className={cx(EDGE, 'flex items-end justify-between gap-x-8 max-lg:contents side:contents')}>
        <p aria-hidden className={cx(line, 'max-lg:px-5 sm:max-lg:px-8 side:col-start-1 side:row-start-1 side:self-end side:px-10')}>Launch a game.</p>
        <div className="max-w-[620px] pb-[0.4em] max-lg:order-6 max-lg:px-5 max-lg:pt-2 sm:max-lg:px-8 side:col-start-1 side:row-start-3 side:max-w-[min(100%,1100px)] side:px-10 side:pb-4 side:pt-3">
          <p className="min-w-0 text-[17px] lg:max-xl:text-[15px] leading-snug text-ink-2 xl:text-lg side:text-[clamp(18px,0.62vw,28px)]">Any kind of game, built by an AI from your words. The money in it is a real crypto coin of its own. {payouts ? 'Trading fees pay for what players earn and what the AI builds.' : 'Players cannot earn it yet, because payouts are switched off on this site right now.'}</p>
          <MotionButton className="mt-4 lg:hidden" />
        </div>
      </div>
      <Wall stars={stars} places={places} />
      <div className={cx(EDGE, 'flex items-end justify-between gap-6 side:contents')}>
        <p aria-hidden className={cx(line, 'side:col-start-1 side:row-start-2 side:px-10')}>{payouts ? <>Players earn <span className="whitespace-nowrap">its c<Seat id="word" ring className="mx-[0.03em] size-[0.56em] align-[-0.035em]" />in.</span></> : <>Its c<Seat id="word" ring className="mx-[0.03em] size-[0.56em] align-[-0.035em]" />in is the money.</>}</p>
        <MotionButton className="mb-[0.2em] max-lg:hidden side:col-start-1 side:row-start-5 side:mb-0 side:ml-10 side:self-end side:justify-self-start" />
      </div>
      <div className={cx(EDGE, 'side:col-start-1 side:row-start-4')}>
        <LaunchLine field="lg:h-[clamp(76px,10svh,104px)] lg:max-w-[760px] lg:basis-0 side:min-w-[400px]" note="max-sm:hidden lg:max-w-[250px] lg:flex-none lg:px-0 lg:text-left side:max-w-none side:basis-full side:px-3">
          {play && <a href={play} className="flex h-15 shrink-0 items-center justify-center gap-2 rounded-full bg-ink px-7 text-lg font-semibold text-bg transition duration-200 ease-soft hover:opacity-88 active:scale-[0.98] max-sm:w-full lg:h-[clamp(76px,10svh,104px)] lg:px-9 lg:text-[22px]"><PlayIcon className="-ml-1 size-6 lg:size-7" />Play now, free</a>}
        </LaunchLine>
      </div>
    </section>
  )
}
