import { randomBytes } from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { chromium, type Browser, type BrowserContext, type BrowserContextOptions, type CDPSession, type Page } from 'playwright-core'
import { ENGINE_FILES, TESTER_ENGINE, type GameLook, type Manifest } from '../../types'
import { childEnv } from '../env'
import type { PageFiles } from '../play'
import { watchAppetite } from './appetite'
import { readManifest } from './policy'
import { Pulse, stepBack, systemOf } from './pulse'
import { CONNECTIONS, gameCsp, SANDBOX } from './shell'
import { browserReason, browsersAtOnce, noteBrowser } from './browser-state'
import type { About } from './parcel'
import { createPlaces, PlaceGone, type Spot } from './places'
import { lend, lookAtTesters, TesterAway, testers, type LentSays, type Tester } from './testers'
import { noteTime } from './times'
import { WATCH } from './watch'

// Opens a build in a real browser, with the same page, policy and sandbox as
// production and no way out to the network. What happens in it is up to
// playtest.ts, cover.ts and again.ts.

/** The machine cannot run playtests at all. Says nothing about the game. */
export class PlaytestUnavailable extends Error { override name = 'PlaytestUnavailable' }
/** A test began and could not be finished, because this machine was too slow or its browser went away. Says nothing about the game either. */
export class TooSlowHere extends PlaytestUnavailable { /** The place in the line where it was played. */ where?: string }
/** The first version of a new coin needed the browser. Whoever hears this does the same again later. */
export class GaveWay extends PlaytestUnavailable {}

// ---- Browser ----------------------------------------------------------------

const ARGS = [
  // Belt and braces with the request filter below: nothing but this machine resolves.
  '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1',
  '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
  '--disable-background-networking',
  '--autoplay-policy=no-user-gesture-required',
  // Servers have no graphics card, so allow drawing in software.
  '--enable-unsafe-swiftshader',
  '--ignore-gpu-blocklist',
  '--mute-audio',
]
const CANDIDATES: { name: string; channel?: string }[] = [{ name: 'Chrome', channel: 'chrome' }, { name: 'Edge', channel: 'msedge' }, { name: 'Chromium' }]
let preferred: (typeof CANDIDATES)[number] | undefined

/** Without a graphics card a page may still be told that it has one, and then every small canvas goes the long way through it. This says so. DRAW_IN_SOFTWARE=1 does it on every machine, to see what a server sees. */
const SOFTWARE_ARGS = ['--disable-gpu']
const SOFTWARE = /swiftshader|llvmpipe|softpipe|basic render/i
/** Whether the processor draws on this machine. Asked once, because the answer costs a start of the browser when it is yes. */
let software: boolean | undefined
/** The processes a browser has right now, so that nothing stays behind when it cannot be closed. Not those that have ended: somebody else may have their numbers by now. */
const processes = new WeakMap<Browser, Set<number>>()

/**
 * The page is untrusted, so the browser's own sandbox stays on.
 * Playwright would otherwise exit the whole worker on Ctrl+C, before jobs are put back.
 */
const options = (channel: string | undefined, more: string[]) => ({ channel, headless: true, chromiumSandbox: true, args: [...ARGS, ...(software || process.env.DRAW_IN_SOFTWARE === '1' ? SOFTWARE_ARGS : []), ...more], env: childEnv(), timeout: 60_000, handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false })

/** Starts one browser and puts it behind the worker. */
async function start(channel: string | undefined, more: string[]): Promise<Browser> {
  const launch = () => chromium.launch(options(channel, more))
  let browser = await launch()
  const meet = async () => {
    const system = await systemOf(browser)
    const { processInfo } = await system.send('SystemInfo.getProcessInfo')
    noteProcesses(browser, processInfo.map((p) => p.id), processInfo.find((p) => p.type === 'browser')?.id)
    if (software !== undefined) return true
    const { gpu } = await system.send('SystemInfo.getInfo')
    software = SOFTWARE.test(String((gpu.auxAttributes as Record<string, unknown> | undefined)?.glRenderer))
    const claims = (gpu.featureStatus ?? {}) as Record<string, unknown>
    return !software || !(claims.gpu_compositing === 'enabled' || claims['2d_canvas'] === 'enabled')
  }
  // None of this is needed for a test, so a browser that does not know these questions is fine too.
  if (!(await meet().catch(() => true))) {
    await shut(browser)
    browser = await launch()
    await meet().catch(() => {})
  }
  return browser
}

