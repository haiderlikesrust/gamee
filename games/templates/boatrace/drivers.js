import { clamp } from '@ploot/engine'
import { STEP, turning } from './tune.js'

// The computers. They press the same keys as everybody: drive() only writes gas, brake, turn and the tight turn.
// One plan for a lap says where the short way through the buoys lies and how fast every metre of it can be driven.

const turn = (d) => (d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d)
/** Room for a boat, middle to middle, half its length and a bit, and metres that a middle keeps from a buoy. */
const ROOM = 5.6, LONG = 15, EDGE = 5
/** The way may lie so far from the middle, and in the arch of rock so far. */
const WIDE = 12.5, NARROW = 6

/** The short way: a band that is pulled tight between the buoys. Metres to the left of the middle, one for each sample. */
function shortWay(course, arch) {
  const n = course.count, step = 6, m = Math.floor(n / step), x = new Float64Array(m), z = new Float64Array(m), cx = new Float64Array(m), cz = new Float64Array(m), most = new Float64Array(m), off = new Float64Array(m), line = new Float32Array(n)
  for (let i = 0; i < m; i++) { const k = i * step; x[i] = course.xs[k]; z[i] = course.zs[k]; cx[i] = Math.cos(course.yaws[k]); cz[i] = -Math.sin(course.yaws[k]); most[i] = arch && Math.hypot(x[i] - arch.x, z[i] - arch.z) < 60 ? NARROW : WIDE }
  const X = (i) => x[i] + cx[i] * off[i], Z = (i) => z[i] + cz[i] * off[i]
  // Each place goes to where the line bends as little as its neighbours. Always the same number of rounds, so everybody gets the same line.
  for (let r = 0; r < 420; r++) for (let i = 0; i < m; i++) {
    const a = (i + m - 1) % m, b = (i + 1) % m, a2 = (i + m - 2) % m, b2 = (i + 2) % m, tx = (4 * (X(a) + X(b)) - X(a2) - X(b2)) / 6, tz = (4 * (Z(a) + Z(b)) - Z(a2) - Z(b2)) / 6
    const want = (tx - x[i]) * cx[i] + (tz - z[i]) * cz[i]; off[i] = clamp(off[i] + (want - off[i]) * 0.9, -most[i], most[i])
  }
  for (let i = 0; i < n; i++) { const u = (i / step) % m, a = Math.floor(u) % m, f = u - Math.floor(u), g = f * f * (3 - 2 * f); line[i] = off[a] + (off[(a + 1) % m] - off[a]) * g }
  return line
}

/**
 * line: the short way. speed: m/s for every sample on it, fast: only what the bends ask for, with room to slow down. bent: 1/metres of the line, time: seconds for a flying lap.
 */
export function plan(course, _kind, t, arch) {
  const n = course.count, h = course.step, line = shortWay(course, arch), speed = new Float32Array(n), bent = new Float32Array(n), m = (i) => (i + n * 2) % n, W = 6
  for (let i = 0; i < n; i++) { let q = 0; for (let j = -5; j <= 5; j++) { const a = m(i + j); q += (course.bends[a] + (line[m(a - W)] - 2 * line[a] + line[m(a + W)]) / (W * W * h * h)) / 11 } bent[i] = q }
  // What the servo gives at a speed is a turn a second: v * bend may not be more than that.
  for (let i = 0; i < n; i++) { const k = Math.abs(bent[i]); let v = t.trust.top; for (let r = 0; r < 12; r++) v = Math.min(t.trust.top, (turning(t, v) * t.trust.side) / Math.max(k, 1e-5) * 0.5 + v * 0.5); speed[i] = Math.max(9, v) }
  for (let i = 2 * n; i > 0; i--) { const a = i % n, v = speed[m(a + 1)]; speed[a] = Math.min(speed[a], Math.sqrt(v * v + 2 * t.trust.slow * h)) }
  const fast = speed.slice()
  for (let i = 0; i < 2 * n; i++) { const a = i % n, v = speed[m(a - 1)], f = Math.min(t.force, t.power / Math.max(v, 5)) / t.mass; speed[a] = Math.min(speed[a], Math.sqrt(v * v + 2 * Math.max(0.05, f * (1 - (v / t.trust.top) ** 2) * 0.9) * h)) }
  let time = 0; for (let i = 0; i < n; i++) time += h / speed[i]
  return { line, speed, wide: speed, fast, bent, time }
}

/** The wheel, -1 to 1 (+ right), that brings it to a place so many metres to the side, so many metres ahead. */
export function aim(c, side, ahead, line = null) {
  const { course: road, spot: o, position: at, velocity: v } = c, n = road.count, i = Math.round((o.s + ahead) / road.step) % n, y = road.yaws[i], to = side + (line ? line[i] : 0), V = Math.hypot(v.x, v.z)
  const x = road.xs[i] + Math.cos(y) * to - at.x, z = road.zs[i] - Math.sin(y) * to - at.z, l = Math.max(4, Math.hypot(x, z)), way = V > 4 && c.speed > 0 ? Math.atan2(v.x, v.z) : c.yaw, off = turn(Math.atan2(x, z) - way)
  const want = Math.abs(off) > 1.4 ? Math.sign(off) * 9 : (2 * Math.sin(off) * V) / l; return clamp((-want - (want - c.w.y) * 0.9) / turning(c.tune, Math.max(V, 0)), -1, 1)
}

