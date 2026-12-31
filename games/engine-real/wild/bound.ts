// The gallop and the leap of a red deer, written down as key poses. The rest of the movement (gait.ts) takes from here
// how a leg travels through the air and how the trunk rides; where a hoof stands on the ground it decides itself.
//
// How a deer gallops, one stride from the landing of the first hind foot:
//   0.00 first hind foot lands far under the belly, back round, both fore legs folded behind the chest
//   0.09 second hind foot lands; both push, the back stretches, the fore legs swing forward with high knees
//   0.27 second hind foot leaves: stretched flight, hind legs trail, fore legs reach
//   0.46 first fore foot lands, 0.57 the other one: the feet go round the body (left hind, right hind, right fore, left fore)
//   0.75 last fore foot leaves: gathered flight, the longest one, all four legs under the belly
// The trunk hardly changes its length and stays about as high as in the stand; the back bends mostly before the pelvis;
// shoulders are lowest in the middle of the fore step, hips in the middle of the hind step; the skull goes on level.
// The leap: fore end thrown up first, both hind feet push close together; fore legs folded tight under the chest; over the
// top the hind legs are drawn up under the rump while the fore end already tips down; one fore foot lands after the other,
// shoulder and fetlock give way, then the hind feet come down ahead of the fore prints.
// Angles are estimates from general knowledge of galloping deer and horses, no film was measured.

/** A leg in the air. s: share of its way through the air. Bones in degrees from straight down, forward is plus. */
export interface LegKey { s: number; a: number; b: number; c: number; /** Pastern against the cannon bone. */ p: number }
/** Hind: thigh, shank, cannon. */
export const HIND_AIR: readonly LegKey[] = [
  { s: 0, a: -6, b: -56, c: -32, p: 12 }, { s: 0.18, a: -4, b: -82, c: -44, p: -24 }, { s: 0.34, a: 16, b: -97, c: -20, p: -48 }, { s: 0.52, a: 42, b: -90, c: 12, p: -46 }, { s: 0.70, a: 60, b: -62, c: 34, p: -30 }, { s: 0.85, a: 62, b: -30, c: 40, p: -4 }, { s: 1, a: 50, b: -8, c: 28, p: 16 }]
/** Fore: upper arm, forearm, cannon. */
export const FORE_AIR: readonly LegKey[] = [
  { s: 0, a: -56, b: -32, c: -34, p: 14 }, { s: 0.17, a: -58, b: -26, c: -66, p: -30 }, { s: 0.36, a: -44, b: 14, c: -104, p: -54 }, { s: 0.52, a: -24, b: 56, c: -74, p: -54 }, { s: 0.66, a: -10, b: 74, c: -12, p: -40 }, { s: 0.82, a: -5, b: 69, c: 27, p: -14 }, { s: 0.93, a: -15, b: 49, c: 39, p: 10 }, { s: 1, a: -26, b: 32, c: 30, p: 22 }]
/** The same over a trunk: hind legs stay stretched behind until the hips are at the top, then hock and stifle fold as far as they go. */
export const HIND_OVER: readonly LegKey[] = [
  { s: 0, a: -8, b: -56, c: -34, p: 6 }, { s: 0.16, a: -10, b: -80, c: -52, p: -40 }, { s: 0.36, a: 22, b: -112, c: -22, p: -56 }, { s: 0.56, a: 48, b: -108, c: 14, p: -56 }, { s: 0.74, a: 66, b: -72, c: 38, p: -34 }, { s: 0.88, a: 62, b: -32, c: 38, p: -4 }, { s: 1, a: 48, b: -10, c: 26, p: 16 }]
export const FORE_OVER: readonly LegKey[] = [
  { s: 0, a: -54, b: -28, c: -34, p: 10 }, { s: 0.17, a: -40, b: 18, c: -74, p: -36 }, { s: 0.34, a: -12, b: 74, c: -72, p: -56 }, { s: 0.52, a: -8, b: 82, c: -58, p: -58 }, { s: 0.70, a: -8, b: 70, c: -6, p: -40 }, { s: 0.86, a: -14, b: 44, c: 30, p: -4 }, { s: 1, a: -26, b: 24, c: 22, p: 20 }]
