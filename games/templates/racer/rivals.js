import { angleDelta, clamp, lerp, Rng, THREE } from '@ploot/engine'

// The driver's brain. Rivals use it to race, the test bot and the lap of honour
// use it to steer the player's kart. It only ever sees throttle, turn and drift.

const AIM = new THREE.Vector3()

/** The line a good driver takes: hugs the inside of each bend. One value per metre of road. */
export function racingLine(track) {
  const { main } = track, room = track.half - 1.7, raw = new Float32Array(main.n), out = new Float32Array(main.n)
  for (let i = 0; i < main.n; i++) { let sum = 0; for (let j = -10; j <= 14; j++) sum += main.turn[main.at(i + j)]; raw[i] = clamp((sum / 25) * 170, -room, room) }
  for (let i = 0; i < main.n; i++) { let sum = 0; for (let j = -12; j <= 12; j++) sum += raw[main.at(i + j)]; out[i] = sum / 25 }
  return out
}

/** What one driver remembers. nerve is 0 to 1, lane shifts the line so karts do not queue. */
export const brain = (seed, nerve, lane = 0) => ({ rng: new Rng(seed * 977 + 5), nerve, lane, dodge: 0, cut: null, asked: -1, stuck: 0, hold: 0, item: 0 })

/** Decides throttle, turn and drift for one step. world: { line, karts, hazards } */
export function pilot(track, k, b, w, dt, out) {
  const { main } = track, st = k.on, pace = Math.max(6, k.pace)
  // Short cuts are chosen once per visit.
  for (const c of track.cuts) {
    const d = track.delta(st.s, c.start)
    if (d > 0 && d < 34 && b.asked !== c.id) { b.asked = c.id; b.cut = b.rng.chance(c.surface === 'dirt' ? (k.boosting > 0.5 || k.stage > 1 ? 0.6 : 0.06) : 0.25 + b.nerve * 0.3) ? c : null }
    if (b.cut === c && track.delta(c.end, st.s) > 0 && track.delta(c.end, st.s) < 60) { b.cut = null; b.asked = -1 }
    else if (b.asked === c.id && track.delta(c.end, st.s) > 10 && track.delta(c.end, st.s) < 60) b.asked = -1
  }
  const ahead = 6.5 + pace * 0.36
  let curve = 0, sum = 0
  if (st.cut) {
    const { path } = st.cut, at = st.b.s + ahead
    if (at < path.length) path.point(at, 0, AIM); else track.point(st.cut.end + (at - path.length), 0, AIM)
    curve = path.read(path.turn, Math.min(path.length, st.b.s + 8))
  } else {
    const at = main.wrap(st.s + ahead), i = main.at(Math.round(at / main.step)), want = b.cut ? track.delta(st.s, b.cut.start) : 99
    let side = w.line[i] * (0.75 + b.nerve * 0.25) + b.lane
    // Aim for pads and item boxes when they are close to the line anyway.
    for (const p of track.pads) { const d = track.delta(st.s, p.s); if (d > 2 && d < 42 && Math.abs(p.side - side) < 3 + b.nerve * 3) side = lerp(side, p.side, clamp((44 - d) / 20)) }
    if (!k.gadget) for (const r of track.rows) { const d = track.delta(st.s, r); if (d > 2 && d < 34) side = lerp(side, Math.round(clamp(side / 2.3, -2, 2)) * 2.3, 0.8) }
    // Go round slower karts and anything lying on the road.
    let push = 0
    for (const o of w.karts) { if (o === k) continue; const d = track.delta(st.s, o.on.s), gap = st.side - o.on.side; if (d > 0.5 && d < 5 + Math.max(0, k.pace - o.pace) * 1.2 && Math.abs(gap) < 2.3) push += (gap >= 0 ? 1 : -1) * (2.6 - Math.abs(gap)) }
    for (const h of w.hazards) { const d = track.delta(st.s, h.s), gap = st.side - h.side; if (d > 1 && d < 24 && Math.abs(gap) < 2.2 && b.nerve > 0.3) push += (gap >= 0 ? 1 : -1) * 3 }
    b.dodge = lerp(b.dodge, clamp(push, -4, 4), 1 - Math.exp(-6 * dt))
    side = clamp(side + b.dodge, -(track.half - 1.3), track.half - 1.3)
    if (want < 26 && want > -14) { const { path } = b.cut; path.point(clamp(ahead - want, 0, path.length), 0, AIM) } else track.point(at, side, AIM)
    for (let j = 2; j < 9; j++) { const c = main.turn[main.at(i - 8 + j * 3)]; sum += c; if (Math.abs(c) > Math.abs(curve)) curve = c }
  }
  const aim = Math.atan2(AIM.x - k.position.x, AIM.z - k.position.z), off = angleDelta(k.dir, aim)
  // Turn rate that brings the nose onto the aim point.
  const need = clamp((off * pace * 1.75) / ahead, -2.4, 2.4), steerMax = k.p.steer * (1.75 - 0.75 * clamp(pace / k.topSpeed))
  let turn = clamp(-need / steerMax, -1, 1), drift = false, throttle = 1
  if (k.drifting) {
    turn = clamp((-need / (k.p.drift * Math.min(1, 0.55 + 0.45 * (pace / k.topSpeed))) - 0.62 * k.drifting) / 0.5, -1, 1)
    const easing = need * -k.drifting < 0.2, long = k.driftFor > 1.7 + b.nerve
    drift = !(easing && k.driftFor > 0.3) && !(k.stage > 0 && long && Math.abs(curve) < 0.018) && need * -k.drifting > -0.25
  } else {
    drift = k.grounded && k.pace > k.topSpeed * 0.5 && !st.cut && Math.abs(need) > 0.5 && Math.abs(sum / 7) > 0.019 && Math.sign(need) === Math.sign(curve) && b.rng.chance(0.06 + b.nerve * 0.2)
    if (Math.abs(need) > steerMax * 1.25 && k.pace > k.topSpeed * 0.62) throttle = b.nerve > 0.5 ? 0.2 : -0.3
  }
  // Brake for what is coming: the tightest bend ahead sets how fast the kart may be here.
  const most = k.p.drift * (0.92 + b.nerve * 0.2), limit = (c, d) => Math.sqrt((most / Math.max(0.004, Math.abs(c) * 0.86)) ** 2 + 2 * 34 * d)
  let room = 99
  if (st.cut) { const { path } = st.cut; for (let d = 0; d < 36; d += 4) if (st.b.s + d < path.length) room = Math.min(room, limit(path.read(path.turn, st.b.s + d), d)) }
  else for (let d = 0; d < 36; d += 4) room = Math.min(room, limit(main.turn[main.at(st.i + d)], d))
  if (k.pace > room + 5) throttle = -1; else if (k.pace > room + 1) throttle = Math.min(throttle, 0)
  out.turn = turn; out.drift = drift; out.throttle = throttle
  return out
}

