import { clamp, THREE } from '@ploot/engine'
import { HALF } from './car.js'

// Computers at the wheel. They know where the ball will be (ball.ahead) and nothing that you could not see. On each side
// one goes for the ball, the next one waits behind him, the last one looks after the goal. skill is 0 to 1.

const V3 = () => new THREE.Vector3(), P = V3(), A = V3(), T = V3(), D = V3(), F = V3(), B = V3()
const turnTo = (car, x, z) => { let a = Math.atan2(x - car.position.x, z - car.position.z) - car.yaw; a -= Math.round(a / (Math.PI * 2)) * Math.PI * 2; return a }

export const createMind = (rng, skill, n) => ({ rng, skill, n, tick: n * 3, role: 'go', target: V3(), at: V3(), when: 1, shot: V3(), miss: V3(), missFor: 0, jumpFor: 0, jumpWait: 0, flip: 0, stuck: 0, back: 0, out: { gas: 0, turn: 0, tilt: 0, barrel: 0, boost: false, jump: false, slide: false } })

/** Seconds this car needs to a place, roughly. */
function needs(car, x, z, boost) {
  const dx = x - car.position.x, dz = z - car.position.z, d = Math.sqrt(dx * dx + dz * dz), a = Math.abs(turnTo(car, x, z)), v = Math.max(car.topSpeed * 0.8, Math.min(car.fast, Math.abs(car.speed) + (boost ? car.fuel * 0.35 : 0)))
  return Math.max(0, d - 4) / v + a * 0.42 + (car.grounded ? 0 : 0.35)
}

/** Who does what on this side. cars: those of the side, the player as well. Nobody waits for a person who only stands there. */
export function share(cars, ball, dir) {
  let k = 0
  for (const c of cars) {
    if (c.wrecked > 0) { c.eta = 99; continue }
    ball.ahead(0.6, P)
    // Whoever stands on the wrong side of the ball has to go around it first.
    c.eta = needs(c, P.x, P.z, true) + Math.max(0, (c.position.z - P.z) * dir) * 0.035 + (c.role === 'go' ? -0.25 : 0) + (c.idle > 2.5 ? 50 : 0)
  }
  for (const c of [...cars].sort((a, b) => a.eta - b.eta)) c.role = k === 0 ? 'go' : k === cars.length - 1 ? 'keep' : 'wait', k++
}

/** Once an update for every computer. w: { ball, arena, pads, now, count: seconds until the kick-off, rivals, mates }. */
export function drive(m, car, w, dt) {
  const { ball, arena } = w, o = m.out, dir = car.home === 0 ? 1 : -1, s = m.skill
  // What a beginner does wrong: he sees things late, hits the ball beside its middle, takes his foot off and forgets the boost.
  if ((m.missFor -= dt) <= 0) { m.missFor = 1.1; const r = 1 - s; m.miss.set(m.rng.range(-0.55, 0.55) * r, m.rng.range(-0.5, 1) * r, m.rng.range(-1.7, 1.7) * r); if (m.rng.next() < r * 0.4) m.dream = 0.3 + r * 0.5 }
  m.dream = Math.max(0, (m.dream ?? 0) - dt)
  if (++m.tick % (6 + Math.round((1 - s) * 14)) === 0) plan(m, car, w, dir)
  // Out of a goal there is only one way.
  const deep = Math.abs(car.position.z) - arena.HL
  if (deep > -1 && Math.abs(m.target.z) < arena.HL - 1) { const e = Math.sign(car.position.z), k = clamp((deep + 7) / Math.max(1, Math.abs(car.position.z) - Math.abs(m.target.z))); m.target.set(clamp(car.position.x + (m.target.x - car.position.x) * k, -arena.GW + 4, arena.GW - 4), 0, e * (arena.HL - 6)); m.when = 0 }
  o.slide = o.boost = o.jump = false; o.tilt = o.barrel = 0
  const { x, z } = m.target, dx = x - car.position.x, dz = z - car.position.z, far = Math.sqrt(dx * dx + dz * dz), a = turnTo(car, x, z), sharp = Math.abs(a)
  D.copy(ball.position).sub(car.position); const near = D.length()

  // It hangs somewhere and does not get on: back a bit.
  m.stuck = car.grounded && Math.abs(car.speed) < 2.5 && w.count <= 0 && far > 6 ? m.stuck + dt : 0
  if (m.stuck > 0.9) { m.stuck = 0; m.back = 0.9 }
  if (m.back > 0) { m.back -= dt; o.gas = -1; o.turn = clamp(a * 2, -1, 1); return o }

  const wide = car.topSpeed * (0.72 + 0.28 * s)
  o.turn = clamp(-a * (2.6 + s), -1, 1)
  // As fast as it has to be to come at the right moment.
  const pace = m.role === 'go' && m.when > 0 ? Math.min(car.topSpeed * (0.62 + s), car.fast, far / Math.max(0.12, m.when)) : far > 30 ? wide : Math.min(wide, far * 1.6)
  const slow = sharp > 1.4 ? 13 : sharp > 0.7 ? 22 : 99
  const want = Math.min(slow, Math.max(m.calm ? 0 : 9, pace)) * (m.dream > 0 && w.count <= 0 ? 0.45 : 1)
  o.gas = car.speed < want ? 1 : car.speed > want + 7 ? -0.7 : 0.1
  if (far < 3 && m.calm) { o.gas = car.speed > 3 ? -0.6 : 0; const f = turnTo(car, ball.position.x, ball.position.z); o.turn = Math.abs(f) > 0.4 && Math.abs(car.speed) > 1 ? clamp(-f * 2, -1, 1) : 0 }
  if (sharp > 1.15 && Math.abs(car.speed) > 14 && car.grounded) o.slide = true
  if (sharp > 2.5 && far < 14 && near > 7 && car.grounded) { o.gas = -1; o.turn = -o.turn }
  if (car.grounded && sharp < 0.24 && car.speed < want - 3 && car.fuel > (m.calm ? 45 : 0) && (far > 14 || near < 14) && s > 0.12 && m.rng.next() < 0.1 + s * 1.2) o.boost = car.speed < car.fast - 1
  if (w.count > 0) { o.gas = w.count < 0.35 ? 1 : 0; o.turn = 0; o.boost = w.count < 0.12 && s > 0.3; o.slide = false; return o }
  jumps(m, car, w, dt, o, near)
  return o
}

