import * as THREE from 'three'
import { clamp, damp, smooth, type ColorLike } from '../engine/math'
import type { Weapon } from '../engine/models'
import { drawOnTop } from '../engine/render'
import type { Ctx } from '../engine/types'
import { Blocks } from './blocks'
import { lifeWorld, lightOf } from './life'
import { cubeGeometry } from './matter'
import { attach } from './part'
import { looseMaterial, type LooseMaterial } from './shade'
import { itemPaint, Pen, ramp, tiles } from './textures'
import type { BlockWorld } from './world'

// Things in the hand: blocks as small cubes, tools and food as their picture with
// one pixel of depth. The same models go into the hand of a boxBody.

const shapes = new Map<string, THREE.BufferGeometry>(), C = new THREE.Color()
let own: Blocks | undefined
const world = () => lifeWorld() as unknown as BlockWorld | null
const known = () => world()?.blocks ?? (own ??= new Blocks())
const texture = { get value() { return tiles.texture() }, set value(_t) { /* always the newest */ } }

class Quads {
  pos: number[] = []; nor: number[] = []; col: number[] = []; glow: number[] = []; idx: number[] = []
  add(a: number[], u: number[], v: number[], n: readonly [number, number, number], c: number, shine = 0) {
    const b = this.pos.length / 3
    C.setHex(c, THREE.SRGBColorSpace)
    for (const [i, j] of [[0, 0], [0, 1], [1, 1], [1, 0]] as const) { this.pos.push(a[0]! + u[0]! * i + v[0]! * j, a[1]! + u[1]! * i + v[1]! * j, a[2]! + u[2]! * i + v[2]! * j); this.nor.push(...n); this.col.push(C.r, C.g, C.b); this.glow.push(-1, 0, shine) }
    this.idx.push(b, b + 1, b + 2, b, b + 2, b + 3)
  }
  build() {
    const g = new THREE.BufferGeometry(), n = this.pos.length / 3
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3)); g.setAttribute('aTile', new THREE.Float32BufferAttribute(this.glow, 3)); g.setAttribute('aPx', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2)); g.setIndex(this.idx)
    return g
  }
}
/** A picture with depth. One pixel is 1/16 of a metre, the middle is at 0, it faces +Z. */
function extrude(p: Pen, shine: (x: number, y: number) => number): THREE.BufferGeometry {
  const q = new Quads(), k = 1 / 16, t = k / 2, dark = (c: number) => (((c >> 16) * 0.82) << 16) | ((((c >> 8) & 255) * 0.82) << 8) | ((c & 255) * 0.86)
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    if (!p.solid(x, y)) continue
    const c = p.get(x, y), s = shine(x, y), X = (x - 8) * k, Y = (8 - y) * k
    // Equal pixels in a row are one face.
    if (x === 0 || !p.solid(x - 1, y) || p.get(x - 1, y) !== c || shine(x - 1, y) !== s) { let n = 1; while (x + n < 16 && p.solid(x + n, y) && p.get(x + n, y) === c && shine(x + n, y) === s) n++; q.add([X, Y, t], [n * k, 0, 0], [0, -k, 0], [0, 0, 1], c, s); q.add([X + n * k, Y, -t], [-n * k, 0, 0], [0, -k, 0], [0, 0, -1], c, s) }
    if (!p.solid(x + 1, y)) q.add([X + k, Y, t], [0, 0, -k], [0, -k, 0], [1, 0, 0], dark(c), s)
    if (!p.solid(x - 1, y)) q.add([X, Y, -t], [0, 0, k], [0, -k, 0], [-1, 0, 0], dark(c), s)
    if (!p.solid(x, y - 1)) q.add([X, Y, -t], [k, 0, 0], [0, 0, k], [0, 1, 0], c, s)
    if (!p.solid(x, y + 1)) q.add([X, Y - k, t], [k, 0, 0], [0, 0, -k], [0, -1, 0], dark(c), s)
  }
  return q.build()
}

