/**
 * Bakes the coast: npx tsx scripts/coast/pack.ts [--draft]
 * Writes land.bin, kinds.bin, far.bin and far.webp into public/game-assets/real/race. Then run check.ts.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { setPriority } from 'node:os'
import { deflateRawSync } from 'node:zlib'
import path from 'node:path'
import sharp from 'sharp'
import { clamp, fbm, lerp, noise, smooth } from '../../games/engine/math'
import { bedding, BRIDGES, hardAt, HARD, LandKind, PILE, TUNNEL } from '../../games/engine-real/race/strip'
import { along, air, boats, bridge, finder, rimLeft, rimRight, road, seabed, seaside, toShore, toStream, town, wallLeft, wallRight, wish } from './land'
import { blurred, drops, rain, sampled, scree } from './erode'

export const OUT = path.join(import.meta.dirname, '../../public/game-assets/real/race')
const N = 1024, CELL = 3, HALF = 1536, FN = 1024, FCELL = 12, FHALF = 6144
const t0 = performance.now(), say = (s: string) => console.log(`${((performance.now() - t0) / 1000).toFixed(0)} s  ${s}`)
const grid = (n: number, from: number, dx: number, f: (x: number, z: number, k: number) => number) => { const a = new Float32Array(n * n); for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k++) a[k] = f(from + i * dx, from + j * dx, k); return a }

/** Soft and hard beds as a brake for water. */
const cutOf = (x: number, z: number, h: number) => 1.75 - 1.35 * hardAt(bedding(x, h, z))
/** Where the rock stands bare: at the shore, high up, and in patches. */
const bareAt = (x: number, z: number, h: number) => clamp(1.15 - Math.max(0, toShore(x, z)) / 130 + smooth((h - 260) / 330) * 0.8 + 1.4 * Math.max(0, fbm(x / 330, z / 330, 3, 91) - 0.2))
/** Steepest slope that holds, as rise over run: rock stands, soil slides. */
const holdOf = (x: number, z: number, h: number, bare: number) => 0.58 + 0.2 * smooth((x - 700) / 300) + 0.24 * noise(x / 150, z / 150, 92) + 0.12 * noise(x / 37, z / 37, 93) + bare * (0.22 + 1.05 * hardAt(bedding(x, h, z)))

// ---- The large land, 12 km ----

/** Sea and streams never move. */
function pins(n: number, from: number, dx: number) {
  const reach = Math.max(6, dx * 0.75)
  return grid(n, from, dx, (x, z) => { if (toShore(x, z) <= 0) return 0; const s = toStream(x, z); return s.d < reach ? Math.max(0, s.y) : NaN })
}
function large() {
  let h: Float32Array = new Float32Array(0), was = 0
  for (const [n, rounds, blur] of [[256, 110, 420], [512, 45, 330], [1024, 26, 260]] as const) {
    const dx = (FHALF * 2) / n, w = grid(n, -FHALF, dx, wish), pin = pins(n, -FHALF, dx)
    for (let k = 0; k < n; k++) for (const q of [k, (n - 1) * n + k, k * n, k * n + n - 1]) if (pin[q]! !== pin[q]!) pin[q] = w[q]! * 0.7
    const X = (k: number) => -FHALF + (k % n) * dx, Z = (k: number) => -FHALF + ((k / n) | 0) * dx
    h = was ? sampled(h, was, -FHALF, (FHALF * 2) / was, n, -FHALF, dx) : w.map((v, k) => v * 0.6 + 14 * noise(k % n * 0.31, ((k / n) | 0) * 0.31, 3) + 6 * noise(k % n * 0.83, ((k / n) | 0) * 0.83, 4)) as Float32Array
    for (let k = 0; k < n * n; k++) h[k] = pin[k]! === pin[k]! ? pin[k]! : Math.max(0.5, h[k]! + (was ? 9 * noise(X(k) / dx * 0.37, Z(k) / dx * 0.37, 95) : 0))
    const bare = grid(n, -FHALF, dx, (x, z, k) => bareAt(x, z, w[k]!))
    rain(h, n, { dx, wish: w, rise: 0.09, blur, pin, cut: 0.034, brook: dx * dx * 1.5 + 1500, creep: 0.015, rounds, seed: 5, soft: (k, y) => cutOf(X(k), Z(k), y), hold: (k, y) => Math.min(1.1, holdOf(X(k), Z(k), y, bare[k]!)) })
    was = n; say(`large land at ${dx} m`)
  }
  return h
}

