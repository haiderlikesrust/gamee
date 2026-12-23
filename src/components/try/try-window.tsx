'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { Button, ButtonLink, CoinMark, cx, Spinner } from '@/components/ui'
import { coins, compact } from '@/lib/client'
import { earnWhen, PRACTICE, type TryGame } from '@/lib/try'
import { IconButton } from '../game/bits'
import { useCanFullscreen, useFullscreen } from '../game/game-host'
import { BackIcon, ExpandIcon, MutedIcon, ShrinkIcon, SoundIcon } from '../game/icons'
import { SAFE, useSideways } from '../game/player-window'
import { PracticeSheet } from './practice-sheet'
import { useTry, type Result } from './use-try'

/** The end of a run plays out before the score screen, see player-window.tsx. */
const DOCK_MS = 1700
/** A press that goes back into the game lands before the game grows. */
const RELEASE_MS = 350
const NOTICE_MS = 6000

const BAR = '[--bar:calc(4rem+env(safe-area-inset-top))]'
const SIDE_BAR = '[--bar:calc(4.75rem+env(safe-area-inset-left))] [--foot:0px]'
/** The strip under the game: what this is, or how the run went, and the one way on. */
const FOOT = '[--foot:calc(8.25rem+env(safe-area-inset-bottom))] sm:[--foot:calc(5.5rem+env(safe-area-inset-bottom))]'

/** A dashed coin. The yellow one is only for a coin that is real. */
const PracticeCoin = ({ className }: { className?: string }) => <svg viewBox="0 0 20 20" className={className} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden><circle cx="10" cy="10" r="7.5" strokeDasharray="3.2 2.7" /><path d="M10 7v6" /></svg>

