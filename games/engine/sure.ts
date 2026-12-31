// Sine, powers and their family with the same last digit in every browser.
//
// JavaScript only promises exact results for + - * / and Math.sqrt. Math.sin,
// Math.pow and the others may differ in the last digit between browsers and
// between versions of one browser, and a game turns such a digit into another
// run after a few seconds. These are made of the exact operations only, after
// the methods of fdlibm (Sun Microsystems, free to use), so a run that is
// played again on our side comes out the same.
//
// `**` cannot be replaced from outside. The build turns it into Math.pow.

const F = new Float64Array(1), W = new Uint32Array(F.buffer)
// Every computer that runs a browser stores the low word first.
const LO = 0, HI = 1
/** x without the lower half of its digits, so that a product of two such numbers is exact. */
const cut = (x: number) => { F[0] = x; W[LO] = 0; return F[0]! }

/** 2 to the power of n, for whole n from -1074 to 1023. */
const TWO = new Float64Array(2098)
for (let n = -1074; n <= 1023; n++) { let v = 1, b = 2; for (let e = Math.abs(n); e; e >>= 1) { if (e & 1) v = n < 0 ? v / b : v * b; b *= b } TWO[n + 1074] = v }
// Halving step by step keeps the tiny ones right, where b above has run over.
for (let n = -1000; n >= -1074; n--) TWO[n + 1074] = TWO[n + 1075]! / 2
for (let n = 1000; n <= 1023; n++) TWO[n + 1074] = TWO[n + 1073]! * 2
const scale = (y: number, n: number): number => (n > 1023 ? y * TWO[2097]! * TWO[Math.min(1023, n - 1023) + 1074]! : n < -1021 ? y * TWO[74]! * TWO[Math.max(-1074, n + 1000) + 1074]! : y * TWO[n + 1074]!)

// ---- Angles -------------------------------------------------------------------

const sinK = (x: number, y: number) => { const z = x * x, v = z * x, r = 8.33333333332248946124e-3 + z * (-1.98412698298579493134e-4 + z * (2.75573137070700676789e-6 + z * (-2.50507602534068634195e-8 + z * 1.58969099521155010221e-10))); return x - (z * (0.5 * y - v * r) - y - v * -1.66666666666666324348e-1) }
const cosK = (x: number, y: number) => { const z = x * x, r = z * (4.16666666666666019037e-2 + z * (-1.38888888888741095749e-3 + z * (2.48015872894767294178e-5 + z * (-2.75573143513906633035e-7 + z * (2.08757232129817482790e-9 + z * -1.13596475577881948265e-11))))), h = 0.5 * z, w = 1 - h; return w + (1 - w - h + (z * r - x * y)) }

const P1 = 1.57079632673412561417, P1T = 6.07710050650619224932e-11, P2 = 6.07710050630396597660e-11, P2T = 2.02226624879595063154e-21
let rest = 0, tail = 0
/** Takes quarter turns off x. What is left stands in rest and tail. */
function turn(x: number): number {
  // Beyond a million turns nothing in a game is exact any more. It only has to be the same everywhere.
  if (x > 1e6 || x < -1e6) x %= 6.283185307179586
  const n = Math.round(x * 6.36619772367581382433e-1)
  let r = x - n * P1, w = n * P1T
  let y = r - w
  if (Math.abs(y) < Math.abs(x) * 1.5e-5) { const t = r; w = n * P2; r = t - w; w = n * P2T - (t - r - w); y = r - w }
  rest = y; tail = r - y - w
  return n & 3
}
const NEAR = 0.7853981633974483
export function sin(x: number): number {
  x = +x
  if (x < NEAR && x > -NEAR) return x < 1e-8 && x > -1e-8 ? x : sinK(x, 0)
  if (!(x - x === 0)) return NaN
  const n = turn(x)
  return n === 0 ? sinK(rest, tail) : n === 1 ? cosK(rest, tail) : n === 2 ? -sinK(rest, tail) : -cosK(rest, tail)
}
export function cos(x: number): number {
  x = +x
  if (x < NEAR && x > -NEAR) return cosK(x, 0)
  if (!(x - x === 0)) return NaN
  const n = turn(x)
  return n === 0 ? cosK(rest, tail) : n === 1 ? -sinK(rest, tail) : n === 2 ? -cosK(rest, tail) : sinK(rest, tail)
}
export function tan(x: number): number {
  x = +x
  if (x < 1e-8 && x > -1e-8) return x
  if (!(x - x === 0)) return NaN
  const n = turn(x), s = sinK(rest, tail), c = cosK(rest, tail)
  return n & 1 ? -c / s : s / c
}

