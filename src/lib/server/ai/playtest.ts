import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { BrowserContext, Frame, Page } from 'playwright-core'
import sharp from 'sharp'
import { BRIDGE_VERSION, gameRule, parseGameMessage, spotInfo, widestScore, type GameRule, type HostToGame } from '../../bridge'
import { blankEconomy } from '../../rules'
import type { RoomTest } from '../../rooms'
import type { Signs } from '../../signs'
import type { Economy, GameLook, GamePlayer, Manifest, PlaySettings, SpotInfo, TemplateId } from '../../types'
import { get, type GameRow } from '../db'
import { economyOf, settingsOf } from '../lookup'
import { spotsWith } from '../plugins/settings'
import { signsWithLogo, standIn } from '../signs'
import { readManifest } from './policy'
import type { Pulse } from './pulse'
import { comesOutSame, describeSame, type SameTest } from './same'
import { describeSave, savesToTry } from './saves-tried'
import { latest, provenIn, secondOf } from './second'
import { onStage, sleep, TooSlowHere, type Stage } from './stage'
import { timed } from './times'
import { framesOf, pictures } from './watch'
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
  /** Drawn without a graphics card: in the simplest look, and with far fewer pictures than players get. */
  software: boolean
  /** Without a graphics card: processor time for one picture and the game behind it, in milliseconds. Other programs on the machine do not change it. */
  cost?: number | null
  /** Processor time that the game's own code needs for one second of the game, in milliseconds. Drawing is not in it. */
  code?: number | null
  /** The longest that one task of the game kept the page to itself, in milliseconds of processor time. */
  longest?: number
  /** Memory after the test, and how much more it was every second, in megabytes. Without what nobody needs any more. */
  memory?: { now: number; more: number } | null
  /** Without a graphics card: how many shaders for players with one were built too. */
  shaders?: number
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
  /** Our test of playing together, see roomtest.ts. Left out or null: not tested. It never makes the report fail. */
  rooms?: RoomTest[] | null
  /** What the AI said about the tests of the creator that only it can look at, see order-part.ts. */
  proofs?: { id: string; ok: boolean; how: string }[]
  /** Whether the same run comes out the same twice, for a build that players are about to get. */
  again?: SameTest
  /** Only for a mix of two of our games: moments of the second one that prove it, see provenIn() in second.ts. */
  second?: string[]
  /** What the game kept with ctx.save in this test. The next version is tried with it, because players come back with theirs. */
  save?: string
}
export interface PlaytestResult { report: PlaytestReport; screenshot: Buffer | null; /** Where it was played, see Stage.where. Not in the report, because that one is for everybody. */ where?: string; /** When each moment that may prove the second game of a mix was first seen. */ seen?: Seen }
type Seen = { key: string; ms: number }[]
/** Whether everything was looked at that has to be known before players get it: the same run twice too, and for a mix what happens when nobody plays. */
export const isFull = (r: PlaytestReport) => r.again !== undefined
export interface PlaytestOptions {
  economy?: Economy
  symbol?: string
  /** Pack spots the game may show. Those this build offers, unless given. */
  spots?: SpotInfo[]
  settings?: PlaySettings
  /** How long to play once the game is ready. 20 unless given, which is what games/ENGINE.md promises. */
  seconds?: number
  /** A build that passed is also played twice, about 30 seconds more. For everything that goes live, not for the regular check. */
  twice?: boolean
  /** In the middle of a build: only the play itself. Such a build cannot go live, see isFull(). */
  quick?: boolean
  /** What the quick test of exactly these files has said. Then only the rest is done. */
  after?: PlaytestResult
  /** The key of a moment. The picture is taken shortly after it, so that whoever built the place it stands for sees that place. */
  seek?: string
  /** For a mix, moments of the second game. When each was first seen goes into the proof, and without seek the picture is taken after the first. */
  prove?: string[]
  signal?: AbortSignal
  /** Only in this place, to compare it with what was seen there. */
  at?: string
  /** Called when it was its turn and the browser is open. Only a few games are tested at a time. */
  begun?: () => void
}

/** The realistic look loads photos and bodies first, and that takes longer. */
export const readyMsOf = (look?: GameLook) => (look === 'real' ? 45_000 : 15_000)
const PLAY_SECONDS = 20
/** The same with something saved. The run has to begin and hold, and that shows at once. */
const SAVED_SECONDS = 4
const MIN_FPS = 5
/**
 * How long is long enough on a slow machine: until the game is done, or has used this many processor seconds. Our heaviest
 * game needs seven to get ready where the processor draws. A clock would only measure who else is at work there.
 */
