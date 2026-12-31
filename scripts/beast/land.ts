import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { Vector3 } from 'three'
import { clamp, fbm, lerp, noise, Rng, smooth, TAU } from '../../games/engine/math'
import { FALLEN, GROWS, LOG, PLANT, readLand, SIZES, type Growing, type Grows, type LandHead } from '../../games/engine-real/wild/land'
import type { Place, Stage } from '../../games/engine-real/wild/types'

// Makes the piece of forest for the first gate: 100 x 100 m to play in, 320 m to look at.
//   npx tsx scripts/beast/land.ts [--map picture.png]
// One far stage and one near stage. For both the sun stands 60 to 150 degrees beside the line
// from the hunter to the animal, a hole in the crowns lets it in, and conifers stand behind.

const SIDE = 320, N = 512, CELL = SIDE / N, HALF = SIDE / 2, M = 256, r = new Rng(41)
const OUT = process.argv.indexOf('--out'), out = OUT > 0 ? process.argv[OUT + 1]! : path.resolve(import.meta.dirname, '../../public/game-assets/real/wild/wood.land')

// ---- Stages -----------------------------------------------------------------

/** The sun of all lights of this piece comes from here. */
const SUN = 1.3, UPS = [0.24, 0.32, 0.46]
const places: Place[] = [
  { i: 0, x: 0, z: 20, region: 0, kind: 'feed', cover: 0.02, radius: 10, to: [1, 2] },
  { i: 1, x: 31, z: -11, region: 0, kind: 'feed', cover: 0.02, radius: 5.5, to: [0, 2] },
  { i: 2, x: -8, z: -34, region: 0, kind: 'pass', cover: 0.03, radius: 3, to: [0, 1] },
]
const far: [number, number] = [1.5, -18], look = SUN + 1.13, near: [number, number] = [places[1]!.x - Math.sin(look) * 15, places[1]!.z - Math.cos(look) * 15]
/** Ways of the herds. Trunks stay 1.5 m off. */
const trails: [number, number][][] = [
  [[-8, -34], [-1, -25], [1.5, -18], [1.8, -8], [0.6, 4], [0, 20], [-6, 34], [-16, 52], [-22, 80]],
  [[near[0] - 13, near[1] + 9], near, [26, -4], [31, -11], [27, -24], [12, -33], [-8, -34], [-24, -50], [-30, -80]],
  [[0, 20], [6, 15], [near[0] - 13, near[1] + 9]],
]
const toWay = (x: number, z: number, list = trails) => { let best = 1e9; for (const t of list) for (let i = 0; i < t.length - 1; i++) { const [ax, az] = t[i]!, [bx, bz] = t[i + 1]!, ex = bx - ax, ez = bz - az, k = clamp(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)); best = Math.min(best, Math.hypot(x - ax - ex * k, z - az - ez * k)) } return best }
const views = [{ from: far, at: places[0]! }, { from: near, at: places[1]! }]
/** Metres beside the line of sight, and share of the way to the animal: over 1 is behind it. */
const sight = (x: number, z: number, v: (typeof views)[0]) => { const ex = v.at.x - v.from[0], ez = v.at.z - v.from[1], l = Math.hypot(ex, ez), dx = x - v.from[0], dz = z - v.from[1]; return { k: (dx * ex + dz * ez) / (l * l), off: (dx * ez - dz * ex) / l, l } }
/** Behind an animal stand conifers in the shade, no bush and no birch. */
const behind = (x: number, z: number) => views.some((v) => { const s = sight(x, z, v); return s.k > 1 && (s.k - 1) * s.l < 46 && Math.abs(s.off) < 7 + s.k * s.l * 0.28 })
const wall = (x: number, z: number) => views.some((v) => { const s = sight(x, z, v), d = (s.k - 1) * s.l; return d > v.at.radius && d < v.at.radius + 20 && Math.abs(s.off) < 7 + s.k * s.l * 0.24 })

// ---- Lie of the land --------------------------------------------------------