// ---- The played land, 3 km ----

function near(big: Float32Array) {
  let h: Float32Array = new Float32Array(0), was = 0, bed: Float32Array = new Float32Array(0)
  for (const [n, rounds, blur] of [[512, 34, 150], [1024, 16, 110]] as const) {
    const dx = (HALF * 2) / n, w = grid(n, -HALF, dx, wish), pin = pins(n, -HALF, dx)
    h = was ? sampled(h, was, -HALF, (HALF * 2) / was, n, -HALF, dx) : sampled(big, FN, -FHALF, FCELL, n, -HALF, dx)
    const X = (k: number) => -HALF + (k % n) * dx, Z = (k: number) => -HALF + ((k / n) | 0) * dx
    if (!was) for (let k = 0; k < n * n; k++) h[k]! += fbm(X(k) / 34, Z(k) / 34, 3, 90) * 5
    const outer = sampled(big, FN, -FHALF, FCELL, n, -HALF, dx)
    for (let k = 0; k < n; k++) for (const q of [k, (n - 1) * n + k, k * n, k * n + n - 1]) if (pin[q]! !== pin[q]!) pin[q] = outer[q]!
    for (let k = 0; k < n * n; k++) h[k] = pin[k]! === pin[k]! ? pin[k]! : Math.max(0.4, h[k]!)
    const bare = grid(n, -HALF, dx, (x, z, k) => bareAt(x, z, w[k]!)), hug = { to: new Float32Array(n * n), how: new Float32Array(n * n) }, find = finder(road)
    for (let k = 0; k < n * n; k++) { const x = X(k), z = Z(k), q = find(x, z, 90), s = q ? q.i * road.step : 0
      if (q && !bridge(s, BRIDGES, 12) && !bridge(s, [TUNNEL], 5)) { hug.to[k] = along(road.y, q.i) - 0.4; hug.how[k] = 0.5 * (1 - smooth((q.d - 9) / (q.side > 0 && seaside(s) > 0 ? 12 : 34 + 26 * noise(x / 70, z / 70, 94)))) ** 2 }
      // Beside a stream lies a floor of gravel, now wide, now narrow.
      const t = toStream(x, z), w = t.half * (0.95 + 0.8 * noise(x / 60, z / 60, 96)); if (t.d < w + 8) { const g = 1 - smooth((t.d - w) / 8); if (g > hug.how[k]!) { hug.how[k] = 0.6 * g; hug.to[k] = Math.max(0.3, t.y + 0.5 + t.d * 0.05) } }
    }
    bed = rain(h, n, { dx, wish: w, rise: 0.1, blur, pin, cut: 0.026, brook: 2200, creep: 0.09, hug, rounds, seed: 9, soft: (k, y) => cutOf(X(k), Z(k), y), hold: (k, y) => holdOf(X(k), Z(k), y, bare[k]!) }).area
    was = n; say(`played land at ${dx} m`)
  }
  return { h, flow: bed }
}

const X = (k: number) => -HALF + (k % N) * CELL, Z = (k: number) => -HALF + ((k / N) | 0) * CELL
const slopeAt = (h: Float32Array, k: number, dx = CELL, n = N) => { const i = k % n, j = (k / n) | 0, a = i ? k - 1 : k, b = i < n - 1 ? k + 1 : k, c = j ? k - n : k, d = j < n - 1 ? k + n : k; return Math.hypot((h[b]! - h[a]!) / ((b - a) * dx), (h[d]! - h[c]!) / (((d - c) / n) * dx)) }
const read = (h: Float32Array, x: number, z: number) => { // The two triangles that are drawn.
  const u = clamp((x + HALF) / CELL, 0, N - 1.001), v = clamp((z + HALF) / CELL, 0, N - 1.001), i = Math.floor(u), j = Math.floor(v), s = u - i, t = v - j, k = j * N + i
  return s > t ? h[k]! + (h[k + 1]! - h[k]!) * s + (h[k + N + 1]! - h[k + 1]!) * t : h[k]! + (h[k + N]! - h[k]!) * t + (h[k + N + 1]! - h[k + N]!) * s
}

