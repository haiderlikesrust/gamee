import { bikePilot, bikePlan, clamp } from '@ploot/engine'
import { STEP } from './tune.js'

// The computers. They lean the same bike as everybody: drive() only writes gas, brake and turn, and turn is the lean itself.
// One plan for a lap says how fast every metre can be ridden. Braking begins where the plan says, not where the bend is seen.

/** Room for a bike, middle to middle, and from the middle to the edge of the asphalt. */
const ROOM = 1.35, EDGE = 0.75
/** How much of what the bike can do the plan of a lap asks for. The computers ride a share of that. */
const NERVE = 0.96

/** speed: m/s for every sample of the course on the best line, most: the highest of them. time: seconds for a flying lap. */
export function plan(course, _kind, t) { const p = bikePlan(course, { nerve: NERVE, tune: t.ride, line: course.line ?? undefined }); p.most = p.speed.reduce((a, b) => Math.max(a, b), 0); return p }

/** Five ways to ride. line: metres to the side of the best line, nerve: 0 keeps far away and brakes early, 1 goes for it, faults: how many a lap. */
const WAYS = [{ line: 0, nerve: 0.55, faults: 0.5 }, { line: 0.3, nerve: 0.9, faults: 1.3 }, { line: -0.3, nerve: 0.3, faults: 0.35 }, { line: 0.15, nerve: 0.75, faults: 0.8 }, { line: -0.15, nerve: 0.5, faults: 0.9 }]
/** Always the same number of draws, so that every screen is at the same place of its chance. at: metres since the start, size 0 to 1. */
export function character(rng, way, skill, length, laps = 8) {
  const w = WAYS[way % WAYS.length], slips = []
  for (let k = 0; k < laps * 2; k++) { const u = rng.next(), at = ((k + rng.next()) / 2) * length, size = 0.35 + 0.65 * rng.next(); if (u < (w.faults / 2) * clamp((1.02 - skill) * 9, 0.15, 1.6) && at > 250) slips.push({ at, size }) }
  return { skill, line: w.line, nerve: w.nerve, slips, dodge: 0, rate: 0, lost: 0, over: null, hand: 1, hands: { mode: 'aim', gas: 0, brake: 0, turn: 0 } }
}

/** out: [gas, brake, turn, extra]. who: what character() gave, it also remembers here what it is doing. others: all craft, itself may be among them. */
export function drive(c, p, who, others, out) {
  const { course: road, spot: o, ride: m } = c, n = road.count, h = road.step, line = p.line, V = Math.max(0, c.speed)
  out[0] = out[1] = out[2] = out[3] = 0; if (!m || c.fall) return out
  const i = Math.round((o.s + 5 + V * 0.42) / h) % n, half = road.half(o.s + 5 + V * 0.42) - EDGE, skill = who.skill

  // A fault, drawn before the race: too fast into it, and carried out.
  let wrong = 0; const s = c.way; for (const e of who.slips) if (s > e.at && s < e.at + 130) wrong = e.size * Math.sin(((s - e.at) / 130) * Math.PI)

  // Where the others leave room. Who is beside me keeps his side; who is ahead and slower is passed on the wider one.
  let lo = -half, hi = half, limit = 999; const mine = line[i] + who.line, now = o.side
  for (const e of others) {
    if (e === c || e.ghost > 0.4 || e.dead) continue
    let far = e.spot.s - o.s; if (far > road.length / 2) far -= road.length; else if (far < -road.length / 2) far += road.length
    if (far < -2.6 || far > Math.max(8, V * 1.2)) continue
    const side = e.spot.side, closing = V - e.speed
    if (Math.abs(far) < 2.6) { if (now > side) lo = Math.max(lo, side + ROOM); else hi = Math.min(hi, side - ROOM); continue }
    if (far < 0) continue
    const soon = far - 2.5 < closing * (1.6 + who.nerve) + 2 + who.nerve * 3
    if (!soon) { if (Math.abs(now - side) < 1.1) limit = Math.min(limit, Math.max(5, e.speed + (far - 3) * 0.7)); continue }
    // Which side: stay with the choice, or take the one with more road.
    if (who.over !== e) { const l = half - side - ROOM, r = side - ROOM + half; who.over = e; who.hand = l + (now - side) * 0.4 > r - (now - side) * 0.4 ? 1 : -1; if (l < 0 && r > 0) who.hand = -1; else if (r < 0 && l > 0) who.hand = 1 }
    if (who.hand > 0) lo = Math.max(lo, side + ROOM); else hi = Math.min(hi, side - ROOM)
    if (Math.abs(now - side) < ROOM - 0.35) limit = Math.min(limit, Math.max(far > 3 ? 4 : 1.5, e.speed + Math.max(-4, (far - 3.2) * 0.8)))
  }
  if (lo > hi) { const q = Math.abs(lo - now) < Math.abs(hi - now) ? lo : hi; lo = hi = clamp(q, -half, half); limit = Math.min(limit, Math.max(V - 2, 7)) }
  // In a deep lean there is little left for another line, so he changes it slowly there.
  const lane = clamp(mine + wrong * Math.sign(line[i] || 1) * -1.1, lo, hi), swing = (2 + 1.4 * who.nerve) * (1 - 0.6 * clamp(Math.abs(m.lean) / 0.9)), rate = clamp((lane - mine - who.dodge) * 1.4, -swing, swing)
  who.rate += clamp(rate - who.rate, -5 * STEP, 5 * STEP); who.dodge = clamp(who.dodge + who.rate * STEP, -half - 0.2 - mine, half + 0.2 - mine)

  // The way round: the pilot of the engine leans it along the plan, moved to where there is room. Away from the line the bends are tighter.
  const k = who.hands, aside = who.line + who.dodge, tight = 1 - 0.022 * clamp(Math.abs(aside) - 0.5, 0, 3); bikePilot(m, p, k, { skill: skill * tight * (1 + 0.03 * wrong), aside })
  let gas = k.gas, brake = k.brake; if (V > limit) { gas = 0; brake = Math.max(brake, V > limit + 0.6 ? clamp((V - limit) * 0.3) : 0) }

  // It stands the wrong way round, or against something: it is put back like everybody.
  const rel = Math.abs(Math.atan2(Math.sin(m.yaw - o.yaw), Math.cos(m.yaw - o.yaw))); who.lost = c.enabled && (rel > 1.2 || V < 1.5) ? who.lost + STEP : 0; if (who.lost > 3 && c.mine) { who.lost = 0; c.back() }
  out[0] = gas; out[1] = brake; out[2] = k.turn; return out
}
