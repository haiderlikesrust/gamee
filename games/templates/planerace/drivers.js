import { clamp, follow } from '@ploot/engine'
import { G, STEP } from './tune.js'

// The computers. Each of them flies the same plane as everybody, in the same air: here stands only where he wants to go.
// One plan for a lap says where the short way through the gates lies and how fast every metre of it can be flown.

/** Metres that a middle keeps from the line through both pylons, and the most that the way lies beside the course between the gates. */
const EDGE = 5, WIDE = 34
/** Metres two planes keep from each other beside and above. */
const ROOM = 11, LONG = 26

/** The short way: a band that is pulled tight between the gates. Metres to the left of the middle, one for each sample. */
function shortWay(course) {
  const n = course.count, step = 8, m = Math.floor(n / step), x = new Float64Array(m), z = new Float64Array(m), cx = new Float64Array(m), cz = new Float64Array(m), most = new Float64Array(m).fill(WIDE), off = new Float64Array(m), line = new Float32Array(n)
  for (let i = 0; i < m; i++) { const k = i * step; x[i] = course.xs[k]; z[i] = course.zs[k]; cx[i] = Math.cos(course.yaws[k]); cz[i] = -Math.sin(course.yaws[k]) }
  for (const g of course.gates) { const i = Math.round(g.s / course.step / step); for (let j = -9; j <= 9; j++) { const a = (i + j + m) % m; most[a] = Math.min(most[a], g.half - EDGE + Math.max(0, Math.abs(j) - 2) * 3.5) } }
  const X = (i) => x[i] + cx[i] * off[i], Z = (i) => z[i] + cz[i] * off[i]
  // Always the same number of rounds, so everybody gets the same line.
  for (let r = 0; r < 420; r++) for (let i = 0; i < m; i++) {
    const a = (i + m - 1) % m, b = (i + 1) % m, a2 = (i + m - 2) % m, b2 = (i + 2) % m, tx = (4 * (X(a) + X(b)) - X(a2) - X(b2)) / 6, tz = (4 * (Z(a) + Z(b)) - Z(a2) - Z(b2)) / 6
    const want = (tx - x[i]) * cx[i] + (tz - z[i]) * cz[i]; off[i] = clamp(off[i] + (want - off[i]) * 0.9, -most[i], most[i])
  }
  for (let i = 0; i < n; i++) { const u = (i / step) % m, a = Math.floor(u) % m, f = u - Math.floor(u), g = f * f * (3 - 2 * f); line[i] = off[a] + (off[(a + 1) % m] - off[a]) * g }
  return line
}

/** line: the short way. speed: m/s for every sample on it. bent: 1/metres of the line, time: seconds for a flying lap. */
export function plan(course, _kind, t) {
  const n = course.count, h = course.step, line = shortWay(course), speed = new Float32Array(n), bent = new Float32Array(n), m = (i) => (i + n * 2) % n, W = 8, T = t.trust
  for (let i = 0; i < n; i++) { let q = 0; for (let j = -6; j <= 6; j++) { const a = m(i + j); q += (course.bends[a] + (line[m(a - W)] - 2 * line[a] + line[m(a + W)]) / (W * W * h * h)) / 13 } bent[i] = q; speed[i] = Math.min(T.top, Math.sqrt((T.side * G) / Math.max(1e-5, Math.abs(q)))) }
  for (let i = 2 * n; i > 0; i--) { const a = i % n, v = speed[m(a + 1)]; speed[a] = Math.min(speed[a], Math.sqrt(v * v + 2 * T.slow * h)) }
  const fast = speed.slice()
  // What the engine gives against the air, the weight on a climb, and what a tight bend costs.
  for (let i = 0; i < 3 * n; i++) {
    const a = i % n, v = speed[m(a - 1)], q = 0.5 * 1.225 * v * v * t.air.wing, load = Math.hypot(1, (v * v * bent[a]) / G), cl = (load * t.mass * G) / q, drag = q * (t.air.cd0 + t.air.k * cl * cl), push = Math.min(t.air.thrust, t.air.power / v), f = (push - drag) / t.mass - G * course.slopes[a]
    speed[a] = Math.min(fast[a], Math.sqrt(Math.max(3600, v * v + 2 * f * h)))
  }
  let time = 0; for (let i = 0; i < n; i++) time += h / speed[i]
  return { line, speed, wide: speed, fast, bent, time }
}

