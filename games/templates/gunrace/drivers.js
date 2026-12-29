import { clamp } from '@ploot/engine'
import { against, G, lockAt, STEP } from './tune.js'

// The computers. They press the same pedals as everybody: drive() only writes gas, brake, turn and handbrake.
// One plan for a lap says how fast every metre can be driven. Braking begins where the plan says, not where the bend is seen.

const turn = (d) => (d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d)
/** Room for a car, middle to middle, and from the middle to the edge of the asphalt. */
const ROOM = 2.4, EDGE = 1.12

/**
 * Speed for every sample of the course, m/s: bends, then brakes backward, then the engine forward. Reads the grip of this seed, so make it after reseed().
 * wide is the same for the middle of the road, for whoever is not on the best line. fast, safe: from which speed the brakes are still enough on the line and in the middle. bent: 1/metres of the line, slope: metres to the left it goes in one. time: seconds for a flying lap.
 */
export function plan(course, kind, t) {
  const n = course.count, h = course.step, line = course.line ?? new Float32Array(n), v = { x: 0, y: 0, z: 0 }, o = { i: -1 }
  const brakes = []; const profile = (on) => {
    const speed = new Float32Array(n), bent = new Float64Array(n), grip = new Float64Array(n), up = new Float64Array(n), crest = new Float64Array(n), lean = new Float64Array(n), k = course.bends, m = (i) => (i + n * 2) % n
    for (let i = 0; i < n; i++) {
      let q = 0; for (let j = -4; j <= 4; j++) { const a = m(i + j); q += (k[a] + (on ? (line[m(a - 4)] - 2 * line[a] + line[m(a + 4)]) / (16 * h * h) : 0)) / 9 } bent[i] = Math.abs(q); lean[i] = -Math.sign(q) * (course.banks?.[i] ?? 0) // + helps
      up[i] = (course.ys[m(i + 1)] - course.ys[m(i - 1)]) / (2 * h); course.point(i * h, on ? line[i] : 0, v); course.at(v.x, v.z, o); grip[i] = Math.min(1, o.grip ?? 1)
      let c = 0; for (let j = -2; j <= 2; j++) { const a = m(i + j); c += (course.ys[m(a - 4)] - 2 * course.ys[a] + course.ys[m(a + 4)]) / (16 * h * h) / 5 } crest[i] = c
    }
    const low = grip.map((_, i) => { let g = 1, s = 0; for (let j = -3; j <= 3; j++) { g = Math.min(g, grip[m(i + j)]); s += grip[m(i + j)] / 7 } return (g + s) / 2 })
    const wing = (t.lift[0] + t.lift[1]) / t.mass, mu = t.mu[0] * 0.94, most = (v, i) => mu * low[i] * Math.max(3, G + (wing + crest[i]) * v * v) + G * lean[i]
    for (let i = 0; i < n; i++) { const g = mu * low[i] * t.trust.side, free = bent[i] - g * (wing + Math.min(crest[i], 0.0004)); speed[i] = Math.min(t.trust.top, free > 1e-6 ? Math.sqrt((G * (g + lean[i])) / free) : 999) }
    // What bending leaves for the pedals.
    const left = (v, i) => { const a = (v * v * bent[i]) / most(v, i); return Math.sqrt(Math.max(0.04, 1 - a * a)) }
    for (let i = 2 * n; i > 0; i--) { const a = i % n, v = speed[m(a + 1)], b = Math.min(t.brakes / t.mass, most(v, a)) * t.trust.brake * left(v, a) + (t.drag * v * v) / t.mass + G * up[a]; speed[a] = Math.min(speed[a], Math.sqrt(v * v + 2 * Math.max(2, b) * h)) }
    brakes.push(speed.slice())
    for (let i = 0; i < 2 * n; i++) { const a = i % n, b = m(a - 1), v = speed[b], f = Math.min(t.force, t.power / Math.max(v, 8)) / t.mass; speed[a] = Math.min(speed[a], Math.sqrt(v * v + 2 * Math.max(0.05, Math.min(f * t.trust.gas, most(v, b) * 0.62 * left(v, b)) - (t.drag * v * v) / t.mass - G * up[b] - 0.13) * h)) }
    return speed
  }
  const speed = profile(true), at = (i) => (i + n) % n, bent = new Float32Array(n), slope = new Float32Array(n); let time = 0
  for (let i = 0; i < n; i++) { time += h / speed[i]; slope[i] = (line[at(i + 2)] - line[at(i - 2)]) / (4 * h); let q = 0; for (let j = -3; j <= 3; j++) { const a = at(i + j); q += (course.bends[a] + (line[at(a - 4)] - 2 * line[a] + line[at(a + 4)]) / (16 * h * h)) / 7 } bent[i] = q }
  const wide = profile(false)
  return { speed, wide, fast: brakes[0], safe: brakes[1], bent, slope, time }
}

