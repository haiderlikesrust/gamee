import * as THREE from 'three'
import type { Ctx } from '../../engine/types'
import { realLight } from '../light'
import type { RealRenderer } from '../lens'
import { BLACK, YELLOW } from './ploot'
import { lift } from './bike'
import { livery, type PaintJob } from './livery'
import { RIDER_BONES, riderRig, riderSkins, type RiderSkins } from './riderpaint'
import type { HeroState, Livery, Mirror } from './types'

// The rider of the motorbike: loadRider(), then rider(ctx, data, ...), hang `object` into the
// bike with identity and call pose() once a picture after the bike has been updated.
// The file comes from assets-source/bike (rider-form, -cloth, -look, -build in Blender, then rider-pack.ts).
//
// +z forward, +x left, y up, metres; the origin is that of the bike: on the ground between the
// axles. He is bound in the riding pose. His spine is led by a few numbers (chest down, sitting
// up, hanging off, looking), arms and legs are then reached to grips and pegs exactly.

type V3 = [number, number, number]
interface Group { name: string; skin: number; mirror: boolean; corners: number; indices: number; pos: number; nor: number; uv: number; rig: number; index: number }
interface Head { min: V3; span: V3; metres: number; levels: Group[][]; shadow: { corners: number; indices: number; pos: number; rig: number; index: number }; pics: { name: string; size: number; at: number; bytes: number }[]; bones: string[]; parent: number[]; pivots: V3[]; places: { grip: V3; gripAxis: V3; peg: V3; toe: V3; sole: V3; knuckle: V3; slider: V3; sliderOut: V3; eye: V3; face: V3; crown: V3 } }
interface Caster { rest: Float32Array; bone: Uint8Array; weight: Float32Array; index: Uint16Array }
export interface RiderData { levels: THREE.BufferGeometry[]; far: THREE.BufferGeometry; caster: Caster; head: Pick<Head, 'pivots' | 'parent' | 'places' | 'metres'>; shape: THREE.Texture; look: THREE.Texture }

const steps = (b: Uint8Array, at: number, n: number, wide: number): Uint16Array => { const o = new Uint16Array(n * wide), all = n * wide; let k = at; for (let j = 0; j < wide; j++) { let v = 0; for (let i = 0; i < n; i++, k++) { const z = b[k]! | (b[k + all]! << 8), d = z & 1 ? 65535 - (z >> 1) : z >> 1; v = (v + d) & 65535; o[i * wide + j] = v } } return o }
const bytes = (b: Uint8Array, at: number, n: number, wide: number): Uint8Array => { const o = new Uint8Array(n * wide); let k = at; for (let j = 0; j < wide; j++) { let v = 0; for (let i = 0; i < n; i++, k++) { v = (v + b[k]!) & 255; o[i * wide + j] = v } } return o }
const SKIN = ['suit', 'shell', 'shell'] as const