/** Five ways to drive. line: metres to the side of the short way, nerve: 0 keeps far away, 1 goes for it, faults: how many a lap. */
const WAYS = [{ line: 0, nerve: 0.55, faults: 0.5 }, { line: 1.6, nerve: 0.9, faults: 1.2 }, { line: -1.6, nerve: 0.3, faults: 0.35 }, { line: 0.8, nerve: 0.75, faults: 0.8 }, { line: -0.8, nerve: 0.5, faults: 0.8 }]
/** Always the same number of draws, so that every screen is at the same place of its chance. at: metres since the start, size 0 to 1. */
export function character(rng, way, skill, length, laps = 8) {
  const w = WAYS[way % WAYS.length], slips = []
  for (let k = 0; k < laps * 2; k++) { const u = rng.next(), at = ((k + rng.next()) / 2) * length, size = 0.35 + 0.65 * rng.next(); if (u < (w.faults / 2) * clamp((1.02 - skill) * 9, 0.15, 1.6) && at > 250) slips.push({ at, size }) }
  return { skill, line: w.line, nerve: w.nerve, slips, dodge: 0, wheel: 0, lost: 0, lane: 0 }
}

const SLOW = new Float64Array(8), FAR = new Float64Array(8), PACE = new Float64Array(8)
/** out: [gas, brake, turn, extra]. who: what character() gave, it also remembers here what it is doing. others: all craft, itself may be among them. */
export function drive(c, p, who, others, out) {
  const { course: road, spot: o } = c, n = road.count, h = road.step, V = Math.max(0, c.speed), look = 13 + V * 1.05, i = Math.round((o.s + look) / h) % n, half = road.half(o.s) - EDGE, skill = who.skill
  // A fault, drawn before the race: carried wide out of a bend.
  let wrong = 0; const s = c.way; for (const e of who.slips) if (s > e.at && s < e.at + 200) wrong = e.size * Math.sin(((s - e.at) / 200) * Math.PI)
  // Where the others leave room. Who is beside me keeps his side; whoever is ahead and slower is passed where the way is free.
  let lo = -half, hi = half, limit = 999, many = 0; const mine = clamp(p.line[i] + who.line - wrong * Math.sign(p.bent[i] || 1) * 7, -half, half), now = o.side
  for (const e of others) {
    if (e === c || e.ghost > 0.4 || e.dead) continue
    let far = e.spot.s - o.s; if (far > road.length / 2) far -= road.length; else if (far < -road.length / 2) far += road.length
    if (far < -LONG || far > Math.max(LONG + 6, V * 1.6)) continue
    const side = e.spot.side
    if (Math.abs(far) < LONG) { if (now > side) lo = Math.max(lo, side + ROOM); else hi = Math.min(hi, side - ROOM); if (far > LONG * 0.6 && Math.abs(now - side) < 3.4) limit = Math.min(limit, Math.max(6, e.speed - 1.5)); continue }
    if (far - LONG > (V - e.speed) * (2.2 + who.nerve) + 10 + who.nerve * 6) continue
    if (many < SLOW.length) { SLOW[many] = side; FAR[many] = far; PACE[many++] = e.speed }
  }
  // The places to choose from: my own way, and close beside each of them.
  let lane = NaN, least = 1e9
  for (let k = -1; k < many * 2; k++) {
    const x = k < 0 ? clamp(mine, Math.min(lo, half), Math.max(hi, -half)) : SLOW[k >> 1] + (k & 1 ? -ROOM : ROOM); if (x < Math.max(lo, -half) - 0.01 || x > Math.min(hi, half) + 0.01) continue
    let free = true; for (let j = 0; j < many && free; j++) free = Math.abs(x - SLOW[j]) > ROOM - 0.05; if (!free) continue
    const cost = Math.abs(x - now) + 0.3 * Math.abs(x - mine) + (Math.abs(x - who.lane) < 3 ? 0 : 4); if (cost < least) { least = cost; lane = x }
  }
  if (lane !== lane) lane = lo > hi ? clamp(Math.abs(lo - now) < Math.abs(hi - now) ? lo : hi, -half, half) : clamp(now, lo, hi)
  who.lane = lane; if (lo > hi) limit = Math.min(limit, Math.max(V - 2, 9))
  // Behind somebody until I am out of his wake: close enough to go past, slow enough not to touch.
  for (let j = 0; j < many; j++) if (Math.abs(now - SLOW[j]) < ROOM - 1.8) limit = Math.min(limit, Math.max(8, PACE[j] + (FAR[j] - LONG) * 0.6))
  const swing = 6 + 4 * who.nerve
  who.dodge += clamp(lane - p.line[i] - who.line - who.dodge, -swing * STEP, swing * STEP)
  const steer = (who.wheel += (aim(c, who.line + who.dodge, look, p.line) - who.wheel) * 0.35)
  // Speed: what the plan says a moment ahead. A boat slows down by itself when the gas is gone.
  const j = Math.round((o.s + V * 0.3) / h) % n, want = Math.min(p.speed[j] * skill, limit); let gas = clamp((want - V) * 0.45 + 0.62 * (want / 50)), brake = V > want + 3 ? clamp((V - want - 3) * 0.2) : 0
  // It lies across the course or has turned round: slowly round to where it goes on.
  const f = c.forward, askew = Math.abs(turn(Math.atan2(f.x, f.z) - o.yaw)); if (askew > 1.2 && V > 14) gas = 0.15
  who.lost = c.speed < 4 && c.enabled ? who.lost + STEP : 0; if (who.lost > 4 && c.mine) { who.lost = 0; c.back() } // the R key
  out[0] = brake > 0.05 ? 0 : gas; out[1] = brake; out[2] = steer; out[3] = 0; return out
}
