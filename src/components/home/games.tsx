import Image from 'next/image'
import Link from 'next/link'
import type { Kind } from '@/lib/server/activity'
import type { GameCard as Game } from '@/lib/types'
import { GameCard } from '../game-card'
import { ButtonLink } from '../ui'
import { YourTurn } from './start-games'

/** As many as fit in two rows. The others are on Explore. */
const KINDS = 10

/** What can be built, a few new games, and the way to all of them. Searching and sorting is on Explore, and only there. */
export function Games({ fresh, kinds, total, few }: { /** The newest ones, or all of them while there are few. */ fresh: Game[]; kinds: Kind[]; total: number; /** So few coins that all of them are here, and the kinds stand in a part of their own under this one. */ few?: boolean }) {
  const shown = kinds.length > KINDS ? [...kinds].sort((a, b) => b.games - a.games).slice(0, KINDS) : kinds
  /** Four on a phone, and no lonely one where two stand next to each other. */
  const hide = (i: number) => (i >= 4 ? 'max-sm:hidden' : i === 2 && fresh.length === 3 && !few ? 'sm:max-lg:hidden' : undefined)
  return (
    <section aria-labelledby="games" className="scroll-mt-6">
      <h2 id="games" className="text-4xl sm:text-5xl">Games</h2>
      <p className="mb-6 mt-3 max-w-xl text-lg text-ink-2">{few ? 'Each one has a coin of its own. Playing is free.' : <>{kinds.length === 1 ? 'One kind of game is' : `${kinds.length} kinds of games are`} ready to build on. Describe yours, and Ploot starts from the closest one.</>}</p>

      <ul aria-label="Kinds of games" hidden={few} className="swipe -mx-5 gap-2.5 scroll-px-5 px-5 py-1 sm:-mx-8 sm:scroll-px-8 sm:px-8 lg:mx-0 lg:flex-wrap lg:px-0">
        {shown.map((k) => (
          <li key={k.id} className="shrink-0 lg:min-w-[220px] lg:flex-auto">
            <Link href={k.games ? `/explore?kind=${k.id}` : `/create?start=${k.id}`} className="flex items-center gap-3 rounded-[20px] bg-surface p-1.5 pr-5 transition duration-200 ease-soft hover:bg-sunken active:scale-[0.985]">
              <Image src={k.cover} alt="" width={160} height={120} sizes="80px" className="h-[60px] w-20 rounded-[15px] bg-sunken object-cover" />
              <span className="min-w-0">
                <span className="block truncate font-display text-[17px] font-semibold leading-tight">{k.name}</span>
                <span className="num block text-[13px] text-ink-2">{k.games === 0 ? 'Yours can be the first' : k.games === 1 ? '1 game' : `${k.games.toLocaleString('en-US')} games`}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>

      <h3 hidden={few} className="mb-6 mt-10 text-2xl">Just launched</h3>
      <div className="grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">{fresh.map((g, i) => <GameCard key={g.id} game={g} className={hide(i)} />)}{few && <YourTurn coins={fresh.length} />}</div>
      <div className="mt-12 text-center"><ButtonLink href="/explore" tone="ink" size="lg">{total === 1 ? 'Explore' : `Explore all ${total.toLocaleString('en-US')} games`}</ButtonLink></div>
    </section>
  )
}
