'use client'

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { BRIDGE_VERSION, parseGameMessage, type HostToGame } from '@/lib/bridge'
import { ownSeed } from '@/lib/fair-wire'
import { NO_COIN, signsOf } from '@/lib/signs'
import { buy, earned, firstPurse, gameRules, playerOf, PRACTICE, use, type Purse, type TryGame } from '@/lib/try'
import { NO_ENGINE, useMuted } from '../game/game-host'
import { keepPicture, keptPictures } from '../game/picture-memory'
import { useSigns } from '../game/sign-wire'

// The page side of src/lib/bridge.ts for a game without a coin. Everything a real game page asks the server for is
// answered here, so nothing is sent, signed or saved. The game is still only believed as far as game-host.tsx would.

export type Phase = 'loading' | 'slow' | 'ready' | 'broken' | 'missing'
export interface Result { score: number; earned: number }

const SLOW_MS = 20_000

/** What it needs of a game. The studio plays versions of a real coin with it, where nothing counts. Without a coin the signs say "Your coin". */
export type TryIn = Pick<TryGame, 'items' | 'tiers' | 'rules' | 'setup'> & { coin?: Parameters<typeof signsOf>[0] & { logo: string } }

export function useTry(game: TryIn, frame: RefObject<HTMLIFrameElement | null>, { paused, onCoins, onBoard, onRun }: { /** A run begins or is over. */ onRun?: (on: boolean) => void; paused: boolean; /** The game asks for more coins. */ onCoins: () => void; /** The game asks for the leaderboard. */ onBoard: () => void }) {
  const [muted, setMuted] = useMuted()
  const [phase, setPhase] = useState<Phase>('loading')
  /** How far the game is with loading, 0 to 1. null: it has not said so. */
  const [share, setShare] = useState<number | null>(null)
  const [load, setLoad] = useState(0)
  const [running, setRunning] = useState(false)
  const [last, setLast] = useState<Result | null>(null)
  const [purse, setPurse] = useState<Purse>(() => firstPurse(game.tiers))

  const live = useRef({ purse, muted, running, onCoins, onBoard, onRun })
  useEffect(() => { live.current = { purse, muted, running, onCoins, onBoard, onRun } })

  // The frame has an opaque origin, so there is no origin to name. frame-src 'self' keeps anything else out of it.
  const post = useCallback((m: HostToGame) => frame.current?.contentWindow?.postMessage(m, '*'), [frame])

  const signs = useSigns(game.coin ? signsOf(game.coin) : NO_COIN, game.coin?.logo ?? null, post)

  /** Changes the purse and tells the game at once. */
  const change = useCallback((next: Purse) => {
    live.current.purse = next
    setPurse(next)
    post({ t: 'player', player: playerOf(next, game.tiers) })
  }, [post, game.tiers])

  useEffect(() => {
    if (phase !== 'loading') return
    const t = setTimeout(() => setPhase('slow'), SLOW_MS)
    return () => clearTimeout(t)
  }, [phase, load])

  const reload = useCallback(() => { setPhase('loading'); setShare(null); setRunning(false); setLoad((n) => n + 1) }, [])

  /** The sound setting the game already has, so its own button is never answered with an echo. */
  const told = useRef(muted)
  /** How often each rule came true in this run, and what they gave. */
  const run = useRef({ times: {} as Record<string, number>, earned: 0 })
  useEffect(() => {
    const listen = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return
      const m = parseGameMessage(e.data)
      if (!m) return
      const s = live.current
      const focused = document.activeElement === frame.current
      switch (m.t) {
        case 'hello':
          post({ t: 'setup', ...(game.setup ?? { dials: {}, look: {}, minutes: 0 }), signs: signs(), picture: keptPictures() })
          break
        case 'picture':
          keepPicture(m.real, m)
          break
        case 'loading':
          setShare(m.share)
          break
        case 'ready':
          told.current = s.muted
          setPhase('ready')
          // Not "practice": to a game that word means that there is no wallet, and its shop would ask for one.
          post({ t: 'init', v: BRIDGE_VERSION, symbol: PRACTICE, player: playerOf(s.purse, game.tiers), items: game.items, tiers: game.tiers, muted: s.muted, practice: false, spots: [], rules: gameRules(game.rules) })
          break
        // Nothing can be won here, so nobody has to be asked where chance starts.
        case 'play':
          post({ t: 'seed', seed: ownSeed() })
          break
        case 'runStart':
          run.current = { times: {}, earned: 0 }
          setRunning(true)
          s.onRun?.(true)
          break
        case 'runEnd':
          if (!s.running) break
          setRunning(false)
          s.onRun?.(false)
          setLast({ score: m.score, earned: run.current.earned })
          break
        case 'rule': {
          const times = run.current.times[m.ruleId] = (run.current.times[m.ruleId] ?? 0) + 1
          const coins = s.running ? earned(game.rules, m.ruleId, times) : 0
          if (!coins) break
          run.current.earned += coins
          change({ ...s.purse, balance: s.purse.balance + coins })
          post({ t: 'given', ruleId: m.ruleId, text: `You earned ${coins.toLocaleString('en-US')} ${PRACTICE}` })
          break
        }
        case 'buy': {
          const r = focused ? buy(s.purse, m.itemId, game) : { no: 'Click the game, then try again.' }
          if ('purse' in r) change(r.purse)
          post({ t: 'purchase', requestId: m.requestId, ok: 'purse' in r, reason: 'no' in r ? r.no : undefined })
          break
        }
        case 'use':
          change(use(s.purse, m.itemId, game.items))
          break
        case 'muted':
          if (!focused) break
          told.current = m.muted
          setMuted(m.muted)
          break
        case 'open':
          if (focused) (m.what === 'trade' ? s.onCoins : s.onBoard)()
          break
        case 'error':
          if (m.phase === 'load' || m.phase === 'setup') setPhase(NO_ENGINE.test(m.message) ? 'missing' : 'broken')
          break
      }
    }
    window.addEventListener('message', listen)
    return () => window.removeEventListener('message', listen)
  }, [frame, game, post, change, setMuted, signs])

  useEffect(() => {
    if (phase !== 'ready' || told.current === muted) return
    told.current = muted
    post({ t: 'mute', muted })
    // The game draws its menu again when the player changes. Without that its own speaker keeps showing the old setting.
    post({ t: 'player', player: playerOf(live.current.purse, game.tiers) })
  }, [phase, muted, post, game.tiers])

  const halted = useRef(false)
  useEffect(() => {
    if (phase !== 'ready') { halted.current = false; return }
    if (halted.current === paused) return
    halted.current = paused
    post({ t: paused ? 'pause' : 'resume' })
    // Between two runs a sheet has given the focus back to the button that opened it, and there it stays.
    if (!paused && (running || document.activeElement === document.body)) frame.current?.focus({ preventScroll: true })
  }, [phase, paused, running, post, frame])
  useEffect(() => { if (phase === 'ready') frame.current?.focus() }, [phase, frame])

  return { phase, share, load, reload, running, last, purse, setPurse: change, muted, setMuted }
}
