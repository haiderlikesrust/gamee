'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { hearClock, serverNow } from './clock'
import { COIN_DECIMALS, QUOTE_DECIMALS, type PublicConfig } from './types'

// ---- Requests -------------------------------------------------------------

/** What api() throws. `message` is the server's own sentence and is safe to show as is. */
export class ApiFailure extends Error {
  readonly status: number
  readonly code?: string
  constructor(message: string, status: number, code?: string) {
    super(message)
    this.name = 'ApiFailure'
    this.status = status
    this.code = code
  }
}

const OFFLINE = 'Could not reach Ploot. Check your connection and try again.'

type ApiInit = Omit<RequestInit, 'body'> & { body?: unknown }

/** Objects are sent as JSON. FormData, files and strings are sent as they are. */
export async function api<T>(path: string, init: ApiInit = {}): Promise<T> {
  const { body, headers, method, ...rest } = init
  const form = body instanceof FormData || body instanceof Blob
  const sent = new Headers(headers)
  if (body !== undefined && !form && !sent.has('content-type')) sent.set('content-type', 'application/json')
  let res: Response
  const asked = Date.now()
  try {
    res = await fetch(path, {
      ...rest,
      method: method ?? (body === undefined ? 'GET' : 'POST'),
      credentials: 'same-origin',
      headers: sent,
      body: body === undefined ? undefined : form || typeof body === 'string' ? (body as BodyInit) : JSON.stringify(body),
    })
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e
    throw new ApiFailure(OFFLINE, 0, 'offline')
  }
  hearClock(res.headers, asked, Date.now())
  const text = await res.text()
  let data: unknown
  try {
    data = text ? JSON.parse(text) : undefined
  } catch {
    throw new ApiFailure(`Ploot returned something unexpected (${res.status}). Try again in a moment.`, res.status, 'bad_response')
  }
  if (!res.ok) {
    const e = data as { error?: unknown; code?: string } | undefined
    throw new ApiFailure(typeof e?.error === 'string' ? e.error : `Something went wrong (${res.status}). Try again in a moment.`, res.status, e?.code)
  }
  return data as T
}

const cache = new Map<string, unknown>()
const inflight = new Map<string, Promise<unknown>>()

/** One request at a time per path, however many components ask for it. */
function load(path: string): Promise<unknown> {
  const running = inflight.get(path)
  if (running) return running
  const request = api<unknown>(path)
    .then((data) => {
      cache.set(path, data)
      return data
    })
    .finally(() => inflight.delete(path))
  inflight.set(path, request)
  return request
}

export interface ApiState<T> {
  data: T | undefined
  /** Set when the last request failed. Old data stays in `data` while a refresh is failing. */
  error: ApiFailure | undefined
  loading: boolean
  refresh: () => Promise<void>
}

/**
 * GET with a shared cache and optional polling (`every`, in ms). Polling stops while the
 * tab is hidden and catches up when it returns. Pass null to wait.
 */
export function useApi<T>(path: string | null, { every, initial }: { every?: number; initial?: T } = {}): ApiState<T> {
  const [state, setState] = useState<{ path: string | null; data?: T; error?: ApiFailure }>({ path, data: initial })
  const live = useRef(path)

  const refresh = useCallback(async () => {
    if (!path) return
    try {
      const data = (await load(path)) as T
      if (live.current === path) setState({ path, data })
    } catch (e) {
      const error = e instanceof ApiFailure ? e : new ApiFailure(e instanceof Error ? e.message : OFFLINE, 0)
      if (live.current === path) setState((s) => ({ path, data: s.path === path ? s.data : (cache.get(path) as T | undefined), error }))
    }
  }, [path])

  useEffect(() => {
    live.current = path
    if (!path) return
    if (cache.has(path)) setState({ path, data: cache.get(path) as T })
    void refresh()
    const wake = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    const timer = every ? setInterval(wake, every) : undefined
    if (every) document.addEventListener('visibilitychange', wake)
    return () => {
      live.current = null
      clearInterval(timer)
      document.removeEventListener('visibilitychange', wake)
    }
  }, [path, every, refresh])

  const current = state.path === path
  const data = current ? state.data : undefined
  const error = current ? state.error : undefined
  return { data, error, loading: path !== null && data === undefined && error === undefined, refresh }
}

