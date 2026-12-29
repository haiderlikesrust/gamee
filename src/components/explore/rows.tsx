'use client'

import Image from 'next/image'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { ago, coins, compact, gamePath, playPath, usd } from '@/lib/client'
import { earningOf, type Sort } from '@/lib/explore'
import { MILESTONES, TEMPLATES, type GameCard } from '@/lib/types'
import { StillLeft, useNow } from '../game/bits'
import { allDay, cents } from '../game/earn'
import { DownIcon, PlayIcon, TrophyIcon, WrenchIcon } from '../game/icons'
import { GoldLine, GoldPlate } from '../gold'
import { cx, Meter } from '../ui'

// The dense list. On a wide screen every number has a column of its own. On a phone a coin is one large thing to press,
// with its price on the right and below it the number that the list is sorted by.

/** "12m", "5h", "3d". Shorter than ago(), for a column. */
export function age(ts: number, now = Date.now()): string {
  const m = Math.max(0, Math.floor((now - ts) / 60_000))
  return m < 60 ? `${m}m` : m < 48 * 60 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`
}

// The name keeps at least 180 pixels. What has no column yet stands below the name.
const COLUMNS = `md:grid-cols-[minmax(0,1fr)_80px_66px_80px_56px_104px]
  lg:grid-cols-[minmax(0,1fr)_88px_74px_88px_64px_120px_84px]
  xl:grid-cols-[minmax(0,1fr)_92px_78px_92px_68px_124px_48px_124px_88px]
  min-[87.5rem]:grid-cols-[minmax(0,1fr)_96px_80px_96px_72px_128px_52px_150px_96px_56px]
  min-[100rem]:grid-cols-[minmax(0,1fr)_132px_96px_80px_96px_72px_128px_52px_170px_96px_56px]`
const AT = { bonding: 'max-lg:hidden', age: 'max-xl:hidden', build: 'max-xl:hidden', play: 'max-[87.5rem]:hidden', kind: 'max-[100rem]:hidden' }

function Head({ children, unit, sort, now, up, onSort, className }: { children: ReactNode; /** The time it is about. */ unit?: string; sort?: Sort; now: Sort; /** The smallest comes first. */ up?: boolean; onSort: (s: Sort) => void; className?: string }) {
  const on = sort === now
  const text = <span>{children}{unit && <span className="block text-[12px] font-normal text-ink-3">{unit}</span>}</span>
  return (
    <div role="columnheader" aria-sort={!sort ? undefined : on ? (up ? 'ascending' : 'descending') : 'none'} className={cx('flex min-w-0 items-end justify-end text-right', className)}>
      {sort ? <button type="button" onClick={() => onSort(sort)} className={cx('relative -mx-2 flex items-end rounded-lg px-2 py-1 text-right transition hover:text-ink', on && 'text-ink')}>{on && <DownIcon className={cx('mb-px size-4 shrink-0', up && 'rotate-180')} />}{text}</button> : <span className="py-1">{text}</span>}
    </div>
  )
}

/** A number in its column. The one the list is sorted by is darker. */
function Num({ on, className, children }: { on?: boolean; className?: string; children: ReactNode }) {
  return <div role="cell" className={cx('num min-w-0 text-right max-md:hidden', on ? 'font-semibold text-ink' : 'text-ink-2', className)}>{children}</div>
}
const None = ({ say }: { say: string }) => <><span aria-hidden className="text-ink-3">–</span><span className="sr-only">{say}</span></>

function Change({ of: change }: { of: number | null }) {
  if (change === null) return <None say="Not known yet" />
  return <span className={cx('num font-medium', change > 0 ? 'text-up' : change < 0 ? 'text-down' : 'text-ink-3')}><span className="sr-only">Last 24 hours: </span>{change > 0 ? '+' : ''}{Math.abs(change) >= 1000 ? compact(change) : change.toFixed(1)}%</span>
}

function Age({ ts }: { ts: number }) {
  useNow(60_000)
  return <time dateTime={new Date(ts).toISOString()} title={`Launched ${ago(ts)}`} suppressHydrationWarning>{age(ts)}</time>
}

/** A coin that was launched somewhere else has no game at first. */
const kind = (game: Pick<GameCard, 'hasGame' | 'template' | 'second' | 'secondIn'>) => (game.hasGame ? `${TEMPLATES[game.template].name}${game.second && game.secondIn ? ` and ${TEMPLATES[game.second].name}` : ''}` : 'No game yet')
const players = (n: number) => `${compact(n)} ${n === 1 ? 'player' : 'players'} today`

/** The line under a coin on a phone: first what the list is sorted by, then what else is worth knowing. */
function Facts({ game, sort }: { game: GameCard; sort: Sort }) {
  const now = earningOf(game)
  const strong = (text: ReactNode) => <span className="font-semibold text-ink">{text}</span>
  const earn = now && <span key="earn" className="inline-flex min-w-0 items-center gap-1"><TrophyIcon className="size-4 shrink-0 text-ink-3" /><span className="truncate">{now.coins === null ? <>{strong(usd(cents(now.usd)))} to win{sort === 'earn' && <>, <StillLeft ts={now.endsAt} /></>}</> : <>Up to {strong(`${compact(now.coins)} ${game.symbol}`)}{allDay(now.endsAt) && ' today'}</>}</span></span>
  const facts: Partial<Record<Sort, ReactNode>> = {
    earn, played: game.players24h > 0 && <span key="played" className={sort === 'played' ? 'shrink-0' : 'min-w-0 truncate'}>{strong(compact(game.players24h))} {game.players24h === 1 ? 'player' : 'players'} today</span>,
    volume: <span key="volume" className="shrink-0">{strong(usd(game.volumeUsd))} traded</span>,
    bond: <span key="bond" className="shrink-0">{game.graduated ? 'Bonded' : <>{strong(`${Math.floor(game.bondProgress * 100)}%`)} to bonding</>}</span>,
  }
  // The time that is left needs the whole line.
  const list = sort === 'earn' && earn ? [earn] : [facts[sort], facts.earn, sort !== 'played' && facts.played].filter(Boolean)
  return <div role="cell" className="num col-span-full -mt-1 flex h-6 min-w-0 items-center gap-4 overflow-hidden pl-14 text-sm text-ink-2 md:hidden">{(list.length ? list : [facts.bond]).slice(0, 2)}</div>
}

/** How far the seven parts of a game are. */
function Build({ game }: { game: GameCard }) {
  if (!game.hasGame) return <None say="It has no game yet" />
  const { id, name, state } = game.milestone
  const part = MILESTONES.findIndex((m) => m.id === id)
  if (state === 'done') return <>All built</>
  return (
    <span className="flex min-w-0 flex-col items-end">
      <span className="flex items-center gap-1">{state === 'building' && <WrenchIcon className="size-4 animate-working" />}<span className={cx(state === 'building' && 'font-semibold text-ink')}>{part} of {MILESTONES.length} parts</span></span>
      <span className="max-w-full truncate text-[13px] text-ink-3">{state === 'building' ? 'Now: ' : 'Next: '}{name}</span>
    </span>
  )
}

function Row({ game, sort }: { game: GameCard; sort: Sort }) {
  const now = earningOf(game)
  return (
    <div role="row" data-mint={game.mint}
      className={cx('group relative col-span-full grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-[20px] px-3 py-3 transition-colors md:grid-cols-subgrid md:gap-x-3 md:py-2.5 lg:gap-x-5', game.platform ? 'on-gold my-1.5' : 'hover:bg-bg dark:hover:bg-line/40')}>
      <div role="cell" className="row-span-2 flex min-w-0 items-center gap-3 md:row-span-1">
        {game.platform && <GoldPlate className="inset-0 rounded-[20px]" />}
        <Image src={game.logo} alt="" width={88} height={88} className="size-11 shrink-0 rounded-full bg-sunken object-cover" />
        <div className="min-w-0">
          <Link href={gamePath(game.mint)} prefetch={false} className="block truncate font-display text-[17px] font-semibold leading-snug outline-none after:absolute after:inset-0 after:rounded-[20px] focus-visible:after:outline-[2.5px] focus-visible:after:outline-ink">{game.name}</Link>
          {game.platform && <GoldLine className="min-[87.5rem]:hidden" />}
          <div className="num flex min-w-0 items-center gap-1.5 text-sm text-ink-2">
            <span className="truncate">${game.symbol}<span className="text-ink-3"><span className="xl:hidden">, <Age ts={game.createdAt} /></span><span className="min-[100rem]:hidden">, {kind(game)}</span></span></span>
            {game.platform && <GoldLine className="max-[87.5rem]:hidden" />}
          </div>
        </div>
      </div>
      <div role="cell" className={cx('truncate text-ink-2', AT.kind)}>{kind(game)}</div>
      <div role="cell" className="num self-end text-right font-display text-[17px] font-semibold leading-snug md:self-auto md:font-sans md:text-[15px]"><span className="sr-only md:hidden">Market cap </span>{usd(game.marketCapUsd)}</div>
      <div role="cell" className={cx('self-start text-right text-sm md:self-auto md:text-[15px]', sort === 'move' && 'font-semibold')}><Change of={game.change24h} /></div>
      <Num on={sort === 'volume'}>{game.volumeUsd > 0 ? usd(game.volumeUsd) : <None say="Not traded yet" />}</Num>
      <Num on={sort === 'played'}>{game.players24h > 0 ? <><span aria-hidden>{compact(game.players24h)}</span><span className="sr-only">{players(game.players24h)}</span></> : <None say="Nobody today" />}</Num>
      <Num on={sort === 'earn'} className="leading-tight">
        {!game.prizes.open ? <span className="block text-[13px] font-normal text-ink-3">{game.hasGame ? <>With the<span className="block">first version</span></> : 'No game yet'}</span> : !now ? <None say="Nothing right now" /> : <>
          <span className="block truncate">{now.coins === null ? usd(cents(now.usd)) : `${compact(now.coins)} ${game.symbol}`}</span>
          <span className="block text-[13px] font-normal text-ink-3"><StillLeft ts={now.endsAt} /></span>
        </>}
      </Num>
      <Num on={sort === 'new'} className={AT.age}><Age ts={game.createdAt} /></Num>
      <Num className={cx('leading-tight', AT.build)}><Build game={game} /></Num>
      <Num on={sort === 'bond'} className={AT.bonding}>
        {game.graduated ? 'Bonded' : <span className="flex flex-col items-end gap-1.5">{Math.floor(game.bondProgress * 100)}%<span aria-hidden><Meter value={game.bondProgress} label="" className="h-1! w-16" /></span></span>}
      </Num>
      <div role="cell" className={AT.play}>
        {game.versionN !== null && <a href={playPath(game.mint)} aria-label={`Play ${game.name}`} title="Play" className="relative z-10 grid size-11 place-items-center rounded-full bg-sunken text-ink transition hover:bg-ink hover:text-bg dark:bg-line/60 dark:hover:bg-ink dark:hover:text-bg"><PlayIcon /></a>}
      </div>
      <Facts game={game} sort={sort} />
    </div>
  )
}

export function Rows({ games, sort, onSort, label }: { games: GameCard[]; sort: Sort; onSort: (s: Sort) => void; label: string }) {
  const head = { now: sort, onSort }
  return (
    <div role="table" aria-label={label} className={cx('grid rounded-[28px] bg-surface p-1.5 text-[15px] max-sm:-mx-2 md:gap-x-3 md:p-3 lg:gap-x-5', COLUMNS)}>
      <div role="rowgroup" className="contents">
        <div role="row" className="col-span-full hidden grid-cols-subgrid items-end px-3 pb-2 pt-1 text-sm font-semibold leading-tight text-ink-2 md:grid">
          <div role="columnheader" className="py-1">Coin</div>
          <div role="columnheader" className={cx('py-1', AT.kind)}>Kind</div>
          <Head {...head} sort="top">Market cap</Head>
          <Head {...head} sort="move" unit="24 hours">Change</Head>
          <Head {...head} sort="volume" unit="so far">Volume</Head>
          <Head {...head} sort="played" unit="today">Players</Head>
          <Head {...head} sort="earn" unit="now">To earn</Head>
          <Head {...head} sort="new" up className={AT.age}>Age</Head>
          <Head {...head} className={AT.build}>Build</Head>
          <Head {...head} sort="bond" className={AT.bonding}>Bonding</Head>
          <div role="columnheader" className={AT.play}><span className="sr-only">Play</span></div>
        </div>
      </div>
      <div role="rowgroup" className="contents">{games.map((g) => <Row key={g.id} game={g} sort={sort} />)}</div>
    </div>
  )
}
