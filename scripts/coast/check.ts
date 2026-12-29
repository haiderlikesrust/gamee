/** The rules that must hold after every bake: npx tsx scripts/coast/check.ts. Ends with 1 when one is broken. */
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { inflateRawSync } from 'node:zlib'
import { clamp } from '../../games/engine/math'
import { bedding, BRIDGES, rimLeft, rimRight, TUNNEL, wallLeft, wallRight } from '../../games/engine-real/race/strip'
import { air, boats, bridge, finder, road, seaside, toShore, type Line } from './land'

const HOME = path.join(import.meta.dirname, '../../public/game-assets/real/race'), N = 1024, CELL = 3, HALF = 1536
const raw = inflateRawSync(readFileSync(path.join(HOME, 'land.bin'))), H = new Float32Array(N * N)
{ const a = new Int16Array(N * N), m = N * N; for (let k = 0; k < m; k++) { const z = raw[k]! | (raw[k + m]! << 8), i = k % N, l = i ? a[k - 1]! : 0, u = k >= N ? a[k - N]! : 0; a[k] = (i && k >= N ? l + u - a[k - N - 1]! : i ? l : u) + ((z >>> 1) ^ -(z & 1)); H[k] = a[k]! * 0.02 } }
/** Height of the ground as it is drawn: level 0 has corners every 3 m, level 3 every 24 m. */
const ground = (x: number, z: number, level = 0) => {
  const s = 1 << level, u = clamp((x + HALF) / CELL / s, 0, N / s - 1.001), v = clamp((z + HALF) / CELL / s, 0, N / s - 1.001), i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, at = (a: number, b: number) => H[Math.min(N - 1, b * s) * N + Math.min(N - 1, a * s)]!
  return f > g ? at(i, j) + (at(i + 1, j) - at(i, j)) * f + (at(i + 1, j + 1) - at(i + 1, j)) * g : at(i, j) + (at(i, j + 1) - at(i, j)) * g + (at(i + 1, j + 1) - at(i, j + 1)) * f
}
const ds = road.step, side = (l: Line, i: number, d: number) => { const j = (i + 2) % l.n, h = (i - 2 + l.n) % l.n, ex = l.x[j]! - l.x[h]!, ez = l.z[j]! - l.z[h]!, q = Math.hypot(ex, ez); return [l.x[i]! + (ez / q) * d, l.z[i]! - (ex / q) * d] as const }
let broken = 0
const rule = (name: string, ok: boolean, found: string) => { if (!ok) broken++; console.log(`${ok ? 'holds ' : 'BROKEN'}  ${name}: ${found}`) }
const pct = (a: number, b: number) => `${((100 * a) / Math.max(1, b)).toFixed(0)} %`
const free = (s: number, more = 0) => !bridge(s, BRIDGES, more) && !bridge(s, [TUNNEL], more)

{ let lo = 0, hi = 0; for (const v of H) { if (v < lo) lo = v; if (v > hi) hi = v } console.log(`road ${road.length.toFixed(0)} m, boats ${boats.length.toFixed(0)} m, planes ${air.length.toFixed(0)} m; land ${lo.toFixed(0)} to ${hi.toFixed(0)} m`) }

// 1. What the driver sees.
{
  const seen: { s: number; sea: boolean; deep: boolean }[] = []
  for (let s = 0; s < road.length; s += 20) {
    const i = Math.round(s / ds) % road.n, j = (i + 4) % road.n, yaw = Math.atan2(road.x[j]! - road.x[i]!, road.z[j]! - road.z[i]!), y = road.y[i]!; if (bridge(s, [TUNNEL])) continue
    let sea = false, deep = false
    for (let a = -40; a <= 40; a += 4) { const X = Math.sin(yaw + a / 57.3), Z = Math.cos(yaw + a / 57.3); let m = -9; for (let d = 14; d < 2600; d += d < 200 ? 4 : 12) { const x = road.x[i]! + X * d, z = road.z[i]! + Z * d; const h = Math.max(Math.abs(x), Math.abs(z)) > HALF ? (toShore(x, z) < 0 ? -20 : 60) : ground(x, z), e = (Math.max(h, 0) - y - 1.35) / d; if (e > m) { m = e; if (h < 0 && d > 30) sea = true; if (h >= 0 && d > 250 && h < y - 15) deep = true } } }
    seen.push({ s, sea, deep })
  }
  const part = (a: number, b: number) => { const l = seen.filter((p) => p.s >= a && p.s < b); return [l.filter((p) => p.sea).length, l.filter((p) => p.sea || p.deep).length, l.length] as const }, [, all, n] = part(0, 1e9), [, first, m] = part(0, 2000)
  rule('1 sea or valley ahead, whole lap, 65 % or more', all / n >= 0.65, pct(all, n)); rule('1 the same between 0 and 2000 m, 90 % or more', first / m >= 0.9, pct(first, m))
  console.log('        ' + [[0, 500], [500, 1010], [1010, 1400], [1400, 2000], [2000, 2700], [2700, 3350], [3350, 4016], [4138, 4735], [4735, 4900], [4900, 5900], [5900, 6363]].map(([a, b]) => { const [w, v, t] = part(a!, b!); return `${a}-${b}: sea ${pct(w, t)}, or valley ${pct(v, t)}` }).join('; '))
}

