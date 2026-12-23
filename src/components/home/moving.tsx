'use client'

import { useEffect, useRef, useState } from 'react'
import type { Clip } from '@/lib/server/starters'

/** Somebody who saves data, or whose connection is slow, keeps the still picture. */
function savesData() {
  const c = (navigator as { connection?: { saveData?: boolean; effectiveType?: string } }).connection
  return !!c?.saveData || /(^|-)[23]g$/.test(c?.effectiveType ?? '') || matchMedia('(prefers-reduced-data: reduce)').matches
}

/** Whether pictures move, and a way to change that. Until somebody does, it follows what their system asks for. */
export function useMoving() {
  const [may, setMay] = useState(false)
  const [chosen, setChosen] = useState<boolean | null>(null)
  useEffect(() => {
    const calm = matchMedia('(prefers-reduced-motion: reduce)')
    const look = () => setMay(!calm.matches && !savesData())
    look()
    calm.addEventListener('change', look)
    return () => calm.removeEventListener('change', look)
  }, [])
  return [chosen ?? may, setChosen] as const
}

/**
 * Silent play of the real game, over a still that is its first picture. It is fetched when the page is done with
 * everything else, plays while somebody can see it, and shows nothing until it plays. So the still never goes away for
 * a black square, also where a phone refuses to play by itself.
 */
export function Moving({ clip, on }: { clip: Clip; on: boolean }) {
  const box = useRef<HTMLSpanElement>(null), video = useRef<HTMLVideoElement>(null)
  const [seen, setSeen] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [src, setSrc] = useState<string | null>(null)
  const [playing, setPlaying] = useState(false)

  useEffect(() => {
    const o = new IntersectionObserver(([e]) => setSeen(!!e?.isIntersecting), { threshold: 0.3 })
    if (box.current) o.observe(box.current)
    return () => o.disconnect()
  }, [])
  useEffect(() => {
    const done = () => setLoaded(true)
    if (document.readyState === 'complete') return done()
    window.addEventListener('load', done)
    return () => window.removeEventListener('load', done)
  }, [])

  const go = on && seen && loaded
  useEffect(() => { if (go) setSrc((s) => s ?? (matchMedia('(min-width: 640px)').matches ? clip.wide : clip.small)) }, [go, clip])
  useEffect(() => {
    if (go) video.current?.play().catch(() => { /* not allowed here, so the still stays */ })
    else video.current?.pause()
  }, [go, src])

  return (
    <span ref={box} aria-hidden className="absolute inset-0">
      {src && <video ref={video} src={src} muted loop playsInline disablePictureInPicture disableRemotePlayback tabIndex={-1} onPlaying={() => setPlaying(true)}
        className={`absolute inset-0 size-full object-cover ${playing ? '' : 'opacity-0'}`} />}
    </span>
  )
}
