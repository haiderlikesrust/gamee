import { clamp, mix, THREE } from '@coinop/engine'

// A human head as one smooth surface. SKULL gives width and depth at every height, bumps() adds
// brow, nose, cheekbones, lips and chin, all in metres. `f` holds the differences between people:
//   jaw, nose, brow, hollow   1 is average, bigger is stronger
//   age      0 to 1, lines and bags
//   stubble  0 to 1, a darker jaw

const HIGH = 0.236
/** Height 0 to 1, half width, depth to the front, depth to the back. */
const SKULL = [
  [0, 0.01, 0.052, 0.0], [0.035, 0.028, 0.07, 0.012], [0.09, 0.043, 0.077, 0.03], [0.18, 0.055, 0.078, 0.052], [0.28, 0.062, 0.079, 0.072], [0.4, 0.0665, 0.081, 0.088], [0.5, 0.069, 0.08, 0.097],
  [0.6, 0.071, 0.0845, 0.101], [0.72, 0.0725, 0.084, 0.1], [0.83, 0.068, 0.074, 0.089], [0.92, 0.054, 0.054, 0.066], [0.975, 0.033, 0.03, 0.038], [1, 0.002, 0.002, 0.002],
]
function skull(t, k) {
  let i = 0
  while (i < SKULL.length - 2 && SKULL[i + 1][0] < t) i++
  const at = (j) => SKULL[clamp(j, 0, SKULL.length - 1)], a = at(i), b = at(i + 1), u = clamp((t - a[0]) / (b[0] - a[0])), p = at(i - 1)[k], q = at(i + 2)[k]
  // Catmull-Rom, so there are no edges between the rows.
  return Math.max(0.001, 0.5 * (2 * a[k] + (b[k] - p) * u + (2 * p - 5 * a[k] + 4 * b[k] - q) * u * u + (3 * a[k] - p - 3 * b[k] + q) * u * u * u))
}
const g = (d, s) => Math.exp(-((d / s) ** 2))
const step = (a, b, x) => { const u = clamp((x - a) / (b - a)); return u * u * (3 - 2 * u) }

/** How far the face stands out at x, y. x is the distance from the middle, y the height above the chin. */
function bumps(x, y, f) {
  const ax = Math.abs(x); let d = 0
  d -= 0.0125 * g(ax - 0.03, 0.0165) * g(y - 0.1215, 0.0105)
  d += 0.0075 * f.brow * g(ax - 0.027, 0.021) * g(y - 0.139, 0.0075) + 0.003 * g(ax, 0.012) * g(y - 0.138, 0.01)
  // Nose: rises from the bridge to the tip and falls off sharply below it.
  const up = clamp((0.13 - y) / 0.052), under = step(0.0655, 0.0745, y), ridge = (0.006 + 0.0195 * up ** 1.35 * f.nose) * under * step(0.142, 0.122, y)
  d += ridge * g(ax, 0.0072 + 0.0045 * up) * (1 - step(0.017, 0.022, ax)) + 0.0085 * f.nose * g(ax - 0.0125, 0.0062) * g(y - 0.0765, 0.0062)
  d += 0.0068 * g(ax - 0.046, 0.017) * g(y - 0.0985, 0.0115) - 0.0062 * f.hollow * g(ax - 0.043, 0.014) * g(y - 0.064, 0.017)
  d += 0.0065 * g(ax, 0.025) * g(y - 0.049, 0.019)
  d += 0.0034 * g(ax, 0.017) * g(y - 0.0532, 0.0036) * (1 - 0.35 * g(ax, 0.003)) + 0.0042 * g(ax, 0.0145) * g(y - 0.0418, 0.0044) - 0.005 * g(ax, 0.0195) * g(y - 0.0474, 0.0019) - 0.002 * g(ax - 0.0225, 0.004) * g(y - 0.0465, 0.004)
  d += 0.0075 * f.jaw * g(ax, 0.016) * g(y - 0.015, 0.011) - 0.0036 * g(ax, 0.017) * g(y - 0.031, 0.0055)
  // The line from the nose to the corner of the mouth, bags and lines on the forehead.
  const fold = ax - (0.0165 + (0.074 - y) * 0.42)
  d -= (0.0008 + 0.002 * f.age) * g(fold, 0.0032) * step(0.044, 0.052, y) * step(0.077, 0.07, y)
  d += (0.0008 + 0.0022 * f.age) * g(ax - 0.029, 0.0125) * g(y - 0.1085, 0.0036) - 0.0014 * f.age * g(ax - 0.03, 0.013) * g(y - 0.1025, 0.0022)
  d -= f.age * 0.0011 * (g(y - 0.163, 0.0018) + g(y - 0.1725, 0.0018) + g(y - 0.182, 0.0018)) * g(ax, 0.036)
  return d
}

