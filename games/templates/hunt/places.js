import { clamp, THREE } from '@ploot/engine'
import { CAMP } from './camp.js'
import { DEER } from './tune.js'

// Where one can go. A net of one metre over the land says what is free of trunks, a search over it finds the way for an animal, and
// the way is pulled straight, so that nobody walks from square to square. The same everywhere, because it only knows the land.

const HALF = 140, N = HALF * 2, FREE = 1, STEPS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142]]
/** Open spots in this wood, where deer like to stand. Six of them are the small meadows at the ends of the rides (scripts/beast/land.ts), seen from 80 to 120 m. */
export const SPOTS = [[0, 20], [31, -11], [36, 30], [-33, 15], [80, 19], [22, 86], [-84, 6], [80, 54], [-30, -78], [-83, -41], [93, -21], [-12, 54], [-66, 64], [-63, 36], [-12, -9], [-54, -21], [58, -64], [48, 60]].map(([x, z]) => ({ x, z }))

export function createPlaces(land) {
  const free = new Uint8Array(N * N), cost = new Float32Array(N * N), seen = new Int32Array(N * N), done = new Int32Array(N * N), from = new Int32Array(N * N), heap = new Int32Array(N * N), rank = new Float32Array(N * N), near = []
  let round = 0, size = 0
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) free[j * N + i] = land.near(i - HALF + 0.5, j - HALF + 0.5, DEER.wide, near).length || Math.hypot(i - HALF + 0.5 - CAMP.x, j - HALF + 0.5 - CAMP.z) < CAMP.keep ? 0 : FREE
  const cell = (x, z) => clamp(Math.floor(z + HALF), 0, N - 1) * N + clamp(Math.floor(x + HALF), 0, N - 1), X = (k) => (k % N) - HALF + 0.5, Z = (k) => Math.floor(k / N) - HALF + 0.5
  /** The nearest free square. */
  function open(x, z) { const k = cell(x, z); if (free[k]) return k; const i = k % N, j = (k - i) / N; for (let r = 1; r < 9; r++) { let best = -1, far = 1e9; for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) { if (Math.max(Math.abs(a), Math.abs(b)) !== r || i + a < 0 || i + a >= N || j + b < 0 || j + b >= N) continue; const q = (j + b) * N + i + a, d = a * a + b * b; if (free[q] && d < far) { far = d; best = q } } if (best >= 0) return best } return k }
  function push(k) { let n = size++; while (n > 0) { const up = (n - 1) >> 1; if (rank[heap[up]] <= rank[k]) break; heap[n] = heap[up]; n = up } heap[n] = k }
  function pop() { const top = heap[0], k = heap[--size]; let n = 0; for (;;) { let c = 2 * n + 1; if (c >= size) break; if (c + 1 < size && rank[heap[c + 1]] < rank[heap[c]]) c++; if (rank[heap[c]] >= rank[k]) break; heap[n] = heap[c]; n = c } heap[n] = k; return top }
  /** Whether the straight line between two places is free. */
  function clear(ax, az, bx, bz) { const d = Math.hypot(bx - ax, bz - az), n = Math.ceil(d / 0.4); for (let i = 1; i < n; i++) { const t = i / n; if (!free[cell(ax + (bx - ax) * t, az + (bz - az) * t)]) return false } return true }
  return {
    spots: SPOTS, clear, isFree: (x, z) => free[cell(x, z)] === FREE,
    /** A free place near this one. */
    spot(x, z) { const k = open(x, z); return { x: X(k), z: Z(k) } },
    /** The way from a to b as corners [x, z], the last one is the goal. Without a way it goes as near as it can. */
    way(ax, az, bx, bz) {
      if (clear(ax, az, bx, bz) && free[cell(bx, bz)]) return [[bx, bz]]
      const start = open(ax, az), goal = open(bx, bz), gx = goal % N, gy = (goal - gx) / N, left = (k) => { const a = Math.abs((k % N) - gx), b = Math.abs(Math.floor(k / N) - gy); return Math.max(a, b) + 0.4142 * Math.min(a, b) }
      round++; size = 0; cost[start] = 0; seen[start] = round; from[start] = -1; rank[start] = left(start); push(start); let best = start, close = left(start), n = 0
      while (size > 0 && n++ < 24000) {
        const k = pop(); if (k === goal) { best = k; break } if (done[k] === round) continue; done[k] = round; const l = left(k); if (l < close) { close = l; best = k } const i = k % N, j = (k - i) / N
        for (const [a, b, c] of STEPS) { const p = i + a, q = j + b; if (p < 0 || q < 0 || p >= N || q >= N) continue; const o = q * N + p; if (!free[o] || done[o] === round || (a && b && !(free[j * N + p] && free[q * N + i]))) continue; const g = cost[k] + c; if (seen[o] === round && cost[o] <= g) continue; seen[o] = round; cost[o] = g; from[o] = k; rank[o] = g + left(o) * 1.08; push(o) }
      }
      const cells = []; for (let k = best; k >= 0; k = from[k]) cells.push(k); cells.reverse()
      // Pulled straight: from every corner as far as one can see.
      const out = []; let x = ax, z = az, i = 0; while (i < cells.length - 1) { let to = i + 1; for (let q = Math.min(cells.length - 1, i + 40); q > to; q--) if (clear(x, z, X(cells[q]), Z(cells[q]))) { to = q; break } i = to; x = X(cells[i]); z = Z(cells[i]); out.push([x, z]) }
      return out.length ? out : [[X(best), Z(best)]]
    },
  }
}

const A = new THREE.Vector3(), B = new THREE.Vector3()
/** Whether something at one place can be seen from another: no trunk and no hill between them. ya, yb: metres over the ground. */
export function sees(land, ax, ya, az, bx, yb, bz) {
  A.set(ax, land.height(ax, az) + ya, az); B.set(bx, land.height(bx, bz) + yb, bz); if (land.trunk(A, B) !== Infinity) return false
  const n = Math.ceil(A.distanceTo(B) / 4); for (let i = 1; i < n; i++) { const t = i / n; if (land.height(A.x + (B.x - A.x) * t, A.z + (B.z - A.z) * t) > A.y + (B.y - A.y) * t) return false } return true
}
/** Pushes somebody who is r wide out of the trunks. at: anything with x and z. most: metres in one step. */
export function outOf(land, at, r, near, most = 1) {
  let moved = 0; for (const k of land.near(at.x, at.z, r, near)) { const o = k * 4, dx = at.x - land.trunks[o], dz = at.z - land.trunks[o + 1], d = Math.hypot(dx, dz) || 1e-4, need = Math.min(most, r + land.trunks[o + 2] - d); if (need <= 0) continue; at.x += (dx / d) * need; at.z += (dz / d) * need; moved += need } return moved
}
