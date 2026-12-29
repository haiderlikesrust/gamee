'use client'

import { useCallback, useRef, useState } from 'react'
import { Page } from '@/components/shell'
import { Button, cx, Sheet } from '@/components/ui'
import { PlayTogether, upTo } from '@/components/together/page-bits'
import { ComputerOnly } from '@/components/computer-only'
import { useWallet } from '@/components/wallet'
import { needsComputer } from '@/lib/base-limits'
import { api, compact, playPath, useConfig, usd } from '@/lib/client'
import type { GameDetail, Item, PlaySession } from '@/lib/types'
import { CoinChart } from '../chart/coin-chart'
import { StageSwitch, useStageView } from '../chart/stage-view'
import { fetchAhead, lookAgain, useMarketCap } from '../chart/use-candles'
import { CoinLogo, CopyAddress, IconButton, PayoutsPaused, PlayFullScreen, ShareGame } from './bits'
import { ReportSheet } from './bugs-section'
import { BuildSection } from './build-section'
import { isBuilding } from './build-steps'
import { CoinSection } from './coin-section'
import { CreatorTools } from './creator-tools'
import { EarnHere } from './earn-here'
import { GameHost, useCanFullscreen, useFullscreen, useMuted, type GameHostHandle } from './game-host'
import { GoldPlate, GoldTag } from '../gold'
import { ExpandIcon, MutedIcon, PlayIcon, ShrinkIcon, SoundIcon } from './icons'
import { LiveNow } from './live-now'
import { leading, Overview } from './overview-section'
import { PageNav, useSection } from './page-nav'
import { PrizesSection } from './prizes-section'
import { PurchaseSheet } from './purchase-sheet'
import { RulesSection } from './rules-section'
import { ShopSection } from './shop'
import { StartOver } from './start-over'
import { Stage, useRoomy } from './stage'
import { TradePanel, type TradeHandle } from './trade-panel'
import { inADay } from './units'
import { useFeed, useGame } from './use-game'
import { WIDE } from './wide'

/** The bar at the bottom of a phone is this high, and toasts stay above it. */
const css = '@media (max-width:1023.98px){:root{--dock:calc(5.5rem + env(safe-area-inset-bottom))}}'

const beside = () => window.matchMedia('(min-width: 1024px)').matches

