'use client'

import Link from 'next/link'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { Button, cx, Sheet } from '@/components/ui'
import { useWallet } from '@/components/wallet'
import { compact, gamePath } from '@/lib/client'
import type { GameDetail } from '@/lib/types'
import { CoinLogo, IconButton, ShareGame } from './bits'
import { GameHost, useCanFullscreen, useFullscreen, useMuted, type GameHostHandle, type Strip } from './game-host'
import { BackIcon, ExpandIcon, MutedIcon, ShrinkIcon, SoundIcon } from './icons'
import { AddToHomeScreen, InstallButton, isApp } from './install'
import { Leaderboard } from './players-section'
import { TradePanel } from './trade-panel'
import { useGame } from './use-game'

type Panel = 'trade' | 'leaderboard' | null

/** The end of a run plays out before the score screen. Moving the picture sooner would show. */
const DOCK_MS = 1700
/** A press that goes back into the game lands before the game grows, or its button would move away from under the finger. */
const RELEASE_MS = 350

/**
 * Keeps the game off a notch. Chromium tells a sandboxed frame nothing about the notch, so
 * there the frame itself stays clear of it. iOS does tell the frame, and the game moves its
 * own buttons, so there the picture can run to the edge.
 */
const SAFE = '[--left:env(safe-area-inset-left)] [--right:env(safe-area-inset-right)] [--top:env(safe-area-inset-top)] [--bottom:env(safe-area-inset-bottom)] supports-[-webkit-touch-callout:none]:[--left:0px] supports-[-webkit-touch-callout:none]:[--right:0px] supports-[-webkit-touch-callout:none]:[--top:0px] supports-[-webkit-touch-callout:none]:[--bottom:0px]'
/** Height of the strip above the game. */
const BAR = '[--bar:calc(4rem+env(safe-area-inset-top))] [@media(max-height:520px)]:[--bar:calc(3.25rem+env(safe-area-inset-top))]'
/** A phone held sideways has width to spare and no height, and a score screen needs all of it. There the strip stands on the left, and this is its width. */
const SIDE_BAR = '[--bar:calc(4rem+env(safe-area-inset-left))]'
/** page.tsx has the same words, for the toasts. */
const SIDEWAYS = '(max-height: 520px) and (min-aspect-ratio: 4/3)'
const onTurn = (cb: () => void) => { const m = window.matchMedia(SIDEWAYS); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb) }
const useSideways = () => useSyncExternalStore(onTurn, () => window.matchMedia(SIDEWAYS).matches, () => false)

// ---- Real fullscreen -------------------------------------------------------

const STAY = 'coinop:no-fullscreen'
const wantsWindow = () => { try { return localStorage.getItem(STAY) === '1' } catch { return false } }
const rememberWindow = (on: boolean) => { try { if (on) localStorage.setItem(STAY, '1'); else localStorage.removeItem(STAY) } catch { /* storage is blocked, so this is asked again next time */ } }

/** The whole page goes fullscreen, not only the game, so the coin panel and wallet windows keep working there. */
const goFull = () => document.documentElement.requestFullscreen({ navigationUI: 'hide' })

/**
 * The whole window is the game. Between runs the bar has its own strip above the game, or on the
 * left on a phone held sideways, so it never covers the buttons a game draws. During a run it is
 * gone. A small handle at the top edge pauses the game and brings it back.
 */
