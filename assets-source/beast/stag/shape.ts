// @ts-nocheck: the project forbids unchecked array access, which makes geometry code unreadable.
/** Where the points of the cage lie for a red deer stag: the skin without its hair (the coat adds 5 to 45 mm). Metres, x to his left, y up, z forward. Measured on the references, corrected by real measures. */
import { add, cross, mix, mul, sub, unit, type V } from '../../../scripts/beast/kit'
import type { Foot, Ring, Shape } from '../../../scripts/beast/hoof'
type ZY = readonly [number, number]
const TRUNK = [0, 0.03, 0.14, 0.32, 0.52, 0.72, 0.88, 0.975, 1], NECK = [0, 0.04, 0.15, 0.32, 0.52, 0.72, 0.88, 0.97, 1], HEAD = [0, 0.06, 0.20, 0.32, 0.44, 0.60, 0.77, 0.92, 1]
/** A ring in a leaning plane: from the point on the back to the point under the belly; half widths in mm; shares of the way down. */
const ring = (T: ZY, B: ZY, w: readonly number[], t: readonly number[] = TRUNK, s: readonly number[] = []): V[] => { const l = Math.hypot(B[0] - T[0], B[1] - T[1]), n = [-(B[1] - T[1]) / l, (B[0] - T[0]) / l]; return t.map((k, j): V => [(j % 8 ? w[j - 1] : 0) / 1000, T[1] + (B[1] - T[1]) * k + n[1] * (s[j] ?? 0) / 1000, T[0] + (B[0] - T[0]) * k + n[0] * (s[j] ?? 0) / 1000]) }
const flat = (l: readonly (readonly [number, number, number])[]): V[] => l.map(([x, y, z]) => [x, y, z])
/** Places in the side picture of the head (pixels) as [z, y]. */
const px = (x: number, y: number): ZY => [(818.6 - x) / 551, (966 - y) / 551], HEAD_ON: V = [0, 0.015, 0.085], spot = (x: number, y: number, half: number): V => [half / 1000, px(x, y)[1], px(x, y)[0]], at = (x: number, y: number, half: number): V => add(spot(x, y, half), HEAD_ON)
const head = (T: ZY, B: ZY, w: readonly number[], t: readonly number[] = HEAD) => ring(px(...T), px(...B), w, t)

