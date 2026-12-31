import { effects, PlaneAir, Rng } from '@ploot/engine'

// What the planes do to the air: smoke in the colours of the coin, vapour from the wing tips in a hard bend, spray low over the water, flames
// from the pipes. All of it is worked out from the flight itself (PlaneAir of the engine). And cloth and dust where something is hit.

const own = new Rng(1), r = () => own.next()

export function createEffects(ctx, scene, planes) {
  const air = new PlaneAir(ctx, planes.pool.map((c) => c.hero), 8), fx = effects(ctx, { wind: [1.6, 0, 1], lamps: 0 }), S = fx.sprites
  const puff = (at, n, colour, wide, up, v) => { const sun = 0.8; for (let k = 0; k < n; k++) { const s = S.next('smoke'), a = r() * 6.283, q = r() * wide; s.x = at.x + Math.cos(a) * q; s.y = at.y + (r() - 0.3) * wide; s.z = at.z + Math.sin(a) * q; s.vx = v.x + Math.cos(a) * 5; s.vz = v.z + Math.sin(a) * 5; s.vy = up * r(); s.size = 0.8 + r() * 1.3; s.grow = 6 + r() * 5; s.life = 1.2 + r() * 1.5; s.alpha = 0.4; s.drag = 1.8; s.lift = 0.2; s.wind = 0.8; s.shade = sun; s.soft = 0.8; s.color(colour, 0.08); S.put() } }
  return {
    air,
    /** A new flight: the air forgets what was before. */
    begin() { for (let i = 0; i < planes.pool.length; i++) air.lift(i); for (const c of planes.on) { const t = air.smoke.tint[c.index]; if (c.own) t.setRGB(0.95, 0.93, 0.9); else t.set(c.paint).lerp(WHITE(t), 0.35) } fx.sync(); ctx.renderer.cutTo?.() },
    /** Colour of the own smoke. */ tint(colour) { const c = planes.on.find((q) => q.own); if (c) air.smoke.tint[c.index].set(colour) },
    /** Put back on the course: no trail between the two places. */
    cut(craft) { const c = planes.on.find((q) => q.craft === craft); if (c) air.lift(c.index) },
    /** Once a step of the game, after every plane has moved. */
    step() { for (const c of planes.on) if (c.craft?.fly) air.follow(c.index, c.craft.fly, c.craft.puff) },
    /** Struck the ground or the water. */
    knock(at, strength, craft) { const v = craft.velocity, wet = scene.course.floor(at.x, at.z) <= 0; puff(at, Math.min(26, 8 + strength), wet ? '#eef2f4' : '#a08c70', 2.5, 9, { x: v.x * 0.35, z: v.z * 0.35 }) },
    /** Once a picture, after the camera. */
    frame() { air.update(scene.time) },
  }
}
const WHITE = (t) => t.clone().setRGB(1, 1, 1)
