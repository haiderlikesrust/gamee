import { clamp, THREE } from '@ploot/engine'

// The bikes of the others. Fifteen times a second somebody tells where he is, and at 250 km/h that is one word every five metres.
// So his bike rides on a curve through those places, a tenth of a second in the past. When the next word is late it goes on
// along the course, and what was guessed wrong is given back so softly that neither its place nor its speed ever jumps.
// Springs, revs, the rider's body and the sound come out of the same physics as at home, and when he falls he rolls here by himself. One call after all race.add(), nothing in update.

/** Seconds that the others are shown in the past. */
export const LATE = 0.1
/** Seconds that a guess goes straight on with the turn it had. After that it follows the road, and after `sure` it gets slower. */
const AHEAD = 0.14, SURE = 3.2
/** How fast a wrong guess is given back, 1/s, and from which distance on it is a jump: somebody was put back on the course, or FAR after a silence. */
const SOFT = 9, JUMP = 9, FAR = 40
/** How fast a bike that lies on its side gets slower, m/s². */
const RUB = 4.3
const V3 = () => new THREE.Vector3(), Q4 = () => new THREE.Quaternion(), UP = V3().set(0, 1, 0), A = V3(), B = V3(), N = V3(), M = V3(), Q = Q4(), R = Q4()
const wrap = (d, l) => { d %= l; return d < -l / 2 ? d + l : d > l / 2 ? d - l : d }

/** The turn from b to a as an axis with its angle for a length, and back. */
const turnOf = (a, b, out) => { Q.copy(b).invert().premultiply(a); if (Q.w < 0) Q.set(-Q.x, -Q.y, -Q.z, -Q.w); const s = Math.hypot(Q.x, Q.y, Q.z), k = s < 1e-7 ? 2 : (2 * Math.atan2(s, Q.w)) / s; return out.set(Q.x * k, Q.y * k, Q.z * k) }
const turned = (v, q, out) => { const a = v.length(); return a < 1e-7 ? out.copy(q) : out.copy(q).premultiply(R.setFromAxisAngle(M.copy(v).multiplyScalar(1 / a), a)) }
/** What was wrong and how fast that changes, both back to nothing without ever swinging over. */
const settle = (x, v, dt, soft = SOFT) => { const e = Math.exp(-soft * dt); A.copy(v).addScaledVector(x, soft); x.addScaledVector(A, dt).multiplyScalar(e); v.addScaledVector(A, -soft * dt).multiplyScalar(e) }
/** Metres are given back with at most about three times the weight of the bike, so a big mistake takes longer. */
const PULL = 30, gentle = (x) => clamp(Math.sqrt(PULL / Math.max(0.01, x.length())), 1.1, SOFT)

/** Everything the wire says about a bike, at one moment. */
const take = (c, t) => ({ t, p: c.position.clone(), v: c.velocity.clone(), q: c.q.clone().normalize(), w: c.w.clone(), throttle: c.throttle, turn: c.turn, steer: c.steer, brake: c.brake, extra: c.extra, gear: c.gear, body: c.body, lap: c.lap, gate: c.gate, flags: c.flags, fall: c.fall })
const place = (c, s) => { c.position.copy(s.p); c.velocity.copy(s.v); c.q.copy(s.q); c.w.copy(s.w) }
const hands = (c, s) => { c.throttle = s.throttle; c.turn = s.turn; c.brake = s.brake; c.extra = s.extra; c.body = s.body; c.lap = s.lap; c.gate = s.gate; c.flags = s.flags; c.fall = s.fall }
/** Only what a bike can say: no lap of a thousand and no gear of a million. */
const tidy = (s, laps, gates) => { s.lap = clamp(Math.round(s.lap) || 0, 0, laps); s.gate = clamp(Math.round(s.gate) || 0, 0, gates - 1); s.gear = clamp(Math.round(s.gear) || 1, 1, 6); s.body = clamp(s.body || 0, 0, 1); s.fall = clamp(Math.round(s.fall) || 0, 0, 3); return s }
const sound = (s) => { const n = s.p.lengthSq() + s.v.lengthSq() + s.q.lengthSq() + s.w.lengthSq(); return n - n === 0 }

