// @ts-nocheck: the project forbids unchecked array access, which makes geometry code unreadable.
/**
 * Builds the body of the wild boar out of the finished model. Run from the project folder:
 *   npx tsx assets-source/beast/boar/build.ts <folder with high.glb> [clay <folder for pictures>]     writes boar.beast, prints the numbers
 */
import { writeFileSync } from 'node:fs'
import { BONES, SIZE } from './bones'
import { fromGlb } from '../../../scripts/beast/glb'
import { LOOK, pack, unpack } from '../../../scripts/beast/pack'
import { sheet, shoot } from '../../../scripts/beast/view'
import { mix, unit } from '../../../scripts/beast/kit'
import { PLACES } from './bones'
const [src, what, folder] = process.argv.slice(2), at = (n) => BONES.find((b) => b.name === n).at, off = (p, d) => [p[0] + d[0], p[1] + d[1], p[2] + d[2]], soft = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
if (src) {
  const m = fromGlb(`${src}/high.glb`, {
    bones: BONES, size: SIZE, leave: ['eye', 'teeth'], places: PLACES, look: { nose: LOOK.nose, hoof: LOOK.claw, mouth: LOOK.wet, tusk: LOOK.horn, lid_edge: LOOK.wet }, levels: [6000, 1500, 350], shell: 3300,
    bumps: [[0, off(mix(at('thighHL'), at('shinHL'), 0.35), [0.02, 0, -0.08]), 0.17], [1, mix(at('shinHL'), at('cannonHL'), 0.32), 0.1], [2, mix(at('bladeFL'), at('armFL'), 0.45), 0.13], [3, mix(at('armFL'), at('forearmFL'), 0.55), 0.11], [4, mix(at('forearmFL'), at('cannonFL'), 0.22), 0.08]],
    // Bristles: the crest from the forehead to the loins, cheeks and throat, the seam of the belly, the brush of the tail.
    card: (p, n, bone) => {
      const [x, y, z] = p.map((v) => v / SIZE), top = soft(0.45, 0.9, n[1]) * soft(0.085, 0.02, x), crest = top * soft(-0.45, -0.1, z) * soft(0.72, 0.62, z)
      if (/^tail[23]/.test(bone)) return { chance: 0.8, long: 0.13, wide: 0.035, way: [0, -1, -0.15], rise: 0.35 }
      if (/^(ear|eye|lid|hoof|pastern|cannon|forearm|shin)/.test(bone)) return null
      if (crest > 0.05) return { chance: 1, long: 0.075 + 0.06 * crest, wide: 0.05, way: [0, 0.1, -1], rise: 0.75 }
      const low = soft(-0.25, -0.75, n[1]); if (z > 0.3 && z < 0.72 && low > 0.2) return { chance: 0.6, long: 0.07, wide: 0.045, way: [0, -0.5, -1], rise: 0.6 }
      if (z > 0.52 && z < 0.7 && x > 0.06 && y < 0.6) return { chance: 0.35, long: 0.06, wide: 0.045, way: [0.1, -0.5, -1], rise: 0.4 }
      if (low > 0.3 && z > -0.42 && z < 0.12) return { chance: 0.4, long: 0.06, wide: 0.045, way: [0, -0.3, -1], rise: 0.55 }
      return null
    },
  })
  const out = unit([0.93, 0.06, 0.35]), f = pack(m, BONES, { eye: { ball: 0.0155 * SIZE, out, ahead: [0.35, 0, 0.94], lid: 1.1 } }), u = unpack(f); writeFileSync(new URL('./boar.beast', import.meta.url), f); console.log(m.info, 'KB', f.length >> 10)
  if (what === 'clay') { const L = { W: 640, H: 480 }, B = { far: 7, high: 1.9, at: [0, 0.8, 0.1] }, H = { at: [0, 1.0, 1.25], high: 0.95, far: 3 }, mesh = (k) => ({ p: Array.from(u.p), n: Array.from(u.n), t: Array.from(k === 9 ? u.shell : u.levels[k]) }); await sheet(folder, [[0, 60, 8, B], [1, 60, 8, B], [2, 60, 8, B], [3, 60, 8, B], [9, 60, 8, B], [0, 90, 0, B], [0, 50, 5, H], [0, 0, 0, H], [1, 50, 5, H]].map(([k, turn, up, o]) => ({ shot: shoot(mesh(k), { turn, up, ...o, ...L }), text: '' })), 3) }
}
