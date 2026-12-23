'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { compact, gamePath, playPath, useApi, usd } from '@/lib/client'
import type { GameCard as Game } from '@/lib/types'
import { PlayIcon } from './game/icons'
import { Button, cx, Meter, Pill, Tabs } from './ui'

/** What the builder is doing, in the words a visitor would use. */
export function buildLine(game: Pick<Game, 'milestone' | 'status'>): string {
  if (game.status === 'launching') return 'Launching now'
  if (game.status === 'failed') return 'Launch failed'
  const { state, name } = game.milestone
  if (state === 'building') return `Building now: ${name}`
  if (state === 'done') return 'Fully built, fixed every hour'
  return `Saving up for: ${name}`
}

/** Two links that never sit inside each other: the name covers the whole card, and Play lies on top of it. */
export function GameCard({ game, priority }: { game: Game; priority?: boolean }) {
  const change = game.change24h
  return (
    <article className="group relative">
      <div className="relative overflow-hidden rounded-card bg-sunken">
        <Image src={game.cover} alt="" width={800} height={520} loading={priority ? 'eager' : 'lazy'} sizes="(min-width: 1024px) 400px, (min-width: 640px) 50vw, 100vw"
          className="aspect-[20/13] w-full object-cover transition duration-500 ease-soft group-hover:scale-[1.03]" />
        {game.graduated && <Pill className="absolute left-3 top-3 bg-surface! text-ink!">Bonded</Pill>}
      </div>
      {game.versionN !== null && (
        // The cover is 20 by 13, so this is its lower right corner.
        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex aspect-[20/13] items-end justify-end p-3">
          <a href={playPath(game.slug)} aria-label={`Play ${game.name}`} className="pointer-events-auto inline-flex h-11 items-center gap-1.5 rounded-full bg-surface pl-3.5 pr-5 text-[15px] font-semibold text-ink shadow-float transition duration-200 ease-soft hover:bg-ink hover:text-bg active:scale-[0.98]"><PlayIcon />Play</a>
        </div>
      )}
      <div className="mt-4 flex items-center gap-3.5">
        <Image src={game.logo} alt="" width={96} height={96} loading={priority ? 'eager' : 'lazy'} className="size-12 shrink-0 rounded-full bg-sunken object-cover" />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="min-w-0 text-xl"><Link href={gamePath(game.slug)} className="block truncate after:absolute after:inset-0 after:rounded-card after:outline-offset-8 after:outline-ink focus-visible:outline-none focus-visible:after:outline-[2.5px]">{game.name}</Link></h3>
            <span className="num shrink-0 font-display text-xl font-semibold">{usd(game.marketCapUsd)}</span>
          </div>
          <div className="mt-0.5 flex items-baseline justify-between gap-3 text-sm text-ink-2">
            <span className="num truncate">${game.symbol}{game.players24h > 0 && <span className="text-ink-3">{`, ${compact(game.players24h)} ${game.players24h === 1 ? 'player' : 'players'} today`}</span>}</span>
            {change === null ? <span className="shrink-0 text-ink-3">market cap</span> : (
              <span className={cx('num shrink-0 font-medium', change > 0 ? 'text-up' : change < 0 ? 'text-down' : 'text-ink-3')}>
                <span className="sr-only">Last 24 hours: </span>{change > 0 ? '+' : ''}{change.toFixed(1)}%
              </span>
            )}
          </div>
        </div>
      </div>
      <Meter value={game.budgetProgress} label="Build budget earned" className="mt-3.5 h-1.5!" />
      <p className="mt-2 truncate text-sm text-ink-2">{buildLine(game)}</p>
    </article>
  )
}

