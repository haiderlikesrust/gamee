'use client'

import Image from 'next/image'
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react'
import { CoverMessage, NO_ENGINE, UNREACHED, useCrashes, useMuted, type Dock } from '@/components/game/game-host'
import { Loaded } from '@/components/game/bits'
import { describeHit } from '@/components/game/run-host'
import { keepPicture, keptPictures } from '@/components/game/picture-memory'
import { useSigns } from '@/components/game/sign-wire'
import type { PlayerAccount } from '@/components/game/use-player'
import { cx, Spinner } from '@/components/ui'
import { BRIDGE_VERSION, gameRule, parseGameMessage, type GameRule, type HostToGame } from '@/lib/bridge'
import { api, errorText } from '@/lib/client'
import { payHours } from '@/lib/limits'
import { meter, ROOM_FRAME_SAYS, roomItems, roomPlayer, roomRules, type RoomFromGame, type RoomToGame, type RoomWay } from '@/lib/rooms'
import { NO_COIN, signsOf } from '@/lib/signs'
import type { GameDetail, RuleHit } from '@/lib/types'
import type { Link, LinkView } from './link'
import type { RoomGame } from './room-game'

// The game while people play it together. It is a frame of its own, so nothing the game knew from a run alone comes along:
// a game in a room can pass on what it knows to strangers. So it never hears of a wallet, a balance, a tier, a badge, a sum
// of coins, or whether somebody is signed in, and tell() is the only place that speaks to it about its player.

const WAITING_MS = 8000, SLOW_MS = 25_000
/** More rules than this never come true in an honest match. The server counts at most five a day of each. */
const RULES = 40

/** The rules every screen of a room has: the same list for all, whoever holds what. In a private lobby a rule can still change the game, and nobody hears of it, because it gives nothing. */
export function rulesInRoom(game: Pick<GameDetail, 'economy' | 'waitingRules' | 'closedRules'>, way: RoomWay, open = true): GameRule[] {
  const off = new Set([...game.waitingRules, ...(game.closedRules ?? [])])
  if (!open) return rulesInRoom(game, way).flatMap((r) => (r.then.length ? [{ ...r, report: false }] : []))
  return roomRules(game.economy.rules.filter((r) => r.on && !r.who.tier && !r.who.group && !off.has(r.id) && r.when.on !== 'won' && (!r.counts || r.counts.includes(way))).map((r) => gameRule(r)))
}

/** Read instead of the game by somebody who came in while a match of the version before was running. */
export const CHANGED = 'This game has just been updated. You come in with the next match.'

export interface RoomFrameHandle { focus: () => void; /** The frame itself, for the recorder of clips. */ el: () => HTMLIFrameElement | null }

const writing = () => !!document.activeElement?.matches('input, textarea')