const AT = [3.33333333333329318027e-1, -1.99999999998764832476e-1, 1.42857142725034663711e-1, -1.11111104054623557880e-1, 9.09088713343650656196e-2, -7.69187620504482999495e-2, 6.66107313738753120669e-2, -5.83357013379057348645e-2, 4.97687799461593236017e-2, -3.65315727442169155270e-2, 1.62858201153657823623e-2] as const
const AH = [0, 4.63647609000806093515e-1, 7.85398163397448278999e-1, 9.82793723247329054082e-1, 1.57079632679489655800] as const
const AL = [0, 2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17, 6.12323399573676603587e-17] as const
export function atan(x: number): number {
  x = +x
  let a = x < 0 ? -x : x, i = 0
  if (a !== a) return NaN
  if (a < 0.4375) { if (a < 1e-9) return x }
  else if (a < 0.6875) { i = 1; a = (2 * a - 1) / (2 + a) } else if (a < 1.1875) { i = 2; a = (a - 1) / (a + 1) } else if (a < 2.4375) { i = 3; a = (a - 1.5) / (1 + 1.5 * a) } else { i = 4; a = a > 1e20 ? 0 : -1 / a }
  const z = a * a, w = z * z
  const s = z * (AT[0] + w * (AT[2] + w * (AT[4] + w * (AT[6] + w * (AT[8] + w * AT[10]))))) + w * (AT[1] + w * (AT[3] + w * (AT[5] + w * (AT[7] + w * AT[9]))))
  const y = i ? AH[i]! - (a * s - AL[i]! - a) : a - a * s
  return x < 0 ? -y : y
}
export function atan2(y: number, x: number): number {
  y = +y; x = +x
  if (x !== x || y !== y) return NaN
  const back = x < 0 || (x === 0 && 1 / x < 0), down = y < 0 || (y === 0 && 1 / y < 0)
  let a: number
  if (y === 0) a = back ? Math.PI : 0
  else if (x === 0) a = Math.PI / 2
  else if (x - x !== 0) a = y - y !== 0 ? (back ? 3 * NEAR : NEAR) : back ? Math.PI : 0
  else if (y - y !== 0) a = Math.PI / 2
  else { const q = Math.abs(y / x); a = q > 1e20 ? Math.PI / 2 : atan(q); if (back) a = Math.PI - (a - 1.2246467991473531772e-16) }
  return down ? -a : a
}
export const asin = (x: number): number => { x = +x; return x > 1 || x < -1 || x !== x ? NaN : x < 1e-8 && x > -1e-8 ? x : atan2(x, Math.sqrt((1 - x) * (1 + x))) }
export const acos = (x: number): number => { x = +x; return x > 1 || x < -1 || x !== x ? NaN : 2 * atan2(Math.sqrt(1 - x), Math.sqrt(1 + x)) }

// ---- Growth -------------------------------------------------------------------

