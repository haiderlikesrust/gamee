import { clamp, defineGame, Rng, toColor } from '@ploot/engine'
import { createBot } from './bot.js'
import { createChaser } from './chaser.js'
import { createCity } from './city.js'
import { createCourse } from './course.js'
import { createDasher } from './dasher.js'
import { createDisplay } from './display.js'
import { addSounds, createFeel, warmUp } from './feel.js'
import { gearLooks, POWERS } from './gear.js'
import { COVERED, EDGE } from './lanes.js'
import { createLights } from './lights.js'
import { roofLooks } from './looks-roof.js'
import { hallLooks, yardLooks } from './looks-yard.js'
import manifest from './manifest.json'
import { createMissions } from './missions.js'
import { loadPaint, paintUniforms } from './paint.js'
import { createPlace } from './place.js'
import { createPowers } from './powers.js'
import { createRain } from './rain.js'
import { createSky } from './sky.js'
import { createStock } from './stock.js'
import { createTitle, titleLooks } from './title.js'
import { createFloor } from './wet.js'

// Endless run over city rooftops and a freight yard. This file connects the parts,
// keeps the score and passes on what happens. Tuning lives in manifest.params.
// Every run that counts starts the same: no multiplier, the same three goals, the same first roof.

let stock, floor, city, lights, place, rain, chaser, title, sky, display
let course, runner, feel, powers, missions, stats, bot, way, loops
let warm = 3
/**
 * What the player keeps until next time. start: how often three goals were done, which is the multiplier, and how far each goal
 * has come. A run that counts begins without both, and "Continue" goes on with them. keep: the longest distance and the hints he
 * no longer needs. They are only shown.
 */
let save
/** The multiplier of the last run. */
let had = 1

