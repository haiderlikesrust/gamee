import * as THREE from 'three'
import { clamp, Rng, toColor, type ColorLike, type Vec3 } from '../engine/math'
import type { ClayMaterial } from '../engine/materials'

// What people, animals and creatures of the blocky look share: a pen that
// paints pixels, a builder that turns painted boxes into one skinned mesh, a
// material that knows the light of the cell it stands in, and the way legs step.

// ---- The world they live in --------------------------------------------------

/** The part of blockWorld() that bodies, beasts, drops and the sky ask. */
export interface LifeWorld {
  readonly size: readonly [number, number, number]
  lightAt?(p: { x: number; y: number; z: number }): { sky: number; block: number }
  get(x: number, y: number, z: number): string | null
  solid(x: number, y: number, z: number): boolean
  cellAt(p: { x: number; y: number; z: number }): [number, number, number]
  center(x: number, y: number, z: number, out?: THREE.Vector3): THREE.Vector3
  top(x: number, z: number, out?: THREE.Vector3): THREE.Vector3
  inLiquid(p: { x: number; y: number; z: number }): boolean
}

let world: LifeWorld | null = null
/**
 * Light that is there without sun and torch, for land, bodies and loose things alike. A cave sinks into the dark a few steps away, but
 * whoever has no torch still makes out the walls next to him. open is GLSL for how much sky there is: the night outside has its own light.
 */
export const floorLight = (open: string) => `mix(vec3(.60, .68, .92) + vec3(.42, .46, .58) * (1. - smoothstep(2., 8., length(vViewPosition))), vec3(.48, .51, .60), ${open})`
/** Light of torches, the same for land, bodies and loose things: amber around, paler right beside the flame, and weak in the sun. level (0 to 1) and open are GLSL. */
export const torchLight = (level: string, open: string) => `(mix(uTorch, vec3(1., .77, .48), smoothstep(.68, 1., ${level})) * (${level} * ${level} * 5.35 * (1. - .72 * uDay * ${open})))`
/** Tells bodies which world lights them. blockWorld() calls it by itself. Pass null at the end. */
export const useWorld = (w: LifeWorld | null) => { world = w }
export const lifeWorld = () => world
/** Turns metres into cells without making an array each time. */
export class Grid {
  readonly cell: number; private ox: number; private oy: number; private oz: number
  constructor(readonly world: LifeWorld) { const a = world.center(0, 0, 0, new THREE.Vector3()), b = world.center(1, 0, 0, new THREE.Vector3()); this.cell = b.x - a.x; this.ox = a.x - this.cell / 2; this.oy = a.y - this.cell / 2; this.oz = a.z - this.cell / 2 }
  x(v: number) { return Math.floor((v - this.ox) / this.cell) }
  y(v: number) { return Math.floor((v - this.oy) / this.cell) }
  z(v: number) { return Math.floor((v - this.oz) / this.cell) }
  /** Height of the lower side of a cell in metres. */
  floor(y: number) { return this.oy + y * this.cell }
  solid(x: number, y: number, z: number) { return y < 0 || this.world.solid(x, y, z) }
  /** Name of the block at a point, null for air. */
  at(x: number, y: number, z: number) { return this.world.get(this.x(x), this.y(y), this.z(z)) }
}

const OPEN = { sky: 1, block: 0 }
/** Light of a point: sky 1 under the open sky, block 1 next to a torch. */
export const lightOf = (p: { x: number; y: number; z: number }) => world?.lightAt?.(p) ?? OPEN

/** How much daylight there is (0 night, 1 day), filled by blockSky(), and the colour torches throw. This is the only place it is set. */
export const glow = { day: { value: 1 }, torch: { value: new THREE.Color(1.75, 1.12, 0.58) } }

// ---- SkinPen ---------------------------------------------------------------------