const LN2H = 6.93147180369123816490e-1, LN2L = 1.90821492927058770002e-10
const E1 = 1.66666666666666019037e-1, E2 = -2.77777777770155933842e-3, E3 = 6.61375632143793436117e-5, E4 = -1.65339022054652515390e-6, E5 = 4.13813679705723846039e-8
export function exp(x: number): number {
  x = +x
  if (x !== x) return NaN
  if (x > 709.782712893384) return Infinity
  if (x < -745.1332191019411) return 0
  const k = x < 0.34657 && x > -0.34657 ? 0 : Math.round(x * 1.44269504088896338700), hi = x - k * LN2H, lo = k * LN2L, r = hi - lo, t = r * r
  const c = r - t * (E1 + t * (E2 + t * (E3 + t * (E4 + t * E5)))), y = 1 - (lo - (r * c) / (2 - c) - hi)
  return k ? scale(y, k) : y
}
export function expm1(x: number): number {
  x = +x
  if (x === 0) return x
  if (x < 1e-5 && x > -1e-5) return x + x * x * (0.5 + x / 6)
  if (x > 0.69 || x < -0.69) return exp(x) - 1
  if (x > 0.34 || x < -0.34) { const h = expm1(x / 2); return h * (h + 2) }
  const t = x * x, c = x - t * (E1 + t * (E2 + t * (E3 + t * (E4 + t * E5))))
  return x + (x * c) / (2 - c)
}
let whole = 0
/** x as m * 2^whole, with m between 0.7 and 1.42. */
function split(x: number): number {
  whole = 0
  if (x < 2.2250738585072014e-308) { x *= 18014398509481984; whole = -54 }
  F[0] = x
  const h = W[HI]!
  whole += (h >>> 20) - 1023
  const m = h & 0xfffff
  if (m > 0x6a09e) { W[HI] = m | 0x3fe00000; whole++ } else W[HI] = m | 0x3ff00000
  return F[0]!
}
/** Minus log(1 + f), for f between -0.3 and 0.42. low is added where it does not get lost. */
const logK = (f: number, low: number) => {
  const s = f / (2 + f), z = s * s, w = z * z, h = 0.5 * f * f
  const R = w * (3.999999999940941908e-1 + w * (2.222219843214978396e-1 + w * 1.531383769920937332e-1)) + z * (6.666666666666735130e-1 + w * (2.857142874366239149e-1 + w * (1.818357216161805012e-1 + w * 1.479819860511658591e-1)))
  return h - (s * (h + R) + low) - f
}
export function log(x: number): number {
  x = +x
  if (!(x > 0)) return x === 0 ? -Infinity : NaN
  if (x === Infinity) return x
  const f = split(x) - 1, k = whole
  return k * LN2H - logK(f, k * LN2L)
}
export const log1p = (x: number): number => { x = +x; if (x < 1e-9 && x > -1e-9) return x - (x * x) / 2; if (x > -0.29 && x < 0.41) return -logK(x, 0); const u = 1 + x; return u === Infinity || !(u > 0) ? log(u) : log(u) - (u - 1 - x) / u }
export function log2(x: number): number { x = +x; if (!(x > 0) || x === Infinity) return log(x); const m = split(x), k = whole; return m === 1 ? k : k + log(m) * 1.44269504088896338700 }
export function log10(x: number): number { x = +x; if (!(x > 0) || x === Infinity) return log(x); const y = log(x) * 4.34294481903251816668e-1, n = Math.round(y); return n > 0 && n < 23 && x === pow(10, n) ? n : y }

