import { THREE, defineGame } from '@ploot/engine'
import manifest from './manifest.json'
import { BOARD, GATE, ROADS, ROAD_WIDTH, SKY, WAGON, block, height, standAt } from './map.js'
import { photos } from './photo.js'
import { toned } from './tone.js'
import { makeGround, runWater } from './ground.js'
import { blow, makePlants, makeStones } from './plants.js'
import { makeScenery } from './scenery.js'
import { makeSounds } from './sounds.js'
import { Army, CREW, CROWDS, FOES } from './foes.js'
import { Posts } from './posts.js'
import { Shots } from './fight.js'
import { Waves } from './waves.js'
import { Powers } from './powers.js'
import { Panel } from './panel.js'
import { Title } from './title.js'
import { Crew } from './crew.js'
import { Weather } from './weather.js'
import { offer } from './gifts.js'
import { towerOf } from './towers.js'
import { bot, resetBot } from './bot.js'

/** The whole state of the game. Values of one run are set in startRun. */
export const g = {}

/** The ground the view always shows, in metres. */
const VALLEY = { size: [47, 22], at: [-1.2, 0, 0.5] }
/** What a new foe needs to be told about, once. */
const NEWS = { dasher: 'Fast, the cold spring slows it', kite: 'It flies, only bolts, frost, fire and storm reach it', shield: 'Armour stops small hits', heap: 'Breaks into three', lantern: 'Heals the others, fire stops it', warden: 'Armoured, use lances, heat or storm', bell: 'Its bell calls more', king: 'His light puts towers to sleep' }

function setup(ctx) {
  // What the player keeps until next time: the most waves he held, and whether he knows how to build. Every run starts at the first wave.
  g.save = ctx.save({ keep: { best: 0, taught: false } })
  photos(); makeSounds(ctx.audio)
  const { hud, theme } = ctx
  Object.assign(ctx.renderer.post, { saturation: 0.98, contrast: 0.26, vignette: 0.28, bloom: 0.4 })
  g.weather = new Weather(ctx); ctx.sky.onChange = () => light(ctx)
  ctx.sky.set({ time: theme.time, drops: false, sunHeight: 0.62, sunTurn: -1.25, fog: 0.0045, sky: toned(theme, 'sky', '#7e97b0'), horizon: toned(theme, 'fog', '#d8bf99'), clouds: 0.5 })
  hud.lifeAs = { one: 'spare gate', many: 'spare gates' }
  hud.touchHelp = [['Tap', 'Pick a tower below, then tap the grass'], ['Tap a tower', 'Improve it or take it down'], ['Rocks', 'Rockfall, then tap the road'], ['Horn', 'Towers work twice as fast'], ['Drag, pinch', 'Move the view, look closer']]
  makeGround(ctx)
  g.ctx = ctx; g.board = ctx.board({ ...BOARD, look: 'none', hover: false }); block(g.board)
  g.scenery = makeScenery(ctx)
  const [sx, , sz] = standAt(false).at
  const free = (x, z, room) => { const c = g.board.cellAt({ x, y: 0, z }); if (c && !c.blocked && (room > 0 || Math.hypot(c.x - x, c.z - z) < 0.95)) return false; return Math.hypot(x - WAGON.x, z - WAGON.z) > 2.6 && Math.hypot(x - sx, z - sz) > 2 }
  makePlants(ctx, free); makeStones(ctx, free)
  ctx.world.horizon({ kind: 'mountains', color: '#6f7480', distance: 170, height: 60, seed: 5 })

  const road = (points, kinds) => ctx.path(points.map(([x, z]) => [x, 0, z]), { width: ROAD_WIDTH, round: 2.6, look: 'none', kinds })
  g.roads = { upper: road(ROADS.upper, CROWDS), lower: road(ROADS.lower, CROWDS), sky: road(SKY, ['kite']) }
  g.army = new Army(ctx, g.roads, { leak, fell, silence })
  g.posts = new Posts(ctx, g.board); g.shots = g.posts.shots = new Shots(ctx, g.army)
  g.waves = new Waves(ctx, g.army, { start: waveStarts, clear: waveCleared, fresh: (kind, w) => NEWS[kind] && g.panel.note(w, NEWS[kind]), people: () => g.crew?.size ?? 1 })
  g.powers = new Powers(ctx, g.army, g.posts); g.panel = new Panel(ctx, g); g.title = new Title(g)
  Object.assign(g, { earn, build, improve, sell, early, launch, refund, repair, offer, end })
  // What the player here can spend. The purse belongs to him like his posts, see campOf in posts.js.
  Object.defineProperty(g, 'supplies', { configurable: true, get: () => g.posts.mine.supplies - (g.crew?.owed ?? 0), set: (v) => { g.posts.mine.supplies = v } })
  g.crew = ctx.room.together ? new Crew(g) : null
  dress(); ctx.coin.on('change', dress); ctx.onHeal((share) => (g.crew ? g.crew.order('heal', [share]) : repair(share)))
}
/** The light this valley was coloured for, and its weather. Runs again when a rule of the creator changes one of them. */
function light(ctx) {
  const { scene, sky, renderer } = ctx, night = sky.time === 'night'
  if (sky.time === 'dusk') { sky.sun.color.set('#ffd3a0'); sky.sun.intensity *= 1.2 }
  if (night) { sky.sun.intensity *= 0.8; sky.hemi.intensity *= 0.55; scene.environmentIntensity *= 0.6 }
  renderer.post.exposure = night ? 1.15 : 0.92; g.weather.set(sky.weather)
}
/** Takes over what the player owns. Runs again after every purchase. */
function dress() {
  g.posts.dress(g.ctx.coin); g.posts.refresh()
  for (const b of g.scenery.banners) b.color.set(g.posts.tint)
}