/** Hard beds stand out as cliffs and ledges, soft ones lie back as slopes. */
function layers(h: Float32Array) {
  // Rise of the staircase over the pile, with the same mean as the plain slope.
  const M = HARD.length, up = new Float32Array(M + 1); let mean = 0; for (const v of HARD) mean += 0.3 + 1.5 * v; mean /= M
  for (let i = 0; i < M; i++) up[i + 1] = up[i]! + ((0.3 + 1.5 * HARD[i]!) / mean) * (PILE / M)
  const stair = (c: number) => { const w = Math.floor(c / PILE), u = ((c - w * PILE) / PILE) * M, i = Math.floor(u); return w * PILE + lerp(up[i]!, up[i + 1]!, u - i) }
  const wide = blurred(h, N, 4, 1), out = h.slice()
  for (let k = 0; k < N * N; k++) {
    const x = X(k), z = Z(k), y = h[k]!; if (y <= 0.5) continue
    const s = slopeAt(wide, k), w = smooth((s - 0.32) / 0.5) * smooth((y - 1) / 8) * clamp(0.4 + 0.85 * noise(x / 170, z / 170, 33) + 0.35 * noise(x / 45, z / 45, 34)); 
    const c = bedding(x + 5 * noise(x / 19, z / 19, 35), y, z + 5 * noise(x / 19, z / 19, 36)) + 1.6 * noise(x / 13, z / 13, 37); out[k] = Math.max(0.5, y + clamp(stair(c) - c, -5.5, 5.5) * w) + (fbm(x / 52, z / 52, 3, 38) * 3.4 + noise(x / 14, z / 14, 39) * 0.5) * smooth((y - 3) / 12)
  }
  return out
}

