import * as THREE from 'three'
import { angleDelta, clamp, toColor, type ColorLike } from './math'
import { clayMaterial } from './materials'
import { bake, type Baked, type BakeOptions, type Span } from './crowd-bake'
import type { Nav } from './mobs'
import type { Collider, Physics } from './physics'

// Hundreds of walking copies of any creature, person or vehicle in one draw call.
// For a swarm, an audience, a herd or street life. Use mobs for the few that think.

export interface CrowdOptions extends Partial<BakeOptions> {
  /** Ground height, for hills. */
  ground?: (x: number, z: number) => number
  shadows?: boolean
  /** Seconds a fallen body lies before it sinks away. */
  linger?: number
  /** ctx.crowd only. Shots, blasts and swings hit them like mobs, and a top-down hero aims at them. */
  enemy?: boolean
  /** Runs once for each one that falls. */
  onDeath?: (w: CrowdMember) => void
}
/** What ctx.crowd lends: floors and walls of the level, and bodies that shots can hit. */
export interface CrowdWorld { physics: Physics; nav(): Nav | null; died(w: CrowdMember): void; /** Damage boost of the player who fights this crowd. */ boost(): number }
export interface MemberOptions { at?: readonly [number, number, number] | { x: number; y: number; z: number }; yaw?: number; scale?: number; /** Multiplies its colours. */ tint?: ColorLike; health?: number }
export interface CrowdHit { walker: CrowdMember; distance: number; point: THREE.Vector3 }

/** One of the crowd. Change x and z and it walks there by itself. */
export class CrowdMember {
  x = 0; y = 0; z = 0; yaw = 0; scale = 1
  health = 1
  /** False from the moment it falls. */
  alive = true
  /** Where it should look. null: the way it goes. */
  face: number | null = null
  /** Free space for your own values. */
  data: Record<string, any> = {}
  /** @internal */ _ = { px: 0, pz: 0, speed: 0, span: null as unknown as Span, t: 0, len: 1, fade: 1, i0: 0, i1: 0, mix: 0, f0: 0, f1: 0, fmix: 0, flash: 0, hit: null as (() => void) | null, kx: 0, kz: 0, down: 0, r: 1, g: 1, b: 1, tr: 1, tg: 1, tb: 1, gone: false, ax: 0, ay: 0, az: 0, aw: 0, py: 0, pw: 0, gy: 0, lift: 0, n: 0, ux: 0, uz: 0 }
  /** @internal */ collider: Collider | null = null
  constructor(private readonly crowd: Crowd) {}
  get dead() { return !this.alive }
  private spot: THREE.Vector3 | null = null
  /** The same shape as a mob: position, center, radius, height, hurt. A copy: to move one, set x and z. */
  get position() { return (this.spot ??= new THREE.Vector3()).set(this.x, this.y, this.z) }
  get radius() { return this.crowd.radius * this.scale }
  get height() { return this.crowd.height * this.scale }
  center(out = new THREE.Vector3()) { return out.set(this.x, this.y + (this.crowd.air ? 0 : this.height * 0.5), this.z) }
  distance(p: { x: number; z: number }) { return Math.hypot(this.x - p.x, this.z - p.z) }
  get attacking() { return this._.span === this.crowd.moves.attack && this._.t < 1 }
  /** Strikes. onHit runs when the blow lands. */
  attack(seconds?: number, onHit?: () => void) {
    if (!this.alive) return 0
    const s = this.crowd.moves.attack
    this.crowd.start(this, s); this._.len = seconds ?? s.seconds; this._.hit = onHit ?? null
    return this._.len
  }
  flash(color: ColorLike = '#ffffff', strength = 0.85) { const c = toColor(color), s = this._; s.r = c.r; s.g = c.g; s.b = c.b; s.flash = strength; return this }
  /** Takes health, lights up and pushes back from a point. Returns true when this was the last blow. */
  hurt(amount = 1, o: { from?: { x: number; z: number }; push?: number; knock?: number } = {}) {
    if (!this.alive) return false
    this.health -= amount * (this.crowd.world?.boost() ?? 1); this.flash()
    if (o.from) { const dx = this.x - o.from.x, dz = this.z - o.from.z, l = Math.hypot(dx, dz) || 1, p = o.push ?? o.knock ?? 4; this._.kx += (dx / l) * p; this._.kz += (dz / l) * p }
    if (this.health > 0) return false
    this.die()
    return true
  }
  /** Multiplies its colours. */
  tint(color: ColorLike) { const c = toColor(color), s = this._; s.tr = c.r; s.tg = c.g; s.tb = c.b; return this }
  /** Falls over, lies there a moment and is taken away. */
  die() { if (!this.alive) return; this.alive = false; this._.hit = null; this.crowd.start(this, this.crowd.moves.die); this._.len = this.crowd.moves.die.seconds; this.crowd.fell(this) }
  /** Takes it away at once. */
  remove() { this.alive = false; this._.gone = true; this.collider?.remove(); this.collider = null }
}