export default defineGame({
  manifest,
  view: {
    from: [1.08, 1.42, -3.7], look: [0.55, 1.62, 4], drift: 0.035, fov: 46,
    // Turned a little to the right, so the machine is in the picture.
    phone: { from: [1, 1.5, -4.6], look: [-1.15, 1.5, 4], drift: 0.02, fov: 56 },
  },

  async setup(ctx) {
    save = ctx.save({ start: { sets: 0, goals: {} }, keep: { best: 0, hints: [] } })
    await loadPaint(ctx)
    stock = createStock(ctx)
    roofLooks(stock); yardLooks(stock); hallLooks(stock); gearLooks(stock); titleLooks(stock)
    floor = createFloor(ctx); sky = createSky(ctx); city = createCity(ctx); lights = createLights(ctx); rain = createRain(ctx)
    place = createPlace(ctx, stock, floor, city, lights)
    chaser = createChaser(ctx, lights)
    title = createTitle(ctx, stock, lights, chaser)
    display = createDisplay(ctx, save.keep)
    // The floor of the start, only for a card stand. The runner himself moves on the plain course.
    ctx.physics.add({ at: [0, -0.5, 6], size: [EDGE * 2, 0.5, 30] })
    addSounds(ctx.audio)
    ctx.input.swipes({ left: 'left', right: 'right', up: 'jump', down: 'down' })
    ctx.hud.touchHelp = [['Swipe sideways', 'Change lane'], ['Swipe up', 'Jump, or run along a lit wall'], ['Swipe down', 'Slide, or drop faster in the air']]
    // The health of this game is the lead on the drone. A rule that heals gives some of it back.
    ctx.onHeal((share) => { const got = Math.round(runner.gain(share) * 100); feel.gain(); ctx.hud.toast(got ? `Lead +${got}%` : 'Your lead is full already', { tone: 'good', seconds: 1.6 }) })
    lay(ctx, 7)
    ctx.audio.music('tense', 0.15)
  },

  startRun(ctx) {
    const { audio, run, coin, hud, num } = ctx
    title.release()
    // seed 0 gives a new course every run, any other number always the same one.
    const seed = Math.round(num('seed')) || ctx.rng.int(1, 1e9)
    lay(ctx, seed)
    stats = { metres: 0, fuses: 0, cells: 0, slides: 0, jumps: 0, walls: 0, shifts: 0, upper: 0, powers: 0, close: 0, clean: 0, set: null, high: false, near: false, record: false }
    runner = createDasher(ctx, course, (what, info) => heard(ctx, what, info))
    runner.onOver = (title) => over(ctx, title)
    runner.glideFrom(ctx.camera)
    // Time to reach a card stand. It is the same in every run of this game.
    if (title.standing) runner.warmUp = 3
    runner.onFrame = (dt, alpha, at) => picture(dt, alpha, at.z, at.y + 0.95, at.x)
    feel = createFeel(ctx, runner)
    powers = createPowers(ctx, course, runner, {
      fuse(f) {
        if (feel.fuse(f) % 20 === 0) ctx.moment('fuse-chain')
        stats.fuses++; if (f.cell) { stats.cells++; ctx.moment('blue-cell') }
        pay(ctx, num(f.cell ? 'cellPoints' : 'fusePoints'))
      },
      power(kind, gift) {
        feel.power(kind); hud.toast(POWERS[kind].say, { seconds: 1.4 })
        if (gift) return
        stats.powers++; ctx.moment('power-up', kind); if (kind === 'jet') ctx.moment('jet-flight')
      },
      done: () => audio.play('click', { volume: 0.5, pitch: 0.7 }),
    })
    missions = createMissions(stats, {
      goal(g, last) {
        pay(ctx, num('missionPoints')); ctx.moment('goal-done', g.say)
        if (last) return
        display.goals(4); audio.play('levelup', { volume: 0.6 }); hud.toast(`${g.say}: done`, { tone: 'good', seconds: 1.8 })
      },
      set() {
        const more = missions.sets < num('multiplierMax')
        display.goals(7, 2.4); audio.play('win', { volume: 0.6 }); ctx.moment('goals-done', missions.sets)
        hud.banner(more ? `Score x${base(ctx)}` : 'All three goals', 'Here are three new goals.', 2.4)
      },
    }, save.start)
    chaser.begin(); display.begin()
    bot = createBot(ctx, course, runner, way)
    loops = { wind: run.own(audio.loop('wind', 0)), rain: run.own(audio.loop('rain', 0)) }
    audio.music('drive', 0.35)
    // A little later, so it does not stand on top of what the engine says about used items.
    const now = base(ctx)
    if (now > 1 || had > 1) ctx.time.after(0.8, () => hud.toast(now > 1 ? `You go on with score x${now}` : 'From the start: score x1 and the first goals', { seconds: 2.4 }))
    if (coin.unlocked('gold')) ctx.time.after(3.6, () => hud.toast(`Gold trim for ${coin.tier.name}`, { seconds: 1.6 }))
  },

  update(dt, ctx) {
    const { z } = runner.position
    stock.step(); course.step(z); place.step(z)
    if (!runner.dead) { powers.update(dt); score(ctx) }
    feel.update(dt); chaser.update(dt, runner); weather(ctx, z)
    const now = base(ctx)
    display.update(dt, { course, runner, powers, missions, chaser, metres: stats.metres, multiplier: now * (powers.double ? 2 : 1), next: now < ctx.num('multiplierMax') ? now + 1 : 0 })
  },

  endRun(ctx) {
    save.keep.best = Math.max(save.keep.best, stats.metres); had = base(ctx); runner.finished = true; display.learn(stats)
    return { Distance: `${stats.metres} m`, Best: `${save.keep.best} m`, Multiplier: `x${had}` }
  },

  idle(dt, ctx) {
    stock.step()
    if (runner && ctx.hud.screen !== 'title') { place.step(runner.position.z); feel.update(dt); chaser.update(dt, runner); return }
    // Back at the title after a run: the first roof has to be there again.
    if (runner) { runner = powers = null; lay(ctx, 7) }
    if (warm-- > 0) warmUp(ctx.fx)
    title.update(dt); rain.amount = 1; picture(dt, 1, 0)
  },

  bot: () => bot?.(),
})

/** Lays a new course from the start. */
function lay(ctx, seed) {
  stock.clear(); lights.clear(); floor.clear(); place.begin(seed)
  if (ctx.bot.active) way = []
  course = createCourse({ rng: new Rng(seed), num: ctx.num, way, kinds: Object.keys(POWERS), speedScale: clamp(ctx.coin.effect('speed'), 0.7, 1.4), onAdd: place.add, onDrop: place.drop })
  title.begin(); if (title.standing) course.block(-1, title.standing.z)
  course.step(0); place.step(0)
}

/** The drone has him, or he fell. The picture runs on until the drone has arrived or the fall was seen. */
function over(ctx, title) { ctx.run.end({ title, hold: 1.7, slow: 0.85 }) }

// ---- Score --------------------------------------------------------------------------

/** One more for every three goals done. */
const base = (ctx) => Math.min(Math.max(1, ctx.num('multiplierMax')), 1 + missions.sets)
const pay = (ctx, points) => ctx.run.add(points * base(ctx) * (powers.double ? 2 : 1))

