import { angleDelta, clamp, damp, dampAngle, Rng, THREE } from '@ploot/engine'
import { createCourse } from './course.js'
import { createPieces } from './pieces.js'
import { explorerBody, wing } from './player.js'

// The others in a match: how they look, and how a computer finds its way over the islands. The engine says where they are.

const then = new THREE.Vector3(), now = new THREE.Vector3(), ray = new THREE.Vector3(), off = new THREE.Vector3()
/** What the hands of an explorer say to the other screens. The engine carries these numbers, see room.hands. 1 is how everybody starts. */
export const POSE = { glide: 0, run: 1, dash: 2, cheer: 3 }

// ---- Figures -------------------------------------------------------------------

/** Whether somebody at this place stands between the camera and the one it follows. near: metres beside that line. */
function covers(at, { position: eye }, own, near) {
  ray.copy(own).sub(eye); ray.y += 1; off.copy(at).sub(eye); off.y += 1
  const far = ray.length(), along = off.dot(ray.divideScalar(far || 1))
  return along > 0 && along < far - 0.9 && off.addScaledVector(ray, -along).length() < near
}

/** An explorer in the colour of his seat. course: of this screen, or null as long as there is none. */
export function figure(ctx, seat, course) {
  const { body, trim, main } = explorerBody(ctx, seat), sail = wing(trim, main), o = body.object, real = body.update.bind(body), free = body.dispose.bind(body), told = []
  let facing = null, size = 0, flips = null, pose = POSE.run, down = 0, away = false
  sail.position.set(0, 2.12, 0.1); sail.visible = false; o.add(sail)
  function act(next) {
    if (flips !== null && next.acts !== flips) body.play('flip')
    flips = next.acts
    if (next.raise === pose) return
    if (pose === POSE.glide || pose === POSE.cheer) body.stop()
    pose = next.raise
    if (pose === POSE.glide) body.play('glide'); else if (pose === POSE.dash) { body.play('dash', { seconds: 0.3 }); ctx.fx.dust(o.position, 1.2, '#ffffff') } else if (pose === POSE.cheer) body.play('cheer')
  }
  body.update = (dt) => {
    const p = seat.player
    if (!p?.pose || !(dt > 0)) return real(dt)
    // He is shown where he was a moment ago, so his moves wait for that moment as well.
    const { time, room, camera } = ctx, late = room.mine(seat) ? 0 : room.lateOf(seat), last = told.at(-1)
    if (!last || last.raise !== p.pose.raise || last.acts !== p.pose.acts) told.push({ t: time.now + late, raise: p.pose.raise, acts: p.pose.acts })
    while (told.length > 1 && told[1].t <= time.now) told.shift()
    if (told[0].t <= time.now) act(told[0])
    const v = p.velocity, fast = Math.hypot(v.x, v.z)
    if (facing === null) facing = p.yaw
    if (fast > 0.7) facing = dampAngle(facing, Math.atan2(v.x, v.z), 12, dt)
    o.rotation.y = facing; body.grounded = p.grounded; body.rise = v.y
    size = damp(size, pose === POSE.glide && !p.dead ? 1 : 0, 16, dt); sail.visible = size > 0.05; sail.scale.set(size, size, 0.4 + size * 0.6)
    down = p.dead ? down + dt : 0
    // A raft has gone on since then. Whoever stands on it goes on with it.
    if (p.grounded && late > 0) for (const q of course()?.list ?? []) {
      if (!q.predict || Math.abs(q.z - p.position.z) > 12) continue
      q.predict(-late, then)
      if (Math.abs(then.y - p.position.y) < 0.6 && Math.hypot(then.x - p.position.x, then.z - p.position.z) < q.r + 0.4) { o.position.add(q.predict(0, now).sub(then)); break }
    }
    // Where this screen has no islands nobody can stand. Whoever runs right behind the own figure would hide it and the next jump.
    const all = course()?.list, first = all?.[0], end = all?.at(-1)
    const own = room.watched?.player ?? ctx.player
    away = !!own && own !== p && covers(o.position, camera, own.position, away ? 1.3 : 1)
    o.visible = !!first && p.position.z > first.z - 9 && p.position.z < end.z + 9 && !away && o.position.distanceToSquared(camera.position) > 6.5 && down < 2.5
    real(dt)
  }
  body.dispose = () => { sail.traverse((m) => m.geometry?.dispose()); free() }
  return body
}

/** Everybody has a place of his own behind the gate, or all would stand in one another. */
export function podium(p, seat) {
  const { x, z, turn } = p.gate, side = ((seat.n % 4) - 1.5) * 1.15, on = 1.5 + Math.floor(seat.n / 4) % 2 * 1.1
  return { x: x + Math.sin(turn) * on + Math.cos(turn) * side, z: z + Math.cos(turn) * on - Math.sin(turn) * side }
}

