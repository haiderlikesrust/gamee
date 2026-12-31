import * as THREE from 'three'
import { clamp, Rng, TAU } from '../../engine/math'
import type { Ctx } from '../../engine/types'
import { share } from '../light'
import { effects, type RealFx } from '../smoke'
import { LEAF, slip } from './floor'
import { press } from './grove'
import type { Land } from './types'

// What an animal does to the wood around it: plants give way to its legs and stay down for a while where a hoof
// came down, leaves and crumbs of earth fly when it flees, its breath stands in cold air. Only for the eye.

const smooth01 = (x: number) => { const t = clamp(x); return t * t * (3 - 2 * t) }
const FLOAT = 0, FLY = 1, LIE = 2
interface Leaf { x: number; y: number; z: number; vx: number; vy: number; vz: number; a: number; b: number; c: number; va: number; vb: number; size: number; how: 0 | 1 | 2; t: number; life: number; crumb: boolean }
const E = new THREE.Euler(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), M = new THREE.Matrix4()

export class Stir {
  /** 0: warm air, no breath to be seen .. 1: frost. */ cold = 0.6
  readonly leaves: THREE.InstancedMesh; private readonly list: Leaf[] = []; private readonly r = new Rng(4711); private readonly fx: RealFx; private next = 0; private print = 0; private readonly floating: number; private readonly paint: THREE.InstancedBufferAttribute
  private readonly prints: number[] = new Array<number>(6).fill(99)
  constructor(private readonly ctx: Ctx, private readonly land: Pick<Land, 'height'>, o: { leaves?: number; floating?: number } = {}) {
    this.fx = effects(ctx); const n = o.leaves ?? 260, r = this.r, g = slip(2, 3), pos = g.getAttribute('position') as THREE.BufferAttribute; this.floating = Math.min(n, o.floating ?? 26)
    // A dry leaf is a little boat.
    for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), y = pos.getY(i) - 0.5; pos.setXYZ(i, x * 0.8, y, 0.55 * x * x + 0.35 * y * y - 0.05) } g.computeVertexNormals()
    this.paint = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); g.setAttribute('iPaint', this.paint)
    const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.62, alphaToCoverage: true })
    m.onBeforeCompile = (s) => {
      s.vertexShader = 'attribute vec4 iPaint; varying vec2 vP; varying vec4 vPaint;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = vec2(uv.x * 2. - 1., uv.y); vPaint = iPaint;')
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vP; varying vec4 vPaint;\n${LEAF}`).replace('#include <map_fragment>', 'if (vPaint.w < 0.) { if (length(vP * vec2(1., 1.) - vec2(0., .5)) > .9) discard; diffuseColor = vec4(mix(vec3(.028, .019, .012), vec3(.07, .046, .028), vPaint.z), 1.); } else { float rib; vec4 l = leaf(vP, vPaint.y, vPaint.z, vPaint.x, rib); if (l.a < .02) discard; diffuseColor = vec4(l.rgb * vPaint.w, l.a); }')
    }
    m.customProgramCacheKey = () => 'wild STIR'; share(m); const x = (this.leaves = new THREE.InstancedMesh(g, m, n)); x.frustumCulled = false; x.castShadow = false; x.receiveShadow = true; x.name = 'stirred leaves'; x.userData.noBounce = true; x.instanceMatrix.setUsage(THREE.DynamicDrawUsage); ctx.scene.add(x)
    for (let i = 0; i < n; i++) { const f = i < this.floating, crumb = !f && i % 2 === 0; this.list.push({ x: 0, y: -99, z: 0, vx: 0, vy: 0, vz: 0, a: r.next() * TAU, b: 0, c: r.next() * TAU, va: 0, vb: 0, size: 0, how: f ? FLOAT : LIE, t: 0, life: 0, crumb }); this.paint.setXYZW(i, r.chance(0.12) ? 0.42 : r.range(0.52, 0.95), r.chance(0.15) ? 1 : 0, r.next(), crumb ? -1 : r.range(0.7, 1.2)); M.makeScale(0, 0, 0); x.setMatrixAt(i, M) }
  }
  /** A hoof comes down. */
  step(x: number, z: number, yaw: number, speed: number, heavy = 1) {
    const u = press.uPress.value, k = 6 + this.print; u[k]!.set(x, z, 0.19, 1); this.prints[this.print] = 0; this.print = (this.print + 1) % 6
    if (speed < 3) return
    const hard = clamp((speed - 2) / 8), r = this.r, y = this.land.height(x, z), bx = -Math.sin(yaw), bz = -Math.cos(yaw), n = Math.round((4 + 17 * hard) * heavy * this.fx.share(x, y, z)), all = this.list.length - this.floating
    for (let i = 0; i < n; i++) {
      const l = this.list[this.floating + this.next]!; this.next = (this.next + 1) % all; const a = r.next() * TAU, d = r.range(0.02, 0.2), s = r.range(0.4, 2.6) * (0.4 + hard)
      l.x = x + Math.cos(a) * d; l.z = z + Math.sin(a) * d; l.y = y + 0.03; l.vx = bx * s + Math.cos(a) * s * 0.55; l.vz = bz * s + Math.sin(a) * s * 0.55; l.vy = r.range(0.8, 3.1) * (0.35 + 0.65 * hard); l.va = r.range(-9, 9); l.vb = r.range(-12, 12); l.size = l.crumb ? r.range(0.010, 0.038) * Math.sqrt(heavy) : r.range(0.05, 0.088); l.how = FLY; l.t = 0; l.life = r.range(4, 8)
    }
    // Damp earth hardly gives dust: a breath of it, close to the ground.
    if (hard > 0.3) { const p = this.fx.sprites.next('wisp'); p.x = x + r.range(-0.1, 0.1); p.y = y + 0.05; p.z = z + r.range(-0.1, 0.1); p.vx = bx * 0.7 + r.range(-0.4, 0.4); p.vy = r.range(0.05, 0.2); p.vz = bz * 0.7 + r.range(-0.4, 0.4); p.size = r.range(0.2, 0.34); p.grow = 1.8; p.life = r.range(0.5, 0.9); p.alpha = 0.02 * hard; p.drag = 3; p.color('#5b4632', 0.15); p.soft = 0.2; p.floor = y; this.fx.sprites.put() }
  }
  /** A paw slides over the ground: it pushes earth and leaves before it. way: where it is dragged to. */
  skid(x: number, z: number, way: number, speed: number) {
    const u = press.uPress.value; u[6 + this.print]!.set(x, z, 0.17, 1); this.prints[this.print] = 0; this.print = (this.print + 1) % 6
    if (speed < 0.6) return; const r = this.r, y = this.land.height(x, z), s = Math.sin(way), c = Math.cos(way), all = this.list.length - this.floating, n = Math.round((3 + 2.2 * Math.min(speed, 4)) * this.fx.share(x, y, z))
    for (let i = 0; i < n; i++) {
      const l = this.list[this.floating + this.next]!; this.next = (this.next + 1) % all; const a = r.next() * TAU, v = speed * r.range(0.35, 1.15)
      l.x = x + Math.cos(a) * 0.07; l.z = z + Math.sin(a) * 0.07; l.y = y + 0.025; l.vx = s * v + Math.cos(a) * 0.8; l.vz = c * v + Math.sin(a) * 0.8; l.vy = r.range(0.5, 1.9) * (0.5 + 0.12 * speed); l.va = r.range(-9, 9); l.vb = r.range(-12, 12); l.size = l.crumb ? r.range(0.012, 0.042) : r.range(0.05, 0.088); l.how = FLY; l.t = 0; l.life = r.range(5, 9)
    }
    const p = this.fx.sprites.next('wisp'); p.x = x; p.y = y + 0.04; p.z = z; p.vx = s * speed * 0.4; p.vy = 0.12; p.vz = c * speed * 0.4; p.size = 0.22; p.grow = 1.9; p.life = 0.7; p.alpha = 0.02; p.drag = 3; p.color('#5b4632', 0.15); p.soft = 0.2; p.floor = y; this.fx.sprites.put()
  }
  /** Where a bullet goes in: a small dark puff that is gone at once. */
  spray(at: THREE.Vector3, way: THREE.Vector3) {
    for (let i = 0; i < 3; i++) { const p = this.fx.sprites.next('wisp'), v = i ? 1.6 : 0.5; p.x = at.x; p.y = at.y; p.z = at.z; p.vx = -way.x * v + this.r.range(-0.5, 0.5); p.vy = this.r.range(0.1, 0.9); p.vz = -way.z * v + this.r.range(-0.5, 0.5); p.size = 0.07 + 0.05 * i; p.grow = 1.3; p.life = 0.32 + 0.1 * i; p.alpha = 0.34 - 0.08 * i; p.drag = 5; p.color('#3a0806', 0.12); p.soft = 0.15; p.floor = at.y - 2; this.fx.sprites.put() }
  }
  /** One small cloud out of a nostril. share: how hard it breathes. */
  breath(at: THREE.Vector3, way: THREE.Vector3, share: number, speed = 0) {
    if (this.cold <= 0.02) return; const r = this.r, p = this.fx.sprites.next('smoke'), v = 0.55 + 0.7 * share
    p.x = at.x; p.y = at.y; p.z = at.z; p.vx = way.x * (v + speed) + r.range(-0.05, 0.05); p.vy = way.y * v + r.range(-0.04, 0.05); p.vz = way.z * (v + speed) + r.range(-0.05, 0.05); p.size = r.range(0.028, 0.04); p.grow = r.range(5, 8); p.rush = 1.6; p.life = r.range(1.1, 1.9); p.alpha = (speed > 2 ? 0.01 : 0.022) * this.cold * (0.6 + 0.4 * share); p.fadeIn = 0.12; p.fadeOut = 0.25; p.drag = 1.9; p.lift = 0.12; p.wind = 0.35; p.swirl = 0.12; p.color('#aab2b8', 0.02); p.soft = 0.08; this.fx.sprites.put()
  }
  /** Legs of the nearest animal: x and z of four hoofs (and how near each is to the ground, 0 to 1), chest and flank. null: nobody near. */
  legs(at: readonly (readonly [number, number, number?])[] | null, x = 0, z = 0, down = 0) { const u = press.uPress.value; for (let i = 0; i < 6; i++) { const p = at?.[i]; if (p) u[i]!.set(p[0], p[1], down > 0.25 ? 0.42 : i < 4 ? 0.2 : 0.3, down > 0.25 ? 1.9 * down : i < 4 ? (p[2] ?? 1) : 0.6); else u[i]!.w = 0 } if (down > 0.25) for (let i = 6; i < 10; i++) { const p = at?.[i]; if (p) { u[i]!.set(p[0], p[1], 0.3, 1); this.prints[i - 6] = 0 } } if (at) press.uPressAt.value.set(x, z, 4.5, 0) }

  frame(dt: number, eye: THREE.Vector3) {
    if (dt <= 0) return; const u = press.uPress.value; dt = Math.min(dt, 0.1)
    for (let i = 0; i < 6; i++) { const t = (this.prints[i]! += dt); u[6 + i]!.w = t < 90 ? 1 - smooth01((t - 1.5) / 7) : 0 }
    const w = this.fx.sprites.wind, r = this.r, time = this.ctx.time.now
    for (let i = 0; i < this.list.length; i++) {
      const l = this.list[i]!; l.t += dt
      if (l.how === FLOAT) {
        const far = Math.hypot(l.x - eye.x, l.z - eye.z); if (l.y < -90 || far > 24) { const a = r.next() * TAU, d = r.range(3, 22); l.x = eye.x + Math.cos(a) * d; l.z = eye.z + Math.sin(a) * d; l.y = this.land.height(l.x, l.z) + r.range(l.y < -90 ? 0.5 : 5, 9); l.size = r.range(0.045, 0.08); l.va = r.range(1.4, 3.2); l.t = r.range(0, 9) }
        const f = l.va, k = Math.sin(l.t * f + i); l.x += (w.x * 0.35 + k * 0.55 * Math.cos(l.c)) * dt; l.z += (w.z * 0.35 + k * 0.55 * Math.sin(l.c)) * dt; l.y -= (0.62 + 0.4 * Math.abs(Math.cos(l.t * f + i))) * dt; l.a = 1.57 + k * 0.9; l.b = l.t * 0.8; const g = this.land.height(l.x, l.z); if (l.y < g + 0.02) l.y = -99
      } else if (l.how === FLY) {
        const k = Math.exp(-dt * (l.crumb ? 0.7 : 3.6)); l.vx *= k; l.vz *= k; l.vy = (l.vy - 9.81 * dt) * (l.crumb ? 1 : Math.exp(-dt * 3.9)); l.x += l.vx * dt; l.y += l.vy * dt; l.z += l.vz * dt; l.a += l.va * dt; l.b += l.vb * dt; if (l.vy < 0 && !l.crumb) { l.vx += Math.sin(time * 5 + i) * 1.6 * dt; l.vz += Math.cos(time * 4.3 + i * 2) * 1.6 * dt }
        const g = this.land.height(l.x, l.z) + 0.012; if (l.y < g && l.vy < 0) { l.y = g; l.how = LIE; l.a = -1.57 + r.range(-0.3, 0.3); l.b = r.range(-0.2, 0.2); l.t = 0 }
      } else if (l.size > 0 && l.t > l.life) l.size = Math.max(0, l.size - dt * 0.05); else if (!l.size) continue
      M.compose(P.set(l.x, l.y, l.z), Q.setFromEuler(E.set(l.a, l.b, l.c, 'YXZ')), S.setScalar(l.y < -90 || (l.how === FLOAT && Math.hypot(l.x - eye.x, l.y - eye.y, l.z - eye.z) < 3) ? 0 : l.size)); this.leaves.setMatrixAt(i, M)
    }
    this.leaves.instanceMatrix.needsUpdate = true; void time
  }
  dispose() { this.leaves.removeFromParent(); this.leaves.geometry.dispose(); (this.leaves.material as THREE.Material).dispose(); this.leaves.dispose() }
}
