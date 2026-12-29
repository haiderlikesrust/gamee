'use client'

import Link from 'next/link'
import Image from 'next/image'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { togetherMenu } from '@/components/together/lines'
import { LinkCard } from '@/components/together/link-card'
import { LobbyPanel } from '@/components/together/lobbies'
import { lateNews } from '@/components/together/room-words'
import { RoomWindow } from '@/components/together/room-window'
import { intoLobby, OTHERS_HASH, readGoal, roomBefore, setHash, useRoom } from '@/components/together/use-room'
import { Button, cx, Sheet } from '@/components/ui'
import { useWallet } from '@/components/wallet'
import { coins, compact, gamePath, useConfig, usd } from '@/lib/client'
import { roomPath, type MatchGot, type RoomWay } from '@/lib/rooms'
import type { GameDetail, PlayerState } from '@/lib/types'
import { CoinLogo, IconButton, PayoutsPaused, ShareGame, StillLeft, TimeLeft, useBrowser } from './bits'
import { emptyHands, notYet, restLine } from './contest-lines'
import { CENT, cents, countsWhen, earnTitle, nextRun, pays, standingIn, waysOf, winningIn, type NextRun, type RunResult, type Standing } from './earn'
import { EarnSheet } from './earn-sheet'
import { GameHost, useCanFullscreen, useFullscreen, useMuted, type GameHostHandle, type Strip } from './game-host'
import { AgainIcon, BackIcon, BagIcon, ExpandIcon, MutedIcon, PeopleIcon, ShrinkIcon, SoundIcon, TrophyIcon } from './icons'
import { AddToHomeScreen, InstallButton, isApp } from './install'
import { leading } from './overview-section'
import { ShopSection } from './shop'
import { StartOver } from './start-over'
import { TradePanel } from './trade-panel'
import { useGame } from './use-game'


type Panel = 'trade' | 'shop' | 'prizes' | 'over' | 'lobbies' | null

/** The end of a run plays out before the score screen. Moving the picture sooner would show. */
const DOCK_MS = 1700
/** A press that goes back into the game lands before the game grows, or its button would move away from under the finger. */
const RELEASE_MS = 350

/**
 * Keeps the game off a notch. Chromium tells a sandboxed frame nothing about the notch, so
 * there the frame itself stays clear of it. iOS does tell the frame, and the game moves its
 * own buttons, so there the picture can run to the edge.
 */
export const SAFE = '[--left:env(safe-area-inset-left)] [--right:env(safe-area-inset-right)] [--top:env(safe-area-inset-top)] [--bottom:env(safe-area-inset-bottom)] supports-[-webkit-touch-callout:none]:[--left:0px] supports-[-webkit-touch-callout:none]:[--right:0px] supports-[-webkit-touch-callout:none]:[--top:0px] supports-[-webkit-touch-callout:none]:[--bottom:0px]'
/** Height of the strip above the game. */
const BAR = '[--bar:calc(4rem+env(safe-area-inset-top))] [@media(max-height:520px)]:[--bar:calc(3.25rem+env(safe-area-inset-top))]'
/** The same on a phone while something can be earned: what it is gets a line of its own under the buttons. */
const TALL_BAR = 'max-sm:[--bar:calc(6.5rem+env(safe-area-inset-top))]'
/** A phone held sideways has width to spare and no height, and a score screen needs all of it. There the strip stands on the left, and this is its width. */
const SIDE_BAR = '[--bar:calc(4rem+env(safe-area-inset-left))]'
/** page.tsx has the same words, for the toasts. */
const SIDEWAYS = '(max-height: 520px) and (min-aspect-ratio: 4/3)'
const onTurn = (cb: () => void) => { const m = window.matchMedia(SIDEWAYS); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb) }
export const useSideways = () => useSyncExternalStore(onTurn, () => window.matchMedia(SIDEWAYS).matches, () => false)

// ---- Real fullscreen -------------------------------------------------------

