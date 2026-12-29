import * as THREE from 'three'
import { clamp, type Vec3 } from './math'

// Small, deterministic collision world for characters, balls and bullets.
// Shapes stand upright (they turn around Y only), which keeps every test exact
// and cheap. Forward is +Z and a ramp rises toward its own +Z.

export type ShapeKind = 'box' | 'ramp' | 'cylinder' | 'capsule' | 'sphere' | 'field'

export interface ColliderOptions {
  kind?: 'box' | 'ramp' | 'cylinder' | 'capsule' | 'sphere'
  /** Base centre: y is the bottom of the shape. For spheres it is the centre. */
  at: Vec3 | THREE.Vector3
  /** Box and ramp: full width, height, depth. */
  size?: Vec3
  radius?: number
  height?: number
  turn?: number
  /** Ramps only: metres from the slope down to its underside, with air below for bullets, eyes and balls, as under a roof. Bodies stand on it and are kept out as before. Left out it is solid down to its base. */
  thick?: number
  /** Groups this shape belongs to. Default 'world'. */
  layer?: Layer
  /** false lets things pass through but raycasts and overlaps still find it. */
  solid?: boolean
  /** Bullets and sight pass through (fences, water). */
  seeThrough?: boolean
  /** Your own data, for example the enemy this hitbox belongs to. */
  owner?: unknown
  tag?: string
}

export type Layer = 'world' | 'enemy' | 'player' | 'pickup' | 'prop'
const BITS: Record<Layer, number> = { world: 1, enemy: 2, player: 4, pickup: 8, prop: 16 }
const maskOf = (layers?: Layer | readonly Layer[]) => {
  if (layers === undefined) return 1 | 16
  if (typeof layers === 'string') return BITS[layers]
  let m = 0
  for (const l of layers) m |= BITS[l]
  return m
}

const width = (c: Collider) => 2 * (c.kind === 'box' || c.kind === 'ramp' ? Math.max(c.hx, c.hz) : c.radius)

export class Collider {
  kind: ShapeKind = 'box'
  /** Base centre (centre for spheres). Change it with `move`. */
  readonly pos = new THREE.Vector3()
  hx = 0; hz = 0; height = 0; radius = 0
  /** Thickness of a ramp with air below. 0: solid down to its base. */
  thick = 0
  turn = 0; sin = 0; cos = 1
  layer: Layer = 'world'
  bit = 1
  solid = true
  seeThrough = false
  owner: unknown = null
  tag = ''
  enabled = true
  /** Set for moving platforms, in metres per second. Riders are carried along. */
  readonly velocity = new THREE.Vector3()
  /** Set for turning platforms, in radians per second, the same way round as turn. Riders go round with it. */
  spin = 0
  field: ((x: number, z: number) => number) | null = null
  minY = 0; maxY = 0
  /** Half extents of the footprint in world space. */
  ex = 0; ez = 0
  stamp = 0
  cells: number[] = []
  constructor(private world: Physics) {}

  /** Moves the shape. y is its base. */
  move(x: number, y: number, z: number, turn = this.turn) {
    this.pos.set(x, y, z)
    if (turn !== this.turn) this.setTurn(turn)
    this.refresh()
    return this
  }
  setTurn(t: number) { this.turn = t; this.sin = Math.sin(t); this.cos = Math.cos(t) }
  refresh() {
    if (this.kind === 'sphere') { this.minY = this.pos.y - this.radius; this.maxY = this.pos.y + this.radius; this.ex = this.ez = this.radius }
    else {
      this.minY = this.pos.y; this.maxY = this.pos.y + this.height
      if (this.kind === 'box' || this.kind === 'ramp') {
        this.ex = Math.abs(this.cos) * this.hx + Math.abs(this.sin) * this.hz
        this.ez = Math.abs(this.sin) * this.hx + Math.abs(this.cos) * this.hz
      } else this.ex = this.ez = this.radius
    }
    this.world.place(this)
  }
  remove() { this.world.remove(this) }
}

export interface Hit {
  collider: Collider
  point: THREE.Vector3
  normal: THREE.Vector3
  distance: number
  owner: unknown
  tag: string
}

const CELL = 6
const key = (cx: number, cz: number) => (cx + 4096) * 8192 + (cz + 4096)

