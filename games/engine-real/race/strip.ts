// Where the fine strip of the road ends and the coarse land begins, and what the
// rock is made of. Plain numbers, no three.js: the bake (scripts/coast), the course
// and the drawing read the same ones. s is metres along the road, 0 to 6363.

const smooth = (t: number) => { t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t) }
type Knots = readonly (readonly [number, number])[]
/** Smooth curve through places on the lap. */
const curve = (k: Knots) => (s: number) => { s = ((s % LAP) + LAP) % LAP; let i = 1; while (i < k.length - 1 && k[i]![0] < s) i++; const [a, u] = k[i - 1]!, [b, v] = k[i]!; return u + (v - u) * smooth((s - a) / (b - a)) }

export const LAP = 6363
/** Stretches without ground beside the road. */
export const BRIDGES = [[300, 330], [1010, 1125], [4735, 4895]] as const
/** From portal to portal. At least 10 m of ground lie above the road in between. */
export const TUNNEL = [4016, 4138] as const

/** Metres from the middle of the road to the rim of the strip, on the left, which is the sea side at the start. The land table holds the height of the rim. */
export const rimLeft = curve([[0, 9], [500, 9], [520, 8], [1990, 8], [2050, 20], [2680, 20], [2740, 22], [3340, 22], [3420, 24], [3930, 24], [3985, 8], [4170, 8], [4230, 13], [4720, 13], [4900, 13], [4960, 20], [5880, 20], [5960, 24], [6250, 24], [6320, 9], [6363, 9]])
/** The same on the right, the inner side of the lap. */
export const rimRight = curve([[0, 24], [470, 24], [530, 7.5], [1995, 7.5], [2050, 20], [2680, 20], [2740, 22], [3340, 22], [3420, 24], [3930, 24], [3985, 8], [4170, 8], [4230, 11], [4720, 11], [4900, 13], [4960, 20], [5880, 20], [5960, 24], [6363, 24]])
export const rim = (s: number, side: number) => (side > 0 ? rimLeft(s) : rimRight(s))

/** Height of the rock wall right of the road, metres above it. 0 is no wall. Its foot stands on the rim of the strip, its top 9 m farther out. */
export const wallRight = curve([[0, 0], [500, 0], [548, 9], [602, 17], [655, 12], [698, 3], [740, 15], [798, 24], [858, 19], [905, 6], [938, 11], [978, 15], [1010, 6], [1125, 4], [1180, 13], [1246, 18], [1305, 8], [1345, 4], [1396, 13], [1450, 17], [1520, 7], [1590, 13], [1690, 21], [1765, 6], [1850, 13], [1925, 5], [1990, 0], [6363, 0]])
/** The same on the sea side: one nose of rock that the road was cut through. In the evening it throws its shade across the road. */
export const wallLeft = curve([[0, 0], [806, 0], [832, 15], [856, 17], [884, 0], [6363, 0]])
export const wall = (s: number, side: number) => (side > 0 ? wallLeft(s) : wallRight(s))

// ---- Rock ----

/** What covers a cell of the land: kinds.bin. */
export const LandKind = { meadow: 0, wood: 1, terrace: 2, rock: 3, town: 4, sand: 5, scree: 6 } as const

/** Beds of rock lie in one direction through the whole coast: 14 degrees down to the south, a little to the west, gently bent. This is the metre of the pile that comes out at a place. */
export const bedding = (x: number, y: number, z: number) => y + 0.245 * z - 0.075 * x + 13 * Math.sin(x * 0.0031 + z * 0.0017) + 5 * Math.sin(z * 0.0113 - x * 0.0067 + 1.3)
export const PILE = 256
/** Hardness of the pile, 0 soft to 1 hard, 512 steps of half a metre, then it starts again. */
export const HARD = /* @__PURE__ */ (() => {
  const a = new Float32Array(512); let r = 20261227; const next = () => ((r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296)
  for (let i = 0, on = 0; i < 512; on ^= 1) { const thick = on ? 6 + 30 * next() ** 1.7 : 4 + 15 * next(), v = on ? 0.68 + 0.32 * next() : 0.32 * next(); for (let k = 0; k < thick && i < 512; k++, i++) a[i] = v }
  // Thin beds inside the thick ones.
  for (let i = 0; i < 512; ) { const t = 1 + Math.floor(3 * next()), v = 0.24 * (next() - 0.5); for (let k = 0; k < t && i < 512; k++, i++) a[i] = Math.min(1, Math.max(0, a[i]! + v)) }
  const b = a.slice(); for (let i = 0; i < 512; i++) a[i] = b[i]! * 0.5 + (b[(i + 1) & 511]! + b[(i + 511) & 511]!) * 0.25
  return a
})()
export const hardAt = (m: number) => { const u = ((((m / PILE) % 1) + 1) % 1) * 512, i = Math.floor(u), f = u - i; return HARD[i & 511]! * (1 - f) + HARD[(i + 1) & 511]! * f }