/** True for things that are held as a cube. */
const cubic = (name: string) => { const b = known(); return b.has(name) && ['cube', 'leaves', 'glass', 'chest', 'cactus', 'farm', 'fence'].includes(b.of(name).shape) }
function shapeFor(name: string): THREE.BufferGeometry {
  const b = known(), of = b.has(name) ? b.of(name) : null, key = of ? `${name}|${of.top}|${of.side}|${tiles.version}` : name, ready = shapes.get(key)
  if (ready) return ready
  let g: THREE.BufferGeometry
  if (of && cubic(name)) g = cubeGeometry(of, 1)
  else {
    const paint = of ? null : itemPaint(name), p = new Pen(16, 5)
    if (paint) paint(p); else if (of) p.data.set(tiles.pens[of.top]!.data); else throw new Error(`Unknown thing "${name}". Use a block, a tool like iron_pick, or: bread, bucket, stick, coal, copper, iron, gold, opal, wheat, seeds, apple, meat, roast, leather, bone, feather, coin`)
    g = extrude(p, of && of.light && of.shape === 'torch' ? (_x, y) => (y < 8 ? 1 : 0) : () => 0)
  }
  g.computeBoundingSphere(); shapes.set(key, g)
  return g
}

export type HeldMesh = THREE.Mesh<THREE.BufferGeometry, LooseMaterial>
/** Model of a block or a thing, one metre large, middle at 0. Its light is material.lit.value: [sky, torch]. */
export function itemMesh(name: string, size = 1): HeldMesh {
  const m = new THREE.Mesh(shapeFor(name), looseMaterial(texture)) as HeldMesh
  m.scale.setScalar(size); m.castShadow = true; m.userData.sharedGeometry = true; m.userData.ownMaterial = true
  return m
}

/**
 * Material for a thing of your own that has the light of its place, like armor, a boat or an arrow: relight(material, position, dt) in every
 * update. The shape needs color, aPx (zeros) and aTile: [-1, 0, shine]. Its shader is that of everything held, so it is ready since the title.
 */
export const thingMaterial = (): LooseMaterial => looseMaterial(texture)

/** A block or a tool for the hand of a boxBody: body.hold(blockTool('iron_pick')). */
export function blockTool(name: string): Weapon {
  const object = new THREE.Group(), tip = new THREE.Object3D(), root = new THREE.Object3D(), m = itemMesh(name, 1), tool = /(pick|axe|shovel|sword|hoe)$/.test(name), kind = name.replace(/^.*_/, '')
  if (cubic(name)) { m.scale.setScalar(0.3); m.position.set(0, 0.05, 0.17); tip.position.set(0, 0.2, 0.2) }
  else if (tool || name === 'stick' || name === 'bone') {
    // The handle runs along the diagonal of the picture. Turned up, its edge points forward.
    m.scale.setScalar(0.8); m.rotation.set(0, -Math.PI / 2, Math.PI / 4, 'YXZ'); m.position.set(0, 0.36, 0); tip.position.set(0, 0.85, 0); root.position.set(0, 0.5, 0)
  } else if (name === 'torch') {
    // The fist holds the lower end, the flame stands above the hand.
    m.scale.setScalar(0.95); m.rotation.y = -Math.PI / 2; m.position.set(0, 0.36, 0.02); tip.position.set(0, 0.55, 0)
  } else { m.scale.setScalar(0.42); m.rotation.y = -Math.PI / 2; m.position.set(0, 0.12, 0.04); tip.position.set(0, 0.3, 0) }
  object.add(m, tip, root)
  return { kind: (kind === 'pick' ? 'pickaxe' : tool ? kind : 'club') as Weapon['kind'], object, tip, root, fore: null, stance: tool ? 'melee' : 'torch', clips: ['pick', 'shovel', 'axe', 'hoe'].includes(kind) ? ['chop'] : ['slash', 'slash2'] }
}

