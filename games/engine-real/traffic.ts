import * as THREE from 'three'
import { angleDelta, approach, clamp, damp, lerp, Rng, toColor, type ColorLike, type Vec3 } from '../engine-next/math'
import type { Collider } from '../engine-next/physics'
import { Sculpt } from '../engine-next/sculpt'
import type { Ctx } from '../engine-next/types'
import { car, carLook, carParts, designOf, glassMaterial, headGlow, partsMaterial, shellMaterial, underParts, wheelSpots, type CarKind, type CarParts } from './cars'
import { Hook, LandRoad, type RoadOptions, type XZ } from './terrain'
import { thinNow } from './thin'

// Traffic: cars that keep their lane and their distance, slow down for bends,
// stop at red lights and for people, turn at crossings and get knocked aside when
// something hits them. All cars of a kind are drawn together, so dozens are cheap.

// ---- Drawing many cars ------------------------------------------------------

interface Seen { kind: CarKind; object: THREE.Object3D; paint: THREE.Color; /** Head lamps, brake lamps, blinker side, dirt. */ state: THREE.Vector4; roll: number; steer: number }
interface Batch { body: THREE.InstancedMesh[]; /** Simpler shapes that only throw shadows: one per car, and one per wheel. */ casts: THREE.InstancedMesh[]; wcasts: THREE.InstancedMesh[]; wheels: THREE.InstancedMesh; state: THREE.InstancedBufferAttribute; paint: THREE.InstancedBufferAttribute; wstate: THREE.InstancedBufferAttribute; wpaint: THREE.InstancedBufferAttribute; n: number; w: number }
const M = new THREE.Matrix4(), W = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), P = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1), EYE = new THREE.Vector3(), FR = new THREE.Frustum(), BALL = new THREE.Sphere()
/** Never seen: its cars have no copies outside the shadow maps. */
const caster = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })
const distants = new Map<string, CarParts>()
/** A car that is a few dozen pixels long. */
function distant(kind: CarKind, driver: boolean): CarParts { const key = `${kind}${driver}`; let d = distants.get(key); if (!d) { const c = carParts(kind, 0, false, driver); distants.set(key, (d = { ...c, shell: thinNow(c.shell, 0.1), glass: thinNow(c.glass, 0.12), parts: thinNow(c.parts, 0.1) })) } return d }
class Fleet {
  readonly object = new THREE.Group(); private readonly sets = new Map<CarKind, Batch[]>(); private readonly shade: THREE.InstancedMesh; private readonly pool: THREE.InstancedMesh; private readonly trash: { dispose(): void }[] = []
  constructor(readonly ctx: Ctx, readonly list: readonly Seen[], driver: boolean) {
    const kinds = new Map<CarKind, number>(); for (const c of list) kinds.set(c.kind, (kinds.get(c.kind) ?? 0) + 1)
    for (const [kind, n] of kinds) {
      const look = carLook(), spots = wheelSpots(designOf(kind)).length
      // Close up, in the street, and far off where only the outline is left.
      this.sets.set(kind, ([1, 0, 0] as const).map((detail, level) => {
        const c = level === 2 ? distant(kind, driver) : carParts(kind, detail, false, driver), plain = level ? c : carParts(kind, 0, false, driver), attr = (k: number, size: number) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(k * size), size); a.setUsage(THREE.DynamicDrawUsage); return a }, state = attr(n, 4), paint = attr(n, 3), wstate = attr(n * spots, 4), wpaint = attr(n * spots, 3)
        const mesh = (src: THREE.BufferGeometry, m: THREE.Material, k: number, s: THREE.InstancedBufferAttribute, p: THREE.InstancedBufferAttribute, cast = true) => { const g = new THREE.BufferGeometry(); for (const [name, a] of Object.entries(src.attributes)) g.setAttribute(name, a); g.setIndex(src.index); g.setAttribute('iState', s); g.setAttribute('iPaint', p); const x = new THREE.InstancedMesh(g, m, k); x.instanceMatrix.setUsage(THREE.DynamicDrawUsage); x.frustumCulled = false; x.castShadow = cast; x.receiveShadow = true; x.count = 0; x.userData.noBounce = x.userData.sharedGeometry = true; this.object.add(x)
          // The shape belongs to the cache, only the numbers per car are ours.
          this.trash.push(x, m, { dispose() { for (const name of Object.keys(src.attributes)) g.deleteAttribute(name); g.setIndex(null); g.dispose() } }); return x }
        const glass = mesh(c.glass, glassMaterial(c, look), n, state, paint, false); glass.renderOrder = 8
        const shell = mesh(c.shell, shellMaterial(c, look), n, state, paint, level === 1), open = kind === 'truck' || kind === 'pickup' || kind === 'military'
        const cast = (src: THREE.BufferGeometry, k: number, like: THREE.InstancedMesh) => { const x = mesh(src, caster, k, like === shell ? state : wstate, like === shell ? paint : wpaint); x.instanceMatrix = like.instanceMatrix; x.onBeforeShadow = () => { x.count = x.userData.n as number }; x.onAfterShadow = () => { x.count = 0 }; return x }
        const wheels = mesh(level === 2 ? this.disc(kind) : c.wheel, partsMaterial(look, false, true), n * spots, wstate, wpaint, false), near = level === 0
        return { casts: near ? [cast(plain.shell, n, shell), ...(open ? [cast(plain.parts, n, shell)] : [])] : [], wcasts: near ? [cast(this.disc(kind), n * spots, wheels)] : [], body: level === 2 && !open ? [shell, glass] : [shell, mesh(c.parts, partsMaterial(look), n, state, paint, open && level === 1), glass], wheels, state, paint, wstate, wpaint, n: 0, w: 0 }
      }))
    }
    const lit = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), glare = headGlow(); this.pool = new THREE.InstancedMesh(lit, glare, Math.max(1, list.length)); this.pool.frustumCulled = false; this.pool.renderOrder = 7; this.pool.count = 0; this.pool.userData.noBounce = true; this.object.add(this.pool); this.trash.push(this.pool, lit)
    const u = underParts(); this.shade = new THREE.InstancedMesh(u.g, u.m, Math.max(1, list.length)); this.shade.frustumCulled = false; this.shade.renderOrder = 5; this.shade.userData.noBounce = this.shade.userData.sharedGeometry = true; this.object.name = 'fleet'; this.object.add(this.shade, new Hook(() => this.frame())); this.trash.push(this.shade); ctx.scene.add(this.object)
  }
  /** A wheel of forty triangles. */
  private disc(kind: CarKind) { const d = designOf(kind), g = new Sculpt(0.5).paint({ shade: 0 }).cylinder(d.r, d.r, d.tyre, { rot: [0, 0, Math.PI / 2], seg: 10, color: '#0e0e0e', rough: 0.9 }).cylinder(d.r * 0.6, d.r * 0.6, 0.02, { at: [d.tyre / 2, 0, 0], rot: [0, 0, Math.PI / 2], seg: 8, color: '#6d7073', rough: 0.4, metal: 0.6 }).build(); this.trash.push(g); return g }
  private frame() {
    const cam = this.ctx.camera, q = this.ctx.renderer.quality, near = q === 2 ? 17 : q === 1 ? 11 : 7, mid = q === 2 ? 48 : q === 1 ? 30 : 18, far = q === 2 ? 620 : q === 1 ? 420 : 240; EYE.setFromMatrixPosition(cam.matrixWorld); FR.setFromProjectionMatrix(M.multiplyMatrices(cam.projectionMatrix, W.copy(cam.matrixWorld).invert())); let shades = 0, lamps = 0
    for (const s of this.sets.values()) for (const b of s) b.n = b.w = 0
    for (const c of this.list) {
      const o = c.object, d = o.position.distanceTo(EYE); if (d > far) continue
      // A car just outside the picture still throws its shadow into it.
      BALL.set(P.copy(o.position).setY(o.position.y + 1.2), d < 60 ? 10 : 5); if (!FR.intersectsSphere(BALL)) continue
      const b = this.sets.get(c.kind)![d < near ? 0 : d < mid ? 1 : 2]!, design = designOf(c.kind); M.compose(o.position, o.quaternion, ONE); for (const x of b.body) x.setMatrixAt(b.n, M)
      b.state.setXYZW(b.n, c.state.x, c.state.y, c.state.z, c.state.w); b.paint.setXYZ(b.n, c.paint.r, c.paint.g, c.paint.b); b.n++
      if (d < 260) for (const s of spots(c.kind)) { E.set(c.roll * s.side, (s.steers ? c.steer : 0) + (s.side < 0 ? Math.PI : 0), 0); W.compose(P.set(s.at[0], s.at[1], s.at[2]), Q.setFromEuler(E), ONE).premultiply(M); b.wheels.setMatrixAt(b.w, W); b.wstate.setXYZW(b.w, 0, 0, 0, c.state.w); b.wpaint.setXYZ(b.w, c.paint.r, c.paint.g, c.paint.b); b.w++ }
      if (d < 160) { W.compose(P.set(0, 0.03, (design.front + design.rear) / 2), Q.identity(), BALL.center.set(design.w * 2.5, 1, (design.front - design.rear) * 1.12)).premultiply(M); this.shade.setMatrixAt(shades++, W) }
      if (c.state.x > 0.4 && d < 240) { W.compose(P.set(0, 0.09, design.front + 7.6), Q.identity(), BALL.center.set(8.5, 1, 16)).premultiply(M); this.pool.setMatrixAt(lamps++, W) }
    }
    const send = (a: THREE.BufferAttribute, n: number) => { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true }
    for (const s of this.sets.values()) for (const b of s) {
      for (const x of b.body) { x.count = b.n; x.visible = b.n > 0; if (b.n) send(x.instanceMatrix, b.n) } b.wheels.count = b.w; b.wheels.visible = b.w > 0
      for (const x of b.casts) { x.userData.n = b.n; x.visible = b.n > 0 } for (const x of b.wcasts) { x.userData.n = b.w; x.visible = b.w > 0 }
      if (b.n) { send(b.state, b.n); send(b.paint, b.n) } if (b.w) { send(b.wheels.instanceMatrix, b.w); send(b.wstate, b.w); send(b.wpaint, b.w) }
    }
    this.pool.count = lamps; this.pool.visible = lamps > 0; if (lamps) send(this.pool.instanceMatrix, lamps)
    this.shade.count = shades; this.shade.visible = shades > 0; if (shades) send(this.shade.instanceMatrix, shades)
  }
  dispose() { this.object.removeFromParent(); for (const x of this.trash) x.dispose() }
}
const spotCache = new Map<CarKind, ReturnType<typeof wheelSpots>>()
const spots = (k: CarKind) => { let s = spotCache.get(k); if (!s) spotCache.set(k, (s = wheelSpots(designOf(k)))); return s }