const READY_WORK = 60, PLAY_WORK = 60
/** After that nobody can say anything. The browser is needed for other games. */
const CAP_MS = 8 * 60_000
/** The engine reports its frame rate every time it has simulated so many seconds. That is the clock of the game, which stands still where a clock on the wall does not. */
const REPORT_SECONDS = 5
/** Processor milliseconds for one second of the game. Ours need less than a tenth of it. Above this no computer and no phone keeps up. */
const MOST_CODE = 1500
/** Megabytes that a game may keep more with every second, all the time. A run of ten minutes at this rate ends the page of a phone. */
const MOST_MORE = 4
/** And so many in all, because a few seconds say little about a few megabytes. */
const LEAST_MORE = 40
/** Our largest game still loads things ten seconds after its start. So whoever seems to grow is played on, twice, and a leak goes on growing. */
const MORE_MS = 10_000
/** Processor seconds that one task may take while the game is played. A server without a graphics card also has slower processors than most players. */
const LONG_TASK = { card: 2, software: 4 }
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
    economy, look: manifest.look, symbol: o.symbol ?? row?.symbol ?? 'TEST', scoring: manifest.scoring, setup: { dials, look, minutes }, save: null as string | null, signs: null as Signs | null,
    spots: (o.spots ?? (row ? spotsWith(gameId, manifest) : [])).map(spotInfo),
    rules: economy.rules.filter((r) => r.on && !lacks.has(r.id)).map((r) => gameRule(r)), waiting: economy.rules.filter((r) => r.on && lacks.has(r.id)).map((r) => r.id),
  }
}
type Played = ReturnType<typeof settingsFor>
/** What stands on the signs in the test: the coin itself, as for players, or an emblem of ours for a game without a coin. */
const signsFor = (gameId: string) => { const row = get<GameRow>('SELECT * FROM games WHERE id = ?', gameId); return row ? signsWithLogo({ ...row, settings: settingsOf(row) }) : standIn() }

/** Only whether a run comes out the same twice, for a version that is live without an answer to that. */
export async function sameTwice(gameId: string, dir: string, seconds?: number, signal?: AbortSignal): Promise<SameTest> {
  const m = readManifest(dir)
  if ('error' in m) throw new Error(m.error)
  return comesOutSame(gameId, dir, settingsFor(gameId, m.manifest, readFileSync(path.join(dir, 'main.js'), 'utf8'), {}), signal, seconds)
}

/**
 * Plays the build in dir (manifest.json, main.js, assets/) and reports what happened. A report only says what is known about
 * the game. When this machine was too slow to find out, it throws TooSlowHere instead.
 */
export async function playtest(gameId: string, dir: string, opts: PlaytestOptions = {}): Promise<PlaytestResult> {
  let game: Played | undefined
  const signs = await signsFor(gameId)
  const row = get<GameRow>('SELECT * FROM games WHERE id = ?', gameId), second = row ? secondOf(row) : null
  if (second) opts = { ...opts, prove: second.prove }
  const setUp = (manifest: Manifest) => (game = { ...settingsFor(gameId, manifest, readFileSync(path.join(dir, 'main.js'), 'utf8'), opts), signs })
  const all = () => onStage(gameId, dir, { viewport: VIEW }, opts.signal, (stage) => {
    return playOn(stage, gameId, setUp(stage.manifest), opts)
  }, { at: opts.at })
  const before = opts.after, known = before && readManifest(dir)
  if (known && 'manifest' in known) setUp(known.manifest)
  let { crashed, lost, seen, ...result } = before ? { ...before, report: { ...before.report }, crashed: false, lost: false, seen: before.seen ?? [] } : await timed('play', all, (r) => ({ ok: r.report.ok }))
  // A page also crashes when other programs leave it no memory. Twice in a row is the game.
  if (crashed || lost) ({ crashed, lost, seen, ...result } = await timed('play', all, (r) => ({ ok: r.report.ok })))
  if (lost && result.report.software) throw Object.assign(new TooSlowHere('The part of the browser that draws ended twice on this machine. It may be short of memory.'), { where: result.where })
  if (lost) Object.assign(result.report, { ok: false, reasons: [...result.report.reasons, 'The graphics card gave up twice. Look for an endless loop in a shader, or for pictures and models that take too much memory.'] })
  // The browser above is closed by now. Two of them at once would wait for each other.
  if (second) {
    const m = readManifest(dir), proven = (idle?: Seen) => ('manifest' in m ? provenIn(row!.template as TemplateId, second, dir, m.manifest, seen, idle) : [])
    result.report.second = proven()
    // What also happens to somebody who presses nothing comes from a clock and from no player.
    const until = Math.max(0, ...seen.filter((x) => result.report.second!.includes(x.key)).map((x) => latest(x.ms)))
    if (until && result.report.ok && game && !opts.quick) result.report.second = proven(await timed('alone', () => rungAlone(gameId, dir, game!, second.prove, until, opts)))
  }
  if (opts.twice && !opts.quick && result.report.ok && game) result.report.again = await timed('twice', () => comesOutSame(gameId, dir, game!, opts.signal), (a) => ({ same: a.same, runs: a.runs }))
  return { ...result, seen }
}

