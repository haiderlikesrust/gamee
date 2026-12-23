import { THREE, clamp, defineGame } from '@coinop/engine'
import manifest from './manifest.json'
import { BOARD, GATE, ROADS, ROAD_WIDTH, SKY, WAGON, block, height } from './map.js'
import { photos } from './photo.js'
import { toned } from './tone.js'
import { makeGround, runWater } from './ground.js'
import { blow, makePlants, makeStones } from './plants.js'
import { makeScenery } from './scenery.js'
import { makeSounds } from './sounds.js'
import { Army, CROWDS, FOES } from './foes.js'
import { Posts } from './posts.js'
import { Shots } from './fight.js'
import { Waves } from './waves.js'
import { Powers } from './powers.js'
import { Panel } from './panel.js'
import { Title } from './title.js'
import { offer } from './gifts.js'
import { towerOf } from './towers.js'
import { bot, resetBot } from './bot.js'

/** The whole state of the game. Values of one run are set in startRun. */
export const g = {}

/** What a new foe needs to be told about, once. */
const NEWS = { dasher: 'Fast, the cold spring slows it', kite: 'It flies, only bolts, frost, fire and storm reach it', shield: 'Armour stops small hits', heap: 'Breaks into three', lantern: 'Heals the others, fire stops it', warden: 'Armoured, use lances, heat or storm', bell: 'Its bell calls more', king: 'His light puts posts to sleep' }

function setup(ctx) {
  photos(); makeSounds(ctx.audio)
  const { theme } = ctx, night = theme.time === 'night'
  ctx.sky.set({ time: theme.time, sunHeight: 0.62, sunTurn: -1.25, fog: 0.0045, sky: toned(theme, 'sky', '#7e97b0'), horizon: toned(theme, 'fog', '#d8bf99'), clouds: 0.5 })
  if (theme.time === 'dusk') { ctx.sky.sun.color.set('#ffd3a0'); ctx.sky.sun.intensity = 4.6 }
  Object.assign(ctx.renderer.post, { saturation: 0.98, contrast: 0.26, exposure: night ? 1.25 : 0.92, vignette: 0.28, bloom: 0.4 })
  makeGround(ctx)
  g.ctx = ctx; g.board = ctx.board({ ...BOARD, look: 'none', hover: false }); block(g.board)
  g.scenery = makeScenery(ctx)
  const free = (x, z, room) => { const c = g.board.cellAt({ x, y: 0, z }); if (c && !c.blocked && (room > 0 || Math.hypot(c.x - x, c.z - z) < 0.95)) return false; return Math.hypot(x - WAGON.x, z - WAGON.z) > 2.6 }
  makePlants(ctx, free); makeStones(ctx, free)
  ctx.world.horizon({ kind: 'mountains', color: '#6f7480', distance: 170, height: 60, seed: 5 })

  const road = (points, kinds) => ctx.path(points.map(([x, z]) => [x, 0, z]), { width: ROAD_WIDTH, round: 2.6, look: 'none', kinds })
  g.roads = { upper: road(ROADS.upper, CROWDS), lower: road(ROADS.lower, CROWDS), sky: road(SKY, ['kite']) }
  g.army = new Army(ctx, g.roads, { leak, fell, silence })
  g.posts = new Posts(ctx, g.board); g.shots = g.posts.shots = new Shots(ctx, g.army)
  g.waves = new Waves(ctx, g.army, { start: waveStarts, clear: waveCleared, fresh: (kind, w) => NEWS[kind] && g.panel.note(w, NEWS[kind]) })
  g.powers = new Powers(ctx, g.army, g.posts); g.panel = new Panel(ctx, g); g.title = new Title(g)
  Object.assign(g, { earn, build, improve, sell, early, refund })
  dress(); ctx.coin.on('change', dress)
}
/** Takes over what the player owns. Runs again after every purchase. */
function dress() {
  g.posts.dress(g.ctx.coin); g.posts.refresh()
  for (const b of g.scenery.banners) b.color.set(g.posts.tint)
}

function startRun(ctx) {
  const p = ctx.params
  g.title.close(); g.scenery.mend()
  const wall = p.gateHealth + ctx.coin.bonus('health')
  Object.assign(g, { played: true, over: false, won: false, supplies: p.supplies, gate: wall, gateMax: wall, pace: 1, fallen: 0, rocks: 0, horns: 0, called: 0, hint: null, wish: null })
  Object.assign(g.army, { bosses: [], wave: 1 }); g.posts.reset(); g.shots.reset(); g.waves.reset(); g.powers.reset(); g.panel.reset(); block(g.board); dress(); resetBot()
  look(ctx)
  ctx.audio.music('tense', 0.25)
  if (ctx.coin.unlocked('gold')) ctx.hud.toast('Gold trim for your posts', { tone: 'good' })
}

