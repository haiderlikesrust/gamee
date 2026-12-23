'use client'

import { useCallback, useRef, useState } from 'react'
import { CoinUse } from '@/components/coin-in-game'
import { Page } from '@/components/shell'
import { cx, Tabs } from '@/components/ui'
import { useWallet } from '@/components/wallet'
import { compact, shortAddress, useConfig, usd } from '@/lib/client'
import type { GameDetail } from '@/lib/types'
import { CoinLogo, Copy, IconButton, PlayFullScreen, SectionHead } from './bits'
import { Bugs, ReportSheet } from './bugs-section'
import { LiveFeed, madeBy, PatchNotes, Timeline } from './build-section'
import { CoinFacts } from './coin-section'
import { CreatorTools } from './creator-tools'
import { GameHost, useCanFullscreen, useFullscreen, useMuted, type GameHostHandle } from './game-host'
import { ExpandIcon, MutedIcon, ShrinkIcon, SoundIcon } from './icons'
import { Leaderboard, Tiers } from './players-section'
import { PriceChart } from './price-chart'
import { Shop } from './shop'
import { TradePanel, type TradeHandle } from './trade-panel'
import { useFeed, useGame } from './use-game'

type Tab = 'trade' | 'build' | 'coin' | 'players'

export function GamePage({ initial }: { initial: GameDetail }) {
  const { game, account, every, changed, offline } = useGame(initial)
  const { events, error: feedError, refresh: refreshFeed } = useFeed(game.slug, every)
  const { data: config } = useConfig()
  const { session } = useWallet()
  const [tab, setTab] = useState<Tab>('trade')
  const [reporting, setReporting] = useState(false)
  const [muted, setMuted] = useMuted()
  const full = useFullscreen()
  const canFull = useCanFullscreen()
  const host = useRef<GameHostHandle>(null)
  const trade = useRef<TradeHandle>(null)
  const tradeBox = useRef<HTMLDivElement>(null)
  const board = useRef<HTMLDivElement>(null)

  const show = useCallback((what: Tab, box: React.RefObject<HTMLDivElement | null>) => {
    setTab(what)
    // Wait for the tab to be shown before scrolling to what is in it.
    requestAnimationFrame(() => box.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
  }, [])
  const onOpen = useCallback((what: 'trade' | 'leaderboard') => {
    if (document.fullscreenElement) void document.exitFullscreen()
    if (what === 'trade') { show('trade', tradeBox); trade.current?.focus() } else show('players', board)
  }, [show])
  const getSession = useCallback(() => host.current?.session() ?? Promise.reject(new Error('The game is still loading. Try again in a moment.')), [])
  const getCoins = (n: number) => { show('trade', tradeBox); void trade.current?.fillFor(n) }
  const onTraded = useCallback(() => { changed(); setTimeout(changed, 2500) }, [changed])

  const creator = session !== null && session === game.creator
  // Until the first version is out there is nothing to open.
  const playable = game.versionN !== null
  const on = (t: Tab) => cx(tab !== t && 'max-lg:hidden')

  return (
    <Page className="pb-6">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-3 pb-5 pt-2 lg:flex-nowrap">
        <CoinLogo src={game.logo} size={56} preload />
        <div className="min-w-0 max-lg:flex-1">
          <h1 className="truncate text-[28px] sm:text-[32px]">{game.name}</h1>
          <p className="num flex flex-wrap items-baseline gap-x-2 text-[15px] text-ink-2">
            <span className="font-semibold text-ink">${game.symbol}</span>
            <span>{usd(game.marketCapUsd)} market cap</span>
            {game.change24h !== null && <span className={game.change24h >= 0 ? 'text-up' : 'text-down'}>{game.change24h >= 0 ? '+' : ''}{game.change24h.toFixed(1)}%</span>}
            {game.players24h > 0 && <span className="max-sm:hidden">{compact(game.players24h)} {game.players24h === 1 ? 'player' : 'players'} today</span>}
          </p>
        </div>
        {playable && <PlayFullScreen slug={game.slug} className="max-sm:hidden lg:ml-3" />}
        <div className="flex items-center gap-4 text-[13px] max-lg:w-full max-sm:hidden lg:ml-auto">
          {game.mint && <Copy value={game.mint} label="Coin address">{shortAddress(game.mint)}</Copy>}
          <Links links={game.links} />
        </div>
      </header>
      {offline && <p role="status" className="mb-4 rounded-2xl bg-down-soft px-5 py-3 text-[15px] text-down">Could not refresh this page. The numbers may be a little old, we keep trying.</p>}

      <div className="grid grid-cols-1 gap-x-6 gap-y-5 lg:grid-cols-[minmax(0,1fr)_352px]">
        <div className="min-w-0">
          <GameHost ref={host} game={game} account={account} onOpen={onOpen} onChanged={changed} paused={reporting}
            className="aspect-[4/5] max-h-[68dvh] w-full rounded-card sm:aspect-[16/10] sm:max-h-none" />
          <div className="mt-3 flex min-h-10 items-center gap-2 sm:px-1">
            {playable && <PlayFullScreen slug={game.slug} className="min-w-0 flex-1 sm:hidden" />}
            <Controls controls={game.controls} />
            <div className="ml-auto flex sm:-mr-2">
              <IconButton label={muted ? 'Turn sound on' : 'Turn sound off'} onClick={() => setMuted(!muted)}>{muted ? <MutedIcon /> : <SoundIcon />}</IconButton>
              {/* Keeps a run going that was started here. On phones the large button is the way to a full screen. */}
              {canFull && <IconButton label={full ? 'Leave fullscreen' : 'Fullscreen, without leaving this page'} onClick={() => host.current?.toggleFullscreen()} className="max-sm:hidden">{full ? <ShrinkIcon /> : <ExpandIcon />}</IconButton>}
            </div>
          </div>
        </div>

        <div className="lg:hidden">
          <Tabs label="Game page sections" value={tab} onChange={setTab} options={[{ id: 'trade', label: 'Trade' }, { id: 'build', label: 'Build' }, { id: 'coin', label: 'Coin' }, { id: 'players', label: 'Players' }]} />
        </div>

        <div ref={tradeBox} className={cx('flex flex-col gap-4 scroll-m-4', on('trade'))}>
          <TradePanel ref={trade} game={game} account={account} onDone={onTraded} className="lg:flex-1" />
          <CoinUse symbol={game.symbol} economy={game.economy} tier={account?.player.wallet ? account.player.tier : undefined} onGo={() => setTab('players')} />
        </div>
      </div>

      {creator && <div className={cx('mt-10 lg:mt-16', tab !== 'build' && 'max-lg:hidden')}><CreatorTools game={game} onChanged={() => { changed(); refreshFeed() }} /></div>}

      <section className={cx('mt-8 lg:mt-16', on('build'))}>
        <SectionHead title="The build">{madeBy(game, config)}</SectionHead>
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,400px)]">
          <Timeline game={game} />
          <LiveFeed game={game} events={events} error={feedError} />
        </div>
        <div className="mt-6"><PatchNotes versions={game.versions} liveN={game.versionN} /></div>
      </section>

      <section className={cx('mt-8 lg:mt-16', on('coin'))}>
        <SectionHead title="The coin">{`${usd(game.volumeUsd)} traded so far`}</SectionHead>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,400px)]">
          <div className="rounded-card bg-surface p-5 sm:p-6">
            <PriceChart slug={game.slug} symbol={game.symbol} marketCapUsd={game.marketCapUsd} change24h={game.change24h} every={every === 3000 ? 10_000 : 30_000} />
          </div>
          <CoinFacts game={game} config={config} />
        </div>
        {game.mint && <p className="mt-4 px-1 text-[13px] text-ink-3 sm:hidden"><Copy value={game.mint} label="Coin address">Coin address {shortAddress(game.mint)}</Copy></p>}
      </section>

      <section id="tiers" className={cx('mt-8 scroll-mt-6 lg:mt-16', on('players'))}>
        <SectionHead title="Holder tiers">Hold more {game.symbol}, play with more.</SectionHead>
        <Tiers game={game} player={account?.player ?? null} onGet={getCoins} />
      </section>

      {game.economy.items.length > 0 && (
        <section id="shop" className={cx('mt-8 scroll-mt-6 lg:mt-16', on('players'))}>
          <SectionHead title="Shop">Buy here or inside the game. The coins go to the game treasury.</SectionHead>
          <Shop game={game} player={account?.player ?? null} onBuy={(item) => host.current?.buy(item)} />
        </section>
      )}

      <div className="mt-6 grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <div ref={board} className={cx('scroll-m-4', on('players'))}><Leaderboard game={game} wallet={session} /></div>
        <div className={on('build')}><Bugs game={game} onReport={() => setReporting(true)} getSession={playable ? getSession : undefined} onSent={changed} /></div>
      </div>

      <ReportSheet open={reporting} onClose={() => setReporting(false)} slug={game.slug} version={game.versionN} onSent={changed} getSession={getSession} />
    </Page>
  )
}