// ---- Parked cars ------------------------------------------------------------

export interface ParkedCar { kind?: CarKind; at: XZ | Vec3; turn?: number; color?: ColorLike; /** 0 to 1. */ dirt?: number; /** Burnt out. */ wreck?: boolean }
/** Cars that stand still: a whole car park for a few draw calls. People and bullets collide with them. */
export function parked(ctx: Ctx, list: readonly ParkedCar[], o: { seed?: number } = {}) {
  const rng = new Rng((o.seed ?? 3) * 71), cols: Collider[] = [], seen: Seen[] = [], burnt: { dispose(): void }[] = [], common: CarKind[] = ['hatchback', 'saloon', 'saloon', 'van', 'pickup']
  for (const c of list) {
    const kind = c.kind ?? rng.pick(common), d = designOf(kind), x = c.at[0]!, z = c.at.length === 3 ? c.at[2]! : c.at[1]!, y = c.at.length === 3 ? c.at[1]! : ctx.physics.groundAt(x, z), turn = c.turn ?? 0, s = Math.sin(turn), k = Math.cos(turn), L = d.front - d.rear, mid = (d.front + d.rear) / 2; if (!Number.isFinite(y)) throw new Error(`No ground under the parked car at ${x}, ${z}`)
    const object = c.wreck ? car(kind, { wreck: true, seed: rng.int(1, 999) }).object : new THREE.Object3D(), a = ctx.physics.groundAt(x + s * L * 0.3, z + k * L * 0.3, y + 1.5), b = ctx.physics.groundAt(x - s * L * 0.3, z - k * L * 0.3, y + 1.5)
    object.position.set(x, y, z); object.rotation.set(Number.isFinite(a) && Number.isFinite(b) ? clamp(Math.atan2(b - a, L * 0.6), -0.4, 0.4) : 0, turn, 0, 'YXZ')
    cols.push(ctx.physics.add({ kind: 'box', at: [x + s * mid, y, z + k * mid], size: [d.w * 2, carParts(kind, 0).height * 0.92, L], turn, tag: 'car' }))
    if (c.wreck) { ctx.scene.add(object); burnt.push({ dispose() { object.removeFromParent(); object.traverse((m) => { if (m.userData.ownMaterial) ((m as THREE.Mesh).material as THREE.Material).dispose() }) } }) }
    else seen.push({ kind, object, paint: toColor(c.color ?? rng.pick(d.colors)).clone(), state: new THREE.Vector4(0, 0, 0, c.dirt ?? rng.range(0.2, 0.55)), roll: rng.next() * 6, steer: rng.range(-0.25, 0.25) })
  }
  const fleet = seen.length ? new Fleet(ctx, seen, false) : null
  return { object: fleet?.object ?? null, count: list.length, dispose() { fleet?.dispose(); for (const c of cols) c.remove(); for (const b of burnt) b.dispose() } }
}