const bump = (x: number, z: number) => fbm(x / 74 + 3, z / 74, 3, 7) * 4.6 + fbm(x / 21, z / 21, 2, 8) * 0.75 - 2.1 * Math.exp(-((x - 3) ** 2 / 700 + (z - 27) ** 2 / 300)) + 0.9 * Math.exp(-((x - 1) ** 2 + (z + 20) ** 2) / 150)
const G = new Float32Array((N + 1) ** 2)
for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
  const x = i * CELL - HALF, z = j * CELL - HALF; let h = bump(x, z), calm = 1
  for (const p of places) { const d = Math.hypot(x - p.x, z - p.z), k = 1 - smooth((d - p.radius * 0.7) / 7); h = lerp(h, bump(p.x, p.z) + (h - bump(p.x, p.z)) * 0.38, k); calm = Math.min(calm, 1 - k * 0.65) }
  const w = toWay(x, z); calm *= 0.12 + 0.88 * smooth((w - 0.7) / 2.2)
  G[j * (N + 1) + i] = h + calm * (Math.max(0, noise(x / 3.6, z / 3.6, 11)) ** 1.5 * 0.42 + noise(x / 1.7, z / 1.7, 12) * 0.045) - 0.05 * (1 - smooth(w / 0.9))
}
// Nothing of the land stands between a hunter and the hooves of his animal.
const rough = (x: number, z: number) => G[clamp(Math.round((z + HALF) / CELL), 0, N) * (N + 1) + clamp(Math.round((x + HALF) / CELL), 0, N)]!
const carve = () => { for (const v of views) { const a = rough(...v.from) + 1.15, b = rough(v.at.x, v.at.z) - 0.1; for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) { const s = sight(i * CELL - HALF, j * CELL - HALF, v), wide = 1.6 + Math.max(0, s.k) * v.at.radius * 0.75, k = smooth((s.k - 0.03) / 0.12) * (1 - smooth((s.k - 1.05) / 0.2)) * (1 - smooth((Math.abs(s.off) - wide) / 3.5)); if (k <= 0) continue; const o = j * (N + 1) + i, over = G[o]! - (lerp(a, b, clamp(s.k)) - 0.25); if (over > -0.5) G[o]! -= k * (over > 0.5 ? over : (over + 0.5) ** 2 / 2) } } }
// Ways and places are gentle enough to walk quietly.
const soft = (() => { const out: [number, number][] = []; for (let j = 2; j <= N - 2; j++) for (let i = 2; i <= N - 2; i++) { const x = i * CELL - HALF, z = j * CELL - HALF, k = Math.max(1 - smooth((toWay(x, z) - 1.5) / 4), ...places.map((p) => 1 - smooth((Math.hypot(x - p.x, z - p.z) - p.radius) / 5))); if (k > 0.01) out.push([j * (N + 1) + i, k]) } return out })()
const relax = (times: number) => { const w = N + 1; for (let t = 0; t < times; t++) for (const [o, k] of soft) G[o]! += ((G[o - 2]! + G[o + 2]! + G[o - 2 * w]! + G[o + 2 * w]!) / 4 - G[o]!) * k * 0.6 }
relax(70); carve(); relax(25); carve(); relax(4)
const at = (x: number, z: number) => { const i = clamp(Math.round((x + HALF) / CELL), 0, N), j = clamp(Math.round((z + HALF) / CELL), 0, N); return j * (N + 1) + i }
const raise = (x: number, z: number, R: number, by: number) => { const c = Math.ceil((R * 2.4) / CELL), i0 = Math.round((x + HALF) / CELL), j0 = Math.round((z + HALF) / CELL); for (let j = Math.max(0, j0 - c); j <= Math.min(N, j0 + c); j++) for (let i = Math.max(0, i0 - c); i <= Math.min(N, i0 + c); i++) G[j * (N + 1) + i]! += by * Math.exp(-(((i * CELL - HALF - x) ** 2 + (j * CELL - HALF - z) ** 2) / (R * R))) }

// ---- What the floor is ------------------------------------------------------

