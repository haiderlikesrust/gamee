/**
 * The wished shape of the racing coast: courses, shore, rivers, and the mean height the land should have.
 * erode.ts makes real land out of it, pack.ts bakes both into public/game-assets/real/race.
 * x east, z south, y up, metres, sea level 0.
 */
import { clamp, fbm, lerp, noise, Rng, smooth } from '../../games/engine/math'

export type P2 = readonly [number, number]
export type P3 = readonly [number, number, number]
/** A course: n places about 2 m apart. */
export interface Line { n: number; step: number; length: number; x: Float64Array; y: Float64Array; z: Float64Array }

// ---- Courses, the numbers of the plan. race/course.ts holds the same ones, check.ts compares them. ----

const ROAD: P3[] = [[-560, 7, 900], [-575, 7, 650], [-600, 8, 400], [-668, 14, 190], [-742, 24, -10], [-760, 34, -230], [-690, 44, -420], [-700, 54, -620], [-800, 60, -800], [-790, 66, -985], [-620, 74, -1090], [-420, 84, -1060], [-270, 94, -930], [-90, 104, -900], [60, 114, -990], [250, 122, -960], [330, 126, -800], [235, 124, -640], [250, 120, -440], [400, 112, -300], [430, 100, -90], [300, 88, 40], [120, 78, 60], [20, 66, 190], [90, 52, 350], [230, 42, 470], [240, 32, 650], [110, 22, 790], [-60, 15, 860], [-190, 11, 985], [-330, 8, 1130], [-480, 7, 1110]]
const BOAT: P2[] = [[-800, 720], [-800, 420], [-860, 140], [-930, -60], [-1060, -180], [-1205, -222], [-1350, -160], [-1390, 10], [-1310, 180], [-1180, 330], [-1210, 520], [-1340, 720], [-1260, 930], [-1040, 960], [-880, 880]]
const AIR: P3[] = [[-880, 30, 620], [-900, 24, 250], [-940, 22, -150], [-990, 26, -560], [-1010, 40, -850], [-900, 60, -1130], [-640, 90, -1320], [-330, 120, -1370], [60, 148, -1260], [420, 158, -1130], [640, 150, -820], [610, 130, -420], [660, 110, 0], [560, 88, 380], [300, 70, 640], [-60, 52, 740], [-420, 40, 800], [-700, 34, 860]]

/** Closed centripetal Catmull-Rom through the points, even steps of about 2 m, averaged twice over 2 w + 1 places. */
function course(points: readonly P3[], w: number): Line {
  const n = points.length, raw: number[][] = []
  for (let i = 0; i < n; i++) {
    const p = [-1, 0, 1, 2].map((k) => points[(i + k + n) % n]!), t = [0]
    for (let k = 1; k < 4; k++) t.push(t[k - 1]! + Math.hypot(p[k]![0] - p[k - 1]![0], p[k]![2] - p[k - 1]![2]) ** 0.5)
    for (let j = 0; j < 40; j++) {
      const u = lerp(t[1]!, t[2]!, j / 40)
      raw.push([0, 1, 2].map((c) => {
        const A = (a: number, b: number) => ((t[b]! - u) * p[a]![c]! + (u - t[a]!) * p[b]![c]!) / (t[b]! - t[a]!), a1 = A(0, 1), a2 = A(1, 2), a3 = A(2, 3), b1 = ((t[2]! - u) * a1 + (u - t[0]!) * a2) / (t[2]! - t[0]!), b2 = ((t[3]! - u) * a2 + (u - t[1]!) * a3) / (t[3]! - t[1]!)
        return ((t[2]! - u) * b1 + (u - t[1]!) * b2) / (t[2]! - t[1]!)
      }))
    }
  }
  const far = [0]; for (let i = 1; i <= raw.length; i++) { const a = raw[i - 1]!, b = raw[i % raw.length]!; far.push(far[i - 1]! + Math.hypot(a[0]! - b[0]!, a[2]! - b[2]!)) }
  const L = far.at(-1)!, N = Math.round(L / 2); let p: number[][] = []
  for (let i = 0, a = 0; i < N; i++) { const s = (i * L) / N; while (far[a + 1]! < s) a++; const f = (s - far[a]!) / (far[a + 1]! - far[a]!), A = raw[a]!, B = raw[(a + 1) % raw.length]!; p.push(A.map((v, c) => lerp(v, B[c]!, f))) }
  for (let r = 0; r < 2; r++) p = p.map((_, i) => { const s = [0, 0, 0]; for (let j = -w; j <= w; j++) p[(i + j + N) % N]!.forEach((v, k) => (s[k]! += v)); return s.map((v) => v / (2 * w + 1)) })
  let length = 0; for (let i = 0; i < N; i++) { const a = p[i]!, b = p[(i + 1) % N]!; length += Math.hypot(a[0]! - b[0]!, a[2]! - b[2]!) }
  return { n: N, step: length / N, length, x: Float64Array.from(p, (q) => q[0]!), y: Float64Array.from(p, (q) => q[1]!), z: Float64Array.from(p, (q) => q[2]!) }
}
export const road = course(ROAD, 4)
{ // Never steeper than 8.5 %.
  const { n, y } = road, g = 0.085 * road.step
  for (let r = 0; r < 3; r++) { for (let i = 0; i < 2 * n; i++) y[i % n] = Math.min(y[i % n]!, y[(i - 1 + n) % n]! + g); for (let i = 2 * n; i > 0; i--) y[i % n] = Math.min(y[i % n]!, y[(i + 1) % n]! + g) }
  for (let t = 0; t < 500; t++) { const o = y.slice(); for (let i = 0; i < n; i++) y[i] = o[i]! * 0.5 + (o[(i - 1 + n) % n]! + o[(i + 1) % n]!) * 0.25 }
}
export const boats = course(BOAT.map(([x, z]) => [x, 0, z] as const), 6)
export const air = course(AIR, 10)