/** Moments that ring in this build while nobody plays: the file for players, one press to start a run, and nothing after that. When it cannot be found out, there is nothing to say against the game. */
async function rungAlone(gameId: string, dir: string, game: Played, prove: string[], ms: number, { signal, at }: PlaytestOptions): Promise<Seen> {
  try {
    return await onStage(gameId, dir, { viewport: VIEW }, signal, async (stage) => { const { t } = await visit(stage, game, 'alone', ms / 1000, signal, undefined, prove); return [...t.seen].map(([key, ms]) => ({ key, ms })) }, { at })
  } catch (e) {
    if (signal?.aborted) throw e
    return []
  }
}

async function playOn(stage: Stage, gameId: string, game: Played, opts: PlaytestOptions): Promise<PlaytestResult & { crashed: boolean; lost: boolean; seen: Seen }> {
  opts.begun?.()
  const started = Date.now(), { signal } = opts
  const first = await visit(stage, game, 'bot', opts.seconds ?? PLAY_SECONDS, signal, opts.seek, opts.prove), { t, report } = first
  let { crashed } = first, { lost } = t
  // Players come back with what they have saved, with what an older version has saved for them, and with what somebody made up.
  if (report.ok && !lost && t.saved) {
    report.save = t.saved
    for (const { save, what } of savesToTry(gameId, t.saved)) {
      // Two games at once would make both of them slow.
      for (const p of stage.context.pages()) await Promise.race([p.close().catch(() => {}), sleep(3000)])
      const next = await visit(stage, { ...game, save, spots: [], rules: [] }, 'on', SAVED_SECONDS, signal), r = next.report
      crashed ||= next.crashed; lost ||= next.t.lost
      // Whether something can be seen was decided above.
      const wrong = [...r.errors.map((e) => `Error (${e.phase}): ${e.message}`), ...(r.errors.length ? [] : r.reasons.filter((x) => !r.blank || !x.startsWith('The screen')))]
      report.errors.push(...r.errors)
      if (wrong.length) { report.ok = false; report.reasons.push(...wrong.slice(0, 3).map((x) => `Opened again ${what}: ${x}`)); break }
    }
  }
  report.durationMs = Date.now() - started
  return { report, screenshot: t.sought ?? t.shot, where: stage.where, crashed, lost, seen: [...t.seen].map(([key, ms]) => ({ key, ms })) }
}

/** alone: nobody plays. */
type How = 'bot' | 'on' | 'alone'
/** One player who opens the game and plays for so many seconds. */
async function visit(stage: Stage, game: Played, how: How, seconds: number, signal?: AbortSignal, seek?: string, prove?: string[]): Promise<{ t: Tester; report: PlaytestReport; crashed: boolean }> {
  const t = new Tester(stage, game, how, seek, prove)
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<'late'>((r) => { timer = setTimeout(() => r('late'), CAP_MS) })
  const work = t.play(seconds)
  work.catch(() => {})
  let crashed = false, end: Awaited<typeof work> | 'late' = undefined
  try {
    // A game stuck in an endless loop blocks every call into the page.
    end = await Promise.race([work, t.stuck(), late])
    if (t.gone) crashed = true
  } catch (e) {
    if (signal?.aborted) throw new Error('Stopped')
    if (stage.gone()) throw e
    crashed = true
    t.reasons.push(`The browser page crashed while playing: ${(e as Error).message.split('\n')[0]!.slice(0, 160)}`)
  } finally {
    clearTimeout(timer)
  }
  const report = t.report(stage.browser, 0)
  // Long enough. What was seen until now is the answer, if it is one.
  if (report.ok && !t.seenAll()) throw new TooSlowHere(`This machine was too slow to ${end === 'late' ? `finish a playtest in ${CAP_MS / 60_000} minutes` : 'take a picture of the game'}. That says nothing about the game.`)
  return { t, report, crashed }
}

const FULL = 'The game keeps more and more memory. Phones and small computers end it after a while. Let go of what is no longer needed: disposeTree(object) for what leaves the world, and no list that only grows.'

