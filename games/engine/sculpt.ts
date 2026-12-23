import * as THREE from 'three'
import { clamp, noise3, Rng, TAU, toColor, type ColorLike, type Vec3 } from './math'
import { surface, type SurfaceName } from './materials'

// Builds one mesh out of many soft shapes. Everything added to a sculpt with the
// same surface ends up in a single draw call, whatever its colour.

/** A bone name, or a blend such as [['spine', 0.5], ['chest', 0.5]]. */
export type BoneRef = string | readonly (readonly [string, number])[]

export interface Look {
  color?: ColorLike
  /** 0 mirror to 1 matte. Default 0.72. */
  rough?: number
  /** 0 to 1. */
  metal?: number
  /** Light it gives off, 0 to 10. Above 1.5 it blooms. */
  glow?: number
  /** Darkens the bottom of the shape for a soft, grounded look. 0 to 1, default 0.14. */
  shade?: number
  /** 'plain', a texture name, 'leaf' or 'glass'. */
  surface?: SurfaceName
  bone?: BoneRef
}
export interface ShapeOptions extends Look {
  at?: Vec3
  /** Rotation in radians, applied X then Y then Z. */
  rot?: Vec3
  scale?: Vec3 | number
}

export interface Ring {
  at: Vec3
  /** Half width (X) and half depth. Depth defaults to width. */
  w: number
  d?: number
  /** Cross-section: 1 diamond, 2 round, 4 soft square. Default 2. */
  n?: number
  bone?: BoneRef
  color?: ColorLike
}

interface Bucket {
  pos: number[]; nor: number[]; col: number[]; mat: number[]; uvw: number[]
  bi: number[]; bw: number[]; idx: number[]
}
const newBucket = (): Bucket => ({ pos: [], nor: [], col: [], mat: [], uvw: [], bi: [], bw: [], idx: [] })

const v = new THREE.Vector3(), v2 = new THREE.Vector3(), nm = new THREE.Matrix3()
const AX = new THREE.Vector3(), SIDE = new THREE.Vector3(), UP = new THREE.Vector3()
const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1)

const compose = (at?: Vec3, rot?: Vec3, scale?: Vec3 | number, out = new THREE.Matrix4()) => {
  q.setFromEuler(e.set(rot?.[0] ?? 0, rot?.[1] ?? 0, rot?.[2] ?? 0, 'XYZ'))
  if (scale === undefined) v2.copy(one)
  else if (typeof scale === 'number') v2.setScalar(scale)
  else v2.set(scale[0], scale[1], scale[2])
  return out.compose(v.set(at?.[0] ?? 0, at?.[1] ?? 0, at?.[2] ?? 0), q, v2)
}

interface Raw { pos: number[]; nor: number[]; idx: number[]; col?: number[]; bones?: BoneRef[] }

const boxCache = new Map<string, Raw>()

/** Rounded box centred on the origin. */
function rawBox(w: number, h: number, d: number, r: number, seg: number): Raw {
  const key = `${w.toFixed(3)},${h.toFixed(3)},${d.toFixed(3)},${r.toFixed(3)},${seg}`
  const hit = boxCache.get(key)
  if (hit) return hit
  const out: Raw = { pos: [], nor: [], idx: [] }
  const hx = w / 2 - r, hy = h / 2 - r, hz = d / 2 - r
  const grid: { t: number; s: number }[] = []
  for (let i = 0; i <= seg; i++) grid.push({ t: Math.tan((-1 + i / seg) * Math.PI / 4), s: -1 })
  for (let i = 0; i <= seg; i++) grid.push({ t: Math.tan((i / seg) * Math.PI / 4), s: 1 })
  const faces: [THREE.Vector3, THREE.Vector3, THREE.Vector3][] = [
    [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0)],
    [new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0)],
    [new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, -1)],
    [new THREE.Vector3(0, -1, 0), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1)],
    [new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)],
    [new THREE.Vector3(0, 0, -1), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 1, 0)],
  ]
  const dir = new THREE.Vector3(), c = new THREE.Vector3()
  for (const [N, U, V] of faces) {
    const base = out.pos.length / 3, n = grid.length
    for (const gv of grid) for (const gu of grid) {
      dir.copy(N).addScaledVector(U, gu.t).addScaledVector(V, gv.t).normalize()
      c.copy(N).addScaledVector(U, gu.s).addScaledVector(V, gv.s)
      out.pos.push(c.x * hx + dir.x * r, c.y * hy + dir.y * r, c.z * hz + dir.z * r)
      out.nor.push(dir.x, dir.y, dir.z)
    }
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
      const a = base + j * n + i
      out.idx.push(a, a + 1, a + n + 1, a, a + n + 1, a + n)
    }
  }
  if (boxCache.size < 400) boxCache.set(key, out)
  return out
}

