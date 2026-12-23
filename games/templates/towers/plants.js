import { THREE, Rng, Sculpt, noise, surface, TAU } from '@coinop/engine'
import { ROAD_WIDTH, WAGON, height, slopeAt, toRoad, toStream } from './map.js'
import { picture } from './photo.js'
import { shift } from './tone.js'
import { LYING } from './weather.js'

// Trees, bushes, grass and loose stones. Every kind is one instanced mesh.

const wind = { value: 0 }
/** Call with the clock in update and idle, so the leaves move. */
export const blow = (seconds) => { wind.value = seconds }

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), C = new THREE.Color()

/** Flat cards with a photograph of twigs or grass on them. */
class Cards {
  pos = []; nor = []; uv = []; col = []; idx = []
  /** A card from its root outward. cell: [column, row, columns, rows] in the picture, from the top left. */
  add(root, yaw, pitch, length, width, cell, o = {}) {
    const [c, r, cs, rs] = cell, base = this.pos.length / 3, steps = o.steps ?? 2, ax = Math.sin(yaw), az = Math.cos(yaw), sx = Math.cos(yaw + (o.roll ?? 0)), sz = -Math.sin(yaw + (o.roll ?? 0))
    let y = 0, out = 0
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, p = pitch - (o.droop ?? 0) * t
      if (i) { out += (Math.cos(p) * length) / steps; y += (Math.sin(p) * length) / steps }
      for (const s of [-0.5, 0.5]) {
        const lift = (o.fold ?? 0) * width * Math.abs(s)
        this.pos.push(root[0] + ax * out + sx * s * width, root[1] + y + lift, root[2] + az * out + sz * s * width)
        const nx = ax * 0.55 + sx * s * 0.5, nz = az * 0.55 + sz * s * 0.5, ny = 0.8, l = Math.hypot(nx, ny, nz)
        this.nor.push(nx / l, ny / l, nz / l); this.uv.push((c + 0.5 + s * 0.98) / cs, 1 - (r + 1 - t * 0.98) / rs)
        const k = (o.dark ?? 0.5) + (1 - (o.dark ?? 0.5)) * t; this.col.push(k, k, k)
      }
      if (i) { const a = base + i * 2; this.idx.push(a - 2, a - 1, a + 1, a - 2, a + 1, a) }
    }
    return this
  }
  build() {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3)); g.setIndex(this.idx)
    return g
  }
}

function leafMaterial(file, sway) {
  const m = new THREE.MeshStandardMaterial({ map: picture(file), vertexColors: true, alphaTest: 0.32, side: THREE.DoubleSide, roughness: 0.9, alphaToCoverage: true })
  m.onBeforeCompile = (s) => {
    s.uniforms.uWind = wind; s.uniforms.uSnow = LYING.uSnow
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWind; varying float vTop;').replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvTop = objectNormal.y;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n{ vec3 o = instanceMatrix[3].xyz; float w = sin(uWind * 1.4 + o.x * .4 + o.z * .3 + transformed.x) + .5 * sin(uWind * 3.1 + o.z + transformed.y * 1.7); transformed.xz += w * ${sway.toFixed(3)} * max(transformed.y, 0.) * vec2(.8, .5); }`)
    // Both sides of a leaf are lit the same, so no card turns black.
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uSnow; varying float vTop;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(.46, .5, .57), uSnow * smoothstep(.35, .95, vTop) * .6);').replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal); nonPerturbedNormal = normal;')
  }
  return m
}

function plant(ctx, geometry, material, list, o = {}) {
  if (!list.length) return null
  const mesh = new THREE.InstancedMesh(geometry, material, list.length)
  list.forEach((p, i) => {
    Q.setFromEuler(E.set(p.lean ?? 0, p.turn ?? 0, p.tilt ?? 0, 'YXZ')); mesh.setMatrixAt(i, M.compose(new THREE.Vector3(p.x, p.y, p.z), Q, new THREE.Vector3(p.size * (p.wide ?? 1), p.size, p.size * (p.wide ?? 1))))
    mesh.setColorAt(i, C.set(p.color ?? '#ffffff'))
  })
  mesh.castShadow = o.shadow ?? true; mesh.receiveShadow = true; mesh.computeBoundingSphere()
  ctx.scene.add(mesh)
  return mesh
}