export function GamePage({ initial, payouts: known }: { initial: GameDetail; /** Whether prizes are paid on this site, as of when the page was made. */ payouts: boolean }) {
  const { game, account, every, changed, offline } = useGame(initial)
  const { events, error: feedError } = useFeed(game.mint, every)
  const { data: config } = useConfig()
  const { session } = useWallet()
  const sections = useRef<HTMLDivElement>(null)
  const [section, go] = useSection(sections)
  const { view, show, game: met } = useStageView(section)
  const [running, setRunning] = useState(false)
  const [reporting, setReporting] = useState(false)
  /** The game keeps something for this player, and the question whether to delete it is open. */
  const [saved, setSaved] = useState(false), [startingOver, setStartingOver] = useState(false)
  const [buying, setBuying] = useState<Item | null>(null)
  /** The trade sheet of a small screen, and how many coins it should start with. */
  const [trading, setTrading] = useState<{ coins?: number } | null>(null)
  const [muted, setMuted] = useMuted()
  const full = useFullscreen()
  const canFull = useCanFullscreen()
  const roomy = useRoomy()
  const host = useRef<GameHostHandle>(null)
  const stage = useRef<HTMLDivElement>(null)
  const trade = useRef<TradeHandle>(null)

  const toStage = () => { show('game'); stage.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }) }
  const openTrade = useCallback((coins?: number) => {
    if (document.fullscreenElement) void document.exitFullscreen()
    if (!beside()) return setTrading({ coins })
    stage.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    if (coins === undefined) trade.current?.focus()
    else void trade.current?.fillFor(coins)
  }, [])
  const onOpen = useCallback((what: 'trade' | 'leaderboard') => {
    if (what === 'trade') return openTrade()
    if (document.fullscreenElement) void document.exitFullscreen()
    go('prizes')
  }, [openTrade, go])
  // On a phone the game is not on this page, so a report opens a session of its own.
  const getSession = useCallback(() => host.current?.session() ?? api<PlaySession>(`/api/games/${game.mint}/session`, { method: 'POST' }).then((s) => s.sessionId), [game.mint])
  const onTraded = useCallback(() => {
    const look = () => { changed(); lookAgain(game.mint) }
    look()
    setTimeout(look, 2500)
  }, [changed, game.mint])

  const player = account?.player ?? null, marketCap = useMarketCap(game)
  const payouts = config?.payoutsEnabled ?? known
  // Until the first version is out there is nothing to open.
  const playable = game.versionN !== null
  const lead = leading(game)
  const live = lead?.state === 'running' && lead.every === 'event'
  // A coin that was launched somewhere else can be here before it has a game. Then its page is about the coin.
  const { hasGame } = game

  return (
    <Page className={WIDE}>
      <style>{css}</style>
      <header className={cx('flex flex-wrap items-center gap-x-4 gap-y-3 pb-4 pt-1 lg:flex-nowrap', game.platform && 'relative on-gold mb-4 pb-3! pt-3!')}>
        {game.platform && <GoldPlate className="-inset-x-3 inset-y-0 rounded-[28px]" />}
        <CoinLogo src={game.logo} size={56} preload />
        <div className="min-w-0 max-lg:flex-1">
          {game.platform && <GoldTag className="mb-1" />}
          <h1 className="truncate pb-0.5 text-[28px] sm:text-[34px]">{game.name}</h1>
          <p className="num flex flex-wrap items-baseline gap-x-2.5 text-[15px] text-ink-2">
            <span className="font-semibold text-ink">${game.symbol}</span>
            <span>{usd(marketCap)} market cap</span>
            {game.change24h !== null && Math.abs(game.change24h) >= 0.05 && <span className={game.change24h >= 0 ? 'text-up' : 'text-down'}><span className="sr-only">{inADay(game.createdAt)} </span>{game.change24h >= 0 ? '+' : ''}{game.change24h.toFixed(1)}%</span>}
            {game.players24h > 0 && <span className="max-sm:hidden">{compact(game.players24h)} {game.players24h === 1 ? 'player' : 'players'} today</span>}
            {upTo(game) && <span className="max-sm:hidden">{upTo(game)}</span>}
          </p>
          <CopyAddress value={game.mint} label="Coin address" className="-my-1.5 text-[15px] sm:hidden" />
        </div>
        {playable && <PlayFullScreen mint={game.mint} className="max-sm:hidden lg:ml-4" />}
        <div className="flex items-center gap-x-4 text-[15px] max-lg:w-full max-sm:hidden lg:ml-auto">
          <CopyAddress value={game.mint} label="Coin address" />
          <Links links={game.links} />
          <span className="flex items-center"><ShareGame mint={game.mint} name={game.name} /></span>
        </div>
      </header>
      {offline && <p role="status" className="mb-4 rounded-2xl bg-down-soft px-5 py-3 text-[15px] text-down">Could not refresh this page. The numbers may be a little old, we keep trying.</p>}
      <PayoutsPaused on={game.payoutsPaused} className="mb-4" />

      <div ref={stage} className="grid grid-cols-1 gap-5 scroll-mt-4 lg:grid-cols-[minmax(0,1fr)_352px]">
        {/* What can be earned and the trade panel can be higher than the game. Then the game stays in view next to them. */}
        <div className="min-w-0 lg:sticky lg:top-4 lg:self-start">
          {hasGame && <StageSwitch view={view} onShow={show} onNear={() => fetchAhead(game.mint, game.createdAt)} className="mb-2.5 sm:w-fit" />}
          <Stage game={game} chart={(view === 'chart' || !hasGame) && <CoinChart mint={game.mint} symbol={game.symbol} launchedAt={game.createdAt} onBuy={openTrade} brief className="size-full" />}>
            {/* Behind the chart a game is paused and moved out of the frame, where the browser stops drawing it. It keeps its size and its run. */}
            {roomy && met && hasGame ? <div inert={view === 'chart'} className={cx('absolute inset-0', view === 'chart' && '-translate-x-full')}><ComputerOnly on={needsComputer(game.template)} name={game.name} cover={game.cover}><GameHost ref={host} game={game} account={account} onOpen={onOpen} onChanged={changed} onRunning={setRunning} onSaved={setSaved} paused={view === 'chart' || reporting || startingOver || buying !== null || trading !== null} className="absolute inset-0 size-full" /></ComputerOnly></div> : null}
          </Stage>
          <div className="mt-2 flex min-h-11 items-center gap-3">
            <p className="num min-w-0 text-[15px] text-ink-2 sm:px-1">
              {!hasGame ? 'This coin has no game yet. You can trade it here.' : view === 'chart' && running ? 'Your run is paused. Go back to the game and it waits for you there.' : playable ? `Free to play, also without a wallet. ${game.symbol} is the money in it.` : 'The starting game is being published. It opens here by itself.'}
            </p>
            {roomy && hasGame && view === 'game' && <div className="ml-auto flex sm:-mr-2">
              {saved && !running && <Button tone="ghost" size="sm" className="h-10!" onClick={() => setStartingOver(true)}>Start over</Button>}
              <IconButton label={muted ? 'Turn sound on' : 'Turn sound off'} onClick={() => setMuted(!muted)}>{muted ? <MutedIcon /> : <SoundIcon />}</IconButton>
              {/* Keeps a run going that was started here. */}
              {canFull && <IconButton label={full ? 'Leave fullscreen' : 'Fullscreen, without leaving this page'} onClick={() => host.current?.toggleFullscreen()}>{full ? <ShrinkIcon /> : <ExpandIcon />}</IconButton>}
            </div>}
          </div>
          <PlayTogether game={game} />
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          {hasGame && <EarnHere game={game} player={player} payouts={payouts} onMore={() => go('prizes')} onGet={openTrade} />}
          <TradePanel ref={trade} game={game} account={account} onDone={onTraded} className="flex-1 max-lg:hidden" />
        </div>
      </div>

      <LiveNow game={game} wallet={session} onMore={() => go('prizes')} />

      {hasGame && session !== null && session === game.creator && <CreatorTools game={game} />}

      <div ref={sections} className="mt-4 scroll-mt-0 sm:mt-6">
        {hasGame && <PageNav section={section} onGo={go} live={live} building={isBuilding(game)}>
          <Button onClick={() => openTrade()}>Trade {game.symbol}</Button>
          {playable && <Button tone="ink" onClick={toStage}><PlayIcon />Play</Button>}
        </PageNav>}
        {!hasGame ? <div id="coin" className="pb-6 pt-7 sm:pt-9"><CoinSection noChart game={game} config={config} onRules={() => go('rules')} onBuy={openTrade} /></div> : <div key={section} id={section} className="animate-swap pb-6 pt-7 sm:pt-9">
          {section === 'overview' && <Overview game={game} config={config} events={events} wallet={session} player={player} payouts={payouts} onGo={go} onGet={openTrade} />}
          {section === 'rules' && <RulesSection game={game} config={config} player={player} payouts={payouts} onGet={openTrade} />}
          {section === 'prizes' && <PrizesSection game={game} config={config} wallet={session} player={player} payouts={payouts} />}
          {section === 'shop' && <ShopSection game={game} player={player} onBuy={setBuying} />}
          {section === 'build' && <BuildSection game={game} events={events} feedError={feedError} config={config} onReport={() => setReporting(true)} getSession={playable ? getSession : undefined} onSent={changed} />}
          {section === 'coin' && <CoinSection game={game} config={config} onRules={() => go('rules')} onBuy={openTrade} />}
        </div>}
      </div>

      <div className={cx('fixed inset-x-0 bottom-0 z-30 flex gap-2.5 bg-surface px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 shadow-[0_-1px_0_var(--line)] sm:px-8 lg:hidden')}>
        {playable && <a href={playPath(game.mint)} className="inline-flex h-14 flex-1 items-center justify-center gap-2 rounded-[20px] bg-ink text-lg font-semibold text-bg transition active:scale-[0.98]"><PlayIcon className="size-5.5" />Play</a>}
        <Button tone="coin" size="lg" className="flex-1" onClick={() => openTrade()}>Trade {game.symbol}</Button>
      </div>

      <Sheet open={trading !== null} onClose={() => setTrading(null)} title={`Trade ${game.symbol}`}>
        <TradePanel bare game={game} account={account} wanted={trading?.coins} onDone={() => { onTraded(); if (session) setTrading(null) }} />
      </Sheet>
      <PurchaseSheet game={game} item={buying} account={account} onClose={(bought) => { setBuying(null); if (bought) changed() }} onTrade={() => { setBuying(null); openTrade() }} />
      <StartOver open={startingOver} onClose={() => setStartingOver(false)} name={game.name} wallet={session} go={async () => { await host.current?.startOver() }} />
      <ReportSheet open={reporting} onClose={() => setReporting(false)} mint={game.mint} version={game.versionN} onSent={changed} getSession={getSession} />
    </Page>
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