export interface HandOptions { /** Colour of the hand. */ skin?: ColorLike; /** Colour of the sleeve. */ sleeve?: ColorLike; /** How far to the right, 1 is normal. A negative number is the left hand. */ side?: number }
/** Where a thing sits in the hand and how it leans, in the view: x right, y up, z back. */
const POSES = {
  cube: { size: 0.27, at: [0.0, 0.15, -0.06], turn: [0.08, 0.72, 0] }, tool: { size: 0.53, at: [0.012, 0.172, -0.115], turn: [0.12, 1.95, 0.32] }, flat: { size: 0.34, at: [0.03, 0.05, -0.05], turn: [0.05, 0.42, 0.06] }, bow: { size: 0.6, at: [0.07, 0.01, -0.12], turn: [0, 1.75, 0.1] }, torch: { size: 0.66, at: [0.0, 0.16, -0.05], turn: [-0.12, 0.6, 0.1] },
} as const

/** The player's own arm in the first person. Make it in startRun after ctx.firstPerson. */
export class BlockHand {
  readonly object = new THREE.Group()
  /** Name of what is held, or null for the bare hand. */
  name: string | null = null
  private arm: THREE.Mesh; private material: LooseMaterial; private item: HeldMesh | null = null; private next: string | null = null; private raise = 0
  private t = 1; private long = 0.3; private on = false; private phase = 0; private yaw = 0; private pitch = 0; private sx = 0; private sy = 0; private fall = 0; private pull = 0; private side: number