class Tester {
  reasons: string[] = []
  readyMs: number | null = null
  /** The canvas lost its graphics card, or the program that stands in for one. */
  lost = false
  shot: Buffer | null = null
  /** The picture of what somebody looks for, see PlaytestOptions.seek. */
  sought: Buffer | null = null
  private soughtAt = 0
  /** Moments that prove the second game of a mix, and how long after the start of a run each was seen, in milliseconds. */
  seen = new Map<string, number>()
  /** The last thing the game wanted to keep, or null when it keeps nothing. */
  saved: string | null = null
  private errors = new Map<string, PlaytestError>()
  private runStarted = false
  private runsEnded = 0
  private bestScore = 0
  private fps: { fps: number; low: number }[] = []
  private drawCalls = 0
  private triangles = 0
  private software: boolean
  private blocked: Set<string>
  private pulse: Pulse | null = null
  private started!: (p: Pulse) => void
  private watched = new Promise<Pulse>((r) => { this.started = r })
  /** How much the picture varies. Null until one could be read. */
  private variance: number | null = null
  private cost: number | null = null
  private code: number | null = null
  /** What the main thread had worked when the game began to be played, and when the last report of the engine came. */
  private worked = { from: 0, to: 0 }
  private memory: { at: number; bytes: number }[] = []
  private still = false
  private shaders: number | undefined
  /** Files that are on their way. */
  private loading = 0
  /** It had its time to get ready. */
  private gaveUp = false
  private player: GamePlayer
  private finished = false
  private stands: { id: string; state: string }[] = []
  private happened = { moments: [] as string[], rules: [] as string[] }

  constructor(private stage: Stage, private game: Played, private how: How, private seek?: string, private prove: string[] = []) {
    this.software = stage.software
    this.blocked = stage.blocked
    this.player = { balance: 0, tier: game.economy.tiers[0]!, groups: [], badges: [], inventory: {} }
  }

  private fail(message: string, stack: string, phase: string) {
    const key = message.replace(/\d+/g, '0')
    const old = this.errors.get(key)
    if (old) old.count++
    else if (this.errors.size < 20) this.errors.set(key, { message: message.slice(0, 300), stack: stack.slice(0, 1500), phase, count: 1 })
  }

  /** The process of the game has ended. Another program may have needed its memory, so that is only believed the second time. */
  gone = false

  /** Waits until the game hangs, for as long as it takes. */
  async stuck(): Promise<void> {
    const { kind, where } = await (await this.watched).stuck
    if (kind === 'gone') { this.gone = true; this.reasons.push('The browser page crashed while playing. Look for something that grows without an end.'); return }
    this.reasons.push(kind === 'memory' ? FULL : kind === 'picture' ? 'The game froze in the middle of a picture. Look for an endless loop in a shader.' : `The game froze and stopped answering. Look for an endless loop.${where ? ` It hangs in ${where}.` : ''}`)
  }

  /** It ran and there was something to see. */
  seenAll() { return this.runStarted && this.variance !== null }

  async play(seconds: number): Promise<void> {
    const page = await this.stage.context.newPage()
    const arrived = () => { this.loading-- }
    page.on('request', () => { this.loading++ }).on('requestfinished', arrived).on('requestfailed', arrived)
    page.on('pageerror', (e) => this.fail(e.message, e.stack ?? '', 'uncaught'))
    page.on('response', (r) => { if (r.status() === 404 && !r.url().endsWith('/favicon.ico')) this.fail(`Missing file: ${new URL(r.url()).pathname.replace(/^\/api\/play\/[^/]+\/test\//, '')}`, '', 'load') })
    page.on('console', (m) => {
      const text = m.text()
      if (/context.lost/i.test(text)) { this.lost = true; return }
      if (m.type() !== 'error') return
      if (/Content Security Policy/i.test(text)) this.blocked.add(text.slice(0, 200))
      // three.js reports broken shaders here and then draws nothing.
      else if (/shader|WebGL(?!.*(performance|GPU stall))/i.test(text)) this.fail(text.slice(0, 300), text, 'graphics')
    })
    page.on('dialog', (d) => void d.dismiss().catch(() => {}))

    const start = Date.now()
    const pulse = (this.pulse = await this.stage.watch(page))
    pulse.much = this.software ? LONG_TASK.software : LONG_TASK.card
    this.started(pulse)
    const began = pulse.now()
    await page.goto(this.stage.url(this.how === 'alone' ? undefined : this.how), { waitUntil: 'commit' })
    while (this.readyMs === null && (this.loading > 0 && Date.now() - start < readyMsOf(this.game.look) * 3 || !pulse.had(began, readyMsOf(this.game.look), READY_WORK, this.software))) { await this.read(page, start); await sleep(100) }
    if (this.readyMs === null) { this.gaveUp = true; await this.snapshot(page); return }

    const { economy, symbol, spots, rules } = this.game
    if (this.prove.length) await this.listen(page)
    await this.post(page, { t: 'init', v: BRIDGE_VERSION, symbol, player: this.player, items: economy.items, tiers: economy.tiers, muted: true, practice: true, spots, rules })
    const frame = page.frames().find((f) => f !== page.mainFrame()), count = async () => { const n = frame && await framesOf(frame).catch(() => null); return typeof n === 'number' ? n : null }
    const drawn = await count(), before = pulse.now()
    this.worked.from = pulse.main
    if (this.how === 'alone') return this.standBy(page, start, seconds * 1000)
    await this.useHands(page, start, seconds * 1000)
    await this.read(page, start)
    if (this.prove.length) await this.lookForSecond(page)
    pulse.playing = false
    // Up to one more report was on its way.
    if (this.fps.length) this.code = ((this.worked.to - this.worked.from) * 1000) / ((this.fps.length + 0.5) * REPORT_SECONDS)
    if (this.software && this.fps.length) {
      const now = await count(), guess = (Date.now() - before.at) / 1000 * this.average()!
      this.cost = ((pulse.work - before.work) * 1000) / Math.max(1, now !== null && drawn !== null ? now - drawn : guess)
    }
    await this.weigh()
    for (let i = 0; i < 2 && (this.more() ?? 0) > MOST_MORE; i++) {
      for (const until = Date.now() + MORE_MS; Date.now() < until; await sleep(300)) await this.read(page, start)
      await this.weigh()
    }
    await this.snapshot(page)
    this.still = await this.drawsNoMore(page)
    if (this.software && this.how === 'bot') await this.tryShaders(page)
    const told = await page.frames().find((f) => f !== page.mainFrame())?.evaluate((): DOMStringMap => ({ ...document.querySelector<HTMLElement>('.cg')?.dataset })).catch((): DOMStringMap => ({})) ?? {}
    const pairs = (s: string | undefined) => (s ?? '').split(' ').filter(Boolean).map((x) => x.split(':') as [string, string])
    const states = new Map(pairs(told.spots))
    this.stands = spots.filter((s) => s.place === 'world').map((s) => ({ id: s.id, state: states.get(s.id) ?? 'missing' }))
    this.happened = { moments: pairs(told.moments).map(([k]) => k), rules: pairs(told.rules).map(([k]) => k) }
    this.finished = true
  }