function startRun(ctx) {
  const p = ctx.params
  g.title.close(); g.scenery.mend()
  const wall = ctx.num('gateHealth') + (g.crew ? 0 : ctx.coin.bonus('health'))
  Object.assign(g, { played: true, over: false, won: false, supplies: ctx.num('supplies'), gate: wall, gateMax: wall, pace: 1, fallen: 0, rocks: 0, horns: 0, called: 0, hitIn: 0, hint: null, wish: null })
  Object.assign(g.army, { bosses: [], wave: 1 }); g.posts.reset(); g.shots.reset(); g.waves.reset(); g.powers.reset(); g.panel.reset(); block(g.board); g.crew?.begin(ctx); dress(); resetBot()
  look(ctx)
  ctx.audio.music('tense', 0.25)
  if (ctx.coin.unlocked('gold')) ctx.hud.toast('Gold trim for your towers', { tone: 'good' })
}

/** A phone was turned or a window was resized, perhaps while the game was paused. */
function fitWindow(ctx) {
  const shape = ctx.renderer.width / ctx.renderer.height
  if (g.shape === shape) return
  g.shape = shape
  if (shape < 1 !== g.tall) { look(ctx); for (const t of g.posts.list) g.posts.model(t) } else g.panel.layout()
}
/** The whole valley, from the bridge to the gate. An upright phone sees it from the gate, above its buttons. The view can be pushed a little, and farther the closer it is. */
function look(ctx) {
  const { input, renderer } = ctx, tall = renderer.height > renderer.width
  g.tall = tall; g.posts.front = tall ? [1, 0] : [0, 1]; g.panel.layout()
  const margin = !input.touch ? undefined : tall ? { top: 0.12, bottom: 0.24, side: 0.01 } : { top: 0.06, bottom: 0.16, side: 0.03 }
  g.view = ctx.commander({ fit: VALLEY.size, at: VALLEY.at, yaw: tall ? -Math.PI / 2 : Math.PI, margin, slack: tall ? 0.27 : 0.14, zoom: [15, 400], rotate: false, edge: false })
}

function update(dt, ctx) {
  blow(ctx.time.now); runWater(ctx.time.now); g.scenery.step(dt, ctx.time.now); g.weather.step(dt, ctx.time.now)
  if (g.over) return
  fitWindow(ctx); if (g.pace > 1) ctx.time.slow(g.pace, 0.1)
  g.panel.step(dt)
  if (g.crew) g.crew.run(); else fight(dt)
  ctx.audio.intensity(g.army.bosses.length ? 0.9 : g.waves.fighting ? Math.min(0.75, 0.35 + g.army.count * 0.02) : 0.2)
}

