import { approach, clamp, THREE, Vehicle } from '@ploot/engine'

// How a car drives, jumps and flies. The same class carries you, your friends and the computers: you are read from the
// input, computers call steer(). Its position is the middle of the body, because in the air it turns around that point.

/** Half the size of the body, and how high its middle is above the road. */
export const HALF = { x: 0.96, y: 0.48, z: 2.15 }, HIGH = 0.56
const AXLE = 1.3, GRAVITY = 22, FLIP = 0.64
/** Metres a second against how tightly it turns: 1 / radius. */
const TURNS = [[0, 0.23], [9, 0.18], [18, 0.12], [30, 0.083], [40, 0.062], [60, 0.042]]
const turnsAt = (v) => { for (let i = 1; i < TURNS.length; i++) if (v < TURNS[i][0]) { const [a, x] = TURNS[i - 1], [b, y] = TURNS[i]; return x + ((y - x) * (v - a)) / (b - a) } return TURNS.at(-1)[1] }
const V3 = () => new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0)
const N = V3(), N2 = V3(), A = V3(), B = V3(), F = V3(), U = V3(), R = V3(), C = V3(), G = V3(), T = V3(), Q = new THREE.Quaternion()
/** What travels is a whole number: three bytes instead of five. */
const whole = (what, of, k) => ({ get() { return Math.round(this[what][of] * k) }, set(v) { this[what][of] = v / k }, configurable: true })

export class Car extends Vehicle {
  static TRAVELS = ['qx', 'qy', 'qz', 'qw', 'wx', 'wy', 'wz', 'ax', 'ay', 'az', 'tank', 'keys', 'air', 'flip', 'tilt', 'barrel', 'jumps']
  constructor(ctx, o) {
    super(ctx, { model: o.model, at: o.at, yaw: o.yaw, player: o.player, topSpeed: ctx.num('topSpeed'), radius: 0.01, height: 0.02 })
    this.arena = o.arena; this.p = { gas: ctx.num('acceleration'), boost: ctx.num('boostPower'), use: ctx.num('boostUse'), jump: ctx.num('jumpPower'), gravity: ctx.num('gravity') * GRAVITY }
    /** Beyond its own top speed only with boost. */
    this.fast = this.topSpeed * 1.6
    this.q = new THREE.Quaternion(); this.w = V3(); this.axis = V3(); this.normal = V3().set(0, 1, 0)
    this.in = { gas: 0, turn: 0, tilt: 0, barrel: 0, boost: false, jump: false, slide: false }
    this.fuel = 33; this.most = 100; this.air = 0; this.flip = 0; this.jumps = 0; this.jumped = false; this.lift = 0; this.roofed = 0; this.off = 9; this.steerNow = 0; this.side = 0
    this.frozen = true; this.wrecked = 0; this.burning = false; this.knock = 0
    this.solid = { p: this.position, q: this.q, v: this.velocity, w: this.w, half: HALF }
    this.put(o.at, o.yaw)
  }
  get keys() { const i = this.in; return (i.boost ? 1 : 0) | (i.jump ? 2 : 0) | (i.slide ? 4 : 0) | (this.jumped ? 8 : 0) | (this.frozen ? 16 : 0) | (this.wrecked > 0 ? 32 : 0) }
  set keys(k) { const i = this.in; i.boost = !!(k & 1); i.jump = !!(k & 2); i.slide = !!(k & 4); this.jumped = !!(k & 8); this.frozen = !!(k & 16); this.wrecked = k & 32 ? Math.max(this.wrecked, 0.3) : 0 }

  /** Stands here, on its wheels. */
  put(at, yaw) {
    this.position.set(at.x, HIGH, at.z); this.prev.copy(this.position); this.velocity.set(0, 0, 0); this.w.set(0, 0, 0); this.q.setFromAxisAngle(UP, yaw); this.yaw = yaw
    this.normal.set(0, 1, 0); this.grounded = true; this.air = this.flip = this.jumps = this.lift = this.roofed = this.side = this.steerNow = 0; this.jumped = false; this.off = 9; this.speed = 0
    this.syncCollider(); this.pose(); this.onPut?.()
  }
  snap() {}
  /** The engine has set what its driver's screen said about it. */
  placed() {
    this.q.normalize(); this.in.gas = this.throttle; this.in.turn = this.turn
    F.set(0, 0, 1).applyQuaternion(this.q); this.side = 0
  }
  /** What a computer wants. */
  steer(i) { Object.assign(this.in, i) }
  /** The ball pushes back. n points from the car to the ball. */
  struck(n, force, stuck) { this.velocity.addScaledVector(n, -Math.min(force * 0.13, 7)); if (stuck > 0) this.position.addScaledVector(n, -Math.min(stuck, 0.6)) }

