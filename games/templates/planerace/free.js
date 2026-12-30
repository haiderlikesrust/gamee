import { clamp } from '@ploot/engine'
import { BACK } from './race.js'

// Free flight: one plane, the whole coast, no gates and no clock. It has the same shape as a race (race.js), as far as main.js and hud.js use it,
// so camera, sound and picture need not know which of the two it is.

/** The runway: the road through the village at the bay, straight for 400 metres. x, y, z every 30 metres. */
const RUNWAY = [[-563.62, 6.99, 880.32], [-567.48, 6.98, 850.57], [-569.78, 6.96, 820.64], [-571, 6.94, 790.65], [-571.59, 6.93, 760.64], [-571.96, 6.94, 730.63], [-572.52, 6.95, 700.62], [-573.68, 6.98, 670.63], [-575.71, 7.01, 640.68], [-577.83, 7.04, 610.74], [-579.79, 7.05, 580.79], [-581.78, 7.07, 550.84], [-584.01, 7.12, 520.91], [-586.69, 7.22, 491.01], [-590.02, 7.39, 461.18]]
/** Metres above the ground at which it goes on after a crash. */
const UP = 90

export function createFree(ctx, { course }) {
  const ears = {}, tell = (n, ...a) => { for (const f of ears[n] ?? []) f(...a) }, begun = ctx.time.now; let own = null, dark = 0, going = 0; const safe = { x: 0, y: 0, z: 0, yaw: 0, t: -9 }
  const free = {
    free: true, laps: 1, course, cars: [], plan: null, green: begun, lights: 0, over: false, left: null, wrong: false, soon: false, lost: false, results: [],
    get own() { return own }, get t() { return ctx.time.now - begun }, state: 'race', get dark() { return dark },
    on(name, fn) { (ears[name] ??= []).push(fn); return free },
    add(craft, seat) {
      craft.free = true; craft.guide = null; craft.reset(0, 0, 90); craft.ghost = 0; craft.enabled = true; craft.stand(RUNWAY); craft.onLift = () => tell('lift', own)
      own = { craft, seat, n: 0, me: true, place: 1, way: 0, time: 0, laps: [], best: 0, last: 0, since: 0, gap: 0, behind: 0, who: null, title: '', name: seat.name, bot: false, lap: 1 }; free.cars.push(own)
      craft.onKnock = (s, _x, _z, at) => tell('knock', own, s, 0, 0, at); craft.leave = () => { if (!going) { going = BACK.out + 0.35; tell('leave', own) } }; return own
    },
    of: () => own, order: () => free.cars,
    command(gas, brake, turn, pull = 0) { own.craft.command(gas, brake, turn, pull) },
    back() { if (going || own.craft.wheels) return false; own.craft.leave(); return true },
    step(dt) {
      const c = own.craft, m = c.fly
      if (!going) { dark = Math.max(0, dark - dt / BACK.in); if (free.t > safe.t + 1 && m.height > 25) Object.assign(safe, { x: m.x, y: m.y, z: m.z, yaw: m.yaw, t: free.t }); return }
      going = Math.max(0, going - dt); dark = clamp(1 - going / BACK.out); if (going) return
      dark = 1; const x = safe.x || m.x, z = safe.z || m.z; c.ghost = 1.5; c.wreck = 0; c.weak = 0; c.put(x, course.floor(x, z) + UP, z, safe.yaw || m.yaw, 95); tell('back', own)
    },
  }
  return free
}
