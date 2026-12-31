import { hardAt, PILE } from './strip'

// The pile of beds in steps, and the chance that stays the same. Plain numbers, for cliffs.ts and crag.ts.

export const hash = (i: number, j: number, k: number) => { let h = Math.imul(i | 0, 374761393) ^ Math.imul(j | 0, 668265263) ^ Math.imul(k | 0, 2147483589); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296 }
/** Broken faces: planes at chance places, and the one that stands out farthest wins. About -0.4 to 0.5. */
export function planes(x: number, y: number, k: number) {
  const i = Math.floor(x), j = Math.floor(y); let best = -9
  for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) { const p = i + a, q = j + b, ex = x - p - 0.1 - 0.8 * hash(p, q, k), ey = y - q - 0.1 - 0.8 * hash(p, q, k + 1), z = (hash(p, q, k + 2) - 0.5) * 0.9 + (hash(p, q, k + 3) - 0.5) * 1.1 * ex + (hash(p, q, k + 4) - 0.6) * 0.9 * ey - 0.3 * (ex * ex + ey * ey); if (z > best) best = z }
  return best
}

/** Every bed from which metre of the pile to which, and how hard it is. A few are as high as a house, many as thin as a brick. Repeats after 256 m. */
const BEDS = /* @__PURE__ */ (() => {
  const list: { from: number; to: number; hard: number }[] = []; let v = 0, k = 0
  while (v < PILE) { const h = hardAt(v + 0.8), t = h > 0.45 ? 0.9 + 6.4 * hash(k, 1, 5) ** 2.3 : 0.4 + 1.1 * hash(k, 2, 5) ** 1.4; list.push({ from: v, to: Math.min(PILE, v + t), hard: h }); v += t; k++ }
  return list
})()
const FROM = /* @__PURE__ */ Float64Array.from(BEDS, (b) => b.from)
/** For every eighth of a metre the last bed that begins at or under it. From there it is at most a step or two. */
const FIRST = /* @__PURE__ */ (() => { const t = new Int32Array(PILE * 8 + 1); let a = 0; for (let i = 0; i < t.length; i++) { while (a < FROM.length - 1 && FROM[a + 1]! <= i / 8) a++; t[i] = a } return t })()
export const bedAt = (v: number) => { const w = ((v % PILE) + PILE) % PILE, n = FROM.length - 1; let a = FIRST[Math.floor(w * 8)]!; while (a < n && FROM[a + 1]! <= w) a++; return a + Math.floor(v / PILE) * BEDS.length }
export const bed = (k: number) => { const n = BEDS.length, i = ((k % n) + n) % n, up = Math.floor(k / n) * PILE, b = BEDS[i]!; return { from: b.from + up, to: b.to + up, hard: b.hard } }
