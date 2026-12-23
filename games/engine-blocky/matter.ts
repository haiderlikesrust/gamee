import * as THREE from 'three'
import type { Ctx } from '../engine-next/types'
import type { Block } from './blocks'
import { cubeFaces, DIRS } from './mesh'
import { looseMaterial, type LooseMaterial } from './shade'
import type { BlockWorld } from './world'

// What moves in the world by itself: sand and gravel that lost their floor, water
// and lava that run into holes, plants without soil, and the pieces that fly off
// a block. Nothing here costs anything while nothing changes.

/** A block as a mesh of its own, for the hand and for falling. Middle at 0. */
export function cubeGeometry(b: Block, size = 1): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(size, size, size), uv = g.getAttribute('uv'), px = new Float32Array(48), tile = new Float32Array(72), cut = b.shape === 'leaves' || b.shape === 'glass' ? 1 : 0
  for (let i = 0; i < 24; i++) { px[i * 2] = uv.getX(i) * 16; px[i * 2 + 1] = (1 - uv.getY(i)) * 16; tile[i * 3] = cubeFaces(b)[i >> 2]!; tile[i * 3 + 1] = cut }
  g.setAttribute('aPx', new THREE.BufferAttribute(px, 2)); g.setAttribute('aTile', new THREE.BufferAttribute(tile, 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(72).fill(1), 3))
  return g
}

interface Falling { mesh: THREE.Mesh; material: LooseMaterial; id: number; x: number; z: number; y: number; was: number; v: number }
const MAX = 320, P = new THREE.Vector3(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), E = new THREE.Euler()

export class Matter {
  private falling: Falling[] = []; private spare: Falling[] = []; private shapes = new Map<number, THREE.BufferGeometry>()
  private flow = new Set<number>(); private flowT = 0; private lavaT = 0; private next: number[] = []
  private bits: THREE.InstancedMesh; private material: LooseMaterial; private n = 0
  // Per piece: position, last position, speed, age, life, size, turn.
  private p = new Float32Array(MAX * 13); private look: THREE.InstancedBufferAttribute; private lit: THREE.InstancedBufferAttribute
  /** Off while the world is being made or loaded. */
  live = true

