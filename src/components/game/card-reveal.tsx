'use client'

import { useCallback, useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { Button, cx } from '@/components/ui'
import type { SpotOrder } from '@/lib/types'
import { useBrowser } from './bits'
import { CardBack, CardFront, lightOf, PACK_ART, PackArt, rankOf, type Won } from './spot-cards'
import { packSound } from './spot-sound'

// Tearing a pack open and turning its card over. The result is known before the first
// tear, so the light has the colour of the real tier from the start. Everything else is
// the same for every card: a longer or louder show for a rare one would be a reward for
// luck, and a common card would look like a loss.

/** Where the strip comes off, as a share of the height of the picture, and where the pouch begins and ends in it. */
const TEAR = 0.152
const LEFT = 0.036
const RIGHT = 1 - LEFT
/** Past this point the strip lets go by itself. */
const ENOUGH = 0.84

/** Milliseconds, then how much light and clay there is. */
const HOLD = 700
const TURN = 680
const POWER = 0.7
const RAYS = 10
const PELLETS = 36
const DROP = 760
const SETTLE = 900
const AUTO = 640

// A ragged edge that is the same on both halves.
const TEETH = Array.from({ length: 41 }, (_, i) => ({ x: i / 40, y: TEAR + (i % 2 ? 0.0045 : -0.0035) + Math.sin(i * 12.9898) * 0.0028 }))
const pct = (v: number) => `${(v * 100).toFixed(2)}%`
const TORN_BODY = `polygon(${TEETH.map((t) => `${pct(t.x)} ${pct(t.y)}`).join(',')},100% 100%,0 100%)`

/** Both fit the stage whatever its shape. In script, because the canvas needs the same numbers. */
const packHeight = (s: HTMLElement) => Math.min(s.clientHeight * 0.84, s.clientWidth * 1.18)
const cardHeight = (s: HTMLElement) => Math.min(s.clientHeight * 0.86, s.clientWidth * 1.2)

const clamp = (v: number, lo = 0, hi = 1) => Math.min(Math.max(v, lo), hi)
const smooth = (v: number) => { const x = clamp(v); return x * x * (3 - 2 * x) }
const out = (v: number) => 1 - (1 - clamp(v)) ** 3
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const alpha = (hex: string, a: number) => `${hex}${Math.round(clamp(a) * 255).toString(16).padStart(2, '0')}`

interface Bit { x: number; y: number; vx: number; vy: number; r: number; age: number; life: number; colour: number }

/** Everything that moves. Kept outside React, because it changes on every frame. */
const fresh = () => ({
  /** How far the strip is torn, where the hand is, and from which side it came (1 is from the left). */
  p: 0, target: 0, side: 1, auto: false,
  /** Milliseconds since the strip came off, or null before. */
  t: null as number | null,
  clock: 0, spin: 0, burst: false, shown: false,
  tx: 0, ty: 0, wantX: 0, wantY: 0,
  bits: [] as Bit[], crumbs: [] as Bit[],
})

/** Little balls of clay with light on them, one per colour. */
function pellets(colours: string[]): HTMLCanvasElement[] {
  return colours.map((colour) => {
    const c = document.createElement('canvas')
    c.width = c.height = 48
    const g = c.getContext('2d')!
    g.fillStyle = colour
    g.beginPath(); g.arc(24, 24, 22, 0, Math.PI * 2); g.fill()
    const light = g.createRadialGradient(17, 15, 1, 24, 24, 24)
    light.addColorStop(0, 'rgb(255 255 255 / 0.75)'); light.addColorStop(0.45, 'rgb(255 255 255 / 0.08)'); light.addColorStop(1, 'rgb(38 49 74 / 0.32)')
    g.fillStyle = light; g.globalCompositeOperation = 'source-atop'; g.fillRect(0, 0, 48, 48)
    return c
  })
}

/** The strip on its own, cut along the ragged edge. Mirrored for whoever tears from the right. */
function cutStrip(img: HTMLImageElement, mirrored: boolean): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = img.naturalWidth
  c.height = Math.ceil(img.naturalHeight * (TEAR + 0.01))
  const g = c.getContext('2d')!
  if (mirrored) { g.translate(c.width, 0); g.scale(-1, 1) }
  g.beginPath(); g.moveTo(0, 0)
  for (const t of TEETH) g.lineTo(t.x * c.width, t.y * img.naturalHeight)
  g.lineTo(c.width, 0); g.closePath(); g.clip()
  g.drawImage(img, 0, 0)
  return c
}

