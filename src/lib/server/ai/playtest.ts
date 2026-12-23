import { randomBytes } from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { chromium, type Browser, type BrowserContext, type Frame, type Page } from 'playwright-core'
import sharp from 'sharp'
import { BRIDGE_VERSION, parseGameMessage, type HostToGame } from '../../bridge'
import { economySchema, type Economy, type GamePlayer, type Manifest, type SpotInfo } from '../../types'
import { get } from '../db'
import { spotsOf } from '../plugins/settings'
import { readManifest } from './policy'
import { CONNECTIONS, gameCsp, SANDBOX } from './shell'

// Opens a build in a real browser, with the same page, policy and sandbox as
// production and no way out to the network, and plays it for a few seconds.

export interface PlaytestError { message: string; stack: string; phase: string; count: number }
export interface PlaytestReport {
  ok: boolean
  /** Why it failed. Empty when ok. */
  reasons: string[]
  readyMs: number | null
  runStarted: boolean
  runsEnded: number
  bestScore: number
  errors: PlaytestError[]
  /** Requests the sandbox stopped. A game that needs them is broken for players too. */
  blocked: string[]
  blank: boolean
  fps: { average: number; low: number } | null
  /** Drawn without a graphics card, so the frame rate is far below what players get. */
  software: boolean
  drawCalls: number
  triangles: number
  /** Pack spots meant for the world, and how their stand does. "missing" without one, "ok" when a player on foot can use it. */
  stands: { id: string; state: string }[]
  browser: string
  durationMs: number
}
export interface PlaytestResult { report: PlaytestReport; screenshot: Buffer | null }
export interface PlaytestOptions {
  economy?: Economy
  symbol?: string
  /** Pack spots the game may show. Those of the game unless given. */
  spots?: SpotInfo[]
  /** How long to play once the game is ready. 20 unless given, which is what games/ENGINE.md promises. */
  seconds?: number
  signal?: AbortSignal
}

/** The machine cannot run playtests at all. Says nothing about the game. */
export class PlaytestUnavailable extends Error { override name = 'PlaytestUnavailable' }

const READY_MS = 15_000
const PLAY_SECONDS = 20
const MIN_FPS = 5
const VIEW = { width: 960, height: 540 }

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
      const browser = await chromium.launch({ channel: c.channel, headless: true, chromiumSandbox: true, args: ARGS, timeout: 30_000, handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false })
      preferred = c
      return { browser, name: `${c.name} ${browser.version()}` }
    } catch (e) {
      errors.push(`${c.name}: ${(e as Error).message.split('\n')[0]}`)
    }
  }
  const wasWorking = preferred
  preferred = undefined
  if (wasWorking) return openBrowser()
  throw new PlaytestUnavailable(`No browser could be started for playtests. Install Google Chrome, or run "npx playwright-core install chromium". On Linux do not run the worker as root. (${errors.join('; ')})`)
}

/** Throws PlaytestUnavailable when builds could never be tested here. Cheap to call often. */
export async function requirePlaytest() {
  requireEngine()
  if (preferred) return
  const { browser } = await openBrowser()
  await browser.close()
}

const publicDir = () => path.resolve(process.cwd(), 'public')
function requireEngine() {
  if (!existsSync(path.join(publicDir(), 'engine/v1/engine.js'))) throw new PlaytestUnavailable('The game engine bundle is missing. Run "npm run engine" once, then restart the worker.')
}

