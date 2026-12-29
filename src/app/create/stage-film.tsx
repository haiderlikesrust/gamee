'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Moving, type Footage } from '@/components/home/moving'
import { cx } from '@/components/ui'
import type { Corners, StageShot } from '@/lib/stage'
import { CoinFace } from './logo'

// What stands behind everything on the stage: the still of a shot at once, its film over it as soon as the page has
// time, one film and never two. Without a film the still is the whole picture.

export interface OnSign { logo: string; symbol: string }
interface Size { w: number; h: number }
/** Where the edges are cut when the window has another shape than the picture. */
const AT = { x: 0.5, y: 0.42 }

export function StageFilm({ shot, sign, on, onShown }: { shot: StageShot | null; /** The picture of this game stands there now. */ onShown: (template: StageShot['template'], /** False: its picture could not be fetched. */ ok: boolean) => void; /** What a billboard shows. Null: the creator wants no signs. */ sign: OnSign | null; /** Nothing plays under a game that is open. */ on: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<Size | null>(null)
  useLayoutEffect(() => {
    const at = box.current
    if (!at) return
    const look = () => setSize((s) => (s?.w === at.offsetWidth && s.h === at.offsetHeight ? s : { w: at.offsetWidth, h: at.offsetHeight }))
    look()
    const o = new ResizeObserver(look)
    o.observe(at)
    return () => o.disconnect()
  }, [])
  /** Upright windows get the upright cut. A keyboard that opens makes the window low, and that is no reason to load another film. */
  const upright = useRef<{ w: number; up: boolean } | null>(null)
  if (size && upright.current?.w !== size.w) upright.current = { w: size.w, up: size.h > size.w * 1.1 }
  const up = !!upright.current?.up

  // The one before stays until the next one can be shown, so there is never a hole.
  const [layers, setLayers] = useState<StageShot[]>([])
  useEffect(() => {
    if (!shot || !size) return
    let live = true
    const show = () => { if (!live) return; onShown(shot.template, true); setLayers((l) => (l.at(-1)?.picture === shot.picture ? l : [...l.slice(-1), shot])) }
    // The picture before can be of another game, so nothing at all is better.
    const fail = () => { if (!live) return; onShown(shot.template, false); setLayers([]) }
    const img = new Image()
    img.src = pictureOf(shot, up)
    img.decode().then(show, () => (img.complete && img.naturalWidth ? show() : fail()))
    return () => { live = false }
  }, [shot, size, up, onShown])
  useEffect(() => {
    if (layers.length < 2) return
    const t = setTimeout(() => setLayers((l) => l.slice(-1)), 700)
    return () => clearTimeout(t)
  }, [layers])

  return (
    <div ref={box} aria-hidden className="absolute inset-0 overflow-hidden bg-[#20242c]">
      {size && layers.map((s, i) => <Layer key={s.picture} shot={s} up={up} size={size} sign={sign} on={on && i === layers.length - 1} />)}
    </div>
  )
}

const pictureOf = (s: StageShot, up: boolean) => (up && s.tallPicture) || s.picture

function Layer({ shot, up, size, sign, on }: { shot: StageShot; up: boolean; size: Size; sign: OnSign | null; on: boolean }) {
  const [ratio, setRatio] = useState<number | null>(null)
  const clip = useMemo((): Footage => (up ? { steps: [{ src: shot.tall, w: 540, h: 960 }] } : { wide: shot.film, small: shot.small }), [shot, up])
  const corners = up && shot.tallPicture ? shot.tallSign : shot.sign
  return (
    <div className="absolute inset-0 animate-swap" style={{ objectPosition: `${AT.x * 100}% ${AT.y * 100}%` }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- the file is made for exactly this place, and it has to be there at once */}
      <img key={pictureOf(shot, up)} src={pictureOf(shot, up)} alt="" className="absolute inset-0 size-full object-cover [object-position:inherit]" onLoad={(e) => setRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)} />
      <Moving key={up ? shot.tall : shot.film} clip={clip} on={on} first={1} />
      {sign && corners && ratio && <Billboard corners={corners} ratio={ratio} size={size} sign={sign} dark={shot.time === 'night'} />}
    </div>
  )
}

/** The matrix that lays a flat board of this size on four points of the window. */
export function onto(w: number, h: number, q: readonly (readonly [number, number])[]): string {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q as [[number, number], [number, number], [number, number], [number, number]]
  const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3
  const d = dx1 * dy2 - dx2 * dy1, g = (dx3 * dy2 - dx2 * dy3) / d, k = (dx1 * dy3 - dx3 * dy1) / d
  const m = [(x1 - x0 + g * x1) / w, (y1 - y0 + g * y1) / w, 0, g / w, (x3 - x0 + k * x3) / h, (y3 - y0 + k * y3) / h, 0, k / h, 0, 0, 1, 0, x0, y0, 0, 1]
  return `matrix3d(${m.map((n) => +n.toPrecision(8)).join(',')})`
}

/** The coin on the billboard of the shot. The camera of such a shot stands still. */
function Billboard({ corners, ratio, size, sign, dark }: { corners: Corners; ratio: number; size: Size; sign: OnSign; dark: boolean }) {
  const wide = size.w / size.h > ratio, w = wide ? size.w : size.h * ratio, h = wide ? size.w / ratio : size.h
  const points = corners.map(([x, y]) => [(size.w - w) * AT.x + x * w, (size.h - h) * AT.y + y * h] as const)
  const far = (a: number, b: number) => Math.hypot(points[a]![0] - points[b]![0], points[a]![1] - points[b]![1])
  const W = 480, H = Math.round((W * (far(0, 3) + far(1, 2))) / (far(0, 1) + far(3, 2)))
  const side = Math.min(H * 0.62, 150), text = `$${sign.symbol || 'COIN'}`
  const style: CSSProperties = { width: W, height: H, transform: onto(W, H, points), transformOrigin: '0 0', padding: '0 28px', gap: 22 }
  return (
    <div style={style} className={cx('absolute left-0 top-0 flex items-center justify-center overflow-hidden bg-[#f4f1ea] text-[#1c1a16]', dark && 'brightness-[0.82]')}>
      <span style={{ width: side, height: side }} className="shrink-0"><CoinFace logo={sign.logo} className="size-full" /></span>
      <span className="whitespace-nowrap font-display font-bold leading-none tracking-[-0.02em]" style={{ fontSize: Math.min(H * 0.5, (W - 78 - side) / (text.length * 0.62)) }}>{text}</span>
    </div>
  )
}
