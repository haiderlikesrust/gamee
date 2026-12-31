// @ts-nocheck: the project forbids unchecked array access, which makes geometry code unreadable.
/**
 * Where the points of the cage lie for a red deer hind, drawn over the cage of the stag: a thin neck without the weight of the rut, a longer and finer head without antlers, long ears, a shallower breast,
 * a belly that hangs a little further back, thinner legs. Same height as he; the game makes her smaller. Metres, x to her left, y up, z forward.
 */
import { stag, STROKES, MASSES, touching } from '../stag/shape'
import { long } from '../stag/shape'
import { add, mul, sub, dot, unit, type V } from '../../../scripts/beast/kit'
import type { Shape } from '../../../scripts/beast/hoof'

/** The head along its own line, from the joint at the neck to the nose: as long as his, less deep, less wide. */
const FROM: V = [0, 1.53, 0.84], ALONG = unit([0, -0.17, 0.389]), UP = unit([0, 0.389, 0.17]), DEEP = 0.89, WIDE = 0.85
const line = (v: V, deep: number, wide: number): V => { const d = sub(v, FROM), a = dot(d, ALONG), u = dot(d, UP), sink = 0.004; return [d[0] * wide, FROM[1] + ALONG[1] * a + UP[1] * (u * deep - sink), FROM[2] + ALONG[2] * a + UP[2] * (u * deep - sink)] }
export const slim = (v: readonly number[]): V => line(v as V, DEEP, WIDE)
const back = (v: V): V => { const d = sub(v, FROM), a = dot(d, ALONG), u = (dot(d, UP) + 0.004) / DEEP; return [v[0] / WIDE, FROM[1] + ALONG[1] * a + UP[1] * u, FROM[2] + ALONG[2] * a + UP[2] * u] }

/** Neck, ring 14 (breast) to 19 (behind the jaw): share of his depth, of his width, and where on the ring the spine runs, 0 crest to 1 throat. */
const NECK: Record<number, readonly [number, number, number]> = { 13: [0.985, 0.93, 0.2], 14: [0.95, 0.86, 0.25], 15: [0.82, 0.70, 0.34], 16: [0.70, 0.60, 0.42], 17: [0.635, 0.55, 0.47], 18: [0.655, 0.575, 0.48], 19: [0.75, 0.70, 0.46] }
/** Trunk, ring 0 to 12: width, and millimetres the belly line goes down (less than 0: up). */
const TRUNK: readonly (readonly [number, number])[] = [[0.96, 0], [0.96, 0], [0.96, 0], [0.96, 0], [0.97, 8], [0.99, 16], [1.01, 20], [1.01, 18], [0.99, 10], [0.96, 0], [0.93, -8], [0.91, -12], [0.91, -12]]
const rings = stag.rings.map((r, i): V[] => {
  if (i >= 20) return r.map((v, j) => { const w = slim(v); // the stubs of the antlers are gone: forehead even
    const flat = { 21: 0.4, 22: 0.8, 23: 1, 24: 1, 25: 0.7, 26: 0.3 }[i] ?? 0; return j > 2 ? w : [w[0] * (j === 2 ? 1 - 0.07 * flat : 1 + 0.10 * flat), w[1] - flat * [0.015, 0.006, 0.003][j], w[2]] })
  const n = NECK[i]; if (n) { const T = r[0], B = r[8], c = add(T, mul(sub(B, T), n[2])); return r.map((v): V => { const d = sub(v, c); return [v[0] * n[1], c[1] + d[1] * n[0], c[2] + d[2] * n[0]] }) }
  const [w, low] = TRUNK[i]!; return r.map((v, j): V => [v[0] * w, v[1] - (j >= 5 ? low / 1000 * [0.3, 0.7, 1, 1][j - 5] : 0), v[2]])
})
const thin = (l, k) => l.map((r, i) => { const q = i < 3 ? 0.95 : k; return { ...r, f: r.f * q, b: r.b * q, o: r.o * q, i: r.i * q } })
/** Ears a tenth longer than his, from the same place. */
const root = slim(stag.ear[0].reduce((s, v) => add(s, v, 1 / 8), [0, 0, 0] as V)), first = stag.ear[0].reduce((s, v) => add(s, v, 1 / 8), [0, 0, 0] as V)
const ear = stag.ear.map((r, i) => r.map((v): V => add(root, sub(v, first), i ? 1.10 : 0.98)))
const eye = { ...stag.eye, at: slim(stag.eye.at) }
export const hind: Shape = {
  ...stag, rings, ear, eye, horn: [], fore: thin(stag.fore, 0.93), hind: thin(stag.hind, 0.93),
  nostril: stag.nostril.map((r) => r.map((v) => slim(v))), mouth: { corner: stag.mouth.corner, upper: stag.mouth.upper.map(slim), lower: stag.mouth.lower.map(slim), deep: stag.mouth.deep.map(slim) },
}
/** What only he has, and what is his by weight. */
const GONE = new Set(['sheath', 'scrotum', 'neck muscle', 'before the blade']), SOFT: Record<string, number> = { 'brow': 0.35, 'windpipe': 0.8, 'vein groove': 0.5, 'cheek muscle': 0.7, 'point of the hip': 1.15, 'edge of the jaw': 0.7 }
const strokes = [...STROKES.filter((s) => !GONE.has(s[0])).map((s) => { const k = (SOFT[s[0]] ?? 1) * (s[5].includes('body') ? 0.85 : 1); return [s[0], s[1], s[2], s[3], s[4] * k, s[5], s[6]] }), ['udder', [0.775, -0.470], [0.785, -0.585], 0.040, 12, 'body', 0]]
const masses = MASSES.filter((m) => m[0] !== 'neck beam').map((m) => [m[0], m[1], m[2] * 0.72, m[3], m[4]])
export const touch = touching(strokes, masses, (w, part) => { const v = part === 'body' ? w : back(w); return part === 'body' || part === 'fore' || part === 'hind' ? [w[0], w[1], long(w[2])] : [v[0], v[1], v[2]] })
/** For the coat: the place on the stag that a place on her belongs to. */
export const his = (v: V, head: number): V => { const b = back(v); return [v[0] + (b[0] - v[0]) * head, v[1] + (b[1] - v[1]) * head, v[2] + (b[2] - v[2]) * head] }