// Browsers are heavy. Two at a time matches the two builds the worker runs.
let slots = 2
const waiting: (() => void)[] = []
async function takeSlot() {
  if (slots > 0) slots--
  else await new Promise<void>((r) => waiting.push(r))
}
function freeSlot() {
  const next = waiting.shift()
  if (next) next()
  else slots++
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
      if (url.pathname === `${play}index.html`) return send(200, 'text/html; charset=utf-8', gameHtml(origin, manifest.title, manifest.theme.fog, nonce), { 'Content-Security-Policy': gameCsp(origin, nonce), 'Connection-Allowlist': CONNECTIONS })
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

/** Stands in for the Coinop page: keeps what the game posts, answers only when told to. */
const hostHtml = (play: string) => `<!doctype html><meta charset="utf-8">
<style>html,body{margin:0;height:100%;background:#fff;overflow:hidden}iframe{border:0;width:100vw;height:100vh;display:block}</style>
<iframe id="game" sandbox="${SANDBOX}" allow="autoplay; fullscreen; gamepad"></iframe>
<script>
const frame = document.getElementById('game'); let inbox = []
addEventListener('message', (e) => { if (e.source === frame.contentWindow && inbox.length < 2000) inbox.push(e.data) })
window.take = () => { const x = inbox; inbox = []; return JSON.stringify(x) }
window.send = (m) => frame.contentWindow.postMessage(m, '*')
frame.src = ${JSON.stringify(`${play}index.html?bot=1`)}
</script>`

// ---- The test -----------------------------------------------------------------

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

function gameSettings(gameId: string, o: PlaytestOptions): { economy: Economy; symbol: string } {
  const row = o.economy && o.symbol ? undefined : get<{ economy: string; symbol: string }>('SELECT economy, symbol FROM games WHERE id = ?', gameId)
  return {
    economy: o.economy ?? (row ? economySchema.parse(JSON.parse(row.economy)) : economySchema.parse({ items: [], tiers: [{ id: 'player', name: 'Player', minHold: 0, perks: {} }], rewards: {} })),
    symbol: o.symbol ?? row?.symbol ?? 'TEST',
  }
}

/** Plays the build in dir (manifest.json, main.js, assets/) and reports what happened. */
export async function playtest(gameId: string, dir: string, opts: PlaytestOptions = {}): Promise<PlaytestResult> {
  requireEngine()
  const { economy, symbol } = gameSettings(gameId, opts)
  await takeSlot()
  let server: Server | undefined
  let browser: Browser | undefined
  const stop = () => void browser?.close().catch(() => {})
  try {
    if (opts.signal?.aborted) throw new Error('Stopped')
    const m = readManifest(dir)
    if ('error' in m) throw new Error(m.error)
    const local = await serve(gameId, dir, m.manifest)
    server = local.server
    const opened = await openBrowser()
    browser = opened.browser
    opts.signal?.addEventListener('abort', stop, { once: true })
    const started = Date.now()
    const t = new Tester(local.origin, economy, symbol, m.manifest.scoring, opts.spots ?? spotsOf(gameId))
    const context = await browser.newContext({ viewport: VIEW, serviceWorkers: 'block', permissions: [], acceptDownloads: false })
    // On Windows a mouse lock in a hidden browser grabs the real mouse of the person at the computer.
    await context.addInitScript("Element.prototype.requestPointerLock = () => { document.dispatchEvent(new Event('pointerlockerror')); return Promise.reject(new DOMException('Off in tests', 'NotSupportedError')) }")
    // A game stuck in an endless loop would block every call into the page.
    const seconds = opts.seconds ?? PLAY_SECONDS
    const limit = READY_MS + seconds * 1000 + 15_000
    let timer: NodeJS.Timeout | undefined
    const frozen = new Promise<'frozen'>((r) => { timer = setTimeout(() => r('frozen'), limit) })
    const work = t.play(context, seconds)
    work.catch(() => {})
    try {
      if ((await Promise.race([work, frozen])) === 'frozen') t.reasons.push('The game froze and stopped answering. Look for an endless loop.')
    } catch (e) {
      if (opts.signal?.aborted) throw new Error('Stopped')
      t.reasons.push(`The browser page crashed while playing: ${(e as Error).message.split('\n')[0]!.slice(0, 160)}`)
    } finally {
      clearTimeout(timer)
    }
    return { report: t.report(opened.name, Date.now() - started), screenshot: t.shot }
  } finally {
    opts.signal?.removeEventListener('abort', stop)
    await Promise.race([browser?.close().catch(() => {}), sleep(5000)])
    server?.closeAllConnections()
    server?.close()
    freeSlot()
  }
}

class Tester {
  reasons: string[] = []
  shot: Buffer | null = null
  private errors = new Map<string, PlaytestError>()
  private blocked = new Set<string>()
  private readyMs: number | null = null
  private runStarted = false
  private runsEnded = 0
  private bestScore = 0
  private fps: { fps: number; low: number }[] = []
  private drawCalls = 0
  private triangles = 0
  private software = false
  private variance = -1
  private player: GamePlayer
  private finished = false
  private stands: { id: string; state: string }[] = []

  constructor(private origin: string, private economy: Economy, private symbol: string, private scoring: Manifest['scoring'], private spots: SpotInfo[]) {
    this.player = { balance: 0, tier: economy.tiers[0]!, inventory: {} }
  }

  private fail(message: string, stack: string, phase: string) {
    const key = message.replace(/\d+/g, '0')
    const old = this.errors.get(key)
    if (old) old.count++
    else if (this.errors.size < 20) this.errors.set(key, { message: message.slice(0, 300), stack: stack.slice(0, 1500), phase, count: 1 })
  }

  async play(context: BrowserContext, seconds: number): Promise<void> {
    await context.route('**/*', (route) => {
      const url = route.request().url()
      if (url.startsWith(`${this.origin}/`) || url.startsWith('data:') || url.startsWith('blob:')) return route.continue()
      this.blocked.add(url.slice(0, 120))
      return route.abort('blockedbyclient')
    })
    await context.routeWebSocket(/.*/, (ws) => { this.blocked.add(ws.url().slice(0, 120)); return ws.close() })
    const page = await context.newPage()
    page.on('pageerror', (e) => this.fail(e.message, e.stack ?? '', 'uncaught'))
    page.on('response', (r) => { if (r.status() === 404 && !r.url().endsWith('/favicon.ico')) this.fail(`Missing file: ${new URL(r.url()).pathname.replace(/^\/api\/play\/[^/]+\/test\//, '')}`, '', 'load') })
    page.on('console', (m) => {
      if (m.type() !== 'error') return
      const text = m.text()
      if (/Content Security Policy/i.test(text)) this.blocked.add(text.slice(0, 200))
      // three.js reports broken shaders here and then draws nothing.
      else if (/shader|WebGL(?!.*(performance|GPU stall))/i.test(text)) this.fail(text.slice(0, 300), text, 'graphics')
    })
    page.on('dialog', (d) => void d.dismiss().catch(() => {}))

    const start = Date.now()
    await page.goto(`${this.origin}/`, { waitUntil: 'commit' })
    while (this.readyMs === null && Date.now() - start < READY_MS) { await this.read(page, start); await sleep(100) }
    if (this.readyMs === null) { await this.snapshot(page); return }

    await this.post(page, { t: 'init', v: BRIDGE_VERSION, symbol: this.symbol, player: this.player, items: this.economy.items, tiers: this.economy.tiers, muted: true, practice: true, spots: this.spots })
    this.software = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl')
      const info = gl?.getExtension('WEBGL_debug_renderer_info')
      return /swiftshader|llvmpipe|basic render/i.test(String(info && gl?.getParameter(info.UNMASKED_RENDERER_WEBGL)))
    })
    await this.useHands(page, start, seconds * 1000)
    await this.read(page, start)
    await this.snapshot(page)
    const standing = await page.frames().find((f) => f !== page.mainFrame())?.evaluate(() => document.querySelector<HTMLElement>('.cg')?.dataset.spots ?? '').catch(() => '') ?? ''
    const states = new Map(standing.split(' ').map((s) => s.split(':') as [string, string]))
    this.stands = this.spots.filter((s) => s.place === 'world').map((s) => ({ id: s.id, state: states.get(s.id) ?? 'missing' }))
    this.finished = true
  }

  /** Real mouse and keyboard on top of the engine's bot, so input handlers run too. */
  private async useHands(page: Page, start: number, ms: number) {
    const began = Date.now()
    const { width, height } = VIEW
    const keys = ['KeyW', 'KeyD', 'Space', 'KeyW', 'KeyA', 'ShiftLeft', 'KeyS', 'ArrowUp', 'ArrowRight', 'KeyE', 'KeyR', 'KeyQ', 'ArrowLeft', 'Digit1', 'Digit2']
    let upgraded = false
    let step = 0
    await sleep(700)
    while (Date.now() - began < ms) {
      const key = keys[step % keys.length]!
      const x = width / 2 + Math.sin(step * 1.7) * width * 0.22
      const y = height / 2 + Math.cos(step * 1.3) * height * 0.16
      if (step % 3 === 0) await page.mouse.click(step === 0 ? width / 2 : x, step === 0 ? height / 2 : y)
      else await page.mouse.move(x, y, { steps: 3 })
      if (!this.runStarted && step % 4 === 1) await page.keyboard.press('Enter')
      await page.keyboard.down(key)
      await sleep(260)
      await page.keyboard.up(key)
      await this.read(page, start)
      if (!upgraded && Date.now() - began > ms / 2) {
        upgraded = true
        // Second half: the best holder tier with everything bought, so perk and item code runs.
        await this.snapshot(page)
        const top = this.economy.tiers.at(-1)!
        this.player = { balance: top.minHold, tier: top, inventory: Object.fromEntries(this.economy.items.map((i) => [i.id, i.kind === 'consumable' ? 3 : 1])) }
        await this.post(page, { t: 'player', player: this.player })
      }
      step++
    }
  }

  private post(page: Page, m: HostToGame) {
    return page.evaluate((x) => (window as unknown as { send(m: unknown): void }).send(x), m as unknown)
  }

  private async read(page: Page, start: number) {
    const raw = await page.evaluate(() => (window as unknown as { take(): string }).take())
    for (const data of JSON.parse(raw) as unknown[]) {
      const m = parseGameMessage(data)
      if (!m) continue
      if (m.t === 'ready') this.readyMs ??= Date.now() - start
      else if (m.t === 'runStart') this.runStarted = true
      else if (m.t === 'runEnd') {
        this.runsEnded++
        this.bestScore = Math.max(this.bestScore, m.score)
        const { maxPerSecond, maxPerRun } = this.scoring
        const allowed = Math.min(maxPerRun, maxPerSecond * Math.max(m.durationMs / 1000, 1))
        if (m.score > allowed) this.fail(`A run scored ${m.score} in ${Math.round(m.durationMs / 1000)} seconds, above the scoring limits in manifest.json (${maxPerSecond} per second, ${maxPerRun} per run). The server would reject it.`, '', 'scoring')
      }
      else if (m.t === 'error') this.fail(m.message, m.stack, m.phase)
      else if (m.t === 'perf') { this.fps.push({ fps: m.fps, low: m.low }); this.drawCalls = Math.max(this.drawCalls, m.drawCalls); this.triangles = Math.max(this.triangles, m.triangles) }
      else if (m.t === 'spot') {
        // The menu may ask while the hands click around. During a run only a player at a stand can, and there is none here.
        if (!this.spots.some((s) => s.id === m.spotId)) this.fail(`The game asked for a pack spot that does not exist: ${m.spotId}`, '', 'event')
        else if (this.runStarted) this.fail('The game opened a pack spot by itself. Place the stand with ctx.spot(id, { at }) and leave the rest to the engine.', '', 'event')
      }
      else if (m.t === 'buy') {
        const known = this.economy.items.some((i) => i.id === m.itemId)
        if (!known) this.fail(`The game tried to sell an item that does not exist: ${m.itemId}`, '', 'event')
        else {
          this.player = { ...this.player, inventory: { ...this.player.inventory, [m.itemId]: (this.player.inventory[m.itemId] ?? 0) + 1 } }
          await this.post(page, { t: 'player', player: this.player })
        }
        await this.post(page, { t: 'purchase', requestId: m.requestId, ok: known, reason: known ? undefined : 'Unknown item' })
      }
    }
  }

  private async snapshot(page: Page) {
    const frame = page.frames().find((f) => f !== page.mainFrame())
    const variance = frame ? await canvasVariance(frame).catch(() => -1) : -1
    const shot = await page.screenshot({ type: 'jpeg', quality: 72, timeout: 8000 }).catch(() => null)
    // Keep the most interesting picture. A fade to black at the end is not a blank game.
    if (shot && (!this.shot || variance >= this.variance)) this.shot = shot
    this.variance = Math.max(this.variance, variance)
  }

  report(browser: string, durationMs: number): PlaytestReport {
    const reasons = [...this.reasons]
    const errors = [...this.errors.values()].sort((a, b) => b.count - a.count)
    const average = this.fps.length ? this.fps.reduce((s, f) => s + f.fps, 0) / this.fps.length : null
    const low = this.fps.length ? Math.min(...this.fps.map((f) => f.low)) : null
    const blank = this.variance < 4
    for (const e of errors.slice(0, 5)) reasons.push(`Error (${e.phase}${e.count > 1 ? `, ${e.count} times` : ''}): ${e.message}`)
    if (this.readyMs === null) reasons.push(`The game did not become ready within ${READY_MS / 1000} seconds.`)
    else {
      if (!this.runStarted) reasons.push('No run ever started. The game must start a run when the player presses play, and in bot mode.')
      if (blank && this.finished) reasons.push('The screen is blank or one flat colour.')
      if (average !== null && average < MIN_FPS) reasons.push(`The game runs at ${average.toFixed(1)} frames per second. It needs at least ${MIN_FPS} even without a graphics card.`)
    }
    return {
      ok: reasons.length === 0, reasons, readyMs: this.readyMs, runStarted: this.runStarted, runsEnded: this.runsEnded, bestScore: this.bestScore, errors,
      blocked: [...this.blocked].slice(0, 10), blank, fps: average === null ? null : { average: Math.round(average * 10) / 10, low: Math.round(low! * 10) / 10 },
      software: this.software, drawCalls: this.drawCalls, triangles: this.triangles, stands: this.stands, browser, durationMs,
    }
  }
}

