'use client'

import Image, { type StaticImageData } from 'next/image'
import { useState } from 'react'
import { cx } from '@/components/ui'
import type { SpotOrder } from '@/lib/types'
import back from './spot-art/back.webp'
import golem from './spot-art/golem.webp'
import jelly from './spot-art/jelly.webp'
import moth from './spot-art/moth.webp'
import owl from './spot-art/owl.webp'
import pack from './spot-art/pack.webp'
import ram from './spot-art/ram.webp'
import snail from './spot-art/snail.webp'
import teapot from './spot-art/teapot.webp'
import whale from './spot-art/whale.webp'

// The pack, the back of every card, and the invented cards of demo mode. All of it is
// our own drawing. A real card is only ever shown as the picture of that one card.

export type Won = NonNullable<SpotOrder['card']>

/** Every card demo mode can draw, with the colours behind it. The server draws from the same names. */
const INVENTED: Record<string, { art: StaticImageData; sky: string; low: string }> = {
  'Moss Golem': { art: golem, sky: '#dbe8dd', low: '#b9d2bf' },
  'Pebble Snail': { art: snail, sky: '#f2e4dc', low: '#e3c8bb' },
  'Lantern Moth': { art: moth, sky: '#d5d6ec', low: '#a9abd3' },
  'Teapot Crab': { art: teapot, sky: '#dde9f1', low: '#c3d6e4' },
  'Cloud Ram': { art: ram, sky: '#d3e2f3', low: '#a9c5e4' },
  'Thimble Owl': { art: owl, sky: '#efdfe6', low: '#d9bcca' },
  'Star Whale': { art: whale, sky: '#d9eef0', low: '#a5d3da' },
  'Moon Jelly': { art: jelly, sky: '#dcd8f2', low: '#aeaadc' },
}

/** One light per tier. Cool to warm, and never the yellow of the coin. */
export const LIGHTS = ['#8fa6c6', '#6dbfa4', '#8b93ee', '#e887ae'] as const
/** For a tier nobody listed. */
const PLAIN_LIGHT = '#b4bccb'
export const lightOf = (rank: number) => (rank < 0 ? PLAIN_LIGHT : LIGHTS[Math.min(rank, LIGHTS.length - 1)]!)

/** The place of a tier in the odds, 0 for the most likely one, -1 for one that is not in there. It picks the colour of the light and nothing else. */
export const rankOf = (rarity: string, odds: SpotOrder['pack']['odds']): number =>
  [...odds].sort((a, b) => b.chance - a.chance).findIndex((o) => o.tier.toLowerCase() === rarity.toLowerCase())

export const PACK_ART = pack

export function PackArt({ flat, className }: { /** Without its own shadow. */ flat?: boolean; className?: string }) {
  return <Image src={pack} alt="" unoptimized loading="eager" draggable={false} className={cx('h-auto select-none', !flat && 'drop-shadow-[0_10px_14px_rgb(35_48_75/0.24)]', className)} />
}

/** Fills its box, which has the shape of a card (5 to 7). */
export const CardBack = () => <Image src={back} alt="" unoptimized loading="eager" draggable={false} className="absolute inset-0 size-full select-none" />

const RIM = 'absolute inset-0 rounded-[6.5cqw] bg-[#e4e8ef] shadow-[inset_0_0.6cqw_0.8cqw_rgb(255_255_255/0.9),inset_0_-0.8cqw_1cqw_rgb(70_88_120/0.35)]'
const WELL = 'absolute inset-[4.2cqw] overflow-hidden rounded-[3.6cqw] shadow-[inset_0_1cqw_1.6cqw_rgb(50_66_98/0.28)]'

/** The front. The nearer layers follow --tx and --ty (-1 to 1) a little more, so the card has depth. */
export function CardFront({ card }: { card: Won }) {
  const [broken, setBroken] = useState(false)
  const invented = card.mint === null ? INVENTED[card.name] : undefined
  if (card.mint !== null && card.image && !broken) {
    return (
      <div className={RIM}>
        <div className={cx(WELL, 'bg-[#f6f7f9]')}>
          {/* eslint-disable-next-line @next/next/no-img-element -- the seller's picture of this one card, loaded straight from them */}
          <img src={card.image} alt={card.name} draggable={false} onError={() => setBroken(true)} className="absolute inset-0 size-full select-none object-contain p-[2cqw]" />
        </div>
      </div>
    )
  }
  return (
    <div className={cx(RIM, 'text-[#26314a]')}>
      <div className={WELL} style={{ background: invented ? `linear-gradient(${invented.sky}, ${invented.low})` : 'linear-gradient(#dbe4f0, #b4c4da)' }}>
        {/* A soft sun behind the creature. */}
        <span className="absolute left-1/2 top-[14%] aspect-square w-[74%] rounded-full bg-white/45" style={{ transform: 'translate(calc(-50% + var(--tx, 0) * 1.5cqw), calc(var(--ty, 0) * 1.5cqw))' }} />
        {invented && <Image src={invented.art} alt="" unoptimized loading="eager" draggable={false} className="absolute bottom-[19%] left-[-4%] w-[108%] max-w-none select-none" style={{ transform: 'translate(calc(var(--tx, 0) * -2.4cqw), calc(var(--ty, 0) * -1.6cqw))' }} />}
        {!invented && card.mint !== null && <p className="absolute inset-x-0 top-[34%] px-[8cqw] text-center text-[5.4cqw] font-medium leading-snug text-[#4d5a75]">Its picture did not load.</p>}
        <div className="absolute inset-x-0 bottom-0 flex h-[27%] flex-col items-center justify-center gap-[2cqw] rounded-t-[4cqw] bg-[#f4f6f9] px-[4cqw] shadow-[0_-0.5cqw_1.4cqw_rgb(50_66_98/0.18)]">
          <p className="line-clamp-2 text-center font-display text-[9.4cqw] font-semibold leading-[1.05] tracking-[-0.015em]">{card.name}</p>
          <p className="text-[5.2cqw] font-semibold leading-none text-[#56637d]">{card.tier}</p>
        </div>
      </div>
    </div>
  )
}