const rgb = new Map<string, number>()
const tone = new THREE.Color()
/** Colour as 0xrrggbb in screen values. */
export function ink(c: ColorLike): number {
  if (typeof c === 'number') return c
  if (typeof c !== 'string') return c.getHex()
  let v = rgb.get(c)
  if (v === undefined) rgb.set(c, (v = toColor(c, tone).getHex()))
  return v
}
const scale = (v: number, k: number) => clamp(Math.round(v * k), 0, 255)
/** Lighter (above 1) or darker (below 1). Shadows drift to blue and lights to yellow, as in painted pixel art. */
export function tint(c: ColorLike, k: number): number {
  const v = ink(c), cool = k < 1 ? 1 + (1 - k) * 0.22 : 1, warm = k > 1 ? 1 + (k - 1) * 0.15 : 1
  return (scale((v >> 16) & 255, k * warm) << 16) | (scale((v >> 8) & 255, k) << 8) | scale(v & 255, k * cool)
}
export const blend = (a: ColorLike, b: ColorLike, t: number): number => {
  const x = ink(a), y = ink(b), m = (s: number) => Math.round(((x >> s) & 255) + (((y >> s) & 255) - ((x >> s) & 255)) * t)
  return (m(16) << 16) | (m(8) << 8) | m(0)
}

/** Paints one face of a box. x runs right and y runs down, seen from outside. */
export class SkinPen {
  constructor(readonly data: Uint8Array, readonly stride: number, readonly ox: number, readonly oy: number, readonly w: number, readonly h: number, readonly rng: Rng) {}
  /** One pixel. glow 0 to 1 makes it shine in the dark. */
  dot(x: number, y: number, c: ColorLike, shine = 0) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return this
    const i = ((this.oy + y) * this.stride + this.ox + x) * 4, v = ink(c)
    this.data[i] = v >> 16; this.data[i + 1] = (v >> 8) & 255; this.data[i + 2] = v & 255; this.data[i + 3] = 255 - Math.round(shine * 255)
    return this
  }
  rect(x: number, y: number, w: number, h: number, c: ColorLike, shine = 0) { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.dot(i, j, c, shine); return this }
  /** Cloth, fur or skin: the colour with a little grain, lighter on top and darker below. */
  cloth(c: ColorLike, grain = 0.07, fall = 0.1, x = 0, y = 0, w = this.w, h = this.h) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.dot(x + i, y + j, tint(c, 1 + fall * (0.5 - (j + 0.5) / h) + (this.rng.next() - 0.5) * 2 * grain))
    return this
  }
  /** Scatters single pixels. */
  specks(c: ColorLike, chance: number, shine = 0) { for (let j = 0; j < this.h; j++) for (let i = 0; i < this.w; i++) if (this.rng.next() < chance) this.dot(i, j, c, shine); return this }
  /** Darker pixels along the edge, so boxes read as separate pieces. */
  edge(k = 0.86) { for (let i = 0; i < this.w; i++) { this.mul(i, 0, k > 1 ? 1 / k : 1); this.mul(i, this.h - 1, k) } for (let j = 0; j < this.h - 1; j++) { this.mul(0, j, k); if (this.w > 1) this.mul(this.w - 1, j, k) } return this }
  /** Multiplies a pixel. */
  mul(x: number, y: number, k: number) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return this
    const i = ((this.oy + y) * this.stride + this.ox + x) * 4
    for (let q = 0; q < 3; q++) this.data[i + q] = scale(this.data[i + q]!, k)
    return this
  }
  /** Rows of letters, one letter per pixel. Letters without a colour stay as they are. */
  art(rows: readonly string[], colors: Record<string, ColorLike>, x = 0, y = 0, shine: Record<string, number> = {}) { rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) { const c = colors[r[i]!]; if (c !== undefined) this.dot(x + i, y + j, c, shine[r[i]!] ?? 0) } }); return this }
}

// ---- Boxes to one mesh -------------------------------------------------------