/** Which of the skin tones belongs to a place on the face, 0 to 1 dark to light, or 'lip'. */
function tone(x, y, front, f) {
  const ax = Math.abs(x)
  if (front > 0 && ax < 0.0215 - Math.abs(y - 0.0475) * 0.9 && y > 0.0375 && y < 0.0562 - Math.max(0, 0.0035 - ax) * 0.5) return 'lip'
  const socket = g(ax - 0.03, 0.019) * g(y - 0.1215, 0.011), jaw = step(0.066, 0.05, y - ax * 0.22) * step(-0.045, -0.01, front)
  return clamp(0.86 - 0.4 * socket - 0.62 * f.stubble * jaw + 0.12 * g(ax, 0.009) * step(0.07, 0.085, y) - 0.1 * step(0.17, 0.2, y))
}

/** Adds the head to a sculpt. at is the point below the chin, in the middle of the neck. A hat hides everything above `top`. */
export function sculptHead(s, at, skin, f, look, top = 1) {
  const rows = 104, cols = 88, pos = [], idx = [], val = [], n = cols + 1
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) {
    // Columns lie closer together in front, where the detail is.
    const v = (c / cols) * 2 - 1, a = Math.PI * Math.sign(v) * (Math.abs(v) * 0.45 + 0.55 * Math.abs(v) ** 2.6), t = r / rows, y = t * HIGH
    const w = skull(t, 1) * (1 + (f.jaw - 1) * 0.55 * g(t - 0.12, 0.16)), sa = Math.sin(a), ca = Math.cos(a), deep = ca >= 0 ? skull(t, 2) : skull(t, 3)
    const x = w * Math.sign(sa) * Math.abs(sa) ** 0.86; let z = deep * Math.sign(ca) * Math.abs(ca) ** 0.92
    if (ca > 0) z += bumps(x, y, f) * step(0, 0.35, ca)
    pos.push(at[0] + x, at[1] + y, at[2] + z); val.push(tone(x, y, z, f))
  }
  const SHADES = 9, parts = {}
  for (let r = 0; r < rows * top; r++) for (let c = 0; c < cols; c++) {
    const p = r * n + c, q = [p, p + 1, p + n, p + n + 1].map((i) => val[i]), lips = q.filter((k) => k === 'lip').length, mean = q.reduce((m, k) => m + (k === 'lip' ? 0.5 : k), 0) / 4
    ;(parts[lips > 1 ? 'lip' : Math.round(mean * SHADES)] ??= []).push(p, p + 1, p + n + 1, p, p + n + 1, p + n)
  }
  for (const list of Object.values(parts)) idx.push(...list)
  const whole = new THREE.BufferGeometry(); whole.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); whole.setIndex(idx); whole.computeVertexNormals()
  // The seam at the back of the head shares its normals.
  const nor = whole.attributes.normal; for (let r = 0; r <= rows; r++) { const a = r * n, b = a + cols, x = nor.getX(a) + nor.getX(b), y = nor.getY(a) + nor.getY(b), z = nor.getZ(a) + nor.getZ(b), l = Math.hypot(x, y, z) || 1; for (const i of [a, b]) nor.setXYZ(i, x / l, y / l, z / l) }
  const dark = mix(skin, '#2a120a', 0.62), light = mix(skin, '#ffd9b0', 0.12)
  for (const [k, list] of Object.entries(parts)) {
    // Only the points this shade uses, with the normals of the whole face, so no edge shows.
    const map = new Map(), P = [], N = [], I = []
    for (const i of list) { if (!map.has(i)) { map.set(i, P.length / 3); P.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); N.push(nor.getX(i), nor.getY(i), nor.getZ(i)) } I.push(map.get(i)) }
    const part = new THREE.BufferGeometry(); part.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); part.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); part.setIndex(I)
    s.geometry(part, { ...look, color: k === 'lip' ? mix(skin, '#7c2f28', 0.42) : mix(dark, light, +k / SHADES), rough: k === 'lip' ? 0.45 : 0.6 }); part.dispose()
  }
  whole.dispose()
}

/** One eye with its lids. */
export function sculptEye(s, at, skin, iris, look, open = 0.5) {
  const r = 0.0118, [x, y, z] = at, lid = mix(skin, '#2a120a', 0.3)
  s.ball(r, { ...look, at, color: '#b3a48e', rough: 0.22, seg: 20 })
  s.ball([0.0056, 0.0056, 0.0024], { ...look, at: [x, y, z + r - 0.0016], color: iris, rough: 0.12, seg: 14 }); s.ball([0.0027, 0.0027, 0.0014], { ...look, at: [x, y, z + r - 0.0002], color: '#050303', rough: 0.08, seg: 10 })
  const cap = (size, tilt, color) => { const c = new THREE.SphereGeometry(r + 0.0012, 26, 12, 0, Math.PI * 2, 0, size); s.geometry(c, { ...look, at, rot: [tilt, 0, 0], color, rough: 0.6 }); c.dispose() }
  cap(1.46 - open * 0.42, 0.04, lid); cap(1.16, Math.PI, lid)
}