const HEAD = /* glsl */ `
#include <common>
attribute vec4 aSkin, aPose; attribute vec3 aFrom;
uniform highp sampler2D tBones;
mat4 crowdM;
void crowdRow(float row, float w, inout vec4 a, inout vec4 b, inout vec4 c) {
  int y = int(row), p = int(aSkin.x) * 3, q = int(aSkin.y) * 3;
  float u = w * aSkin.z, v = w * aSkin.w;
  a += u * texelFetch(tBones, ivec2(p, y), 0); b += u * texelFetch(tBones, ivec2(p + 1, y), 0); c += u * texelFetch(tBones, ivec2(p + 2, y), 0);
  if (v > 0.) { a += v * texelFetch(tBones, ivec2(q, y), 0); b += v * texelFetch(tBones, ivec2(q + 1, y), 0); c += v * texelFetch(tBones, ivec2(q + 2, y), 0); }
}
void crowdPose() {
  vec4 a = vec4(0.), b = a, c = a; float k = aPose.w;
  crowdRow(aPose.x, k * (1. - aPose.z), a, b, c); crowdRow(aPose.y, k * aPose.z, a, b, c);
  if (k < 1.) { crowdRow(aFrom.x, (1. - k) * (1. - aFrom.z), a, b, c); crowdRow(aFrom.y, (1. - k) * aFrom.z, a, b, c); }
  crowdM = mat4(a.x, b.x, c.x, 0., a.y, b.y, c.y, 0., a.z, b.z, c.z, 0., a.w, b.w, c.w, 1.);
}
`
type Shader = THREE.WebGLProgramParametersWithUniforms
function bend(s: Shader, tex: THREE.Texture) {
  s.uniforms.tBones = { value: tex }
  s.vertexShader = s.vertexShader.replace('#include <common>', HEAD).replace('void main() {', 'void main() {\ncrowdPose();')
    .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal = mat3(crowdM) * objectNormal;').replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = (crowdM * vec4(transformed, 1.)).xyz;')
}
function materials(tex: THREE.Texture) {
  const look = clayMaterial(), clay = look.onBeforeCompile
  look.onBeforeCompile = (s, r) => {
    clay.call(look, s, r); bend(s, tex)
    // The flash of a hit belongs to each copy here, not to the material.
    s.vertexShader = s.vertexShader.replace('mat4 crowdM;', 'mat4 crowdM; attribute vec4 aFlash; varying vec4 vFlash;').replace('crowdPose();\n', 'crowdPose(); vFlash = aFlash;\n')
    s.fragmentShader = s.fragmentShader.replace('uniform vec4 uFlash;', 'varying vec4 vFlash;').replaceAll('uFlash', 'vFlash')
  }
  look.customProgramCacheKey = () => 'clay-crowd'
  const depth = new THREE.MeshDepthMaterial()
  depth.onBeforeCompile = (s) => bend(s, tex)
  depth.customProgramCacheKey = () => 'depth-crowd'
  return { look, depth }
}

/** All crowds in use, so the engine can draw them between two updates. */
const live = new Set<Crowd>()
export const frameCrowds = (alpha: number) => { for (const c of live) c.frame(alpha) }

