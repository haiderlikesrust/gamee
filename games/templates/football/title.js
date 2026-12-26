import { THREE } from '@ploot/engine'

// The title picture: your number nine in the light of the ground, keeping the ball up, and the others warming up behind him.

const HERO = { x: 0, z: -8, yaw: Math.PI + 0.35 }, BEAT = 0.72, G = 9.8
const man = (side, i, x, z, yaw, o = {}) => ({ side, i, x, z, vx: 0, vz: 0, yaw, act: 0, count: 0, b: 0, ready: false, holding: false, ...o })

export function createTitle(ctx, people, ball) {
  const hero = man(0, 4, HERO.x, HERO.z, HERO.yaw), mates = [man(0, 2, 3.6, 1.5, 2.7, { loop: [3.6, 1.5, 3.2, 0.9, 0] }), man(0, 3, -4.5, 5, 2.4, { loop: [-4.5, 5, 4, 0.8, 2] }), man(1, 1, 6.6, 7, 3.4), man(1, 2, 8.4, 8.6, 3.6), man(0, 0, -1.5, 15, 3.2)], figs = [[], []], at = new THREE.Vector3()
  for (const f of [hero, ...mates]) figs[f.side][f.i] = f
  let t = 0, beat = -1
  return {
    show(on) { if (on) return; people.hide() },
    update(dt) {
      t += dt; ball.visible = true
      // The ball rises from the boot and falls back onto it.
      const k = (t / BEAT) % 1, n = Math.floor(t / BEAT), up = k * BEAT, low = 0.52; at.set(HERO.x + Math.sin(HERO.yaw) * 0.46, low + G * 0.5 * up * (BEAT - up), HERO.z + Math.cos(HERO.yaw) * 0.46)
      ball.position.copy(at); ball.rotation.x -= dt * 3
      if (n !== beat && k > 1 - 0.13 / BEAT) { beat = n; hero.act = 6; hero.count = (hero.count + 1) & 7; hero.hit = 0.12 }
      for (const f of mates) if (f.loop) { const [cx, cz, r, w, p] = f.loop, a = t * w + p, v = r * w; f.x = cx + Math.cos(a) * r; f.z = cz + Math.sin(a) * r; f.vx = -Math.sin(a) * v; f.vz = Math.cos(a) * v; f.yaw = Math.atan2(f.vx, f.vz) }
      people.frame(dt, figs, ball.position)
    },
  }
}
/** The menu covers the left third on a desktop and the lower half on a phone. */
createTitle.view = { from: [1.5, 0.75, -11.6], look: [0.6, 1.2, -8], drift: 0.05, fov: 40, phone: { from: [0.2, 1.0, -12.4], look: [0.1, 0.85, -8], drift: 0.04, fov: 46 } }