const conifers = (x: number, z: number) => Math.max(smooth(fbm(x / 46 + 9, z / 46, 2, 31) * 1.9 + 0.42), behind(x, z) ? 1 : 0)
const wet = (x: number, z: number) => clamp(smooth(fbm(x / 17, z / 17, 3, 33) * 1.4 + 0.42) * 0.8 + 0.5 * Math.exp(-((x - 3) ** 2 / 800 + (z - 27) ** 2 / 400)))
const open = (x: number, z: number) => { let o = 0; for (const p of places) if (p.kind === 'feed') o = Math.max(o, 1 - smooth((Math.hypot(x - p.x, z - p.z) + noise(x / 3, z / 3, 35) * 1.6 - p.radius * 0.62) / (p.radius * 0.62))); return o }

// ---- Planting ---------------------------------------------------------------

const plants: Growing[] = [], grid = new Map<number, Growing[]>(), key = (x: number, z: number) => Math.floor((x + 400) / 8) * 1000 + Math.floor((z + 400) / 8)
const about = function* (x: number, z: number, R: number) { const c = Math.ceil(R / 8); for (let i = -c; i <= c; i++) for (let j = -c; j <= c; j++) yield* grid.get(key(x + i * 8, z + j * 8)) ?? [] }
const ROOM: Record<Grows, number> = { spruce: 3.5, beech: 5.4, birch: 3.4, oak: 10, youngSpruce: 1.3, youngBeech: 1.6, stump: 1.6, fallen: 5, log: 1.4, boulder: 1.1, fern: 0.82, snag: 3 }
const put = (kind: Grows, x: number, z: number, o: Partial<Growing> = {}) => { const p: Growing = { kind, x, z, y: 0, size: 1, turn: r.next() * TAU, variant: r.int(0, 7), age: r.next(), ...o }; plants.push(p); const k = key(x, z), l = grid.get(k); if (l) l.push(p); else grid.set(k, [p]); return p }
const tall = (k: Grows) => k === 'spruce' || k === 'beech' || k === 'birch' || k === 'oak' || k === 'snag'
const roomFor = (kind: Grows, x: number, z: number, size: number, tight = 1) => { for (const p of about(x, z, 12)) { const both = tall(kind) && tall(p.kind), need = both ? (ROOM[kind] * size + ROOM[p.kind] * p.size) * 0.5 * tight : tall(kind) || tall(p.kind) ? SIZES[p.kind].trunk * p.size + SIZES[kind].trunk * size + (kind === 'fern' ? 0.35 : 0.5) : Math.min(ROOM[kind], ROOM[p.kind]) * 0.9; if (Math.hypot(p.x - x, p.z - z) < need) return false } return true }
/** Nothing with a trunk on a way, in a place or in front of a stage. */
const clear = (x: number, z: number, wide: number) => toWay(x, z) > wide && places.every((p) => Math.hypot(p.x - x, p.z - z) > p.radius + wide * 0.4) && views.every((v) => { const s = sight(x, z, v); return s.k < -0.25 || s.k > 1.05 || Math.abs(s.off) > wide * 0.75 + 0.5 + Math.max(0, s.k) * v.at.radius * 0.32 })