/** Ten moments of the stride, one row a tenth: hips and shoulder line against their mean height (m), pelvis and chest (degrees, plus: front end up). */
export const TRUNK: readonly (readonly [number, number, number, number])[] = [
  [0.0, 0.085, 19, -5], [-0.03, 0.085, 14, -4], [-0.03, 0.08, 3, -1], [0.0, 0.07, -5, 1], [0.02, 0.045, -7, 2], [0.025, 0.01, -4, 1], [0.02, -0.01, 1, 0], [0.02, 0.01, 9, -2], [0.02, 0.05, 16, -4], [0.015, 0.075, 20, -5]]

/** The leap: moment (-1: the last hind foot leaves, 0: highest, 1: the first fore foot lands), pelvis, chest (degrees), hips and shoulder line beside the curve of the flight (m), neck (radians). */
export const OVER: readonly (readonly [number, number, number, number, number, number])[] = [
  [-2.2, 12, -3, 0, 0, 0], [-1.6, 16, 0, 0, 0, 0.06], [-1, -9, 3, 0, 0, 0.05], [-0.5, -13, 3, 0, 0, -0.04], [0, -4, 0, 0, 0, -0.08], [0.5, 10, -3, 0, 0, 0.02], [1, 17, -5, 0, 0, 0.12], [1.35, 20, -5, 0, 0, 0.04], [1.9, 16, -4, 0, 0, 0], [2.4, 6, -2, 0, 0, 0]]
/** Reads a column of a list whose first number is the moment. */
export function read(rows: readonly (readonly number[])[], col: number, u: number): number {
  if (u <= rows[0]![0]!) return rows[0]![col]!; const n = rows.length; if (u >= rows[n - 1]![0]!) return rows[n - 1]![col]!
  let i = 0; while (u > rows[i + 1]![0]!) i++; const at = (k: number) => rows[Math.min(n - 1, Math.max(0, k))]!, a = at(i), b = at(i + 1), h = b[0]! - a[0]!, t = (u - a[0]!) / h, m = (k: number) => (at(k + 1)[col]! - at(k - 1)[col]!) / (at(k + 1)[0]! - at(k - 1)[0]!) * h, t2 = t * t, t3 = t2 * t
  return a[col]! * (2 * t3 - 3 * t2 + 1) + m(i) * (t3 - 2 * t2 + t) + b[col]! * (3 * t2 - 2 * t3) + m(i + 1) * (t3 - t2)
}

/** Even curve through the rows of a ring. */
export function ring(rows: readonly (readonly number[])[], col: number, x: number): number {
  const n = rows.length, u = (x - Math.floor(x)) * n, i = Math.floor(u), t = u - i, at = (k: number) => rows[(i + k + n) % n]![col]!, a = at(-1), b = at(0), c = at(1), d = at(2)
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))
}
/** Curve through unevenly spaced keys (Catmull and Rom, slopes by the real distances). */
function along(keys: readonly LegKey[], f: 'a' | 'b' | 'c' | 'p', s: number): number {
  let i = 0; while (i < keys.length - 2 && s > keys[i + 1]!.s) i++
  const k = keys[i]!, l = keys[i + 1]!, h = l.s - k.s, t = Math.min(1, Math.max(0, (s - k.s) / h)), slope = (j: number) => { const p = keys[Math.max(0, j - 1)]!, q = keys[Math.min(keys.length - 1, j + 1)]!; return (q[f] - p[f]) / (q.s - p.s) }, m0 = slope(i) * h, m1 = slope(i + 1) * h, t2 = t * t, t3 = t2 * t
  return k[f] * (2 * t3 - 3 * t2 + 1) + m0 * (t3 - 2 * t2 + t) + l[f] * (3 * t2 - 2 * t3) + m1 * (t3 - t2)
}
export interface Bones2 { a: number; b: number; c: number; past: number; /** A foot that goes on its sole: its heel seen from the joint of the toes, [up, forward]. */ sole?: readonly [number, number] }
/** A bear: heavy and round. The hind feet come forward past the hands, the hands hang from the wrist. Thigh and shank, upper arm and forearm; p: how far the heel is up. */
export const HIND_SOLE: readonly LegKey[] = [
  { s: 0, a: -14, b: -46, c: 0, p: 58 }, { s: 0.18, a: -8, b: -72, c: 0, p: 74 }, { s: 0.36, a: 20, b: -84, c: 0, p: 58 }, { s: 0.54, a: 46, b: -66, c: 0, p: 34 }, { s: 0.72, a: 58, b: -40, c: 0, p: 14 }, { s: 0.88, a: 56, b: -16, c: 0, p: 0 }, { s: 1, a: 48, b: -6, c: 0, p: 0 }]