/** Lays the land against the road. Returns 1 for everything that later water may not touch. */
function fit(h: Float32Array) {
  const n = road.n, ds = road.step, find = finder(road), D = new Float32Array(N * N).fill(1e9), S = new Float32Array(N * N), SIDE = new Int8Array(N * N)
  for (let k = 0; k < N * N; k++) { const q = find(X(k), Z(k), 170); if (q) { D[k] = q.d; S[k] = q.i; SIDE[k] = q.side } }
  // Streams lie in valleys, not in slots. Only near the bridges the sides stay steep.
  for (let k = 0; k < N * N; k++) {
    const x = X(k), z = Z(k), t = toStream(x, z); if (h[k]! <= 0.5 || t.d > 260) continue
    const e = Math.max(0, t.d - t.half * (0.8 + 0.6 * noise(x / 60, z / 60, 96))), g = lerp(1.1, 0.4 + 0.3 * noise(x / 95, z / 95, 97) + 0.1 * noise(x / 21, z / 21, 98), smooth((D[k]! - 70) / 110)), cap = Math.max(0.4, t.y) + 1.2 + e * g + Math.max(0, e - 60) * 0.7, over = h[k]! - cap
    if (over > -5) h[k] = over > 5 ? cap : h[k]! - (over + 5) ** 2 / 20
  }
  const open = (s: number) => bridge(s, BRIDGES, 1), under = (s: number) => bridge(s, [TUNNEL]), stream = grid(N, -HALF, CELL, (x, z) => { const t = toStream(x, z); return t.d - t.half })
  // One smooth lift of the whole neighbourhood, so that gullies and ribs keep their shape beside the road.
  const lift = new Float32Array(N * N), kind = new Uint8Array(N * N)
  for (let k = 0; k < N * N; k++) { const s = S[k]! * ds; if (h[k]! <= 0.01 || stream[k]! < 0) kind[k] = 1; else if (D[k]! < 11 && !open(s) && !under(s)) { kind[k] = 1; lift[k] = along(road.y, S[k]!) - 0.35 - h[k]! } }
  for (let r = 64; r >= 1; r >>= 1) { // Coarse steps first.
    for (let t = 0; t < 26; t++) for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i; if (kind[k] || D[k]! > 169) continue
      lift[k] = (lift[Math.max(0, i - r) + j * N]! + lift[Math.min(N - 1, i + r) + j * N]! + lift[i + Math.max(0, j - r) * N]! + lift[i + Math.min(N - 1, j + r) * N]!) / (4 + (r * CELL / 75) ** 2)
    }
  }
  let most = 0; for (let k = 0; k < N * N; k++) if (kind[k] && D[k]! < 11) most = Math.max(most, Math.abs(lift[k]!)); say(`land moved to the road by up to ${most.toFixed(1)} m`)
  for (let k = 0; k < N * N; k++) if (h[k]! > 0.01) h[k] = Math.max(0.3, h[k]! + lift[k]! * smooth((169 - D[k]!) / 50))
  // Walls beside the road, and air on the side of the sea.
  for (let k = 0; k < N * N; k++) {
    if (D[k]! > 150) continue; const i = S[k]!, s = i * ds, x = X(k), z = Z(k), left = SIDE[k]! > 0, rim = left ? rimLeft(s) : rimRight(s), e = D[k]! - rim, y = along(road.y, i), w = left ? wallLeft(s) : wallRight(s); if (open(s) || under(s) || e < 0) continue
    if (w > 0.5) { const top = w * (1 + 0.16 * noise(s / 17, left ? 5 : 0, 81)), back = left ? Math.max(0, e - 17) * 0.9 : Math.max(0, e - 30) * (0.5 + 0.3 * noise(x / 60, z / 60, 82)) - clamp(e - 11, 0, 19) * Math.max(0, 0.34 + 0.5 * noise(x / 31, z / 31, 82)), step = smooth((e - 4) / 5.5), want = y - 0.2 + top * step - back; if (left) { if (e < 40) h[k] = lerp(h[k]!, Math.max(want, 0.3), smooth((40 - e) / 14)) } else { h[k] = Math.max(h[k]!, want); if (e < 11) h[k] = Math.min(h[k]!, y - 0.2 + top * step + 0.5 + Math.max(0, e - 9)) } }
    else if (left && seaside(s) > 0) { const g = 0.55 + 0.5 * smooth(0.5 + noise(x / 38, z / 38, 83)) + 0.35 * noise(x / 13, z / 13, 84), cap = y - 0.5 - Math.max(0, e - 4) * g; if (h[k]! > cap) h[k] = lerp(h[k]!, Math.max(cap, 0.3), seaside(s) * smooth((85 - e) / 30)) }
    else { const g = 0.42 + 0.26 * noise(x / 33, z / 33, 85), hi = y + 0.4 + Math.max(0, e) * g, lo = y - 0.8 - Math.max(0, e) * g; if (e < 70) h[k] = lerp(h[k]!, clamp(h[k]!, lo, hi), smooth((70 - e) / 40)) }
  }
  // Ground above the tunnel, and its two faces.
  for (let k = 0; k < N * N; k++) { const s = S[k]! * ds; if (D[k]! > 60 || s < TUNNEL[0] - 4 || s > TUNNEL[1] + 4) continue; const in_ = Math.min(s - TUNNEL[0], TUNNEL[1] - s), y = along(road.y, S[k]!), need = y + lerp(10.6, 13, smooth(in_ / 25)) * smooth((in_ + 1) / 5); const w = 1 - smooth((D[k]! - 16) / 40); if (h[k]! < need && w > 0) h[k] = lerp(h[k]!, need, w) }
  return { D, S, SIDE, open, under, stream }
}
type Fit = ReturnType<typeof fit>

