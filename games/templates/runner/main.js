import { clamp, damp, defineGame, lerp, THREE } from '@ploot/engine'
import { createBot } from './bot.js'
import { createCourse } from './course.js'
import { createCritters } from './critters.js'
import { addLooks } from './looks.js'
import manifest from './manifest.json'
import { createMatch, prepare } from './match.js'
import { createPieces } from './pieces.js'
import { createPlayer, explorerBody } from './player.js'
import { createScenery, homeCamp } from './scenery.js'
import { createStock } from './stock.js'

// Sky-island platformer. Climb from island to island, chain coins and bops for a
// higher multiplier, reach the camps, stay above the storm. This file connects
// the parts and keeps the score. What other people change about it is in match.js.

const at = new THREE.Vector3()
let stock, pieces, critters, course, scenery, cast, player, play, storm, combo, stats, wind, match = null, clock = 0

export default defineGame({
  manifest,
  view: { from: [0.7, 1.5, -3.1], look: [-0.15, 1.65, 4], drift: 0.05, fov: 50, phone: { from: [0.3, 1.7, -4.2], look: [-0.3, 1.5, 4], drift: 0.04, fov: 58 } },

  setup(ctx) {
    ctx.physics.gravity = ctx.num('gravity')
    stock = createStock(ctx); addLooks(stock, ctx.theme)
    if (ctx.room.together) prepare(ctx, stock)
    pieces = createPieces(ctx, stock, ctx.theme)
    critters = createCritters(ctx, ctx.theme)
    course = createCourse(ctx, stock, pieces, critters)
    scenery = createScenery(ctx, stock)
    homeCamp(ctx)
    cast = titleCast(ctx)
    storm = { y: -ctx.num('stormGap'), gap: ctx.num('stormGap') }
    course.begin(11); scenery.reset(course.list, storm)
    ctx.audio.music('bright', 0.25)
  },

  startRun(ctx) {
    const { audio, run, hud } = ctx, seed = Math.round(ctx.num('seed'))
    cast.show(false)
    storm = { y: -ctx.num('stormGap'), gap: ctx.num('stormGap'), wait: 6, hit: 0 }
    combo = { n: 0, left: 0, best: 1 }; stats = { height: 0, coins: 0, bops: 0, camps: 0, tens: 0, falls: 0 }
    match = ctx.room.together ? createMatch(ctx, { course, scenery, stats, chain: () => multiplier(ctx), best: () => combo.best, lose() { combo.n = 0 } }) : null
    // seed 0 gives a new course every run, any other number always the same one.
    if (match) course.begin(match.seed(seed || ctx.rng.int(1, 1e9)), undefined, match.metres); else course.begin(seed || ctx.rng.int(1, 1e9))
    if (scenery.look) scenery.setSky(0); scenery.reset(course.list, storm)
    player = createPlayer(ctx, match?.start.at ?? [0, 0, -1.5], 0)
    player.onKick = () => ctx.moment('wall-kick')
    player.onFrame = (dt, alpha) => { stock.frame(alpha); scenery.frame(dt) }
    play = createBot(ctx, course, critters)
    course.onCoin = (c, p) => onCoin(ctx, c, p); course.onCamp = (p) => onCamp(ctx, p)
    critters.onBop = (m, p, power) => { stats.bops++; const got = pay(ctx, ctx.num('bopPoints') * power * chain(ctx)); ctx.fx.number(p.setY(p.y + 0.9), `+${got}`, { big: true }); note(ctx); ctx.moment('critter-bopped') }
    wind = run.own(audio.loop('wind', 0)); audio.music('bright', 0.5)
    if (match) match.begins(player, storm); else hud.banner('Climb!', 'The storm is rising', 1.8)
  },

  update(dt, ctx) {
    stock.step(dt)
    if (match?.watching(dt)) return
    course.step(dt, player); critters.step(player, dt)
    saws(ctx); weather(dt, ctx); score(dt, ctx)
    if (!player.dead && (player.position.y < course.floor() - 6.5 || player.position.y < storm.y - 1.2)) fall(ctx)
    player.guide = course.guide(player.position)
    match?.update(dt)
    wind.volume(clamp((player.speed - 5) / 14, 0, 0.5) + (player.gliding ? 0.35 : 0) + (player.grounded ? 0 : 0.12)); wind.pitch(player.gliding ? 1.2 : 0.9)
  },

  endRun() {
    // Shown on the last screen.
    if (match) return match.facts()
    return { Height: `${stats.height} m`, Camps: stats.camps, Coins: stats.coins, 'Best chain': `x${combo.best}` }
  },

  idle(dt, ctx) {
    // The world keeps moving behind the title and while a run ends.
    clock += dt; stock.step(dt)
    if (player && ctx.player === player) { course.animate(dt, ctx.time.now); return }
    course.animate(dt, clock); critters.idle(dt); cast.update(dt)
    scenery.update(dt, storm, course.list); stock.frame(1); scenery.frame(dt)
  },

  bot: () => play?.(),
})

