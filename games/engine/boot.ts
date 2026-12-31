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
import { plain, tryShaders } from './plain'
import { FirstPerson, Runner, ThirdPerson, titleCamera, Vehicle, type Player } from './players'
import { Renderer } from './render'
import { Room } from './room'
import { weapon } from './weapons'
import { WEAPONS } from './weapons-kit'
import { Boosts, Rulebook, Score, withSetup, type Happening } from './rules'
import { Saves } from './save'
import { SignShop, signCalls } from './signs'
import { Sky } from './sky'
import { Spots } from './spots'
import { openWith } from './start'
import { goBlind } from './blind'
import { tape } from './tape'
import { Hands } from './played'
import { KEEPS_UP_SOFT, pack, unpack } from '../../src/lib/tape-form'
import { lookIn, type GameRule, type GameThen, type OpenedCard } from '../../src/lib/bridge'
import type { Without } from '../../src/lib/types'
import type { Bot, Ctx, Game, Run, Time } from './types'
import { Talk } from './talk'
import { World } from './world'


/** Checks a game description and returns it. The default export of main.js. */
export function defineGame(game: Game): Game {
  for (const k of ['setup', 'startRun', 'update'] as const) if (typeof game?.[k] !== 'function') throw new Error(`defineGame needs a ${k} function`)
  return { ...game, manifest: checkManifest(game.manifest) }
}