const calmly = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const byTouch = () => matchMedia('(pointer: coarse)').matches

/**
 * `card` is null while the seller has not sent it yet. The pack is there but stays closed.
 * `below` stands under the pack until the card is out, `details` after that.
 */
export function CardReveal({ card, odds, below, details, muted, onShown }: {
  card: Won | null
  odds: SpotOrder['pack']['odds']
  below?: ReactNode
  details: ReactNode
  muted: boolean
  onShown: () => void
}) {
  const calm = useBrowser(calmly, false)
  const touch = useBrowser(byTouch, false)
  const [phase, setPhase] = useState<'sealed' | 'open' | 'shown'>('sealed')
  const light = lightOf(card ? rankOf(card.rarity, odds) : -1)

  const stage = useRef<HTMLDivElement>(null)
  const behind = useRef<HTMLCanvasElement>(null)
  const before = useRef<HTMLCanvasElement>(null)
  const pack = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const strip = useRef<HTMLDivElement>(null)
  const lip = useRef<HTMLDivElement>(null)
  const hint = useRef<HTMLDivElement>(null)
  const knob = useRef<HTMLSpanElement>(null)
  const holder = useRef<HTMLDivElement>(null)
  const pull = useRef<HTMLButtonElement>(null)
  const result = useRef<HTMLDivElement>(null)

  const a = useRef(fresh())
  const loop = useRef(0)
  const cut = useRef<{ plain: HTMLCanvasElement; mirrored: HTMLCanvasElement } | null>(null)
  const balls = useRef<HTMLCanvasElement[]>([])
  const now = useRef({ light, muted, onShown })
  useEffect(() => { now.current = { light, muted, onShown } })

  const finish = useCallback(() => {
    if (a.current.shown) return
    a.current.shown = true
    setPhase('shown')
    now.current.onShown()
  }, [])

  // ---- One frame --------------------------------------------------------------

  const paint = useCallback((dt: number) => {
    const s = stage.current
    const back = behind.current?.getContext('2d')
    const front = before.current?.getContext('2d')
    if (!s || !back || !front || !holder.current) return
    const m = a.current
    const { light } = now.current
    const ratio = back.canvas.width / Math.max(s.clientWidth, 1)
    const W = s.clientWidth
    const H = s.clientHeight
    m.clock += dt
    // The rays slow down once the card is out, so nothing keeps moving next to the text.
    m.spin += dt * (m.shown ? Math.exp(-(m.t ?? 1e6) / 2600) * 6 : 1)

    // The pack. It floats a little until somebody takes hold of it.
    const packH = packHeight(s)
    const packW = packH * (PACK_ART.width / PACK_ART.height)
    const bob = m.t === null && m.p === 0 && !m.shown ? Math.sin(m.clock / 900) * packH * 0.008 : 0
    const t = m.t ?? 0
    const drop = m.t === null ? 0 : clamp((t - 120) / (DROP - 160)) ** 2
    const px = (W - packW) / 2
    const py = (H - packH) / 2 + bob + drop * H * 1.15
    if (pack.current) {
      const at = `translate(-50%, calc(-50% + ${(bob + drop * H * 1.15).toFixed(1)}px)) rotate(${(drop * -5 * m.side).toFixed(2)}deg)`
      pack.current.style.transform = at
      const torn = m.p > 0 || m.t !== null
      if (hint.current) hint.current.style.opacity = torn ? '0' : '1'
      if (knob.current) knob.current.style.transform = `translate(${(smooth((m.clock % 2600) / 1100) * smooth((2600 - (m.clock % 2600)) / 900) * packW * 0.1).toFixed(1)}px, 0)`
      if (body.current) body.current.style.clipPath = torn ? TORN_BODY : ''
      if (lip.current) { lip.current.style.transform = at; lip.current.style.visibility = torn ? 'visible' : 'hidden' }
      if (strip.current) {
        const edge = pct(LEFT + (RIGHT - LEFT) * m.p)
        strip.current.style.visibility = torn && m.t === null ? 'visible' : 'hidden'
        strip.current.style.clipPath = `inset(0 ${m.side > 0 ? 0 : edge} ${pct(1 - TEAR - 0.012)} ${m.side > 0 ? edge : 0})`
      }
    }

    // The card: inside the pack, then alone, then turned over.
    const turnAt = DROP + HOLD
    const turn = m.shown && m.t === null ? 1 : clamp((t - turnAt) / TURN)
    const gone = m.t === null ? (m.shown ? 1 : 0) : out((t - 200) / 900)
    const build = m.t === null ? 0 : smooth((t - DROP * 0.6) / (HOLD + DROP * 0.4))
    const shake = turn === 0 ? build * build * 0.6 : 0
    const angle = 180 * (1 - smooth(turn))
    const lift = Math.sin(turn * Math.PI) * 0.07
    const scale = mix((packH * 0.7) / cardHeight(s), 1, gone) * (1 + build * (1 - turn) * 0.03 + lift)
    const back0 = (1 - gone) * packH * 0.03 + bob
    m.tx += (m.wantX - m.tx) * (1 - Math.exp(-dt / 110))
    m.ty += (m.wantY - m.ty) * (1 - Math.exp(-dt / 110))
    const c = holder.current.style
    c.opacity = m.p > 0 || m.t !== null || m.shown ? '1' : '0'
    c.transform = `translate(-50%, -50%) perspective(1100px) translate(${(Math.sin(m.clock * 0.071) * shake).toFixed(2)}px, ${(back0 + Math.cos(m.clock * 0.083) * shake).toFixed(2)}px) scale(${scale.toFixed(4)}) rotateX(${(m.ty * -9).toFixed(2)}deg) rotateY(${(angle + m.tx * 11).toFixed(2)}deg)`
    c.setProperty('--tx', m.tx.toFixed(3))
    c.setProperty('--ty', m.ty.toFixed(3))

    // Behind the card: glow, rays, clay.
    const after = turn < 1 ? 0 : clamp((t - turnAt - TURN) / SETTLE)
    const level = POWER * (m.t === null ? (m.shown ? 0.55 : m.p * 0.25) : mix(0.22 + build * 0.78, 0.55, smooth(after)))
    back.setTransform(ratio, 0, 0, ratio, 0, 0)
    back.clearRect(0, 0, W, H)
    const cx0 = W / 2
    const cy0 = H / 2
    const reach = Math.hypot(W, H) * 0.56
    if (level > 0.01) {
      const glow = back.createRadialGradient(cx0, cy0, 0, cx0, cy0, reach * mix(0.62, 1, level))
      glow.addColorStop(0, `rgb(255 255 255 / ${(level * 0.95).toFixed(3)})`)
      glow.addColorStop(0.34, alpha(light, level * 0.72))
      glow.addColorStop(1, alpha(light, 0))
      back.fillStyle = glow
      back.fillRect(0, 0, W, H)
      if (m.t !== null || m.shown) {
        const beam = back.createRadialGradient(cx0, cy0, packH * 0.18, cx0, cy0, reach)
        beam.addColorStop(0, `rgb(255 255 255 / ${(level * 0.17).toFixed(3)})`)
        beam.addColorStop(1, 'rgb(255 255 255 / 0)')
        back.fillStyle = beam
        for (let i = 0; i < RAYS; i++) {
          const at = (i / RAYS) * Math.PI * 2 + m.spin / 5200
          const wide = (Math.PI / RAYS) * (0.34 + 0.24 * Math.sin(i * 2.4 + m.spin / 700))
          // Three thin layers, so that a ray has soft edges.
          for (const part of [1, 0.72, 0.4]) {
            back.beginPath(); back.moveTo(cx0, cy0)
            back.lineTo(cx0 + Math.cos(at - wide * part) * reach, cy0 + Math.sin(at - wide * part) * reach)
            back.lineTo(cx0 + Math.cos(at + wide * part) * reach, cy0 + Math.sin(at + wide * part) * reach)
            back.closePath(); back.fill()
          }
        }
      }
    }
    if (m.t !== null && turn > 0.45 && !m.burst) {
      m.burst = true
      if (!now.current.muted) packSound.turn()
      for (let i = 0; i < PELLETS; i++) {
        const at = Math.random() * Math.PI * 2
        const v = packH * mix(0.33, 1.08, Math.random())
        m.bits.push({ x: cx0 + Math.cos(at) * packH * 0.22, y: cy0 + Math.sin(at) * packH * 0.34, vx: Math.cos(at) * v, vy: Math.sin(at) * v - packH * 0.35, r: packH * mix(0.008, 0.024, Math.random() ** 2), age: 0, life: mix(900, 1900, Math.random()), colour: i % 5 === 0 ? 2 : i % 5 < 3 ? 0 : 1 })
      }
    }
    m.bits = fly(back, m.bits, dt, packH * 1.5, balls.current)

    // In front: light out of the gap, the strip in the hand, crumbs.
    front.setTransform(ratio, 0, 0, ratio, 0, 0)
    front.clearRect(0, 0, W, H)
    const edgeY = py + packH * TEAR
    if (m.p > 0 && drop < 0.6 && !m.shown) {
      const from = m.side > 0 ? LEFT : RIGHT
      const to = from + m.side * (RIGHT - LEFT) * m.p
      const x1 = px + packW * Math.min(from, to)
      const x2 = px + packW * Math.max(from, to)
      const tall = packH * (0.05 + 0.16 * m.p) * (1 - drop)
      const beam = front.createLinearGradient(0, edgeY, 0, edgeY - tall)
      beam.addColorStop(0, `rgb(255 255 255 / ${(0.9 * (1 - drop / 0.6)).toFixed(3)})`)
      beam.addColorStop(0.35, alpha(light, 0.42 * POWER * (1 - drop / 0.6)))
      beam.addColorStop(1, alpha(light, 0))
      front.fillStyle = beam
      front.beginPath(); front.moveTo(x1, edgeY + 1); front.lineTo(x2, edgeY + 1); front.lineTo(x2 + tall * 0.25, edgeY - tall); front.lineTo(x1 - tall * 0.25, edgeY - tall); front.closePath(); front.fill()
    }
    const flight = clamp(t / 620)
    if (m.p > 0 && flight < 1 && cut.current && !m.shown) drawStrip(front, m.side > 0 ? cut.current.plain : cut.current.mirrored, { side: m.side, p: m.p, flight, px, py, packW, packH, W })
    m.crumbs = fly(front, m.crumbs, dt, packH * 2.4, balls.current)

    // One soft bloom while the card stands on its edge.
    const bloom = turn > 0 && turn < 1 && !m.shown ? Math.sin(turn * Math.PI) ** 3 * 0.35 : 0
    if (bloom > 0.01) {
      const g = front.createRadialGradient(cx0, cy0, 0, cx0, cy0, reach)
      g.addColorStop(0, `rgb(255 255 255 / ${bloom.toFixed(3)})`); g.addColorStop(1, 'rgb(255 255 255 / 0)')
      front.fillStyle = g; front.fillRect(0, 0, W, H)
    }
    // The words come in while the card is still landing.
    if (m.t !== null && turn >= 1) finish()
  }, [finish])

  const run = useCallback(() => {
    if (loop.current) return
    let last = performance.now()
    const step = (at: number) => {
      const dt = Math.min(at - last, 40)
      last = at
      const m = a.current
      if (m.t !== null) m.t += dt
      else if (!m.shown) {
        const was = m.p
        if (m.auto) m.target = m.p = Math.min(1, m.p + (dt / AUTO) * (0.55 + m.p * 1.1))
        else m.p += (m.target - m.p) * (1 - Math.exp(-dt / 45))
        if (m.p - was > 0.0015) {
          if (!now.current.muted) packSound.tear((m.p - was) / Math.max(dt, 1))
          if (stage.current) crumble(m, m.p - was, stage.current)
        }
        if (m.p >= ENOUGH) { m.t = 0; m.p = Math.max(m.p, ENOUGH); setPhase('open'); if (!now.current.muted) packSound.pop(); navigator.vibrate?.(14) }
      }
      paint(dt)
      const resting = m.shown && m.bits.length === 0 && Math.abs(m.wantX - m.tx) + Math.abs(m.wantY - m.ty) < 0.004 && (m.t === null || m.t > 16_000)
      loop.current = resting ? 0 : requestAnimationFrame(step)
    }
    loop.current = requestAnimationFrame(step)
  }, [paint])

  // ---- Setting up ---------------------------------------------------------------

  useEffect(() => {
    const s = stage.current
    if (!s) return
    const fit = () => {
      const ratio = Math.min(devicePixelRatio || 1, 2)
      for (const c of [behind.current, before.current]) if (c) { c.width = Math.round(s.clientWidth * ratio); c.height = Math.round(s.clientHeight * ratio) }
      s.style.setProperty('--pack', `${packHeight(s)}px`)
      s.style.setProperty('--card', `${cardHeight(s)}px`)
      paint(0)
    }
    const watch = new ResizeObserver(fit)
    watch.observe(s)
    fit()
    return () => { watch.disconnect(); cancelAnimationFrame(loop.current); loop.current = 0; packSound.stop() }
  }, [paint])

  useEffect(() => {
    if (calm) return
    balls.current = pellets([light, '#f4f6fa', '#7f97ba'])
    const img = new window.Image()
    img.onload = () => { cut.current ??= { plain: cutStrip(img, false), mirrored: cutStrip(img, true) } }
    img.src = PACK_ART.src
    run()
  }, [calm, light, run])

  // A real card has a real picture. Fetch it while the pack is still closed.
  useEffect(() => { if (card?.image) new window.Image().src = card.image }, [card?.image])

  const ready = card !== null
  useEffect(() => { if (ready && phase === 'sealed') pull.current?.focus({ preventScroll: true }) }, [ready, phase])
  useEffect(() => {
    if (phase !== 'shown') return
    result.current?.focus({ preventScroll: true })
    if (!calm) run()
    else paint(0)
  }, [phase, calm, run, paint])

  // ---- Hands ----------------------------------------------------------------------

  const grip = useRef<{ x: number; p: number; moved: boolean } | null>(null)
  const down = (e: PointerEvent) => {
    if (!ready || calm || a.current.t !== null || a.current.auto) return
    e.currentTarget.setPointerCapture(e.pointerId)
    grip.current = { x: e.clientX, p: a.current.p, moved: false }
  }
  const move = (e: PointerEvent) => {
    const g = grip.current
    const m = a.current
    if (!g || !pack.current || m.t !== null) return
    const dx = e.clientX - g.x
    if (Math.abs(dx) > 8) g.moved = true
    // Which side it tears from is settled by the first real move. After that, pulling either way tears on.
    if (m.p === 0 && m.target === 0) { if (!g.moved) return; m.side = dx > 0 ? 1 : -1 }
    m.target = clamp(Math.max(m.target, g.p + Math.abs(dx) / (pack.current.offsetWidth * 0.8)))
  }
  const up = () => {
    if (grip.current?.moved) {
      // Browsers send a click after a pull, maybe on the backdrop, which would close the sheet.
      const swallow = (e: Event) => e.stopPropagation()
      window.addEventListener('click', swallow, { capture: true, once: true })
      setTimeout(() => window.removeEventListener('click', swallow, true), 60)
    }
    grip.current = null
  }

  const open = () => {
    if (!ready) return
    if (calm) return finish()
    a.current.auto = true
    run()
  }
  const skip = () => {
    a.current = { ...fresh(), shown: false, clock: a.current.clock }
    a.current.p = 1
    packSound.stop()
    finish()
    paint(0)
  }

  const tilt = (e: PointerEvent) => {
    if (phase !== 'shown' || calm) return
    const box = e.currentTarget.getBoundingClientRect()
    a.current.wantX = clamp((e.clientX - box.left) / box.width) * 2 - 1
    a.current.wantY = clamp((e.clientY - box.top) / box.height) * 2 - 1
    run()
  }
  const level = () => { a.current.wantX = a.current.wantY = 0; if (phase === 'shown' && !calm) run() }

  const shape = 'absolute left-1/2 top-1/2 will-change-transform'
  return (
    <div className="-mx-6 -mb-6 flex min-h-[min(calc(88dvh-5.25rem),44rem)] flex-col">
      <div ref={stage} onPointerMove={tilt} onPointerLeave={level} className="relative min-h-[min(18rem,36dvh)] flex-1 overflow-hidden bg-[#d3dce9] dark:bg-[#161a23]">
        <canvas ref={behind} aria-hidden className="absolute inset-0 size-full" />

        {/* The far side of the pouch, seen through the gap. */}
        {phase !== 'shown' && (
          <div ref={lip} aria-hidden className={cx(shape, 'aspect-600/867 h-(--pack)')} style={{ visibility: 'hidden' }}>
            <span className="absolute inset-x-[5.6%] top-[13.8%] h-[5%] rounded-t-[3px] bg-linear-to-b from-[#8d9db8] to-[#33415c]" />
          </div>
        )}
        <div ref={holder} aria-hidden={phase !== 'shown'} style={{ opacity: 0 }} className={cx(shape, 'aspect-5/7 h-(--card) [container-type:size] [transform-style:preserve-3d]')}>
          {/* Two faces back to back. The holder turns, so each one is only seen from its own side. */}
          {card && <Faces card={card} />}
        </div>

        {phase !== 'shown' && (
          <div ref={pack} aria-hidden className={cx(shape, 'aspect-600/867 h-(--pack) drop-shadow-[0_14px_18px_rgb(35_48_75/0.28)]')} style={{ transform: 'translate(-50%, -50%)' }}>
            <div ref={body} className="absolute inset-0"><PackArt className="size-full" flat /></div>
            <div ref={strip} className="absolute inset-0" style={{ visibility: 'hidden' }}><PackArt className="size-full" flat /></div>
            {ready && !calm && (
              <div ref={hint} className="absolute inset-x-[5%] flex h-0 items-center transition-opacity duration-200" style={{ top: pct(TEAR) }}>
                <span className="absolute inset-x-0 border-t-2 border-dashed border-[#5d7396]/70" />
                <span ref={knob} className="-ml-2 grid size-9 place-items-center rounded-full bg-white text-[#3f5272] shadow-[0_2px_8px_rgb(35_48_75/0.35)]">
                  <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 10h11.5M11 5.5l4.5 4.5-4.5 4.5" /></svg>
                </span>
              </div>
            )}
          </div>
        )}
        <canvas ref={before} aria-hidden className="pointer-events-none absolute inset-0 size-full" />

        {phase === 'sealed' && ready && (
          <button ref={pull} type="button" aria-label="Tear the pack open" onClick={open} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
            className="absolute inset-0 cursor-grab! touch-none select-none -outline-offset-4! active:cursor-grabbing!" />
        )}
        {phase !== 'shown' && ready && !calm && <Button size="sm" tone="quiet" onClick={skip} className="absolute! bottom-3 right-3 bg-surface/85! hover:bg-surface!">Skip</Button>}
      </div>

      <div ref={result} tabIndex={-1} className="px-6 pb-6 pt-5 outline-none">
        {phase === 'shown' ? <div className="grid grid-rows-[1fr] transition-[grid-template-rows,opacity] duration-700 ease-soft starting:grid-rows-[0fr] starting:opacity-0"><div className="min-h-0 overflow-hidden px-1 -mx-1">{details}</div></div>
          : ready && calm ? <Button tone="ink" size="lg" className="w-full" onClick={open}>Open the pack</Button>
          : ready ? <p role="status" className="text-center text-[15px] text-ink-2">{phase === 'open' ? ' ' : touch ? 'Drag across the top to tear it open, or tap it.' : 'Drag across the top to tear it open, or press Space.'}</p>
          : below}
      </div>
    </div>
  )
}