  read() {
    const { input } = this.ctx, i = this.in, touch = input.device === 'touch', pad = input.device === 'pad', { x, y } = input.move
    if (!this.enabled) { i.gas = i.turn = i.tilt = i.barrel = 0; i.boost = i.jump = i.slide = false; return }
    i.slide = input.down('slide'); i.boost = input.down('boost'); i.jump = input.down('jump')
    // On a phone the thumb only steers: the car goes by itself, and pulled down it brakes and goes back.
    i.gas = clamp(touch ? (y < -0.6 ? -1 : Math.abs(x) + Math.abs(y) > 0.12 || i.boost ? 1 : 0) : pad ? (input.down('gas') ? 1 : 0) - (input.down('brake') ? 1 : 0) : y, -1, 1)
    const s = touch || pad ? Math.sign(x) * Math.min(1, Math.abs(x) * 1.15) ** 1.35 : x
    i.turn = clamp(s, -1, 1); i.tilt = clamp(y, -1, 1)
    i.barrel = (input.down('rollRight') ? 1 : 0) - (input.down('rollLeft') ? 1 : 0)
  }

  step(dt) {
    if (!this.q) return
    if (this.driven && !this.auto) this.read()
    const i = this.in
    this.throttle = i.gas; this.turn = i.turn; this.wantDrift = i.slide
    if (this.frozen || this.wrecked > 0) { this.velocity.set(0, 0, 0); this.w.set(0, 0, 0); this.jumped = i.jump; this.burning = false; this.steerNow = approach(this.steerNow, i.turn, 6 * dt); this.dress(dt, 0); return }
    const p = this.position, v = this.velocity, { arena, q } = this
    this.off += dt; this.knock = Math.max(0, this.knock - dt)
    F.set(0, 0, 1).applyQuaternion(q); U.set(0, 1, 0).applyQuaternion(q)

    // The road under both axles, wherever it is: floor, curve, wall.
    A.copy(p).addScaledVector(F, AXLE); const a = arena.walls(A, N); A.addScaledVector(N, -a)
    B.copy(p).addScaledVector(F, -AXLE); const b = arena.walls(B, N2); B.addScaledVector(N2, -b)
    N.add(N2).normalize(); T.copy(A).sub(B); const l = T.lengthSq()
    if (l > 1) { N.addScaledVector(T, -N.dot(T) / l).normalize() }
    // Down a wall where no curve leads to the floor, as in a goal: the end of the car that touches the floor comes round, or it would stand on its nose. Under the roof of a goal the same, and there it falls off.
    if (this.grounded && N.y < 0.5) for (const e of [1, -1]) if (arena.walls(C.copy(p).addScaledVector(F, e * (HALF.z + 0.05)), N2) < 0.25 && Math.abs(N2.y) > 0.8) { N.lerp(N2, 0.5).normalize(); break }
    const d = (a + b) / 2, reach = HIGH + (this.grounded ? 0.5 : 0.16)
    const on = this.off > 0.14 && d < reach && U.dot(N) > (this.grounded ? 0.45 : 0.66)
    if (on) this.road(dt, d, i); else this.fly(dt, i)
    this.jumped = i.jump

    p.addScaledVector(v, dt)
    this.knocks(on)
    const s = v.length(); if (s > this.fast * 1.12) v.multiplyScalar((this.fast * 1.12) / s)
    this.dress(dt, i.gas)
  }