const roots = new WeakMap<Browser, number>()
function noteProcesses(browser: Browser, pids: number[], root?: number) {
  const known = processes.get(browser)
  processes.set(browser, new Set(pids))
  if (root) roots.set(browser, root)
  if (known && pids.every((p) => known.has(p))) return
  stepBack(roots.get(browser) ?? 0, pids)
}

/** Closes a browser. One that hangs, for example in a picture without an end, is ended by hand, or it would take the processor for ever. */
async function shut(browser: Browser | undefined) {
  if (!browser) return
  if (await Promise.race([browser.close().then(() => true, () => true), sleep(5000).then(() => false)])) return
  for (const pid of processes.get(browser) ?? []) try { process.kill(pid, 'SIGKILL') } catch { /* It is gone already. */ }
}

async function openBrowser(more: string[] = []): Promise<{ browser: Browser; name: string }> {
  const errors: string[] = []
  for (const c of preferred ? [preferred] : CANDIDATES) {
    try {
      const browser = await start(c.channel, more)
      preferred = c
      noteBrowser(null)
      return { browser, name: `${c.name} ${browser.version()}` }
    } catch (e) {
      errors.push(`${c.name}: ${browserReason(e)}`)
    }
  }
  if (!preferred) noteBrowser(errors.join('; '))
  const wasWorking = preferred
  preferred = undefined
  if (wasWorking) return openBrowser(more)
  throw new PlaytestUnavailable(`No browser could be started for playtests. Install Google Chrome, or run "npx playwright-core install chromium". On Linux do not run the worker as root. (${errors.join('; ')})`)
}

/** Whether the processor draws here, because the browser found no graphics card. */
export async function drawsInSoftware(): Promise<boolean> {
  if (software === undefined) await shut((await openBrowser()).browser)
  return software === true
}

/** For deploy/check-browser.ts. */
export { openBrowser }

/** Throws PlaytestUnavailable when builds could never be tested. Cheap to call often. */
export async function requirePlaytest() {
  requireEngine()
  if (preferred || testers().length) return
  const { browser } = await openBrowser()
  await shut(browser)
}

const publicDir = () => path.resolve(process.cwd(), 'public')
/** The engines with the test player. They lie outside of public/, so the site never gives them away. */
const testerDir = () => path.resolve(process.cwd(), TESTER_ENGINE)
function requireEngine(look: GameLook = 'soft', folder?: string) {
  const missing = (folder ? [folder] : [path.join(publicDir(), 'engine'), testerDir()]).some((f) => !existsSync(path.join(f, 'v1', ENGINE_FILES[look])))
  if (missing) throw new PlaytestUnavailable(`The game engine bundle ${ENGINE_FILES[look]} is missing. Run "npm run engine" once, then restart the worker.`)
}
/** Where a game finds the engine with the test player. The policy of the page only knows /engine/. */
export const TESTER_FILES: PageFiles = { engine: 'engine/test', main: 'test.js' }

// Browsers are heavy. Two at a time matches the builds that a small worker runs. A server without a graphics card is better off with one.
const here: Spot = { name: 'here', get most() { return browsersAtOnce() || (testers().length ? 0 : 1) }, taken: 0 }
/** Test programs first, because this process also pays the prizes. With BROWSERS_AT_ONCE=0 it only tests while none of them answers. */
export const places = createPlaces<Spot | Tester>(() => [...testers(), here])

/** How many tests can run at the same time right now. */
export const browsersNow = () => testers().reduce((n, t) => n + t.most, 0) + here.most
/** For the worker: finds the test programs, and tells whoever waits that there is one more. */
export async function watchTesters() { await lookAtTesters(); places.next() }