/** One sixtieth of a second for the valley. With others it has to come out the same on every screen: chance from ctx.rng, time from dt, nothing about the player here. */
function fight(dt) {
  const { ctx } = g
  g.waves.step(dt); g.army.step(dt); g.posts.step(dt, g.army, ctx.time.now); g.shots.step(dt); if (g.crew) for (const c of g.posts.camps) c.powers.step(dt); else g.powers.step(dt)
}
g.fight = fight

// ---- Money ----------------------------------------------------------------------
// by: whose supplies, posts and moments they are. Alone it is always the player, with others see crew.js.

/** What each of so many people gets of what a foe leaves behind. A boss and a held wave stand for the whole army. */
const share = (crew, whole) => (CREW.pay[crew - 1] * (whole ? CREW.many[crew - 1] : 1)) / crew
/** Early mistakes cost nothing: everything comes back until the fifth wave is over. */
const refund = () => (g.waves.n <= g.ctx.params.fullRefundWaves ? 1 : g.ctx.params.sellShare)
const earn = (n, by = g.posts.mine) => { by.supplies += n }
/** What everybody gets who holds the valley. It is written down, so that whoever comes late gets as much, see "joined" in crew.js. */
function all(n) { if (g.crew) g.crew.paid += n; for (const c of g.posts.camps) if (!g.crew || c.here) { earn(n, c); c.got += n } }
/** Points for whoever plays. Together somebody can be there and do nothing. */
const score = (n) => { if (!g.posts.mine.rests) g.ctx.run.add(n) }
function pay(price, by) { if (price > by.supplies) { if (by.me) g.ctx.audio.play('deny'); return false } by.supplies -= price; return true }
function build(id, cell, by = g.posts.mine) {
  if (cell.blocked || !pay(g.posts.price(towerOf(id), by), by)) return false
  const { ctx, posts } = g, t = posts.build(id, cell, by); ctx.audio.play('thud', { at: t.at, volume: 0.5, pitch: 1.4 }); ctx.fx.dust(t.at, 4, '#b8a384')
  // Taking one down gives the price back, so building the same again is no new moment.
  const own = posts.list.filter((x) => x.owner === by).length
  if (own > by.most) { by.most = own; if (by.me) ctx.moment('tower-built', own) }
  return true
}
function improve(t, branch, by = g.posts.mine) {
  const { ctx, posts } = g, price = posts.stepPrice(t, branch, by); if (price === null || !pay(price, by)) return
  posts.improve(t, branch, by); ctx.audio.play('levelup', { volume: 0.5 }); ctx.fx.dust(t.at, 3, '#b8a384'); ctx.fx.ring(t.at, { color: '#ffd68a', radius: 2, life: 0.5, glow: 2 })
  const steps = posts.list.reduce((sum, x) => sum + (x.owner === by ? x.step : 0), 0); if (steps <= by.grown) return
  by.grown = steps; if (!by.me) return
  ctx.moment('tower-upgraded', t.step); if (t.step === t.type[branch].steps.length) ctx.moment('tower-full')
}
function sell(t, by = g.posts.mine) { const { ctx } = g, at = t.at, back = g.posts.sell(t, refund()); earn(back, by); ctx.audio.play('splinter', { at, volume: 0.5 }); ctx.fx.dust(at, 4, '#b8a384'); if (!by.me) return; ctx.fx.number(at, `+${back}`, { color: '#ffe2a6' }); ctx.moment('tower-sold') }

// ---- The course of a run ------------------------------------------------------------