/** Jumps for a ball that is too high, and flips into one that is not. */
function jumps(m, car, w, dt, o, near) {
  const { ball } = w, s = m.skill
  m.jumpWait -= dt
  if (m.jumpFor > 0) {
    m.jumpFor -= dt; o.jump = m.jumpFor > 0.06; if (m.jumpFor <= 0) m.jumpWait = Math.max(m.jumpWait, 0.05)
    return
  }
  if (m.flip > 0) { // The second press, into the ball.
    m.flip -= dt
    if (m.flip <= 0 && !car.grounded && near < 8.5) { const a = turnTo(car, ball.position.x, ball.position.z); o.jump = true; o.tilt = Math.cos(a); o.turn = -Math.sin(a) }
    return
  }
  if (!car.grounded) {
    // Up with the boost, nose at the ball.
    if (s > 0.62 && car.fuel > 5 && car.jumps && ball.position.y > car.position.y + 2 && near > 4 && near < 26) {
      ball.ahead(clamp(near / 40, 0.05, 0.8), T).sub(car.position).normalize(); F.copy(car.forward)
      const up = T.y - F.y; o.tilt = clamp(-up * 2.4, -1, 1); if (up < 0.45) o.boost = true
      o.turn = clamp(-turnTo(car, ball.position.x, ball.position.z) * 1.6, -1, 1)
    }
    return
  }
  if (m.jumpWait > 0 || m.role !== 'go' && near > 12 || car.position.y > 1.6) return
  const v = Math.max(10, car.speed), flat = Math.hypot(ball.position.x - car.position.x, ball.position.z - car.position.z), t = (flat - ball.radius - HALF.z * 0.6) / Math.max(8, v), a = Math.abs(turnTo(car, ball.position.x, ball.position.z))
  if (t < 0 || t > 0.75 || a > 0.5) return
  ball.ahead(t, B)
  const over = B.y - ball.radius
  if (over > 1.1 && over < 3.4 + s * 2.6 && t > over * 0.055 && t < 0.16 + over * 0.12) { m.jumpFor = clamp(over * 0.07, 0.08, 0.24); o.jump = true; m.jumpWait = 1.2; m.flip = s > 0.45 ? m.jumpFor + 0.1 : 0 }
  else if (over < 1.1 && t < 0.24 && s > 0.38 && v > 16 && m.rng.next() < s * 0.2) { m.jumpFor = 0.08; o.jump = true; m.flip = 0.16; m.jumpWait = 1.6 }
}

