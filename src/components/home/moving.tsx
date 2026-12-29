'use client'

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { Step } from '@/lib/server/steps'
import { PauseIcon, PlayIcon } from '../game/icons'
import { cx } from '../ui'

// Everything that moves on the home page asks here: whether it may, and which clips have a place at the moment.

// ---- One switch for the whole page ----------------------------------------------

const line = () => (navigator as { connection?: { saveData?: boolean; effectiveType?: string; downlink?: number; rtt?: number } }).connection
/** Somebody who saves data, or whose connection is slow, keeps the still pictures. */
function savesData() {
  const c = line()
  return !!c?.saveData || /(^|-)[23]g$/.test(c?.effectiveType ?? '') || matchMedia('(prefers-reduced-data: reduce)').matches
}

/** What somebody pressed. Until then it follows what their system asks for. */
let chosen: boolean | null = null
const listeners = new Set<() => void>()
const listen = (l: () => void) => {
  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  listeners.add(l)
  calm.addEventListener('change', l)
  return () => { listeners.delete(l); calm.removeEventListener('change', l) }
}
export const moves = () => chosen ?? (!matchMedia('(prefers-reduced-motion: reduce)').matches && !savesData())
const choose = (v: boolean) => { chosen = v; for (const l of listeners) l() }

/** Whether the page moves. Never on the server, so the first picture is always a still one. */
export const useMoving = () => useSyncExternalStore(listen, moves, () => false)

/** Holds everything on the page, or lets it go on. Without scripts nothing moves, and then it is not there. */
export function MotionButton({ className, short }: { className?: string; /** Only the sign on a phone. */ short?: boolean }) {
  const moving = useMoving(), here = useSyncExternalStore(() => () => {}, () => true, () => false)
  return (
    <button type="button" onClick={() => choose(!moving)} className={cx('inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-sunken pl-3 pr-4 text-[15px] font-semibold text-ink transition hover:bg-line dark:bg-line/60 dark:hover:bg-line', !here && 'invisible', short && 'max-sm:w-11 max-sm:justify-center max-sm:px-0!', className)}>
      {moving ? <PauseIcon className="size-4.5" /> : <PlayIcon className="size-4.5" />}<span className={cx(short && 'max-sm:sr-only')}>{moving ? 'Hold still' : 'Let it move'}</span>
    </button>
  )
}

/** True while it is on the screen, so nothing works where nobody looks. */
export function useSeen<T extends Element>(threshold = 0.2) {
  const ref = useRef<T>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const o = new IntersectionObserver(([e]) => setSeen(!!e?.isIntersecting), { threshold })
    if (ref.current) o.observe(ref.current)
    return () => o.disconnect()
  }, [threshold])
  return [ref, seen] as const
}

// ---- Who plays --------------------------------------------------------------------
// A phone plays three clips at the same time and no more. The largest that can be seen get the places.

const MOST = 8, MOST_PHONE = 3
const PHONE = '(max-width: 767px)'

interface Player { shown: number; first: number; tell: (plays: boolean) => void }
const players = new Set<Player>()
function share() {
  const most = matchMedia(PHONE).matches ? MOST_PHONE : MOST
  const seen = [...players].filter((p) => p.shown > 0).sort((a, b) => b.first - a.first || b.shown - a.shown)
  for (const p of players) p.tell(seen.indexOf(p) >= 0 && seen.indexOf(p) < most)
}

// ---- Which file ------------------------------------------------------------------

export interface Footage { /** All sizes of it, smallest first. */ steps?: Step[]; /** The upright cut, for a window that is higher than wide. */ tall?: Step[]; /** Where the sizes are not known: 1280 and 640 wide. */ wide?: string; small?: string }

/** A picture may be drawn this much larger than it is. Nobody sees it, and it saves the next larger file. */
const STRETCH = 1.15
/** Sharper than this is not worth its data on any screen. */
const DENSEST = 2

/** A phone has the light files for itself, and never loads more than this, however much of a clip its window cuts off. */
const LIGHT = 512, PHONE_MOST = 1280

/** The smallest file that is sharp in a window of this size, whose edges cut off what does not fit. ratio: real pixels for each of the page. */
export function fitting(clip: Footage, { w, h }: { w: number; h: number }, ratio: number, { lower = false, grows = 1, phone = false } = {}): Step | null {
  const plain = [clip.small && { src: clip.small, w: 640, h: 320 }, clip.wide && { src: clip.wide, w: 1280, h: 640 }].filter((s) => !!s)
  const all = h > w * 1.1 && clip.tall?.length ? clip.tall : clip.steps?.length ? clip.steps : plain, some = all.filter((s) => (phone ? s.w <= PHONE_MOST : s.w > LIGHT || s.h > s.w)), steps = some.length ? some : all
  const at = steps.findIndex((s) => s.w * STRETCH >= Math.max(w * grows, (h * s.w) / s.h) * Math.min(ratio, DENSEST))
  return steps[Math.max(0, (at < 0 ? steps.length - 1 : at) - (lower ? 1 : 0))] ?? null
}
/** Whoever saves data, or has a line that a large film would fill, gets one size less. The speed alone is only a guess of the browser, also low on a fast line that did little so far, so the way there has to be long as well. */
const weak = () => savesData() || ((line()?.downlink ?? 10) < 3 && (line()?.rtt ?? 0) >= 150)