/** What a test program does for the worker, see tester/server.ts: opens a build in a browser that somebody else drives. */
export async function openForOthers(dir: string, { game, sharp, args }: About): Promise<Omit<LentSays, 'id'> & { port: number; path: string; close: () => Promise<void> }> {
  const m = readManifest(dir)
  if ('error' in m) throw new Error(m.error)
  requireEngine(m.manifest.look)
  // Finds out which browser there is as well.
  await drawsInSoftware()
  const { server, origin } = await serve(game, dir, m.manifest)
  try {
    const browser = await chromium.launchServer({ ...options(preferred?.channel, [...args, ...sharpness(sharp)]), host: '127.0.0.1', port: 0, wsPath: `/${randomBytes(24).toString('base64url')}` })
    const at = new URL(browser.wsEndpoint())
    return {
      name: preferred?.name ?? 'Chromium', origin, software: software === true, port: Number(at.port), path: at.pathname,
      close: async () => { server.closeAllConnections(); server.close(); await browser.kill().catch(() => {}) },
    }
  } catch (e) { server.closeAllConnections(); server.close(); throw e }
}
// Chrome 159 lays a sandboxed frame out for a smaller screen when the sharpness is only simulated: a cover would show a third less.
const sharpness = (sharp: number) => (sharp === 1 ? [] : [`--force-device-scale-factor=${sharp}`])

// ---- Local server -------------------------------------------------------------

const TYPES: Record<string, string> = {
  '.js': 'text/javascript', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.glb': 'model/gltf-binary', '.hdr': 'application/octet-stream', '.bin': 'application/octet-stream', '.ktx2': 'image/ktx2', '.wasm': 'application/wasm', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.svg': 'image/svg+xml',
}

async function serve(gameId: string, dir: string, manifest: Manifest, engine = path.join(publicDir(), 'engine')) {
  // Loaded on demand: play.ts reaches back to this folder through launch.ts.
  const { gameHtml } = await import('../play')
  const play = `/api/play/${gameId}/test/`
  const nonce = randomBytes(16).toString('base64')
  let origin = ''
  const roots: [string, string][] = [[play, path.resolve(dir)], ['/engine/test/', testerDir()], ['/engine/', engine], ['/game-assets/', path.join(publicDir(), 'game-assets')]]
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x')
    const send = (status: number, type: string, body: string | Buffer, extra: Record<string, string> = {}) =>
      res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Access-Control-Allow-Origin': '*', 'Cross-Origin-Resource-Policy': 'cross-origin', ...extra }).end(body)
    try {
      if (url.pathname === '/') return send(200, 'text/html; charset=utf-8', hostHtml(play), { 'Content-Security-Policy': "frame-src 'self'; frame-ancestors 'self'; object-src 'none'; base-uri 'self'" })
      const files = url.searchParams.has('bot') ? TESTER_FILES : url.searchParams.get('main') === 'test' ? { main: 'test.js' } : {}
      if (url.pathname === `${play}index.html`) return send(200, 'text/html; charset=utf-8', gameHtml(origin, manifest.title, manifest.theme.fog, nonce, manifest.look, true, undefined, undefined, files), { 'Content-Security-Policy': gameCsp(origin, nonce), 'Connection-Allowlist': CONNECTIONS })
      for (const [prefix, root] of roots) {
        if (!url.pathname.startsWith(prefix)) continue
        let file = path.resolve(root, decodeURIComponent(url.pathname.slice(prefix.length)))
        // A version from before that nobody renewed yet has the test player in its main.js.
        if (file === path.resolve(dir, 'test.js') && !existsSync(/* turbopackIgnore: true */ file)) file = path.resolve(dir, 'main.js')
        if (!file.startsWith(root + path.sep) || !statSync(/* turbopackIgnore: true */ file, { throwIfNoEntry: false })?.isFile()) break
        return send(200, TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream', await readFile(/* turbopackIgnore: true */ file))
      }
      send(404, 'text/plain', 'Not found')
    } catch {
      if (!res.headersSent) send(400, 'text/plain', 'Bad request')
    }
  })
  return new Promise<{ server: Server; origin: string }>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
      resolve({ server, origin })
    })
  })
}

/** How a game can be opened here. */
const VISITS = {
  /** The test player plays, in test.js and with its own engine. */
  bot: '?bot=1',
  /** The same, and it goes on from what is saved. */
  on: '?bot=1&goon=1',
  /** Nothing is left out for want of a graphics card, which can take a minute. */
  full: '?full=1',
  /** What a player gets waits for a tape. before: the same for a tape that was played with test.js, see mainOf(). */
  again: '?again=1', before: '?again=1&main=test',
  /** The test player plays while the tape gives nothing but time, much faster than life (scripts/luck.ts). */
  trial: '?again=1&main=test&bot=1',
} as const