const STAY = 'ploot:no-fullscreen'
const wantsWindow = () => { try { return localStorage.getItem(STAY) === '1' } catch { return false } }
const rememberWindow = (on: boolean) => { try { if (on) localStorage.setItem(STAY, '1'); else localStorage.removeItem(STAY) } catch { /* storage is blocked, so this is asked again next time */ } }

/** The whole page goes fullscreen, not only the game, so the coin panel and wallet windows keep working there. */
const goFull = () => document.documentElement.requestFullscreen({ navigationUI: 'hide' })

/**
 * The whole window is the game. Between runs the bar has its own strip above the game, or on the
 * left on a phone held sideways, so it never covers the buttons a game draws. During a run it is
 * gone. A small handle at the top edge pauses the game and brings it back.
 */
export function PlayerWindow({ initial, behind, payouts: known, rooms = false }: { initial: GameDetail; /** The game's own background colour, seen next to a notch. */ behind?: string; /** Whether prizes are paid on this site, as of when the page was made. */ payouts: boolean; /** This site can let people play together. Without it a link to a room opens the game, and nothing here speaks of others. */ rooms?: boolean }) {
  const { game, account, changed } = useGame(initial)
  const { data: config } = useConfig()
  const { session, address } = useWallet()
  const [muted, setMuted] = useMuted()
  const [panel, setPanel] = useState<Panel>(null)
  const [helping, setHelping] = useState(false)
  /** The game keeps something for this player. */
  const [saved, setSaved] = useState(false)
  const [docked, setDocked] = useState(true)
  /** The bar was asked for during a run. The game waits until the player goes back to it. */
  const [held, setHeld] = useState(false)
  /** What the last run was worth. It stays in the bar until the next one starts. */
  const [last, setLast] = useState<RunResult | null>(null)
  const full = useFullscreen()
  const can = useCanFullscreen()
  const side = useSideways()
  const [app, setApp] = useState(false)
  const host = useRef<GameHostHandle>(null)
  const root = useRef<HTMLDivElement>(null)
  const bar = useRef<HTMLElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => setApp(isApp()), [])

  // The site header and footer are still in the page behind the game. Take them out of the tab order.
  useEffect(() => {
    const main = root.current?.closest('main')
    const others = [...(main?.parentElement?.children ?? [])].filter((el): el is HTMLElement => el instanceof HTMLElement && ['HEADER', 'FOOTER', 'P', 'A'].includes(el.tagName))
    others.forEach((el) => { el.inert = true })
    return () => others.forEach((el) => { el.inert = false })
  }, [])

  // On a phone the browser's own bars take a real part of the picture, and games there are expected to fill the
  // screen. On a computer it would hide other windows, and Escape would leave it on every pause, so there it stays a
  // button. Only the first run or match of a visit asks, and never after somebody chose the window.
  const asked = useRef(false)
  const fullOnce = useCallback(() => {
    if (asked.current) return
    asked.current = true
    if (window.matchMedia('(pointer: coarse)').matches && document.fullscreenEnabled && !document.fullscreenElement && !isApp() && !wantsWindow()) goFull().catch(() => { /* the browser said no, and the game already fills the window */ })
  }, [])

  // ---- With others ------------------------------------------------------------

  const [news, setNews] = useState<{ id: number; text: string } | null>(null)
  const live = useRef({ game, changed })
  useEffect(() => { live.current = { game, changed } })
  const { link, view, enter, close: closeRoom } = useRoom({ mint: game.mint, who: session, told: useCallback((got: MatchGot, current: boolean) => {
    live.current.changed()
    const text = current ? null : lateNews(got, live.current.game)
    if (text) setNews({ id: Date.now(), text })
  }, []) })
  /**
   * What the window shows. first: nobody has read the address yet, and until then no game is loaded that may not be wanted.
   * card: somebody was sent a link and has not said yes. room: he is on his way into a room or in it.
   */
  const [place, setPlace] = useState<'first' | 'alone' | 'card' | 'room'>(rooms ? 'first' : 'alone')
  const invited = useRef<string | null>(null)
  const canRoom = useRef(rooms)
  const follow = useCallback(() => {
    const goal = readGoal(location.hash), before = goal === null ? roomBefore(live.current.game.mint) : null
    if (before) { setPlace('room'); return enter({ want: 'any', code: before }) }
    if (goal === null) return setPlace((p) => (p === 'first' ? 'alone' : p))
    if (goal === 'friends') { setPlace('room'); return enter({ want: 'friends' }) }
    if (goal === 'others') { setHash(''); setPlace('alone'); return enter({ want: 'any' }) }
    if ('lobby' in goal) {
      // A link from yesterday can name a way that the creator has taken out. Then it is whatever is played now.
      const w = live.current.game.together?.ways.find((x) => (x.format ?? x.way) === goal.lobby)
      setHash(''); setPlace('room')
      return enter(w ? intoLobby(w) : { want: 'open' })
    }
    invited.current = goal.code
    setPlace('card')
  }, [enter])
  useEffect(() => {
    if (!canRoom.current) return
    follow()
    const turned = () => { if (location.hash !== '' && location.hash !== `#room=${invited.current}`) follow() }
    window.addEventListener('hashchange', turned)
    return () => window.removeEventListener('hashchange', turned)
  }, [follow])

  const toAlone = useCallback(() => {
    closeRoom()
    invited.current = null
    if (location.hash) setHash('')
    setPlace('alone')
    setDocked(true)
  }, [closeRoom])
  // The code of a room of friends is the address, so whoever copies it or loads the page again gets back there.
  const { step, code, open, out } = view ?? { step: null, code: null, open: true, out: null }
  useEffect(() => {
    if (step !== 'in') return
    setPlace('room')
    if (code && !open) { invited.current = code; setHash(roomPath('', code).slice(roomPath('', code).indexOf('#'))) } else if (code && location.hash) {
      // Friends went to an open match together, and loading the page again must not lead one of them back alone.
      invited.current = null; setHash('')
    }
  }, [step, code, open])
  useEffect(() => {
    if (!out) return
    if (out.is === 'left') toAlone()
    if (out.is !== 'alone') return
    const { why } = out
    toAlone()
    // The menu of the game has asked, so the game answers with a run.
    host.current?.alone(why)
  }, [out, toAlone])
  // Whoever comes second waits in a room. The first one is in the middle of a run alone and has to hear of it.
  const alone = place === 'alone' && !docked && !!game.together?.ways.length && !game.together.rests, someone = game.here > 0, before = useRef(someone)
  useEffect(() => {
    if (alone && someone && !before.current) host.current?.say('Somebody is here to play with. End your run and press Play.')
    before.current = someone
  }, [alone, someone])
  const looking = step === 'asking' && place === 'alone'
  const inRoom = place === 'room' && view !== null
  const join = () => { fullOnce(); setPlace('room'); enter({ want: 'friends', code: invited.current! }) }
  const together = (want: 'any' | 'friends' | 'list', way: RoomWay | null, format?: string) => {
    if (looking) return
    if (want === 'list') return setPanel('lobbies')
    fullOnce()
    if (want === 'friends') setPlace('room')
    enter({ want, ...(way && { way }), ...(format && { format }) })
  }

  // ---- Runs -----------------------------------------------------------------

  const isHeld = useRef(false)
  useEffect(() => { isHeld.current = held }, [held])
  const onRunning = useCallback((on: boolean) => {
    clearTimeout(timer.current)
    if (!on) {
      // Already on screen when the run was ended from the pause menu, so it just stays.
      if (isHeld.current) setDocked(true)
      else timer.current = setTimeout(() => setDocked(true), DOCK_MS)
      return
    }
    setHeld(false)
    setDocked(false)
    setLast(null)
    fullOnce()
  }, [fullOnce])
  useEffect(() => () => clearTimeout(timer.current), [])

  // Fullscreen was for the game, and the other pages have no button that ends it.
  useEffect(() => () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => { /* it has just ended by itself */ }) }, [])

  // A press inside the game takes the focus away from this page. That is the player going back.
  useEffect(() => {
    if (!held) return
    bar.current?.focus({ preventScroll: true })
    let t: ReturnType<typeof setTimeout>
    const left = () => { t = setTimeout(() => { if (document.activeElement?.tagName === 'IFRAME') setHeld(false) }, RELEASE_MS) }
    window.addEventListener('blur', left)
    return () => { window.removeEventListener('blur', left); clearTimeout(t) }
  }, [held])

  const toggleFull = () => {
    rememberWindow(full)
    void (full ? document.exitFullscreen() : goFull()).then(() => { if (!held) host.current?.focus() }, () => {})
  }

  /** So many coins are missing before a run can pay, so the trade starts with the price of that many. */
  const [wanted, setWanted] = useState<number>()
  const openTrade = (missing?: number) => { setWanted(missing); setPanel('trade') }

  const close = () => setPanel(null)
  const onTraded = () => {
    // Without a wallet that press only connected one. The amount is still in the panel, so it stays.
    if (address) close()
    changed()
    setTimeout(changed, 2500)
  }
  const balance = account ? Math.floor(account.player.balance) : 0

  const player = account?.player ?? null
  const ways = waysOf(game)
  /** What the run that is about to start can bring. Null when nothing here pays this player. */
  const next = nextRun(game, player), stands = standingIn(game, ways.filter((w) => countsWhen(w, 'alone')), player)
  const lead = leading(game)
  const soon = !next && lead?.state === 'waiting' && lead.every === 'event' ? lead : null
  /** Something is on or about to start, so the bar has a line about it. */
  const prize = next !== null || soon !== null
  const onOffer = (
    <button type="button" onClick={() => setPanel('prizes')} className="num flex h-9 min-w-0 max-w-full items-center gap-2 rounded-full px-3 text-[14px] hover:bg-sunken sm:text-[15px] dark:hover:bg-line/60">
      {prize && <span className="grid size-6 shrink-0 place-items-center rounded-lg bg-pot-prizes text-white"><TrophyIcon className="size-3.5" /></span>}
      <span className="min-w-0 truncate text-ink-2">{looking ? 'Looking for the others' : last && next ? <Brought game={game} wallet={session} last={last} player={player} /> : next ? <CanBring game={game} next={next} at={stands} />
        : soon ? <><b className="font-semibold text-ink">{soon.name}</b>{soon.prizeUsd >= CENT && `, ${usd(cents(soon.prizeUsd))} in prizes`}, starts in <TimeLeft ts={soon.startsAt} /></>
        : player?.wallet === game.creator && ways.length > 0 ? 'Your own game cannot pay you'
        // A run alone brings nothing now, and a match does.
        : rooms && !!game.together?.ways.length && ways.some((w) => pays(w) && !countsWhen(w, 'alone')) ? (game.here > 0 ? `Play with others to earn ${game.symbol}` : `Matches with others earn ${game.symbol}. Nobody else is here now.`)
        : !game.prizes.open ? 'Prizes start with the first version'
        : stands.is === 'rests' ? restLine(stands.from) : `No ${game.symbol} to earn here right now`}</span>
    </button>
  )

  const strip = ({ notice, update }: Strip) => (
    <nav ref={bar} tabIndex={-1} aria-label="Game"
      className={cx('relative flex h-full touch-none select-none items-center gap-1 outline-none', side
        ? 'flex-col pb-[max(0.5rem,env(safe-area-inset-bottom))] pl-[env(safe-area-inset-left)] pt-[max(0.5rem,env(safe-area-inset-top))]'
        : 'pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] pt-[env(safe-area-inset-top)] sm:gap-1.5 sm:pl-[max(1rem,env(safe-area-inset-left))] sm:pr-[max(1rem,env(safe-area-inset-right))]', !side && prize && 'max-sm:pb-10')}>
      <Link href={gamePath(game.mint)} className={cx('flex h-10 min-w-10 items-center justify-center gap-1.5 rounded-full font-semibold hover:bg-sunken dark:hover:bg-line/60', side ? 'shrink-0' : 'sm:shrink sm:pl-2 sm:pr-4')}>
        <BackIcon className="size-5 shrink-0 text-ink-2" />
        <span className="sr-only">Back to the page of </span><span className={side ? 'sr-only' : 'truncate max-sm:sr-only'}>{game.name}</span>
      </Link>
      <div className="flex min-w-0 flex-1 items-center justify-center">
        {/* On a phone it has a line of its own, and that is only there when there is something to say. */}
        {!side && !notice && <div className={cx('min-w-0 max-sm:absolute max-sm:inset-x-2 max-sm:bottom-1.5 max-sm:flex max-sm:justify-center', !prize && 'max-sm:hidden')}>{onOffer}</div>}
        {!side && notice && <p role="status" key={notice.id} className={cx('line-clamp-3 animate-sheet-in px-1 text-center text-[13px] font-medium leading-tight sm:text-[15px]', notice.tone === 'bad' && 'text-down')}>{notice.text}</p>}
      </div>
      {/* On a phone the news takes the place of the buttons for a moment. The way back always stays. */}
      <div className={cx('flex items-center gap-1', side ? 'flex-col' : cx('min-w-0 max-sm:gap-0.5 sm:shrink-0 sm:gap-1.5', notice && 'max-sm:hidden'))}>
        {update && <Button tone="ink" size="sm" className={cx('h-10! rounded-full!', side && 'px-1.5! text-[13px]!')} onClick={update.load}><span>Update<span className={side ? 'sr-only' : 'max-sm:sr-only'}> to version {update.version}</span></span></Button>}
        <button type="button" onClick={() => openTrade()}
          className={cx('num flex items-center bg-sunken font-semibold hover:bg-line dark:bg-line/60 dark:hover:bg-line', side ? 'w-13 shrink-0 flex-col gap-0.5 rounded-2xl px-1 py-1.5 text-xs' : cx('h-10 min-w-0 gap-2 rounded-full pl-2 pr-4 text-[15px]', update && 'max-sm:pl-4'))}>
          <CoinLogo src={game.logo} size={24} className={cx((update || saved) && !side && 'max-sm:hidden')} />
          <span className={cx('max-w-full truncate', side && '[@media(max-height:300px)]:sr-only')}>{balance > 0 ? compact(balance) : 'Get'}<span className={cx(side && 'sr-only')}> {game.symbol}</span></span>
          {balance > 0 && <span className="sr-only">, buy or sell</span>}
        </button>
        {/* The menu of the game has it too, and there it is never hidden. */}
        {rooms && !!game.together?.ways.length && !game.together.rests && <IconButton label="Public lobbies" onClick={() => setPanel('lobbies')} className={side ? '[@media(max-height:460px)]:hidden' : 'max-sm:hidden'}><PeopleIcon /></IconButton>}
        {game.shop.length > 0 && <IconButton label="Shop" onClick={() => setPanel('shop')} className={cx(side && '[@media(max-height:380px)]:hidden')}><BagIcon /></IconButton>}
        {side && prize ? (
          <button type="button" onClick={() => setPanel('prizes')} aria-label="What you can earn here, and the best runs" className="num flex w-13 shrink-0 flex-col items-center gap-0.5 rounded-2xl px-1 py-1.5 text-xs font-semibold hover:bg-sunken dark:hover:bg-line/60">
            <span className="grid size-6 place-items-center rounded-lg bg-pot-prizes text-white"><TrophyIcon className="size-3.5" /></span>
            {next && next.usd >= CENT ? usd(cents(next.most && next.most >= CENT ? next.most : next.usd)) : next ? compact(next.coins) : <TimeLeft ts={soon!.startsAt} />}
          </button>
        ) : <IconButton label="What you can earn here, and the best runs" onClick={() => setPanel('prizes')}><TrophyIcon /></IconButton>}
        {saved && <IconButton label="Start over, and delete what this game has saved" onClick={() => setPanel('over')} className={cx(side ? '[@media(max-height:420px)]:hidden' : update ? 'max-sm:hidden' : 'max-[379px]:hidden')}><AgainIcon /></IconButton>}
        <IconButton label={muted ? 'Turn sound on' : 'Turn sound off'} onClick={() => setMuted(!muted)} className={cx(update && (side ? '[@media(max-height:340px)]:hidden' : 'max-sm:hidden'))}>{muted ? <MutedIcon /> : <SoundIcon />}</IconButton>
        {/* On a phone there is no room for it, and the page of the game has it too. */}
        <span className={cx('flex', side ? 'hidden' : 'max-sm:hidden')}><ShareGame mint={game.mint} name={game.name} /></span>
        {can === null ? <span className="size-10 shrink-0" />
          : can ? <>
            {!app && <IconButton label={full ? 'Leave fullscreen' : 'Fullscreen'} onClick={toggleFull}>{full ? <ShrinkIcon /> : <ExpandIcon />}</IconButton>}
            <InstallButton name={game.name} onOpenChange={setHelping} compact={side} className={side ? (update ? 'hidden' : '[@media(max-height:350px)]:hidden') : 'max-sm:hidden'} />
          </>
          : <AddToHomeScreen name={game.name} onOpenChange={setHelping} compact={side} />}
      </div>
    </nav>
  )

  return (
    <div ref={root} style={{ '--behind': behind } as CSSProperties} className={cx('fixed inset-x-0 top-0 z-40 h-dvh touch-manipulation bg-(--behind,#0d0f13)', SAFE, side ? SIDE_BAR : cx(BAR, prize && TALL_BAR))}>
      <h1 className="sr-only">{game.name}</h1>
      {place === 'first' && <Image src={game.cover} alt="" fill sizes="100vw" preload className="object-cover" />}
      {place === 'card' && <LinkCard game={game} code={invited.current!} onJoin={join} onAlone={toAlone} />}
      {inRoom && <RoomWindow game={game} account={account} link={link} view={view} side={side} news={news} full={{ on: full, can: can === true && !app, toggle: toggleFull }}
        onChanged={changed} onAlone={toAlone} onAgain={() => enter(code && !open ? { want: 'friends', code } : { want: invited.current ? 'friends' : 'any', ...(invited.current && { code: invited.current }) })} />}
      {place === 'alone' && <GameHost ref={host} game={game} account={account} autoFocus menu={rooms ? togetherMenu(game, player) : null} onTogether={together} paused={panel !== null || helping || held} onOpen={(what) => (what === 'trade' ? openTrade() : setPanel('prizes'))} onChanged={changed} onRunning={onRunning} onSaved={setSaved} onResult={setLast} strip={strip} docked={(docked || held) && (side ? 'left' : 'top')}
        className="size-full" noticeClassName="top-[calc(env(safe-area-inset-top)+4.75rem)] max-sm:top-[calc(env(safe-area-inset-top)+7.75rem)]">
        {!docked && !held && (
          <button type="button" aria-label="Pause and show the bar" onClick={() => setHeld(true)} className="group absolute left-1/2 top-[env(safe-area-inset-top)] flex h-8 w-24 -translate-x-1/2 touch-none justify-center pt-1">
            <span className="h-1 w-12 rounded-full bg-white/70 shadow-[0_0_0_1px_rgb(0_0_0/0.25)] transition group-hover:bg-white" />
          </button>
        )}
      </GameHost>}

      <Sheet open={panel === 'trade'} onClose={close} title={`Trade ${game.symbol}`}>
        <TradePanel bare game={game} account={account} wanted={wanted} onDone={onTraded} />
      </Sheet>
      <Sheet open={panel === 'shop'} onClose={close} title="Shop">
        {/* The host asks before anything is paid, the same way as for a purchase inside the game. */}
        <ShopSection narrow game={game} player={account?.player ?? null} onBuy={(item) => { close(); host.current?.buy(item) }} />
      </Sheet>
      <Sheet open={panel === 'lobbies'} onClose={close} title="Play with others">
        <LobbyPanel game={game} onLobby={(w) => { close(); fullOnce(); setPlace('room'); enter(intoLobby(w)) }} onPrivate={() => { close(); together('friends', null) }} />
      </Sheet>
      <StartOver open={panel === 'over'} onClose={close} name={game.name} wallet={session} go={async () => { await host.current?.startOver() }} />
      <Sheet wide open={panel === 'prizes'} onClose={close} title={earnTitle(game)}>
        <PayoutsPaused on={game.payoutsPaused} className="mb-6" />
        <EarnSheet game={game} wallet={session} player={player} payouts={config?.payoutsEnabled ?? known} last={last} onGet={openTrade} />
      </Sheet>
    </div>
  )
}

