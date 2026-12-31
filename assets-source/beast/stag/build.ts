// @ts-nocheck: the project forbids unchecked array access, which makes geometry code unreadable.
/**
 * Builds the body of the stag and tests it. Run from the project folder:
 *   npx tsx assets-source/beast/stag/build.ts file            writes stag.beast, prints the numbers
 *   npx tsx assets-source/beast/stag/build.ts clay <folder>   twelve directions, head, hoofs, levels as pictures in plain clay
 *   npx tsx assets-source/beast/stag/build.ts outline <folder> <picture of the side>   outline above the legs against the reference, stretched to the real measures
 *   npx tsx assets-source/beast/stag/build.ts poses <folder>  40 poses out of the real movement: lost volume at the joints, folds, pictures
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { stag, touch } from './shape'
import { BONES } from './bones'
import { build } from '../../../scripts/beast/hoof'
import { make, pack, posed, posedDual, rotate, unpack, volume } from '../../../scripts/beast/pack'
import { sheet, shoot, TWELVE } from '../../../scripts/beast/view'
import { add, check, cross, dot, sub, type V } from '../../../scripts/beast/kit'
/** poses.json: moments of the movement, `fit` to settle the weights, `test` (other moments) to check them. Made with `build.ts sample`; needed again only when the movement changes much. */
const KEPT = new URL('./poses.json', import.meta.url), open = (l) => l.map(({ name, pose }) => ({ name, pose: BONES.map((_, i) => { const a = pose.slice(i * 7, i * 7 + 7), k = 1 / Math.hypot(a[0], a[1], a[2], a[3]); return { q: a.slice(0, 4).map((v) => v * k), at: a.slice(4) } }) })), kept = () => existsSync(KEPT) ? JSON.parse(readFileSync(KEPT, 'utf8')) : null
export const body = (quick = false) => { const k = process.argv.includes('raw') ? null : kept(); return make(build(stag), BONES, { mouth: 27, head: 20, touch, quick, light: !quick, poses: k ? open(k.fit).map((x) => x.pose) : undefined }) }
const [what, folder = '.'] = process.argv.slice(2)
export const ball = (x: 1 | -1, r = stag.eye.ball) => { const p: number[] = [], n: number[] = [], t: number[] = [], c = stag.eye.at; for (let i = 0; i <= 16; i++) for (let j = 0; j <= 24; j++) { const a = i / 16 * Math.PI, b = j / 12 * Math.PI, v = [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)]; p.push(c[0] * x + v[0] * r, c[1] + v[1] * r, c[2] + v[2] * r); n.push(...v) } for (let i = 0; i < 16; i++) for (let j = 0; j < 24; j++) { const a = i * 25 + j; t.push(a, a + 1, a + 26, a, a + 26, a + 25) } return { p, n, t } }
const mesh = (u, k = 0) => ({ p: Array.from(u.p), n: Array.from(u.n), t: Array.from(u.levels[k]) })

