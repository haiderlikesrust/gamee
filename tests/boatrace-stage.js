// The smallest world a race can live in: the real course on the real sea, the real rules and boats, no picture. Bundled by boatrace-kit.ts.
import { Rng, THREE } from '@ploot/engine'
import { makeSure } from '../games/engine/sure'
import { unpackHeights } from '../games/engine-real/race/coast'
import { boatCourse } from '../games/engine-real/race/course'
import { createSea } from '../games/templates/boatrace/sea.js'
import { Craft, makeCraft } from '../games/templates/boatrace/craft.js'
import '../games/templates/boatrace/boat.js'
import { aim, character, drive, plan } from '../games/templates/boatrace/drivers.js'
import { slipstream, touch } from '../games/templates/boatrace/contact.js'
import { createPoints, sectorsOf, TABLE } from '../games/templates/boatrace/points.js'
import { createRace, gridOrder, LATE, LEVELS } from '../games/templates/boatrace/race.js'
import { LINES, tune } from '../games/templates/boatrace/tune.js'
import { BoatMove } from '../games/engine-real/race/boatmove'

makeSure()
export { aim, BoatMove, LINES, createSea, createPoints, sectorsOf, TABLE, character, Craft, drive, gridOrder, LATE, LEVELS, plan, Rng, slipstream, THREE, touch, tune, unpackHeights }
export const D = 1 / 60
let land = null
export const useLand = (raw) => { land = { size: 3072, cells: 1024, heights: unpackHeights(raw, 1024), unit: 0.02, kinds: null, far: null } }
export const road = (seed = 0) => boatCourse(land, seed)

/** ctx as far as a race needs it. together and mine make one screen of several out of it. */
export function world(seed = 1, { together = false, mine = () => true, send } = {}) {
  const names = {}, time = { now: 0 }
  const room = { together, quiet: false, arrived: null, mine, heard: names, on: (n, f) => { (names[n] ??= []).push(f) }, send: send ?? ((n, data, o) => { for (const f of names[n] ?? []) f(data, o.as) }) }
  return { scene: { add() {} }, smooth() {}, fx: { setLowHealth() {} }, physics: { add: () => ({ move() {}, remove() {} }) }, run: { boost: () => 1, add: (n) => n }, player: null, rng: new Rng(seed), time, room }
}
export const boat = (course, dials, ctx = world(), sea = createSea(course)) => { const c = makeCraft(ctx, 'boat', { course, sea, tune: tune('boat', dials) }); c.enabled = true; return c }

/** A race with n cars. me: true puts a person into it, who is driven by press(entry, race). */
export function field(course, { n = 8, me = false, level = 'normal', laps = 3, seed = 1, dials = {}, waves = 0.4, ctx = world(seed), skill } = {}) {
  const sea = createSea(course, waves)
  const seats = Array.from({ length: n }, (_, i) => ({ n: i, me: me && !i, bot: !(me && !i), name: me && !i ? 'You' : `Computer ${i}` }))
  const race = createRace(ctx, { course, laps, level }), heard = []
  for (const s of gridOrder(ctx, seats)) race.add(boat(course, dials, ctx, sea), s)
  if (skill !== undefined) for (const e of race.cars) e.who.skill = skill
  for (const k of ['light', 'green', 'start', 'gate', 'lap', 'place', 'wrong', 'back', 'knock', 'home', 'late', 'over', 'sector', 'miss']) race.on(k, (...a) => heard.push([k, ctx.time.now, ...a]))
  return { ctx, race, sea, heard, step(press) { ctx.time.now += D; sea.now = ctx.time.now; for (const e of race.cars) e.craft.tick(D); press?.(race.own, race); race.step(D) }, run(seconds, press, look) { for (let k = 0; k < seconds / D && !race.over; k++) { this.step(press); look?.(k) } return race } }
}

export const good = (c) => [c.position.x, c.position.y, c.position.z, c.velocity.x, c.velocity.y, c.velocity.z, c.q.x, c.q.y, c.q.z, c.q.w, c.w.x, c.w.y, c.w.z, c.steer].every(Number.isFinite)

/** Outside the buoys, in the air, and the hardest blow: what happens to a boat. */
export function watch(e, w = { off: 0, air: 0, slam: 0, steps: 0, fast: 0 }) { const c = e.craft; w.steps++; if (Math.abs(c.spot.side) > c.course.half(c.spot.s)) w.off += D; if (c.air > 0) w.air += D; w.slam = Math.max(w.slam, c.slam); w.fast = Math.max(w.fast, c.speed * 3.6); return w }

/**
 * Somebody who plays for the first time, with four keys. He holds the gas, looks at the next pair of buoys, sees everything late and holds every key too long.
 * brakes: 0 never does.
 */
export function novice(rng, { late = 14, brakes = 1, sloppy = 1 } = {}) {
  const queue = []; let key = 0, held = 0, hold = 0.12, dream = 0, aim = 0
  return (e) => {
    const c = e.craft, o = c.spot, R = c.course, L = R.length, g = R.gates[c.gate % R.gates.length], V = Math.max(5, c.speed)
    if (rng.chance(0.004)) aim = rng.range(-11, 11) * Math.min(1.3, sloppy); if (rng.chance(0.0012 * sloppy)) dream = rng.range(0.3, 0.8)
    // Between the next two, or where the water goes when they are far away.
    const far = (((g.s - o.s) % L) + L) % L, ahead = Math.min(far, 25 + V * 1.6), i = Math.round((o.s + ahead) / R.step) % R.count, y = R.yaws[i], x = R.xs[i] + Math.cos(y) * aim - c.position.x, z = R.zs[i] - Math.sin(y) * aim - c.position.z
    const off = Math.atan2(Math.sin(Math.atan2(x, z) - c.yaw), Math.cos(Math.atan2(x, z) - c.yaw)); queue.push([off < -0.1 ? 1 : off > 0.1 ? -1 : 0, brakes && Math.abs(off) > 0.55 / brakes && V > 24 ? 1 : 0])
    const [k, b] = queue.length > late ? queue.shift() : [0, 0]; held += D; if (dream > 0) dream -= D; else if (k !== key && held > hold) { key = k; held = 0; hold = rng.range(0.08, 0.3) * sloppy }
    return [b ? 0 : 1, 0, key, 0]
  }
}
