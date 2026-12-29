import { clamp, defineGame, Rng } from '@ploot/engine'
import manifest from './manifest.json'
import { Craft, makeCraft } from './craft.js'
import './car.js'
import { character, drive } from './drivers.js'
import { createNet } from './net.js'
import { createRace, gridOrder, LIGHTS } from './race.js'
import { tune } from './tune.js'
import { createScene, LIGHT } from './scene.js'
import { createCars } from './cars.js'
import { createCamera } from './camera.js'
import { createControls, levelFor, LEVELS, presses, settings } from './controls.js'
import { createEffects } from './effects.js'
import { createSound } from './sound.js'
import { createArch } from './lights.js'
import { clock, createHud, ORDINAL, resultPage } from './hud.js'
import { hangPosters } from './posters.js'
import { createPoints } from './points.js'
import { unseen } from './unseen.js'
import { createHunt } from './hunt.js'
import { createSight } from './sight.js'

// One race of cars with guns around the coast. This file puts the parts together: the rules are in race.js, the driving in car.js,
// the guns in cargun.js, and who is hit and what that is worth in hunt.js.
// Everything one sees and hears follows the cars as they are drawn, once a picture: see picture().

/** Seconds the cars stand on the grid before the first lamp. */
const CALM = 1.4
/** Seconds without the window in front after which a race alone stands still, and seconds of counting down before it goes on. */
const AWAY = 0.5, COUNT = 2.4
/** Seconds between two questions whether the window is in front. Each one stands on the tape of the run. */
const ASK = 0.1
const rested = (last) => ({ had: false, away: 0, last, count: 0, said: 0, asked: 0, here: true })
let scene, cars, camera, controls, effects, sound, arch, hud, race = null, points = null, hunt = null, sight = null, trigger = false, shown = null, auto = null, pause = rested(0), view = { from: [0, 3, 8], look: [0, 1, 0], drift: 0.2, fov: 42, phone: { from: [0, 3, 8], look: [0, 1, 0], drift: 0.12, fov: 58 } }
/** Cars that stand on the grid behind the title. */
let parked = []

/** The graphics card builds its programs on the side, which takes as long as all the rest. The bar shows how many are done, and the page stays awake. */
async function painted(ctx) {
  const list = () => ctx.renderer.three?.info?.programs ?? [], from = performance.now(); await ctx.loading('Painting the coast', 0.58)
  for (;;) { const all = list(), done = all.filter((p) => !p.isReady || p.isReady()).length; if (done === all.length || performance.now() - from > 15000) break; await ctx.loading('Painting the coast', 0.58 + 0.38 * (done / all.length)); await new Promise((r) => setTimeout(r, 120)) }
  await ctx.loading('Warming the tyres', 0.97)
}