interface Push { x: number; z: number }

export class Physics {
  gravity = 22
  private grid = new Map<number, Collider[]>()
  private fields: Collider[] = []
  readonly colliders = new Set<Collider>()
  private stamp = 1
  private found: Collider[] = []
  private hits: Hit[] = []
  private hitCursor = 0

  constructor() {
    for (let i = 0; i < 64; i++) this.hits.push({ collider: null as unknown as Collider, point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, owner: null, tag: '' })
  }

  /** Adds a shape. Keep the result if you need to move or remove it. */
  add(o: ColliderOptions): Collider {
    const c = new Collider(this)
    c.kind = o.kind ?? 'box'
    const at = o.at instanceof THREE.Vector3 ? o.at : new THREE.Vector3(o.at[0], o.at[1], o.at[2])
    c.pos.copy(at)
    c.setTurn(o.turn ?? 0)
    if (c.kind === 'box' || c.kind === 'ramp') {
      if (!o.size) throw new Error(`physics.add: a ${c.kind} needs size [width, height, depth]`)
      c.hx = o.size[0] / 2; c.height = o.size[1]; c.hz = o.size[2] / 2
      if (c.kind === 'ramp') c.thick = o.thick ?? 0
    } else {
      if (!o.radius) throw new Error(`physics.add: a ${c.kind} needs a radius`)
      c.radius = o.radius
      c.height = c.kind === 'sphere' ? o.radius * 2 : o.height ?? o.radius * 2
    }
    c.layer = o.layer ?? 'world'
    c.bit = BITS[c.layer]
    c.solid = o.solid ?? (c.layer === 'world' || c.layer === 'prop')
    c.seeThrough = o.seeThrough ?? false
    c.owner = o.owner ?? null
    c.tag = o.tag ?? ''
    this.colliders.add(c)
    c.refresh()
    return c
  }

  /** Ground from a height function. Characters, balls and rays all use it. */
  addField(height: (x: number, z: number) => number, size: number, at: Vec3 = [0, 0, 0]): Collider {
    const c = new Collider(this)
    c.kind = 'field'
    c.pos.set(at[0], at[1], at[2])
    c.hx = c.hz = c.ex = c.ez = size / 2
    c.field = (x, z) => height(x - at[0], z - at[2]) + at[1]
    c.minY = -Infinity; c.maxY = Infinity
    this.fields.push(c)
    this.colliders.add(c)
    return c
  }

