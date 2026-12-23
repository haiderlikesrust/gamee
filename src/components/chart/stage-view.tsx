'use client'

import { useCallback, useEffect, useState } from 'react'
import { cx } from '@/components/ui'
import { PlayIcon } from '../game/icons'
import { CandlesIcon } from './coin-chart'

export type StageView = 'game' | 'chart'
const HASH = '#chart'

/**
 * What the stage of a coin's page shows. The address remembers the chart, so a link can point at it.
 * section: the part of the page below that is open. It uses the address too, and the last one that was pressed stands in it.
 */
export function useStageView(section: string) {
  const [view, setView] = useState<StageView>('game')
  /** The game is only fetched once somebody looks at it. Null until the address has been read. */
  const [met, setMet] = useState<boolean | null>(null)

  useEffect(() => {
    const read = () => { if (location.hash === HASH) setView('chart'); setMet((m) => m || location.hash !== HASH) }
    read()
    window.addEventListener('hashchange', read)
    return () => window.removeEventListener('hashchange', read)
  }, [])

  // The first section has no address of its own, so the chart can have it.
  useEffect(() => {
    if (view === 'chart' && section === 'overview' && !location.hash) window.history.replaceState(null, '', HASH)
  }, [view, section])

  const show = useCallback((to: StageView) => {
    setView(to)
    if (to === 'game') setMet(true)
    if (to === 'chart') window.history.replaceState(null, '', HASH)
    else if (location.hash === HASH) window.history.replaceState(null, '', section === 'overview' ? location.pathname + location.search : `#${section}`)
  }, [section])

  return { view, show, /** The game has a place on the page, seen or not. */ game: met === true }
}

/** Game or chart, above the stage and large enough that nobody has to look for it. */
export function StageSwitch({ view, onShow, onNear, className }: { view: StageView; onShow: (v: StageView) => void; /** Somebody is about to press Chart. */ onNear?: () => void; className?: string }) {
  const options = [
    { id: 'game', name: 'Game', icon: <PlayIcon className="size-5" /> },
    { id: 'chart', name: 'Chart', icon: <CandlesIcon className="size-5" /> },
  ] as const
  return (
    <div role="group" aria-label="What is shown here" className={cx('flex rounded-[18px] bg-sunken p-1 dark:bg-line/50', className)}>
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={o.id === view} onClick={() => onShow(o.id)}
          {...(o.id === 'chart' && view === 'game' && { onPointerEnter: onNear, onPointerDown: onNear, onFocus: onNear })}
          className={cx('flex h-10 min-w-30 flex-1 items-center justify-center gap-2 rounded-[14px] px-5 text-base font-semibold transition', o.id === view ? 'bg-surface text-ink shadow-[0_1px_2px_rgb(0_0_0/0.08)] dark:bg-line dark:shadow-none' : 'text-ink-2 hover:text-ink')}>
          {o.icon}{o.name}
        </button>
      ))}
    </div>
  )
}
