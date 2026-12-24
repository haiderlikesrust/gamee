'use client'

import { cx } from '@/components/ui'
import { SEAT_COLORS, type Person, type RoomInfo } from '@/lib/rooms'
import { stateWords } from './room-words'

// Who is in a room. A name is a colour and an animal, and the colour is the one of the figure in the game.

const LIGHT = new Set(['Yellow'])
/** The colour of a seat with the first letter of the animal, so it also works for people who do not see colours well. */
export function Face({ seat, name, className }: { seat: number; name: string; className?: string }) {
  const c = SEAT_COLORS[seat % SEAT_COLORS.length]!
  return <span aria-hidden className={cx('grid shrink-0 place-items-center rounded-full font-display font-semibold', LIGHT.has(c.name) ? 'text-black' : 'text-white', className)} style={{ background: c.hex }}>{(name.split(' ')[1] ?? name).charAt(0)}</span>
}

/** A few faces in a row, for a button. */
export function Faces({ people, most = 4 }: { people: readonly Person[]; most?: number }) {
  return (
    <span aria-hidden className="flex -space-x-1.5">
      {people.slice(0, most).map((p) => <Face key={p.seat} seat={p.seat} name={p.name} className="size-6 text-[12px] ring-2 ring-surface" />)}
    </span>
  )
}

/** places: of the last match, by seat. Then the best stands first. */
export function PeopleList({ room, places }: { room: RoomInfo; places?: (number | null)[] | null }) {
  const ranked = places ? room.people.toSorted((a, b) => (places[a.seat] ?? 99) - (places[b.seat] ?? 99)) : room.people
  return (
    <ul className="space-y-1">
      {ranked.map((p) => {
        const me = p.seat === room.seat, state = stateWords(p, room.phase), place = places?.[p.seat]
        return (
          <li key={p.seat} className={cx('flex min-h-13 items-center gap-3 rounded-2xl px-3', me && 'bg-sunken dark:bg-bg')}>
            {places && <span className="num w-5 shrink-0 text-center font-display text-lg font-semibold">{place ?? ''}</span>}
            <Face seat={p.seat} name={p.name} className="size-9 text-[15px]" />
            <span className="min-w-0 truncate font-semibold">{me ? 'You' : p.name}{me && <span className="font-normal text-ink-2">, as {p.name}</span>}</span>
            {state && <span className={cx('ml-auto shrink-0 text-[15px]', p.state === 'away' ? 'text-ink-3' : 'text-ink-2')}>{state}</span>}
          </li>
        )
      })}
    </ul>
  )
}
