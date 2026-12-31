import { angleDelta, clamp } from '@ploot/engine'
import { KIND, WOLF } from './tune.js'
import { outOf } from './places.js'

// Wolves and what they hunt. Here is the end of a hunt that succeeds: one comes up beside a running deer and gets hold of its hind leg. The deer
// drags it along, kicks and gets slower, a second one takes it by the neck from the other side, and it goes down. The others wait for that and one
// of them learns to keep away from the hoof. Then they eat. Only places, speeds and moments are settled here, in fixed steps and without any
// chance of its own; the engine closes the jaws on the skin and lets the paws slide.

const near = [], B = WOLF.bite, W = KIND.wolf.size, smooth = (t) => { t = clamp(t); return t * t * (3 - 2 * t) }, lerp = (a, b, t) => a + (b - a) * t
export const act = (m, name) => { if (m.at.act !== name) { m.at.act = name; m.at.since = 0 } }
/** One step of time for somebody: keeps where it was, for the pictures between two steps. */
export const tick = (m, dt) => { Object.assign(m.old, m.at); m.at.since += dt }

/** By how much it has to turn so that it runs past the next trunk and not into it. */
function dodge(land, s, d) {
  const L = Math.min(d, 1 + s.speed * 0.5), a = Math.sin(s.yaw), b = Math.cos(s.yaw); let most = 0
  for (const k of land.near(s.x + a * L * 0.5, s.z + b * L * 0.5, L * 0.5 + 0.7, near)) { const x = land.trunks[k * 4] - s.x, z = land.trunks[k * 4 + 1] - s.z, r = land.trunks[k * 4 + 2] + 0.42, ahead = x * a + z * b, side = x * b - z * a; if (ahead < -0.1 || ahead > L + r || Math.abs(side) > r) continue; const w = ((r - Math.abs(side)) / Math.max(0.6, ahead - r * 0.5)) * (side > 0 ? -1 : 1); if (Math.abs(w) > Math.abs(most)) most = w }
  return clamp(most * 1.3, -0.9, 0.9)
}
/** Runs or walks to a place with weight. end: the way it shall face there. Returns the metres that are left. */
export function drive(m, x, z, top, dt, { land = null, end = NaN, turn = WOLF.turnRun, push = 6, fear = 0.5, creep = false, keep = 0 } = {}) {
  const s = m.at, dx = x - s.x, dz = z - s.z, d = Math.hypot(dx, dz), close = d < 0.55 && !Number.isNaN(end), off = angleDelta(s.yaw, close ? end : Math.atan2(dx, dz)) + (land?.trunks && s.speed > 1.5 && !close ? dodge(land, s, d) : 0), want = Math.min(top, keep + Math.sqrt(2 * 3 * Math.max(0, d - 0.12)), Math.abs(off) > 1.2 && !close ? Math.max(0.8, top * 0.35) : top)
  m.spin = (m.spin ?? 0) + clamp(clamp(off * 5, -turn, turn) - (m.spin ?? 0), -dt * 14, dt * 14); if (d > 0.08 || close) s.yaw += m.spin * dt; s.speed += clamp(want - s.speed, -dt * push * 1.2, dt * push)
  // The last half metre it takes with small steps in any direction.
  if (close) { const v = Math.min(d / dt, 0.7); if (d > 0.01) { s.x += (dx / d) * v * dt; s.z += (dz / d) * v * dt } s.speed = d > 0.1 ? 0.3 : 0 } else { const p = { x: s.x + Math.sin(s.yaw) * s.speed * dt, z: s.z + Math.cos(s.yaw) * s.speed * dt }; if (land) outOf(land, p, 0.3, near, Math.max(0.03, s.speed * dt * 0.8)); s.x = p.x; s.z = p.z }
  s.way += s.speed * dt; s.fear = s.speed > 4 ? 0.7 : fear > 0.5 ? 0.5 : 0; s.look = NaN; act(m, creep && s.speed < 1.4 ? 'stalk' : s.speed > 4.2 ? 'run' : s.speed > 1.65 ? 'trot' : s.speed > 0.12 ? 'walk' : 'still'); return d
}

