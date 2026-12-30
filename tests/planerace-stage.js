// The smallest world a race can live in: the real course over the real land, the real rules and planes, no picture. Bundled by planerace-kit.ts.
import { Rng, THREE } from '@ploot/engine'
import { makeSure } from '../games/engine/sure'
import { unpackHeights } from '../games/engine-real/race/coast'
import { airCourse } from '../games/engine-real/race/course'
import { Craft, makeCraft } from '../games/templates/planerace/craft.js'
import '../games/templates/planerace/plane.js'
import { AID, SKY } from '../games/templates/planerace/plane.js'
import { character, drive, formation, plan } from '../games/templates/planerace/drivers.js'
import { createPoints, sectorsOf, TABLE } from '../games/templates/planerace/points.js'
import { createRace, gridOrder, LATE, LEVELS } from '../games/templates/planerace/race.js'
import { tune } from '../games/templates/planerace/tune.js'

makeSure()
import { createFree } from '../games/templates/planerace/free.js'
export { AID, createFree, createPoints, sectorsOf, TABLE, character, Craft, drive, formation, gridOrder, LATE, LEVELS, plan, Rng, SKY, THREE, tune }
export const D = 1 / 60
let land = null
export const useLand = (raw, far) => { land = { size: 3072, cells: 1024, heights: unpackHeights(raw, 1024), unit: 0.02, kinds: null, far: unpackHeights(far, 256) } }
export const sky = (seed = 0) => airCourse(land, seed)

/** ctx as far as a race needs it. together and mine make one screen of several out of it. */
export function world(seed = 1, { together = false, mine = () => true, send } = {}) {
  const names = {}, time = { now: 0 }
  const room = { together, quiet: false, arrived: null, mine, heard: names, on: (n, f) => { (names[n] ??= []).push(f) }, send: send ?? ((n, data, o) => { for (const f of names[n] ?? []) f(data, o.as) }) }
  return { scene: { add() {} }, smooth() {}, fx: { setLowHealth() {} }, physics: { add: () => ({ move() {}, remove() {} }) }, run: { boost: () => 1, add: (n) => n }, player: null, rng: new Rng(seed), time, room }
}
export const plane = (course, dials, ctx = world(), air = { now: 0 }) => { const c = makeCraft(ctx, 'plane', { course, sea: air, tune: tune('plane', dials) }); c.enabled = true; return c }

/** A race with n planes. me: true puts a person into it, who is flown by press(entry, race). */
export function field(course, { n = 8, me = false, level = 'normal', laps = 3, seed = 1, dials = {}, ctx = world(seed), skill } = {}) {
  const air = { now: ctx.time.now }, seats = Array.from({ length: n }, (_, i) => ({ n: i, me: me && !i, bot: !(me && !i), name: me && !i ? 'You' : `Computer ${i}` }))
  const race = createRace(ctx, { course, laps, level, before: 1.4 }), heard = []
  for (const s of gridOrder(ctx, seats)) race.add(plane(course, dials, ctx, air), s)
  if (skill !== undefined) for (const e of race.cars) e.who.skill = skill
  for (const k of ['light', 'green', 'start', 'gate', 'lap', 'place', 'wrong', 'back', 'knock', 'home', 'late', 'over', 'sector', 'miss', 'pole']) race.on(k, (...a) => heard.push([k, ctx.time.now, ...a]))
  return { ctx, race, air, heard, step(press) { for (const e of race.cars) e.craft.tick(D); ctx.time.now += D; air.now = ctx.time.now; press?.(race.own, race); race.step(D) }, run(seconds, press, look) { for (let k = 0; k < seconds / D && !race.over; k++) { this.step(press); look?.(k) } return race } }
}
export const good = (c) => [c.position.x, c.position.y, c.position.z, c.velocity.x, c.velocity.y, c.velocity.z, c.q.x, c.q.y, c.q.z, c.q.w, c.w.x, c.w.y, c.w.z, c.steer].every(Number.isFinite)

/**
 * Somebody who plays for the first time, with two keys. He looks at the next gate, sees everything late and holds every key too long. Up and down he leaves to the help.
 */
export function novice(rng, { late = 14, sloppy = 1 } = {}) {
  const queue = []; let key = 0, held = 0, hold = 0.12, dream = 0, was = 0, wheel = 0, long = 0
  return (e) => {
    const c = e.craft, g = c.course.gates[c.gate % c.course.gates.length], dx = g.at.x - c.position.x, dz = g.at.z - c.position.z, far = Math.hypot(dx, dz), spin = Math.atan2(Math.sin(c.yaw - was), Math.cos(c.yaw - was)) / D; was = c.yaw
    if (rng.chance(0.0012 * sloppy)) dream = rng.range(0.3, 0.8)
    const off = Math.atan2(Math.sin(Math.atan2(dx, dz) - c.yaw), Math.cos(Math.atan2(dx, dz) - c.yaw)) - (Math.abs(spin) < 3 ? spin * 0.35 : 0); queue.push(Math.abs(off) < 0.08 || far < 60 ? 0 : -Math.sign(off))
    const k = queue.length > late ? queue.shift() : 0; held += D; if (dream > 0) dream -= D; else if (k !== key && held > hold) { key = k; held = 0; hold = rng.range(0.08, 0.3) * sloppy }
    // The keys as controls.js reads them: a tap is a small push.
    long = key ? Math.min(1, long + D / 0.5) : 0; const goal = key * (0.4 + 0.6 * long); const quick = (key ? 7 : 3) * D; wheel += Math.max(-quick, Math.min(quick, goal - wheel)); return [1, 0, wheel, 0]
  }
}