/** 1 or 1.5, whichever is nearer to the number whose logarithm is taken. */
const DH = 5.84962487220764160156e-1, DL = 1.35003920212974897128e-8
export function pow(x: number, y: number): number {
  x = +x; y = +y
  // What games write most: squares, cubes, roots.
  if (y === 2) return x * x
  if (y === 3) return x * x * x
  if (y === 1) return x
  if (y === 0) return 1
  if (x !== x || y !== y) return NaN
  if (y === 0.5 && x > 0 && x !== Infinity) return Math.sqrt(x)
  if (y === -1) return 1 / x
  const a = x < 0 ? -x : x, big = y === Infinity || y === -Infinity
  if (big) return a === 1 ? NaN : a > 1 === y > 0 ? Infinity : 0
  const even = y % 2 === 0, odd = !even && y % 1 === 0, minus = odd && (x < 0 || (x === 0 && 1 / x < 0))
  if (a === 0 || a === Infinity) { const v = (a === 0) === y > 0 ? 0 : Infinity; return minus ? -v : v }
  if (x < 0 && !even && !odd) return NaN
  if (a === 1) return minus ? -1 : 1
  // The logarithm of a to base 2 in two parts, the first of which has room for an exact product.
  let m = split(a), n = whole, k = 0
  if (m < 1) { m *= 2; n-- }
  if (m >= 1.2247448713915890) { if (m < 1.7320508075688772) k = 1; else { m /= 2; n++ } }
  const b = k ? 1.5 : 1, u = m - b, v = 1 / (m + b), ss = u * v, sh = cut(ss)
  const th = cut(m + b), tl = m - (th - b), sl = v * (u - sh * th - sh * tl)
  let s2 = ss * ss, r = s2 * s2 * (5.99999999999994648725e-1 + s2 * (4.28571428578550184252e-1 + s2 * (3.33333329818377432918e-1 + s2 * (2.72728123808534006489e-1 + s2 * (2.30660745775561754067e-1 + s2 * 2.06975017800338417784e-1)))))
  r += sl * (sh + ss); s2 = sh * sh
  const qh = cut(3 + s2 + r), ql = r - (qh - 3 - s2), uu = sh * qh, vv = sl * qh + ql * ss, ph = cut(uu + vv), pl = vv - (ph - uu)
  const zh = 9.61796700954437255859e-1 * ph, zl = -7.02846165095275826516e-9 * ph + pl * 9.61796693925975554329e-1 + (k ? DL : 0), dh = k ? DH : 0
  const t1 = cut(zh + zl + dh + n), t2 = zl - (t1 - n - dh - zh)
  // Times y, again in two parts.
  const y1 = cut(y), lo = (y - y1) * t1 + y * t2
  let hi = y1 * t1
  const z = lo + hi
  if (z >= 1024.0000000001) return minus ? -Infinity : Infinity
  if (z <= -1080) return minus ? -0 : 0
  const e = Math.round(z); hi -= e
  const t = cut(lo + hi), g = t * 6.93147182464599609375e-1, h = (lo - (t - hi)) * 6.93147180559945286227e-1 + t * -1.90465429995776804525e-9, q = g + h, w = h - (q - g)
  const qq = q * q, c = q - qq * (E1 + qq * (E2 + qq * (E3 + qq * (E4 + qq * E5)))), p = scale(1 - ((q * c) / (c - 2) - (w + q * w) - q), e)
  return minus ? -p : p
}
export const cbrt = (x: number): number => { x = +x; if (x === 0 || x - x !== 0) return x; const a = Math.abs(x); let r = pow(a, 1 / 3); r = r - (r * r * r - a) / (3 * r * r); return x < 0 ? -r : r }
export const sinh = (x: number): number => { x = +x; if (x > 700 || x < -700) return x > 0 ? exp(x / 2) * (exp(x / 2) / 2) : -exp(-x / 2) * (exp(-x / 2) / 2); const t = expm1(x < 0 ? -x : x), y = (t + t / (t + 1)) / 2; return x < 0 ? -y : x === 0 ? x : y }
export const cosh = (x: number): number => { const a = Math.abs(+x); if (a > 700) return exp(a / 2) * (exp(a / 2) / 2); const t = exp(a); return (t + 1 / t) / 2 }
export const tanh = (x: number): number => { x = +x; const a = x < 0 ? -x : x; if (a !== a) return NaN; if (a > 22) return x < 0 ? -1 : 1; const t = expm1(2 * a), y = t / (t + 2); return x < 0 ? -y : x === 0 ? x : y }
export const asinh = (x: number): number => { x = +x; if (x === 0 || x - x !== 0) return x; const a = Math.abs(x), y = a > 1e9 ? log(a) + 0.6931471805599453 : log1p(a + (a * a) / (1 + Math.sqrt(a * a + 1))); return x < 0 ? -y : y }
export const acosh = (x: number): number => { x = +x; const t = x - 1; return x < 1 ? NaN : x > 1e9 ? log(x) + 0.6931471805599453 : log1p(t + Math.sqrt(2 * t + t * t)) }
export const atanh = (x: number): number => { x = +x; const a = Math.abs(x), y = 0.5 * log1p(2 * a + (2 * a * a) / (1 - a)); return x === 0 ? x : a > 1 ? NaN : a === 1 ? x * Infinity : x < 0 ? -y : y }
/** Called millions of times while a level is built. With two or three numbers it does without a list of them. */
export function hypot(...v: number[]): number
export function hypot(x?: number, y?: number, z?: number): number {
  const n = arguments.length
  if (n === 2 || n === 3) { const a = +x!, b = +y!; let s = a * a + b * b; if (n === 3) { const c = +z!; s += c * c } if (s > 1e-280 && s < 1e300) return Math.sqrt(s) }
  return hypotOf(Array.from(arguments as unknown as ArrayLike<number>))
}
function hypotOf(v: number[]): number {
  let s = 0
  for (let i = 0; i < v.length; i++) { const a = +v[i]!; s += a * a }
  if (s > 1e-280 && s < 1e300) return Math.sqrt(s)
  // Too large, too small, zero or no number at all: rare, so here it may take longer.
  let top = 0
  for (const x of v) { const a = Math.abs(+x); if (a === Infinity) return Infinity; if (a > top || a !== a) top = a }
  if (top !== top) return NaN
  if (!top) return 0
  s = 0
  for (const x of v) { const a = +x / top; s += a * a }
  return Math.sqrt(s) * top
}

export const SURE = { sin, cos, tan, asin, acos, atan, atan2, exp, expm1, log, log1p, log2, log10, pow, cbrt, sinh, cosh, tanh, asinh, acosh, atanh, hypot }

/** Puts them in the place of the browser's own, for the engine, three.js and every game. */
export function makeSure(target: Math = Math) { for (const [k, fn] of Object.entries(SURE)) Object.defineProperty(target, k, { value: fn, writable: true, configurable: true, enumerable: false }) }
