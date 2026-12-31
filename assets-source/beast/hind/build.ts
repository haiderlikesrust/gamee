// @ts-nocheck: the project forbids unchecked array access, which makes geometry code unreadable.
/**
 * Builds the body of the hind and tests it. Run from the project folder:
 *   npx tsx assets-source/beast/hind/build.ts file            writes hind.beast, prints the numbers
 *   npx tsx assets-source/beast/hind/build.ts clay <folder>   directions and head as pictures in plain clay
 * The movements that settle the weights at the joints are those of the stag (stag/poses.json), moved to her joints.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { hind, touch } from './shape'
import { BONES } from './bones'
import { BONES as STAG } from '../stag/bones'
import { build } from '../../../scripts/beast/hoof'
import { make, pack, rotate, unpack, volume } from '../../../scripts/beast/pack'
import { sheet, shoot } from '../../../scripts/beast/view'
import { add, check, sub } from '../../../scripts/beast/kit'
const [what = 'file', folder = '.'] = process.argv.slice(2), quick = process.argv.includes('quick')
const poses = JSON.parse(readFileSync(new URL('../stag/poses.json', import.meta.url), 'utf8')).fit.map(({ pose }) => BONES.map((b, i) => { const a = pose.slice(i * 7, i * 7 + 7), k = 1 / Math.hypot(a[0], a[1], a[2], a[3]), q = a.slice(0, 4).map((v) => v * k); return { q, at: add(a.slice(4), rotate(q, sub(b.at, STAG[i].at))) } }))
const m = make(build(hind), BONES, { mouth: 27, head: 20, touch, quick, light: !quick, sew: true, poses }), f = pack(m, BONES, { eye: { ball: hind.eye.ball, out: hind.eye.out, ahead: hind.eye.ahead, lid: 1.15 } }), u = unpack(f), mesh = (k = 0) => ({ p: Array.from(u.p), n: Array.from(u.n), t: Array.from(u.levels[k]) })
if (what === 'file') { console.log(m.info, 'dots a metre at 1024', Math.round(m.perMetre * 1024), 'volume', volume(u.p, u.levels[0]).toFixed(4), 'KB', f.length >> 10, 'levels', u.levels.map((l) => l.length / 3)); console.log(check(mesh())); writeFileSync(new URL('./hind.beast', import.meta.url), f) }
if (what === 'clay') {
  const L = { W: 720, H: 640 }, H = { at: [0, 1.50, 0.98], high: 0.6, far: 3 }
  await sheet(folder, [[90, 2, { far: 7, high: 2.1, at: [0, 0.9, 0.15] }], [45, 6, { far: 7, high: 2.1, at: [0, 0.9, 0.15] }], [0, 4, { far: 7, high: 2.1, at: [0, 0.9, 0.15] }], [160, 6, { far: 7, high: 2.1, at: [0, 0.9, 0.15] }], [90, 0, H], [40, 5, H], [0, 0, H], [90, 60, { far: 7, high: 2.1, at: [0, 0.9, 0.15] }]].map(([turn, up, o]) => ({ shot: shoot(mesh(), { turn, up, ...o, ...L }), text: '' })), 4)
}
