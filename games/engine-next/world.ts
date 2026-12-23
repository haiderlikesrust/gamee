import * as THREE from 'three'
import { clamp, fbm, lerp, mix as mixOf, Rng, shade as shadeOf, TAU, toColor, type ColorLike, type Vec3 } from './math'
import { shared, surface, type SurfaceName, type TextureName } from './materials'
import type { Collider, ColliderOptions, Physics } from './physics'
import { Sculpt } from './sculpt'
import type { Sky, Theme } from './sky'
import { Kit, NO_SHADOW, type KitProp, type PropOptions, type Site, type SiteOptions } from './surfaces2'

// Kit of parts. Everything static is merged by surface and area, so a level with
// hundreds of props costs a handful of draw calls. `at` is always the middle of
// the underside, `turn` is radians around Y.

export interface Place {
  /** Middle of the underside. */
  at?: Vec3
  turn?: number
  scale?: number
  color?: ColorLike
  /** Trim or second colour. */
  trim?: ColorLike
  /** Set false for scenery nobody can touch. */
  collide?: boolean
  /** Returns a prop you can move or remove. Static props cannot move. */
  dynamic?: boolean
  seed?: number
}

export interface Shape extends Omit<ColliderOptions, 'at'> { at?: Vec3 }

/** One placed part of the world. */
export class Prop {
  readonly colliders: Collider[] = []
  private node: THREE.Object3D | null = null
  constructor(private world: World, private name: string, private shapes: Shape[], node: THREE.Object3D | null) { this.node = node }
  /** The three.js object. Only props made with dynamic: true have one. */
  get object(): THREE.Object3D {
    if (!this.node) throw new Error(`This ${this.name} is static, so it cannot move. Pass dynamic: true when you create it.`)
    return this.node
  }
  get collider() { return this.colliders[0] }
  move(x: number, y: number, z: number, turn = this.object.rotation.y) {
    const o = this.object, s = o.scale.x
    o.position.set(x, y, z); o.rotation.y = turn
    const c = Math.cos(turn), n = Math.sin(turn)
    this.colliders.forEach((k, i) => {
      const [ax, ay, az] = this.shapes[i]!.at ?? [0, 0, 0]
      k.move(x + (ax * c + az * n) * s, y + ay * s, z + (-ax * n + az * c) * s, turn + (this.shapes[i]!.turn ?? 0))
    })
    return this
  }
  remove() {
    this.world.scene.remove(this.object)
    for (const c of this.colliders) c.remove()
    this.colliders.length = 0
    disposeTree(this.object)
  }
}

/** Frees geometry and private materials of an object and its children. */
export function disposeTree(root: THREE.Object3D) {
  root.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.geometry) return
    if (!m.userData.sharedGeometry) m.geometry.dispose()
    if (m.userData.ownMaterial) for (const x of Array.isArray(m.material) ? m.material : [m.material]) x.dispose()
  })
}

const CHUNK = 56
const Y = new THREE.Vector3(0, 1, 0)

export type ScatterKind = 'tree' | 'pine' | 'palm' | 'bush' | 'rock' | 'pebbles' | 'flower' | 'mushroom' | 'crystal'

export class World {
  private chunks = new Map<string, Sculpt>()
  private statics: THREE.Object3D[] = []
  readonly rng = new Rng(7)
  /** Runs the props made with prop(). */
  readonly kit = new Kit(this)
  /** The sky of the game. Set by the engine, so places can clear clouds and haze. */
  sky: Sky | null = null
  /** Colours used when you do not pass any: built from manifest.theme. */
  readonly palette: { main: THREE.Color; trim: THREE.Color; glow: THREE.Color; ground: THREE.Color; rock: THREE.Color; leaf: THREE.Color; bark: THREE.Color; dark: THREE.Color }

  constructor(readonly scene: THREE.Scene, readonly physics: Physics, readonly theme: Theme) {
    const g = toColor(theme.ground)
    this.palette = {
      main: toColor(theme.primary), trim: toColor(theme.secondary), glow: toColor(theme.accent), ground: g,
      rock: shadeOf(g, -0.12), leaf: new THREE.Color('#5fae4a'), bark: new THREE.Color('#8a5a3a'), dark: new THREE.Color('#3b3f49'),
    }
  }

  // ---- Core -----------------------------------------------------------------

  /** Set by the engine so moving props are drawn smoothly. */
  onDynamic: ((o: THREE.Object3D) => void) | null = null
  /** Places anything you can sculpt. Everything else in the kit is built on this. */
  piece(name: string, draw: (s: Sculpt) => void, shapes: Shape[], o: Place = {}): Prop {
    const at = o.at ?? [0, 0, 0], turn = o.turn ?? 0, scale = o.scale ?? 1
    const s = new Sculpt()
    draw(s)
    let node: THREE.Object3D | null = null
    if (o.dynamic) {
      node = s.mesh()
      node.position.set(at[0], at[1], at[2]); node.rotation.y = turn; node.scale.setScalar(scale)
      this.scene.add(node)
      this.onDynamic?.(node)
    } else if (!s.empty) {
      const m = new THREE.Matrix4().compose(new THREE.Vector3(at[0], at[1], at[2]), new THREE.Quaternion().setFromAxisAngle(Y, turn), new THREE.Vector3(scale, scale, scale))
      this.merge(s, m)
    }
    const prop = new Prop(this, name, shapes, node)
    if (o.collide !== false) {
      const c = Math.cos(turn), n = Math.sin(turn)
      for (const p of shapes) {
        const [ax, ay, az] = p.at ?? [0, 0, 0]
        prop.colliders.push(this.physics.add({
          ...p, at: [at[0] + (ax * c + az * n) * scale, at[1] + ay * scale, at[2] + (-ax * n + az * c) * scale], turn: turn + (p.turn ?? 0),
          size: p.size ? [p.size[0] * scale, p.size[1] * scale, p.size[2] * scale] : undefined,
          radius: p.radius ? p.radius * scale : undefined, height: p.height ? p.height * scale : undefined, owner: p.owner ?? (o.dynamic ? prop : null),
        }))
      }
    }
    return prop
  }

  /** Places sit around the middle, so their merging grid is moved by half a cell to cut them less often. */
  private shift = 0
  /** Adds a finished sculpt to the static world. It is merged with everything around it. */
  merge(s: Sculpt, m: THREE.Matrix4, shadow = true) {
    const k = `${Math.floor(m.elements[12]! / CHUNK + this.shift)},${Math.floor(m.elements[14]! / CHUNK + this.shift)}${shadow ? '' : ',flat'}`
    let c = this.chunks.get(k)
    if (!c) this.chunks.set(k, (c = new Sculpt()))
    c.append(s, m)
  }

  /** Ready-made prop by name: prop('city/bench', { at: [2, 0, 4], turn: 1 }). */
  prop(name: string, o: PropOptions = {}): KitProp { return this.kit.prop(name, o) }
  /** A whole place in one call: place('town', { size: 120, seed: 3 }). Returns its named spots. */
  place(name: string, o: SiteOptions = {}): Site { this.shift = 0.5; return this.kit.place(name, o) }

  /** Turns queued static parts into meshes. The engine calls this for you after setup and before each frame. */
  build() {
    this.kit.flush()
    if (!this.chunks.size) return
    for (const [key, s] of this.chunks) for (const name of s.surfaces()) {
      const m = new THREE.Mesh(s.build(name), surface(name))
      m.castShadow = !NO_SHADOW.has(name) && !key.endsWith('flat'); m.receiveShadow = true
      m.matrixAutoUpdate = false
      this.scene.add(m)
      this.statics.push(m)
    }
    this.chunks.clear()
  }

  // ---- Floors ---------------------------------------------------------------

  /** Flat floor. */
  ground(o: { size?: number | [number, number]; surface?: SurfaceName; color?: ColorLike; at?: Vec3 } = {}) {
    const [w, d] = Array.isArray(o.size) ? o.size : [o.size ?? 120, o.size ?? 120], at = o.at ?? [0, 0, 0]
    const g = new THREE.PlaneGeometry(w, d, Math.ceil(w / 8), Math.ceil(d / 8)).rotateX(-Math.PI / 2)
    const s = new Sculpt()
    s.geometry(g, { color: o.color ?? this.palette.ground, surface: o.surface ?? 'sand', shade: 0, rough: 0.95 })
    g.dispose()
    this.addStatic(s, at, false)
    this.physics.addField(() => 0, Math.max(w, d), at)
    return this
  }