  /** This machine drew with short shaders. Players with a graphics card get the full ones, so those are built once as well. */
  private async tryShaders(page: Page) {
    const told = await page.frames().find((f) => f !== page.mainFrame())?.evaluate(() => (window as unknown as { plootShaders?: () => Promise<{ tried: number; broken: string[] }> }).plootShaders?.()).catch(() => undefined)
    if (!told) return
    this.shaders = told.tried
    // The short one of a broken shader mostly fails as well, and then three.js has told us already.
    const said = [...this.errors.values()].filter((e) => e.phase === 'graphics').map((e) => e.stack).join()
    for (const why of told.broken) if (!said.includes(/ERROR: 0:\d+: (.*?)(?= ERROR| In this line|$)/.exec(why)?.[1] ?? why)) this.fail(`A shader does not build on a graphics card, and what it should draw is missing there. ${why}`, '', 'graphics')
  }

  /** Counts what the game keeps in memory. */
  private async weigh() {
    const bytes = await this.pulse!.kept().catch(() => null)
    if (bytes !== null) this.memory.push({ at: Date.now(), bytes })
  }

  /** Megabytes a second that it keeps more, in the calmest part of the test. Something that is loaded once is no leak. */
  private more(): number | null {
    const rates = this.memory.slice(1).map((m, i) => (m.bytes - this.memory[i]!.bytes) / 1024 ** 2 / ((m.at - this.memory[i]!.at) / 1000))
    return rates.length > 1 && this.memory.at(-1)!.bytes - this.memory[0]!.bytes > LEAST_MORE * 1024 ** 2 ? Math.min(...rates) : null
  }

  /** The engine draws all the time, also menus and pauses. A game that has broken that shows its last picture for ever. */
  private async drawsNoMore(page: Page): Promise<boolean> {
    const frame = page.frames().find((f) => f !== page.mainFrame()), since = this.pulse!.now()
    while (frame) {
      const seen = await pictures(frame).catch(() => null)
      if (seen !== null || this.pulse!.had(since, 0, PLAY_WORK, this.software)) return seen === 'still'
    }
    return false
  }

  private average() { return this.fps.length ? this.fps.reduce((s, f) => s + f.fps, 0) / this.fps.length : null }