  place(c: Collider) {
    if (c.kind === 'field') return
    const x0 = Math.floor((c.pos.x - c.ex) / CELL), x1 = Math.floor((c.pos.x + c.ex) / CELL)
    const z0 = Math.floor((c.pos.z - c.ez) / CELL), z1 = Math.floor((c.pos.z + c.ez) / CELL)
    const n = (x1 - x0 + 1) * (z1 - z0 + 1)
    if (c.cells.length === n && c.cells[0] === key(x0, z0) && c.cells[n - 1] === key(x1, z1)) return
    this.unplace(c)
    if (n > 4000) throw new Error('A collider is too large for the grid. Use world.ground or physics.addField for big floors.')
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
      const k = key(x, z)
      let cell = this.grid.get(k)
      if (!cell) this.grid.set(k, (cell = []))
      cell.push(c)
      c.cells.push(k)
    }
  }
  private unplace(c: Collider) {
    for (const k of c.cells) {
      const cell = this.grid.get(k)
      const i = cell ? cell.indexOf(c) : -1
      if (cell && i >= 0) { cell[i] = cell[cell.length - 1]!; cell.pop() }
    }
    c.cells.length = 0
  }
  remove(c: Collider) {
    this.unplace(c)
    this.colliders.delete(c)
    const i = this.fields.indexOf(c)
    if (i >= 0) this.fields.splice(i, 1)
  }
  clear() { for (const c of [...this.colliders]) this.remove(c) }

  private near(x: number, z: number, r: number, mask: number): Collider[] {
    const out = this.found
    out.length = 0
    const s = ++this.stamp
    const x0 = Math.floor((x - r) / CELL), x1 = Math.floor((x + r) / CELL), z0 = Math.floor((z - r) / CELL), z1 = Math.floor((z + r) / CELL)
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      const cell = this.grid.get(key(cx, cz))
      if (!cell) continue
      for (const c of cell) if (c.stamp !== s && c.enabled && (c.bit & mask)) { c.stamp = s; out.push(c) }
    }
    return out
  }

  // ---- Ground ---------------------------------------------------------------

  private topAt(c: Collider, x: number, z: number, r: number): number {
    // Highest point of c under a disc of radius r at (x, z), or -Infinity.
    if (c.kind === 'field') return Math.abs(x - c.pos.x) <= c.hx && Math.abs(z - c.pos.z) <= c.hz ? c.field!(x, z) : -Infinity
    const dx = x - c.pos.x, dz = z - c.pos.z
    if (c.kind === 'cylinder' || c.kind === 'capsule') return Math.hypot(dx, dz) <= c.radius + r * 0.6 ? c.maxY : -Infinity
    if (c.kind === 'sphere') { const d = Math.hypot(dx, dz); return d < c.radius ? c.pos.y + Math.sqrt(c.radius * c.radius - d * d) : -Infinity }
    const lx = dx * c.cos - dz * c.sin, lz = dx * c.sin + dz * c.cos
    const qx = clamp(lx, -c.hx, c.hx), qz = clamp(lz, -c.hz, c.hz)
    if ((lx - qx) ** 2 + (lz - qz) ** 2 > r * r) return -Infinity
    if (c.kind === 'box') return c.maxY
    return c.pos.y + c.height * clamp((lz + c.hz) / (2 * c.hz))
  }

  readonly groundNormal = new THREE.Vector3(0, 1, 0)
  ground: Collider | null = null

  /** Height of the highest floor at or below maxY. -Infinity when there is none. Also sets `ground` and `groundNormal`. */
  groundAt(x: number, z: number, maxY = Infinity, radius = 0.05): number {
    let best = -Infinity, who: Collider | null = null
    for (const c of this.near(x, z, radius + 0.01, 1 | 16)) {
      if (!c.solid) continue
      const y = this.topAt(c, x, z, radius)
      if (y > best && y <= maxY) { best = y; who = c }
    }
    // The lowest field is the bottom of the world, so nothing falls through it.
    let floor = Infinity, floorField: Collider | null = null
    for (const f of this.fields) {
      const y = this.topAt(f, x, z, radius)
      if (y === -Infinity) continue
      if (y > best && y <= maxY) { best = y; who = f }
      if (y < floor) { floor = y; floorField = f }
    }
    if (best === -Infinity && floorField) { best = floor; who = floorField }
    this.ground = who
    this.normalOf(who, x, z, this.groundNormal)
    return best
  }
  /** Height of the terrain or floor itself, ignoring everything that stands on it. */
  fieldAt(x: number, z: number): number { let y = -Infinity; for (const f of this.fields) y = Math.max(y, this.topAt(f, x, z, 0)); return y }
  private normalOf(c: Collider | null, x: number, z: number, out: THREE.Vector3) {
    out.set(0, 1, 0)
    if (!c) return out
    if (c.kind === 'field') {
      const h = 0.35, f = c.field!
      out.set(f(x - h, z) - f(x + h, z), 2 * h, f(x, z - h) - f(x, z + h))
      if (!Number.isFinite(out.x + out.z)) out.set(0, 1, 0)
      out.normalize()
    } else if (c.kind === 'ramp') {
      const s = c.height / (2 * c.hz)
      out.set(-s * c.sin, 1, -s * c.cos).normalize()
    }
    return out
  }

  // ---- Characters -----------------------------------------------------------

  private push: Push = { x: 0, z: 0 }

  /** Pushes an upright capsule (feet at y) out of walls. Returns true when it touched one. */
  private separate(p: THREE.Vector3, radius: number, height: number, step: number, mask: number, ignore: unknown): boolean {
    let touched = false
    for (let pass = 0; pass < 3; pass++) {
      let moved = false
      for (const c of this.near(p.x, p.z, radius, mask)) {
        if (!c.solid || (ignore !== null && c.owner === ignore)) continue
        if (p.y + height <= c.minY + 0.001) continue
        if (!this.pushOut(c, p, radius, step, c.minY > p.y + height * 0.55)) continue
        const { x, z } = this.push
        if (x === 0 && z === 0) continue
        p.x += x; p.z += z
        this.lastPush.x += x; this.lastPush.z += z
        moved = touched = true
      }
      if (!moved) break
    }
    return touched
  }
  readonly lastPush: Push = { x: 0, z: 0 }

  /** over: the shape begins above his waist. */
  private pushOut(c: Collider, p: THREE.Vector3, r: number, step: number, over = false): boolean {
    const out = this.push
    out.x = out.z = 0
    const dx = p.x - c.pos.x, dz = p.z - c.pos.z
    if (c.kind === 'cylinder' || c.kind === 'capsule' || c.kind === 'sphere') {
      if (c.maxY <= p.y + step) return false
      let cr = c.radius
      if (c.kind === 'sphere') { const dy = clamp(c.pos.y, p.y + step, p.y + 1.5) - c.pos.y; if (Math.abs(dy) >= cr) return false; cr = Math.sqrt(cr * cr - dy * dy) }
      const d = Math.hypot(dx, dz), over = cr + r - d
      if (over <= 0) return false
      if (d < 1e-5) { out.x = over; return true }
      out.x = (dx / d) * over; out.z = (dz / d) * over
      return true
    }
    const lx = dx * c.cos - dz * c.sin, lz = dx * c.sin + dz * c.cos
    const qx = clamp(lx, -c.hx, c.hx), qz = clamp(lz, -c.hz, c.hz)
    let ox = lx - qx, oz = lz - qz
    const d2 = ox * ox + oz * oz
    if (d2 >= r * r) return false
    const top = c.kind === 'box' ? c.maxY : c.pos.y + c.height * clamp((qz + c.hz) / (2 * c.hz))
    if (top <= p.y + step) return false
    if (d2 > 1e-10) {
      const d = Math.sqrt(d2), k = (r - d) / d
      ox *= k; oz *= k
    } else {
      // It is a ceiling that his head touches, because he has climbed onto something under it. The nearest side of it can be behind a wall.
      if (over) return false
      // Centre is inside: leave through the nearest side.
      const l = c.hx + lx, rr = c.hx - lx, b = c.hz + lz, f = c.hz - lz, m = Math.min(l, rr, b, f)
      ox = oz = 0
      if (m === l) ox = -(l + r); else if (m === rr) ox = rr + r; else if (m === b) oz = -(b + r); else oz = f + r
    }
    out.x = ox * c.cos + oz * c.sin; out.z = -ox * c.sin + oz * c.cos
    return true
  }

  /**
   * Moves a character. pos is the feet position and is changed in place, vel is
   * changed when it hits something. Handles walls, steps, ramps and ceilings.
   */
  moveCharacter(pos: THREE.Vector3, vel: THREE.Vector3, dt: number, o: { radius: number; height: number; step?: number; grounded: boolean; mask?: readonly Layer[]; ignore?: unknown; slopeLimit?: number }): { grounded: boolean; wall: boolean; landed: number } {
    const step = o.step ?? 0.45, mask = o.mask ? maskOf(o.mask) : 1 | 16, res = this.moveResult
    const ignore = o.ignore ?? null
    const dist = Math.hypot(vel.x, vel.z) * dt
    const parts = Math.max(1, Math.ceil(dist / (o.radius * 0.6)))
    const h = dt / parts
    const wasY = pos.y
    res.wall = false
    this.lastPush.x = this.lastPush.z = 0
    for (let i = 0; i < parts; i++) {
      pos.x += vel.x * h; pos.z += vel.z * h
      // In the air only low lips can be climbed, so jumps do not snap up ledges.
      if (this.separate(pos, o.radius, o.height, o.grounded ? step : Math.min(step, 0.22), mask, ignore)) res.wall = true
    }
    if (res.wall) {
      const l = Math.hypot(this.lastPush.x, this.lastPush.z)
      if (l > 1e-6) {
        const nx = this.lastPush.x / l, nz = this.lastPush.z / l, into = vel.x * nx + vel.z * nz
        if (into < 0) { vel.x -= nx * into; vel.z -= nz * into }
      }
    }
    pos.y += vel.y * dt
    const reach = o.grounded ? step : 0.22
    const g = this.groundAt(pos.x, pos.z, Math.max(pos.y, wasY) + reach, o.radius * 0.7)
    res.landed = 0
    const snap = o.grounded && vel.y <= 0 ? step : 0
    if (vel.y <= 0.01 && pos.y <= g + snap) {
      if (!o.grounded) res.landed = -vel.y
      pos.y = g
      vel.y = 0
      res.grounded = true
      // Riders move with their platform.
      const c = this.ground
      if (c) {
        if (c.spin) { const a = c.spin * dt, x = pos.x - c.pos.x, z = pos.z - c.pos.z, s = Math.sin(a), k = Math.cos(a); pos.x = c.pos.x + x * k + z * s; pos.z = c.pos.z + z * k - x * s }
        pos.x += c.velocity.x * dt; pos.z += c.velocity.z * dt
      }
    } else {
      res.grounded = false
      if (vel.y > 0) {
        const roof = this.ceilingAt(pos.x, pos.z, wasY + o.height * 0.5, o.radius * 0.6)
        if (pos.y + o.height > roof) { pos.y = Math.max(wasY, roof - o.height); vel.y = 0 }
      }
    }
    return res
  }
  private moveResult = { grounded: false, wall: false, landed: 0 }

  /** Lowest underside above fromY. Infinity when the sky is clear. */
  ceilingAt(x: number, z: number, fromY: number, radius = 0.05): number {
    let best = Infinity
    for (const c of this.near(x, z, radius + 0.01, 1 | 16)) {
      if (!c.solid || c.minY < fromY || c.minY >= best) continue
      if (this.topAt(c, x, z, radius) > -Infinity) best = c.minY
    }
    return best
  }

  // ---- Balls ----------------------------------------------------------------

  /** Moves a ball with gravity and bounces. Good for grenades, coins and debris. */
  moveBall(pos: THREE.Vector3, vel: THREE.Vector3, radius: number, dt: number, bounce = 0.45, friction = 0.98, gravity = this.gravity): boolean {
    vel.y -= gravity * dt
    const sp = vel.length() * dt, parts = Math.min(8, Math.max(1, Math.ceil(sp / (radius * 0.8)))), h = dt / parts
    let touched = false
    for (let i = 0; i < parts; i++) {
      pos.addScaledVector(vel, h)
      if (this.sphereContact(pos, radius, 1 | 16)) {
        pos.addScaledVector(this.contactNormal, this.contactDepth)
        const vn = vel.dot(this.contactNormal)
        if (vn < 0) { vel.addScaledVector(this.contactNormal, -(1 + (vn < -1 ? bounce : 0)) * vn); vel.multiplyScalar(friction) }
        touched = true
      }
    }
    return touched
  }

  readonly contactNormal = new THREE.Vector3()
  contactDepth = 0
  contact: Collider | null = null

  /** Deepest contact between a sphere and solid shapes. Fills contactNormal and contactDepth. */
  sphereContact(p: THREE.Vector3, r: number, mask = 1 | 16): boolean {
    let deep = 0
    const n = this.contactNormal
    this.contact = null
    for (const f of this.fields) {
      const y = this.topAt(f, p.x, p.z, 0)
      if (y === -Infinity || p.y < y - 2) continue
      this.normalOf(f, p.x, p.z, tmpN)
      const d = r - (p.y - y) * tmpN.y
      if (d > deep) { deep = d; n.copy(tmpN); this.contact = f }
    }
    for (const c of this.near(p.x, p.z, r, mask)) {
      if (!c.solid) continue
      const d = this.sphereShape(c, p, r)
      if (d > deep) { deep = d; n.copy(tmpN); this.contact = c }
    }
    this.contactDepth = deep
    return deep > 0
  }
  private sphereShape(c: Collider, p: THREE.Vector3, r: number): number {
    const dx = p.x - c.pos.x, dz = p.z - c.pos.z
    if (c.kind === 'sphere') {
      tmpN.set(dx, p.y - c.pos.y, dz)
      const d = tmpN.length() || 1e-6
      tmpN.divideScalar(d)
      return c.radius + r - d
    }
    if (c.kind === 'cylinder' || c.kind === 'capsule') {
      const d = Math.hypot(dx, dz) || 1e-6, qy = clamp(p.y, c.minY, c.maxY), k = Math.min(d, c.radius)
      tmpN.set(dx - (dx / d) * k, p.y - qy, dz - (dz / d) * k)
      const l = tmpN.length()
      if (l < 1e-6) { tmpN.set(dx / d, 0, dz / d); const side = c.radius - d, up = c.maxY - p.y; if (up < side) { tmpN.set(0, 1, 0); return up + r } return side + r }
      tmpN.divideScalar(l)
      return r - l
    }
    const lx = dx * c.cos - dz * c.sin, lz = dx * c.sin + dz * c.cos, ly = p.y - c.pos.y
    let nx = 0, ny = 0, nz = 0, depth = -1
    if (c.kind === 'ramp') {
      const s = c.height / (2 * c.hz), inv = 1 / Math.hypot(1, s)
      const plane = (ly - (lz + c.hz) * s) * inv
      const qx = clamp(lx, -c.hx, c.hx), qz = clamp(lz, -c.hz, c.hz), over = Math.abs(lx - qx) < 1e-6 && Math.abs(lz - qz) < 1e-6, under = plane + c.thick * inv
      // Nearer to the underside of a thin one than to its top: out below.
      if (over && c.thick && plane + under < 0) { depth = r + under; ny = -inv; nz = s * inv }
      else if (over && plane > -r * 2) { depth = r - plane; ny = inv; nz = -s * inv }
      else {
        const top = c.height * ((qz + c.hz) / (2 * c.hz)), qy = clamp(ly, c.thick ? Math.max(0, top - c.thick) : 0, top)
        nx = lx - qx; ny = ly - qy; nz = lz - qz
        const l = Math.hypot(nx, ny, nz) || 1e-6
        nx /= l; ny /= l; nz /= l; depth = r - l
      }
    } else {
      const qx = clamp(lx, -c.hx, c.hx), qy = clamp(ly, 0, c.height), qz = clamp(lz, -c.hz, c.hz)
      nx = lx - qx; ny = ly - qy; nz = lz - qz
      const l = Math.hypot(nx, ny, nz)
      if (l > 1e-6) { nx /= l; ny /= l; nz /= l; depth = r - l }
      else {
        const up = c.height - ly, sx = c.hx - Math.abs(lx), sz = c.hz - Math.abs(lz)
        nx = ny = nz = 0
        if (up <= sx && up <= sz) { ny = 1; depth = up + r } else if (sx < sz) { nx = Math.sign(lx) || 1; depth = sx + r } else { nz = Math.sign(lz) || 1; depth = sz + r }
      }
    }
    tmpN.set(nx * c.cos + nz * c.sin, ny, -nx * c.sin + nz * c.cos)
    return depth
  }

  // ---- Queries --------------------------------------------------------------

  /**
   * First thing a ray hits, or null. Hits are reused after 64 more raycasts, so
   * copy point and normal if you keep them.
   */
  raycast(origin: THREE.Vector3, dir: THREE.Vector3, distance: number, o: { layers?: Layer | readonly Layer[]; ignore?: unknown; sight?: boolean; /** Goes past everything narrower than this many metres: posts, lamps, thin trees. */ thicker?: number } = {}): Hit | null {
    const mask = maskOf(o.layers)
    const len = dir.length()
    if (len < 1e-9 || !Number.isFinite(distance)) return null
    const dx = dir.x / len, dy = dir.y / len, dz = dir.z / len
    let best = distance, who: Collider | null = null
    const n = bestN
    if (mask & 1) for (const f of this.fields) {
      const t = this.rayField(f, origin, dx, dy, dz, best)
      if (t < best) { best = t; who = f; this.normalOf(f, origin.x + dx * t, origin.z + dz * t, n) }
    }
    // Walk the grid cells the ray crosses.
    const s = ++this.stamp
    let cx = Math.floor(origin.x / CELL), cz = Math.floor(origin.z / CELL)
    const sx = dx > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1
    const tdx = Math.abs(dx) > 1e-9 ? CELL / Math.abs(dx) : Infinity, tdz = Math.abs(dz) > 1e-9 ? CELL / Math.abs(dz) : Infinity
    let tx = Math.abs(dx) > 1e-9 ? ((dx > 0 ? (cx + 1) * CELL - origin.x : origin.x - cx * CELL) / Math.abs(dx)) : Infinity
    let tz = Math.abs(dz) > 1e-9 ? ((dz > 0 ? (cz + 1) * CELL - origin.z : origin.z - cz * CELL) / Math.abs(dz)) : Infinity
    let t = 0
    for (let guard = 0; guard < 400 && t <= best; guard++) {
      const cell = this.grid.get(key(cx, cz))
      if (cell) for (const c of cell) {
        if (c.stamp === s) continue
        c.stamp = s
        if (!c.enabled || !(c.bit & mask) || (o.ignore !== undefined && o.ignore !== null && c.owner === o.ignore) || (o.sight !== false && c.seeThrough) || (o.thicker !== undefined && width(c) < o.thicker)) continue
        const d = this.rayShape(c, origin, dx, dy, dz, best)
        if (d < best) { best = d; who = c; n.copy(tmpN) }
      }
      if (tx < tz) { t = tx; tx += tdx; cx += sx } else { t = tz; tz += tdz; cz += sz }
    }
    if (!who) return null
    const hit = this.hits[this.hitCursor = (this.hitCursor + 1) % this.hits.length]!
    hit.collider = who; hit.distance = best; hit.owner = who.owner; hit.tag = who.tag
    hit.point.set(origin.x + dx * best, origin.y + dy * best, origin.z + dz * best)
    hit.normal.copy(n)
    return hit
  }

  /** True when nothing solid stands between two points. */
  sees(a: THREE.Vector3, b: THREE.Vector3, ignore?: unknown): boolean {
    tmpD.subVectors(b, a)
    const d = tmpD.length()
    return d < 0.01 || this.raycast(a, tmpD, d - 0.02, { ignore }) === null
  }

  private rayField(f: Collider, o: THREE.Vector3, dx: number, dy: number, dz: number, max: number): number {
    const h = f.field!
    const inside = (x: number, z: number) => Math.abs(x - f.pos.x) <= f.hx && Math.abs(z - f.pos.z) <= f.hz
    let t = 0, prev = inside(o.x, o.z) ? o.y - h(o.x, o.z) : 1
    if (prev < 0) return Infinity
    const step = Math.max(0.4, max / 160)
    while (t < max) {
      const t2 = Math.min(max, t + step), x = o.x + dx * t2, z = o.z + dz * t2
      const d = inside(x, z) ? o.y + dy * t2 - h(x, z) : 1
      if (d < 0) {
        let a = t, b = t2
        for (let i = 0; i < 10; i++) { const m = (a + b) / 2; if (o.y + dy * m - h(o.x + dx * m, o.z + dz * m) < 0) b = m; else a = m }
        return b
      }
      t = t2; prev = d
    }
    return Infinity
  }

  /** Distance along the ray to c, or Infinity. Writes the normal to tmpN. */
  private rayShape(c: Collider, o: THREE.Vector3, dx: number, dy: number, dz: number, max: number): number {
    if (c.kind === 'sphere') return raySphere(o.x - c.pos.x, o.y - c.pos.y, o.z - c.pos.z, dx, dy, dz, c.radius, max)
    const ox = o.x - c.pos.x, oy = o.y - c.pos.y, oz = o.z - c.pos.z
    if (c.kind === 'capsule') {
      // Two end spheres and the tube between them.
      const r = c.radius
      let best = Infinity
      const a = dx * dx + dz * dz, b = ox * dx + oz * dz, k = ox * ox + oz * oz - r * r
      if (a > 1e-9) {
        const disc = b * b - a * k
        if (disc >= 0) {
          const t = (-b - Math.sqrt(disc)) / a, y = oy + dy * t
          if (t >= 0 && t < max && y >= r && y <= c.height - r) { best = t; tmpN.set((ox + dx * t) / r, 0, (oz + dz * t) / r) }
        }
      }
      for (const cy of [r, Math.max(r, c.height - r)]) {
        nKeep.copy(tmpN)
        const t = raySphere(ox, oy - cy, oz, dx, dy, dz, r, Math.min(best, max))
        if (t < best) best = t; else tmpN.copy(nKeep)
      }
      return best
    }
    if (c.kind === 'cylinder') {
      const r = c.radius, a = dx * dx + dz * dz, b = ox * dx + oz * dz, k = ox * ox + oz * oz - r * r
      let best = Infinity
      if (a > 1e-9) {
        const disc = b * b - a * k
        if (disc >= 0) { const t = (-b - Math.sqrt(disc)) / a, y = oy + dy * t; if (t >= 0 && t < max && y >= 0 && y <= c.height) { best = t; tmpN.set((ox + dx * t) / r, 0, (oz + dz * t) / r) } }
      }
      for (const [y, ny] of [[c.height, 1], [0, -1]] as const) {
        if (Math.abs(dy) < 1e-9 || dy * ny > 0) continue
        const t = (y - oy) / dy
        if (t >= 0 && t < Math.min(best, max) && (ox + dx * t) ** 2 + (oz + dz * t) ** 2 <= r * r) { best = t; tmpN.set(0, ny, 0) }
      }
      return best
    }
    // Box and ramp: clip against planes in the shape's own frame.
    const lx = ox * c.cos - oz * c.sin, lz = ox * c.sin + oz * c.cos, vx = dx * c.cos - dz * c.sin, vz = dx * c.sin + dz * c.cos
    let t0 = -Infinity, t1 = max, nx = 0, ny = 0, nz = 0
    const clip = (dist: number, speed: number, ax: number, ay: number, az: number) => {
      // Plane through dist with outward normal (ax, ay, az). dist is signed distance of the origin.
      if (Math.abs(speed) < 1e-12) return dist <= 0
      const t = -dist / speed
      if (speed < 0) { if (t > t0) { t0 = t; nx = ax; ny = ay; nz = az } } else if (t < t1) t1 = t
      return t0 <= t1
    }
    if (!clip(lx - c.hx, vx, 1, 0, 0) || !clip(-lx - c.hx, -vx, -1, 0, 0) || !clip(lz - c.hz, vz, 0, 0, 1) || !clip(-lz - c.hz, -vz, 0, 0, -1) || !clip(-oy, -dy, 0, -1, 0)) return Infinity
    if (c.kind === 'box') { if (!clip(oy - c.height, dy, 0, 1, 0)) return Infinity }
    else {
      const s = c.height / (2 * c.hz), inv = 1 / Math.hypot(1, s)
      const high = oy - (lz + c.hz) * s, rise = dy - vz * s
      if (!clip(high * inv, rise * inv, 0, inv, -s * inv) || (c.thick && !clip(-(high + c.thick) * inv, -rise * inv, 0, -inv, s * inv))) return Infinity
    }
    if (t0 < 0 || t0 >= max) return Infinity
    tmpN.set(nx * c.cos + nz * c.sin, ny, -nx * c.sin + nz * c.cos)
    return t0
  }

  /** Every collider in the given layers that touches a sphere. The list is reused by the next call. */
  overlap(at: THREE.Vector3, radius: number, layers: Layer | readonly Layer[] = 'enemy'): readonly Collider[] {
    const out = this.overlapList
    out.length = 0
    for (const c of this.near(at.x, at.z, radius, maskOf(layers))) if (this.sphereShape(c, at, radius) > 0) out.push(c)
    return out
  }
  private overlapList: Collider[] = []

  /** Capsule helper for hit tests between moving things. */
  static touching(a: { x: number; y: number; z: number }, ra: number, b: { x: number; y: number; z: number }, rb: number) {
    const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z, r = ra + rb
    return dx * dx + dy * dy + dz * dz < r * r
  }
}

const tmpN = new THREE.Vector3(), bestN = new THREE.Vector3(), nKeep = new THREE.Vector3(), tmpD = new THREE.Vector3()

function raySphere(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, r: number, max: number) {
  const b = ox * dx + oy * dy + oz * dz, c = ox * ox + oy * oy + oz * oz - r * r
  if (c < 0) return Infinity
  const disc = b * b - c
  if (disc < 0) return Infinity
  const t = -b - Math.sqrt(disc)
  if (t < 0 || t >= max) return Infinity
  tmpN.set((ox + dx * t) / r, (oy + dy * t) / r, (oz + dz * t) / r)
  return t
}
