'use client'

import { useCallback, useEffect, useReducer, useState } from 'react'
import { api, useApi } from '@/lib/client'
import type { BuildEvent, GameDetail } from '@/lib/types'
import { serverNow } from '@/lib/clock'
import { isBuilding } from './build-steps'
import { isPaying, nextEdge } from './paid'
import { usePlayer } from './use-player'

const FAST = 3000
const SLOW = 15_000
/** While winners are being paid. */
const SOON = 5000
const HOUR = 3_600_000

/** Everything the two player pages show, kept current. Polling is fast during a build and stops in a hidden tab. */
export function useGame(initial: GameDetail) {
  const { mint } = initial
  const [every, setEvery] = useState(FAST)
  const { data, error, refresh } = useApi<GameDetail>(`/api/games/${mint}`, { every, initial })
  const game = data ?? initial
  // Someone waiting for the first version also gets the fast pace.
  const busy = isBuilding(game) || game.versionN === null
  const paying = isPaying(game, serverNow())
  useEffect(() => setEvery(busy ? FAST : paying ? SOON : SLOW), [busy, paying])

  const { account, refresh: refreshPlayer } = usePlayer(mint)
  const changed = useCallback(() => { void refresh(); void refreshPlayer() }, [refresh, refreshPlayer])
  // A round that starts or ends is on the page a moment later. Everybody waits a little differently, so that they do not all ask at once.
  const edge = nextEdge(game.contests, serverNow())
  useEffect(() => {
    const wait = edge === null ? HOUR : edge - serverNow()
    if (wait >= HOUR) return
    const t = setTimeout(() => { if (document.visibilityState === 'visible') changed() }, wait + 700 + Math.random() * 2000)
    return () => clearTimeout(t)
  }, [edge, changed])
  return { game, account, every, changed, offline: error !== undefined }
}

/** The build feed. Asks only for events newer than the last one it has. */
export function useFeed(mint: string, every: number) {
  const [events, setEvents] = useState<BuildEvent[]>([])
  const [error, setError] = useState<string>()
  const [asked, ask] = useReducer((n: number) => n + 1, 0)
  const last = events.at(-1)?.id
  useEffect(() => {
    const stop = new AbortController()
    const load = async () => {
      if (document.visibilityState === 'hidden') return
      try {
        const r = await api<{ events: BuildEvent[] }>(`/api/games/${mint}/feed${last === undefined ? '' : `?after=${last}`}`, { signal: stop.signal })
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
  }, [mint, every, last, asked])
  return { events, error, refresh: ask }
}
