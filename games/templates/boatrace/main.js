import { clamp, defineGame, Rng } from '@ploot/engine'
import manifest from './manifest.json'
import { Craft, makeCraft } from './craft.js'
import './boat.js'
import { character, drive } from './drivers.js'
import { createNet } from './net.js'
import { createRace, gridOrder, LIGHTS } from './race.js'
import { tune } from './tune.js'
import { createScene, LIGHT } from './scene.js'
import { createBoats } from './boats.js'
import { createBuoys } from './buoys.js'
import { createCamera } from './camera.js'
import { createControls, levelFor, LEVELS, presses, settings } from './controls.js'
import { createEffects } from './effects.js'
import { createSound } from './sound.js'
import { createArch } from './lights.js'
import { hangPosters } from './posters.js'
import { clock, createHud, ORDINAL, resultPage } from './hud.js'
import { createPoints } from './points.js'
import { unseen } from './unseen.js'

// One race of boats around the buoys below the cliffs. This file puts the parts together: the rules are in race.js, the driving in boat.js.
// Everything one sees and hears follows the boats as they are drawn, once a picture: see picture().

/** Seconds the boats lie on the grid before the first lamp. */
const CALM = 1.4
/** Seconds without the window in front after which a race alone stands still, and seconds of counting down before it goes on. */
const AWAY = 0.5, COUNT = 2.4
/** Seconds between two questions whether the window is in front. Each one stands on the tape of the run. */
const ASK = 0.1
const rested = (last) => ({ had: false, away: 0, last, count: 0, said: 0, asked: 0, here: true })
let scene, cars, buoys, camera, controls, effects, sound, arch, hud, race = null, points = null, shown = null, auto = null, pause = rested(0), view = { from: [0, 3, 8], look: [0, 1, 0], drift: 0.2, fov: 42, phone: { from: [0, 3, 8], look: [0, 1, 0], drift: 0.12, fov: 58 } }
/** Boats that lie on the grid behind the title. */
let parked = []

/** The graphics card builds its programs on the side, which takes as long as all the rest. The bar shows how many are done, and the page stays awake. */
async function painted(ctx) {
  const list = () => ctx.renderer.three?.info?.programs ?? [], from = performance.now(); await ctx.loading('Painting the coast', 0.58)
  for (;;) { const all = list(), done = all.filter((p) => !p.isReady || p.isReady()).length; if (done === all.length || performance.now() - from > 15000) break; await ctx.loading('Painting the coast', 0.58 + 0.38 * (done / all.length)); await new Promise((r) => setTimeout(r, 120)) }
  await ctx.loading('Warming the engines', 0.97)
}

