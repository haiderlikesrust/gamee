import * as THREE from 'three'
import { AudioEngine } from './audio'
import { BoardKit, type BoardCtx } from './board'
import { Cast } from './cast'
import { Coin } from './coin'
import { creature } from './creatures'
import { openWorld } from './cutaway'
import { frameCrowds } from './crowd'
import { Effects } from './fx'
import { Hud } from './hud'
import { Input } from './input'
import { checkManifest } from './manifest'
import { loadTexture, shared, textureLoads } from './materials'
import { angleDelta, clamp, Rng } from './math'
import { Mobs, Nav, Pickups, Waves } from './mobs'
import { Offers } from './offer'
import { viewModel } from './hands'
import { autopilot, movers } from './movers'
import { Physics } from './physics'
import { FirstPerson, Runner, ThirdPerson, titleCamera, Vehicle, type Player } from './players'
import { Renderer } from './render'
import { Boosts, Rulebook, Score, withSetup, type Happening } from './rules'
import { Sky } from './sky'
import { Spots } from './spots'
import { lookIn, type GameRule, type GameThen, type OpenedCard } from '../../src/lib/bridge'
import type { Without } from '../../src/lib/types'
import type { Bot, Ctx, Game, Run, Time } from './types'
import { World } from './world'

/** Checks a game description and returns it. The default export of main.js. */
export function defineGame(game: Game): Game {
  for (const k of ['setup', 'startRun', 'update'] as const) if (typeof game?.[k] !== 'function') throw new Error(`defineGame needs a ${k} function`)
  return { ...game, manifest: checkManifest(game.manifest) }
}

const STEP = 1 / 60
const facts = (o: Record<string, string | number>) => Object.entries(o).map(([k, v]): [string, string] => [k, typeof v === 'number' ? Math.round(v).toLocaleString('en-US') : v])
/** Chrome refuses focus from a frame the player has not touched yet. */
const focusOn = (el: HTMLElement) => { if (document.hasFocus()) el.focus({ preventScroll: true }) }
type Phase = 'load' | 'setup' | 'update' | 'event'
type State = 'title' | 'playing' | 'ending' | 'paused' | 'over' | 'broken'

/** Blends objects between fixed updates so motion is smooth on any screen. */
class Smoother {
  private list: { o: THREE.Object3D; pp: THREE.Vector3; pq: THREE.Quaternion; cp: THREE.Vector3; cq: THREE.Quaternion; ce: THREE.Euler; fresh: boolean }[] = []
  private set = new WeakSet<THREE.Object3D>()
  private blended = false
  add(o: THREE.Object3D) { if (this.set.has(o)) return; this.set.add(o); this.list.push({ o, pp: o.position.clone(), pq: o.quaternion.clone(), cp: o.position.clone(), cq: o.quaternion.clone(), ce: o.rotation.clone(), fresh: true }) }
  /** Puts real transforms back before game code runs. Angles go back as they were written: read from the quaternion, a turn over 90 degrees comes out as three angles, and changing one of them mirrors the object. */
  restore() { if (!this.blended) return; this.blended = false; for (const e of this.list) { e.o.position.copy(e.cp); e.o.rotation.copy(e.ce) } }
  before() { let n = 0; for (const e of this.list) { if (!e.o.parent) { this.set.delete(e.o); continue } this.list[n++] = e; e.pp.copy(e.o.position); e.pq.copy(e.o.quaternion) } this.list.length = n }
  apply(alpha: number) {
    for (const e of this.list) {
      e.cp.copy(e.o.position); e.cq.copy(e.o.quaternion); e.ce.copy(e.o.rotation)
      // New objects and teleports must not streak across the screen.
      if (e.fresh || e.pp.distanceToSquared(e.cp) > 9) { e.pp.copy(e.cp); e.pq.copy(e.cq); e.fresh = false }
      e.o.position.lerpVectors(e.pp, e.cp, alpha); e.o.quaternion.slerpQuaternions(e.pq, e.cq, alpha)
    }
    this.blended = true
  }
}

/** The page has shown what was changed a moment ago. In a hidden tab nothing is drawn, so that waits no longer than a tenth of a second. */
const drawn = () => new Promise<void>((done) => { const t = setTimeout(done, 100); requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(t); done() })) })

let booted = false

