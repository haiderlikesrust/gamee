'use client'

import Image from 'next/image'
import { useCallback, useEffect, useImperativeHandle, useRef, useState, useSyncExternalStore, type ReactNode, type Ref } from 'react'
import { Button, cx, Spinner } from '@/components/ui'
import { useWallet } from '@/components/wallet'
import { api, ApiFailure, coins, errorText } from '@/lib/client'
import { BRIDGE_VERSION, gamePlayer, parseGameMessage, type GameToHost, type HostToGame } from '@/lib/bridge'
import type { GameDetail, Item, PlayerState } from '@/lib/types'
import { useBrowser } from './bits'
import { PurchaseSheet } from './purchase-sheet'
import { useSpots } from './spot-host'
import { SpotSheet } from './spot-sheet'
import { ordinal } from './units'
import type { PlayerAccount } from './use-player'

// The page side of src/lib/bridge.ts. The game is a stranger's code: it may ask,
// report and score, and everything it says is checked here and again on the server.

interface Session { id: string; version: number; player: PlayerState }
interface Notice { id: number; text: string; tone: 'plain' | 'bad' }

/** What the strip above the game has to tell, so that nothing lands on the game's own buttons. */
export interface Strip {
  notice: Pick<Notice, 'id' | 'text' | 'tone'> | null
  /** A newer version than the one on screen, offered between runs. */
  update: { version: number; load: () => void } | null
}

export interface GameHostHandle {
  /** The current play session, opening one if needed. */
  session: () => Promise<string>
  toggleFullscreen: () => void
  /** Gives the game the keyboard. */
  focus: () => void
  /** Opens the same confirmation as a purchase inside the game. */
  buy: (item: Item) => void
}

/** Where the strip is: above the game, or beside it on a screen with no height to spare. */
export type Dock = 'top' | 'left' | false

/** After this the player hears that it is still on its way, and later gets a way to start over. */
const WAITING_MS = 8000
const SLOW_MS = 25_000
/** Plain news is short. A problem needs time to read. */
const NOTICE_MS = { plain: 5000, bad: 8000 }
const BUG_LIMIT = 6
const BUG_GAP_MS = 2000
/** Ignore a new purchase request this soon after the last one closed, so a game cannot trap the player in dialogs. */
const BUY_COOLDOWN_MS = 1500
/** A run uses one of each consumable. Anything faster than this is a broken game, and it is not listened to. */
const USES_PER_SECOND = 4

// ---- Sound preference, shared by every host on the page --------------------

const MUTE_KEY = 'coinop:muted'
const muteListeners = new Set<() => void>()
const readMuted = () => { try { return localStorage.getItem(MUTE_KEY) === '1' } catch { return false } }
let mutedNow: boolean | undefined
function setMuted(muted: boolean) {
  mutedNow = muted
  try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0') } catch { /* storage is blocked, so the choice lasts until the page closes */ }
  muteListeners.forEach((f) => f())
}
export function useMuted(): [boolean, (muted: boolean) => void] {
  const muted = useSyncExternalStore((cb) => { muteListeners.add(cb); return () => { muteListeners.delete(cb) } }, () => (mutedNow ??= readMuted()), () => false)
  return [muted, setMuted]
}

export function useFullscreen(): boolean {
  return useSyncExternalStore((cb) => { document.addEventListener('fullscreenchange', cb); return () => document.removeEventListener('fullscreenchange', cb) }, () => document.fullscreenElement !== null, () => false)
}

const canFullscreen = () => document.fullscreenEnabled === true && typeof document.documentElement.requestFullscreen === 'function'
/** Null until the browser has been asked. iPhones and most browsers inside wallet apps cannot do it for a page. */
export const useCanFullscreen = () => useBrowser<boolean | null>(canFullscreen, null)

/** The engine or the game's own code did not arrive. That is the connection, not a bug in the game. */
const UNREACHED = /engine did not load|dynamically imported module|importing a module script/i

