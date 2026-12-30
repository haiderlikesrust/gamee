// The smallest world a race can live in: the real course on the real land, the real rules and bikes, no picture. Bundled by bikerace-kit.ts.
import { Rng, THREE } from '@ploot/engine'
import { makeSure } from '../games/engine/sure'
import { unpackHeights } from '../games/engine-real/race/coast'
import { roadCourse } from '../games/engine-real/race/course'
import { Craft, makeCraft } from '../games/templates/bikerace/craft.js'
import { Bike } from '../games/templates/bikerace/bike.js'
import { character, drive, plan } from '../games/templates/bikerace/drivers.js'
import { slipstream, touch } from '../games/templates/bikerace/contact.js'
import { createPoints, sectorsOf, TABLE } from '../games/templates/bikerace/points.js'
import { createRace, gridOrder, LATE, LEVELS } from '../games/templates/bikerace/race.js'
import { tune } from '../games/templates/bikerace/tune.js'

makeSure()
export { Bike, createPoints, sectorsOf, TABLE, character, Craft, drive, gridOrder, LATE, LEVELS, plan, Rng, slipstream, THREE, touch, tune, unpackHeights }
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
export const bike = (course, dials, ctx = world()) => { const c = makeCraft(ctx, 'bike', { course, tune: tune('bike', dials) }); c.enabled = true; return c }

/** A race with n bikes. me: true puts a person into it, who is ridden by press(entry, race). */
export function field(course, { n = 8, me = false, level = 'normal', laps = 2, seed = 1, dials = {}, ctx = world(seed), skill } = {}) {
  const seats = Array.from({ length: n }, (_, i) => ({ n: i, me: me && !i, bot: !(me && !i), name: me && !i ? 'You' : `Computer ${i}` }))
  const race = createRace(ctx, { course, laps, level }), heard = []
  for (const s of gridOrder(ctx, seats)) race.add(bike(course, dials, ctx), s)
  if (skill !== undefined) for (const e of race.cars) e.who.skill = skill
  for (const k of ['light', 'green', 'start', 'gate', 'lap', 'place', 'wrong', 'back', 'fall', 'knock', 'home', 'late', 'over', 'sector']) race.on(k, (...a) => heard.push([k, ctx.time.now, ...a]))
  return { ctx, race, heard, step(press) { ctx.time.now += D; for (const e of race.cars) e.craft.tick(D); press?.(race.own, race); race.step(D) }, run(seconds, press, look) { for (let k = 0; k < seconds / D && !race.over; k++) { this.step(press); look?.(k) } return race } }
}
export const good = (c) => [c.position.x, c.position.y, c.position.z, c.velocity.x, c.velocity.y, c.velocity.z, c.q.x, c.q.y, c.q.z, c.q.w, c.w.x, c.w.y, c.w.z, c.steer].every(Number.isFinite)
/** Off the asphalt, falls, the deepest lean and the highest speed: what happens to a bike. */
export function watch(e, w = { off: 0, wide: 0, falls: 0, lean: 0, fast: 0, up: 0, was: 0 }) {
  const c = e.craft, h = c.course.half(c.spot.s); if (Math.abs(c.spot.side) > h) w.off += D; w.wide = Math.max(w.wide, Math.abs(c.spot.side) - h); if (c.fall && !w.was) w.falls++; w.was = c.fall
  if (!c.fall) w.lean = Math.max(w.lean, Math.abs(c.lean) * 57.3); w.fast = Math.max(w.fast, c.speed * 3.6); w.up = Math.max(w.up, c.ride.wheelie); return w
}

const ang = (a) => Math.atan2(Math.sin(a), Math.cos(a))
/**
 * Somebody with a keyboard: looks a little ahead, sees everything late, presses whole keys. grip: what he dares in a bend, m/s2. line: knows the
 * line of the course. Otherwise he aims for the middle of the road.
 */
export function novice(rng, { late = 0.33, every = 0.2, ahead = 0.75, slack = 0.05, grip = 9, dream = 0.03, line = false } = {}) {
  const queue = [], at = new THREE.Vector3(); let next = 0, away = 0, now = 0, keys = [1, 0, 0, 0]
  return (e) => {
    now += D; const c = e.craft, k = c.course, L = k.length, v = Math.max(0, c.speed), i = (m) => Math.floor(((((c.spot.s + m) % L) + L) % L) / k.step) % k.count, s = (((c.spot.s + 6 + v * ahead) % L) + L) % L
    k.point(s, line ? k.line[Math.floor(s / k.step) % k.count] * 0.9 : 0, at); const off = ang(Math.atan2(at.x - c.position.x, at.z - c.position.z) - c.ride.way); let pace = 99
    for (let m = 0; m < 20 + v * 2.6; m += 6) pace = Math.min(pace, Math.sqrt(grip / Math.max(Math.abs(k.bends[i(m)]), 1e-4) + 14 * m))
    queue.push([now, off, v, pace]); while (queue.length > 1 && queue[1][0] <= now - late) queue.shift(); if (now < next) return keys
    next = now + every * rng.range(0.6, 1.4); const [, o, v1, p1] = queue[0]; if (rng.chance(dream)) away = now + 0.7; if (now < away) return keys
    return (keys = [v1 > p1 + 1 ? 0 : 1, v1 > p1 + 4 ? 1 : 0, (o < -slack ? 1 : 0) - (o > slack ? 1 : 0), 0])
  }
}