/** The strip lies in the land: along both rims one even line, below it a bed 1.5 m deep. */
function cutIn(h: Float32Array, f: Fit) {
  const n = road.n, ds = road.step, rims: Float32Array[] = [], place = (i: number, side: number, d: number) => { const j = (i + 1) % n, ex = road.x[j]! - road.x[i]!, ez = road.z[j]! - road.z[i]!, l = Math.hypot(ex, ez); return [road.x[i]! + (ez / l) * d * side, road.z[i]! - (ex / l) * d * side] as const }
  for (const side of [1, -1]) {
    let a = new Float32Array(n)
    for (let i = 0; i < n; i++) { const s = i * ds, r = side > 0 ? rimLeft(s) : rimRight(s), w = side > 0 ? wallLeft(s) : wallRight(s), y = road.y[i]!, [x, z] = place(i, side, r + 1), free = (r - 6.5) * 0.24; a[i] = w > 0.5 ? y - 0.15 : clamp(read(h, x, z), y - 0.45 - free, y - 0.1 + free * 0.9) }
    for (let t = 0; t < 420; t++) { const b = a.slice(); for (let i = 0; i < n; i++) a[i] = b[i]! * 0.5 + (b[(i + 1) % n]! + b[(i + n - 1) % n]!) * 0.25 }
    rims.push(a)
  }
  for (let k = 0; k < N * N; k++) {
    if (f.D[k]! > 75) continue; const i = f.S[k]!, s = i * ds; if (f.open(s) || f.under(s)) continue
    const left = f.SIDE[k]! > 0, rim = left ? rimLeft(s) : rimRight(s), e = f.D[k]! - rim, yr = along(left ? rims[0]! : rims[1]!, i), y = along(road.y, i), wall = (left ? wallLeft(s) : wallRight(s)) > 0.5
    if (e > -4.4) { const hold = 4.4, tilt = (yr - y) * clamp(e / (rim - 6), -1, 0.4) * smooth((rim - 9) / 4), w = wall ? 1 - smooth((e - hold) / 1.2) : 1 - smooth((e - hold) / (left && (s < 470 || s > 6335) ? 3 : 22)) /* quay */; if (w > 0) h[k] = lerp(h[k]!, yr + tilt, e < hold ? 1 : w) }
    else h[k] = lerp(y, yr, clamp((f.D[k]! - 6) / (rim - 6))) - 1.6 * smooth((-4.4 - e) / 1.1 + 0.3)
  }
  return rims
}

// ---- What covers the ground ----

function cover(h: Float32Array, f: Fit, flow: Float32Array, loose: Float32Array) {
  const kinds = new Uint8Array(N * N), soil = new Uint8Array(N * N), strip = new Uint8Array(N * N), slope = new Float32Array(N * N), ds = road.step
  for (let k = 0; k < N * N; k++) slope[k] = slopeAt(h, k)
  const mean = blurred(h, N, 3), wide = blurred(h, N, 12), steep = blurred(slope.map((s) => smooth((s - 0.75) / 0.35)) as Float32Array, N, 2)
  for (let k = 0; k < N * N; k++) {
    const x = X(k), z = Z(k), y = h[k]!, s = f.S[k]! * ds, d = f.D[k]!, left = f.SIDE[k]! > 0, sl = slope[k]!, hollow = clamp((mean[k]! - y) / 1.6 + (wide[k]! - y) / 14, -1, 1), wet = clamp(Math.log2(flow[k]! / 2000) / 8), rough = noise(x / 24, z / 24, 101) * 0.6 + noise(x / 9, z / 9, 102) * 0.4
    // Soil lies deep in hollows and on level ground and thins out toward every edge.
    const deep = clamp(1.05 - smooth((sl - 0.42) / 0.85) * 0.95 - steep[k]! * 0.55 + hollow * 0.42 + wet * 0.35 + rough * 0.3 + fbm(x / 120, z / 120, 2, 104) * 0.35 - 0.35 * smooth((9 - toShoreFast(x, z)) / 9)); soil[k] = Math.round(255 * deep)
    let c: number = LandKind.meadow; const tree = fbm(x / 210, z / 210, 3, 103) + rough * 0.28 + hollow * 0.45 + wet * 0.5 + (y > 330 ? -(y - 330) / 160 : 0) - sl * 0.25
    const pines = d < 170 ? smooth((s - 1940) / 60) * smooth((2740 - s) / 50) : 0, moor = d < 170 ? smooth((s - 3300) / 60) * smooth((4030 - s) / 60) : 0
    if (tree + pines * 1.1 - moor * 1.4 > 0.2) c = LandKind.wood
    if (d < 170 && s > 4170 && s < 4960 && sl < 0.8 && deep > 0.3) c = LandKind.terrace
    if (((d < 62 + 30 * rough && s > 2760 && s < 3260) || town(x, z) > 0.75) && sl < 0.45) c = LandKind.town
    if (deep < 0.24) c = LandKind.rock
    if (loose[k]! > 0.5 && sl > 0.4 && sl < 1.05) c = LandKind.scree
    if (y < 2.6 && y > -8 && sl < 0.34 && c !== LandKind.town) c = LandKind.sand
    kinds[k] = c
    // Signed metres to the rim of the strip, 8 a metre, 128 is the rim, more is inside. Bridges and the tunnel have none.
    const rim = d > 60 || f.open(s) || f.under(s) ? -99 : (left ? rimLeft(s) : rimRight(s)) - d; strip[k] = Math.round(clamp(128 + rim * 8, 0, 255))
  }
  return { kinds, soil, strip }
}
const SH = new Float32Array(N * N), toShoreFast = (x: number, z: number) => Math.abs(SH[clamp(Math.round((z + HALF) / CELL), 0, N - 1) * N + clamp(Math.round((x + HALF) / CELL), 0, N - 1)]!)