/** Stands in for the Ploot page: keeps what the game posts, answers only when told to. */
const hostHtml = (play: string) => `<!doctype html><meta charset="utf-8">
<style>html,body{margin:0;height:100%;background:#fff;overflow:hidden}iframe{border:0;width:100vw;height:100vh;display:block}</style>
<iframe id="game" sandbox="${SANDBOX}" allow="autoplay; fullscreen; gamepad"></iframe>
<script>
const frame = document.getElementById('game'); let inbox = []
addEventListener('message', (e) => { if (e.source === frame.contentWindow && inbox.length < 2000) inbox.push(e.data) })
window.take = () => { const x = inbox; inbox = []; return JSON.stringify(x) }
window.send = (m) => frame.contentWindow.postMessage(m, '*')
// For the room test: brings messages in, takes those of the game out, and writes bytes as base64 on the way.
window.swap = (mail) => {
  for (const m of mail) send(m.b64 === undefined ? m : { t: 'net', b: Uint8Array.from(atob(m.b64), (c) => c.charCodeAt(0)).buffer })
  const x = inbox; inbox = []
  return x.map((m) => { const b = m && m.t === 'net' && m.b instanceof ArrayBuffer && m.b.byteLength < 65536 ? new Uint8Array(m.b) : null; return b ? { net: btoa(b.reduce((s, n) => s + String.fromCharCode(n), '')) } : { text: JSON.stringify(m) ?? 'null' } })
}
frame.src = ${JSON.stringify(`${play}index.html`)} + (${JSON.stringify(Object.values(VISITS))}.includes(location.search) ? location.search : '')
</script>`


// ---- One visit ------------------------------------------------------------------

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export interface Stage {
  context: BrowserContext
  /** The page around the game. Without a word: what a player gets. */
  url: (how?: keyof typeof VISITS) => string
  /** No graphics card, so the processor draws. */
  software: boolean
  /** The whole browser went away by itself. */
  gone: () => boolean
  /** Follows what the browser does with this page until the visit is over. */
  watch: (page: Page) => Promise<Pulse>
  manifest: Manifest
  browser: string
  /** The place in the line where it runs. Numbers from two places cannot be compared. */
  where: string
  /** Requests that were stopped. */
  blocked: Set<string>
}

export interface StageMore {
  /** Folder with another engine than the one of the site. */
  engine?: string
  /** Does not wait for playtests, and they do not wait for it. Whoever uses this has to be one at a time. */
  own?: boolean
  /** More words for the browser when it starts. */
  args?: string[]
  /** Only in this place, see Stage.where. */
  at?: string
  /** MB that the browser may hold. Above that it is closed. */
  most?: { mb: number; tooMuch: () => void; seen?: (mb: number) => void }
}

interface Opened { browser: Browser; name: string; origin: string; software: boolean; held?: (pids: readonly number[]) => Promise<number | null>; /** Its processes run on this machine. */ mine: boolean; close: () => Promise<void> }
async function openHere(gameId: string, dir: string, manifest: Manifest, sharp: number, more: StageMore): Promise<Opened> {
  const { server, origin } = await serve(gameId, dir, manifest, more.engine)
  const away = () => { server.closeAllConnections(); server.close() }
  try {
    const { browser, name } = await openBrowser([...more.args ?? [], ...sharpness(sharp)])
    return { browser, name, origin, software: software === true, mine: true, close: async () => { await shut(browser); away() } }
  } catch (e) { away(); throw e }
}
async function openThere(t: Tester, gameId: string, dir: string, sharp: number, more: StageMore, signal?: AbortSignal): Promise<Opened> {
  const { close, ...lent } = await lend(t, dir, { game: gameId, sharp, args: more.args ?? [] }, signal)
  return { ...lent, mine: false, close: async () => { await Promise.race([lent.browser.close().catch(() => {}), sleep(5000)]); await close() } }
}