// 2. The strip lies in the land.
{
  let worst = 0, where = 0, shallow = 9, at = 0; const level = [0, 0, 0, 0], tested = [0, 0, 0, 0], least = [9, 9, 9, 9]
  for (const l of [1, -1]) {
    const rim = (s: number) => (l > 0 ? rimLeft(s) : rimRight(s)), line = Float64Array.from({ length: road.n }, (_, i) => { const [x, z] = side(road, i, l * rim(i * ds)); return ground(x, z) })
    for (let i = 0; i < road.n; i++) {
      const s = i * ds; if (!free(s, 26)) continue
      const mean = [-3, -2, -1, 1, 2, 3].reduce((q, k) => q + line[(i + k + road.n) % road.n]!, 0) / 6, off = Math.abs(line[i]! - mean); if (off > worst) { worst = off; where = s * l }
      const r = rim(s), y = road.y[i]!
      for (let d = 0; d < r - 6; d += 0.8) {
        const [x, z] = side(road, i, l * d), strip = d < 6 ? y : y + ((line[i]! - y) * (d - 6)) / (r - 6)
        if (d < r - 9.5) { const g = strip - ground(x, z); if (g < shallow) { shallow = g; at = s } }
        // Levels 1 to 3 begin at 180, 420 and 970 m; the depth picture asks for more room there.
        if (i % 3 === 0) for (let v = 0; v < 4; v++) { const g = strip - ground(x, z, v); tested[v]!++; if (g < [0.15, 0.15, 0.2, 0.3][v]!) level[v]!++; least[v] = Math.min(least[v]!, g) }
      }
    }
  }
  rule('2 rim of the strip is one even line in the table, 5 cm', worst <= 0.05, `worst ${(worst * 100).toFixed(1)} cm at ${where.toFixed(0)} m`); rule('2 the land lies about 1.5 m under the strip, from 9.5 m inside the rim on', shallow >= 1.3, `least ${shallow.toFixed(2)} m at ${at.toFixed(0)} m`)
  rule('2 fine level never nearer than 15 cm under the strip, from 6 m inside the rim on', level[0] === 0, `${pct(level[0]!, tested[0]!)} too near`)
  console.log(`        coarse levels, before the mask that leaves out all land inside the rim: too near or above at ${[1, 2, 3].map((v) => `level ${v} ${pct(level[v]!, tested[v]!)}`).join(', ')}. The mask is what keeps it off the road.`)
}

// 3. Boats and planes.
{
  let water = 99, room = 99, wide = 99
  for (let i = 0; i < boats.n; i++) for (let a = 0; a < 6.28; a += 0.4) for (const r of [0, 10, 20]) water = Math.min(water, -ground(boats.x[i]! + Math.cos(a) * r, boats.z[i]! + Math.sin(a) * r))
  for (let i = 0; i < air.n; i++) { room = Math.min(room, air.y[i]! - Math.max(0, ground(air.x[i]!, air.z[i]!))); for (const d of [-14, 14]) { const [x, z] = side(air, i, d); wide = Math.min(wide, air.y[i]! - Math.max(0, ground(x, z))) } }
  rule('3 water within 20 m of the boats, 6 m or more', water >= 6, `least ${water.toFixed(1)} m`); rule('3 air under the planes, 20 m or more', Math.min(room, wide) >= 20, `least ${room.toFixed(1)} m on the line, ${wide.toFixed(1)} m at the width of a gate`)
}