export function GameHost({ game, account, paused = false, strip, docked = false, autoFocus, onOpen, onChanged, onRunning, ref, className, noticeClassName, children }: {
  game: GameDetail
  account: PlayerAccount | null
  /** Something on the page covers the game or needs the player's attention. */
  paused?: boolean
  /**
   * Drawn next to the game, never over it, while `docked`. The box sets its height, or its width on the left, with --bar.
   * It can also set --top, --right, --bottom and --left to keep the game off a notch.
   */
  strip?: (s: Strip) => ReactNode
  docked?: Dock
  /** The game is all there is to see, so it always has the keyboard. */
  autoFocus?: boolean
  onOpen: (what: 'trade' | 'leaderboard') => void
  /** Coins, items or scores changed. */
  onChanged: () => void
  onRunning?: (running: boolean) => void
  ref?: Ref<GameHostHandle>
  className?: string
  noticeClassName?: string
  children?: ReactNode
}) {
  const wallet = useWallet()
  const [muted] = useMuted()
  const box = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const [session, setSession] = useState<Session | null>(null)
  /** What the frame shows. A session can be renewed during a run, and that must never swap the game under the player. */
  const [playing, setPlaying] = useState<{ version: number; load: number } | null>(null)
  const [phase, setPhase] = useState<'loading' | 'waiting' | 'slow' | 'ready' | 'crashed' | 'unreached'>('loading')
  const [failure, setFailure] = useState<string | null>(null)
  const [running, setRunning] = useState(false)
  /** Without a requestId the purchase was started on the page, and no game is waiting for an answer. */
  const [buying, setBuying] = useState<{ requestId: string | null; item: Item } | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)

  const post = useCallback((m: HostToGame) => {
    // The frame has an opaque origin, so there is no origin to name. frame-src
    // 'self' keeps anything else from ever loading in it.
    frame.current?.contentWindow?.postMessage(m, '*')
  }, [])

  const say = useCallback((text: string, tone: Notice['tone'] = 'plain') => setNotice({ id: Date.now(), text, tone }), [])
  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(null), NOTICE_MS[notice.tone])
    return () => clearTimeout(t)
  }, [notice])

  // ---- Session --------------------------------------------------------------

  const { slug } = game
  const opening = useRef<Promise<Session> | null>(null)
  const openSession = useCallback(() => {
    opening.current ??= api<{ sessionId: string; version: number; player: PlayerState }>(`/api/games/${slug}/session`, { method: 'POST' })
      .then((s) => {
        const next = { id: s.sessionId, version: s.version, player: s.player }
        setSession(next)
        setFailure(null)
        return next
      })
      .finally(() => { opening.current = null })
    return opening.current
  }, [slug])

  /** The card pack sheet. One sheet at a time: while this one is open, nothing else opens. */
  const { open: pack, ask: askPack, close: closePack, first: firstSpots } = useSpots({ game, ready: phase === 'ready', running, post, say })

  const version = playing?.version ?? null
  const live = useRef({ session, version, game, player: account?.player ?? null, muted, running, buying, pack, paused })
  useEffect(() => { live.current = { session, version, game, player: account?.player ?? null, muted, running, buying, pack, paused } })

  const show = useCallback((v: number) => {
    setPhase('loading')
    setPlaying((p) => ({ version: v, load: (p?.load ?? 0) + 1 }))
  }, [])

  const start = useCallback(async () => {
    setPhase('loading')
    setRunning(false)
    setNotice(null)
    try {
      show((await openSession()).version)
    } catch (e) {
      setFailure(errorText(e))
    }
  }, [openSession, show])

  const playable = game.versionN !== null
  useEffect(() => { if (playable) void start() }, [playable, start])

  useEffect(() => {
    if (!playable) return
    const waiting = setTimeout(() => setPhase((p) => (p === 'loading' ? 'waiting' : p)), WAITING_MS)
    const slow = setTimeout(() => setPhase((p) => (p === 'waiting' ? 'slow' : p)), SLOW_MS)
    return () => { clearTimeout(waiting); clearTimeout(slow) }
  }, [playable, playing])

  // A session belongs to one wallet and remembers its tier. When either changes,
  // open a new one between runs so the next score counts for the right player.
  const identity = wallet.session
  const tier = account?.player.tier.id ?? null
  const known = useRef<string | null>(null)
  useEffect(() => {
    if (running || !session) return
    const keyOf = (wallet: string | null, tierId: string | null) => (wallet ? `${wallet}|${tierId}` : 'nobody')
    const key = keyOf(identity, tier)
    known.current ??= keyOf(session.player.wallet, session.player.tier.id)
    // Until the wallet and its balance have loaded there is nothing to compare.
    if (key === known.current || (identity !== null && tier === null)) return
    // Signing out clears the cookie a moment after the address disappears.
    const t = setTimeout(() => {
      known.current = key
      openSession().then((s) => { if (s.version !== live.current.version) show(s.version) }, (e: unknown) => say(errorText(e), 'bad'))
    }, identity ? 0 : 800)
    return () => clearTimeout(t)
  }, [identity, tier, running, session, openSession, show, say])

  // ---- What the game is told ------------------------------------------------

  /** The sound setting the game already has, so its own button is never answered with an echo. */
  const toldMuted = useRef<boolean | null>(null)
  /** The newest state of the player this session belongs to. */
  const playerOf = useCallback((s: Session) => {
    const { player } = live.current
    return player && player.wallet === s.player.wallet ? player : s.player
  }, [])
  const init = useCallback((s: Session) => {
    const { game: g, muted: m } = live.current
    toldMuted.current = m
    const p = playerOf(s)
    post({ t: 'init', v: BRIDGE_VERSION, symbol: g.symbol, player: gamePlayer(p), items: g.economy.items, tiers: g.economy.tiers, muted: m, practice: p.wallet === null, spots: firstSpots() })
    if (m) post({ t: 'player', player: gamePlayer(p) })
  }, [post, playerOf, firstSpots])

  const sentTo = useRef<string | null>(null)
  useEffect(() => {
    // Renewing a session for the same player is none of the game's business.
    const who = session?.player.wallet ?? 'nobody'
    if (phase !== 'ready' || !session || sentTo.current === who) return
    sentTo.current = who
    init(session)
  }, [phase, session, init])

  const player = account?.player
  const playerKey = player ? JSON.stringify(player) : null
  useEffect(() => {
    if (phase === 'ready' && playerKey) post({ t: 'player', player: gamePlayer(JSON.parse(playerKey) as PlayerState) })
  }, [phase, playerKey, post])
  useEffect(() => {
    if (phase !== 'ready' || toldMuted.current === muted) return
    toldMuted.current = muted
    post({ t: 'mute', muted })
    // The game draws its menu again when the player changes. Without that its own speaker keeps showing the old setting.
    const s = live.current.session
    if (s) post({ t: 'player', player: gamePlayer(playerOf(s)) })
  }, [phase, muted, post, playerOf])

  const halted = paused || buying !== null || pack !== null
  const wasHalted = useRef(false)
  /** The player came from the game, so that is where the keyboard goes back to. */
  const returnTo = useRef(false)
  useEffect(() => {
    if (phase !== 'ready' || halted === wasHalted.current) return
    wasHalted.current = halted
    post({ t: halted ? 'pause' : 'resume' })
    if (halted) returnTo.current = autoFocus || (pack ? pack.asked : buying ? buying.requestId !== null : document.activeElement === frame.current)
    else if (returnTo.current) frame.current?.focus({ preventScroll: true })
  }, [phase, halted, buying, pack, autoFocus, post])

  useEffect(() => { onRunning?.(running) }, [running, onRunning])

  // ---- Runs -----------------------------------------------------------------

  /** The run being played. Null inside when the server did not count it. A run belongs to the session that started it. */
  const current = useRef<Promise<{ sessionId: string; runId: string } | null> | null>(null)
  /** Items used in runs, reported one after another. */
  const uses = useRef({ last: Promise.resolve(), times: [] as number[] })

  /** Why the server did not count this run. Told in full when it is over, because there is no room to read during one. */
  const uncounted = useRef<string | null>(null)

  const startRun = useCallback(() => {
    uncounted.current = null
    const begin = async (sessionId: string) => ({ sessionId, runId: (await api<{ runId: string }>(`/api/games/${slug}/run`, { body: { sessionId, action: 'start' } })).runId })
    current.current = (async () => {
      const id = live.current.session?.id
      if (!id) return null
      try {
        return await begin(id)
      } catch (e) {
        // Sessions run out when a tab stays open for long. One new session is enough to go on.
        if (e instanceof ApiFailure && (e.status === 404 || e.status === 410)) return begin((await openSession()).id)
        throw e
      }
    })().catch((e: unknown) => {
      uncounted.current = errorText(e)
      say('This run is not being counted.', 'bad')
      return null
    })
  }, [slug, openSession, say])

  const endRun = useCallback(async (score: number) => {
    const pending = current.current
    current.current = null
    const played = await pending
    if (!played) {
      if (uncounted.current) say(`That run was not counted. ${uncounted.current}`, 'bad')
      return
    }
    // A run that has ended takes no more items, so what was used in it goes first.
    await uses.current.last
    try {
      const r = await api<{ accepted: boolean; reason?: string; rank?: number }>(`/api/games/${slug}/run`, { body: { ...played, action: 'end', score } })
      if (r.accepted && score > 0) say(r.rank ? `${coins(score)} points. You are ${ordinal(r.rank)} today.` : `${coins(score)} points, saved.`)
      else if (!r.accepted) say(r.reason ?? 'That run was not ranked.')
      if (r.accepted) onChanged()
    } catch (e) {
      say(`Your score did not reach the leaderboard. ${errorText(e)}`, 'bad')
    }
  }, [slug, say, onChanged])

  const reportUse = useCallback((itemId: string) => {
    const run = current.current
    const { session: s, game: g, player: mine } = live.current
    const item = g.economy.items.find((i) => i.id === itemId && i.kind === 'consumable')
    const now = Date.now()
    const u = uses.current
    u.times = u.times.filter((t) => now - t < 1000)
    // Practice runs cost nothing, and nobody can use what they do not have.
    if (!run || !item || !s?.player.wallet || !(mine ?? s.player).inventory[itemId] || u.times.length >= USES_PER_SECOND) return
    u.times.push(now)
    u.last = u.last.then(async () => {
      // Often still on its way: a game uses its items the moment a run starts.
      const playing = await run
      if (!playing) return
      try {
        const { player: left } = await api<{ player: PlayerState }>(`/api/games/${slug}/run`, { body: { ...playing, action: 'use', itemId } })
        post({ t: 'player', player: gamePlayer(left) })
        onChanged()
      } catch (e) {
        // The game used more than there was. Nothing is left to take, so there is nothing to tell.
        if (e instanceof ApiFailure && e.code === 'none_left') return
        say(`${item.name} was not taken from your items. ${errorText(e)}`, 'bad')
      }
    })
  }, [slug, post, say, onChanged])

  // ---- Crash reports --------------------------------------------------------

  const bugs = useRef({ seen: new Set<string>(), sent: 0, next: 0, fps: 0 })
  const reportCrash = useCallback((m: Extract<GameToHost, { t: 'error' }>) => {
    const b = bugs.current
    const s = live.current.session
    const key = `${m.phase}|${m.message}|${m.stack.split('\n').find((l) => /:\d+:\d+/.test(l))?.trim() ?? ''}`
    if (!s || b.seen.has(key) || b.sent >= BUG_LIMIT) return
    b.seen.add(key)
    b.sent++
    const wait = Math.max(0, b.next - Date.now())
    b.next = Date.now() + wait + BUG_GAP_MS
    // The stack goes first: the server groups reports by its top line.
    const detail = [m.stack.slice(0, 1500), `Phase ${m.phase}, version ${live.current.version}, ${Math.round(b.fps)} fps, window ${window.innerWidth}x${window.innerHeight}`, navigator.userAgent].join('\n').slice(0, 2000)
    setTimeout(() => {
      // Nobody is waiting for this one, and telling the player that a crash report failed helps nobody.
      api(`/api/games/${slug}/bugs`, { body: { sessionId: s.id, source: 'auto', message: m.message, detail } }).catch((e: unknown) => console.warn('Crash report was not sent:', errorText(e)))
    }, wait)
  }, [slug])

  // ---- What the game says ---------------------------------------------------

  const lastBuy = useRef(0)
  const lastOpen = useRef(0)
  const onOpenRef = useRef(onOpen)
  useEffect(() => { onOpenRef.current = onOpen })

  useEffect(() => {
    const listen = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return
      const m = parseGameMessage(e.data)
      if (!m) return
      const s = live.current
      const focused = document.activeElement === frame.current
      switch (m.t) {
        case 'ready':
          sentTo.current = null
          wasHalted.current = false
          setPhase('ready')
          break
        case 'runStart':
          setRunning(true)
          setNotice(null)
          startRun()
          break
        case 'runEnd':
          setRunning(false)
          void endRun(m.score)
          break
        case 'buy': {
          const item = s.game.economy.items.find((i) => i.id === m.itemId)
          const no = !item ? 'That item is not in the shop any more.'
            : s.buying || s.pack ? 'Finish the other purchase first.'
            : !focused ? 'Click the game, then try again.'
            : Date.now() - lastBuy.current < BUY_COOLDOWN_MS ? 'Try again in a moment.' : null
          if (no || !item) post({ t: 'purchase', requestId: m.requestId, ok: false, reason: no ?? undefined })
          else setBuying({ requestId: m.requestId, item })
          break
        }
        case 'spot':
          askPack(m.spotId, { focused, busy: s.paused || s.buying !== null })
          break
        case 'use':
          reportUse(m.itemId)
          break
        case 'muted':
          if (!focused) break
          toldMuted.current = m.muted
          setMuted(m.muted)
          break
        case 'open':
          if (focused && !s.buying && !s.pack && Date.now() - lastOpen.current > 1000) {
            lastOpen.current = Date.now()
            onOpenRef.current(m.what)
          }
          break
        case 'error':
          if (m.phase === 'load' && UNREACHED.test(m.message)) {
            setPhase('unreached')
            // Being offline is nothing the AI could fix.
            if (!navigator.onLine) break
          } else if (m.phase === 'load' || m.phase === 'setup') setPhase('crashed')
          reportCrash(m)
          break
        case 'perf':
          bugs.current.fps = m.fps
          break
      }
    }
    window.addEventListener('message', listen)
    return () => window.removeEventListener('message', listen)
  }, [post, startRun, endRun, reportUse, reportCrash, askPack])

  const closePurchase = (bought: boolean, reason?: string) => {
    if (!buying) return
    lastBuy.current = Date.now()
    if (buying.requestId) post({ t: 'purchase', requestId: buying.requestId, ok: bought, reason })
    if (bought) onChanged()
    setBuying(null)
  }

  useImperativeHandle(ref, () => ({
    session: async () => (live.current.session ?? (await openSession())).id,
    buy: (item) => setBuying((b) => b ?? { requestId: null, item }),
    focus: () => frame.current?.focus({ preventScroll: true }),
    toggleFullscreen: () => {
      const go = document.fullscreenElement ? document.exitFullscreen() : box.current?.requestFullscreen()
      go?.then(() => frame.current?.focus()).catch(() => say('This browser does not allow fullscreen here.', 'bad'))
    },
  }), [openSession, say])

  useEffect(() => { if (phase === 'ready' && autoFocus) frame.current?.focus() }, [phase, autoFocus])

  const stale = !running && phase !== 'loading' && phase !== 'waiting' && version !== null && game.versionN !== null && game.versionN !== version
  const covered = phase !== 'ready' || failure !== null
  /** A strip has its own place for a new version. */
  const offered = stale && !strip
  // Whoever is looking at a crash is waiting for exactly this. Once per version, or a broken fix would load forever.
  const tried = useRef<number | null>(null)
  useEffect(() => {
    if (!stale || phase !== 'crashed' || tried.current === game.versionN) return
    tried.current = game.versionN
    void start()
  }, [stale, phase, game.versionN, start])

  return (
    <div ref={box} className={cx('relative isolate overflow-hidden bg-(--behind,#0d0f13) [&:fullscreen]:aspect-auto! [&:fullscreen]:max-h-none! [&:fullscreen]:rounded-none!', className)}>
      {playing && !failure && (
        <iframe key={playing.load} ref={frame} title={`${game.name}, playable game`} src={`/api/play/${game.id}/${playing.version}/index.html`}
          sandbox="allow-scripts allow-pointer-lock" allow="fullscreen; gamepad; autoplay"
          className={cx('absolute bottom-(--bottom,0px) right-(--right,0px) border-0',
            docked === 'left' ? 'w-[calc(100%-var(--bar)-var(--right,0px))]' : 'w-[calc(100%-var(--left,0px)-var(--right,0px))]',
            docked === 'top' ? 'h-[calc(100%-var(--bar)-var(--bottom,0px))]' : 'h-[calc(100%-var(--top,0px)-var(--bottom,0px))]')} />
      )}

      {covered && (
        <div className="absolute inset-0 grid place-items-center">
          <Image src={game.cover} alt="" fill sizes={strip ? '100vw' : '(min-width: 1024px) 840px, 100vw'} preload className="object-cover" />
          <div role="status" className="relative mx-4 max-w-sm rounded-3xl bg-surface px-6 py-5 text-center text-ink shadow-float">
            {!playable ? <p>The first version is being published, which takes a minute or two. It starts here on its own.</p>
              : failure ? <CoverMessage text={failure} action="Try again" onClick={start} />
              : phase === 'crashed' ? <CoverMessage text={`Version ${version} crashed while starting. The AI has the crash report, and a fixed version starts here on its own.`} action="Load it again" onClick={start} />
              : phase === 'unreached' ? <CoverMessage text="Part of the game did not arrive. Check your connection, then load it again." action="Load it again" onClick={start} />
              : phase === 'slow' ? <CoverMessage text="Still loading. It starts on its own once everything has arrived. If nothing happens, load it again." action="Load it again" onClick={start} />
              : <>
                <span className="flex items-center gap-3 font-semibold"><Spinner className="shrink-0" /> Loading {game.name}</span>
                {phase === 'waiting' && <span className="mt-1.5 block text-[15px] text-ink-2">This takes longer on a slow connection.</span>}
              </>}
          </div>
        </div>
      )}

      {strip && docked && <div className={cx('absolute left-0 top-0 bg-bg text-ink', docked === 'left' ? 'h-full w-(--bar)' : 'h-(--bar) w-full')}>{strip({ notice: covered ? null : notice, update: stale && !covered ? { version: game.versionN!, load: start } : null })}</div>}

      {/* With a strip, news about a finished run waits until the strip is back. Beside the game the strip is too narrow for a sentence, so there the news lies on the game, above the first line of the score screen. */}
      {!covered && (strip ? (docked === 'left' || (running && !docked)) && notice : stale || notice) && (
        <div className={cx('pointer-events-none absolute flex', docked === 'left' ? 'left-(--bar) right-(--right,0px) top-1.5 px-3 text-[13px]' : cx('inset-x-0 top-4 justify-center px-4 text-[15px]', noticeClassName))}>
          <div role="status" key={offered ? 'new' : notice?.id} className={cx('flex max-w-full animate-sheet-in items-center gap-3 rounded-3xl font-medium shadow-float', docked === 'left' ? 'px-4 py-1.5' : cx('py-2 pl-5', offered ? 'pr-2' : 'pr-5'), offered && 'pointer-events-auto', !offered && notice?.tone === 'bad' ? 'bg-down-soft text-down' : 'bg-surface text-ink')}>
            {offered ? <><span>Version {game.versionN} is ready</span><Button tone="ink" size="sm" className="h-10! rounded-full!" onClick={start}>Reload</Button></> : notice?.text}
          </div>
        </div>
      )}

      {children}

      <PurchaseSheet game={game} item={buying?.item ?? null} account={account} onClose={closePurchase} onTrade={() => { closePurchase(false, `You need more ${game.symbol} first.`); onOpen('trade') }} />
      <SpotSheet slug={slug} spot={pack?.spot ?? null} resume={pack?.resume} muted={muted} onClose={closePack} />
    </div>
  )
}

function CoverMessage({ text, action, onClick }: { text: string; action: string; onClick: () => void }) {
  return <div className="space-y-4"><p>{text}</p><Button tone="ink" onClick={onClick}>{action}</Button></div>
}
