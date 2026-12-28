'use client'

import Image from 'next/image'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { coins, compact, gamePath, playPath, usd } from '@/lib/client'
import type { GameCard as Game } from '@/lib/types'
import { Cover } from './cover'
import { StillLeft } from './game/bits'
import { allDay, cardEarning, cents } from './game/earn'
import { CalendarIcon, PlayIcon, TrophyIcon, WrenchIcon } from './game/icons'
import { inADay } from './game/units'
import { GoldPlate, GoldTag } from './gold'
import { cx } from './ui'

/** What the builder is doing, in the words a visitor would use. */
export function buildLine(game: Pick<Game, 'milestone' | 'status'>): string {
  if (game.status === 'launching') return 'Launching now'
  if (game.status === 'failed') return 'Launch failed'
  const { state, name } = game.milestone
  if (state === 'building') return `Being built: ${name}`
  if (state === 'done') return 'Fully built, checked for bugs regularly'
  return `Saving up for: ${name}`
}

/** What can be earned in a game right now, in one line. The sums are what is there, however small. */
export function EarnLine({ game, brief }: { game: Pick<Game, 'prize' | 'rulePay' | 'symbol'> & Partial<Pick<Game, 'prizes'>>; /** For a small place. */ brief?: boolean }) {
  const now = cardEarning(game)
  const strong = (text: string) => <span className="font-semibold text-ink">{text}</span>
  const today = now.is === 'earn' && allDay(now.endsAt) && ' today'
  switch (now.is) {
    case 'win': return <>{strong(usd(cents(now.usd)))} in {!brief && `${game.symbol} `}prizes, <StillLeft ts={now.endsAt} /></>
    case 'earn': return brief ? <>Earn up to {strong(`${compact(now.coins)} ${game.symbol}`)}{today}</> : <>Play and earn up to {strong(`${coins(now.coins)} ${game.symbol}`)}{today}</>
    case 'empty': return <>{now.event ? 'An event' : 'A contest'} is on, but its pot is still empty</>
    case 'later': return brief ? <>Prizes start with the first version</> : <>Prizes start when the AI has built the first version. {now.how}</>
    case 'nothing': return <>Nothing to earn now</>
  }
}