export function RoomFrame({ game, account, link, view, paused, docked, onNote, onEarned, ref, children }: {
  game: RoomGame; account: PlayerAccount | null; link: Link; view: LinkView
  /** A sheet of the page lies over the game. The match goes on, only this player stands still. */ paused: boolean
  docked: Dock
  /** Something the player should read. It may be about coins, so it stays on the page. */ onNote: (text: string, tone?: 'plain' | 'bad') => void
  onEarned: () => void
  ref?: Ref<RoomFrameHandle>; children?: ReactNode
}) {
  const { mint } = game, { frame, session } = view
  const [muted, setMuted] = useMuted()
  const el = useRef<HTMLIFrameElement>(null)
  const [tried, setTried] = useState(0)
  const key = frame ? `${frame.key}.${tried}` : null
  const [phase, setPhase] = useState<{ of: string | null; is: 'loading' | 'waiting' | 'slow' | 'ready' | 'crashed' | 'unreached' | 'missing' }>({ of: null, is: 'loading' })
  const is = phase.of === key ? phase.is : 'loading'
  const [loaded, setLoaded] = useState<{ of: string | null; share: number }>({ of: null, share: 0 })

  const player = account && account.player.wallet === (session?.player.wallet ?? null) ? account.player : session?.player ?? null
  const live = useRef({ game, player, frame, muted, key, session, open: view.open })
  useEffect(() => { live.current = { game, player, frame, muted, key, session, open: view.open } })

  const post = useCallback((m: HostToGame) => el.current?.contentWindow?.postMessage(m, '*'), [])
  const signs = useSigns(game.free ? NO_COIN : signsOf(game), game.free ? null : game.logo, post)
  const toldMuted = useRef<boolean | null>(null), told = useRef('')
  /** Everything a game in a room ever hears about its own player. */
  const tell = useCallback((what: 'init' | 'player') => {
    const { game: g, player: p, frame: f, muted: m } = live.current
    if (!p || !f) return
    const { items } = g.economy, { way } = f.start, mine = roomPlayer(p, items, way)
    told.current = JSON.stringify(mine)
    // practice says who has no wallet, so it is the same for everybody.
    if (what === 'init') { toldMuted.current = m; post({ t: 'init', v: BRIDGE_VERSION, symbol: g.symbol, player: mine, items: roomItems(items, way), tiers: [], muted: m, practice: false, spots: [], rules: rulesInRoom(g, way, live.current.open) }) }
    if (what === 'player' || m) post({ t: 'player', player: mine })
  }, [post])

  useEffect(() => {
    if (!key) return
    setPhase({ of: key, is: 'loading' })
    const to = (from: string, next: 'waiting' | 'slow') => setPhase((p) => (p.of === key && p.is === from ? { of: key, is: next } : p))
    const a = setTimeout(() => to('loading', 'waiting'), WAITING_MS), b = setTimeout(() => to('waiting', 'slow'), SLOW_MS)
    return () => { clearTimeout(a); clearTimeout(b) }
  }, [key])
  useEffect(() => () => link.unready(), [link])

  // A look bought in another window, for example. What stays the same is not sent again.
  const playerKey = is === 'ready' && player && frame ? JSON.stringify(roomPlayer(player, game.economy.items, frame.start.way)) : null
  useEffect(() => { if (playerKey && playerKey !== told.current) tell('player') }, [playerKey, tell])
  useEffect(() => {
    if (is !== 'ready' || toldMuted.current === muted) return
    toldMuted.current = muted
    post({ t: 'mute', muted })
    // The game draws its menu again when the player changes, and the speaker in it.
    tell('player')
  }, [is, muted, post, tell])
  const wasPaused = useRef(false)
  useEffect(() => {
    if (is !== 'ready' || paused === wasPaused.current) return
    wasPaused.current = paused
    post({ t: paused ? 'pause' : 'resume' })
    if (!paused && !writing()) el.current?.focus({ preventScroll: true })
  }, [is, paused, post])

  // ---- Rules --------------------------------------------------------------------------------

  const rules = useRef({ match: 0, n: 0 })
  const rule = useCallback((ruleId: string) => {
    const { game: g, player: p } = live.current, at = link.run(), match = link.view.match?.n ?? 0, r = rules.current
    if (r.match !== match) rules.current = { match, n: 0 }
    if (!live.current.open || !p?.wallet || !at || rules.current.n >= RULES || !g.economy.rules.some((x) => x.id === ruleId)) return
    rules.current.n++
    api<{ hits: RuleHit[] }>(`/api/games/${mint}/run`, { body: { ...at, action: 'rule', ruleId } }).then(({ hits }) => {
      for (const h of hits) { const text = describeHit(h, g.symbol, g.rulePot?.coins, g.payoutsPaused, payHours(g.economy.treasury.rulePay)); if (text) onNote(text) }
      if (hits.some((h) => h.given.length)) onEarned()
    }, (e: unknown) => onNote(`What you earned just now was not saved. ${errorText(e)}`, 'bad'))
  }, [link, mint, onNote, onEarned])

  const { report, fps } = useCrashes(mint, useCallback(() => ({ session: live.current.session?.sessionId ?? null, version: live.current.frame?.facts.version ?? null }), []))

  // ---- What the game says -----------------------------------------------------------------------

  useEffect(() => {
    // The packets have limits of their own. This is for everything else, so that a broken game cannot keep the page busy.
    const calm = meter(30, 120)
    const listen = (e: MessageEvent) => {
      if (!el.current || e.source !== el.current.contentWindow) return
      const t = (e.data as { t?: unknown } | null)?.t
      if (typeof t !== 'string' || !ROOM_FRAME_SAYS.has(t) || (t !== 'net' && !calm(performance.now()))) return
      const m = parseGameMessage(e.data), s = live.current
      if (!m || !s.key) return
      switch (m.t) {
        case 'hello': if (s.frame) post({ t: 'setup', ...s.frame.facts.settings, room: s.frame.start, signs: signs(), picture: keptPictures() }); break
        case 'loading': setLoaded({ of: s.key, share: m.share }); break
        case 'ready':
          wasPaused.current = false
          setPhase({ of: s.key, is: 'ready' })
          tell('init')
          link.ready((x: RoomToGame) => post(x))
          break
        case 'rule': rule(m.ruleId); break
        case 'muted':
          if (document.activeElement !== el.current) break
          toldMuted.current = m.muted
          setMuted(m.muted)
          break
        case 'error':
          if (m.phase === 'load' && NO_ENGINE.test(m.message)) { setPhase({ of: s.key, is: 'missing' }); break }
          if (m.phase === 'load' && UNREACHED.test(m.message)) { setPhase({ of: s.key, is: 'unreached' }); if (!navigator.onLine) break } else if (m.phase === 'load' || m.phase === 'setup') setPhase({ of: s.key, is: 'crashed' })
          if (!s.game.free) report(m)
          break
        case 'picture': keepPicture(m.real, m); break
        case 'perf': fps.current = m.fps; break
        default: link.fromFrame(m as RoomFromGame)
      }
    }
    window.addEventListener('message', listen)
    return () => window.removeEventListener('message', listen)
  }, [link, post, tell, rule, report, fps, setMuted, signs])

  useImperativeHandle(ref, () => ({ focus: () => el.current?.focus({ preventScroll: true }), el: () => el.current }), [])
  // Somebody who writes to the others while it loads keeps the keyboard.
  useEffect(() => { if (is === 'ready' && !writing()) el.current?.focus({ preventScroll: true }) }, [is])

  /**
   * A starting game keeps only its newest version. Whoever comes into a match of the one before gets no frame of it, and the next
   * match has the new one for all. Asked once for each frame, so one that stands is never taken away.
   */
  const old = useRef({ key: -1, is: false })
  if (frame && session && old.current.key !== frame.key) old.current = { key: frame.key, is: !!game.free && session.version !== frame.facts.version }
  const changed = !!frame && old.current.is

  const again = () => { link.unready(); setTried((n) => n + 1) }
  return (
    <div className="relative isolate size-full overflow-hidden bg-(--behind,#0d0f13)">
      {frame && !changed && (
        <iframe key={key} ref={el} title={`${game.name}, together with others`} src={game.free ? game.free.frame(frame.facts.version) : `/api/play/${game.id}/${frame.facts.version}/index.html`} sandbox="allow-scripts allow-pointer-lock" allow="fullscreen; gamepad; autoplay"
          className={cx('absolute bottom-(--bottom,0px) right-(--right,0px) border-0',
            docked === 'left' ? 'w-[calc(100%-var(--bar)-var(--right,0px))]' : 'w-[calc(100%-var(--left,0px)-var(--right,0px))]',
            docked === 'top' ? 'h-[calc(100%-var(--bar)-var(--bottom,0px))]' : 'h-[calc(100%-var(--top,0px)-var(--bottom,0px))]')} />
      )}
      {changed ? (
        <div className="absolute inset-0 grid place-items-center">
          <Image src={game.cover} alt="" fill sizes="100vw" className="object-cover" />
          <p role="status" className="relative mx-4 max-w-sm rounded-3xl bg-surface px-6 py-5 text-center text-ink shadow-float">{CHANGED}</p>
        </div>
      ) : is !== 'ready' && (
        // A game that holds the mouse waits for a click before it is ready, so a click goes through the picture.
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <Image src={game.cover} alt="" fill sizes="100vw" preload className="object-cover" />
          <div role="status" className="relative mx-4 max-w-sm rounded-3xl bg-surface px-6 py-5 text-center text-ink shadow-float [&_button]:pointer-events-auto">
            {is === 'crashed' ? <CoverMessage text={game.free ? 'The game crashed while starting.' : 'The game crashed while starting. The AI has the crash report.'} action="Load it again" onClick={again} />
              : is === 'unreached' ? <CoverMessage text="Part of the game did not arrive. Check your connection, then load it again." action="Load it again" onClick={again} />
              : is === 'missing' ? <CoverMessage text="This game needs a part of our site that is not there yet. Your connection is fine. Please come back later." action="Try again" onClick={again} />
              : is === 'slow' ? <CoverMessage text="Still loading. You come in on your own once everything has arrived." action="Load it again" onClick={again} />
              : <>
                <span className="flex items-center gap-3 font-semibold"><Spinner className="shrink-0" /> Loading {game.name}</span>
                <span className="mt-1.5 block text-[15px] text-ink-2">{is === 'waiting' ? 'This takes longer on a slow connection.' : 'Everybody in a match gets a fresh copy of the game.'}</span>
                <Loaded share={loaded.of === key ? loaded.share : null} />
              </>}
          </div>
        </div>
      )}
      {children}
    </div>
  )
}