/** Where to go. Ten times a second. */
function plan(m, car, w, dir) {
  const { ball, arena, pads, now } = w, role = (m.role = car.role ?? 'go'), s = m.skill, home = -dir * arena.HL, foe = dir * arena.HL, t = m.target
  m.calm = false; m.when = 0
  // Will it be in our goal soon.
  let danger = -1
  for (let k = 0.2; k < 1.2 + s * 2; k += 0.2) { ball.ahead(k, P); if ((P.z - home) * dir < 3 && Math.abs(P.x) < arena.GW + 2 && P.y < arena.GH + 2) { danger = k; break } }
  if (role === 'go' || (role === 'keep' && danger > 0) || w.count > 0) return hit(m, car, w, dir, danger, foe, home)
  ball.ahead(0.7, P)
  // Something for the tank on the way.
  if (car.fuel < (role === 'keep' ? 30 : 60)) {
    let best = null, l = role === 'keep' ? 26 : 46
    for (const p of pads.all) { if (p.free > now + 0.6) continue; const d = Math.hypot(p.x - car.position.x, p.z - car.position.z) + Math.max(0, (p.z - P.z) * dir) * 1.5 - (p.kind === 'big' ? 14 : 0); if (d < l) { l = d; best = p } }
    if (best) { t.set(best.x, 0, best.z); return }
  }
  m.calm = true
  if (role === 'keep') {
    // The farther away the ball, the farther out he comes, always between it and his goal. He keeps rolling, so that he is quick when it comes back.
    const away = Math.abs(P.z - home), out = clamp((away - 45) / 90) * 48, sway = Math.sin(now * 0.9 + m.n) * (away > 70 ? 13 : 4)
    t.set(clamp(P.x * (0.2 + out * 0.008) + sway, -arena.HW + 16, arena.HW - 16), 0, home + dir * (8 + out + Math.cos(now * 0.9 + m.n) * (away > 70 ? 7 : 1)))
  }
  else t.set(clamp(P.x * 0.55, -arena.HW + 14, arena.HW - 14), 0, clamp(P.z - dir * 34, -arena.HL + 14, arena.HL - 14))
}

/** To the ball, from behind, so that it goes where it should. */
function hit(m, car, w, dir, danger, foe, home) {
  const { ball, arena } = w, s = m.skill, t = m.target, high = 3 + ball.radius * 0.6 + s * 3.2
  m.role = 'go'
  let when = 0.1
  for (let k = 0.1; k <= 3.4; k += 0.1) { ball.ahead(k, P); when = k; if (P.y < high && needs(car, P.x, P.z, s > 0.3) <= k) break }
  if (w.count > 0) P.copy(ball.home)
  // Aim: the far half of their goal. In front of our own goal only away from it, to the nearer side.
  const own = (P.z - home) * dir
  if (own < 34 || danger > 0) A.set(Math.sign(P.x || car.position.x || 1) * arena.HW * 0.9, 0, P.z + dir * 40)
  else A.set(clamp(-P.x * 0.12, -arena.GW * 0.6, arena.GW * 0.6), 0, foe + dir * 2)
  A.x -= P.x; A.z -= P.z; const l = Math.hypot(A.x, A.z) || 1, co = Math.cos(m.miss.x) / l, si = Math.sin(m.miss.x) / l, ax = A.x; A.x = ax * co + A.z * si; A.z = A.z * co - ax * si
  const cx = P.x - car.position.x, cz = P.z - car.position.z, d = Math.hypot(cx, cz) || 1, behind = (cx * A.x + cz * A.z) / d
  const gap = ball.radius + 1.2
  // Back toward his own goal he passes the ball on the inside, so that a touch sends it out to the boards and not into the net.
  if (own < 60 && (car.position.z - P.z) * dir > -3.5 && w.count <= 0) { t.set(P.x - Math.sign(P.x || 1) * 9, 0, P.z - dir * 9); m.when = 0 }
  else if (behind > 0.55 || (d < 9 && behind > 0.25) || w.count > 0) { t.set(P.x - A.x * gap * 0.8 + A.z * m.miss.z, 0, P.z - A.z * gap * 0.8 - A.x * m.miss.z); m.when = Math.max(0.1, when - 0.02) }
  else {
    // Around it on the side that is shorter, with room for the turn.
    const side = Math.sign(cx * A.z - cz * A.x) || 1, room = clamp(d * 0.5, 7, 20)
    t.set(P.x - A.x * room * 0.9 - A.z * side * room * 0.55, 0, P.z - A.z * room * 0.9 + A.x * side * room * 0.55); m.when = 0
  }
  // Nobody drives into a wall because the ball rolls along it.
  t.x = clamp(t.x, -arena.HW + 3.2, arena.HW - 3.2); const end = arena.HL - (Math.abs(t.x) < arena.GW - 1 ? -4 : 3.2); t.z = clamp(t.z, -end, end)
}