function early() { launch() }
function launch() {
  const { ctx } = g, bonus = Math.round(g.waves.bonus * share(g.waves.on.people(), true))
  g.called++; all(bonus); score(bonus * 2); if (g.called < 4) ctx.hud.toast(`${bonus} supplies for calling early`, { tone: 'good', seconds: 1.2 }); ctx.moment('called-early', g.called); g.waves.start()
}
function waveStarts(n) {
  const { ctx } = g, boss = g.waves.queue.find((q) => FOES[q.kind].boss)
  ctx.audio.play('horn', { volume: 0.5 }); if (n === g.waves.held + 1) g.hitIn = 0; ctx.moment('wave-comes', n); if (boss) ctx.moment('boss-comes', n)
  if (boss) { ctx.hud.banner(FOES[boss.kind].name, n === ctx.params.waves ? 'The last wave' : `Wave ${n}`, 2.2); ctx.audio.play('toll', { volume: 0.7 }) } else if (n === ctx.params.waves) ctx.hud.banner('The last wave', '', 2)
  else if (n === 1 && !ctx.input.touch) ctx.hud.banner('Hold the gate', '', 1.6)
}
/** The road is empty. Waves that were called early end together, and each one counts and pays. */
function waveCleared(n, from) {
  const { ctx } = g, p = ctx.params, part = share(g.waves.crew, true)
  let pay = 0, mine = 0, gift = false
  for (let k = from; k <= n; k++) {
    pay += Math.round((p.waveSupplies + k * 4) * part); gift ||= k % p.giftEvery === 0
    score(40 + k * 12 + Math.round((g.gate / g.gateMax) * 40)); ctx.moment('wave-beaten', k); if (!g.hitIn) ctx.moment('clean-wave', k)
  }
  // Supply bells pay whoever built them.
  all(pay); for (const c of g.posts.camps) { const bells = g.posts.list.reduce((sum, t) => sum + (t.owner === c ? t.v.supplies ?? 0 : 0), 0) * (n - from + 1); earn(bells, c); if (c.me) mine = pay + bells }
  ctx.audio.play('chest', { volume: 0.5 })
  if (n === p.waves) return win()
  ctx.hud.toast(g.panel.small ? `Wave ${n} held, +${mine}` : `Wave ${n} held, ${mine} supplies`, { tone: 'good', seconds: 1.8 })
  if (gift && g.crew) return g.crew.gifts()
  if (gift) ctx.hud.choose({ title: 'The town sends help', sub: 'Pick one', cards: offer(ctx.rng), onPick: (card) => { card.use(g); g.posts.refresh(); ctx.audio.play('levelup'); ctx.moment('gift-taken', card.name) } })
}
function win() {
  const { ctx } = g
  g.won = true; score(1500 + Math.round((g.gate / g.gateMax) * 1500)); ctx.audio.play('win'); ctx.moment('won')
  if (!ctx.params.endless || g.crew) return end('The valley is safe')
  ctx.hud.choose({ title: 'The valley is safe', sub: `All ${ctx.params.waves} waves held`, cards: [{ name: 'Rest', text: 'End here and keep the points.', icon: 'flag' }, { name: 'Hold on', text: 'More waves, more points, no end.', icon: 'skull' }], onPick: (_, i) => { if (i === 0) end('The valley is safe') } })
}
function end(title) {
  g.over = true; g.ctx.hud.bar(null); g.ctx.hud.turn(null); if (g.crew) g.crew.end(title); else g.ctx.run.end({ title })
}