export default defineGame({
  manifest, view, look: { ...LIGHT, guns: true },

  async setup(ctx) {
    await ctx.loading('Getting the coast', 0.05)
    // Our server plays a race again without anybody who looks: only the race itself is there then. The points come out the same.
    if (ctx.unseen) ({ scene, cars, camera, effects, sound, arch } = await unseen())
    else { scene = await createScene(ctx, (text, share) => ctx.loading(text, share)); arch = createArch(ctx, scene); hangPosters(ctx, scene); await ctx.loading('Rolling out the cars', 0.52); cars = await createCars(ctx, scene) }
    cars.ready(ctx.room.together ? [0, 1, 2, 3, 4, 5, 6, 7].filter((n) => n !== ctx.room.seat) : Array.from({ length: clamp(Math.round(ctx.num('rivals')), 0, 7) }, (_, i) => i + 1))
    if (!ctx.unseen) { camera = createCamera(ctx, scene.course); effects = createEffects(ctx, scene, cars); sight = createSight(ctx, scene, cars, camera); sound = createSound(ctx, scene, cars) }
    controls = createControls(ctx, { usual: usual(ctx), rivals: ctx.num('rivals') }); keys(ctx); hud = createHud(ctx, scene)
    effects.onPop = (c, power) => sound.pop(c, power)
    settings.changed = () => { camera.view = settings.bonnet ? 1 : 0; race?.own?.craft.help?.(settings.help) }
    resultPage(ctx, () => shown); park(ctx)
    if (!ctx.unseen) await painted(ctx)
  },

  startRun(ctx) {
    const { room } = ctx, level = room.together ? usual(ctx) : levelFor(usual(ctx)); unpark(); shown = null; auto = null
    const seats = gridOrder(ctx, room.fill(room.together ? 8 : 1 + clamp(Math.round(ctx.num('rivals')), 0, 7)))
    race = createRace(ctx, { course: scene.course, laps: clamp(Math.round(ctx.num('laps')), 1, 9), level: LEVELS[level], before: CALM })
    for (const seat of seats) { const car = makeCraft(ctx, 'car', { course: scene.course, tune: tune('car', { assist: 1 }), player: seat.me }); room.bind(car, seat, Craft.TRAVELS); car.unnamed = true; ctx.vehicles.push(car); if (seat.me) ctx.player = car; race.add(car, seat) }
    createNet(ctx, race)
    // The level that is really driven, so the easier first race pays like an easy one.
    points = race.own ? createPoints(ctx, race, { level, others: race.cars.length - 1 }) : null
    const on = race.cars, own = race.own, me = own?.craft ?? on[0].craft
    cars.dress(on.map((e) => ({ craft: e.craft, me: e === own, n: e.seat.n, color: e.seat.color }))); on.forEach((e, i) => { e.look = cars.on[i]; e.title = e.look.title ?? '' }); pause = rested(ctx.time.real); const others = cars.on.filter((c) => !c.own && c.hero).map((c) => ({ object: c.hero.object, half: c.hero.half, middle: c.hero.middle, color: parseInt(c.paint.slice(1), 16) })); if (others.length) scene.mirror.boxes(others)
    for (const e of on) e.craft.onShift = (up) => { effects.shift(e.craft, up); if (e === own) sound.shift(up, e.craft.rpm) }
    if (own) own.craft.help?.(settings.help)
    camera.view = settings.bonnet ? 1 : 0; camera.follow(me); effects.begin(); sound.begin(); hud.begin(race, (e) => e.look?.paint ?? '#fff'); arch.set(0)
    hunt = createHunt(ctx, race, { power: ctx.num('gunPower'), rounds: Math.round(ctx.num('rounds')), back: ctx.num('shootBack'), level }); sight?.begin(race, hunt)
    listen(ctx, own); me.frame = (dt) => picture(ctx, dt)
  },

  update(dt, ctx) {
    const { input } = ctx, c = controls.read(dt), a = auto, fire = a ? trigger : input.down('fire'); auto = null; trigger = false
    if (a) race.command(a[0], a[1], a[2], a[3]); else race.command(c.gas, c.brake, c.turn, c.hand)
    if (input.pressed('back') && !(race.own && hunt.out(race.own))) race.back()
    if (input.pressed('view')) { settings.bonnet = !settings.bonnet; camera.view = settings.bonnet ? 1 : 0 }
    camera.back = c.behind && race.state !== 'done'; controls.lost(!!race.lost); help(ctx)
    // First the race, then the guns: whoever is hit is out from this step on.
    race.step(dt); hunt.update(dt, fire); sight?.held(fire, dt)
  },

  /** Behind the title and behind the result. */
  idle(dt, ctx) {
    // The run is over, its card is not there yet: everybody rolls on.
    if (race && !ctx.hud.screen && ctx.player) { race.command(0, 0, 0, 0); race.step(dt); return }
    if (ctx.hud.screen === 'title' || !race) { if (!parked.length) park(ctx); still(ctx, dt); return }
    sound.stop(); hud.end(); sight?.end(); camera.frame(dt, true); cars.frame(0, ctx.camera.position); sight?.frame(0, ctx.camera); scene.frame(race.own?.craft.spot.s ?? 0)
  },

  // In a room the card counts places among people only, so ours, with the computers, would contradict it.
  endRun: (ctx) => { const e = race?.own; return e ? { ...(!ctx?.room?.together && { Place: ORDINAL[e.place - 1] }), ...(hunt.beaten && { 'Rivals beaten': hunt.beaten }), ...(e.best && { 'Best lap': clock(e.best) }) } : {} },

  bot(ctx) {
    const e = race?.own; if (!e || !race.plan) return
    e.mind ??= character(new Rng(5), 0, 0.97, scene.course.length, 9); const out = (e.out ??= [0, 0, 0, 0]); drive(e.craft, race.plan, e.mind, race.cars.map((q) => q.craft), out); trigger = !!hunt.mark; auto = race.state === 'race' ? out : [race.t > -1.6 ? 0.6 : 0, 0, 0, 0]; void ctx
  },
})