export function GameCardSkeleton() {
  return (
    <div aria-hidden className="animate-pulse">
      <div className="aspect-[20/13] w-full rounded-card bg-sunken" />
      <div className="mt-4 flex items-center gap-3.5">
        <div className="size-12 shrink-0 rounded-full bg-sunken" />
        <div className="flex-1"><div className="flex justify-between gap-6"><div className="h-6 w-2/5 rounded-lg bg-sunken" /><div className="h-6 w-1/5 rounded-lg bg-sunken" /></div><div className="mt-2 h-4 w-1/4 rounded-lg bg-sunken" /></div>
      </div>
      <div className="mt-4 h-1.5 w-full rounded-full bg-sunken" />
    </div>
  )
}

// ---- The list on the home page ----------------------------------------------

type Sort = 'building' | 'top' | 'new'
const SORTS: { id: Sort; label: string }[] = [
  { id: 'building', label: 'Building now' },
  { id: 'top', label: 'Top' },
  { id: 'new', label: 'New' },
]
const GRID = 'grid gap-x-7 gap-y-11 sm:grid-cols-2 lg:grid-cols-3'

export function GameList() {
  const [sort, setSort] = useState<Sort>('building')
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 250)
    return () => clearTimeout(t)
  }, [text])

  const { data, error, refresh } = useApi<{ games: Game[] }>(`/api/games?sort=${sort}${q ? `&q=${encodeURIComponent(q)}` : ''}`, { every: 15_000 })
  // Keep the old list on screen while a new sort or search loads.
  const last = useRef<Game[] | undefined>(undefined)
  if (data) last.current = data.games
  const games = data?.games ?? last.current
  const stale = !data && !error && !!games

  return (
    <section aria-labelledby="games-title">
      <div className="mb-7 flex flex-col gap-4 md:flex-row md:items-center">
        <h2 id="games-title" className="text-3xl">Games</h2>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center md:ml-auto">
          <label className="relative block sm:w-64">
            <span className="sr-only">Search games by name or ticker</span>
            <svg viewBox="0 0 20 20" className="pointer-events-none absolute left-4 top-1/2 size-[18px] -translate-y-1/2 text-ink-3" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden><circle cx="9" cy="9" r="5.5" /><path d="m13.2 13.2 3.6 3.6" /></svg>
            <input type="search" value={text} maxLength={60} onChange={(e) => setText(e.target.value)} placeholder="Name or ticker"
              className="h-11 w-full rounded-[18px] bg-sunken pl-11 pr-4 text-[15px] outline-none transition focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ink dark:bg-line/50" />
          </label>
          <Tabs value={sort} onChange={setSort} options={SORTS} label="Sort games" />
        </div>
      </div>

      {error && !games ? (
        <Nothing title="The game list did not load" text={error.message} action={<Button tone="ink" onClick={() => void refresh()}>Try again</Button>} />
      ) : !games ? (
        <div className={GRID} role="status" aria-label="Loading games">{[0, 1, 2].map((i) => <GameCardSkeleton key={i} />)}</div>
      ) : games.length === 0 ? (
        q ? <Nothing title={`Nothing called “${q}”`} text="Check the spelling, or search by ticker." action={<Button tone="ink" onClick={() => { setText(''); setQ('') }}>Clear search</Button>} />
          : <Nothing title="No games yet" text="The first one appears here the moment its coin launches." />
      ) : (
        <div className={cx(GRID, 'transition-opacity', stale && 'opacity-55')} aria-busy={stale}>{games.map((g, i) => <GameCard key={g.id} game={g} priority={i < 3} />)}</div>
      )}
    </section>
  )
}

function Nothing({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-x-10 gap-y-4 rounded-[36px] bg-sunken px-6 py-10 text-center sm:flex-row sm:justify-center sm:text-left">
      <Image src="/brand/empty.png" alt="" width={550} height={616} className="h-44 w-auto" />
      <div className="max-w-sm">
        <h3 className="text-2xl">{title}</h3>
        <p className="mt-2 text-ink-2">{text}</p>
        {action && <div className="mt-5">{action}</div>}
      </div>
    </div>
  )
}
