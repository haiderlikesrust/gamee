'use client'

import { SectionHead } from '@/components/game/bits'
import { CheckIcon, PeopleIcon, SparkIcon } from '@/components/game/icons'
import { cx } from '@/components/ui'
import { playPath } from '@/lib/client'
import { friendsPath, KIND_NAMES, ROOM_ERRORS, WAY_NAMES } from '@/lib/rooms'
import { describeMatchPrize } from '@/lib/rules'
import type { GameDetail } from '@/lib/types'
import { pageLine } from './lines'
import { OTHERS_HASH } from './use-room'

// What the page of a game says about playing together. Without the rooms program game.together is null, and nothing of this is there.

/** "up to 8 together", for the line under the name. Null when nobody can. */
export const upTo = (game: Pick<GameDetail, 'playWith'>) => (game.playWith && game.playWith > 1 ? `up to ${game.playWith} together` : null)

/** Under the picture of the game: that others can join, who is there, and the way to friends. A match has the whole window, so it is always on /play. */
export function PlayTogether({ game }: { game: GameDetail }) {
  const line = pageLine(game)
  if (!line || game.versionN === null) return null
  return (
    <section aria-label="Play with others" className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-3 rounded-[24px] bg-surface py-4 pl-5 pr-4">
      <PeopleIcon className="size-6 shrink-0 text-ink-2" />
      <div className="min-w-0 flex-1 basis-56">
        <p className="font-semibold leading-snug">{line}</p>
        {game.inRooms >= 2 && <p className="num mt-0.5 text-[15px] text-ink-2">{game.inRooms} people are playing together right now. <a href={playPath(game.mint) + OTHERS_HASH} className="font-semibold text-ink underline decoration-line decoration-2 underline-offset-4 hover:decoration-ink">Join them</a></p>}
      </div>
      <a href={friendsPath(game.mint)} className="inline-flex h-11 shrink-0 items-center justify-center rounded-2xl bg-sunken px-5 font-semibold transition hover:bg-line active:scale-[0.98] max-sm:w-full dark:bg-line/60 dark:hover:bg-line">With friends</a>
    </section>
  )
}

const low = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)
/** In the tab with the rules: each way to play with others, and whether it works. */
export function TogetherRules({ game }: { game: GameDetail }) {
  const { together } = game
  if (!together || (!together.ways.length && !together.waits.length && !together.rests)) return null
  const { matchPrize } = game.economy.treasury, versus = together.ways.some((w) => w.way === 'versus')
  const rows = [
    ...together.ways.map((w) => (w.format ? { key: w.format, works: true, text: `${w.name}: ${w.lines?.join(' ') ?? w.line}`, note: 'Works now.' } : { key: w.way, works: true, text: w.line, note: `Works now. ${WAY_NAMES[w.way]}${w.as ? `, ${low(KIND_NAMES[w.as])}` : ''}, ${w.as === 'turns' ? '2 people' : `up to ${w.most} people`}.` })),
    ...(together.rests ? [{ key: 'rests', works: false, text: together.rests === 'fault' ? ROOM_ERRORS.room_rests : ROOM_ERRORS.room_down, note: 'Playing alone works.' }] : []),
    ...together.waits.map((w) => (w.name ? { key: `waits ${w.name}`, works: false, text: w.name, note: 'The creator wants it, and this version of the game cannot do it yet.' } : { key: `waits ${w.way}`, works: false, text: `${WAY_NAMES[w.way]}${w.as ? `, ${low(KIND_NAMES[w.as])}` : ''}`, note: 'Not in the game yet. The creator wants it, and the AI has to build it first.' })),
  ]
  return (
    <section>
      <SectionHead title="Playing together">Everybody can always play alone. Nobody pays to play, and nobody loses coins.</SectionHead>
      <ul className="grid gap-x-12 gap-y-7 lg:grid-cols-2">
        {rows.map((r) => (
          <li key={r.key} className="flex gap-3.5">
            <span aria-hidden className={cx('mt-0.5 grid size-7 shrink-0 place-items-center rounded-full', r.works ? 'bg-up-soft text-up' : 'bg-sunken text-ink-2 dark:bg-line')}>{r.works ? <CheckIcon className="size-4" /> : <SparkIcon className="size-4" />}</span>
            <div className="min-w-0">
              <p className="num max-w-[60ch] text-lg leading-snug [overflow-wrap:anywhere] sm:text-xl sm:leading-snug">{r.text}</p>
              <p className="num mt-1 text-[15px] text-ink-3">{r.note}</p>
            </div>
          </li>
        ))}
      </ul>
      {matchPrize && versus && <p className="num mt-7 max-w-[70ch] text-[15px] text-ink-2">{describeMatchPrize(matchPrize, game.symbol)}{together.ways.some((w) => w.way === 'versus' && w.side > 1) && ' People on one side share what their side wins.'}</p>}
    </section>
  )
}
