import { clamp, fbm, lerp, mix, noise, shade, smooth, THREE, toColor } from '@coinop/engine'

// The island under the course: hills inside the loop, cliffs down to the sea
// outside it, flat heads of land for the landmarks and the gorge under the jump.

/** Extra land outside the loop. y is the height of the flat top. */
export const HEADS = [
  { x: -148, z: 104, r: 17, y: 9 }, // lighthouse
  { x: -140, z: -114, r: 13, y: 27 }, { x: -104, z: -131, r: 12, y: 28.5 }, { x: -66, z: -122, r: 11, y: 27.5 }, // windmills
  { x: 129, z: 33, r: 24, y: 8.7 }, // village
  { x: 214, z: 112, r: 11, y: 5 }, // balloons
]
const SEA_FLOOR = -5

export function buildLand(ctx, track, colors) {
  const { world, theme } = ctx, { main } = track
  const ring = Array.from({ length: Math.floor(main.n / 4) }, (_, i) => [main.x[i * 4], main.z[i * 4], main.y[i * 4]])
  const inLoop = (x, z) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i], b = ring[j]; if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) c = !c } return c }

  // The gorge crosses the road at right angles under the big jump.
  const jump = track.ramps.find((r) => r.gap), mid = jump.s + jump.length + jump.gap / 2, gp = main.point(mid), gy = main.heading(mid), gorge = { x: gp.x, z: gp.z, y: gp.y, half: jump.gap / 2 - 0.4, fx: Math.sin(gy), fz: Math.cos(gy), head: 34 }
  /** 0 outside the gorge, 1 at its bottom. */
  const cut = (x, z) => {
    const dx = x - gorge.x, dz = z - gorge.z, along = dx * gorge.fx + dz * gorge.fz, side = dx * gorge.fz - dz * gorge.fx, inner = -side
    if (inner > gorge.head + 6 || Math.abs(along) > 30) return 0
    const w = gorge.half + (Math.abs(inner) < 9 ? 0 : noise(inner * 0.12, 3, 8) * 2.5 + clamp(Math.abs(inner) - 9, 0, 12) * 0.2), end = smooth((gorge.head + 4 - inner) / 5)
    return smooth((w + 1.6 - Math.abs(along - clamp(inner - 9, 0, 40) * 0.25)) / 2.6) * end
  }

  const shape = (x, z) => {
    const d = track.outside(x, z), ry = track.near.y, hole = cut(x, z)
    let y
    if (d < 0) y = ry - 0.75
    else if (inLoop(x, z)) {
      // Heights of the whole loop, blended, so the middle of the island follows the road around it.
      let sum = 0, all = 0
      for (let i = 0; i < ring.length; i += 6) { const r = ring[i], w = 1 / ((r[0] - x) ** 2 + (r[1] - z) ** 2 + 260) ** 1.6; sum += r[2] * w; all += w }
      const hill = sum / all + fbm(x / 46, z / 46, 4, 3) * 9 + 2.5
      y = lerp(ry - 0.55, hill, smooth((d - 1.5) / 24))
    } else {
      const wild = noise(x * 0.09, z * 0.09, 12) * 2.2 + noise(x * 0.23, z * 0.23, 4) * 1.1, quay = z > 108 && x > -70 && x < 110
      let coast = d - (quay ? 2.2 : 3.6 + wild), top = ry - 0.55
      for (const h of HEADS) { const q = Math.hypot(x - h.x, z - h.z) - h.r - wild * 0.6; if (q < coast) coast = q; top = lerp(top, h.y - 0.3, smooth((d - 1.5) / 7) * smooth((9 - q) / 9)) }
      const steep = quay ? 1.2 : 4 + top * 0.34, t = clamp(coast / steep)
      // Ledges break up the cliff face.
      const step = t + Math.sin(t * Math.PI * 3 + wild * 0.8) * 0.055 * (t > 0 && t < 1 ? 1 : 0)
      y = lerp(top + fbm(x / 14, z / 14, 2, 9) * clamp(d - 3, 0, 1.2), SEA_FLOOR, smooth(step))
    }
    return hole ? lerp(y, SEA_FLOOR, hole) : y
  }

  const grass = toColor(theme.ground), dry = mix(grass, theme.fog, 0.35), deep = shade(mix(grass, '#3f6b3a', 0.35), -0.12), rock = colors.rock, pale = mix(rock, theme.secondary, 0.4), dark = shade(rock, -0.28), wet = shade(rock, -0.45), sand = mix(theme.secondary, '#e9c48f', 0.5), tmp = new THREE.Color()
  const land = world.terrain({
    size: 420, detail: 190, at: [21, 0, 0], surface: 'sand', height: (x, z) => shape(x + 21, z),
    paint(lx, lz, y, slope) {
      const x = lx + 21, n = fbm(x / 22, lz / 22, 3, 6), m = noise(x * 0.31, lz * 0.31, 2)
      if (y < 0.9 + m * 0.4 && slope < 0.3) return sand
      tmp.copy(n > 0 ? dry : deep).lerp(grass, 1 - clamp(Math.abs(n) * 2.4))
      const face = smooth((slope - 0.16 + m * 0.05) / 0.16)
      if (face > 0) { const band = Math.sin(y * 0.95 + n * 5) * 0.5 + 0.5; tmp.lerp(rock.clone().lerp(band > 0.5 ? pale : dark, Math.abs(band - 0.5) * 1.1), face) }
      if (y < 1.6) tmp.lerp(wet, clamp(1.6 - y) * 0.7)
      return tmp
    },
  })
  land.mesh.castShadow = false
  ctx.physics.addField((x, z) => track.height(x, z), 460, [21, 0, 0])
  const sea = world.water({ size: 1900, at: [0, 0, 0], color: mix(theme.sky, '#0d7f8c', 0.62), wave: 1.15 })
  sea.material.roughness = 0.24
  return { height: land.height, inLoop, gorge, sea, cut }
}