export function PlayerWindow({ initial, behind }: { initial: GameDetail; /** The game's own background colour, seen next to a notch. */ behind?: string }) {
  const { game, account, changed } = useGame(initial)
  const { session, address } = useWallet()
  const [muted, setMuted] = useMuted()
  const [panel, setPanel] = useState<Panel>(null)
  const [helping, setHelping] = useState(false)
  const [docked, setDocked] = useState(true)
  /** The bar was asked for during a run. The game waits until the player goes back to it. */
  const [held, setHeld] = useState(false)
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

  // ---- Runs -----------------------------------------------------------------

  const asked = useRef(false)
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
    // On a phone the browser's own bars take a real part of the picture, and games there are expected to fill the
    // screen. On a computer it would hide other windows, and Escape would leave it on every pause, so there it stays a
    // button. Only the first run of a visit asks, and never after somebody chose the window.
    if (asked.current) return
    asked.current = true
    if (window.matchMedia('(pointer: coarse)').matches && document.fullscreenEnabled && !document.fullscreenElement && !isApp() && !wantsWindow()) goFull().catch(() => { /* the browser said no, and the game already fills the window */ })
  }, [])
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

  const close = () => setPanel(null)
  const onTraded = () => {
    // Without a wallet that press only connected one. The amount is still in the panel, so it stays.
    if (address) close()
    changed()
    setTimeout(changed, 2500)
  }
  const balance = account ? Math.floor(account.player.balance) : 0

  const strip = ({ notice, update }: Strip) => (
    <nav ref={bar} tabIndex={-1} aria-label="Game"
      className={cx('flex h-full touch-none select-none items-center gap-1 outline-none', side
        ? 'flex-col pb-[max(0.5rem,env(safe-area-inset-bottom))] pl-[env(safe-area-inset-left)] pt-[max(0.5rem,env(safe-area-inset-top))]'
        : 'pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] pt-[env(safe-area-inset-top)] sm:gap-1.5 sm:pl-[max(1rem,env(safe-area-inset-left))] sm:pr-[max(1rem,env(safe-area-inset-right))]')}>
      <Link href={gamePath(game.slug)} className={cx('flex h-10 min-w-10 items-center justify-center gap-1.5 rounded-full font-semibold hover:bg-sunken dark:hover:bg-line/60', side ? 'shrink-0' : 'sm:shrink sm:pl-2 sm:pr-4')}>
        <BackIcon className="size-5 shrink-0 text-ink-2" />
        <span className="sr-only">Back to the page of </span><span className={side ? 'sr-only' : 'truncate max-sm:sr-only'}>{game.name}</span>
      </Link>
      <div className="flex min-w-0 flex-1 items-center justify-center">
        {!side && notice && <p role="status" key={notice.id} className={cx('line-clamp-3 animate-sheet-in px-1 text-center text-[13px] font-medium leading-tight sm:text-[15px]', notice.tone === 'bad' && 'text-down')}>{notice.text}</p>}
      </div>
      {/* On a phone the news takes the place of the buttons for a moment. The way back always stays. */}
      <div className={cx('flex items-center gap-1', side ? 'flex-col' : cx('min-w-0 sm:shrink-0 sm:gap-1.5', notice && 'max-sm:hidden'))}>
        {update && <Button tone="ink" size="sm" className={cx('h-10! rounded-full!', side && 'px-1.5! text-[13px]!')} onClick={update.load}><span>Update<span className={side ? 'sr-only' : 'max-sm:sr-only'}> to version {update.version}</span></span></Button>}
        <button type="button" onClick={() => setPanel('trade')}
          className={cx('num flex items-center bg-sunken font-semibold hover:bg-line dark:bg-line/60 dark:hover:bg-line', side ? 'w-13 shrink-0 flex-col gap-0.5 rounded-2xl px-1 py-1.5 text-xs' : cx('h-10 min-w-0 gap-2 rounded-full pl-2 pr-4 text-[15px]', update && 'max-sm:pl-4'))}>
          <CoinLogo src={game.logo} size={24} className={cx(update && !side && 'max-sm:hidden')} />
          <span className={cx('max-w-full truncate', side && '[@media(max-height:300px)]:sr-only')}>{balance > 0 ? compact(balance) : 'Get'}<span className={cx(side && 'sr-only')}> {game.symbol}</span></span>
          {balance > 0 && <span className="sr-only">, buy or sell</span>}
        </button>
        <IconButton label={muted ? 'Turn sound on' : 'Turn sound off'} onClick={() => setMuted(!muted)} className={cx(update && (side ? '[@media(max-height:340px)]:hidden' : 'max-sm:hidden'))}>{muted ? <MutedIcon /> : <SoundIcon />}</IconButton>
        <ShareGame slug={game.slug} name={game.name} compact={side} />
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
    <div ref={root} style={{ '--behind': behind } as CSSProperties} className={cx('fixed inset-x-0 top-0 z-40 h-dvh touch-manipulation bg-(--behind,#0d0f13)', SAFE, side ? SIDE_BAR : BAR)}>
      <h1 className="sr-only">{game.name}</h1>
      <GameHost ref={host} game={game} account={account} autoFocus paused={panel !== null || helping || held} onOpen={setPanel} onChanged={changed} onRunning={onRunning} strip={strip} docked={(docked || held) && (side ? 'left' : 'top')}
        className="size-full" noticeClassName="top-[calc(env(safe-area-inset-top)+4.75rem)] max-sm:top-[calc(env(safe-area-inset-top)+7.75rem)]">
        {!docked && !held && (
          <button type="button" aria-label="Pause and show the bar" onClick={() => setHeld(true)} className="group absolute left-1/2 top-[env(safe-area-inset-top)] flex h-8 w-24 -translate-x-1/2 touch-none justify-center pt-1">
            <span className="h-1 w-12 rounded-full bg-white/70 shadow-[0_0_0_1px_rgb(0_0_0/0.25)] transition group-hover:bg-white" />
          </button>
        )}
      </GameHost>

      <Sheet open={panel === 'trade'} onClose={close} title={`Trade ${game.symbol}`}>
        <TradePanel bare game={game} account={account} onDone={onTraded} />
      </Sheet>
      <Sheet open={panel === 'leaderboard'} onClose={close} title="Today's leaderboard">
        <Leaderboard bare game={game} wallet={session} />
      </Sheet>
    </div>
  )
}
