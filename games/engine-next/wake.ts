import * as THREE from 'three'
import { clamp, toColor, type ColorLike } from './math'

// A flat ribbon left behind on the ground: foam behind a boat, the marks of
// tank tracks and tyres. One draw call each, faded by age.

const ROWS = 44, SIZE = 8
/** Opacity across the ribbon, as [side -1 to 1, opacity] pairs. */
type Profile = readonly (readonly [number, number])[]
const FOAM: Profile = [[-1, 0], [-0.78, 0.62], [-0.45, 0.2], [0, 0.5], [0.45, 0.2], [0.78, 0.62], [1, 0]]
const TRACKS: Profile = [[-1, 0], [-0.93, 0.5], [-0.6, 0.5], [-0.53, 0], [0.53, 0], [0.6, 0.5], [0.93, 0.5], [1, 0]]

export interface WakeOptions { kind: 'foam' | 'tracks'; /** Half width in metres. */ width: number; life?: number; color?: ColorLike; /** Height at a place. */ height: (x: number, z: number) => number }

export class Wake {
  readonly mesh: THREE.Mesh
  private geo = new THREE.BufferGeometry(); private pos: Float32Array; private col: Float32Array; private shape: Profile
  /** x, z, side x, side z, time, strength, height left, height right. Row 0 follows the machine. */
  private pts = new Float32Array(ROWS * SIZE); private n = 0; private life: number; private grow: number; private lift: number
  constructor(scene: THREE.Scene, private o: WakeOptions) {
    const foam = o.kind === 'foam', w = (this.shape = foam ? FOAM : TRACKS).length, idx: number[] = [], c = toColor(o.color ?? (foam ? '#ffffff' : '#3b2f27'))
    this.life = o.life ?? (foam ? 3.4 : 10); this.grow = foam ? 2.1 : 0; this.lift = foam ? 0.04 : 0.025
    this.pos = new Float32Array(ROWS * w * 3); this.col = new Float32Array(ROWS * w * 4)
    for (let i = 0; i < ROWS * w; i++) { this.col[i * 4] = c.r; this.col[i * 4 + 1] = c.g; this.col[i * 4 + 2] = c.b }
    for (let i = 0; i < ROWS - 1; i++) for (let j = 0; j < w - 1; j++) { const a = i * w + j, b = a + w; idx.push(a, a + 1, b, a + 1, b + 1, b) }
    const up = new Float32Array(ROWS * w * 3); for (let i = 1; i < up.length; i += 3) up[i] = 1
    this.geo.setIndex(idx)
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage)); this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage)); this.geo.setAttribute('normal', new THREE.BufferAttribute(up, 3))
    this.mesh = new THREE.Mesh(this.geo, new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }))
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 4; scene.add(this.mesh)
  }
  /** x and z are the back of the machine, yaw its heading, strength 0 to 1. */
  update(now: number, x: number, z: number, yaw: number, strength: number) {
    const p = this.pts, sx = Math.cos(yaw), sz = -Math.sin(yaw), w = this.o.width, S = SIZE
    // A new row every 0.7 metres.
    if (this.n < 2 || Math.hypot(x - p[S]!, z - p[S + 1]!) > 0.7) { p.copyWithin(S, 0, (ROWS - 1) * S); this.n = Math.min(ROWS, this.n + 1) }
    p[0] = x; p[1] = z; p[2] = sx; p[3] = sz; p[4] = now; p[5] = strength; p[6] = this.o.height(x + sx * w * 0.75, z + sz * w * 0.75); p[7] = this.o.height(x - sx * w * 0.75, z - sz * w * 0.75)
    let k = 0, c = 3
    for (let i = 0; i < ROWS; i++) {
      const j = Math.min(i, this.n - 1) * S, age = clamp((now - p[j + 4]!) / this.life), wide = w * (this.grow ? 0.75 + age * this.grow : 1), a = (1 - age) ** 1.5 * p[j + 5]! * (i < this.n - 1 ? 1 : 0)
      for (const [side, alpha] of this.shape) {
        const e = side * wide
        this.pos[k++] = p[j]! + p[j + 2]! * e; this.pos[k++] = (side > 0 ? p[j + 6]! : p[j + 7]!) + this.lift; this.pos[k++] = p[j + 1]! + p[j + 3]! * e
        this.col[c] = a * alpha * (side === 0 ? (1 - age) * 1.8 : 1); c += 4
      }
    }
    this.geo.getAttribute('position').needsUpdate = true; this.geo.getAttribute('color').needsUpdate = true
  }
  dispose() { this.mesh.removeFromParent(); this.geo.dispose(); (this.mesh.material as THREE.Material).dispose() }
}
