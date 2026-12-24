import type { IncomingHttpHeaders } from 'node:http'
import { gunzipSync } from 'node:zlib'
import { TIME_HEADER } from '../src/lib/clock'
import { readShare, SESSION_COOKIE, SHARE_HEADER } from '../src/lib/share'

// Copies of answers that are the same for many people. Two kinds of answers may be kept:
//  - "public, max-age=..." is a file, like a logo or the code of a game. Everybody gets the copy.
//  - x-ploot-share is a page or a list that looks the same to everybody who is not signed in, see src/lib/share.ts.
// Who asks while a copy is being made waits for that one. So a thousand people who open one page are one question.

export interface Copy { status: number; headers: Record<string, string | string[]>; body: Buffer; /** What it answers, see keyOf(). */ key: string; made: number; /** Until then it is as good as new. */ fresh: number; /** Only for people who are not signed in. */ strangers: boolean }

/** A picture of a coin that was taken off the site must be gone soon, whatever its headers say. */
const FILE_MOST = 60_000
/** After it is no longer new it is handed out for so long while the next one is made. */
const MEANWHILE = 8000
/** And for so long when no new one can be made, because the site starts again or is overrun. Old numbers are better than no page. */
const IN_NEED = 10 * 60_000
/** Of a path that never had one to share it is remembered for so long, so that nobody waits for it again. */
const NOT_SHARED = 60_000

/** What else than the address makes a difference. Next answers a browser that reads ahead in another way than one that opens the page. */
export const DIFFER = ['rsc', 'next-router-state-tree', 'next-router-prefetch', 'next-router-segment-prefetch', 'next-url'] as const
/** An answer that says it hangs on anything else is only for the one who asked. */
const KNOWN = new Set<string>(['', 'accept-encoding', ...DIFFER])
const DROPPED = new Set(['connection', 'keep-alive', 'transfer-encoding', 'content-length', 'date', SHARE_HEADER])

const cookieOf = (cookie: string | undefined, name: string) => (cookie ?? '').split(';').map((c) => c.trim()).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1) ?? null
export const readsGzip = (h: IncomingHttpHeaders) => /\bgzip\b/.test(String(h['accept-encoding'] ?? ''))
export const signedIn = (h: IncomingHttpHeaders) => cookieOf(h.cookie, SESSION_COOKIE) !== null

export interface Asked { method?: string; url: string; headers: IncomingHttpHeaders }

