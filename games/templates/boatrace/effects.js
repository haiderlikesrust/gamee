import { clamp, effects, Rng, smooth, Spray, THREE } from '@ploot/engine'

// What the hulls and the engines do to water and air: wake, spray, a splash at every hit, and the smoke of cold engines at the start.
// Wake and spray are worked out step by step from the hull itself, so they are where the water really was hit.

const V3 = () => new THREE.Vector3(), AT = V3(), D = V3()
// Chance of its own, because Math.random() belongs to the run: our server plays it again without any smoke.
const own = new Rng(1), r = () => own.next()
const step = (a, b, x) => smooth(clamp((x - a) / (b - a)))
/** 0 to 1: how hard a boat pushes off from standing. Then the engines smoke and the water boils behind it. */
export const kick = (craft) => (craft.enabled ? step(0.35, 0.9, craft.throttle) * (1 - step(4, 15, craft.speed)) : step(0.25, 0.8, craft.throttle) * 0.6)

export function createEffects(ctx, scene, boats) {
  const fx = effects(ctx, { wind: [1.6, 0, 1], lamps: 0 }), S = fx.sprites, { wake } = scene, spray = new Spray(ctx, wake.uniforms.tFoam.value, 8); spray.wind.set(1.6, 0, 1)
  let list = []
  const api = {
    spray,
    /** A new race, or the title: the sea forgets what was before. */
    begin() { list = boats.on.map((c) => ({ c, owed: 0 })); wake.clear(); for (let i = 0; i < 8; i++) spray.lift(i); wake.first = Math.max(0, boats.on.findIndex((c) => c.own)); fx.sync(); ctx.renderer.cutTo?.() },
    /** Put back between the buoys: no wake between the two places. */
    cut(craft) { const i = boats.on.findIndex((c) => c.craft === craft); if (i >= 0) { wake.lift(i); spray.lift(i) } },
    /** Once a step of the game, after every boat has moved. */
    step() { for (let i = 0; i < boats.on.length; i++) { const k = boats.on[i].craft; if (!k?.hull) continue; wake.follow(i, k.hull); spray.follow(i, k.hull, k.enabled ? k.throttle : 0) } },
    /** Hull on hull or on rock: water flies. at: where, nx nz: away from it. */
    knock(at, nx, nz, strength, craft) {
      const n = Math.min(14, (2 + strength * 1.6) * fx.share(at.x, at.y, at.z)), v = craft.velocity, sun = scene.sunny(at.x, 1, at.z)
      for (let k = 0; k < n; k++) { const s = S.next('smoke'), a = r() * 6.283; s.x = at.x + (r() - 0.5) * 1.5; s.y = scene.sea.height(at.x, at.z) + 0.2; s.z = at.z + (r() - 0.5) * 1.5; s.vx = v.x * 0.45 + nx * 2 + Math.cos(a) * 1.6; s.vz = v.z * 0.45 + nz * 2 + Math.sin(a) * 1.6; s.vy = 2 + r() * (1.5 + strength * 0.5); s.size = 0.35 + r() * 0.4; s.grow = 3; s.life = 0.6 + r() * 0.6; s.alpha = 0.3; s.drag = 0.8; s.lift = -6; s.wind = 0.4; s.shade = sun; s.color('#eef2f4', 0.04); S.put() }
    },
    /** Once a picture. eye: the camera. */
    frame(dt) {
      spray.update(scene.time); if (dt <= 0) return
      for (const k of list) {
        const { c } = k, craft = c.craft; if (!craft || c.far > 160) continue; const power = kick(craft); if (power < 0.03) { k.owed = 0; continue }
        const o = c.hero.object.position, sun = scene.sunny(o.x, 2, o.z), v = craft.velocity; k.owed += dt * power * 26 * fx.share(o.x, o.y, o.z)
        while (k.owed >= 1) {
          k.owed--; boats.point(c, r() < 0.5 ? 'drive left' : 'drive right', AT); boats.nose(c, D).negate(); const s = S.next('smoke')
          s.x = AT.x + (r() - 0.5) * 0.4; s.y = AT.y + 0.45; s.z = AT.z + (r() - 0.5) * 0.4; s.vx = v.x * 0.5 + D.x * (3 + 4 * power) + (r() - 0.5); s.vz = v.z * 0.5 + D.z * (3 + 4 * power) + (r() - 0.5); s.vy = 0.5 + r() * 0.8
          s.size = 0.3 + r() * 0.25; s.grow = 5.5 + r() * 3; s.rush = 1.6; s.life = 1.6 + r() * 1.8; s.alpha = (0.07 + 0.16 * power) * (0.6 + r() * 0.6); s.fadeIn = 0.06; s.fadeOut = 0.25; s.drag = 1.3; s.lift = 0.35; s.wind = 0.9; s.swirl = 0.35; s.floor = 0.1; s.shade = sun; s.soft = 0.6; s.color(r() < 0.4 ? '#9aa0a6' : '#cfd6dc', 0.06); S.put()
        }
      }
    },
  }
  ctx.scene.add(spray.object); return api
}
