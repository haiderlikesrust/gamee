import * as THREE from 'three'
import { clamp } from '../engine/math'
import type { Ctx } from '../engine/types'
import type { Reader, Writer } from '../engine/wire'
import { ART } from './art'
import { namesOf, type Names } from './names'
import { itemMesh, type HeldMesh } from './held'
import { Grid, lifeWorld, lightOf, type LifeWorld } from './life'
import { Pen, type Paint } from './textures'

// Things as small objects in the world: blocks as little cubes, everything else as
// its picture, one pixel thick. They jump out, bounce, turn, find together into
// heaps and fly to a player who comes near and has room.

/** Gives a thing of the game its own 16 by 16 picture, for the hand, the bag and the ground. Do it in setup. */
export function paintItem(name: string, paint: Paint) {
  const p = new Pen(16, name.length * 31 + name.charCodeAt(0)), key: Record<string, string> = {}, known = new Map<number, string>(), rows: string[] = []
  paint(p)
  for (let y = 0; y < 16; y++) { let r = ''; for (let x = 0; x < 16; x++) { if (!p.solid(x, y)) { r += ' '; continue } const c = p.get(x, y); let l = known.get(c); if (!l) { l = String.fromCharCode(256 + known.size); known.set(c, l); key[l] = `#${c.toString(16).padStart(6, '0')}` } r += l } rows.push(r) }
  ART[name] = { rows, key }
}

const heaps = new Map<THREE.BufferGeometry, THREE.BufferGeometry>()
/** Three of the same, for more than one. */
function heapOf(g: THREE.BufferGeometry, block: boolean): THREE.BufferGeometry {
  const known = heaps.get(g)
  if (known) return known
  const out = new THREE.BufferGeometry(), n = g.getAttribute('position').count, at = block ? [0, 0, 0, 0.42, 0.3, 0.3, -0.34, 0.36, -0.4] : [0, 0, 0, 0.12, 0.1, 0.13, -0.1, 0.06, -0.14]
  for (const [name, a] of Object.entries(g.attributes) as [string, THREE.BufferAttribute][]) { const s = a.itemSize, src = a.array, data = new (src.constructor as Float32ArrayConstructor)(src.length * 3); for (let k = 0; k < 3; k++) { data.set(src as Float32Array, src.length * k); if (name === 'position') for (let i = 0; i < n * s; i++) data[src.length * k + i]! += at[k * 3 + (i % 3)]! } out.setAttribute(name, new THREE.BufferAttribute(data, s, a.normalized)) }
  const idx = g.index; if (idx) { const l: number[] = []; for (let k = 0; k < 3; k++) for (let i = 0; i < idx.count; i++) l.push(idx.getX(i) + n * k); out.setIndex(l) }
  out.computeBoundingSphere(); heaps.set(g, out)
  return out
}

// ---- Lying around --------------------------------------------------------------

export interface DropsOptions {
  world?: LifeWorld
  /** Where things go. Its add() returns how many did not fit. */
  bag?: { add(name: string, count: number): number; room?(name: string): boolean; onDrop?: ((name: string, count: number) => void) | null }
  /** Decides itself what happens with a thing. Return true when it was used and must not go into the bag. */
  onTake?: (name: string, count: number) => boolean | void
  /** Metres from which things fly to the player. Default 2.4. */
  reach?: number
  /** Seconds until a thing is gone. Default 240. */
  life?: number
}
interface Drop { /** Lies there for everybody in a match, with a number. 0: only here. */ net: number; asked: number; mesh: HeldMesh; one: THREE.BufferGeometry; name: string; count: number; vx: number; vy: number; vz: number; age: number; wait: number; still: boolean; block: boolean; floor: number; fly: number; bob: number }
const SPOT = new THREE.Vector3(), MOST = 40, SIZE = 0.27, FLAT = 0.42