/** Before a run: what it can bring, and what is still missing for that. */
function CanBring({ game: { symbol }, next, at }: { game: GameDetail; next: NextRun; at: Standing }) {
  const open = at.is === 'ready'
  const money = next.usd >= CENT, fromRules = next.coins >= 1
  const strong = (text: string) => <b className="font-semibold text-ink">{text}</b>
  return (
    <>
      {at.is === 'nobody' ? 'With a wallet: ' : at.is === 'short' ? `If you hold ${coins(at.need)} ${symbol}: ` : <span className="max-sm:hidden">This run: </span>}
      {money && (next.most === undefined ? <>{strong(usd(cents(next.usd)))} in prizes</>
        : next.most >= CENT ? <>up to {strong(usd(cents(next.most)))} in prizes<span className="max-sm:hidden"> with the coins you hold</span></>
          : <>{strong(usd(cents(next.usd)))} in prizes, if you hold {symbol}</>)}
      {/* A phone has room for one of the two when something is still missing. */}
      {fromRules && <span className={cx(money && !open && 'max-sm:hidden')}>{money ? ', up to ' : 'up to '}{strong(`${coins(next.coins)} ${symbol}`)} {money ? 'from rules' : 'to earn'}</span>}
      {!(money && fromRules) && <span className={cx(!open && 'max-sm:hidden')}>, <StillLeft ts={next.endsAt} /></span>}
    </>
  )
}

