// How the weight of a hoofed animal travels. The feet carry, the trunk follows: each end of the trunk (hips, shoulder
// line) is thrown up by the feet under it and falls with real gravity while none of them stands. gait.ts puts the feet,
// this file says what they push and what that does to the body. Nothing here is a recorded or drawn curve.
//
// Where the numbers come from, and how sure they are (h = leg length, T = time of one stride). From memory of horse, dog
// and deer studies and of films, not looked up again and not measured on a red deer here:
//  Load on one foot over its time on the ground: cos(u) - q cos(3u), Alexander and Jayes 1978 (J. Zool. 185, 27). Walk: two
//   humps with a dip in the middle, q 0.3 to 0.5 (sure of the shape); trot and gallop: one hump, q about 0 (sure).
//  Each end of the trunk moves on its own because a quadruped's trunk is about as hard to tip as two masses over the
//   legs would be (Murphy 1985; horse and dog 0.8 to 0.9 of that). The rest, 0.15, couples the ends (fairly sure).
//   From this alone follow: walk 4 to 5 cm up and down, highest over the standing foot; trot 5 to 6 cm, lowest over it;
//   gallop 16 to 17 cm at each end, the hips highest when the shoulders are lowest. Horses measured: 4 to 5, 8 to 10, 10 to 15 cm.
//  Feet: walk LH LF RH RF, each on the ground 0.66 of the stride, 0.75 to 1 stride a second; trot in diagonal pairs, 0.44 to
//   0.38, 1.5 to 1.75; gallop hind pair, then fore pair, each foot 0.31 to 0.17, 2.1 to 2.3, all feet up twice a stride:
//   stretched and gathered (order sure; times from speed and leg length after Alexander, fairly sure).
//  Share of the weight: 57 % fore, 43 % hind (horse, sure; a stag with antlers and mane a little more).
//  Fetlock: gives about 8 degrees in the walk, 20 in the trot, 27 in the gallop beyond the stand (horse gives more, fairly sure).
//  Shoulder blade: hangs in muscle only; the trunk sinks 3 to 5 cm between the blades under load, the blade swings 27
//   degrees in the walk and 41 in the gallop (horse 20 to 25, dog and cat more; fairly sure).
//  Pelvis: from side to side 10 degrees of roll and 9 of turn in the walk, 7 of roll in the trot (horse 5 to 10, chosen at the
//   upper end so that it is seen). The body leans 6 cm from side to side over the feet in the walk (estimate).
//  Back in the gallop: pelvis tips 38 to 47 degrees against the chest's 15 to 17 (films of deer and greyhound, fairly sure).
//  Swing: carpus folds 75 degrees in the walk, 125 in the gallop, hocks 45 and 100 (horse 60 and 110, deer lift higher; fairly sure).
//  Start: crouch of a sixth of a second, fore feet off first, both hind legs stretch until 0.4 s, 4 g at most (films, estimate).
//  Stop: hind legs far under, body leaned back for about half a second, 5.5 m/s2 (estimate).
//  Leap: last hind foot off, a true throw (hips 0.15 to 0.35 m higher, 0.35 to 0.5 s), fore feet land one after the other 75 ms
//   apart, then the hind feet (gravity sure; heights and times from films, estimate).
//  Ears, tail, throat and belly hang on springs and come 0.05 to 0.15 s late (estimate).
//  Neck and head: a heavy thing on a springy band, swings about 1.7 times a second by itself (estimate). In the walk that
//   is close to the beat of the fore feet, so it nods 8 to 10 cm; in the trot and gallop the beat is quicker and the head stays level.

const G = 9.81, TAU = Math.PI * 2, clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
/** Load of a foot at a share s of its time on the ground. Mean 1. */
export const pulse = (s: number, q: number) => { if (s <= 0 || s >= 1) return 0; const u = Math.PI * (s - 0.5); return ((Math.cos(u) - q * Math.cos(3 * u)) * Math.PI) / 2 / (1 + q / 3) }
/** Share of its whole push that a foot has given by then. */
export const given = (s: number, q: number) => { const u = Math.PI * (clamp(s) - 0.5); return 0.5 + (Math.sin(u) - (q * Math.sin(3 * u)) / 3) / 2 / (1 + q / 3) }
const MANY = 9
/** Up and down of one end of the trunk that belongs to two such feet in a steady gait: [height, its change by the share of the stride], both by g T^2. */
export function ride(p: number, a: number, b: number, D: number, q: number, out: { y: number; d: number }, much = 1) {
  const A = Math.PI / D, N = Math.PI / 2 / (1 + q / 3) / D; let y = 0, d = 0
  for (let n = 1; n <= MANY; n++) {
    const B = TAU * n, c = Math.cos((B * D) / 2), near = (k: number) => { const e = k * k - B * B; return Math.abs(e) < 0.02 * B * B ? D / 2 : (2 * k * c) / e }, k = N * (near(A) - q * (Math.abs(9 * A * A - B * B) < 0.18 * A * A ? D / 2 : (-6 * A * c) / (9 * A * A - B * B)))
    for (const l of [a, b]) { const u = B * (p - l - D / 2); y -= (k / (B * B)) * Math.cos(u); d += (k / B) * Math.sin(u) }
  }
  out.y += y * much; out.d += d * much; return out
}
const STRAY = 0.045
/** One end of the trunk: how far it is over or under its calm height, m. */
export class End {
  y = 0; v = 0; a = 0
  /** push: load under it by its share of the weight, 1 = carried. held: how far feet stand under it, 0 to 1. to: where a steady animal would be.
   *  More than STRAY away from it (a foot let go early on steep ground) the other end and the back pull it in, feet or not. */
  step(push: number, held: number, to: number, tv: number, stiff: number, dt: number) {
    const n = Math.max(1, Math.ceil(dt * 150)), h = dt / n, v0 = this.v; for (let i = 0; i < n; i++) { const e = to - this.y, far = clamp((Math.abs(e) - STRAY) / STRAY) * (1 - held); this.v += (G * (push - 1) + held * (stiff * stiff * e + 1.6 * stiff * (tv - this.v)) + far * (150 * e + 20 * (tv - this.v))) * h; this.y += this.v * h; this.y = clamp(this.y, -0.2, 0.2) } this.a = (this.v - v0) / Math.max(dt, 1e-4)
  }
}
/** Something that hangs on a spring and overshoots. w: 1/s, z: 0 swings for ever, 1 not at all. */
export class Swing { x = 0; v = 0; to(t: number, w: number, z: number, dt: number, push = 0) { const n = Math.max(1, Math.ceil((dt * Math.max(w, 60)) / 0.6)), h = dt / n; for (let i = 0; i < n; i++) { this.v += (w * w * (t - this.x) - 2 * z * w * this.v + push) * h; this.x += this.v * h } return this.x } }
/** Soft end stop. */
export const soft = (x: number, most: number) => most * Math.tanh(x / most)
/** How far a fetlock gives, radians against the stand, by the load on it in body weights. */
export const give = (load: number) => 0.7 * (0.732 - Math.exp(-load / 0.8))
/** How far the shoulder blade rises beside the trunk, m. */
export const slide = (load: number) => 0.05 * (1 - Math.exp(-load / 0.7)) - 0.0167