// ---- Lanes ------------------------------------------------------------------

/** One path a car can follow: a stretch of lane or a turn across a junction. */
class Track {
  readonly len: number; readonly n: number; /** Safe speed at every sample. */ readonly safe: Float32Array; next: Track[] = []; from: Junction | null = null; to: Junction | null = null; group = 0; turn = 0; readonly cars: TrafficCar[] = []; into: Track | null = null
  constructor(readonly x: Float32Array, readonly y: Float32Array, readonly z: Float32Array, readonly s: Float32Array, readonly road: number, limit: number) {
    const n = (this.n = x.length); this.len = s[n - 1]!; this.safe = new Float32Array(n)
    for (let i = 0; i < n; i++) { const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 2), m = i, h0 = Math.atan2(x[m]! - x[a]!, z[m]! - z[a]!), h1 = Math.atan2(x[b]! - x[m]!, z[b]! - z[m]!), bend = a < m && m < b ? Math.abs(angleDelta(h0, h1)) / Math.max(0.5, (s[b]! - s[a]!) / 2) : 0; this.safe[i] = Math.min(limit, Math.sqrt(2.4 / Math.max(bend, 1e-4))) }
  }
  at(d: number, out: THREE.Vector3) { const { s, x, y, z, n } = this; let i = clamp(Math.floor((d / this.len) * (n - 1)), 0, n - 2); while (i > 0 && s[i]! > d) i--; while (i < n - 2 && s[i + 1]! < d) i++; const t = (d - s[i]!) / (s[i + 1]! - s[i]! || 1); return out.set(lerp(x[i]!, x[i + 1]!, t), lerp(y[i]!, y[i + 1]!, t), lerp(z[i]!, z[i + 1]!, t)) }
  heading(end: boolean) { const { x, z, n } = this, i = end ? n - 2 : 0; return Math.atan2(x[i + 1]! - x[i]!, z[i + 1]! - z[i]!) }
}
const track = (p: readonly Vec3[], road: number, limit: number) => { const n = p.length, x = new Float32Array(n), y = new Float32Array(n), z = new Float32Array(n), s = new Float32Array(n); p.forEach((q, i) => { x[i] = q[0]; y[i] = q[1]; z[i] = q[2]; s[i] = i ? s[i - 1]! + Math.hypot(q[0] - x[i - 1]!, q[2] - z[i - 1]!) : 0 }); return new Track(x, y, z, s, road, limit) }
const GO = 10, SLOW = 2.6, CLEAR = 1.6, CYCLE = (GO + SLOW + CLEAR) * 2
class Junction {
  readonly inside: TrafficCar[] = []; readonly entries: Track[] = []; readonly exits: Track[] = []; signals = false; base = 0; shift = 0
  constructor(readonly x: number, readonly z: number, public r: number) {}
  /** 2 go, 1 amber, 0 stop. */
  light(group: number, t: number) { if (!this.signals) return 2; const k = (((t + this.shift - (group * CYCLE) / 2) % CYCLE) + CYCLE) % CYCLE; return k < GO ? 2 : k < GO + SLOW ? 1 : 0 }
}

// ---- Cars that drive --------------------------------------------------------

