'use client'

import { useCallback, useEffect, useReducer, useState } from 'react'
import { api, useApi } from '@/lib/client'
import type { BuildEvent, GameDetail } from '@/lib/types'
import { isBuilding } from './build-section'
import { usePlayer } from './use-player'

const FAST = 3000
const SLOW = 15_000

/** Everything the two player pages show, kept current. Polling is fast during a build and stops in a hidden tab. */
export function useGame(initial: GameDetail) {
  const { slug } = initial
  const [every, setEvery] = useState(FAST)
  const { data, error, refresh } = useApi<GameDetail>(`/api/games/${slug}`, { every, initial })
  const game = data ?? initial
  // Someone waiting for the first version also gets the fast pace.
  const busy = isBuilding(game) || game.versionN === null
  useEffect(() => setEvery(busy ? FAST : SLOW), [busy])

  const { account, refresh: refreshPlayer } = usePlayer(slug)
  const changed = useCallback(() => { void refresh(); void refreshPlayer() }, [refresh, refreshPlayer])
  return { game, account, every, changed, offline: error !== undefined }
}

/** The build feed. Asks only for events newer than the last one it has. */
export function useFeed(slug: string, every: number) {
  const [events, setEvents] = useState<BuildEvent[]>([])
  const [error, setError] = useState<string>()
  const [asked, ask] = useReducer((n: number) => n + 1, 0)
  const last = events.at(-1)?.id
  useEffect(() => {
    const stop = new AbortController()
    const load = async () => {
      if (document.visibilityState === 'hidden') return
      try {
        const r = await api<{ events: BuildEvent[] }>(`/api/games/${slug}/feed${last === undefined ? '' : `?after=${last}`}`, { signal: stop.signal })
        setError(undefined)
        if (r.events.length) setEvents((old) => [...old, ...r.events.filter((e) => e.id > (old.at(-1)?.id ?? 0))].slice(-200))
      } catch (e) {
        if (!stop.signal.aborted) setError(e instanceof Error ? e.message : undefined)
      }
    }
    // `asked` changes when somebody on this page just caused news.
    void load()
    const t = setInterval(load, every)
    document.addEventListener('visibilitychange', load)
    return () => { stop.abort(); clearInterval(t); document.removeEventListener('visibilitychange', load) }
  }, [slug, every, last, asked])
  return { events, error, refresh: ask }
}