/** Copies the largest canvas right after the game drew it, so overlays do not count as a picture. */
async function canvasVariance(frame: Frame): Promise<number> {
  const png = await Promise.race([
    frame.evaluate(() => new Promise<string>((resolve) => {
      requestAnimationFrame(() => {
        const all = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)
        const from = all[0]
        if (!from || !from.width || !from.height) return resolve('')
        const to = document.createElement('canvas')
        to.width = 96
        to.height = 54
        to.getContext('2d')!.drawImage(from, 0, 0, 96, 54)
        resolve(to.toDataURL('image/png'))
      })
    })),
    sleep(5000).then(() => ''),
  ])
  if (typeof png !== 'string' || !png.startsWith('data:image/png;base64,')) return -1
  const { channels } = await sharp(Buffer.from(png.slice(22), 'base64'), { limitInputPixels: 96 * 54 }).flatten({ background: '#000' }).stats()
  return Math.max(...channels.slice(0, 3).map((c) => c.stdev))
}

const STAND: Record<string, string> = {
  ok: 'stands in the world, and a player on foot can use it',
  missing: 'has no stand yet, so players find it only in the shop',
  floating: 'its stand is not on the floor. Give ctx.spot the height of the floor there',
  blocked: 'something is right in front of its stand. Move it or turn it',
  'cut-off': 'no way leads to its stand. Move it to where the player can walk',
  'no-walker': 'nobody walks in this game, so its stand is of no use. Take the ctx.spot call out, players find the spot in the shop',
}

/** The report as text for the builder. */
export function describeReport(r: PlaytestReport): string {
  const lines = [
    r.ok ? 'PASSED' : `FAILED\n${r.reasons.map((x) => `- ${x}`).join('\n')}`,
    `ready: ${r.readyMs === null ? 'never' : `${r.readyMs} ms`}, run started: ${r.runStarted ? 'yes' : 'no'}, runs ended: ${r.runsEnded}, best bot score: ${r.bestScore}`,
    r.fps ? `fps${r.software ? ' (no graphics card on this machine, players get 5 to 20 times more)' : ''}: average ${r.fps.average}, low ${r.fps.low}` : 'fps: not reported',
    `draw calls: ${r.drawCalls}, triangles: ${r.triangles}`,
  ]
  for (const s of r.stands) lines.push(`pack spot ${s.id}: ${STAND[s.state] ?? 'has a stand, but no run was long enough to try it'}`)
  if (r.blocked.length) lines.push(`Blocked by the sandbox:\n${r.blocked.map((b) => `- ${b}`).join('\n')}`)
  for (const e of r.errors.slice(0, 5)) if (e.stack) lines.push(`Stack for "${e.message}":\n${e.stack.split('\n').slice(0, 8).join('\n')}`)
  return lines.join('\n')
}
