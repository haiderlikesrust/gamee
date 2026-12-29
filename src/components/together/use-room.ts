'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '@/lib/client'
import { readLobbyHash } from '@/lib/lobby'
import { readCode, readRoomHash, TIMES, type MatchGot, type MatchWorth, type RoomAnswer, type RoomEntryBody, type RoomWay } from '@/lib/rooms'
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

/** Behind the # of /play: a room of friends, a new one for friends, whoever is here, or a public lobby of one way to play. The last two are only for links of our own pages. */
export type Goal = { code: string } | { lobby: string } | 'friends' | 'others' | null
export const OTHERS_HASH = '#others'
export function readGoal(hash: string): Goal {
  const lobby = readLobbyHash(hash)
  return hash === OTHERS_HASH ? 'others' : lobby ? { lobby } : readRoomHash(hash)
}
/** What a press on one way of the list asks for. */
export const intoLobby = (w: { way: RoomWay; format?: string }): RoomEntryBody => ({ want: 'open', way: w.way, ...(w.format && { format: w.format }) })
/** The code of a room of friends stands in the address, so that a reload and a copied address both lead back. */
export const setHash = (hash: string) => history.replaceState(history.state, '', `${location.pathname}${location.search}${hash}`)

export interface UseRoom {
  link: Link | null
  view: LinkView | null
  enter: (body: RoomEntryBody) => void
  /** Out of the room and back to a game for one player. */
  close: () => void
}

/**
 * who: the signed-in wallet. told: a match has brought something, or has not. own: answers the questions about a match itself, for a
 * game without a coin, and remembers the seat itself. It has to stay the same object.
 */
export function useRoom({ mint, who, told, own }: { mint: string; who: string | null; told: World['told']; own?: Pick<World, 'enter' | 'worth' | 'got' | 'report' | 'keep' | 'free'> }): UseRoom {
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
      report: (id, sessionId) => api(`${at}/report`, { body: { id, sessionId } }),
      socket: (url) => new WebSocket(url) as unknown as Socket,
      now: () => performance.now(),
      after(ms, run) { const t = setTimeout(run, ms); return () => clearTimeout(t) },
      keep: (code) => remember(mint, code),
      told: (got, current) => tell.current(got, current),
      ...own,
    }
  }, [mint, own])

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
    world.keep(null)
    setView(null)
  }, [world])

  useEffect(() => {
    const seen = () => link.current?.hide(document.visibilityState === 'hidden')
    // The time counts from when the tab was left, not from when somebody came in.
    const left = () => { const v = link.current?.view; if (v?.open && v.code && v.step !== 'out') world.keep(v.code) }
    const online = () => link.current?.awake()
    document.addEventListener('visibilitychange', seen)
    window.addEventListener('online', online)
    window.addEventListener('pagehide', left)
    return () => { document.removeEventListener('visibilitychange', seen); window.removeEventListener('pagehide', left); window.removeEventListener('online', online) }
  }, [world])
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