/** Quick answer to "which place of the course is nearest", as far as r metres. */
export function finder(l: Line, cell = 48) {
  const cells = new Map<number, number[]>(), key = (a: number, b: number) => (a + 500) * 4096 + b + 500
  for (let i = 0; i < l.n; i++) { const k = key(Math.floor(l.x[i]! / cell), Math.floor(l.z[i]! / cell)); (cells.get(k) ?? cells.set(k, []).get(k)!).push(i) }
  const out = { d: 0, i: 0, side: 0 }
  /** d metres, i place, side + on the left of the direction of travel. */
  return (x: number, z: number, r: number) => {
    let best = r * r, at = -1; const a0 = Math.floor((x - r) / cell), a1 = Math.floor((x + r) / cell), b0 = Math.floor((z - r) / cell), b1 = Math.floor((z + r) / cell)
    for (let a = a0; a <= a1; a++) for (let b = b0; b <= b1; b++) for (const i of cells.get(key(a, b)) ?? []) { const d = (l.x[i]! - x) ** 2 + (l.z[i]! - z) ** 2; if (d < best) { best = d; at = i } }
    if (at < 0) return null
    // Exact foot on the two pieces beside the nearest place.
    let d = Infinity, i = at, side = 1
    for (const k of [(at - 1 + l.n) % l.n, at]) { const q = (k + 1) % l.n, ex = l.x[q]! - l.x[k]!, ez = l.z[q]! - l.z[k]!, t = clamp(((x - l.x[k]!) * ex + (z - l.z[k]!) * ez) / (ex * ex + ez * ez)), dx = x - l.x[k]! - ex * t, dz = z - l.z[k]! - ez * t, e = Math.hypot(dx, dz); if (e < d) { d = e; i = k + t; side = dx * ez - dz * ex >= 0 ? 1 : -1 } }
    out.d = d; out.i = i; out.side = side; return out
  }
}
/** Value of a course array between two places. */
export const along = (a: ArrayLike<number>, i: number) => { const n = a.length, k = Math.floor(i), f = i - k; return a[k % n]! * (1 - f) + a[(k + 1) % n]! * f }

// ---- Shore and water ----