function Faces({ card }: { card: Won }) {
  return (
    <>
      <div className="absolute inset-0 drop-shadow-[0_12px_16px_rgb(35_48_75/0.3)] [backface-visibility:hidden]"><CardFront card={card} /></div>
      <div className="absolute inset-0 drop-shadow-[0_12px_16px_rgb(35_48_75/0.3)] [backface-visibility:hidden] [transform:rotateY(180deg)]"><CardBack /></div>
    </>
  )
}

/** Clay breaks off where the strip comes loose. */
function crumble(m: ReturnType<typeof fresh>, torn: number, s: HTMLElement) {
  const h = packHeight(s)
  const w = h * (PACK_ART.width / PACK_ART.height)
  const at = m.side > 0 ? LEFT + (RIGHT - LEFT) * m.p : RIGHT - (RIGHT - LEFT) * m.p
  for (let i = 0; i < Math.min(3, Math.ceil(torn * 60)); i++) m.crumbs.push({ x: (s.clientWidth - w) / 2 + w * at, y: (s.clientHeight - h) / 2 + h * TEAR, vx: (Math.random() - 0.5) * h * 0.5, vy: -Math.random() * h * 0.6, r: h * mix(0.004, 0.011, Math.random()), age: 0, life: 700, colour: i % 2 ? 1 : 2 })
}