export type Face = 'front' | 'back' | 'left' | 'right' | 'top' | 'bottom'
export interface BoxPart {
  bone: string
  /** Middle of the box and its size, in pixels, with the feet at 0 and +Z forward. Left is +X. */
  at: Vec3; size: Vec3
  /** Makes the box this many pixels bigger on every side without more pixels: hair, coats and boots over a body. */
  grow?: number
  turn?: Vec3
  paint: (p: SkinPen, face: Face) => void
}
/** Metres of one body pixel. */
export const PX = 0.05

const FACES: readonly { face: Face; n: Vec3; at: Vec3; u: Vec3; v: Vec3 }[] = [
  { face: 'front', n: [0, 0, 1], at: [-1, 1, 1], u: [1, 0, 0], v: [0, -1, 0] },
  { face: 'back', n: [0, 0, -1], at: [1, 1, -1], u: [-1, 0, 0], v: [0, -1, 0] },
  { face: 'left', n: [1, 0, 0], at: [1, 1, 1], u: [0, 0, -1], v: [0, -1, 0] },
  { face: 'right', n: [-1, 0, 0], at: [-1, 1, -1], u: [0, 0, 1], v: [0, -1, 0] },
  { face: 'top', n: [0, 1, 0], at: [-1, 1, -1], u: [1, 0, 0], v: [0, 0, 1] },
  { face: 'bottom', n: [0, -1, 0], at: [-1, -1, 1], u: [1, 0, 0], v: [0, 0, -1] },
]
const along = (v: Vec3, s: Vec3) => Math.abs(v[0] * s[0] + v[1] * s[1] + v[2] * s[2])

export interface Skin { geo: THREE.BufferGeometry; map: THREE.DataTexture; bones: string[] }
const skins = new Map<string, Skin>()

/** Paints and builds a set of boxes once per key. Every body with the same key shares it. */
export function skinOf(key: string, seed: number, px: number, make: () => readonly BoxPart[]): Skin {
  const known = skins.get(key)
  if (known) return known
  const parts = make(), bones = [...new Set(parts.map((p) => p.bone))]
  // Shelves of faces, tallest first. Every face gets a border of its own colours, so smaller versions of the picture do not mix neighbours.
  const cells = parts.flatMap((part, i) => FACES.map((f) => ({ part, i, f, w: Math.max(1, Math.round(along(f.u, part.size))), h: Math.max(1, Math.round(along(f.v, part.size))), x: 0, y: 0 })))
  const area = cells.reduce((n, c) => n + (c.w + 4) * (c.h + 4), 0), W = area > 14000 ? 256 : area > 3600 ? 128 : 64
  let x = 0, y = 0, tall = 0
  for (const c of [...cells].sort((a, b) => b.h - a.h || b.w - a.w)) {
    const w = Math.ceil((c.w + 2) / 4) * 4, h = Math.ceil((c.h + 2) / 4) * 4
    if (x + w > W) { x = 0; y += tall; tall = 0 }
    c.x = x + 1; c.y = y + 1; x += w; tall = Math.max(tall, h)
  }
  const H = 2 ** Math.ceil(Math.log2(y + tall)), data = new Uint8Array(W * H * 4)
  const at = (px: number, py: number) => (py * W + px) * 4
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [], who: number[] = [], how: number[] = []
  const q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), n = new THREE.Vector3()
  for (const c of cells) {
    const { part, f } = c, [sx, sy, sz] = part.size, g = part.grow ?? 0, hx = sx / 2 + g, hy = sy / 2 + g, hz = sz / 2 + g
    part.paint(new SkinPen(data, W, c.x, c.y, c.w, c.h, new Rng(seed * 7919 + c.i * 131 + FACES.indexOf(f) * 17 + 1)), f.face)
    for (let j = -1; j <= c.h; j++) for (let i = -1; i <= c.w; i++) if (i < 0 || j < 0 || i === c.w || j === c.h) { const from = at(c.x + clamp(i, 0, c.w - 1), c.y + clamp(j, 0, c.h - 1)), to = at(c.x + i, c.y + j); if (c.x + i < W && c.y + j < H) data.copyWithin(to, from, from + 4) }
    if (part.turn) q.setFromEuler(e.set(...part.turn)); else q.identity()
    const b = pos.length / 3
    n.set(...f.n).applyQuaternion(q)
    for (const [i, j] of [[0, 0], [1, 0], [1, 1], [0, 1]] as const) {
      v.set((f.at[0] + f.u[0] * 2 * i + f.v[0] * 2 * j) * hx, (f.at[1] + f.u[1] * 2 * i + f.v[1] * 2 * j) * hy, (f.at[2] + f.u[2] * 2 * i + f.v[2] * 2 * j) * hz).applyQuaternion(q)
      pos.push((v.x + part.at[0]) * px, (v.y + part.at[1]) * px, (v.z + part.at[2]) * px); nor.push(n.x, n.y, n.z)
      uv.push((c.x + (i ? c.w - 0.02 : 0.02)) / W, (c.y + (j ? c.h - 0.02 : 0.02)) / H)
      who.push(bones.indexOf(part.bone), 0, 0, 0); how.push(1, 0, 0, 0)
    }
    idx.push(b, b + 2, b + 1, b, b + 3, b + 2)
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(who, 4)); geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(how, 4)); geo.setIndex(idx)
  const map = pixelMap(data, W, H, true)
  const skin = { geo, map, bones }
  skins.set(key, skin)
  return skin
}

