'use client'

import Image from 'next/image'
import { useCallback, useEffect, useRef, useState } from 'react'
import { coins as amount } from '@/lib/client'
import type { Starter } from '@/lib/server/starters'
import { SAMPLE_COIN, useTypedCoin } from '../coin-in-game'
import { CoinMark, cx } from '../ui'
import { LANDED, Seat } from './coin'
import { Moving, useMoving, useSeen } from './moving'
import { INK } from './part'

// Earning, as something that happens: a game, a button for what a player does there, and coins that fall into a wallet.
// All of it is an example and says so. The wallet is measured in parts of its own width (100 is all of it), so the
// server can already draw the first coins, and a screen that changes its size needs no new sums.

const R = 11.4, PAD = 4, GRAVITY = 520, HELD = 14, EACH = 100, FIRST = 500
interface Body { x: number; /** Up from the floor. */ y: number; vx: number; vy: number; turn: number; /** It is still on its way in. */ air: boolean; gone?: boolean }

const resting = (): Body[] => [[16, R], [39.5, R], [63, R], [86 - 1.4, R], [51.3, R + 19.4]].map(([x, y]) => ({ x: x!, y: y!, vx: 0, vy: 0, turn: 0, air: false }))
const at = (b: Body) => ({ transform: `translate(${(b.x - R).toFixed(2)}cqw,${(R - b.y).toFixed(2)}cqw) rotate(${b.turn.toFixed(2)}rad)` })

/** One sixtieth of a second for all coins: they fall, push each other away and stay between the walls. */
function step(all: Body[], landed: () => void) {
  const dt = 1 / 60
  for (const c of all) {
    c.vy -= GRAVITY * dt
    c.x += c.vx * dt
    c.y += c.vy * dt
    if (c.air && c.vy < 0 && c.y < 78) { c.air = false; c.vx *= 0.35; c.vy *= 0.7; landed() }
  }
  const lying = all.filter((c) => !c.air && !c.gone)
  for (let round = 0; round < 6; round++) {
    lying.forEach((a, i) => {
      for (const b of lying.slice(i + 1)) {
        const dx = b.x - a.x, dy = b.y - a.y, far = Math.hypot(dx, dy) || 0.01, over = 2 * R - far
        if (over <= 0) continue
        const nx = dx / far, ny = dy / far, meet = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny
        a.x -= (nx * over) / 2; a.y -= (ny * over) / 2; b.x += (nx * over) / 2; b.y += (ny * over) / 2
        if (meet < 0) { a.vx += nx * meet * 0.56; a.vy += ny * meet * 0.56; b.vx -= nx * meet * 0.56; b.vy -= ny * meet * 0.56 }
      }
      if (a.x < PAD + R) { a.x = PAD + R; a.vx = Math.abs(a.vx) * 0.25 }
      if (a.x > 100 - PAD - R) { a.x = 100 - PAD - R; a.vx = -Math.abs(a.vx) * 0.25 }
      if (a.y < R) { a.y = R; a.vy *= -0.18; a.vx *= 0.9 }
    })
  }
  for (const c of lying) { c.vx *= 0.985; c.turn += (c.vx * dt) / R }
}