export class Drops {
  readonly object = new THREE.Group()
  readonly list: Drop[] = []
  /** Models that are free again. A new one for every block that is dug would cost a new material each time. */
  private readonly spare = new Map<string, HeldMesh[]>()
  private readonly world: LifeWorld | null; private readonly grid: Grid | null; private tidyT = 0; private row = 0; private rowT = 0
  constructor(private ctx: Ctx, private o: DropsOptions) {
    const w = (this.world = o.world ?? lifeWorld()), { room } = ctx; this.grid = w && new Grid(w)
    if (room.playing && w && 'blocks' in w) {
      this.names = namesOf(w as never, (o.bag as { names?: string[] } | undefined)?.names)
      room.on('toss', (a: number[]) => { const name = Array.isArray(a) ? this.names!.at(a[0]) : null; if (name && a.every(Number.isFinite) && a.length === 7) this.put(name, clamp(a[1]!, 1, 999), { x: a[2]!, y: a[3]!, z: a[4]! }, clamp(a[5]!, -9, 9), 1.6, clamp(a[6]!, -9, 9), 1.2, ++this.last) })
      // The first word that comes has it. For everybody else it is gone.
      room.on('grab', (net: number, from) => { const i = this.list.findIndex((d) => d.net === net); if (net > 0 && i >= 0) { if (from.me) this.list[i]!.net = 0, this.take(i); else this.remove(i) } })
    }
    if (o.bag && 'onDrop' in o.bag) o.bag.onDrop ??= (name, count) => this.toss(name, count)
  }
  /** Things jump out at a place: pop('iron', block, 2). speed 0 lays them down. */
  pop(name: string, at: { x: number; y: number; z: number }, count = 1, speed = 1) { const a = Math.random() * Math.PI * 2, r = (0.6 + Math.random() * 0.9) * speed; this.put(name, count, at, Math.sin(a) * r, (2.4 + Math.random()) * speed, Math.cos(a) * r, 0.45) }
  private names: Names | null = null; private last = 0
  /** Lies there for everybody, whoever is first has it. Every screen calls it in code that all run, like room.on. */
  lay(name: string, count: number, at: { x: number; y: number; z: number }) { const a = this.last * 2.4; this.put(name, count, at, this.names ? Math.sin(a) * 1.2 : 0, 2.6, this.names ? Math.cos(a) * 1.2 : 0, 0.6, this.names ? ++this.last : 0) }
  /** For somebody who comes late: what lies there for everybody. */
  save(w: Writer) { const l = this.list.filter((d) => d.net); w.u32(this.last).u8(l.length); for (const d of l) { const p = d.mesh.position; w.u32(d.net).u8(this.names!.of(d.name)).u16(d.count).f32(p.x).f32(p.y).f32(p.z) } }
  load(r: Reader) { const last = r.u32(); for (let n = r.u8(); n > 0 && !r.bad; n--) { const net = r.u32(), name = this.names?.at(r.u8()), count = r.u16(), at = { x: r.f32(), y: r.f32(), z: r.f32() }; if (name) this.put(name, count, at, 0, 0, 0, 0.5, net) } this.last = last }
  /** What the block that was just dug leaves, at its place: drops.dug(world.dig(dt)). Gives the name back. */
  dug(name: string | null) {
    const w = this.world as (LifeWorld & { aimed?: { x: number; y: number; z: number } | null; items?(name: string): readonly { name: string; count: number }[] }) | null, a = w?.aimed
    if (name && a && w?.items) { w.center(a.x, a.y, a.z, SPOT); for (const i of w.items(name)) this.pop(i.name, SPOT, i.count) }
    return name
  }
  /** The player throws something away. */
  toss(name: string, count = 1) { const p = this.ctx.player; if (!p) return; const s = Math.sin(p.yaw ?? 0), c = Math.cos(p.yaw ?? 0); if (this.names) { this.ctx.room.send('toss', [this.names.of(name), count, p.position.x + s * 0.4, p.position.y + 1.3, p.position.z + c * 0.4, s * 4.2, c * 4.2], { brief: true }); return } this.put(name, count, { x: p.position.x + s * 0.4, y: p.position.y + 1.3, z: p.position.z + c * 0.4 }, s * 4.2, 1.6, c * 4.2, 1.6) }

  private put(name: string, count: number, at: { x: number; y: number; z: number }, vx: number, vy: number, vz: number, wait: number, net = 0) {
    if (!(count >= 1)) return
    if (this.list.length >= MOST) this.remove(Math.max(0, this.names ? this.list.findIndex((d) => !d.net || net > 0) : 0))
    // A block is a cube of six faces.
    const mesh = this.spare.get(name)?.pop() ?? itemMesh(name), one = mesh.geometry, block = mesh.geometry.getAttribute('position').count === 24
    // Too small for a shadow, and there may be forty of them.
    mesh.castShadow = false
    mesh.scale.setScalar(block ? SIZE : FLAT); mesh.position.set(at.x, at.y, at.z); mesh.rotation.y = Math.random() * 6
    if (count > 1) mesh.geometry = heapOf(mesh.geometry, block)
    this.object.add(mesh); this.ctx.smooth(mesh)
    const d: Drop = { net, asked: 0, mesh, one, name, count, vx, vy, vz, age: 0, wait, still: false, block, floor: at.y, fly: 0, bob: 0 }
    this.shine(d, 1); this.list.push(d)
  }
  private shine(d: Drop, k: number) { const l = lightOf(d.mesh.position), v = d.mesh.material.lit.value; v.x += (l.sky - v.x) * k; v.y += (l.block - v.y) * k }
  private remove(i: number) { const d = this.list[i]!; d.mesh.removeFromParent(); d.mesh.geometry = d.one; this.list.splice(i, 1); const free = this.spare.get(d.name); if (free) free.push(d.mesh); else this.spare.set(d.name, [d.mesh]) }
  clear() { while (this.list.length) this.remove(this.list.length - 1) }

