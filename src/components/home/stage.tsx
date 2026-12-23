'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { gamePath, playPath } from '@/lib/client'
import type { Place } from '@/lib/server/home'
import { Cover } from '../cover'
import { PauseIcon, PlayIcon } from '../game/icons'
import { GoldLine, GoldPlate, GoldTag } from '../gold'
import { ButtonLink, cx } from '../ui'
import { Moving, useMoving } from './moving'
import { Why } from './why'

/** What stands large. idea: the sentence that would start from this game, instead of the game itself. */
export interface Shown { id: string; idea?: { text: string; loose: boolean } }

/** What a place needs, whether it has a coin or not. */
function facts({ coin, start }: Place) {
  if (coin) return { name: coin.name, picture: coin.cover, clip: null, play: playPath(coin.mint), page: gamePath(coin.mint) }
  // The picture of a game to start from is one of the game itself, not its poster.
  return { name: start.name, picture: start.clip?.still ?? start.cover, clip: start.clip, play: start.tryPath, page: null }
}

/** Where a game has no coin yet: the outline of one, never in yellow. */
export function NoCoin({ className }: { className?: string }) {
  return <svg viewBox="0 0 56 56" className={cx('shrink-0 text-ink-3', className)} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden><circle cx="28" cy="28" r="25" strokeDasharray="7.2 5.9" /><path d="M28 20v16" /></svg>
}

/**
 * The top of the home page: one large game that opens with one press, and the others next to it. Real coins and games to
 * start from look the same and have the same two ways on. What tells them apart is the coin: its logo, or an empty outline.
 */
export function Stage({ places, rest, shown, onShow, panel, title }: {
  places: Place[]; rest: Place[]; shown: Shown; onShow: (s: Shown) => void
  panel: RefObject<HTMLDivElement | null>; title: RefObject<HTMLHeadingElement | null>
}) {
  const all = [...places, ...rest]
  const place = all.find((p) => p.id === shown.id) ?? places[0]!
  // An idea can lead to a game that has no place here. It gets the last one for as long as it is shown.
  const last = places.includes(place) ? places.at(-1) : place
  const inRow = (p: Place) => p === last || (places.includes(p) && p !== places.at(-1))
  const first = places.find((p) => p.start)
  const ready = all.filter((p) => p.start).length
  // Every height is known before the first row arrives, so no row moves while the page is still loading.
  const tracks = [...all.filter(inRow).flatMap((p) => (p === first ? [p === places[0] ? '1.5rem' : '2rem', 'minmax(0,1fr)'] : 'minmax(0,1fr)')), ...(rest.length > 0 && first ? ['1.75rem'] : [])].join(' ')
  // On a phone the row is wider than the screen, and an idea can pick a game that is outside of it.
  const row = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const at = row.current, on = at?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (at && on && at.scrollWidth > at.clientWidth) at.scrollTo({ left: on.offsetLeft - (at.clientWidth - on.offsetWidth) / 2 })
  }, [place.id])
  return (
    <section aria-label="Play a game now" className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-4">
      <Large place={place} idea={shown.idea} still={place === places[0]} panel={panel} title={title} />
      {all.length > 1 && (
        // On a large screen the picture decides how tall this is, so however many games there are, nothing moves.
        <div className="relative min-w-0">
          <div ref={row} style={{ gridTemplateRows: tracks }} role="group" aria-label="More games to play" className="swipe -mx-5 gap-2 px-5 sm:-mx-8 sm:px-8 max-lg:scroll-px-5 sm:max-lg:scroll-px-8 lg:absolute lg:inset-0 lg:mx-0 lg:grid lg:gap-y-1.5 lg:overflow-visible lg:px-0">
            {all.map((p) => [
              p === first && <p key="to-start" className="self-end px-2.5 pb-1 text-[13px] font-semibold leading-tight text-ink-2 max-lg:hidden">Games to start from</p>,
              <Row key={p.id} place={p} on={p === place} roomy={places.length < 6} onPick={() => onShow({ id: p.id })} className={inRow(p) ? undefined : 'lg:hidden'} />,
            ])}
            {rest.length > 0 && first && <a href="#starts" className="flex items-center justify-self-start rounded-lg px-2.5 text-[13px] font-semibold text-ink-2 underline decoration-line decoration-2 underline-offset-4 hover:text-ink hover:decoration-ink max-lg:hidden">All {ready} games to start from</a>}
          </div>
        </div>
      )}
    </section>
  )
}

