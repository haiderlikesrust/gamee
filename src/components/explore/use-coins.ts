'use client'

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { api, errorText } from '@/lib/client'
import { append, MOST, newer, renew, type Again, type Found } from '@/lib/explore'

// The coins on the screen. They only change places when somebody asks for it: numbers are renewed where they stand, and
// a new order is offered and not forced on a finger that is about to press.

const EVERY = 15_000
/** Away for this long, and the old order means nothing to anybody any more. */
const LONG_AWAY = 60_000

/** Lists that were on the screen before, so that the way back from a coin leads to the same place in the same list. */
const kept = new Map<string, Found>()
function keep(key: string, found: Found) {
  kept.delete(key)
  kept.set(key, found)
  if (kept.size > 20) kept.delete(kept.keys().next().value!)
}
/** The next look at this list starts from the beginning. */
export const forget = (key: string) => void kept.delete(key)

const path = (key: string, more: Record<string, string> = {}) => `/api/games?${[key, new URLSearchParams(more).toString()].filter(Boolean).join('&')}`

/** The addresses of the coins on the screen and a little above and below it. */
function near(box: HTMLElement | null): string[] {
  const rows = [...(box?.querySelectorAll<HTMLElement>('[data-mint]') ?? [])]
  if (rows.length <= MOST) return rows.map((r) => r.dataset.mint!)
  return rows.filter((r) => { const { top, bottom } = r.getBoundingClientRect(); return bottom > -innerHeight && top < 2 * innerHeight }).slice(0, MOST).map((r) => r.dataset.mint!)
}

interface State {
  key: string
  found?: Found
  error?: string
  /** The order is a different one by now. fresh: coins among the first ones that are not on the screen. */
  moved?: { fresh: number }
}

export function useCoins(key: string, initial: { key: string; found: Found }, box: RefObject<HTMLElement | null>) {
  const [state, setState] = useState<State>(() => ({ key, found: newer(initial.key === key ? initial.found : undefined, kept.get(key)) }))
  const live = useRef(key)
  const [adding, setAdding] = useState(false)

  const load = useCallback(async (key: string) => {
    try {
      const found = await api<Found>(path(key))
      if (live.current === key) setState({ key, found })
    } catch (e) {
      if (live.current === key) setState((s) => ({ ...s, key, error: errorText(e) }))
    }
  }, [])

  useEffect(() => {
    live.current = key
    const old = kept.get(key)
    // Somebody who comes by a link, and not back, keeps the newer list that the page brought.
    if (old) setState((s) => { const found = s.key === key ? newer(s.found, old) : old; return s.found === found ? s : { key, found } })
    else if (state.key !== key || !state.found) void load(key)
    // Only a new choice starts this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, load])

  useEffect(() => { if (state.found && state.key === live.current && !state.error) keep(state.key, state.found) }, [state])

  useEffect(() => {
    let away = 0
    const again = async () => {
      const mints = near(box.current)
      if (document.hidden || mints.length === 0) return
      try {
        const now = await api<Again>(path(key, { only: mints.join(',') }))
        if (live.current !== key) return
        setState((s) => {
          if (s.key !== key || !s.found) return s
          const shown = s.found.games.map((g) => g.mint)
          const moved = now.first.some((m, i) => shown[i] !== m) ? { fresh: now.first.filter((m) => !shown.includes(m)).length } : undefined
          return { ...s, found: { ...s.found, games: renew(s.found.games, now.games), total: now.total, counts: now.counts }, moved }
        })
      } catch {
        // The numbers on the screen stay, and the next try is soon.
      }
    }
    const seen = () => {
      if (document.hidden) { away = Date.now(); return }
      const top = box.current?.getBoundingClientRect().top ?? 0
      if (away && Date.now() - away > LONG_AWAY && top > 0) void load(key)
      else void again()
    }
    const timer = setInterval(again, EVERY)
    document.addEventListener('visibilitychange', seen)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', seen) }
  }, [key, box, load])

  /** Adds the next page. Resolves to the first coin that is new, and whether that was the last page. */
  const more = useCallback(async (): Promise<{ first?: string; last?: boolean }> => {
    let found = state.found
    if (!found?.next || adding) return {}
    setAdding(true)
    try {
      const had = found.games.length
      // When many coins have moved down, a whole page can be made of coins that are here already.
      for (let i = 0; i < 4 && found.next && found.games.length === had; i++) {
        const page: Found = await api<Found>(path(key, { after: found.next }))
        found = { ...page, games: append(found.games, page.games), at: found.at }
      }
      const { games, next, total, counts } = found
      if (live.current === key) setState((s) => (s.found ? { ...s, error: undefined, found: { ...s.found, games: append(s.found.games, games), next, total, counts } } : s))
      return { first: games[had]?.mint, last: !next }
    } finally {
      setAdding(false)
    }
  }, [state.found, adding, key])

  return { found: state.found, /** What this list answers. For a moment that is the choice before. */ from: state.key, error: state.key === key ? state.error : undefined, stale: state.key !== key, moved: state.key === key ? state.moved : undefined, adding, more, reload: useCallback(() => load(key), [key, load]) }
}
