import { Rng } from '@ploot/engine'
import { WOLF } from './tune.js'

// Blood, as in a nature film: a patch in the coat that grows where the bullet or the teeth went in, drops on the way of an animal that runs on,
// a pool where it lies and dark muzzles at the meal. All of it is picture: the run never asks for it, and with the dial at 0 there is none.
// The patch is kept by its place on the animal (metres beside, over and ahead of its middle, divided by its size), the engine lays it into the coat.

const SPREAD = { lungs: 0.17, neck: 0.16, body: 0.14, leg: 0.1 }, LOSES = { lungs: 1, neck: 1, body: 0.55, leg: 0.35 }
export function createBlood({ land, blood, deer }) {
  const dice = new Rng(43), all = new Set(), ink = blood, add = (m, w) => { m.at.wounds = [...(m.at.wounds ?? []), { age: 0, ...w }]; all.add(m) }, off = (r) => dice.range(-r, r)
  return {
    clear() { all.clear(); ink.clear() },
    /** at: where the bullet met it, way: where it flew. */
    hit(m, zone, at, way) { const s = m.at, c = Math.cos(s.yaw), n = Math.sin(s.yaw), dx = at.x - s.x, dz = at.z - s.z, k = m.size; add(m, { x: (c * dx - n * dz) / k, y: (at.y - land.height(s.x, s.z)) / k, z: (n * dx + c * dz) / k, r: SPREAD[zone] ?? 0.12 }); if (ink.much) { deer.stir.spray(at, way); ink.add(at.x + way.x * 0.7, at.z + way.z * 0.7, dice.range(0.35, 0.5), 1) } },
    /** One step of the way of an animal that was hit, n: how many before it. Fewer and fewer the longer it runs. */
    drip(m, p, n) { const much = (LOSES[m.hit?.zone] ?? 0.6) * Math.max(0.25, 1 - n * 0.03); if (dice.next() > much + 0.15) return; ink.add(p.x + off(0.2), p.z + off(0.2), dice.range(0.16, 0.3) * (0.7 + 0.5 * much), much > 0.7 && n < 9 ? 1 : 0); if (n < 4 && much > 0.8) ink.add(p.x + off(0.3), p.z + off(0.3), dice.range(0.3, 0.45), 2, p.yaw) },
    /** A wolf has it. */
    bite(m, spot, side) { const [x, y, z] = WOLF.bite.skin[spot]; add(m, { x: x * side, y, z, r: spot === 'neck' ? 0.27 : 0.2, age: 3 }) },
    /** It lies: what runs out under it. torn: where wolves pulled it down there is more, and the leaves are smeared. */
    lies(m, torn = false) {
      const s = m.at, w = m.at.wounds?.at(-1), k = m.size, up = -(s.side || 1), c = Math.cos(s.yaw), n = Math.sin(s.yaw), put = (x, z, size, kind, yaw, grows) => ink.add(s.x + (c * x + n * z) * k, s.z + (c * z - n * x) * k, size * k, kind, yaw, grows)
      if (!torn) { if (w) put(up * 0.25 + off(0.05), w.z, 0.55, 3, undefined, 16); return }
      // The other side of the neck, where the second one holds on now, and the breast.
      add(m, { x: up * 0.06, y: 1.22, z: 0.56, r: 0.34, age: 2 }); add(m, { x: up * 0.15, y: 0.82, z: 0.3, r: 0.3 })
      // It has come to lie a little beside where it stood, so the pool comes out from under it there.
      put(up * 0.95, 0.85, 1.9, 3, undefined, 8); put(up * 0.7, 1.55, 1.4, 3, undefined, 6); put(up * 0.75, 0.15, 0.9, 3, undefined, 11); put(up * 1.15, 0.5, 1, 2, s.yaw + 0.5); put(up * 1.05, 1.3, 0.9, 2, s.yaw - 0.7); for (let i = 0; i < 9; i++) put(up * dice.range(-0.5, 1.8), dice.range(-0.7, 2.1), dice.range(0.4, 0.8), i % 2)
    },
    frame(dt) {
      for (const m of all) { for (const w of m.at.wounds) w.age += dt; const s = m.at; if (!s.pulled) continue; m.drops ??= { x: s.x, z: s.z }; if (Math.hypot(s.x - m.drops.x, s.z - m.drops.z) < 0.7) continue; m.drops = { x: s.x, z: s.z }; ink.add(s.x - Math.sin(s.yaw) * 0.5 + off(0.2), s.z - Math.cos(s.yaw) * 0.5 + off(0.2), dice.range(0.2, 0.42), dice.int(0, 1)) }
      ink.frame(dt)
    },
  }
}