  /** Real mouse and keyboard on top of the engine's bot, so input handlers run too. */
  private async useHands(page: Page, start: number, ms: number) {
    const began = Date.now(), since = this.pulse!.now()
    const { width, height } = VIEW
    const keys = ['KeyW', 'KeyD', 'Space', 'KeyW', 'KeyA', 'ShiftLeft', 'KeyS', 'ArrowUp', 'ArrowRight', 'KeyE', 'KeyR', 'KeyQ', 'ArrowLeft', 'Digit1', 'Digit2']
    const tries: GameRule[] = [...this.game.rules]
    /** All of them have to fit into the second half. A step takes about a third of a second. */
    const perStep = Math.max(1, Math.ceil(tries.length / Math.max(1, ms / 1000 - 3)))
    let upgraded = false
    let step = 0
    await sleep(700)
    // On a slow machine a few seconds hold only a few pictures. There it goes on until the game has shown a run, or had its share.
    // The seconds of the game count: where a picture takes three seconds, the game lives through one of them.
    const lived = () => this.fps.length * REPORT_SECONDS >= Math.max(REPORT_SECONDS, ms / 1000 - 2 * REPORT_SECONDS)
    const enough = () => Date.now() - began >= ms && ((this.runStarted && lived() && upgraded && !tries.length) || this.pulse!.had(since, ms, PLAY_WORK, this.software))
    this.pulse!.playing = true
    while (!enough()) {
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
      await this.look(page)
      if (!this.memory.length && this.runStarted && Date.now() - began > ms / 5) await this.weigh()
      if (!upgraded && Date.now() - began > ms / 2) {
        upgraded = true
        // Second half: the best holder tier with everything bought, so perk and item code runs.
        await this.weigh()
        await this.snapshot(page)
        const { tiers, groups, items } = this.game.economy
        const top = tiers.at(-1)!
        this.player = { balance: top.minHold, tier: top, groups: groups.map((g) => g.name), badges: ['Playtester'], inventory: Object.fromEntries(items.map((i) => [i.id, i.kind === 'consumable' ? 3 : 1])) }
        await this.post(page, { t: 'player', player: this.player })
        if (this.game.spots.length) await this.post(page, { t: 'packOpened', card: { name: 'Moss Golem', rarity: 'Common' } })
      }
      // Most rules would never happen in twenty seconds, so each one is carried out once.
      step++
      const steps = Math.max(1, Math.floor((began + ms - Date.now()) / ((Date.now() - began) / step)))
      if (upgraded) for (const r of tries.splice(0, Math.max(perStep, Math.ceil(tries.length / steps)))) await this.post(page, { t: 'try', ruleId: r.id })
    }
  }

  /** Presses play and then nothing, until the run is so many milliseconds old. */
  private async standBy(page: Page, start: number, ms: number) {
    const since = this.pulse!.now(), { width, height } = VIEW
    let began = 0
    for (let step = 0; began ? Date.now() - began < ms : !this.pulse!.had(since, 20_000, PLAY_WORK, this.software); step++) {
      if (!began && step % 4 === 0) await (step % 8 ? page.keyboard.press('Enter') : page.mouse.click(width / 2, height / 2))
      await sleep(250)
      await this.read(page, start)
      if (this.runStarted) began ||= Date.now()
      await this.lookForSecond(page)
    }
    await this.snapshot(page)
  }

  private post(page: Page, m: HostToGame) {
    return page.evaluate((x) => (window as unknown as { send(m: unknown): void }).send(x), m as unknown)
  }