function Large({ place, idea, still, panel, title }: { place: Place; idea: Shown['idea']; /** The one the page opens with. */ still: boolean; panel: RefObject<HTMLDivElement | null>; title: RefObject<HTMLHeadingElement | null> }) {
  const [moving, setMoving] = useMoving()
  // The first picture is there at once. Everything that comes later fades in.
  const [opened] = useState(place.id)
  const [changed, setChanged] = useState(false)
  if (!changed && place.id !== opened) setChanged(true)
  const { name, picture, clip, play, page } = facts(place)
  const { coin, start } = place
  return (
    <div ref={panel} className={cx('@container relative scroll-mt-6 rounded-[32px]', coin?.platform ? 'on-gold' : 'bg-surface')}>
      {coin?.platform && <><GoldPlate className="-inset-2 rounded-[40px]" /><GoldTag className="absolute -top-3.5 left-6 z-10" /></>}
      <div className="relative">
        <a href={play} aria-label={`Play ${name}`} className="group block overflow-hidden rounded-t-[32px] bg-sunken outline-offset-[-6px]!">
          <span className="relative block aspect-[16/10] overflow-hidden sm:aspect-[2/1]">
            {/* The small picture from the list is already here, so a new game never starts with an empty screen. */}
            {changed && <Image key={`${place.id}-small`} src={picture} alt="" fill sizes="96px" className="object-cover blur-md" />}
            {/* The key makes the new picture fade in instead of showing the old game under a new name. The picture of a coin can also change while somebody looks. */}
            {coin ? <Cover key={place.id} game={coin} label alt={`A look into ${name}`} preload={still} fetchPriority={still ? 'high' : undefined} sizes={LARGE} className={changed ? 'animate-swap' : undefined} />
              : <Image key={place.id} src={picture} alt={`A look into ${name}`} fill preload={still} fetchPriority={still ? 'high' : undefined} sizes={LARGE} className={cx('object-cover', changed && 'animate-swap')} />}
            {clip && <Moving key={clip.wide} clip={clip} on={moving} />}
          </span>
        </a>
        {clip && (
          <button type="button" onClick={() => setMoving(!moving)} aria-label={moving ? 'Hold the picture still' : 'Let the picture move'}
            className="absolute right-3 top-3 grid size-11 place-items-center rounded-full bg-surface/85 text-ink transition hover:bg-surface sm:right-4 sm:top-4">
            {moving ? <PauseIcon className="size-4.5" /> : <PlayIcon className="size-4.5" />}
          </button>
        )}
      </div>
      <div className="flex flex-col gap-3.5 p-3.5 @3xl:flex-row @3xl:items-center @3xl:gap-6 @3xl:p-5">
        <div className="flex min-h-[74px] min-w-0 flex-1 items-center gap-3.5 px-0.5 @3xl:gap-4 @3xl:px-0">
          {coin ? <Image src={coin.logo} alt="" width={56} height={56} className="size-12 shrink-0 rounded-full object-cover sm:size-14" /> : <NoCoin className="size-12 sm:size-14" />}
          <div className="min-w-0 flex-1">
            <h2 ref={title} tabIndex={-1} className={cx('outline-none', idea ? 'line-clamp-3 text-[17px] leading-tight! sm:line-clamp-2 sm:text-xl' : 'truncate text-xl leading-[1.2]! sm:text-[28px]')}>
              {idea ? `“${idea.text}”` : page ? <Link href={page} className="rounded-md hover:underline hover:decoration-line hover:decoration-2 hover:underline-offset-4">{name}</Link> : name}
            </h2>
            <p className="num mt-0.5 line-clamp-2 text-[15px] leading-snug text-ink-2">
              {coin ? <Why game={coin} />
                : !idea ? <>A game to start from, without a coin yet. It is free to try.</>
                : idea.loose ? <>The closest we have is {start.name}<span className="max-sm:hidden">, so the AI has more to rebuild</span></>
                : <>Starts from {start.name}<span className="max-sm:hidden">. The AI makes it your own.</span></>}
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <a href={play} className={cx(BUTTON, idea ? QUIET : INK, 'flex-1 @3xl:flex-none')}><PlayIcon className="-ml-1 size-5.5" />Play</a>
          {coin ? <ButtonLink href={page!} className={cx(WAY_ON, 'flex-1 @3xl:flex-none')}>See the coin</ButtonLink>
            : <ButtonLink href={idea ? `/create?${new URLSearchParams({ prompt: idea.text })}` : start.createPath} tone={idea ? 'ink' : 'quiet'} className={cx(WAY_ON, 'flex-none')}>Launch a coin with it</ButtonLink>}
        </div>
      </div>
    </div>
  )
}