// ---- Score --------------------------------------------------------------------

const pay = (ctx, points) => (match?.closed ? 0 : ctx.run.add(points))
const multiplier = (ctx) => Math.min(ctx.num('comboMax'), 1 + Math.floor(combo.n / ctx.num('comboStep')))
/** Adds one link to the chain and returns the multiplier. */
function chain(ctx) { const was = multiplier(ctx); combo.n++; combo.left = ctx.num('comboSeconds'); if (combo.n % 10 === 0) ctx.moment('chain-ten', combo.n); const k = multiplier(ctx); if (k > was) { ctx.audio.play('powerup', { volume: 0.5, pitch: 0.9 + k * 0.1 }); combo.best = Math.max(combo.best, k) } return k }
/** Every link of the chain sounds a step higher. */
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24]
const note = (ctx) => ctx.audio.tone({ note: 67 + SCALE[Math.min(SCALE.length - 1, combo.n % 11)], seconds: 0.14, volume: 0.35 })

function onCoin(ctx, c, p) {
  const gem = c.kind === 'gem', got = pay(ctx, ctx.num(gem ? 'gemPoints' : 'coinPoints') * chain(ctx))
  stats.coins++; ctx.fx.pickup(p, gem ? ctx.theme.accent : '#ffcf4a'); ctx.audio.play('coin', { volume: gem ? 0.9 : 0.45 }); note(ctx)
  ctx.moment('coin-taken')
  if (gem) { ctx.fx.number(p, `+${got}`, { big: true, color: '#ffcf4a' }); ctx.moment('gem-found') }
}

function onCamp(ctx, piece) {
  stats.camps++; player.heal(ctx.num('campHeal')); if (!match) storm.y = Math.min(storm.y, piece.y - ctx.num('stormGap') * 0.8)
  const got = pay(ctx, ctx.num('campPoints') * chain(ctx))
  ctx.hud.banner(`Camp ${stats.camps}`, `+${got} points`, 1.8); ctx.audio.play('win', { volume: 0.8 }); player.body.play('cheer', { seconds: 0.9 })
  if (ctx.params.skyChange && !ctx.sky.fixed) { ctx.fx.tint('#ffffff', 0.55, 0.9); scenery.next() }
  ctx.moment('camp-reached', stats.camps); if (stats.camps === 5) ctx.moment('camp-five')
}

function score(dt, ctx) {
  const { hud } = ctx, seconds = ctx.num('comboSeconds')
  // Only ground under the feet counts, so a flower does not pay by itself.
  if (player.grounded && player.ground) { const h = Math.floor(player.position.y); if (h > stats.height) { pay(ctx, (h - stats.height) * ctx.num('heightPoints')); stats.height = h; const tens = Math.floor(h / 10); if (tens > stats.tens) { stats.tens = tens; ctx.moment('ten-metres', tens * 10) } } }
  combo.left = Math.max(0, combo.left - dt); if (combo.left <= 0) combo.n = 0
  hud.combo(multiplier(ctx), combo.left / seconds); if (!match || match.kind === 'points') hud.stat('height', 'Height', `${stats.height} m`)
}