/** A base game in the whole window. Works like /play, without a wallet: between runs the bars stand around the game, during a run they are gone. */
export function TryWindow({ game }: { game: TryGame }) {
  const root = useRef<HTMLDivElement>(null)
  const bar = useRef<HTMLElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const [open, setOpen] = useState(false)
  const [docked, setDocked] = useState(true)
  /** The bars were asked for during a run. The game waits until the player goes back to it. */
  const [held, setHeld] = useState(false)
  const [notice, setNotice] = useState<{ id: number; text: string } | null>(null)
  const full = useFullscreen()
  const can = useCanFullscreen()
  const side = useSideways()
  const { phase, load, reload, running, last, purse, setPurse, muted, setMuted } = useTry(game, frame, {
    paused: open || held,
    onCoins: useCallback(() => setOpen(true), []),
    onBoard: useCallback(() => setNotice({ id: Date.now(), text: 'Practice runs are not ranked. A game with a coin has a leaderboard.' }), []),
  })

  // The site header and footer are still in the page behind the game. Take them out of the tab order.
  useEffect(() => {
    const main = root.current?.closest('main')
    const others = [...(main?.parentElement?.children ?? [])].filter((el): el is HTMLElement => el instanceof HTMLElement && ['HEADER', 'FOOTER', 'P', 'A'].includes(el.tagName))
    others.forEach((el) => { el.inert = true })
    return () => others.forEach((el) => { el.inert = false })
  }, [])
  // Fullscreen was for the game, and the other pages have no button that ends it.
  useEffect(() => () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => { /* it has just ended by itself */ }) }, [])

  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(null), NOTICE_MS)
    return () => clearTimeout(t)
  }, [notice])

  const isHeld = useRef(false)
  useEffect(() => { isHeld.current = held }, [held])
  useEffect(() => {
    if (running) { setHeld(false); setDocked(false); setNotice(null); return }
    // Already on screen when the run was ended from the pause menu, so they just stay.
    const t = setTimeout(() => { setDocked(true); setHeld(false) }, isHeld.current ? 0 : DOCK_MS)
    return () => clearTimeout(t)
  }, [running])
  // A press inside the game takes the focus away from this page. That is the player going back.
  useEffect(() => {
    if (!held) return
    bar.current?.focus({ preventScroll: true })
    let t: ReturnType<typeof setTimeout>
    const left = () => { t = setTimeout(() => { if (document.activeElement?.tagName === 'IFRAME') setHeld(false) }, RELEASE_MS) }
    window.addEventListener('blur', left)
    return () => { window.removeEventListener('blur', left); clearTimeout(t) }
  }, [held])

  const toggleFull = () => void (full ? document.exitFullscreen() : document.documentElement.requestFullscreen({ navigationUI: 'hide' }))
    .then(() => { if (!held) frame.current?.focus() }, () => setNotice({ id: Date.now(), text: 'This browser does not allow fullscreen here.' }))

  const shown = docked || held
  return (
    <div ref={root} style={{ '--behind': game.behind } as CSSProperties} className={cx('fixed inset-x-0 top-0 isolate z-40 h-dvh touch-manipulation overflow-hidden bg-(--behind)', SAFE, side ? SIDE_BAR : cx(BAR, FOOT))}>
      <h1 className="sr-only">{game.name}, a game to start from</h1>

      {shown && (
        <nav ref={bar} tabIndex={-1} aria-label="Game"
          className={cx('absolute left-0 top-0 z-10 flex touch-none select-none items-center gap-1 bg-bg text-ink outline-none', side
            ? 'h-full w-(--bar) flex-col overflow-y-auto pb-[max(0.5rem,env(safe-area-inset-bottom))] pl-[env(safe-area-inset-left)] pt-[max(0.5rem,env(safe-area-inset-top))]'
            : 'h-(--bar) w-full pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] pt-[env(safe-area-inset-top)] sm:gap-1.5 sm:pl-[max(1rem,env(safe-area-inset-left))] sm:pr-[max(1rem,env(safe-area-inset-right))]')}>
          <Link href="/" className={cx('flex h-10 min-w-10 items-center justify-center gap-1.5 rounded-full font-semibold hover:bg-sunken dark:hover:bg-line/60', side ? 'shrink-0' : 'min-w-0 pr-3 sm:pl-2 sm:pr-4')}>
            <BackIcon className="size-5 shrink-0 text-ink-2" /><span className="sr-only">Leave </span><span className={side ? 'sr-only' : 'truncate'}>{game.name}</span>
          </Link>
          <div className="min-w-0 flex-1" />
          {side && <WayOn game={game} side />}
          <button type="button" onClick={() => setOpen(true)} className={cx('num flex shrink-0 items-center bg-sunken font-semibold hover:bg-line dark:bg-line/60 dark:hover:bg-line', side ? 'w-15 flex-col gap-0.5 rounded-2xl px-1 py-1.5 text-xs' : 'h-10 gap-2 rounded-full pl-2.5 pr-4 text-[15px]')}>
            <PracticeCoin className="size-5 text-ink-2" />{compact(purse.balance)}<span className={cx(side ? 'sr-only' : 'font-normal text-ink-2')}> practice<span className="max-sm:sr-only"> coins</span></span>
          </button>
          {/* The game has this button too, and a narrow phone has no room for both. */}
          <IconButton label={muted ? 'Turn sound on' : 'Turn sound off'} onClick={() => setMuted(!muted)} className="max-[400px]:hidden">{muted ? <MutedIcon /> : <SoundIcon />}</IconButton>
          {can && <IconButton label={full ? 'Leave fullscreen' : 'Fullscreen'} onClick={toggleFull} className={cx(side && '[@media(max-height:330px)]:hidden')}>{full ? <ShrinkIcon /> : <ExpandIcon />}</IconButton>}
        </nav>
      )}

      <iframe key={load} ref={frame} title={`${game.name}, playable game`} src={game.src} sandbox="allow-scripts allow-pointer-lock" allow="fullscreen; gamepad; autoplay"
        className={cx('absolute right-(--right,0px) border-0', shown && side ? 'w-[calc(100%-var(--bar)-var(--right,0px))]' : 'w-[calc(100%-var(--left,0px)-var(--right,0px))]',
          shown && !side ? 'top-(--bar) h-[calc(100%-var(--bar)-var(--foot))]' : 'top-(--top,0px) h-[calc(100%-var(--top,0px)-var(--bottom,0px))]')} />

      {phase !== 'ready' && (
        <div className={cx('absolute right-0 grid place-items-center', side ? 'inset-y-0 left-(--bar)' : 'bottom-(--foot) left-0 top-(--bar)')}>
          <Image src={game.clip?.still ?? game.cover} alt="" fill sizes="100vw" preload className="object-cover" />
          <div role="status" className="relative mx-4 max-w-sm rounded-3xl bg-surface px-6 py-5 text-center text-ink shadow-float">
            {phase === 'loading' ? <span className="flex items-center gap-3 font-semibold"><Spinner className="shrink-0" /> Loading {game.name}</span>
              : <div className="space-y-4"><p>{phase === 'slow' ? 'Still loading. It starts on its own once everything has arrived. If nothing happens, load it again.' : phase === 'missing' ? 'This game needs a part of our site that is not there yet. Your connection is fine. Please come back later.' : 'This game did not start. Check your connection, then load it again.'}</p><Button tone="ink" onClick={reload}>Load it again</Button></div>}
          </div>
        </div>
      )}

      {shown && !side && (
        <section aria-label="Launch a coin with this game" className="absolute inset-x-0 bottom-0 z-10 flex h-(--foot) items-center gap-x-6 bg-bg pb-[env(safe-area-inset-bottom)] pl-[max(1.25rem,env(safe-area-inset-left))] pr-[max(1.25rem,env(safe-area-inset-right))] text-ink max-sm:flex-col max-sm:justify-center max-sm:gap-2.5 max-sm:text-center">
          <div role="status" className="min-w-0 sm:flex-1">{notice ? <p key={notice.id} className="animate-sheet-in leading-snug">{notice.text}</p> : <Line last={last} game={game} />}</div>
          <WayOn game={game} />
        </section>
      )}
      {/* Beside a phone held sideways there is no room for a sentence. The game's own screen has the score. */}
      {side && notice && <p role="status" key={notice.id} className="pointer-events-none absolute left-(--bar) right-0 top-1.5 z-10 mx-3 w-fit animate-sheet-in rounded-3xl bg-surface px-4 py-1.5 text-[13px] font-medium text-ink shadow-float">{notice.text}</p>}

      {!shown && (
        <button type="button" aria-label="Pause and show the bar" onClick={() => setHeld(true)} className="group absolute left-1/2 top-[env(safe-area-inset-top)] z-10 flex h-8 w-24 -translate-x-1/2 touch-none justify-center pt-1">
          <span className="h-1 w-12 rounded-full bg-white/70 shadow-[0_0_0_1px_rgb(0_0_0/0.25)] transition group-hover:bg-white" />
        </button>
      )}

      <PracticeSheet open={open} onClose={() => setOpen(false)} game={game} purse={purse} onChange={setPurse} />
    </div>
  )
}

