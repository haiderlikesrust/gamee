import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import { STEPS, type CandlesAnswer, type Step } from '@/lib/candles'
import { api, errorText } from '@/lib/client'
import { serverNow } from '@/lib/clock'
import { choicesNow } from './choices'
import { bestStep, fromAnswer, nearestStep, newer, older, type Series } from './series'

// Two charts of one coin on a page share one of these per step, so nothing is asked for twice.

const EVERY = 5000
const LONGEST = 40_000
/** An answer that takes longer than this is late, and the page says so. */
const LATE = 7000
const GIVE_UP = 20_000

export interface Held {
  series?: Series
  /** The last question got no answer, or a wrong one. What is there stays. */
  error?: string
  /** The answer is taking long. */
  late: boolean
  loadingOlder: boolean
  /** When the newest part arrived. */
  at: number
}

const NOTHING: Held = { late: false, loadingOlder: false, at: 0 }
/** Who else wants to know when a chart hears something new, or is opened or closed. */
const watching = new Set<() => void>()
const watch = (f: () => void) => { watching.add(f); return () => { watching.delete(f) } }
const tell = () => watching.forEach((f) => f())

class Store {
  held: Held = NOTHING
  readonly listeners = new Set<() => void>()
  private timer: ReturnType<typeof setTimeout> | undefined
  private asking = false
  private again = false
  private misses = 0
  private olderAfter = 0

  constructor(private readonly path: string) {}

  private set(part: Partial<Held>) { this.held = { ...this.held, ...part }; this.listeners.forEach((f) => f()); tell() }

  listen(f: () => void) {
    this.listeners.add(f)
    if (this.listeners.size === 1) {
      document.addEventListener('visibilitychange', this.wake)
      void this.ask()
      tell()
    }
    return () => {
      this.listeners.delete(f)
      if (this.listeners.size) return
      clearTimeout(this.timer)
      document.removeEventListener('visibilitychange', this.wake)
      tell()
    }
  }
  private wake = () => { if (document.visibilityState === 'visible') void this.ask() }

  /** Asks for the newest part. While one question is out, the next one waits for it. */
  ask = async () => {
    if (this.asking) { this.again = true; return }
    this.asking = true
    this.again = false
    clearTimeout(this.timer)
    const late = setTimeout(() => this.set({ late: true }), LATE)
    try {
      const answer = await api<CandlesAnswer>(this.path, { signal: AbortSignal.timeout(GIVE_UP) })
      this.misses = 0
      this.set({ series: newer(this.held.series, fromAnswer(answer)), error: undefined, late: false, at: Date.now() })
    } catch (e) {
      this.misses++
      this.set({ error: errorText(e), late: false })
    } finally {
      clearTimeout(late)
      this.asking = false
    }
    if (!this.listeners.size) return
    this.timer = setTimeout(() => { if (document.visibilityState === 'visible') void this.ask() }, this.again ? 300 : Math.min(LONGEST, EVERY * 2 ** Math.min(3, this.misses)))
  }

  older = async () => {
    const { series, loadingOlder } = this.held
    if (!series?.more || loadingOlder || Date.now() < this.olderAfter) return
    this.set({ loadingOlder: true })
    try {
      const page = await api<CandlesAnswer>(`${this.path}&before=${series.candles[0]?.[0] ?? series.live[0]}`, { signal: AbortSignal.timeout(GIVE_UP) })
      if (!Array.isArray(page?.candles)) throw new Error()
      this.set({ series: older(this.held.series ?? series, page), loadingOlder: false })
    } catch {
      // Somebody who is still dragging asks again by it.
      this.olderAfter = Date.now() + 3000
      this.set({ loadingOlder: false })
    }
  }
}

const stores = new Map<string, Store>()
const pathOf = (mint: string, step: Step) => `/api/games/${mint}/candles?step=${step}`
function storeOf(path: string): Store {
  let s = stores.get(path)
  if (!s) stores.set(path, s = new Store(path))
  return s
}

/** The candles of a coin, kept current while the page is looked at. */
export function useCandles(mint: string, step: Step) {
  const store = typeof window === 'undefined' ? null : storeOf(pathOf(mint, step))
  const held = useSyncExternalStore(useCallback((f: () => void) => store?.listen(f) ?? (() => {}), [store]), () => store?.held ?? NOTHING, () => NOTHING)
  return { ...held, older: store?.older, again: store?.ask }
}

/** The chart of a coin that heard the newest, one on the page before any other. */
function newest(mint: string): Store | null {
  let best: Store | null = null
  for (const [path, s] of stores) {
    if (!s.held.series || !path.startsWith(`/api/games/${mint}/candles`)) continue
    const [mine, other] = [Number(s.listeners.size > 0), Number((best?.listeners.size ?? 0) > 0)]
    if (!best || mine > other || (mine === other && s.held.at > best.held.at)) best = s
  }
  return best
}

/**
 * The market cap of a coin in dollars, for the words around its chart. The page and the chart ask at different times, so
 * while a chart is open both say its number, and afterwards the one that was heard last. game: what the page knows.
 */
export function useMarketCap(game: { mint: string; marketCapUsd: number }): number {
  const { mint } = game
  const heard = useMemo(() => Date.now(), [game])
  // Below zero while no chart is open.
  const at = useSyncExternalStore(watch, () => { const s = newest(mint); return s ? (s.listeners.size ? s.held.at : -s.held.at) : 0 }, () => 0)
  const live = at > 0 || -at > heard ? newest(mint)?.held.series?.live : undefined
  return live && live[5] > 0 ? live[4] * live[5] : game.marketCapUsd
}

/** The pointer or the finger is on the way to the chart, so its candles are asked for already. */
export function fetchAhead(mint: string, launchedAt: number) {
  const { step } = choicesNow()
  const s = storeOf(pathOf(mint, step ? nearestStep(step, STEPS) : bestStep(serverNow() - launchedAt)))
  if (!s.listeners.size && Date.now() - s.held.at > EVERY) void s.ask()
}

/** Somebody on this page has just traded, so the charts of that coin look at once. */
export function lookAgain(mint: string) {
  for (const [path, s] of stores) if (path.startsWith(`/api/games/${mint}/candles`) && s.listeners.size) void s.ask()
}

/** Only the last few coins are kept, for somebody who opens many of them. */
export function useTidy(mint: string) {
  useEffect(() => () => {
    if (stores.size <= 24) return
    for (const [path, s] of stores) if (!s.listeners.size && !path.includes(mint)) stores.delete(path)
  }, [mint])
}
