/** Water, gravity and time. Square grids of n x n heights in metres, row by row, z then x. One thread, the same bytes every run. */
import { clamp, Rng } from '../../games/engine/math'

export interface Rain {
  /** Metres between two places. */ dx: number
  /** Mean height wanted, and how fast the ground rises toward it, 0 to 1 a round. */ wish: Float32Array; rise: number
  /** Metres over which the mean is taken. */ blur: number
  /** Heights that never change: sea, streams, borders. NaN: free. */ pin: Float32Array
  /** How hard water cuts, 0.01 to 0.1, and 0 to 1 per place. */ cut: number; soft?: (k: number, h: number) => number
  /** Steepest slope that holds. */ hold: (k: number, h: number) => number
  /** Square metres of rain that make a brook. Smaller slopes only creep and stay round. */ brook: number
  /** 0 to 0.2: how much soil creeps a round. */ creep: number
  /** Ground that is held at a height, 0 to 1 a round: along roads. */ hug?: { to: Float32Array; how: Float32Array }
  rounds: number; seed: number
}

/** Mean over a square of 2 r + 1 places, twice, so that it is nearly round. */
export function blurred(a: Float32Array, n: number, r: number, times = 2): Float32Array {
  let from = a
  for (let t = 0; t < times; t++) {
    const b = new Float32Array(n * n), c = new Float32Array(n * n), w = 1 / (2 * r + 1)
    for (let j = 0; j < n; j++) { const o = j * n; let s = 0; for (let i = -r; i <= r; i++) s += from[o + clamp(i, 0, n - 1)]!; for (let i = 0; i < n; i++) { b[o + i] = s * w; s += from[o + Math.min(n - 1, i + r + 1)]! - from[o + Math.max(0, i - r)]! } }
    for (let i = 0; i < n; i++) { let s = 0; for (let j = -r; j <= r; j++) s += b[clamp(j, 0, n - 1) * n + i]!; for (let j = 0; j < n; j++) { c[j * n + i] = s * w; s += b[Math.min(n - 1, j + r + 1) * n + i]! - b[Math.max(0, j - r) * n + i]! } }
    from = c
  }
  return from
}

const DI = [1, 1, 0, -1, -1, -1, 0, 1], DJ = [0, 1, 1, 1, 0, -1, -1, -1], FAR = [1, Math.SQRT2, 1, Math.SQRT2, 1, Math.SQRT2, 1, Math.SQRT2]

/** Finds a way to a pinned place for every place, over the lowest sill of each hollow. order: a place comes after the one it drains to. */
export function drain(h: Float32Array, n: number, pin: Float32Array, crook?: Float32Array) {
  const N = n * n, order = new Int32Array(N), to = new Int32Array(N).fill(-1), level = new Float32Array(N), seen = new Uint8Array(N)
  // A heap of places, lowest first.
  const heap = new Int32Array(N + 1), key = new Float32Array(N + 1); let size = 0, count = 0
  const push = (k: number, v: number) => { let i = ++size; while (i > 1) { const p = i >> 1; if (key[p]! <= v) break; key[i] = key[p]!; heap[i] = heap[p]!; i = p } key[i] = v; heap[i] = k }
  const pop = () => { const k = heap[1]!, v = key[size]!, q = heap[size]!; size--; let i = 1; for (;;) { let c = i * 2; if (c > size) break; if (c < size && key[c + 1]! < key[c]!) c++; if (key[c]! >= v) break; key[i] = key[c]!; heap[i] = heap[c]!; i = c } key[i] = v; heap[i] = q; return k }
  for (let k = 0; k < N; k++) if (pin[k]! === pin[k]!) {
    seen[k] = 1; level[k] = h[k]!; const i = k % n, j = (k / n) | 0; let edge = false
    for (let d = 0; d < 8 && !edge; d++) { const a = i + DI[d]!, b = j + DJ[d]!; if (a >= 0 && b >= 0 && a < n && b < n && pin[b * n + a]! !== pin[b * n + a]!) edge = true }
    if (edge) push(k, h[k]!); else order[count++] = k
  }
  while (size) {
    const k = pop(), i = k % n, j = (k / n) | 0, hk = level[k]!; order[count++] = k
    for (let d = 0; d < 8; d++) { const a = i + DI[d]!, b = j + DJ[d]!; if (a < 0 || b < 0 || a >= n || b >= n) continue; const q = b * n + a; if (seen[q]) continue; seen[q] = 1; to[q] = k; level[q] = Math.max(h[q]!, hk + 1e-4); push(q, level[q]!) }
  }
  // The steepest way down, a little crooked, or every brook would run along the grid.
  const rank = new Int32Array(N); for (let i = 0; i < count; i++) rank[order[i]!] = i
  for (let k = 0; k < N; k++) {
    if (to[k]! < 0) continue; const i = k % n, j = (k / n) | 0; let best = 0
    for (let d = 0; d < 8; d++) { const a = i + DI[d]!, b = j + DJ[d]!; if (a < 0 || b < 0 || a >= n || b >= n) continue; const q = b * n + a; if (rank[q]! >= rank[k]!) continue; const s = ((level[k]! - level[q]!) / FAR[d]!) * (crook ? 0.55 + 0.9 * crook[(k * 7 + d * 131071) % N]! : 1); if (s > best) { best = s; to[k] = q } }
  }
  return { order, to, count }
}