// ---- Files ----

/** Differences to the neighbours, low and high bytes apart, then deflate. Read again by unpackHeights in race/coast.ts. */
export function packHeights(a: Int16Array, n: number): Buffer {
  const b = Buffer.alloc(a.length * 2)
  for (let k = 0; k < a.length; k++) { const i = k % n, l = i ? a[k - 1]! : 0, u = k >= n ? a[k - n]! : 0, p = i && k >= n ? l + u - a[k - n - 1]! : i ? l : u, d = ((a[k]! - p) << 16) >> 16, z = ((d << 1) ^ (d >> 15)) & 0xffff; b[k] = z & 255; b[k + a.length] = z >> 8 }
  return deflateRawSync(b, { level: 9 })
}
function packBytes(planes: Uint8Array[], n: number): Buffer {
  const b = Buffer.alloc(planes.length * n * n); planes.forEach((a, p) => { for (let k = 0; k < n * n; k++) b[p * n * n + k] = (a[k]! - (k % n ? a[k - 1]! : 0)) & 255 }); return deflateRawSync(b, { level: 9 })
}

async function far(big: Float32Array, h: Float32Array) {
  // The played land lies in the large one, joined over 300 m.
  const inner = sampled(h, N, -HALF, CELL, 256, -HALF, FCELL), from = (FHALF - HALF) / FCELL, sea = grid(FN, -FHALF, FCELL, toShore)
  for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) { const e = Math.min(i, j, 255 - i, 255 - j) * FCELL, k = (j + from) * FN + i + from; big[k] = lerp(big[k]!, inner[j * 256 + i]!, smooth((e + 12) / 200)) }
  for (let k = 0; k < FN * FN; k++) if (sea[k]! <= 0) big[k] = Math.min(big[k]!, Math.max(-30, -2 + sea[k]! * 0.14))
  const M = 256, soft = blurred(big, FN, 1, 1), heights = new Int16Array(M * M); for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) { const k = (j * 4) * FN + i * 4; heights[j * M + i] = Math.round((big[k]! * 0.5 + soft[k]! * 0.5) / 0.05) }
  // Three grey pictures under each other: lie east-west, lie north-south, and how much of the ground is bare rock.
  const px = Buffer.alloc(FN * FN * 3 * 3), wide = blurred(big, FN, 5), hollow = blurred(big, FN, 2)
  for (let k = 0; k < FN * FN; k++) {
    const i = k % FN, j = (k / FN) | 0, gx = (big[j * FN + Math.min(FN - 1, i + 1)]! - big[j * FN + Math.max(0, i - 1)]!) / (2 * FCELL), gz = (big[Math.min(FN - 1, j + 1) * FN + i]! - big[Math.max(0, j - 1) * FN + i]!) / (2 * FCELL), l = 1 / Math.hypot(gx, 1, gz), s = Math.hypot(gx, gz), x = -FHALF + i * FCELL, z = -FHALF + j * FCELL
    const bare = clamp(smooth((s - 0.45) / 0.7) * 0.75 + smooth((big[k]! - 480) / 420) * 0.5 - clamp((wide[k]! - big[k]!) / 45, -0.35, 0.4) - clamp((hollow[k]! - big[k]!) / 14, -0.2, 0.3) + fbm(x / 160, z / 160, 3, 111) * 0.28 + 0.12)
    for (const [p, v] of [[0, -gx * l * 0.5 + 0.5], [1, -gz * l * 0.5 + 0.5], [2, bare]] as const) { const o = (p * FN * FN + k) * 3, b = Math.round(clamp(v) * 255); px[o] = px[o + 1] = px[o + 2] = b }
  }
  const webp = await sharp(px, { raw: { width: FN, height: FN * 3, channels: 3 } }).webp({ quality: 78, effort: 6 }).toBuffer()
  return { heights, M, webp }
}