export class TrafficCar implements Seen {
  readonly object = new THREE.Object3D(); readonly state = new THREE.Vector4(0, 0, 0, 0.3); roll = 0; steer = 0
  readonly position = this.object.position; readonly velocity = new THREE.Vector3(); speed = 0; yaw = 0; readonly length: number; readonly radius: number; readonly mass: number
  /** Set while it lies in the way after a crash. */ stalled = 0
  dead = false; health = 100
  /** @internal */ track!: Track; /** @internal */ s = 0; /** @internal */ prev: Track | null = null; /** @internal */ via: Track | null = null; /** @internal */ wait = 0; /** @internal */ room = Infinity; /** @internal */ roomV = 0; /** @internal */ keen = 1; /** @internal */ fear = 0; /** @internal */ spin = 0; /** @internal */ horn = 0
  collider!: Collider
  constructor(readonly traffic: Traffic, readonly kind: CarKind, readonly paint: THREE.Color) { const d = designOf(kind); this.length = d.front - d.rear; this.radius = d.w; this.mass = d.mass }
  /** Bullets and blasts: the driver takes fright, and a car that took enough stays where it is. */
  hurt(amount: number) { if (this.dead) return false; this.health -= amount; this.fear = 6; if (this.health <= 0) { this.dead = true; this.stalled = Infinity; this.traffic.onWrecked?.(this) } return this.dead }
  /** Knocks it off its line, metres per second. */
  knock(x: number, z: number, spin = 0) { this.velocity.set(x, 0, z); this.spin = clamp(spin, -4, 4); this.stalled = Math.max(this.stalled, 22) }
}
export interface TrafficOptions {
  /** Roads as terrain().roads, as points, or as straight pieces { from, to, width } from a city. lane is how far cars keep from the middle, for roads with parked cars. */ roads: readonly (LandRoad | RoadOptions | { from: XZ | Vec3; to: XZ | Vec3; width?: number; lane?: number })[]
  /** Default 28. */ count?: number
  /** Kinds and how common each is. */ kinds?: Partial<Record<CarKind, number>>
  /** Metres per second on a straight road. Default 13. */ speed?: number
  /** Which side of the road they keep to. Default 'right'. */ side?: 'right' | 'left'
  /** Traffic lights at crossings of sealed roads. Default true. */ signals?: boolean
  /** Head lamps. Default: by the mood of the light. */ lamps?: boolean
  /** Metres from the middle of a crossing where cars wait. Default: half the road and 4.5. */ stop?: number
  seed?: number
}
const A = new THREE.Vector3(), B = new THREE.Vector3(), LAMPS = [new THREE.Color('#ff2a16'), new THREE.Color('#ff9a1e'), new THREE.Color('#2dff8a')], DARK = [new THREE.Color('#2a0806'), new THREE.Color('#2a1a06'), new THREE.Color('#062a16')], TINT = new THREE.Color()

export class Traffic {
  readonly cars: TrafficCar[] = []
  /** A car hit something or was hit: strength in metres per second. */ onCrash: ((car: TrafficCar, strength: number, other: unknown) => void) | null = null
  /** A car took more than it could. Add your fire and smoke here. */ onWrecked: ((car: TrafficCar) => void) | null = null
  readonly junctions: Junction[] = []; private readonly links: Track[] = []; private readonly fleet: Fleet; private readonly proxies = new THREE.Group(); private stop: () => void = () => {}; private at = 0; private readonly rng: Rng; private t = 0; private tick = 0; private readonly posts: { lamp: THREE.InstancedMesh; of: { j: Junction; group: number }[]; all: THREE.InstancedMesh[]; mats: THREE.Material[] } | null; private readonly speed: number; private readonly lanes: (number | undefined)[]; private readonly lamps: boolean | undefined; private glow = 0
  constructor(readonly ctx: Ctx, o: TrafficOptions) {
    const rng = (this.rng = new Rng((o.seed ?? 1) * 131 + 5)), hand = o.side === 'left' ? -1 : 1; this.speed = o.speed ?? 13; this.lamps = o.lamps
    if (!o.roads.length) throw new Error('traffic() needs roads: terrain.roads, points, or { from, to, width } pieces')
    const roads = o.roads.map((r) => { if (r instanceof LandRoad) return r; if ('points' in r) return new LandRoad(r); const p = (v: XZ | Vec3): XZ => (v.length === 3 ? [v[0], v[2]!] : [v[0], v[1]]); return new LandRoad({ points: [p(r.from), p(r.to)], width: r.width }) })
    this.lanes = o.roads.map((r) => ('lane' in r ? r.lane : undefined)); this.network(roads, hand, o.signals ?? true, o.stop)
    const kinds = { hatchback: 4, saloon: 5, van: 2, pickup: 2, sports: 0.7, truck: 0.8, bus: 0.5, ...o.kinds } as Record<CarKind, number>, pickKind = () => { let sum = 0; for (const k in kinds) sum += kinds[k as CarKind]!; let r = rng.next() * sum; for (const k in kinds) if ((r -= kinds[k as CarKind]!) <= 0) return k as CarKind; return 'saloon' as CarKind }
    const total = this.links.reduce((a, l) => a + l.len, 0), want = Math.min(o.count ?? 28, Math.floor(total / 14))
    for (let i = 0; i < want; i++) { const kind = pickKind(), c = new TrafficCar(this, kind, toColor(rng.pick(designOf(kind).colors)).clone()); if (!this.enter(c, 0)) break; c.keen = rng.range(0.82, 1.12); c.state.w = rng.range(0.15, 0.6); const h = carParts(kind, 0).height; c.collider = ctx.physics.add({ kind: 'box', at: [c.position.x, c.position.y, c.position.z], size: [c.radius * 2, h * 0.92, c.length], turn: c.yaw, layer: 'world', solid: true, owner: c, tag: 'car' }); this.proxies.add(c.object); ctx.smooth(c.object); this.cars.push(c) }
    ctx.scene.add(this.proxies); this.fleet = new Fleet(ctx, this.cars, true); this.posts = this.plantSignals(roads, hand); this.drive()
    // A new run throws away every timer, also the one of a city that was built in setup.
    this.proxies.add(new Hook(() => { const t = ctx.time.now; if (t < this.at || t - this.at > 0.1) this.drive() }))
  }
  private drive() { this.stop(); this.at = this.ctx.time.now; this.stop = this.ctx.time.every(0, () => { this.at = this.ctx.time.now; this.step(1 / 60) }) }