const drawn: V[][] = [
  flat([[0, 1.15, -0.745], [0, 1.12, -0.757], [0, 1.085, -0.756], [0, 1.02, -0.744], [0, 0.955, -0.724], [0, 0.885, -0.705], [0, 0.825, -0.668], [0, 0.795, -0.618], [0, 0.785, -0.555]]), // 0 middle of the rear
  flat([[0, 1.188, -0.665], [0.034, 1.165, -0.712], [0.066, 1.105, -0.748], [0.096, 1.030, -0.778], [0.114, 0.955, -0.770], [0.122, 0.862, -0.738], [0.092, 0.795, -0.690], [0.034, 0.790, -0.625], [0, 0.778, -0.490]]), // 1 buttock
  flat([[0, 1.222, -0.585], [0.042, 1.214, -0.597], [0.112, 1.162, -0.625], [0.170, 1.065, -0.655], [0.196, 0.955, -0.660], [0.190, 0.842, -0.640], [0, 0, 0], [0.030, 0.784, -0.560], [0, 0.773, -0.420]]), // 2
  flat([[0, 1.238, -0.490], [0.047, 1.234, -0.497], [0.124, 1.188, -0.508], [0.176, 1.085, -0.530], [0.204, 0.955, -0.542], [0.200, 0.825, -0.525], [0, 0, 0], [0.034, 0.778, -0.475], [0, 0.762, -0.350]]), // 3 thigh
  flat([[0, 1.238, -0.385], [0.050, 1.234, -0.387], [0.134, 1.184, -0.385], [0.160, 1.070, -0.398], [0.174, 0.930, -0.412], [0.166, 0.815, -0.405], [0.106, 0.766, -0.368], [0.043, 0.755, -0.380], [0, 0.729, -0.275]]), // 4 hip point and fold of the flank
  ring([-0.275, 1.231], [-0.19, 0.728], [40, 104, 152, 181, 176, 130, 56]),
  ring([-0.17, 1.226], [-0.10, 0.700], [38, 106, 166, 195, 190, 141, 60]),
  ring([-0.06, 1.231], [-0.02, 0.687], [36, 104, 172, 203, 198, 146, 62]),
  ring([0.045, 1.237], [0.07, 0.674], [34, 98, 170, 202, 199, 147, 62]),
  ring([0.13, 1.250], [0.165, 0.664], [31, 88, 157, 191, 190, 140, 58]),
  ring([0.21, 1.267], [0.27, 0.655], [29, 78, 146, 181, 181, 130, 52]), // 10 behind the shoulder
  ring([0.285, 1.279], [0.36, 0.648], [27, 74, 142, 186, 184, 124, 52]),
  ring([0.355, 1.289], [0.45, 0.646], [27, 74, 143, 189, 185, 127, 54]),
  ring([0.42, 1.291], [0.506, 0.655], [29, 80, 144, 186, 183, 131, 58]), // 13 before the foreleg
  ring([0.462, 1.305], [0.572, 0.745], [32, 87, 143, 181, 183, 140, 70]), // 14 breast
  // The neck of the rut: twice as heavy as that of a hind. The mane comes on top.
  ring([0.499, 1.336], [0.655, 0.850], [34, 89, 137, 169, 171, 137, 74], NECK),
  ring([0.538, 1.384], [0.724, 0.956], [34, 85, 128, 156, 158, 128, 71], NECK),
  ring([0.579, 1.440], [0.783, 1.060], [32, 77, 115, 139, 140, 115, 65], NECK),
  ring([0.624, 1.488], [0.819, 1.158], [29, 66, 98, 117, 117, 97, 56], NECK),
  ring([0.668, 1.543], [0.835, 1.237], [27, 60, 86, 98, 96, 78, 46], NECK), // 19
  head([432, 95], [368, 262], [31, 62, 80, 88, 85, 69, 37]), // 20 between the ears
  head([408, 85], [352, 251], [30, 60, 78, 86, 82, 64, 33]),
  head([385, 88], [335, 248], [31, 62, 81, 87, 82, 60, 28], [0, 0.04, 0.15, 0.30, 0.44, 0.60, 0.77, 0.92, 1]), // 22 behind the eye
  head([366, 93], [318, 248], [33, 68, 93, 90, 81, 58, 26], [0, 0.028, 0.125, 0.29, 0.44, 0.60, 0.77, 0.92, 1]),
  head([347, 103], [302, 248], [33, 68, 93, 86, 78, 56, 24], [0, 0.028, 0.125, 0.29, 0.44, 0.60, 0.77, 0.92, 1]),
  head([328, 114], [287, 248], [29, 60, 79, 77, 69, 50, 22], [0, 0.04, 0.16, 0.31, 0.44, 0.60, 0.77, 0.92, 1]), // 25 before the eye
  head([310, 126], [272, 248], [25, 48, 61, 64, 58, 43, 21]),
  head([288, 142], [258, 249], [22, 39, 50, 53, 48, 38, 20], [0, 0.06, 0.20, 0.34, 0.50, 0.68, 0.835, 0.95, 1]), // 27 corner of the mouth
  head([262, 161], [246, 252], [19, 34, 42, 46, 46, 41, 21], [0, 0.06, 0.20, 0.34, 0.50, 0.67, 0.835, 0.95, 1]),
  head([238, 178], [232, 257], [18, 32, 40, 45, 48, 43, 23], [0, 0.07, 0.21, 0.35, 0.50, 0.65, 0.80, 0.94, 1]),
  head([218, 192], [218, 257], [17, 32, 42, 48, 50, 42, 24], [0, 0.07, 0.22, 0.37, 0.52, 0.66, 0.79, 0.94, 1]), // 30
  head([205, 203], [207, 252], [15, 30, 39, 45, 45, 35, 19], [0, 0.07, 0.20, 0.36, 0.54, 0.70, 0.85, 0.95, 1]),
  [spot(196, 208, 0), spot(194, 209, 9), spot(191, 212, 14.5), spot(189, 219, 17), spot(189, 228, 16), spot(192, 236, 17), spot(200, 246, 16), spot(204.5, 251.5, 12), spot(208.5, 253.8, 0)], // 32 rim of the nose pad
  [spot(190, 212, 0), spot(188.5, 214, 0), spot(187.5, 218, 0), spot(187, 223, 0), spot(187.5, 230, 0), spot(191, 238, 0), spot(199, 245.5, 0), spot(201.2, 248.8, 0), spot(203.5, 251.2, 0)], // 33 middle of the nose
]
drawn[31][7] = spot(212, 254.2, 17); drawn[31][8] = spot(218, 256.5, 0) // chin
const step = (l: readonly (readonly [number, number])[], x: number) => { let i = 0; while (i < l.length - 2 && x > l[i + 1][0]) i++; const [a, b] = [l[i], l[i + 1]]; return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]) }
/** Thirteen centimetres come out of the loin: a stag is hardly longer than high. Everything behind the ribs moves forward by them. `long` goes back to the places in which strokes and coat are drawn. */
const CUT = 0.13, FROM = 0.28, TO = -0.35
export const short = (z: number) => z + CUT * Math.min(1, Math.max(0, (FROM - z) / (FROM - TO))), long = (z: number) => (z >= FROM ? z : z <= TO + CUT ? z - CUT : (z - CUT * FROM / (FROM - TO)) / (1 - CUT / (FROM - TO)))
/** The drawing is a little shorter than a real stag (1.5 m from the point of the shoulder to the buttock): this stretches it onto the joints of bones.ts. */
const LONG = [[-0.80, -0.80], [-0.56, -0.585], [-0.40, -0.445], [-0.10, -0.10], [0.27, 0.32], [0.43, 0.485], [0.66, 0.715]] as const
const rings = drawn.map((r, i) => r.map((v): V => i >= 20 ? add(v, HEAD_ON) : i < 15 ? [v[0], v[1], short(step(LONG, v[2]))] : add(v, [0, 0.003 * (i - 15), 0.055 + 0.0058 * (i - 14)])))
/** Lips: from the corner forward, upper edge, lower edge, bottom of the pocket. */
const corner = rings[27][6], lip = [[250, 236.2, 37], [235, 239.0, 38], [219, 241.4, 35], [207, 242.8, 27], [199, 243.5, 14], [197, 243.5, 0]] as const
const LIP = 1.12, shut = (i: number) => i ? 1 : 0.7, gap = (i: number) => i ? 1 : 1.5, upper = [corner, ...lip.map(([x, y, w]) => at(x, y, w * LIP))], lower = [corner, ...lip.map(([x, y, w], i) => at(x + (i > 2 ? 3 : 0), y + 0.9 * gap(i), w * LIP - (i < 5 ? 0.8 : 0) * shut(i)))], deep = [corner, ...lip.map(([x, y, w], i) => at(x + (i > 2 ? 8 : 1), y - 0.6, Math.max(0, w * LIP - 11 * shut(i))))]
/** Nostril: a comma, its thick end in front and low. Loop: rear top, front top, front, front low, rear low, rear. */
const nostril = [
  [at(217, 209.5, 33), at(203, 211.5, 23), at(193.8, 221, 18.5), at(196.5, 231, 21), at(205.5, 229, 33), at(213.5, 220, 37)],
  [at(215, 211.5, 31), at(204.5, 213.5, 22.5), at(196.8, 221.5, 18), at(199, 228.5, 20), at(205, 226.5, 30), at(211.5, 219, 33)],
  [at(218, 214, 19), at(209, 215.5, 13), at(204, 221, 11), at(206, 226, 12), at(210.5, 225, 17), at(215, 219.5, 19)],
]
/** Ear: a leaf rolled to a cup. Loop of eight: 0 middle of the back, 2 and 6 the two rims, 4 the deepest line inside. */
const ear = (() => {
  const base: V = [0.072, 1.552, 0.803], e = unit([0.45, 0.88, 0.05]), o0: V = [0.52, -0.12, 0.85], o = unit(sub(o0, mul(e, o0[0] * e[0] + o0[1] * e[1] + o0[2] * e[2]))), s = cross(e, o), up = s[2] > 0 ? s : mul(s, -1), L = 0.200
  //  along  half width  depth of the cup  thickness  bend
  const row = (t: number, w: number, d: number, th: number, bend: number): V[] => { const c = add(add(base, e, t * L), o, bend); const q = (a: number, b: number): V => add(add(c, up, a * w), o, b); return [q(0, -d - th), q(0.72, -d * 0.45 - th), q(1, d * 0.35), q(0.58, -d * 0.42), q(0, -d), q(-0.58, -d * 0.42), q(-1, d * 0.35), q(-0.72, -d * 0.45 - th)] }
  return [row(0.06, 0.025, -0.010, 0.032, 0.002), row(0.19, 0.039, 0.012, 0.014, 0.004), row(0.36, 0.049, 0.027, 0.006, 0.005), row(0.57, 0.046, 0.024, 0.005, 0.005), row(0.76, 0.034, 0.015, 0.0045, 0.003), row(0.90, 0.019, 0.007, 0.0045, 0.000), row(0.985, 0.0065, 0.002, 0.0055, -0.003)]
})()
/** Stub of the antler: the rose sits on top of it. */
const horn = (() => { const c = at(357, 97, 46), n = unit([0.34, 0.90, -0.28]), a = unit(cross([1, 0, 0], n)), b = cross(n, a); return ([[0.004, 0.030], [0.013, 0.0255], [0.022, 0.0235]] as const).map(([h, r]) => ([[1, -1], [-1, -1], [-1, 1], [1, 1]] as const).map(([x, y]): V => add(add(add(c, n, h), a, -x * r), b, y * r))) })()
/** Tail: half rings, from the top over his left side to the underside. */
const tail = ([[-0.773, 1.118, 24, 17, 0.45], [-0.790, 1.066, 23, 13, 0.15], [-0.795, 1.008, 18, 11, 0.05], [-0.792, 0.955, 9, 6, 0]] as const).map(([z0, y, w, d, t]): V[] => { const z = z0 + CUT; const c = Math.cos(t * 1.4), n = Math.sin(t * 1.4); return [[0, y + d / 1000 * n, z - d / 1000 * c], [w / 1000, y + d / 2000 * n, z - d / 2000 * c], [w / 1000 * 0.8, y - d / 1500 * n, z + d / 1500 * c], [0, y - d / 1000 * n, z + d / 1000 * c]] })