const STEP = 1 / 60
/** Updates in one frame at most where the browser draws without a graphics card, and the time that makes up for. */
const SOFT = 72, SOFT_MS = KEEPS_UP_SOFT
/** Seconds after which a page that never answers is not waited for any more. A page of ours answers within five. */
const SEED_WAIT = 6.5
const facts = (o: Record<string, string | number>) => Object.entries(o).map(([k, v]): [string, string] => [k, typeof v === 'number' ? Math.round(v).toLocaleString('en-US') : v])
/** Chrome refuses focus from a frame the player has not touched yet. */
const focusOn = (el: HTMLElement) => { if (tape.focused()) el.focus({ preventScroll: true }) }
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
  const coin = new Coin(), asked = coin.setup(), query = new URLSearchParams(location.search)
  /** Our own side opened this page to play a run again. No player ever does. */
  const again = query.get('again') === '1' && coin.hosted ? tape.load(await unpack(await coin.tape())) : null, blind = again && goBlind(again)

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
  const given = await asked, manifest = withSetup(game.manifest, given), botOn = TESTER && query.get('bot') === '1', botGoesOn = TESTER && query.get('goon') === '1', limit = Number(query.get('limit')) || 0
  if (game.practiceItems && !coin.hosted) coin.items = game.practiceItems

  /** What the player keeps until next time. On our side it comes from the tape, and nothing is written there. */
  const saves = new Saves(again ? again.save ?? null : given.save, (text) => { if (!again) coin.send({ t: 'save', text }) }, (e) => report(e, 'update'))

  // ---- Systems --------------------------------------------------------------
  /** Several screens play one match on a server without a graphics card, and nobody looks at them. Painting would leave no time for the match, and that the game can be painted has been tested before. */
  const unpainted = !TESTER ? null! : () => botOn && plain.on && !room.solo
  let state: State = 'title'
  let started = 0, finalScore = 0, acc = 0, frozen = 0, slowLeft = 0, slowTo = 1, endLeft = 0, best = 0, failures = 0, lost = false, idleT = 0, autoT = 0, wantStart = false, eager = 0, waited = false
  let timers: { at: number; every: number; fn: () => void }[] = []
  let owned: unknown[] = []
  let endInfo: { title: string; facts: [string, string][] } = { title: '', facts: [] }

  const act = { play: () => { if (room.solo) start() }, resume: () => resume(), end: () => { if (state === 'paused') { run.end({ title: 'Run ended' }); endLeft = 0; state = 'ending' } } }
  const root = document.body
  const hud = new Hud(root, manifest, coin, act)
  hud.further = () => saves.further
  openWith(given.picture, manifest.look)
  let renderer: Renderer
  try { renderer = new Renderer(hud.root) } catch (e) { report(e, 'setup'); hud.loaded(); failScreen((e as Error).message); throw e }
  hud.root.prepend(renderer.canvas)
  /** Drawn without a graphics card. A run that is played again goes by what was there when it was played. */
  const soft = again ? again.soft === true : renderer.software
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1, 0.05, 900)
  camera.position.set(0, 6, 14); scene.add(camera)
  const input = new Input(renderer.canvas, hud.root), audio = new AudioEngine(), physics = new Physics(), sky = new Sky(scene, renderer, manifest.theme, lookIn(given.look, manifest.without)), world = new World(scene, physics, manifest.theme), fx = new Effects(scene, physics, camera, renderer.post.tint), smoother = new Smoother()
  hud.attach(input, audio, fx)
  // What can be seen and heard takes its chance from the browser. How much of it there is differs from screen to screen.
  tape.asideAll(audio, ['frame', 'unlock', 'song'], (e) => report(e, 'update')); tape.asideAll(fx, ['step', 'frame', 'trail']); tape.asideAll(renderer, ['setQuality'])
  tape.guard = (fn) => void guard('update', fn)
  const hands_ = new Hands()
  /** Seconds in which this person played himself. With others that ends when he is out or at the finish, and it begins when he comes in. */
  let own = 0
  /** One piece after the other, so they arrive in order. */
  let filmed: Promise<unknown> = Promise.resolve()
  const closing = () => (tape.closing ? { seal: { ...tape.closing, why: 'end' as const } } : {})
  /** Between two frames, because a tape is read frame by frame. What has to be sealed inside one waits for its end. */
  let inside = false, owed: 'pause' | 'resume' | null = null
  /** What was played so far goes to our server as a sum, so nobody can work on it later. */
  const seal = (why: 'time' | 'pause' | 'resume') => { if (!active || !room.solo) return; if (inside) { if (why !== 'time') owed = why; return } const s = tape.seal(); if (s) coin.send({ t: 'seal', seal: { ...s, why } }) }
  /** The page gets every piece, also of a run that broke. Without it nobody could play the rest of the visit again. */
  const handIn = (film: Uint8Array | null) => { if (film) filmed = filmed.then(() => pack(film)).then((b) => coin.sendTape(b)).catch(() => {}) }
  tape.onAct = (what, far) => { if (active && state === 'playing' && room.acts) hands_.act(what, own, far) }
  world.onDynamic = (o) => smoother.add(o); world.sky = sky

  const time: Time = {
    now: 0, dt: STEP, real: 0, scale: 1,
    slow(scale, seconds) { slowTo = clamp(scale, 0.02, 4); slowLeft = seconds }, hitStop(seconds) { frozen = Math.max(frozen, Math.min(0.25, seconds)) },
    after(seconds, fn) { const t = { at: time.now + seconds, every: 0, fn: room.bound(fn) }; timers.push(t); return () => { timers = timers.filter((x) => x !== t) } },
    every(seconds, fn) { const t = { at: time.now + seconds, every: Math.max(STEP, seconds), fn: room.bound(fn) }; timers.push(t); return () => { timers = timers.filter((x) => x !== t) } },
  }

  let book = new Score(manifest.scoring), active = false, multiplier = 1, runStart = 0
  /** This run was started with a button of hud.modes that is `casual`: nothing counts in it. */
  let casual = false
  /** This run goes on from what the player had saved. It is a run like any other, but it counts nowhere. */
  let carried = false
  const boosts = new Boosts()
  const run: Run = {
    get active() { return active }, get mode() { return hud.mode }, get score() { return book.total }, get seconds() { return time.now }, get multiplier() { return multiplier * boosts.times('score') }, lives: 0,
    // In a game that is played in step it would only be there on one screen.
    boost: (what) => (room.steps?.inside ? 1 : boosts.times(what)),
    add(points) { if (!active || opening || casual || !room.counts || !(points > 0)) return 0; const p = book.add(points, multiplier, boosts.best('score')); hud.score(book.total); return p },
    useLife() { if (run.lives <= 0 || room.together) return false; run.lives--; hud.lives(run.lives); return true },
    end(o = {}) {
      if (!active) return
      // With others the match goes on until the room says that it is over. Whoever is through only stops earning.
      if (room.together) { if (room.ends(o, facts(o.facts ?? {}))) through(); return }
      if (!casual) rules.end()
      active = false
      const seconds = (performance.now() - runStart) / 1000, result = book.close(Math.max(0.5, Math.min(seconds, time.now + 0.5)), rules.rules)
      finalScore = result.score
      endInfo = { title: o.title ?? 'Run finished', facts: facts(o.facts ?? {}) }
      const film = tape.cut(finalScore)
      if (again && carried) tape.runs.at(-1)!.carried = true
      coin.send({ t: 'runEnd', ...result, durationMs: Math.round(seconds * 1000), played: hands_.count(own), ...closing() })
      handIn(film)
      state = 'ending'; endLeft = clamp(o.hold ?? 1.5, 0, 6); time.slow(clamp(o.slow ?? 0.35, 0.05, 1), Math.max(0, endLeft - 0.3)); hud.clock(null)
      audio.play(finalScore > best ? 'win' : 'lose'); audio.intensity(0.15); input.capture(false); hud.crosshair(null); hud.prompt(null)
      if (guard('update', () => { const f = game.endRun?.(ctx); if (f) endInfo.facts.push(...facts(f)) })) saves.flush()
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
    // Against each other nobody becomes stronger, and nobody has spare lives in a room.
    if (casual || (room.together && (t.do === 'life' || (room.way === 'versus' && t.do === 'boost')))) return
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
    report(ruleId) { if (!carried) coin.send({ t: 'rule', ruleId }) },
    fired(rule) { fired[rule.id] = (fired[rule.id] ?? 0) + 1; tell() },
  })
  coin.onRules = (list) => rules.set(list)
  coin.onPackOpened = (card) => { opening = true; for (const fn of cards) guard('event', () => fn(card)); rules.opened(card); opening = false }
  const strange = new Set<string>()
  const moment = (key: string, value?: number | string) => {
    if (!active || opening || casual || !room.counts) return
    if (!manifest.moments.some((m) => m.key === key)) { if (!strange.has(key)) { strange.add(key); report(new Error(`ctx.moment("${key}"): this key is not in the moments of manifest.json`), 'update') } return }
    rang[key] = (rang[key] ?? 0) + 1; tell()
    rules.moment(key, value)
  }

  // ---- Test player --------------------------------------------------------------
  const V = new THREE.Vector3()
  const bot: Bot = !TESTER ? { active: false, move() {}, look() {}, hold() {}, press() {}, aimAt: () => 0, goTo: () => 0 } : {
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
  const genericBot = !TESTER ? null! : () => {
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
    scene, camera, unseen: !!again, renderer, input, audio, fx, hud, coin, rng: new Rng(1), time, params: manifest.params, theme: manifest.theme, manifest, bot, world, sky, physics, run, player: null, vehicles: [], navGrid: null,
    mobs: null as never, pickups: null as never, room: null as never, topDown: null as never, flyer: null as never, armor: null as never, duel: null as never, drive: null as never, add: null as never, crowd: null as never, spot: null as never, signs: null as never,
    firstPerson: (o) => use(new FirstPerson(ctx, o)), thirdPerson: (o) => use(new ThirdPerson(ctx, o)), runner: (o) => use(new Runner(ctx, o)),
    vehicle(o) { const v = new Vehicle(ctx, o); if (v.driven) use(v); ctx.vehicles.push(v); return v },
    viewModel(kind, colors) { hands?.object.removeFromParent(); hands?.dispose(); hands = viewModel(kind, colors); camera.add(hands.object); room.holds(kind, hands); return hands },
    nav(o) { return world.kit.still(() => (ctx.navGrid = new Nav(physics, o))) }, waves: (o) => new Waves(ctx, o), smooth: (o) => smoother.add(o),
    texture(path, o) { if (!/^(assets|\/game-assets)\//.test(path)) throw new Error(`texture("${path}"): use a file in assets/, for example "assets/wall.webp"`); return loadTexture(path, o) },
    // The first call comes before anything is built, and before the lamps that every shader has to know.
    loading(text, share) { hud.loading(text, share); if (coin.hosted && !again && share !== undefined) coin.send({ t: 'loading', share: clamp(share) }); if (TESTER && unpainted()) return drawn(); if (!ready && steps++) renderer.begin(scene, camera); return drawn() },
    moment, save: saves.open, onRule(id, fn) { if (typeof fn !== 'function') throw new Error(`ctx.onRule("${id}", fn) needs a function`); words.set(id, fn) },
    onHeal(fn) { mend = fn },
    offerPack: (id) => active && offers.offer(id), onPack(fn) { cards.push(fn) },
    num(name) { const v = manifest.params[name]; if (typeof v !== 'number') throw new Error(`manifest.params.${name} must be a number`); return v },
  }
  /** Points and moments stop here, and the picture goes on. */
  function through(title = '') {
    if (!active) return
    if (!casual) rules.end()
    active = false; finalScore = book.total; hud.clock(null)
    audio.play(title === '' && finalScore > best ? 'win' : 'land'); input.capture(false); hud.crosshair(null); hud.prompt(null)
    guard('update', () => { const f = game.endRun?.(ctx); if (f) room.note(facts(f)) })
  }
  const room = (ctx.room = new Room(ctx, given, {
    start, playing: () => active, goals: !!(manifest as { match?: { has?: string[] } }).match?.has?.includes('goals'), hands: () => hands_.count(own), report, rest: () => smoother.restore(),
    over(title) { hud.dropModals(); through(title); if (!title) return; state = 'ending'; endLeft = 1.5; input.capture(false); hud.crosshair(null); hud.prompt(null); audio.intensity(0.15) },
    home() { active = false; state = 'title'; idleT = 0; hud.show(null); hud.setPlaying(false); hud.boss(null); input.setEnabled(false); input.unlock() },
    due(at) { for (let n = 0; n < 5000; n++) { const t = timers.filter((x) => x.at <= at).sort((a, b) => a.at - b.at)[0]; if (!t) break; time.now = Math.max(time.now, t.at); if (t.every) t.at += t.every; else timers = timers.filter((x) => x !== t); guard('update', t.fn) } time.now = Math.max(time.now, at) },
  }, hud.root))
  if (room.together) hud.live = () => room.playing
  room.weapons = () => Object.keys(WEAPONS); room.give = (kind) => weapon(kind)
  const mobs = (ctx.mobs = new Mobs(ctx)), pickups = (ctx.pickups = new Pickups(ctx)), kit = new BoardKit(ctx, hud.root)
  const cast = new Cast(ctx)
  Object.assign(ctx, movers(ctx), { add: cast.add, crowd: cast.crowd })
  const spots = new Spots(ctx), offers = new Offers(ctx, hud.root); ctx.spot = spots.add
  // Without a page around the game its own title stands on the signs.
  const signs = new SignShop(ctx, given.signs ?? (coin.hosted ? null : { name: manifest.title.slice(0, 32), ticker: coin.symbol, line: '' }), !!again); ctx.signs = signCalls(signs)
  hud.face(signs.face); coin.onSigns((s) => { signs.set(s); hud.face(signs.face) })
  offers.calm = () => { let calm = true; if (active && game.calm) guard('update', () => { calm = !!game.calm!(ctx) }); return calm }

  const guard = (phase: Phase, fn: () => void): boolean => { try { fn(); return true } catch (e) { report(e, phase); return false } }

  // ---- Runs -------------------------------------------------------------------
  const disposeOwned = () => { for (const o of owned) { const x = o as { dispose?: () => void; stop?: () => void; removeFromParent?: () => void; remove?: () => void }; if (x?.removeFromParent) x.removeFromParent(); if (x?.dispose) x.dispose(); else if (x?.stop) x.stop(); else if (x?.remove && !x.removeFromParent) x.remove() } owned = [] }
  function start() {
    if (!ready || lost || (state === 'playing' && room.solo)) return false
    // Before anything new is built, or the next picture puts it back to where it was made. With others that shows until the match begins.
    smoother.restore()
    // Finish an old run first, so the page never sees two runs at once.
    if (active && room.solo) run.end()
    let seed = 0
    // A match takes its chance from the rooms program and is judged there. Only a run alone is ever played again.
    if (room.solo) {
      // The page asks our server where chance starts, now and not before. It answers within five seconds, also without a server.
      if (TESTER && trial) {
        const next = trial.seeds.shift()
        if (!next) return false
        trial.course = next; away = 0; coin.receive({ t: 'seed', seed: next })
      } else if (coin.seedComing()) { if (!eager) { eager = 1e-6; return false } if (eager < SEED_WAIT) { if (eager > 0.8 && !waited) { waited = true; hud.toast('Getting your run ready', { seconds: 4 }) } return false } coin.noSeeds() }
      eager = 0; waited = false
      seed = coin.takeSeed()
      tape.start(seed)
    }
    input.fresh(); hands_.clear(); own = 0
    mobs.clear(); pickups.clear(); fx.clear(); hud.reset(); spots.reset(); offers.reset(); sky.look(null); boosts.clear(); disposeOwned(); dropPlayer(); kit.clear(); world.kit.reset()
    for (const v of ctx.vehicles) v.dispose()
    ctx.vehicles.length = 0
    if (hands) { hands.object.removeFromParent(); hands.dispose(); hands = null }
    timers = []; time.now = 0; time.scale = 1; frozen = slowLeft = 0; acc = 0; failures = 0; book = new Score(manifest.scoring); started++
    ctx.rng = new Rng(room.solo ? seed : (Date.now() & 0xffffff) + started); room.clear()
    multiplier = Math.max(1, coin.perks.scoreMultiplier); run.lives = coin.perks.extraLives
    const used: string[] = []
    casual = hud.casual
    // Everybody starts from the same place, except whoever wants to go on. That is decided before the game builds this run.
    saves.begin(room.solo && !casual && hud.goesOn); carried = saves.carried
    // Something that was bought is not used up where nothing counts.
    if (!casual && !carried && room.solo) for (const key of ['lives', 'score']) { const i = coin.consumables(key)[0]; if (!i || !coin.use(i.id)) continue; used.push(`${i.name} (${coin.count(i.id)} left)`); if (key === 'lives') run.lives += Math.max(1, Math.round(i.effect.value)); else multiplier *= clamp(i.effect.value, 1, 3) }
    active = true; runStart = performance.now(); state = 'playing'
    hud.show(null); hud.setPlaying(true); if (!casual) hud.score(0); if (run.lives && !casual) hud.lives(run.lives)
    camera.clearViewOffset(); camera.up.set(0, 1, 0); shape()
    input.setEnabled(true); audio.unlock(); audio.suspend(false)
    if (!guard('update', () => room.startRun(() => game.startRun(ctx)))) { active = false; coin.refill(); broken(); if (room.solo) coin.send({ t: 'stuck' }); return false }
    if (ctx.player?.capture && !botOn) input.lock()
    if (used.length) hud.toast(`Used for this run: ${used.join(', ')}`, { tone: 'good' })
    // Where nothing counts a score item waits for a run where it does.
    raised = carried || multiplier > Math.max(1, coin.perks.scoreMultiplier)
    coin.send({ t: 'runStart', ...(carried && { carried }) })
    if (!casual) rules.start()
    focusOn(renderer.canvas)
    hud.paused_ = false
    return true
  }
  /** Plays the tape from beginning to end, as fast as it goes. */
  const replay = async () => {
    const line = new MessageChannel(), begin = tape.real()
    // A turn of its own for every frame, as in a browser: what waits for a promise goes on in between.
    const breath = () => new Promise<void>((r) => { line.port1.onmessage = () => r(); line.port2.postMessage(0) })
    let why = 'end'
    try {
      await breath()
      for (let s = tape.next(); s; s = tape.next()) {
        if (s.t === 'frame') { frame(s.now); await breath() }
        else if (s.t === 'event') { if (s.size) { blind!.resize(...s.size); await coin.sizeAgain(...s.size) } s.to.dispatchEvent(s.e); blind!.pressed(s.e); if (s.e.type !== 'pointermove') await Promise.resolve() }
        // What a game adds to a screen that was drawn again comes a moment later. Without it the next click would hit another button.
        else if (s.t === 'host') { coin.receive(s.m); await Promise.resolve() }
        else if (s.t === 'picture') { renderer.scale = s.scale; if (s.quality !== renderer.quality) renderer.setQuality(s.quality) }
        else { why = 'went on'; break }
        if (TESTER && trial && !trial.seeds.length && state === 'over') break
        if (tape.real() - begin > 120_000) { why = 'too slow'; break }
      }
    } catch (e) { why = (e as Error).message }
    coin.sayAgain({ why, runs: tape.runs, frames: tape.frames, ms: Math.round(tape.real() - begin) })
  }
  function pause(menu = true) {
    // The others play on, so only the own keys rest.
    if (room.together) { if (menu && (state === 'playing' || state === 'ending')) { if (room.ui!.menu()) input.unlock(); else if (ctx.player?.capture && !botOn) input.lock() } return }
    if (state !== 'playing') return; state = 'paused'; saves.flush(); tape.breaks++; hud.paused_ = true; input.setEnabled(false); input.unlock(); audio.suspend(true); if (menu) hud.show('pause')
    seal('pause')
  }
  function resume() {
    if (room.playing && state === 'playing') { if (!room.ui!.open) { input.setEnabled(true); if (ctx.player?.capture && !botOn) input.lock() } return }
    if (state !== 'paused') return; state = 'playing'; hud.paused_ = false; hud.show(null); input.setEnabled(true); audio.suspend(false); if (ctx.player?.capture && !botOn) input.lock(); acc = 0; focusOn(renderer.canvas)
    seal('resume')
  }
  // Extra lives and score items bought in the middle of a run work at once. The score item counts for the whole run, as if it had been there from the start.
  let raised = false
  const stock = () => new Map(coin.items.filter((i) => i.kind === 'consumable' && (i.effect.key === 'lives' || i.effect.key === 'score')).map((i) => [i, coin.count(i.id)] as const))
  let had = stock()
  coin.on('change', () => {
    const before = had; had = stock()
    // With others nobody has spare lives or a higher score, so what is bought in a match waits for the next run alone.
    if (!active || casual || room.together) return
    for (const [i, n] of had) {
      if (n <= (before.get(i) ?? n)) continue
      if (i.effect.key === 'score' && raised) { hud.toast(`${i.name} is ready for your next run`, { tone: 'good', seconds: 4 }); continue }
      if (!coin.use(i.id)) continue
      if (i.effect.key === 'lives') { const more = Math.max(1, Math.round(i.effect.value)); run.lives += more; hud.lives(run.lives); hud.toast(`${i.name}: ${more} more ${more === 1 ? hud.lifeAs.one : hud.lifeAs.many}`, { tone: 'good', seconds: 4 }) } else {
        const times = clamp(i.effect.value, 1, 3); raised = true; multiplier *= times; book.raise(times); hud.score(book.total); hud.toast(`${i.name}: your whole run counts ${times} times`, { tone: 'good', seconds: 4 })
      }
    }
  })
  function finish() {
    if (room.together) { state = 'over'; input.setEnabled(false); input.unlock(); hud.setPlaying(false); hud.boss(null); if (finalScore > best) best = finalScore; return }
    state = 'over'; input.setEnabled(false); hud.setPlaying(false); hud.boss(null)
    const top = !carried && finalScore > best; if (top) best = finalScore
    hud.showOver(finalScore, top && started > 1 && finalScore > 0, endInfo.title, endInfo.facts); autoT = 0
  }
  function broken() {
    // Close the run so the page does not wait for a result that never comes.
    if (active) { active = false; const film = tape.cut(0); coin.send({ t: 'runEnd', score: 0, plain: 0, rules: {}, durationMs: Math.round(performance.now() - runStart), played: hands_.count(own), ...closing(), broken: true }); handIn(film); if (again && carried) tape.runs.at(-1)!.carried = true }
    state = 'broken'; input.setEnabled(false); input.unlock(); hud.setPlaying(false); audio.suspend(true); hud.showError(room.together ? 'It was reported and gets fixed automatically.' : 'It was reported and gets fixed automatically. You can try another run now.')
  }

  input.onGesture = () => audio.unlock()
  const catchMouse = () => { if (state === 'playing' && room.playing && !room.ui!.open && ctx.player?.capture && !botOn) input.lock() }
  const talk = room.together ? new Talk(input, (m) => coin.send(m), () => { focusOn(renderer.canvas); catchMouse() }) : null
  input.onPause = () => { if (talk?.busy) return; if (state === 'playing') pause(); else if (hud.back()) return; else if (state === 'paused') resume() }
  hud.pauseTap = () => pause()
  let choice = (hud.settings.picture = renderer.picture.chosen ? renderer.quality : -1), pictureIn = 0
  hud.onSettings = (s) => { audio.volume = s.volume; audio.musicVolume = s.music; audio.applyVolume(); input.sensitivity = 0.0023 * Math.max(0.1, s.look); input.invertY = s.invert; fx.shakeScale = s.shake ? 1 : 0; if (s.picture !== choice) { choice = s.picture; const { quality, scale } = renderer; renderer.choose(choice < 0 ? null : choice); if (quality !== renderer.quality || scale !== renderer.scale) tape.picture(renderer.quality, renderer.scale); pictureIn = 1 } }
  document.addEventListener('visibilitychange', () => { if (document.hidden) { if (!botOn && room.solo) pause(); saves.flush(); audio.suspend(true) } else if (state !== 'paused') audio.suspend(false); last = performance.now() })
  let first = true
  coin.onMessage = (m) => {
    if (m.t === 'init') { audio.mute(!!m.muted); hud.refresh(); if (first) first = false; if (botOn) wantStart = true }
    else if (m.t === 'together') { hud.together = m.menu; hud.refresh() }
    // Nobody to play with after all: a run alone, now.
    else if (m.t === 'alone') { hud.toast(m.why === 'nobody' ? 'Nobody else is here right now. You play alone.' : 'Playing together is not possible right now. You play alone.', { seconds: 5 }); hud.goesOn = false; start() }
    else if (m.t === 'room' || m.t === 'go' || m.t === 'net' || m.t === 'need' || m.t === 'dealt' || m.t === 'over' || m.t === 'prove') { if (!room.hold(m, ready)) room.hear(m) }
    else if (m.t === 'talk') talk?.hear(m)
    else if (m.t === 'mute') { audio.mute(!!m.muted); hud.refresh() }
    else if (m.t === 'given') hud.toast(String(m.text ?? '').slice(0, 120), { tone: 'good', seconds: 4 })
    else if (m.t === 'bought') rules.bought(String(m.itemId))
    else if (TESTER && (m.t as string) === 'trial') trial = { seeds: [...(m as unknown as { seeds: number[] }).seeds], course: 0 }
    else if (m.t === 'try') rules.try(String(m.ruleId))
    else if (m.t === 'pause') { if (state === 'playing') pause() }
    else if (m.t === 'resume') { if (!hud.refocus()) focusOn(renderer.canvas) }
  }
  // Some graphics cards never come back. Nobody should wait in front of a black picture without a word.
  renderer.onLost = () => { setTimeout(() => { if (lost) hud.toast('The picture did not come back. Please reload the page.', { seconds: 600 }) }, 8000); lost = true; tape.full = true; if (state === 'playing') pause(); hud.toast('The graphics card was reset. Restoring the game.', { seconds: 5 }) }
  renderer.onRestored = () => { lost = false; sky.bake(); hud.toast('Ready again', { tone: 'good' }) }

  // ---- Loop -------------------------------------------------------------------
  /** Many runs of the test player, one after the other and without pictures, each on the course it is told (scripts/luck.ts). */
  let trial: { seeds: number[]; course: number } | null = null, away = 0
  const step = () => {
    time.now += STEP; shared.time.value += STEP
    if (active && room.acts) own += STEP
    world.kit.step(STEP, ctx)
    if (TESTER && botOn && active) guard('update', () => {
      if (!trial) { if (game.bot) game.bot(ctx); else genericBot(); return }
      // Every 20 seconds a fresh number, as from the server, but the same ones for the same course.
      if (tape.steps && tape.steps % 1200 === 0) tape.stir(trial.course + tape.steps)
      // He looks away for a moment now and then, or he would play one course the same way every time. What he thinks uses up nothing of the run.
      tape.aside(() => {
        if (away > 0) { away--; return }
        if (Math.random() < 1 / 240) away = 12 + Math.floor(Math.random() * 24)
        // What he chooses is his, not the course's.
        const was = ctx.rng.state; ctx.rng.seed(1 + Math.floor(Math.random() * 1e9))
        try { if (game.bot) game.bot(ctx); else genericBot() } finally { ctx.rng.seed(was) }
      })
    })
    input.step(); hud.step(STEP)
    if (state !== 'playing' && state !== 'ending') return
    for (let i = 0; i < timers.length; i++) { const t = timers[i]!; if (time.now < t.at) continue; if (t.every) t.at += t.every; else { timers.splice(i, 1); i-- } t.fn(); if (state !== 'playing' && state !== 'ending') return }
    ctx.player?.tick(STEP)
    const vs = ctx.vehicles
    for (const v of vs) if (v !== ctx.player) v.tick(STEP)
    for (let i = 0; i < vs.length; i++) for (let j = i + 1; j < vs.length; j++) if (room.solo) Vehicle.collide(vs[i]!, vs[j]!); else room.bump(vs[i]!, vs[j]!)
    room.step(STEP)
    mobs.update(STEP); fx.step(STEP); pickups.update(STEP)
    kit.step(STEP)
    spots.step()
    if (active || room.playing) game.update(STEP, ctx); else game.idle?.(STEP, ctx)
    cast.step(STEP)
    const p = ctx.player
    if (p) { if (p.showHealth) hud.health(p.health, p.maxHealth); hud.shield(p.shield, p.maxShield); ctx.navGrid?.aim(p.position, STEP) }
    if (active) {
      boosts.step(STEP); hud.boosts(boosts.list.map((b) => ({ kind: b.kind, times: b.times, left: b.left / b.of })))
      if (!casual) rules.step(time.now, book.total)
      if (room.length && !casual) { const left = room.length - time.now; hud.clock(room.as === 'turns' && left > 300 ? null : left); if (left <= 0) run.end({ title: 'Time is up' }) }
    }
    if (limit && active && time.now > limit) run.end({ title: 'Time limit' })
    if (active) tape.stepped(book.total)
  }
  /** The camera has the shape of the screen, also after a phone is turned in a run. While the title is pushed aside, its view offset takes care of that. */
  const shape = () => { const a = renderer.width / renderer.height; if (!camera.view?.enabled && camera.aspect !== a) { camera.aspect = a; camera.updateProjectionMatrix() } }
  const lookNow = new THREE.Vector2()
  let last = performance.now(), frames = 0, windowT = 0, worst = 0, ready = false
  let shown = 0
  const loop = (t: number) => {
    tape.aside(() => requestAnimationFrame(loop))
    // A test needs no smooth picture, and on a server without a graphics card others need the processor too. A tape has its own time.
    if (botOn && plain.on && !again && t - shown < 95) return
    shown = t
    if (state === 'playing' && tape.due) seal('time')
    inside = true; frame(tape.tick(t)); inside = false
    if (owed) { const why = owed; owed = null; seal(why) }
  }
  const frame = (now: number) => {
    // Without a graphics card, as on the servers that test games, a picture may take most of a second. The game still runs at its own speed.
    const ms = Math.min(soft ? SOFT_MS : 250, Math.max(0, now - last)); last = now
    if (lost) return
    const dt = Math.min(250, ms) / 1000, begin = tape.real()
    time.real += dt
    if (eager) { eager += dt; start() }
    if (state !== 'broken') saves.step(dt)
    guard('event', () => input.poll(dt))
    if (room.together) { smoother.restore(); guard('update', () => room.frame()) }
    const simulate = state === 'playing' || state === 'ending'
    smoother.restore()
    let alpha = 1, stepped = true
    if (simulate) {
      input.takeLook(lookNow); if (state === 'playing') ctx.player?.look(lookNow)
      if (slowLeft > 0) { slowLeft -= dt; time.scale = slowLeft <= 0 ? 1 : slowTo } else time.scale = 1
      const took = ms / 1000, more = took * time.scale
      if (frozen > 0) frozen -= dt; else acc += more
      if (room.playing) acc += room.pace(took, acc - more) - more
      const cap = soft ? SOFT : room.playing ? 15 : renderer.quality === 0 ? 8 : 5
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
      if (state === 'over' && (hud.screen === 'title' || (room.together && !room.ui!.open))) state = 'title'
      if (state === 'title' || state === 'over') { idleT += dt; kit.rest(); if (game.idle) guard('update', () => game.idle!(Math.min(dt, 0.05), ctx)) }
      autoT += dt
      if (TESTER && botOn && room.solo && ((state === 'title' && (wantStart ? autoT > 0.4 : autoT > 1.5)) || (state === 'over' && autoT > 3))) { wantStart = false; hud.goesOn = botGoesOn; start() }
    }
    guard('update', () => {
      smoother.apply(simulate ? alpha : 1)
      // Games that compare the camera with the screen to notice a turned phone see the old shape in one update first.
      if (stepped) shape()
      if (state === 'title') { titleCamera(camera, idleT, game.view); const W = renderer.width, H = renderer.height; if (hud.screen) { if (W > 760) camera.setViewOffset(W, H, -W * 0.14, 0, W, H); else camera.setViewOffset(W, H, 0, H * 0.2, W, H) } else camera.clearViewOffset() }
      else if (simulate) { ctx.player?.frame(dt, alpha); room.camera(dt) }
      kit.frame(dt, simulate ? alpha : 1, simulate); frameCrowds(simulate ? alpha : 1)
      fx.frame(simulate ? dt * time.scale : 0, alpha)
      world.build(); sky.frame(camera); signs.frame()
      camera.updateMatrixWorld()
      offers.frame(dt)
      hud.frame(dt, camera, ctx.player ? ctx.player.position : null, physics, state === 'playing' && !botOn && !input.hasLock)
      audio.frame(dt, camera)
      const px = camera.position.x, py = camera.position.y, pz = camera.position.z, q = shakeQ.copy(camera.quaternion)
      fx.applyShake(camera, time.real)
      if (again || (TESTER && unpainted())) scene.updateMatrixWorld(); else renderer.render(scene, camera, shared.time.value)
      camera.position.set(px, py, pz); camera.quaternion.copy(q)
    })
    if (again) return
    const { quality, scale } = renderer
    renderer.adapt(ms, tape.real() - begin, state !== 'playing')
    if (quality !== renderer.quality || scale !== renderer.scale) { tape.picture(renderer.quality, renderer.scale); pictureIn = 4000 }
    // What held for a while is where the next visit starts.
    if (pictureIn > 0 && !document.hidden && (pictureIn -= ms) <= 0) coin.send({ t: 'picture', real: manifest.look === 'real', ...renderer.picture })
    // Menus and loading say nothing about how the game runs.
    if (simulate && !document.hidden) { frames++; windowT += ms; worst = Math.max(worst, ms) }
    if (windowT > 5000) { coin.send({ t: 'perf', fps: Math.round((frames / windowT) * 1000), low: Math.round(1000 / worst), drawCalls: renderer.drawCalls, triangles: renderer.triangles }); frames = windowT = worst = 0 }
  }
  const shakeQ = new THREE.Quaternion()
  // For scripts/weak-check.ts: holds one step of quality, so its cost can be measured.
  if (botOn) Object.assign(window, { plootPicture: (q: number, scale: number) => { renderer.adapt = () => {}; renderer.scale = scale; renderer.setQuality(q); return { calls: renderer.drawCalls, triangles: renderer.triangles } } })
  if (botOn && plain.on) Object.assign(window, { plootShaders: () => tryShaders(renderer.three, scene, camera) })

  // ---- Setup ------------------------------------------------------------------
  try {
    const v = game.view
    if (v && ![v, v.phone ?? v].every((x) => Array.isArray(x.from) && Array.isArray(x.look))) throw new Error('view needs from: [x, y, z] and look: [x, y, z]')
    await game.setup(ctx)
    saves.close(); if (botOn) saves.flush(true)
    world.build()
    // A slow or missing picture must not keep the player waiting.
    await Promise.race([Promise.allSettled([...textureLoads]), new Promise((r) => setTimeout(r, 4000))])
  } catch (e) {
    report(e, 'setup'); hud.loaded(); failScreen('This game could not be set up. The problem was reported.'); throw e
  }
  spots.start()
  hud.show(room.solo ? 'title' : null)
  // Compile everything the player will see first, so the first second does not stutter.
  titleCamera(camera, 0, game.view)
  // Views that let walls or posts open up change the shaders of the whole world. Built now, they do not hold up the first run.
  // A game that makes its hero in another file calls openWorld() in setup.
  if (/\b(topDown|thirdPerson)\b/.test(`${game.setup}${game.startRun}`)) openWorld()
  // So do animated bodies. Where the title shows none, one without size stands in for the first picture.
  // It is not disposed: shaders go with the last material that uses them.
  const extra = scene.getObjectByProperty('isSkinnedMesh', true) ? null : creature({ kind: 'blob' })
  if (extra) { extra.object.scale.setScalar(1e-4); extra.mesh.frustumCulled = false; scene.add(extra.object) }
  if (!(TESTER && unpainted())) guard('setup', () => renderer.compile(scene, camera))
  ready = true; last = performance.now()
  if (again) { renderer.setQuality(again.quality); renderer.scale = again.scale; last = tape.replay(); extra?.object.removeFromParent(); hud.loaded(); coin.send({ t: 'ready', v: 1 }); void replay(); return }
  requestAnimationFrame((t) => {
    if (coin.hosted && room.solo) last = tape.begin(t, { seed: tape.dice(), w: innerWidth, h: innerHeight, dpr: devicePixelRatio || 1, touch: input.touch, focus: document.hasFocus(), fingers: navigator.maxTouchPoints || 0, quality: renderer.quality, scale: renderer.scale, ...(soft && { soft }), ...(given.save && { save: given.save }) }); else { last = t; tape.free() }
    loop(t); extra?.object.removeFromParent(); hud.loaded(); coin.send({ t: 'ready', v: 1 }); room.ready(); setTimeout(() => { frames = windowT = worst = 0 }, 1500)
  })
}

function failScreen(text: string) {
  const d = document.createElement('div')
  d.setAttribute('role', 'alert')
  d.style.cssText = 'position:fixed;inset:0;display:grid;place-items:center;padding:28px;text-align:center;background:#f3f5f8;color:#17191f;font:600 18px/1.5 ui-rounded,"Segoe UI Variable Text",system-ui,sans-serif;z-index:99'
  d.textContent = text
  document.body.appendChild(d)
}