/** Opens the build in dir and closes everything again, whatever happens. */
export async function onStage<T>(gameId: string, dir: string, view: Pick<BrowserContextOptions, 'viewport' | 'deviceScaleFactor'>, signal: AbortSignal | undefined, visit: (s: Stage) => Promise<T>, more: StageMore = {}): Promise<T> {
  const m = readManifest(dir)
  if ('error' in m) throw new Error(m.error)
  requireEngine(m.manifest.look, more.engine)
  const sharp = view.deviceScaleFactor ?? 1
  // Another engine than the one of the site is only here.
  for (;;) {
    const began = Date.now(), place = more.own ? null : await places.take({ at: more.at, own: more.engine !== undefined, signal }).catch((e: unknown) => { throw e instanceof PlaceGone ? Object.assign(new TooSlowHere(e.message), { where: more.at }) : e })
    if (place) noteTime('wait', Date.now() - began, { where: place.spot.name })
    try { return await visitAt(place?.spot ?? here, place?.gave, gameId, dir, m.manifest, view, sharp, signal, visit, more) } catch (e) {
      // It has not begun there, so it begins somewhere else.
      if (!(e instanceof TesterAway)) throw e
      if (more.at) throw Object.assign(new TooSlowHere(`A test program went away. ${e.message}`), { where: more.at })
    } finally { place?.free() }
  }
}

async function visitAt<T>(spot: Spot | Tester, gave: AbortSignal | undefined, gameId: string, dir: string, manifest: Manifest, view: Pick<BrowserContextOptions, 'viewport' | 'deviceScaleFactor'>, sharp: number, signal: AbortSignal | undefined, visit: (s: Stage) => Promise<T>, more: StageMore): Promise<T> {
  let opened: Opened | undefined
  let full: (() => number) | undefined
  let system: CDPSession | undefined
  let gone = false
  const pulses: Pulse[] = []
  const stop = () => void opened?.browser.close().catch(() => {})
  try {
    if (signal?.aborted) throw new Error('Stopped')
    const { browser: mine, origin, held, ...open } = opened = 'url' in spot ? await openThere(spot, gameId, dir, sharp, more, signal) : await openHere(gameId, dir, manifest, sharp, more)
    mine.on('disconnected', () => { gone = true })
    signal?.addEventListener('abort', stop, { once: true })
    gave?.addEventListener('abort', stop, { once: true })
    if (more.most) { const { mb, tooMuch } = more.most; full = watchAppetite(mine, mb, () => { tooMuch(); stop() }, held) }
    const context = await mine.newContext({ ...view, serviceWorkers: 'block', permissions: [], acceptDownloads: false })
    // On Windows a mouse lock in a hidden browser grabs the real mouse of the person at the computer.
    await context.addInitScript("Element.prototype.requestPointerLock = () => { document.dispatchEvent(new Event('pointerlockerror')); return Promise.reject(new DOMException('Off in tests', 'NotSupportedError')) }")
    const blocked = new Set<string>()
    await context.route('**/*', (route) => {
      const url = route.request().url()
      if (url.startsWith(`${origin}/`) || url.startsWith('data:') || url.startsWith('blob:')) return route.continue()
      blocked.add(url.slice(0, 120))
      return route.abort('blockedbyclient')
    })
    await context.routeWebSocket(/.*/, (ws) => { blocked.add(ws.url().slice(0, 120)); return ws.close() })
    const seen = await visit({
      context, blocked, url: (how) => `${origin}/${how ? VISITS[how] : ''}`, manifest, browser: open.name, software: open.software, where: spot.name, gone: () => gone,
      watch: async (page) => {
        if (!pulses.length) await context.addInitScript(WATCH)
        // The page before this one is closed.
        for (const p of pulses) p.stop()
        const p = new Pulse((system ??= await systemOf(mine)), page, open.mine ? (pids) => noteProcesses(mine, pids) : undefined)
        pulses.push(p)
        return p
      },
    })
    // Its browser was closed under it, so whatever it says about the game is wrong.
    if (gave?.aborted) throw new Error('Gave way')
    return seen
  } catch (e) {
    if (gave?.aborted && !signal?.aborted) throw new GaveWay('The first version of a new coin needed the browser.')
    // A page that crashes leaves the browser standing. When all of it is gone, somebody else has ended it, mostly for want of memory.
    if (gone && !signal?.aborted && !(e instanceof TooSlowHere)) throw Object.assign(new TooSlowHere('The browser went away in the middle of a test. This machine may be short of memory.'), { where: spot.name })
    if (e instanceof TooSlowHere) e.where ??= spot.name
    throw e
  } finally {
    signal?.removeEventListener('abort', stop)
    gave?.removeEventListener('abort', stop)
    if (full) more.most?.seen?.(full())
    for (const p of pulses) p.stop()
    await opened?.close()
  }
}