  private network(roads: LandRoad[], hand: number, signals: boolean, stop?: number) {
    const { junctions, ctx } = this, ground = (x: number, z: number) => { const f = ctx.physics.fieldAt(x, z), y = Number.isFinite(f) ? f : ctx.physics.groundAt(x, z); return Number.isFinite(y) ? y : 0 }
    const add = (x: number, z: number, r: number, sealed: boolean) => { const j = junctions.find((k) => Math.hypot(k.x - x, k.z - z) < 14); if (j) { j.r = Math.max(j.r, r); return } const k = new Junction(x, z, r); k.signals = signals && sealed; k.shift = junctions.length * 7.3; junctions.push(k) }
    for (let a = 0; a < roads.length; a++) for (let b = a + 1; b < roads.length; b++) {
      const p = roads[a]!, q = roads[b]!, r = stop ?? Math.max(p.width, q.width) / 2 + 4.5, sealed = p.kind !== 'track' && q.kind !== 'track'
      for (let i = 0; i < p.n - 1; i++) for (let k = 0; k < q.n - 1; k++) { const ax = p.x[i]!, az = p.z[i]!, bx = p.x[i + 1]! - ax, bz = p.z[i + 1]! - az, cx = q.x[k]! - ax, cz = q.z[k]! - az; if (Math.abs(cx) + Math.abs(cz) > 9) { continue } const dx = q.x[k + 1]! - q.x[k]!, dz = q.z[k + 1]! - q.z[k]!, D = bx * dz - bz * dx; if (Math.abs(D) < 1e-5) continue; const t = (cx * dz - cz * dx) / D, u = (cx * bz - cz * bx) / D; if (t >= 0 && t <= 1 && u >= 0 && u <= 1) add(ax + bx * t, az + bz * t, r, sealed) }
      for (const [e, f] of [[p, q], [q, p]] as const) for (const i of [0, e.n - 1]) { const n = f.nearest(e.x[i]!, e.z[i]!); if (n.distance < f.width / 2 + 3) { const at = f.point(n.u); add(at[0], at[2], r, sealed) } }
    }
    roads.forEach((r, ri) => {
      const per = r.width >= 12 ? 2 : 1, limit = this.speed * (r.kind === 'track' ? 0.55 : 1), n = Math.max(4, Math.ceil(r.length / 2.2)); let twins: (Track | null)[][] = []
      for (const dir of [1, -1]) for (let l = 0; l < per; l++) {
        const side = -hand * dir * (per === 1 ? this.lanes[ri] ?? r.width / 4 : (r.width * (l * 2 + 1)) / 8), pts: Vec3[] = [], inside: (Junction | null)[] = []
        for (let i = 0; i < n; i++) { const u = i / (n - (r.closed ? 0 : 1)), p = r.point(dir > 0 ? u : 1 - u, side); pts.push([p[0], ground(p[0], p[2]) + 0.035, p[2]]); inside.push(junctions.find((j) => Math.hypot(j.x - p[0], j.z - p[2]) < j.r) ?? null) }
        // Cut the lane where it crosses a junction.
        let start = 0; if (r.closed) { start = inside.findIndex((j, i) => j && !inside[(i + 1) % n]); if (start < 0) { const t = track([...pts, pts[0]!], ri, limit); t.next = [t]; this.links.push(t); continue } }
        let run: Vec3[] = [], from: Junction | null = r.closed ? inside[start]! : null; const ends: (Track | null)[] = [null, null]
        const close = (to: Junction | null) => { if (run.length > 3) { const t = track(run, ri, limit); t.from = from; t.to = to; from?.exits.push(t); to?.entries.push(t); this.links.push(t); if (!to) ends[1] = t; if (!t.from) ends[0] = t } run = [] }
        for (let q = r.closed ? 1 : 0; q <= (r.closed ? n : n - 1); q++) { const i = (start + q) % n, j = inside[i]!; if (j) { close(j); from = j } else run.push(pts[i]!) }
        close(null); twins.push(ends)
      }
      // Where a road just ends, cars turn round.
      const forth = twins.slice(0, per), back = twins.slice(per); forth.forEach((f, i) => { const b = back[i]; if (!b) return; if (f[1] && b[0]) this.join(f[1], b[0], 4.5, null); if (b[1] && f[0]) this.join(b[1], f[0], 4.5, null) }); twins = []
    })
    for (const j of junctions) {
      if (j.entries.length < 3) j.signals = false; j.base = j.entries[0]?.heading(true) ?? 0
      for (const a of j.entries) { const h = a.heading(true); a.group = Math.abs(Math.sin(h - j.base)) > 0.7 ? 1 : 0; const out = j.exits.filter((b) => Math.abs(angleDelta(h, b.heading(false))) < 2.4); for (const b of out.length ? out : j.exits) this.join(a, b, 6.5, j) }
    }
    if (!this.links.length) throw new Error('traffic() found no stretch of road long enough to drive on')
  }
  private join(a: Track, b: Track, speed: number, j: Junction | null) {
    const p0 = a.at(a.len, new THREE.Vector3()), p3 = b.at(0, new THREE.Vector3()), h0 = a.heading(true), h1 = b.heading(false), d = p0.distanceTo(p3), turn = angleDelta(h0, h1), k = Math.abs(turn) > 2.6 ? Math.max(7, d * 1.4) : d * 0.4, pts: Vec3[] = [], n = Math.max(6, Math.ceil(d / 1.2)), x1 = p0.x + Math.sin(h0) * k, z1 = p0.z + Math.cos(h0) * k, x2 = p3.x - Math.sin(h1) * k, z2 = p3.z - Math.cos(h1) * k
    for (let i = 0; i <= n; i++) { const t = i / n, u = 1 - t, x = u * u * u * p0.x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * p3.x, z = u * u * u * p0.z + 3 * u * u * t * z1 + 3 * u * t * t * z2 + t * t * t * p3.z, f = this.ctx.physics.fieldAt(x, z); pts.push([x, Number.isFinite(f) ? f + 0.035 : lerp(p0.y, p3.y, t), z]) }
    const c = track(pts, a.road, Math.abs(turn) < 0.3 ? this.speed * 0.85 : speed); c.next = [b]; c.into = b; c.turn = turn; c.from = c.to = j; a.next.push(c)
  }
  /** Puts a car on a free stretch at least `away` metres from the camera. */
  private enter(c: TrafficCar, away: number) {
    const e = this.ctx.camera.position
    for (let k = 0; k < 60; k++) {
      const l = this.links[Math.floor(this.rng.next() * this.links.length)]!, s = this.rng.range(c.length / 2 + 1, Math.max(c.length / 2 + 2, l.len - c.length / 2 - 3)); if (this.rng.next() * 220 > l.len + 30 || l.cars.some((q) => Math.abs(q.s - s) < (q.length + c.length) / 2 + 5)) continue
      l.at(s, A); if (away && A.distanceTo(e) < away) continue
      c.track = l; c.s = s; c.prev = null; c.via = this.choose(l); l.cars.push(c); c.speed = this.speed * 0.5; c.stalled = c.fear = c.wait = 0; c.dead = false; c.health = 100; c.velocity.set(0, 0, 0); this.pose(c, 1); c.object.rotation.y = c.yaw
      return true
    }
    return false
  }
  private choose(l: Track) { return l.next.length ? l.next[Math.floor(this.rng.next() * l.next.length)]! : null }
  /** A place d metres ahead of the middle of the car, over the seams between tracks. */
  private ahead(c: TrafficCar, d: number, out: THREE.Vector3) { const s = c.s + d; if (s < 0 && c.prev) return c.prev.at(c.prev.len + s, out); if (s > c.track.len) { const n = c.track.into ?? c.via; if (n) return n.at(Math.min(n.len, s - c.track.len), out) } return c.track.at(clamp(s, 0, c.track.len), out) }
  private pose(c: TrafficCar, dt: number) {
    const d = designOf(c.kind), f = this.ahead(c, d.axles[0], A), b = this.ahead(c, d.axles[1], B), base = d.axles[0] - d.axles[1], was = c.yaw; c.yaw = Math.atan2(f.x - b.x, f.z - b.z); const k = d.axles[0] / base
    c.object.position.set(lerp(f.x, b.x, k), lerp(f.y, b.y, k), lerp(f.z, b.z, k)); c.object.rotation.set(-Math.atan2(f.y - b.y, base), c.yaw, 0, 'YXZ')
    const turn = angleDelta(was, c.yaw) / Math.max(dt, 1e-3); c.steer = damp(c.steer, clamp(Math.atan2(turn * base, Math.max(2, c.speed)), -0.55, 0.55), 8, dt)
  }

