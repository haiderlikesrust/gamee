// Small pictures of the wheels, painted in code: the tread of a tyre and the fibres of a brake disc.
// No Node and no DOM, so that the workshop (assets-source/hero) and the game use the same ones.

export type Picture = { width: number; height: number; data: Uint8ClampedArray }
const PI = Math.PI, clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v)), lerp = (a: number, b: number, k: number) => a + (b - a) * k, ease = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t) }
const hash = (x: number, y: number) => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296 }
/** Heights in metres to a normal picture. rgb = normal (u to the right, v upwards, for three's flipY = false: row 0 is v = 0), a = darkness of the cuts (1 = open). `w`, `h` = size in metres. */
function normals(width: number, height: number, w: number, hgt: number, f: (u: number, v: number, x: number, y: number) => [number, number]): Picture {
  const z = new Float32Array(width * height), dark = new Float32Array(width * height), data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const q = f((x + 0.5) / width, (y + 0.5) / height, x, y); z[y * width + x] = q[0]; dark[y * width + x] = q[1] }
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x, dx = (z[y * width + (x + 1) % width]! - z[y * width + (x + width - 1) % width]!) / (2 * w / width), dy = (z[Math.min(height - 1, y + 1) * width + x]! - z[Math.max(0, y - 1) * width + x]!) / (2 * hgt / height), l = Math.hypot(dx, dy, 1)
    data[i * 4] = 127.5 - dx / l * 127.5; data[i * 4 + 1] = 127.5 - dy / l * 127.5; data[i * 4 + 2] = 127.5 + 127.5 / l; data[i * 4 + 3] = 255 * dark[i]!
  }
  return { width, height, data }
}
/** One pitch of the tread (1/36 of the way round) across the whole tyre. Repeats in u. No letters anywhere. */
export function treadMap(width = 128, height = 1024): Picture {
  const cut = (d: number, half: number, soft: number) => 1 - ease(half, half + soft, Math.abs(d)), wrap = (d: number) => d - Math.round(d) // distance in pitches
  return normals(width, height, 0.0628, 0.46, (u, v, x, y) => {
    const s = (v - 0.5) / 0.24, a = Math.abs(s); let deep = 0, z = 0 // s = -1..1 over the flat tread
    if (a < 1.36) {
      const off = s < 0 ? 0.37 : 0
      // shoulder: a wide slot from the outer rib over the edge down to the wall, bent forward
      if (a > 0.66) deep = Math.max(deep, cut(wrap(u - 0.25 - off - 0.55 * (a - 0.66) ** 1.4), 0.036, 0.016) * ease(0.66, 0.72, a) * (1 - ease(1.25, 1.33, a)))
      // a thin cut beside it
      if (a > 0.60 && a < 1.05) deep = Math.max(deep, 0.6 * cut(wrap(u - 0.72 - off - 0.40 * (a - 0.6)), 0.010, 0.012) * ease(0.60, 0.64, a) * (1 - ease(0.99, 1.05, a)))
      // middle ribs: slanted cuts that end inside the rib
      if (a > 0.05 && a < 0.47) deep = Math.max(deep, 0.8 * cut(wrap(u - 0.1 - off - 1.25 * (a - 0.05)), 0.016, 0.014) * ease(0.07, 0.10, a) * (1 - ease(0.34, 0.39, a)))
    }
    let groove = 0; for (const c of [-0.52, 0, 0.52]) groove = Math.max(groove, cut(s - c, 0.036, 0.016))
    z = -0.0036 * deep - 0.0030 * groove; deep = Math.max(deep, groove)
    // the walls: a step below the shoulder, thin rings, a band of fine ribs, a bead line at the rim
    const w = v > 0.5 ? v : 1 - v, line = (at: number, half: number, h: number) => h * cut(w - at, half, 0.0014)
    z += line(0.824, 0.0016, -0.0014) + line(0.850, 0.0011, 0.0007) + line(0.866, 0.0011, 0.0007) + line(0.940, 0.0013, -0.0009) + line(0.974, 0.0014, -0.0009)
    if (w > 0.8285 && w < 0.846) z += 0.0004 * (0.5 + 0.5 * Math.cos(u * PI * 2 * 10))
    z += (hash(x, y) - 0.5) * (a < 1.1 ? 0.00007 : 0.000035)
    // the wall is a little darker than what stands out of it: ribs, rings, guard
    const raised = Math.max(cut(w - 0.850, 0.0011, 0.0014), cut(w - 0.866, 0.0011, 0.0014), ease(0.944, 0.948, w) * (1 - ease(0.962, 0.966, w)))
    return [z, 1 - 0.85 * deep - (w > 0.81 ? 0.3 - 0.3 * raised + 0.35 * Math.max(cut(w - 0.824, 0.0016, 0.0014), cut(w - 0.940, 0.0013, 0.0014), cut(w - 0.974, 0.0014, 0.0014)) : 0)]
  })
}
/** Carbon ceramic: short fibres in all directions as brightness and roughness (grey, 1 = as the material). Lay it flat over the disc: uv = place [z, y] in metres times 6. */
export function discMap(size = 256): Picture {
  const g = new Float32Array(size * size).fill(0.62), data = new Uint8ClampedArray(size * size * 4)
  for (let i = 0; i < size * 9; i++) { const x = hash(i, 1) * size, y = hash(i, 2) * size, a = hash(i, 3) * PI, l = 2.5 + hash(i, 4) * 6, w = 0.7 + hash(i, 5) * 1.1, tone = 0.45 + 0.4 * hash(i, 6), c = Math.cos(a), s = Math.sin(a), b = Math.ceil(l)
    for (let dy = -b; dy <= b; dy++) for (let dx = -b; dx <= b; dx++) { const p = dx * c + dy * s, q = -dx * s + dy * c; if (Math.abs(p) > l || Math.abs(q) > w) continue; const k = ((Math.floor(y + dy) + size) % size) * size + (Math.floor(x + dx) + size) % size; g[k] = lerp(g[k]!, tone, 0.55) } }
  g.forEach((v, i) => { data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = 255 * clamp(v); data[i * 4 + 3] = 255 })
  return { width: size, height: size, data }
}
