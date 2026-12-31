import { angleDelta, clamp } from '@ploot/engine'
import { KIND, WOLF } from './tune.js'
import { outOf } from './places.js'

// Wolves and what they hunt. Here is the end of a hunt that succeeds: one of them comes up beside a running deer, gets hold of its thigh and does
// not let go. The deer runs on with that weight, slower and slower, its hind quarters give way, and it goes down to the side away from the wolf.
// Only places, speeds and moments are settled here, in fixed steps and without any chance of its own; the engine closes the jaws on the skin.

const near = [], smooth = (t) => { t = clamp(t); return t * t * (3 - 2 * t) }
const act = (m, name) => { if (m.at.act !== name) { m.at.act = name; m.at.since = 0 } }

/** deer: a running member of a herd, wolf: one of the pack, side: 1 it comes on the left of the deer, -1 on its right. say(what, wolf, deer) */
export function takedown({ land, deer, wolf, side = 1, say = (..._) => {} }) {
  const d = deer.at, w = wolf.at, size = deer.size ?? KIND[deer.kind].size, B = WOLF.bite, g = { herd: deer.herd.id, i: deer.i, spot: 'ham', side, way: 0, k: 0, shake: 0 }, start = d.speed; let t = 0, on = -1, falls = -1, slide = 0, turn = 0
  const me = { phase: 'chase', /** Seconds since its teeth are in. */ get on() { return on < 0 ? 0 : t - on }, deer, wolf, step }
  /** Where the bitten place is, by the rules alone. */
  const ham = () => { const s = Math.sin(d.yaw), c = Math.cos(d.yaw), x = B.ham[0] * side * size, z = B.ham[1] * size + slide; return [d.x + x * c + z * s, d.z - x * s + z * c] }
  function step(dt) {
    t += dt; Object.assign(deer.old, d); Object.assign(wolf.old, w); d.since += dt; w.since += dt
    // ---- The deer: flat out until it is held, then it drags the wolf along and loses its hind legs.
    const held = on < 0 ? 0 : t - on
    if (falls < 0) {
      const want = on < 0 ? start : Math.max(1.9, start * (1 - held * B.slows)); d.speed += clamp(want - d.speed, -dt * 7, dt * 3); d.pulled = side * smooth(held / 0.5) * (0.55 + 0.45 * smooth((held - B.falls * 0.55) / 0.5)) ; if (on < 0) d.pulled = 0
      // Away from the teeth first, then the weight draws it round.
      const to = on < 0 ? 0 : side * (held < 0.35 ? -0.35 : 0.3); turn += clamp(to - turn, -dt * 3, dt * 3); d.yaw += turn * dt; d.fear = 0.95; d.look = NaN; act(deer, d.speed > 3.6 ? 'run' : d.speed > 1.7 ? 'trot' : 'walk')
      const p = { x: d.x + Math.sin(d.yaw) * d.speed * dt, z: d.z + Math.cos(d.yaw) * d.speed * dt }; outOf(land, p, 0.36, near, Math.max(0.03, d.speed * dt * 0.6)); d.x = p.x; d.z = p.z; d.way += d.speed * dt
      if (on >= 0 && held > B.falls) { falls = t; me.phase = 'falls'; act(deer, 'fall'); d.side = -side; d.fear = 0; d.pulled = 0; deer.rolls = d.speed; d.speed = 0; say('down', wolf, deer) }
    } else { const f = t - falls; slide = deer.rolls * 0.42 * smooth(f / 0.7); if (me.phase === 'falls' && f > 1.7) { me.phase = 'holds'; say('holds', wolf, deer) } }
    // ---- The wolf: beside the thigh, its head turned in. The slower she gets the more it stands across and pulls back.
    const slow = on < 0 ? 0 : smooth((start - d.speed) / start * 1.2), down = falls < 0 ? 0 : smooth((t - falls) / 1.1), lean = side * (0.1 + 0.3 * slow - 0.1 * down), yaw = d.yaw - lean, way = d.yaw - side * (B.from - B.round * down); g.way = way
    const [hx, hz] = ham(), S = KIND.wolf.size, tug = 0.05 * down, x = hx - Math.sin(way) * (B.neck * S + tug) - Math.sin(yaw) * B.root * S, z = hz - Math.cos(way) * (B.neck * S + tug) - Math.cos(yaw) * B.root * S, dx = x - w.x, dz = z - w.z, far = Math.hypot(dx, dz)
    if (on < 0) {
      // It comes up from behind on that side: first level with the place, then in.
      const s = Math.sin(d.yaw), c = Math.cos(d.yaw), ahead = dx * s + dz * c, out = dx * c - dz * s, v = clamp(d.speed + ahead * 1.9, 0, WOLF.run), across = clamp(out * 2.2, -1.5, 1.5)
      w.speed += clamp(v - w.speed, -dt * 6, dt * 6); const to = d.yaw + Math.atan2(across, Math.max(3, w.speed)) * (1 - smooth((0.5 - far) / 0.4)) - lean * smooth((1.6 - far) / 1.4); w.yaw += clamp(angleDelta(w.yaw, to) * 6, -2.4, 2.4) * dt
      w.x += (s * w.speed + c * across) * dt; w.z += (c * w.speed - s * across) * dt; w.way += w.speed * dt; act(wolf, w.speed > 4 ? 'run' : 'trot'); w.fear = 0.7; w.look = NaN
      // The last strides: its mouth is open and it reaches.
      g.k = far < 0.32 || g.k > 0 ? Math.min(1, g.k + dt / B.snap) : 0; w.grip = g.k > 0 ? g : null; if (g.k > 0) { const e = Math.min(1, dt * 14) * g.k * g.k; w.x += dx * e; w.z += dz * e }
      if (g.k >= 1) { on = t; me.phase = 'holds on'; deer.held = wolf; say('grips', wolf, deer) }
    } else {
      const e = Math.min(1, dt * 14), ox = w.x, oz = w.z; w.x += dx * e; w.z += dz * e; w.yaw += clamp(angleDelta(w.yaw, yaw) * 8, -2.6, 2.6) * dt; const gone = ((w.x - ox) * Math.sin(w.yaw) + (w.z - oz) * Math.cos(w.yaw)) / dt; w.speed = Math.max(0, gone); w.way += w.speed * dt
      act(wolf, w.speed > 3.4 ? 'run' : w.speed > 1.6 ? 'trot' : w.speed > 0.25 ? 'walk' : 'tug'); g.k = 1; const f = falls < 0 ? -1 : t - falls; g.shake = f < 0 ? 0 : Math.max(...B.shakes.map(([a, b]) => smooth((f - a) / 0.2) * (1 - smooth((f - b) / 0.3))))
    }
    return me
  }
  return me
}
