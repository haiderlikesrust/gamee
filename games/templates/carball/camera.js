import { clamp, damp, THREE } from '@ploot/engine'

// The camera behind your car. With the eye on the ball it stands on the other side of the car, so ball and goal are always
// in the picture. Without it looks where the car goes. It never leaves the arena.

const V3 = () => new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), D = V3(), W = V3(), AT = V3(), N = V3(), LOOK = V3(), RAW = V3()

/** Metres it keeps from the middle of the car: nearer than that it would be in it. */
const NEAREST = 4.6
/** So far it may stand behind the nets of a goal. They are thin, and the dark behind them begins just there. */
const BEHIND = 1.3
/** Turns no faster than this, in radians a second: when the ball flies over the car the hall would only be a smear. */
const FASTEST = 5

export function createCamera(ctx, car, arena, ballAt) {
  const c = { onBall: true, dir: V3().set(0, 0, 1), up: V3().set(0, 1, 0), fov: 62, dist: 8.4, jolt: 0, swap: 1, fix: V3(), show: null, aside: 0, first: true }
  c.reset = () => { c.first = true }
  /** Another picture for a moment, for example of a goal: { from, look, fov }. null: back behind the car. */
  c.frame = (dt, at) => {
    const cam = ctx.camera, tall = cam.aspect < 1, fast = clamp(Math.abs(car.velocity.length()) / car.fast), hot = car.burning ? 1 : 0
    if (c.show) { const s = c.show; cam.position.copy(s.from); cam.up.copy(UP); cam.lookAt(s.look); lens(cam, damp(c.fov, s.fov ?? 45, 5, dt)); return }
    const ball = c.onBall && ballAt()
    W.copy(car.forward)
    if (!car.grounded && car.velocity.lengthSq() > 60) W.copy(car.velocity).normalize()
    if (car.side) W.addScaledVector(D.copy(car.velocity).normalize(), 0.35).normalize()
    if (ball) {
      D.copy(ball).sub(at); const l = D.length() || 1; D.multiplyScalar(1 / l)
      // Right above the car the ball says nothing about left and right.
      const flat = Math.hypot(D.x, D.z), k = clamp((flat * l - 1.5) / 5); D.y = clamp(D.y, -0.3, 0.78)
      if (k < 1) { D.x = D.x * k + c.dir.x * (1 - k); D.z = D.z * k + c.dir.z * (1 - k) }
      W.copy(D).normalize()
    }
    c.swap = Math.min(1, c.swap + dt * 1.8)
    const quick = (ball ? 9 : car.grounded ? 7 : 3.4) * (0.25 + 0.75 * c.swap)
    if (c.first) { c.dir.copy(W); c.up.copy(UP) } else {
      // Turning round goes sideways and never over the top.
      const a = Math.atan2(c.dir.x, c.dir.z), b = Math.atan2(W.x, W.z), y = damp(Math.asin(clamp(c.dir.y, -1, 1)), Math.asin(clamp(W.y, -1, 1)), quick, dt), steep = Math.abs(W.y) > 0.92
      let turn = b - a; turn -= Math.round(turn / (Math.PI * 2)) * Math.PI * 2
      const h = steep ? a : a + clamp(turn * (1 - Math.exp(-quick * dt)), -FASTEST * dt, FASTEST * dt); c.dir.set(Math.sin(h) * Math.cos(y), Math.sin(y), Math.cos(h) * Math.cos(y))
    }
    // On a wall the picture leans with the car, not all the way.
    N.copy(UP); if (car.grounded) N.lerp(car.normal, ball ? 0.32 : 0.7).normalize()
    c.up.lerp(N, 1 - Math.exp(-6 * dt)).normalize()
    c.jolt = damp(c.jolt, 0, 6, dt)
    c.dist = c.first ? 8.4 : damp(c.dist, (tall ? 10.2 : 8) + fast * 1.1 + hot * 0.9, 4, dt)
    const high = (tall ? 4.1 : 3.15) - c.jolt * 0.5
    AT.copy(at).addScaledVector(c.dir, -c.dist).addScaledVector(c.up, high); AT.y += Math.max(0, c.dir.y) * c.dist * 0.42
    // What has to give way so that it stands in the arena, sees the car and is not in it. It comes over quickly, not at once.
    RAW.copy(AT); room(at, AT)
    AT.sub(RAW); if (c.first) c.fix.copy(AT); else c.fix.lerp(AT, 1 - Math.exp(-(AT.lengthSq() > c.fix.lengthSq() ? 26 : 5) * dt)); AT.copy(RAW).add(c.fix)
    if (!inGoal(at, AT)) inside(AT, 0.4)
    cam.position.copy(AT)
    LOOK.copy(at).addScaledVector(c.up, tall ? 1.5 : 1.7).addScaledVector(c.dir, 9 + Math.max(0, c.dir.y) * 8)
    if (c.aside) { D.crossVectors(c.dir, UP).normalize(); if (tall) LOOK.y -= c.aside * 2.4; else LOOK.addScaledVector(D, -c.aside * 5) }
    // However high the ball flies, your own car stays in the picture.
    D.copy(LOOK).sub(AT).normalize(); W.copy(at).sub(AT).normalize(); const apart = Math.acos(clamp(D.dot(W), -1, 1)), most = ((c.fov * Math.PI) / 360) * (tall ? 0.62 : 0.74)
    if (apart > most) LOOK.copy(D.lerp(W, 1 - most / apart).normalize()).multiplyScalar(20).add(AT)
    cam.up.copy(c.up); cam.lookAt(LOOK)
    lens(cam, c.first ? 62 : damp(c.fov, (tall ? 72 : 60) + fast * 9 + hot * 6, hot ? 7 : 3.5, dt))
    c.first = false
  }
  /** The car is in a goal, or the camera is and sees out of it. */
  const inGoal = (at, p) => { const z = Math.abs(p.z), y = Math.abs(at.z), { HL, GW, GH } = arena; if (y > HL && Math.abs(at.x) < GW + 1) return true; if (z <= HL || y >= HL) return false; const t = (HL - y) / (z - y); return Math.abs(at.x + (p.x - at.x) * t) < GW && at.y + (p.y - at.y) * t < GH }
  /** Out of the walls, on the side of the field: right beside a goal the nearest way would lead into it. */
  function inside(p, keep) {
    if (Math.abs(p.x) < arena.GW + 3) p.z = clamp(p.z, -arena.HL + keep, arena.HL - keep)
    for (let i = 0; i < 3; i++) { const d = arena.walls(p, N); if (d < keep) p.addScaledVector(N, keep - d); else break }
  }
  /** Moves p to where it has room. */
  function room(at, p) {
    const { HL, GW, GH, GD } = arena
    if (inGoal(at, p)) {
      const s = Math.sign(at.z), y = Math.abs(at.z), deep = HL + GD + BEHIND
      if (Math.abs(p.z) > deep) p.z = s * deep
      if (Math.abs(p.z) > HL) { p.x = clamp(p.x, -GW - BEHIND, GW + BEHIND); p.y = clamp(p.y, 0.6, GH + 3) }
      // One of the two is in the goal and the other one in front of it: the way goes between the posts and under the bar.
      const z = Math.abs(p.z); if (z > HL !== y > HL) { const t = Math.max(0.02, (HL - y) / (z - y)), x = at.x + (p.x - at.x) * t, h = at.y + (p.y - at.y) * t; if (Math.abs(x) > GW - 0.7) p.x = at.x + (Math.sign(x) * (GW - 0.7) - at.x) / t; if (h > GH - 0.7) p.y = at.y + (GH - 0.7 - at.y) / t }
      if (p.y < 0.6) p.y = 0.6
      const flat = Math.hypot(p.x - at.x, p.z - at.z); if (flat < NEAREST) p.y = Math.max(p.y, Math.min(GH + 3, at.y + Math.sqrt(NEAREST * NEAREST - flat * flat)))
      return
    }
    inside(p, 0.85)
    // Pressed against the car: away from the wall that the car is at, and up.
    D.subVectors(p, at); const l = D.lengthSq(); if (l > NEAREST * NEAREST) return
    arena.walls(at, N); N.addScaledVector(UP, 0.6).normalize(); const k = D.dot(N); p.addScaledVector(N, -k + Math.sqrt(Math.max(0, k * k - l + NEAREST * NEAREST)))
    const d = arena.walls(p, N); if (d < 0.6) p.addScaledVector(N, 0.6 - d)
  }
  const lens = (cam, fov) => { c.fov = fov; if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix() } }
  return c
}