/** The same with sharp edges: 12 triangles. */
function rawBrick(w: number, h: number, d: number): Raw {
  const key = `${w.toFixed(3)},${h.toFixed(3)},${d.toFixed(3)}`, hit = boxCache.get(key)
  if (hit) return hit
  const g = new THREE.BoxGeometry(w, h, d), out: Raw = { pos: [...g.getAttribute('position').array], nor: [...g.getAttribute('normal').array], idx: [...g.index!.array] }
  g.dispose()
  if (boxCache.size < 400) boxCache.set(key, out)
  return out
}

/** Surface of revolution. profile is [radius, y] from bottom to top. Repeat a point for a hard edge. */
function rawLathe(profile: readonly (readonly [number, number])[], seg: number): Raw {
  const out: Raw = { pos: [], nor: [], idx: [] }
  const n = profile.length
  const normals: [number, number][] = []
  for (let i = 0; i < n; i++) {
    let nx = 0, ny = 0
    for (const [a, b] of [[i - 1, i], [i, i + 1]] as const) {
      const p = profile[a], q2 = profile[b]
      if (!p || !q2) continue
      const dr = q2[0] - p[0], dy = q2[1] - p[1], len = Math.hypot(dr, dy)
      if (len < 1e-6) continue
      nx += dy / len; ny -= dr / len
    }
    const l = Math.hypot(nx, ny) || 1
    normals.push([nx / l, ny / l])
  }
  for (let i = 0; i < n; i++) for (let j = 0; j <= seg; j++) {
    const a = (j / seg) * TAU, s = Math.sin(a), c = Math.cos(a)
    const [r, y] = profile[i]!, [nr, ny] = normals[i]!
    out.pos.push(s * r, y, c * r); out.nor.push(s * nr, ny, c * nr)
  }
  const w = seg + 1
  for (let i = 0; i < n - 1; i++) {
    const p = profile[i]!, p2 = profile[i + 1]!
    if (Math.hypot(p[0] - p2[0], p[1] - p2[1]) < 1e-6) continue
    for (let j = 0; j < seg; j++) {
      const a = i * w + j
      out.idx.push(a, a + 1, a + w + 1, a, a + w + 1, a + w)
    }
  }
  return out
}

