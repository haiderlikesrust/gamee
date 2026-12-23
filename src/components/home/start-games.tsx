'use client'

import Image from 'next/image'
import Link from 'next/link'
import type { Starter } from '@/lib/server/starters'
import { PlayIcon } from '../game/icons'
import { ButtonLink, cx } from '../ui'
import { NoCoin } from './stage'

/** What the home page shows in place of the coins as long as there are none, and after them while there are few. */
export function StartGames({ games, alone }: { games: Starter[]; /** No coins yet, so a link to the games of the site means these. */ alone?: boolean }) {
  return (
    <section id="starts" aria-labelledby={alone ? 'games' : 'starts-title'} className="scroll-mt-6">
      <h2 id={alone ? 'games' : 'starts-title'} className="text-4xl sm:text-5xl">Games to start from</h2>
      <p className="mb-8 mt-3 max-w-2xl text-lg text-ink-2">Every coin starts with the one closest to its idea, so its game can be played from the first minute. Then its trading fees pay the AI to turn it into a game of its own.</p>
      <StartGrid games={games} />
    </section>
  )
}

/** Three or four next to each other, whichever leaves the smaller hole in the last row. */
const wide = (n: number) => ((n % 4 || 4) / 4 > (n % 3 || 3) / 3 ? 'lg:grid-cols-4' : 'lg:grid-cols-3')

/** All games that somebody can start from. For any page that has no coins to show. */
export function StartGrid({ games }: { games: Starter[] }) {
  return (
    <ul className={cx('grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2 sm:gap-y-10', wide(games.length))}>
      {games.map((g) => (
        <li key={g.id} className="group relative flex items-center gap-4 sm:block">
          <div className="relative shrink-0 overflow-hidden rounded-[20px] bg-sunken max-sm:w-32 sm:rounded-card">
            <Image src={g.clip?.still ?? g.cover} alt="" width={800} height={450} sizes="(min-width: 1024px) 400px, (min-width: 640px) 50vw, 128px" className="aspect-[4/3] w-full object-cover transition duration-500 ease-soft group-hover:scale-[1.03] sm:aspect-[16/9]" />
            <span aria-hidden className="absolute bottom-3 right-3 inline-flex h-11 items-center gap-1.5 rounded-full bg-surface pl-3.5 pr-5 text-[15px] font-semibold shadow-float transition duration-200 ease-soft group-hover:bg-ink group-hover:text-bg max-sm:hidden"><PlayIcon />Play</span>
          </div>
          <div className="min-w-0 sm:mt-4">
            {/* The name covers the whole card, and the way to a coin lies on top of it. */}
            <h3 className="text-xl"><a href={g.tryPath} className="block truncate after:absolute after:inset-0 after:rounded-card after:outline-offset-8 after:outline-ink focus-visible:outline-none focus-visible:after:outline-[2.5px]"><span className="sr-only">Play </span>{g.name}</a></h3>
            <p className="mt-1 text-[15px] leading-snug text-ink-2">{g.blurb}</p>
            <Link href={g.createPath} className="relative z-10 -my-1 inline-flex min-h-11 items-center rounded-lg text-[15px] font-semibold underline decoration-line decoration-2 underline-offset-4 hover:decoration-ink">Launch a coin with it<span className="sr-only">: {g.name}</span></Link>
          </div>
        </li>
      ))}
    </ul>
  )
}

/** Fills the rest of the last row behind so many coins, in two columns or in three, and is not there when nothing is left. A phone has one column, so there it only stands behind the first two. */
export function YourTurn({ coins }: { coins: number }) {
  return (
    <div className={cx('flex min-h-60 flex-col items-center justify-center rounded-card bg-surface p-6 text-center', coins > 2 && 'max-sm:hidden', coins % 2 === 0 && 'sm:max-lg:hidden', ['lg:hidden', 'lg:col-span-2'][coins % 3])}>
      <NoCoin className="size-14" />
      <h3 className="mt-4 text-2xl">Room for yours</h3>
      <p className="mt-2 max-w-sm text-ink-2">Name a coin and say what its game is. It can be played as soon as the coin is live.</p>
      <ButtonLink href="/create" tone="ink" className="mt-5">Launch a coin</ButtonLink>
    </div>
  )
}