  constructor(private ctx: Ctx, private w: BlockWorld) {
    const g = new THREE.BoxGeometry(1, 1, 1), uv = g.getAttribute('uv'), px = new Float32Array(48)
    for (let i = 0; i < 24; i++) { px[i * 2] = uv.getX(i); px[i * 2 + 1] = 1 - uv.getY(i) }
    g.setAttribute('aPx', new THREE.BufferAttribute(px, 2))
    this.look = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage); this.lit = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 2), 2).setUsage(THREE.DynamicDrawUsage)
    g.setAttribute('aBit', this.look); g.setAttribute('aLit', this.lit)
    this.material = looseMaterial(w.tiles, true)
    this.bits = new THREE.InstancedMesh(g, this.material, MAX); this.bits.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.bits.frustumCulled = false; this.bits.count = 0; this.bits.visible = false; this.bits.receiveShadow = false
    ctx.scene.add(this.bits)
  }

  // ---- Pieces -------------------------------------------------------------------

  /** Small cubes cut out of a block's own picture. from is a point in the world, spread how far around it they start. */
  burst(b: Block, from: { x: number; y: number; z: number }, count: number, o: { spread?: number; speed?: number; size?: number; nx?: number; ny?: number; nz?: number } = {}) {
    const q = this.ctx.renderer.quality === 0 ? 0.5 : 1, spread = o.spread ?? 0.4, l = this.w.lightAt(from), r = Math.random
    for (let k = Math.ceil(count * q); k > 0; k--) {
      const i = this.n < MAX ? this.n++ : Math.floor(r() * MAX), a = i * 13, p = this.p, s = o.speed ?? 2.6
      p[a] = p[a + 3] = from.x + (r() - 0.5) * 2 * spread * (o.nx ? 0.1 : 1); p[a + 1] = p[a + 4] = from.y + (r() - 0.5) * 2 * spread * (o.ny ? 0.1 : 1); p[a + 2] = p[a + 5] = from.z + (r() - 0.5) * 2 * spread * (o.nz ? 0.1 : 1)
      p[a + 6] = ((r() - 0.5) * 1.4 + (o.nx ?? 0) * 0.8) * s; p[a + 7] = (r() * 0.9 + 0.35 + (o.ny ?? 0) * 0.4) * s; p[a + 8] = ((r() - 0.5) * 1.4 + (o.nz ?? 0) * 0.8) * s
      p[a + 9] = 0; p[a + 10] = 0.45 + r() * 0.55; p[a + 11] = (o.size ?? 0.13) * (0.6 + r() * 0.7); p[a + 12] = r() * 6.28
      const flat = !b.opaque && b.shape !== 'fence' && b.shape !== 'chest'
      this.look.setXYZW(i, r() < 0.35 ? b.top : b.side, flat ? 6 + Math.floor(r() * 2) : Math.floor(r() * 13), flat ? 7 + Math.floor(r() * 6) : Math.floor(r() * 13), 0)
      this.lit.setXY(i, l.sky, l.block)
    }
    this.look.needsUpdate = this.lit.needsUpdate = true
  }
  private stepBits(dt: number) {
    const p = this.p, w = this.w
    for (let i = this.n - 1; i >= 0; i--) {
      const a = i * 13
      p[a + 9]! += dt
      if (p[a + 9]! > p[a + 10]!) {
        const b = --this.n * 13
        if (b !== a) { p.copyWithin(a, b, b + 13); const e = this.n; this.look.setXYZW(i, this.look.getX(e), this.look.getY(e), this.look.getZ(e), 0); this.lit.setXY(i, this.lit.getX(e), this.lit.getY(e)); this.look.needsUpdate = this.lit.needsUpdate = true }
        continue
      }
      p[a + 3] = p[a]!; p[a + 4] = p[a + 1]!; p[a + 5] = p[a + 2]!
      p[a + 7]! -= 17 * dt
      const nx = p[a]! + p[a + 6]! * dt, ny = p[a + 1]! + p[a + 7]! * dt, nz = p[a + 2]! + p[a + 8]! * dt
      if (w.solidAt(nx, p[a + 1]!, p[a + 2]!)) p[a + 6]! *= -0.3; else p[a] = nx
      if (w.solidAt(p[a]!, p[a + 1]!, nz)) p[a + 8]! *= -0.3; else p[a + 2] = nz
      if (w.solidAt(p[a]!, ny, p[a + 2]!)) { p[a + 7]! *= -0.25; p[a + 6]! *= 0.6; p[a + 8]! *= 0.6 } else p[a + 1] = ny
    }
  }

  // ---- What follows from a changed cell -------------------------------------------

  /** Called after every change of a cell. */
  touched(x: number, y: number, z: number) {
    if (!this.live) return
    this.fall(x, y + 1, z); this.fall(x, y, z)
    this.hold(x, y + 1, z)
    for (const [i, j] of DIRS) this.hold(x + i, y, z + j)
    this.wake(x, y, z)
  }
  private wake(x: number, y: number, z: number) {
    const w = this.w, [W, , D] = w.size, at = (i: number, j: number, k: number) => { if (w.block(i, j, k)?.liquid) this.flow.add((j * D + k) * W + i) }
    at(x, y, z); at(x, y + 1, z); at(x, y - 1, z)
    for (const [i, j] of DIRS) at(x + i, y, z + j)
  }
  /** Plants, torches and ladders fall off when what holds them is gone. */
  private hold(x: number, y: number, z: number) {
    const b = this.w.block(x, y, z)
    if (!b || b.opaque || b.liquid || this.w.stands(b, x, y, z, this.w.metaOf(x, y, z))) return
    if (b.shape === 'door') { this.w.set(x, y, z, null); return }
    this.w.breakAt(x, y, z)
  }
  private fall(x: number, y: number, z: number) {
    const w = this.w, b = w.block(x, y, z)
    if (!b?.falls || y < 1) return
    const below = w.block(x, y - 1, z)
    if (below && !below.liquid && !FLIMSY.has(below.shape)) return
    let f = this.spare.pop()
    if (!f) { const material = looseMaterial(w.tiles), mesh = new THREE.Mesh(this.shape(b), material); mesh.castShadow = mesh.receiveShadow = true; f = { mesh, material, id: 0, x: 0, z: 0, y: 0, was: 0, v: 0 } }
    f.mesh.geometry = this.shape(b); f.id = b.id; f.x = x; f.z = z; f.y = f.was = y; f.v = 0
    this.falling.push(f); this.ctx.scene.add(f.mesh); this.place(f, 1)
    w.set(x, y, z, null)
  }
  private shape(b: Block) { let g = this.shapes.get(b.id); if (!g) this.shapes.set(b.id, (g = cubeGeometry(b))); return g }
  private place(f: Falling, alpha: number) { this.w.center(f.x, 0, f.z, f.mesh.position); f.mesh.position.y += f.was + (f.y - f.was) * alpha }

  // ---- Water --------------------------------------------------------------------

  /** Water falls first, then spreads up to seven blocks. Two springs side by side make a third between them. */
  private run(lava: boolean) {
    const w = this.w, [W, H, D] = w.size, name = lava ? 'lava' : 'water', step = lava ? 2 : 1, list = this.next
    list.length = 0
    for (const i of this.flow) { const b = w.block(i % W, Math.floor(i / (W * D)), Math.floor(i / W) % D); if (!b?.liquid) this.flow.delete(i); else if ((b.name === 'lava') === lava) { list.push(i); this.flow.delete(i); if (list.length >= 260) break } }
    for (const i of list) {
      const x = i % W, y = Math.floor(i / (W * D)), z = Math.floor(i / W) % D, b = w.block(x, y, z)
      if (b?.name !== name) continue
      let level = w.metaOf(x, y, z)
      const down = y > 0 ? w.block(x, y - 1, z) : null, above = y < H - 1 ? w.block(x, y + 1, z) : null
      if (level) {
        // Running water lives only as long as something feeds it.
        let best = above?.name === name ? 8 : 99, springs = 0
        for (const [a, c] of DIRS) { const n = w.block(x + a, y, z + c); if (n?.name !== name) continue; const l = w.metaOf(x + a, y, z + c), under = w.block(x + a, y - 1, z + c); if (!l) springs++; if (l && l < 8 && under?.name === name) continue; if (best !== 8) best = Math.min(best, (l === 8 ? 0 : l) + step) }
        if (!lava && springs > 1 && (down?.solid || (down?.name === name && !w.metaOf(x, y - 1, z)))) best = 0
        if (best > 8 || (best < 8 && best > 7)) { w.set(x, y, z, null); continue }
        if (best !== level) { w.set(x, y, z, name, best); level = best }
      }
      const fills = (a: number, c: number, k: number, l: number) => {
        if (a < 0 || k < 0 || c < 0 || a >= W || k >= D) return false
        const n = w.block(a, c, k)
        if (n?.liquid) { if (n.name !== name) { w.set(a, c, k, lava ? 'cobble' : 'slate'); this.ctx.audio.play('block_glass', { at: w.center(a, c, k, P), volume: 0.6, pitch: 0.4 }) } else { const m = w.metaOf(a, c, k); if (m && m > l && l !== 0) w.set(a, c, k, name, l) } return true }
        if (n && !FLIMSY.has(n.shape)) return false
        if (n) w.breakAt(a, c, k)
        w.set(a, c, k, name, l)
        return true
      }
      const open = down === null || down.liquid || FLIMSY.has(down.shape)
      if (y > 0 && open && !(down?.name === name && !w.metaOf(x, y - 1, z))) fills(x, y - 1, z, 8)
      if ((!open || (level === 0 && down?.name === name)) && (level === 8 ? 0 : level) + step <= 7) for (const [a, c] of DIRS) fills(x + a, y, z + c, (level === 8 ? 0 : level) + step)
    }
  }

  step(dt: number) {
    if (this.n) this.stepBits(dt)
    if (this.flow.size) { if ((this.flowT -= dt) <= 0) { this.flowT = 0.18; this.run(false) } if ((this.lavaT -= dt) <= 0) { this.lavaT = 0.7; this.run(true) } }
    for (let i = this.falling.length - 1; i >= 0; i--) {
      const f = this.falling[i]!, w = this.w
      f.was = f.y; f.v = Math.min(24, f.v + 20 * dt)
      const y = f.y - f.v * dt, low = Math.floor(y), n = w.block(f.x, low, f.z), stop = low < 0 || (n !== null && !n.liquid && !FLIMSY.has(n.shape))
      if (!stop) { f.y = y; continue }
      const at = low + 1, there = w.block(f.x, at, f.z)
      if (there && !there.liquid && FLIMSY.has(there.shape)) w.breakAt(f.x, at, f.z)
      const b = w.blocks.list[f.id]!
      if (!there || there.liquid || FLIMSY.has(there.shape)) w.set(f.x, at, f.z, b.name)
      w.sound(b, 'land', w.center(f.x, at, f.z, P))
      this.falling.splice(i, 1); f.mesh.removeFromParent(); this.spare.push(f)
    }
  }
  frame(alpha: number) {
    for (const f of this.falling) { this.place(f, alpha); const l = this.w.lightAt(f.mesh.position); f.material.lit.value.set(l.sky, l.block) }
    this.bits.visible = this.n > 0; this.bits.count = this.n
    if (!this.n) return
    const p = this.p, m = this.bits.instanceMatrix
    for (let i = 0; i < this.n; i++) {
      const a = i * 13, left = p[a + 10]! - p[a + 9]!, s = p[a + 11]! * Math.min(1, left * 6)
      P.set(p[a + 3]! + (p[a]! - p[a + 3]!) * alpha, p[a + 4]! + (p[a + 1]! - p[a + 4]!) * alpha + s / 2, p[a + 5]! + (p[a + 2]! - p[a + 5]!) * alpha)
      this.bits.setMatrixAt(i, M.compose(P, Q.setFromEuler(E.set(0, p[a + 12]!, 0)), S.setScalar(s)))
    }
    m.needsUpdate = true
  }
  /** Shows one piece without size, so its shader is ready. */
  warm(on: boolean) { this.bits.visible = on; this.bits.count = on ? 1 : 0; if (on) this.bits.setMatrixAt(0, M.makeScale(0, 0, 0)) }
  clear() { this.n = 0; this.flow.clear(); for (const f of this.falling) { f.mesh.removeFromParent(); this.spare.push(f) } this.falling.length = 0 }
  dispose() { this.clear(); this.bits.removeFromParent(); this.bits.geometry.dispose(); this.bits.dispose(); this.material.dispose(); for (const f of this.spare) f.material.dispose(); for (const g of this.shapes.values()) g.dispose() }
}
/** Shapes that give way to water and falling blocks. */
export const FLIMSY: ReadonlySet<string> = new Set(['cross', 'crop', 'torch'])
