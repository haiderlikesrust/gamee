'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { gamePath } from '@/lib/client'
import type { Place } from '@/lib/server/home'
import type { Star } from '@/lib/server/stars'
import { Cover } from '../cover'
import { PinIcon, PlayIcon } from '../game/icons'
import { OWN_COIN } from '../gold'
import { cx } from '../ui'
import { Moving, useMoving, useSeen } from './moving'
import { PILL, RING } from './part'

// The wall of the first screen: three large windows, small ones over and under them. Attention goes from one large
// window to the next, or to where the pointer is, and what gets it grows while the others make room.

const LOOKS = 4200
const slow = 'transition-[flex-grow] duration-[1100ms] ease-soft motion-reduce:transition-none'

/** How many small windows stand at each star. The car is in the middle and has the most. */
const SMALL: Record<Star['id'], number> = { car: 3, shooter: 2, hunting: 2 }
const WIDE: Record<Star['id'], number> = { shooter: 1, car: 1.6, hunting: 1 }

/** The large windows on a screen that has the words beside them, see side in globals.css. */
const ULTRA = '(min-width: 1900px) and (min-aspect-ratio: 23/10) 36vw, (min-width: 3200px) 36vw, '

export function Wall({ stars, places }: { stars: Star[]; places: Place[] }) {
  const moving = useMoving()
  const [box, seen] = useSeen<HTMLDivElement>()
  // The car goes first: whoever only looks for two seconds has seen it drive.
  const [on, setOn] = useState('car')
  const [held, setHeld] = useState(false)
  useEffect(() => {
    if (!moving || !seen || held) return
    const t = setInterval(() => setOn((x) => ({ car: 'shooter', shooter: 'hunting' })[x] ?? 'car'), LOOKS)
    return () => clearInterval(t)
  }, [moving, seen, held])

  // The first coins stand over the car, in the middle of the screen.
  let next = 0
  const small = { car: places.slice(next, next += SMALL.car), shooter: places.slice(next, next += SMALL.shooter), hunting: places.slice(next, next += SMALL.hunting) }
  /** Only two of the small ones move by themselves. All of them do under the pointer. */
  const alive = new Set(places.filter((p) => p.start?.clip).slice(0, 2).map((p) => p.id))
  const look = (id: string) => ({ onPointerEnter: () => { if (moving) { setHeld(true); setOn(id) } } })

  return (
    <div ref={box} onPointerLeave={() => setHeld(false)} role="group" aria-label="Games" className="grid min-h-0 grid-cols-2 gap-2.5 px-2.5 sm:flex sm:h-[44vw] sm:gap-3 sm:px-3 lg:h-auto lg:gap-3.5 lg:px-3.5 side:col-start-2 side:row-span-full">
      {stars.map((s) => {
        const mine = small[s.id], grown = on === s.id || mine.some((p) => p.id === on)
        return (
          <div key={s.id} style={{ flexGrow: WIDE[s.id] * (grown ? 1.24 : 1) }} className={cx('flex min-w-0 basis-0 flex-col gap-3 lg:gap-3.5', slow, s.id === 'car' && 'max-sm:order-first max-sm:col-span-2')}>
            <div {...look(s.id)} style={{ flexGrow: on === s.id ? 3.1 : 2.5 }} className={cx('relative min-h-0 basis-0 max-sm:basis-auto overflow-hidden rounded-[clamp(44px,8.5vw,150px)] bg-sunken', slow, RING, s.id === 'car' ? 'order-2 max-sm:aspect-[16/9]' : 'max-sm:aspect-[5/4]')}>
              <Image src={s.clip?.still ?? s.still} alt={s.alt} fill preload={s.id === 'car'} fetchPriority={s.id === 'car' ? 'high' : undefined} loading={s.id === 'car' ? undefined : 'eager'} sizes={`${ULTRA}${s.id === 'car' ? '(min-width: 640px) 52vw, 100vw' : '(min-width: 640px) 36vw, 50vw'}`} className="object-cover" />
              {s.clip && <Moving clip={s.clip} first={s.id === 'car' ? 3 : 2} grows={s.id === 'car' ? 1 : 1.25} />}
              <p className="absolute inset-x-0 bottom-[8%] flex justify-center px-2 lg:px-4">
                {s.game ? <a href={s.game.tryPath} className={cx(PILL, 'h-9 pl-2 pr-3 text-[13px] sm:text-sm outline-none after:absolute after:inset-0 lg:h-11 lg:pl-3 lg:pr-4.5 lg:text-base')}><PlayIcon className="size-5 shrink-0" /><span className="sr-only">Play </span><span className="truncate">{s.name}</span></a>
                  : s.making && <span className={cx(PILL, 'h-9 px-4 text-sm lg:h-10 lg:text-[15px]')}><span className="sr-only">{s.name}. </span>In the making</span>}
              </p>
            </div>
            {mine.length > 0 && (
              <div style={{ flexGrow: 1 }} className={cx('flex min-h-0 basis-0 gap-3 max-sm:hidden lg:gap-3.5', s.id === 'car' && 'order-1')}>
                {mine.map((p) => <Small key={p.id} place={p} on={on === p.id} alive={alive.has(p.id)} {...look(p.id)} />)}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

/** A coin with its game, or a game that nobody has launched a coin with. Only what has a coin carries its picture and its name all the time. */
function Small({ place: { coin, start }, on, alive, onPointerEnter }: { place: Place; on: boolean; alive: boolean; onPointerEnter: () => void }) {
  const label = cx(PILL, 'outline-none after:absolute after:inset-0')
  return (
    <div onPointerEnter={onPointerEnter} style={{ flexGrow: on ? 1.5 : 1 }} className={cx('group relative min-w-0 basis-0 overflow-hidden rounded-full bg-sunken', slow, RING)}>
      {coin ? <Cover game={coin} sizes="16vw" /> : <Image src={start.clip?.still ?? start.cover} alt="" fill sizes="24vw" className="object-cover" />}
      {start?.clip && <Moving clip={start.clip} grows={1.4} on={alive || on} />}
      <p className="absolute inset-x-0 bottom-2 flex justify-center px-6 lg:bottom-2.5">
        {coin ? <Link href={gamePath(coin.mint)} className={cx(label, 'h-8 pl-1 pr-3 text-[13px] lg:text-sm', coin.platform && 'bg-coin! text-coin-ink!')}><Image src={coin.logo} alt="" width={48} height={48} className="size-6 shrink-0 rounded-full object-cover" />{coin.platform && <><PinIcon className="size-3.5 shrink-0" /><span className="sr-only">{OWN_COIN}: </span></>}<span className="truncate">{coin.name}</span></Link>
          : <a href={start.tryPath} className={cx(label, 'h-8 pl-2 pr-3 text-[13px] transition-opacity duration-300 lg:text-sm', !on && 'opacity-0 focus-visible:opacity-100 [@media(hover:none)]:opacity-100')}><PlayIcon className="size-4 shrink-0" /><span className="sr-only">Play </span><span className="truncate">{start.name}</span></a>}
      </p>
    </div>
  )
}
