// @ts-nocheck: the project forbids unchecked array access, which makes geometry code unreadable.
/**
 * Builds the body of the wolf out of the finished model. Run from the project folder:
 *   npx tsx assets-source/beast/wolf/build.ts <folder with high.glb> [clay <folder for pictures>]     writes wolf.beast, prints the numbers
 */
import { writeFileSync } from 'node:fs'
import { BONES, PLACES, SIZE } from './bones'
import { fromGlb } from '../../../scripts/beast/glb'
import { LOOK, pack, unpack } from '../../../scripts/beast/pack'
import { sheet, shoot } from '../../../scripts/beast/view'
import { mix, unit } from '../../../scripts/beast/kit'
const [src, what, folder] = process.argv.slice(2), at = (n) => BONES.find((b) => b.name === n).at, small = (n) => at(n).map((v) => v / SIZE), off = (p, d) => [p[0] + d[0], p[1] + d[1], p[2] + d[2]], soft = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
/** The line of the tail, metres of the living animal, and how thick it is along it: the model has only its thin core. It hangs, it is no brush like that of a fox. */
const LINE = [[0, 0.655, -0.425], [0, 0.6, -0.47], [0, 0.538, -0.505], [0, 0.46, -0.528], [0, 0.384, -0.541], [0, 0.31, -0.551], [0, 0.236, -0.559]], THICK = [[0, 0.03], [0.12, 0.034], [0.35, 0.043], [0.6, 0.047], [0.8, 0.04], [0.93, 0.024], [1, 0.004]]
const long = LINE.slice(1).map((p, i) => Math.hypot(p[1] - LINE[i][1], p[2] - LINE[i][2])), all = long.reduce((a, b) => a + b, 0), thick = (t) => { const i = Math.max(0, THICK.findIndex((q) => q[0] >= t) - 1), a = THICK[i], b = THICK[i + 1]; return a[1] + (b[1] - a[1]) * soft(a[0], b[0], t) }
export const along = (p) => { let best = 9, out = null, run = 0; for (let i = 0; i < long.length; i++) { const a = LINE[i], b = LINE[i + 1], d = [b[1] - a[1], b[2] - a[2]], t = Math.min(1, Math.max(0, ((p[1] - a[1]) * d[0] + (p[2] - a[2]) * d[1]) / long[i] ** 2)), y = a[1] + d[0] * t, z = a[2] + d[1] * t, w = Math.hypot(p[0], p[1] - y, p[2] - z); if (w < best) { best = w; out = { t: (run + t * long[i]) / all, y, z, way: [d[0] / long[i], d[1] / long[i]] } } run += long[i] } return { ...out, far: best } }
const tail = (p) => { const q = along(p), k = soft(0, 0.16, q.t); if (q.t >= 0.999) return p; let r = [p[0], p[1] - q.y, p[2] - q.z]; const s = r[1] * q.way[0] + r[2] * q.way[1]; r = [r[0], r[1] - s * q.way[0], r[2] - s * q.way[1]]; const l = Math.hypot(...r); if (l < 1e-5) return p; const w = l + (Math.max(l, thick(q.t)) - l) * k; return [r[0] / l * w, q.y + r[1] / l * w + s * q.way[0], q.z + r[2] / l * w + s * q.way[1]] }
/** The lower legs of the model are sausages: drawn in round their bones, most in the middle. The nose sat on the muzzle like a cap: smaller and set back into it. */
const slim = (p, a, b, much) => { const side = p[0] < 0 ? -1 : 1, d = [(b[0] - a[0]) * side, b[1] - a[1], b[2] - a[2]], l2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2, t = Math.min(1, Math.max(0, ((p[0] - a[0] * side) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]) / l2)), k = 1 - much * soft(0, 0.3, t) * soft(1, 0.8, t), c = [a[0] * side + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t]; return [c[0] + (p[0] - c[0]) * k, c[1] + (p[1] - c[1]) * k, c[2] + (p[2] - c[2]) * k] }
const LIMB = { forearmF: ['forearmFL', 'cannonFL', 0.2], cannonF: ['cannonFL', 'pasternFL', 0.1], cannonH: ['cannonHL', 'pasternHL', 0.2], shinH: ['shinHL', 'cannonHL', 0.1] }
const shape = (p, n, bone, part) => { if (part === 'nose') return [p[0] * 0.92, 0.7615 + (p[1] - 0.761) * 0.95, p[2] - 0.0135]; if (/^tail/.test(bone)) return tail(p); const l = LIMB[bone.slice(0, -1)]; return l ? slim(p, small(l[0]), small(l[1]), l[2]) : p }
/** In the model the right ear and the middle of the face lie on one place of the atlas. The right ear moves onto the left one: they are mirror images. */
const move = (p, u, v) => (v > 0.795 && p[2] < 0.585 && u > 0.497 && u < 0.645 ? [u - 157.696 / 1024, v] : [u, v])
if (src) {
  const m = fromGlb(`${src}/high.glb`, {
    bones: BONES, size: SIZE, leave: ['eye', 'teeth'], places: PLACES, look: { nose: LOOK.nose, claw: LOOK.claw, mouth: LOOK.wet, lid_edge: LOOK.wet }, levels: [6000, 1500, 350], shell: 3200, shape, move,
    bumps: [[0, off(mix(at('thighHL'), at('shinHL'), 0.35), [0.02, 0, -0.08]), 0.18], [1, mix(at('shinHL'), at('cannonHL'), 0.3), 0.1], [2, mix(at('bladeFL'), at('armFL'), 0.45), 0.15], [3, mix(at('armFL'), at('forearmFL'), 0.55), 0.11], [4, mix(at('forearmFL'), at('cannonFL'), 0.2), 0.07]],
    // Long hair in layers: cheeks, the heavy collar round the whole neck, breast, withers and saddle, breeches, belly, tail.
    card: (p, n, bone) => {
      const [x, y, z] = p.map((v) => v / SIZE)
      if (/^tail/.test(bone)) { const q = along([x, y, z]); return { chance: q.t < 0.1 ? 0.5 : 0.9, long: 0.14 + 0.06 * soft(0.2, 0.7, q.t), wide: 0.07, way: [0, q.way[0], q.way[1]], rise: 0.32 } }
      if (/^(ear|eye|lid|hoof|pastern|cannon|forearm|shin|jaw)/.test(bone)) return null
      if (z > 0.5 && z < 0.585 && x > 0.06 && y < 0.875) return { chance: 0.6, long: 0.105, wide: 0.06, way: [0.4, -0.6, -1], rise: 0.45 }
      if (z > 0.24 && z <= 0.52 && y > 0.52) return { chance: 0.62, long: 0.15, wide: 0.075, way: n[1] < 0.1 ? [0, -1, -0.75] : [0, -0.45, -1], rise: 0.42 }
      if (z > 0.1 && z <= 0.24 && n[1] > 0) return { chance: 0.42, long: 0.13, wide: 0.07, way: [0, -0.35, -1], rise: 0.36 }
      if (z < -0.36 && y < 0.6 && y > 0.36 && n[2] < -0.4) return { chance: 0.45, long: 0.11, wide: 0.06, way: [0, -1, -0.3], rise: 0.36 }
      if (n[1] > 0.5 && z < 0.24) return { chance: 0.34, long: 0.115, wide: 0.065, way: [0, 0.05, -1], rise: 0.33 }
      if (n[1] < -0.5 && z < 0.2 && y > 0.36) return { chance: 0.4, long: 0.1, wide: 0.06, way: [0, -0.3, -1], rise: 0.42 }
      return null
    },
  })
  const out = unit([0.66, 0.1, 0.74]), f = pack(m, BONES, { eye: { ball: 0.0118 * SIZE, out, ahead: [0.36, 0, 0.93], lid: 1.1 } }), u = unpack(f); writeFileSync(new URL('./wolf.beast', import.meta.url), f); console.log(m.info, 'KB', f.length >> 10)
  if (what === 'clay') { const L = { W: 640, H: 480 }, B = { far: 7, high: 2.1, at: [0, 0.78, 0.05] }, H = { at: [0, 1.32, 1.0], high: 0.75, far: 3 }, mesh = (k) => ({ p: Array.from(u.p), n: Array.from(u.n), t: Array.from(k === 9 ? u.shell : u.levels[k]) }); await sheet(folder, [[0, 60, 8, B], [1, 60, 8, B], [2, 60, 8, B], [3, 60, 8, B], [9, 60, 8, B], [0, 90, 0, B], [0, 50, 5, H], [0, 0, 0, H], [0, 150, 15, B]].map(([k, turn, up, o]) => ({ shot: shoot(mesh(k), { turn, up, ...o, ...L }), text: '' })), 3) }
}