/** Texture without smoothing. Alpha below 255 means the pixel shines by itself. */
export function pixelMap(data: Uint8Array, w: number, h: number, mips = false) {
  const t = new THREE.DataTexture(data as Uint8Array<ArrayBuffer>, w, h)
  t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter; t.minFilter = mips ? THREE.NearestMipmapLinearFilter : THREE.NearestFilter; t.generateMipmaps = mips
  t.needsUpdate = true
  return t
}

// ---- Material ----------------------------------------------------------------

export type LifeMaterial = THREE.MeshLambertMaterial & { flash: { value: THREE.Vector4 }; lit: { value: THREE.Vector2 } }

/**
 * Pixel skin under the light of its cell. lit is [sky, torch]: sunlight and the
 * light of the sky fade with the first, a warm light grows with the second. So a
 * miner next to a torch looks the same at noon and at midnight.
 */
export function lifeMaterial(map: THREE.Texture): LifeMaterial {
  const m = new THREE.MeshLambertMaterial({ map }) as LifeMaterial
  m.flash = { value: new THREE.Vector4(1, 1, 1, 0) }
  m.lit = { value: new THREE.Vector2(1, 0) }
  m.onBeforeCompile = (s) => {
    s.uniforms.uFlash = m.flash; s.uniforms.uLit = m.lit; s.uniforms.uTorch = glow.torch; s.uniforms.uDay = glow.day
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec4 uFlash; uniform vec2 uLit; uniform vec3 uTorch; uniform float uDay; float gShine = 0.;')
      .replace('#include <map_fragment>', 'vec4 texel = texture2D(map, vMapUv); gShine = 1. - texel.a; diffuseColor.rgb *= texel.rgb;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        float open = uLit.x * uLit.x;
        reflectedLight.directDiffuse *= smoothstep(.02, .5, uLit.x);
        vec3 torch = ${torchLight('uLit.y', 'open')} * (.82 + .18 * normalize(vNormal).y);
        reflectedLight.indirectDiffuse = reflectedLight.indirectDiffuse * mix(.03, 1., open) + BRDF_Lambert(diffuseColor.rgb) * (torch + ${floorLight('open')});
        totalEmissiveRadiance += diffuseColor.rgb * gShine * 2.6;
        totalEmissiveRadiance = mix(totalEmissiveRadiance, uFlash.rgb * .9, uFlash.a);
        reflectedLight.directDiffuse *= 1. - uFlash.a; reflectedLight.indirectDiffuse *= 1. - uFlash.a * .8;`)
  }
  m.customProgramCacheKey = () => 'blocky-life'
  return m
}

/** Moves a material's light toward the light at a point. Rate 0 sets it at once. */
export function relight(m: LifeMaterial, p: { x: number; y: number; z: number }, dt: number) {
  const l = lightOf(p), k = dt > 0 ? 1 - Math.exp(-7 * dt) : 1, v = m.lit.value
  v.x += (l.sky - v.x) * k; v.y += (l.block - v.y) * k
}

/** A skinned mesh on ready bones. The skin stays shared, the material is its own. */
export function skinMesh(skin: Skin, bones: Record<string, THREE.Bone>, tall: number): { mesh: THREE.SkinnedMesh; material: LifeMaterial } {
  const material = lifeMaterial(skin.map), mesh = new THREE.SkinnedMesh(skin.geo, material)
  mesh.castShadow = mesh.receiveShadow = true; mesh.userData.sharedGeometry = true; mesh.userData.ownMaterial = true
  mesh.bind(new THREE.Skeleton(skin.bones.map((n) => { const b = bones[n]; if (!b) throw new Error(`A painted box hangs on the unknown bone "${n}"`); return b })), new THREE.Matrix4())
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, tall * 0.5, 0), tall * 1.25)
  return { mesh, material }
}
export const asClay = (m: LifeMaterial) => m as unknown as ClayMaterial
/** A speck of a body. Drawn behind the title, it gets the shader of all bodies ready, so the first run does not stutter. */
export function speck(): THREE.SkinnedMesh {
  const bone = new THREE.Bone(), { mesh } = skinMesh(skinOf('speck', 1, PX, () => [{ bone: 'root', at: [0, 1, 0], size: [2, 2, 2], paint: (p) => p.cloth('#808080') }]), { root: bone }, 0.1)
  mesh.add(bone); mesh.scale.setScalar(1e-3); mesh.frustumCulled = false
  return mesh
}

// ---- Steps -------------------------------------------------------------------

export interface Step { /** Leg angle, forward is above 0. */ angle: number; /** Lift of the foot in metres. */ lift: number; down: boolean }
/**
 * Where a stiff leg is in its step. `t` is 0 to 1 through the cycle and the foot
 * stands for the first `duty` of it. While it stands it moves back exactly as fast
 * as the body moves forward, so feet do not slide. `half` is half the depth of the
 * foot: a box rolls over its heel and then over its toes.
 */
export function step(t: number, duty: number, stride: number, leg: number, half: number, high: number, out: Step): Step {
  const u = t - Math.floor(t)
  let x: number
  out.down = u < duty
  if (out.down) { x = stride * (0.5 - u / duty); out.lift = 0 }
  else {
    // The way forward leaves and lands at ground speed.
    const s = (u - duty) / (1 - duty), m = -stride * ((1 - duty) / duty), s2 = s * s, s3 = s2 * s
    x = stride * -0.5 * (2 * s3 - 3 * s2 + 1) + m * (s3 - 2 * s2 + s) + stride * 0.5 * (-2 * s3 + 3 * s2) + m * (s3 - s2)
    out.lift = Math.sin(s * Math.PI) ** 1.5 * high
  }
  let a = Math.asin(clamp(x / leg, -0.92, 0.92))
  for (let i = 0; i < 2; i++) a -= (leg * Math.sin(a) + Math.sign(a) * half * (1 - Math.cos(a)) - x) / (leg * Math.cos(a) + half * Math.abs(Math.sin(a)))
  out.angle = a
  return out
}
/** How far below its hip a stiff leg reaches at an angle, lowest corner of the foot included. */
export const reachOf = (angle: number, leg: number, half: number) => leg * Math.cos(angle) + half * Math.abs(Math.sin(angle))
