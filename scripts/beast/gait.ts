// @ts-nocheck
// Looks at the movement of the deer and measures it.
//   npx tsx scripts/beast/gait.ts look <folder> [name ...]   rows of small pictures over time
//   npx tsx scripts/beast/gait.ts check                      the numbers of gate 1
import { unpack } from './pack'
import { mkdirSync, readFileSync } from 'node:fs'
import { RED, SKELETON } from '../../games/engine-real/wild/bones'
import { Walker } from '../../games/engine-real/wild/gait'
import { BEAR } from '../../games/engine-real/wild/bear'
import { clay, paint, sheet } from './gait-body'

// WHO=bear: that animal instead of the deer, with its own bones and its own movement. Speeds are those of the body as it is drawn.
export const OWN = process.env.WHO === 'bear' ? { file: 'public/game-assets/real/wild/bear.beast', dials: BEAR.gait, zones: BEAR.zones } : null, BONES = OWN ? unpack(readFileSync(OWN.file)).bones : SKELETON, MOVES = OWN ? OWN.dials : RED
if (OWN) process.env.BODY ??= OWN.file
const DT = 1 / 60, clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))
export const flat = () => 0
/** Up to 35 % along z with bumps of a forest floor. */
export const slope = (g) => (x, z) => g * z + 0.03 * Math.sin(z * 1.9) + 0.025 * Math.sin(x * 2.3 + z * 0.7) + 0.05 * Math.sin(z * 0.31 + x * 0.2)
/** Drives a Stand by a program: speed wanted, turning, act. Speeds are eased like the ways of the herds do it. */
export function drive(o) {
  const s = { x: 0, z: 0, yaw: o.yaw ?? 0, speed: 0, way: 0, act: 'still', since: 0, fear: 0, look: NaN }, ground = o.ground ?? flat, g = new Walker(MOVES, BONES, o.seed ?? 3); let v = o.v0 ?? 0, w = 0, acc = 0; if (o.bars) g.bars = (x, z, dx, dz, far) => { let best = null; for (const b of o.bars) { const f = (b.x - x) * dx + (b.z - z) * dz; if (f > 0 && f < far && (!best || f < best.far)) best = { far: f, top: b.r * 2, half: b.r } } return best }
  return { s, g, ground, step(t) { const want = o.at(t, s), e = want.accel ?? 3.5, target = want.v ?? 0, A = clamp((target - v) / 0.2, -(want.brake ?? e), e); acc += clamp(A - acc, -e * 7 * DT, e * 7 * DT); v = Math.max(0, v + acc * DT); if (target === 0 && v < 0.02) { v = 0; acc = 0 } const ww = want.w ?? 0; w += clamp(ww - w, -40 * DT, 40 * DT); s.yaw += w * DT; s.x += Math.sin(s.yaw) * v * DT; s.z += Math.cos(s.yaw) * v * DT; s.way += v * DT; s.speed = v; s.fear = want.fear ?? 0; s.look = want.look ?? NaN; s.tall = want.tall; if (want.act !== s.act) { s.act = want.act; s.since = 0 } else s.since += DT; if (want.play && !s.done?.[want.play + want.key]) { (s.done ??= {})[want.play + want.key] = 1; g.play(want.play) } if (want.hit && !s.hitDone) { s.hitDone = 1; g.struck(want.hit, want.from) } return g.step(DT, s, ground) } }
}
const act = (a, v = 0, more = {}) => ({ act: a, v, ...more })
/** Scenes to look at. from, every: seconds. */
export const SCENES = {
  walk: { from: 4, every: 0.13, n: 9, at: () => act('walk', 1.2) }, trot: { from: 4, every: 0.075, n: 9, at: () => act('trot', 3.4) }, gallop: { from: 5, every: 0.056, n: 9, at: () => act('run', 11, { accel: 5 }) }, canter: { from: 5, every: 0.066, n: 9, at: () => act('run', 6.5, { accel: 5 }) },
  start: { from: 1.0, every: 0.1, n: 20, still: true, at: (t) => (t < 1 ? act('alert', 0, { fear: 0.6 }) : act('run', 12, { accel: 5.5, fear: 1, w: t < 1.5 ? 4.2 : 0 })) },
  stop: { from: 3.6, every: 0.12, n: 18, at: (t) => (t < 3.8 ? act('run', 9.5, { accel: 5 }) : act(t < 5.4 ? 'run' : 'alert', 0, { accel: 5, fear: 0.5 })) },
  leap: { from: 2.9, every: 0.07, n: 20, bars: [{ x: 0, z: 20, r: 0.3 }], at: () => act('run', 8.5, { accel: 5 }) },
  graze: { from: 0.4, every: 0.28, n: 18, still: true, at: () => act('graze') }, grazestep: { from: 5, every: 0.24, n: 18, still: true, at: (t) => { const u = clamp((t - 6) / 2.4); return act(u > 0.02 && u < 0.98 ? 'walk' : 'graze', 0.95 * 6 * u * (1 - u) / 2.4, { accel: 4 }) } },
  alert: { from: 4.6, every: 0.12, n: 18, still: true, at: (t) => (t < 4.8 ? act('graze') : act('alert', 0, { fear: 0.5, look: 0.9 })) },
  lie: { from: 1, every: 0.3, n: 20, still: true, at: (t) => (t < 1 ? act('still') : act('lie')) }, rise: { from: 6, every: 0.2, n: 20, still: true, at: (t) => (t < 6 ? act('lie') : act('still')) },
  fall: { from: 1.9, every: 0.13, n: 20, seed: 5, at: (t) => (t < 2 ? act('hurt', 3) : act('fall', 0.0, { brake: 9, hit: 'lungs', from: { x: 5, y: 1, z: 6 } })) }, fallstand: { from: 0.95, every: 0.16, n: 20, still: true, seed: 8, at: (t) => (t < 1 ? act('alert') : act('fall')) },
  scrape: { from: 1.2, every: 0.2, n: 18, still: true, at: (t) => act('still', 0, t > 1 ? { play: 'scrape', key: 1 } : {}) }, stamp: { from: 1, every: 0.07, n: 12, still: true, at: (t) => act('alert', 0, t > 1 ? { play: 'stamp', key: 1 } : {}) },
  fly: { from: 1, every: 0.07, n: 14, still: true, at: (t) => act('still', 0, t > 1 ? { play: 'fly-head', key: 1 } : {}) }, flank: { from: 1, every: 0.18, n: 16, still: true, at: (t) => act('still', 0, t > 1 ? { play: 'fly-flank', key: 1 } : {}) },
  turn: { from: 3, every: 0.2, n: 14, at: () => act('walk', 1.1, { w: 0.7 }) }, turnrun: { from: 3.5, every: 0.056, n: 12, at: () => act('run', 9, { w: 0.9, accel: 5 }) }, hill: { from: 4, every: 0.13, n: 9, ground: slope(0.35), at: () => act('walk', 1.2) }, hilldown: { from: 4, every: 0.13, n: 9, ground: slope(-0.35), at: () => act('walk', 1.2) }, hilltrot: { from: 4, every: 0.075, n: 9, ground: slope(0.35), at: () => act('trot', 3) }, hillrun: { from: 5, every: 0.06, n: 9, ground: slope(0.3), at: () => act('run', 9, { accel: 5 }) },
  walkoff: { from: 2.8, every: 0.16, n: 16, still: true, at: (t) => (t < 3 ? act('still') : act('walk', 1.2, { accel: 0.6 })) }, spin: { from: 1, every: 0.15, n: 16, still: true, at: (t) => act('still', 0, { w: t > 1 && t < 2.6 ? 1.1 : 0 }) }, call: { from: 1, every: 0.25, n: 14, still: true, at: (t) => act('still', 0, t > 1 ? { play: 'call', key: 1 } : {}) }, sniff: { from: 0.5, every: 0.3, n: 21, still: true, at: () => act('sniff') }, dig: { from: 1, every: 0.13, n: 21, still: true, at: (t) => act('dig') }, charge: { from: 1.9, every: 0.066, n: 21, at: (t) => act('charge', t < 2 ? 3 : 14, { accel: 14, brake: 20, fear: 1 }) },
  tall: { from: 0.8, every: 0.16, n: 21, still: true, at: (t) => { const u = clamp((t - 1) / 1.6), d = clamp((t - 4.2) / 1); return act('alert', 0, { fear: 0.4, tall: u * u * (3 - 2 * u) * (1 - d * d) }) } }, amble: { from: 4, every: 0.075, n: 14, at: () => act('trot', 4.4) }, stroll: { from: 5, every: 0.09, n: 21, at: () => act('walk', 1.6) }, tallwarn: { from: 0.5, every: 0.12, n: 21, still: true, at: () => act('warn', 0, { fear: 1 }) },
  hurt: { from: 4, every: 0.1, n: 12, at: (t) => act('hurt', 2.6, t > 1 ? { hit: 'leg' } : {}) },
}
/** The finished animal of assets-source instead of the clay one: BODY=<file.beast>. */
function body(file) {
  const s = unpack(readFileSync(file)), n = s.p.length / 3, V = [], W = [], col = [], T = [], L = s.levels[1]
  for (let i = 0; i < n; i++) { V.push([s.p[i * 3], s.p[i * 3 + 1], s.p[i * 3 + 2]]); W.push([0, 1, 2, 3].filter((j) => s.weight[i * 4 + j]).map((j) => [s.bone[i * 4 + j], s.weight[i * 4 + j] / 255])); const y = s.p[i * 3 + 1], z = s.p[i * 3 + 2]; col.push(s.look[i] === 2 || s.look[i] === 1 ? [40, 36, 34] : y < 0.62 ? [122, 98, 78] : z < -0.66 && Math.abs(s.p[i * 3]) < 0.12 ? [214, 196, 160] : z > 0.56 || y > 1.3 ? [118, 88, 66] : [150, 92, 56]) }
  for (let i = 0; i < L.length; i += 3) T.push([L[i], L[i + 1], L[i + 2]]); if (OWN) for (let i = 0; i < n; i++) col[i] = s.look[i] === 2 || s.look[i] === 1 ? [40, 36, 34] : s.p[i * 3 + 1] < 0.5 ? [96, 72, 52] : [134, 96, 64]; return { V, T, W, col, rest: BONES }
}
async function look(folder, names) {
  mkdirSync(folder, { recursive: true }); const mesh = process.env.BODY ? body(process.env.BODY) : clay(0.02), views = process.env.VIEWS?.split(',') ?? ['side', 'front', 'back'], w = +(process.env.W ?? 270), h = +(process.env.H ?? 250), scale = +(process.env.SCALE ?? 104)
  for (const name of names.length ? names : Object.keys(SCENES)) {
    const o = SCENES[name], d = drive(o), rows = views.map((v) => ({ name: `${name}, ${v}`, cells: [] })), shots = []; let t = 0; const x0 = {}
    const total = o.n, per = +(process.env.PER ?? 7)
    for (let i = 0; i < o.n; i++) { const until = o.from + i * o.every; let p; while (t < until - 1e-6 || !p) { p = d.step(t); t += DT } shots.push({ t, pose: { bones: p.bones.slice(), hoofs: p.hoofs.slice() }, s: { ...d.s } }) }
    const out = []; for (const v of views) for (let q = 0; q < total; q += per) out.push({ name: `${name}, ${v}, every ${o.every} s`, cells: shots.slice(q, q + per).map((s) => { const gy = d.ground(s.s.x, s.s.z), S = Math.sin(s.s.yaw), C = Math.cos(s.s.yaw), loc = (x, y, z) => { const a = x - s.s.x, b = z - s.s.z; return [a * C - b * S, y - gy, a * S + b * C] }, floor = (x, z) => d.ground(s.s.x + x * C + z * S, s.s.z - x * S + z * C) - gy, dots = [0, 1, 2, 3].filter((i) => s.pose.hoofs[i * 4 + 3]).map((i) => [...loc(s.pose.hoofs[i * 4], s.pose.hoofs[i * 4 + 1], s.pose.hoofs[i * 4 + 2]), i % 2 ? [210, 40, 40] : [30, 80, 210]]); return { note: `${s.t.toFixed(2)} s  ${s.s.speed.toFixed(1)} m/s`, img: paint(mesh, s.pose, { w, h, scale, view: v === 'top' ? 'side' : v, cy: v === 'top' ? 0.4 : +(process.env.CY ?? 0.98), cz: v === 'side' || v === 'top' ? 0.2 : 0, floor, dots, dim: v === 'side' ? 1 : 0, pitch: v === 'top' ? 1.45 : 0.12, bars: o.bars?.map((b) => { const l = loc(b.x, 0, b.z); return { x: l[0], z: l[2], r: b.r } }) }) } }) })
    await sheet(`${folder}/${name}.jpg`, out, w, h); console.log(name)
  }
}
export { look }
if (process.argv[2] === 'look') void look(process.argv[3], process.argv.slice(4))
if (process.argv[2] === 'check') void import('./gait-check').then((m) => m.check(process.argv[3], process.argv[4]))
