'use client'

import type { ReactNode } from 'react'
import { AgainIcon, PeopleIcon, ShareIcon } from '@/components/game/icons'
import type { Link, LinkView } from '@/components/together/link'
import { LobbyWays } from '@/components/together/lobbies'
import type { RoomFoot } from '@/components/together/room-window'
import type { Result } from '@/components/together/room-words'
import { Button, cx, Sheet } from '@/components/ui'
import type { RoomWayView } from '@/lib/rooms'
import type { TryGame } from '@/lib/try'
import { tryRoomGame } from '@/lib/try-rooms'
import { doesWords, footSays, hereWords, type Does } from './try-words'

// Trying a starting game with others: the choice below the game, the sheet behind "With others", and what stands below a match.

export const lobbiesOf = (kind: string) => `/api/try/${kind}/rooms/lobbies`

/** Alone is what is on the screen already, so it only gives the keyboard back to the game. */
export function Choice({ here, onAlone, onOthers, onFriends }: { /** People in public lobbies. null: nobody has said yet. */ here: number | null; onAlone: () => void; onOthers: () => void; onFriends: () => void }) {
  const look = 'h-10 min-w-0 flex-1 whitespace-nowrap rounded-[14px] px-2 text-sm font-semibold transition sm:px-4 lg:h-12 lg:flex-none lg:px-5 lg:text-base', other = 'inline-flex items-center justify-center gap-1.5 hover:bg-line dark:hover:bg-line'
  return (
    <div role="group" aria-label="How to play" className="flex w-full gap-1 rounded-[18px] bg-sunken p-1 text-ink lg:w-fit dark:bg-line/50">
      <button type="button" aria-pressed onClick={onAlone} className={cx(look, 'bg-surface shadow-[0_1px_2px_rgb(0_0_0/0.08)] dark:bg-ink dark:text-bg dark:shadow-none')}>Alone</button>
      <button type="button" onClick={onOthers} className={cx(look, other)}><PeopleIcon className="size-5 max-sm:hidden" /><span><span className="max-xl:hidden">Play with others</span><span className="xl:hidden">With others</span></span>{here ? <span className="num grid h-5 min-w-5 place-items-center rounded-full bg-ink px-1.5 text-xs text-bg"><span className="sr-only">, </span>{here}<span className="sr-only"> here now</span></span> : null}</button>
      <button type="button" onClick={onFriends} className={cx(look, other)}><ShareIcon className="size-5 max-sm:hidden" /><span><span className="max-xl:hidden">Play with friends</span><span className="xl:hidden">With friends</span></span></button>
    </div>
  )
}
export const ChoiceLine = ({ meet, here }: { meet: string | null; here: number | null }) => <p className="num text-pretty text-center text-[13px] leading-snug text-ink-2 lg:pl-1 lg:text-left">{meet}{here ? ` ${hereWords(here)}` : ''}</p>

/** Behind "With others": straight to whoever is here, or one of the ways of this game, or friends by link. */
export function OthersSheet({ open, onClose, game, here, onQuick, onWay, onFriends }: { open: boolean; onClose: () => void; game: TryGame; here: number | null; onQuick: () => void; onWay: (w: RoomWayView) => void; onFriends: () => void }) {
  const ways = game.together ?? []
  return (
    <Sheet open={open} onClose={onClose} title="Play with others">
      {/* A phone held sideways has room for the two ways in, and not for much more. */}
      <div className={LOW}><p className="text-ink-2">Free, no wallet and no account. It is practice, so nothing counts.</p>{game.meet && <p className="mt-3">{game.meet}</p>}</div>
      <div className="mt-5 flex gap-2 [@media(max-height:30rem)]:mt-0">
        <Button tone="ink" size="lg" className="min-w-0 flex-1" onClick={onQuick}>Play now</Button>
        <Button size="lg" className="hidden min-w-0 flex-1 [@media(max-height:30rem)]:flex" onClick={onFriends}>With friends</Button>
      </div>
      <p role="status" className="num mt-2 min-h-[2.75em] text-pretty text-[15px] text-ink-2">{here === null ? '' : here ? `${hereWords(here)} You go to a lobby with a free place.` : `${hereWords(0)} You open a lobby, and others find you there.`}</p>
      {ways.length > 1 && (
        <section aria-label="Ways to play" className="mt-3 border-t border-line pt-4">
          <h3 className="text-[17px] font-semibold">Or pick a way to play</h3>
          <LobbyWays game={{ mint: tryRoomGame(game.id), together: { ways, waits: [], rests: null } }} list={lobbiesOf(game.id)} go={onWay} about className="mt-1" />
        </section>
      )}
      <section className={cx('mt-5 flex items-center gap-x-5 gap-y-3 rounded-[24px] bg-sunken p-4 max-sm:flex-wrap dark:bg-bg', LOW)}>
        <div className="min-w-0 flex-1 basis-48">
          <h3 className="text-[17px] font-semibold">With friends</h3>
          <p className="mt-0.5 text-[15px] text-ink-2">You get a link to send. Sitting together? Use this too, then you all land in the same lobby.</p>
        </div>
        <Button className="w-32 shrink-0 bg-surface! max-sm:w-full" onClick={onFriends}>Get the link</Button>
      </section>
    </Sheet>
  )
}