function fly(g: CanvasRenderingContext2D, bits: Bit[], dt: number, gravity: number, balls: HTMLCanvasElement[]): Bit[] {
  const s = dt / 1000
  for (const b of bits) {
    b.age += dt
    b.vy += gravity * s
    b.vx *= 1 - 0.7 * s
    b.x += b.vx * s
    b.y += b.vy * s
    const ball = balls[b.colour]
    if (!ball) continue
    g.globalAlpha = clamp((b.life - b.age) / 260)
    g.drawImage(ball, b.x - b.r, b.y - b.r, b.r * 2, b.r * 2)
  }
  g.globalAlpha = 1
  return bits.filter((b) => b.age < b.life)
}

/** The loose part of the strip, curling away from where it still holds. Drawn in thin slices along the curl. */
function drawStrip(g: CanvasRenderingContext2D, art: HTMLCanvasElement, { side, p, flight, px, py, packW, packH, W }: { side: number; p: number; flight: number; px: number; py: number; packW: number; packH: number; W: number }) {
  const slices = 46
  const tall = (art.height / art.width) * packW
  g.save()
  if (side < 0) { g.translate(W, 0); g.scale(-1, 1) }
  const away = out(flight)
  g.translate(away * packW * -0.42, away * packH * -0.2 + flight * flight * packH * 0.16)
  g.globalAlpha = 1 - smooth((flight - 0.45) / 0.55)
  // Everything below is drawn as if it was torn from the left.
  const end = LEFT + (RIGHT - LEFT) * (flight > 0 ? 1 : p)
  let x = px + packW * end
  let y = py + packH * TEAR
  g.translate(x, y); g.rotate(away * 0.7); g.translate(-x, -y)
  const each = (packW * (end - LEFT)) / slices
  const bend = (0.5 + p * 1.15) / slices
  for (let i = 0; i < slices; i++) {
    const angle = bend * (i + 1) * (0.35 + (0.65 * (i + 1)) / slices)
    x -= Math.cos(angle) * each
    y -= Math.sin(angle) * each
    const sx = (end - ((i + 1) / slices) * (end - LEFT)) * art.width
    const sw = ((end - LEFT) / slices) * art.width
    g.save()
    g.translate(x, y)
    g.rotate(angle)
    g.drawImage(art, sx, 0, sw + 1, art.height, 0, -packH * TEAR, each + 1, tall)
    g.restore()
  }
  g.restore()
}
