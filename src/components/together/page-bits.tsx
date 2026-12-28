'use client'

import { SectionHead } from '@/components/game/bits'
import { CheckIcon, PeopleIcon, SparkIcon } from '@/components/game/icons'
import { buttonClass, cx } from '@/components/ui'
import { friendsPath, KIND_NAMES, ROOM_ERRORS, WAY_NAMES } from '@/lib/rooms'
import { LOBBY_LINE } from '@/lib/lobby'
import { describeMatchPrize } from '@/lib/rules'
import { howFar, PRIZES_LATER } from '@/lib/prizes'
import type { GameDetail } from '@/lib/types'
import { pageLine, PRIVATE_LINE } from './lines'
import { LobbyWays } from './lobbies'

// What the page of a game says about playing together. Without the rooms program game.together is null, and nothing of this is there.

/** "up to 8 together", for the line under the name. Null when nobody can. */
export const upTo = (game: Pick<GameDetail, 'playWith'>) => (game.playWith && game.playWith > 1 ? `up to ${game.playWith} together` : null)

/** Under the picture of the game: the public lobbies that are open, and the way to friends. A match has the whole window, so it is always on /play. */
export function PlayTogether({ game }: { game: GameDetail }) {
  const line = pageLine(game)
  if (!line || game.versionN === null) return null
  return (
    <section aria-label="Play with others" className="mt-3 rounded-[24px] bg-surface py-4 pl-5 pr-4">
      <div className="flex items-start gap-4">
        <PeopleIcon className="size-6 shrink-0 text-ink-2" />
        <p className="min-w-0 font-semibold leading-snug">{line}{game.inRooms >= 2 && <span className="num font-normal text-ink-2"> {game.inRooms} people are playing together right now.</span>}</p>
      </div>
      <LobbyWays game={game} every={10_000} className="mt-2" />
      <div className="flex items-center gap-x-5 gap-y-3 border-t border-line pt-3.5 max-sm:flex-wrap">
        <div className="min-w-0 flex-1 basis-60">
          <p className="font-semibold leading-snug">Private lobby</p>
          <p className="mt-0.5 text-[15px] text-ink-2">{PRIVATE_LINE}</p>
        </div>
        <a href={friendsPath(game.mint)} className={buttonClass('quiet', 'md', 'w-36 max-sm:w-full')}>Open one</a>
      </div>
      <p className="mt-3.5 text-pretty text-[13px] leading-snug text-ink-3">{game.prizes.open ? LOBBY_LINE : `${PRIZES_LATER} ${howFar(game.prizes)} Until then matches are for fun.`}</p>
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
      {matchPrize && versus && <p className="num mt-7 max-w-[70ch] text-[15px] text-ink-2">{!game.prizes.open && `${PRIZES_LATER} Until then a match pays nothing. `}{describeMatchPrize(matchPrize, game.symbol)}{together.ways.some((w) => w.way === 'versus' && w.side > 1) && ' People on one side share what their side wins.'}</p>}
    </section>
  )
}