/** The whole valley. On a phone it moves up a little, so the buttons do not cover the gate. */
/** A phone was turned or a window was resized. The engine sets the shape of the picture on the title only, so it is kept here during a run. */
function fitWindow(ctx) {
  const { camera, renderer } = ctx, shape = renderer.width / renderer.height
  if (Math.abs(camera.aspect - shape) < 0.001) return
  camera.aspect = shape; camera.updateProjectionMatrix()
  if (shape < 1 !== g.tall) { look(ctx); for (const t of g.posts.list) g.posts.model(t) } else g.panel.layout()
}
function look(ctx) {
  g.tall = ctx.renderer.height > ctx.renderer.width; g.posts.front = g.tall ? [1, 0] : [0, 1]; g.panel.layout()
  const phone = ctx.input.touch, short = ctx.renderer.height < ctx.renderer.width * 1.9, [w, d, x, z] = g.tall ? (short ? [48, 23, 9.5, 0.5] : [44, 21, 7, 0.5]) : phone ? [46, 25, 1.5, 2.4] : [47, 22, 0.6, 0.5]
  g.view = ctx.commander({ fit: [w, d], zoom: [15, 400], at: [x, 0, z], yaw: g.tall ? -Math.PI / 2 : Math.PI, rotate: false, edge: false })
  Object.assign(g, { home: [x, z], far: 0 }); g.view.bounds = null
}
/** The view can be pushed a few metres at any time, and farther the closer it is. */
function holdView() {
  const v = g.view; g.far = Math.max(g.far, v.distance)
  const k = 1 - v.distance / g.far, x = (g.tall ? 6 : 3) + 20 * k, z = 2 + 10 * k
  v.goal.x = clamp(v.goal.x, g.home[0] - x, g.home[0] + x); v.goal.z = clamp(v.goal.z, g.home[1] - z, g.home[1] + z)
}

function update(dt, ctx) {
  blow(ctx.time.now); runWater(ctx.time.now); g.scenery.step(dt, ctx.time.now)
  if (g.over) return
  fitWindow(ctx)
  holdView(); if (g.pace > 1) ctx.time.slow(g.pace, 0.1)
  g.panel.step(dt); g.waves.step(dt); g.army.step(dt); g.posts.step(dt, g.army, ctx.time.now); g.shots.step(dt); g.powers.step(dt)
  ctx.audio.intensity(g.army.bosses.length ? 0.9 : g.waves.fighting ? Math.min(0.75, 0.35 + g.army.count * 0.02) : 0.2)
}

// ---- Money ----------------------------------------------------------------------

/** Early mistakes cost nothing: everything comes back until the fifth wave is over. */
const refund = () => (g.waves.n <= g.ctx.params.fullRefundWaves ? 1 : g.ctx.params.sellShare)
const earn = (n) => { g.supplies += n }
function pay(price) { if (price > g.supplies) { g.ctx.audio.play('deny'); return false } g.supplies -= price; return true }
function build(id, cell) {
  if (cell.blocked || !pay(g.posts.price(towerOf(id)))) return
  const t = g.posts.build(id, cell); g.ctx.audio.play('thud', { at: t.at, volume: 0.5, pitch: 1.4 }); g.ctx.fx.dust(t.at, 4, '#b8a384')
}
function improve(t, branch) {
  const price = g.posts.stepPrice(t, branch); if (price === null || !pay(price)) return
  g.posts.improve(t, branch); g.ctx.audio.play('levelup', { volume: 0.5 }); g.ctx.fx.dust(t.at, 3, '#b8a384'); g.ctx.fx.ring(t.at, { color: '#ffd68a', radius: 2, life: 0.5, glow: 2 })
}
function sell(t) { const at = t.at, back = g.posts.sell(t, refund()); earn(back); g.ctx.audio.play('splinter', { at, volume: 0.5 }); g.ctx.fx.dust(at, 4, '#b8a384'); g.ctx.fx.number(at, `+${back}`, { color: '#ffe2a6' }) }

// ---- The course of a run ------------------------------------------------------------