/** Rivers cut into land that rises: valleys that branch, ridges that wander between them. Changes h. */
export function rain(h: Float32Array, n: number, o: Rain): { area: Float32Array } {
  const N = n * n, r = new Rng(o.seed), crook = Float32Array.from({ length: N }, () => r.next()), area = new Float32Array(N), R = Math.max(1, Math.round(o.blur / o.dx)), { pin, wish, dx, hug } = o
  for (let round = 0; round < o.rounds; round++) {
    const mean = blurred(h, n, R)
    for (let k = 0; k < N; k++) h[k] = pin[k]! === pin[k]! ? pin[k]! : h[k]! + (wish[k]! - mean[k]!) * o.rise * (wish[k]! < mean[k]! ? 0.4 : 1)
    if (hug) for (let k = 0; k < N; k++) if (hug.how[k]! > 0 && pin[k]! !== pin[k]!) h[k]! += (hug.to[k]! - h[k]!) * hug.how[k]!
    const { order, to, count } = drain(h, n, pin, crook)
    area.fill(dx * dx); for (let i = count - 1; i >= 0; i--) { const k = order[i]!, t = to[k]!; if (t >= 0) area[t]! += area[k]! }
    for (let i = 0; i < count; i++) {
      const k = order[i]!, t = to[k]!; if (t < 0) continue
      const l = Math.abs(k - t) === 1 || Math.abs(k - t) === n ? 1 : Math.SQRT2, f = (o.cut * (o.soft ? o.soft(k, h[k]!) : 1) * Math.sqrt(Math.max(0, area[k]! - o.brook))) / (dx * l), low = h[t]!
      // Hollows fill with gravel, so that water always finds its way.
      h[k] = Math.max(low + 0.004 * dx * l, Math.min((h[k]! + f * low) / (1 + f), low + o.hold(k, h[k]!) * dx * l))
    }
    if (o.creep) { const was = h.slice(); for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) { const k = j * n + i; if (pin[k]! !== pin[k]!) h[k] = was[k]! + o.creep * (was[k - 1]! + was[k + 1]! + was[k - n]! + was[k + n]! - 4 * was[k]!) } }
  }
  return { area }
}