function shapeOf(b: Uint8Array, h: Head, groups: Group[]): THREE.BufferGeometry {
  const l = [...groups].sort((a, c) => Math.min(a.skin, 1) - Math.min(c.skin, 1)), sides = (g: Group) => (g.mirror ? 2 : 1), V = l.reduce((n, g) => n + g.corners * sides(g), 0), I = l.reduce((n, g) => n + g.indices * sides(g), 0)
  const pos = new Float32Array(V * 3), nor = new Int16Array(V * 4), uv = new Float32Array(V * 2), bone = new Uint8Array(V * 4), wt = new Uint8Array(V * 4), more = new Uint8Array(V * 4), index = V > 65535 ? new Uint32Array(I) : new Uint16Array(I), geo = new THREE.BufferGeometry(), skins: string[] = []; let v = 0, i = 0, from = 0, was = -1
  for (const g of l) {
    const s = Math.min(g.skin, 1); if (s !== was) { if (was >= 0) geo.addGroup(from, i - from, skins.length - 1); from = i; was = s; skins.push(SKIN[g.skin]!) }
    const P = steps(b, g.pos, g.corners, 3), N = new Int16Array(steps(b, g.nor, g.corners, 2).buffer), U = steps(b, g.uv, g.corners, 2), B = bytes(b, g.rig, g.corners, 6), X = new Uint16Array(g.indices); { let high = 0; for (let k = 0; k < g.indices; k++) { const c = b[g.index + k]! | (b[g.index + g.indices + k]! << 8); X[k] = high - c; if (!c) high++ } }
    for (let side = 0; side < sides(g); side++) {
      const flip = side === 1, base = v
      for (let k = 0; k < g.corners; k++, v++) {
        for (let a = 0; a < 3; a++) pos[v * 3 + a] = h.min[a]! + (P[k * 3 + a]! / 65528) * h.span[a]!
        let x = N[k * 2]! / 32767, y = N[k * 2 + 1]! / 32767; const z = 1 - Math.abs(x) - Math.abs(y); if (z < 0) [x, y] = [(1 - Math.abs(y)) * (x < 0 ? -1 : 1), (1 - Math.abs(x)) * (y < 0 ? -1 : 1)]
        const q = 32767 / Math.hypot(x, y, z), o = v * 4; if (g.mirror && Math.abs(pos[v * 3]!) < 1e-4) { pos[v * 3] = 0; if (Math.abs(x) < 0.3) x = 0 } if (flip) { pos[v * 3]! *= -1; x = -x } nor[o] = x * q; nor[o + 1] = y * q; nor[o + 2] = z * q
        uv[v * 2] = U[k * 2]! / 65528; uv[v * 2 + 1] = U[k * 2 + 1]! / 65528; const r = k * 6
        for (let a = 0; a < 3; a++) { const n = B[r + a]!; bone[o + a] = flip && n > 5 ? n + 9 : n } wt[o + 1] = B[r + 3]!; wt[o + 2] = B[r + 4]!; wt[o] = 255 - B[r + 3]! - B[r + 4]!; more[o] = flip ? 255 : 0; more[o + 1] = B[r + 5]!; more[o + 2] = g.skin
      }
      for (let k = 0; k < g.indices; k += 3) { index[i++] = X[k]! + base; index[i++] = X[k + (flip ? 2 : 1)]! + base; index[i++] = X[k + (flip ? 1 : 2)]! + base }
    }
  }
  geo.addGroup(from, i - from, skins.length - 1)
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setAttribute('aBone', new THREE.BufferAttribute(bone, 4)); geo.setAttribute('aWeight', new THREE.BufferAttribute(wt, 4, true)); geo.setAttribute('aMore', new THREE.BufferAttribute(more, 4, true)); geo.setIndex(new THREE.BufferAttribute(index, 1))
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.85, 0), 0.95); geo.boundingBox = new THREE.Box3(new THREE.Vector3(-0.75, 0.15, -0.75), new THREE.Vector3(0.75, 1.65, 0.65)); geo.userData.skins = skins
  return geo
}
/** Grey pictures side by side in the file become the channels of one. */
async function channels(file: Uint8Array, at: number, h: Head, names: readonly string[]): Promise<THREE.DataTexture> {
  const list = names.map((n) => h.pics.find((p) => p.name === n)!), size = list[0]!.size, data = new Uint8Array(size * size * 4).fill(255), can = new OffscreenCanvas(size, size), x = can.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' })!
  for (const [c, p] of list.entries()) {
    const m = await createImageBitmap(new Blob([new Uint8Array(file.subarray(at + p.at, at + p.at + p.bytes))], { type: 'image/webp' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); x.imageSmoothingQuality = 'high'; x.drawImage(m, 0, 0, size, size); m.close()
    const d = x.getImageData(0, 0, size, size).data; for (let i = 0, j = c; i < d.length; i += 4, j += 4) data[j] = d[i]!
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8; t.flipY = false; t.needsUpdate = true; return t
}
/** Reads a file of rider-pack.ts. */
export async function readRider(file: ArrayBuffer): Promise<RiderData> {
  const d = new DataView(file); if (d.getUint32(0, true) !== 0x45444952) throw new Error('This is not a rider')
  const small = d.getUint32(4, true), raw = new Uint8Array(file), all = new Uint8Array(await new Response(new Blob([new Uint8Array(file, 8, small)]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()), n = new DataView(all.buffer).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(all.subarray(4, 4 + n))) as Head, b = all.subarray(4 + n)
  const q = h.shadow, P = steps(b, q.pos, q.corners, 3), rest = new Float32Array(P.length), index = new Uint16Array(q.indices), r = bytes(b, q.rig, q.corners, 5), bone = new Uint8Array(q.corners * 3), weight = new Float32Array(q.corners * 3)
  for (let i = 0; i < rest.length; i++) rest[i] = h.min[i % 3]! + (P[i]! / 65504) * h.span[i % 3]!; for (let i = 0; i < index.length; i++) index[i] = b[q.index + i]! | (b[q.index + q.indices + i]! << 8)
  for (let i = 0; i < q.corners; i++) { for (let a = 0; a < 3; a++) bone[i * 3 + a] = r[i * 5 + a]!; weight[i * 3 + 1] = r[i * 5 + 3]! / 255; weight[i * 3 + 2] = r[i * 5 + 4]! / 255; weight[i * 3] = 1 - weight[i * 3 + 1]! - weight[i * 3 + 2]! }
  const [shape, look] = await Promise.all([channels(raw, 8 + small, h, ['nx', 'ny', 'nz', 'gold']), channels(raw, 8 + small, h, ['rough', 'tone', 'grain'])]), shapes = h.levels.map((l) => shapeOf(b, h, l))
  return { levels: shapes.slice(0, 3), far: shapes[3]!, caster: { rest, bone, weight, index }, head: { pivots: h.pivots, parent: h.parent, places: h.places, metres: h.metres }, shape, look }
}
let loaded: Promise<RiderData> | null = null
/** Loads him once. */
export function loadRider(_ctx?: Ctx): Promise<RiderData> { loaded ??= fetch('/game-assets/real/race/rider.bin').then(async (r) => { if (!r.ok) throw new Error('rider.bin did not load'); return readRider(await r.arrayBuffer()) }).catch((e) => { loaded = null; throw e }); return loaded }

export const PLOOT_RIDER: Livery = { base: YELLOW, second: BLACK, band: 0, number: 0 }
/** What he sits on. See race-work/bike2/interface.md: places of the controls now, in the axes of the bike. */
export interface Mount { hold(name: string, out: THREE.Matrix4): unknown }
/** The state of the bike, and what may be said about him; left out it is worked out from the rest. */
export interface RiderState extends HeroState {
  clutch?: number; gear?: number; rearBrake?: number
  /** Chest on the tank, 0 to 1. */ tuck?: number
  /** Sitting up against the wind, 0 to 1. */ sit?: number
  /** Hips beside the seat: -1 left, 1 right. */ hang?: number
  /** Where he looks, rad to the right. */ look?: number
  /** Shaken by wind and road, 0 to 1. */ shake?: number
}
/** Lying and rolling, see BikeDown in bikemove.ts. */
export interface Tumble { x: number; y: number; z: number; yaw: number; roll: number; air: number; curl: number; t: number; /** Uphill along his body, rad. */ slope?: number }

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v)), smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t) }
const vec = (a: V3) => new THREE.Vector3(...a), Y = new THREE.Vector3(0, 1, 0)
const T1 = new THREE.Vector3(), T2 = new THREE.Vector3(), T3 = new THREE.Vector3(), T4 = new THREE.Vector3(), T5 = new THREE.Vector3(), T6 = new THREE.Vector3(), Q1 = new THREE.Quaternion(), M1 = new THREE.Matrix4(), M2 = new THREE.Matrix4(), ONE = new THREE.Vector3(1, 1, 1), E = new THREE.Euler()
/** A frame from the direction of a bone and the axis of its hinge. */
function frame(along: THREE.Vector3, hinge: THREE.Vector3, out: THREE.Matrix4) { const a = T5.copy(along).normalize(), n = T6.copy(hinge).addScaledVector(a, -hinge.dot(a)).normalize(); return out.makeBasis(a, n, M3.crossVectors(a, n)) }
const M3 = new THREE.Vector3(), T7 = new THREE.Vector3(), Q2 = new THREE.Quaternion(), Q3 = new THREE.Quaternion(), N0 = new THREE.Vector3(), N1 = new THREE.Vector3()
/** How far the two fingers turn to lie on the lever: from the knuckle, and beyond the first joint. */ const REACH = [0.8, 1.72] as const
/** A number that swings to its goal like a body does. */
/** Soft noise that never repeats: -1 to 1, about one hill for each whole step of x. */
const hill = (n: number) => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return (s - Math.floor(s)) * 2 - 1 }, soft = (x: number) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return hill(i) * (1 - u) + hill(i + 1) * u }
class Swing { v = 0; constructor(public x = 0) {} to(goal: number, dt: number, quick: number, damp = 1) { const n = Math.max(1, Math.ceil(dt / 0.012)), h = Math.min(dt, 0.1) / n; for (let i = 0; i < n; i++) { this.v += ((goal - this.x) * quick * quick - 2 * damp * quick * this.v) * h; this.x += this.v * h } return this.x } set(x: number) { this.x = x; this.v = 0 } }

