import type { Activity, Pulse } from '@/lib/server/activity'
import type { GameCard as Game } from '@/lib/types'
import { GameCard } from '../game-card'
import { cx } from '../cx'
import { ButtonLink } from '../ui'
import { Lately } from './lately'
import { EDGE, Head } from './part'
import { YourTurn } from './start-games'

/** As many as stand in two rows. */
const SHOWN = 6, ROW = 3

/** The coins that are there, right under the first screen: what is going on now, then the newest, and the way to all of them. */
export function Coins({ top, fresh, total, news }: { /** Featured, best first. */ top: Game[]; /** The newest of those that are not featured. */ fresh: Game[]; total: number; news: { latest: Activity[]; pulse: Pulse } | null }) {
  const few = total < SHOWN, all = [...new Map([...top, ...fresh].map((g) => [g.id, g])).values()].slice(0, SHOWN)
  // With many, one row of what is busiest and one of what is new. What stands in the first is not new to anybody.
  const first = few ? all : top.slice(0, ROW), rest = few ? [] : fresh.filter((g) => !first.includes(g)).slice(0, ROW)
  // On a phone many of them stand in a row to swipe, or the rest of the page would be far away.
  const grid = cx('gap-x-6 gap-y-10 sm:grid sm:grid-cols-2 lg:grid-cols-3', few ? 'grid grid-cols-1' : 'swipe -mx-5 scroll-px-5 px-5 pb-4 pt-4 sm:mx-0 sm:pb-1 sm:pt-0 sm:overflow-visible sm:px-0 *:max-sm:w-[82vw] *:max-sm:shrink-0')
  /** Two next to each other leave no third one alone. */
  const hide = (i: number, of: unknown[]) => (!few && i === 2 && of.length === ROW ? 'sm:max-lg:hidden' : undefined)
  return (
    <section aria-labelledby="games" className={cx(EDGE, 'scroll-mt-6')}>
      <Head id="games" title="Live now."><p>Each one has a coin of its own. Playing is free.</p></Head>
      <div className={cx(grid, few ? 'mt-9' : 'mt-5', 'sm:mt-14')}>
        {first.map((g, i) => <GameCard key={g.id} light game={g} className={hide(i, first)} />)}
        {few && <YourTurn coins={all.length} />}
      </div>
      {rest.length > 0 && <><h3 className="mb-6 mt-12 text-3xl">Just launched</h3><div className={grid}>{rest.map((g, i) => <GameCard key={g.id} light game={g} className={hide(i, rest)} />)}</div></>}
      <div className="mt-10"><ButtonLink href="/explore" tone="ink" size="lg" className="rounded-full!">{total === 1 ? 'Explore' : `Explore all ${total.toLocaleString('en-US')} coins`}</ButtonLink></div>
      {news && <div className="mt-14"><Lately initial={news} /></div>}
    </section>
  )
}