// ---- The way of a hoof through the air: where between lift and landing (-1 to 1, beyond both ends it swings through), height (m), heel up (1 = 57 degrees), elbow open (radians).
export type Row = readonly [s: number, z: number, h: number, roll: number, elbow: number]
const W_HIND: readonly Row[] = [[0, -1, 0, 0.85, 0], [0.1, -1.05, 0.045, 1.2, 0], [0.26, -0.72, 0.098, 1.3, 0], [0.44, -0.13, 0.078, 1.0, 0], [0.62, 0.5, 0.048, 0.5, 0], [0.78, 0.93, 0.05, 0.02, 0], [0.9, 1.06, 0.042, -0.24, 0], [1, 1, 0, -0.08, 0]]
const W_FORE: readonly Row[] = [[0, -1, 0, 0.8, 2.46], [0.1, -1.06, 0.045, 1.2, 2.38], [0.26, -0.78, 0.105, 1.6, 2.14], [0.44, -0.16, 0.112, 1.4, 1.98], [0.62, 0.5, 0.072, 0.75, 2.06], [0.78, 0.94, 0.062, 0.1, 2.3], [0.9, 1.07, 0.045, -0.22, 2.5], [1, 1, 0, -0.06, 2.52]]
const T_HIND: readonly Row[] = [[0, -1, 0, 0.8, 0], [0.09, -1.17, 0.05, 1.1, 0], [0.23, -1.0, 0.14, 1.45, 0], [0.39, -0.46, 0.18, 1.45, 0], [0.56, 0.22, 0.145, 1.1, 0], [0.72, 0.82, 0.095, 0.5, 0], [0.86, 1.12, 0.075, -0.02, 0], [0.94, 1.13, 0.042, -0.2, 0], [1, 1, 0, -0.06, 0]]
const T_FORE: readonly Row[] = [[0, -1, 0, 0.8, 2.46], [0.09, -1.18, 0.06, 1.2, 2.3], [0.23, -0.97, 0.18, 1.8, 1.95], [0.39, -0.4, 0.25, 1.95, 1.74], [0.56, 0.3, 0.215, 1.5, 1.72], [0.72, 0.9, 0.14, 0.65, 1.95], [0.86, 1.18, 0.085, -0.05, 2.32], [0.94, 1.15, 0.042, -0.2, 2.5], [1, 1, 0, -0.06, 2.52]]
const at = (r: readonly Row[], c: 1 | 2 | 3 | 4, s: number) => { let i = 0; while (i < r.length - 2 && s > r[i + 1]![0]) i++; const k = r[i]!, l = r[i + 1]!, h = l[0] - k[0], t = clamp((s - k[0]) / h), m = (j: number) => { const p = r[Math.max(0, j - 1)]!, q = r[Math.min(r.length - 1, j + 1)]!; return ((q[c] - p[c]) / (q[0] - p[0])) * h }, t2 = t * t, t3 = t2 * t; return k[c] * (2 * t3 - 3 * t2 + 1) + m(i) * (t3 - 2 * t2 + t) + l[c] * (3 * t2 - 2 * t3) + m(i + 1) * (t3 - t2) }
/** trot: 0 walk .. 1 trot. */
export function way(hind: boolean, trot: number, s: number, out: { z: number; h: number; roll: number; elbow: number }) {
  const w = hind ? W_HIND : W_FORE, t = hind ? T_HIND : T_FORE, f = (c: 1 | 2 | 3 | 4) => (trot < 0.002 ? at(w, c, s) : trot > 0.998 ? at(t, c, s) : at(w, c, s) * (1 - trot) + at(t, c, s) * trot); out.z = f(1); out.h = Math.max(0, f(2)); out.roll = f(3); out.elbow = f(4); return out
}