/** Two links that never sit inside each other: the name covers the whole card, and Play lies on top of it. */
export function GameCard({ game, className, light }: { game: Game; className?: string; /** On a phone a picture with two dots per point is enough here, because the page has films to load as well. */ light?: boolean }) {
  const change = game.change24h
  const building = game.milestone.state === 'building'
  const now = cardEarning(game)
  const event = game.prize?.event ? game.prize : null
  return (
    <article className={cx('group relative min-w-0', game.platform && 'on-gold', className)}>
      {game.platform && <GoldPlate className="-inset-3 rounded-[36px]" />}
      <div className="relative aspect-[16/9] overflow-hidden rounded-card bg-sunken">
        {game.hasGame === false ? <Image src={game.logo} alt="" width={192} height={192} className="absolute inset-0 m-auto size-24 rounded-full object-cover transition duration-300 ease-soft group-hover:scale-[1.03]" />
          : <Cover game={game} label sizes={`(min-width: 1024px) 400px, (min-width: 640px) 50vw, ${light ? '55vw' : '100vw'}`} className="group-hover:scale-[1.03]" />}
        {event ? <Tag right={game.platform} icon={<CalendarIcon className="size-4" />}>{event.name}</Tag> : building && <Tag right={game.platform} icon={<WrenchIcon className="size-4 animate-working" />}>Being built</Tag>}
      </div>
      {game.versionN !== null && (
        // The cover is 16 by 9, so this is its lower right corner.
        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex aspect-[16/9] items-end justify-end p-3">
          <a href={playPath(game.mint)} aria-label={`Play ${game.name}`} className="pointer-events-auto inline-flex h-11 items-center gap-1.5 rounded-full bg-surface pl-3.5 pr-5 text-[15px] font-semibold text-ink shadow-float transition duration-200 ease-soft hover:bg-ink hover:text-bg active:scale-[0.98]"><PlayIcon />Play</a>
        </div>
      )}
      {game.platform && <GoldTag className="absolute -top-3.5 left-4 z-10" />}
      <div className="mt-4 flex items-center gap-3">
        <Image src={game.logo} alt="" width={96} height={96} className="size-12 shrink-0 rounded-full bg-sunken object-cover" />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="min-w-0 text-xl"><Link href={gamePath(game.mint)} className="block truncate after:absolute after:inset-0 after:rounded-card after:outline-offset-8 after:outline-ink focus-visible:outline-none focus-visible:after:outline-[2.5px]">{game.name}</Link></h3>
            <span className="num shrink-0 font-display text-xl font-semibold">{usd(game.marketCapUsd)}</span>
          </div>
          <div className="flex items-baseline justify-between gap-3 text-[15px] text-ink-2">
            <span className="num truncate">${game.symbol}{game.inRooms >= 2 ? <>, <span className="font-medium text-ink">{compact(game.inRooms)} in matches</span></>
              : game.players24h > 0 && <span className="text-ink-3">{`, ${compact(game.players24h)} ${game.players24h === 1 ? 'player' : 'players'} today`}</span>}</span>
            {change === null ? <span className="shrink-0 text-sm text-ink-3">market cap</span> : (
              <span className={cx('num shrink-0 text-sm font-medium', change > 0 ? 'text-up' : change < 0 ? 'text-down' : 'text-ink-3')}>
                <span className="sr-only">{inADay(game.createdAt)}: </span>{change > 0 ? '+' : ''}{change.toFixed(1)}%
              </span>
            )}
          </div>
        </div>
      </div>
      {/* What can be earned here now. A game that pays nothing says so, and how far its build is. */}
      <div className={cx('mt-3 flex gap-2 text-[15px] text-ink-2', now.is === 'later' ? 'min-h-6 leading-snug' : 'h-6 items-center')}>
        {now.is !== 'nothing' && game.hasGame !== false && <TrophyIcon className={cx('size-4.5 shrink-0 text-ink-3', now.is === 'later' && 'mt-px')} />}
        <p className={cx('num', now.is === 'later' ? 'line-clamp-2' : 'truncate')}>{game.hasGame === false ? 'This coin has no game yet' : <><EarnLine game={game} />{now.is === 'nothing' && `. ${buildLine(game)}`}</>}</p>
      </div>
    </article>
  )
}

function Tag({ icon, right, children }: { icon: ReactNode; /** The corner on the left is taken. */ right?: boolean; children: ReactNode }) {
  return <span className={cx('absolute top-3 inline-flex h-8 max-w-[calc(100%-1.5rem)] items-center gap-1.5 rounded-full bg-surface pl-2.5 pr-3.5 text-sm font-semibold', right ? 'right-3' : 'left-3')}>{icon}<span className="truncate">{children}</span></span>
}

export function GameCardSkeleton() {
  return (
    <div aria-hidden className="animate-pulse">
      <div className="aspect-[16/9] w-full rounded-card bg-sunken" />
      <div className="mt-4 flex items-center gap-3">
        <div className="size-12 shrink-0 rounded-full bg-sunken" />
        <div className="flex-1"><div className="flex justify-between gap-6"><div className="h-6 w-2/5 rounded-lg bg-sunken" /><div className="h-6 w-1/5 rounded-lg bg-sunken" /></div><div className="mt-2 h-4 w-1/4 rounded-lg bg-sunken" /></div>
      </div>
      <div className="mt-4 h-4 w-3/5 rounded-lg bg-sunken" />
    </div>
  )
}

/** Nothing to show, said with the empty slot of the machine. */
export function Nothing({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-x-10 gap-y-4 rounded-[36px] bg-sunken px-6 py-10 text-center sm:flex-row sm:justify-center sm:text-left">
      <Image src="/brand/empty.png" alt="" width={550} height={616} sizes="160px" className="h-44 w-auto" />
      <div className="max-w-sm">
        <h3 className="text-2xl">{title}</h3>
        <p className="mt-2 text-ink-2">{text}</p>
        {action && <div className="mt-5">{action}</div>}
      </div>
    </div>
  )
}