/** Five ways to fly. line and high: metres beside and above the short way, nerve: 0 keeps far away, 1 goes for it, faults: how many a lap. */
const WAYS = [{ line: 0, high: 0, nerve: 0.55, faults: 0.5 }, { line: 2.4, high: 2.5, nerve: 0.9, faults: 1.2 }, { line: -2.4, high: 1.5, nerve: 0.3, faults: 0.35 }, { line: 1.2, high: 4, nerve: 0.75, faults: 0.8 }, { line: -1.2, high: 3, nerve: 0.5, faults: 0.8 }]
/** Always the same number of draws, so that every screen is at the same place of its chance. */
export function character(rng, way, skill, length, laps = 8) {
  const w = WAYS[way % WAYS.length], slips = []
  for (let k = 0; k < laps * 2; k++) { const u = rng.next(), at = ((k + rng.next()) / 2) * length, size = 0.35 + 0.65 * rng.next(); if (u < (w.faults / 2) * clamp((1.02 - skill) * 9, 0.15, 1.6) && at > 400) slips.push({ at, size }) }
  return { skill, line: w.line, high: w.high, nerve: w.nerve, slips, dodge: 0, over: 0 }
}

const TO = [0, 0, 0]
/** A place on the way: metre of the course, metres to the left of the short way, metres above the line. */
function place(c, p, s, side, high, out = TO) {
  const L = c.length, u = ((((s % L) + L) % L) / c.step), i = Math.floor(u) % c.count, j = (i + 1) % c.count, f = u - Math.floor(u), y = c.yaws[i], o = (p ? p.line[i] + (p.line[j] - p.line[i]) * f : 0) + side
  out[0] = c.xs[i] + (c.xs[j] - c.xs[i]) * f + Math.cos(y) * o; out[1] = c.ys[i] + (c.ys[j] - c.ys[i]) * f + high; out[2] = c.zs[i] + (c.zs[j] - c.zs[i]) * f - Math.sin(y) * o; return out
}

/** Flies one step of a race: writes into c.pilot what he does with stick and gas. who: what character() gave. others: all planes, itself may be among them. */
export function drive(c, p, who, others, calm = false) {
  const { course, spot: o, fly: m } = c, V = Math.max(50, m.speed), s = c.way
  // A fault, drawn before the race: carried wide out of a bend.
  let wrong = 0; for (const e of who.slips) if (s > e.at && s < e.at + 320) wrong = e.size * Math.sin(((s - e.at) / 320) * Math.PI)
  // Whoever is near gets room: beside him, and a little above or below.
  let aside = 0, up = 0; const near = Math.round((o.s + V * 0.5) / course.step) % course.count
  for (const e of others) {
    if (e === c || e.dead) continue; let far = e.spot.s - o.s; if (far > course.length / 2) far -= course.length; else if (far < -course.length / 2) far += course.length
    if (far < -LONG || far > LONG + Math.max(0, V - e.speed) * 2) continue
    const d = o.side - e.spot.side, h = m.y - e.position.y, gone = Math.hypot(d, h); if (gone > ROOM) continue; const k = (ROOM - gone) / ROOM, way = Math.abs(d) > 0.3 ? Math.sign(d) : c.id % 2 ? 1 : -1; aside += way * k * 12; up += (Math.abs(h) > 0.2 ? Math.sign(h) : way) * k * 5
  }
  who.dodge += clamp(clamp(aside, -10, 10) - who.dodge, -14 * STEP, 14 * STEP); who.over += clamp(clamp(up, -3, 6) - who.over, -6 * STEP, 6 * STEP)
  const half = course.half(o.s) - EDGE, side = who.line + who.dodge - wrong * Math.sign(p.bent[near] || 1) * 16, high = Math.max(-1, who.high + who.over + wrong * 4), limit = (at) => { const i = Math.round(((((at % course.length) + course.length) % course.length) / course.step)) % course.count, l = p.line[i], g = nearGate(course, at); return g > 90 ? side : clamp(l + side, -half, half) - l }
  const pace = p.speed[Math.round((o.s + V * 0.35) / course.step) % course.count] * who.skill * (calm ? 0.8 : 1)
  c.pilot = follow(m, (a) => place(course, p, o.s + a * V, limit(o.s + a * V), high), pace, { look: 1.05, most: 10, keep: 7 })
  c.throttle = clamp(c.pilot.gas); return c.pilot
}
/** Metres to the nearest gate. */
function nearGate(c, s) { const gap = c.length / c.gates.length, u = (((s % gap) + gap) % gap); return Math.min(u, gap - u) }

/** Everybody comes to the start together: at the time t (below 0) each of them is so far behind his place. */
export function formation(c, slot, t) {
  const { course, fly: m, tune } = c, v = tune.trust.form, L = course.length, want = slot.s + v * t; let gone = want - c.spot.s; if (gone > L / 2) gone -= L; else if (gone < -L / 2) gone += L
  c.pilot = follow(m, (a) => place(course, null, c.spot.s + a * m.speed, slot.side, 2 + (slot.row % 2) * 3), clamp(v + gone * 0.8, 70, 120), { look: 1.2, most: 7, keep: 8 }); c.throttle = clamp(c.pilot.gas)
}
/** Straight on, calmly, for the title. */
export const cruise = (c, side, high, pace) => { const m = c.fly; c.pilot = follow(m, (a) => place(c.course, null, c.spot.s + a * m.speed, side, high), pace, { look: 1.4, most: 5, keep: 8 }); c.throttle = 0.7 }
