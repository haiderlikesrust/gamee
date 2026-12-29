'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react'
import { ClipButton } from '@/components/clip/clip-button'
import { useClip } from '@/components/clip/use-clip'
import { IconButton } from '@/components/game/bits'
import { useMuted } from '@/components/game/game-host'
import { BackIcon, ExpandIcon, MutedIcon, PeopleIcon, ShrinkIcon, SoundIcon } from '@/components/game/icons'
import type { PlayerAccount } from '@/components/game/use-player'
import { useProblem } from '@/components/game/use-player'
import { useMyName } from '@/components/profile/use-my-name'
import { Button, cx, Spinner } from '@/components/ui'
import { useWallet } from '@/components/wallet'
import { serverNow } from '@/lib/clock'
import { WORTH_SAYS } from '@/lib/rooms'
import { ChatButton, ChatOver } from './chat'
import { FREE_LINE, PRACTICE_LINE } from './lines'
import { CoverCard } from './link-card'
import type { Link, LinkView } from './link'
import { Faces } from './people'
import { RoomFrame, type RoomFrameHandle } from './room-frame'
import type { RoomGame } from './room-game'
import { RoomSheet } from './room-sheet'
import { barWords, canBeginAnew, formatIn, outOf, prizeLine, resultOf, waitsFor, worthLines } from './room-words'
import { useChat } from './use-chat'

// The whole window while somebody plays with others: the frame of the game, a bar above it before and after a match, and the
// lines about coins. Those lie over the frame and are drawn here, because a game in a room must never hear of a sum.

/** The end of a match plays out before the picture moves. The same as after a run alone. */
const DOCK_MS = 1700
/** So long the line about the match stays readable. Then only the prize is left. */
const WORTH_MS = 6500
const NOTE_MS = 5000
const WAITS_MS = 2500

/** What a page puts below the game between two matches, instead of the lines in the bar. says: the same in a few words, for a phone held sideways, where beside stands in the bar on the left. */
export interface RoomFoot { says: string; strip: ReactNode; beside?: ReactNode }

export interface RoomWindowProps {
  game: RoomGame; account: PlayerAccount | null; link: Link | null; view: LinkView
  /** Out of the room, back to the game for one player. */ onAlone: () => void
  /** Tries the same room again. */ onAgain: () => void
  onChanged: () => void
  /** A phone held sideways: the bar stands on the left. */ side: boolean
  full: { on: boolean; can: boolean; toggle: () => void }
  /** Something from a match before this one. */ news: { id: number; text: string } | null
  foot?: (result: ReturnType<typeof resultOf>, openSheet: () => void) => RoomFoot
}