/** The pack on its way: the first goes to a place, every other one in the track of the one before it. gap: metres from one to the next. */
export function inLine(wolves, x, z, top, dt, { land = null, gap = 2.5, creep = false, fear = 0 } = {}) {
  const [a] = wolves, left = drive(a, x, z, top, dt, { land, creep, fear, push: 2.5, turn: 1.6 }), way = (a.track ??= [])
  if (!way.length) for (const m of [...wolves].reverse()) way.push({ x: m.at.x, z: m.at.z })
  const l = way.at(-1); if (Math.hypot(a.at.x - l.x, a.at.z - l.z) > 0.35) way.push({ x: a.at.x, z: a.at.z }); if (way.length > 90) way.shift()
  for (let i = 1; i < wolves.length; i++) {
    const m = wolves[i], before = wolves[i - 1].at, s = m.at, room = Math.hypot(before.x - s.x, before.z - s.z), want = gap * (m.gap ?? 1); let best = 0, d = Infinity; for (let k = 0; k < way.length; k++) { const q = Math.hypot(way[k].x - s.x, way[k].z - s.z); if (q < d) { d = q; best = k } }
    const to = way[Math.min(way.length - 1, best + 4)]; drive(m, to.x, to.z, clamp(before.speed + (room - want) * 0.9, 0, top * 1.25), dt, { land, creep, fear, push: 2.5, turn: 1.6, keep: before.speed })
  }
  return left
}
/** Behind a deer that runs: they fan out, two on each side, and come nearer by close metres a second. since: seconds from the start of the chase. */
export function fan(wolves, deer, dt, since, { land = null, close = 0.5, side = 1 } = {}) {
  const d = deer.at, s = Math.sin(d.yaw), c = Math.cos(d.yaw)
  for (const [i, m] of wolves.entries()) {
    const [x, z] = B.fan[i % B.fan.length], w = m.at, near = Math.max(0.35, 1 - (since * close) / 6), wide = side * x * Math.min(1, 0.35 + since * 0.3), ax = d.x + c * wide + s * z * near, az = d.z - s * wide + c * z * near, ahead = (ax - w.x) * s + (az - w.z) * c
    drive(m, ax + s * 3, az + c * 3, clamp(d.speed + ahead * 0.9, 1, WOLF.run), dt, { land, keep: d.speed, fear: 0.7, push: 7 })
  }
}