  /** On its wheels. */
  road(dt, d, i) {
    const { p: k, q, w } = this, v = this.velocity, p = this.position, into = v.dot(N)
    if (!this.grounded) { this.grounded = true; this.onLanded?.(-into, this.air); this.flip = 0; this.roofed = 0; w.set(0, 0, 0); if (into < 0) v.addScaledVector(N, -into) }
    else if (into < 0) { const s = v.length(); v.addScaledVector(N, -into); const t = v.length(); if (t > 1 && s > 2 && -into < s * 0.5) v.multiplyScalar(s / t) }
    else v.addScaledVector(N, -Math.min(into, 60 * dt))
    this.air = 0; this.jumps = 0; this.lift = 0; this.normal.copy(N)
    // Upright on whatever it stands on, at the height of its springs.
    Q.setFromUnitVectors(U, N); q.premultiply(TURN.identity().slerp(Q, 1 - Math.exp(-22 * dt))).normalize()
    p.addScaledVector(N, (HIGH - d) * (d < HIGH - 0.2 ? 0.8 : 1 - Math.exp(-20 * dt)))
    // Gravity along the road. Off the ceiling it falls.
    const g = k.gravity, out = -g * N.y
    G.set(0, -g, 0).addScaledVector(N, -out); v.addScaledVector(G, 0.7 * dt)
    if (out > g * 0.62) { this.grounded = false; this.off = 0; v.addScaledVector(N, 2.5) }

    F.set(0, 0, 1).applyQuaternion(q); F.addScaledVector(N, -F.dot(N)).normalize(); R.crossVectors(F, N)
    let ahead = v.dot(F), side = v.dot(R)
    const top = this.topSpeed * this.speedScale, fast = this.fast * this.speedScale, slide = i.slide && Math.abs(ahead) > 4
    this.burn(i, dt)
    if (this.burning) { if (ahead < fast) ahead = Math.min(fast, ahead + k.boost * dt) }
    const gas = this.burning ? Math.max(i.gas, 1) : i.gas
    if (gas * ahead < -0.5) ahead = approach(ahead, 0, 56 * Math.abs(gas) * dt)
    else if (gas > 0) { if (ahead < top) ahead = Math.min(top, ahead + k.gas * gas * (1 - 0.82 * clamp(ahead / top)) * dt); else if (!this.burning) ahead = Math.max(top, ahead - 4 * dt) }
    else if (gas < 0) ahead = Math.max(-top * 0.62, ahead + k.gas * gas * dt)
    else ahead = approach(ahead, 0, 7 * dt)

    this.steerNow = approach(this.steerNow, i.turn, (Math.abs(i.turn) > Math.abs(this.steerNow) ? 7.5 : 11) * dt)
    const rate = -this.steerNow * turnsAt(Math.abs(ahead)) * ahead * (slide ? 1.75 : 1)
    Q.setFromAxisAngle(N, rate * dt); q.premultiply(Q).normalize()
    if (slide) { v.copy(F).multiplyScalar(ahead).addScaledVector(R, side); F.applyQuaternion(Q); R.applyQuaternion(Q); ahead = v.dot(F); side = v.dot(R); const gone = side * (1 - Math.exp(-2.1 * dt)); side -= gone; ahead += Math.abs(gone) * 0.55 * Math.sign(ahead || 1) }
    else { F.applyQuaternion(Q); R.applyQuaternion(Q); side *= Math.exp(-13 * dt) }
    v.copy(F).multiplyScalar(ahead).addScaledVector(R, side)
    this.speed = ahead; this.side = side; w.copy(N).multiplyScalar(rate); this.yaw = Math.atan2(F.x, F.z)
    if (i.jump && !this.jumped) { v.addScaledVector(N, k.jump); this.grounded = false; this.off = 0; this.jumps = 1; this.lift = 0.2; this.onJump?.(1) }
  }