export function createShared({ most = 96 * 2 ** 20, now = Date.now }: { most?: number; now?: () => number } = {}) {
  const copies = new Map<string, Copy>(), coming = new Map<string, Promise<Copy | null>>(), cookies = new Map<string, string>()
  /** Until when a path is known to have nothing to share. */
  const alone = new Map<string, number>()
  let bytes = 0

  const pathOf = (url: string) => url.split('?', 1)[0]!
  /** null: this question is nobody else's. */
  function keyOf({ method, url, headers }: Asked): string | null {
    if (method !== 'GET' || headers.range || headers.authorization) return null
    const at = pathOf(url), cookie = cookies.get(at)
    // Pictures are made in the kind that a browser takes.
    return [url, headers.host ?? '', ...DIFFER.map((h) => headers[h] ?? ''), at === '/_next/image' ? headers.accept ?? '' : '', cookie ? cookieOf(headers.cookie, cookie) ?? '' : ''].join('\n')
  }
  const drop = (key: string) => { const c = copies.get(key); if (c) { copies.delete(key); bytes -= c.body.length } }

  return {
    keyOf,
    get size() { return { copies: copies.size, bytes } },
    /** The copy for this person, and whether it has to be made anew. */
    find(key: string, headers: IncomingHttpHeaders): { copy: Copy; old: boolean } | null {
      const c = copies.get(key)
      if (!c || (c.strangers && signedIn(headers))) return null
      const age = now() - c.fresh
      if (age > (c.strangers ? MEANWHILE : 0)) return null
      copies.delete(key); copies.set(key, c)
      return { copy: c, old: age > 0 }
    },
    /** When nothing better can be had. */
    inNeed(key: string | null, headers: IncomingHttpHeaders): Copy | null {
      const c = key === null ? undefined : copies.get(key)
      return c && !(c.strangers && signedIn(headers)) && now() - c.fresh < IN_NEED ? c : null
    },
    /** Somebody makes this copy right now. */
    coming: (key: string) => coming.get(key),
    /** Whether it is worth waiting for somebody else's answer. Not known yet counts as yes. */
    maybe: (url: string, headers: IncomingHttpHeaders) => !signedIn(headers) && (alone.get(pathOf(url)) ?? 0) < now(),
    /** Told before the question goes out. Say with the result what came of it, null for nothing that others could have. */
    begin(key: string): (c: Copy | null) => void {
      let done!: (c: Copy | null) => void
      const p = new Promise<Copy | null>((ok) => { done = ok })
      coming.set(key, p)
      return (c) => { if (coming.get(key) === p) coming.delete(key); done(c) }
    },
    /** It is not there any more, or it moved. */
    forget: drop,
    /** Looks at the head of an answer. null: only for whoever asked. */
    judge(url: string, status: number, headers: IncomingHttpHeaders): { ms: number; strangers: boolean } | null {
      const at = pathOf(url), shared = readShare(headers[SHARE_HEADER] as string | undefined), age = Number(/\bpublic\b.*\bmax-age=(\d+)/.exec(headers['cache-control'] ?? '')?.[1] ?? 0) * 1000
      const other = String(headers.vary ?? '').toLowerCase().split(',').some((v) => !KNOWN.has(v.trim()) && !(v.trim() === 'accept' && at === '/_next/image'))
      if (status !== 200 || headers['set-cookie'] || other || (!shared && !age)) {
        // An error now says nothing about the next answer, and neither does the answer to somebody who plays right now.
        if (status === 200 && alone.get(at) !== 0) { alone.set(at, now() + NOT_SHARED); if (alone.size > 5000) alone.delete(alone.keys().next().value!) }
        return null
      }
      alone.set(at, 0)
      if (shared?.cookie) { cookies.set(at, shared.cookie); if (cookies.size > 1000) cookies.delete(cookies.keys().next().value!) }
      return shared ? { ms: shared.ms, strangers: true } : { ms: Math.min(age, FILE_MOST), strangers: false }
    },
    keep(asked: Asked, status: number, headers: IncomingHttpHeaders, body: Buffer, { ms, strangers }: { ms: number; strangers: boolean }): Copy {
      const kept = Object.fromEntries(Object.entries(headers).filter(([k, v]) => v !== undefined && !DROPPED.has(k))) as Copy['headers']
      // Once more, because only now it is known which cookie counts.
      const key = keyOf(asked)!, copy: Copy = { status, headers: kept, body, key, made: now(), fresh: now() + ms, strangers }
      if (body.length > most / 4) return copy
      drop(key)
      for (const [k] of copies) { if (bytes + body.length <= most) break; drop(k) }
      copies.set(key, copy)
      bytes += body.length
      return copy
    },
  }
}
export type Shared = ReturnType<typeof createShared>

/** The head and body for one person. What is packed and he cannot read is unpacked for him. */
export function handOut(c: Copy, headers: IncomingHttpHeaders, now = Date.now()): { status: number; headers: Record<string, string | string[] | number>; body: Buffer | null } {
  const head: Record<string, string | string[] | number> = { ...c.headers }
  // Countdowns go by this, and a copy is some seconds old.
  if (head[TIME_HEADER]) head[TIME_HEADER] = String(now)
  if (!c.strangers) head.age = Math.floor((now - c.made) / 1000)
  const tag = c.headers.etag
  if (typeof tag === 'string' && String(headers['if-none-match'] ?? '').replace(/W\//g, '').split(/,\s*/).includes(tag.replace(/^W\//, ''))) return { status: 304, headers: head, body: null }
  let body = c.body
  if (head['content-encoding'] === 'gzip' && !readsGzip(headers)) { body = gunzipSync(body); delete head['content-encoding'] }
  head['content-length'] = body.length
  return { status: c.status, headers: head, body }
}