// Set by hand: what frames the two stages.
const kept = new Set([put('oak', -5.2, -8.6, { size: 1.05, variant: 0, turn: 0.4 }), put('oak', 9.6, 2.5, { size: 0.95, variant: 1, turn: 2.2 }), put('oak', near[0] + 0.9, near[1] - 9.6, { size: 0.92, variant: 1, turn: 4 })])
put('fallen', 7.6, -7.2, { size: 1, turn: 0.42, variant: 0 }); put('fallen', near[0] + 12.5, near[1] + 1.5, { size: 0.85, turn: 2.9, variant: 0 }); put('fallen', -14, 41, { size: 1.05, turn: 1.4, variant: 0 })
put('beech', 5.4, -14.4, { size: 1.18, variant: 0, turn: 1 }); put('spruce', -9.8, 1.5, { size: 1.2, variant: 1 }); put('stump', 3.7, -11.6, { size: 1.1, variant: 1 }); put('boulder', -2.6, -12.4, { size: 1.15, variant: 1 }); put('boulder', -3.7, -11.8, { size: 0.6, variant: 2 }); put('boulder', 4.4, 1.2, { size: 0.9, variant: 0 })
const EDGE = HALF - 3
for (let n = 0; n < 700; n++) { const x = r.range(-EDGE, EDGE), z = r.range(-EDGE, EDGE), size = r.range(0.72, 1.1); if (conifers(x, z) < 0.55 && r.chance(0.09) && clear(x, z, 2.4) && !behind(x, z) && roomFor('oak', x, z, size, 1.5)) put('oak', x, z, { size }) }
for (let n = 0; n < 26000; n++) {
  const x = r.range(-EDGE, EDGE), z = r.range(-EDGE, EDGE), c = conifers(x, z), kind: Grows = r.next() < c * 0.96 ? 'spruce' : r.chance(0.07) ? 'birch' : 'beech', big = r.next(), size = kind === 'spruce' ? lerp(0.5, 1.22, big ** 0.75) : lerp(0.45, 1.22, big ** 0.8), dense = wall(x, z)
  if (behind(x, z) && kind !== 'spruce') continue
  if (clear(x, z, 1.7) && roomFor(kind, x, z, size, dense ? 0.72 : 1.06)) put(kind, x, z, { size })
}
for (let n = 0; n < 420; n++) { const x = r.range(-EDGE, EDGE), z = r.range(-EDGE, EDGE), size = r.range(0.6, 1.1); if (r.chance(0.3) && clear(x, z, 1.8) && !behind(x, z) && roomFor('snag', x, z, size)) put('snag', x, z, { size }) }

// ---- The sun gets in --------------------------------------------------------

/** Share of the sun that reaches a point, by the crowns and trunks on the way. */
const reaches = (x: number, y: number, z: number, up: number, blame?: Map<Growing, number>) => {
  const dx = Math.sin(SUN), dz = Math.cos(SUN), rise = Math.tan(up); let light = 1
  for (const p of plants) {
    if (!tall(p.kind) || p.kind === 'snag') continue
    const s = SIZES[p.kind], ex = p.x - x, ez = p.z - z, along = ex * dx + ez * dz; if (along < 0) continue
    const off = Math.abs(ex * dz - ez * dx), foot = G[at(p.x, p.z)]!, h = (y + along * rise - foot) / p.size, R = s.crown * (p.kind === 'spruce' ? 1.05 * Math.sqrt(clamp((s.height - h) / (s.height - s.low))) : Math.sin(clamp((h - s.low) / (s.height - s.low)) * Math.PI) ** 0.5) * p.size
    let stop = h < 0 || h > s.height ? 0 : off < s.trunk * p.size ? 1 : h > s.low && off < R ? 0.9 * smooth((R - off) / (R * 0.4)) : 0
    if (stop > 0) { light *= 1 - stop; blame?.set(p, (blame.get(p) ?? 0) + stop) }
  }
  return light
}
const spots = (p: Place, wide: number) => [-1, -0.33, 0.33, 1].flatMap((a) => [-0.7, 0.7].flatMap((b) => [0.5, 1.3].map((y) => [p.x + a * wide, G[at(p.x, p.z)]! + y, p.z + b * wide * 0.6] as const)))
const lit = (p: Place) => UPS.map((up) => { const l = spots(p, 1.7).map(([x, y, z]) => reaches(x, y, z, up)); return l.reduce((a, b) => a + b, 0) / l.length })
let felled = 0
for (const p of places) if (p.kind === 'feed') for (let round = 0; round < 60; round++) {
  if (Math.min(...lit(p)) > 0.8) break
  const blame = new Map<Growing, number>(); for (const up of UPS) for (const [x, y, z] of spots(p, 1.7)) reaches(x, y, z, up, blame)
  const [worst] = [...blame].filter(([q]) => !kept.has(q)).sort((a, b) => b[1] - a[1]); if (!worst) break
  plants.splice(plants.indexOf(worst[0]), 1); const l = grid.get(key(worst[0].x, worst[0].z)); if (l) l.splice(l.indexOf(worst[0]), 1); felled++
}

// ---- Under the trees --------------------------------------------------------

