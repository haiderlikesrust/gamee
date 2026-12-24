'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '@/lib/client'
import { readCode, readRoomHash, TIMES, type MatchGot, type MatchWorth, type RoomAnswer, type RoomEntryBody } from '@/lib/rooms'
import { createLink, type Link, type LinkView, type Socket, type World } from './link'

// The browser around link.ts: requests, the WebSocket, the clock, what a tab remembers, and whether it can be seen.

const keyOf = (mint: string) => `ploot:room:${mint}`
/** The open room this tab was in a moment ago. Later than that the seat is free, and nobody asked for a new match. */
export function roomBefore(mint: string): string | null {
  try {
    const had = JSON.parse(sessionStorage.getItem(keyOf(mint)) ?? 'null') as { code?: unknown; at?: unknown } | null
    return had && typeof had.at === 'number' && Date.now() - had.at < TIMES.gone ? readCode(had.code) : null
  } catch { return null }
}
function remember(mint: string, code: string | null) {
  try { if (code) sessionStorage.setItem(keyOf(mint), JSON.stringify({ code, at: Date.now() })); else sessionStorage.removeItem(keyOf(mint)) } catch { /* storage is blocked, so loading the page again leads into another match */ }
}

/** Behind the # of /play: a room of friends, a new one for friends, or whoever is here. The last one is only for links of our own pages. */
export type Goal = { code: string } | 'friends' | 'others' | null
export const OTHERS_HASH = '#others'
export const readGoal = (hash: string): Goal => (hash === OTHERS_HASH ? 'others' : readRoomHash(hash))
/** The code of a room of friends stands in the address, so that a reload and a copied address both lead back. */
export const setHash = (hash: string) => history.replaceState(history.state, '', `${location.pathname}${location.search}${hash}`)

export interface UseRoom {
  link: Link | null
  view: LinkView | null
  enter: (body: RoomEntryBody) => void
  /** Out of the room and back to a game for one player. */
  close: () => void
}

/** who: the signed-in wallet. told: a match has brought something, or has not. */
export function useRoom({ mint, who, told }: { mint: string; who: string | null; told: World['told'] }): UseRoom {
  const [view, setView] = useState<LinkView | null>(null)
  const link = useRef<Link | null>(null)
  const tell = useRef(told)
  useEffect(() => { tell.current = told })

  const world = useMemo((): World => {
    const at = `/api/games/${mint}/rooms`
    return {
      enter: (body) => api<RoomAnswer>(at, { body }),
      worth: (match, sessionId) => api<MatchWorth>(`${at}/start`, { body: { match, sessionId } }),
      got: (match, sessionId) => api<MatchGot>(`${at}/over`, { body: { match, sessionId } }),
      socket: (url) => new WebSocket(url) as unknown as Socket,
      now: () => performance.now(),
      after(ms, run) { const t = setTimeout(run, ms); return () => clearTimeout(t) },
      keep: (code) => remember(mint, code),
      told: (got, current) => tell.current(got, current),
    }
  }, [mint])

  const enter = useCallback((body: RoomEntryBody) => {
    if (!link.current) {
      const l: Link = createLink(world, () => { if (link.current === l) setView(l.view) })
      link.current = l
      l.hide(document.visibilityState === 'hidden')
    }
    link.current.enter(body)
  }, [world])
  const close = useCallback(() => {
    link.current?.end()
    link.current = null
    remember(mint, null)
    setView(null)
  }, [mint])

  useEffect(() => {
    const seen = () => link.current?.hide(document.visibilityState === 'hidden')
    // The time counts from when the tab was left, not from when somebody came in.
    const left = () => { const v = link.current?.view; if (v?.open && v.code && v.step !== 'out') remember(mint, v.code) }
    const online = () => link.current?.awake()
    document.addEventListener('visibilitychange', seen)
    window.addEventListener('online', online)
    window.addEventListener('pagehide', left)
    return () => { document.removeEventListener('visibilitychange', seen); window.removeEventListener('pagehide', left); window.removeEventListener('online', online) }
  }, [mint])
  useEffect(() => () => { link.current?.end(); link.current = null }, [])

  // Signing in between two matches keeps the seat, and the next match counts. During one the next ticket does it.
  const was = useRef(who)
  useEffect(() => {
    if (was.current === who) return
    was.current = who
    link.current?.renew()
  }, [who])

  return { link: link.current, view, enter, close }
}