export const useConfig = () => useApi<PublicConfig>('/api/config')

/** The page of a coin and its game. `mint` is the address of the coin. */
export const gamePath = (mint: string) => `/g/${mint}`
/** The game alone in the whole window. Link to it with a plain <a>: browsers read the game's app manifest on a full page load. */
export const playPath = (mint: string) => `/play/${mint}`

// ---- Formatting -----------------------------------------------------------

const format = (options: Intl.NumberFormatOptions) => new Intl.NumberFormat('en-US', options)
const whole = format({ maximumFractionDigits: 0 })
const cents = format({ minimumFractionDigits: 2, maximumFractionDigits: 2 })
const small = format({ maximumSignificantDigits: 3 })
const short1 = format({ notation: 'compact', maximumFractionDigits: 1 })
const short2 = format({ notation: 'compact', maximumFractionDigits: 2 })

/** Dollars, not micros: $2,000 / $12.50 / $0.0042 / $1.25M */
export function usd(value: number | null | undefined): string {
  if (!value || !Number.isFinite(value)) return '$0'
  const a = Math.abs(value)
  const text = a >= 1_000_000 ? short2.format(a) : a >= 1000 ? whole.format(a) : a >= 0.1 ? cents.format(a) : small.format(a)
  return `${value < 0 ? '-' : ''}$${text}`
}

/** What can be spent of a sum. Never rounded up, because the rest is not there. */
export const wholeCents = (value: number) => Math.max(0, Math.floor(value * 100) / 100)

/** 950 / 12.5K / 3.4M */
export const compact = (value: number): string => (Math.abs(value) < 1000 ? whole.format(value) : short1.format(value))

function units(value: bigint, decimals: number, show: number): string {
  const a = value < 0n ? -value : value
  const base = 10n ** BigInt(decimals)
  const int = a / base
  const frac = (a % base).toString().padStart(decimals, '0')
  // Large amounts do not need decimals. Tiny ones need more than usual or they read as zero.
  const keep = int >= 1000n ? 0 : int > 0n ? show : Math.max(show, frac.search(/[1-9]/) + 2)
  const tail = frac.slice(0, keep).replace(/0+$/, '')
  return `${value < 0n ? '-' : ''}${whole.format(int)}${tail ? `.${tail}` : ''}`
}

/**
 * Coin amounts. Strings and bigints are base units, as the API sends balances and quotes.
 * Numbers are whole coins, as the economy and PlayerState use them.
 */
export function coins(amount: string | bigint | number): string {
  if (typeof amount === 'number') return amount !== 0 && Math.abs(amount) < 1 ? small.format(amount) : whole.format(Math.floor(amount))
  return units(BigInt(amount), COIN_DECIMALS, 2)
}

/** Lamports as a readable SOL amount, without the unit. */
export const sol = (lamports: string | bigint): string => units(BigInt(lamports), QUOTE_DECIMALS, 4)

/** Typed text to base units. Null when it is not a plain positive number that fits. */
export function parseUnits(text: string, decimals: number): bigint | null {
  const m = /^(\d*)(?:\.(\d*))?$/.exec(text.trim().replace(/,/g, ''))
  if (!m) return null
  const int = m[1] ?? ''
  const frac = m[2] ?? ''
  if ((!int && !frac) || frac.length > decimals) return null
  return BigInt(int || '0') * 10n ** BigInt(decimals) + BigInt(frac.padEnd(decimals, '0') || '0')
}

export const shortAddress = (address: string): string => (address.length <= 10 ? address : `${address.slice(0, 4)}…${address.slice(-4)}`)

/** Milliseconds in, "4 min ago" out. */
export function ago(ts: number, now = serverNow()): string {
  const s = Math.max(0, Math.round((now - ts) / 1000))
  if (s < 45) return 'just now'
  if (s < 5400) return `${Math.max(1, Math.round(s / 60))} min ago`
  if (s < 129_600) return `${Math.round(s / 3600)} h ago`
  return `${Math.round(s / 86_400)} d ago`
}

export const errorText = (e: unknown): string => (e instanceof Error && e.message ? e.message : 'Something went wrong. Try again in a moment.')