/**
 * Call it in startRun after the last race.add(). Alone it does nothing. The bikes that this screen drives, the own one and as host the computers, are left
 * as they are. Everybody else is a follower, and becomes a driver at the moment when his seat falls to this screen.
 */
export function createNet(ctx, race) {
  const { room } = ctx, course = race.course, all = []
  if (!room.together) return { followers: all }
  for (const e of race.cars) if (!e.me) all.push(follower(ctx, race, e))

  // Whoever is still on his way when time is up has the place where his own screen saw him. Else two in the same bend would each be in front of the other.
  race.on('over', () => { for (const e of race.cars) if (!e.time && room.mine(e.seat)) room.send('stood', e.way, { as: e.seat, now: true }) })
  room.on('stood', (way, seat) => { const e = race.cars.find((x) => x.seat === seat); if (e && !e.time && (race.over || (race.left !== null && race.left < 1.5)) && Number.isFinite(way) && way < race.laps * course.length && Math.abs(way - e.way) < 200) Object.defineProperty(e, 'way', { get: () => way, set() {}, configurable: true }) })
  return { followers: all }
}

function follower(ctx, race, e) {
  const { room, time } = ctx, c = e.craft, road = race.course, own = Object.getPrototypeOf(c), list = [], L = road.length
  /** What is wrong now: place, its speed, turn, its speed. */
  const off = V3(), offV = V3(), bent = V3(), bentV = V3(), spot = { i: -1 }, spare = { i: -1 }
  const curve = () => ({ p: V3(), v: V3(), d: V3(), q: Q4(), w: V3(), steer: 0 }), now = curve(), next = curve()
  let last = null, at = -1, drives = room.mine(e.seat), behind = 0, heading = c.yaw
  const net = { entry: e, craft: c, /** Metres and seconds, for tests: the last correction, and how old the newest word is. */ wrong: 0, age: 0, jumps: 0 }

  /** Where it was at the moment t, as far as anybody here knows. d: how fast this curve moves, v: how fast the bike drives. */
  function look(t, o) {
    let k = list.length - 1; while (k > 0 && list[k].t > t) k--
    const a = list[k], b = list[k + 1], dt = t - a.t
    if (b && dt >= 0) {
      const T = b.t - a.t, u = dt / T, u2 = u * u, u3 = u2 * u, h = 3 * u2 - 2 * u3, m = (u3 - 2 * u2 + u) * T, n = (u3 - u2) * T, dh = (6 * u - 6 * u2) / T, dm = 3 * u2 - 4 * u + 1, dn = 3 * u2 - 2 * u
      A.copy(b.p).sub(a.p); o.p.copy(a.p).addScaledVector(A, h).addScaledVector(a.v, m).addScaledVector(b.v, n); o.d.copy(A).multiplyScalar(dh).addScaledVector(a.v, dm).addScaledVector(b.v, dn)
      turnOf(b.q, a.q, B); A.copy(B).multiplyScalar(h).addScaledVector(a.w, m).addScaledVector(b.w, n); turned(A, a.q, o.q)
      o.v.copy(a.v).lerp(b.v, u); o.w.copy(a.w).lerp(b.w, u); o.steer = a.steer + (b.steer - a.steer) * u; return o
    }
    o.steer = a.steer
    if (dt <= 0) { o.p.copy(a.p).addScaledVector(a.v, dt); o.d.copy(a.v); o.v.copy(a.v); o.w.copy(a.w); turned(A.copy(a.w).multiplyScalar(dt), a.q, o.q); return o }
    return guess(a, list[k - 1], dt, o)
  }
  /** As fast as the road allows there: who comes to a bend will brake, also when his word is late. */
  const allowed = (s) => { const l = race.plan?.speed, n = l?.length; if (!n) return Infinity; const x = ((((s % L) + L) % L) / L) * n, i = Math.floor(x) % n; return l[i] + (l[(i + 1) % n] - l[i]) * (x - Math.floor(x)) }
  /** How far he gets in t seconds and how fast he is then: he gains what he was gaining, less and less, and brakes for the bends. */
  function pace(s, v, pull, t) {
    const over = Math.max(1, v / Math.max(1, allowed(s))); let far = 0
    for (let at = 0; at < t - 1e-6; at += 0.1) { const h = Math.min(0.1, t - at), was = v; v = Math.max(v - 15 * h, Math.min(v + Math.max(0, pull) * Math.exp(-at / 2.5) * h, allowed(s + far + v * h) * over)); far += (was + v) * 0.5 * h }
    return [far, v]
  }
  /** He lies on the road: no turn and no bend moves him any more. He slides straight on, slower and slower, and never through the rail. */
  function slide(a, t, o) {
    const v0 = Math.hypot(a.v.x, a.v.z), v = Math.max(0, v0 - RUB * t), k = v0 > 0.01 ? (v0 + v) * 0.5 * (v > 0 ? t : v0 / RUB) / v0 : 0; o.p.copy(a.p).addScaledVector(a.v, k); o.v.copy(a.v).multiplyScalar(v0 > 0.01 ? v / v0 : 0); o.w.copy(a.w)
    spare.i = c.spot.i; road.at(a.p.x, a.p.z, spare); const high = a.p.y - spare.y, half = Math.max(road.half(spare.s), Math.abs(spare.side)); spot.i = spare.i; road.at(o.p.x, o.p.z, spot)
    if (Math.abs(spot.side) > half) { const s = spot.s; road.point(s, Math.sign(spot.side) * half, o.p); road.at(o.p.x, o.p.z, spot) }
    o.p.y = spot.y + high; o.d.copy(o.v); turned(A.copy(a.w).multiplyScalar((1 - Math.exp(-1.2 * t)) / 1.2), a.q, o.q); return o
  }
  /** Later than the last word: with its turn and its brakes for a moment, then along the course. */
  function guess(a, before, t, o) {
    if (a.fall) return slide(a, t, o)
    const v0 = Math.hypot(a.v.x, a.v.z), gone = before ? a.t - before.t : 0, pull = gone > 0.02 && gone < 0.3 && v0 > 1 ? clamp((v0 - Math.hypot(before.v.x, before.v.z)) / gone, -16, 9) : 0
    const s = Math.min(t, AHEAD), way = v0 > 0.5 ? Math.atan2(a.v.x, a.v.z) : Math.atan2(2 * (a.q.x * a.q.z + a.q.w * a.q.y), 1 - 2 * (a.q.x * a.q.x + a.q.y * a.q.y)), rate = v0 > 3 ? a.w.y : 0
    // Two halves with the turn in the middle of each: exact enough for a tenth of a second.
    let v = Math.max(0, v0 + pull * s), x = a.p.x, z = a.p.z, yaw = way + rate * s; for (const m of [0.25, 0.75]) { const u = Math.max(0, v0 + pull * s * m), y = way + rate * s * m; x += Math.sin(y) * u * s * 0.5; z += Math.cos(y) * u * s * 0.5 }
    let spin = rate * s, rest = t - s
    spare.i = c.spot.i; road.at(a.p.x, a.p.z, spare); const high = a.p.y - spare.y, nx = spare.nx, ny = spare.ny, nz = spare.nz; spot.i = spare.i; road.at(x, z, spot)
    if (rest > 0 && v > 0.5) {
      const rel = wrap(yaw - spot.yaw, 2 * Math.PI)
      if (Math.abs(rel) < 0.8) {
        const more = Math.min(rest, SURE), slow = rest - more, [run, v1] = pace(spot.s, v, pull, more)
        const far = run * Math.cos(rel) + v1 * Math.cos(rel) * ((1 - Math.exp(-1.5 * slow)) / 1.5), half = road.half(spot.s), side = clamp(spot.side + v * Math.sin(rel) * (1 - Math.exp(-3 * rest)) / 3, Math.min(spot.side, -half), Math.max(spot.side, half)), to = (((spot.s + far / Math.max(0.5, 1 - spot.bend * spot.side)) % L) + L) % L, was = spot.yaw
        road.point(to, side, A); x = A.x; z = A.z; spot.i = -1; road.at(x, z, spot); const bend = wrap(spot.yaw - was, 2 * Math.PI) - rel * (1 - Math.exp(-3 * rest)); yaw += bend; spin += bend; v = v1 * Math.exp(-1.5 * slow)
      } else { v *= Math.exp(-2 * rest); x += Math.sin(yaw) * v * rest; z += Math.cos(yaw) * v * rest; road.at(x, z, spot) }
    }
    o.p.set(x, spot.y + high, z); o.v.set(Math.sin(yaw) * v, 0, Math.cos(yaw) * v); o.v.y = -(o.v.x * spot.nx + o.v.z * spot.nz) / spot.ny; o.d.copy(o.v); o.w.set(0, v > 0.5 ? (t > AHEAD ? v * spot.bend : rate) : 0, 0)
    // Its nodding dies out, and it leans with the ground.
    A.set(a.w.x, 0, a.w.z).multiplyScalar(0.06 * (1 - Math.exp(-t / 0.06))); turned(A, a.q, o.q); o.q.premultiply(R.setFromAxisAngle(UP, spin))
    A.set(nx, ny, nz).applyAxisAngle(UP, spin); o.q.premultiply(R.setFromUnitVectors(A, N.set(spot.nx, spot.ny, spot.nz))); return o
  }
  let heard = time.now, burst = -9
  const keep = () => { last = take(c, at); last.yaw = c.yaw; last.speed = c.speed }
  const back = () => { place(c, last); hands(c, last); c.steer = last.steer; c.gear = last.gear; c.yaw = last.yaw; c.speed = last.speed }
  const ahead = (o, y) => (o.v.x * o.v.x + o.v.z * o.v.z > 9 ? Math.atan2(o.v.x, o.v.z) : y)
  const calm = () => { off.set(0, 0, 0); offV.set(0, 0, 0); bent.set(0, 0, 0); bentV.set(0, 0, 0) }
  /** The curve has changed. What was seen until now goes over into it: `now` is where it was seen, without what was wrong before. */
  function join(seen, quiet = 0, up = false) {
    look(at, next); heading = ahead(next, heading); A.copy(seen.p).sub(next.p); net.wrong = A.length()
    if (up || net.wrong > (quiet > 0.5 ? FAR : JUMP + 0.06 * next.v.length())) { calm(); net.jumps++; return false }
    off.add(A); // A fall is sudden: the speed he had before must not carry him on along the road.
    if (list.at(-1).fall) offV.set(0, 0, 0); else offV.add(A.copy(seen.d).sub(next.d)); turnOf(seen.q, next.q, A); bent.add(A); bentV.add(A.copy(seen.w).sub(next.w)); if (bent.length() > 1) { bent.set(0, 0, 0); bentV.set(0, 0, 0) } return true
  }

  /** The engine has written the newest word into the bike. It is put aside, and the bike stands again where it is seen. */
  c.placed = (_ago = 0, when = time.now) => {
    // How long nothing was heard of him, or this window stood still: so long he has driven unseen (race.js).
    if (time.now - heard > 0.4) c.hush = (c.hush ?? 0) + time.now - heard
    // After a hole in the line many words come at once. They are close to each other, but the silence was long: all of them count as that.
    if (time.now - heard > 0.3) burst = time.now; heard = time.now
    if (drives || !last) { own.placed.call(c, _ago, when); if (drives) return; keep() }
    const s = tidy(take(c, when), race.laps, road.gates.length), end = list.at(-1); back()
    if (!sound(s) || (end && s.t <= end.t + 1e-4)) return
    if (at < 0) at = time.now - LATE
    if (!end) { list.push(s); now.p.copy(c.position); now.d.copy(c.velocity); now.q.copy(c.q); now.w.copy(c.w); join(now); return }
    look(at, now)
    // Put back on the course, or a break in his line: he does not slide there.
    // After a fall he always stands somewhere else, often only six metres away: that is never a way he rode.
    const up = end.fall > 0 && !s.fall
    if (up || end.p.distanceTo(s.p) > 4 + 1.6 * Math.max(end.v.length(), s.v.length()) * (s.t - end.t)) list.length = 0
    const quiet = s.t - end.t, one = list.length > 0; list.push(s); if (list.length > 12) list.shift()
    join(now, one ? (time.now - burst < 0.5 ? Math.max(quiet, 0.6) : quiet) : 0, up)
  }

  c.step = (dt) => {
    // The engine runs the steps since the word was sent. Here the curve does that.
    if (room.quiet && !drives) return
    const mine = room.mine(e.seat); if (mine !== drives) { drives = mine; if (mine) wheel(); else leave() }
    c.late = drives ? 0 : LATE
    if (drives) {
      own.step.call(c, dt)
      // The tenth of a second that it was behind comes back within a second: nobody sees a bike that is a tenth faster for so long.
      if (behind > 0) { const m = Math.min(behind, Math.abs(c.speed) * 0.1 * dt); behind = c.speed > 1 ? behind - m : 0; c.position.addScaledVector(c.forward, m); c.pose() }
      return
    }
    if (!list.length) { own.step.call(c, dt); keep(); return }
    at = Math.max(at, time.now - LATE); net.age = time.now - list.at(-1).t
    let k = list.length - 1; while (k > 0 && list[k].t > at) k--
    hands(c, list[k]); c.clock += dt; c.ghost = Math.max(0, c.ghost - dt)
    // The physics of one step, only for springs, revs and his body. Then the bike goes where it belongs. Whether he lies there his own screen says, before and after.
    const { fall } = list[k]; c.agree(fall); c.move(dt); c.agree(fall); const y = heading; look(at, now); heading = ahead(now, y)
    // What is missing lies along the course, so it turns with him.
    Q.setFromAxisAngle(UP, clamp(wrap(heading - y, 2 * Math.PI), -0.05, 0.05)); off.applyQuaternion(Q); offV.applyQuaternion(Q)
    settle(off, offV, dt, gentle(off)); settle(bent, bentV, dt)
    place(c, now); c.steer = now.steer; c.position.add(off); c.velocity.add(offV); turned(bent, now.q, c.q); c.q.normalize()
    if (!sound({ p: c.position, v: c.velocity, q: c.q, w: c.w })) { calm(); place(c, list.at(-1)) }
    road.at(c.position.x, c.position.z, c.spot); c.face(); c.shown(); c.pose(); keep()
    while (list.length > 2 && list[1].t < at - 0.3) list.shift()
  }

  /** It is driven here from now on. */
  function wheel() {
    if (!list.length) return
    const G = road.gates.length, gap = L / G, d = wrap(c.spot.s - (c.lap * G + c.gate) * gap, L); if (d >= gap && d < gap + 60) e.was = Math.min(e.was, gap - 0.001) // a gate that it passed in the very moment
    behind = Math.max(0, c.speed) * LATE; list.length = 0; calm()
  }
  /** Somebody else drives it again: its own word from now goes on until his first one comes. */
  function leave() { at = time.now - LATE; list.length = 0; const s = take(c, time.now); list.push(s); now.p.copy(c.position); now.d.copy(c.velocity); now.q.copy(c.q); now.w.copy(c.w); join(now); keep() }
  return net
}