export default defineGame({
  manifest, view, look: LIGHT,

  async setup(ctx) {
    await ctx.loading('Getting the coast', 0.05)
    // Our server plays a race again without anybody who looks: only the race itself is there then. The points come out the same.
    if (ctx.unseen) ({ scene, boats: cars, buoys, camera, effects, sound, arch } = await unseen(ctx))
    else { scene = await createScene(ctx, (text, share) => ctx.loading(text, share)); arch = createArch(ctx, scene); hangPosters(ctx, scene); await ctx.loading('Launching the boats', 0.48); cars = await createBoats(ctx, scene) }
    cars.ready(ctx.room.together ? [0, 1, 2, 3, 4, 5, 6, 7].filter((n) => n !== ctx.room.seat) : Array.from({ length: clamp(Math.round(ctx.num('rivals')), 0, 7) }, (_, i) => i + 1))
    // The water has to know every hull that swims in it, so it comes after the boats.
    if (!ctx.unseen) { await ctx.loading('Filling the sea', 0.53); scene.fill(cars.pool.map((c) => c.hero.object)); buoys = createBuoys(ctx, scene, cars.coin); camera = createCamera(ctx, scene.course, scene.sea); effects = createEffects(ctx, scene, cars); sound = createSound(ctx, scene, cars) }
    controls = createControls(ctx, { usual: usual(ctx), rivals: ctx.num('rivals') }); hud = createHud(ctx, scene)
    settings.changed = () => { camera.view = settings.bonnet ? 1 : 0; race?.own?.craft.help?.(settings.help) }
    resultPage(ctx, () => shown); park(ctx)
    if (!ctx.unseen) await painted(ctx)
  },

  startRun(ctx) {
    scene.sea.now = ctx.time.now
    const { room } = ctx, level = room.together ? usual(ctx) : levelFor(usual(ctx)); unpark(); shown = null; auto = null
    const seats = gridOrder(ctx, room.fill(room.together ? 8 : 1 + clamp(Math.round(ctx.num('rivals')), 0, 7)))
    race = createRace(ctx, { course: scene.course, laps: clamp(Math.round(ctx.num('laps')), 1, 9), level: LEVELS[level], before: CALM })
    for (const seat of seats) { const boat = makeCraft(ctx, 'boat', { course: scene.course, sea: scene.sea, tune: tune('boat', { assist: 1 }), player: seat.me }); room.bind(boat, seat, Craft.TRAVELS); boat.unnamed = true; ctx.vehicles.push(boat); if (seat.me) ctx.player = boat; race.add(boat, seat) }
    createNet(ctx, race)
    // The level that is really driven, so the easier first race pays like an easy one.
    points = race.own ? createPoints(ctx, race, { level, others: race.cars.length - 1 }) : null
    const on = race.cars, own = race.own, me = own?.craft ?? on[0].craft
    cars.dress(on.map((e) => ({ craft: e.craft, me: e === own, n: e.seat.n, color: e.seat.color }))); on.forEach((e, i) => { e.look = cars.on[i]; e.title = e.look.title ?? '' }); pause = rested(ctx.time.real); const others = cars.on.filter((c) => !c.own && c.hero).map((c) => ({ object: c.hero.object, half: c.hero.half, middle: c.hero.middle, color: parseInt(c.paint.slice(1), 16) })); if (others.length) scene.mirror.boxes(others)
    if (own) own.craft.help?.(settings.help)
    camera.view = settings.bonnet ? 1 : 0; camera.follow(me); effects.begin(); sound.begin(); hud.begin(race, (e) => e.look?.paint ?? '#fff'); arch.set(0)
    listen(ctx, own); me.frame = (dt, alpha = 1) => picture(ctx, dt, alpha)
  },

  update(dt, ctx) {
    // The boats have moved already. The next step floats on the sea of this moment, the same one on every screen.
    scene.sea.now = ctx.time.now
    const { input } = ctx, c = controls.read(dt), a = auto; auto = null
    if (a) race.command(a[0], a[1], a[2], a[3]); else race.command(c.gas, c.brake, c.turn, c.hand)
    if (input.pressed('back')) race.back()
    if (input.pressed('view')) { settings.bonnet = !settings.bonnet; camera.view = settings.bonnet ? 1 : 0 }
    camera.back = c.behind && race.state !== 'done'; controls.lost(!!race.lost); help(ctx)
    race.step(dt); effects.step()
  },

  /** Behind the title and behind the result. */
  idle(dt, ctx) {
    // The run is over, its card is not there yet: everybody rolls on.
    if (race && !ctx.hud.screen && ctx.player) { scene.sea.now = ctx.time.now; race.command(0, 0, 0, 0); race.step(dt); effects.step(); return }
    if (ctx.hud.screen === 'title' || !race) { if (!parked.length) park(ctx); still(ctx, dt); return }
    sound.stop(); hud.end(); if (ctx.unseen) return; scene.sea.now += dt; camera.frame(dt, true); scene.frame((race.own ?? race.order()[0]).craft.position); cars.frame(0, ctx.camera.position); buoys.frame(dt, ctx.camera.position, -1, cars); effects.frame(0)
  },

  // In a room the card counts places among people only, so ours, with the computers, would contradict it.
  endRun: (ctx) => { const e = race?.own; return e ? { ...(!ctx?.room?.together && { Place: ORDINAL[e.place - 1] }), ...(e.best && { 'Best lap': clock(e.best) }) } : {} },

  bot(ctx) {
    const e = race?.own; if (!e || !race.plan) return
    e.mind ??= character(new Rng(5), 0, 0.97, scene.course.length, 9); const out = (e.out ??= [0, 0, 0, 0]); drive(e.craft, race.plan, e.mind, race.cars.map((q) => q.craft), out); auto = race.state === 'race' ? out : [race.t > -1.6 ? 0.6 : 0, 0, 0, 0]; void ctx
  },
})