function score(ctx) {
  const m = Math.max(0, Math.floor(runner.position.z)), was = stats.metres, more = m - was
  const passed = (step) => Math.floor(m / step) > Math.floor(was / step)
  if (more > 0) {
    stats.metres = m; stats.clean += more
    const top = runner.position.y > 2 && !runner.jetting
    if (top) stats.upper += more
    if (top && runner.grounded && !stats.high) { stats.high = true; ctx.moment('high-road') } else if (runner.position.y < 1) stats.high = false
    // Ten metres at a time: points are whole numbers, so a boost of 1.1 on a single one would be rounded away.
    if (passed(10)) pay(ctx, (Math.floor(m / 10) - Math.floor(was / 10)) * 10 * ctx.num('metrePoints'))
    if (passed(500)) ctx.moment('half-kilometre', m)
    if (Math.floor(stats.clean / 400) > Math.floor((stats.clean - more) / 400)) ctx.moment('flawless-stretch', stats.clean)
    for (const b of course.bars) if (b.roll && !b.passed && b.z1 < m) { b.passed = true; if (!b.gone) ctx.moment('train-passed') }
    if (save.keep.best > 0 && m > save.keep.best && !stats.record) { stats.record = true; ctx.hud.banner('New best', 'Further than ever', 1.8); ctx.audio.play('win', { volume: 0.5 }) }
  }
  const set = course.sets.find((s) => m >= s.z0 && m < s.z1)
  if (set && set !== stats.set) { if (set.kind === 'yard') ctx.moment('yard-reached'); else if (set.kind === 'hall') ctx.moment('hall-reached'); stats.set = set }
  // The drone counts as near below a third of the lead, and as shaken off when nearly all of it is back.
  const lead = runner.lead / runner.leadFull
  if (!stats.near && lead < 0.34) { stats.near = true; ctx.moment('drone-near') } else if (stats.near && lead > 0.9) { stats.near = false; ctx.moment('drone-shaken') }
  missions.update()
}

/** Everything the runner does passes here. feel.js makes it heard, this counts it. */
function heard(ctx, what, info) {
  feel?.tell(what, info)
  if (what === 'slide') stats.slides++
  else if (what === 'jump') stats.jumps++
  else if (what === 'wall') { stats.walls++; ctx.moment('wall-run') }
  else if (what === 'shift') stats.shifts++
  else if (what === 'shield') ctx.moment('shield-save')
  else if (what === 'close') { stats.close++; pay(ctx, ctx.num('closePoints')); ctx.moment('close-dodge') }
  else if (what === 'mistake') {
    stats.clean = 0
    if (runner.dead || runner.lead <= 0) return
    ctx.moment('mistake', info.kind); if (info.kind === 'fall') ctx.moment('edge-caught')
    ctx.hud.toast(info.kind === 'fall' ? 'Just caught the edge' : 'The drone is closer', { tone: 'bad', seconds: 1.3 })
  }
}

// ---- Picture ------------------------------------------------------------------------

/** Light along the edges of the runner. It shows which power-up he carries. */
const RIM = { none: toColor('#7ea6d8'), shield: toColor(POWERS.shield.color).multiplyScalar(5), magnet: toColor(POWERS.magnet.color).multiplyScalar(1.7) }, rim = toColor('#000000')

/** Writes everything that moves, once for every drawn frame. x, y, z is the chest of the runner. */
function picture(dt, alpha, z, y = 0.95, x = 0) {
  if (runner?.shieldT > 0) rim.copy(RIM.shield); else if (powers?.left.magnet > 0) rim.copy(RIM.magnet); else rim.copy(RIM.none).multiplyScalar(sky.rim)
  paintUniforms.uChest.value.set(x, y, z)
  paintUniforms.uCut.value = runner?.wall ? 0 : 1.05
  paintUniforms.uRim.value.lerp(rim, Math.min(1, dt * 7))
  sky.frame(dt); stock.frame(alpha); city.frame(z); lights.frame(dt, z); rain.frame(dt); chaser.frame()
}

/** Wind rises with the speed. Under a roof nothing falls from the sky. */
function weather(ctx, z) {
  const inside = course.sets.some((s) => COVERED.includes(s.kind) && z > s.z0 + 2 && z < s.z1 - 4), wet = ctx.sky.weather === 'rain'
  rain.amount = inside ? 0 : 1
  loops.rain.volume(!wet ? 0 : inside ? 0.12 : 0.3)
  loops.wind.volume(clamp((runner.speed - 8) / 30, 0, 0.45) + (runner.jetting ? 0.25 : 0))
  loops.wind.pitch(0.8 + runner.speed / 60)
}