/** Seven rivals. Their pace leans a little toward the player, never by much more than params.rubberBand. */
export function createRivals(ctx, track, karts, player, w) {
  const { room } = ctx, band = room.together ? 0 : ctx.num('rubberBand'), level = ctx.num('rivalPace'), out = {}
  // With others every kart gets its driver on every screen: whoever leads the room drives for those who have left.
  const list = karts.filter((k) => room.together || k !== player)
  list.forEach((k, i) => { k.brain = brain(i + 1, clamp(k.racer.nerve + ctx.rng.range(-0.12, 0.12)), [-1.6, 1.4, 0.4, -0.6, 2.1, -2.2, 0.9, 0][i]); k.start = ctx.rng.range(0.02, 0.32) + (1 - k.racer.nerve) * 0.12 })
  return {
    list,
    update(dt, racing) {
      for (const k of list) {
        if (k === player || !room.mine(k)) continue
        if (!racing || k.start > 0) { k.start -= racing ? dt : 0; k.control(0, 0); continue }
        const gap = k.finished ? 0 : (player.total - k.total) / 90
        // Ahead of the player they ease off, behind they push. Both are capped, so passing one always counts. Easing off goes a little further, for first races.
        k.handicap = level * (0.95 + k.brain.nerve * 0.05) * (1 + clamp(gap, -1.4, 1) * band)
        pilot(track, k, k.brain, w, dt, out)
        k.control(out.throttle, out.turn, out.drift)
        k.brain.stuck = k.pace < 3 && k.spin <= 0 && !k.falling ? k.brain.stuck + dt : 0
        if (k.brain.stuck > 1.6) { k.brain.stuck = 0; k.put(k.on.s, 0) }
      }
    },
  }
}