const L = (x: number, y: number, z: number, f: number, b: number, o: number, i: number, tilt = 0, k?: readonly number[]): Ring => ({ at: [x, y, z], f: f / 1000, b: b / 1000, o: o / 1000, i: i / 1000, tilt, k })
//                                            outer rear, middle, middle, front | front | inner front, middle, middle, rear | rear
const foreDrawn: Ring[] = [
  L(0.110, 0.665, 0.415, 74, 77, 62, 44, 0.06), L(0.106, 0.605, 0.416, 65, 63, 54, 41, 0.03), L(0.101, 0.535, 0.418, 52, 51, 44, 36), L(0.095, 0.470, 0.422, 40, 40, 35.5, 32),
  L(0.090, 0.430, 0.423, 39, 38, 36, 34, 0, [0.96, 1.02, 1.02, 1.04, 1, 1.04, 1.02, 1.02, 0.96, 1.10]), L(0.089, 0.390, 0.423, 35, 36, 34.5, 33, 0, [0.95, 1, 1, 1.05, 1, 1.05, 1, 1, 0.95, 1.04]), L(0.088, 0.348, 0.421, 27, 31, 28, 26.5),
  L(0.087, 0.270, 0.419, 22.5, 27.5, 23.5, 22.5), L(0.086, 0.190, 0.418, 22.5, 28, 23.5, 22.5), L(0.0855, 0.146, 0.417, 24, 31.5, 26, 25), L(0.085, 0.113, 0.418, 29, 37, 31, 30, 0.10),
  L(0.085, 0.079, 0.440, 22, 23, 25, 24.5, 0.55), L(0.085, 0.052, 0.456, 27, 29, 30.5, 30, 0.35),
]
const hindDrawn: Ring[] = [
  L(0.130, 0.715, -0.518, 132, 128, 74, 54, 0.10), L(0.130, 0.640, -0.530, 116, 113, 68, 51, 0.05), L(0.124, 0.572, -0.583, 94, 99, 53, 43, -0.05, [0.92, 1, 1, 1, 1, 1, 1, 1, 0.92, 1]),
  L(0.115, 0.515, -0.655, 68, 76, 39, 34, -0.20, [0.86, 0.95, 1.02, 1, 1, 1, 1.02, 0.93, 0.80, 1.02]), L(0.110, 0.468, -0.680, 50, 57, 36.5, 34.5, -0.10, [0.86, 1, 1.03, 1.02, 1, 1.02, 1.03, 1, 0.86, 1]), L(0.108, 0.418, -0.677, 37, 45, 32.5, 31, 0, [0.95, 1, 1, 1.02, 1, 1.02, 1, 1, 0.95, 1.02]), L(0.107, 0.365, -0.674, 29, 37, 27, 25.5),
  L(0.106, 0.280, -0.671, 24, 31, 23.5, 22), L(0.1055, 0.200, -0.667, 23.5, 30, 23.5, 22), L(0.105, 0.154, -0.664, 25, 32.5, 26, 25), L(0.105, 0.120, -0.661, 29, 38, 31, 30, 0.10),
  L(0.105, 0.083, -0.638, 22, 23, 25, 24.5, 0.58), L(0.105, 0.054, -0.622, 27, 29, 30.5, 30, 0.36),
]
const onto = (r: Ring, y: readonly (readonly [number, number])[], z: readonly (readonly [number, number])[], x: readonly (readonly [number, number])[]): Ring => ({ ...r, at: [step(x, r.at[1]), step(y, r.at[1]), r.at[2] + step(z, r.at[1])] })
const fore = foreDrawn.map((r) => onto(r, [[0, 0], [0.112, 0.109], [0.405, 0.409], [0.71, 0.712]], [[0, 0.056], [0.112, 0.060], [0.405, 0.064], [0.71, 0.068]], [[0, 0.085], [0.11, 0.085], [0.405, 0.092], [0.60, 0.103], [0.71, 0.108]]))
const hind = hindDrawn.map((r) => onto(r, [[0, 0], [0.12, 0.110], [0.452, 0.465], [0.70, 0.728]], [[0, 0.064], [0.12, 0.067], [0.452, 0.085], [0.60, 0.078], [0.72, 0.080]], [[0, 0.090], [0.12, 0.090], [0.45, 0.099], [0.60, 0.118], [0.72, 0.128]]))
/** Two claws under a leg. Rows go down: middle of the wall, ground. */
const foot = (x: number, z: number, size: number, dew: number, dir: number): Foot => {
  const out = [[0.0100, -0.038], [0.0240, -0.031], [0.0305, -0.012], [0.0295, 0.010], [0.0210, 0.031], [0.0075, 0.047], [0.0030, 0.031], [0.0032, -0.020]] as const, order = [5, 4, 3, 2, 1, 0, 7, 6]
  const row = (y: number, k: number, back: number): V[] => out.map(([a, b]) => [x + a * (a < 0.006 ? 1 : k) * size, y, z + (b - Math.max(0, b + 0.02) * back) * size]), rows = [row(0.029, 0.93, 0.34), row(0.0005, 1, 0)]
  return { rows: [rows, rows.map((r) => order.map((i): V => [2 * x - r[i][0], r[i][1], r[i][2]]))], web: [[x, 0.040, z + 0.010], [x, 0.031, z - 0.024]], dew: [{ ring: dew, out: [0.007, -0.023, -0.018 * dir], size: 0.026 }, { ring: dew, out: [-0.007, -0.023, -0.018 * dir], size: 0.026 }] }
}
export const stag: Shape = {
  rings, tail, fore, hind, foot: { fore: foot(0.085, 0.5305, 1.10, 10, 1), hind: foot(0.090, -0.5435, 1.06, 10, 1) }, ear, horn, nostril, mouth: { corner: 27, upper, lower, deep },
  eye: { at: [0.0715, 1.512, 0.940], out: [0.885, 0.05, 0.46], ahead: [0.2, -0.26, 0.92], ball: 0.0215 },
  pull: { hind: { 0: 0.35, 1: 0.80, 2: 1, 3: 1, 4: 0.72, 5: 0.30, 6: 0.08 }, fore: { 8: 0.05, 9: 0.18, 10: 0.45, 11: 0.88, 12: 1, 13: 0.80, 14: 0.42, 15: 0.15 } },
  holes: { hind: [1, 4, 5, 7], fore: [10, 13, 5, 7], ear: [19, 21, 1, 3], eye: [22, 25, 2, 4], horn: [23, 24, 1, 2], nose: [31, 32, 3, 5] },
}
/**
 * Bones and muscles under the skin, laid on as strokes: from, to ([y, z]), how wide, how high in mm (less than 0 = hollow), on which piece, from which distance to the middle on, sharp: 2 round, 1 like a ridge.
 * Distances count in the side picture. The coat lies over it and hides about a third, so they are stronger than on a shaved animal.
 */