function fell(w) {
  const { ctx } = g, f = w.data.foe
  const crew = w.data.crew, by = g.army.by ?? g.posts.mine, whole = f.supplies * ctx.params.killSupplies, left = crew === 1 ? Math.round(whole) : whole * share(crew, f.boss)
  g.fallen++; by.stopped++; all(left)
  // Together the points of a foe go to everybody, and a little more to whose tower it was.
  score(crew === 1 ? f.points : (f.points / (f.boss ? 1 : CREW.many[crew - 1])) * (0.7 + (by.me ? 0.3 * crew : 0))); if (g.waves.n <= 3 && !g.over && left) ctx.fx.number(w.position, `+${Math.round(left)}`, { color: '#ffe2a6' })
  if (f.boss) { ctx.fx.explosion(w.position, { size: 2, color: '#ffd9a0', shake: 0.2 }); ctx.audio.play('splinter', { at: w.position }); ctx.hud.toast(`${f.name} has fallen`, { tone: 'good' }) }
  ctx.moment('foe-beaten', f.name); if (f.air) ctx.moment('kite-down'); if (f.boss) ctx.moment('boss-beaten', f.name)
}
function leak(w) {
  const { ctx } = g, f = w.data.foe, at = { x: GATE.x - 0.4, y: w.position.y + 1.2, z: w.position.z }
  g.army.bosses = g.army.bosses.filter((b) => b !== w)
  if (g.over || g.army.show) return
  // More people bring a larger army, and what slips through does less each.
  const low = g.gateMax / 3, was = g.gate, harm = f.boss ? f.leak : Math.max(1, Math.round(f.leak / CREW.many[w.data.crew - 1]))
  g.hitIn++; g.scenery.knock(); g.gate = Math.max(0, g.gate - harm); ctx.audio.play('splinter', { at: w.position }); ctx.fx.debris(w.position.clone().setY(at.y), { color: '#7a5d43', count: 12, size: 0.16, speed: 5 }); ctx.fx.shake(0.16); ctx.fx.tint('#d8432e', 0.22, 0.4); ctx.fx.number(w.position, `-${harm}`, { color: '#ff8a72', big: true })
  ctx.moment('gate-hit', harm); if (was >= low && g.gate < low) ctx.moment('gate-low')
  if (g.gate > 0) return
  if (ctx.run.useLife()) { g.gate = g.gateMax; g.army.drive(16); ctx.hud.banner('Spare gate', 'The army falls back', 2); ctx.audio.play('gong'); ctx.moment('spare-gate') } else breach()
}
/** Health from a rule of the creator goes to the gate. share: 0.25 is a quarter. One that has fallen stays down. */
function repair(share) {
  const { ctx } = g, more = Math.min(g.gateMax - g.gate, g.gateMax * share); if (g.over || g.gate <= 0 || more <= 0) return
  g.gate += more; const at = new THREE.Vector3(GATE.x - 0.8, height(GATE.x, GATE.z) + 1.4, GATE.z)
  ctx.fx.heal(at); ctx.fx.number(at, `+${Math.round(more)}`, { color: '#b9e08a', big: true }); ctx.audio.play('thud', { at, volume: 0.6, pitch: 1.6 })
}
/** The doors come down and the view leans in. */
function breach() {
  const { ctx } = g, at = new THREE.Vector3(GATE.x + 0.6, height(GATE.x, GATE.z) + 1.4, GATE.z)
  if (!g.panel.slim && !g.panel.small) ctx.hud.stat('gate', 'Gate', 0)
  g.scenery.fall(); ctx.audio.play('splinter', { at, pitch: 0.6 }); ctx.audio.play('rumble', { volume: 0.6 }); ctx.fx.shake(0.5)
  ctx.fx.debris(at, { color: '#7a5d43', count: 34, size: 0.26, speed: 7 }); for (const z of [-1, 0, 1]) ctx.fx.dust(new THREE.Vector3(at.x - 1, at.y - 1, at.z + z * 1.3), 7, '#b8a384')
  g.view.focus([GATE.x - 3.5, 0, GATE.z], { distance: g.view.distance * 0.55 })
  end(`The gate fell in wave ${Math.max(1, g.waves.n)}`)
}
/** The king puts the nearest post to sleep. */
function silence(w) {
  const { ctx } = g, t = g.posts.list.filter((x) => x.off <= 0).sort((a, b) => a.at.distanceTo(w.position) - b.at.distanceTo(w.position))[0]
  if (!t || t.at.distanceTo(w.position) > 9) return
  t.off = 4; const top = t.at.clone().setY(t.at.y + 1.8)
  ctx.fx.beam(w.position.clone().setY(w.position.y + 3.2), top, { color: '#c59bff', width: 0.12, life: 0.5, glow: 3 }); ctx.fx.ring(t.at, { color: '#c59bff', radius: 2, life: 0.9, glow: 2 }); ctx.audio.play('magic', { at: t.at, volume: 0.6, pitch: 0.6 })
}

export default defineGame({
  manifest,
  view: { from: [19.5, 9, 18.5], look: [-6, 0, -4], drift: 0.2, fov: 40, phone: { from: [26, 15, 2], look: [-6, 0, -2] } },
  setup, startRun, update,
  idle(dt, ctx) { if (g.played) g.title.after(dt); else g.title.step(dt); const now = g.played ? ctx.time.now : g.title.clock; blow(now); runWater(now); g.scenery.step(dt, now); g.weather.step(dt, now) },
  endRun() {
    const { keep } = g.save, held = Math.max(0, g.waves.n - (g.waves.fighting ? 1 : 0))
    g.over = true; g.panel.close(); if (g.crew) return g.crew.facts(held)
    keep.best = Math.max(keep.best, held)
    return { 'Waves held': held, 'Most waves so far': keep.best, 'Foes stopped': g.fallen, 'Called early': g.called }
  },
  bot: (ctx) => bot(ctx, g),
})
