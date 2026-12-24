import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { BrowserContext, Frame, Page } from 'playwright-core'
import sharp from 'sharp'
import { BRIDGE_VERSION, gameRule, parseGameMessage, spotInfo, widestScore, type GameRule, type HostToGame } from '../../bridge'
import { blankEconomy } from '../../rules'
import type { Economy, GameLook, GamePlayer, Manifest, PlaySettings, SpotInfo } from '../../types'
import { get, type GameRow } from '../db'
import { economyOf, settingsOf } from '../lookup'
import { spotsWith } from '../plugins/settings'
import { onStage, sleep } from './stage'
import { hooksOf, lackingFor } from './wiring'

// Plays a build for a few seconds, with the creator's numbers, light and rules,
// because that is what players get.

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
  look?: GameLook
  drawCalls: number
  triangles: number
  /** Moments of the manifest that happened, and rules that were carried out, however they were started. */
  moments: string[]
  rules: string[]
  /** What was not there to be tried. */
  waiting: string[]
  /** Pack spots meant for the world, and how their stand does. "missing" without one, "ok" when a player on foot can use it. */
  stands: { id: string; state: string }[]
  browser: string
  durationMs: number
}
export interface PlaytestResult { report: PlaytestReport; screenshot: Buffer | null }
export interface PlaytestOptions {
  economy?: Economy
  symbol?: string
  /** Pack spots the game may show. Those this build offers, unless given. */
  spots?: SpotInfo[]
  settings?: PlaySettings
  /** How long to play once the game is ready. 20 unless given, which is what games/ENGINE.md promises. */
  seconds?: number
  signal?: AbortSignal
}

/** The realistic look loads photos and bodies first, and that takes longer. */
export const readyMsOf = (look?: GameLook) => (look === 'real' ? 45_000 : 15_000)
const PLAY_SECONDS = 20
const MIN_FPS = 5
/** Without a graphics card everything takes longer: getting ready gets this many times as long. A realistic game draws two or three pictures a second there, players get about fifty times as many. */
const SLOW = 3
/** A game that reported a frame rate this short a time ago is not frozen, only slow. */
const ALIVE_MS = 30_000
/** Drawn without a graphics card and slow. That is about this machine, so it is no fault of the game by itself. */
export const slowHere = (r: PlaytestReport) => r.software && r.fps !== null && r.fps.average < MIN_FPS
const VIEW = { width: 960, height: 540 }

// ---- The test -----------------------------------------------------------------

/** What this build plays with. A game that is not in the database, like a template on its own, starts with nothing decided. */
function settingsFor(gameId: string, manifest: Manifest, code: string, o: PlaytestOptions) {
  const row = get<GameRow>('SELECT * FROM games WHERE id = ?', gameId)
  const economy = o.economy ?? (row ? economyOf(row) : blankEconomy())
  const { dials, look, minutes } = o.settings ?? (row ? settingsOf(row) : { dials: {}, look: {}, minutes: 0 })
  const lacks = lackingFor(economy.rules, manifest.moments, hooksOf(code))
  return {
    economy, look: manifest.look, symbol: o.symbol ?? row?.symbol ?? 'TEST', scoring: manifest.scoring, setup: { dials, look, minutes },
    spots: (o.spots ?? (row ? spotsWith(gameId, manifest) : [])).map(spotInfo),
    rules: economy.rules.filter((r) => r.on && !lacks.has(r.id)).map((r) => gameRule(r)), waiting: economy.rules.filter((r) => r.on && lacks.has(r.id)).map((r) => r.id),
  }
}
type Played = ReturnType<typeof settingsFor>

/** Plays the build in dir (manifest.json, main.js, assets/) and reports what happened. */
export async function playtest(gameId: string, dir: string, opts: PlaytestOptions = {}): Promise<PlaytestResult> {
  return onStage(gameId, dir, { viewport: VIEW }, opts.signal, async (stage) => {
    const started = Date.now()
    const t = new Tester(stage.blocked, settingsFor(gameId, stage.manifest, readFileSync(path.join(dir, 'main.js'), 'utf8'), opts))
    // A game stuck in an endless loop would block every call into the page.
    const seconds = opts.seconds ?? PLAY_SECONDS
    const limit = readyMsOf(stage.manifest.look) + seconds * 1000 + 15_000
    let timer: NodeJS.Timeout | undefined
    const frozen = new Promise<'frozen' | void>((r) => {
      const look = () => {
        const left = Math.max(t.alive + ALIVE_MS, t.readyMs === null ? started + t.readyIn + 5000 : 0) - Date.now()
        if (left <= 0) r('frozen')
        // Long enough. What was seen until now is the answer.
        else if (Date.now() - started > limit * SLOW) r()
        else timer = setTimeout(look, left)
      }
      timer = setTimeout(look, limit)
    })
    const work = t.play(stage.context, stage.url(true), seconds)
    work.catch(() => {})
    try {
      if ((await Promise.race([work, frozen])) === 'frozen') t.reasons.push('The game froze and stopped answering. Look for an endless loop.')
    } catch (e) {
      if (opts.signal?.aborted) throw new Error('Stopped')
      t.reasons.push(`The browser page crashed while playing: ${(e as Error).message.split('\n')[0]!.slice(0, 160)}`)
    } finally {
      clearTimeout(timer)
    }
    return { report: t.report(stage.browser, Date.now() - started), screenshot: t.shot }
  })
}