/** After a run: what it is worth now. It says how long until it is paid, because until then it can change. */
function Brought({ game, wallet, last, player }: { game: GameDetail; wallet: string | null; last: RunResult; player: PlayerState | null }) {
  if (last.practice) return <><span className="max-sm:hidden">That run earned nothing. </span><b className="font-semibold text-ink">Connect a wallet</b> to earn {game.symbol}</>
  if (last.carried) return <>You went on from your progress. <b className="font-semibold text-ink">A run from the start</b> can earn</>
  if (last.nobody) return <>Nobody played in that run, so it earned nothing</>
  if (!last.counted) return <>That run did not count</>
  const first = winningIn(game, wallet)[0]
  const fromRules = Math.min(last.coins, game.rulePot?.coins ?? last.coins)
  const place = first && <><b className="font-semibold text-ink">Place {first.place}</b> now in {first.contest.name}</>
  const promised = fromRules >= 1 && <>up to <b className="font-semibold text-ink">{coins(fromRules)} {game.symbol}</b></>
  // The sheet behind this line has the whole story.
  if (!place && !promised && player?.off) return <><b className="font-semibold text-ink">A run of yours is on no board right now.</b> See why</>
  // A run of a round before this one. It is worth more to know than that this run brought nothing.
  if (!place && !promised && player?.back?.some((b) => b.state === 'open')) return <><b className="font-semibold text-ink">A person looks at a run of yours.</b> See which</>
  if (!place && !promised) return <>No {game.symbol} from that run, see what it takes</>
  const at = promised ? game.rulePot?.endsAt : first?.contest.endsAt
  // A place that brings nothing as it stands is not promised a payment.
  const nothing = first && (notYet(first.contest) ?? emptyHands(first.contest, game, player?.balance ?? null))
  if (nothing && !promised) return <>{place}. {nothing}</>
  return <>{place}{place && promised && ' and '}{promised}{at && !(place && promised) && (game.payoutsPaused ? <>, paid when payouts run again</> : <>, paid in <TimeLeft ts={at} /></>)}</>
}