const N = new THREE.Vector3(), C = new THREE.Vector3(), HERO = new THREE.Vector3()
const FADE = 0.16, CELLS = 1024, O = new THREE.Vector3(), D = new THREE.Vector3()
export class Crowd {
  readonly object: THREE.InstancedMesh
  /** Everyone, the falling included. Do not change the list yourself. */
  readonly list: CrowdMember[] = []
  readonly radius: number; readonly height: number; readonly air: boolean
  /** Made with ctx.crowd: the engine calls tick(). */
  byEngine = false
  world: CrowdWorld | null = null
  /** Someone else sets the height of each one. */
  steady = false
  private turn = 0; private beat = 0
  /** Triangles of one copy. */
  readonly triangles: number
  /** @internal */ readonly moves: Baked['moves']
  private pose: THREE.InstancedBufferAttribute; private from: THREE.InstancedBufferAttribute; private lit: THREE.InstancedBufferAttribute
  private heads = new Int32Array(CELLS); private next: Int32Array
  private readonly hitInfo = { walker: null as unknown as CrowdMember, distance: 0, point: new THREE.Vector3() }

  constructor(readonly kind: string, readonly max: number, private o: CrowdOptions = {}) {
    const b = bake(kind, { colors: o.colors, size: o.size, weapon: o.weapon, detail: o.detail ?? 760 })
    this.moves = b.moves; this.radius = b.radius; this.height = b.height; this.air = b.air; this.triangles = b.triangles
    // The model is shared between crowds. What each copy does is not.
    const geo = new THREE.BufferGeometry(); for (const [n, a] of Object.entries(b.geo.attributes)) geo.setAttribute(n, a); geo.setIndex(b.geo.index)
    const attr = (n: string, k: number) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(max * k), k); a.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(n, a); return a }
    this.pose = attr('aPose', 4); this.from = attr('aFrom', 3); this.lit = attr('aFlash', 4); this.next = new Int32Array(max)
    const m = materials(b.tex)
    this.object = new THREE.InstancedMesh(geo, m.look, max)
    this.object.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3).fill(1), 3)
    this.object.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.object.instanceColor.setUsage(THREE.DynamicDrawUsage)
    this.object.customDepthMaterial = m.depth; this.object.count = 0
    this.object.frustumCulled = false; this.object.castShadow = o.shadows ?? true; this.object.receiveShadow = true
    live.add(this)
  }
  get full() { return this.list.length >= this.max }
  /** How many are still standing. */
  get alive() { let n = 0; for (const w of this.list) if (w.alive) n++; return n }

  /** Adds one. Returns null when the crowd is full. */
  add(o: MemberOptions = {}): CrowdMember | null {
    if (this.full) return null
    const w = new CrowdMember(this), s = w._, a = o.at
    if (a) { if ('x' in a) { w.x = a.x; w.y = a.y; w.z = a.z } else { w.x = a[0]; w.y = a[1]; w.z = a[2] } }
    w.yaw = o.yaw ?? Math.random() * 6.28; w.scale = o.scale ?? 1; w.health = o.health ?? 1
    if (o.tint) { const c = toColor(o.tint); s.tr = c.r; s.tg = c.g; s.tb = c.b }
    if (this.o.ground) w.y = this.o.ground(w.x, w.z)
    s.px = w.x; s.py = w.y; s.pz = w.z; s.pw = w.yaw; s.span = this.moves.idle; s.t = Math.random()
    if (this.world && !this.o.ground) { const g = this.world.physics.groundAt(w.x, w.z, w.y + 1.5); s.gy = g > -Infinity ? g : w.y; s.lift = this.air ? (a && w.y > s.gy + 0.3 ? w.y - s.gy : 1.5 * w.scale) : 0; w.y = s.gy + s.lift; s.py = w.y }
    if (this.world && this.o.enemy) w.collider = this.world.physics.add({ kind: 'capsule', at: [w.x, w.y - (this.air ? w.height / 2 : 0), w.z], radius: w.radius, height: w.height, layer: 'enemy', solid: false, owner: w, tag: 'crowd' })
    s.n = this.turn++
    this.list.push(w)
    return w
  }
  get enemy() { return this.world !== null && this.o.enemy === true }
  /** @internal */
  fell(w: CrowdMember) { w.collider?.remove(); w.collider = null; this.world?.died(w); this.o.onDeath?.(w) }
  /** @internal The way around walls, looked up now and then for each one. */
  private lead(w: CrowdMember, nav: Nav, to: { x: number; y?: number; z: number }, l: number, dx: number, dz: number) {
    const s = w._
    if ((this.turn + s.n) % 10 === 0 || (!s.ux && !s.uz)) {
      s.ux = dx / l; s.uz = dz / l
      if (l > 2 && !this.world!.physics.sees(C.set(w.x, w.y + 0.8, w.z), HERO.set(to.x, (to.y ?? w.y) + 0.8, to.z)) && nav.dir(w, N)) { s.ux = N.x; s.uz = N.z }
    }
  }
  /** @internal Changes what one does, blending from the pose it is in. */
  start(w: CrowdMember, span: Span) { const s = w._; if (s.span === span && s.t < 1 && span !== this.moves.attack) return; s.f0 = s.i0; s.f1 = s.i1; s.fmix = s.mix; s.fade = 0; s.span = span; s.t = span.stride && s.t < 1 ? s.t : 0 }

  /**
   * Walks everyone toward a point and keeps them from standing inside each other.
   * stop: how close they come. onReach runs every step for each one that is there.
   */
  chase(dt: number, to: { x: number; z: number }, o: { speed?: number; stop?: number; apart?: number; onReach?: (w: CrowdMember) => void } = {}) {
    const { list, heads, next } = this, speed = o.speed ?? 2.4, gap = (o.apart ?? this.radius) * 2, stop = o.stop ?? this.radius * 2 + 0.4, cell = Math.max(0.4, gap)
    const nav = !this.air && this.world ? this.world.nav() : null, leads = !!nav?.leads(to)
    const key = (x: number, z: number) => ((x * 73856093) ^ (z * 19349663)) & (CELLS - 1)
    this.turn++
    heads.fill(-1)
    for (let i = 0; i < list.length; i++) { const w = list[i]!; if (!w.alive) continue; const k = key(Math.floor(w.x / cell), Math.floor(w.z / cell)); next[i] = heads[k]!; heads[k] = i }
    for (let i = 0; i < list.length; i++) {
      const w = list[i]!
      if (!w.alive) continue
      const dx = to.x - w.x, dz = to.z - w.z, l = Math.hypot(dx, dz) || 1, cx = Math.floor(w.x / cell), cz = Math.floor(w.z / cell), reach = stop * w.scale
      let px = 0, pz = 0
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let j = heads[key(cx + a, cz + b)]!; j >= 0; j = next[j]!) {
        if (j === i) continue
        const q = list[j]!, ex = w.x - q.x, ez = w.z - q.z, room = gap * 0.5 * (w.scale + q.scale), d2 = ex * ex + ez * ez
        // Two on the same spot have no direction apart, so their place in the list decides.
        if (d2 < room * room) { const d = Math.sqrt(d2); if (d < 0.001) { px += i > j ? 1 : -1; continue } const f = (room - d) / room / d; px += ex * f; pz += ez * f }
      }
      const go = w.attacking || l <= reach ? 0 : speed * dt
      let ux = dx / l, uz = dz / l
      if (leads) { this.lead(w, nav!, to, l, dx, dz); ux = w._.ux; uz = w._.uz }
      const x = w.x, z = w.z
      w.x += ux * go + clamp(px, -1, 1) * 4 * dt; w.z += uz * go + clamp(pz, -1, 1) * 4 * dt
      // Slides along walls. Whoever stands inside one already may walk out.
      if (nav && !nav.walkable(w.x, w.y, w.z) && nav.walkable(x, w.y, z)) { if (nav.walkable(w.x, w.y, z)) w.z = z; else if (nav.walkable(x, w.y, w.z)) w.x = x; else { w.x = x; w.z = z } }
      // However hard the ones behind push, nobody ends up inside the target.
      const tx = w.x - to.x, tz = w.z - to.z, near = Math.hypot(tx, tz), least = reach * 0.8
      if (near < least) { const k = least / (near || 1); w.x = to.x + (near ? tx * k : least); w.z = to.z + tz * k }
      w.face = Math.atan2(l < 2.5 ? dx : ux, l < 2.5 ? dz : uz)
      if (l <= reach * 1.1) o.onReach?.(w)
    }
  }

  /** The nearest one standing within a distance, or null. */
  nearest(at: { x: number; z: number }, within = Infinity) { let best: CrowdMember | null = null, d = within * within; for (const w of this.list) { const q = (w.x - at.x) ** 2 + (w.z - at.z) ** 2; if (w.alive && q < d) { d = q; best = w } } return best }
  /** Runs fn for everyone standing within a radius: explosions, sword swings, auras. Returns how many. */
  within(at: { x: number; z: number }, radius: number, fn: (w: CrowdMember) => void) { let n = 0; for (let i = this.list.length - 1; i >= 0; i--) { const w = this.list[i]!, r = radius + this.radius * w.scale; if (w.alive && (w.x - at.x) ** 2 + (w.z - at.z) ** 2 < r * r) { fn(w); n++ } } return n }
  /** First one a shot hits. The answer is reused by the next call. */
  ray(from: { x: number; y: number; z: number }, direction: { x: number; y: number; z: number }, far = 200): CrowdHit | null {
    O.set(from.x, from.y, from.z); D.set(direction.x, direction.y, direction.z).normalize()
    const flat = D.x * D.x + D.z * D.z, h = this.hitInfo
    let best = far; h.walker = null as unknown as CrowdMember
    for (const w of this.list) {
      if (!w.alive) continue
      const r = this.radius * w.scale * 1.1, ox = O.x - w.x, oz = O.z - w.z, b = ox * D.x + oz * D.z, c = ox * ox + oz * oz - r * r, q = b * b - flat * c
      if (q < 0 || flat < 1e-6) continue
      const t = Math.max(0, (-b - Math.sqrt(q)) / flat), y = O.y + D.y * t - w.y, low = this.air ? -this.height / 2 : 0
      if (t < best && t * flat + b <= Math.sqrt(q) + 1e-6 && y > low * w.scale && y < (low + this.height) * w.scale) { best = t; h.walker = w }
    }
    if (!h.walker) return null
    h.distance = best; h.point.copy(D).multiplyScalar(best).add(O)
    return h
  }

  /** Call once per update, after you moved them. With ctx.crowd the engine does it. */
  update(dt: number) { if (!this.byEngine) this.tick(dt) }
  /** @internal */
  tick(dt: number) {
    const { list, moves, object } = this, mat = object.instanceMatrix.array as Float32Array, tint = object.instanceColor!.array as Float32Array, pose = this.pose.array as Float32Array, from = this.from.array as Float32Array, lit = this.lit.array as Float32Array, ground = this.o.ground, linger = this.o.linger ?? 1.4
    this.beat++
    const ease = 1 - Math.exp(-10 * dt), turn = 1 - Math.exp(-9 * dt), slow = Math.exp(-6 * dt)
    for (let i = list.length - 1; i >= 0; i--) if (list[i]!._.gone) { list[i] = list[list.length - 1]!; list.pop() }
    for (let i = 0; i < list.length; i++) {
      const w = list[i]!, s = w._
      if (s.kx || s.kz) { w.x += s.kx * dt; w.z += s.kz * dt; s.kx *= slow; s.kz *= slow; if (Math.abs(s.kx) + Math.abs(s.kz) < 0.05) s.kx = s.kz = 0 }
      const dx = w.x - s.px, dz = w.z - s.pz, d = Math.hypot(dx, dz)
      s.ax = s.px; s.ay = s.py; s.az = s.pz; s.aw = s.pw; s.px = w.x; s.pz = w.z
      if (dt > 0) s.speed += (Math.min(d / dt, 30) - s.speed) * ease
      if (ground && w.alive) w.y = ground(w.x, w.z)
      else if (this.world && !ground && w.alive && !this.steady) {
        if ((this.beat + i) % 6 === 0) { const g = this.world.physics.groundAt(w.x, w.z, w.y - s.lift + 1.2); if (g > -Infinity) s.gy = g }
        w.y += (s.gy + s.lift - w.y) * ease
      }
      w.collider?.move(w.x, w.y - (this.air ? w.height / 2 : 0), w.z)
      let drop = 0
      if (!w.alive) { s.t = Math.min(1, s.t + dt / s.len); s.down += dt; const u = (s.down - s.len - linger) / 0.7; if (u > 0) drop = u * u * this.height * 0.6; if (u >= 1) s.gone = true }
      else {
        const v = s.speed / w.scale
        if (s.span === moves.attack && s.t < 1) {
          const b = s.t; s.t = Math.min(1, s.t + dt / s.len)
          if (b < s.span.hit && s.t >= s.span.hit && s.hit) { const f = s.hit; s.hit = null; f() }
        } else {
          const w0 = moves.walk.stride / moves.walk.seconds, r0 = moves.run.stride / moves.run.seconds, mid = (w0 + r0) / 2, now = s.span
          const want = v < w0 * (now === moves.idle ? 0.22 : 0.12) ? moves.idle : v < mid * (now === moves.run ? 0.85 : 1.15) ? moves.walk : moves.run
          if (want !== now && s.fade >= 1) this.start(w, want)
          const p = s.span; s.t = (s.t + (p.stride ? Math.max((s.speed * dt) / (p.stride * w.scale), (dt * 0.35) / p.seconds) : dt / p.seconds)) % 1
        }
        if (w.face !== null) w.yaw += angleDelta(w.yaw, w.face) * turn; else if (s.speed > 0.25 && !s.kx && !s.kz) w.yaw += angleDelta(w.yaw, Math.atan2(dx, dz)) * turn * (d > 1e-5 ? 1 : 0)
      }
      s.fade = Math.min(1, s.fade + dt / FADE); s.flash = Math.max(0, s.flash - dt * 6)
      const p = s.span, closed = p === moves.idle || p === moves.walk || p === moves.run, f = s.t * (closed ? p.frames : p.frames - 1), a = Math.min(p.frames - 1, Math.floor(f))
      s.i0 = p.row + a; s.i1 = p.row + (closed ? (a + 1) % p.frames : Math.min(p.frames - 1, a + 1)); s.mix = f - a
      const c = Math.cos(w.yaw) * w.scale, n = Math.sin(w.yaw) * w.scale, m = i * 16, q = i * 4, k = i * 3
      mat[m] = c; mat[m + 1] = 0; mat[m + 2] = -n; mat[m + 3] = 0; mat[m + 4] = 0; mat[m + 5] = w.scale; mat[m + 6] = 0; mat[m + 7] = 0; mat[m + 8] = n; mat[m + 9] = 0; mat[m + 10] = c; mat[m + 11] = 0; mat[m + 12] = w.x; mat[m + 13] = s.py = w.y - drop; s.pw = w.yaw; mat[m + 14] = w.z; mat[m + 15] = 1
      pose[q] = s.i0; pose[q + 1] = s.i1; pose[q + 2] = s.mix; pose[q + 3] = s.fade; from[k] = s.f0; from[k + 1] = s.f1; from[k + 2] = s.fmix
      lit[q] = s.r; lit[q + 1] = s.g; lit[q + 2] = s.b; lit[q + 3] = s.flash; tint[k] = s.tr; tint[k + 1] = s.tg; tint[k + 2] = s.tb
    }
    object.count = list.length
    object.instanceMatrix.needsUpdate = object.instanceColor!.needsUpdate = this.pose.needsUpdate = this.from.needsUpdate = this.lit.needsUpdate = true
  }
  /** Between two updates: places everyone on the way from the last one to this one. Fast screens would show steps otherwise. */
  frame(alpha: number) {
    const { list, object } = this, mat = object.instanceMatrix.array as Float32Array, n = Math.min(object.count, list.length)
    if (!n || !object.parent) return
    for (let i = 0; i < n; i++) {
      const w = list[i]!, s = w._, m = i * 16, far = Math.abs(s.px - s.ax) + Math.abs(s.pz - s.az) > 3, a = far ? 1 : alpha, yaw = s.aw + angleDelta(s.aw, s.pw) * a, c = Math.cos(yaw) * w.scale, k = Math.sin(yaw) * w.scale
      mat[m] = c; mat[m + 2] = -k; mat[m + 8] = k; mat[m + 10] = c
      mat[m + 12] = s.ax + (s.px - s.ax) * a; mat[m + 13] = s.ay + (s.py - s.ay) * a; mat[m + 14] = s.az + (s.pz - s.az) * a
    }
    object.instanceMatrix.needsUpdate = true
  }
  clear() { for (const w of this.list) { w.collider?.remove(); w.collider = null } this.list.length = 0; this.object.count = 0 }
  dispose() {
    live.delete(this); this.object.removeFromParent(); this.clear()
    // Frees this crowd's own buffers. The shared model is sent again if another crowd still draws it.
    this.object.geometry.dispose(); this.object.dispose(); (this.object.material as THREE.Material).dispose(); this.object.customDepthMaterial!.dispose()
  }
}
/** Many cheap copies of a creature, person or vehicle: crowd('zombie', 300). */
export const crowd = (kind: string, max: number, o?: CrowdOptions) => new Crowd(kind, max, o)
