import { clamp, Rng, smooth, effects, sparks, THREE } from '@ploot/engine'

// What the rails and the others strike off a bike: sparks and a puff of dust. Smoke, rubber, flames, dust of the wheels and the sparks of
// knee and pegs belong to the bike itself (BikeAir of the engine, see bikes.js).

const AT = new THREE.Vector3(), D = new THREE.Vector3()
// Chance of its own, because Math.random() belongs to the run: our server plays it again without any picture.
const own = new Rng(1), r = () => own.next()

export function createEffects(ctx, scene) {
  const fx = effects(ctx, { wind: [0.9, 0, 0.5], lamps: 0 }), S = fx.sprites
  const light = (s, x, y, z) => scene.sunny(x, y, z) * (scene.course.dim(s) < 0.5 ? 0.1 : 1)
  return {
    begin() { fx.sync() },
    /** Metal on metal. at: where, away: out of the wall or the other bike. */
    knock(at, nx, nz, strength, craft) {
      const v = craft.velocity, n = Math.min(22, (strength * 2.2 + Math.hypot(v.x, v.z) * 0.1) * fx.share(at.x, at.y, at.z)); if (n < 1) return
      AT.set(at.x - nx * 0.3, at.y + 0.45 + r() * 0.2, at.z - nz * 0.3); D.set(v.x * 0.035 + nx * 0.35, 0.35, v.z * 0.035 + nz * 0.35); sparks(ctx, AT, D, n, 0.7 + Math.min(0.6, strength * 0.05))
      if (strength > 4) { const s = S.next('smoke'); s.x = AT.x; s.y = AT.y; s.z = AT.z; s.vx = v.x * 0.3 + nx; s.vz = v.z * 0.3 + nz; s.vy = 0.5; s.size = 0.25; s.grow = 3.4; s.life = 1; s.alpha = 0.2 * smooth(clamp(strength / 8)); s.color('#9d9488'); s.shade = light(craft.spot.s, at.x, at.y, at.z); S.put() }
    },
  }
}