/** Starts the game in this page. index.html calls it once. */
export async function boot(source: Game | (() => Promise<Game | { default: Game }>)): Promise<void> {
  if (booted) return
  booted = true
  document.documentElement.style.cssText += ';margin:0;height:100%;overflow:hidden'; document.body.style.cssText += ';margin:0;height:100%;overflow:hidden'
  const coin = new Coin(), asked = coin.setup()

  // ---- Errors ---------------------------------------------------------------
  const seen = new Set<string>()
  const report = (e: unknown, phase: Phase) => {
    const err = e instanceof Error ? e : new Error(String(e))
    const stack = err.stack ?? '', key = `${err.message.replace(/\d+/g, '0')}|${stack.split('\n').find((l) => /:\d+:\d+/.test(l)) ?? ''}`
    if (seen.has(key) || seen.size > 40) return
    seen.add(key)
    console.error(`[${phase}]`, err)
    coin.send({ t: 'error', message: err.message.slice(0, 400) || 'Unknown error', stack: stack.slice(0, 3000), phase })
  }
  addEventListener('error', (e) => { if (e.error || e.message) report(e.error ?? new Error(e.message), 'event') })
  addEventListener('unhandledrejection', (e) => report(e.reason, 'event'))

  let game: Game
  try { const g = typeof source === 'function' ? await source() : source; game = 'default' in g ? g.default : g; if (!game?.manifest) throw new Error('main.js must default-export defineGame({ ... })') } catch (e) { report(e, 'load'); failScreen('This game could not start. The problem was reported.'); throw e }

  // The creator's numbers and light have to be there before anything is built with them.
  const given = await asked, manifest = withSetup(game.manifest, given), query = new URLSearchParams(location.search), botOn = query.get('bot') === '1', limit = Number(query.get('limit')) || 0
  if (game.practiceItems && !coin.hosted) coin.items = game.practiceItems

  // ---- Systems --------------------------------------------------------------
  let state: State = 'title'
  let started = 0, finalScore = 0, acc = 0, frozen = 0, slowLeft = 0, slowTo = 1, endLeft = 0, best = 0, failures = 0, lost = false, idleT = 0, autoT = 0, wantStart = false
  let timers: { at: number; every: number; fn: () => void }[] = []
  let owned: unknown[] = []
  let endInfo: { title: string; facts: [string, string][] } = { title: '', facts: [] }

  const act = { play: () => start(), resume: () => resume(), end: () => { if (state === 'paused') { run.end({ title: 'Run ended' }); endLeft = 0; state = 'ending' } } }
  const root = document.body
  const hud = new Hud(root, manifest, coin, act)
  let renderer: Renderer
  try { renderer = new Renderer(hud.root) } catch (e) { report(e, 'setup'); hud.loaded(); failScreen((e as Error).message); throw e }
  hud.root.prepend(renderer.canvas)
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1, 0.05, 900)
  camera.position.set(0, 6, 14); scene.add(camera)
  const input = new Input(renderer.canvas, hud.root), audio = new AudioEngine(), physics = new Physics(), sky = new Sky(scene, renderer, manifest.theme, lookIn(given.look, manifest.without)), world = new World(scene, physics, manifest.theme), fx = new Effects(scene, physics, camera, renderer.post.tint), smoother = new Smoother()
  hud.attach(input, audio, fx)
  world.onDynamic = (o) => smoother.add(o); world.sky = sky

  const time: Time = {
    now: 0, dt: STEP, real: 0, scale: 1,
    slow(scale, seconds) { slowTo = clamp(scale, 0.02, 4); slowLeft = seconds }, hitStop(seconds) { frozen = Math.max(frozen, Math.min(0.25, seconds)) },
    after(seconds, fn) { const t = { at: time.now + seconds, every: 0, fn }; timers.push(t); return () => { timers = timers.filter((x) => x !== t) } },
    every(seconds, fn) { const t = { at: time.now + seconds, every: Math.max(STEP, seconds), fn }; timers.push(t); return () => { timers = timers.filter((x) => x !== t) } },
  }

  let book = new Score(manifest.scoring), active = false, multiplier = 1, runStart = 0
  /** This run was started with a button of hud.modes that is `casual`: nothing counts in it. */
  let casual = false
  const boosts = new Boosts()
  const run: Run = {
    get active() { return active }, get mode() { return hud.mode }, get score() { return book.total }, get seconds() { return time.now }, get multiplier() { return multiplier * boosts.times('score') }, lives: 0,
    boost: (what) => boosts.times(what),
    add(points) { if (!active || opening || casual || !(points > 0)) return 0; const p = book.add(points, multiplier, boosts.best('score')); hud.score(book.total); return p },
    useLife() { if (run.lives <= 0) return false; run.lives--; hud.lives(run.lives); return true },
    end(o = {}) {
      if (!active) return
      if (!casual) rules.end()
      active = false
      const seconds = (performance.now() - runStart) / 1000, result = book.close(Math.max(0.5, Math.min(seconds, time.now + 0.5)), rules.rules)
      finalScore = result.score
      endInfo = { title: o.title ?? 'Run finished', facts: facts(o.facts ?? {}) }
      coin.send({ t: 'runEnd', ...result, durationMs: Math.round(seconds * 1000) })
      state = 'ending'; endLeft = clamp(o.hold ?? 1.5, 0, 6); time.slow(clamp(o.slow ?? 0.35, 0.05, 1), Math.max(0, endLeft - 0.3)); hud.clock(null)
      audio.play(finalScore > best ? 'win' : 'lose'); audio.intensity(0.15); input.capture(false); hud.crosshair(null); hud.prompt(null)
      guard('update', () => { const f = game.endRun?.(ctx); if (f) endInfo.facts.push(...facts(f)) })
    },
    own(thing) { owned.push(thing); return thing },
  }

  // ---- Rules of the creator -----------------------------------------------------
  const words = new Map<string, (h: Happening) => void>(), cards: ((c: OpenedCard) => void)[] = []
  /** Gives health back in a game where nobody walks: a gate, a player at a table. */
  let mend: ((share: number) => void) | null = null
  /** While a game hears about an opened pack. Bought luck must not turn into points or a rule. */
  let opening = false
  const fired: Record<string, number> = {}, rang: Record<string, number> = {}
  /** Lets the playtest see which moments the game really has and which rules ran. */
  const tell = () => { hud.root.dataset.moments = Object.entries(rang).map(([k, n]) => `${k}:${n}`).join(' '); hud.root.dataset.rules = Object.entries(fired).map(([k, n]) => `${k}:${n}`).join(' ') }
  const carryOut = (rule: GameRule, t: GameThen, how: Happening) => {
    if (t.do === 'say') return hud.toast(t.text, { seconds: 5 })
    if (t.do === 'pack') return void offers.offer()
    if (casual) return
    if (t.do === 'words') { const fn = words.get(rule.id); if (fn) guard('update', () => fn(how)); return }
    if (!active) return
    // What the game says it does not have stays as it is. The site offers none of it, so this is for rules from before.
    if (manifest.without.includes(t.do === 'boost' ? t.what : (t.do as Without))) return
    if (t.do === 'look') { const look = lookIn(t, manifest.without); if (look.time || look.weather) sky.look(look); return }
    if (t.do === 'points') { book.give(t.points, rule.id); hud.score(book.total); hud.toast(`+${t.points.toLocaleString('en-US')} ${manifest.scoring.label.toLowerCase()}`, { tone: 'good', seconds: 2 }); return }
    if (t.do === 'life') { run.lives += t.lives; hud.lives(run.lives); hud.toast(`${t.lives} more ${t.lives === 1 ? hud.lifeAs.one : hud.lifeAs.many}`, { tone: 'good', seconds: 2 }); return }
    if (t.do === 'heal') { const p = ctx.player; if (mend) { guard('update', () => mend!(t.percent / 100)); return } if (!p || p.dead) return; if (p.maxHealth > 1) p.heal((p.maxHealth * t.percent) / 100); else p.safe = Math.max(p.safe, 3); fx.heal(p.position); hud.toast(p.maxHealth > 1 ? 'Health back' : 'Safe for 3 s', { tone: 'good', seconds: 2 }); return }
    // The small sign at the edge is easy to miss in a fight, so a new boost is also said once.
    if (!boosts.list.some((b) => b.rule === rule.id)) hud.toast(`${t.do === 'score' ? 'Score' : t.what === 'damage' ? 'Damage' : 'Speed'} x${+t.times.toFixed(2)} for ${t.seconds} s`, { tone: 'good', seconds: 2.4 })
    boosts.add(t.do === 'score' ? 'score' : t.what, t.times, t.seconds, rule.id); audio.play('powerup', { volume: 0.6 })
  }
  const rules = new Rulebook({
    act: carryOut,
    report(ruleId) { coin.send({ t: 'rule', ruleId }) },
    fired(rule) { fired[rule.id] = (fired[rule.id] ?? 0) + 1; tell() },
  })
  coin.onRules = (list) => rules.set(list)
  coin.onPackOpened = (card) => { opening = true; for (const fn of cards) guard('event', () => fn(card)); rules.opened(card); opening = false }
  const strange = new Set<string>()
  const moment = (key: string, value?: number | string) => {
    if (!active || opening || casual) return
    if (!manifest.moments.some((m) => m.key === key)) { if (!strange.has(key)) { strange.add(key); report(new Error(`ctx.moment("${key}"): this key is not in the moments of manifest.json`), 'update') } return }
    rang[key] = (rang[key] ?? 0) + 1; tell()
    rules.moment(key, value)
  }

  // ---- Bot --------------------------------------------------------------------
  const V = new THREE.Vector3()
  const bot: Bot = {
    active: botOn, move: (x, y) => input.botStick(x, y), look: (x, y) => input.botLook(x, y), hold: (a, on = true) => input.botHold(a, on), press: (a) => input.botPress(a),
    aimAt(p, speed = 0.22) {
      const pl = ctx.player
      if (!pl) return 0
      V.subVectors(p, pl.eye); const yaw = angleDelta(pl.yaw, Math.atan2(V.x, V.z)), pitch = Math.atan2(V.y, Math.hypot(V.x, V.z)) - pl.pitch
      input.botLook(-yaw * speed, pitch * speed)
      return Math.hypot(yaw, pitch)
    },
    goTo(p) { const pl = ctx.player; if (!pl) return 0; const dx = p.x - pl.position.x, dz = p.z - pl.position.z, d = Math.hypot(dx, dz), a = angleDelta(pl.yaw, Math.atan2(dx, dz)); input.botStick(-Math.sin(a) * Math.min(1, d), Math.cos(a) * Math.min(1, d)); return d },
  }
  /** Used when a game has no bot of its own: wanders, looks around and presses everything. */
  let bx = 0, by = 1, bl = 0
  const genericBot = () => {
    if (autopilot(ctx)) return
    const t = Math.round(time.now * 60)
    if (t % 50 === 0) { bx = Math.random() * 2 - 1; by = Math.random() * 1.6 - 0.4; bl = (Math.random() - 0.5) * 0.05 }
    const m = ctx.player ? mobs.nearest(ctx.player.position, 40) : null
    if (m) bot.aimAt(m.center(V2), 0.3); else input.botLook(bl, 0)
    input.botStick(bx, by); input.botHold('fire', t % 40 < 26); input.botHold('attack', t % 30 < 4)
    if (t % 90 === 0) input.botPress('jump'); if (t % 130 === 0) input.botPress('dodge'); if (t % 220 === 0) input.botPress('reload')
  }
  const V2 = new THREE.Vector3()

  let hands: ReturnType<typeof viewModel> | null = null, steps = 0
  const use = <T extends Player>(p: T): T => { if (ctx.player && ctx.player !== p) dropPlayer(); ctx.player = p; input.capture(p.capture && !botOn); return p }
  const dropPlayer = () => { const p = ctx.player; if (!p) return; ctx.player = null; const i = ctx.vehicles.indexOf(p as Vehicle); if (i >= 0) ctx.vehicles.splice(i, 1); p.dispose() }
  const ctx: Ctx = {
    // Filled in by BoardKit below.
    ...(null as never as BoardCtx),
    scene, camera, renderer, input, audio, fx, hud, coin, rng: new Rng(1), time, params: manifest.params, theme: manifest.theme, manifest, bot, world, sky, physics, run, player: null, vehicles: [], navGrid: null,
    mobs: null as never, pickups: null as never, topDown: null as never, flyer: null as never, armor: null as never, duel: null as never, drive: null as never, add: null as never, crowd: null as never, spot: null as never,
    firstPerson: (o) => use(new FirstPerson(ctx, o)), thirdPerson: (o) => use(new ThirdPerson(ctx, o)), runner: (o) => use(new Runner(ctx, o)),
    vehicle(o) { const v = new Vehicle(ctx, o); if (v.driven) use(v); ctx.vehicles.push(v); return v },
    viewModel(kind, colors) { hands?.object.removeFromParent(); hands?.dispose(); hands = viewModel(kind, colors); camera.add(hands.object); return hands },
    nav(o) { return world.kit.still(() => (ctx.navGrid = new Nav(physics, o))) }, waves: (o) => new Waves(ctx, o), smooth: (o) => smoother.add(o),
    texture(path, o) { if (!/^(assets|\/game-assets)\//.test(path)) throw new Error(`texture("${path}"): use a file in assets/, for example "assets/wall.webp"`); return loadTexture(path, o) },
    // The first call comes before anything is built, and before the lamps that every shader has to know.
    loading(text, share) { hud.loading(text, share); if (!ready && steps++) renderer.begin(scene, camera); return drawn() },
    moment, onRule(id, fn) { if (typeof fn !== 'function') throw new Error(`ctx.onRule("${id}", fn) needs a function`); words.set(id, fn) },
    onHeal(fn) { mend = fn },
    offerPack: (id) => active && offers.offer(id), onPack(fn) { cards.push(fn) },
    num(name) { const v = manifest.params[name]; if (typeof v !== 'number') throw new Error(`manifest.params.${name} must be a number`); return v },
  }
  const mobs = (ctx.mobs = new Mobs(ctx)), pickups = (ctx.pickups = new Pickups(ctx)), kit = new BoardKit(ctx, hud.root)
  const cast = new Cast(ctx)
  Object.assign(ctx, movers(ctx), { add: cast.add, crowd: cast.crowd })
  const spots = new Spots(ctx), offers = new Offers(ctx, hud.root); ctx.spot = spots.add
  offers.calm = () => { let calm = true; if (active && game.calm) guard('update', () => { calm = !!game.calm!(ctx) }); return calm }

  const guard = (phase: Phase, fn: () => void): boolean => { try { fn(); return true } catch (e) { report(e, phase); return false } }

  // ---- Runs -------------------------------------------------------------------
  const disposeOwned = () => { for (const o of owned) { const x = o as { dispose?: () => void; stop?: () => void; removeFromParent?: () => void; remove?: () => void }; if (x?.removeFromParent) x.removeFromParent(); if (x?.dispose) x.dispose(); else if (x?.stop) x.stop(); else if (x?.remove && !x.removeFromParent) x.remove() } owned = [] }
  function start() {
    if (!ready || lost || state === 'playing') return
    // Finish an old run first, so the page never sees two runs at once.
    if (active) run.end()
    mobs.clear(); pickups.clear(); fx.clear(); hud.reset(); spots.reset(); offers.reset(); sky.look(null); boosts.clear(); disposeOwned(); dropPlayer(); kit.clear(); world.kit.reset()
    for (const v of ctx.vehicles) v.dispose()
    ctx.vehicles.length = 0
    if (hands) { hands.object.removeFromParent(); hands.dispose(); hands = null }
    timers = []; time.now = 0; time.scale = 1; frozen = slowLeft = 0; acc = 0; failures = 0; book = new Score(manifest.scoring); started++
    ctx.rng = new Rng((Date.now() & 0xffffff) + started)
    multiplier = Math.max(1, coin.perks.scoreMultiplier); run.lives = coin.perks.extraLives
    const used: string[] = []
    casual = hud.casual
    // Something that was bought is not used up where nothing counts.
    if (!casual) for (const key of ['lives', 'score']) { const i = coin.consumables(key)[0]; if (!i || !coin.use(i.id)) continue; used.push(`${i.name} (${coin.count(i.id)} left)`); if (key === 'lives') run.lives += Math.max(1, Math.round(i.effect.value)); else multiplier *= clamp(i.effect.value, 1, 3) }
    active = true; runStart = performance.now(); state = 'playing'
    hud.show(null); hud.setPlaying(true); if (!casual) hud.score(0); if (run.lives && !casual) hud.lives(run.lives)
    camera.clearViewOffset(); camera.up.set(0, 1, 0); shape()
    input.setEnabled(true); audio.unlock(); audio.suspend(false)
    if (!guard('update', () => game.startRun(ctx))) { active = false; coin.refill(); broken(); return }
    if (ctx.player?.capture && !botOn) input.lock()
    if (used.length) hud.toast(`Used for this run: ${used.join(', ')}`, { tone: 'good' })
    raised = multiplier > Math.max(1, coin.perks.scoreMultiplier)
    coin.send({ t: 'runStart' })
    if (!casual) rules.start()
    focusOn(renderer.canvas)
    hud.paused_ = false
  }
  // Extra lives and score items bought in the middle of a run work at once. The score item counts for the whole run, as if it had been there from the start.
  let raised = false
  const stock = () => new Map(coin.items.filter((i) => i.kind === 'consumable' && (i.effect.key === 'lives' || i.effect.key === 'score')).map((i) => [i, coin.count(i.id)] as const))
  let had = stock()
  coin.on('change', () => {
    const before = had; had = stock()
    if (!active || casual) return
    for (const [i, n] of had) {
      if (n <= (before.get(i) ?? n)) continue
      if (i.effect.key === 'score' && raised) { hud.toast(`${i.name} is ready for your next run`, { tone: 'good', seconds: 4 }); continue }
      if (!coin.use(i.id)) continue
      if (i.effect.key === 'lives') { const more = Math.max(1, Math.round(i.effect.value)); run.lives += more; hud.lives(run.lives); hud.toast(`${i.name}: ${more} more ${more === 1 ? hud.lifeAs.one : hud.lifeAs.many}`, { tone: 'good', seconds: 4 }) } else {
        const times = clamp(i.effect.value, 1, 3); raised = true; multiplier *= times; book.raise(times); hud.score(book.total); hud.toast(`${i.name}: your whole run counts ${times} times`, { tone: 'good', seconds: 4 })
      }
    }
  })
  function pause(menu = true) { if (state !== 'playing') return; state = 'paused'; hud.paused_ = true; input.setEnabled(false); input.unlock(); audio.suspend(true); if (menu) hud.show('pause') }
  function resume() { if (state !== 'paused') return; state = 'playing'; hud.paused_ = false; hud.show(null); input.setEnabled(true); audio.suspend(false); if (ctx.player?.capture && !botOn) input.lock(); acc = 0; focusOn(renderer.canvas) }
  function finish() {
    state = 'over'; input.setEnabled(false); hud.setPlaying(false); hud.boss(null)
    const top = finalScore > best; if (top) best = finalScore
    hud.showOver(finalScore, top && started > 1 && finalScore > 0, endInfo.title, endInfo.facts); autoT = 0
  }
  function broken() {
    // Close the run so the page does not wait for a result that never comes.
    if (active) { active = false; coin.send({ t: 'runEnd', score: 0, plain: 0, rules: {}, durationMs: Math.round(performance.now() - runStart) }) }
    state = 'broken'; input.setEnabled(false); input.unlock(); hud.setPlaying(false); audio.suspend(true); hud.showError('It was reported and gets fixed automatically. You can try another run now.')
  }

  input.onGesture = () => audio.unlock()
  input.onPause = () => { if (state === 'playing') pause(); else if (hud.back()) return; else if (state === 'paused') resume() }
  hud.pauseTap = () => pause()
  hud.onSettings = (s) => { audio.volume = s.volume; audio.musicVolume = s.music; audio.applyVolume(); input.sensitivity = 0.0023 * Math.max(0.1, s.look); input.invertY = s.invert; fx.shakeScale = s.shake ? 1 : 0 }
  document.addEventListener('visibilitychange', () => { if (document.hidden) { if (!botOn) pause(); audio.suspend(true) } else if (state !== 'paused') audio.suspend(false); last = performance.now() })
  let first = true
  coin.onMessage = (m) => {
    if (m.t === 'init') { audio.mute(!!m.muted); hud.refresh(); if (first) first = false; if (botOn) wantStart = true }
    else if (m.t === 'mute') { audio.mute(!!m.muted); hud.refresh() }
    else if (m.t === 'given') hud.toast(String(m.text ?? '').slice(0, 120), { tone: 'good', seconds: 4 })
    else if (m.t === 'bought') rules.bought(String(m.itemId))
    else if (m.t === 'try') rules.try(String(m.ruleId))
    else if (m.t === 'pause') { if (state === 'playing') pause() }
    else if (m.t === 'resume') { if (!hud.refocus()) focusOn(renderer.canvas) }
  }
  renderer.onLost = () => { lost = true; if (state === 'playing') pause(); hud.toast('The graphics card was reset. Restoring the game.', { seconds: 5 }) }
  renderer.onRestored = () => { lost = false; sky.bake(); hud.toast('Ready again', { tone: 'good' }) }

  // ---- Loop -------------------------------------------------------------------
  const step = () => {
    time.now += STEP; shared.time.value += STEP
    world.kit.step(STEP, ctx)
    if (botOn && active) guard('update', () => { if (game.bot) game.bot(ctx); else genericBot() })
    input.step(); hud.step(STEP)
    if (state !== 'playing' && state !== 'ending') return
    for (let i = 0; i < timers.length; i++) { const t = timers[i]!; if (time.now < t.at) continue; if (t.every) t.at += t.every; else { timers.splice(i, 1); i-- } t.fn(); if (state !== 'playing' && state !== 'ending') return }
    ctx.player?.tick(STEP)
    const vs = ctx.vehicles
    for (const v of vs) if (v !== ctx.player) v.tick(STEP)
    for (let i = 0; i < vs.length; i++) for (let j = i + 1; j < vs.length; j++) Vehicle.collide(vs[i]!, vs[j]!)
    mobs.update(STEP); fx.step(STEP); pickups.update(STEP)
    kit.step(STEP)
    spots.step()
    if (active) game.update(STEP, ctx); else game.idle?.(STEP, ctx)
    cast.step(STEP)
    const p = ctx.player
    if (p) { if (p.showHealth) hud.health(p.health, p.maxHealth); hud.shield(p.shield, p.maxShield); ctx.navGrid?.aim(p.position, STEP) }
    if (active) {
      boosts.step(STEP); hud.boosts(boosts.list.map((b) => ({ kind: b.kind, times: b.times, left: b.left / b.of })))
      if (!casual) rules.step(time.now, book.total)
      if (given.minutes && !casual) { const left = given.minutes * 60 - time.now; hud.clock(left); if (left <= 0) run.end({ title: 'Time is up' }) }
    }
    if (limit && active && time.now > limit) run.end({ title: 'Time limit' })
  }
  /** The camera has the shape of the screen, also after a phone is turned in a run. While the title is pushed aside, its view offset takes care of that. */
  const shape = () => { const a = renderer.width / renderer.height; if (!camera.view?.enabled && camera.aspect !== a) { camera.aspect = a; camera.updateProjectionMatrix() } }
  const lookNow = new THREE.Vector2()
  let last = performance.now(), frames = 0, windowT = 0, worst = 0, ready = false
  const frame = (now: number) => {
    requestAnimationFrame(frame)
    // Without a graphics card, as on the servers that test games, a picture may take most of a second. The game still runs at its own speed.
    const ms = Math.min(renderer.software ? 1200 : 250, now - last); last = now
    if (lost) return
    const dt = Math.min(250, ms) / 1000, begin = performance.now()
    time.real += dt
    guard('event', () => input.poll(dt))
    const simulate = state === 'playing' || state === 'ending'
    smoother.restore()
    let alpha = 1, stepped = true
    if (simulate) {
      input.takeLook(lookNow); if (state === 'playing') ctx.player?.look(lookNow)
      if (slowLeft > 0) { slowLeft -= dt; time.scale = slowLeft <= 0 ? 1 : slowTo } else time.scale = 1
      if (frozen > 0) frozen -= dt; else acc += ms / 1000 * time.scale
      const cap = renderer.software ? 72 : renderer.quality === 0 ? 8 : 5
      let n = 0
      while (acc >= STEP && n < cap) {
        acc -= STEP; n++
        smoother.before()
        if (guard('update', step)) failures = Math.max(0, failures - 0.1)
        else if (++failures > 25) { broken(); break }
        if (state !== 'playing' && state !== 'ending') break
      }
      if (n === cap) acc = Math.min(acc, STEP)
      stepped = n > 0
      alpha = clamp(acc / STEP)
      if (state === 'ending') { endLeft -= dt; if (endLeft <= 0) finish() }
    } else {
      shared.time.value += dt; input.look.set(0, 0)
      if (state !== 'paused') guard('update', () => { world.kit.step(Math.min(dt, 0.05), ctx); cast.step(Math.min(dt, 0.05)) })
      // The Menu button outside Ploot leads from the result back to the title.
      if (state === 'over' && hud.screen === 'title') state = 'title'
      if (state === 'title' || state === 'over') { idleT += dt; kit.rest(); if (game.idle) guard('update', () => game.idle!(Math.min(dt, 0.05), ctx)) }
      autoT += dt
      if (botOn && ((state === 'title' && (wantStart ? autoT > 0.4 : autoT > 1.5)) || (state === 'over' && autoT > 3))) { wantStart = false; start() }
    }
    guard('update', () => {
      smoother.apply(simulate ? alpha : 1)
      // Games that compare the camera with the screen to notice a turned phone see the old shape in one update first.
      if (stepped) shape()
      if (state === 'title') { titleCamera(camera, idleT, game.view); const W = renderer.width, H = renderer.height; if (hud.screen) { if (W > 760) camera.setViewOffset(W, H, -W * 0.14, 0, W, H); else camera.setViewOffset(W, H, 0, H * 0.2, W, H) } else camera.clearViewOffset() }
      else if (simulate) ctx.player?.frame(dt, alpha)
      kit.frame(dt, simulate ? alpha : 1, simulate); frameCrowds(simulate ? alpha : 1)
      fx.frame(simulate ? dt * time.scale : 0, alpha)
      world.build(); sky.frame(camera)
      camera.updateMatrixWorld()
      offers.frame(dt)
      hud.frame(dt, camera, ctx.player ? ctx.player.position : null, physics, state === 'playing' && !botOn && !input.hasLock)
      audio.frame(dt, camera)
      const px = camera.position.x, py = camera.position.y, pz = camera.position.z, q = shakeQ.copy(camera.quaternion)
      fx.applyShake(camera, time.real)
      renderer.render(scene, camera, shared.time.value)
      camera.position.set(px, py, pz); camera.quaternion.copy(q)
    })
    renderer.adapt(ms, performance.now() - begin)
    // Menus and loading say nothing about how the game runs.
    if (simulate && !document.hidden) { frames++; windowT += ms; worst = Math.max(worst, ms) }
    if (windowT > 5000) { coin.send({ t: 'perf', fps: Math.round((frames / windowT) * 1000), low: Math.round(1000 / worst), drawCalls: renderer.drawCalls, triangles: renderer.triangles }); frames = windowT = worst = 0 }
  }
  const shakeQ = new THREE.Quaternion()

  // ---- Setup ------------------------------------------------------------------
  try {
    const v = game.view
    if (v && ![v, v.phone ?? v].every((x) => Array.isArray(x.from) && Array.isArray(x.look))) throw new Error('view needs from: [x, y, z] and look: [x, y, z]')
    await game.setup(ctx)
    world.build()
    // A slow or missing picture must not keep the player waiting.
    await Promise.race([Promise.allSettled([...textureLoads]), new Promise((r) => setTimeout(r, 4000))])
  } catch (e) {
    report(e, 'setup'); hud.loaded(); failScreen('This game could not be set up. The problem was reported.'); throw e
  }
  spots.start()
  hud.show('title')
  // Compile everything the player will see first, so the first second does not stutter.
  titleCamera(camera, 0, game.view)
  // Views that let walls or posts open up change the shaders of the whole world. Built now, they do not hold up the first run.
  // A game that makes its hero in another file calls openWorld() in setup.
  if (/\b(topDown|thirdPerson)\b/.test(`${game.setup}${game.startRun}`)) openWorld()
  // So do animated bodies. Where the title shows none, one without size stands in for the first picture.
  // It is not disposed: shaders go with the last material that uses them.
  const extra = scene.getObjectByProperty('isSkinnedMesh', true) ? null : creature({ kind: 'blob' })
  if (extra) { extra.object.scale.setScalar(1e-4); extra.mesh.frustumCulled = false; scene.add(extra.object) }
  guard('setup', () => renderer.compile(scene, camera))
  ready = true; last = performance.now()
  requestAnimationFrame((t) => { last = t; frame(t); extra?.object.removeFromParent(); hud.loaded(); coin.send({ t: 'ready', v: 1 }); setTimeout(() => { frames = windowT = worst = 0 }, 1500) })
}

function failScreen(text: string) {
  const d = document.createElement('div')
  d.setAttribute('role', 'alert')
  d.style.cssText = 'position:fixed;inset:0;display:grid;place-items:center;padding:28px;text-align:center;background:#f3f5f8;color:#17191f;font:600 18px/1.5 ui-rounded,"Segoe UI Variable Text",system-ui,sans-serif;z-index:99'
  d.textContent = text
  document.body.appendChild(d)
}
