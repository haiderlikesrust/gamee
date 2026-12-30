import { clamp, smooth, THREE } from '@ploot/engine'

// The camera behind the boat, over the wake. It hangs on the way the boat moves more than on its nose and takes only a part of what the
// waves do, so the horizon stays calm. Everything here follows the boat as it is drawn, once a picture, never the stepped one.

const V3 = () => new THREE.Vector3(), UP = V3().set(0, 1, 0), F = V3(), U = V3(), EYE = V3(), TO = V3(), B = V3(), BT = V3(), S = V3(), Q = new THREE.Quaternion()
const turn = (a) => Math.atan2(Math.sin(a), Math.cos(a)), ease = (k, dt) => 1 - Math.exp(-k * dt)
/** Seconds of a change between two views. */
const CHANGE = 0.45
/** The view over the bow: in front of the windscreen, above the foredeck. */
const HELM = [0, 3.05, 1.4]

export function createCamera(ctx, course, sea) {
  const cam = ctx.camera, at = V3(), last = V3(), wall = { depth: 0, nx: 0, ny: 0, nz: 0, s: -1 }
  let craft = null, fresh = true, yaw = 0, side = 0, high = 0, pull = 0, lean = 0, fov = 56, mix = 0, look = 0, clock = 0, jolt = 0, joltAt = 0, orbit = 0, speed = 0, blow = 0
  const c = {
    /** 0 behind the boat, 1 over the bow. */ view: 0,
    /** Looks back as long as it is held. */ back: false,
    /** After the finish: seconds since then, or null. The picture goes round the boat. */ honour: null,
    follow(k) { craft = k; fresh = true; c.honour = null; c.back = false; orbit = 0; mix = c.view; look = 0 },
    /** The boat has been put somewhere else. */ cut() { fresh = true },
    /** A hit, in metres a second. */ hit(strength) { jolt = Math.min(1, Math.max(jolt, strength / 11)); joltAt = clock },
    get speed() { return speed },

    /** still: nothing moves any more, only the picture goes on round the boat. */
    frame(dt, still = false) {
      if (!craft) return
      const o = craft.model.object, wide = cam.aspect, tall = clamp((1.15 - wide) / 0.6), broad = clamp((wide - 2) / 1.5); clock += dt
      at.copy(o.position); F.set(0, 0, 1).applyQuaternion(o.quaternion); U.copy(UP).applyQuaternion(o.quaternion)
      const v = craft.velocity, fast = Math.hypot(v.x, v.z), nose = Math.atan2(F.x, F.z), way = fast > 3 && craft.speed > 0 ? Math.atan2(v.x, v.z) : nose, want = nose + clamp(turn(way - nose) * smooth(clamp((fast - 3) / 7)), -0.9, 0.9) * 0.5
      if (fresh) { yaw = nose; side = 0; high = at.y; pull = 0; lean = 0; speed = fast; blow = 0 }
      speed += (fast - speed) * ease(9, dt)
      const off = turn(want - yaw); if (!still) yaw += off * ease(3.6 + 6 * Math.min(1, Math.abs(off) * 1.4), dt)
      side += (clamp(-craft.aside * 0.9, -1.4, 1.4) - side) * ease(2.6, dt); high += (at.y - high) * ease(4.5, dt)
      pull += (clamp(craft.ahead * 1.5, -1, 2) - pull) * ease(2.4, dt)
      const roll = Math.asin(clamp(U.x * Math.cos(nose) - U.z * Math.sin(nose), -1, 1)); lean += (roll * 0.12 - lean) * ease(5, dt); blow += (Math.min(2.5, craft.slam ?? 0) - blow) * ease(18, dt)

      if (c.honour !== null) { c.honour += dt; orbit = smooth(clamp((c.honour - 0.15) / 2.6)) * 2.35 + Math.max(0, c.honour - 1.6) * 0.045 }
      look += ((c.back ? 1 : 0) - look) * ease(17, dt); if (look < 0.002) look = 0
      mix = clamp(mix + (Math.sign(c.view - mix) * dt) / CHANGE); if (fresh) mix = c.view

      const calm = smooth(clamp((c.honour ?? 0) / 2.2)), a = yaw + orbit + Math.PI * look, sx = Math.sin(a), cz = Math.cos(a)
      const dist = (16.4 + 2.5 * tall + 1.5 * broad + speed * 0.028 + pull) * (1 - 0.08 * calm), up = 4.5 + 1.6 * tall - 1.4 * calm, ground = high * 0.45
      EYE.set(at.x - sx * dist + cz * side, ground + up, at.z - cz * dist - sx * side); const on = 9 * (1 - calm); TO.set(at.x + sx * on, ground + 1.5, at.z + cz * on); hold(EYE)
      let lens = 52 + 11 * smooth(clamp((speed - 12) / 42)) + 22 * tall - 10 * broad - 8 * calm
      // Over the bow: fixed to the boat, only the head stays a little calmer than the hull.
      const w = smooth(mix) * (1 - calm)
      if (w > 0) {
        B.set(HELM[0], HELM[1], HELM[2]).applyQuaternion(o.quaternion).add(at); BT.set(F.x, F.y * 0.55, F.z).normalize().multiplyScalar(12 * (1 - 2 * look)).add(B); BT.y -= 0.5
        const over = Math.sin(Math.PI * w) * 2.4; EYE.lerp(B, w); EYE.y += over; TO.lerp(BT, w); lens += (70 + 12 * tall - 12 * broad - lens) * w
      }
      // The sea in the hands: a little trembling with the speed, a nod with every blow of the hull, and a hit that dies away.
      const t = clock, n = (f, p) => Math.sin(t * f + p) * 0.6 + Math.sin(t * f * 1.83 + p * 2.1) * 0.4, k = still ? 0 : (0.012 * (speed / 50) ** 2 + 0.02 * blow) * (1 - 0.5 * w)
      jolt *= Math.exp(-dt * 6); const j = jolt * Math.exp(-(clock - joltAt) * 2) * 0.16
      S.set(n(33, 0) * k + Math.sin((t - joltAt) * 40) * j, n(39, 2) * k + Math.cos((t - joltAt) * 34) * j - blow * 0.05 * (1 - w), 0); EYE.x += cz * S.x; EYE.z -= sx * S.x; EYE.y += S.y; TO.x += cz * S.x * 0.4; TO.z -= sx * S.x * 0.4; TO.y += S.y * 0.3

      cam.position.copy(EYE); cam.up.copy(UP); cam.lookAt(TO); const tip = lean * (1 - look) * (1 - calm) * (1 - w) + roll * 0.75 * w * (1 - 2 * look); if (Math.abs(tip) > 1e-5) cam.quaternion.multiply(Q.setFromAxisAngle(S.set(0, 0, 1), tip))
      fov = fresh ? lens : fov + (lens - fov) * ease(6, dt); if (Math.abs(cam.fov - fov) > 0.002) { cam.fov = fov; cam.updateProjectionMatrix() } cam.updateMatrixWorld()
      // Blur is made for a sixtieth of a second, however many pictures the screen shows. Where the view jumps there is none.
      const moved = last.distanceTo(EYE); last.copy(EYE)
      ctx.renderer.post.motionBlur = fresh || still || ctx.renderer.quality < 1 ? 0 : 0.35 * clamp(1 / 60 / Math.max(dt, 1e-3), 0.3, 3) * (moved > 9 ? 0 : 1) * (1 - Math.min(1, Math.abs((c.back ? 1 : 0) - look) * 1.5)) ** 2
      fresh = false
    },
  }
  /** Over the water and not inside a rock. */
  function hold(p) { if (course.touch(at, p, 1, wall)) { p.x += wall.nx * wall.depth; p.z += wall.nz * wall.depth } p.y = Math.max(p.y, sea.height(p.x, p.z) + 1) }
  return c
}
