'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useWallet } from '@/components/wallet'
import { spotInfo, type HostToGame } from '@/lib/bridge'
import { api, useConfig } from '@/lib/client'
import type { GameDetail, Spot, SpotInfo } from '@/lib/types'
import { forgetOrder, isLocked, readOrder, remembered } from './spot-api'
import type { SpotClosed } from './spot-sheet'

// The page side of a pack spot. The game says "open spot X". When a pack was opened it hears
// the name and the rarity of the card, so it can show it, and nothing about money. What the
// player should know about an order, this page says itself.

/** asked: the player opened it from the game. Otherwise it came back on its own, for an order from an earlier visit. */
interface Opened { spot: Spot; asked: boolean; resume: string | null }

/** Closing it this fast means "not now". A game that keeps bringing it up is then ignored for a while. */
const NO_THANKS_MS = 8000
const PATIENCE = 3
const WITHIN_MS = 5 * 60_000
const PAUSE_MS = 10 * 60_000
/** As with purchases: no new sheet right after one was closed. */
const COOLDOWN_MS = 1500
const WATCH_MS = 5000
const NONE: Spot[] = []

/** Whether this visitor may buy a pack where they are. Until that is known the game shows none, so nobody hears of something they cannot have. */
function useAllowed(ask: boolean) {
  const [allowed, setAllowed] = useState(false)
  useEffect(() => {
    if (!ask) return
    let gone = false
    api<{ allowed: boolean }>('/api/packs?ask=allowed').then((r) => { if (!gone) setAllowed(r.allowed) }, () => { /* without an answer the game goes on without packs */ })
    return () => { gone = true }
  }, [ask])
  return allowed
}

export function useSpots({ game, ready, running, post, say }: {
  game: GameDetail
  /** The game has loaded and listens. */
  ready: boolean
  running: boolean
  post: (m: HostToGame) => void
  say: (text: string, tone?: 'plain' | 'bad') => void
}) {
  const { session } = useWallet()
  const { data: config } = useConfig()
  // Until the settings have loaded the game may show its spots. The server has the last word when one is opened.
  const off = config?.plugins?.['collector-crypt'].mode === 'off'
  const allowed = useAllowed(game.spots.length > 0 && !off)
  const spots = off || !allowed ? NONE : game.spots
  const [open, setOpen] = useState<Opened | null>(null)
  const [watched, setWatched] = useState<string | null>(null)

  const live = useRef({ spots, open, running, session })
  useEffect(() => { live.current = { spots, open, running, session } })

  // ---- Which spots the game may show --------------------------------------------------

  const key = JSON.stringify(spots.map(spotInfo))
  /** What the game was told last. Null until its first message. */
  const told = useRef<string | null>(null)
  /** For the first message to a game. Later changes are sent from here. */
  const first = useCallback((): SpotInfo[] => {
    const list = live.current.spots.map(spotInfo)
    told.current = JSON.stringify(list)
    return list
  }, [])
  useEffect(() => {
    if (!ready) { told.current = null; return }
    if (told.current === null || told.current === key) return
    told.current = key
    post({ t: 'spots', spots: JSON.parse(key) as SpotInfo[] })
  }, [ready, key, post])

  // ---- The game asks --------------------------------------------------------------------

  const past = useRef({ openedAt: 0, closedAt: 0, refusals: [] as number[], until: 0 })
  /** busy: another sheet is open. focused: the player is in the game. */
  const ask = useCallback((spotId: string, { busy, focused }: { busy: boolean; focused: boolean }) => {
    const l = live.current
    const p = past.current
    const now = Date.now()
    const spot = l.spots.find((s) => s.id === spotId)
    if (busy || l.open) return
    if (!spot) return say('This spot is closed right now.')
    // Only a real key press or click counts, never the game's own idea.
    if (!focused || navigator.userActivation?.isActive !== true) return say('Click the game once, then try again.')
    if (now < p.until) {
      const minutes = Math.ceil((p.until - now) / 60_000)
      return say(`You closed card packs quickly ${PATIENCE} times, so they stay shut for ${minutes} more ${minutes === 1 ? 'minute' : 'minutes'}.`)
    }
    if (now - p.closedAt < COOLDOWN_MS) return
    p.openedAt = now
    setOpen({ spot, asked: true, resume: null })
  }, [say])

  const close = useCallback<SpotClosed>((end, orderId, card) => {
    const o = live.current.open
    if (!o) return
    const p = past.current
    p.closedAt = Date.now()
    if (end === 'closed' && !orderId && o.asked && p.closedAt - p.openedAt < NO_THANKS_MS) {
      p.refusals = [...p.refusals.filter((t) => p.closedAt - t < WITHIN_MS), p.closedAt]
      if (p.refusals.length >= PATIENCE) {
        p.refusals = []
        p.until = p.closedAt + PAUSE_MS
        say('You closed card packs quickly three times, so they stay shut for ten minutes.')
      }
    }
    if (card) post({ t: 'packOpened', card: { name: card.name, rarity: card.rarity } })
    if (end === 'sealed') say('Your card is waiting. Open any card pack in this game to see it.')
    if (end === 'waiting' && orderId) setWatched(orderId)
    setOpen(null)
  }, [say, post])

  // ---- An order that goes on without the sheet ----------------------------------------------

  useEffect(() => {
    // While the sheet is open it does the watching.
    if (!watched || open) return
    let timer: ReturnType<typeof setTimeout>
    let gone = false
    const done = (text: string, tone?: 'bad') => { say(text, tone); setWatched(null) }
    const look = async () => {
      try {
        const o = await readOrder(watched)
        if (gone) return
        if (o.status === 'opened') return done('Your pack is ready. Open any card pack in this game to see your card.')
        if (!isLocked(o)) { forgetOrder(o.id); return done(o.note ?? 'Your card pack was not bought. Nothing was paid.', o.status === 'refunded' ? undefined : 'bad') }
      } catch { /* no answer says nothing about the order, so ask again */ }
      if (!gone) timer = setTimeout(look, WATCH_MS)
    }
    timer = setTimeout(look, WATCH_MS)
    return () => { gone = true; clearTimeout(timer) }
  }, [watched, open, say])

  // Somebody paid, closed the tab and came back. Their order opens again, once, and never into a run.
  const looked = useRef<string | null>(null)
  useEffect(() => {
    if (!session || running || looked.current === session) return
    looked.current = session
    const r = remembered(session)
    if (!r || r.slug !== game.slug) return
    readOrder(r.id).then((o) => {
      const l = live.current
      if (!isLocked(o) && o.status !== 'opened' && o.status !== 'refunded') return forgetOrder(r.id)
      if (l.open || l.running || l.session !== session) return
      setOpen({ spot: l.spots.find((s) => s.id === r.spotId) ?? { id: r.spotId, pack: '', place: 'menu', title: 'Your card pack', line: '' }, asked: false, resume: r.id })
    }, () => { /* the next pack spot they open asks again */ })
  }, [session, running, game.slug])

  return { open, ask, close, first }
}
