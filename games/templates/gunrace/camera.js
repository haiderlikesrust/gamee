import { clamp, smooth, THREE } from '@ploot/engine'

// The camera low behind the car. It hangs on the way the car moves more than on its nose, comes round late, is left behind a little
// under power and pushed close under the brakes. Everything here follows the car as it is drawn, once a picture, never the stepped one.

const V3 = () => new THREE.Vector3(), UP = V3().set(0, 1, 0), F = V3(), U = V3(), EYE = V3(), TO = V3(), B = V3(), BT = V3(), S = V3(), Q = new THREE.Quaternion()
const turn = (a) => Math.atan2(Math.sin(a), Math.cos(a)), ease = (k, dt) => 1 - Math.exp(-k * dt)
/** Seconds of a change between two views. */
const CHANGE = 0.45

export function createCamera(ctx, course) {
  const cam = ctx.camera, at = V3(), last = V3(), spot = { i: -1, s: 0, side: 0, y: 0, yaw: 0, bend: 0, nx: 0, ny: 1, nz: 0, ground: 0, grip: 1 }
  let craft = null, fresh = true, yaw = 0, side = 0, high = 0, pull = 0, lean = 0, fov = 54, mix = 0, look = 0, clock = 0, jolt = 0, joltAt = 0, orbit = 0, speed = 0, gravel = 0
  const c = {
    /** 0 behind the car, 1 on the bonnet. */ view: 0,
    /** Looks back as long as it is held. */ back: false,
    /** After the finish: seconds since then, or null. The picture goes round the car. */ honour: null,
    follow(k) { craft = k; fresh = true; c.honour = null; c.back = false; orbit = 0; mix = c.view; look = 0 },
    /** The car has been put somewhere else. */ cut() { fresh = true },
    /** A hit, in metres a second. */ hit(strength) { jolt = Math.min(1, Math.max(jolt, strength / 11)); joltAt = clock },
    get speed() { return speed },

    /** still: nothing moves any more, only the picture goes on round the car. */
    frame(dt, still = false) {
      if (!craft) return
      const o = craft.model.object, wide = cam.aspect, tall = clamp((1.15 - wide) / 0.6), broad = clamp((wide - 2) / 1.5); clock += dt
      at.copy(o.position); F.set(0, 0, 1).applyQuaternion(o.quaternion); U.copy(UP).applyQuaternion(o.quaternion)
      const v = craft.velocity, fast = Math.hypot(v.x, v.z), nose = Math.atan2(F.x, F.z), way = fast > 3 && craft.speed > 0 ? Math.atan2(v.x, v.z) : nose, slip = turn(way - nose) * smooth(clamp((fast - 3) / 7)), want = nose + clamp(slip, -0.9, 0.9) * 0.7
      if (fresh) { yaw = nose; side = 0; high = at.y; pull = 0; lean = 0; speed = fast; gravel = 0 }
      speed += (fast - speed) * ease(9, dt)
      // Late, but never far behind: the farther it is off, the faster it comes.
      const off = turn(want - yaw); if (!still) yaw += off * ease(5.2 + 7 * Math.min(1, Math.abs(off) * 1.6), dt)
      side += (clamp(-craft.aside * 0.2, -0.35, 0.35) - side) * ease(3.6, dt); high += (at.y - high) * ease(15, dt); if (Math.abs(high - at.y) > 0.3) high = at.y + clamp(high - at.y, -0.3, 0.3)
      pull += (clamp(craft.ahead * 0.42, -0.5, 0.45) - pull) * ease(craft.ahead < pull ? 3.4 : 2.2, dt)
      // What the body leans, the picture leans a sixth of it.
      const roll = Math.asin(clamp(U.x * Math.cos(nose) - U.z * Math.sin(nose), -1, 1)); lean += (roll * 0.15 - lean) * ease(6, dt)
      const loose = craft.wheels ? craft.wheels.reduce((n, w) => n + (w.ground > 1 ? 0.25 : w.ground === 1 ? 0.12 : 0), 0) : 0; gravel += (loose - gravel) * ease(10, dt)

      if (c.honour !== null) { c.honour += dt; orbit = smooth(clamp((c.honour - 0.15) / 2.6)) * 2.35 + Math.max(0, c.honour - 1.6) * 0.045 }
      look += ((c.back ? 1 : 0) - look) * ease(17, dt); if (look < 0.002) look = 0
      mix = clamp(mix + (Math.sign(c.view - mix) * dt) / CHANGE); if (fresh) mix = c.view

      // Behind the car.
      const rise = clamp(v.y / Math.max(fast, 6), -0.3, 0.3), calm = smooth(clamp((c.honour ?? 0) / 2.2)), a = yaw + orbit + Math.PI * look, sx = Math.sin(a), cz = Math.cos(a), round = Math.cos(orbit) * (1 - 2 * look)
      const dist = (6.35 + 0.75 * tall + 0.5 * broad + speed * 0.0045 + pull) * (1 - 0.12 * calm), up = 1.46 + 0.75 * tall - 0.4 * calm, road = high - 0.42
      EYE.set(at.x - sx * dist + cz * side, road + up - rise * dist * 0.75 * round, at.z - cz * dist - sx * side)
      const on = 6 * (1 - calm); TO.set(at.x + sx * on, road + 0.72 + rise * on * round, at.z + cz * on)
      hold(EYE)
      let lens = 52 + 9 * smooth(clamp((speed - 18) / 62)) + 24 * tall - 11 * broad - 8 * calm
      // On the bonnet: fixed to the car, only the head stays a little calmer than the springs.
      const w = smooth(mix) * (1 - calm)
      if (w > 0) {
        B.copy(at).addScaledVector(F, 1.42).addScaledVector(U, 0.62); BT.copy(B).addScaledVector(F, 10 * (1 - 2 * look)).addScaledVector(U, -0.55)
        // Between the two it goes over the roof, not through it.
        const over = Math.sin(Math.PI * w) * 0.75; EYE.lerp(B, w); EYE.y += over; TO.lerp(BT, w); lens += (64 + 14 * tall - 14 * broad - lens) * w
      }
      // The road in the hands: a millimetre or three, more on gravel, and a blow from a hit that dies away.
      const t = clock, n = (f, p) => Math.sin(t * f + p) * 0.6 + Math.sin(t * f * 1.83 + p * 2.1) * 0.4, k = still ? 0 : (0.0022 * (speed / 70) ** 2 + 0.011 * gravel * Math.min(1, speed / 14) + (craft.enabled ? 0 : 0.0016 * clamp((craft.rpm - 0.3) * 2))) * (1 - 0.35 * w)
      jolt = jolt * Math.exp(-dt * 7); const j = jolt * Math.exp(-(clock - joltAt) * 2) * 0.05
      S.set(n(41, 0) * k + Math.sin((t - joltAt) * 46) * j, n(53, 2) * k + Math.cos((t - joltAt) * 39) * j, 0); EYE.x += cz * S.x; EYE.z -= sx * S.x; EYE.y += S.y; TO.x += cz * S.x * 0.4; TO.z -= sx * S.x * 0.4; TO.y += S.y * 0.3

      cam.position.copy(EYE); cam.up.copy(UP); cam.lookAt(TO); const tip = lean * (1 - look) * (1 - calm) * (1 - w) + roll * 0.7 * w * (1 - 2 * look); if (Math.abs(tip) > 1e-5) cam.quaternion.multiply(Q.setFromAxisAngle(S.set(0, 0, 1), tip))
      fov = fresh ? lens : fov + (lens - fov) * ease(8, dt); if (Math.abs(cam.fov - fov) > 0.002) { cam.fov = fov; cam.updateProjectionMatrix() } cam.updateMatrixWorld()
      // Blur is made for a sixtieth of a second, however many pictures the screen shows. Where the view jumps there is none.
      const moved = last.distanceTo(EYE); last.copy(EYE)
      ctx.renderer.post.motionBlur = fresh || still || ctx.renderer.quality < 1 ? 0 : 0.42 * clamp(1 / 60 / Math.max(dt, 1e-3), 0.3, 3) * (moved > 9 ? 0 : 1) * (1 - Math.min(1, Math.abs((c.back ? 1 : 0) - look) * 1.5)) ** 2
      fresh = false
    },
  }
  /** Between the rails and over the road. */
  function hold(p) {
    course.at(p.x, p.z, spot); const i = Math.max(0, spot.i), face = (spot.side > 0 ? course.faceL : course.faceR)[i] - 0.45, over = Math.abs(spot.side) - face
    if (over > 0) { const g = Math.sign(spot.side) * over; p.x -= Math.cos(spot.yaw) * g; p.z += Math.sin(spot.yaw) * g }
    if (p.y < spot.y + 0.5) p.y = spot.y + 0.5
  }
  return c
}
