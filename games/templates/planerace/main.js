import { clamp, defineGame, Rng } from '@ploot/engine'
import manifest from './manifest.json'
import { Craft, makeCraft } from './craft.js'
import './plane.js'
import { character, cruise, drive } from './drivers.js'
import { createNet } from './net.js'
import { createRace, gridOrder, LIGHTS } from './race.js'
import { createFree } from './free.js'
import { tune } from './tune.js'
import { createScene, LIGHT } from './scene.js'
import { createPlanes } from './planes.js'
import { createPylons } from './pylons.js'
import { createWheels } from './wheels.js'
import { createCamera } from './camera.js'
import { createControls, levelFor, LEVELS, presses, settings } from './controls.js'
import { createEffects } from './effects.js'
import { createSound } from './sound.js'
import { hangPosters } from './posters.js'
import { clock, createHud, ORDINAL, resultPage } from './hud.js'
import { createPoints } from './points.js'
import { unseen } from './unseen.js'

// Race planes low over the coast: a race through the gates, or free flight. This file puts the parts together: the rules are in race.js and free.js,
// the flying in plane.js. Everything one sees and hears follows the planes as they are drawn, once a picture: see picture().

/** Seconds the planes come nearer in formation before the first lamp. */
const CALM = 1.4
/** Seconds without the window in front after which a race alone stands still, and seconds of counting down before it goes on. */
const AWAY = 0.5, COUNT = 2.4
/** Seconds between two questions whether the window is in front. Each one stands on the tape of the run. */
const ASK = 0.1
const rested = (last) => ({ had: false, away: 0, last, count: 0, said: 0, asked: 0, here: true })
let scene, planes, pylons, wheels, camera, controls, effects, sound, hud, race = null, points = null, shown = null, auto = false, pause = rested(0), hinted = 0
const view = { from: [0, 3, 8], look: [0, 1, 0], drift: 0, fov: 40, phone: { from: [0, 3, 8], look: [0, 1, 0], drift: 0, fov: 56 } }
/** Planes that fly along the coast behind the title. */
let show = [], shows = 0

/** The graphics card builds its programs on the side, which takes as long as all the rest. The bar shows how many are done, and the page stays awake. */
async function painted(ctx) {
  const list = () => ctx.renderer.three?.info?.programs ?? [], from = performance.now(); await ctx.loading('Painting the coast', 0.58)
  for (;;) { const all = list(), done = all.filter((p) => !p.isReady || p.isReady()).length; if (done === all.length || performance.now() - from > 15000) break; await ctx.loading('Painting the coast', 0.58 + 0.38 * (done / all.length)); await new Promise((r) => setTimeout(r, 120)) }
  await ctx.loading('Warming the engines', 0.97)
}