function early() {
  const { ctx } = g, bonus = g.waves.bonus
  g.called++; earn(bonus); ctx.run.add(bonus * 2); if (g.called < 4) ctx.hud.toast(`${bonus} supplies for calling early`, { tone: 'good', seconds: 1.2 }); g.waves.start()
}
function waveStarts(n) {
  const { ctx } = g, boss = g.waves.queue.find((q) => FOES[q.kind].boss)
  ctx.audio.play('horn', { volume: 0.5 })
  if (boss) { ctx.hud.banner(FOES[boss.kind].name, n === ctx.params.waves ? 'The last wave' : `Wave ${n}`, 2.2); ctx.audio.play('toll', { volume: 0.7 }) } else if (n === 1 && !ctx.input.touch) ctx.hud.banner('Hold the gate', '', 1.6)
}
function waveCleared(n) {
  const { ctx } = g, p = ctx.params
  const bells = g.posts.list.reduce((sum, t) => sum + (t.v.supplies ?? 0), 0), pay = Math.round(p.waveSupplies + n * 4 + bells)
  earn(pay); ctx.run.add(40 + n * 12 + Math.round((g.gate / g.gateMax) * 40)); ctx.audio.play('chest', { volume: 0.5 })
  if (n === p.waves) return win()
  ctx.hud.toast(`Wave ${n} held, ${pay} supplies`, { tone: 'good', seconds: 1.8 })
  if (n % p.giftEvery === 0) ctx.hud.choose({ title: 'The town sends help', sub: 'Pick one', cards: offer(ctx.rng), onPick: (card) => { card.use(g); g.posts.refresh(); ctx.audio.play('levelup') } })
}
function win() {
  const { ctx } = g
  g.won = true; ctx.run.add(1500 + Math.round((g.gate / g.gateMax) * 1500)); ctx.audio.play('win')
  if (!ctx.params.endless) return end('The valley is safe')
  ctx.hud.choose({ title: 'The valley is safe', sub: `All ${ctx.params.waves} waves held`, cards: [{ name: 'Rest', text: 'End here and keep the points.', icon: 'flag' }, { name: 'Hold on', text: 'More waves, more points, no end.', icon: 'skull' }], onPick: (_, i) => { if (i === 0) end('The valley is safe') } })
}
function end(title) {
  g.over = true; g.ctx.hud.bar(null); g.ctx.hud.turn(null); g.ctx.run.end({ title })
}

function fell(w) {
  const { ctx } = g, f = w.data.foe
  const left = Math.round(f.supplies * ctx.params.killSupplies)
  g.fallen++; earn(left); ctx.run.add(f.points); if (g.waves.n <= 3 && !g.over && left) ctx.fx.number(w.position, `+${left}`, { color: '#ffe2a6' })
  if (f.boss) { ctx.fx.explosion(w.position, { size: 2, color: '#ffd9a0', shake: 0.2 }); ctx.audio.play('splinter', { at: w.position }); ctx.hud.toast(`${f.name} has fallen`, { tone: 'good' }) }
}
function leak(w) {
  const { ctx } = g, f = w.data.foe, at = { x: GATE.x - 0.4, y: w.position.y + 1.2, z: w.position.z }
  g.army.bosses = g.army.bosses.filter((b) => b !== w)
  if (g.over || g.army.show) return
  g.scenery.knock(); g.gate = Math.max(0, g.gate - f.leak); ctx.audio.play('splinter', { at: w.position }); ctx.fx.debris(w.position.clone().setY(at.y), { color: '#7a5d43', count: 12, size: 0.16, speed: 5 }); ctx.fx.shake(0.16); ctx.fx.tint('#d8432e', 0.22, 0.4); ctx.fx.number(w.position, `-${f.leak}`, { color: '#ff8a72', big: true })
  if (g.gate > 0) return
  if (ctx.run.useLife()) { g.gate = g.gateMax; g.army.drive(16); ctx.hud.banner('Spare gate', 'The army falls back', 2); ctx.audio.play('gong') } else breach()
}
/** The doors come down and the view leans in. */
function breach() {
  const { ctx } = g, at = new THREE.Vector3(GATE.x + 0.6, height(GATE.x, GATE.z) + 1.4, GATE.z)
  if (!g.panel.slim) ctx.hud.stat('gate', 'Gate', 0)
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
  view: { from: [21, 9, 17], look: [-6, 0, -4], drift: 0.6, fov: 40, phone: { from: [26, 15, 2], look: [-6, 0, -2] } },
  setup, startRun, update,
  idle(dt, ctx) { if (g.played) g.title.after(dt); else g.title.step(dt); const now = g.played ? ctx.time.now : g.title.clock; blow(now); runWater(now); g.scenery.step(dt, now) },
  endRun: () => (g.over = true, g.panel.close(), { 'Waves held': Math.max(0, g.waves.n - (g.waves.fighting ? 1 : 0)), 'Foes stopped': g.fallen, 'Called early': g.called }),
  bot: (ctx) => bot(ctx, g),
})