/** From far south to far north, land lies east. The middle part is the plan's, the ends run on as headlands behind each other. */
const SHORE: P2[] = [[-2700, 6700], [-2900, 5600], [-2200, 4900], [-2350, 4300], [-1500, 3700], [-1420, 3250], [-1980, 2820], [-1900, 2560], [-1330, 2350], [-1210, 2020], [-1090, 1740], [-1060, 1545], [-1210, 1370], [-1250, 1215], [-1135, 1130], [-945, 1165], [-770, 1125], [-655, 1030], [-592, 930], [-574, 880], [-576, 780], [-585, 660], [-598, 540], [-622, 425], [-655, 345], [-712, 200], [-790, 70], [-812, 10], [-800, -60], [-782, -105], [-690, -118], [-655, -142], [-700, -172], [-800, -178], [-826, -250], [-775, -330], [-752, -430], [-772, -600], [-835, -700], [-872, -800], [-895, -900], [-872, -1010], [-800, -1110], [-730, -1180], [-745, -1235], [-850, -1290], [-900, -1450], [-1010, -1700], [-1460, -1960], [-1560, -2160], [-1330, -2480], [-1420, -2800], [-2150, -3180], [-2560, -3420], [-2480, -3750], [-2350, -4150], [-2900, -4600], [-3650, -4900], [-3800, -5250], [-3600, -5700], [-3900, -6300], [-4000, -6700]]
/** Streams from the mountain to the sea: x, z, height of the bed. half: metres to where the valley side begins. */
export interface Stream { points: P3[]; half: number; side: number }
export const STREAMS: Stream[] = [
  // The river: through the planes' valley, the gorge under the viaduct, the plain, the harbour.
  { points: [[1050, -1750, 190], [900, -1330, 138], [700, -1000, 96], [632, -780, 75], [618, -560, 66], [612, -400, 61], [640, -200, 59], [655, 0, 57], [628, 150, 53], [560, 235, 47], [420, 300, 38], [290, 282, 28], [180, 296, 21], [50, 262, 14], [-60, 282, 11], [-150, 335, 8.5], [-270, 402, 6], [-370, 500, 3.6], [-470, 556, 2], [-560, 584, -0.6], [-600, 592, -2.5], [-660, 596, -5]], half: 13, side: 0.95 },
  // The ravine that the planes climb.
  { points: [[430, -1140, 124], [250, -1205, 114], [60, -1262, 104], [-130, -1330, 93], [-330, -1372, 66], [-490, -1350, 32], [-640, -1312, 11], [-740, -1240, 5], [-800, -1205, 4], [-860, -1190, -5]], half: 16, side: 0.85 },
  { points: [[430, -1140, 124], [540, -1030, 108], [632, -780, 75]], half: 16, side: 0.85 },
  // Under the cove bridge, and the brook that drains the bowl inside the loop.
  { points: [[120, -640, 86], [-10, -520, 66], [-150, -430, 44], [-270, -330, 28], [-380, -235, 21], [-480, -160, 14], [-560, -128, 7], [-630, -134, 3], [-672, -140, 1.2], [-720, -142, -3], [-830, -140, -8]], half: 7, side: 0.9 },
  // Smaller ones.
  { points: [[-60, 560, 26], [-180, 470, 14], [-300, 420, 6]], half: 8, side: 0.6 },
  { points: [[-560, -1800, 230], [-700, -1640, 110], [-850, -1560, 30], [-950, -1540, -2]], half: 8, side: 0.8 },
  { points: [[-250, 1700, 64], [-480, 1420, 16], [-620, 1250, 5], [-730, 1130, 0], [-790, 1090, -4]], half: 12, side: 0.6 },
  { points: [[-600, 1640, 60], [-760, 1530, 22], [-930, 1580, -2]], half: 10, side: 0.7 },
  { points: [[420, 300, 38], [560, 420, 40], [760, 560, 43], [1050, 640, 125]], half: 9, side: 0.8 },
  { points: [[655, 0, 57], [860, -60, 104], [1130, 20, 190]], half: 8, side: 0.9 },
]