const some = (kind: Grows, tries: number, rule: (x: number, z: number) => number, size: () => number, wide = 0.9) => { for (let n = 0; n < tries; n++) { const x = r.range(-EDGE, EDGE), z = r.range(-EDGE, EDGE), s = size(); if (r.next() < rule(x, z) && clear(x, z, wide) && roomFor(kind, x, z, s)) put(kind, x, z, { size: s }) } }
const patch = (x: number, z: number, s: number, seed: number, cut: number) => smooth((noise(x / s, z / s, seed) - cut) * 3)
some('fallen', 60, () => 0.4, () => r.range(0.6, 0.95), 5)
some('stump', 700, () => 0.35, () => r.range(0.5, 1.15)); some('log', 2600, (x, z) => 0.5 - 0.3 * open(x, z), () => r.range(0.45, 1.25), 1.8)
some('boulder', 2600, (x, z) => patch(x, z, 15, 51, 0.1) * 0.4 + 0.012, () => r.range(0.3, 1.35) ** 1.4)
some('youngSpruce', 5200, (x, z) => conifers(x, z) * 0.32 * patch(x, z, 12, 52, -0.15) + (wall(x, z) ? 0.28 : 0), () => r.range(0.35, 1.8))
some('youngBeech', 5200, (x, z) => (behind(x, z) ? 0 : (1 - conifers(x, z)) * 0.42 * patch(x, z, 11, 53, -0.1) + 0.02), () => r.range(0.4, 1.35))
/** Ferns stand in groups where it is wet, and where a hunter lies in wait. */
const ferny = (x: number, z: number) => { const o = open(x, z), w = toWay(x, z); if (o > 0.35 || w < 0.45) return 0; let k = patch(x, z, 7.5, 54, -0.12 - wet(x, z) * 0.3) * (1 - 0.6 * conifers(x, z)); for (const v of views) { const d = Math.hypot(x - v.from[0], z - v.from[1]); if (d < 9 && d > 0.9) k = Math.max(k, 0.75) } return k }
for (let n = 0; n < 60000; n++) {
  const near0 = r.chance(0.12), v = views[n & 1]!, a = r.next() * TAU, d = r.range(0.9, 10), x = near0 ? v.from[0] + Math.sin(a) * d : r.range(-72, 72), z = near0 ? v.from[1] + Math.cos(a) * d : r.range(-72, 72), s = r.range(0.55, 1.25)
  if (r.next() > ferny(x, z)) continue
  const w = views.map((q) => sight(x, z, q)); if (w.some((q) => q.k > 0.04 && q.k < 1 && Math.abs(q.off) < 0.55 + q.k * 3)) continue
  if (roomFor('fern', x, z, s)) put('fern', x, z, { size: s })
}

// ---- Long views -------------------------------------------------------------