/** Fast steering: the push to the left that keeps a car on a line, and the angle at which the front tyres give that. here: metres to the left, rate: how fast that place moves. hold remembers the load and how much of the front it takes (full). */
export function keep(c, p, bent, here, slope, rate, hold) {
  const { tune: t, spot: o, forward: f, velocity: v } = c, V = Math.max(0, c.speed), sx = Math.sin(o.yaw), cx = Math.cos(o.yaw), aside = v.x * cx - v.z * sx, along = v.x * sx + v.z * cx
  const push = along * along * bent - 2.4 * clamp(o.side - here, -2.5, 2.5) - 3.1 * (aside - along * slope - rate) - G * (o.nx * cx - o.nz * sx), left = v.x * f.z - v.z * f.x, back = -t.axles[1] / t.long, beta = Math.atan2(left, V)
  hold.load += (c.loads[0] + c.loads[1] - hold.load) * 0.12; const most = push / ((t.mu[0] * o.grip * (hold.load + 1)) / (t.mass * back)), share = clamp(most, -0.97, 0.97); hold.full = Math.abs(most)
  return against(beta, t) - Math.atan2(left + c.w.y * t.axles[0], V) - Math.tan(Math.asin(share) / t.shape) / t.stiff
}

/** Five ways to drive. line: metres to the side of the best line, nerve: 0 keeps far away and brakes early, 1 goes for it, faults: how many a lap. */
const WAYS = [{ line: 0, nerve: 0.55, faults: 0.5 }, { line: 0.35, nerve: 0.9, faults: 1.3 }, { line: -0.35, nerve: 0.3, faults: 0.35 }, { line: 0.15, nerve: 0.75, faults: 0.8 }, { line: -0.15, nerve: 0.5, faults: 0.9 }]
/** Always the same number of draws, so that every screen is at the same place of its chance. at: metres since the start, size 0 to 1. */
export function character(rng, way, skill, length, laps = 8) {
  const w = WAYS[way % WAYS.length], slips = []
  for (let k = 0; k < laps * 2; k++) { const u = rng.next(), at = ((k + rng.next()) / 2) * length, size = 0.35 + 0.65 * rng.next(); if (u < (w.faults / 2) * clamp((1.02 - skill) * 9, 0.15, 1.6) && at > 250) slips.push({ at, size }) }
  return { skill, line: w.line, nerve: w.nerve, slips, dodge: 0, rate: 0, load: 6000, full: 0, wheel: 0, slow: 0, back: 0, round: 1, turning: false, lost: 0, over: null, hand: 1 }
}