function wander(points: P2[], rough: (x: number, z: number, l: number) => number, least: number, seed: number): P2[] {
  const r = new Rng(seed); let p = points
  for (let again = true; again;) { again = false; const q: P2[] = [p[0]!]; for (let i = 1; i < p.length; i++) { const [ax, az] = p[i - 1]!, [bx, bz] = p[i]!, l = Math.hypot(bx - ax, bz - az); if (l > least) { again = true; const o = (r.next() - 0.5) * rough((ax + bx) / 2, (az + bz) / 2, l) * l, t = r.range(0.4, 0.6); q.push([lerp(ax, bx, t) + ((bz - az) / l) * o, lerp(az, bz, t) - ((bx - ax) / l) * o]) } q.push(p[i]!) } p = q }
  return p
}
const findRoad = finder(road)
/** Calm along the quay, torn at the cliffs, and never nearer to the road than a cliff needs. */
export const shore: P2[] = wander(SHORE, (x, z) => (z > 330 && z < 960 && x > -760 ? 0.03 : Math.abs(z) < 1500 ? 0.5 : 0.62), 16, 7).map(([x, z]) => {
  if (z > 330) return [x, z]
  const q = findRoad(x, z, 90); if (!q) return [x, z]
  const s = (q.i * road.step), need = s > 1000 && s < 1135 ? 0 : 34 + along(road.y, q.i) * 0.45; if (q.side > 0 && q.d >= need) return [x, z]
  const i = Math.floor(q.i), j = (i + 1) % road.n, ex = road.x[j]! - road.x[i]!, ez = road.z[j]! - road.z[i]!, l = Math.hypot(ex, ez); if (need === 0) return [x, z]
  return [along(road.x, q.i) + (ez / l) * need, along(road.z, q.i) - (ex / l) * need]
})
/** x, z, bed for every few metres of a stream. The given points are [x, z, bed]. */
export const beds: { x: Float64Array; z: Float64Array; y: Float64Array; half: number; side: number }[] = STREAMS.map((s, k) => {
  const p2 = s.points.map(([x, z]) => [x, z] as P2), all = wander(p2, () => 0.42, 14, 40 + k), at: number[] = []; let i = 0; for (const q of p2) { while (all[i] !== q) i++; at.push(i) }
  const y = new Float64Array(all.length)
  for (let a = 1; a < at.length; a++) { const i0 = at[a - 1]!, i1 = at[a]!; let l = 0; const far = [0]; for (let j = i0 + 1; j <= i1; j++) far.push((l += Math.hypot(all[j]![0] - all[j - 1]![0], all[j]![1] - all[j - 1]![1]))); for (let j = i0; j <= i1; j++) y[j] = lerp(s.points[a - 1]![2], s.points[a]![2], far[j - i0]! / l) }
  return { x: Float64Array.from(all, (q) => q[0]), z: Float64Array.from(all, (q) => q[1]), y, half: s.half, side: s.side }
})

/** Distance to an open line and the value there, with everything in squares of 200 m so that a million questions stay cheap. */
function nearLine(xs: ArrayLike<number>, zs: ArrayLike<number>, ys?: ArrayLike<number>) {
  const n = xs.length - 1, C = 200, W = 72, O = 7200, lists: (Int32Array | undefined)[] = new Array(W * W), hit = { d: 0, y: 0 }
  const seg = (i: number, x: number, z: number) => { const ex = xs[i + 1]! - xs[i]!, ez = zs[i + 1]! - zs[i]!, t = clamp(((x - xs[i]!) * ex + (z - zs[i]!) * ez) / (ex * ex + ez * ez || 1)); return [(x - xs[i]! - ex * t) ** 2 + (z - zs[i]! - ez * t) ** 2, t] as const }
  return (x: number, z: number) => {
    const a = clamp(Math.floor((x + O) / C), 0, W - 1), b = clamp(Math.floor((z + O) / C), 0, W - 1); let l = lists[a * W + b]
    if (!l) { const cx = (a + 0.5) * C - O, cz = (b + 0.5) * C - O, ds = Float64Array.from({ length: n }, (_, i) => Math.sqrt(seg(i, cx, cz)[0])), least = Math.min(...ds) + C * 1.4143; l = lists[a * W + b] = Int32Array.from([...ds.keys()].filter((i) => ds[i]! <= least)) }
    let best = Infinity, at = 0, f = 0; for (const i of l) { const [d, t] = seg(i, x, z); if (d < best) { best = d; at = i; f = t } }
    hit.d = Math.sqrt(best); hit.y = ys ? lerp(ys[at]!, ys[at + 1]!, f) : 0; return hit
  }
}
const inside = (px: ArrayLike<number>, pz: ArrayLike<number>, x: number, z: number) => { let c = false; for (let i = 0, j = px.length - 1; i < px.length; j = i++) { const az = pz[j]!, bz = pz[i]!; if ((az > z) !== (bz > z) && x < ((px[i]! - px[j]!) * (z - az)) / (bz - az) + px[j]!) c = !c } return c }
const shoreAt = nearLine(shore.map((p) => p[0]), shore.map((p) => p[1]))
const landX = [...shore.map((p) => p[0]), 9000, 9000], landZ = [...shore.map((p) => p[1]), -6700, 6700]
/** Metres to the shore line, + on land. */
export const toShore = (x: number, z: number) => { const d = shoreAt(x, z).d; return inside(landX, landZ, x, z) ? d : -d }
const bedAt = beds.map((b) => nearLine(b.x, b.z, b.y))
/** The nearest stream: metres to its middle, its bed, half its floor, steepness of the sides. */
export function toStream(x: number, z: number) { let best = Infinity; const out = { d: 1e9, y: 0, half: 0, side: 1, cap: Infinity }; beds.forEach((b, i) => { const h = bedAt[i]!(x, z), e = h.d - b.half, cap = h.y + 1.5 + Math.max(0, e) * b.side + Math.max(0, e - 70) * 0.5; if (cap < out.cap) out.cap = cap; if (e < best) { best = e; out.d = h.d; out.y = h.y; out.half = b.half; out.side = b.side } }); return out }