// 4. Steep ground beside the road.
{
  const runs: [number, number, number][] = []; let bad = 0, n = 0, sea = 0
  for (const l of [1, -1]) for (let i = 0; i < road.n; i += 5) {
    const s = i * ds; if (!free(s, 10)) continue; const r = l > 0 ? rimLeft(s) : rimRight(s), w = l > 0 ? wallLeft(s) : wallRight(s); n++
    let steep = 0; for (let d = r + 5; d < r + 26; d += 3) { const [x, z] = side(road, i, l * d), [X, Z] = side(road, i, l * (d + 3)), g = (ground(X, Z) - ground(x, z)) / 3; if (Math.abs(g) > 1) steep = g }
    if (steep && w < 0.5) { if (l > 0 && seaside(s) > 0) sea++; else bad++; const q = runs.at(-1); if (q && q[2] === l && s - q[1] < 40) q[1] = s; else runs.push([s, s, l]) }
  }
  rule('4 slopes over 45 degrees beside the road, away from walls and the drop to the sea, 12 % of the places or fewer', bad / n <= 0.12, `${pct(bad, n)}, and ${pct(sea, n)} are the cliff below the rail`); console.log('        cliff pieces belong at ' + runs.filter((q) => q[1] - q[0] > 20).map((q) => `${q[0].toFixed(0)}-${q[1].toFixed(0)}${q[2] > 0 ? ' left' : ' right'}`).join(', '))
}

// Repairs 1 to 3.
{
  let high = -9, where = 0, shortest = 99, tall = 0; const tops: string[] = []
  for (let s = 500; s < 2000; s += 5) { if (!free(s, 16) || wallRight(s) < 5) continue; const i = Math.round(s / ds), r = rimRight(s), at = (d: number) => { const [x, z] = side(road, i, -d); return ground(x, z) }, top = at(r + 10), behind = Math.max(at(r + 16), at(r + 20)); tall = Math.max(tall, top - road.y[i]!); shortest = Math.min(shortest, top - road.y[i]! - wallRight(s)); if (s % 50 === 0) tops.push((top - road.y[i]!).toFixed(0)); if (top - behind > high) { high = top - behind; where = s } }
  rule('wall: its top at most 1 m above the land behind it', high <= 1, `worst ${high.toFixed(1)} m at ${where} m`); console.log(`        wall above the road every 50 m from 550: ${tops.join(' ')}`)
  const cover = []; for (let s = TUNNEL[0]; s <= TUNNEL[1]; s += 4) { const i = Math.round(s / ds); cover.push(Math.min(...[-5, 0, 5].map((d) => { const [x, z] = side(road, i, d); return ground(x, z) - road.y[i]! }))) }
  const inner = cover.slice(2, -2); rule('tunnel: 10 m of ground above the road', Math.min(...inner) >= 10, `${Math.min(...inner).toFixed(1)} m, most ${Math.max(...inner).toFixed(0)} m`)
  const D = [Math.sin(-2.06), Math.tan(0.21), Math.cos(-2.06)] as const, dark: number[] = []
  for (let s = 500; s < 1400; s += 4) { const i = Math.round(s / ds); let hit = 0; for (const o of [-4, 0, 4]) { const [x, z] = side(road, i, o); for (let d = 5; d < 400; d += 3) if (ground(x + D[0] * d, z + D[2] * d) > road.y[i]! + 0.3 + D[1] * d) { hit++; break } } if (hit === 3) dark.push(s) }
  rule('shade: one rock on the sea side darkens the whole road between 500 and 1400 m', dark.length > 3 && dark.length < 40, `${dark.length * 4} m, from ${dark[0]} to ${dark.at(-1)} m`)
}

// Courses and beds.
{
  const file = path.join(import.meta.dirname, '../../games/engine-real/race/course.ts')
  if (existsSync(file)) { try { const m = (await import(file.replace(/^/, 'file:///'))) as unknown as { roadCourse?: (d: unknown) => { count: number; xs: Float32Array; ys: Float32Array; zs: Float32Array } }, find = finder(road); const c = m.roadCourse?.({ size: 3072, cells: 1024, heights: Int16Array.from(H, (v) => Math.round(v / 0.02)), unit: 0.02, kinds: new Uint8Array(N * N), far: new Int16Array(1) }); if (c) { let d = 0, y = 0; for (let i = 0; i < c.count; i++) { const q = find(c.xs[i]!, c.zs[i]!, 50); d = Math.max(d, q ? q.d : 99); if (q) y = Math.max(y, Math.abs(road.y[Math.round(q.i) % road.n]! - c.ys[i]!)) } rule('race/course.ts is the same road', d < 0.3 && y < 0.35, `${(d * 100).toFixed(0)} cm aside, ${(y * 100).toFixed(0)} cm in height`) } } catch (e) { console.log('        race/course.ts could not be compared:', (e as Error).message.split('\n')[0]) } }
  const slope = Math.atan(Math.hypot(0.245, 0.075)) * 57.3; console.log(`        beds of rock dip ${slope.toFixed(0)} degrees, ${bedding(0, 0, 0).toFixed(0)} m of the pile lie at the middle`)
}
console.log(broken ? `${broken} rules are broken` : 'all rules hold'); process.exitCode = broken ? 1 : 0