// Rides through the wood along which one sees a stag from 80 to 120 m, two low rises to look from, and small meadows where they end.
// They are cut into the finished wood, so that everything beside them, the two stages and the title stay as they were.
interface Ride { a: [number, number]; b: [number, number]; /** Half its width at both ends. */ wide: [number, number] }
const RISES: { x: number; z: number; R: number; up: number }[] = [{ x: 11, z: -37, R: 9, up: 1.7 }, { x: -56, z: -24, R: 9, up: 1.6 }]
const rides: Ride[] = [
  { a: [11, -37], b: [80, 19], wide: [3.6, 7] }, { a: [11, -37], b: [-83, -41], wide: [3.6, 6] }, { a: [-56, -24], b: [-66, 64], wide: [3.8, 6.5] },
  { a: [58, -64], b: [80, 54], wide: [4.5, 6.5] }, { a: [22, 86], b: [-66, 64], wide: [4, 6] },
]
const meadows: [number, number, number][] = [[80, 19, 12], [-83, -41, 10], [-66, 64, 10], [58, -64, 9], [80, 54, 9], [22, 86, 8]]
/** 1 in the middle of a ride or meadow, 0 outside, with a ragged edge. spare: metres added. */
const cut = (x: number, z: number, spare = 0) => {
  const rag = noise(x / 5.5, z / 5.5, 71) * 1.5 + noise(x / 15, z / 15, 72) * 1.6; let c = 0
  for (const q of rides) { const ex = q.b[0] - q.a[0], ez = q.b[1] - q.a[1], l = ex * ex + ez * ez, k = clamp(((x - q.a[0]) * ex + (z - q.a[1]) * ez) / l), d = Math.hypot(x - q.a[0] - ex * k, z - q.a[1] - ez * k), w = lerp(q.wide[0], q.wide[1], k) + rag + spare; c = Math.max(c, 1 - smooth((d - w + 1.2) / 2.4)) }
  for (const [mx, mz, R] of meadows) c = Math.max(c, 1 - smooth((Math.hypot(x - mx, z - mz) - R - rag * 1.3 - spare + 1.5) / 3)); return c
}
/** The same for everybody without a number of the planting: whether a plant at the edge may stay. */
const dice = (p: Growing) => { const v = Math.sin(p.x * 12.9898 + p.z * 78.233) * 43758.5453; return v - Math.floor(v) }
for (const s of RISES) raise(s.x, s.z, s.R, s.up)
// The ground of a ride hangs between its ends like a rope: no hill stands before the hooves, and its banks are wide and soft.
for (const q of rides) {
  const ha = rough(...q.a), hb = rough(...q.b), ex = q.b[0] - q.a[0], ez = q.b[1] - q.a[1], l2 = ex * ex + ez * ez
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) { const x = i * CELL - HALF, z = j * CELL - HALF, t = ((x - q.a[0]) * ex + (z - q.a[1]) * ez) / l2; if (t < -0.12 || t > 1.12) continue; const k = clamp(t), d = Math.hypot(x - q.a[0] - ex * k, z - q.a[1] - ez * k), w = lerp(q.wide[0], q.wide[1], k), side = 1 - smooth((d - w) / 13); if (side <= 0) continue
    const o = j * (N + 1) + i, line = lerp(ha, hb, k) - 1.0 * Math.sin(Math.PI * k) ** 0.8 - 0.05, over = G[o]! - line; if (over > -0.4) G[o]! -= side * (over > 0.4 ? over : (over + 0.4) ** 2 / 1.6) }
}
let opened = 0; for (let i = plants.length; i--;) { const p = plants[i]!; if (kept.has(p)) continue; const low = p.kind === 'fern' || p.kind === 'youngSpruce' || p.kind === 'youngBeech', c = cut(p.x, p.z, tall(p.kind) || p.kind === 'fallen' ? 0.4 : low ? 0.8 : -0.6); if (c > 0.5 || (c > 0.08 && low && dice(p) < 0.6)) { plants.splice(i, 1); opened++ } }

// ---- Trees push the ground up -----------------------------------------------

for (const p of plants) if (p.kind === 'oak') raise(p.x, p.z, 2.2 * p.size, 0.42 * p.size); else if (tall(p.kind)) raise(p.x, p.z, 0.95 * p.size, 0.2 * p.size); else if (p.kind === 'stump') raise(p.x, p.z, 0.7, 0.12); else if (p.kind === 'fallen') raise(p.x - Math.sin(p.turn) * 0.9 * p.size, p.z - Math.cos(p.turn) * 0.9 * p.size, 1.25 * p.size, -0.6 * p.size)
let low = Infinity, high = -Infinity; for (const h of G) { low = Math.min(low, h); high = Math.max(high, h) }
const step = (high - low) / 65535, H = Uint16Array.from(G, (h) => Math.round((h - low) / step))
const mask = new Uint8Array(M * M * 4); for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) { const x = ((i + 0.5) / M) * SIDE - HALF, z = ((j + 0.5) / M) * SIDE - HALF, k = (j * M + i) * 4; mask[k] = conifers(x, z) * 255; mask[k + 1] = wet(x, z) * 255; mask[k + 2] = Math.max(open(x, z), 0.82 * cut(x, z, -0.8)) * 255; mask[k + 3] = (1 - smooth((toWay(x, z) - 0.15) / 0.7)) * 255 }