export type Stroke = readonly [name: string, from: ZY, to: ZY, wide: number, high: number, part: string, x?: number]
const hd = (x: number, y: number): ZY => { const [z, h] = px(x, y); return [h + HEAD_ON[1], z + HEAD_ON[2]] }
export const STROKES: readonly Stroke[] = [
  ['ridge of the shoulder blade', [1.215, 0.440], [0.985, 0.625], 0.034, 13, 'body', 0.03], ['rear edge of the blade', [1.215, 0.330], [1.03, 0.455], 0.036, 8, 'body', 0.03], ['before the blade', [1.16, 0.555], [1.01, 0.680], 0.040, -13, 'body', 0.03], ['between the blade muscles', [1.17, 0.400], [1.02, 0.535], 0.024, -5, 'body', 0.03],
  ['behind the shoulder', [1.06, 0.285], [0.76, 0.330], 0.062, -13, 'body', 0.05], ['long muscle over the elbow', [1.00, 0.450], [0.82, 0.420], 0.060, 15, 'body', 0.06], ['arm', [0.92, 0.625], [0.80, 0.540], 0.050, 9, 'body', 0.06], ['groove of the arm', [0.95, 0.545], [0.80, 0.480], 0.022, -8, 'body', 0.06],
  ['point of the shoulder', [0.945, 0.675], [0.905, 0.665], 0.045, 8, 'body', 0.05], ['breast muscle', [0.90, 0.700], [0.79, 0.620], 0.036, 8, 'body', 0.02], ['point of the elbow', [0.735, 0.405], [0.715, 0.400], 0.030, 13, 'body fore', 0.05],
  ['vein groove', [1.34, 0.875], [1.00, 0.715], 0.030, -8, 'body', 0.03], ['neck muscle', [1.45, 0.790], [1.05, 0.640], 0.055, 8, 'body', 0.04], ['windpipe', [1.30, 0.905], [1.00, 0.765], 0.030, 5, 'body', 0],
  ['back muscle', [1.190, -0.36], [1.195, 0.18], 0.032, 7, 'body', 0.02], ['under the back muscle', [1.125, -0.30], [1.13, 0.14], 0.036, -6, 'body', 0.05],
  ['hollow of the flank', [1.100, -0.335], [1.00, -0.310], 0.066, -13, 'body', 0.05], ['point of the hip', [1.182, -0.420], [1.140, -0.440], 0.040, 17, 'body', 0.05], ['last rib', [1.09, -0.205], [0.80, -0.045], 0.046, 5, 'body', 0.06], ['under the ribs', [0.92, -0.215], [0.76, -0.090], 0.044, -5, 'body', 0.06],
  ['fold of the flank', [0.98, -0.370], [0.80, -0.440], 0.028, 12, 'body', 0.06], ['before the thigh', [1.09, -0.445], [0.94, -0.425], 0.036, -8, 'body', 0.06], ['thigh', [1.00, -0.540], [0.80, -0.535], 0.075, 15, 'body', 0.06], ['knee cap', [0.765, -0.425], [0.715, -0.430], 0.046, 6, 'body hind', 0.05],
  ['head of the thigh bone', [1.045, -0.625], [1.025, -0.620], 0.036, 13, 'body', 0.05], ['behind the hip', [1.13, -0.560], [1.10, -0.600], 0.050, -10, 'body', 0.05], ['groove of the thigh', [1.10, -0.700], [0.80, -0.655], 0.024, -13, 'body', 0.05], ['rear of the thigh', [1.00, -0.750], [0.80, -0.705], 0.036, 5, 'body', 0.05], ['sheath', [0.690, -0.150], [0.722, -0.290], 0.034, 20, 'body', 0], ['scrotum', [0.775, -0.500], [0.785, -0.600], 0.034, 24, 'body', 0], ['seat bone', [1.075, -0.790], [1.03, -0.780], 0.032, 10, 'body', 0.03],
  ['calf', [0.72, -0.565], [0.59, -0.625], 0.034, 13, 'hind'], ['hollow before the tendon', [0.620, -0.672], [0.530, -0.742], 0.017, -15, 'hind'], ['tendon', [0.650, -0.695], [0.550, -0.785], 0.012, 6, 'hind'], ['shin', [0.68, -0.500], [0.54, -0.655], 0.014, 4, 'hind'], ['point of the hock', [0.548, -0.795], [0.525, -0.797], 0.022, 15, 'hind'], ['bone of the hock', [0.475, -0.715], [0.460, -0.715], 0.020, 4, 'hind'], ['groove of the cannon', [0.40, -0.728], [0.17, -0.728], 0.0085, -5.5, 'hind'],
  ['muscle of the forearm', [0.68, 0.520], [0.54, 0.500], 0.024, 7, 'fore'], ['groove of the forearm', [0.66, 0.480], [0.48, 0.482], 0.012, -5, 'fore'], ['rear of the wrist', [0.425, 0.452], [0.415, 0.452], 0.014, 6, 'fore'], ['face of the wrist', [0.425, 0.518], [0.395, 0.518], 0.020, 4, 'fore'], ['under the wrist', [0.350, 0.505], [0.330, 0.505], 0.020, -3, 'fore'], ['groove of the cannon', [0.33, 0.472], [0.17, 0.472], 0.0075, -3.5, 'fore'],
  ['cheekbone', hd(330, 166), hd(394, 152), 0.011, 8.5, 'head', 0.03], ['cheek muscle', hd(370, 180), hd(374, 224), 0.027, 9, 'head', 0.03], ['before the cheek', hd(322, 176), hd(338, 236), 0.017, -10, 'head', 0.03], ['side of the nose', hd(312, 160), hd(262, 190), 0.013, -9, 'head', 0.02],
  ['over the nostril', hd(244, 193), hd(228, 204), 0.009, -4, 'head', 0.02], ['temple', hd(376, 124), hd(388, 134), 0.014, -9, 'head', 0.04], ['tear pit', hd(331, 149), hd(317, 168), 0.0068, -10, 'head', 0.03], ['brow', hd(322, 131), hd(370, 121), 0.0135, 11, 'head', 0.04], ['edge of the jaw', hd(384, 232), hd(306, 241), 0.009, 8, 'head', 0.02], ['under the cheekbone', hd(336, 178), hd(366, 176), 0.012, -7, 'head', 0.03],
  ['wing of the nose', hd(219, 222), hd(214, 232), 0.009, 3.5, 'head', 0.02], ['upper lip', hd(250, 228), hd(215, 236), 0.010, 2.5, 'head', 0.02], ['behind the jaw', hd(402, 170), hd(398, 232), 0.016, -8, 'head body', 0.03],
]
/** Whole muscles that stand out from what lies beside them: outline ([y, z]), how high in mm, how soft the edge, on which piece. */
export const MASSES: readonly (readonly [name: string, line: readonly ZY[], high: number, soft: number, part: string])[] = [
  ['shoulder', [[1.20, 0.33], [1.20, 0.45], [1.08, 0.56], [0.97, 0.665], [0.88, 0.67], [0.80, 0.60], [0.70, 0.53], [0.70, 0.38], [0.82, 0.325], [0.98, 0.305], [1.10, 0.31]], 26, 0.026, 'body'],
  ['long head', [[1.02, 0.335], [1.00, 0.44], [0.88, 0.50], [0.76, 0.46], [0.73, 0.385], [0.84, 0.335]], 14, 0.024, 'body'],
  ['haunch', [[1.165, -0.425], [1.205, -0.55], [1.13, -0.70], [1.00, -0.765], [0.85, -0.74], [0.70, -0.67], [0.63, -0.60], [0.64, -0.49], [0.73, -0.405], [0.86, -0.415], [1.00, -0.43]], 26, 0.030, 'body hind'],
  ['rear thigh', [[1.02, -0.60], [1.00, -0.70], [0.86, -0.70], [0.72, -0.64], [0.66, -0.57], [0.78, -0.545], [0.92, -0.56]], 15, 0.024, 'body hind'],
  ['neck beam', [[1.46, 0.75], [1.42, 0.86], [1.20, 0.80], [1.02, 0.70], [1.06, 0.60], [1.25, 0.67]], 8, 0.034, 'body'],
]
const within = (y: number, z: number, l: readonly ZY[]) => { let d = 9, c = false; for (let i = 0, j = l.length - 1; i < l.length; j = i++) { const [ay, az] = l[j], [by, bz] = l[i], dy = by - ay, dz = bz - az, t = Math.min(1, Math.max(0, ((y - ay) * dy + (z - az) * dz) / (dy * dy + dz * dz))); d = Math.min(d, Math.hypot(y - ay - dy * t, z - az - dz * t)); if ((az > z) !== (bz > z) && y < (by - ay) * (z - az) / (bz - az) + ay) c = !c } return c ? d : -d }
/** Lays the strokes on. */
const MORE = 1.15
/** place: where the point lies in the drawing of the strokes. */
export const touching = (STROKES: readonly Stroke[], masses: typeof MASSES, place: (w: V, part: string) => V) => (p: V[], n: V[], part: string[]): V[] => {
  return p.map((w, i) => { let h = 0; const q = place(w, part[i]), x = Math.abs(q[0]);
    if (x > 0.03) for (const [, line, high, soft, on] of masses) { if (!on.includes(part[i])) continue; const t = Math.min(1, Math.max(0, within(q[1], q[2], line) / soft / 2 + 0.5)), s = Math.min(1, (x - 0.03) / 0.05); h += high / 1000 * t * t * (3 - 2 * t) * s }
    for (const [, a, b, wide, high, on, x0] of STROKES) { if (!on.includes(part[i])) continue; const dy = b[0] - a[0], dz = b[1] - a[1], l = dy * dy + dz * dz, t = Math.min(1, Math.max(0, ((q[1] - a[0]) * dy + (q[2] - a[1]) * dz) / (l || 1))), d = Math.hypot(q[1] - a[0] - dy * t, q[2] - a[1] - dz * t) / wide; if (d > 2.4) continue; const s = x0 ? Math.min(1, Math.max(0, (x - x0 * 0.5) / (x0 * 0.5))) : 1; h += high / 1000 * Math.exp(-d * d) * s * s * (3 - 2 * s) } return h ? add(w, n[i], h * (part[i] === 'body' ? MORE : 1)) : w })
}
export const touch = touching(STROKES, MASSES, (w) => [w[0], w[1], long(w[2])])
