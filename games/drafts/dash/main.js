import { clamp, defineGame, Rng, toColor } from '@coinop/engine'
import { createBot } from './bot.js'
import { createChaser } from './chaser.js'
import { createCity } from './city.js'
import { createCourse } from './course.js'
import { createDasher } from './dasher.js'
import { addSounds, createFeel, warmUp } from './feel.js'
import { gearLooks, POWERS } from './gear.js'
import { createLights } from './lights.js'
import { roofLooks } from './looks-roof.js'
import { hallLooks, yardLooks } from './looks-yard.js'
import manifest from './manifest.json'
import { createMissions, freshProgress } from './missions.js'
import { loadPaint, paintUniforms } from './paint.js'
import { createPlace } from './place.js'
import { createPowers } from './powers.js'
import { createRain } from './rain.js'
import { createSky } from './sky.js'
import { createStock } from './stock.js'
import { createSwipes } from './swipes.js'
import { createTitle, titleLooks } from './title.js'
import { createFloor } from './wet.js'

// Endless run over wet rooftops and a freight yard. This file connects the parts,
// keeps the score and talks to the display. Tuning lives in manifest.params.

let stock, floor, city, lights, place, rain, chaser, title, sky
let course, runner, feel, powers, missions, stats, bot, loops, tip = null, listT = 0
/** What a player keeps from run to run while the page is open. */
const progress = freshProgress()
let runs = 0, warm = 3

export default defineGame({
  manifest,
  view: { from: [1.5, 1.42, -3.7], look: [0.55, 1.62, 4], drift: 0.035, fov: 46, phone: { from: [0.9, 1.5, -4.6], look: [0, 1.5, 4], drift: 0.03, fov: 56 } },

  async setup(ctx) {
    await loadPaint(ctx)
    stock = createStock(ctx); floor = createFloor(ctx); sky = createSky(ctx); city = createCity(ctx); lights = createLights(ctx)
    roofLooks(stock); yardLooks(stock); hallLooks(stock); gearLooks(stock); titleLooks(stock)
    place = createPlace(ctx, stock, floor, city, lights); rain = createRain(ctx); chaser = createChaser(ctx, lights); title = createTitle(ctx, stock, lights, chaser)
    // Hints sit above the way, on upright phones below the runner, never on his back.
    const hint = () => { document.querySelector('.cg-prompt').style.top = innerWidth < innerHeight ? '80%' : '25%' }
    addEventListener('resize', hint); hint()
    addSounds(ctx.audio); createSwipes(ctx, () => !!runner && ctx.run.active)
    lay(ctx, 7, true)
    ctx.audio.music('tense', 0.15)
  },

  startRun(ctx) {
    const { audio, run, coin, num } = ctx, seed = Math.round(num('seed'))
    title.release()
    // seed 0 gives a new course every run, any other number always the same one.
    lay(ctx, seed || ctx.rng.int(1, 1e9), ctx.params.teach && runs === 0); runs++
    stats = { metres: 0, fuses: 0, cells: 0, slides: 0, jumps: 0, walls: 0, upper: 0, powers: 0, clean: 0, goals: 0 }
    runner = createDasher(ctx, course, (what, info) => heard(ctx, what, info)); feel = createFeel(ctx, runner); runner.glideFrom(ctx.camera)
    powers = createPowers(ctx, course, runner, {
      fuse: (f) => { feel.fuse(f); stats.fuses++; if (f.cell) stats.cells++; pay(ctx, num(f.cell ? 'cellPoints' : 'fusePoints')) },
      power: (kind) => { stats.powers++; feel.power(kind); ctx.hud.toast(POWERS[kind].say, { seconds: 1.4 }) },
      done: () => audio.play('click', { volume: 0.5, pitch: 0.7 }),
    })
    missions = createMissions(progress, ctx.rng, stats, {
      goal: (g) => { stats.goals++; listT = 4; pay(ctx, num('missionPoints')); audio.play('levelup', { volume: 0.6 }); ctx.hud.toast(`${g.say}: done`, { tone: 'good', seconds: 1.8 }) },
      set: (n) => { listT = 7; ctx.hud.banner(`Score x${base(ctx)}`, 'Three new goals', 2); audio.play('win', { volume: 0.6 }) },
    })
    chaser.begin(); bot = createBot(ctx, course, runner); tip = null; listT = 6
    runner.onFrame = (dt, alpha, at) => picture(dt, alpha, at.z, at.y + 0.95, at.x)
    loops = { wind: run.own(audio.loop('wind', 0)), rain: run.own(audio.loop('rain', ctx.theme.weather === 'rain' ? 0.3 : 0)) }
    audio.music('drive', 0.35)
    if (coin.unlocked('gold')) ctx.hud.toast(`Gold trim for ${coin.tier.name}`, { seconds: 1.6 })
  },

  update(dt, ctx) {
    const z = runner.position.z
    stock.step(); course.step(z); place.step(z)
    if (!runner.dead) { powers.update(dt); score(dt, ctx) }
    feel.update(dt); chaser.update(dt, runner); weather(z)
    show(dt, ctx)
  },

  endRun() {
    progress.best = Math.max(progress.best, stats.metres)
    return { Distance: `${stats.metres} m`, Fuses: stats.fuses, 'Goals done': stats.goals, 'Best distance': `${progress.best} m` }
  },

  idle(dt, ctx) {
    stock.step()
    if (runner && ctx.player === runner) { place.step(runner.position.z); feel.update(dt); chaser.update(dt, runner); return }
    // The clouds arrive a moment after the first picture.
    if (sky && sky.ready() && !sky.done) { sky.done = true; sky.reflections() }
    if (warm-- > 0) warmUp(ctx.fx)
    title.update(dt); picture(dt, 1, 0)
  },

  bot: () => bot?.(),
})

