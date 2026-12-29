// The smallest world a race can live in: the real course on the real land, the real rules and cars, no picture. Bundled by motorsport-kit.ts.
import { Rng, THREE } from '@ploot/engine'
import { makeSure } from '../games/engine/sure'
import { unpackHeights } from '../games/engine-real/race/coast'
import { roadCourse } from '../games/engine-real/race/course'
import { Craft, makeCraft } from '../games/templates/motorsport/craft.js'
import '../games/templates/motorsport/car.js'
import { character, drive, plan } from '../games/templates/motorsport/drivers.js'
import { slipstream, touch } from '../games/templates/motorsport/contact.js'
import { createPoints, sectorsOf, TABLE } from '../games/templates/motorsport/points.js'
import { createRace, gridOrder, LATE, LEVELS } from '../games/templates/motorsport/race.js'
import { tune } from '../games/templates/motorsport/tune.js'

makeSure()
export { createPoints, sectorsOf, TABLE, character, Craft, drive, gridOrder, LATE, LEVELS, plan, Rng, slipstream, THREE, touch, tune, unpackHeights }
export const D = 1 / 60
let land = null
export const useLand = (raw) => { land = { size: 3072, cells: 1024, heights: unpackHeights(raw, 1024), unit: 0.02, kinds: null, far: null } }
export const road = (seed = 0) => roadCourse(land, seed)

/** ctx as far as a race needs it. together and mine make one screen of several out of it. */
export function world(seed = 1, { together = false, mine = () => true, send } = {}) {
  const names = {}, time = { now: 0 }
  const room = { together, quiet: false, arrived: null, mine, heard: names, on: (n, f) => { (names[n] ??= []).push(f) }, send: send ?? ((n, data, o) => { for (const f of names[n] ?? []) f(data, o.as) }) }
  return { scene: { add() {} }, smooth() {}, fx: { setLowHealth() {} }, physics: { add: () => ({ move() {}, remove() {} }) }, run: { boost: () => 1, add: (n) => n }, player: null, rng: new Rng(seed), time, room }
}
export const car = (course, dials, ctx = world()) => { const c = makeCraft(ctx, 'car', { course, tune: tune('car', dials) }); c.enabled = true; return c }

/** A race with n cars. me: true puts a person into it, who is driven by press(entry, race). */
export function field(course, { n = 8, me = false, level = 'normal', laps = 2, seed = 1, dials = {}, ctx = world(seed), skill } = {}) {
  const seats = Array.from({ length: n }, (_, i) => ({ n: i, me: me && !i, bot: !(me && !i), name: me && !i ? 'You' : `Computer ${i}` }))
  const race = createRace(ctx, { course, laps, level }), heard = []
  for (const s of gridOrder(ctx, seats)) race.add(car(course, dials, ctx), s)
  if (skill !== undefined) for (const e of race.cars) e.who.skill = skill
  for (const k of ['light', 'green', 'start', 'gate', 'lap', 'place', 'wrong', 'back', 'knock', 'home', 'late', 'over', 'sector']) race.on(k, (...a) => heard.push([k, ctx.time.now, ...a]))
  return { ctx, race, heard, step(press) { ctx.time.now += D; for (const e of race.cars) e.craft.tick(D); press?.(race.own, race); race.step(D) }, run(seconds, press, look) { for (let k = 0; k < seconds / D && !race.over; k++) { this.step(press); look?.(k) } return race } }
}

export const slide = (c) => Math.atan2(c.velocity.x * Math.cos(c.yaw) - c.velocity.z * Math.sin(c.yaw), Math.max(3, Math.abs(c.speed)))
export const good = (c) => [c.position.x, c.position.y, c.position.z, c.velocity.x, c.velocity.y, c.velocity.z, c.q.x, c.q.y, c.q.z, c.q.w, c.w.x, c.w.y, c.w.z, c.steer].every(Number.isFinite)
/** Off the asphalt with its middle, all four wheels off it, slides, touches: what happens to a car. */
export function watch(e, w = { off: 0, all: 0, wide: 0, steps: 0, fast: 0 }) {
  const c = e.craft, h = c.course.half(c.spot.s); w.steps++; if (Math.abs(c.spot.side) > h) w.off += D; if (c.wheels.every((o) => Math.abs(o.side) > h + 0.1)) w.all += D
  if (c.speed > 6) w.wide = Math.max(w.wide, Math.abs(slide(c)) * 57.3); w.fast = Math.max(w.fast, c.speed * 3.6); return w
}

/**
 * Somebody who plays for the first time, with four keys. He holds the gas, sees everything 0.2 s and more too late, steers to the middle of the road in
 * jerks that he holds too long, and brakes only when he sees that it gets tight, too late. brakes: 0 never does.
 */
export function novice(rng, { late = 12, brakes = 1, see = 0.75, sloppy = 1 } = {}) {
  const queue = []; let key = 0, held = 0, hold = 0.12, stop = 0, dream = 0, aim = 0
  return (e) => {
    const c = e.craft, o = c.spot, V = Math.max(c.speed, 5), R = c.course, at = (m) => Math.round((o.s + m) / R.step) % R.count, aside = c.velocity.x * Math.cos(o.yaw) - c.velocity.z * Math.sin(o.yaw)
    if (rng.chance(0.004)) aim = rng.range(-1.8, 1.8) * sloppy; if (rng.chance(0.0012 * sloppy)) dream = rng.range(0.3, 0.7)
    // He looks at the road, not at numbers: where it goes in a moment against where the car points.
    let bend = 0; for (let k = 0; k < 6; k++) bend += R.bends[at(V * see * (k + 0.5) / 6)] / 6
    const miss = o.side - aim + aside * see - (bend - (c.aside * 9.81) / (V * V)) * V * V * see * see * 0.5, ahead = Math.max(...[1, 1.4, 1.8].map((t) => Math.abs(R.bends[at(V * t)]))), tight = V * V * ahead
    queue.push([miss > 1.1 ? 1 : miss < -1.1 ? -1 : 0, brakes && tight > 17 / brakes ? 1 : 0])
    const [k, b] = queue.length > late ? queue.shift() : [0, 0]; held += D; if (dream > 0) dream -= D
    else if (k !== key && held > hold) { key = k; held = 0; hold = rng.range(0.08, 0.26) * sloppy }
    stop = b ? Math.min(stop + D, 0.6) : 0
    return [stop > 0.05 ? 0 : 1, stop > 0.05 ? 1 : 0, key, 0]
  }
}
