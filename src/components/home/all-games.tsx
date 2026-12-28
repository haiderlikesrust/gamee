import Image from 'next/image'
import Link from 'next/link'
import type { Kind } from '@/lib/server/activity'
import type { Starter } from '@/lib/server/starters'
import { PlayIcon } from '../game/icons'
import { cx } from '../cx'
import { Moving } from './moving'
import { PILL, RING } from './part'

/** Rows that get fuller further down, so the first ones are the largest. Twelve games are three, four and five. */
export function rows<T>(list: T[]): T[][] {
  const many = Math.max(1, Math.round(list.length / 4)), each = list.length / many
  // From one less than the average to one more, and the rest of every rounding goes on to the next row.
  let sum = 0, at = 0
  return Array.from({ length: many }, (_, i) => {
    sum += each + (many > 1 ? (2 * i) / (many - 1) - 1 : 0)
    return list.slice(at, at = Math.round(sum))
  })
}

/** The whole screen of these matters: a board, a hand of cards, a pitch. Their windows are wide and have small corners. */
const WHOLE = new Set<string>(['puzzle', 'cards', 'towers', 'football'])

/** Every game somebody can play and start from, never drawn much larger than its clip is, with how many coins already did. */
export function AllGames({ games, kinds }: { games: Starter[]; kinds: Kind[] }) {
  const coins = new Map(kinds.map((k) => [k.id, k.games]))
  return (
    <div role="list" aria-label="All games" className="relative grid auto-cols-[74vw] grid-flow-col grid-rows-2 gap-x-3 gap-y-6 overflow-x-auto px-5 [scrollbar-width:none] sm:auto-cols-[42vw] sm:px-8 lg:flex lg:flex-col lg:gap-3.5 lg:mx-auto lg:max-w-[3560px] lg:overflow-visible lg:px-3.5">
      {rows(games).map((row) => (
        <div key={row[0]!.id} role="presentation" className="contents gap-3.5 lg:flex">
          {row.map((g) => {
            const whole = WHOLE.has(g.id), n = coins.get(g.id) ?? 0
            return (
              <div key={g.id} role="listitem" style={{ flexGrow: whole ? 1.95 : 1.6 }} className="group/game min-w-0 basis-0 snap-start transition-[flex-grow] duration-700 ease-soft motion-reduce:transition-none">
                <div style={{ aspectRatio: whole ? 1.95 : 1.6 }} className={cx('relative overflow-hidden bg-sunken max-lg:aspect-[16/9]! max-lg:rounded-[40px]!', RING, whole ? 'rounded-[clamp(28px,2.9vw,48px)]' : 'rounded-[clamp(48px,7.4vw,130px)]')}>
                  <Image src={g.clip?.still ?? g.cover} alt="" fill sizes={`(min-width: 3560px) ${Math.round(4450 / row.length)}px, (min-width: 1024px) ${Math.round(125 / row.length)}vw, (min-width: 640px) 42vw, 74vw`} className="object-cover" />
                  {g.clip && <Moving clip={g.clip} />}
                  <p className="absolute inset-x-0 bottom-[7%] flex flex-col items-center gap-1.5 px-6 lg:max-xl:px-2">
                    <a href={g.tryPath} className={cx(PILL, 'h-10 pl-3 pr-4.5 text-[15px] outline-none lg:max-xl:h-8 lg:max-xl:pl-2 lg:max-xl:pr-3 lg:max-xl:text-[13px] after:absolute after:inset-0 xl:h-11 xl:text-base')}><PlayIcon className="size-5 shrink-0" /><span className="sr-only">Play </span><span className="truncate">{g.name}</span></a>
                    <Link href={g.createPath} className={cx(PILL, 'relative z-10 h-9 px-4 text-sm transition duration-200 hover:bg-ink hover:text-bg focus-visible:opacity-100 max-lg:hidden lg:-mb-10.5 lg:opacity-0 lg:group-hover/game:mb-0 lg:group-hover/game:opacity-100 lg:group-focus-within/game:mb-0 lg:group-focus-within/game:opacity-100 [@media(hover:none)]:mb-0! [@media(hover:none)]:opacity-100!')}>Launch a coin with it<span className="sr-only">: {g.name}</span></Link>
                  </p>
                  {n > 0 && <Link href={`/explore?kind=${g.id}`} aria-label={`${n === 1 ? 'One coin' : `${n.toLocaleString('en-US')} coins`} with a game that started from ${g.name}`} className={cx(PILL, 'num absolute left-1/2 top-[7%] z-10 h-9 -translate-x-1/2 px-4 text-sm transition duration-200 hover:bg-ink hover:text-bg focus-visible:opacity-100 lg:opacity-0 lg:group-hover/game:opacity-100 [@media(hover:none)]:opacity-100')}>{n === 1 ? '1 coin' : `${n.toLocaleString('en-US')} coins`}</Link>}
                </div>
                <Link href={g.createPath} className="mt-1 inline-flex min-h-11 items-center px-3 text-[15px] font-semibold underline decoration-line decoration-2 underline-offset-4 lg:hidden">Launch a coin with it<span className="sr-only">: {g.name}</span></Link>
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}