export function RoomWindow({ game, account, link, view, onAlone, onAgain, onChanged, side, full, news, foot: footer }: RoomWindowProps) {
  const { room, match, step, open } = view, phase = room?.phase ?? null
  const { session } = useWallet()
  const [muted, setMuted] = useMuted()
  const frame = useRef<RoomFrameHandle>(null), bar = useRef<HTMLElement>(null), below = useRef<HTMLElement>(null)
  const [height, setHeight] = useState(64)
  const [footHeight, setFootHeight] = useState(0)
  const [sheet, setSheet] = useState(false)
  const [held, setHeld] = useState(false)
  const [settled, setSettled] = useState(false)
  const [note, setNote] = useState<{ id: number; text: string; tone: 'plain' | 'bad' } | null>(null)
  const playing = phase === 'countdown' || phase === 'match'
  const watching = room?.people.find((p) => p.seat === room.seat)?.state === 'watching'

  const onNote = useCallback((text: string, tone: 'plain' | 'bad' = 'plain') => setNote({ id: Date.now(), text, tone }), [])
  // A short video of a match, for whoever was in it. Whoever has won gets the end of it, and that he has won only the site says.
  const inner = useMemo(() => ({ get current() { return frame.current?.el() ?? null } }), [])
  const clip = useClip(inner, { title: game.name, logo: game.free ? null : game.logo, player: useMyName() }), { runStart: clipStart, runEnd: clipEnd, won: clipWon } = clip
  const filmed = phase === 'match' && !watching, won = match?.got?.won === true
  useEffect(() => { if (!filmed) return; clipStart(); return clipEnd }, [filmed, clipStart, clipEnd])
  useEffect(() => { if (won && !filmed) clipWon() }, [won, filmed, clipWon])

  const focusGame = useCallback(() => frame.current?.focus(), [])
  const chat = useChat({ link, view, playing, covered: sheet, focusGame, onNote })
  useEffect(() => { if (news) onNote(news.text) }, [news, onNote])
  useEffect(() => {
    if (!note) return
    const t = setTimeout(() => setNote(null), Math.max(NOTE_MS, note.text.length * 70))
    return () => clearTimeout(t)
  }, [note])

  // Without a coin friends come and go while somebody plays already. He hears of it, and when only computers play against him he can begin again with them.
  const waiting = game.free && !open && phase === 'match' && !watching ? waitsFor(room) : null, can = !!waiting && canBeginAnew(room!, formatIn(view))
  // Somebody who has closed the page keeps his seat for a minute, and only then it works. Then it comes up once more, with the button.
  const newest = waiting ? `${waiting.seats.join()}${can ? '!' : ''}` : ''
  const [later, setLater] = useState(''), [stays, setStays] = useState('')
  useEffect(() => {
    // Where people come into a match that runs, he waits for a second only, until he has all of it.
    const t = setTimeout(() => setStays(newest), newest ? WAITS_MS : 0)
    return () => clearTimeout(t)
  }, [newest])
  const friend = waiting && newest === stays && newest !== later ? waiting : null

  // Whoever has read "The winner gets up to ..." hears before the end that this one is not for him.
  const midway = open && match?.midway && !watching && phase === 'match' && game.economy.treasury.matchPrize ? match.n : null
  useEffect(() => { if (midway !== null) onNote(WORTH_SAYS.midway) }, [midway, onNote])

  // Friends come to send the link and to press Start, so that is what they see first.
  const code = view.code
  // Whoever was sent the link has no friends to invite: he reads below the game who is here and that he can press Start.
  const came = game.free?.came === true
  useEffect(() => { if (code && !open && phase === 'waiting' && !came) setSheet(true) }, [code, open, phase, came])
  useEffect(() => { if (playing) { setSheet(false); setHeld(false) } }, [playing])
  // Behind an open sheet nothing can have the keyboard, and closing it gives the keyboard to the page. This runs after the sheet
  // has closed, so whoever holds down a key at the start drives off. A game that needs a click for the mouse still gets its click.
  useEffect(() => { if (playing && !sheet && !held) frame.current?.focus() }, [playing, sheet, held])

  useEffect(() => {
    if (phase !== 'result') { setSettled(false); return }
    const t = setTimeout(() => setSettled(true), DOCK_MS)
    return () => clearTimeout(t)
  }, [phase])
  const here = room !== null
  const docked = !room || phase === 'waiting' || settled || held || (watching && phase !== 'countdown')

  // What it was worth stands in the bar, and a reason can be two lines long. So the bar is as high as what is in it.
  useLayoutEffect(() => {
    const el = bar.current
    if (!el || side) return
    const measure = () => setHeight(Math.ceil(el.getBoundingClientRect().height))
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [side, docked, step, here])

  const openSheet = useCallback(() => setSheet(true), [])
  /** Whoever is in the match only gets the bar, with the way back into it. */
  const between = here && docked && (!playing || !!watching)
  useLayoutEffect(() => {
    const el = below.current
    if (!el) { setFootHeight(0); return }
    const measure = () => setFootHeight(Math.ceil(el.getBoundingClientRect().height))
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [side, between, step])

  const worthId = match?.worth ? `${match.id}` : null
  const [fresh, setFresh] = useState<string | null>(null)
  useEffect(() => {
    if (!worthId) return
    setFresh(worthId)
    const t = setTimeout(() => setFresh(null), WORTH_MS)
    return () => clearTimeout(t)
  }, [worthId])

  if (step === 'out' && view.out?.is === 'stopped') {
    const { again } = view.out, { title, lines, why, text } = outOf(view, view.out.text, game, session !== null)
    return (
      <CoverCard game={game}>
        <h2 className="num text-[26px] leading-tight">{title}</h2>
        {lines.map((l) => <p key={l} className="num mt-2 text-lg font-semibold">{l}</p>)}
        {why && <p className="num mt-2 text-ink-2">{why}</p>}
        <p role="alert" className="mt-2">{text}</p>
        <div className="mt-5 space-y-2.5">
          {again && <Button tone="ink" size="lg" className="w-full" onClick={onAgain}>{again}</Button>}
          <Button tone={again ? 'quiet' : 'ink'} size="lg" className="w-full" onClick={onAlone}>Play alone</Button>
        </div>
      </CoverCard>
    )
  }
  if (!link || step === 'asking' || !room) {
    return (
      <CoverCard game={game}>
        <p role="status" className="flex items-center gap-3 text-lg font-semibold"><Spinner className="shrink-0" />{open || code ? 'Going into the lobby' : 'Opening a private lobby'}</p>
        <Button size="lg" className="mt-5 w-full" onClick={onAlone}>Play alone</Button>
      </CoverCard>
    )
  }

  const result = phase === 'result' || (phase === 'waiting' && match?.over) ? resultOf(view, game, session !== null) : null
  const worth = playing && !watching && match?.worth ? worthLines(match.worth, game, serverNow()) : null
  const showWorth = worth !== null && !docked && (phase === 'countdown' || fresh === worthId)
  const prize = phase === 'match' && !docked && !showWorth && !watching ? prizeLine(match?.worth ?? null, game) : null
  const alone = open && room.people.length === 1 && !playing
  const foot = between && footer ? footer(result, openSheet) : null, format = formatIn(view)

  const people = (
    <button type="button" onClick={() => setSheet(true)} aria-label={`Who is here: ${room.people.length} of ${room.most}`}
      className={cx('num flex shrink-0 items-center gap-2 font-semibold', side ? 'w-13 flex-col gap-0.5 rounded-2xl px-1 py-1.5 text-xs hover:bg-sunken dark:hover:bg-line/60' : 'h-10 rounded-full bg-sunken pl-2 pr-3.5 text-[15px] hover:bg-line dark:bg-line/60 dark:hover:bg-line')}>
      {side ? <PeopleIcon /> : <Faces people={room.people} most={3} />}{room.people.length}<span className={side ? 'sr-only' : 'font-normal text-ink-2 max-sm:sr-only'}> of {room.most}</span>
    </button>
  )
  const status = <span className={cx('inline-flex items-center gap-2', step === 'lost' && 'font-semibold')}>{step === 'lost' && <Spinner />}{barWords(view)}</span>

  return (
    <div className="contents">
      <div className="size-full" style={side ? undefined : ({ '--bar': `${height}px`, ...(foot && { '--bottom': `${footHeight}px` }) } as React.CSSProperties)}>
        <RoomFrame ref={frame} game={game} account={account} link={link} view={view} paused={sheet || held} docked={docked ? (side ? 'left' : 'top') : false} onNote={onNote} onEarned={onChanged}>
          {docked && (
            <nav ref={bar} aria-label="Room" className={cx('absolute left-0 top-0 z-10 bg-bg text-ink', side ? 'flex h-full w-(--bar) flex-col items-center gap-1 pb-[max(0.5rem,env(safe-area-inset-bottom))] pl-[env(safe-area-inset-left)] pt-[max(0.5rem,env(safe-area-inset-top))]' : 'w-full pt-[env(safe-area-inset-top)]')}>
              <div className={side ? 'contents' : 'flex min-h-16 items-center gap-1.5 pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] sm:pl-[max(1rem,env(safe-area-inset-left))] sm:pr-[max(1rem,env(safe-area-inset-right))]'}>
                <button type="button" onClick={onAlone} aria-label="Leave the lobby" className={cx('flex h-10 min-w-10 shrink-0 items-center justify-center gap-1.5 rounded-full font-semibold hover:bg-sunken dark:hover:bg-line/60', !side && 'pl-2 pr-4')}>
                  <BackIcon className="size-5 shrink-0 text-ink-2" /><span className={side ? 'sr-only' : undefined}>Leave</span>
                </button>
                {!side && (foot ? <p className="min-w-0 flex-1 truncate text-center text-[15px] text-ink-2 max-sm:hidden"><b className="font-semibold text-ink">{game.name}</b>{format && `, ${format.name}`}</p>
                  : <p role="status" className="num min-w-0 flex-1 truncate text-center text-[15px] text-ink-2 max-sm:hidden">{status}</p>)}
                {!side && <span className="flex-1 sm:hidden" />}
                {alone && !side && !foot && <Button tone="ink" size="sm" className="h-10! rounded-full!" onClick={onAlone}>Play alone</Button>}
                {!open && !playing && !side && !foot && <Button tone="ink" size="sm" className="h-10! rounded-full!" onClick={() => setSheet(true)}>{result ? 'Next match' : 'Invite and start'}</Button>}
                {held && !side && <Button tone="ink" size="sm" className="h-10! rounded-full!" onClick={() => setHeld(false)}>Back to the match</Button>}
                {side && foot?.beside}
                {people}
                <ChatButton chat={chat} />
                <IconButton label={muted ? 'Turn sound on' : 'Turn sound off'} onClick={() => setMuted(!muted)}>{muted ? <MutedIcon /> : <SoundIcon />}</IconButton>
                {full.can && <IconButton label={full.on ? 'Leave fullscreen' : 'Fullscreen'} onClick={full.toggle} className={side ? undefined : 'max-sm:hidden'}>{full.on ? <ShrinkIcon /> : <ExpandIcon />}</IconButton>}
              </div>
              {!side && !result && !foot && <p className="num px-4 pb-2.5 text-center text-[14px] text-ink-2 sm:hidden">{status}</p>}
              {!side && result && !foot && <ResultLines result={result} status={status} free={!!game.free} />}
            </nav>
          )}

          {foot && !side && <section ref={below} aria-label="Before the next match" className="absolute inset-x-0 bottom-0 z-10 bg-bg pb-[env(safe-area-inset-bottom)] text-ink">{foot.strip}</section>}

          {!docked && (
            <button type="button" aria-label="Show the bar. The match goes on" onClick={() => setHeld(true)} className="group absolute left-1/2 top-[env(safe-area-inset-top)] flex h-8 w-24 -translate-x-1/2 touch-none justify-center pt-1">
              <span className="h-1 w-12 rounded-full bg-white/70 shadow-[0_0_0_1px_rgb(0_0_0/0.25)] transition group-hover:bg-white" />
            </button>
          )}

          {!playing && <ClipButton clip={clip} className="bottom-[calc(var(--bottom,0px)+1rem)]" />}

          <ChatOver chat={chat} playing={playing} docked={docked} side={side} hint={!!room && room.people.length > 1 && (phase === 'waiting' || phase === 'countdown' || (worthId !== null && fresh === worthId))} />

          {friend && !docked && (
            <div role="status" className="pointer-events-none absolute inset-x-0 top-[calc(env(safe-area-inset-top)+5.9rem)] z-10 flex justify-center px-3 [@media(max-height:35rem)]:top-[calc(env(safe-area-inset-top)+3.5rem)]">
              <div className="pointer-events-auto flex max-w-md animate-sheet-in items-center gap-x-3 gap-y-2 rounded-3xl bg-surface p-2 pl-4 text-ink shadow-float max-sm:flex-wrap max-sm:justify-center max-sm:p-3">
                <p className="num text-pretty text-[14px] font-semibold leading-snug sm:text-[15px]">{friend.text}</p>
                <span className="flex shrink-0 gap-1.5">
                  {can && <Button tone="ink" size="sm" className="h-10!" onClick={() => { setLater(newest); link.anew(); focusGame() }}>Start again together</Button>}
                  <Button size="sm" className="h-10!" onClick={() => { setLater(newest); focusGame() }}>{can ? 'Later' : 'All right'}</Button>
                </span>
              </div>
            </div>
          )}

          {/* Everything about coins lies over the game, and a press goes through it. */}
          <Over side={side && docked} below={docked && !side} under={showWorth}>
            {showWorth && <Plate key="worth" large><b className="num block text-[17px] font-semibold leading-snug sm:text-lg">{worth.text}</b>{worth.why && <span className="num mt-1 block text-[14px] leading-snug text-ink-2 sm:text-[15px]">{worth.why}</span>}</Plate>}
            {prize && <Plate key="prize" thin><span className="num block text-[13px] font-semibold leading-5">{prize}</span></Plate>}
            {side && docked && result && !foot && <Plate key="result" large><ResultText result={result} small /></Plate>}
            {side && docked && (foot || !result) && <Plate key="status"><span className="num text-[13px] font-medium">{foot ? foot.says : status}</span></Plate>}
            {step === 'lost' && !docked && <Plate key="lost"><span className="text-[14px] font-semibold">{status}</span></Plate>}
            {note && <Plate key={note.id} bad={note.tone === 'bad'}><span className="num text-[14px] font-medium sm:text-[15px]">{note.text}</span></Plate>}
          </Over>
        </RoomFrame>
      </div>
      <RoomSheet open={sheet} onClose={() => setSheet(false)} game={game} link={link} view={view} />
    </div>
  )
}

/** under: below "It begins in 4" and the names, which the game writes itself from 58 px on. A phone held sideways has no room there, so it goes to the bottom, between the thumbs. */
function Over({ side, below, under, children }: { side: boolean; below: boolean; under: boolean; children: ReactNode }) {
  return (
    <div role="status" className={cx('pointer-events-none absolute inset-x-0 flex flex-col items-center gap-2 px-4', side ? 'left-(--bar)! top-1.5' : below ? 'top-[calc(var(--bar)+0.75rem)]' : under ? 'top-[calc(env(safe-area-inset-top)+10rem)] [@media(max-height:35rem)]:bottom-[calc(env(safe-area-inset-bottom)+0.75rem)] [@media(max-height:35rem)]:top-auto' : 'top-[calc(env(safe-area-inset-top)+0.7rem)]')}>{children}</div>
  )
}
/** thin: stays for the whole match, so it has to fit into the 40 px at the top that every game leaves free. Below it stand laps and the boss. */
function Plate({ large, thin, bad, children }: { large?: boolean; thin?: boolean; bad?: boolean; children: ReactNode }) {
  return <div className={cx('animate-sheet-in text-center shadow-float', large ? 'max-w-[30rem] rounded-3xl px-5 py-3.5' : thin ? 'max-w-[60vw] truncate rounded-full px-3 py-0.5' : 'max-w-full rounded-full px-4 py-1.5', bad ? 'bg-down-soft text-down' : 'bg-surface text-ink')}>{children}</div>
}

type Shown = NonNullable<ReturnType<typeof resultOf>>
function ResultText({ result, small }: { result: Shown; small?: boolean }) {
  return (
    <>
      <p className={cx('num font-display font-semibold leading-tight', small ? 'text-[17px]' : 'text-[22px] sm:text-2xl')}>{result.title}</p>
      {result.lines.map((l) => <p key={l} className={cx('num', small ? 'text-[13px]' : 'text-[15px] sm:text-[17px]')}>{l}</p>)}
      {result.why && <p className={cx('num text-pretty text-ink-2', small ? 'text-[13px]' : 'text-[14px] leading-snug sm:text-[15px]')}>{result.why}</p>}
    </>
  )
}
function ResultLines({ result, status, free }: { result: Shown; status: ReactNode; free: boolean }) {
  const wallet = useWallet(), problem = useProblem()
  return (
    <div role="status" className="mx-auto max-w-2xl space-y-1 px-5 pb-3 text-center">
      <ResultText result={result} />
      {result.guest && <Button tone="ink" size="sm" className="my-1! h-10!" busy={wallet.connecting} onClick={() => void wallet.signIn().catch(problem)}>Sign in</Button>}
      <p className="text-[13px] leading-snug text-ink-3"><span className="sm:hidden">{status}. </span>{free ? PRACTICE_LINE : FREE_LINE}</p>
    </div>
  )
}