const LARGE = '(min-width: 1280px) 880px, (min-width: 1024px) 66vw, 100vw'
const WAY_ON = 'h-12! rounded-[18px]! px-4.5! sm:h-13! sm:px-5! sm:text-base!'
const BUTTON = 'inline-flex h-12 shrink-0 select-none items-center justify-center gap-1.5 rounded-[18px] px-5 text-base font-semibold transition duration-200 ease-soft active:scale-[0.98] sm:h-13 sm:px-6'
const INK = 'bg-ink text-bg hover:opacity-88'
const QUIET = 'bg-sunken text-ink hover:bg-line dark:bg-line/60 dark:hover:bg-line'

function Row({ place, on, roomy, onPick, className }: { place: Place; on: boolean; /** Few games, so each has more height. */ roomy: boolean; onPick: () => void; className?: string }) {
  const { name, picture } = facts(place)
  const { coin, start } = place
  return (
    <button type="button" aria-pressed={on} onClick={onPick}
      className={cx('flex w-[244px] shrink-0 items-center gap-3.5 rounded-[22px] p-2.5 text-left transition duration-200 ease-soft lg:min-h-0 lg:w-auto lg:min-w-0 lg:px-2.5 lg:py-1', coin?.platform ? 'relative on-gold' : on ? 'bg-surface' : 'hover:bg-sunken', className)}>
      {coin?.platform && <GoldPlate className={cx('inset-0 rounded-[22px] transition-opacity', !on && 'opacity-60')} />}
      <span className="relative shrink-0">
        <span className={cx('relative block h-[60px] w-20 overflow-hidden rounded-[14px]', roomy ? 'xl:h-[76px] xl:w-[114px]' : 'lg:h-12 lg:w-[72px] xl:h-16 xl:w-24')}>
          {coin ? <Cover game={coin} sizes="96px" /> : <Image src={picture} alt="" fill sizes="96px" className="object-cover" />}
        </span>
        <span className={cx('absolute -bottom-1 -right-1.5 grid size-6 place-items-center rounded-full ring-2', on ? 'bg-surface ring-surface' : 'bg-bg ring-bg')}>
          {coin ? <Image src={coin.logo} alt="" width={24} height={24} className="size-6 rounded-full object-cover" /> : <NoCoin className="size-5" />}
        </span>
      </span>
      <span className="min-w-0">
        <span className="block truncate font-display text-[17px] font-semibold leading-snug">{name}</span>
        {coin?.platform && <GoldLine />}
        <span className={cx('num text-[13px] leading-snug text-ink-2', coin?.platform ? 'block truncate lg:max-xl:hidden' : 'line-clamp-2')}>{coin ? <Why game={coin} brief /> : <><span className="lg:hidden">No coin yet</span><span className="max-lg:hidden">{start.blurb}</span></>}</span>
      </span>
    </button>
  )
}