  constructor(private ctx: Ctx, o: HandOptions = {}) {
    this.side = o.side ?? 1
    this.material = looseMaterial(texture)
    const skin = ramp(o.skin ?? '#c98d62', 5, 0.02), cloth = ramp(o.sleeve ?? ctx.theme.primary, 5, 0.022), k = 0.2 / 4, long = 14, q = new Quads(), r = new Pen(16, 11).rng
    const tone = (z: number, edge: boolean) => (z < 3 ? skin[clamp(r.int(1, 3) - (edge ? 1 : 0), 0, 4)]! : z === 3 ? cloth[4]! : cloth[clamp(r.int(1, 3) - (edge ? 1 : 0), 0, 4)]!)
    // A box of pixels: the fist is at 0, the arm runs back along +Z.
    for (let z = 0; z < long; z++) for (let i = 0; i < 4; i++) {
      const a = (i - 2) * k, d = z * k, e = i === 0 || i === 3
      q.add([a, 2 * k, d], [k, 0, 0], [0, 0, k], [0, 1, 0], tone(z, e)); q.add([a, -2 * k, d + k], [k, 0, 0], [0, 0, -k], [0, -1, 0], tone(z, e))
      q.add([-2 * k, a + k, d], [0, 0, k], [0, -k, 0], [-1, 0, 0], tone(z, e)); q.add([2 * k, a + k, d + k], [0, 0, -k], [0, -k, 0], [1, 0, 0], tone(z, e))
    }
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) q.add([(2 - i) * k, (2 - j) * k, 0], [-k, 0, 0], [0, -k, 0], [0, 0, -1], skin[r.int(1, 3)]!)
    this.arm = new THREE.Mesh(q.build(), this.material)
    this.arm.scale.setScalar(0.72); this.arm.rotation.set(0.86, 0.5, 0, 'YXZ')
    this.object.add(this.arm); drawOnTop(this.object); ctx.camera.add(this.object); ctx.smooth(this.object)
    this.yaw = ctx.player?.yaw ?? 0; this.step(0)
  }
  /** Takes a block or a thing into the hand. null is the bare hand. */
  hold(name: string | null) { if (name === this.next) return this; if (name) shapeFor(name); this.next = name; const w = world(); if (w) { w.tool = name; w.carried = name && w.blocks.has(name) ? w.blocks.of(name).light : 0 } return this }
  /** Something the arm wears, like a cuff, made for thingMaterial(). It takes the material of the arm and with it its light, and lies over it at once. */
  wear(m: THREE.Mesh) { m.material = this.material; this.arm.add(m); drawOnTop(m); return this }
  /** One stroke, for placing, hitting and eating. */
  swing(seconds = 0.3) { if (this.t > 0.55) { this.t = 0; this.long = seconds } return this }
  /** Keeps swinging while on is true. Call it every update with the state of the dig button. */
  work(on: boolean) { this.on = on; return this }
  step(dt: number) {
    if (this.name !== this.next || (!this.item && this.name)) { this.raise -= dt * 7; if (this.raise <= 0) this.put() } else this.raise = Math.min(1, this.raise + dt * 6)
    const p = this.ctx.player, speed = p ? Math.hypot(p.velocity.x, p.velocity.z) : 0, ground = p?.grounded ?? true, go = ground ? clamp(speed / 5.5) : 0
    this.phase += dt * (3.4 + speed * 0.95) * (go > 0.05 ? 1 : 0)
    let turn = p ? p.yaw - this.yaw : 0; if (Math.abs(turn) > 1) turn = 0
    if (dt > 0) { this.sx = damp(this.sx, clamp(turn * 1.3, -0.09, 0.09), 13, dt); this.sy = damp(this.sy, clamp(p ? (p.pitch - this.pitch) * 1.2 : 0, -0.07, 0.07), 13, dt); this.fall = damp(this.fall, ground ? 0 : clamp(-(p?.velocity.y ?? 0) * 0.006, -0.05, 0.05), 9, dt); this.pull = damp(this.pull, go, 8, dt) }
    this.yaw = p?.yaw ?? 0; this.pitch = p?.pitch ?? 0
    if (this.t < 1) this.t = Math.min(1, this.t + dt / this.long)
    if (this.t >= 1 && this.on) { this.t = 0; this.long = 0.29 }
    // Quick on the way in, slow on the way back.
    const s = this.t, hit = s < 0.32 ? smooth(s / 0.32) : 1 - smooth((s - 0.32) / 0.68), over = Math.sin(s * Math.PI), low = 1 - smooth(this.raise), wide = clamp(innerWidth / innerHeight / 1.5, 0.52, 1), a = this.pull
    this.object.position.set((0.4 * this.side * wide + Math.cos(this.phase) * 0.016 * a) - hit * 0.2 * this.side * wide * wide + this.sx * 0.6, -0.345 - Math.abs(Math.sin(this.phase)) * 0.022 * a + over * 0.05 - hit * 0.06 - low * 0.45 + this.sy * 0.5 + this.fall, -0.66 - hit * 0.13)
    this.object.rotation.set(-hit * 0.72 + this.sy * 0.8, hit * 0.34 * this.side + this.sx, hit * 0.42 * this.side * wide + Math.sin(this.phase) * 0.012 * a, 'YXZ')
    const l = lightOf(this.ctx.camera.getWorldPosition(P)), v = this.material.lit.value, r = dt > 0 ? 1 - Math.exp(-8 * dt) : 1
    v.x += (l.sky - v.x) * r; v.y += (Math.max(l.block, this.name === 'torch' ? 0.72 : 0) - v.y) * r
  }
  private put() {
    this.item?.removeFromParent(); this.item?.material.dispose(); this.item = null; this.raise = 0; this.name = this.next
    const n = this.name
    if (!n) return
    const m = (this.item = itemMesh(n)), pose = cubic(n) ? POSES.cube : /(pick|axe|shovel|sword|hoe|stick|bone)$/.test(n) ? POSES.tool : n === 'torch' ? POSES.torch : n === 'bow' ? POSES.bow : POSES.flat
    m.scale.setScalar(pose.size); m.position.set(pose.at[0] * this.side, pose.at[1], pose.at[2]); m.rotation.set(pose.turn[0], pose.turn[1], pose.turn[2], 'YXZ')
    m.material.lit = this.material.lit; this.object.add(m); drawOnTop(this.object)
  }
  dispose() { this.object.removeFromParent(); this.item?.material.dispose(); this.material.dispose(); this.arm.geometry.dispose(); const w = world(); if (w) { w.carried = 0; w.tool = null } }
}
const P = new THREE.Vector3()
/** Arm with a held block or tool: const hand = blockHand(ctx); hand.hold('iron_pick'); hand.work(digging). */
export const blockHand = (ctx: Ctx, o: HandOptions = {}): BlockHand => attach(ctx, new BlockHand(ctx, o))