class Tester {
  reasons: string[] = []
  /** When the game last reported that it is ready, or a frame rate. */
  alive = 0
  /** How long it took until it was ready, and how long it may take. */
  readyMs: number | null = null
  readyIn: number
  shot: Buffer | null = null
  private errors = new Map<string, PlaytestError>()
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
  private happened = { moments: [] as string[], rules: [] as string[] }

  constructor(private blocked: Set<string>, private game: Played) {
    this.readyIn = readyMsOf(game.look)
    this.player = { balance: 0, tier: game.economy.tiers[0]!, groups: [], badges: [], inventory: {} }
  }

  private fail(message: string, stack: string, phase: string) {
    const key = message.replace(/\d+/g, '0')
    const old = this.errors.get(key)
    if (old) old.count++
    else if (this.errors.size < 20) this.errors.set(key, { message: message.slice(0, 300), stack: stack.slice(0, 1500), phase, count: 1 })
  }

  async play(context: BrowserContext, url: string, seconds: number): Promise<void> {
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
    await page.goto(url, { waitUntil: 'commit' })
    this.software = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl')
      const info = gl?.getExtension('WEBGL_debug_renderer_info')
      return /swiftshader|llvmpipe|basic render/i.test(String(info && gl?.getParameter(info.UNMASKED_RENDERER_WEBGL)))
    })
    if (this.software) this.readyIn *= SLOW
    while (this.readyMs === null && Date.now() - start < this.readyIn) { await this.read(page, start); await sleep(100) }
    if (this.readyMs === null) { await this.snapshot(page); return }

    const { economy, symbol, spots, rules } = this.game
    await this.post(page, { t: 'init', v: BRIDGE_VERSION, symbol, player: this.player, items: economy.items, tiers: economy.tiers, muted: true, practice: true, spots, rules })
    await this.useHands(page, start, seconds * 1000)
    await this.read(page, start)
    await this.snapshot(page)
    const told = await page.frames().find((f) => f !== page.mainFrame())?.evaluate((): DOMStringMap => ({ ...document.querySelector<HTMLElement>('.cg')?.dataset })).catch((): DOMStringMap => ({})) ?? {}
    const pairs = (s: string | undefined) => (s ?? '').split(' ').filter(Boolean).map((x) => x.split(':') as [string, string])
    const states = new Map(pairs(told.spots))
    this.stands = spots.filter((s) => s.place === 'world').map((s) => ({ id: s.id, state: states.get(s.id) ?? 'missing' }))
    this.happened = { moments: pairs(told.moments).map(([k]) => k), rules: pairs(told.rules).map(([k]) => k) }
    this.finished = true
  }

  /** Real mouse and keyboard on top of the engine's bot, so input handlers run too. */
  private async useHands(page: Page, start: number, ms: number) {
    const began = Date.now()
    const { width, height } = VIEW
    const keys = ['KeyW', 'KeyD', 'Space', 'KeyW', 'KeyA', 'ShiftLeft', 'KeyS', 'ArrowUp', 'ArrowRight', 'KeyE', 'KeyR', 'KeyQ', 'ArrowLeft', 'Digit1', 'Digit2']
    const tries: GameRule[] = [...this.game.rules]
    /** All of them have to fit into the second half. A step takes about a third of a second. */
    const perStep = Math.max(1, Math.ceil(tries.length / Math.max(1, ms / 1000 - 3)))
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
        const { tiers, groups, items } = this.game.economy
        const top = tiers.at(-1)!
        this.player = { balance: top.minHold, tier: top, groups: groups.map((g) => g.name), badges: ['Playtester'], inventory: Object.fromEntries(items.map((i) => [i.id, i.kind === 'consumable' ? 3 : 1])) }
        await this.post(page, { t: 'player', player: this.player })
        if (this.game.spots.length) await this.post(page, { t: 'packOpened', card: { name: 'Moss Golem', rarity: 'Common' } })
      }
      // Most rules would never happen in twenty seconds, so each one is carried out once.
      if (upgraded) for (const r of tries.splice(0, perStep)) await this.post(page, { t: 'try', ruleId: r.id })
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
      if (m.t === 'hello') await this.post(page, { t: 'setup', ...this.game.setup })
      else if (m.t === 'ready') { this.alive = Date.now(); this.readyMs ??= this.alive - start }
      else if (m.t === 'runStart') this.runStarted = true
      else if (m.t === 'runEnd') {
        this.runsEnded++
        this.bestScore = Math.max(this.bestScore, m.score)
        const { scoring, rules } = this.game
        const { maxPerSecond, maxPerRun } = scoring
        const seconds = Math.max(m.durationMs / 1000, 1)
        if (m.score > widestScore(scoring, rules, seconds)) this.fail(`A run scored ${m.score} in ${Math.round(seconds)} seconds, above the scoring limits in manifest.json (${maxPerSecond} per second, ${maxPerRun} per run). The server would reject it.`, '', 'scoring')
      }
      else if (m.t === 'error') this.fail(m.message, m.stack, m.phase)
      else if (m.t === 'perf') { this.alive = Date.now(); this.fps.push({ fps: m.fps, low: m.low }); this.drawCalls = Math.max(this.drawCalls, m.drawCalls); this.triangles = Math.max(this.triangles, m.triangles) }
      else if (m.t === 'spot') {
        // The menu may ask while the hands click around. During a run only a player at a stand can, and there is none here.
        if (!this.game.spots.some((s) => s.id === m.spotId)) this.fail(`The game asked for a pack spot that does not exist: ${m.spotId}`, '', 'event')
        else if (this.runStarted) this.fail('The game opened a pack spot by itself. Place the stand with ctx.spot(id, { at }) and leave the rest to the engine.', '', 'event')
      }
      else if (m.t === 'buy') {
        const known = this.game.economy.items.some((i) => i.id === m.itemId)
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
    const variance = frame ? await canvasVariance(frame, this.software ? 5000 * SLOW : 5000).catch(() => -1) : -1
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
    if (this.readyMs === null) reasons.push(`The game did not become ready within ${this.readyIn / 1000} seconds.`)
    else {
      if (!this.runStarted) reasons.push('No run ever started. The game must start a run when the player presses play, and in bot mode.')
      if (blank && this.finished) reasons.push('The screen is blank or one flat colour.')
      if (average !== null && average < MIN_FPS && !this.software) reasons.push(`The game runs at ${average.toFixed(1)} frames per second. It needs at least ${MIN_FPS}.`)
    }
    return {
      ok: reasons.length === 0, reasons, readyMs: this.readyMs, runStarted: this.runStarted, runsEnded: this.runsEnded, bestScore: this.bestScore, errors,
      blocked: [...this.blocked].slice(0, 10), blank, fps: average === null ? null : { average: Math.round(average * 10) / 10, low: Math.round(low! * 10) / 10 },
      software: this.software, look: this.game.look, drawCalls: this.drawCalls, triangles: this.triangles, stands: this.stands, ...this.happened, waiting: this.game.waiting, browser, durationMs,
    }
  }
}