const SPRAY = [1, 0, 2, 2], NEEDLES = [0, 0, 2, 2]
function spruce(seed) {
  const r = new Rng(seed), c = new Cards(), H = 6, rings = 11
  for (let i = 0; i < rings; i++) {
    const t = i / (rings - 1), y = 0.75 + t * (H - 1.3), reach = 1.75 * (1 - t) ** 0.85 + 0.28, n = Math.max(4, Math.round(8 - t * 4)), from = r.range(0, TAU)
    for (let k = 0; k < n; k++) { const len = reach * r.range(0.82, 1.15); c.add([0, y + r.range(-0.12, 0.12), 0], from + (k / n) * TAU + r.range(-0.2, 0.2), 0.16 + t * 0.55, len, len * 0.95, k % 3 ? SPRAY : NEEDLES, { droop: 0.75, dark: 0.34, fold: -0.22 }) }
  }
  for (let k = 0; k < 3; k++) c.add([0, H - 1.1, 0], (k / 3) * Math.PI, 1.52, 1.35, 0.7, SPRAY, { dark: 0.7 })
  return c.build()
}
const CROWN = [1, 1, 2, 2], OPEN = [0, 0, 2, 2]
function birch(seed) {
  const r = new Rng(seed), c = new Cards()
  for (let i = 0; i < 34; i++) { const t = r.range(0, 1), y = 1.5 + t * 2.7, a = r.range(0, TAU), w = 1.5 * Math.sin((0.25 + t * 0.7) * Math.PI) + 0.3; c.add([Math.sin(a) * w * 0.25, y, Math.cos(a) * w * 0.25], a, r.range(0.1, 1.1), w * r.range(0.75, 1.1), w * 1.15, i % 3 ? CROWN : OPEN, { droop: 0.7, dark: 0.55, fold: -0.2 }) }
  return c.build()
}
const tuft = (cells, tall) => { const c = new Cards(); cells.forEach((cell, i) => c.add([0, -0.03, 0], i * 1.25, 1.5, tall, tall * 0.9, cell, { steps: 1, dark: 0.62 })); return c.build() }

/** Fills the valley. free(x, z, room) says whether nothing will ever be built there. */
export function makePlants(ctx, free) {
  const r = new Rng(41), trees = [[], []], birches = [], bushes = []
  const put = (x, z, size, more) => ({ x, y: height(x, z) - 0.08, z, size, turn: r.range(0, TAU), lean: r.range(-0.05, 0.05), tilt: r.range(-0.05, 0.05), ...more })
  for (let i = 0; i < 1500 && trees[0].length + trees[1].length < 175; i++) {
    const x = r.range(-46, 52), z = r.range(-34, 27), up = slopeAt(x, z), wood = noise(x * 0.07, z * 0.07, 12)
    if (up > 1.5 || !free(x, z, 1.5) || toRoad(x, z) < 3.4 || toStream(x, z) < 3.2 || (x > 20 && Math.abs(z - 0.8) < 13 && x < 42)) continue
    if (up < 0.05 && r.next() > 0.12) continue
    if (wood < 0.42 || (z > 9 && z < 14.5)) continue
    // Low ones near the camera, so none of them hides a post.
    const size = r.range(0.75, 1.3) * (z > 0 ? 0.72 : 1)
    if ([...trees[0], ...trees[1], ...birches].some((t) => Math.hypot(t.x - x, t.z - z) < 1.5 * size)) continue
    const k = r.range(0.78, 1.1)
    if (up < 0.55 && r.next() < 0.2) birches.push(put(x, z, size * 1.05, { color: r.pick(['#ffc56a', '#ffb35c', '#f0dc84', '#ffd48a']) }))
    else trees[r.int(0, 1)].push(put(x, z, size, { color: C.setRGB(k, k * 0.96, k * 0.78).getStyle() }))
  }
  const needles = leafMaterial('nature/conifer', 0.006), leaves = leafMaterial('nature/broadleaf', 0.01), meadow = leafMaterial('nature/meadow', 0.12), leaf = shift(ctx.theme, 'ground')
  for (const m of [needles, leaves, meadow]) m.color.multiply(leaf)
  trees.forEach((list, i) => plant(ctx, spruce(i + 3), needles, list))
  plant(ctx, birch(5), leaves, birches)
  const trunk = new Sculpt(0.6); trunk.cylinder(0.02, 0.14, 4.4, { at: [0, 2.2, 0], color: '#4a3d33', surface: 'bark', seg: 7 })
  plant(ctx, trunk.build('bark'), surface('bark'), [...trees[0], ...trees[1], ...birches].map((t) => ({ ...t, color: birches.includes(t) ? '#e8e2d6' : '#ffffff' })))

  for (let i = 0; i < 900 && bushes.length < 60; i++) { const x = r.range(-28, 24), z = r.range(-15, 16); if (!free(x, z, 1.2) || toRoad(x, z) < 1.9 || toStream(x, z) < 1.8 || slopeAt(x, z) > 0.7) continue; bushes.push(put(x, z, r.range(0.55, 1.05), { y: height(x, z) - 0.05, color: r.pick(['#e9e2b0', '#d6dba8', '#f0cf86']) })) }
  const shrub = new Cards(), s = new Rng(9); for (let i = 0; i < 12; i++) shrub.add([0, 0.05, 0], (i / 12) * TAU * 2.4, s.range(0.5, 1.3), s.range(0.7, 1), 0.85, CROWN, { droop: 0.5, dark: 0.45 })
  plant(ctx, shrub.build(), leaves, bushes)

  const kinds = [[tuft([[0, 0, 4, 2], [0, 0, 4, 2]], 0.62), 520, '#eee9b6'], [tuft([[1, 0, 4, 2], [2, 0, 4, 2]], 0.7), 620, '#fbe9bd'], [tuft([[2, 1, 4, 2], [3, 0, 4, 2]], 0.5), 160, '#dfe0ac'], [tuft([[0, 1, 4, 2], [1, 1, 4, 2]], 0.52), 90, '#ffffff']]
  for (const [g, count, color] of kinds) {
    const list = []
    for (let i = 0; i < count * 6 && list.length < count; i++) { const x = r.range(-28, 25), z = r.range(-16, 17), road = toRoad(x, z); if (road < 1.45 || toStream(x, z) < 1.5 || slopeAt(x, z) > 0.8 || !free(x, z, 0) || noise(x * 0.3, z * 0.3, 31) < 0.4) continue; const k = r.range(0.8, 1.1); list.push(put(x, z, r.range(0.6, 1.15), { y: height(x, z), color: C.set(color).multiplyScalar(k).getStyle() })) }
    plant(ctx, g, meadow, list, { shadow: false })
  }
}