const trunks: number[] = [], stand = (x: number, z: number, R: number, h: number) => trunks.push(x, z, R, h)
for (const p of plants) {
  const s = SIZES[p.kind]
  if (tall(p.kind)) stand(p.x, p.z, s.trunk * p.size * (p.kind === 'oak' ? 1.25 : 1.12), s.height * p.size * 0.6)
  else if (p.kind === 'stump' || (p.kind === 'boulder' && p.size > 0.55)) stand(p.x, p.z, s.trunk * p.size, s.height * p.size)
  else if (p.kind === 'fallen') for (let k = 0; k < FALLEN; k += 0.8) stand(p.x + Math.sin(p.turn) * k * p.size, p.z + Math.cos(p.turn) * k * p.size, (k < 0.5 ? 1.1 : s.trunk * (1 - k / FALLEN / 2.4)) * p.size, (k < 0.5 ? 2 : 1.15 - k * 0.045) * p.size)
}
void LOG
const ground = (x: number, z: number) => { const u = clamp((x + HALF) / CELL, 0, N - 1e-3), v = clamp((z + HALF) / CELL, 0, N - 1e-3), i = Math.floor(u), j = Math.floor(v), s = u - i, t = v - j, g = (a: number, b: number) => G[b * (N + 1) + a]!; return s > t ? g(i, j) + (g(i + 1, j) - g(i, j)) * s + (g(i + 1, j + 1) - g(i + 1, j)) * t : g(i, j) + (g(i, j + 1) - g(i, j)) * t + (g(i + 1, j + 1) - g(i, j + 1)) * s }
const stages: LandHead['stages'] = views.map((v, i) => ({ place: v.at.i, sunYaw: SUN, hour: 7.6, from: [v.from[0], ground(...v.from), v.from[1]], far: i === 0 }) satisfies Omit<Stage, 'from'> & { from: [number, number, number] })
const head: LandHead = { side: SIDE, n: N, low, step, m: M, plants: plants.length, trunks: trunks.length / 4, places, stages, camps: [{ x: 6, z: -52, yaw: 0 }], region: 0 }

// ---- File -------------------------------------------------------------------

const text = new TextEncoder().encode(JSON.stringify(head)), pad = (n: number) => (n + 3) & ~3, list = Float32Array.from(plants.flatMap((p) => { const q = [GROWS.indexOf(p.kind), p.x, p.z, ground(p.x, p.z), p.size, p.turn, p.variant, p.age]; if (q.length !== PLANT) throw new Error('numbers'); return q })), T = Float32Array.from(trunks)
const parts = [H, mask, list, T].map((a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength)), size = parts.reduce((n, p) => n + pad(p.length), pad(8 + text.length)), bytes = new Uint8Array(size), dv = new DataView(bytes.buffer)
dv.setUint32(0, 0x444e414c, true); dv.setUint32(4, text.length, true); bytes.set(text, 8); let o = pad(8 + text.length); for (const p of parts) { bytes.set(p, o); o += pad(p.length) }
mkdirSync(path.dirname(out), { recursive: true }); writeFileSync(out, bytes)

// ---- Checks -----------------------------------------------------------------