  /** Hilly ground from a height function of (x, z) in metres. paint can return a colour for a point. */
  terrain(o: { size?: number; detail?: number; height: (x: number, z: number) => number; surface?: SurfaceName; color?: ColorLike; paint?: (x: number, z: number, y: number, slope: number) => ColorLike | null; at?: Vec3 }) {
    const size = o.size ?? 160, n = clamp(Math.round(o.detail ?? size / 1.6), 8, 220), at = o.at ?? [0, 0, 0]
    const g = new THREE.PlaneGeometry(size, size, n, n).rotateX(-Math.PI / 2)
    const p = g.getAttribute('position')
    for (let i = 0; i < p.count; i++) p.setY(i, o.height(p.getX(i), p.getZ(i)))
    g.computeVertexNormals()
    const s = new Sculpt(), name = o.surface ?? 'grass'
    s.geometry(g, { color: o.color ?? this.palette.ground, surface: name, shade: 0, rough: 0.95 })
    const geo = s.build(name)
    if (o.paint) {
      const col = geo.getAttribute('color'), nor = g.getAttribute('normal')
      for (let i = 0; i < p.count; i++) {
        const c = o.paint(p.getX(i), p.getZ(i), p.getY(i), 1 - nor.getY(i))
        if (c !== null) { const k = toColor(c); col.setXYZ(i, k.r, k.g, k.b) }
      }
    }
    g.dispose()
    const m = new THREE.Mesh(geo, surface(name))
    m.position.set(at[0], at[1], at[2]); m.receiveShadow = true; m.castShadow = true
    this.scene.add(m); this.statics.push(m)
    // Collide with the drawn triangles, not the ideal function, so feet touch what you see.
    const cell = size / n, half = size / 2, H = new Float32Array((n + 1) * (n + 1))
    for (let i = 0; i < p.count; i++) H[i] = geo.getAttribute('position').getY(i)
    const height = (x: number, z: number) => {
      const fx = clamp((x + half) / cell, 0, n - 1e-4), fz = clamp((z + half) / cell, 0, n - 1e-4), ix = Math.floor(fx), iz = Math.floor(fz), u = fx - ix, v = fz - iz
      const a = H[iz * (n + 1) + ix]!, b = H[iz * (n + 1) + ix + 1]!, c = H[(iz + 1) * (n + 1) + ix]!, d = H[(iz + 1) * (n + 1) + ix + 1]!
      return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v)
    }
    this.physics.addField(height, size, at)
    return { height: (x: number, z: number) => height(x - at[0], z - at[2]) + at[1], mesh: m }
  }

  private addStatic(s: Sculpt, at: Vec3, cast: boolean) {
    for (const name of s.surfaces()) {
      const m = new THREE.Mesh(s.build(name), surface(name))
      m.position.set(at[0], at[1], at[2]); m.receiveShadow = true; m.castShadow = cast
      this.scene.add(m); this.statics.push(m)
    }
  }

  /** Animated water. It does not collide: check your player's y to react to it. */
  water(o: { size?: number | [number, number]; at?: Vec3; color?: ColorLike; wave?: number } = {}) {
    const [w, d] = Array.isArray(o.size) ? o.size : [o.size ?? 300, o.size ?? 300]
    const m = new THREE.MeshStandardMaterial({ color: toColor(o.color ?? '#2c9fb0'), roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.9 })
    const wave = { value: o.wave ?? 1 }
    m.onBeforeCompile = (s) => {
      s.uniforms.uTime = shared.time; s.uniforms.uWave = wave
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.)).xz;')
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vW; uniform float uTime, uWave;')
        .replace('#include <normal_fragment_maps>', /* glsl */ `
          vec2 g = vec2(0.); float t = uTime;
          for (int i = 0; i < 5; i++) { float a = float(i) * 1.9 + .4, k = .35 * pow(1.75, float(i)); vec2 dir = vec2(cos(a), sin(a)); float ph = dot(vW, dir) * k + t * (1.1 + float(i) * .35) + sin(dot(vW, dir.yx) * k * .6 + t * .5); g += dir * cos(ph) * .055; }
          float far = smoothstep(120., 15., length(vViewPosition));
          normal = normalize((viewMatrix * vec4(normalize(vec3(-g.x * uWave * far, 1., -g.y * uWave * far)), 0.)).xyz);
          float foam = smoothstep(.115, .17, length(g)) * far; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.9, 1., 1.), foam * .35);`)
    }
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), m)
    mesh.position.set(...(o.at ?? [0, 0, 0]) as [number, number, number])
    mesh.receiveShadow = true
    mesh.userData.ownMaterial = true
    this.scene.add(mesh); this.statics.push(mesh)
    return mesh
  }

  // ---- Building blocks ------------------------------------------------------

  /** Solid rounded block. size is [width, height, depth]. */
  box(o: Place & { size: Vec3; surface?: SurfaceName; round?: number; glow?: number }) {
    const [w, h, d] = o.size
    return this.piece('box', (s) => s.box([w, h, d], { at: [0, h / 2, 0], color: o.color ?? this.palette.trim, surface: o.surface ?? 'concrete', round: o.round, glow: o.glow }), [{ size: o.size }], o)
  }

  /** Slope that rises toward its own +Z. size is [width, height, length]. */
  ramp(o: Place & { size: Vec3; surface?: SurfaceName }) {
    const [w, h, d] = o.size, color = o.color ?? this.palette.trim, trim = o.trim ?? this.palette.main, len = Math.hypot(h, d), a = Math.atan2(h, d)
    return this.piece('ramp', (s) => {
      const g = new THREE.BufferGeometry(), x = w / 2 - 0.06, z = d / 2
      const v = [[-x, 0, -z], [x, 0, -z], [x, 0, z], [-x, 0, z], [x, h, z], [-x, h, z]] as const
      const tris = [[1, 2, 4], [0, 5, 3], [3, 5, 4], [3, 4, 2], [0, 4, 5], [0, 1, 4]].map((t) => [t[0]!, t[2]!, t[1]!])
      g.setAttribute('position', new THREE.Float32BufferAttribute(tris.flatMap((t) => t.flatMap((i) => [...v[i]!])), 3))
      g.computeVertexNormals()
      s.geometry(g, { color, surface: o.surface ?? 'concrete', shade: 0.05 })
      s.mirror((k) => s.box([0.22, 0.26, len + 0.1], { at: [k * (w / 2 - 0.1), h / 2 + 0.02, 0], rot: [-a, 0, 0], color: trim, round: 0.08 }))
      const n = Math.floor(len / 0.8)
      for (let i = 1; i < n; i++) { const t = i / n - 0.5; s.box([w - 0.5, 0.05, 0.1], { at: [0, h * (t + 0.5) + 0.012, d * t], rot: [-a, 0, 0], color: shadeOf(color, -0.16), round: 0.02 }) }
    }, [{ kind: 'ramp', size: [w, h, d] }], o)
  }

  /** Steps rising toward +Z. Characters walk up them like a ramp. */
  stairs(o: Place & { size: Vec3; surface?: SurfaceName }) {
    const [w, h, d] = o.size, n = Math.max(2, Math.round(h / 0.28)), color = o.color ?? this.palette.trim
    return this.piece('stairs', (s) => {
      for (let i = 0; i < n; i++) { const y = ((i + 1) / n) * h; s.box([w, y, d / n + 0.04], { at: [0, y / 2, -d / 2 + ((i + 0.5) / n) * d], color: i % 2 ? color : shadeOf(color, -0.05), surface: o.surface ?? 'concrete', round: 0.05, shade: 0.05 }) }
    }, [{ kind: 'ramp', size: [w, h, d] }], o)
  }

  /** Straight wall between two points, with a soft cap. */
  wall(o: Omit<Place, 'at' | 'turn'> & { from: [number, number]; to: [number, number]; height?: number; thick?: number; y?: number; surface?: SurfaceName; cap?: boolean }) {
    const [x0, z0] = o.from, [x1, z1] = o.to, len = Math.hypot(x1 - x0, z1 - z0), h = o.height ?? 3, t = o.thick ?? 0.6
    return this.piece('wall', (s) => {
      s.box([t, h, len], { at: [0, h / 2, 0], color: o.color ?? this.palette.trim, surface: o.surface ?? 'concrete', round: 0.1 })
      if (o.cap !== false) s.box([t + 0.22, 0.28, len + 0.2], { at: [0, h, 0], color: o.trim ?? this.palette.main, round: 0.11 })
    }, [{ size: [t, h + 0.14, len] }], { ...o, at: [(x0 + x1) / 2, o.y ?? 0, (z0 + z1) / 2], turn: Math.atan2(x1 - x0, z1 - z0) })
  }

  /** Framed supply crate. */
  crate(o: Place & { size?: number } = {}) {
    const k = o.size ?? 1.4, main = o.color ?? this.palette.main, trim = o.trim ?? this.palette.trim, f = k * 0.15, h = k / 2, e = h - f / 2
    return this.piece('crate', (s) => {
      s.box([k - f * 0.9, k - f * 0.9, k - f * 0.9], { at: [0, h, 0], color: main, round: 0.03, shade: 0.2 })
      s.paint({ color: trim, shade: 0.05 })
      const r = f * 0.36
      for (const x of [-e, e]) for (const z of [-e, e]) s.box([f, k, f], { at: [x, h, z], round: r })
      for (const y of [f / 2, k - f / 2]) for (const q of [-e, e]) { s.box([k - f * 1.6, f * 0.94, f * 0.94], { at: [0, y, q], round: r }); s.box([f * 0.94, f * 0.94, k - f * 1.6], { at: [q, y, 0], round: r }) }
      const L = (k - f * 1.5) * 1.36, a = Math.PI / 4, c = shadeOf(main, 0.1)
      for (const side of [0, 1, 2, 3]) s.group({ at: [0, h, 0], rot: [0, side * Math.PI / 2, 0] }, () => {
        s.box([L, f * 0.72, f * 0.3], { at: [0, 0, h - f * 0.42], rot: [0, 0, a], color: c, round: f * 0.12 })
        s.box([L, f * 0.72, f * 0.26], { at: [0, 0, h - f * 0.42], rot: [0, 0, -a], color: c, round: f * 0.12 })
      })
    }, [{ size: [k, k, k] }], o)
  }

  barrel(o: Place & { glow?: boolean } = {}) {
    const main = o.color ?? this.palette.main, trim = o.trim ?? this.palette.trim
    return this.piece('barrel', (s) => {
      s.lathe([[0, 0], [0.36, 0], [0.42, 0.05], [0.46, 0.3], [0.47, 0.6], [0.46, 0.9], [0.42, 1.15], [0.36, 1.2], [0.32, 1.2], [0.3, 1.16], [0, 1.16]], { color: main, rough: 0.55, seg: 22 })
      for (const y of [0.24, 0.96]) s.torus(0.455, 0.05, { at: [0, y, 0], color: trim })
      if (o.glow !== false) for (let i = 0; i < 3; i++) s.group({ rot: [0, (i / 3) * TAU, 0] }, () => s.box([0.13, 0.34, 0.06], { at: [0, 0.6, 0.45], color: this.palette.glow, glow: 2.4, round: 0.028 }))
      s.cylinder(0.09, 0.09, 0.08, { at: [0.12, 1.2, 0.08], color: this.palette.dark })
    }, [{ kind: 'cylinder', radius: 0.47, height: 1.2 }], o)
  }

  /** Round column. */
  pillar(o: Place & { height?: number; radius?: number; broken?: boolean; surface?: SurfaceName } = {}) {
    const h = o.height ?? 4, r = o.radius ?? 0.45, c = o.color ?? this.palette.trim, rng = new Rng((o.seed ?? 1) * 31)
    return this.piece('pillar', (s) => {
      s.paint({ color: c, surface: o.surface ?? 'plain' })
      s.box([r * 2.9, r * 0.6, r * 2.9], { at: [0, r * 0.3, 0], round: r * 0.16 })
      s.torus(r * 1.08, r * 0.2, { at: [0, r * 0.74, 0] })
      s.cylinder(r, r * 0.88, h - r * (o.broken ? 0.6 : 1.4), { at: [0, r * 0.6 + (h - r * (o.broken ? 0.6 : 1.4)) / 2, 0], shade: 0.2 })
      for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU; s.cylinder(r * 0.09, r * 0.08, h * 0.72, { at: [Math.sin(a) * r * 0.95, h * 0.5, Math.cos(a) * r * 0.95], color: shadeOf(c, -0.1), seg: 6 }) }
      if (o.broken) for (let i = 0; i < 3; i++) s.rock([r * 1.1, r * 0.7, r * 1.1], { at: [rng.range(-0.4, 0.4) * r, h - r * 0.1 + rng.range(-0.1, 0.1), rng.range(-0.4, 0.4) * r], seed: rng.int(1, 99) })
      else { s.torus(r * 0.98, r * 0.16, { at: [0, h - r * 0.86, 0] }); s.box([r * 2.7, r * 0.55, r * 2.7], { at: [0, h - r * 0.28, 0], round: r * 0.16 }) }
    }, [{ size: [r * 2.6, r * 0.6, r * 2.6] }, { kind: 'cylinder', radius: r * 1.02, height: h }], o)
  }

  /** Arched gateway along X. Players walk through along Z. */
  arch(o: Place & { width?: number; height?: number; depth?: number; surface?: SurfaceName; lights?: boolean } = {}) {
    const w = o.width ?? 7, h = o.height ?? 5, d = o.depth ?? 1.6, c = o.color ?? this.palette.trim, t = o.trim ?? this.palette.main, leg = Math.max(0.9, w * 0.17), sf = o.surface ?? 'plain'
    return this.piece('arch', (s) => {
      const inner = w / 2 - leg, spring = h - inner - 0.9 > 0.8 ? h - inner - 0.9 : h * 0.45, ry = h - 0.9 - spring
      s.mirror((k) => {
        s.box([leg, spring + 0.3, d], { at: [k * (w / 2 - leg / 2), (spring + 0.3) / 2, 0], color: c, surface: sf, round: 0.2 })
        s.box([leg + 0.35, 0.5, d + 0.35], { at: [k * (w / 2 - leg / 2), 0.25, 0], color: shadeOf(c, -0.12), surface: sf, round: 0.16 })
        s.box([leg + 0.2, 0.32, d + 0.2], { at: [k * (w / 2 - leg / 2), spring, 0], color: t, round: 0.12 })
      })
      const n = 9, mid = inner + leg / 2
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI, a1 = ((i + 1) / n) * Math.PI, a = (a0 + a1) / 2
        const x0 = Math.cos(a0) * mid, y0 = Math.sin(a0) * (ry + 0.45), x1 = Math.cos(a1) * mid, y1 = Math.sin(a1) * (ry + 0.45)
        const len = Math.hypot(x1 - x0, y1 - y0), key = i === (n - 1) / 2
        s.box([len + 0.14, key ? 1.15 : 0.95, d * (key ? 1.1 : 0.96)], { at: [(x0 + x1) / 2, spring + (y0 + y1) / 2 + 0.1, 0], rot: [0, 0, Math.atan2(y1 - y0, x1 - x0) + Math.PI], color: key ? t : i % 2 ? c : shadeOf(c, -0.06), surface: key ? 'plain' : sf, round: 0.16 })
        if (o.lights && (i === 2 || i === n - 3)) s.box([0.5, 0.08, 0.3], { at: [Math.cos(a) * (mid - 0.5), spring + Math.sin(a) * (ry - 0.02), 0], rot: [0, 0, a + Math.PI / 2], color: this.palette.glow, glow: 3, round: 0.035 })
      }
    }, [{ size: [leg, h, d], at: [w / 2 - leg / 2, 0, 0] }, { size: [leg, h, d], at: [-(w / 2 - leg / 2), 0, 0] }, { size: [w - leg * 2, 1.1, d], at: [0, h - 1.1, 0] }], o)
  }

  /** Round tower with bands and lit slots. */
  tower(o: Place & { height?: number; radius?: number; surface?: SurfaceName; windows?: number } = {}) {
    const h = o.height ?? 8, r = o.radius ?? 1.8, c = o.color ?? this.palette.trim, cap = this.palette.rock, t = o.trim ?? this.palette.main, sf = o.surface ?? 'plain'
    return this.piece('tower', (s) => {
      s.lathe([[0, 0], [r * 1.18, 0], [r * 1.24, 0.12], [r * 1.24, h * 0.1], [r * 1.16, h * 0.13], [r, h * 0.14], [r * 0.95, h * 0.5], [r * 0.93, h * 0.8]], { color: c, surface: sf, seg: 28, shade: 0.22 })
      s.lathe([[r * 1.22, h * 0.8], [r * 1.3, h * 0.82], [r * 1.3, h * 0.93], [r * 1.2, h * 0.975], [r * 0.85, h], [0, h]], { color: cap, surface: sf, seg: 28 })
      s.lathe([[r * 0.9, h * 0.8], [r * 1.22, h * 0.8]], { color: shadeOf(cap, -0.25), seg: 28 })
      s.torus(r * 1.0, r * 0.1, { at: [0, h * 0.74, 0], color: t })
      s.torus(r * 1.14, r * 0.07, { at: [0, h * 0.14, 0], color: t })
      const n = o.windows ?? 5
      for (let i = 0; i < n; i++) s.group({ rot: [0, (i / n) * TAU, 0] }, () => {
        s.capsule(r * 0.2, h * 0.3, { at: [0, h * 0.46, r * 0.86], color: this.palette.dark, seg: 10, scale: [1, 1, 0.7] })
        s.capsule(r * 0.12, h * 0.24, { at: [0, h * 0.46, r * 0.94], color: this.palette.glow, glow: 2.6, seg: 10, scale: [1, 1, 0.6] })
      })
    }, [{ kind: 'cylinder', radius: r * 1.18, height: h }], o)
  }

  /** Chunky building with windows, a door and roof units. size is [width, height, depth]. */
  building(o: Place & { size?: Vec3; lit?: number; surface?: SurfaceName; roof?: 'flat' | 'pitched' | 'dome' } = {}) {
    const [w, h, d] = o.size ?? [8, 9, 7], c = o.color ?? this.palette.trim, t = o.trim ?? this.palette.main, rng = new Rng((o.seed ?? 1) * 97), lit = o.lit ?? 0.4
    return this.piece('building', (s) => {
      s.box([w, h, d], { at: [0, h / 2, 0], color: c, surface: o.surface ?? 'concrete', round: 0.28, shade: 0.2 })
      s.box([w + 0.4, 0.6, d + 0.4], { at: [0, 0.3, 0], color: shadeOf(c, -0.2), round: 0.15 })
      const roof = o.roof ?? 'flat'
      if (roof === 'flat') {
        s.box([w + 0.5, 0.5, d + 0.5], { at: [0, h, 0], color: t, round: 0.2 })
        for (let i = 0; i < 3; i++) { const q = rng.range(0.9, 1.7); s.box([q, q * 0.7, q], { at: [rng.range(-w / 3, w / 3), h + 0.25 + q * 0.3, rng.range(-d / 3, d / 3)], color: shadeOf(c, -0.08), round: 0.14 }) }
      } else if (roof === 'pitched') s.loft([{ at: [0, h - 0.1, 0], w: w / 2 + 0.5, d: d / 2 + 0.5, n: 7 }, { at: [0, h + 0.3, 0], w: w / 2 + 0.45, d: d / 2 + 0.45, n: 7 }, { at: [0, h + Math.min(w, d) * 0.42, 0], w: w * 0.2, d: 0.35, n: 6 }], { color: t, seg: 24 })
      else s.ball([w * 0.46, Math.min(w, d) * 0.42, d * 0.46], { at: [0, h, 0], color: t })
      const floors = Math.max(1, Math.floor((h - 1.6) / 2.5))
      for (const [side, len, off] of [[0, w, d / 2], [1, d, w / 2], [2, w, d / 2], [3, d, w / 2]] as const) s.group({ rot: [0, side * Math.PI / 2, 0] }, () => {
        const n = Math.max(1, Math.floor(len / 2.1))
        for (let f = 0; f < floors; f++) for (let i = 0; i < n; i++) {
          const x = (i - (n - 1) / 2) * (len / n) * 0.94, y = 2.1 + f * 2.5
          if (f === 0 && side === 0 && i === Math.floor(n / 2)) { s.box([1.5, 2.5, 0.2], { at: [x, 1.25, off], color: t, round: 0.09 }); s.box([1.1, 2.1, 0.2], { at: [x, 1.1, off + 0.06], color: this.palette.dark, round: 0.08 }); continue }
          const on = rng.chance(lit)
          s.box([1.24, 1.5, 0.2], { at: [x, y, off], color: shadeOf(c, 0.25), round: 0.09, shade: 0 })
          s.box([0.94, 1.2, 0.2], { at: [x, y, off + 0.05], color: on ? this.palette.glow : '#33485a', glow: on ? 1.5 : 0, rough: 0.2, round: 0.07 })
        }
      })
    }, [{ size: [w, h + 0.25, d] }], o)
  }

  /** Street or camp lamp. light: true adds a real light, so use only a few. */
  lamp(o: Place & { height?: number; light?: boolean } = {}) {
    const h = o.height ?? 3.6, c = o.color ?? this.palette.dark, at = o.at ?? [0, 0, 0]
    if (o.light) {
      const l = new THREE.PointLight(this.palette.glow, 13, 13, 1.7)
      l.position.set(at[0], at[1] + h - 0.35, at[2])
      this.scene.add(l); this.statics.push(l)
    }
    return this.piece('lamp', (s) => {
      s.lathe([[0, 0], [0.26, 0], [0.28, 0.08], [0.2, 0.2], [0.09, 0.42], [0.07, h * 0.6], [0.06, h - 0.62]], { color: c, rough: 0.5 })
      s.lathe([[0.05, h - 0.64], [0.17, h - 0.6], [0.21, h - 0.45], [0.21, h - 0.2], [0.15, h - 0.12]], { color: this.palette.glow, glow: 3.2 })
      s.lathe([[0.1, h - 0.16], [0.32, h - 0.16], [0.3, h - 0.06], [0.1, h + 0.08], [0, h + 0.1]], { color: o.trim ?? this.palette.main })
    }, [{ kind: 'cylinder', radius: 0.16, height: h }], o)
  }

  fence(o: Omit<Place, 'at' | 'turn'> & { from: [number, number]; to: [number, number]; height?: number; y?: number; style?: 'wood' | 'rail' }) {
    const [x0, z0] = o.from, [x1, z1] = o.to, len = Math.hypot(x1 - x0, z1 - z0), h = o.height ?? 1.1, n = Math.max(1, Math.round(len / 2)), wood = (o.style ?? 'wood') === 'wood'
    const c = o.color ?? (wood ? this.palette.bark : this.palette.trim)
    return this.piece('fence', (s) => {
      for (let i = 0; i <= n; i++) s.box([0.2, h, 0.2], { at: [0, h / 2, -len / 2 + (i / n) * len], color: wood ? c : (o.trim ?? this.palette.main), round: 0.07 })
      for (const y of wood ? [0.42, 0.8] : [0.9]) s.box([0.12, wood ? 0.16 : 0.24, len], { at: [0, h * y, 0], color: wood ? shadeOf(c, 0.08) : c, round: 0.055 })
    }, [{ size: [0.22, h, len], seeThrough: true }], { ...o, at: [(x0 + x1) / 2, o.y ?? 0, (z0 + z1) / 2], turn: Math.atan2(x1 - x0, z1 - z0) })
  }

  /** Fat industrial pipe through points (in local space). No collision unless you add a box. */
  pipe(o: Place & { points: Vec3[]; radius?: number }) {
    const r = o.radius ?? 0.35, c = o.color ?? this.palette.dark
    return this.piece('pipe', (s) => {
      s.tube(o.points, r, { color: c, rough: 0.5, seg: 12, steps: o.points.length * 5 })
      const curve = new THREE.CatmullRomCurve3(o.points.map((p) => new THREE.Vector3(...p)))
      const n = Math.max(2, Math.round(curve.getLength() / 3))
      for (let i = 0; i <= n; i++) {
        const p = curve.getPointAt(i / n), t = curve.getTangentAt(i / n), e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, t))
        s.cylinder(r * 1.28, r * 1.28, r * 0.55, { at: [p.x, p.y, p.z], rot: [e.x, e.y, e.z], color: o.trim ?? this.palette.main, seg: 14 })
      }
    }, [], o)
  }

  banner(o: Place & { height?: number; width?: number } = {}) {
    const h = o.height ?? 4.5, w = o.width ?? 1.3
    return this.piece('banner', (s) => {
      s.cylinder(0.07, 0.06, h, { at: [0, h / 2, 0], color: this.palette.dark, seg: 8 })
      s.ball(0.12, { at: [0, h + 0.05, 0], color: this.palette.glow, metal: 0.6, rough: 0.35 })
      s.box([w + 0.2, 0.09, 0.09], { at: [w / 2, h - 0.3, 0], color: this.palette.dark })
      s.loft([{ at: [w / 2, h - 0.35, 0], w: w / 2, d: 0.03, n: 8 }, { at: [w / 2, h - 1.1, 0.07], w: w / 2, d: 0.03, n: 8 }, { at: [w / 2, h - 2, -0.05], w: w / 2, d: 0.03, n: 8 }, { at: [w / 2, h - 2.6, 0.04], w: w * 0.28, d: 0.03, n: 8 }], { color: o.color ?? this.palette.main, seg: 12 })
      s.cylinder(w * 0.22, w * 0.22, 0.1, { at: [w / 2, h - 1.2, 0.05], rot: [Math.PI / 2, 0, 0], color: o.trim ?? this.palette.trim })
    }, [{ kind: 'cylinder', radius: 0.1, height: h }], o)
  }

  // ---- Nature ---------------------------------------------------------------

  tree(o: Place & { kind?: 'round' | 'pine' | 'palm' | 'dead'; height?: number } = {}) {
    const h = o.height ?? 5, kind = o.kind ?? 'round'
    return this.piece('tree', (s) => this.drawTree(s, kind, h, o.seed ?? this.rng.int(1, 999), o.color), [{ kind: 'cylinder', radius: 0.05 * h + 0.06, height: h * 0.5 }], o)
  }
  private drawTree(s: Sculpt, kind: string, h: number, seed: number, color?: ColorLike) {
    const rng = new Rng(seed), bark = this.palette.bark, leaf = toColor(color ?? this.palette.leaf)
    if (kind === 'pine') {
      s.cylinder(h * 0.05, h * 0.03, h * 0.4, { at: [0, h * 0.2, 0], color: bark, surface: 'wood' })
      for (let i = 0; i < 4; i++) { const t = i / 4, r = h * (0.27 - t * 0.17), y = h * (0.24 + t * 0.62 * 0.95); s.lathe([[0, 0], [r * 0.7, -h * 0.012], [r, h * 0.02], [r * 0.93, h * 0.055], [r * 0.45, h * 0.19], [r * 0.1, h * 0.29], [0, h * 0.3]], { at: [0, y, 0], rot: [rng.range(-0.05, 0.05), rng.range(0, 6), rng.range(-0.05, 0.05)], color: shadeOf(color ?? '#3f8a55', t * 0.16), surface: 'leaf', seg: 14, shade: 0.4, rough: 0.95 }) }
      return
    }
    if (kind === 'palm') {
      const lean = rng.range(0.12, 0.3), top: Vec3 = [h * lean, h * 0.9, 0]
      s.tube([[0, 0, 0], [h * lean * 0.2, h * 0.3, 0], [h * lean * 0.6, h * 0.65, 0], top], (t) => h * lerp(0.05, 0.028, t), { color: '#a9774c', seg: 10 })
      for (let i = 0; i < 5; i++) s.torus(h * (0.046 - i * 0.003), h * 0.008, { at: [h * lean * (i / 6) ** 1.6, h * (0.12 + i * 0.16), 0], color: '#8f6240' })
      const n = 9
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + rng.range(-0.15, 0.15), L = h * rng.range(0.4, 0.5), drop = rng.range(0.3, 0.55)
        s.group({ at: top, rot: [0, a, 0] }, () => s.loft([0, 0.2, 0.45, 0.7, 0.9, 1].map((t) => ({ at: [0, L * (0.28 * Math.sin(t * 2.2) - drop * t * t), L * t] as Vec3, w: L * 0.15 * Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.12)) + 0.01, d: L * 0.018, n: 1.4 })), { color: shadeOf(leaf, rng.range(-0.08, 0.1)), surface: 'leaf', seg: 8 }))
      }
      for (let i = 0; i < 3; i++) s.ball(h * 0.035, { at: [top[0] + Math.sin(i * 2.1) * h * 0.05, top[1] - h * 0.03, Math.cos(i * 2.1) * h * 0.05], color: '#7a4b2b' })
      return
    }
    const bend = rng.range(-0.06, 0.06) * h
    s.tube([[0, -0.05, 0], [bend * 0.3, h * 0.2, 0], [bend, h * 0.42, bend * 0.4], [bend * 1.3, h * 0.6, bend * 0.5]], (t) => h * lerp(0.062, 0.026, Math.min(1, t * 1.3)) * (t < 0.08 ? 1.35 : 1), { color: bark, surface: 'wood', seg: 9 })
    for (let i = 0; i < 3; i++) { const a = i * 2.2 + rng.next(); s.tube([[bend, h * 0.4, 0], [bend + Math.sin(a) * h * 0.12, h * 0.52, Math.cos(a) * h * 0.12], [bend + Math.sin(a) * h * 0.2, h * (kind === 'dead' ? 0.75 : 0.62), Math.cos(a) * h * 0.2]], (t) => h * lerp(0.022, 0.009, t), { color: bark, surface: 'wood', seg: 6 }) }
    if (kind === 'dead') return
    const n = 5
    for (let i = 0; i < n; i++) {
      const a = (i / (n - 1)) * TAU + rng.range(-0.3, 0.3), out = i === 0 ? 0 : h * 0.18, k = h * (i === 0 ? 0.52 : rng.range(0.34, 0.42))
      s.puff([k, k * 0.82, k], { at: [bend * 1.2 + Math.sin(a) * out, h * (i === 0 ? 0.8 : rng.range(0.62, 0.7)), Math.cos(a) * out], seed: seed + i, color: shadeOf(leaf, rng.range(-0.06, 0.08)), surface: 'leaf', shade: 0.45, lumps: 12, detail: 2 })
    }
  }

  bush(o: Place & { size?: number } = {}) { const k = o.size ?? 1; return this.piece('bush', (s) => this.drawBush(s, k, o.seed ?? this.rng.int(1, 999), o.color), [], o) }
  private drawBush(s: Sculpt, k: number, seed: number, color?: ColorLike) {
    const rng = new Rng(seed), c = color ?? this.palette.leaf
    for (let i = 0; i < 3; i++) s.puff([k * rng.range(0.8, 1.1), k * rng.range(0.6, 0.85), k * rng.range(0.8, 1)], { at: [i === 0 ? 0 : Math.sin(i * 2.4 + seed) * k * 0.45, k * 0.28, i === 0 ? 0 : Math.cos(i * 2.4 + seed) * k * 0.45], seed: seed + i, color: shadeOf(c, rng.range(-0.05, 0.1)), surface: 'leaf', shade: 0.5, detail: 2 })
  }

  /** Boulder. size is its rough diameter, or [width, height, depth]. */
  rock(o: Place & { size?: number | Vec3; surface?: SurfaceName } = {}) {
    const z = o.size ?? 1.6, [w, h, d] = typeof z === 'number' ? [z, z * 0.72, z * 0.9] : z
    return this.piece('rock', (s) => s.rock([w, h * 1.25, d], { at: [0, h * 0.42, 0], seed: o.seed ?? this.rng.int(1, 999), color: o.color ?? this.palette.rock, surface: o.surface ?? 'plain' }), [{ size: [w * 0.8, h * 0.98, d * 0.8] }], o)
  }

  /** Row of tall rock blocks from one point to another: canyon walls, cliffs, backdrops. */
  cliff(o: Omit<Place, 'at' | 'turn'> & { from: [number, number]; to: [number, number]; height?: number; depth?: number; y?: number; surface?: SurfaceName; layers?: number }) {
    const [x0, z0] = o.from, [x1, z1] = o.to, len = Math.hypot(x1 - x0, z1 - z0), h = o.height ?? 9, depth = o.depth ?? 4, rng = new Rng((o.seed ?? 1) * 131), c = toColor(o.color ?? this.palette.rock), layers = o.layers ?? 3, light = mixOf(c, this.palette.trim, 0.3)
    return this.piece('cliff', (s) => {
      // Rock towers of different heights, each a few worn blocks with one pale band.
      const k = (h / 9) ** 0.5
      for (let z = -len / 2, i = 0; z < len / 2 - 0.4; i++) {
        const w = Math.min(rng.range(2.4, 4.8) * k, len / 2 - z + 0.6), tall = h * (i % 3 === 1 ? rng.range(0.72, 0.92) : rng.range(0.95, 1.28)), dz = z + w / 2, n = Math.max(1, layers + rng.int(-1, 0)), tone = rng.range(-0.08, 0.05), off = rng.range(-0.08, 0.08) * depth
        let y0 = -0.4
        for (let l = 0; l < n; l++) {
          const share = l === n - 1 ? tall - y0 : (tall / n) * rng.range(0.75, 1.2), shrink = 1 - (l / n) * 0.2, side = rng.range(-0.12, 0.12) * l
          s.box([depth * shrink, share + 0.3, (w + 0.3) * (1 - l * 0.05)], { at: [off + rng.range(-0.1, 0.1), y0 + share / 2, dz + side], rot: [0, rng.range(-0.09, 0.09), rng.range(-0.018, 0.018)], color: shadeOf(c, tone + l * 0.03), surface: o.surface ?? 'plain', round: Math.min(1.1, w * 0.3, share * 0.42), seg: o.collide === false ? 1 : 2, shade: 0.3, rough: 0.92 })
          if (l < n - 1) { s.box([depth * shrink + 0.16, 0.34 * k, w * 0.97], { at: [off, y0 + share + 0.02, dz + side], color: light, surface: o.surface ?? 'plain', round: 0.16 * k, seg: 1, shade: 0.05 }) }
          y0 += share
        }
        for (const sd of [1, -1]) if (rng.chance(0.4)) { const b = rng.range(0.7, 1.4) * k; s.rock([b, b * 0.8, b * 1.2], { at: [sd * (depth / 2 + b * 0.12), b * 0.2, z + rng.range(0, w)], seed: i + 3, color: shadeOf(c, tone + 0.03), detail: 1 }) }
        z += w
      }
    }, [{ size: [depth, h, len] }], { ...o, at: [(x0 + x1) / 2, o.y ?? 0, (z0 + z1) / 2], turn: Math.atan2(x1 - x0, z1 - z0) })
  }

  /** Broken stonework: 'wall', 'arch', 'columns' or 'corner'. */
  ruin(o: Place & { kind?: 'wall' | 'arch' | 'columns' | 'corner'; size?: number } = {}) {
    const kind = o.kind ?? 'wall', k = o.size ?? 4, seed = o.seed ?? this.rng.int(1, 999), rng = new Rng(seed), c = toColor(o.color ?? shadeOf(this.palette.rock, 0.25)), at = o.at ?? [0, 0, 0], turn = o.turn ?? 0
    if (kind === 'columns') {
      const props: Prop[] = []
      for (let i = 0; i < 3; i++) { const off = (i - 1) * k * 0.5; props.push(this.pillar({ ...o, at: [at[0] + Math.cos(turn) * off, at[1], at[2] - Math.sin(turn) * off], color: c, height: k * rng.range(0.45, 1), radius: k * 0.1, broken: i !== 1, seed: seed + i })) }
      return props[0]!
    }
    const bricks = (s: Sculpt, len: number, high: (t: number) => number) => {
      const bh = 0.62
      for (let row = 0; row < 12; row++) for (let x = -len / 2 + (row % 2 ? 0.3 : 0); x < len / 2 - 0.2;) {
        const w = Math.min(rng.range(0.8, 1.4), len / 2 - x), t = (x + w / 2) / len + 0.5
        if ((row + 1) * bh <= high(t) + rng.range(-0.15, 0.2)) s.box([w - 0.05, bh - 0.04, 0.8 + rng.range(-0.06, 0.08)], { at: [x + w / 2, row * bh + bh / 2, rng.range(-0.04, 0.04)], color: shadeOf(c, rng.range(-0.1, 0.08)), round: 0.1, shade: 0.12 })
        x += w
      }
    }
    if (kind === 'arch') return this.arch({ ...o, width: k * 1.1, height: k * 1.1, depth: 1.1, color: c, trim: o.trim ?? shadeOf(c, 0.15) })
    const high = (t: number) => k * (0.32 + 0.5 * Math.abs(Math.sin(t * 5 + seed)) * (1 - t * 0.35))
    return this.piece('ruin', (s) => {
      bricks(s, k, high)
      if (kind === 'corner') s.group({ at: [-k / 2 + 0.4, 0, k / 2 - 0.4], rot: [0, Math.PI / 2, 0] }, () => bricks(s, k, (t) => high(1 - t)))
      for (let i = 0; i < 3; i++) s.rock(rng.range(0.4, 0.8), { at: [rng.range(-k / 2, k / 2), 0.15, rng.range(0.7, 1.4)], color: shadeOf(c, -0.05), seed: seed + i, detail: 2 })
    }, [{ size: [k, k * 0.55, 0.85] }, ...(kind === 'corner' ? [{ size: [0.85, k * 0.55, k] as Vec3, at: [-k / 2 + 0.4, 0, k / 2 - 0.4] as Vec3 }] : [])], o)
  }

  /** Floating island with a flat walkable top. at is the middle of the TOP surface. */
  island(o: Place & { radius?: number; grass?: ColorLike; plants?: number } = {}) {
    const r = o.radius ?? 5, seed = o.seed ?? this.rng.int(1, 999), rng = new Rng(seed), rock = toColor(o.color ?? '#a8683f'), grass = toColor(o.grass ?? '#6cc043'), at = o.at ?? [0, 0, 0]
    return this.piece('island', (s) => {
      s.cylinder(r * 0.93, r, 0.9, { at: [0, 0.45, 0], color: grass, surface: 'grass', round: 0.35, seg: 36, shade: 0.1 })
      const n = Math.round(9 + r * 2.2)
      for (let i = 0; i < n; i++) { const a = (i / n) * TAU, k = rng.range(0.9, 1.35) * (0.7 + r * 0.06); s.ball([k * 0.8, k * 0.62, k * 0.5], { at: [Math.sin(a) * r * 0.95, 0.42 - rng.range(0, 0.22), Math.cos(a) * r * 0.95], rot: [0, a, 0], color: shadeOf(grass, rng.range(-0.1, 0.02)), seg: 12, shade: 0.35 }) }
      const layers = 4
      for (let l = 0; l < layers; l++) {
        const t = l / layers, m = Math.max(1, Math.round((1 - t) * 7)), rr = r * 0.62 * (1 - t) ** 1.1
        for (let i = 0; i < m; i++) { const a = (i / m) * TAU + l, k = r * lerp(0.85, 0.5, t) * rng.range(0.85, 1.15); s.rock([k, k * 1.25, k], { at: [Math.sin(a) * rr, Math.min(-r * (0.2 + t * 0.95), 0.35 - k * 0.66), Math.cos(a) * rr], seed: seed + l * 9 + i, color: shadeOf(rock, rng.range(-0.1, 0.06) - t * 0.1), detail: 2 }) }
      }
      const p = o.plants ?? Math.round(r * 0.8)
      for (let i = 0; i < p; i++) { const a = rng.range(0, TAU), d = r * rng.range(0.72, 0.88); s.group({ at: [Math.sin(a) * d, 0.88, Math.cos(a) * d] }, () => (rng.chance(0.5) ? this.drawFlower(s, rng.int(1, 99)) : this.drawBush(s, rng.range(0.4, 0.7), rng.int(1, 99), shadeOf(grass, -0.05)))) }
    }, [{ kind: 'cylinder', radius: r * 0.98, height: 0.9 }, { kind: 'cylinder', radius: r * 0.7, height: r * 0.7, at: [0, -r * 0.7, 0] }], { ...o, at: [at[0], at[1] - 0.9 * (o.scale ?? 1), at[2]] })
  }

  private drawFlower(s: Sculpt, seed: number) {
    const rng = new Rng(seed)
    for (let i = 0; i < 3; i++) {
      const x = Math.sin(i * 2.1 + seed) * 0.16, z = Math.cos(i * 2.1 + seed) * 0.16, h = rng.range(0.22, 0.38), c = rng.pick(['#ffffff', '#ffd9ec', '#ffe9a8'])
      s.cylinder(0.018, 0.014, h, { at: [x, h / 2, z], color: '#4f9a3d', surface: 'leaf', seg: 5 })
      for (let p = 0; p < 5; p++) { const a = (p / 5) * TAU; s.ball([0.05, 0.018, 0.05], { at: [x + Math.sin(a) * 0.058, h, z + Math.cos(a) * 0.058], color: c, surface: 'leaf', seg: 8, shade: 0 }) }
      s.ball([0.035, 0.028, 0.035], { at: [x, h + 0.012, z], color: '#ffc83d', surface: 'leaf', seg: 8 })
    }
  }

  private drawKind(kind: ScatterKind, s: Sculpt, seed: number, color?: ColorLike) {
    const rng = new Rng(seed * 13 + 1)
    if (kind === 'tree') this.drawTree(s, 'round', 5, seed, color)
    else if (kind === 'pine') this.drawTree(s, 'pine', 6, seed, color)
    else if (kind === 'palm') this.drawTree(s, 'palm', 6, seed, color)
    else if (kind === 'bush') this.drawBush(s, 1, seed, color)
    else if (kind === 'flower') this.drawFlower(s, seed)
    else if (kind === 'rock') s.rock([1.5, 1.35, 1.35], { at: [0, 0.42, 0], seed, color: color ?? this.palette.rock, detail: 2 })
    else if (kind === 'pebbles') for (let i = 0; i < 4; i++) s.rock(rng.range(0.14, 0.34), { at: [rng.range(-0.4, 0.4), 0.05, rng.range(-0.4, 0.4)], seed: seed + i, color: color ?? this.palette.rock, detail: 1 })
    else if (kind === 'mushroom') for (let i = 0; i < 3; i++) { const h = rng.range(0.3, 0.7), x = rng.range(-0.35, 0.35), z = rng.range(-0.35, 0.35); s.cylinder(h * 0.18, h * 0.13, h, { at: [x, h / 2, z], color: '#f3e6d2' }); s.lathe([[h * 0.12, 0], [h * 0.5, 0.02], [h * 0.52, h * 0.1], [h * 0.36, h * 0.36], [0, h * 0.45]], { at: [x, h * 0.86, z], color: color ?? '#d9524a' }) }
    else for (let i = 0; i < 4; i++) { const h = rng.range(0.6, 1.7), a = i * 1.7 + seed; s.group({ at: [Math.sin(a) * 0.25, 0, Math.cos(a) * 0.25], rot: [Math.cos(a) * 0.3, a, -Math.sin(a) * 0.3] }, () => s.loft([{ at: [0, 0, 0], w: h * 0.14, n: 1.3 }, { at: [0, h * 0.7, 0], w: h * 0.17, n: 1.3 }, { at: [0, h, 0], w: h * 0.02, n: 1.3 }], { color: color ?? this.palette.glow, glow: 1.2, rough: 0.2, seg: 6 })) }
  }

  /**
   * Many copies of one thing, drawn with instancing. avoid returns true where
   * nothing may stand. Trees and rocks collide unless collide is false.
   */
  scatter(kind: ScatterKind | ((s: Sculpt, seed: number) => void), o: { count: number; /** [xMin, zMin, xMax, zMax] */ area: [number, number, number, number]; scale?: [number, number]; gap?: number; seed?: number; color?: ColorLike; avoid?: (x: number, z: number) => boolean; collide?: boolean; /** Height for all copies. Default: on the ground, never on top of walls and crates. */ y?: number; variants?: number; shadow?: boolean }) {
    const rng = new Rng(o.seed ?? 3), variants = Math.min(o.variants ?? 3, o.count), [ax, az, bx, bz] = o.area, spots: [number, number, number, number][] = [], gap = o.gap ?? 1.2
    for (let tries = 0; spots.length < o.count && tries < o.count * 14; tries++) {
      const x = rng.range(ax, bx), z = rng.range(az, bz)
      if (o.avoid?.(x, z) || (gap > 0 && spots.some((p) => (p[0] - x) ** 2 + (p[2] - z) ** 2 < gap * gap))) continue
      const y = o.y ?? this.physics.groundAt(x, z, Infinity, gap > 0 ? 0.3 : 0.05), base = this.physics.fieldAt(x, z)
      if (y === -Infinity || (o.y === undefined && base > -Infinity && y > base + 0.05)) continue
      spots.push([x, y, z, rng.range(o.scale?.[0] ?? 0.8, o.scale?.[1] ?? 1.25)])
    }
    const size = Math.max(40, (bx - ax) / 3), m = new THREE.Matrix4(), q = new THREE.Quaternion(), tint = new THREE.Color()
    for (let v = 0; v < variants; v++) {
      const s = new Sculpt()
      if (typeof kind === 'function') kind(s, v + 1); else this.drawKind(kind, s, (o.seed ?? 3) * 7 + v, o.color)
      // Split by area so far-away copies are not drawn.
      const cells = new Map<string, typeof spots>()
      spots.forEach((p, i) => { if (i % variants === v) { const k = `${Math.floor(p[0] / size)},${Math.floor(p[2] / size)}`; const l = cells.get(k); if (l) l.push(p); else cells.set(k, [p]) } })
      for (const name of s.surfaces()) {
        const g = s.build(name)
        for (const list of cells.values()) {
          const inst = new THREE.InstancedMesh(g, surface(name), list.length)
          list.forEach((p, i) => {
            q.setFromAxisAngle(Y, (p[0] * 12.9898 + p[2] * 78.233) % TAU)
            inst.setMatrixAt(i, m.compose(new THREE.Vector3(p[0], p[1], p[2]), q, new THREE.Vector3(p[3], p[3], p[3])))
            const k = 0.9 + ((p[0] * 7.13 + p[2] * 3.77) % 1 + 1) % 1 * 0.2
            inst.setColorAt(i, tint.setRGB(k, k, k))
          })
          inst.computeBoundingSphere()
          inst.castShadow = o.shadow ?? (kind !== 'pebbles' && kind !== 'flower'); inst.receiveShadow = true
          this.scene.add(inst); this.statics.push(inst)
        }
      }
    }
    const solid = o.collide ?? (kind === 'tree' || kind === 'pine' || kind === 'palm' || kind === 'rock')
    if (solid) for (const [x, y, z, k] of spots) this.physics.add(kind === 'rock' ? { kind: 'cylinder', at: [x, y, z], radius: 0.6 * k, height: 0.95 * k } : { kind: 'cylinder', at: [x, y, z], radius: 0.3 * k, height: 3 * k })
    return spots.map(([x, y, z, scale]) => ({ x, y, z, scale }))
  }

  /** Soft grass blades that sway. Cheap: one draw call per patch. */
  grass(o: { count?: number; area: [number, number, number, number]; color?: ColorLike; height?: number; avoid?: (x: number, z: number) => boolean; seed?: number }) {
    return this.scatter((s, seed) => {
      const rng = new Rng(seed * 5), h = o.height ?? 0.5
      for (let i = 0; i < 6; i++) {
        const a = rng.range(0, TAU), x = rng.range(-0.18, 0.18), z = rng.range(-0.18, 0.18), k = h * rng.range(0.6, 1.1), b = k * 0.35
        const g = new THREE.BufferGeometry(), w = 0.035
        g.setAttribute('position', new THREE.Float32BufferAttribute([-w, 0, 0, w, 0, 0, w * 0.8, k * 0.55, b * 0.3, -w * 0.8, k * 0.55, b * 0.3, 0, k, b], 3))
        g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0.2, 0, 1, 0.2, 0, 1, 0.2, 0, 1, 0.2, 0, 1, 0.2], 3))
        g.setIndex([0, 1, 2, 0, 2, 3, 3, 2, 4])
        s.geometry(g, { at: [x, 0, z], rot: [0, a, 0], color: shadeOf(o.color ?? this.palette.leaf, rng.range(-0.08, 0.14)), surface: 'leaf', shade: 0.55 })
      }
    }, { count: o.count ?? 600, area: o.area, gap: 0, scale: [0.7, 1.4], avoid: o.avoid, seed: o.seed ?? 21, collide: false, variants: 2, shadow: false })
  }

  /** Big shapes far away, so the world never ends in a flat line. */
  horizon(o: { kind?: 'mesas' | 'mountains' | 'hills' | 'city' | 'islands'; color?: ColorLike; distance?: number; height?: number; seed?: number; count?: number } = {}) {
    const kind = o.kind ?? 'hills', dist = o.distance ?? 150, H = o.height ?? 38, rng = new Rng((o.seed ?? 4) * 41), c = toColor(o.color ?? this.palette.rock), n = o.count ?? 26, s = new Sculpt()
    for (let ring = 0; ring < 2; ring++) for (let i = 0; i < n; i++) {
      const a = ((i + ring * 0.5) / n) * TAU + rng.range(-0.06, 0.06), d = dist * (1 + ring * 0.45) * rng.range(0.94, 1.1), h = H * (0.55 + ring * 0.6) * rng.range(0.5, 1.15), w = (TAU * d / n) * rng.range(0.7, 1.25), col = shadeOf(c, rng.range(-0.06, 0.06) + ring * 0.08)
      s.group({ at: [Math.sin(a) * d, -1.5, Math.cos(a) * d], rot: [0, a, 0] }, () => {
        if (kind === 'mesas') for (let l = 0; l < 3; l++) { const k = 1 - l * 0.2, lh = h / 3; s.box([w * k, lh * 1.12, w * 0.6 * k], { at: [rng.range(-0.05, 0.05) * w, lh * (l + 0.5), 0], color: shadeOf(col, l * 0.04), round: Math.min(lh * 0.32, w * 0.16), seg: 1, shade: 0.25, rough: 1 }) }
        else if (kind === 'mountains') { s.rock([w * 1.5, h * 2, w * 1.1], { at: [0, h * 0.05, 0], seed: i + ring * 50, color: col, detail: 3, rugged: 1.3 }); if (h > H * 0.6) s.rock([w * 0.72, h * 0.62, w * 0.56], { at: [0, h * 0.7, 0], seed: i + ring * 50 + 7, color: '#f4f6fb', detail: 2 }) }
        else if (kind === 'city') s.box([w * 0.42, h * 1.4, w * 0.4], { at: [0, h * 0.7, 0], color: col, round: 1, shade: 0.35 })
        else if (kind === 'islands') { const y = rng.range(-20, 45), k = w * 0.32; s.cylinder(k * 0.9, k, k * 0.24, { at: [0, y, 0], color: '#6cc043', round: k * 0.1, seg: 18 }); for (let l = 0; l < 3; l++) s.rock([k * (1.5 - l * 0.4), k * 1.1, k * (1.4 - l * 0.4)], { at: [0, y - k * (0.5 + l * 0.55), 0], seed: i + l, color: '#a8683f', detail: 2 }); s.puff(k * 0.9, { at: [k * 0.2, y + k * 0.5, 0], color: this.palette.leaf, detail: 2, seed: i }) }
        else s.ball([w * 0.95, h * 0.55, w * 0.6], { at: [0, 0, 0], color: col, seg: 20, shade: 0.2 })
      })
    }
    this.addStatic(s, [0, 0, 0], false)
    return this
  }

  /** Spinning collectible coin. Animate it yourself or use ctx.pickups. */
  coinMesh(color: ColorLike = '#ffcf4a', size = 0.42) {
    const s = new Sculpt()
    s.group({ rot: [Math.PI / 2, 0, 0] }, () => {
      s.lathe([[0, -0.09], [0.8, -0.09], [0.86, -0.16], [0.97, -0.16], [1, -0.1], [1, 0.1], [0.97, 0.16], [0.86, 0.16], [0.8, 0.09], [0, 0.09]].map(([r, y]) => [r! * size, y! * size] as [number, number]), { color, metal: 0.35, rough: 0.32, seg: 32, shade: 0, glow: 0.16 })
      s.box([size * 0.24, size * 0.26, size * 0.95], { color: shadeOf(color, -0.35), metal: 0.3, rough: 0.4, round: size * 0.1, shade: 0 })
    })
    return s.mesh()
  }

  /**
   * Road or race track through points. Returns helpers to follow it.
   * Cars can drive on it at any height, even on bridges.
   */
  road(o: { points: Vec3[]; width?: number; closed?: boolean; color?: ColorLike; curbs?: boolean; rails?: boolean | 'left' | 'right'; line?: ColorLike | false; surface?: TextureName | 'plain' }) {
    const width = o.width ?? 11, closed = o.closed ?? true
    const curve = new THREE.CatmullRomCurve3(o.points.map((p) => new THREE.Vector3(...p)), closed, 'centripetal')
    const length = curve.getLength(), n = Math.max(24, Math.round(length / 1.6))
    curve.arcLengthDivisions = n * 4
    curve.updateArcLengths()
    const P: THREE.Vector3[] = [], S: THREE.Vector3[] = []
    for (let i = 0; i <= n; i++) {
      const u = i / n, t = curve.getTangentAt(closed ? u % 1 : u)
      P.push(curve.getPointAt(closed ? u % 1 : u))
      S.push(new THREE.Vector3(t.z, 0, -t.x).normalize())
    }
    const at = (i: number, side: number, y: number): Vec3 => { const p = P[i]!, s = S[i]!; return [p.x + s.x * side, p.y + y, p.z + s.z * side] }
    const dark = toColor(o.color ?? '#4a4d57'), white = new THREE.Color('#f2efe6'), red = toColor(this.theme.primary)
    // Pieces of the track are separate chunks, so what is behind you is not drawn.
    const per = 24
    for (let start = 0; start < n; start += per) {
      const end = Math.min(n, start + per), s = new Sculpt()
      const ribbon = (sideA: number, yA: number, sideB: number, yB: number, color: (i: number) => THREE.Color, name: SurfaceName, rough = 0.85) => {
        const pos: number[] = [], idx: number[] = [], g = new THREE.BufferGeometry()
        for (let i = start; i < end; i++) {
          const b = pos.length / 3
          pos.push(...at(i, sideA, yA), ...at(i, sideB, yB), ...at(i + 1, sideB, yB), ...at(i + 1, sideA, yA))
          idx.push(b, b + 1, b + 2, b, b + 2, b + 3)
        }
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals()
        const k = new Sculpt(); k.geometry(g, { surface: name, shade: 0, rough })
        const built = k.build(name), col = built.getAttribute('color')
        for (let i = start; i < end; i++) { const c = color(i); for (let j = 0; j < 4; j++) col.setXYZ((i - start) * 4 + j, c.r, c.g, c.b) }
        const m = new THREE.Mesh(built, surface(name))
        m.receiveShadow = true
        this.scene.add(m); this.statics.push(m)
      }
      const w = width / 2
      ribbon(w, 0.03, -w, 0.03, () => dark, o.surface ?? 'concrete')
      if (o.curbs !== false) for (const k of [1, -1]) {
        const stripe = (i: number) => (Math.floor(i / 2) % 2 ? white : red)
        if (k > 0) { ribbon(w + 0.75, 0.13, w - 0.05, 0.07, stripe, 'plain', 0.6); ribbon(w + 0.95, -0.7, w + 0.75, 0.13, stripe, 'plain') } else { ribbon(-w + 0.05, 0.07, -w - 0.75, 0.13, stripe, 'plain', 0.6); ribbon(-w - 0.75, 0.13, -w - 0.95, -0.7, stripe, 'plain') }
      }
      if (o.line !== false) { const lc = toColor(o.line ?? '#f2efe6'); for (let i = start; i < end; i += 4) { const a = at(i, 0, 0.055), b = at(Math.min(end, i + 2), 0, 0.055); s.box([0.24, 0.02, Math.hypot(b[0] - a[0], b[2] - a[2])], { at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], rot: [0, Math.atan2(b[0] - a[0], b[2] - a[2]), 0], color: lc, round: 0.008, shade: 0 }) } }
      if (o.rails) for (const k of [1, -1]) {
        if ((o.rails === 'left' && k < 0) || (o.rails === 'right' && k > 0)) continue
        for (let i = start; i < end; i += 3) {
          const j = Math.min(end, i + 3), a = at(i, k * (w + 1.25), 0), b = at(j, k * (w + 1.25), 0), len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), yaw = Math.atan2(b[0] - a[0], b[2] - a[2]), pitch = -Math.asin((b[1] - a[1]) / (len || 1))
          s.box([0.42, 0.34, len + 0.12], { at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 0.72, (a[2] + b[2]) / 2], rot: [pitch, yaw, 0], color: this.palette.trim, round: 0.13 })
          s.box([0.34, 0.9, 0.34], { at: [a[0], a[1] + 0.36, a[2]], rot: [0, yaw, 0], color: shadeOf(this.palette.trim, -0.1), round: 0.09 })
          this.physics.add({ size: [0.5, 1.6, len + 0.1], at: [(a[0] + b[0]) / 2, Math.min(a[1], b[1]) - 0.2, (a[2] + b[2]) / 2], turn: yaw, seeThrough: true, tag: 'rail' })
        }
      }
      if (!s.empty) this.addStatic(s, [0, 0, 0], true)
    }
    // Samples in a grid, for fast "where am I on the track".
    const G = 12, grid = new Map<string, number[]>()
    for (let i = 0; i < n; i++) { const p = P[i]!, k = `${Math.floor(p.x / G)},${Math.floor(p.z / G)}`, l = grid.get(k); if (l) l.push(i); else grid.set(k, [i]) }
    const info = { progress: 0, side: 0, y: 0, distance: Infinity, index: 0 }
    const nearest = (x: number, z: number, nearY?: number) => {
      const cx = Math.floor(x / G), cz = Math.floor(z / G)
      let best = Infinity, bi = -1
      for (let r = 1; r <= 3 && bi < 0; r++) for (let a = cx - r; a <= cx + r; a++) for (let b = cz - r; b <= cz + r; b++) for (const i of grid.get(`${a},${b}`) ?? []) {
        const p = P[i]!, d = (p.x - x) ** 2 + (p.z - z) ** 2 + (nearY === undefined ? 0 : (p.y - nearY) ** 2 * 4)
        if (d < best) { best = d; bi = i }
      }
      if (bi < 0) for (let i = 0; i < n; i += 4) { const p = P[i]!, d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < best) { best = d; bi = i } }
      const p = P[bi]!, q = P[bi + 1]!, ex = q.x - p.x, ez = q.z - p.z, t = clamp(((x - p.x) * ex + (z - p.z) * ez) / (ex * ex + ez * ez || 1)), s = S[bi]!
      const px = p.x + ex * t, pz = p.z + ez * t
      info.progress = ((bi + t) / n) % 1; info.side = (x - px) * s.x + (z - pz) * s.z; info.y = p.y + (q.y - p.y) * t; info.distance = Math.hypot(x - px, z - pz); info.index = bi
      return info
    }
    const edge = width / 2 + (o.curbs === false ? 0 : 0.8)
    this.physics.addField((x, z) => { const k = nearest(x, z); return k.distance <= edge ? k.y + 0.03 : -Infinity }, 4000)
    const tmp = new THREE.Vector3()
    return {
      length, width, curve,
      /** Point on the track. u is 0 to 1 along it, side is metres to the left (+) or right (-). */
      point: (u: number, side = 0, out = new THREE.Vector3()) => { const k = closed ? ((u % 1) + 1) % 1 : clamp(u); curve.getPointAt(k, out); curve.getTangentAt(k, tmp); const l = Math.hypot(tmp.x, tmp.z) || 1; out.x += (tmp.z / l) * side; out.z -= (tmp.x / l) * side; return out },
      /** Yaw of the track direction at u. */
      heading: (u: number) => { curve.getTangentAt(closed ? ((u % 1) + 1) % 1 : clamp(u), tmp); return Math.atan2(tmp.x, tmp.z) },
      /** Where a position is on the track: { progress, side, y, distance }. The object is reused. */
      nearest,
    }
  }

  /** Ready-made rolling height function for `terrain`. flat keeps a disc around the origin level. */
  static hills(height = 6, width = 40, seed = 1, flat = 0) {
    return (x: number, z: number) => {
      const d = Math.hypot(x, z), k = flat > 0 ? clamp((d - flat) / (flat * 0.6 + 6)) : 1
      return fbm(x / width, z / width, 4, seed) * height * k * k * (3 - 2 * k)
    }
  }

  /** Removes every static thing and every collider. Use before building another level. */
  clear() {
    this.build()
    this.kit.clear()
    for (const o of this.statics) { this.scene.remove(o); disposeTree(o); if (o instanceof THREE.InstancedMesh) o.dispose() }
    this.statics.length = 0
    this.physics.clear()
  }
}