/** Stones along the road, boulders on the slopes and in the stream. */
export function makeStones(ctx, free) {
  const r = new Rng(17), small = [[], []], big = [[], []]
  for (let i = 0; i < 9000 && small[0].length + small[1].length < 520; i++) {
    const x = r.range(-28, 23), z = r.range(-10, 11), d = toRoad(x, z), edge = Math.abs(d - ROAD_WIDTH / 2 - 0.12)
    if (edge > 0.22 && !(edge < 0.6 && r.next() < 0.05)) continue
    const size = r.range(0.14, 0.34) * (edge < 0.1 ? 1.2 : 0.8), k = r.range(0.8, 1.12); small[r.int(0, 1)].push({ x, y: height(x, z) + size * 0.1, z, size, wide: r.range(0.9, 1.4), turn: r.range(0, TAU), tilt: r.range(-0.2, 0.2), color: C.setRGB(k, k * 0.98, k * 0.93).getStyle() })
  }
  for (let i = 0; i < 3000 && big[0].length + big[1].length < 120; i++) {
    const x = r.range(-44, 48), z = r.range(-30, 26), up = slopeAt(x, z), wet = toStream(x, z)
    if (!free(x, z, 1.6) || toRoad(x, z) < 3 || Math.hypot(x - WAGON.x, z - WAGON.z) < 3.4 || (x > 21 && x < 42 && Math.abs(z) < 13)) continue
    if (wet > 2.4 && up < 0.12 && r.next() > 0.06) continue
    const size = wet < 2.4 ? r.range(0.35, 0.9) : r.range(0.5, 1.2) * (1 + Math.min(1.6, up) * (z > 0 ? 0.4 : 1.1)), k = r.range(0.82, 1.08); big[r.int(0, 1)].push({ x, y: height(x, z) + size * 0.12, z, size, wide: r.range(0.9, 1.35), turn: r.range(0, TAU), lean: r.range(-0.3, 0.3), color: C.setRGB(k, k * 0.98, k * 0.94).getStyle() })
  }
  for (const [lists, detail] of [[small, 1], [big, 2]]) lists.forEach((list, i) => { const s = new Sculpt(); s.rock([1, 0.72, 0.9], { seed: i * 3 + detail, detail, rugged: 1.2, color: '#827d73', surface: 'rock' }); plant(ctx, s.build('rock'), surface('rock'), list, { shadow: detail > 1 }) })
}