const land = readLand(bytes.buffer), counts: Partial<Record<Grows, number>> = {}; for (const p of land.plants) counts[p.kind] = (counts[p.kind] ?? 0) + 1
const e = 0.8, steep = (x: number, z: number) => Math.hypot(land.height(x + e, z) - land.height(x - e, z), land.height(x, z + e) - land.height(x, z - e)) / (2 * e)
let way = 0; for (const t of trails) for (let i = 0; i < t.length - 1; i++) { const [ax, az] = t[i]!, [bx, bz] = t[i + 1]!, l = Math.hypot(bx - ax, bz - az); for (let s = 0; s < l - 1; s += 0.5) { const a = land.height(lerp(ax, bx, s / l), lerp(az, bz, s / l)), b = land.height(lerp(ax, bx, (s + 1) / l), lerp(az, bz, (s + 1) / l)); way = Math.max(way, Math.abs(b - a)) } }
let place = 0; for (const p of places) for (let a = 0; a < 40; a++) place = Math.max(place, steep(p.x + Math.sin(a) * p.radius * 0.8 * ((a % 5) / 5), p.z + Math.cos(a) * p.radius * 0.8 * ((a % 5) / 5)))
console.log(JSON.stringify({ file: `${(bytes.length / 1024).toFixed(0)} KB`, counts, opened, treesPerHectare: Math.round((plants.filter((p) => tall(p.kind)).length / (SIDE * SIDE)) * 1e4), felled, heights: [low.toFixed(1), high.toFixed(1)], steepestWay: way.toFixed(2), steepestPlace: place.toFixed(2), overTheLine: views.map((v) => { let up = -9; for (let s = 0.03; s < 0.97; s += 0.01) up = Math.max(up, land.height(lerp(v.from[0], v.at.x, s), lerp(v.from[1], v.at.z, s)) - lerp(land.height(...v.from) + 1.15, land.height(v.at.x, v.at.z) + 0.1, s)); return up.toFixed(2) }), sunShare: places.slice(0, 2).map((p) => lit(p).map((v) => v.toFixed(2))) }))
for (const s of land.stages) { const p = land.places[s.place]!, turn = Math.abs(Math.atan2(Math.sin(SUN - Math.atan2(p.x - s.from.x, p.z - s.from.z)), Math.cos(SUN - Math.atan2(p.x - s.from.x, p.z - s.from.z)))); console.log(s.far ? 'far' : 'near', 'metres', Math.hypot(p.x - s.from.x, p.z - s.from.z).toFixed(1), 'sun beside the line by', ((turn * 180) / Math.PI).toFixed(0), 'degrees, trunk in the way:', land.trunk(new Vector3(s.from.x, s.from.y + 1.5, s.from.z), new Vector3(p.x, land.height(p.x, p.z) + 1, p.z))) }
const map = process.argv.indexOf('--map')
if (map > 0) {
  const sharp = (await import('sharp')).default, K = 9, W = 120 * K, c: Partial<Record<Grows, string>> = { spruce: '#0a4a3a', beech: '#a07a20', birch: '#ddd', oak: '#7a3010', youngSpruce: '#2a8a5a', youngBeech: '#d0b040', stump: '#604020', fallen: '#402000', log: '#805030', boulder: '#888', fern: '#40a030', snag: '#777' }
  const dot = (p: Growing) => { const s = SIZES[p.kind], X = (p.x + 60) * K, Y = (60 - p.z) * K; return p.kind === 'fallen' ? `<line x1="${X}" y1="${Y}" x2="${X + Math.sin(p.turn) * FALLEN * p.size * K}" y2="${Y - Math.cos(p.turn) * FALLEN * p.size * K}" stroke="#402000" stroke-width="8"/>` : `${tall(p.kind) ? `<circle cx="${X}" cy="${Y}" r="${s.crown * p.size * K}" fill="${c[p.kind]}" opacity=".13"/>` : ''}<circle cx="${X}" cy="${Y}" r="${Math.max(2, s.trunk * p.size * K)}" fill="${c[p.kind]}"/>` }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${W}"><rect width="100%" height="100%" fill="#eee8d8"/>${trails.map((t) => `<polyline fill="none" stroke="#c0a080" stroke-width="12" points="${t.map(([x, z]) => `${(x + 60) * K},${(60 - z) * K}`).join(' ')}"/>`).join('')}${places.map((p) => `<circle cx="${(p.x + 60) * K}" cy="${(60 - p.z) * K}" r="${p.radius * K}" fill="#ffe080" opacity=".6"/>`).join('')}${plants.map(dot).join('')}${views.map((v) => `<line x1="${(v.from[0] + 60) * K}" y1="${(60 - v.from[1]) * K}" x2="${(v.at.x + 60) * K}" y2="${(60 - v.at.z) * K}" stroke="red" stroke-width="2"/>`).join('')}<line x1="60" y1="60" x2="${60 + 80 * Math.sin(SUN)}" y2="${60 - 80 * Math.cos(SUN)}" stroke="orange" stroke-width="6"/></svg>`
  await sharp(Buffer.from(svg)).png().toFile(process.argv[map + 1]!)
}