/** out: [gas, brake, turn, extra]. who: what character() gave, it also remembers here what it is doing. others: all craft, itself may be among them. */
export function drive(c, p, who, others, out) {
  const { course: road, tune: t, spot: o, forward: f, position: at } = c, n = road.count, h = road.step, line = road.line, V = Math.max(0, c.speed), i0 = Math.floor(o.s / h)
  const way = 5 + V * 0.42, i = Math.round((o.s + way) / h) % n, half = road.half(o.s + way) - EDGE, skill = who.skill

  // A fault, drawn before the race: too fast into it, and carried out.
  let wrong = 0; const s = c.way; for (const e of who.slips) if (s > e.at && s < e.at + 130) wrong = e.size * Math.sin(((s - e.at) / 130) * Math.PI)

  // Where the others leave room. Who is beside me keeps his side; who is ahead and slower is passed on the wider one.
  let lo = -half, hi = half, limit = 999; const mine = line[i] * (0.86 + 0.14 * skill) + who.line, now = o.side
  for (const e of others) {
    if (e === c || e.ghost > 0.4 || e.dead) continue
    let far = e.spot.s - o.s; if (far > road.length / 2) far -= road.length; else if (far < -road.length / 2) far += road.length
    if (far < -6.5 || far > Math.max(9, V * 1.2)) continue
    const side = e.spot.side, closing = V - e.speed
    if (Math.abs(far) < 6.5) { if (now > side) lo = Math.max(lo, side + ROOM); else hi = Math.min(hi, side - ROOM); continue }
    if (far < 0) continue
    const soon = far - 6 < closing * (1.6 + who.nerve) + 2 + who.nerve * 3
    if (!soon) { if (Math.abs(now - side) < 2) limit = Math.min(limit, Math.max(far > 7.5 ? 5 : 0, e.speed + (far - 6) * 0.55)); continue }
    // Which side: stay with the choice, or take the one with more road.
    if (who.over !== e) { const l = half - side - ROOM, r = side - ROOM + half; who.over = e; who.hand = l + (now - side) * 0.4 > r - (now - side) * 0.4 ? 1 : -1; if (l < 0 && r > 0) who.hand = -1; else if (r < 0 && l > 0) who.hand = 1 }
    if (who.hand > 0) lo = Math.max(lo, side + ROOM); else hi = Math.min(hi, side - ROOM)
    if (Math.abs(now - side) < ROOM - 0.35) limit = Math.min(limit, Math.max(far > 6 ? 4 : 1.5, e.speed + Math.max(-4, (far - 7) * 0.7)))
  }
  if (lo > hi) { const m = Math.abs(lo - now) < Math.abs(hi - now) ? lo : hi; lo = hi = clamp(m, -half, half); limit = Math.min(limit, Math.max(V - 2, 7)) }
  const lane = clamp(mine + wrong * Math.sign(line[i] || 1) * -1.3, lo, hi), swing = 2.4 + 1.6 * who.nerve, rate = clamp((lane - mine - who.dodge) * 1.6, -swing, swing)
  who.rate += clamp(rate - who.rate, -6 * STEP, 6 * STEP); who.dodge = clamp(who.dodge + who.rate * STEP, -half - 0.2 - mine, half + 0.2 - mine)
  const side = mine + who.dodge

  // Steering. Slow: at a place ahead. Fast: the push to the left that keeps it on its line, and the angle at which the front tyres give that.
  const y = road.yaws[i], x = road.xs[i] + Math.cos(y) * side - at.x, z = road.zs[i] - Math.sin(y) * side - at.z, off = turn(Math.atan2(x, z) - Math.atan2(f.x, f.z)), lock = lockAt(t, V); let steer, full = 0
  if (V < 9) steer = -Math.atan(((2 * Math.sin(off)) / Math.max(4, Math.sqrt(x * x + z * z))) * t.long)
  else {
    const here = line[i0] * (0.86 + 0.14 * skill) + who.line + who.dodge
    steer = keep(c, p, p.bent[Math.round((o.s + V * 0.16) / h) % n], here, p.slope[i0], who.rate, who); full = who.full
  }
  steer = who.wheel += (clamp(steer / lock, -1, 1) - who.wheel) * 0.4 // hands are not springs

  // Pedals. Away from the line the bends are tighter.
  const j = Math.round((o.s + V * 0.12) / h) % n, free = clamp((Math.abs(side - line[i]) - 0.6) / 2), want = Math.min((p.speed[j] + (Math.min(p.speed[j], p.wide[j]) - p.speed[j]) * free) * skill * (1 + 0.035 * wrong), limit)
  let gas = clamp((want - V) * 0.5 + 0.3), brake = V > want + 0.6 && V > 1.5 ? clamp((V - want) * (want === limit ? 0.5 : 0.24)) : 0, extra = 0

  // The front has no more to give: less gas until it bites, and beside the asphalt less speed.
  if (V > 15) { gas *= 1 - 0.9 * clamp((full - 0.9) * 5); if (full > 1.15 && V > want * 0.9) brake = Math.max(brake, 0.25 * clamp((full - 1.15) * 3)); if (Math.abs(o.side) > half + 0.7) gas = 0 }

  // It faces a rail, or the wrong way: turn round where there is more road, back while the nose has no room.
  const rel = turn(Math.atan2(f.x, f.z) - o.yaw), askew = Math.abs(rel)
  who.lost = askew > 0.5 && c.speed < 9 && c.enabled ? who.lost + STEP : 0; if (who.lost > 3.1 && c.mine) { who.lost = who.back = 0; c.back() } // the R key
  if (c.speed < 9 && (askew > 0.5 || who.back > 0 || who.slow > 0)) {
    const nose = Math.sin(rel), left = (road.faceL ? road.faceL[i0] : half + 2) - o.side, right = (road.faceR ? road.faceR[i0] : half + 2) + o.side, lean = Math.max(Math.abs(nose), 0.05), front = (nose > 0 ? left : right) / lean - 3, rear = (nose > 0 ? right : left) / lean - 2.3
    // Nose at the near rail: the short way, backwards. Else the way over the wider side.
    const over = askew > (nose * o.side > 0 ? 2.75 : 2); if (!over && !who.turning) who.round = -Math.sign(rel) || 1; else if (!who.turning) who.round = o.side > 0 ? 1 : -1
    who.turning = askew >= 2 && (who.turning || over); who.slow = Math.abs(c.speed) < 1 && c.throttle > 0.3 && limit > 6 ? who.slow + STEP : Math.max(0, who.slow - STEP * 2)
    if (who.back > 0) { who.back = rear < 0.4 && c.speed > -0.5 || askew - Math.abs(c.w.y) * 0.6 < 0.35 || (askew < 1 && front > 4) || (rear < 1.2 && c.speed < -2) ? 0 : who.back - STEP }
    else if (askew > 0.4 && front < 0.9 && c.speed < 2.5 && rear > 1.5 || who.slow > 0.5) { who.back = 2.4; who.slow = 0 }
    if (who.back > 0) { out[0] = 0; out[1] = 1; out[2] = who.round; out[3] = 0; return out }
    if (askew > 0.7) { steer = -who.round; gas = c.speed < 6 ? 1 : 0; brake = c.speed > 7 ? 0.5 : 0 }
  } else if (askew > 1.25) { steer = rel > 0 ? 1 : -1; gas = 0; brake = 0.6 }
  out[0] = brake > 0.05 ? 0 : gas; out[1] = brake; out[2] = steer; out[3] = extra; return out
}