export default defineGame({
  manifest, view, look: LIGHT,

  async setup(ctx) {
    await ctx.loading('Getting the coast', 0.05); if (!ctx.room.together) ctx.hud.modes = [{ id: 'free', label: 'Free flight', casual: true }]
    // Our server plays a race again without anybody who looks: only the race itself is there then. The points come out the same.
    if (ctx.unseen) ({ scene, planes, pylons, camera, effects, sound } = await unseen(ctx))
    else { scene = await createScene(ctx, (text, share) => ctx.loading(text, share)); hangPosters(ctx, scene); await ctx.loading('Rolling out the planes', 0.48); planes = await createPlanes(ctx, scene) }
    planes.ready(ctx.room.together ? [0, 1, 2, 3, 4, 5, 6, 7].filter((n) => n !== ctx.room.seat) : Array.from({ length: clamp(Math.round(ctx.num('rivals')), 0, 7) }, (_, i) => i + 1))
    if (!ctx.unseen) { await ctx.loading('Filling the sea', 0.53); scene.fill(); pylons = createPylons(ctx, scene, planes.coin); wheels = createWheels(planes.pool[0].hero); camera = createCamera(ctx, scene.course); effects = createEffects(ctx, scene, planes); sound = createSound(ctx, scene, planes) }
    controls = createControls(ctx, { usual: usual(ctx), rivals: ctx.num('rivals') }); hud = createHud(ctx, scene)
    settings.changed = () => { camera.view = settings.bonnet ? 1 : 0; race?.own?.craft.help?.(settings.help) }
    resultPage(ctx, () => shown); parade(ctx)
    if (!ctx.unseen) await painted(ctx)
  },

  startRun(ctx) {
    scene.air.now = ctx.time.now; hinted = 0
    const { room } = ctx, free = ctx.run.mode === 'free' && !room.together, level = room.together ? usual(ctx) : levelFor(usual(ctx)); clear(); shown = null; auto = false
    const made = (seat) => { const c = makeCraft(ctx, 'plane', { course: scene.course, sea: scene.air, tune: tune('plane', { assist: 1, gusts: ctx.num('gusts') }), player: seat.me }); c.unnamed = true; ctx.vehicles.push(c); if (seat.me) ctx.player = c; return c }
    if (free) { const seat = room.fill(1)[0]; race = createFree(ctx, { course: scene.course }); race.add(made(seat), seat); points = null }
    else {
      const seats = gridOrder(ctx, room.fill(room.together ? 8 : 1 + clamp(Math.round(ctx.num('rivals')), 0, 7)))
      race = createRace(ctx, { course: scene.course, laps: clamp(Math.round(ctx.num('laps')), 1, 9), level: LEVELS[level], before: CALM })
      for (const seat of seats) { const c = made(seat); room.bind(c, seat, Craft.TRAVELS); race.add(c, seat) }
      createNet(ctx, race)
      // The level that is really flown, so the easier first race pays like an easy one.
      points = race.own ? createPoints(ctx, race, { level, others: race.cars.length - 1 }) : null
    }
    const on = race.cars, own = race.own, me = own?.craft ?? on[0].craft
    planes.dress(on.map((e) => ({ craft: e.craft, me: e === own, n: e.seat.n, color: e.seat.color }))); on.forEach((e, i) => { e.look = planes.on[i]; e.title = e.look.title ?? '' }); pause = rested(ctx.time.real)
    if (own) own.craft.help?.(settings.help)
    camera.view = settings.bonnet ? 1 : 0; camera.follow(me); effects.begin(); sound.begin(); hud.begin(race, (e) => e.look?.paint ?? '#fff')
    listen(ctx, own); me.frame = (dt, alpha = 1) => picture(ctx, dt, alpha)
  },

  update(dt, ctx) {
    // The planes have moved already. The next step flies in the air of this moment, the same one on every screen.
    scene.air.now = ctx.time.now
    const { input } = ctx, c = controls.read(dt), own = race.own?.craft
    if (!auto) race.command(c.gas, c.brake, c.turn, c.pull); auto = false
    if (input.pressed('back')) race.back()
    if (own && !race.own.time) { if (input.pressed('smoke')) own.smoke = !own.smoke; if (race.free || race.state === 'race') { if (input.pressed('rollLeft')) own.roll(-1); if (input.pressed('rollRight')) own.roll(1) } }
    if (input.pressed('view')) { settings.bonnet = !settings.bonnet; camera.view = settings.bonnet ? 1 : 0 }
    camera.back = c.behind && race.state !== 'done'; controls.lost(!!race.lost); help(ctx)
    race.step(dt); effects.step()
  },

  /** Behind the title and behind the result. */
  idle(dt, ctx) {
    // The run is over, its card is not there yet: everybody flies on.
    if (race && !race.free && !ctx.hud.screen && ctx.player) { scene.air.now = ctx.time.now; race.command(0, 0, 0, 0); race.step(dt); effects.step(); return }
    if (ctx.hud.screen === 'title' || !race) { if (!show.length) parade(ctx); passing(ctx, dt); return }
    sound.stop(); hud.end(); if (ctx.unseen) return; scene.air.now += dt; camera.frame(dt, true); scene.frame((race.own ?? race.order()[0]).craft.position); pylons.frame(dt, -1, !race.free); effects.frame()
  },

  // In a room the card counts places among people only, so ours, with the computers, would contradict it.
  endRun: (ctx) => { const e = race?.own; return e && !race.free ? { ...(!ctx?.room?.together && { Place: ORDINAL[e.place - 1] }), ...(e.best && { 'Best lap': clock(e.best) }) } : {} },

  bot(ctx) {
    const e = race?.own; if (!e || !race.plan || race.state !== 'race') return
    e.mind ??= character(new Rng(5), 0, 0.97, scene.course.length, 9); drive(e.craft, race.plan, e.mind, race.cars.map((q) => q.craft)); auto = true; void ctx
  },
})