enum B { hips, spine1, spine2, chest, neck, head }
const SPINE = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5]] as const
const SIDE = { shoulder: 6, upper: 7, fore: 8, hand: 9, fingers: 10, thigh: 11, shin: 12, foot: 13, tips: 14 } as const

export class RaceRider {
  /** Set while the camera is at his eyes: pose() then leaves out his head. */ bare = false
  private readonly seen = new THREE.Vector3()
  readonly object = new THREE.Group(); readonly mesh: THREE.Mesh; readonly caster: THREE.Mesh; readonly half = new THREE.Vector3(0.42, 0.5, 0.52); readonly middle = new THREE.Vector3(0, 0.92, -0.04); readonly skins: RiderSkins; readonly rig = riderRig()
  /** Where each joint is and how it is turned, in the axes of the bike. */ readonly at: THREE.Vector3[]; readonly turn: THREE.Quaternion[]
  private readonly rest: THREE.Vector3[]; private readonly shadow; private job: PaintJob | null = null; private now = -1; private chosen: number | null = null; private readonly lists = new Map<THREE.BufferGeometry, THREE.Material[]>(); private readonly pos: Float32Array
  private readonly tuck = new Swing(0.35); private readonly sit = new Swing(); private readonly hang = new Swing(); private readonly look = new Swing(); private readonly push = new Swing(); private readonly bob = new Swing(); private readonly reach = [new Swing(), new Swing()]; private readonly knee1 = [new Swing(), new Swing()]; private readonly toe = [new Swing(), new Swing()]; private readonly open = [0, 0]; private readonly shrug = [new Swing(), new Swing()]; private readonly turnin = new Swing(); private readonly exit = new Swing(); private bar = 0; private tilt = 0; private gust = 1; private time = 0; private fresh = true; private home: THREE.Object3D | null = null; private readonly from: { turn: THREE.Quaternion[]; x: number; z: number; high: number } = { turn: [], x: 0, z: 0, high: 0 }; private readonly was = new THREE.Vector3(); private readonly way = new THREE.Vector3()

