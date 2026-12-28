'use client'

import { useNow } from '@/components/game/bits'
import { span } from '@/components/game/units'
import { Button, buttonClass, cx } from '@/components/ui'
import { useApi } from '@/lib/client'
import { serverNow } from '@/lib/clock'
import { emptyWords, LOBBY_LINE, lobbyPath, lobbyWords, type LobbyList, type LobbyWay } from '@/lib/lobby'
import { howFar, PRIZES_LATER } from '@/lib/prizes'
import { WAY_NAMES, type RoomWayView } from '@/lib/rooms'
import type { GameDetail } from '@/lib/types'

// The public lobbies of a game, one row for each way to play it. Only what the program says is shown: how many are in, and when
// it starts. The button leads into the best lobby of this way, or opens one when there is none.

const keyOf = (w: RoomWayView) => w.format ?? w.way
/** So many lines for one way. The button leads into the first one anyway. */
const SHOWN = 3

/** go: on the play page a press leads there at once. Left out: links to the play page. list: where the lobbies are read, if not from the game of a coin. about: each way says in a line what it is. */
export function LobbyWays({ game, go, every = 5000, className, list, about }: { game: Pick<GameDetail, 'mint' | 'together'>; go?: (way: RoomWayView) => void; every?: number; className?: string; list?: string; about?: boolean }) {
  const { data, error } = useApi<LobbyList>(list ?? `/api/games/${game.mint}/rooms/lobbies`, { every })
  const ways = game.together?.ways ?? []
  return (
    <ul className={cx('divide-y divide-line', className)}>
      {ways.map((w) => {
        const key = keyOf(w), row = data?.ways.find((x) => x.key === key), name = w.name ?? WAY_NAMES[w.way]
        const word = row?.go === 'join' ? 'Join' : 'Open a lobby', label = `${word}, ${name}`, look = 'w-36 max-sm:w-full'
        return (
          <li key={key} className="flex items-center gap-x-5 gap-y-3 py-3.5 max-sm:flex-wrap">
            <div className="min-w-0 flex-1 basis-60">
              <p className="font-semibold leading-snug [overflow-wrap:anywhere]">{name}{!about && <span className="num font-normal text-ink-2">, up to {w.most}</span>}</p>
              {about && <p className="mt-0.5 text-pretty text-[15px] leading-snug">{w.line}</p>}
              {(!about || !!row?.lobbies.length || (!data && error !== undefined)) && <Lines row={row} at={data?.at ?? 0} failed={!data && error !== undefined} />}
            </div>
            {go ? <Button tone={row?.go === 'join' ? 'ink' : 'quiet'} className={look} aria-label={label} onClick={() => go(w)}>{word}</Button>
              // A plain link: browsers read the game's app manifest on a full page load.
              : <a href={lobbyPath(game.mint, key)} aria-label={label} className={buttonClass(row?.go === 'join' ? 'ink' : 'quiet', 'md', look)}>{word}</a>}
          </li>
        )
      })}
    </ul>
  )
}

function Lines({ row, at, failed }: { row: LobbyWay | undefined; at: number; failed: boolean }) {
  const now = useNow(1000) ?? serverNow()
  if (!row) return <p className="mt-0.5 min-h-[1.5em] text-[15px] text-ink-2">{failed ? 'The list cannot be read right now. You can go in all the same.' : ''}</p>
  if (!row.lobbies.length) return <p className="mt-0.5 text-pretty text-[15px] text-ink-2">{emptyWords(row)}</p>
  return (
    <ul className="mt-0.5 space-y-0.5 text-[15px] text-ink-2">
      {row.lobbies.slice(0, SHOWN).map((l, i) => {
        const left = l.ms === null ? 0 : at + l.ms - now
        return <li key={i} className="num text-pretty">{lobbyWords(l, left > 500 ? span(left) : null)}</li>
      })}
      {row.lobbies.length > SHOWN && <li>And more</li>}
    </ul>
  )
}

/** On the play page: every way into a match with others, in one place. */
export function LobbyPanel({ game, onLobby, onPrivate }: { game: GameDetail; onLobby: (way: RoomWayView) => void; onPrivate: () => void }) {
  return (
    <div className="space-y-6">
      <div>
        <p className="text-pretty text-[15px] text-ink-2">{game.prizes.open ? LOBBY_LINE : `Pick a way to play. ${PRIZES_LATER} ${howFar(game.prizes)}`}</p>
        <LobbyWays game={game} go={onLobby} className="mt-2" />
      </div>
      <section className="flex items-center gap-x-5 gap-y-3 rounded-[24px] bg-sunken p-4 max-sm:flex-wrap dark:bg-bg">
        <div className="min-w-0 flex-1 basis-60">
          <h3 className="text-[17px] font-semibold">Private lobby</h3>
          <p className="mt-0.5 text-[15px] text-ink-2">For friends, by link. Nothing in it counts.</p>
        </div>
        <Button className="w-36 shrink-0 bg-surface! max-sm:w-full" onClick={onPrivate}>Open one</Button>
      </section>
    </div>
  )
}