const LOW = '[@media(max-height:30rem)]:hidden'

export interface FootActs { link: Link | null; view: LinkView; onAlone: () => void; onLook: () => void; onFriends: () => void; /** The yellow button to a coin, wide and narrow. */ launch: { wide: ReactNode; side: ReactNode } }

/** What stands below the game while he is in a room and no match of his is on. */
export function roomFoot({ link, view, onAlone, onLook, onFriends, launch }: FootActs, result: Result | null, openSheet: () => void): RoomFoot {
  const { title, text, does } = footSays(view, result)
  const act: Record<Exclude<Does, 'launch'>, () => void> = { start: () => link?.start(), again: () => link?.start(), together: () => link?.start(), look: onLook, friends: onFriends, invite: openSheet, alone: onAlone }
  const first = does[0]
  return {
    says: title,
    strip: (
      <div className="flex min-h-[5.5rem] items-center gap-x-6 gap-y-3 py-3 pl-[max(1.25rem,env(safe-area-inset-left))] pr-[max(1.25rem,env(safe-area-inset-right))] max-lg:flex-col max-lg:justify-center max-lg:text-center">
        <div role="status" className="num min-w-0 lg:flex-1">
          <p className="font-display text-xl font-semibold leading-tight">{title}</p>
          <p className="mt-0.5 text-pretty text-[15px] leading-snug text-ink-2">{text}</p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2 max-sm:w-full">
          {does.map((d) => (d === 'launch' ? <span key={d} className="flex max-sm:w-full [&>a]:flex-1">{launch.wide}</span>
            : <Button key={d} tone={d === first && d !== 'alone' ? 'ink' : 'quiet'} onClick={act[d]} className={cx('max-sm:flex-1 max-sm:px-3', d === first && does.length !== 3 && 'max-sm:basis-full', d === 'start' && 'max-sm:basis-full')}>{doesWords(d, view)}</Button>))}
        </div>
      </div>
    ),
    // The card of the game has Start and Leave. There is only room for what it does not have.
    beside: <>
      {does.includes('look') && <Beside label="Open a new lobby" short="New" onClick={onLook}><AgainIcon /></Beside>}
      {does.includes('friends') && <Beside label="Play with friends instead" short="Friends" onClick={onFriends}><ShareIcon /></Beside>}
      {does.includes('invite') && <Beside label="Invite" short="Invite" onClick={openSheet}><ShareIcon /></Beside>}
      {does.includes('launch') && launch.side}
    </>,
  }
}
export const Beside = ({ label, short, onClick, children, className }: { label: string; short: string; onClick: () => void; children: ReactNode; className?: string }) => (
  <button type="button" aria-label={label} title={label} onClick={onClick} className={cx('flex w-15 shrink-0 flex-col items-center gap-0.5 rounded-2xl px-1 py-1.5 text-xs font-semibold hover:bg-sunken dark:hover:bg-line/60', className)}>{children}{short}</button>
)

