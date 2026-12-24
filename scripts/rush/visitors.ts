import { readFileSync, writeFileSync } from 'node:fs'
import { newVisit } from '../../src/lib/fair-wire'
import { addressOf, ask, askJson, Book, signIn, wait, type Site } from './ask'

// People who look at pages, and people who play alone.
//
// What one page asks for is not written down here, because it changes all the time. A real browser opens each page once and
// stays for a while. Then the crowd does the same thing again: first everything a new visitor loads, and after that what an
// open page goes on asking for, over and over, for as long as the test lasts.

interface Asked { at: number; path: string; method: string; headers: Record<string, string>; body?: string; as: string }
export interface Visit { page: string; first: Asked[]; again: Asked[] }

/** The browser is watched for so long. What it asks for after CALM is what an open page keeps asking for. */
const WATCHED = 42_000, CALM = 12_000
const HEADERS = ['accept', 'content-type', 'rsc', 'next-router-prefetch', 'next-router-segment-prefetch', 'next-router-state-tree', 'next-url', 'sec-fetch-dest', 'range']

const kindOf = (path: string, h: Record<string, string>, method: string) =>
  method !== 'GET' ? 'questions that write' : h.rsc ? 'pages, read ahead' : /^\/_next\/static\//.test(path) ? 'scripts and styles' : /^\/(engine|game-assets)\//.test(path) ? 'engine and its files'
    : /^\/(_next\/image|covers|uploads|brand)|^\/api\/(pwa|play\/[^/]+\/\d+\/screenshot)|^\/(icon|apple-icon)|opengraph-image/.test(path) ? 'pictures' : path.startsWith('/api/play/') ? 'game files' : path.startsWith('/api/') ? 'questions' : 'pages'

/** Opens each page once in a real browser. Needs Chrome, or: npx playwright-core install chromium. */
export async function record(site: Site, pages: string[]): Promise<Visit[]> {
  const { chromium } = await import('playwright-core')
  const args = ['--mute-audio', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])]
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args }).catch(() => chromium.launch({ headless: true, args }))
  try {
    return await Promise.all(pages.map(async (page): Promise<Visit> => {
      const context = await browser.newContext({ viewport: { width: 1280, height: 720 } }), all: Asked[] = []
      // On Windows a mouse lock in a hidden browser grabs the real mouse of the person at the computer.
      await context.addInitScript(() => { Element.prototype.requestPointerLock = () => Promise.reject(new Error('Off in tests')) })
      const tab = await context.newPage(), began = Date.now()
      tab.on('request', (r) => {
        const url = new URL(r.url())
        if (url.origin !== site.at.origin) return
        const h = r.headers(), path = url.pathname + url.search
        all.push({ at: Date.now() - began, path, method: r.method(), headers: Object.fromEntries(HEADERS.flatMap((n) => (h[n] ? [[n, h[n]!]] : []))), ...(r.postData() && { body: r.postData()! }), as: kindOf(path, h, r.method()) })
      })
      await tab.goto(new URL(page, site.at).href, { waitUntil: 'load' })
      await wait(Math.max(0, WATCHED - (Date.now() - began)))
      await context.close()
      const again = all.filter((a) => a.at >= CALM && a.at < WATCHED).map((a) => ({ ...a, at: a.at - CALM }))
      return { page, first: all.filter((a) => a.at < CALM), again }
    }))
  } finally {
    await browser.close()
  }
}
export const keep = (file: string, visits: Visit[]) => writeFileSync(file, JSON.stringify(visits))
export const kept = (file: string) => JSON.parse(readFileSync(file, 'utf8')) as Visit[]

export const weightOf = (v: Visit) => `${v.page.slice(0, 40)}: ${v.first.length} questions at first, then ${(v.again.length / ((WATCHED - CALM) / 1000)).toFixed(2)} a second`

/** One visitor who opens this page and leaves it open. */
async function visitor(site: Site, v: Visit, i: number, until: number, book: Book) {
  const from = addressOf(site, i), began = Date.now(), open: Promise<unknown>[] = []
  const all = async (list: Asked[], start: number) => {
    for (const a of list) {
      const left = start + a.at - Date.now()
      if (start + a.at > until) return
      if (left > 3) await wait(left)
      open.push(ask(site, a.path, { as: a.as, method: a.method, headers: a.headers, body: a.body, from }, book))
      if (open.length > 200) await Promise.all(open.splice(0))
    }
  }
  await all(v.first, began)
  for (let round = 0; Date.now() < until; round++) {
    const start = began + CALM + round * (WATCHED - CALM)
    if (v.again.length) await all(v.again, start)
    const left = Math.min(until, start + WATCHED - CALM) - Date.now()
    if (left > 0) await wait(left)
  }
  await Promise.all(open)
}

/** So many people, each on one of the pages. They come within `ramp` ms. */
export async function crowd(site: Site, visits: Visit[], weights: number[], people: number, ramp: number, until: number, book: Book, first = 0) {
  const sum = weights.reduce((a, b) => a + b, 0)
  /** Not by chance: every page gets its part, also with few people. */
  const pageOf = (i: number) => { let x = ((i * 0.618034) % 1) * sum; return visits[Math.max(0, weights.findIndex((w) => (x -= w) < 0))]! }
  await Promise.all(Array.from({ length: people }, async (_, i) => { await wait((i / people) * ramp); await visitor(site, pageOf(i), first + i, until, book) }))
}

/** Somebody with a wallet who plays one run after the other, with everything a page sends while somebody plays. */
export async function player(site: Site, game: string, i: number, until: number, book: Book) {
  const from = addressOf(site, i), me = await signIn(site, `player-${i}`, from, book)
  if (!me) return
  const say = <T>(what: string, data?: unknown, as = 'playing') => askJson<T>(site, `/api/games/${game}/${what}`, { as, from, cookie: me.cookie, data }, book)
  const { data: s } = await say<{ sessionId?: string; fair?: boolean }>('session', {}, 'opening the game')
  if (!s?.sessionId) return
  const { sessionId } = s, visit = newVisit()
  for (let nth = 1; Date.now() < until - 8000; nth++) {
    const { data: got } = s.fair ? await say<{ seed?: number }>('run', { action: 'seed', sessionId, visit, nth }) : { data: null }
    const seed = got?.seed ?? 1
    const { data: r } = await say<{ runId?: string }>('run', { action: 'start', sessionId, visit, nth, seed })
    if (!r?.runId) return
    const began = Date.now(), lasts = Math.min(45_000 + ((i * 7919) % 45_000), until - began - 2000)
    let n = 0, steps = 0
    while (Date.now() - began < lasts) {
      await wait(Math.min(20_000, Math.max(200, lasts - (Date.now() - began))))
      const t = Date.now() - began
      steps = Math.floor((t * 60) / 1000)
      if (got?.seed) await say('seal', { sessionId, seed, n: ++n, t, steps, sum: 'a'.repeat(64), why: 'time' })
    }
    await say('run', { action: 'end', sessionId, runId: r.runId, score: Math.floor(lasts / 1000), played: { acts: 200, minutes: 1, of: 1 } })
    await wait(3000)
  }
}