function listen(ctx, own) {
  const { room, run } = ctx, mine = (e) => e === own, paid = (got, why) => { if (got > 0) hud.points?.(got, why) }
  race.on('knock', (e, strength, _x, _z, at) => { effects.knock(at, strength, e.craft); if (mine(e)) { camera.hit(strength); sound.knock(at, strength) } }).on('back', (e) => { effects.cut(e.craft); if (mine(e)) camera.cut() })
  if (race.free) return
  race.on('sector', (e, n, seconds, clean, flown) => { if (mine(e)) paid(points.sector(n, seconds, clean, flown), 'sector') })
  race.on('light', () => sound.lamp(false)).on('green', () => { sound.lamp(true); hud.shout('GO', 0.95) })
    .on('lap', (e, n, t, best) => { if (!mine(e)) return; ctx.moment('lap-finished', n); if (best && n > 1) ctx.moment('best-lap'); if (n === race.laps - 1) ctx.hud.banner('Last lap', '', 1.8) })
    .on('place', (e, now, before) => { if (!mine(e) || race.t < 4 || now >= before) return; ctx.moment('overtake', now); if (now === 1) ctx.moment('lead') })
    .on('pole', (e, n) => { pylons.hit(n, e.craft.velocity); if (mine(e)) { camera.hit(4); sound.pole(null); hud.say('Pylon hit, engine slowed', 1.8) } else if ((e.look?.far ?? 999) < 250) sound.pole(e.craft.position) })
    .on('miss', (e, k, n) => { if (!mine(e)) return; sound.miss(); hud.say(n > 1 ? 'Two gates missed, back to the course' : e.craft.position.y > race.course.gates[k].high ? 'Too high over the gate, engine slowed' : 'Missed the gate, engine slowed', 2.4) })
    .on('home', (e, time, place) => {
      if (!mine(e)) return
      paid(points.finish(), 'finish'); e.craft.smoke = true
      const say = () => { const p = e.place; paid(points.place(p), 'place'); ctx.hud.banner(`${ORDINAL[p - 1]} place`, '', 2.6); ctx.moment('race-finished', p); if (p <= 3 && race.cars.length > 3) ctx.moment('podium', p); if (p === 1 && race.cars.length > 1) ctx.moment('race-won') }
      // Somebody else may have been first a tenth of a second ago, and his word is still on its way: the place comes when it is sure.
      camera.honour = 0; void place; if (room.together) { ctx.hud.banner('Finished', '', 1.2); ctx.time.after(0.5, say) } else { say(); settings.races++; controls.keep() }
      if (room.together) ctx.time.after(0.6, () => run.end({ time })); else ctx.time.after(4, () => end(ctx, race.cars.length < 2 ? 'Race finished' : e.place === 1 ? 'You won the race' : `You finished ${ORDINAL[e.place - 1]}`))
    })
    .on('over', () => { if (!own?.time) { if (room.together) run.end({ title: 'Out of time' }); else end(ctx, 'Out of time') } })
}
const usual = (ctx) => clamp(Math.round(ctx.num('level')), 0, 2)
/** What to press: before the first race, on the runway, and in the first moments of a free flight. */
function help(ctx) {
  const e = race.own; if (!e) return; const c = e.craft, say = presses(ctx.input.device)
  if (!race.free) { hud.hint((!settings.races && race.t < 6 && !controls.used) || (race.t > 2 && !race.own?.time && controls.idle) ? say.drive : race.t < 0 ? 'Flying start. You take over at green' : ''); return }
  if (c.wheels) { hud.hint(c.wheels.v > 34 ? say.off : ''); return } hinted += 1 / 60; hud.hint(c.far > 0 ? 'End of the map, turning back' : hinted > 2 && hinted < 11 ? say.free : '')
}
/** Alone the race waits when the window is not in front any more, and afterwards it counts down with the picture standing still. */
function waiting(ctx, dt) {
  const p = pause, now = ctx.time.real; if (ctx.room.together || !race || race.own?.time) { p.last = now; return }
  if (now - p.last > dt + 0.05 && race.t > (race.free ? 0 : -LIGHTS)) { p.count = COUNT; p.said = 0; p.away = 0 } p.last = now
  if (now >= p.asked) { p.asked = now + ASK; p.here = ctx.input.focused }
  if (p.here) { p.had = true; p.away = 0 } else if (p.had && (p.away += dt) > AWAY) { p.away = 0; p.had = false; ctx.hud.pauseTap(); return }
  if (p.count <= 0) return
  const n = Math.ceil((p.count / COUNT) * 3); if (n !== p.said) { p.said = n; hud.shout(String(n), COUNT / 3); sound.lamp(false) } p.count -= dt; ctx.time.hitStop(Math.min(0.25, Math.max(0, p.count)))
}
function end(ctx, title) { if (shown) return; shown = { best: race.own?.best || 0, rows: race.results.map((r) => ({ ...r, color: race.cars.find((e) => e.seat === r.seat)?.look?.paint ?? '#fff' })) }; ctx.run.end({ title, hold: 0.9, slow: 0.2 }) }