function Controls({ controls }: { controls: GameDetail['controls'] }) {
  if (controls.length === 0) return null
  return (
    <dl className="flex min-w-0 flex-wrap gap-x-4 gap-y-1 text-[13px] max-sm:hidden">
      {controls.slice(0, 6).map((c) => (
        <div key={`${c.keys}${c.action}`} className="flex gap-1.5"><dt className="font-semibold">{c.keys}</dt><dd className="text-ink-2">{c.action}</dd></div>
      ))}
    </dl>
  )
}

const LINK_NAMES = { x: 'X', telegram: 'Telegram', website: 'Website' } as const

/** Written by a stranger, so only plain web addresses become links. */
function Links({ links }: { links: GameDetail['links'] }) {
  const safe = (Object.keys(LINK_NAMES) as (keyof typeof LINK_NAMES)[]).flatMap((k) => {
    const raw = links[k]?.trim()
    if (!raw) return []
    const url = URL.parse(raw.includes('://') ? raw : k === 'x' && raw.startsWith('@') ? `https://x.com/${raw.slice(1)}` : `https://${raw}`)
    return url && (url.protocol === 'https:' || url.protocol === 'http:') ? [{ name: LINK_NAMES[k], href: url.href }] : []
  })
  return safe.map((l) => <a key={l.name} href={l.href} target="_blank" rel="noopener noreferrer nofollow ugc" className="flex min-h-10 min-w-10 items-center justify-center font-medium text-ink-2 hover:text-ink">{l.name}</a>)
}