export function Earn({ game, payouts, paused }: { game: Pick<Starter, 'name' | 'cover' | 'clip'>; /** Whether prizes are paid on this site right now. */ payouts: boolean; /** They are, but they stand still for a while. */ paused: boolean }) {
  const moving = useMoving(), typed = useTypedCoin()
  const [stage, seen] = useSeen<HTMLDivElement>(0.15)
  const [held, setHeld] = useState(FIRST)
  const well = useRef<HTMLDivElement>(null), source = useRef<HTMLDivElement>(null)
  const bodies = useRef<Body[]>(resting())
  const nodes = useRef<(HTMLSpanElement | null)[]>([])
  const wake = useRef(0)
  const name = typed?.name ?? SAMPLE_COIN.name, unit = typed ? typed.name : SAMPLE_COIN.symbol

  const paint = () => nodes.current.forEach((n, i) => {
    const b = bodies.current[i]
    if (n) { n.style.visibility = b ? 'visible' : 'hidden'; if (b) n.style.transform = at(b).transform }
  })
  const run = useCallback(() => {
    cancelAnimationFrame(wake.current)
    let last = performance.now(), left = 0
    const until = last + 4200
    const frame = (t: number) => {
      left = Math.min(0.05, left + (t - last) / 1000)
      last = t
      for (; left > 1 / 60; left -= 1 / 60) step(bodies.current, () => setHeld((h) => h + EACH))
      bodies.current = bodies.current.filter((b) => !b.gone || b.y > -4 * R)
      paint()
      if (t < until) wake.current = requestAnimationFrame(frame)
    }
    wake.current = requestAnimationFrame(frame)
  }, [])
  useEffect(() => () => cancelAnimationFrame(wake.current), [])

  const pay = useCallback((n: number) => {
    // Held still, the number is all that changes.
    if (!moving) return setHeld((h) => h + n * EACH)
    const w = well.current?.getBoundingClientRect(), s = source.current?.getBoundingClientRect()
    if (!w || !s) return
    const x = ((s.left + s.width / 2 - w.left) / w.width) * 100, y = ((w.bottom - s.top - s.height / 2) / w.width) * 100
    for (let i = 0; i < n; i++) {
      const T = 0.46 + i * 0.06, to = PAD + R + Math.random() * (100 - 2 * (PAD + R))
      bodies.current.push({ x, y, vx: (to - x) / T, vy: (84 - y + 0.5 * GRAVITY * T * T) / T, turn: 0, air: true })
    }
    // Only so many fit. The oldest fall out through the floor.
    bodies.current = bodies.current.slice(-HELD)
    run()
  }, [moving, run])

  // When the rolling coin arrives here, it was the one that beat the boss.
  useEffect(() => {
    if (!payouts || paused) return
    const landed = (e: Event) => { if ((e as CustomEvent).detail === 'earn') pay(3) }
    window.addEventListener(LANDED, landed)
    return () => window.removeEventListener(LANDED, landed)
  }, [pay, payouts, paused])

  return (
    <div ref={stage} className="grid gap-3 px-2.5 sm:gap-3.5 sm:px-0 sm:grid-cols-2 sm:pr-8 lg:grid-cols-[minmax(0,1.85fr)_minmax(0,1fr)_minmax(0,1fr)] lg:pr-10 side:mx-auto side:max-w-[2900px] side:px-10">
      <div className="relative max-lg:sm:col-span-2">
        <div className="relative h-full min-h-[300px] overflow-hidden rounded-[56px] bg-sunken sm:min-h-[420px] sm:rounded-l-none sm:rounded-r-[clamp(140px,17vw,300px)] lg:min-h-[min(42vw,730px)] side:rounded-[300px]">
          <Image src={game.clip?.still ?? game.cover} alt={`A look into ${game.name}`} fill sizes="(min-width: 1900px) 1460px, (min-width: 1024px) 84vw, 110vw" className="object-cover" />
          {game.clip && <Moving clip={game.clip} first={1} />}
        </div>
        <div ref={source} className="absolute right-[7%] top-[5%] size-[clamp(56px,7.6vw,128px)]"><Seat id="earn" ring className="block! size-full" /></div>
        {payouts && <button type="button" onClick={() => pay(5)} className={cx(INK, 'absolute bottom-6 left-1/2 h-14 -translate-x-1/2 px-7 text-lg sm:bottom-[9%] lg:h-16 lg:px-9 lg:text-xl')}>Beat the boss</button>}
      </div>

      <div ref={well} className="relative flex min-h-[400px] flex-col justify-end rounded-[48px] max-lg:sm:ml-8 bg-sunken @container sm:rounded-[56px]">
        <div aria-hidden className="pointer-events-none relative z-10 h-0">
          {Array.from({ length: HELD }, (_, i) => {
            const b = resting()[i]
            return <span key={i} ref={(n) => { nodes.current[i] = n }} className="absolute bottom-0 left-0 w-[22.8cqw]" style={b ? { ...at(b), visibility: seen || !moving ? undefined : 'visible' } : { visibility: 'hidden' }}><CoinMark className="block size-full" /></span>
          })}
        </div>
        <div data-theme="dark" className="relative z-20 rounded-[48px] sm:rounded-[56px]">
          <div className="rounded-[inherit] bg-[#272c37] p-7 text-white sm:p-8">
            <p className="text-[15px] text-[#c3c9d4]">Example wallet</p>
            <p className="num mt-1 loud text-[56px] xl:text-[68px]">{amount(held)}</p>
            <p className="truncate text-xl font-semibold">{unit}</p>
            {paused && <p className="mt-2 text-[15px] text-[#c3c9d4]">Prizes are paid when payouts run again.</p>}
          </div>
        </div>
        <p role="status" className="sr-only">{held > FIRST ? `${amount(held)} ${unit} in the example wallet` : ''}</p>
      </div>

      <figure className="flex min-h-[400px] flex-col rounded-[48px] bg-surface p-7 sm:rounded-[56px] sm:p-8">
        <figcaption className="flex flex-wrap items-start justify-between gap-3"><strong className="max-w-full truncate font-display text-2xl">{name}</strong><span className="inline-flex h-8 shrink-0 items-center rounded-full bg-sunken px-3.5 text-sm font-semibold dark:bg-line/60">Example</span></figcaption>
        <Candles />
        <p className="text-base leading-snug text-ink-2">The coin trades for real. Its price can go up, and it can go down.</p>
      </figure>
    </div>
  )
}

/** Made up, and always the same. It goes up and it goes down. */
const PRICES = [22, 34, 29, 44, 57, 51, 63, 48, 39, 45, 34, 50, 66, 60, 74, 82]
const CANDLES = PRICES.slice(1).map((close, i) => ({ open: PRICES[i]!, close, high: Math.max(PRICES[i]!, close) + 3 + ((i * 5) % 7), low: Math.min(PRICES[i]!, close) - 3 - ((i * 3) % 6) }))

function Candles() {
  return (
    <svg viewBox="0 0 300 200" role="img" aria-label="Example of a price chart. The price goes up and down." preserveAspectRatio="none" className="my-6 min-h-0 w-full flex-1 basis-40">
      {CANDLES.map((c, i) => {
        const x = 10 + i * 20, y = (p: number) => 200 - p * 2, up = c.close >= c.open, top = y(Math.max(c.open, c.close))
        return <g key={i} fill={up ? 'var(--up)' : 'var(--down)'}><rect x={x - 1} width="2" y={y(c.high)} height={y(c.low) - y(c.high)} /><rect x={x - 5.5} width="11" rx="3" y={top} height={Math.max(4, y(Math.min(c.open, c.close)) - top)} /></g>
      })}
    </svg>
  )
}