  private async read(page: Page, start: number) {
    const raw = await page.evaluate(() => (window as unknown as { take(): string }).take())
    for (const data of JSON.parse(raw) as unknown[]) {
      const m = parseGameMessage(data)
      if (!m) continue
      if (m.t === 'hello') await this.post(page, { t: 'setup', ...this.game.setup, save: this.game.save, signs: this.game.signs })
      else if (m.t === 'save') this.saved = m.text
      else if (m.t === 'ready') this.readyMs ??= Date.now() - start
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
      else if (m.t === 'perf') { this.fps.push({ fps: m.fps, low: m.low }); this.worked.to = this.pulse!.main; this.drawCalls = Math.max(this.drawCalls, m.drawCalls); this.triangles = Math.max(this.triangles, m.triangles) }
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

  /** A picture two seconds after the moment that somebody looks for, when a player has had a look around. */
  private async look(page: Page) {
    if (this.prove.length) await this.lookForSecond(page)
    if (!this.seek || this.sought) return
    if (!this.soughtAt) {
      const told = await page.frames().find((f) => f !== page.mainFrame())?.evaluate(() => document.querySelector<HTMLElement>('.cg')?.dataset.moments ?? '').catch(() => '')
      if (told?.split(' ').some((m) => m.startsWith(`${this.seek}:`))) this.soughtAt = Date.now()
    } else if (Date.now() - this.soughtAt > 2000) this.sought = await page.screenshot({ type: 'jpeg', quality: 72, timeout: 20_000 }).catch(() => null)
  }

  /** The page around the game writes down when a run begins and when one of these moments rings. A look from outside comes late on a slow machine. */
  private async listen(page: Page) {
    await page.evaluate(() => {
      const w = window as unknown as { heard: [string, number][] }
      w.heard = []
      addEventListener('message', (e: MessageEvent<{ t?: unknown; key?: unknown } | null>) => { const m = e.data; if (m?.t === 'runStart') w.heard.push(['', Date.now()]); else if (m?.t === 'rang' && w.heard.length < 5000) w.heard.push([String(m.key), Date.now()]) })
    })
    await page.frames().find((f) => f !== page.mainFrame())?.evaluate((keys) => {
      const root = document.querySelector<HTMLElement>('.cg'), counts: Record<string, string> = {}
      if (!root) return
      new MutationObserver(() => {
        for (const x of (root.dataset.moments ?? '').split(' ')) {
          const [key, times] = x.split(':')
          if (key && keys.includes(key) && counts[key] !== times) { counts[key] = times!; parent.postMessage({ t: 'rang', key }, '*') }
        }
      }).observe(root, { attributes: true, attributeFilter: ['data-moments'] })
    }, this.prove).catch(() => {})
  }
  private async lookForSecond(page: Page) {
    let ran: number | null = null
    for (const [key, at] of await page.evaluate(() => (window as unknown as { heard?: [string, number][] }).heard ?? [])) {
      if (!key) ran = at
      else if (ran !== null) this.seen.set(key, Math.max(this.seen.get(key) ?? 0, at - ran))
    }
    // Without a place to look for, the picture shows the second half.
    this.seek ??= [...this.seen.keys()][0]
  }

  private async snapshot(page: Page) {
    const frame = page.frames().find((f) => f !== page.mainFrame())
    const variance = frame ? await canvasVariance(frame, 30_000).catch(() => null) : null
    const shot = await page.screenshot({ type: 'jpeg', quality: 72, timeout: 20_000 }).catch(() => null)
    // Keep the most interesting picture. A fade to black at the end is not a blank game.
    if (shot && (!this.shot || (variance ?? -1) >= (this.variance ?? -1))) this.shot = shot
    if (variance !== null) this.variance = Math.max(this.variance ?? 0, variance)
  }

  report(browser: string, durationMs: number): PlaytestReport {
    const reasons = [...this.reasons]
    const errors = [...this.errors.values()].sort((a, b) => b.count - a.count)
    const average = this.average()
    const low = this.fps.length ? Math.min(...this.fps.map((f) => f.low)) : null
    const blank = (this.variance ?? 0) < 4
    for (const e of errors.slice(0, 5)) reasons.push(`Error (${e.phase}${e.count > 1 ? `, ${e.count} times` : ''}): ${e.message}`)
    if (this.gaveUp) reasons.push(`The game did not become ready within ${readyMsOf(this.game.look) / 1000} seconds.`)
    else if (this.readyMs !== null) {
      if (!this.runStarted && this.finished) reasons.push('No run ever started. The game must start a run when the player presses play, and in bot mode.')
      if (blank && this.finished && this.variance !== null) reasons.push('The screen is blank or one flat colour.')
      if (this.still) reasons.push('The picture stands still. The game has stopped drawing, and players would see the last picture for ever.')
      const long = this.pulse!.long.sort((a, b) => b.seconds - a.seconds)
      if (long.length > 1) reasons.push(`The game stopped ${long.length} times in the middle of a run, for up to ${long[0]!.seconds.toFixed(1)} seconds of work at once. Spread long work over many steps, or do it in setup.${long[0]!.where ? ` The longest one was in ${long[0]!.where}.` : ''}`)
      if ((this.more() ?? 0) > MOST_MORE && !reasons.includes(FULL)) reasons.push(`${FULL} It was about ${Math.round(this.more()!)} MB more every second.`)
      if (this.software && (this.code ?? 0) > MOST_CODE) reasons.push(`The code of the game needs ${(this.code! / 1000).toFixed(1)} seconds of work for one second of the game, without drawing. No computer keeps up with that. Do less in every step.`)
      if (average !== null && average < MIN_FPS && !this.software) reasons.push(`The game runs at ${average.toFixed(1)} frames per second. It needs at least ${MIN_FPS}.`)
    }
    return {
      ok: reasons.length === 0, reasons, readyMs: this.readyMs, runStarted: this.runStarted, runsEnded: this.runsEnded, bestScore: this.bestScore, errors,
      blocked: [...this.blocked].slice(0, 10), blank, fps: average === null ? null : { average: Math.round(average * 10) / 10, low: Math.round(low! * 10) / 10 },
      code: this.code === null ? null : Math.round(this.code), longest: Math.round((this.pulse?.longest ?? 0) * 1000), memory: this.memory.length ? { now: Math.round(this.memory.at(-1)!.bytes / 1024 ** 2), more: Math.round((this.more() ?? 0) * 10) / 10 } : null,
      software: this.software, ...(this.software && { cost: this.cost === null ? null : Math.round(this.cost), shaders: this.shaders }), look: this.game.look, drawCalls: this.drawCalls, triangles: this.triangles, stands: this.stands, ...this.happened, waiting: this.game.waiting, browser, durationMs,
    }
  }
}

/** Copies the canvas of the engine, or else the largest one, right after the game drew it, so overlays do not count as a picture. A game may keep a larger one of its own, like the tube of a rifle's glass. Null when it could not be read in time, 0 without a canvas. */
async function canvasVariance(frame: Frame, ms: number): Promise<number | null> {
  const png = await Promise.race([
    // No named functions in here: tsx marks them with a helper that the page does not have.
    frame.evaluate(async () => {
      for (let left = 30; ; left--) {
        // Taken before the game began, because one that has broken this clock would never answer here.
        await new Promise((r) => ((window as Window & { __plootSeen?: { raf: typeof requestAnimationFrame } }).__plootSeen?.raf ?? requestAnimationFrame)(r))
        const from = document.querySelector<HTMLCanvasElement>('canvas.cg-canvas') ?? [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0]
        if (!from || !from.width || !from.height) return 'none'
        const to = document.createElement('canvas')
        to.width = 96
        to.height = 54
        const c = to.getContext('2d', { willReadFrequently: true })!
        c.drawImage(from, 0, 0, 96, 54)
        try {
          // A canvas is empty in every frame in which the game did not draw, and in a test it leaves some out.
          const [first, ...rest] = new Uint32Array(c.getImageData(0, 0, 96, 54).data.buffer)
          if (!left || rest.some((p) => p !== first)) return to.toDataURL('image/png')
        } catch { return 'none' }
      }
    }),
    sleep(ms).then(() => ''),
  ])
  if (png === 'none') return 0
  if (typeof png !== 'string' || !png.startsWith('data:image/png;base64,')) return null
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

/** What our test of playing together found, for the builder. */
export const describeRooms = (tests: readonly RoomTest[]) =>
  tests.map((t) => `playing together, ${t.way === 'team' ? 'as a team' : `against each other (${t.as})`}${t.like ? `. ${t.like}` : ''}: ${t.ok ? 'works' : t.unsure ? 'could not be tested, because this machine is too slow right now. That says nothing about the game, and it is tested again later' : `does not work\n${t.reasons.map((x) => `- ${x}`).join('\n')}`}`).join('\n')

/** The report as text for the builder. */
export function describeReport(r: PlaytestReport): string {
  const lines = [
    r.ok ? 'PASSED' : `FAILED\n${r.reasons.map((x) => `- ${x}`).join('\n')}`,
    `ready: ${r.readyMs === null ? 'never' : `${r.readyMs} ms`}, run started: ${r.runStarted ? 'yes' : 'no'}, runs ended: ${r.runsEnded}, best bot score: ${r.bestScore}`,
    r.fps ? `fps${r.software ? ' (no graphics card on this machine, and at most 10 in a test. Players get many times more)' : ''}: average ${r.fps.average}, low ${r.fps.low}` : 'fps: not reported',
    `draw calls${r.software ? ' without shadows' : ''}: ${r.drawCalls}, triangles: ${r.triangles}`,
  ]
  if (r.software) lines.push(`This machine has no graphics card, so the engine drew its plain look: no shadows, reflections, photos on surfaces or film effects. Players with a graphics card see all of it. Judge shapes, colours and places by the screenshot, not the light, and change nothing only because these are missing.${r.shaders ? ` The ${r.shaders} full shaders were built too.` : ''}`)
  for (const s of r.stands) lines.push(`pack spot ${s.id}: ${STAND[s.state] ?? 'has a stand, but no run was long enough to try it'}`)
  if (r.moments.length) lines.push(`moments that happened: ${r.moments.join(', ')}. The others may just need more time than this test has`)
  if (r.rules.length) lines.push(`rules of the creator that were tried: ${r.rules.join(', ')}`)
  if (r.waiting.length) lines.push(`rules of the creator this build does not carry out yet: ${r.waiting.join(', ')}`)
  if (r.rooms?.length) lines.push(describeRooms(r.rooms))
  if (r.save) lines.push(describeSave(r.save))
  const twice = describeSame(r.again)
  if (twice) lines.push(twice)
  if (r.blocked.length) lines.push(`Blocked by the sandbox:\n${r.blocked.map((b) => `- ${b}`).join('\n')}`)
  for (const e of r.errors.slice(0, 5)) if (e.stack) lines.push(`Stack for "${e.message}":\n${e.stack.split('\n').slice(0, 8).join('\n')}`)
  return lines.join('\n')
}