function listen(ctx, own) {
  const { room, run } = ctx, mine = (e) => e === own, paid = (got, why) => { if (got > 0) hud.points?.(got, why) }
  race.on('sector', (e, n, seconds, clean) => { if (mine(e)) paid(points.sector(n, seconds, clean), 'sector') })
  race.on('light', (n) => { sound.lamp(false); arch.set(n) }).on('green', () => { sound.lamp(true); arch.set(0); hud.shout('GO', 0.95) })
    .on('start', (e, sharp) => { if (sharp && mine(e)) { ctx.hud.toast('Perfect start', { tone: 'good', seconds: 1.8 }); ctx.moment('sharp-start') } })
    .on('lap', (e, n, t, best) => { if (!mine(e)) return; ctx.moment('lap-finished', n); if (best && n > 1) ctx.moment('best-lap'); if (n === race.laps - 1) ctx.hud.banner('Last lap', '', 1.8) })
    .on('place', (e, now, before) => { if (!mine(e) || race.t < 4 || now >= before) return; ctx.moment('overtake', now); if (now === 1) ctx.moment('lead') })
    .on('knock', (e, strength, nx, nz, at) => { effects.knock(at, nx, nz, strength, e.craft); if (mine(e)) camera.hit(strength); if (mine(e) || (e.look?.far ?? 999) < 60) sound.knock(at, strength, mine(e)) })
    .on('miss', (e, k, n) => { if (!mine(e)) return; sound.miss(); hud.say(n > 1 ? 'Two pairs missed, back to the buoys' : 'Missed the buoys, engines slowed', 2.4) })
    .on('back', (e) => { effects.cut(e.craft); if (mine(e)) camera.cut() })
    .on('home', (e, time, place) => {
      if (!mine(e)) return
      paid(points.finish(), 'finish')
      const say = () => { const p = e.place; paid(points.place(p), 'place'); ctx.hud.banner(`${ORDINAL[p - 1]} place`, '', 2.6); ctx.moment('race-finished', p); if (p <= 3 && race.cars.length > 3) ctx.moment('podium', p); if (p === 1 && race.cars.length > 1) ctx.moment('race-won') }
      // Somebody else may have been first a tenth of a second ago, and his word is still on its way: the place comes when it is sure.
      camera.honour = 0; void place; if (room.together) { ctx.hud.banner('Finished', '', 1.2); ctx.time.after(0.5, say) } else { say(); settings.races++; controls.keep() }
      if (room.together) ctx.time.after(0.6, () => run.end({ time })); else ctx.time.after(3.6, () => end(ctx, race.cars.length < 2 ? 'Race finished' : e.place === 1 ? 'You won the race' : `You finished ${ORDINAL[e.place - 1]}`))
    })
    .on('over', () => { if (!own?.time) { if (room.together) run.end({ title: 'Out of time' }); else end(ctx, 'Out of time') } })
}
const usual = (ctx) => clamp(Math.round(ctx.num('level')), 0, 2)
/** What to press: during the lamps of the first race, and whenever somebody stands there after green and presses nothing. */
function help(ctx) {
  const e = race.own; if (!e) return; const { t } = race, first = !settings.races && t < 0 && t > -LIGHTS - 1, stands = t > 2 && !e.time && Math.abs(e.craft.speed) < 2 && !controls.used
  hud.hint(first || stands ? presses(ctx.input.device).drive : '')
}
/** Alone the race waits when the window is not in front any more, and afterwards it counts down with the picture standing still. */
function waiting(ctx, dt) {
  const p = pause, now = ctx.time.real; if (ctx.room.together || !race || race.own?.time) { p.last = now; return }
  if (now - p.last > dt + 0.05 && race.t > -LIGHTS) { p.count = COUNT; p.said = 0; p.away = 0 } p.last = now
  if (now >= p.asked) { p.asked = now + ASK; p.here = ctx.input.focused }
  if (p.here) { p.had = true; p.away = 0 } else if (p.had && (p.away += dt) > AWAY) { p.away = 0; p.had = false; ctx.hud.pauseTap(); return }
  if (p.count <= 0) return
  const n = Math.ceil((p.count / COUNT) * 3); if (n !== p.said) { p.said = n; hud.shout(String(n), COUNT / 3); sound.lamp(false) } p.count -= dt; ctx.time.hitStop(Math.min(0.25, Math.max(0, p.count)))
}
function end(ctx, title) { if (shown) return; shown = { best: race.own?.best || 0, rows: race.results.map((r) => ({ ...r, color: race.cars.find((e) => e.seat === r.seat)?.look?.paint ?? '#fff' })) }; ctx.run.end({ title, hold: 0.9, slow: 0.2 }) }