function icosphere(detail: number) {
  const g = new THREE.IcosahedronGeometry(1, detail)
  const p = g.getAttribute('position')
  const map = new Map<string, number>(), pos: number[] = [], idx: number[] = []
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(4)},${p.getY(i).toFixed(4)},${p.getZ(i).toFixed(4)}`
    let k = map.get(key)
    if (k === undefined) { k = pos.length / 3; map.set(key, k); pos.push(p.getX(i), p.getY(i), p.getZ(i)) }
    idx.push(k)
  }
  g.dispose()
  return { pos, idx }
}
const icoCache = new Map<number, ReturnType<typeof icosphere>>()
const ico = (d: number) => { let g = icoCache.get(d); if (!g) icoCache.set(d, (g = icosphere(d))); return g }

function smoothNormals(pos: number[], idx: number[]) {
  const nor = new Array<number>(pos.length).fill(0)
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3()
  for (let i = 0; i < idx.length; i += 3) {
    const ia = idx[i]! * 3, ib = idx[i + 1]! * 3, ic = idx[i + 2]! * 3
    a.set(pos[ia]!, pos[ia + 1]!, pos[ia + 2]!)
    b.set(pos[ib]!, pos[ib + 1]!, pos[ib + 2]!).sub(a)
    c.set(pos[ic]!, pos[ic + 1]!, pos[ic + 2]!).sub(a)
    b.cross(c)
    for (const k of [ia, ib, ic]) { nor[k]! += b.x; nor[k + 1]! += b.y; nor[k + 2]! += b.z }
  }
  for (let i = 0; i < nor.length; i += 3) {
    const l = Math.hypot(nor[i]!, nor[i + 1]!, nor[i + 2]!) || 1
    nor[i]! /= l; nor[i + 1]! /= l; nor[i + 2]! /= l
  }
  return nor
}

export class Sculpt {
  private buckets = new Map<SurfaceName, Bucket>()
  private stack: THREE.Matrix4[] = [new THREE.Matrix4()]
  private look: Look = {}
  readonly boneNames: string[] = []

  /** fine below 1 draws round shapes with fewer sides, for things that appear many times. */
  constructor(private fine = 1) {}
  private sides(n: number) { return this.fine === 1 ? n : Math.max(8, Math.round((n * this.fine) / 4) * 4) }

  /** Default look for every shape added after this call. */
  paint(look: Look) { this.look = { ...this.look, ...look }; return this }

  /** Runs fn with everything it adds moved, turned and scaled. */
  group(o: { at?: Vec3; rot?: Vec3; scale?: Vec3 | number }, fn: (s: this) => void) {
    const parent = this.stack[this.stack.length - 1]!
    this.stack.push(new THREE.Matrix4().multiplyMatrices(parent, compose(o.at, o.rot, o.scale)))
    const look = this.look
    fn(this)
    this.look = look
    this.stack.pop()
    return this
  }

  /** Calls fn twice, with side = 1 (left, +X) and side = -1 (right). */
  mirror(fn: (side: 1 | -1) => void) { fn(1); fn(-1); return this }

  private boneIndex(name: string) {
    let i = this.boneNames.indexOf(name)
    if (i < 0) { i = this.boneNames.length; this.boneNames.push(name) }
    return i
  }

  private push(raw: Raw, o: ShapeOptions) {
    const look = { ...this.look, ...o }
    const name = look.surface ?? 'plain'
    let b = this.buckets.get(name)
    if (!b) this.buckets.set(name, (b = newBucket()))
    const local = compose(o.at, o.rot, o.scale, m4)
    const world = new THREE.Matrix4().multiplyMatrices(this.stack[this.stack.length - 1]!, local)
    nm.getNormalMatrix(world)
    const flip = world.determinant() < 0
    const base = b.pos.length / 3
    const col = toColor(look.color ?? '#b9b4aa')
    const rough = look.rough ?? 0.72, metal = look.metal ?? 0, glow = clamp((look.glow ?? 0) / 10)
    const dark = glow > 0 ? 0 : look.shade ?? 0.14
    let lo = Infinity, hi = -Infinity
    for (let i = 1; i < raw.pos.length; i += 3) { const y = raw.pos[i]!; if (y < lo) lo = y; if (y > hi) hi = y }
    const span = hi - lo || 1
    const count = raw.pos.length / 3
    for (let i = 0; i < count; i++) {
      const x = raw.pos[i * 3]!, y = raw.pos[i * 3 + 1]!, z = raw.pos[i * 3 + 2]!
      v.set(x, y, z).applyMatrix4(world)
      b.pos.push(v.x, v.y, v.z)
      // Texture space keeps the shape's own axes, so planks follow a turned crate.
      b.uvw.push(x + (o.at?.[0] ?? 0), name === 'leaf' ? v.y : y + (o.at?.[1] ?? 0), z + (o.at?.[2] ?? 0))
      v.set(raw.nor[i * 3]!, raw.nor[i * 3 + 1]!, raw.nor[i * 3 + 2]!).applyMatrix3(nm).normalize()
      b.nor.push(v.x, v.y, v.z)
      const k = 1 - dark * (1 - (y - lo) / span)
      const cr = raw.col ? raw.col[i * 3]! : col.r, cg = raw.col ? raw.col[i * 3 + 1]! : col.g, cb = raw.col ? raw.col[i * 3 + 2]! : col.b
      b.col.push(cr * k, cg * k, cb * k)
      b.mat.push(rough, metal, glow)
      const bone = raw.bones?.[i] ?? look.bone
      if (bone !== undefined) {
        const list = typeof bone === 'string' ? [[bone, 1] as const] : bone
        for (let j = 0; j < 4; j++) { const w = list[j]; b.bi.push(w ? this.boneIndex(w[0]) : 0); b.bw.push(w ? w[1] : 0) }
      }
    }
    for (let i = 0; i < raw.idx.length; i += 3) {
      const a = base + raw.idx[i]!, c = base + raw.idx[i + 1]!, d = base + raw.idx[i + 2]!
      if (flip) b.idx.push(a, d, c); else b.idx.push(a, c, d)
    }
    return this
  }

  /** Rounded box. `at` is its centre. round is the edge radius. 0 gives a plain box of 12 triangles, a rounded one has 108 or more. */
  box(size: Vec3, o: ShapeOptions & { round?: number; seg?: number } = {}) {
    if (o.round === 0) return this.push(rawBrick(size[0], size[1], size[2]), o)
    const min = Math.min(size[0], size[1], size[2])
    const r = clamp(o.round ?? Math.min(0.12, min * 0.22), 0.001, min / 2 - 0.0005)
    return this.push(rawBox(size[0], size[1], size[2], r, o.seg ?? (r > 0.1 ? 2 : 1)), o)
  }

  /** A pointed cone from `at`, leaning toward `to`: horns, claws, teeth, spikes, thorns. */
  spike(at: Vec3, to: Vec3, r: number, o: ShapeOptions & { seg?: number; bend?: Vec3 } = {}) {
    const n = o.seg ?? 7, b = o.bend ?? [0, 0, 0], pos: number[] = [], idx: number[] = []
    AX.set(to[0] - at[0], to[1] - at[1], to[2] - at[2]).normalize(); SIDE.set(Math.abs(AX.y) > 0.9 ? 1 : 0, Math.abs(AX.y) > 0.9 ? 0 : 1, 0).cross(AX).normalize(); UP.crossVectors(AX, SIDE)
    for (const [k, w, m] of [[-0.12, 0.6, 0], [0, 1, 0], [0.5, 0.62, 1]] as const) for (let i = 0; i < n; i++) { const a = (i / n) * TAU, c = Math.cos(a) * r * w, d = Math.sin(a) * r * w; for (let q = 0; q < 3; q++) pos.push(at[q]! + (to[q]! - at[q]!) * k + b[q]! * m + SIDE.getComponent(q) * c + UP.getComponent(q) * d) }
    pos.push(...to)
    for (let i = 0; i < n; i++) { const e = (i + 1) % n; for (const k of [0, n]) idx.push(k + i, k + e, k + n + e, k + i, k + n + e, k + n + i); idx.push(2 * n + i, 2 * n + e, 3 * n) }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals()
    this.geometry(g, o); g.dispose()
    return this
  }

  /** Cylinder or cone with soft rims, centred on `at`. */
  cylinder(rBottom: number, rTop: number, height: number, o: ShapeOptions & { round?: number; seg?: number } = {}) {
    const h = height / 2, seg = o.seg ?? clamp(Math.round(10 + Math.max(rBottom, rTop) * 10), 10, 28)
    const rim = (r: number) => clamp(o.round ?? Math.min(0.06, r * 0.25, height * 0.25), 0, Math.min(r, h))
    const b = rim(rBottom), t = rim(rTop)
    const p: [number, number][] = [[0, -h]]
    if (rBottom > 0.001) for (let i = 0; i <= 2; i++) { const a = (i / 2) * Math.PI / 2; p.push([rBottom - b + Math.sin(a) * b, -h + b - Math.cos(a) * b]) }
    if (rTop > 0.001) for (let i = 0; i <= 2; i++) { const a = (i / 2) * Math.PI / 2; p.push([rTop - t + Math.cos(a) * t, h - t + Math.sin(a) * t]) }
    p.push([0, h])
    return this.push(rawLathe(p, seg), o)
  }

  /** Spins a [radius, y] outline around Y. List points from bottom to top. */
  lathe(profile: readonly (readonly [number, number])[], o: ShapeOptions & { seg?: number } = {}) {
    return this.push(rawLathe(profile, o.seg ?? 20), o)
  }

  /** Ball, or an egg when given three radii. */
  ball(radius: number | Vec3, o: ShapeOptions & { seg?: number } = {}) {
    const [x, y, z] = typeof radius === 'number' ? [radius, radius, radius] : radius
    const seg = this.sides(o.seg ?? clamp(Math.round(8 + Math.max(x, y, z) * 14), 10, 24))
    const rows = Math.max(5, Math.round(seg * 0.6))
    const p: [number, number][] = []
    for (let i = 0; i <= rows; i++) { const a = -Math.PI / 2 + (i / rows) * Math.PI; p.push([Math.max(0, Math.cos(a)), Math.sin(a)]) }
    const raw = rawLathe(p, seg)
    for (let i = 0; i < raw.pos.length; i += 3) {
      const nx = raw.pos[i]! / x, ny = raw.pos[i + 1]! / y, nz = raw.pos[i + 2]! / z, l = Math.hypot(nx, ny, nz) || 1
      raw.nor[i] = nx / l; raw.nor[i + 1] = ny / l; raw.nor[i + 2] = nz / l
      raw.pos[i]! *= x; raw.pos[i + 1]! *= y; raw.pos[i + 2]! *= z
    }
    return this.push(raw, o)
  }

  capsule(radius: number, length: number, o: ShapeOptions & { seg?: number } = {}) {
    const h = Math.max(0, length / 2 - radius), p: [number, number][] = [], q = this.fine < 1 ? 3 : 5
    for (let i = 0; i <= q; i++) { const a = -Math.PI / 2 + (i / q) * Math.PI / 2; p.push([Math.cos(a) * radius, Math.sin(a) * radius - h]) }
    for (let i = 0; i <= q; i++) { const a = (i / q) * Math.PI / 2; p.push([Math.cos(a) * radius, Math.sin(a) * radius + h]) }
    return this.push(rawLathe(p, this.sides(o.seg ?? 14)), o)
  }

  /** Ring lying flat. arc is a fraction of the full circle. */
  torus(radius: number, tube: number, o: ShapeOptions & { arc?: number; seg?: number } = {}) {
    const g = new THREE.TorusGeometry(radius, tube, this.fine < 1 ? 6 : 8, this.sides(o.seg ?? clamp(Math.round(14 + radius * 10), 14, 36)), TAU * (o.arc ?? 1))
    g.rotateX(-Math.PI / 2)
    this.geometry(g, o)
    g.dispose()
    return this
  }

  /**
   * Smooth skin stretched over rings. Give rings in order along the shape.
   * This is how bodies, limbs, blades and car shells are made.
   */
  loft(rings: readonly Ring[], o: ShapeOptions & { seg?: number; open?: boolean } = {}) {
    if (rings.length < 2) throw new Error('loft needs at least 2 rings')
    const seg = this.sides(o.seg ?? 14)
    const raw: Raw = { pos: [], nor: [], idx: [], col: [], bones: [] }
    const tan = new THREE.Vector3(), ax = new THREE.Vector3(), az = new THREE.Vector3(), a = new THREE.Vector3()
    const colors = rings.map((r) => toColor(r.color ?? o.color ?? this.look.color ?? '#b9b4aa'))
    const add = (r: Ring, w: number, d: number, i: number, off: number) => {
      const pw = 2 / (r.n ?? 2)
      for (let j = 0; j < seg; j++) {
        const t = (j / seg) * TAU, c = Math.cos(t), s = Math.sin(t)
        const u = Math.sign(c) * Math.abs(c) ** pw * w, k = Math.sign(s) * Math.abs(s) ** pw * d
        raw.pos.push(r.at[0] + ax.x * u + az.x * k + tan.x * off, r.at[1] + ax.y * u + az.y * k + tan.y * off, r.at[2] + ax.z * u + az.z * k + tan.z * off)
        const col = colors[i]!
        raw.col!.push(col.r, col.g, col.b)
        raw.bones!.push(r.bone ?? o.bone ?? this.look.bone as BoneRef)
      }
    }
    let rows = 0
    rings.forEach((r, i) => {
      const p = rings[Math.max(0, i - 1)]!.at, n = rings[Math.min(rings.length - 1, i + 1)]!.at
      tan.set(n[0] - p[0], n[1] - p[1], n[2] - p[2])
      if (tan.lengthSq() < 1e-12) tan.set(0, 1, 0)
      tan.normalize()
      a.set(1, 0, 0)
      if (Math.abs(tan.x) > 0.92) a.set(0, 0, 1)
      ax.copy(a).addScaledVector(tan, -a.dot(tan)).normalize()
      az.crossVectors(ax, tan)
      const d = r.d ?? r.w
      // A smaller ring just outside each end rounds the cap off.
      if (i === 0 && !o.open) { add(r, r.w * 0.55, d * 0.55, i, -Math.min(r.w, d) * 0.3); rows++ }
      add(r, r.w, d, i, 0); rows++
      if (i === rings.length - 1 && !o.open) { add(r, r.w * 0.55, d * 0.55, i, Math.min(r.w, d) * 0.3); rows++ }
    })
    for (let i = 0; i < rows - 1; i++) for (let j = 0; j < seg; j++) {
      const p = i * seg + j, p2 = i * seg + ((j + 1) % seg)
      raw.idx.push(p, p + seg, p2 + seg, p, p2 + seg, p2)
    }
    if (!o.open) {
      for (const row of [0, rows - 1]) {
        const c = raw.pos.length / 3, start = row * seg
        let x = 0, y = 0, z = 0
        for (let j = 0; j < seg; j++) { x += raw.pos[(start + j) * 3]!; y += raw.pos[(start + j) * 3 + 1]!; z += raw.pos[(start + j) * 3 + 2]! }
        raw.pos.push(x / seg, y / seg, z / seg)
        const k = row === 0 ? 0 : rings.length - 1, col = colors[k]!
        raw.col!.push(col.r, col.g, col.b)
        raw.bones!.push(rings[k]!.bone ?? o.bone ?? this.look.bone as BoneRef)
        for (let j = 0; j < seg; j++) {
          const j2 = (j + 1) % seg
          if (row === 0) raw.idx.push(c, start + j, start + j2); else raw.idx.push(c, start + j2, start + j)
        }
      }
    }
    if (raw.bones!.every((b) => b === undefined)) raw.bones = undefined
    raw.nor = smoothNormals(raw.pos, raw.idx)
    return this.push(raw, o)
  }

  /** Round tube through points. radius can be a number or a function of 0..1 along the tube. */
  tube(points: readonly Vec3[], radius: number | ((t: number) => number), o: ShapeOptions & { seg?: number; steps?: number } = {}) {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])))
    const steps = o.steps ?? Math.max(4, points.length * 4), rings: Ring[] = []
    for (let i = 0; i <= steps; i++) {
      const p = curve.getPoint(i / steps)
      rings.push({ at: [p.x, p.y, p.z], w: Math.max(0.001, typeof radius === 'number' ? radius : radius(i / steps)) })
    }
    return this.loft(rings, { ...o, seg: o.seg ?? 9 })
  }

  /** Chunky boulder. Different seeds give different rocks. */
  rock(size: number | Vec3, o: ShapeOptions & { seed?: number; rugged?: number; detail?: number } = {}) {
    const s = typeof size === 'number' ? ([size, size, size] as const) : size
    const { pos, idx } = ico(o.detail ?? 3), rng = new Rng((o.seed ?? 1) * 7919 + 13), rugged = o.rugged ?? 1
    const planes: { n: THREE.Vector3; d: number }[] = []
    for (let i = 0; i < 11; i++) {
      const n = new THREE.Vector3(rng.range(-1, 1), rng.range(-0.7, 1), rng.range(-1, 1)).normalize()
      planes.push({ n, d: rng.range(0.68, 0.9) })
    }
    const out: number[] = [], p = new THREE.Vector3()
    for (let i = 0; i < pos.length; i += 3) {
      p.set(pos[i]!, pos[i + 1]!, pos[i + 2]!)
      let r = 1 + noise3(p.x * 1.6, p.y * 1.6, p.z * 1.6 + 5, o.seed ?? 1) * 0.14 * rugged
      // Slicing the ball with planes gives the flat, hand-cut faces of clay rocks.
      for (const c of planes) { const k = p.dot(c.n); if (k > 0) { const lim = c.d / k; if (r > lim) r = r + (lim - r) * 0.88 * Math.min(1, rugged) } }
      out.push(p.x * r * s[0] / 2, p.y * r * s[1] / 2, p.z * r * s[2] / 2)
    }
    return this.push({ pos: out, nor: smoothNormals(out, idx), idx }, { shade: 0.3, rough: 0.9, ...o })
  }

  /** Lumpy ball for bushes, tree tops, clouds and snow. */
  puff(size: number | Vec3, o: ShapeOptions & { seed?: number; lumps?: number; detail?: number } = {}) {
    const s = typeof size === 'number' ? ([size, size, size] as const) : size
    const { pos, idx } = ico(o.detail ?? 3), rng = new Rng((o.seed ?? 1) * 6101 + 3), n = o.lumps ?? 11
    const c: { d: THREE.Vector3; r: number }[] = []
    for (let i = 0; i < n; i++) {
      const y = 1 - (i + 0.5) * (2 / n), a = i * 2.39996 + rng.range(-0.3, 0.3), r = Math.sqrt(1 - y * y)
      c.push({ d: new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r), r: rng.range(0.42, 0.6) })
    }
    const out: number[] = [], p = new THREE.Vector3()
    for (let i = 0; i < pos.length; i += 3) {
      p.set(pos[i]!, pos[i + 1]!, pos[i + 2]!)
      let r = 0.7
      for (const l of c) {
        // Distance along p to the surface of each bump sphere.
        const k = p.dot(l.d) * 0.62, q2 = 0.62 * 0.62 - k * k, disc = l.r * l.r - q2
        if (disc > 0) r = Math.max(r, k + Math.sqrt(disc))
      }
      out.push(p.x * r * s[0] / 2, p.y * r * s[1] / 2, p.z * r * s[2] / 2)
    }
    return this.push({ pos: out, nor: smoothNormals(out, idx), idx }, { shade: 0.35, rough: 0.95, ...o })
  }

  /** Adds any three.js geometry. */
  geometry(g: THREE.BufferGeometry, o: ShapeOptions = {}) {
    const p = g.getAttribute('position')
    if (!g.getAttribute('normal')) g.computeVertexNormals()
    const n = g.getAttribute('normal')
    const raw: Raw = { pos: [], nor: [], idx: [] }
    for (let i = 0; i < p.count; i++) { raw.pos.push(p.getX(i), p.getY(i), p.getZ(i)); raw.nor.push(n.getX(i), n.getY(i), n.getZ(i)) }
    const ix = g.getIndex()
    if (ix) for (let i = 0; i < ix.count; i++) raw.idx.push(ix.getX(i)); else for (let i = 0; i < p.count; i++) raw.idx.push(i)
    return this.push(raw, o)
  }

  get empty() { return this.buckets.size === 0 }
  surfaces() { return [...this.buckets.keys()] }

  /** Finished geometry for one surface. */
  build(name: SurfaceName = 'plain'): THREE.BufferGeometry {
    const b = this.buckets.get(name)
    if (!b) throw new Error(`This sculpt has nothing with surface "${name}"`)
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3))
    g.setAttribute('normal', new THREE.Int16BufferAttribute(new Int16Array(b.nor.map((x) => Math.round(clamp(x, -1, 1) * 32767))), 3, true))
    g.setAttribute('color', new THREE.Uint16BufferAttribute(new Uint16Array(b.col.map((x) => Math.round(clamp(x) * 65535))), 3, true))
    g.setAttribute('aMat', new THREE.Uint8BufferAttribute(new Uint8Array(b.mat.map((x) => Math.round(clamp(x) * 255))), 3, true))
    if (name !== 'plain' && name !== 'glass') g.setAttribute('aUvw', new THREE.Float32BufferAttribute(b.uvw, 3))
    if (b.bi.length) {
      if (b.bi.length !== (b.pos.length / 3) * 4) throw new Error('Every shape in a rigged sculpt needs a bone')
      g.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(new Uint8Array(b.bi), 4))
      g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(b.bw, 4))
    }
    g.setIndex(b.pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(b.idx, 1) : new THREE.Uint16BufferAttribute(b.idx, 1))
    g.computeBoundingSphere()
    return g
  }

  /** A mesh you can add to the scene and move. Uses one draw call per surface. */
  mesh(): THREE.Group {
    const group = new THREE.Group()
    for (const name of this.buckets.keys()) {
      const m = new THREE.Mesh(this.build(name), surface(name))
      m.castShadow = name !== 'glass'
      m.receiveShadow = true
      group.add(m)
    }
    return group
  }

  /** Copies another sculpt into this one. */
  append(other: Sculpt, matrix: THREE.Matrix4) {
    nm.getNormalMatrix(matrix)
    const flip = matrix.determinant() < 0
    for (const [name, src] of other.buckets) {
      let b = this.buckets.get(name)
      if (!b) this.buckets.set(name, (b = newBucket()))
      const base = b.pos.length / 3
      for (let i = 0; i < src.pos.length; i += 3) {
        v.set(src.pos[i]!, src.pos[i + 1]!, src.pos[i + 2]!).applyMatrix4(matrix)
        b.pos.push(v.x, v.y, v.z)
        v.set(src.nor[i]!, src.nor[i + 1]!, src.nor[i + 2]!).applyMatrix3(nm).normalize()
        b.nor.push(v.x, v.y, v.z)
        b.col.push(src.col[i]!, src.col[i + 1]!, src.col[i + 2]!)
        b.mat.push(src.mat[i]!, src.mat[i + 1]!, src.mat[i + 2]!)
        b.uvw.push(src.uvw[i]!, src.uvw[i + 1]!, src.uvw[i + 2]!)
      }
      for (let i = 0; i < src.idx.length; i += 3) {
        const x = base + src.idx[i]!, y = base + src.idx[i + 1]!, z = base + src.idx[i + 2]!
        if (flip) b.idx.push(x, z, y); else b.idx.push(x, y, z)
      }
    }
    return this
  }
}

/** Starts a new sculpt. */
export const sculpt = (look?: Look) => (look ? new Sculpt().paint(look) : new Sculpt())