function listen(ctx, own) {
  const { room, run } = ctx, mine = (e) => e === own, paid = (got, why) => { if (got > 0) hud.points?.(got, why) }
  hunt.on('beaten', (e, row, got) => { paid(got, 'rival out'); ctx.moment('enemy-beaten', hunt.beaten); if (row % 4 === 0) ctx.moment('chain-four', row) })
  race.on('sector', (e, n, seconds, clean) => { if (mine(e)) paid(points.sector(n, seconds, clean), 'sector') })
  race.on('light', (n) => { sound.lamp(false); arch.set(n) }).on('green', () => { sound.lamp(true); arch.set(0); hud.shout('GO', 0.95) })
    .on('start', (e, sharp) => { if (sharp && mine(e)) { ctx.hud.toast('Perfect start', { tone: 'good', seconds: 1.8 }); ctx.moment('sharp-start') } })
    .on('lap', (e, n, t, best) => { if (!mine(e)) return; ctx.moment('lap-finished', n); if (best && n > 1) ctx.moment('best-lap'); if (n === race.laps - 1) ctx.hud.banner('Last lap', '', 1.8) })
    .on('place', (e, now, before) => { if (!mine(e) || race.t < 4 || now >= before) return; ctx.moment('overtake', now); if (now === 1) ctx.moment('lead') })
    .on('knock', (e, strength, nx, nz, at) => { effects.knock(at, nx, nz, strength, e.craft); if (mine(e)) camera.hit(strength); if (mine(e) || (e.look?.far ?? 999) < 60) sound.knock(at, strength, mine(e)) })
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
/** The right bumper fires, so it is no handbrake any more. */
function keys(ctx) { ctx.input.bind('fire', { keys: ['Mouse0', 'KeyF'], pad: [5] }).bind('hand', { keys: ['Space'], pad: [0], touch: 'Slide' }) }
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

/** Once a picture, when the engine has put every car where it is drawn. */
function picture(ctx, dt) {
  waiting(ctx, dt); if (ctx.unseen) return
  const own = race.own ?? race.order()[0], o = own.craft.model.object, s = own.craft.spot.s, go = race.state === 'lights' || race.state === 'grid' ? 0 : 1
  const pace = dt * ctx.time.scale; camera.frame(dt); cars.frame(pace, ctx.camera.position); sight.frame(pace, ctx.camera); effects.frame(pace, ctx.camera.position); sound.frame(dt, ctx.camera, camera.view); scene.frame(s); void go
  const f = cars.nose(cars.on[race.cars.indexOf(own)]); scene.reflect(o.position, s, Math.atan2(f.x, f.z)); hud.frame(dt, ctx.camera, cars)
}

// ---- Title --------------------------------------------------------------------

function park(ctx) {
  const { course } = scene, n = Math.min(cars.pool.length, 4)
  parked = Array.from({ length: n }, (_, i) => { const g = course.grid(i), c = makeCraft(ctx, 'car', { course, tune: tune('car', {}), player: false }); c.reset(g.s, g.side, 0); c.ghost = 0; c.enabled = false; return c })
  cars.dress(parked.map((craft, i) => ({ craft, me: i === 0, n: i }))); arch.set(0); hud.end(); sight?.end(); race = null
  const p = parked[0].model.object.position, y = course.heading(parked[0].spot.s), at = (forward, left, up) => [p.x + Math.sin(y) * forward + Math.cos(y) * left, p.y + up, p.z + Math.cos(y) * forward - Math.sin(y) * left]
  view.from = at(6.4, -3.6, 0.62); view.look = at(0.2, 0, 0.2); view.phone.from = at(8.2, -3.4, 1.0); view.phone.look = at(0, 0, 0.2); ctx.renderer.post.motionBlur = 0
}
function unpark() { for (const c of parked) c.dispose(); parked = [] }
function still(ctx, dt) { const c = parked[0]; if (!c || ctx.unseen) return; cars.frame(dt, ctx.camera.position); sight.frame(dt, ctx.camera); scene.frame(c.spot.s); scene.reflect(c.model.object.position, c.spot.s, scene.course.heading(c.spot.s)) }