// ---- The way, without a picture ---------------------------------------------------

/** The same course as on the screen, laid from the same dice and without drawing anything: whoever leads the room moves computers that are far away. */
export function plainCourse(ctx, seed, metres) {
  const none = () => {}, spot = { copy: () => ({ setY: none }), set: none }, copy = () => ({ turn: 0, roll: 0, set: none, show: none, grow: none, touch: none, free: none }), shape = () => ({ pos: { x: 0, y: 0, z: 0 }, velocity: spot, move: none, remove: none })
  const still = {
    num: ctx.num, time: ctx.time, room: ctx.room, theme: ctx.theme, player: null, bot: { active: true }, scene: { add: none }, fx: {}, audio: {}, moment: none,
    physics: { add: shape }, signs: { board: () => ({ object: { position: spot, rotation: {} } }) },
  }
  const stock = { take: copy }, course = createCourse(still, stock, createPieces(still, stock, ctx.theme), { add: none, leave: none, clear: none, seed: none })
  course.begin(seed, 60, metres)
  return course
}
/** Lays it that far, and keeps all of it. */
function laid(course, order) { while (!course.end && !course.get(order)) course.more(); return course.get(order) }

// ---- Computers ----------------------------------------------------------------------

/**
 * Moves one computer from island to island, in jumps that a person could do as well, with pauses and mistakes. It knows the
 * course instead of feeling it, so it costs next to nothing, and another browser can go on with it from the place where it is.
 *   way()               the plain course
 *   rules.skill(seat)   0 to 1, how fast it runs. rules.slips(seat) how often it jumps too short, 0 to 1
 *   rules.on(me, piece) on every new piece, rules.fell(me) after a fall, rules.step(me, dt) after every step
 */
