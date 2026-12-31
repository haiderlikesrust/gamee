// @ts-nocheck: the project forbids unchecked array access, which makes geometry code unreadable.
/**
 * Builds the body of the fox out of the finished model. Run from the project folder:
 *   npx tsx assets-source/beast/fox/build.ts <folder with high.glb> [clay <folder for pictures>]     writes fox.beast, prints the numbers
 */
import { writeFileSync } from 'node:fs'
import { BONES, PLACES, SIZE } from './bones'
import { fromGlb } from '../../../scripts/beast/glb'
import { LOOK, pack, unpack } from '../../../scripts/beast/pack'
import { sheet, shoot } from '../../../scripts/beast/view'
import { mix, unit } from '../../../scripts/beast/kit'
const [src, what, folder] = process.argv.slice(2), at = (n) => BONES.find((b) => b.name === n).at, off = (p, d) => [p[0] + d[0], p[1] + d[1], p[2] + d[2]], soft = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
/** The line of the tail, metres of the living animal, and how thick the brush is along it. The model has only its thin core; the hair of the shells is not long enough for a brush, so the body of the brush is drawn as a body. */
const LINE = [[0, 0.337, -0.235], [0, 0.306, -0.3], [0, 0.261, -0.34], [0, 0.211, -0.38], [0, 0.158, -0.42], [0, 0.118, -0.45], [0, 0.074, -0.486]], THICK = [[0, 0.018], [0.1, 0.029], [0.28, 0.043], [0.5, 0.053], [0.72, 0.054], [0.88, 0.041], [0.96, 0.022], [1, 0.003]]
const long = LINE.slice(1).map((p, i) => Math.hypot(p[1] - LINE[i][1], p[2] - LINE[i][2])), all = long.reduce((a, b) => a + b, 0), thick = (t) => { const i = Math.max(0, THICK.findIndex((q) => q[0] >= t) - 1), a = THICK[i], b = THICK[i + 1]; return a[1] + (b[1] - a[1]) * soft(a[0], b[0], t) }
export const along = (p) => { let best = 9, out = null, run = 0; for (let i = 0; i < long.length; i++) { const a = LINE[i], b = LINE[i + 1], d = [b[1] - a[1], b[2] - a[2]], t = Math.min(1, Math.max(0, ((p[1] - a[1]) * d[0] + (p[2] - a[2]) * d[1]) / long[i] ** 2)), y = a[1] + d[0] * t, z = a[2] + d[1] * t, w = Math.hypot(p[0], p[1] - y, p[2] - z); if (w < best) { best = w; out = { t: (run + t * long[i]) / all, y, z, way: [d[0] / long[i], d[1] / long[i]] } } run += long[i] } return { ...out, far: best } }
const brush = (p, n, bone) => { if (!/^tail/.test(bone)) return p; const q = along(p), k = soft(0, 0.14, q.t); if (q.t >= 0.999) return p; let r = [p[0], p[1] - q.y, p[2] - q.z]; const s = r[1] * q.way[0] + r[2] * q.way[1]; r = [r[0], r[1] - s * q.way[0], r[2] - s * q.way[1]]; const l = Math.hypot(...r); if (l < 1e-5) return p; const w = l + (Math.max(l, thick(q.t)) - l) * k; return [r[0] / l * w, q.y + r[1] / l * w + s * q.way[0], q.z + r[2] / l * w + s * q.way[1]] }
if (src) {
  const m = fromGlb(`${src}/high.glb`, {
    bones: BONES, size: SIZE, leave: ['eye', 'teeth'], places: PLACES, look: { nose: LOOK.nose, claw: LOOK.claw, mouth: LOOK.wet, lid_edge: LOOK.wet }, levels: [6000, 1500, 350], shell: 3000, shape: brush,
    bumps: [[0, off(mix(at('thighHL'), at('shinHL'), 0.35), [0.02, 0, -0.08]), 0.15], [1, mix(at('shinHL'), at('cannonHL'), 0.3), 0.08], [2, mix(at('bladeFL'), at('armFL'), 0.45), 0.12], [3, mix(at('armFL'), at('forearmFL'), 0.55), 0.09], [4, mix(at('forearmFL'), at('cannonFL'), 0.2), 0.06]],
    // Long hair: the brush, the ruff of cheeks and throat, chest, the breeches behind the thighs, a little on back and belly.
    card: (p, n, bone) => {
      const [x, y, z] = p.map((v) => v / SIZE)
      if (/^tail/.test(bone)) { const q = along([x, y, z]); return { chance: q.t < 0.08 ? 0.5 : 0.95, long: 0.17 + 0.07 * soft(0.2, 0.7, q.t), wide: 0.075, way: [0, q.way[0], q.way[1]], rise: 0.42 } }
      if (/^(ear|eye|lid|hoof|pastern|cannon|forearm|shin|jaw)/.test(bone)) return null
      if (z > 0.27 && z < 0.335 && x > 0.035 && y < 0.455) return { chance: 0.6, long: 0.085, wide: 0.05, way: [0.35, -0.55, -1], rise: 0.45 }
      if (z > 0.1 && z < 0.3 && n[1] < 0.15 && y < 0.4) return { chance: 0.55, long: 0.1, wide: 0.055, way: [0, -1, -0.7], rise: 0.42 }
      if (z < -0.2 && y < 0.34 && y > 0.2 && n[2] < -0.4) return { chance: 0.5, long: 0.09, wide: 0.05, way: [0, -1, -0.3], rise: 0.4 }
      if (n[1] > 0.55 && z < 0.24) return { chance: 0.3, long: 0.085, wide: 0.05, way: [0, 0.05, -1], rise: 0.35 }
      if (n[1] < -0.5 && z < 0.1 && y > 0.2) return { chance: 0.45, long: 0.08, wide: 0.05, way: [0, -0.3, -1], rise: 0.45 }
      return null
    },
  })
  const out = unit([0.8, 0.12, 0.58]), f = pack(m, BONES, { eye: { ball: 0.0092 * SIZE, out, ahead: [0.42, 0, 0.9], lid: 1.1 } }), u = unpack(f); writeFileSync(new URL('./fox.beast', import.meta.url), f); console.log(m.info, 'KB', f.length >> 10)
  if (what === 'clay') { const L = { W: 640, H: 480 }, B = { far: 7, high: 2.2, at: [0, 0.8, -0.1] }, H = { at: [0, 1.4, 1.1], high: 0.8, far: 3 }, mesh = (k) => ({ p: Array.from(u.p), n: Array.from(u.n), t: Array.from(k === 9 ? u.shell : u.levels[k]) }); await sheet(folder, [[0, 60, 8, B], [1, 60, 8, B], [2, 60, 8, B], [3, 60, 8, B], [9, 60, 8, B], [0, 90, 0, B], [0, 50, 5, H], [0, 0, 0, H], [0, 150, 15, B]].map(([k, turn, up, o]) => ({ shot: shoot(mesh(k), { turn, up, ...o, ...L }), text: '' })), 3) }
}