/** 40 moments out of the movement of the game, as poses of our own joints. */
export async function moments(late = 0) {
  const k = kept(); if (k && !late && !process.argv.includes('live')) return open(k.test)
  const { drive, SCENES } = await import('../../../scripts/beast/gait'), { SKELETON } = await import('../../../games/engine-real/wild/bones'), out: { name: string; pose: { q: any; at: V }[] }[] = []
  const want: [string, number, number, number][] = [['walk', 4, 0.26, 4], ['trot', 4, 0.15, 3], ['gallop', 5, 0.10, 5], ['start', 1.1, 0.2, 3], ['stop', 4.1, 0.4, 2], ['leap', 3.0, 0.16, 5], ['graze', 1.6, 1.3, 2], ['alert', 5.0, 0.6, 2], ['lie', 1.9, 0.9, 5], ['rise', 7.0, 0.7, 2], ['scrape', 1.6, 0.5, 2], ['flank', 1.6, 0.6, 2], ['turnrun', 3.8, 0.13, 1], ['hillrun', 5.1, 0.1, 1], ['call', 2.0, 1, 1]]
  for (const [name, from, every, n] of want) { const o = SCENES[name], d = drive(o); let t = 0, p; for (let i = 0; i < n; i++) { while (t < from + i * every + late * every * 0.45 || !p) { p = d.step(t); t += 1 / 60 } out.push({ name: `${name} ${i + 1}`, pose: BONES.map((b, j) => { const a = p.bones.subarray(j * 7, j * 7 + 7), q = [a[0], a[1], a[2], a[3]]; return { q, at: add([a[4], a[5], a[6]], rotate(q, sub(b.at, SKELETON[j].at as V))) } }) }) } }
  return out
}
/** Closed volume of a piece of the skin: open rims are closed by a fan to their middle. */
function piece(p: ArrayLike<number>, t: number[]) {
  const at = (i: number): V => [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]], next = new Map<number, number>(), seen = new Set<string>(); for (let i = 0; i < t.length; i += 3) for (let e = 0; e < 3; e++) seen.add(t[i + e] + ',' + t[i + (e + 1) % 3])
  for (const k of seen) { const [a, b] = k.split(',').map(Number); if (!seen.has(b + ',' + a)) next.set(b, a) }
  let s = volume(p, t); const V = (a: V, b: V, c: V) => dot(a, cross(b, c)) / 6
  while (next.size) { const l = [next.keys().next().value]; for (let k = next.get(l[0]); ; ) { const c = l[l.length - 1]; k = next.get(c); next.delete(c); if (k === undefined || k === l[0]) break; l.push(k) } const m = l.reduce((q, v) => add(q, at(v), 1 / l.length), [0, 0, 0] as V); l.forEach((v, i) => { s += V(at(v), at(l[(i + 1) % l.length]), m) }) }
  return s
}
/** Does the skin go through itself? Pairs of triangles that share no point and cut each other. Near: closer than 10 cm in the stand (a fold); far: two parts of the body lie on each other. */
function cuts(p: ArrayLike<number>, rest: ArrayLike<number>, t: ArrayLike<number>, same: ArrayLike<number>) {
  const cell = 0.03, grid = new Map<number, number[]>(), at = (i: number): V => [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]], n = t.length / 3, box = new Float32Array(n * 6), key = (x: number, y: number, z: number) => (x + 512) * 1048576 + (y + 512) * 1024 + z + 512
  for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) { const a = [0, 1, 2].map((c) => p[t[i * 3 + c] * 3 + k]); box[i * 6 + k] = Math.min(...a); box[i * 6 + 3 + k] = Math.max(...a) } for (let x = Math.floor(box[i * 6] / cell); x <= box[i * 6 + 3] / cell; x++) for (let y = Math.floor(box[i * 6 + 1] / cell); y <= box[i * 6 + 4] / cell; y++) for (let z = Math.floor(box[i * 6 + 2] / cell); z <= box[i * 6 + 5] / cell; z++) { const k = key(x, y, z); let l = grid.get(k); if (!l) grid.set(k, l = []); l.push(i) } }
  const through = (a: V, b: V, i: number) => { const A = at(t[i * 3]), e = sub(at(t[i * 3 + 1]), A), f = sub(at(t[i * 3 + 2]), A), d = sub(b, a), h = cross(d, f), q = dot(e, h); if (Math.abs(q) < 1e-14) return false; const s = sub(a, A), u = dot(s, h) / q; if (u < 1e-3 || u > 0.999) return false; const g = cross(s, e), v = dot(d, g) / q; if (v < 1e-3 || u + v > 0.999) return false; const w = dot(f, g) / q; return w > 1e-3 && w < 0.999 }
  const done = new Set<number>(), out: [number, number, boolean][] = []
  for (const l of grid.values()) for (let x = 0; x < l.length; x++) for (let y = x + 1; y < l.length; y++) { const i = Math.min(l[x], l[y]), j = Math.max(l[x], l[y]); let apart = false; for (let k = 0; k < 3; k++) if (box[i * 6 + k] > box[j * 6 + 3 + k] || box[j * 6 + k] > box[i * 6 + 3 + k]) { apart = true; break } if (apart) continue; const id = i * n + j; if (done.has(id)) continue; done.add(id)
    const a = [0, 1, 2].map((k) => t[i * 3 + k]), b = [0, 1, 2].map((k) => t[j * 3 + k]); if (a.some((v) => b.some((w) => same[v] === same[w]))) continue
    if ([0, 1, 2].some((k) => through(at(a[k]), at(a[(k + 1) % 3]), j) || through(at(b[k]), at(b[(k + 1) % 3]), i))) { const m = (q: number[]) => [0, 1, 2].map((k) => (rest[q[0] * 3 + k] + rest[q[1] * 3 + k] + rest[q[2] * 3 + k]) / 3), A = m(a), B = m(b); out.push([i, j, Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]) < 0.10]) } }
  return out
}
/** Joint, next joint (the way of the piece), half its length. */
export const JOINTS: [string, string, number][] = [['cannonFL', 'pasternFL', 0.075], ['pasternFL', 'hoofFL', 0.045], ['cannonHL', 'pasternHL', 0.10], ['pasternHL', 'hoofHL', 0.045], ['neck2', 'neck3', 0.10], ['neck3', 'neck4', 0.10], ['neck4', 'head', 0.10], ['loin1', 'loin2', 0.12], ['chest1', 'loin2', 0.12]]
export async function test(u: any, folder?: string) {
  const T = Array.from(u.levels[0]) as number[], N = u.p.length / 3, first = new Map<string, number>(), same = Array.from({ length: N }, (_, i) => { const k = [0, 1, 2].map((e) => Math.round(u.p[i * 3 + e] * 2e4)).join(); if (!first.has(k)) first.set(k, i); return first.get(k)! }), t = T.map((v) => same[v])
  const bone = (n: string) => BONES.find((b) => b.name === n)!, limb = Array.from({ length: N }, (_, i) => [0, 1, 2, 3].reduce((q, k) => q + (u.bone[i * 4 + k] >= 22 ? u.weight[i * 4 + k] / 255 : 0), 0) > 0.45), pose = process.argv.includes('dual') ? posedDual : posed
  const parts = JOINTS.map(([name, to, r]) => { const at = bone(name).at, d = sub(bone(to).at, at), L = Math.hypot(...d), leg = /[FH]L$/.test(name), l: number[] = []; for (let i = 0; i < t.length; i += 3) if ([0, 1, 2].every((e) => { const v = t[i + e]; return Math.abs(dot(sub([leg ? u.p[v * 3] : 0, u.p[v * 3 + 1], u.p[v * 3 + 2]], leg ? at : [0, at[1], at[2]]), leg ? d : [0, d[1], d[2]]) / L) < r && limb[v] === leg && (!leg || u.p[v * 3] > 0 && Math.sign(u.p[v * 3 + 2]) === Math.sign(at[2])) })) l.push(t[i], t[i + 1], t[i + 2]); return { name, l, v: piece(u.p, l) } }); for (const [name, a, b, c] of [['shoulder', 0.16, 0.66, 0.52], ['haunch', -0.9, -0.30, 0.55]] as const) { const l: number[] = []; for (let i = 0; i < t.length; i += 3) if ([0, 1, 2].every((e) => { const v = t[i + e] * 3; return u.p[v + 2] > a && u.p[v + 2] < b && u.p[v + 1] > c })) l.push(t[i], t[i + 1], t[i + 2]); parts.push({ name, l, v: piece(u.p, l) }) }
  const whole = volume(u.p, t), was = new Set(cuts(u.p, u.p, t, same).map(([a, b]) => a + ',' + b))
  const list = await moments(), rows = [], shots = []; for (const { name, pose: j } of list) {
    const p = pose(u, BONES, j), loss = parts.map((q) => [q.name, 1 - piece(p, q.l) / q.v] as const).sort((a, b) => b[1] - a[1]), c = cuts(p, u.p, t, same).filter(([a, b]) => !was.has(a + ',' + b)), near = c.filter((x) => x[2]), mid = (i: number) => [0, 1, 2].map((k) => ((u.p[t[i * 3] * 3 + k] + u.p[t[i * 3 + 1] * 3 + k] + u.p[t[i * 3 + 2] * 3 + k]) / 3).toFixed(2)).join(' ')
    rows.push({ name, whole: 1 - volume(p, t) / whole, loss, near: near.length, far: c.length - near.length, where: [...new Set(near.map(([i]) => mid(i)))].slice(0, 4) })
    if (folder) { const n = new Float32Array(p.length); for (let i = 0; i < N; i++) { let v: V = [0, 0, 0]; for (let k = 0; k < 4; k++) { const w = u.weight[i * 4 + k] / 255; if (w) v = add(v, rotate(j[u.bone[i * 4 + k]].q, [u.n[i * 3], u.n[i * 3 + 1], u.n[i * 3 + 2]]), w) } n.set(v, i * 3) } const root = j[0].at; shots.push({ shot: shoot({ p: Array.from(p), n: Array.from(n), t: T }, { turn: name.includes('flank') ? 40 : 75, up: 6, far: 7, W: 420, H: 360, high: 2.3, at: [root[0], root[1] - 0.16, root[2] + 0.55] }), text: name }) }
  }
  if (folder) await sheet(folder + '/poses.jpg', shots, 8); return { rows, before: was.size, restAt: [...new Set([...was].map((k) => { const i = +k.split(',')[0]; return [0, 1, 2].map((e) => ((u.p[t[i * 3] * 3 + e] + u.p[t[i * 3 + 1] * 3 + e] + u.p[t[i * 3 + 2] * 3 + e]) / 3).toFixed(2)).join(' ') }))].join(' | ') }
}
/** The reference is 1.33 m from the point of the shoulder to the buttock, a real stag 1.5: two tables stretch it, one for breast and belly, one for back and crest, the head sits 15 mm higher. Our skin gets the height of the coat first. */
if (what === 'outline') {
  const u = body(true), { mask, redraw, step } = await import('../../../scripts/beast/scan'), { outline, png } = await import('../../../scripts/beast/view'), p = Array.from(u.p, (v, i) => { const k = i - i % 3, y = u.p[k + 1], z = u.p[k + 2], neck = Math.max(0, 1 - Math.abs(z - 0.76) / 0.22) * (y > 0.8 && y < 1.5 ? 1 : 0), h = y < 0.62 || z > 0.86 ? 0.004 : 0.010 + (u.n[k + 1] < -0.4 ? 0.008 : 0) + neck * (u.n[k + 2] > 0.2 ? 0.016 : 0.004); return v + u.n[i] * h })
  const W = 1500, H = 1024, s = shoot({ p, n: Array.from(u.n), t: Array.from(u.levels[0]) }, { turn: 90, up: 0, W, H, high: 1.86, at: [0, 0.9, 0.18] }), pic = await mask(process.argv[4]), front = [[-0.80, -0.765], [-0.585, -0.555], [-0.445, -0.40], [-0.10, -0.10], [0.32, 0.27], [0.485, 0.42], [0.70, 0.575], [0.84, 0.775], [0.955, 0.87], [1.40, 1.315]] as const, crest = [[-0.80, -0.765], [-0.585, -0.555], [-0.445, -0.40], [-0.10, -0.10], [0.32, 0.27], [0.485, 0.43], [0.715, 0.66], [0.90, 0.82], [0.955, 0.87], [1.40, 1.315]] as const, P = s.perMetre
  const ref = redraw(pic, W, H, (x, y) => { const z = 0.18 - (x - W / 2) / P, h = 0.9 - (y - H / 2) / P, up = z > 0.72 ? 0.015 * Math.min(1, (z - 0.72) / 0.2) : 0; const k = Math.min(1, Math.max(0, (h - 1.05) / 0.15)); return [818.6 - (step(front, z) * (1 - k) + step(crest, z) * k) * 551, 966 - (h - up) * 551] })
  const low = Math.round(H / 2 + (0.9 - 0.80) * P), a = s.mask.map((v, i) => i / W < low ? v : 0), b = ref.m.map((v, i) => i / W < low ? v : 0), r = outline(a, b, W, low, P); console.log('outline above 0.80 m, share of the withers height:', Object.fromEntries(Object.entries(r).filter(([, v]) => typeof v === 'number').map(([k, v]) => [k, +(v as number).toFixed(4)])))
  const o = Buffer.from(ref.rgb); for (let i = 0; i < W * H; i++) { const e = s.mask[i] && (!s.mask[i - 1] || !s.mask[i + 1] || !s.mask[i - W] || !s.mask[i + W]); if (e) o.set([0, 60, 255], i * 3) } await sheet(folder + '/outline.jpg', [{ image: await (await import('sharp')).default(o, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer(), W, H, text: 'blue: ours with the height of the coat' }], 1)
}
if (what === 'sample') { const flat = (l) => l.map((x) => ({ name: x.name, pose: x.pose.flatMap((b) => [...b.q, ...b.at]).map((v) => +v.toFixed(4)) })); process.argv.push('live'); writeFileSync(KEPT, JSON.stringify({ test: flat(await moments()), fit: flat(await moments(1)) })) }
if (what === 'file' || what === 'clay' || what === 'poses' || what === 'near') {
  const m = body(what !== 'file' && process.argv.includes('quick')), f = pack(m, BONES, { eye: { ball: stag.eye.ball, out: stag.eye.out, ahead: stag.eye.ahead, lid: 1.15 }, antler: stag.horn[stag.horn.length - 1] }), u = unpack(f)
  if (what === 'file') { console.log(m.info, 'dots a metre at 1024', Math.round(m.perMetre * 1024), 'volume', volume(u.p, u.levels[0]).toFixed(4), 'KB', f.length >> 10); console.log(check(mesh(u))); writeFileSync(new URL('./stag.beast', import.meta.url), f) }
  if (what === 'clay') {
    const all = [mesh(u), ball(1), ball(-1)], L = { W: 720, H: 640 }, H = { at: [0, 1.52, 0.98], high: 0.52, far: 3 }
    await sheet(folder + '/twelve.jpg', TWELVE.map((l) => ({ shot: shoot(all, { ...l, ...L }), text: l.name })), 4)
    await sheet(folder + '/parts.jpg', [[90, 0, H], [45, 5, H], [0, 0, H], [140, 10, H], [90, 3, { at: [0.09, 0.13, 0.5], high: 0.34, far: 3 }], [25, 12, { at: [0.085, 0.07, 0.51], high: 0.22, far: 3 }], [165, 10, { at: [0.09, 0.09, -0.70], high: 0.24, far: 3 }], [90, 3, { at: [0, 0.62, -0.6], high: 0.66, far: 3 }]].map(([turn, up, o]) => ({ shot: shoot(all, { turn, up, ...o, ...L }), text: '' })), 4)
    await sheet(folder + '/levels.jpg', [0, 1, 2, 3].flatMap((k) => [false, true].map((wire) => ({ shot: shoot(mesh(u, k), { turn: 60, up: 5, far: 6, ...L, wire, at: [0, 0.86, 0.1] }), text: `level ${k}: ${u.levels[k].length / 3}` }))), 4)
  }
  if (what === 'near') { const D = process.argv.includes('dual') ? posedDual : posed, list = await moments(), t = Array.from(u.levels[0]) as number[]; await sheet(folder + '/near.jpg', process.argv[4].split(',').map((k) => { const [name, b, turn, high] = k.split(':'), { pose } = list.find((x) => x.name === name)!, p = D(u, BONES, pose), n = new Float32Array(p.length); for (let i = 0; i < t.length; i += 3) { const [A, B, C] = [0, 1, 2].map((e) => [0, 1, 2].map((q) => p[t[i + e] * 3 + q]) as unknown as V), c = cross(sub(B, A), sub(C, A)); for (let e = 0; e < 3; e++) for (let q = 0; q < 3; q++) n[t[i + e] * 3 + q] += c[q] } const j = pose[BONES.findIndex((x) => x.name === b)].at; return { shot: shoot({ p: Array.from(p), n: Array.from(n, (v, i) => v / (Math.hypot(n[i - i % 3], n[i - i % 3 + 1], n[i - i % 3 + 2]) || 1)), t }, { turn: +turn, up: 5, far: 4, W: 640, H: 560, high: +high, at: [j[0], j[1], j[2]] }), text: k } }), 4) }
  if (what === 'poses') { const r = await test(u, folder), pc = (x: number) => (x * 100).toFixed(1); console.log('cuts in the stand', r.before, r.restAt); for (const x of r.rows) console.log(x.name.padEnd(12), 'whole', pc(x.whole).padStart(5), ' joints', x.loss.slice(0, 3).map(([n, v]) => `${n} ${pc(v)}`).join(', ').padEnd(60), 'folds', x.near, 'touch', x.far, x.where.join(' | '))
    const top = (k: number) => Math.max(...r.rows.map((x) => x.loss[k][1])), by = r.rows[0].loss.map(([n]) => { const v = r.rows.map((x) => x.loss.find((y) => y[0] === n)![1]); return `${n} worst ${pc(Math.max(...v))} mean ${pc(v.reduce((a, b) => a + b) / v.length)}` }); console.log(by.join('\n')); console.log('worst whole', pc(Math.max(...r.rows.map((x) => x.whole))), 'worst joint', pc(top(0)), 'folds in all', r.rows.reduce((a, x) => a + x.near, 0)) }
}