export async function bake() {
  const big = large(), { h: raw, flow } = near(big); let h = layers(raw as Float32Array); say('rock layers')
  for (let k = 0; k < N * N; k++) SH[k] = toShore(X(k), Z(k))
  const f = fit(h), still = new Float32Array(N * N)
  for (let k = 0; k < N * N; k++) { const s = f.S[k]! * road.step, rim = f.SIDE[k]! > 0 ? rimLeft(s) : rimRight(s); const walled = (f.SIDE[k]! > 0 ? wallLeft(s) : wallRight(s)) > 0.5; still[k] = SH[k]! <= 0 ? 1 : Math.max(1 - smooth((f.D[k]! - rim - (walled ? 24 : 4)) / 22), (bridge(s, [TUNNEL], 8) ? 1 - smooth((f.D[k]! - 12) / 25) : 0), 1 - smooth((Math.min(k % N, (k / N) | 0, N - 1 - (k % N), N - 1 - ((k / N) | 0)) - 2) / 14)) }
  const rough = (k: number, y: number) => 0.35 + 0.9 * (1 - hardAt(bedding(X(k), y, Z(k))))
  drops(h, N, CELL, { count: 260_000, seed: 21, still, soft: rough, dig: 0.22 }); say('250,000 drops of water')
  const loose = scree(h, N, CELL, { rounds: 46, still, breakOff: (k, s) => (s > 1.15 ? 0.05 * (1.3 - hardAt(bedding(X(k), h[k]!, Z(k)))) : s > 0.95 ? 0.02 : 0) }); say('loose stones')
  drops(h, N, CELL, { count: 90_000, seed: 22, still, soft: rough, dig: 0.12 })
  for (let k = 0; k < N * N; k++) if (SH[k]! <= 0) h[k] = seabed(X(k), Z(k), SH[k]!); else h[k] = Math.max(h[k]!, 0.35)
  // Streams reach the sea below its surface.
  for (let k = 0; k < N * N; k++) { const t = toStream(X(k), Z(k)); if (t.y < 1 && t.d < 26) h[k] = Math.min(h[k]!, lerp(t.y, h[k]!, smooth((t.d - 5) / 18))) }
  // No room for the planes, no depth for the boats: move the ground, not the course.
  const plane = finder(air), boat = finder(boats)
  for (let k = 0; k < N * N; k++) { const q = plane(X(k), Z(k), 60); if (q) { const cap = along(air.y, q.i) - 24 + Math.max(0, q.d - 26) * 0.85; if (h[k]! > cap) h[k] = cap } const b = boat(X(k), Z(k), 60); if (b) h[k] = Math.min(h[k]!, lerp(-9, h[k]!, smooth((b.d - 26) / 34))) }
  cutIn(h, f); say('road cut in')
  const c = cover(h, f, flow, loose), q = new Int16Array(N * N); for (let k = 0; k < N * N; k++) q[k] = Math.round(h[k]! / 0.02)
  const fa = await far(big, h); mkdirSync(OUT, { recursive: true })
  const files: [string, Buffer][] = [['land.bin', packHeights(q, N)], ['kinds.bin', packBytes([c.kinds, c.soil, c.strip], N)], ['far.bin', packHeights(fa.heights, fa.M)], ['far.webp', fa.webp]]
  for (const [name, b] of files) { writeFileSync(path.join(OUT, name), b); say(`${name} ${(b.length / 1024).toFixed(0)} KB`) }
}
if (process.argv[1] && import.meta.filename === path.resolve(process.argv[1])) { setPriority(15); await bake() }