/** lies: it lies there already, skinned, and they only come to eat. deer: a running member of a herd. wolves: the pack, the first bites first, the second takes the neck, the others circle. side: 1 the first comes on the left of the deer. steer(t): how the deer turns before it is held, radians a second. */
export function takedown({ land, deer, wolves, side = 1, steer = () => 0, say = (..._) => {}, lies = false }) {
  const d = deer.at, size = deer.size ?? KIND[deer.kind].size, start = d.speed; let t = 0, on = -1, falls = -1, bent = 0
  const pack = wolves.map((m, i) => ({ m, i, side: i % 2 ? -side : side, g: { herd: deer.herd.id, i: deer.i, spot: i === 0 ? 'leg' : i === 1 ? 'neck' : 'belly', side: i === 1 || i === 3 ? -side : side, way: 0, k: 0, shake: 0 }, in: false, eats: -1, back: 0, rest: 0 }))
  const me = { phase: 'chase', deer, wolves, pack, get on() { return on < 0 ? -1 : t - on }, get down() { return falls < 0 ? -1 : t - falls }, step }
  if (lies) { on = -20; falls = -12; me.phase = 'eats'; for (const p of pack) { p.eats = 0; Object.assign(p.g, { spot: B.meal[p.i][0], side, near: 0 }) } }
  const local = (x, z, o = {}) => { const s = Math.sin(d.yaw), c = Math.cos(d.yaw); o.x = d.x + x * c + z * s; o.z = d.z - x * s + z * c; return o }
  /** Where a place of the body is, metres beside (plus: left) and ahead of its middle: standing, and lying on the side away from the first wolf. */
  function spot(name, sd) { const l = B.lies[name], [x, z] = B.spots[name] ?? l, lies = falls < 0 ? 0 : smooth((t - falls - 0.1) / 0.9); return local(lerp(x * sd, l[0] * side, lies) * size, lerp(z, l[1], lies) * size) }
  /** Metres of the drawn body from the middle of a wolf to its teeth are B.root + B.neck; way: where its head points, yaw: its trunk. */
  function stand(name, sd, way, yaw, tug = 0) { const p = spot(name, sd); return { x: p.x - Math.sin(way) * (B.neck * W + tug) - Math.sin(yaw) * B.root * W, z: p.z - Math.cos(way) * (B.neck * W + tug) - Math.cos(yaw) * B.root * W } }
  /** Its mouth is in the skin: the trunk goes where that takes it. */
  function hangs(p, way, yaw, dt, tug = 0) {
    const w = p.m.at, to = stand(p.g.spot, p.g.side, way, yaw, tug), e = Math.min(1, dt * 14) * p.g.k * p.g.k, ox = w.x, oz = w.z; p.g.way = way; w.x += (to.x - w.x) * e; w.z += (to.z - w.z) * e; w.yaw += clamp(angleDelta(w.yaw, yaw) * 8, -3.2, 3.2) * dt; w.grip = p.g
    const v = Math.hypot(w.x - ox, w.z - oz) / dt; w.speed += (v - w.speed) * Math.min(1, dt * 12); w.way += w.speed * dt; w.look = NaN; w.fear = 0.6
  }
  function snap(p, dt) { p.g.k = Math.min(1, p.g.k + dt / B.snap); if (p.g.k >= 1 && !p.in) { p.in = true; return true } return false }

  function step(dt) {
    t += dt; if (!lies) tick(deer, dt); for (const p of pack) tick(p.m, dt); const held = on < 0 ? -1 : t - on
    // ---- The deer: flat out until it is held, then it drags the wolf along, kicks, and loses its hind legs.
    if (falls < 0) {
      const base = on < 0 ? start : held < 0.8 ? lerp(start, 4.1, smooth(held / 0.8)) : held < 1.7 ? lerp(4.1, 2.7, (held - 0.8) / 0.9) : lerp(2.7, 1.7, smooth((held - 1.7) / 1)), want = base * (on < 0 ? 1 : 1 - 0.2 * Math.max(0, Math.sin(held * 7.5))); d.speed += clamp(want - d.speed, -dt * 9, dt * 4)
      d.pulled = on < 0 ? 0 : side * (0.75 + 0.25 * smooth((held - 1.4) / 0.8)); const k = B.kicks.find((q) => held >= q && held < q + 0.46); d.kick = on < 0 || k === undefined ? 9 : held - k
      // Away from the teeth first, then the weight draws it round, to and fro.
      const to = on < 0 ? steer(t) : held < 0.45 ? -0.9 * side : 0.55 * side * Math.sin(held * 3.1 - 1); bent += clamp(to - bent, -dt * 7, dt * 7); d.yaw += bent * dt; d.fear = 0.95; d.look = NaN; act(deer, d.speed > 3.4 ? 'run' : d.speed > 1.7 ? 'trot' : 'walk')
      const p = { x: d.x + Math.sin(d.yaw) * d.speed * dt, z: d.z + Math.cos(d.yaw) * d.speed * dt }; outOf(land, p, 0.36, near, Math.max(0.03, d.speed * dt * 0.6)); d.x = p.x; d.z = p.z; d.way += d.speed * dt
      if (held > B.falls) { falls = t; me.phase = 'falls'; act(deer, 'fall'); d.side = -side; d.fear = 0; d.pulled = 0; d.kick = 9; d.speed = 0; say('down', pack[0].m, deer) }
    } else { if (me.phase === 'falls' && t - falls > 2.6) { me.phase = 'eats'; say('still', pack[0].m, deer) } }
    const fall = falls < 0 ? -1 : t - falls, down = falls < 0 ? 0 : smooth(fall / 1.1)
    for (const p of pack) { p.m.at.brace = 0; if (p.eats < 0 && fall > B.eat[p.i]) { p.eats = 0; p.lay = true } if (p.eats >= 0) eats(p, dt); else (p.i === 0 ? leg : p.i === 1 ? neck : rounds)(p, dt, held, fall, down) }
    return me
  }
  /** The first: beside the leg, then against it with all its weight. */
  function leg(p, dt, held, fall, down) {
    const w = p.m.at, sd = p.side, slow = held < 0 ? 0 : smooth((start - d.speed) / start * 1.4), yaw = d.yaw - sd * (0.08 + 0.22 * slow - 0.1 * down), way = d.yaw - sd * (B.from - B.round * down)
    if (!p.in) {
      const to = stand('leg', sd, way, yaw), dx = to.x - w.x, dz = to.z - w.z, far = Math.hypot(dx, dz), s = Math.sin(d.yaw), c = Math.cos(d.yaw), ahead = dx * s + dz * c, out = dx * c - dz * s, v = clamp(d.speed + ahead * 1.9, 0, WOLF.run), across = clamp(out * 2.2, -1.8, 1.8)
      w.speed += clamp(v - w.speed, -dt * 7, dt * 6); const go = d.yaw + Math.atan2(across, Math.max(3, w.speed)) * (1 - smooth((0.5 - far) / 0.4)); w.yaw += clamp(angleDelta(w.yaw, go) * 6, -2.4, 2.4) * dt; const q = { x: w.x + (s * w.speed + c * across) * dt, z: w.z + (c * w.speed - s * across) * dt }; outOf(land, q, 0.3, near, 0.1); w.x = q.x; w.z = q.z; w.way += w.speed * dt; act(p.m, w.speed > 4 ? 'run' : 'trot'); w.fear = 0.7; w.look = NaN
      if (far < 0.32 || p.g.k > 0) { const hit = snap(p, dt), e = Math.min(1, dt * 14) * p.g.k * p.g.k; p.g.way = way; w.grip = p.g; w.x += dx * e; w.z += dz * e; if (hit) { on = t; me.phase = 'holds on'; say('grips', p.m, deer) } } return
    }
    hangs(p, way, yaw, dt, 0.05 * down); w.gore = Math.min(0.3, (w.gore ?? 0) + dt * 0.12); w.brace = fall < 0 ? smooth((held - 0.12) / 0.35) * (0.75 + 0.25 * slow) : Math.max(0.45 * (1 - smooth((fall - 1) / 0.6)), 0); act(p.m, w.brace > 0.35 || w.speed < 0.4 ? 'tug' : w.speed > 1.6 ? 'trot' : 'walk'); p.g.shake = fall < 0 ? 0 : Math.max(...B.shakes.map(([a, b]) => smooth((fall - a) / 0.2) * (1 - smooth((fall - b) / 0.3))))
  }
  /** The second: level with the shoulder on the other side, and at the neck as soon as the deer is slow. When it falls it goes round before its head. */
  function neck(p, dt, held, fall, down) {
    const w = p.m.at, sd = p.side, way = d.yaw - sd * lerp(1.25, 2.35, down), yaw = d.yaw - sd * lerp(0.75, 2.1, down)
    // Somebody who had to run around a trunk is still too far away: it goes on until it is beside the neck, and when the deer lies already it only comes near.
    const to = p.in || p.g.k > 0 ? null : stand('neck', sd, way, yaw), late = to && Math.hypot(to.x - w.x, to.z - w.z) > 0.9; if (late && fall >= 0) return rounds(p, dt, held, fall)
    if (held < B.neckAt || late) { const a = local(sd * lerp(1.9, 1.15, smooth((held + 0.3) / 1.4)), lerp(-1.4, 0.5, smooth(held / 1.4)) + (held < 0 ? -0.6 * smooth(1 - t) : 0)); return drive(p.m, a.x + Math.sin(d.yaw) * 1.2, a.z + Math.cos(d.yaw) * 1.2, clamp(d.speed + ((a.x - w.x) * Math.sin(d.yaw) + (a.z - w.z) * Math.cos(d.yaw)) * 2, 1, WOLF.run), dt, { land, keep: d.speed, fear: 0.7, push: 8 }) }
    if (!p.in && snap(p, dt)) say('grips', p.m, deer); hangs(p, way, yaw, dt, 0); if (p.in) w.gore = Math.min(0.3, (w.gore ?? 0) + dt * 0.12); w.brace = p.in && fall < 0.9 ? 0.75 : 0; act(p.m, w.brace > 0.35 || w.speed < 0.4 ? 'tug' : w.speed > 1.6 ? 'trot' : 'walk'); p.g.shake = fall < 0 ? 0 : 0.7 * smooth((fall - 1.7) / 0.2) * (1 - smooth((fall - 2.5) / 0.3))
  }
  /** The others: beside it at a little distance. One of them comes too near to the hoofs and jumps back. */
  function rounds(p, dt, held, fall) {
    const w = p.m.at, sd = p.side, W = B.waits[p.i] ?? B.waits[5], nearer = p.i === 3 && held > 0, kick = B.kicks[0] + 0.2; if (p.i === 3 && held > kick && held < kick + 0.34) { w.brace = 0; w.speed = 0; const away = Math.atan2(w.x - d.x, w.z - d.z); w.x += Math.sin(w.yaw) * -2.3 * dt + Math.sin(away) * 0.7 * dt; w.z += Math.cos(w.yaw) * -2.3 * dt + Math.cos(away) * 0.7 * dt; act(p.m, 'warn'); w.look = d.yaw; if (!p.back) { p.back = 1; say('kicked', p.m, deer) } return }
    if (held < 0 || (nearer && held < kick)) { const a = nearer ? local(sd * 0.75, -1.75) : local(sd * W[0], W[1]); drive(p.m, a.x + Math.sin(d.yaw) * 1.2, a.z + Math.cos(d.yaw) * 1.2, clamp(d.speed + ((a.x - w.x) * Math.sin(d.yaw) + (a.z - w.z) * Math.cos(d.yaw)) * 2, 1, WOLF.run), dt, { land, keep: d.speed, fear: 0.7, push: 8 }); return }
    const a = fall < 0 ? local(sd * W[2], W[3]) : local(sd * W[4], W[5] + (p.i % 2 === 0 ? 0.3 * Math.sin(t) : 0)), left = drive(p.m, a.x, a.z, fall < 0 ? 5.2 : 2.2, dt, { land, end: Math.atan2(d.x - w.x, d.z - w.z), fear: 0.6, push: 7 }); if (left < 0.5) { act(p.m, p.i > 3 && fall > 6 ? 'still' : 'warn'); w.look = Math.atan2(d.x - w.x, d.z - w.z) }
  }
  /** Each at its own place of the body, pulling, and now and then with the head up. */
  function eats(p, dt) {
    const w = p.m.at, [name, turn, lean] = B.meal[p.i], way = d.yaw + side * turn, yaw = way + side * lean; p.eats += dt; w.brace = 0
    if (p.lay) {
      // It lets go, and the first two walk round to their place.
      p.g.k = Math.max(0, p.g.k - dt / 0.35); p.g.near = (p.g.near ?? 1) - dt / 0.9; if (p.i < 2 && p.g.near > 0) { p.g.shake = 0; w.grip = p.g; w.speed += clamp(-w.speed, -dt * 3, dt * 3); act(p.m, p.g.k > 0 ? 'tug' : 'still'); return }
      p.lay = false; w.grip = null; p.g = { ...p.g, spot: name, side, k: 0, shake: 0, near: 0 }; p.in = false
    }
    const to = stand(name, side, way, yaw), far = Math.hypot(to.x - w.x, to.z - w.z); p.g.way = way
    if (!p.in) { if (far < 1.3) { p.g.near = Math.min(1, p.g.near + dt / 1.1); w.grip = p.g } drive(p.m, to.x, to.z, 1.4, dt, { land, end: yaw }); if (far < 0.1 && p.g.near >= 1 && Math.abs(angleDelta(w.yaw, yaw)) < 0.25) { p.in = true; p.began = p.eats } return }
    // Head down, tug, tug, head up and chew.
    const n = (p.eats - p.began + p.i * 0.7) % 6.4, up = n > 5; p.g.k = clamp(p.g.k + (up ? -dt / 0.5 : dt / 0.5)); w.grip = p.g; w.speed = 0; w.x += (to.x - w.x) * dt * 3; w.z += (to.z - w.z) * dt * 3; w.yaw += clamp(angleDelta(w.yaw, yaw) * 4, -1, 1) * dt; act(p.m, p.g.k > 0 ? 'tug' : 'still'); w.look = p.g.k > 0 ? NaN : w.yaw + 0.5 * Math.sin(p.i * 2.3); p.g.shake = up ? 0 : 0.35 * smooth(Math.sin(p.eats * 2.1 + p.i * 1.7) * 2 - 0.6)
    w.gore = Math.min(1, (w.gore ?? 0) + dt * 0.12)
  }
  return me
}
