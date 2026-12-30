import { clamp, smooth, THREE } from '@ploot/engine'

// The camera low behind the bike. It hangs on the way the bike moves, comes round late, leans a part of what the bike leans, is left behind
// a little under power and pushed close under the brakes. Everything here follows the bike as it is drawn, once a picture, never the stepped one.

const V3 = () => new THREE.Vector3(), UP = V3().set(0, 1, 0), F = V3(), U = V3(), EYE = V3(), TO = V3(), B = V3(), BT = V3(), S = V3(), Q = new THREE.Quaternion(), LIE = V3()
const turn = (a) => Math.atan2(Math.sin(a), Math.cos(a)), ease = (k, dt) => 1 - Math.exp(-k * dt)
/** Seconds of a change between two views. */
const CHANGE = 0.45
/** How much of the lean the picture takes over, and never more than this, rad. Over the bar it is a head: he holds it half level. */
const TIP = 0.28, MOST = 0.28, HEAD = 0.55

export function createCamera(ctx, course) {
  const cam = ctx.camera, at = V3(), last = V3(), spot = { i: -1, s: 0, side: 0, y: 0, yaw: 0, bend: 0, nx: 0, ny: 1, nz: 0, ground: 0, grip: 1 }
  let craft = null, fresh = true, yaw = 0, side = 0, high = 0, pull = 0, lean = 0, fov = 56, mix = 0, look = 0, clock = 0, jolt = 0, joltAt = 0, orbit = 0, speed = 0, gravel = 0, down = 0, nod = 0
  const c = {
    /** 0 behind the bike, 1 over the bar. */ view: 0,
    /** Looks back as long as it is held. */ back: false,
    /** At his eyes: the bikes leave out his helmet. */ inside: false,
    /** After the finish: seconds since then, or null. The picture goes round the bike. */ honour: null,
    follow(k) { craft = k; fresh = true; c.honour = null; c.back = false; orbit = 0; mix = c.view; look = 0 },
    /** The bike has been put somewhere else. */ cut() { fresh = true },
    /** A hit, in metres a second. */ hit(strength) { jolt = Math.min(1, Math.max(jolt, strength / 10)); joltAt = clock },
    get speed() { return speed },

    /** still: nothing moves any more, only the picture goes on round the bike. */
    frame(dt, still = false) {
      if (!craft) return
      const o = craft.model.object, m = craft.ride, lies = m.down.on, wide = cam.aspect, tall = clamp((1.15 - wide) / 0.6), broad = clamp((wide - 2) / 1.5); clock += dt
      down = fresh ? 0 : clamp(down + (lies ? dt / 0.5 : -dt / 0.3)); at.copy(o.position)
      // Both lie there, he and the bike: the picture is about the two of them, more about him.
      if (lies) { LIE.set(m.down.x, m.down.y, m.down.z); at.lerp(LIE, 0.55 * smooth(down)) }
      F.set(0, 0, 1).applyQuaternion(o.quaternion); U.copy(UP).applyQuaternion(o.quaternion)
      const v = craft.velocity, fast = Math.hypot(v.x, v.z), way = fast > 3 && craft.speed > 0 ? Math.atan2(v.x, v.z) : lies ? yaw : Math.atan2(F.x, F.z)
      if (fresh) { yaw = way; side = 0; high = at.y; pull = 0; lean = 0; speed = fast; gravel = 0; nod = 0 }
      speed += (fast - speed) * ease(9, dt)
      // Late, but never far behind: the farther it is off, the faster it comes.
      const off = turn(way - yaw); if (!still && !(lies && fast < 6)) yaw += off * ease(5.6 + 7 * Math.min(1, Math.abs(off) * 1.6), dt)
      high += (at.y - high) * ease(15, dt); if (Math.abs(high - at.y) > 0.3) high = at.y + clamp(high - at.y, -0.3, 0.3)
      pull += (clamp(craft.ahead * 0.34, -0.42, 0.4) - pull) * ease(craft.ahead < pull ? 3.4 : 2.2, dt)
      // What the bike leans, the picture leans a part of it, and it goes a little to the inside, so that the road beyond the rider can be seen.
      const roll = lies ? 0 : m.lean; lean += (clamp(roll * TIP, -MOST, MOST) - lean) * ease(6.5, dt); side += (-Math.sin(roll) * 0.42 - side) * ease(3.6, dt); nod += (craft.ahead - nod) * ease(7, dt)
      gravel += ((craft.astray ? 1 : m.back.ground > 0 ? 0.3 : 0) - gravel) * ease(10, dt)

      if (c.honour !== null) { c.honour += dt; orbit = smooth(clamp((c.honour - 0.15) / 2.6)) * 2.35 + Math.max(0, c.honour - 1.6) * 0.045 }
      look += ((c.back ? 1 : 0) - look) * ease(17, dt); if (look < 0.002) look = 0
      mix = clamp(mix + (Math.sign((lies ? 0 : c.view) - mix) * dt) / CHANGE); if (fresh) mix = c.view

      // Behind the bike.
      const rise = clamp(v.y / Math.max(fast, 6), -0.3, 0.3), calm = smooth(clamp((c.honour ?? 0) / 2.2)), a = yaw + orbit + Math.PI * look, sx = Math.sin(a), cz = Math.cos(a), round = Math.cos(orbit) * (1 - 2 * look), fell = smooth(down)
      const dist = (3.75 + 0.5 * tall + 0.35 * broad + speed * 0.0055 + pull) * (1 - 0.1 * calm) + 1.7 * fell, up = 1.42 + 0.45 * tall - 0.35 * calm + 0.35 * fell
      EYE.set(at.x - sx * dist + cz * side, high + up - rise * dist * 0.75 * round, at.z - cz * dist - sx * side)
      const on = 5 * (1 - calm) * (1 - fell); TO.set(at.x + sx * on + cz * side * 0.5, high + 0.98 - 0.35 * calm - 0.6 * fell + rise * on * round, at.z + cz * on - sx * side * 0.5)
      hold(EYE)
      let lens = 54 + 9 * smooth(clamp((speed - 18) / 58)) + 22 * tall - 10 * broad - 8 * calm - 2 * fell
      // Over the bar: his eyes, so that it goes with his head, down on the tank, up under the brakes and out into the bend. His helmet is left out.
      const w = smooth(mix) * (1 - calm)
      if (w > 0) {
        const he = craft.sitter; if (he) { he.eye(B); B.x *= 0.45; B.z -= 0.12; B.y += 0.05; B.applyQuaternion(o.quaternion).add(at) } else B.copy(at).addScaledVector(F, 0.16).addScaledVector(U, 1.2)
        BT.copy(B).addScaledVector(F, 10 * (1 - 2 * look)).addScaledVector(U, -1.5 - 1.3 * m.sit - 0.5 * clamp(-nod, 0, 1.2)); BT.x += Math.cos(yaw) * -m.look * 2.2 * (1 - look); BT.z -= Math.sin(yaw) * -m.look * 2.2 * (1 - look)
        // Between the two it goes over his head, not through it.
        const over = Math.sin(Math.PI * w) * 0.6; EYE.lerp(B, w); EYE.y += over; TO.lerp(BT, w); lens += (68 + 12 * tall - 14 * broad + 5 * smooth(clamp((speed - 18) / 58)) - lens) * w
      }
      c.inside = w > 0.9; const near = w > 0.02 ? 0.09 : 0.3
      // The road in the hands: a millimetre or three, more on gravel, and a blow from a hit that dies away.
      const t = clock, n = (f, p) => Math.sin(t * f + p) * 0.6 + Math.sin(t * f * 1.83 + p * 2.1) * 0.4, k = still ? 0 : (0.0024 * (speed / 70) ** 2 + 0.012 * gravel * Math.min(1, speed / 14)) * (1 - 0.35 * w)
      jolt = jolt * Math.exp(-dt * 7); const j = jolt * Math.exp(-(clock - joltAt) * 2) * 0.05
      S.set(n(41, 0) * k + Math.sin((t - joltAt) * 46) * j, n(53, 2) * k + Math.cos((t - joltAt) * 39) * j, 0); EYE.x += cz * S.x; EYE.z -= sx * S.x; EYE.y += S.y; TO.x += cz * S.x * 0.4; TO.z -= sx * S.x * 0.4; TO.y += S.y * 0.3

      cam.position.copy(EYE); cam.up.copy(UP); cam.lookAt(TO); const tip = (lean * (1 - w) + roll * HEAD * w) * (1 - 2 * look) * (1 - calm); if (Math.abs(tip) > 1e-5) cam.quaternion.multiply(Q.setFromAxisAngle(S.set(0, 0, 1), -tip))
      fov = fresh ? lens : fov + (lens - fov) * ease(8, dt); if (Math.abs(cam.fov - fov) > 0.002 || cam.near !== near) { cam.fov = fov; cam.near = near; cam.updateProjectionMatrix() } cam.updateMatrixWorld()
      // Blur is made for a sixtieth of a second, however many pictures the screen shows. Where the view jumps there is none.
      const moved = last.distanceTo(EYE); last.copy(EYE)
      ctx.renderer.post.motionBlur = fresh || still || ctx.renderer.quality < 1 ? 0 : 0.42 * clamp(1 / 60 / Math.max(dt, 1e-3), 0.3, 3) * (moved > 9 ? 0 : 1) * (1 - Math.min(1, Math.abs((c.back ? 1 : 0) - look) * 1.5)) ** 2
      fresh = false
    },
  }
  /** Between the rails and over the road. */
  function hold(p) {
    course.at(p.x, p.z, spot); const i = Math.max(0, spot.i), face = (spot.side > 0 ? course.faceL : course.faceR)[i] - 0.4, over = Math.abs(spot.side) - face
    if (over > 0) { const g = Math.sign(spot.side) * over; p.x -= Math.cos(spot.yaw) * g; p.z += Math.sin(spot.yaw) * g }
    if (p.y < spot.y + 0.5) p.y = spot.y + 0.5
  }
  return c
}