/** Lays a new course from the start. */
function lay(ctx, seed, teach) {
  stock.clear(); lights.clear(); floor.clear(); place.begin(seed)
  course = createCourse({ rng: new Rng(seed), num: ctx.num, teach, speedScale: clamp(ctx.coin.effect('speed'), 0.7, 1.4), onAdd: place.add, onDrop: place.drop })
  title.begin(); course.step(0); place.step(0)
}

/** Light along the edges of the runner. It shows which power-up he carries. */
const RIM = { none: toColor('#7ea6d8'), shield: toColor(POWERS.shield.color).multiplyScalar(5), magnet: toColor(POWERS.magnet.color).multiplyScalar(1.7) }
function picture(dt, alpha, z, y = 0.95, x = 0) { paintUniforms.uChest.value.set(x, y, z); paintUniforms.uCut.value = runner?.wall ? 0 : 1.05; paintUniforms.uRim.value.lerp(runner?.shieldT > 0 ? RIM.shield : powers?.left.magnet > 0 ? RIM.magnet : RIM.none, Math.min(1, dt * 7)); stock.frame(alpha); city.frame(z); lights.frame(dt, z); rain.frame(dt); chaser.frame() }

/** Inside the hall it does not rain. */
function weather(z) {
  const inside = course.sets.some((s) => s.kind === 'hall' && z > s.z0 + 2 && z < s.z1 - 4)
  rain.amount = inside ? 0 : 1; loops.rain.volume(inside ? 0.12 : 0.3); loops.wind.volume(clamp((runner.speed - 8) / 30, 0, 0.45) + (runner.jetting ? 0.25 : 0)); loops.wind.pitch(0.8 + runner.speed / 60)
}

// ---- Score --------------------------------------------------------------------------

const base = (ctx) => Math.min(ctx.num('multiplierMax'), 1 + progress.sets)
function pay(ctx, points) { return ctx.run.add(points * base(ctx) * (powers.double ? 2 : 1)) }

function score(dt, ctx) {
  const m = Math.max(0, Math.floor(runner.position.z))
  if (m > stats.metres) { const more = m - stats.metres; pay(ctx, more * ctx.num('metrePoints')); stats.metres = m; stats.clean += more; if (runner.position.y > 2 && !runner.jetting) stats.upper += more }
  missions.update()
}

/** Everything the runner does passes here on its way to the ears. */
function heard(ctx, what, info) {
  feel?.tell(what, info)
  if (what === 'slide') stats.slides++; else if (what === 'jump') stats.jumps++; else if (what === 'wall') stats.walls++
  else if (what === 'mistake') { stats.clean = 0; if (!runner.dead && runner.lead > 0) ctx.hud.toast(info.kind === 'fall' ? 'Just caught the edge' : 'The drone is closer', { tone: 'bad', seconds: 1.3 }) }
}

// ---- Display --------------------------------------------------------------------------

const TIPS = {
  side: { key: 'A D', touch: 'Swipe sideways', text: 'Change lane' }, jump: { key: 'Space', touch: 'Swipe up', text: 'Jump over it' }, slide: { key: 'S', touch: 'Swipe down', text: 'Slide under it' },
  wall: { key: 'Space', touch: 'Swipe up', text: 'Jump at the lit wall' }, up: { key: '', touch: '', text: 'The high road pays more' },
}

function show(dt, ctx) {
  const { hud, input, audio } = ctx, z = runner.position.z, small = ctx.renderer.width < 700, k = base(ctx) * (powers.double ? 2 : 1), lead = runner.lead / runner.leadFull
  hud.combo(k, powers.double ? powers.left.double / (ctx.num('doubleSeconds') * ctx.coin.effect('damage')) : 1)
  hud.stat('metres', 'Distance', `${stats.metres} m`)
  hud.meter('lead', 'Lead', lead < 0.995 ? lead : null, { icon: 'boot', color: '#e9f1f8', low: 0.45 }); powers.show(hud)
  // Goals stay on wide screens. On phones they show at the start and when one is done.
  listT -= dt; hud.objective(!small || listT > 0 ? missions.list() : null, 'Goals')
  const t = course.tips.find((q) => z > q.z && z < q.until) ?? null
  if (t !== tip) { tip = t; const say = t && TIPS[t.id], key = say && (input.touch ? say.touch : say.key); hud.prompt(say ? key || '!' : null, say ? say.text : '') }
  audio.intensity(clamp(0.3 + (runner.speed - 11) / 22 + chaser.near * 0.35))
}
