/** The man under the clothes: his joints and how thick he is. Metres, x to his left, y back, z up. body.py is the same for Blender. */
export type V3 = [number, number, number]
export const BENT_ARM = 100, BENT_LEG = 95
const rad = Math.PI / 180, unit = (a: V3): V3 => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l] }
/** Shoulder, elbow, wrist and the direction of the forearm. */
export function armLine(s: number, bend = 25): [V3, V3, V3, V3] { const d: V3 = [s * Math.sin(25 * rad), 0, -Math.cos(25 * rad)], c = Math.cos(bend * rad), n = Math.sin(bend * rad), f: V3 = [d[0] * c, d[1] * c - n, d[2] * c], sh: V3 = [s * 0.184, 0, 1.48], el: V3 = [sh[0] + d[0] * 0.294, sh[1], sh[2] + d[2] * 0.294]; return [sh, el, [el[0] + f[0] * 0.262, el[1] + f[1] * 0.262, el[2] + f[2] * 0.262], f] }
/** Hip, knee, ankle. */
export function legLine(s: number, bent = false): [V3, V3, V3] {
  const h: V3 = [s * 0.101, 0, 0.966], k: V3 = [s * 0.123, -0.021, 0.523], a: V3 = [s * 0.14, 0.009, 0.094]; if (!bent) return [h, k, a]
  const T = Math.hypot(k[0] - h[0], k[1] - h[1], k[2] - h[2]), S = Math.hypot(a[0] - k[0], a[1] - k[1], a[2] - k[2]), t = unit([s * 0.05, -1, -0.12]), e = -t[1] * 0.12 * 1 + t[2], n = unit([0 - t[0] * e, -0.12 - t[1] * e, 1 - t[2] * e]), c = Math.cos(BENT_LEG * rad), q = Math.sin(BENT_LEG * rad), K: V3 = [h[0] + t[0] * T, h[1] + t[1] * T, h[2] + t[2] * T]; return [h, K, [K[0] + (t[0] * c - n[0] * q) * S, K[1] + (t[1] * c - n[1] * q) * S, K[2] + (t[2] * c - n[2] * q) * S]]
}
/** Height, half width, half depth, middle. */
export const TORSO = [[0.8, 0.09, 0.1, 0], [0.86, 0.145, 0.112, 0.004], [0.93, 0.16, 0.122, 0.006], [1, 0.152, 0.115, 0], [1.09, 0.138, 0.103, -0.006], [1.13, 0.137, 0.102, -0.007], [1.2, 0.143, 0.106, -0.007], [1.29, 0.156, 0.113, -0.004], [1.38, 0.166, 0.112, 0], [1.44, 0.172, 0.103, 0.003], [1.485, 0.165, 0.085, 0.005], [1.515, 0.125, 0.068, 0.006], [1.545, 0.072, 0.06, 0.004], [1.6, 0.056, 0.058, -0.006], [1.66, 0.056, 0.06, -0.012]]
export const NECK = [[1.4, 0.17, 0.12, 0], [1.48, 0.13, 0.105, 0.002], [1.53, 0.09, 0.088, 0], [1.58, 0.068, 0.074, -0.004], [1.62, 0.071, 0.084, -0.008], [1.66, 0.075, 0.096, -0.012], [1.75, 0.077, 0.098, -0.012]]
