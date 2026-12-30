import { clamp, smooth, THREE } from '@ploot/engine'

// The camera behind the plane. It hangs on the way it flies, not on its nose, leans with less than half of the bank and falls back a little
// when the plane gets faster. Everything here follows the plane as it is drawn, once a picture, never the stepped one.

const V3 = () => new THREE.Vector3(), UP = V3().set(0, 1, 0), F = V3(), U = V3(), W = V3(), EYE = V3(), TO = V3(), B = V3(), BT = V3(), BU = V3(), S = V3(), L = V3()
const ease = (k, dt) => 1 - Math.exp(-k * dt)
/** Seconds of a change between two views. */
const CHANGE = 0.4
/** How much of the picture stays with the horizon while the plane leans. */
const LEVEL = 0.68
/** The view of the pilot: above and in front of his head, so that the nose and the wings are still there. */
const HEAD = [0, 0.98, -0.18]

export function createCamera(ctx, course) {
  const cam = ctx.camera, at = V3(), last = V3(), dir = V3(), up = V3()
  let craft = null, fresh = true, back = 10, fov = 58, mix = 0, look = 0, clock = 0, jolt = 0, shake = 0, orbit = 0, high = 2.1
  const c = {
    /** 0 behind the plane, 1 from the seat. */ view: 0,
    /** Looks back as long as it is held. */ back: false,
    /** After the finish: seconds since then, or null. The picture goes round the plane. */ honour: null,
    follow(k) { craft = k; fresh = true; c.honour = null; c.back = false; orbit = 0; mix = c.view; look = 0; jolt = 0 },
    /** The plane has been put somewhere else. */ cut() { fresh = true },
    /** A hit, in metres a second. */ hit(strength) { jolt = Math.min(1, Math.max(jolt, 0.25 + strength / 14)) },
    /** still: nothing flies any more, only the picture goes on. */
    frame(dt, still = false) {
      if (!craft) return
      const o = craft.model.object, m = craft.fly, wide = cam.aspect, tall = clamp((1.15 - wide) / 0.6), broad = clamp((wide - 2) / 1.5); clock += dt
      at.copy(o.position); F.set(0, 0, 1).applyQuaternion(o.quaternion); U.copy(UP).applyQuaternion(o.quaternion)
      const v = craft.velocity, V = v.length(); if (V > 8) W.copy(v).divideScalar(V); else W.copy(F)
      // On the ground and slow it looks where the nose points.
      const air = clamp((V - 12) / 25); W.lerp(F, 1 - air).normalize()
      if (fresh) { dir.copy(W); up.copy(UP).multiplyScalar(LEVEL).addScaledVector(U, 1 - LEVEL).normalize(); back = 10; shake = 0 }
      if (!still) { dir.lerp(W, ease(5.5, dt)).normalize(); S.copy(UP).multiplyScalar(LEVEL).addScaledVector(U, 1 - LEVEL); if (S.lengthSq() < 0.05) S.copy(up); up.lerp(S.normalize(), ease(craft.rolls > 0 ? 1.6 : 4.6, dt)).normalize(); back += (9.6 + (V - 100) * 0.032 * air + craft.ahead * 0.5 - back) * ease(3, dt); shake += (m.shake - shake) * ease(6, dt) }
      high += (2.15 + 1.1 * (1 - air) - high) * ease(2, dt)
      if (c.honour !== null) { c.honour += dt; orbit = smooth(clamp((c.honour - 0.15) / 2.8)) * 2.5 + Math.max(0, c.honour - 1.8) * 0.05 }
      look += ((c.back ? 1 : 0) - look) * ease(17, dt); if (look < 0.002) look = 0
      mix = clamp(mix + (Math.sign(c.view - mix) * dt) / CHANGE); if (fresh) mix = c.view

      const calm = smooth(clamp((c.honour ?? 0) / 2.2)), far = (back + 3.2 * tall + 0.6 * broad) * (1 + 0.25 * calm); S.copy(dir); const a = orbit + Math.PI * look; if (a) S.applyAxisAngle(up, a)
      EYE.copy(at).addScaledVector(S, -far).addScaledVector(up, high + 1.2 * tall); TO.copy(at).addScaledVector(S, 9 * (1 - calm)).addScaledVector(up, 0.7)
      let lens = 56 + clamp((V - 60) / 70, 0, 1.2) * 9 + 18 * tall - 9 * broad - 6 * calm; BU.copy(up)
      const w = smooth(mix) * (1 - calm)
      if (w > 0) {
        B.set(HEAD[0], HEAD[1], HEAD[2]).applyQuaternion(o.quaternion).add(at); BT.copy(F).lerp(W, 0.25).normalize(); if (look) BT.applyAxisAngle(U, Math.PI * look); BT.multiplyScalar(20).add(B); L.set(Math.sin(clock * 51), Math.sin(clock * 43 + 1), 0).multiplyScalar(0.006 * shake).applyQuaternion(o.quaternion); B.add(L)
        EYE.lerp(B, w); TO.lerp(BT, w); BU.lerp(U, w).normalize(); lens += (74 + 10 * tall - 10 * broad - lens) * w
      }
      // Rough air in the hands, and a hit that dies away.
      jolt *= Math.exp(-dt * 4.5); const k = still ? 0 : (0.035 * shake + 0.22 * jolt) * (1 - 0.7 * w); EYE.x += Math.sin(clock * 61) * k; EYE.y += Math.sin(clock * 53 + 1) * k; TO.x += Math.sin(clock * 61) * k * 0.5
      if (w < 0.5) EYE.y = Math.max(EYE.y, course.floor(EYE.x, EYE.z) + 1.1)
      cam.position.copy(EYE); cam.up.copy(BU); cam.lookAt(TO); cam.up.copy(UP)
      fov = fresh ? lens : fov + (lens - fov) * ease(6, dt); if (Math.abs(cam.fov - fov) > 0.002) { cam.fov = fov; cam.updateProjectionMatrix() } cam.updateMatrixWorld()
      // Blur is made for a sixtieth of a second, however many pictures the screen shows. Where the view jumps there is none.
      const moved = last.distanceTo(EYE); last.copy(EYE)
      ctx.renderer.post.motionBlur = fresh || still || ctx.renderer.quality < 1 ? 0 : 0.4 * clamp(1 / 60 / Math.max(dt, 1e-3), 0.3, 3) * (moved > 14 ? 0 : 1) * (1 - Math.min(1, Math.abs((c.back ? 1 : 0) - look) * 1.5)) ** 2
      fresh = false
    },
  }
  return c
}