/** Once a picture, when the engine has put every plane where it is drawn. */
function picture(ctx, dt, alpha) {
  waiting(ctx, dt); if (ctx.unseen) return
  const own = race.own ?? race.order()[0], c = own.craft, o = c.model.object, pace = dt * ctx.time.scale
  scene.frame(o.position, (1 - alpha) / 60); camera.frame(dt); planes.frame(pace, ctx.camera.position, effects.air); wheels.frame(pace, own.me ? c.gearOut : 0, c.wheels ? c.wheels.v : 20)
  pylons.frame(pace, own.time || !own.me ? -1 : c.gate, !race.free); effects.frame(); sound.frame(dt, ctx.camera, camera.view); scene.reflect(o.position, c.fly.yaw); hud.frame(dt, ctx.camera, planes)
}

// ---- Title --------------------------------------------------------------------

/** Three planes fly along the coast, and the picture flies with them. */
function parade(ctx) {
  if (!ctx.unseen) scene.air.now ||= 40
  const { course } = scene, n = Math.min(planes.pool.length, 3), from = 5900
  show = Array.from({ length: n }, (_, i) => { const c = makeCraft(ctx, 'plane', { course, sea: scene.air, tune: tune('plane', { gusts: 0.5 }), player: false }); c.reset(from - i * 13, i ? (i % 2 ? 12 : -12) : 0, 92); c.ghost = 0; c.enabled = false; c.smoke = i === 0; return c })
  planes.dress(show.map((craft, i) => ({ craft, me: i === 0, n: i }))); hud.end(); race = null; effects.begin(); shows = 0; look(); ctx.renderer.post.motionBlur = 0
}
/** Beside the first one, a little ahead of it, looking back at all three. */
function look() {
  const m = show[0].fly, f = [Math.sin(m.yaw), Math.cos(m.yaw)], at = (forward, left, up) => [m.x + f[0] * forward + f[1] * left, m.y + up, m.z + f[1] * forward - f[0] * left], s = Math.sin(shows * 0.11), q = Math.cos(shows * 0.083)
  view.from = at(12.5 + 2 * s, -10 - 1.5 * q, 2.4 + 1.2 * s); view.look = at(-1, 1.6, 0.3); view.phone.from = at(14 + 2 * s, -9, 3); view.phone.look = at(0, 0, 0.4)
}
function clear() { for (const c of show) c.dispose(); show = [] }
function passing(ctx, dt) {
  if (!show.length || ctx.unseen) return; scene.air.now += dt; shows += dt
  show.forEach((c, i) => { cruise(c, i ? (i % 2 ? 11 : -11) : 0, 12 + i * 2.5, 92 + clamp(((show[0].spot.s - i * 14 - c.spot.s + scene.course.length * 1.5) % scene.course.length) - scene.course.length / 2, -20, 20) * 0.5); c.step(dt) }); look()
  effects.step(); scene.frame(show[0].position); planes.frame(dt, ctx.camera.position, effects.air); wheels.frame(dt, 0, 0); pylons.frame(dt, -1); effects.frame(); scene.reflect(show[0].position, show[0].fly.yaw)
}
