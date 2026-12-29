'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useState, type ReactNode } from 'react'
import { Nothing } from '@/components/game-card'
import { CoinLogo } from '@/components/game/bits'
import { FlagIcon, PeopleIcon, SparkIcon, TrophyIcon } from '@/components/game/icons'
import { Button, ButtonLink, cx } from '@/components/ui'
import { coins, gamePath, usd } from '@/lib/client'
import { profilePath, type BestMoment, type PlayerPage } from '@/lib/profile'
import { Face } from './face'
import { SharePage } from './share-page'

// Whole days in UTC, the same for whoever looks. The server gives nothing finer.
const day = (ts: number) => new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short', ...(new Date(ts).getUTCFullYear() === new Date().getUTCFullYear() ? {} : { year: 'numeric' }), timeZone: 'UTC' }).format(ts)
const month = (ts: number) => new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(ts)
const count = (n: number, one: string, many: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

/** So many games stand there at first. */
const FIRST = 6

/** The page others see, and the preview its owner sees on /me. preview: it stands inside another page, so it has no first heading and nothing to share. */
export function PlayerProfile({ page, preview }: { page: PlayerPage; preview?: boolean }) {
  const { wins, games, earned, made, moments } = page
  const Name = preview ? 'h3' : 'h1', Part = preview ? 'h4' : 'h2'
  const paid = new Map(earned?.games.map((g) => [g.game.mint, g])), known = new Set(games.map((g) => g.game.mint))
  const only = earned?.games.filter((g) => !known.has(g.game.mint)) ?? []
  const [more, setMore] = useState(false), rows = games.length + only.length
  const empty = games.length === 0 && only.length === 0 && moments.length === 0
  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-5">
        <Face n={page.face} size={preview ? 80 : 104} />
        <div className="min-w-0 flex-1 basis-52">
          <Name className={preview ? 'text-3xl wrap-anywhere' : 'text-4xl wrap-anywhere sm:text-5xl'}>{page.name}</Name>
          <p className="mt-1.5 text-[15px] text-ink-2 wrap-anywhere">ploot.games{profilePath(page.handle)}</p>
          <p className="text-[15px] text-ink-3">Here since {month(page.since)}</p>
        </div>
        {!preview && <SharePage handle={page.handle} name={page.name} />}
      </div>

      <dl className={cx('mt-8 grid grid-cols-2 gap-3', earned ? 'sm:grid-cols-4' : 'max-sm:[&>:last-child]:col-span-2 sm:grid-cols-3')}>
        <Tile label="First places" value={wins.rounds.toLocaleString('en-US')} hint="in contests and events" />
        <Tile label="Matches won" value={wins.matches.toLocaleString('en-US')} hint="in public lobbies" />
        <Tile label="Games played" value={games.length.toLocaleString('en-US')} hint={count(games.reduce((n, g) => n + g.runs, 0), 'run that counted', 'runs that counted')} />
        {earned && <Tile label="Earned by playing" value={usd(earned.usd)} hint="at the prices of today" />}
      </dl>

      {empty ? (
        <div className="mt-10"><Nothing title="No runs that count yet" text="Runs and wins in the games of coins stand here. Free try pages and private lobbies are for practice and are not counted."
          action={<div className="flex flex-wrap justify-center gap-2 sm:justify-start"><ButtonLink href="/explore" tone="ink">Find a game</ButtonLink><ButtonLink href="/" className="bg-surface!">Try our games</ButtonLink></div>} /></div>
      ) : (
        <div className="mt-10 grid items-start gap-x-10 gap-y-10 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <section className="min-w-0">
            <Part className="font-display text-2xl font-semibold">Games</Part>
            <ul className="mt-4 space-y-3">
              {games.slice(0, more ? undefined : FIRST).map((g) => <Game key={g.game.mint} game={g.game} coins={paid.get(g.game.mint)?.coins}>
                {count(g.runs, 'run', 'runs')}, last on {day(g.lastAt)}{g.best > 0 && <span className="block">Best {g.scoreLabel.toLowerCase()} <b className="font-semibold text-ink">{g.best.toLocaleString('en-US')}</b></span>}
              </Game>)}
              {only.slice(0, more ? undefined : Math.max(0, FIRST - games.length)).map((g) => <Game key={g.game.mint} game={g.game} coins={g.coins}>Earned here</Game>)}
            </ul>
            {rows > FIRST && !more && <Button className="mt-3 w-full" onClick={() => setMore(true)}>Show all {rows} games</Button>}
          </section>
          {moments.length > 0 && (
            <section className="min-w-0 max-lg:order-first">
              <Part className="font-display text-2xl font-semibold">Best moments</Part>
              <ol className="mt-4 divide-y divide-line rounded-card bg-surface px-5">
                {moments.map((m, i) => (
                  <li key={i} className="flex gap-3.5 py-4">
                    <Mark kind={m.kind} />
                    <div className="min-w-0">
                      <p className="font-semibold leading-snug wrap-anywhere">{m.text}</p>
                      <p className="mt-0.5 text-[15px] text-ink-2 wrap-anywhere"><Link href={gamePath(m.game.mint)} className="rounded-md hover:underline">{m.game.name}</Link>, <time dateTime={new Date(m.at).toISOString().slice(0, 10)}>{day(m.at)}</time></p>
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>
      )}

      {made && made.length > 0 && (
        <section className="mt-10">
          <Part className="font-display text-2xl font-semibold">Coins launched by {page.name}</Part>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {made.map((g) => <li key={g.mint}><Link href={gamePath(g.mint)} className="flex items-center gap-3.5 rounded-card bg-surface p-4 transition hover:bg-sunken"><CoinLogo src={g.logo} size={44} /><span className="min-w-0"><span className="block truncate font-display text-lg font-medium">{g.name}</span><span className="block truncate text-[15px] text-ink-2">{g.symbol}</span></span></Link></li>)}
          </ul>
        </section>
      )}
    </div>
  )
}

function Tile({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="min-w-0 rounded-card bg-surface p-4 sm:p-5">
      <dt className="text-[15px] text-ink-2">{label}</dt>
      <dd className="num mt-1 truncate font-display text-3xl font-semibold leading-tight">{value}</dd>
      <dd className="mt-0.5 text-[13px] text-ink-3">{hint}</dd>
    </div>
  )
}

function Game({ game, coins: got, children }: { game: PlayerPage['games'][number]['game']; coins?: number; children: ReactNode }) {
  return (
    <li className="relative flex items-center gap-4 rounded-card bg-surface p-3 pr-5 transition hover:bg-sunken">
      <Image src={game.cover} alt="" width={176} height={110} sizes="112px" className="h-[70px] w-28 shrink-0 rounded-[16px] object-cover max-sm:h-16 max-sm:w-20" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-display text-lg font-medium leading-snug"><Link href={gamePath(game.mint)} className="after:absolute after:inset-0 after:rounded-card">{game.name}</Link></p>
        <div className="num text-[15px] leading-snug text-ink-2">{children}</div>
        {got !== undefined && got > 0 && <p className="num mt-1 flex items-center gap-1.5 text-[15px] font-semibold"><CoinLogo src={game.logo} size={18} /><span className="min-w-0 wrap-anywhere">{coins(got)} {game.symbol} earned</span></p>}
      </div>
    </li>
  )
}

function Mark({ kind }: { kind: BestMoment['kind'] }) {
  const Icon = { first: TrophyIcon, match: PeopleIcon, badge: FlagIcon, score: SparkIcon }[kind]
  return <span className="grid size-10 shrink-0 place-items-center rounded-full bg-sunken text-ink-2 dark:bg-line/50"><Icon /></span>
}