  constructor(private readonly ctx: Ctx, private readonly data: RiderData, private readonly o: { livery: Livery; own: boolean; mirror?: Mirror }) {
    this.rest = data.head.pivots.map(vec); this.at = this.rest.map((p) => p.clone()); this.turn = this.rest.map(() => new THREE.Quaternion())
    this.rig.shape.value = data.shape; this.rig.look.value = data.look; this.rig.size.value.set(data.head.metres, 0.008); this.skins = riderSkins(this.rig)
    this.mesh = new THREE.Mesh(data.levels[0]!); this.mesh.name = 'rider'; this.mesh.receiveShadow = true; this.object.add(this.mesh)
    const g = new THREE.BufferGeometry(); this.pos = data.caster.rest.slice(); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setIndex(new THREE.BufferAttribute(data.caster.index, 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.85, 0), 1)
    this.caster = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide })); this.caster.castShadow = true; this.caster.visible = false; this.object.add(this.caster); this.shadow = realLight(ctx).sky.shadow; this.shadow.movers.push(this.caster)
    for (const k of [this.mesh, this.caster]) k.userData.noBounce = true
    this.paint(o.livery); this.follow(); this.pose(0, SEATED)
  }
  private follow() { const n = this.chosen ?? (this.o.own ? 2 - clamp((this.ctx.renderer as unknown as RealRenderer).quality, 0, 2) : 0); if (n === this.now) return; this.now = n; const g = n > 2 ? this.data.far : this.data.levels[n]!; let l = this.lists.get(g); if (!l) { l = (g.userData.skins as ('suit' | 'shell')[]).map((s) => this.skins[s]); this.lists.set(g, l) } this.mesh.geometry = g; this.mesh.material = l }
  /** 0 the finest, 3 the one for far away. The own rider never gets the last one. */
  level(n: 0 | 1 | 2 | 3) { this.chosen = this.o.own ? Math.min(n, 2) : n; this.follow() }
  /** base: stripes, sliders, helmet. second: leather. */
  paint(o: Livery) { const old = this.job, k = (this.job = livery({ ...o, band: 0 }, 64)); this.skins.dress(k.base, k.second); old?.dispose() }

  /** Straight into the posture, without swinging there: after a jump to another place, and for pictures. */
  settle(s: RiderState, mount?: Mount) { this.sit1(); this.fresh = true; this.pose(0, s, mount) }
  update(dt: number, s: RiderState, mount?: Mount) { this.pose(dt, s, mount) }
  pose(dt: number, s: RiderState, mount?: Mount) {
    this.follow(); this.sit1(); const v = Math.abs(s.speed), now = dt <= 0 || this.fresh, go = (k: Swing, goal: number, quick: number, damp = 1) => { if (now) k.set(goal); else k.to(goal, dt, quick, damp); return k.x }; this.time += dt
    // What he does, from what the bike does.
    const bank = clamp(Math.abs(s.lean) / 0.95), wantHang = s.hang ?? Math.sign(s.lean) * smooth(0.16, 0.72, Math.abs(s.lean)), wantSit = s.sit ?? smooth(0.12, 0.75, s.brake) * smooth(6, 22, v) * (1 - 0.55 * bank) + 0.45 * smooth(6, 1, v), wantTuck = s.tuck ?? smooth(26, 58, v) * smooth(0.15, 0.7, s.gas) * (1 - bank) * (1 - s.brake)
    const hang = go(this.hang, clamp(wantHang, -1, 1), 7, 0.95), sit = go(this.sit, clamp(wantSit), 7.5, 0.8), tuck = go(this.tuck, clamp(wantTuck) * (1 - clamp(sit)), 5, 1), look = go(this.look, clamp(s.look ?? s.lean * 0.75 + s.steer * -0.5, -0.8, 0.8), 6, 1), side = Math.abs(hang)
    // Weight: thrown forward by the brake, back by the engine, up and down by the road.
    let up = 0; if (!now) { this.object.updateWorldMatrix(true, false); T1.setFromMatrixPosition(this.object.matrixWorld); T2.copy(T1).sub(this.was).divideScalar(Math.max(dt, 1e-3)); up = clamp((T2.y - this.way.y) / Math.max(dt, 0.008), -60, 60); if (T2.distanceTo(this.way) > 40) up = 0; this.way.copy(T2); this.was.copy(T1) } else { this.object.updateWorldMatrix(true, false); this.was.setFromMatrixPosition(this.object.matrixWorld); this.way.set(0, 0, 0) }
    const push = go(this.push, s.brake * smooth(2, 15, v) - s.gas * 0.55 * smooth(60, 5, v), 9, 0.55), bob = go(this.bob, clamp(-up * 0.0011, -0.035, 0.03), 22, 0.35), sh = (s.shake ?? smooth(28, 80, v) * 0.5) * (now ? 0 : 1), t = this.time, w1 = soft(t * 21) * 0.6 + soft(t * 37 + 9) * 0.4, breath = Math.sin(t * 1.9) * (1 - smooth(5, 30, v))
    // What the air does to him: it grows with the square of the speed, comes in gusts of uneven length, is worst when he sits up and beside the screen, and half as strong behind it.
    const live = now ? 0 : 1, gust = (this.gust = 0.45 + 0.9 * Math.max(0, 0.5 + 0.5 * soft(t * 0.9) + 0.45 * soft(t * 2.7 + 5)) ** 1.5), air = live * smooth(16, 74, v) * (1 - 0.55 * tuck + 0.45 * sit + 0.3 * side) * gust, a1 = soft(t * 13.3 + 3) * 0.65 + soft(t * 23.7) * 0.35, a2 = soft(t * 10.9 + 31) * 0.65 + soft(t * 19.1 + 7) * 0.35, a3 = soft(t * 8.3 + 57), slow = soft(t * 0.62 + 2), slow2 = soft(t * 0.47 + 40), busy = live * smooth(6, 25, v)
    // His hands work: a turn of the bar goes through the arms into the shoulders. His head goes on round when the bend opens.
    const rate = now ? 0 : clamp((s.steer - this.bar) / Math.max(dt, 0.004), -2, 2), comes = now ? 0 : clamp((Math.abs(s.lean) - this.tilt) / Math.max(dt, 0.004), -2, 2); this.bar = s.steer; this.tilt = Math.abs(s.lean); const arms = go(this.turnin, clamp(rate * 0.55 + busy * (0.32 * soft(t * 1.7 + 12) + 0.18 * soft(t * 4.3)), -1, 1), 15, 0.6), opens = go(this.exit, clamp(-comes * 1.1) * smooth(0.2, 0.6, bank), 5, 1) * Math.sign(s.lean)

    // Trunk. Turns about x: forward down is > 0. About y: to the left is > 0. About z: left side up is > 0.
    const { rest, at, turn } = this, inwards = -hang // +1: to the left
    const set = (b: number, from: number, x: number, y: number, z: number) => { turn[b]!.setFromEuler(E.set(x, y, z, 'YZX')); if (from >= 0) at[b]!.copy(rest[b]!).sub(rest[from]!).applyQuaternion(turn[from]!).add(at[from]!) }
    at[B.hips]!.copy(rest[B.hips]!); at[B.hips]!.x += inwards * 0.25; at[B.hips]!.x += busy * 0.007 * slow * (0.4 + side); at[B.hips]!.y += -0.040 * side * side + 0.012 * sit + bob * 0.55; at[B.hips]!.z += -0.028 * (1 - side) - 0.085 * tuck + busy * 0.006 * slow2 + 0.030 * push * (1 - side) + 0.02 * side
    const rise = -0.46 * sit * (1 - 0.35 * side), down = 0.22 * tuck, roll = -inwards * 0.30, face = -inwards * -0.10
    set(B.hips, -1, rise * 0.55 + down * 0.1 + 0.03 * push, face, roll * 0.9)
    set(B.spine1, B.hips, rise * 0.75 + down * 0.5 + 0.02 * push, inwards * -0.20, roll * 0.85 + busy * 0.008 * slow); set(B.spine2, B.spine1, rise * 0.95 + down + 0.02 * push + breath * 0.004 - bob * 0.5, inwards * -0.30 + arms * 0.012, roll * 0.75 + busy * 0.012 * slow)
    set(B.chest, B.spine2, rise * 1.12 + down * 1.6 + 0.03 * push + w1 * 0.004 * sh - bob * 0.9 - 0.006 * air * (1 + a3), inwards * -0.24 + arms * 0.022 + a2 * 0.004 * air, roll * 0.70 + busy * 0.012 * slow2)
    // Head: looks along the road, keeps half level, is pulled back by the wind when he sits up.
    const level = clamp(s.lean * 0.5, -0.5, 0.5), gaze = -(look + 0.16 * opens + busy * 0.035 * slow2)
    set(B.neck, B.chest, rise * 0.55 + 0.42 * tuck - air * (0.022 * (1 + a3 * 0.6) - 0.055 * a1) - bob * 1.1, gaze * 0.35 + inwards * -0.05 + a2 * 0.03 * air, roll * 0.4 - level * 0.35 + a2 * 0.062 * air)
    set(B.head, B.neck, -0.05 - 0.13 * tuck + 0.10 * sit + 0.07 * push + bob * 0.8 + a1 * 0.026 * air, gaze + soft(t * 7.1 + 80) * 0.018 * air, -level + a3 * 0.03 * air)

    // Controls: where grips and pegs are now.
    for (const k of [0, 1]) {
      const l = k ? -1 : 1, o = k * 9, p = this.data.head.places, left = !k, name = left ? 'left' : 'right', S = SIDE
      const flip = (a: V3, out: THREE.Vector3) => out.set(a[0] * l, a[1], a[2])
      // Hand. The bar turns it; of the twist of the throttle it makes only a part, the rest is in the fingers.
      const grip = flip(p.grip, new THREE.Vector3()), axis = flip(p.gripAxis, new THREE.Vector3()).normalize(), q = new THREE.Quaternion(), place = new THREE.Vector3()
      if (mount) {
        mount.hold(`grip ${name}`, M1); place.setFromMatrixPosition(M1); T1.setFromMatrixColumn(M1, 0).multiplyScalar(l).normalize(); q.setFromUnitVectors(axis, T1)
        T2.copy(Y).addScaledVector(axis, -axis.y).normalize().applyQuaternion(q); T3.setFromMatrixColumn(M1, 1).normalize(); const a = Math.atan2(T4.crossVectors(T2, T3).dot(T1), T2.dot(T3)); q.premultiply(Q1.setFromAxisAngle(T1, clamp(a, -1.4, 1.4) * 0.35))
      } else { q.setFromAxisAngle(T1.set(0, 0.93101, -0.365), s.steer); place.copy(grip).sub(T2.set(0, 0.82898, 0.4813)).applyQuaternion(q).add(T2) }
      const wrist = T1.copy(rest[S.hand + o]!).sub(grip).applyQuaternion(q).add(place).clone(); turn[S.hand + o]!.copy(q); at[S.hand + o]!.copy(wrist)
      // Two fingers go to the lever: they stretch and hook over it. Off the gas they wait on the brake.
      const pull = left ? s.clutch ?? 0 : s.brake, r = go(this.reach[k]!, pull > 0.03 ? 1.03 - 0.15 * pull : left ? 0 : smooth(6, 14, v) * smooth(0.2, 0.04, s.gas), 17, 0.9), hinge = T2.copy(axis).applyQuaternion(q); turn[S.fingers + o]!.setFromAxisAngle(hinge, -l * REACH[0] * r).multiply(q); at[S.fingers + o]!.copy(rest[S.fingers + o]!).sub(rest[S.hand + o]!).applyQuaternion(q).add(wrist)
      turn[S.tips + o]!.setFromAxisAngle(hinge, -l * REACH[1] * r).multiply(q); at[S.tips + o]!.copy(rest[S.tips + o]!).sub(rest[S.fingers + o]!).applyQuaternion(turn[S.fingers + o]!).add(at[S.fingers + o]!)
      // Shoulder: it follows the chest and gives way to a hand that is far off.
      turn[S.shoulder + o]!.copy(turn[B.chest]!); at[S.shoulder + o]!.copy(rest[S.shoulder + o]!).sub(rest[B.chest]!).applyQuaternion(turn[B.chest]!).add(at[B.chest]!)
      const give = go(this.shrug[k]!, clamp(up * 0.0011 + 0.012 * arms * l * busy, -0.03, 0.03), 13 + k * 1.5, 0.32), joint = T2.copy(rest[S.upper + o]!).sub(rest[B.chest]!).applyQuaternion(turn[B.chest]!).add(at[B.chest]!).clone(); joint.y -= give * 0.8; joint.z += 0.012 * arms * l * busy; joint.y += 0.0035 * air * soft(t * 9.7 + k * 40)
      const l1 = rest[S.upper + o]!.distanceTo(rest[S.fore + o]!), l2 = rest[S.fore + o]!.distanceTo(rest[S.hand + o]!), far = joint.distanceTo(wrist) - (l1 + l2) * 0.965
      if (far > 0) { T3.copy(wrist).sub(joint).setLength(far); joint.add(T3); Q1.setFromUnitVectors(T4.copy(joint).sub(T3).sub(at[S.shoulder + o]!).normalize(), T5.copy(joint).sub(at[S.shoulder + o]!).normalize()); turn[S.shoulder + o]!.premultiply(Q1) }
      at[S.upper + o]!.copy(joint)
      // Elbow: outside and down; out farther on the inner side of a bend, up when he sits up.
      const inner = clamp(hang * -l, 0, 1), outer = clamp(hang * l, 0, 1), pole = T3.copy(rest[S.fore + o]!), work = l * arms * busy; pole.x += l * (0.05 * sit + 0.10 * inner - 0.085 * tuck + 0.05 * work * (0.5 + outer) + 0.012 * air * soft(t * 6.1 + k * 21)) + inwards * 0.05; pole.y += 0.12 * sit - 0.05 * tuck - 0.03 * inner + 0.05 * outer - give * 1.6 + 0.02 * work; pole.z += -0.03 * sit + 0.05 * tuck
      this.limb(S.upper + o, S.fore + o, S.hand + o, joint, wrist, pole, l1, l2)
      // Foot: its ball stays on the peg. On the inner side the heel turns to the bike and the knee opens.
      const peg = flip(p.peg, new THREE.Vector3()); if (mount) { mount.hold(`peg ${name}`, M1); T1.setFromMatrixPosition(M1); peg.y = T1.y; peg.z += T1.z - p.peg[2] } const ball = T4.copy(peg); ball.y += 0.012
      const knee = go(this.knee1[k]!, inner, 11, 0.9), press = go(this.toe[k]!, left ? (s.gear ?? 0) * -0.5 : s.rearBrake ?? s.brake * 0.35, 14, 1), foot = turn[S.foot + o]!.setFromEuler(E.set(0.10 * press - 0.10 * knee + 0.05 * sit, l * (0.42 * knee - 0.03 * outer), -l * 0.10 * knee, 'YXZ')), restBall = flip(p.peg, T5); restBall.y += 0.012
      const ankle = T6.copy(rest[S.foot + o]!).sub(restBall).applyQuaternion(foot).add(ball).clone(); at[S.foot + o]!.copy(ankle)
      const hip = at[S.thigh + o]!.copy(rest[S.thigh + o]!).sub(rest[B.hips]!).applyQuaternion(turn[B.hips]!).add(at[B.hips]!), k1 = rest[S.thigh + o]!.distanceTo(rest[S.shin + o]!), k2 = rest[S.shin + o]!.distanceTo(rest[S.foot + o]!)
      // The knee opens until its slider touches the road, never into it.
      const root = hip.clone(), bend = new THREE.Vector3(); const sunk = (((s.travel[0] ?? 0) + (s.travel[2] ?? 0)) / 2) * Math.cos(s.lean); // It rests on the road and is lifted a little now and then, two centimetres at most.
      const lifted = -0.0012 + 0.024 * busy * smooth(0.12, 0.75, soft(t * 0.83 + k * 50 + 7)) * smooth(0.6, 0.9, knee), breathe = busy * (0.045 * soft(t * 0.71 + k * 33) + 0.012 * soft(t * 3.3 + k * 9)); let open = now ? knee : Math.min(knee * (0.965 + breathe), this.open[k]! + dt * 1.8), least = 0, most = open
      for (let n = 0; n < 11; n++) {
        bend.copy(rest[S.shin + o]!); bend.x += l * (0.34 * open - 0.035 * outer + (1 - inner) * (0.010 * busy * soft(t * 0.9 + k * 60) - 0.012 * tuck)); bend.y += -0.02 * open + 0.05 * outer; bend.z += -0.10 * open + 0.02 * outer
        this.limb(S.thigh + o, S.shin + o, S.foot + o, root, ankle, bend, k1, k2); if (knee < 0.05) break
        const low = flip(p.slider, T1).sub(rest[S.shin + o]!).applyQuaternion(turn[S.shin + o]!).add(at[S.shin + o]!), high = low.x * Math.sin(s.lean) + low.y * Math.cos(s.lean) + lift(s.lean) - sunk - lifted; if (high >= 0) { if (!n) break; least = open } else most = open
        open = (least + most) / 2
      }
      this.open[k] = open
    }
    const m = this.rig.bones.value; for (let i = 0; i < RIDER_BONES; i++) m[i]!.compose(at[i]!, turn[i]!, ONE).multiply(M1.makeTranslation(-rest[i]!.x, -rest[i]!.y, -rest[i]!.z))
    this.middle.set(inwards * 0.15, 0.92 - 0.06 * side + 0.06 * sit, -0.04); this.half.set(0.42 + 0.12 * side, 0.5 + 0.03 * side, 0.52)
    this.rig.wear.value.set(clamp(s.dirt), clamp(s.wet)); this.wind(dt, v * (1 - 0.35 * tuck)); this.cast(); this.fresh = false
    // Seen with his own eyes: his head shrinks into a point in his chest, only in the picture. His shadow keeps it.
    this.seen.set(...this.data.head.places.eye).applyMatrix4(m[B.head]!); if (this.bare) { const p = at[B.chest]!; m[B.head]!.makeScale(1e-4, 1e-4, 1e-4).setPosition(p.x, p.y, p.z); m[B.neck]!.copy(m[B.head]!) }
  }
  /** Air that pulls at the leather: m/s at his body. */
  private wind(dt: number, v: number) { this.rig.wind.value.set((this.rig.wind.value.x + dt * (6 + v * 0.55)) % 1e3, smooth(12, 80, v) * (0.55 + 0.5 * this.gust)) }
  /** Back on the bike. */
  private sit1() { if (!this.home) return; this.home.add(this.object); this.home = null; this.object.position.set(0, 0, 0); this.object.quaternion.identity(); this.object.updateMatrix(); this.fresh = true }
  /** Thrown off: he slides and rolls beside the bike, whole, on the shape of his own body, so that he always lies on the road and never in it. pose() or settle() puts him back on. */
  fall(dt: number, d: Tumble) {
    this.follow(); this.time += dt; const { rest, at, turn, from } = this, S = SIDE, parent = this.data.head.parent, body = Q2.setFromEuler(E.set(-(d.slope ?? 0), d.yaw, d.roll, 'YXZ'))
    if (!this.home) { // From the seat, exactly as he sat.
      this.object.updateWorldMatrix(true, false); const seat = Q1.setFromRotationMatrix(this.object.matrixWorld), back = Q3.copy(body).invert().multiply(seat); from.turn = turn.map((q) => back.clone().multiply(q)); T1.copy(at[B.hips]!).applyMatrix4(this.object.matrixWorld); from.x = T1.x - d.x; from.z = T1.z - d.z; from.high = T1.y - d.y; this.home = this.object.parent!; (this.home.parent ?? this.home).add(this.object); this.push.set(0); this.bob.set(0)
    }
    const w = smooth(0, 0.45, d.t), c = clamp(d.curl), t = this.time, live = 1 - smooth(2.4, 3.6, d.t), calm = 1 - live
    // Trunk: a little round, rounder when he pulls himself in. Directions in the axes of his body: x left, y his back, z his head.
    const bone = (b: number, x: number, y: number, z: number) => { const q = Q1.setFromEuler(E.set(x, y, z, 'YZX')); turn[b]!.copy(from.turn[b]!).slerp(q, w) }
    const lie = SPINE.map((k) => { const a = rest[k[1]]!, b = rest[k[0]]!; return Math.atan2(a.y - b.y, a.z - b.z) }), round = [-0.30, -0.16, 0.02, 0.22, 0.30, 0.34]; for (let b = 0; b < 6; b++) bone(b, (b === B.head ? 1.05 : lie[b]!) + round[b]! * (0.45 + 0.75 * c), Math.sin(t * 5 + b) * 0.05 * live, Math.sin(t * 4.1 + b * 2) * 0.05 * live)
    const link = (b: number) => { const p = parent[b]!; if (p < 0) at[b]!.set(0, 0, 0); else at[b]!.copy(rest[b]!).sub(rest[p]!).applyQuaternion(turn[p]!).add(at[p]!) }; for (let b = 0; b < 6; b++) link(b)
    for (const k of [0, 1]) {
      const l = k ? -1 : 1, o = k * 9, one = Math.sin(t * 6.3 + k * 2.4) * 0.28 * live, two = Math.sin(t * 5.1 + k * 4 + 1) * 0.22 * live, arm = clamp(c + one * 0.6), hip = 0.22 + 1.05 * clamp(c + two) + k * 0.10 + calm * (k ? 0.42 : -0.10), knee = 0.36 + 1.25 * clamp(c - one * 0.8) - k * 0.08 + calm * (k ? 0.75 : -0.05)
      const pair = (a: number, b: number, e: number, u: THREE.Vector3, v: THREE.Vector3) => { const r1 = T3.subVectors(rest[b]!, rest[a]!), r2 = T4.subVectors(rest[e]!, rest[b]!), n0 = N0.crossVectors(r1, r2), n1 = N1.crossVectors(u, v); for (const [i, r, x] of [[a, r1, u], [b, r2, v]] as const) { Q1.setFromRotationMatrix(frame(x, n1, M1).multiply(frame(r, n0, M2).transpose())); turn[i]!.copy(from.turn[i]!).slerp(Q1, w) } }
      turn[S.shoulder + o]!.copy(turn[B.chest]!)
      pair(S.upper + o, S.fore + o, S.hand + o, T1.set(l * (0.66 - 0.25 * arm), -0.10 - 0.32 * arm, 0.45 - 1.25 * arm).lerp(T7.set(l * 0.55, -0.10, -0.75), calm), T2.set(l * (0.30 - 0.85 * arm), -0.16 - 0.22 * arm, 0.75 - 0.35 * arm).lerp(T7.set(l * (k ? 0.15 : -0.5), -0.36, k ? -0.8 : -0.35), calm)); turn[S.hand + o]!.copy(from.turn[S.hand + o]!).slerp(Q1, w); turn[S.fingers + o]!.copy(turn[S.hand + o]!); turn[S.tips + o]!.copy(turn[S.hand + o]!)
      pair(S.thigh + o, S.shin + o, S.foot + o, T1.set(l * 0.16, -Math.sin(hip), -Math.cos(hip)), T2.set(l * 0.04, -Math.sin(hip - knee), -Math.cos(hip - knee))); turn[S.foot + o]!.copy(from.turn[S.foot + o]!).slerp(Q1, w)
      for (const b of [S.shoulder, S.upper, S.fore, S.hand, S.fingers, S.thigh, S.shin, S.foot, S.tips]) link(b + o)
    }
    const m = this.rig.bones.value; for (let i = 0; i < RIDER_BONES; i++) m[i]!.compose(at[i]!, turn[i]!, ONE).multiply(M1.makeTranslation(-rest[i]!.x, -rest[i]!.y, -rest[i]!.z))
    this.middle.set(0, 0, 0); this.half.set(0.42, 0.42, 0.75); this.rig.wind.value.y = 0; this.cast()
    // He lies on whatever is lowest.
    M1.makeRotationFromQuaternion(body); const e = M1.elements, p = this.pos; let low = 9; for (let i = 0; i < p.length; i += 3) low = Math.min(low, p[i]! * e[1]! + p[i + 1]! * e[5]! + p[i + 2]! * e[9]!)
    this.object.quaternion.copy(body); this.object.position.set(d.x + from.x * (1 - w), d.y + from.high * (1 - w) + (d.air - low - 0.012) * w, d.z + from.z * (1 - w)); this.object.updateMatrixWorld(true)
  }
  /** Two bones to a goal, exactly; the joint between them on the side of `pole`. Each bone turns with the plane of the bend. */
  private limb(a: number, b: number, c: number, from: THREE.Vector3, to: THREE.Vector3, pole: THREE.Vector3, l1: number, l2: number) {
    const { rest, at, turn } = this, u = new THREE.Vector3().subVectors(to, from), d = clamp(u.length(), 0.05, (l1 + l2) * 0.9995); u.normalize()
    const h = (l1 * l1 - l2 * l2 + d * d) / (2 * d), s = new THREE.Vector3().subVectors(pole, from); s.addScaledVector(u, -s.dot(u)).normalize(); const mid = at[b]!.copy(from).addScaledVector(u, h).addScaledVector(s, Math.sqrt(Math.max(1e-7, l1 * l1 - h * h)))
    const r1 = new THREE.Vector3().subVectors(rest[b]!, rest[a]!), r2 = new THREE.Vector3().subVectors(rest[c]!, rest[b]!), n0 = new THREE.Vector3().crossVectors(r1, r2), w1 = new THREE.Vector3().subVectors(mid, from), w2 = new THREE.Vector3().subVectors(to, mid), n1 = new THREE.Vector3().crossVectors(u, s).negate()
    if (n1.dot(new THREE.Vector3().crossVectors(w1, w2)) < 0) n1.negate()
    for (const [i, r, w] of [[a, r1, w1], [b, r2, w2]] as const) turn[i]!.setFromRotationMatrix(frame(w, n1, M1).multiply(frame(r, n0, M2).transpose()))
  }
  /** The copy for the shadow is bent here: a few hundred corners. */
  private cast() {
    const c = this.data.caster, p = this.pos, m = this.rig.bones.value; for (let i = 0, k = 0; k < p.length; i++, k += 3) { const x = c.rest[k]!, y = c.rest[k + 1]!, z = c.rest[k + 2]!; let a = 0, b = 0, d = 0; for (let j = 0; j < 3; j++) { const w = c.weight[k + j]!; if (w < 0.004) continue; const e = m[c.bone[k + j]!]!.elements; a += w * (e[0]! * x + e[4]! * y + e[8]! * z + e[12]!); b += w * (e[1]! * x + e[5]! * y + e[9]! * z + e[13]!); d += w * (e[2]! * x + e[6]! * y + e[10]! * z + e[14]!) } p[k] = a; p[k + 1] = b; p[k + 2] = d }
    this.caster.geometry.getAttribute('position').needsUpdate = true
  }
  private point(b: number, a: V3, l: number, out: THREE.Vector3) { return out.set(a[0] * l, a[1], a[2]).applyMatrix4(this.rig.bones.value[b]!) }
  /** Middle of the outer face of a knee slider, in the axes of the bike. */
  knee(side: 'left' | 'right', out: THREE.Vector3) { const r = side === 'right'; return this.point(SIDE.shin + (r ? 9 : 0), this.data.head.places.slider, r ? -1 : 1, out) }
  /** His eyes, and the way he looks if asked for. */
  eye(out: THREE.Vector3, way?: THREE.Vector3) { way?.set(...this.data.head.places.face).applyQuaternion(this.turn[B.head]!); return this.bare ? out.copy(this.seen) : this.point(B.head, this.data.head.places.eye, 1, out) }
  dispose() { const i = this.shadow.movers.indexOf(this.caster); if (i >= 0) this.shadow.movers.splice(i, 1); this.object.removeFromParent(); this.job?.dispose(); this.skins.suit.dispose(); this.skins.shell.dispose(); this.caster.geometry.dispose(); (this.caster.material as THREE.Material).dispose() }
}
/** On a bike that stands. */
export const SEATED: RiderState = { speed: 40, steer: 0, gas: 0, brake: 0, rpm: 0, travel: [0, 0, 0, 0], spin: [0, 0, 0, 0], lean: 0, dirt: 0, body: 1, wet: 0, flaps: [0, 0, 0], tuck: 0, sit: 0, hang: 0, look: 0 }
/** Load him, make him, `bike.object.add(r.object)`, then r.pose(dt, state, bike) once a picture. */
export const rider = (ctx: Ctx, data: RiderData, o: { livery: Livery; own: boolean; mirror?: Mirror }) => new RaceRider(ctx, data, o)