  /** In the air. */
  fly(dt, i) {
    const { p: k, w, q } = this, v = this.velocity, p = this.position
    if (this.grounded) { this.grounded = false; this.off = Math.max(this.off, 0.2) }
    this.air += dt; v.y -= k.gravity * dt
    if (this.lift > 0) { this.lift = i.jump ? this.lift - dt : 0; if (this.lift > 0) v.addScaledVector(U, k.jump * 1.5 * dt) }
    this.burn(i, dt)
    if (this.burning) v.addScaledVector(F, k.boost * dt)
    R.crossVectors(F, U)

    // The second press: up once more, or a flip into the direction that is held.
    const again = i.jump && !this.jumped
    if (again && this.jumps < 2 && this.air < (this.jumps ? 1.5 : 9) && this.flip <= 0 && this.off > 0.05) {
      this.jumps = 2; this.lift = 0
      const x = i.turn, y = i.tilt, s = Math.hypot(x, y)
      if (s > 0.4) {
        A.copy(F).setY(0); if (A.lengthSq() < 0.05) A.copy(U).setY(0); A.normalize(); B.crossVectors(A, UP)
        T.copy(A).multiplyScalar(y / s).addScaledVector(B, x / s).normalize()
        const along = v.x * T.x + v.z * T.z; v.addScaledVector(T, Math.max(4, 17 - Math.max(0, along - this.topSpeed) * 0.5)); v.y = v.y > 0 ? v.y * 0.35 : v.y * 0.6
        this.axis.crossVectors(UP, T); this.flip = FLIP; this.onJump?.(2, true)
      } else { v.addScaledVector(U, k.jump * 0.95); this.onJump?.(2) }
    }
    if (this.flip > 0) {
      this.flip -= dt; w.copy(this.axis).multiplyScalar((Math.PI * 2) / FLIP)
      if (this.flip <= 0) w.multiplyScalar(0.18)
    } else {
      // Nose with up and down, turning with left and right, rolling while the slide key is held.
      const roll = clamp(i.barrel + (i.slide ? i.turn : 0), -1, 1), yaw = i.slide ? 0 : i.turn, tilt = i.tilt
      const wp = w.dot(R), wy = w.dot(U), wr = w.dot(F)
      w.addScaledVector(R, (-tilt * 15 - wp * (tilt ? 3 * (1 - Math.abs(tilt)) + 0.9 : 4.4)) * dt)
      w.addScaledVector(U, (-yaw * 11 - wy * (yaw ? 2 * (1 - Math.abs(yaw)) + 0.9 : 3.6)) * dt)
      w.addScaledVector(F, (roll * 34 - wr * 4.6) * dt)
      const s = w.length(); if (s > 5.8) w.multiplyScalar(5.8 / s)
      // Close to a road it turns its wheels down by itself, unless its driver has other plans.
      if (!tilt && !roll) {
        A.copy(p).addScaledVector(v, 0.22); const d = this.arena.walls(A, N)
        if (d < 6 && v.dot(N) < 2) { T.crossVectors(U, N); if (U.dot(N) < -0.2 && T.lengthSq() < 0.1) T.copy(F); w.addScaledVector(T, 30 * (1 - d / 7) * dt); w.multiplyScalar(1 - 2.4 * dt) }
      }
    }
    const s = w.length(); if (s > 1e-4) { Q.setFromAxisAngle(T.copy(w).multiplyScalar(1 / s), s * dt); q.premultiply(Q).normalize() }
    this.steerNow = approach(this.steerNow, i.turn, 8 * dt); this.side = 0
    F.set(0, 0, 1).applyQuaternion(q); this.speed = v.dot(F); if (Math.abs(F.y) < 0.9) this.yaw = Math.atan2(F.x, F.z)
    this.normal.lerp(UP, 1 - Math.exp(-3 * dt)).normalize()
  }
  burn(i, dt) { this.burning = i.boost && this.fuel > 0; if (this.burning && !this.endless) this.fuel = Math.max(0, this.fuel - this.p.use * dt) }

  /** The corners of the body against walls, posts and, on its roof, the floor. */
  knocks(on) {
    const p = this.position, v = this.velocity, { w, q } = this
    U.set(0, 1, 0).applyQuaternion(q)
    let hard = 0, roof = false
    for (let c = 0; c < 8; c++) {
      const up = c & 4 ? 1 : -1
      if (on && up < 0) continue
      C.set((c & 1 ? 1 : -1) * HALF.x * 0.92, up * HALF.y * 0.95, (c & 2 ? 1 : -1) * HALF.z * 0.95).applyQuaternion(q)
      const d = this.arena.walls(T.copy(p).add(C), N)
      if (d >= 0 || (on && N.dot(U) > 0.35)) continue
      p.addScaledVector(N, -d)
      if (up > 0 && N.dot(U) < -0.4) roof = true
      A.crossVectors(w, C).add(v); const vn = A.dot(N)
      if (vn >= 0) continue
      if (on) { // Along the wall it goes on, and the nose comes round.
        hard = Math.max(hard, -vn); v.addScaledVector(N, -vn * 1.15); T.crossVectors(this.normal, N); if (T.dot(F.set(0, 0, 1).applyQuaternion(q)) < 0) T.negate()
        const turn = clamp(F.cross(T).dot(this.normal), -1, 1) * 0.1; q.premultiply(Q.setFromAxisAngle(this.normal, turn)).normalize(); continue
      }
      B.crossVectors(C, N); const eff = 1 / (1 + B.lengthSq() / 1.9), j = -1.18 * vn * eff
      v.addScaledVector(N, j); w.addScaledVector(B, j / 1.9)
      A.addScaledVector(N, -vn); const s = A.length(); if (s > 0.01) { const pull = Math.min(0.28 * j, s * eff * 0.5); A.multiplyScalar(-pull / s); v.add(A); w.addScaledVector(B.crossVectors(C, A), 1 / 1.9) }
      hard = Math.max(hard, -vn); if (this.flip > 0 && this.flip < FLIP - 0.12) { this.flip = 0; w.multiplyScalar(0.3) }
    }
    // Lying on its roof it gets up after a moment, or at once with the jump key.
    if (roof && v.lengthSq() < 200) { this.roofed += 1 / 60; if (this.roofed > 0.55 || (this.in.jump && !this.jumped)) { this.roofed = 0; v.y += 8; this.axis.copy(F.set(0, 0, 1).applyQuaternion(q)); w.copy(this.axis).multiplyScalar(5.6); this.jumps = 2; this.off = 0 } } else if (on) this.roofed = 0
    if (hard > 5) this.onWall?.(hard, N)
  }