// ---- What stands along the road, by metres of it ----

type Knots = readonly (readonly [number, number])[]
const table = (k: Knots) => (s: number) => { const L = road.length; s = ((s % L) + L) % L; let i = 1; while (i < k.length - 1 && k[i]![0] < s) i++; const [a, u] = k[i - 1]!, [b, v] = k[i]!; return lerp(u, v, smooth((s - a) / (b - a))) }
export { rimLeft, rimRight, wallLeft, wallRight, BRIDGES, TUNNEL } from '../../games/engine-real/race/strip'
export const bridge = (s: number, list: readonly (readonly [number, number])[], more = 0) => list.some(([a, b]) => s > a - more && s < b + more)

// ---- The wished mean height ----

const thin = Array.from({ length: Math.floor(road.n / 10) }, (_, i) => i * 10), ringX = Float64Array.from({ length: Math.floor(road.n / 8) }, (_, i) => road.x[i * 8]!), ringZ = Float64Array.from(ringX, (_, i) => road.z[i * 8]!)
export const inLoop = (x: number, z: number) => inside(ringX, ringZ, x, z)
const bump = (x: number, z: number, cx: number, cz: number, rx: number, rz: number, h: number, turn = 0) => { const c = Math.cos(turn), s = Math.sin(turn), u = (x - cx) * c + (z - cz) * s, v = -(x - cx) * s + (z - cz) * c; return h * Math.exp(-((u / rx) ** 2) - (v / rz) ** 2) }
/** How strongly the open sea side of the road must fall away, 0 to 1. */
export const seaside = table([[0, 0], [300, 0], [480, 0.6], [560, 1], [2000, 1], [2120, 0], [6363, 0]])
/** Level ground of the harbour town, 0 to 1, with a ragged edge. */
export function town(x: number, z: number) { const w = fbm(x / 190, z / 190, 3, 63) * 120, u = x + w, v = z + w * 0.8; return smooth((x + 720) / 40) * smooth((-335 + 0.22 * (z - 600) - u) / 150) * smooth((v - 350) / 130) * smooth((1150 - v) / 130) }
/** Mean height of the land. The erosion carves valleys below it and leaves ridges above it. */
export function wish(x: number, z: number): number {
  const d = toShore(x, z); if (d <= 0) return 0
  let a = 0, b = 0, near = Infinity; for (const i of thin) { const e = (road.x[i]! - x) ** 2 + (road.z[i]! - z) ** 2, w = 1 / (e * e + 4e5); a += w * road.y[i]!; b += w; if (e < near) near = e }
  const dr = Math.sqrt(near), base = a / b, loop = dr < 2600 && inLoop(x, z)
  let h = base
  if (loop) {
    h -= 40 * smooth((dr - 20) / 150) * smooth((h - 24) / 50)
    h += bump(x, z, -575, 40, 80, 190, 30, 0.12) + bump(x, z, -560, -330, 90, 170, 34, -0.1) + bump(x, z, -560, -720, 100, 160, 18)
    h += fbm(x / 260, z / 260, 3, 20) * 13 * smooth((dr - 60) / 160)
  } else {
    // Ranges that run along the coast, each higher and farther inland than the one before.
    const wx = fbm(x / 1700, z / 1700, 4, 31) * 1150, dd = d + wx * smooth(d / 900), m = (k: number, s: number) => clamp(0.72 + 1.05 * fbm(x / s, z / s + k * 7, 3, 50 + k), 0.2, 1.5)
    const range = (c: number, w: number, k: number, y: number) => y * m(k, 1100 + 300 * k) * Math.exp(-(((dd - c) / w) ** 2))
    const coast = 60 + Math.max(range(650, 480, 0, 270), range(1800, 700, 1, 450), range(3300, 900, 2, 740), range(5300, 1500, 3, 1150)) + 70 * smooth((dd - 700) / 2500) + 90 * fbm(x / 700, z / 700, 3, 57) * smooth(d / 700)
    const out = smooth((dr - 40) / 620), north = smooth((-z - 1330) / 500), east = smooth((x - 700) / 420), south = smooth((z - 1150) / 600), far = smooth((dr - 900) / 900)
    h = lerp(h, Math.max(h, coast * smooth(d / 330)), out * Math.max(north, east, south * 0.8, far))
    h += fbm(x / 260, z / 260, 3, 21) * 14 * smooth((dr - 60) / 160)
    // Open views: down to the northern ravine from the Nose, into the planes' valley from the moor.
    h -= (h - 6) * 0.62 * smooth((dr - 14) / 130) * smooth((-430 - x) / 220) * smooth((-z - 760) / 160) * smooth((z + 1420) / 120)
    h -= 34 * smooth((dr - 16) / 120) * smooth((x - 250) / 60) * smooth((-120 - z) / 80) * smooth((z + 900) / 120) * smooth((660 - x) / 120)
    // Between road and sea the land falls away behind the rail.
    const q = findRoad(x, z, 260)
    if (q && q.side > 0) { const s = q.i * road.step, w = seaside(s); if (w > 0) { const y = along(road.y, q.i), t = clamp((q.d - 11) / Math.max(12, q.d - 11 + d)); h = lerp(h, Math.min(h, Math.max(2, y * (1 - 0.86 * t) - 2)), w) } }
  }
  h += bump(x, z, 452, -140, 125, 60, 58, 0.18) + bump(x, z, 520, -150, 90, 80, 14) // the spur with the tunnel
  h = Math.min(h, toStream(x, z).cap)
  // Towns: the harbour and its plain, the village on the pass.
  const plain = town(x, z)
  h = lerp(h, 5.6 + Math.max(0, x + 540) * 0.02 + Math.max(0, z - 1000) * 0.02, plain)
  const cliff = plain > 0.05 ? 5 : 20 + 14 * noise(x / 90, z / 90, 61)
  return h * smooth(0.25 + d / cliff)
}
/** Bed of the sea. d metres to the shore, negative. */
export function seabed(x: number, z: number, d: number): number {
  const e = -d, quay = smooth((x + 1000) / 200) * smooth((z - 300) / 120) * smooth((960 - z) / 60)
  let h = -(lerp(0.9, 3.4, quay) + Math.min(e, 90) * lerp(0.115, 0.07, quay) + Math.max(0, e - 90) * 0.03) + fbm(x / 60, z / 60, 3, 71) * 1.6 * smooth(e / 30)
  // Shoals around the stacks give the surf something to break on.
  for (const [cx, cz] of STACKS) h = Math.max(h, -2.2 - Math.max(0, Math.hypot(x - cx, z - cz) - 20) * 0.32)
  return Math.max(-30, h)
}
/** Free rocks in the sea; the models are placed by package C. */
export const STACKS: P2[] = [[-1090, -330], [-1310, -330], [-1480, 60], [-1430, 560]]