// ---- Danger -------------------------------------------------------------------

function saws(ctx) {
  const p = player.position
  for (const q of course.list) {
    if (!q.saws || Math.abs(q.z - p.z) > 14) continue
    for (const s of q.saws) if (Math.hypot(s.x - p.x, s.z - p.z) < s.r * 0.75 + player.radius && p.y < s.y + s.r * 0.8 && p.y + player.height > s.y - s.r) { if (player.hurt(ctx.num('sawDamage') * ctx.num('dangerDamage'), { from: s, knock: 9 })) { player.locked = 0.2; combo.n = 0; ctx.audio.play('clang', { at: p }); ctx.fx.sparks(at.copy(p).setY(p.y + 0.6)) } }
  }
}

function weather(dt, ctx) {
  if (match) return match.weather(dt)
  const n = ctx.num, ground = course.current.y
  storm.wait -= dt
  // After the ramp it still gets a little faster every minute, so every run ends.
  const over = Math.max(0, ctx.time.now - n('stormRampSeconds')) / 60
  if (storm.wait < 0) storm.y += (lerp(n('stormSpeed'), n('stormSpeedMax'), clamp(ctx.time.now / n('stormRampSeconds'))) + over * n('stormGrowth')) * n('stormPace') * dt
  // It never falls hopelessly behind a fast climber.
  storm.y = Math.max(storm.y, damp(storm.y, ground - n('stormMaxGap'), 0.8, dt))
  storm.gap = Math.max(0, player.position.y - storm.y)
  scenery.update(dt, storm, course.list)
  ctx.hud.wave(storm.gap < 1 ? 'In the storm' : `Storm ${Math.round(storm.gap)} m`, clamp(1 - storm.gap / n('stormMaxGap')))
  ctx.audio.intensity(0.4 + scenery.dark * 0.5)
  if (storm.gap < 0.4 && player.hurt(n('stormDamage') * n('dangerDamage'))) ctx.hud.toast('Climb out of the storm', { tone: 'bad', seconds: 1.4 })
}

/** Falling costs health and brings the explorer back to the last island. */
function fall(ctx) {
  const { fx, audio } = ctx, s = course.safe
  combo.n = 0; audio.play('splash', { volume: 0.8 }); ctx.moment('fall')
  if (match) { if (match.falls(s)) return } else {
    player.hurt(ctx.num('fallDamage'), { always: true })
    if (player.dead) return
    storm.y = Math.min(storm.y, s.y - 7)
  }
  course.current = s
  const next = course.get(s.order + 1), yaw = next ? Math.atan2(next.x - s.x, next.z - s.z) : 0
  player.teleport([s.x, s.y + 0.05, s.z], yaw); player.safe = 1.6
  fx.tint(ctx.theme.fog, 0.9, 0.4); fx.ring(player.position, { radius: 3, life: 0.5 })
}

// ---- Title screen ---------------------------------------------------------------

function titleCast(ctx) {
  const owned = () => `${ctx.coin.bonus('skin')} ${ctx.coin.unlocked('gold')}`
  let who = null, old = null, wait = 0, look = ''
  const release = () => { old?.dispose(); old = null }
  function dress() {
    // The old body goes a little later: freeing a shader that still compiles is an error.
    release(); if (who) { who.object.removeFromParent(); old = who; wait = 2 }
    look = owned(); who = explorerBody(ctx).body; who.object.position.set(-0.45, 0, 1.1); who.object.rotation.y = 2.75; who.lookYaw = 0.2
    ctx.scene.add(who.object)
  }
  dress()
  return {
    show(v) { who.object.visible = v },
    // A look bought in the shop shows at once.
    update(dt) { if (owned() !== look) dress(); if (old && (wait -= dt) < 0) release(); who.update(dt) },
  }
}
