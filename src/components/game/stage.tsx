'use client'

import { useSyncExternalStore, type ReactNode } from 'react'
import { playPath } from '@/lib/client'
import type { GameDetail } from '@/lib/types'
import { cx } from '@/components/ui'
import { Cover } from '../cover'
import { PlayIcon } from './icons'

/** Room for a game with the page around it. A phone gets the picture instead, and the game in a window of its own. */
const ROOMY = '(min-width: 640px) and (min-height: 500px)'
const onRoom = (cb: () => void) => { const m = window.matchMedia(ROOMY); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb) }
/** Null until the browser has said how large it is. */
export const useRoomy = () => useSyncExternalStore<boolean | null>(onRoom, () => window.matchMedia(ROOMY).matches, () => null)

/** The place of the game. The picture is there from the first moment, and the game takes over where it fits. */
export function Stage({ game, children, chart }: { game: GameDetail; /** The game itself, once there is room for it. */ children?: ReactNode; /** Takes the same place, over the game. */ chart?: ReactNode }) {
  return (
    <div className={cx('relative w-full overflow-hidden rounded-card bg-sunken sm:aspect-[16/10] lg:max-h-[calc(100dvh-17.25rem)] lg:min-h-[500px]', chart ? 'aspect-[3/4]' : 'aspect-[4/3]')}>
      {children ?? (!chart && (
        <>
          <Cover game={game} label alt={`A look into ${game.name}`} preload fetchPriority="high" sizes="(min-width: 1024px) 70vw, 100vw" />
          {game.versionN !== null && (
            <a href={playPath(game.mint)} aria-label={`Play ${game.name}`} className="absolute inset-0 grid place-items-center outline-offset-[-6px]! sm:hidden">
              <span className="grid size-20 place-items-center rounded-full bg-surface text-ink shadow-float transition active:scale-95"><PlayIcon className="size-9 translate-x-0.5" /></span>
            </a>
          )}
        </>
      ))}
      {chart && <div className="absolute inset-0 animate-swap rounded-[inherit] bg-surface p-3.5 sm:p-5">{chart}</div>}
    </div>
  )
}