/** Once a picture, when the engine has put every boat where it is drawn. */
function picture(ctx, dt, alpha) {
  waiting(ctx, dt); if (ctx.unseen) return
  const own = race.own ?? race.order()[0], o = own.craft.model.object, s = own.craft.spot.s, go = race.state === 'lights' || race.state === 'grid' ? 0 : 1
  const pace = dt * ctx.time.scale; scene.frame(o.position, (1 - alpha) / 60); camera.frame(dt); cars.frame(pace, ctx.camera.position); buoys.frame(pace, ctx.camera.position, own.time || !own.me ? -1 : own.craft.gate, cars); effects.frame(pace); sound.frame(dt, ctx.camera, camera.view); void go; void s
  const f = cars.nose(cars.on[race.cars.indexOf(own)]); scene.reflect(o.position, Math.atan2(f.x, f.z)); hud.frame(dt, ctx.camera, cars)
}

// ---- Title --------------------------------------------------------------------

function park(ctx) {
  if (!ctx.unseen) scene.sea.now ||= 40
  const { course } = scene, n = Math.min(cars.pool.length, 4)
  parked = Array.from({ length: n }, (_, i) => { const g = course.grid(i), c = makeCraft(ctx, 'boat', { course, sea: scene.sea, tune: tune('boat', {}), player: false }); c.reset(g.s, g.side, 0); c.ghost = 0; c.enabled = false; return c })
  cars.dress(parked.map((craft, i) => ({ craft, me: i === 0, n: i }))); arch.set(0); hud.end(); race = null; effects.begin()
  const p = parked[0].model.object.position, y = course.heading(parked[0].spot.s), at = (forward, left, up) => [p.x + Math.sin(y) * forward + Math.cos(y) * left, p.y + up, p.z + Math.cos(y) * forward - Math.sin(y) * left]
  view.from = at(15, -9.5, 2.1); view.look = at(-0.5, 1.5, 1.2); view.phone.from = at(19, -8, 3.0); view.phone.look = at(0, 0, 1.2); ctx.renderer.post.motionBlur = 0
}
function unpark() { for (const c of parked) c.dispose(); parked = [] }
/** They lie at anchor and go up and down with the sea, which has a clock of its own here. */
function still(ctx, dt) { const c = parked[0]; if (!c || ctx.unseen) return; scene.sea.now += dt; for (const b of parked) { b.move(dt); b.pose() } effects.step(); scene.frame(c.position); cars.frame(dt, ctx.camera.position); buoys.frame(dt, ctx.camera.position, -1, cars); effects.frame(dt); scene.reflect(c.model.object.position, c.yaw) }