  private step(dt: number) {
    const { ctx, cars } = this, p = ctx.player as unknown as { position?: THREE.Vector3; velocity?: THREE.Vector3; radius?: number; dead?: boolean } | null; this.t += dt; this.tick++
    if (this.tick % 30 === 1) { const mood = (ctx.sky as { mood?: string }).mood; this.glow = this.lamps ?? (mood === 'night' || mood === 'dusk' || mood === 'storm' || mood === 'dawn') ? 1 : 0 }
    if (this.tick % 12 === 1) this.showSignals()
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i]!; c.horn -= dt; c.fear = Math.max(0, c.fear - dt)
      for (const v of ctx.vehicles) this.touch(c, v as unknown as { position: THREE.Vector3; velocity: THREE.Vector3; radius: number })
      if (c.stalled > 0) { this.slide(c, dt); continue }
      if ((this.tick + i) % 4 === 0) this.look(c, p)
      const { track: k, s } = c, half = c.length / 2, v = c.speed; let top = this.speed * c.keen * (c.fear > 0 ? 1.45 : 1), gap = c.room, lead = c.roomV
      // Bends ahead, early enough to brake for them.
      const reach = v * 2.4 + 6, n = k.into ?? c.via; for (let q = Math.max(0, Math.floor((s / k.len) * (k.n - 1))); q < k.n && k.s[q]! < s + reach; q += 2) top = Math.min(top, Math.sqrt(k.safe[q]! ** 2 + 4.4 * Math.max(0, k.s[q]! - s - 2)))
      if (n && k.len - s < reach) for (let q = 0; q < n.n && n.s[q]! < reach - (k.len - s); q += 2) top = Math.min(top, Math.sqrt(n.safe[q]! ** 2 + 4.4 * Math.max(0, k.len - s + n.s[q]! - 2)))
      const follow = (t: Track, add: number) => { for (let q = 0; q < t.cars.length; q++) { const o = t.cars[q]!; if (o === c) continue; const g = add + o.s - s - half - o.length / 2; if (o.s + add > s && g < gap) { gap = Math.max(0.05, g); lead = o.speed } } }
      follow(k, 0); if (n) { follow(n, k.len); if (n.into && k.len - s < 30) follow(n.into, k.len + n.len) }
      const j = k.into ? null : k.to, line = k.len - s - half - 0.6
      if (j && c.via && line < Math.max(16, (v * v) / 5 + 6) && line > -2.5 && !this.mayGo(c, j, line, v)) { if (line < gap) { gap = Math.max(0.05, line + 1.6); lead = 0 } if (v < 0.4) c.wait += dt }
      const wish = 2.1 + Math.max(0, v * 1.15 + (v * (v - lead)) / (2 * Math.sqrt(2 * 3))), a = clamp(1.9 * (1 - (v / Math.max(0.5, top)) ** 4 - (gap < 200 ? (wish / Math.max(0.3, gap)) ** 2 : 0)), -8.5, 2.4)
      c.speed = Math.max(0, v + a * dt); if (gap < 1.2 && c.speed < 0.6) c.speed = 0; c.s += c.speed * dt; c.roll += (c.speed * dt) / designOf(c.kind).r
      if (c.s >= k.len) this.move(c)
      this.pose(c, dt); c.velocity.set(Math.sin(c.yaw) * c.speed, 0, Math.cos(c.yaw) * c.speed)
      const near = c.track.into ? c.track.turn : c.via && c.track.len - c.s < 38 ? c.via.turn : 0, blink = (this.t + i * 0.13) % 0.76 < 0.4, st = c.state
      st.x = damp(st.x, this.glow, 6, dt); st.y = damp(st.y, a < -1.1 || c.speed < 0.15 ? 1 : 0, 18, dt); st.z = blink && Math.abs(near) > 0.45 ? Math.sign(near) : 0
      this.box(c)
    }
  }
  private box(c: TrafficCar) { const d = designOf(c.kind), m = (d.front + d.rear) / 2, o = c.object.position, y = c.object.rotation.y; c.collider.move(o.x + Math.sin(y) * m, o.y, o.z + Math.cos(y) * m, y) }
  private move(c: TrafficCar) {
    const k = c.track, n = k.into ?? c.via; if (!n) { c.s = k.len; c.speed = 0; return }
    this.leave(c); c.s -= k.len; c.prev = k; c.track = n; n.cars.push(c); c.wait = 0; if (k.into) { const q = k.from; if (q) { const i = q.inside.indexOf(c); if (i >= 0) q.inside.splice(i, 1) } } if (!n.into) c.via = this.choose(n)
  }
  private leave(c: TrafficCar) { const l = c.track.cars, i = l.indexOf(c); if (i >= 0) l.splice(i, 1) }
  /** Right of way: lights, cars already inside, oncoming cars when turning across, and room on the far side. */
  private mayGo(c: TrafficCar, j: Junction, line: number, v: number) {
    if (j.inside.includes(c)) return true
    const via = c.via!, me = c.track, light = j.light(me.group, this.t); if (light === 0 || (light === 1 && line > (v * v) / 7)) return false
    if (line > 9 + v * 0.5) return light === 2 && j.signals ? true : j.inside.length === 0
    for (const o of via.into!.cars) if (o.s - o.length / 2 < c.length + 3 && o.speed < 2.5) return false
    const across = Math.abs(via.turn) > 0.5
    for (const o of j.inside) { if (o.prev === me || o.track === me) continue; const theirs = o.track.into ? o.track : o.via, bend = theirs ? Math.abs(theirs.turn) > 0.5 : true, same = j.signals && (o.prev ?? o.track).group === me.group && !o.track.next.includes(via); if (!same || across || bend) return false }
    if (across) for (const l of j.entries) { if (l === me || (j.signals && l.group !== me.group)) continue; for (const o of l.cars) if (l.len - o.s < 24 && o.speed > 2.5 && Math.abs(o.via?.turn ?? 0) < 0.5 && c.wait < 14) return false }
    if (!j.signals) for (const l of j.entries) { if (l === me) continue; for (const o of l.cars) if (o !== c && l.len - o.s < 15 && o.wait > c.wait + 0.1) return false }
    j.inside.push(c); return true
  }
  /** People and other vehicles in front of the bumper. */
  private look(c: TrafficCar, p: { position?: THREE.Vector3; velocity?: THREE.Vector3; radius?: number; dead?: boolean } | null) {
    const { ctx } = this, reach = 9 + c.speed * 1.9; c.room = Infinity; c.roomV = 0; const s = Math.sin(c.yaw), k = Math.cos(c.yaw), o = c.object.position, bend = c.steer * 0.045
    const see = (q: THREE.Vector3 | undefined, r: number, v?: THREE.Vector3) => { if (!q) return false; const dx = q.x - o.x, dz = q.z - o.z; if (Math.abs(dx) + Math.abs(dz) > reach * 1.5 || Math.abs(q.y - o.y) > 3) return false; const f = dx * s + dz * k; if (f < 0 || f > reach + c.length / 2) return false; const side = dx * k - dz * s - bend * f * f, g = f - c.length / 2 - r; if (Math.abs(side) > c.radius + r + 0.35 || g >= c.room) return false; c.room = Math.max(0.05, g - 0.8); c.roomV = v ? Math.max(0, v.x * s + v.z * k) : 0; return true }
    if (p && !p.dead && see(p.position, p.radius ?? 0.4, p.velocity) && c.speed < 0.5 && c.horn <= 0) { c.horn = this.rng.range(3, 7); ctx.audio.play('horn', { at: o, volume: 0.6, pitch: c.mass > 4 ? 0.7 : 1.05 }) }
    for (const v of ctx.vehicles) if (v !== (p as unknown)) see(v.position, v.radius, v.velocity)
    for (const m of ctx.mobs.list) if (!m.dead) see(m.position, m.radius)
    for (const w of ctx.mobs.crowds) for (const m of w.list) if (!m.dead) see(m.position, m.radius)
    for (const q of this.cars) if (q !== c && q.stalled > 0) see(q.position, q.radius)
  }
  /** A driven car runs into one of ours. */
  private touch(c: TrafficCar, v: { position: THREE.Vector3; velocity: THREE.Vector3; radius: number; speed?: number; throttle?: number; yaw?: number }) {
    const o = c.object.position, dx = v.position.x - o.x, dz = v.position.z - o.z; if (Math.abs(dx) + Math.abs(dz) > 14 || Math.abs(v.position.y - o.y) > 2.2) return
    const y = c.object.rotation.y, s = Math.sin(y), k = Math.cos(y), lz = dx * s + dz * k, lx = dx * k - dz * s, wx = c.radius + v.radius + 0.25, wz = c.length / 2 + v.radius + 0.75; if (Math.abs(lx) > wx || Math.abs(lz) > wz) return
    const flat = Math.abs(lx) / wx > Math.abs(lz) / wz, nx = flat ? k * Math.sign(lx) : s * Math.sign(lz), nz = flat ? -s * Math.sign(lx) : k * Math.sign(lz), hit = -((v.velocity.x - c.velocity.x) * nx + (v.velocity.z - c.velocity.z) * nz)
    if (hit < 2.5) {
      // Leaning on it with the engine running moves it out of the way.
      const gas = v.throttle ?? 0, into = -(Math.sin(v.yaw ?? 0) * nx + Math.cos(v.yaw ?? 0) * nz) * gas; if (into < 0.25) return
      const go = Math.min(3.6, Math.abs(v.speed ?? 0) + 1.3) * into * clamp(2.6 / (c.mass + 1), 0.2, 1), now = -(c.velocity.x * nx + c.velocity.z * nz)
      if (now < go) { c.velocity.x -= nx * (go - now); c.velocity.z -= nz * (go - now) }
      if (Math.abs(c.spin) < 0.35) c.spin += (flat ? -lz * Math.sign(lx) : lx * Math.sign(lz)) * into * 0.05; c.stalled = Math.max(c.stalled, 6); return
    }
    const share = clamp(1.5 / (c.mass + 0.7), 0.12, 0.85), x = -nx * hit * share, z = -nz * hit * share; c.knock(c.velocity.x * 0.5 + x, c.velocity.z * 0.5 + z, (flat ? -lz * Math.sign(lx) : lx * Math.sign(lz)) * hit * 0.06 * share); v.velocity.x += nx * hit * 0.55; v.velocity.z += nz * hit * 0.55; if (typeof v.speed === 'number') v.speed *= 0.55
    this.ctx.audio.play('clang', { at: o, volume: clamp(hit / 14, 0.25, 1), pitch: 0.6 }); this.ctx.fx.sparks?.(A.set(o.x + (dx * c.radius) / Math.max(1, Math.hypot(dx, dz)), o.y + 0.6, o.z + (dz * c.radius) / Math.max(1, Math.hypot(dx, dz)))); this.onCrash?.(c, hit, v)
  }
  private slide(c: TrafficCar, dt: number) {
    const v = c.velocity, l = Math.hypot(v.x, v.z), o = c.object.position, st = c.state
    if (l > 0.05) { const f = Math.max(0, l - 7.5 * dt) / l, nx = o.x + v.x * dt, nz = o.z + v.z * dt, g = this.ctx.physics.fieldAt(nx, nz); v.x *= f; v.z *= f; o.x = nx; o.z = nz; if (Number.isFinite(g)) o.y = approach(o.y, g + 0.03, 6 * dt); c.spin = damp(c.spin, 0, 2.2, dt); c.yaw += c.spin * dt; c.object.rotation.y = c.yaw; this.box(c) }
    c.speed = 0; st.y = 0; st.x = damp(st.x, c.dead ? 0 : this.glow, 4, dt); st.z = !c.dead && this.t % 0.76 < 0.4 ? 2 : 0; if (c.stalled !== Infinity) c.stalled -= dt
    // It goes on once nobody watches: somewhere else, as another driver's car.
    if (c.stalled <= 0) { if (o.distanceTo(this.ctx.camera.position) > 130) { this.leave(c); for (const j of this.junctions) { const i = j.inside.indexOf(c); if (i >= 0) j.inside.splice(i, 1) } if (this.enter(c, 130)) { this.box(c); return } c.track.cars.push(c) } c.stalled = 2 }
  }

  private plantSignals(roads: LandRoad[], hand: number) {
    const of: { j: Junction; group: number }[] = [], at: THREE.Matrix4[] = []
    for (const j of this.junctions) if (j.signals) for (const e of j.entries) { const h = e.heading(true), p = e.at(e.len, new THREE.Vector3()), w = roads[e.road]!.width, off = -hand * (w / 2 + 1.1 - (this.lanes[e.road] ?? w / 4)); of.push({ j, group: e.group }); at.push(new THREE.Matrix4().compose(new THREE.Vector3(p.x + Math.cos(h) * off, this.ctx.physics.groundAt(p.x + Math.cos(h) * off, p.z - Math.sin(h) * off, p.y + 3), p.z - Math.sin(h) * off), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), h + Math.PI), new THREE.Vector3(1, 1, 1))) }
    if (!of.length) return null
    const post = new Sculpt(1).cylinder(0.055, 0.045, 3.4, { at: [0, 1.6, 0], color: '#5c5f5e', rough: 0.55, metal: 0.6, seg: 10 }).cylinder(0.11, 0.11, 0.3, { at: [0, 0.12, 0], color: '#4c4f4e', rough: 0.6, metal: 0.5, seg: 10 }).box([0.3, 0.92, 0.2], { at: [0, 2.5, 0.12], color: '#141615', rough: 0.55 }).box([0.42, 1.04, 0.02], { at: [0, 2.5, 0.01], color: '#101211', rough: 0.7 })
    for (let i = 0; i < 3; i++) post.box([0.25, 0.02, 0.15], { at: [0, 2.33 + i * 0.29, 0.27], color: '#0f1110', rough: 0.7 })
    const g = post.build(), pm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.35 }), lm = new THREE.MeshBasicMaterial({ toneMapped: false }), disc = new THREE.CircleGeometry(0.095, 18), body = new THREE.InstancedMesh(g, pm, of.length), lamp = new THREE.InstancedMesh(disc, lm, of.length * 3); body.castShadow = body.receiveShadow = true
    at.forEach((m, i) => { body.setMatrixAt(i, m); for (let k = 0; k < 3; k++) { lamp.setMatrixAt(i * 3 + k, W.makeTranslation(0, 2.79 - k * 0.29, 0.225).premultiply(m)); lamp.setColorAt(i * 3 + k, DARK[k]!) } })
    body.computeBoundingSphere(); lamp.computeBoundingSphere(); this.proxies.add(body, lamp)
    return { lamp, of, all: [body, lamp], mats: [pm, lm] }
  }
  private showSignals() {
    const p = this.posts; if (!p) return
    p.of.forEach(({ j, group }, i) => { const l = j.light(group, this.t); for (let k = 0; k < 3; k++) { const on = (k === 0 && l === 0) || (k === 1 && l === 1) || (k === 2 && l === 2); p.lamp.setColorAt(i * 3 + k, TINT.copy((on ? LAMPS : DARK)[k]!).multiplyScalar(on ? 5 : 0.5)) } }); p.lamp.instanceColor!.needsUpdate = true
  }
  /** Closest car to a place, for example the one to steal. */
  nearest(p: { x: number; z: number }, range = Infinity): TrafficCar | null { let best: TrafficCar | null = null, d = range; for (const c of this.cars) { const q = Math.hypot(c.position.x - p.x, c.position.z - p.z); if (q < d) { d = q; best = c } } return best }
  /** Takes a car out for good, for example because the player drives off in it. */
  remove(c: TrafficCar) { const i = this.cars.indexOf(c); if (i < 0) return; this.leave(c); for (const j of this.junctions) { const k = j.inside.indexOf(c); if (k >= 0) j.inside.splice(k, 1) } c.collider.remove(); c.object.removeFromParent(); this.cars.splice(i, 1) }
  dispose() { this.stop(); this.fleet.dispose(); this.proxies.removeFromParent(); for (const c of this.cars) c.collider.remove(); if (this.posts) { for (const m of this.posts.all) { m.geometry.dispose(); m.dispose() } for (const m of this.posts.mats) m.dispose() } }
}
/** Dozens of cars that follow the roads, stop at lights and for people. */
export const traffic = (ctx: Ctx, o: TrafficOptions) => new Traffic(ctx, o)