/** What this is, and what a coin does in it. The second line says what earns some until a run has. */
function Line({ last, game: { rules: [rule], moments } }: { last: Result | null; game: TryGame }) {
  const earn = rule && <p className="line-clamp-2 text-[15px] leading-snug text-ink-2">{last && <span className="max-sm:hidden">Nothing earned this time. </span>}{earnWhen(rule, moments)}.</p>
  if (!last) return <><p className="font-semibold leading-snug">A game to start from, without a coin yet<span className="font-normal text-ink-2 max-lg:hidden">. Launch one, and the AI turns this into your own game.</span></p>{earn}</>
  return (
    <div className="num animate-sheet-in">
      <p className="leading-snug">You scored <b className="font-display text-xl font-semibold tracking-[-0.01em]">{coins(last.score)}</b>{last.earned > 0 && <> and earned {coins(last.earned)} {PRACTICE}</>}</p>
      {last.earned > 0 ? <p className="text-[15px] leading-snug text-ink-2 max-sm:hidden">In a game with a coin, its creator decides what a run can earn.</p> : earn}
    </div>
  )
}

/** Yellow, because it leads to a real coin. */
const WayOn = ({ game, side }: { game: TryGame; side?: boolean }) => side
  ? <Link href={game.createPath} aria-label="Launch a coin with this game" className="flex w-15 shrink-0 flex-col items-center gap-0.5 rounded-2xl bg-coin px-1 py-1.5 text-xs font-semibold text-coin-ink hover:bg-coin-deep"><CoinMark className="size-5 rounded-full ring-1 ring-coin-ink/30" />Launch</Link>
  : <ButtonLink href={game.createPath} tone="coin" className="max-sm:w-full max-sm:max-w-sm">Launch a coin with this game</ButtonLink>