  /** Called by the engine. */
  update(dt: number) {
    const p = this.ctx.player, g = this.grid, reach = this.o.reach ?? 2.4, life = this.o.life ?? 240
    if ((this.rowT -= dt) < 0) this.row = 0
    for (let i = this.list.length - 1; i >= 0; i--) {
      const d = this.list[i]!, m = d.mesh.position, half = d.block ? SIZE * 0.5 : FLAT * 0.45
      d.age += dt
      if (d.age > life) { this.remove(i); continue }
      d.mesh.rotation.y += dt * 1.5
      this.shine(d, dt * 6)
      if (p && !p.dead && d.age > d.wait) {
        const x = p.position.x - m.x, y = p.position.y + 0.8 - m.y, z = p.position.z - m.z, l = Math.hypot(x, y, z)
        if (l < reach && (d.fly > 0 || this.o.bag?.room?.(d.name) !== false)) {
          // Faster and faster, so it always arrives.
          d.fly += dt; d.still = false
          const v = Math.min(l / dt, 3 + d.fly * 26)
          m.x += (x / l) * v * dt; m.y += (y / l) * v * dt; m.z += (z / l) * v * dt; d.vx = d.vy = d.vz = 0
          if (l < 0.45) { if (!d.net) this.take(i); else if (d.age > d.asked) { d.asked = d.age + 2; this.ctx.room.send('grab', d.net, { brief: true }) } }
          continue
        }
        d.fly = 0
      }
      if (d.still) {
        d.bob += dt; m.y = d.floor + half + (1 - Math.cos(d.bob * 2.2)) * 0.05
        // The block under it may have been dug away.
        if (g && (i + Math.floor(d.age * 60)) % 12 === 0 && !g.solid(g.x(m.x), g.y(d.floor - 0.1), g.z(m.z))) { d.still = false; d.vy = 0 }
        continue
      }
      const wet = g?.at(m.x, m.y, m.z)
      if (wet === 'lava') { this.ctx.fx.smoke(m, { count: 3, size: 0.25, life: 0.8 }); this.remove(i); continue }
      if (wet === 'water') { d.vy += (0.9 - d.vy) * Math.min(1, dt * 5); d.vx *= 1 - dt * 2; d.vz *= 1 - dt * 2 } else d.vy -= 15 * dt
      if (!g) { m.x += d.vx * dt; m.z += d.vz * dt; m.y += d.vy * dt; if (m.y < half && d.vy < 0) this.land(d, 0, half); continue }
      const cy = g.y(m.y), nx = m.x + d.vx * dt, nz = m.z + d.vz * dt
      if (g.solid(g.x(m.x), cy, g.z(m.z))) { m.y += 3.5 * dt; d.vy = 0; continue }
      if (g.solid(g.x(nx + Math.sign(d.vx) * 0.12), cy, g.z(m.z))) d.vx *= -0.35; else m.x = nx
      if (g.solid(g.x(m.x), cy, g.z(nz + Math.sign(d.vz) * 0.12))) d.vz *= -0.35; else m.z = nz
      m.y += d.vy * dt
      const low = g.y(m.y - half)
      if (d.vy < 0 && g.solid(g.x(m.x), low, g.z(m.z))) this.land(d, g.floor(low + 1), half)
    }
    if ((this.tidyT -= dt) < 0) { this.tidyT = 0.5; this.join() }
  }
  private land(d: Drop, floor: number, half: number) {
    d.mesh.position.y = floor + half; d.floor = floor
    if (d.vy < -3.2) { d.vy *= -0.32; d.vx *= 0.5; d.vz *= 0.5 } else { d.still = true; d.vx = d.vy = d.vz = d.bob = 0 }
  }
  private take(i: number) {
    const d = this.list[i]!, { audio, fx } = this.ctx
    const left = this.o.onTake?.(d.name, d.count) ? 0 : this.o.bag ? this.o.bag.add(d.name, d.count) : 0
    if (left >= d.count) { d.wait = d.age + 1.5; d.fly = 0; return }
    // A row of them climbs up the scale.
    this.row = Math.min(8, this.row + 1); this.rowT = 0.7
    audio.play('pickup', { volume: 0.55, pitch: 0.86 + this.row * 0.07, vary: 0.02 })
    if (d.name === 'coin') { audio.play('coin', { volume: 0.5 }); fx.sparks(d.mesh.position, '#ffd76a', 5) }
    if (left > 0) { d.count = left; d.wait = d.age + 1.5; d.fly = 0 } else this.remove(i)
  }
  /** The same things close together become one heap. */
  private join() {
    const l = this.list
    for (let i = l.length - 1; i > 0; i--) for (let j = i - 1; j >= 0; j--) {
      const a = l[i]!, b = l[j]!
      if (a.name !== b.name || a.net || b.net || !a.still || !b.still || a.mesh.position.distanceToSquared(b.mesh.position) > 1.4) continue
      b.count += a.count; b.age = Math.min(a.age, b.age); if (b.count - a.count === 1) b.mesh.geometry = heapOf(b.mesh.geometry, b.block); this.remove(i); break
    }
  }
  dispose() { this.clear(); for (const l of this.spare.values()) for (const m of l) m.material.dispose(); this.spare.clear(); this.object.removeFromParent() }
}

/** Things that lie in the world. drops = blockDrops(ctx, { bag }) in startRun, then drops.pop('wool', at, 2). */
export const blockDrops = (ctx: Ctx, o: DropsOptions = {}) => ctx.add(new Drops(ctx, o))