export const FORE_SOLE: readonly LegKey[] = [
  { s: 0, a: -62, b: -30, c: 0, p: 58 }, { s: 0.17, a: -66, b: -14, c: 0, p: 92 }, { s: 0.36, a: -58, b: 24, c: 0, p: 104 }, { s: 0.54, a: -36, b: 52, c: 0, p: 84 }, { s: 0.7, a: -14, b: 58, c: 0, p: 44 }, { s: 0.86, a: -6, b: 46, c: 0, p: 8 }, { s: 1, a: -16, b: 28, c: 0, p: 0 }]
/** Where the tip of the hoof is, seen from the first joint (hip, point of the shoulder); how far the heel is up; how far the elbow is open. */
export interface AirSpot { z: number; y: number; roll: number; elbow: number }
const D = Math.PI / 180
/** slope: angle of the pastern in the stand. toe: tip of the hoof seen from its joint, [down, forward]. heel: how far the heel really is up; without it, what the key says. */
export function airSpot(keys: readonly LegKey[], s: number, l: Bones2, slope: number, toe: readonly [number, number], out: AirSpot, heel = NaN): AirSpot {
  if (l.sole) {
    const a = along(keys, 'a', s) * D, b = along(keys, 'b', s) * D, r = Number.isNaN(heel) ? along(keys, 'p', s) * D : heel, t = r * 0.95, C = Math.cos(r), S = Math.sin(r), c = Math.cos(t), q = Math.sin(t), [y, z] = l.sole
    // Heel, from there to the joint of the toes, from there to their tip.
    out.z = Math.sin(a) * l.a + Math.sin(b) * l.b - (y * S + z * C) - toe[0] * q + toe[1] * c; out.y = -Math.cos(a) * l.a - Math.cos(b) * l.b - (y * C - z * S) - toe[0] * c - toe[1] * q; out.roll = r; out.elbow = 2; return out
  }
  const a = along(keys, 'a', s) * D, b = along(keys, 'b', s) * D, c = along(keys, 'c', s) * D, p = Number.isNaN(heel) ? c + along(keys, 'p', s) * D : slope - heel * 0.95, roll = (slope - p) / 0.95
  const kz = Math.sin(a) * l.a, ky = -Math.cos(a) * l.a, fz = kz + Math.sin(b) * l.b + Math.sin(c) * l.c, fy = ky - Math.cos(b) * l.b - Math.cos(c) * l.c, r = roll * 0.95, C = Math.cos(r), S = Math.sin(r)
  // The hoof turns as one piece with the pastern.
  out.z = fz + Math.sin(p) * l.past + toe[1] * C - toe[0] * S; out.y = fy - Math.cos(p) * l.past - toe[0] * C - toe[1] * S; out.roll = roll
  const ux = -kz, uy = -ky, vx = fz - kz, vy = fy - ky; out.elbow = Math.acos(Math.min(1, Math.max(-1, (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy))))); return out
}
/** All joints of the leg for drawing: first joint, second, third, fetlock, hoof joint, tip. */
export function airJoints(keys: readonly LegKey[], s: number, l: Bones2, toe: readonly [number, number], slope: number): [number, number][] {
  const g = (f: 'a' | 'b' | 'c' | 'p') => along(keys, f, s) * D, c = g('c'), p = c + g('p'), out: [number, number][] = [[0, 0]]; for (const [w, n] of [[g('a'), l.a], [g('b'), l.b], [c, l.c], [p, l.past]] as const) { const q = out[out.length - 1]!; out.push([q[0] + Math.sin(w) * n, q[1] - Math.cos(w) * n]) }
  const r = slope - p, q = out[4]!; out.push([q[0] + toe[1] * Math.cos(r) - toe[0] * Math.sin(r), q[1] - toe[0] * Math.cos(r) - toe[1] * Math.sin(r)]); return out
}
