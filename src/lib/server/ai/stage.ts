import { randomBytes } from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { chromium, type Browser, type BrowserContext, type BrowserContextOptions } from 'playwright-core'
import { ENGINE_FILES, type GameLook, type Manifest } from '../../types'
import { childEnv } from '../env'
import { readManifest } from './policy'
import { CONNECTIONS, gameCsp, SANDBOX } from './shell'
import { browserReason, browsersAtOnce, noteBrowser } from './browser-state'

// Opens a build in a real browser, with the same page, policy and sandbox as
// production and no way out to the network. What happens in it is up to
// playtest.ts and cover.ts.

/** The machine cannot run playtests at all. Says nothing about the game. */
export class PlaytestUnavailable extends Error { override name = 'PlaytestUnavailable' }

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

async function openBrowser(): Promise<{ browser: Browser; name: string }> {
  const errors: string[] = []
  for (const c of preferred ? [preferred] : CANDIDATES) {
    try {
      // The page is untrusted, so the browser's own sandbox stays on.
      // Playwright would otherwise exit the whole worker on Ctrl+C, before jobs are put back.
      const browser = await chromium.launch({ channel: c.channel, headless: true, chromiumSandbox: true, args: ARGS, env: childEnv(), timeout: 30_000, handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false })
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
  if (wasWorking) return openBrowser()
  throw new PlaytestUnavailable(`No browser could be started for playtests. Install Google Chrome, or run "npx playwright-core install chromium". On Linux do not run the worker as root. (${errors.join('; ')})`)
}

/** For deploy/check-browser.ts. */
export { openBrowser }

/** Throws PlaytestUnavailable when builds could never be tested here. Cheap to call often. */
export async function requirePlaytest() {
  requireEngine()
  if (preferred) return
  const { browser } = await openBrowser()
  await browser.close()
}

const publicDir = () => path.resolve(process.cwd(), 'public')
function requireEngine(look: GameLook = 'soft') {
  if (!existsSync(path.join(publicDir(), 'engine/v1', ENGINE_FILES[look]))) throw new PlaytestUnavailable(`The game engine bundle ${ENGINE_FILES[look]} is missing. Run "npm run engine" once, then restart the worker.`)
}

// Browsers are heavy. Two at a time matches the two builds the worker runs. A small server is better off with one.
let taken = 0
const waiting: (() => void)[] = []
async function takeSlot() {
  if (taken < browsersAtOnce()) taken++
  else await new Promise<void>((r) => waiting.push(r))
}
function freeSlot() {
  const next = waiting.shift()
  if (next) next()
  else taken--
}

// ---- Local server -------------------------------------------------------------

const TYPES: Record<string, string> = {
  '.js': 'text/javascript', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.glb': 'model/gltf-binary', '.hdr': 'application/octet-stream', '.ktx2': 'image/ktx2', '.wasm': 'application/wasm', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.svg': 'image/svg+xml',
}

async function serve(gameId: string, dir: string, manifest: Manifest) {
  // Loaded on demand: play.ts reaches back to this folder through launch.ts.
  const { gameHtml } = await import('../play')
  const play = `/api/play/${gameId}/test/`
  const nonce = randomBytes(16).toString('base64')
  let origin = ''
  const roots: [string, string][] = [[play, path.resolve(dir)], ['/engine/', path.join(publicDir(), 'engine')], ['/game-assets/', path.join(publicDir(), 'game-assets')]]
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x')
    const send = (status: number, type: string, body: string | Buffer, extra: Record<string, string> = {}) =>
      res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Access-Control-Allow-Origin': '*', 'Cross-Origin-Resource-Policy': 'cross-origin', ...extra }).end(body)
    try {
      if (url.pathname === '/') return send(200, 'text/html; charset=utf-8', hostHtml(play), { 'Content-Security-Policy': "frame-src 'self'; frame-ancestors 'self'; object-src 'none'; base-uri 'self'" })
      if (url.pathname === `${play}index.html`) return send(200, 'text/html; charset=utf-8', gameHtml(origin, manifest.title, manifest.theme.fog, nonce, manifest.look), { 'Content-Security-Policy': gameCsp(origin, nonce), 'Connection-Allowlist': CONNECTIONS })
      for (const [prefix, root] of roots) {
        if (!url.pathname.startsWith(prefix)) continue
        const file = path.resolve(root, decodeURIComponent(url.pathname.slice(prefix.length)))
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

/** Stands in for the Ploot page: keeps what the game posts, answers only when told to. */
const hostHtml = (play: string) => `<!doctype html><meta charset="utf-8">
<style>html,body{margin:0;height:100%;background:#fff;overflow:hidden}iframe{border:0;width:100vw;height:100vh;display:block}</style>
<iframe id="game" sandbox="${SANDBOX}" allow="autoplay; fullscreen; gamepad"></iframe>
<script>
const frame = document.getElementById('game'); let inbox = []
addEventListener('message', (e) => { if (e.source === frame.contentWindow && inbox.length < 2000) inbox.push(e.data) })
window.take = () => { const x = inbox; inbox = []; return JSON.stringify(x) }
window.send = (m) => frame.contentWindow.postMessage(m, '*')
frame.src = ${JSON.stringify(`${play}index.html`)} + (location.search === '?bot=1' ? '?bot=1' : '')
</script>`


// ---- One visit ------------------------------------------------------------------

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export interface Stage {
  context: BrowserContext
  /** The page around the game. With bot, the game plays itself. */
  url: (bot: boolean) => string
  manifest: Manifest
  browser: string
  /** Requests that were stopped. */
  blocked: Set<string>
}

/** Opens the build in dir and closes everything again, whatever happens. */
export async function onStage<T>(gameId: string, dir: string, view: Pick<BrowserContextOptions, 'viewport' | 'deviceScaleFactor'>, signal: AbortSignal | undefined, visit: (s: Stage) => Promise<T>): Promise<T> {
  const m = readManifest(dir)
  if ('error' in m) throw new Error(m.error)
  requireEngine(m.manifest.look)
  await takeSlot()
  let server: Server | undefined
  let browser: Browser | undefined
  const stop = () => void browser?.close().catch(() => {})
  try {
    if (signal?.aborted) throw new Error('Stopped')
    const local = await serve(gameId, dir, m.manifest)
    server = local.server
    const opened = await openBrowser()
    browser = opened.browser
    signal?.addEventListener('abort', stop, { once: true })
    const context = await browser.newContext({ ...view, serviceWorkers: 'block', permissions: [], acceptDownloads: false })
    // On Windows a mouse lock in a hidden browser grabs the real mouse of the person at the computer.
    await context.addInitScript("Element.prototype.requestPointerLock = () => { document.dispatchEvent(new Event('pointerlockerror')); return Promise.reject(new DOMException('Off in tests', 'NotSupportedError')) }")
    const blocked = new Set<string>()
    await context.route('**/*', (route) => {
      const url = route.request().url()
      if (url.startsWith(`${local.origin}/`) || url.startsWith('data:') || url.startsWith('blob:')) return route.continue()
      blocked.add(url.slice(0, 120))
      return route.abort('blockedbyclient')
    })
    await context.routeWebSocket(/.*/, (ws) => { blocked.add(ws.url().slice(0, 120)); return ws.close() })
    return await visit({ context, blocked, url: (bot) => `${local.origin}/${bot ? '?bot=1' : ''}`, manifest: m.manifest, browser: opened.name })
  } finally {
    signal?.removeEventListener('abort', stop)
    await Promise.race([browser?.close().catch(() => {}), sleep(5000)])
    server?.closeAllConnections()
    server?.close()
    freeSlot()
  }
}
