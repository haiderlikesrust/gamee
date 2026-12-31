// @ts-nocheck: the project forbids unchecked array access, which makes geometry code unreadable.
/**
 * Builds the body of the brown bear out of the finished model. Run from the project folder:
 *   npx tsx assets-source/beast/bear/build.ts <folder with high.glb> [clay <file for pictures>]     writes bear.beast, prints the numbers
 */
import { writeFileSync } from 'node:fs'
import { BONES, PLACES, SIZE } from './bones'
import { fromGlb } from '../../../scripts/beast/glb'
import { LOOK, pack, unpack } from '../../../scripts/beast/pack'
import { sheet, shoot } from '../../../scripts/beast/view'
import { mix, unit } from '../../../scripts/beast/kit'
const [src, what, folder] = process.argv.slice(2), at = (n) => BONES.find((b) => b.name === n).at, off = (p, d) => [p[0] + d[0], p[1] + d[1], p[2] + d[2]], soft = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
/** The breast of the model ran from the chin straight down to the wrists. A bear is deep there: the skin hangs forward between the shoulders. */
const breast = (p, n) => { const front = soft(-0.45, 0.6, n[2] * 0.8 - n[1] * 0.6), k = front * soft(0.24, 0.5, p[1]) * soft(0.86, 0.56, p[1]) * soft(0.34, 0.56, p[2]) * soft(1.0, 0.68, p[2]) * soft(0.3, 0.1, Math.abs(p[0])); return [p[0], p[1] - 0.05 * k, p[2] + 0.07 * k] }
/** The skull: a step between forehead and muzzle, brows over the eyes, a muzzle that is a little higher and narrower at its tip, so that the nose grows out of it. */
const skull = (p) => { const [x, y, z] = p, X = Math.abs(x), brow = soft(0.9, 0.95, z) * soft(1.03, 0.985, z) * soft(0.862, 0.885, y) * soft(0.015, 0.045, X) * soft(0.12, 0.075, X), bridge = soft(1.0, 1.04, z) * soft(1.16, 1.09, z) * soft(0.79, 0.83, y) * soft(0.06, 0.02, X), cheek = soft(0.84, 0.9, z) * soft(1.02, 0.96, z) * soft(0.07, 0.12, X) * soft(0.9, 0.8, y); const lip = Math.max(0, z - 1.115), low = soft(0.69, 0.668, y); return [x * (1 + 0.05 * cheek), y + 0.012 * brow - 0.011 * bridge, z + 0.006 * brow - lip * (0.5 + 0.25 * low)] }
const shape = (p, n, bone, part) => {
  if (part === 'nose') return [p[0] * 0.95, 0.729 + (p[1] - 0.725) * 0.94, 1.125 + (p[2] - 1.125) * 0.92 - 0.031]
  if (/^ear/.test(bone) && p[1] > 0.93) { const s = p[0] < 0 ? -1 : 1; return [s * (0.138 + (p[0] * s - 0.146) * 0.86), 0.94 + (p[1] - 0.94) * 0.86, 0.843 + (p[2] - 0.843) * 0.86] }
  if (part === 'claw') return p
  return part === 'skin' ? skull(breast(p, n)) : p[1] < 0.72 && p[2] > 0.99 ? skull(p) : p
}
/** In the model the right ear and the middle of the face lie on one place of the atlas. The right ear moves onto the left one: they are mirror images. */
const move = (p, u, v) => (v > 0.795 && p[2] < 0.95 && u > 0.497 && u < 0.652 ? [u - 157.696 / 1024, v] : [u, v])
/** The breast hung on the forearms of the model and swung with them. It belongs to chest and neck. */
const no = (n) => BONES.findIndex((b) => b.name === n), ARMS = new Set(['armFL', 'armFR', 'forearmFL', 'forearmFR', 'cannonFL', 'cannonFR'].map(no)), bind = (p, rows) => {
  const k = soft(0.115, 0.055, Math.abs(p[0])) * soft(0.4, 0.48, p[2]) * soft(0.27, 0.35, p[1]); if (!k) return rows
  const r = new Map(); let s = 0; const put = (b, w) => r.set(b, (r.get(b) ?? 0) + w); for (const [b, w] of rows) if (ARMS.has(b)) { s += w * k; put(b, w * (1 - k)) } else put(b, w)
  const t = soft(0.5, 0.72, p[2]); put(no('chest2'), s * (1 - t)); put(no('neck1'), s * t); const l = [...r].sort((a, b) => b[1] - a[1]).slice(0, 4); while (l.length < 4) l.push([0, 0]); return l
}
if (src) {
  const m = fromGlb(`${src}/high.glb`, {
    bones: BONES, size: SIZE, leave: ['eye', 'teeth'], places: PLACES, look: { nose: LOOK.nose, claw: LOOK.claw, mouth: LOOK.wet, lid_edge: LOOK.wet }, levels: [6000, 1500, 350], shell: 3200, shape, move, bind,
    bumps: [[0, off(mix(at('thighHL'), at('shinHL'), 0.3), [0.03, 0, -0.08]), 0.3], [1, mix(at('shinHL'), at('cannonHL'), 0.3), 0.15], [2, mix(at('bladeFL'), at('armFL'), 0.45), 0.26], [3, mix(at('armFL'), at('forearmFL'), 0.55), 0.19], [4, mix(at('forearmFL'), at('cannonFL'), 0.25), 0.13]],
    // Long hair in layers: hump and neck, cheeks, breast, the long skirt of the belly, breeches.
    card: (p, n, bone) => {
      const [x, y, z] = p.map((v) => v / SIZE)
      if (/^(ear|eye|lid|hoof|pastern|cannon|forearm|jaw|tail)/.test(bone)) return null
      if (z > 0.83 && z < 0.95 && x > 0.12 && y < 0.93 && y > 0.68) return { chance: 0.8, long: 0.09, wide: 0.05, way: [0.2, -0.7, -1], rise: 0.36 }
      if (/^head/.test(bone)) return null
      if (z > 0.42 && z <= 0.88 && y > 0.5) return { chance: 0.8, long: 0.14, wide: 0.075, way: n[1] < 0.2 ? [0, -1, -0.55] : [0, -0.3, -1], rise: 0.36 }
      if (z > 0.15 && z <= 0.42 && n[1] > 0.1 && y > 0.85) return { chance: 0.75, long: 0.15, wide: 0.08, way: [0.15, -0.3, -1], rise: 0.4 }
      if (/^(arm|shin)/.test(bone)) return null
      if (n[1] < -0.35 && y > 0.25 && z < 0.4 && z > -0.45) return { chance: 0.7, long: 0.15, wide: 0.08, way: [0, -0.6, -1], rise: 0.4 }
      if (z < -0.5 && y < 0.75 && y > 0.3 && n[2] < -0.3) return { chance: 0.6, long: 0.14, wide: 0.08, way: [0, -1, -0.25], rise: 0.36 }
      if (y > 0.42) return { chance: 0.42, long: 0.13, wide: 0.08, way: n[1] > 0.5 ? [0, 0, -1] : [0, -1, -0.4], rise: 0.34 }
      return null
    },
  })
  const out = unit([0.62, 0.1, 0.78]), f = pack(m, BONES, { eye: { ball: 0.0155 * SIZE, out, ahead: [0.36, 0, 0.93], lid: 1.1 } }), u = unpack(f); writeFileSync(new URL('./bear.beast', import.meta.url), f); console.log(m.info, 'KB', f.length >> 10)
  if (what === 'clay') { const L = { W: 640, H: 440 }, B = { far: 9, high: 2.3, at: [0, 0.82, 0.2] }, H = { at: [0, 1.25, 1.4], high: 1.0, far: 4 }, mesh = (k) => ({ p: Array.from(u.p), n: Array.from(u.n), t: Array.from(k === 9 ? u.shell : u.levels[k]) }); await sheet(folder, [[0, 90, 0, B], [0, 0, 0, B], [0, 180, 0, B], [0, 45, 8, B], [0, 90, 0, { at: [0, 1.2, 1.55], high: 0.62, far: 4 }], [0, 0, 0, H], [0, 45, 5, H], [1, 45, 8, B], [2, 45, 8, B]].map(([k, turn, up, o]) => ({ shot: shoot(mesh(k), { turn, up, ...o, ...L }), text: '' })), 3) }
}