/** Copies the largest canvas right after the game drew it, so overlays do not count as a picture. */
async function canvasVariance(frame: Frame, ms: number): Promise<number> {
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
    sleep(ms).then(() => ''),
  ])
  if (typeof png !== 'string' || !png.startsWith('data:image/png;base64,')) return -1
  const { channels } = await sharp(Buffer.from(png.slice(22), 'base64'), { limitInputPixels: 96 * 54 }).flatten({ background: '#000' }).stats()
  return Math.max(...channels.slice(0, 3).map((c) => c.stdev))
}

const STAND: Record<string, string> = {
  ok: 'stands in the world, and a player can use it',
  missing: 'has no stand yet, so players find it only in the shop',
  floating: 'its stand is not on the floor. Give ctx.spot the height of the floor there',
  blocked: 'something is right in front of its stand. Move it or turn it',
  'cut-off': 'no way leads to its stand. Move it to where the player can walk',
  'no-walker': 'nobody walks in this game, so its stand is of no use. Take the ctx.spot call out, players find the spot in the shop',
  'out-of-view': 'nobody walks in this game, so a player presses the stand, but it was never in the picture. Move it where the camera sees it',
}

/** The report as text for the builder. */
export function describeReport(r: PlaytestReport): string {
  const lines = [
    r.ok ? 'PASSED' : `FAILED\n${r.reasons.map((x) => `- ${x}`).join('\n')}`,
    `ready: ${r.readyMs === null ? 'never' : `${r.readyMs} ms`}, run started: ${r.runStarted ? 'yes' : 'no'}, runs ended: ${r.runsEnded}, best bot score: ${r.bestScore}`,
    r.fps ? `fps${r.software ? ` (no graphics card on this machine, players get ${r.look === 'real' ? 'about 50' : '5 to 20'} times more)` : ''}: average ${r.fps.average}, low ${r.fps.low}` : 'fps: not reported',
    `draw calls: ${r.drawCalls}, triangles: ${r.triangles}`,
  ]
  for (const s of r.stands) lines.push(`pack spot ${s.id}: ${STAND[s.state] ?? 'has a stand, but no run was long enough to try it'}`)
  if (r.moments.length) lines.push(`moments that happened: ${r.moments.join(', ')}. The others may just need more time than this test has`)
  if (r.rules.length) lines.push(`rules of the creator that were tried: ${r.rules.join(', ')}`)
  if (r.waiting.length) lines.push(`rules of the creator this build does not carry out yet: ${r.waiting.join(', ')}`)
  if (r.blocked.length) lines.push(`Blocked by the sandbox:\n${r.blocked.map((b) => `- ${b}`).join('\n')}`)
  for (const e of r.errors.slice(0, 5)) if (e.stack) lines.push(`Stack for "${e.message}":\n${e.stack.split('\n').slice(0, 8).join('\n')}`)
  return lines.join('\n')
}