export function mind(ctx, me, way, rules) {
  const { seat, position: p, velocity: v } = me, from = new THREE.Vector3(), to = new THREE.Vector3(), was = new THREE.Vector3()
  /** The piece it stands on, or left last, and the one it flies to. */
  let here = null, aim = null, rng = null, state = 'run', t = 0, long = 1, high = 0, up = 0, miss = false, flip = 0, wait = 0, hop = 0, bend = 0, reached = -1
  const pace = () => way().moves.run * (0.67 + rules.skill(seat) * 0.25) * me.speedScale, after = (q) => laid(way(), q.order + 1)

  /** Where a leap to this piece ends when it takes s seconds. */
  function landing(q, s) {
    if (q.predict) return q.predict(s, to)
    // Nobody runs to the middle of a big island first.
    const near = q.kind === 'isle' ? q.r * 0.5 : 0, d = Math.hypot(q.x - p.x, q.z - p.z) || 1
    return to.set(q.x - ((q.x - p.x) / d) * near, q.kind === 'draft' ? q.y - 0.4 : q.y, q.z - ((q.z - p.z) / d) * near)
  }
  /** power: thrown up by a flower at this speed. */
  function leap(q, power = 0) {
    const m = way().moves, g = m.gravity
    aim = q; from.copy(p); landing(q, 0.6); up = to.y - p.y
    // As long as it takes to run that far, and never shorter than the way up takes.
    long = power ? (power + Math.sqrt(Math.max(1, power * power - 2 * g * up))) / g : Math.max(0.42, Math.hypot(to.x - p.x, to.z - p.z) / (pace() * 0.98), Math.sqrt((2 * Math.max(0, up)) / g) * 1.35)
    landing(q, long); up = to.y - p.y; high = up / long + (g * long) / 2
    state = 'air'; t = 0; flip = !power && (high > m.jump * 1.02 || long > 0.95) ? long * 0.42 : 0
    miss = !power && q.kind !== 'ledge' && q.kind !== 'cliff' && rng.chance(rules.slips(seat))
    if (power) turns()
  }
  const turns = () => { me.pose.acts = (me.pose.acts + 1) & 7 }
  function arrive(q) {
    here = q; state = q.kind === 'draft' ? 'rise' : 'run'; hop = 0; bend = rng.range(-0.3, 0.3)
    if (q.order > reached) { reached = q.order; rules.on?.(me, q) }
    if (q.kind === 'bloom') leap(after(q), q.power); else if (q.kind === 'isle') wait = rng.chance(0.35) ? rng.range(0.1, 0.6) * (1.2 - rules.skill(seat)) : 0
  }
  /** Finds out where it is: at the start, and after another browser has led it. */
  function find() {
    const course = way()
    while (!course.end && course.list.at(-1).z < p.z + 40) course.more()
    here = course.list.findLast((q) => q.kind === 'isle' && q.z <= p.z + q.r) ?? course.list[0]
    reached = here.order; state = 'run'
    const d = Math.hypot(here.x - p.x, here.z - p.z)
    if (d <= here.r && Math.abs(p.y - here.y) < 1) p.y = here.y; else if (d < 16) { leap(here); miss = false } else p.set(here.x, here.y, here.z)
  }
  function fall() {
    here = way().list.findLast((q) => q.kind === 'isle' && q.order <= here.order) ?? way().list[0]
    p.set(here.x, here.y, here.z); state = 'run'; wait = rng.range(0.25, 0.7); miss = false
    rules.fell?.(me)
  }
  /** Runs toward a point. true: it is there. */
  function runs(x, z, dt) {
    const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz), s = pace() * dt
    if (d <= Math.max(0.25, s)) return true
    p.x += (dx / d) * s; p.z += (dz / d) * s
    return false
  }

  function walk(dt) {
    const q = here, next = q === way().end ? null : after(q)
    if (q.predict) { q.predict(-dt, then); q.predict(0, now); p.x += now.x - then.x; p.z += now.z - then.z; p.y = now.y } else { now.set(q.x, q.y, q.z); p.y = q.y }
    if (!next) { me.pose.raise = POSE.cheer; if (q.gate) { const a = podium(q, seat); if (runs(a.x, a.z, dt)) me.yaw += angleDelta(me.yaw, q.gate.turn + Math.PI) * 0.08 } return }
    if (wait > 0) { wait -= dt; return }
    if (next.kind === 'bridge') return over(next, dt)
    landing(next, 0.6)
    const dx = to.x - now.x, dz = to.z - now.z, d = Math.hypot(dx, dz) || 1, r = Math.min(q.kind === 'isle' || q.kind === 'cliff' ? q.r * 0.82 : q.r * 0.5, Math.max(0, d - 1.5)), side = q.kind === 'isle' ? bend * q.r * 0.5 : 0
    if (!runs(now.x + (dx * r - dz * side) / d, now.z + (dz * r + dx * side) / d, dt)) return
    // Off a raft at the end of its way, onto a raft when it comes by.
    if (q.predict && now.distanceTo(then.copy(q.exit)) > 1.8) return
    if (next.predict) { const e = next.entry; next.predict(Math.max(0.42, Math.hypot(e.x - p.x, e.z - p.z) / pace()), to); if (Math.hypot(to.x - e.x, to.y - e.y, to.z - e.z) > 2) return }
    leap(next)
  }
  /** Straight over a bridge, with a hop at every saw. */
  function over(q, dt) {
    const sn = Math.sin(q.turn), cs = Math.cos(q.turn), half = q.length / 2, along = (p.x - q.x) * sn + (p.z - q.z) * cs
    if (along < -half - 0.4 && here.kind === 'isle') { runs(q.x - sn * half, q.z - cs * half, dt); return }
    if (hop <= 0 && q.saws.some((s, i) => { const a = q.length * ((i + 1) / (q.saws.length + 1)) - half - along; return a > 0 && a < 1.7 })) hop = 0.62
    const there = runs(q.x + sn * (half + 0.6), q.z + cs * (half + 0.6), dt), k = clamp((hop -= dt) / 0.62)
    p.y = q.y + 4 * k * (1 - k) * 1.15
    if (there) { here = q; arrive(after(q)); p.y = here.y }
  }
  function fly(dt) {
    const g = way().moves.gravity
    t += dt
    const s = miss ? t : Math.min(t, long), k = Math.min(1, t / long), far = k * (miss ? 0.62 : 1)
    if (aim.predict && !miss) landing(aim, long - s)
    p.x = from.x + (to.x - from.x) * far; p.z = from.z + (to.z - from.z) * far; p.y = from.y + high * s - (g * s * s) / 2 + (miss ? 0 : (to.y - from.y - up) * k)
    if (flip && t > flip) { flip = 0; turns() }
    me.pose.raise = long > 1.1 && k > 0.45 && !miss ? POSE.glide : POSE.run
    if (miss) { if (p.y < Math.min(from.y, to.y) - 6.5) fall() } else if (k >= 1) { p.copy(to); arrive(aim) }
  }

  return {
    step(dt) {
      if (!way()) return
      rng ??= new Rng(seat.n * 7919 + ctx.room.match * 31 + 13)
      if (!here) find()
      was.copy(p); if (me.pose.raise !== POSE.cheer) me.pose.raise = POSE.run
      if (state === 'air') fly(dt)
      else if (state === 'rise') { p.y = Math.min(here.exit.y, p.y + ctx.num('updraftSpeed') * 0.92 * dt); if (p.y >= here.exit.y) leap(after(here)) }
      else walk(dt)
      if (p.distanceTo(was) < 3) v.subVectors(p, was).divideScalar(dt); else v.set(0, 0, 0)
      me.grounded = state === 'run' && hop <= 0
      if (Math.hypot(v.x, v.z) > 0.5) me.yaw += angleDelta(me.yaw, Math.atan2(v.x, v.z)) * (1 - Math.exp(-9 * dt))
      rules.step?.(me, dt)
    },
  }
}