/**
 * Silent play of the real game, over a still that is its first picture. It is fetched when the page is done with
 * everything else and the window is near, plays while somebody can see it, and shows nothing until it plays. So the
 * still never goes away for a black square, also where a phone refuses to play by itself. When the window becomes
 * larger than its file is good for, the larger file starts behind it at the same moment and then takes its place.
 */
export function Moving({ clip, grows = 1, first = 0, from, on = true }: { clip: Footage; /** How much wider this window becomes by itself. */ grows?: number; /** Goes before others when places are few. */ first?: number; /** The second it starts at. After that it goes round from the beginning. */ from?: number; on?: boolean }) {
  const moving = useMoving() && on
  const box = useRef<HTMLSpanElement>(null)
  const [near, setNear] = useState(false)
  const [place, setPlace] = useState(false)
  const [loaded, setLoaded] = useState(false)
  /** The file that plays, and the larger one that is on its way. */
  const [films, setFilms] = useState<Step[]>([])
  const [playing, setPlaying] = useState<string | null>(null)

  useEffect(() => {
    const at = box.current
    if (!at || !moving) return
    const me: Player = { shown: 0, first, tell: setPlace }
    players.add(me)
    const seen = new IntersectionObserver(([e]) => {
      me.shown = e && e.intersectionRatio >= 0.2 ? e.intersectionRect.width * e.intersectionRect.height : 0
      share()
    }, { threshold: [0, 0.2, 0.4, 0.6, 0.8, 1] })
    const close = new IntersectionObserver(([e]) => setNear(!!e?.isIntersecting), { rootMargin: '60% 0px' })
    seen.observe(at)
    close.observe(at)
    return () => { players.delete(me); seen.disconnect(); close.disconnect(); setPlace(false); share() }
  }, [moving, first])
  useEffect(() => {
    const done = () => setLoaded(true)
    if (document.readyState === 'complete') return done()
    window.addEventListener('load', done)
    return () => window.removeEventListener('load', done)
  }, [])

  const go = moving && place && loaded
  useEffect(() => {
    // Far away it gives its memory back. The file stays in the cache of the browser.
    if (!near) { setFilms([]); setPlaying(null); return }
    const at = box.current
    if (!go || !at) return
    const look = () => {
      const { offsetWidth: w, offsetHeight: h } = at, best = w && h ? fitting(clip, { w, h }, devicePixelRatio, { lower: weak(), grows, phone: matchMedia(PHONE).matches }) : null
      // Never back to a smaller one: it is here already. A turned phone gets the other cut.
      if (best) setFilms((now) => { const last = now.at(-1); return !last ? [best] : best.src === last.src || (best.w > best.h === last.w > last.h ? best.w <= last.w : Math.max(w / h, h / w) < 1.4) ? now : [now[0]!, best] })
    }
    look()
    let wait: ReturnType<typeof setTimeout> | undefined
    const size = new ResizeObserver(() => { clearTimeout(wait); wait = setTimeout(look, 500) })
    size.observe(at)
    return () => { clearTimeout(wait); size.disconnect() }
  }, [near, go, clip, grows])
  const plays = useCallback((src: string) => {
    setPlaying(src)
    setFilms((now) => (now.at(-1)?.src === src ? now.slice(-1) : now))
  }, [])

  return (
    <span ref={box} aria-hidden className="absolute inset-0 [object-position:inherit]">
      {films.map(({ src }) => <Film key={src} src={src} from={from} go={go} shown={playing === src} onPlays={plays} />)}
    </span>
  )
}

function Film({ src, from, go, shown, onPlays }: { src: string; from?: number; go: boolean; shown: boolean; onPlays: (src: string) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    if (go) video.current?.play().catch(() => { /* not allowed here, so the still stays */ })
    else video.current?.pause()
  }, [go])
  return (
    <video ref={video} src={from ? `${src}#t=${from}` : src} muted loop playsInline disablePictureInPicture disableRemotePlayback tabIndex={-1}
      onLoadedMetadata={(e) => { const v = e.currentTarget, old = v.previousElementSibling; if (old instanceof HTMLVideoElement && old.currentTime < v.duration) v.currentTime = old.currentTime }}
      onPlaying={(e) => { const v = e.currentTarget, show = () => { if (v.isConnected) onPlays(src) }; if (shown) return; v.requestVideoFrameCallback?.(show); setTimeout(show, 250) }}
      className={cx('absolute inset-0 size-full object-cover [object-position:inherit]', !shown && 'opacity-0')} />
  )
}