/** Single drops that dig fine gullies and leave what they carry where the slope ends. still: 1 where nothing may change. */
export function drops(h: Float32Array, n: number, dx: number, o: { count: number; seed: number; still: Float32Array; soft: (k: number, h: number) => number; dig?: number }) {
  const r = new Rng(o.seed), dig = o.dig ?? 0.3, put = new Float32Array(n * n)
  // What one drop takes comes off a round patch.
  const RB = 2, brush: [number, number, number][] = []; let sum = 0; for (let b = -RB; b <= RB; b++) for (let a = -RB; a <= RB; a++) { const w = Math.max(0, RB + 0.4 - Math.hypot(a, b)); if (w) { brush.push([a, b, w]); sum += w } } for (const b of brush) b[2] /= sum
  for (let q = 0; q < o.count; q++) {
    let x = 3 + r.next() * (n - 7), z = 3 + r.next() * (n - 7), vx = 0, vz = 0, speed = 1, water = 1, load = 0
    for (let step = 0; step < 90; step++) {
      const i = x | 0, j = z | 0, u = x - i, v = z - j, k = j * n + i, a = h[k]!, b = h[k + 1]!, c = h[k + n]!, d = h[k + n + 1]!
      const gx = ((b - a) * (1 - v) + (d - c) * v) / dx, gz = ((c - a) * (1 - u) + (d - b) * u) / dx, y = (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v
      vx = vx * 0.25 - gx * 0.75; vz = vz * 0.25 - gz * 0.75; const l = Math.hypot(vx, vz); if (l < 1e-5) break; vx /= l; vz /= l
      const X = x + vx, Z = z + vz; if (X < 3 || Z < 3 || X > n - 4 || Z > n - 4) break
      const I = X | 0, J = Z | 0, U = X - I, V = Z - J, K = J * n + I, y2 = (h[K]! * (1 - U) + h[K + 1]! * U) * (1 - V) + (h[K + n]! * (1 - U) + h[K + n + 1]! * U) * V, fall = y - y2
      if (y < 0.3) break
      const hold = Math.max(fall / dx, 0.01) * speed * water * 2.2
      if (load > hold || fall < 0) { const p = fall < 0 ? Math.min(-fall, load) : (load - hold) * 0.25; load -= p; for (const [e, f, w] of [[k, 0, (1 - u) * (1 - v)], [k + 1, 0, u * (1 - v)], [k + n, 0, (1 - u) * v], [k + n + 1, 0, u * v]] as const) { void f; const m = p * w * (1 - o.still[e]!); h[e]! += m; put[e]! += m } }
      else { const p = Math.min((hold - load) * dig * o.soft(k, y), fall * 0.8); for (const [e, f, w] of brush) { const c2 = k + f * n + e, m = p * w * (1 - o.still[c2]!); h[c2]! -= m; load += m } }
      speed = Math.sqrt(Math.max(0.05, speed * speed * 0.86 + (fall / dx) * 2.4)); water *= 0.982; x = X; z = Z
    }
  }
  return put
}

/** Loose stones break off steep rock and slide until they lie at 36 degrees. Returns how deep they lie. */
export function scree(h: Float32Array, n: number, dx: number, o: { rounds: number; breakOff: (k: number, slope: number) => number; still: Float32Array; lie?: number }) {
  const N = n * n, loose = new Float32Array(N), lie = (o.lie ?? 0.72) * dx, give = new Float32Array(N), D = [1, n + 1, n, n - 1, -1, -n - 1, -n, -n + 1]
  for (let t = 0; t < o.rounds; t++) {
    give.fill(0)
    for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
      const k = j * n + i, y = h[k]!; if (y < -6 || o.still[k]! > 0.5) continue
      let most = 0, all = 0; for (let d = 0; d < 8; d++) { const s = (y - h[k + D[d]!]!) / FAR[d]!; if (s > most) most = s; if (s > lie) all += s - lie }
      if (all <= 0) continue
      const m = Math.min((most - lie) * 0.22, loose[k]! + o.breakOff(k, most / dx) * (1 - o.still[k]!)); if (m <= 0) continue
      const rock = Math.max(0, m - loose[k]!); loose[k] = Math.max(0, loose[k]! - m); void rock; give[k]! -= m
      for (let d = 0; d < 8; d++) { const s = (y - h[k + D[d]!]!) / FAR[d]!; if (s > lie) give[k + D[d]!]! += (m * (s - lie)) / all }
    }
    for (let k = 0; k < N; k++) { const g = give[k]!; if (g > 0 && o.still[k]! > 0.5) continue; h[k]! += g; if (g > 0) loose[k]! += g }
  }
  return loose
}

/** The same land on a grid of other fineness, smooth between its places (Catmull-Rom). */
export function sampled(a: Float32Array, n: number, from: number, dx: number, m: number, start: number, step: number): Float32Array {
  const out = new Float32Array(m * m), w = (t: number) => [((-t + 2) * t - 1) * t * 0.5, ((3 * t - 5) * t * t + 2) * 0.5, ((-3 * t + 4) * t + 1) * t * 0.5, ((t - 1) * t * t) * 0.5] as const, at = (i: number, j: number) => a[clamp(j, 0, n - 1) * n + clamp(i, 0, n - 1)]!
  const us = Array.from({ length: m }, (_, i) => { const u = (start + i * step - from) / dx, k = Math.floor(u); return [k, w(u - k)] as const })
  for (let j = 0; j < m; j++) { const [J, wz] = us[j]!; for (let i = 0; i < m; i++) { const [I, wx] = us[i]!; let s = 0; for (let b = 0; b < 4; b++) { let r = 0; for (let c = 0; c < 4; c++) r += wx[c]! * at(I + c - 1, J + b - 1); s += r * wz[b]! } out[j * m + i] = s } }
  return out
}
