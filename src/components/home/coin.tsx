'use client'

import { useEffect, useRef } from 'react'
import { cx } from '../ui'
import { useMoving } from './moving'

// The one coin of the home page. It is the "o" of the headline and the eye of the logo, and it goes along with whoever
// reads: out of the word, into the next heading, to a player, into a rule, into the fee, and at the end into the wallet.
// Without scripts, or when the page holds still, a coin simply sits in each of these places.

/** The eye of the logo. What is counted and earned is CoinMark, the coin with the slot, so a pile of money never stares. */
export function EyeCoin({ className }: { className?: string }) {
  return <b aria-hidden data-eye className={cx('eye', className)}><i /></b>
}

/** Fired on the window when the coin has come to a seat, with the name of the seat. */
export const LANDED = 'ploot:landed'

/** A place where the coin comes to rest. ring: it leaves a mark when the coin is away. */
export function Seat({ id, ring, className }: { id: string; ring?: boolean; className?: string }) {
  return <i aria-hidden data-seat={id} className={cx('seat relative inline-block shrink-0 rounded-full', ring && 'seat-ring', className)}><EyeCoin className="size-full" /></i>
}

/** On its way the coin is a little larger than a word. */
const SMALL = 44
/** Where the next seat is on the screen when the coin sets off and when it arrives, from the top. */
const LEAVES = 1.02, LANDS = 0.7
const between = (a: number, b: number, t: number) => a + (b - a) * t
const soft = (t: number) => t * t * (3 - 2 * t)

export function RollingCoin() {
  const moving = useMoving()
  const ref = useRef<HTMLElement>(null)

  useEffect(() => {
    const coin = ref.current
    if (!coin || !moving) return
    const face = coin.firstElementChild as HTMLElement
    const seats = [...document.querySelectorAll<HTMLElement>('[data-seat]')]
    if (seats.length < 2) return
    /** 2.4 means: on the way from seat 2 to seat 3, almost half of it done. Only the scroll position decides where it wants to be. */
    let now = -1, frame = 0, rests = -1
    /** How far the way to a seat is done. At the top of the page none has begun, and at the end of it all of them are over. */
    const done = (y: number) => {
      const h = innerHeight, last = document.documentElement.scrollHeight - h, top = y + scrollY
      const from = Math.min(last - 40, Math.max(24, top - LEAVES * h)), to = Math.min(last - 8, Math.max(from + 0.28 * h, top - LANDS * h))
      return Math.min(1, Math.max(0, (scrollY - from) / Math.max(1, to - from)))
    }
    const place = (s: HTMLElement) => { const r = s.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, d: r.width } }
    const empty = (away: (i: number) => boolean) => seats.forEach((s, i) => s.classList.toggle('seat-empty', away(i)))

    const rest = (i: number) => {
      coin.style.visibility = 'hidden'
      if (rests === i) return
      const came = rests !== -1
      rests = i
      empty((j) => Math.abs(j - i) === 1)
      if (!came) return
      seats[i]!.classList.remove('seat-land')
      void seats[i]!.offsetWidth
      seats[i]!.classList.add('seat-land')
      window.dispatchEvent(new CustomEvent(LANDED, { detail: seats[i]!.dataset.seat }))
    }
    const draw = () => {
      frame = 0
      const all = seats.map(place), want = all.slice(1).reduce((sum, s) => sum + done(s.y), 0)
      if (now < 0) now = Math.round(want)
      // Somebody who jumps does not have to watch it catch up.
      if (Math.abs(want - now) > 1.3) now = want + Math.sign(now - want)
      const step = want - now
      now = Math.abs(step) < 0.004 ? want : now + step * 0.16 + Math.sign(step) * Math.min(Math.abs(step), 0.006)
      const i = Math.min(seats.length - 2, Math.floor(now)), t = now - i
      if (t < 0.004) rest(i)
      else if (t > 0.996) rest(i + 1)
      else {
        rests = -2
        empty((j) => j === i || j === i + 1)
        const a = all[i]!, b = all[i + 1]!, seen = a.y > -a.d
        // From a seat that can still be seen it drops into the next one. Otherwise it rolls in along the line it will sit on, so it never travels alone.
        const x = seen ? between(a.x, b.x, soft(t)) : between(innerWidth + SMALL, b.x, 1 - (1 - t) ** 2)
        const y = seen ? between(a.y, b.y, t ** 1.7) : b.y
        const d = seen ? (t < 0.5 ? between(a.d, Math.min(a.d, SMALL), t * 2) : between(Math.min(a.d, SMALL), b.d, t * 2 - 1)) : b.d
        coin.style.cssText = `visibility:visible;width:${d.toFixed(1)}px;height:${d.toFixed(1)}px;transform:translate(${(x - d / 2).toFixed(1)}px,${(y - d / 2).toFixed(1)}px)`
        face.style.transform = `rotate(${((x - b.x) / (Math.max(d, SMALL) / 2)).toFixed(3)}rad)`
      }
      if (now !== want) frame = requestAnimationFrame(draw)
    }
    const ask = () => { frame ||= requestAnimationFrame(draw) }

    // The eyes look at the pointer, or at the field somebody types in.
    let look = 0
    const eyes = (x: number, y: number) => {
      look ||= requestAnimationFrame(() => {
        look = 0
        for (const e of document.querySelectorAll<HTMLElement>('[data-eye]')) {
          const r = e.getBoundingClientRect()
          if (!r.width || r.bottom < 0 || r.top > innerHeight) continue
          const dx = x - r.left - r.width / 2, dy = y - r.top - r.height / 2, far = Math.hypot(dx, dy) || 1, k = Math.min(1, far / 120) * 0.7
          e.style.setProperty('--px', ((dx / far) * k).toFixed(3))
          e.style.setProperty('--py', ((dy / far) * k).toFixed(3))
        }
      })
    }
    const pointer = (e: PointerEvent) => { if (e.pointerType === 'mouse') eyes(e.clientX, e.clientY) }
    const typing = (e: Event) => { if (e.target instanceof HTMLInputElement) { const r = e.target.getBoundingClientRect(); eyes(r.left + 40, r.top + r.height / 2) } }

    ask()
    addEventListener('scroll', ask, { passive: true })
    addEventListener('resize', ask)
    addEventListener('pointermove', pointer, { passive: true })
    document.addEventListener('focusin', typing)
    return () => {
      cancelAnimationFrame(frame)
      cancelAnimationFrame(look)
      removeEventListener('scroll', ask)
      removeEventListener('resize', ask)
      removeEventListener('pointermove', pointer)
      document.removeEventListener('focusin', typing)
      coin.style.visibility = 'hidden'
      empty(() => false)
    }
  }, [moving])

  return <b ref={ref} aria-hidden className="eye pointer-events-none fixed! left-0 top-0 z-30 will-change-transform" style={{ visibility: 'hidden' }}><i /></b>
}
