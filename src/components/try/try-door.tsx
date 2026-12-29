'use client'

import Image from 'next/image'
import { cx } from '@/components/ui'
import type { TryGame } from '@/lib/try'
import type { Door } from '@/lib/try-door'
import { hereWords } from './try-words'

/** What a visitor sees first: the game behind it, how it is played, and one press to be in it. The game loads meanwhile. */
export function DoorCard({ game, door, here, meet, asking, share, side, onAlone, onOthers, onFriends }: {
  game: TryGame; door: Door; /** People in public lobbies. null: nobody has said yet. */ here: number | null; /** Others can be reached. */ meet: boolean; /** Nobody knows yet. */ asking: boolean; /** How far the game is, 0 to 1. null: not started. */ share: number | null; side: boolean
  onAlone: () => void; onOthers: () => void; onFriends: () => void
}) {
  const ways = [{ name: door.alone, about: door.about.alone, go: onAlone, off: false }, { name: door.others, about: here ? hereWords(here) : door.about.others, go: onOthers, off: !meet }, { name: door.friends, about: door.about.friends, go: onFriends, off: !meet }]
  const list = (rows: Door['keys'], className: string) => (
    <dl className={cx('gap-x-6 gap-y-2.5', className)}>
      {rows.map((r) => (
        <div key={r.does} className="flex items-center gap-3">
          <dt className="flex shrink-0 gap-1">{r.keys.map((k) => <kbd key={k} className="num grid h-7 min-w-7 place-items-center rounded-lg bg-sunken px-2 font-sans text-[13px] font-semibold dark:bg-line/60">{k}</kbd>)}</dt>
          <dd className="text-[15px] leading-snug text-ink-2">{r.does}</dd>
        </div>
      ))}
    </dl>
  )
  return (
    <section aria-label={game.name} className={cx('absolute right-0 z-20 grid items-end justify-items-center bg-(--behind) sm:items-center', side ? 'inset-y-0 left-(--bar)' : 'inset-x-0 bottom-0 top-(--bar)')}>
      <Image src={game.clip?.still ?? game.cover} alt="" fill sizes="100vw" preload className="object-cover" />
      <div className="relative m-3 max-h-[calc(100%-1.5rem)] w-[calc(100%-1.5rem)] max-w-3xl overflow-y-auto rounded-[32px] bg-surface p-5 text-ink shadow-float max-sm:mb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-8">
        <h2 className="text-[28px] leading-tight sm:text-[36px]">{game.name}</h2>
        <p className="mt-1 text-pretty text-ink-2">{door.line}</p>
        <div className="mt-5 grid gap-2.5 sm:grid-cols-3">
          {ways.map((w, i) => (
            <button key={w.name} type="button" disabled={w.off} onClick={w.go}
              className={cx('min-h-16 rounded-[20px] px-5 py-3 text-left transition duration-200 ease-soft active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45 sm:min-h-24 sm:py-4', i ? 'bg-sunken hover:bg-line dark:bg-line/60 dark:hover:bg-line' : 'bg-ink text-bg hover:opacity-88')}>
              <span className="block text-lg font-semibold leading-tight">{w.name}</span>
              <span className={cx('num mt-0.5 block text-[14px] leading-snug', i ? 'text-ink-2' : 'opacity-75')}>{w.off && !asking ? 'Not possible right now' : w.about}</span>
            </button>
          ))}
        </div>
        <h3 className="mt-6 text-[17px] font-semibold">{door.how}</h3>
        {list(door.keys, 'mt-3 hidden sm:grid-cols-2 pointer-fine:grid')}
        {list(door.touch, 'mt-3 grid sm:grid-cols-2 pointer-fine:hidden')}
        <p className="pointer-fine:hidden mt-2.5 text-[15px] text-ink-2">The gas goes by itself.</p>
        <p className="mt-5 text-[13px] leading-snug text-ink-2">Free, no wallet and no account. This is practice, so nothing counts.</p>
        <div role="progressbar" aria-label="Loading the game" aria-valuenow={Math.round((share ?? 0) * 100)} aria-valuemin={0} aria-valuemax={100} className={cx('mt-4 h-1 overflow-hidden rounded-full bg-sunken transition-opacity dark:bg-line/60', share === 1 && 'opacity-0')}><div className="h-full rounded-full bg-ink-2 transition-[width] duration-500" style={{ width: `${Math.max(3, (share ?? 0) * 100)}%` }} /></div>
      </div>
    </section>
  )
}