  dress(dt, gas) {
    this.model.update(dt, { speed: this.speed, steer: -this.steerNow, lean: this.grounded ? -this.steerNow * clamp(Math.abs(this.speed) / 30) * 0.09 : 0, gas, boost: this.burning })
    this.eye.copy(this.position); this.forward.set(0, 0, 1).applyQuaternion(this.q)
    this.pose()
  }
  pose() { const o = this.model.object; o.quaternion.copy(this.q); o.position.set(0, -HIGH, 0).applyQuaternion(this.q).add(this.position) }
  bumped() {}
  frame(dt, alpha) { if (this.driven) this.camera?.frame(dt, PIVOT.lerpVectors(this.prev, this.position, alpha)) }
}
const TURN = new THREE.Quaternion(), PIVOT = V3()
Object.defineProperties(Car.prototype, {
  qx: whole('q', 'x', 30000), qy: whole('q', 'y', 30000), qz: whole('q', 'z', 30000), qw: whole('q', 'w', 30000), wx: whole('w', 'x', 1000), wy: whole('w', 'y', 1000), wz: whole('w', 'z', 1000),
  ax: whole('axis', 'x', 100), ay: whole('axis', 'y', 100), az: whole('axis', 'z', 100), tilt: whole('in', 'tilt', 50), barrel: whole('in', 'barrel', 50),
  tank: { get() { return Math.round(this.fuel) }, set(v) { this.fuel = v }, configurable: true },
})

// ---- Two cars -------------------------------------------------------------------------------------

const BALLS = [-1.25, 0, 1.25], WIDE = 1.9
/**
 * Three balls along each car. Each screen moves only its own cars, the other one does the same with his.
 * Returns how hard it was, or 0.
 */
export function bump(a, b, moveA, moveB) {
  if (a.wrecked > 0 || b.wrecked > 0 || a.position.distanceToSquared(b.position) > 30) return 0
  let deep = 0
  F.set(0, 0, 1).applyQuaternion(a.q); R.set(0, 0, 1).applyQuaternion(b.q)
  for (const x of BALLS) for (const y of BALLS) {
    A.copy(a.position).addScaledVector(F, x); B.copy(b.position).addScaledVector(R, y).sub(A)
    const l = B.length(), over = WIDE - l
    if (over > deep) { deep = over; N.copy(B).multiplyScalar(1 / (l || 1)); C.copy(F).multiplyScalar(x); T.copy(R).multiplyScalar(y) }
  }
  if (!deep) return 0
  const share = moveA && moveB ? 0.5 : 0.8, into = A.copy(a.velocity).sub(b.velocity).dot(N)
  if (moveA) a.position.addScaledVector(N, -deep * share)
  if (moveB) b.position.addScaledVector(N, deep * share)
  if (into <= 0) return 0
  const j = into * 0.72
  // A little up, so that a hard hit throws the other one off his line.
  if (moveA) { a.velocity.addScaledVector(N, -j); if (!a.grounded) a.w.addScaledVector(G.crossVectors(C, N), -j * 0.1) }
  if (moveB) { b.velocity.addScaledVector(N, j); if (into > 16) { b.velocity.addScaledVector(b.normal, Math.min(5, into * 0.12)); b.grounded = false; b.off = 0; b.w.addScaledVector(G.crossVectors(T, N), j * 0.09) } }
  return into
}
