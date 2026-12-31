import * as THREE from 'three'
import { clamp, toColor, type ColorLike } from './math'
import { shared, surface } from './materials'
import { plain } from './plain'
import type { Hit, Layer, Physics } from './physics'
import { Sculpt } from './sculpt'

// Pooled effects. Particles, beams and decals are animated on the graphics card,
// so firing hundreds costs almost nothing and creates no garbage.

const MAX_P = 3000, MAX_B = 160, MAX_D = 160, MAX_C = 160

type Shape = 'soft' | 'spark' | 'smoke' | 'ring' | 'star' | 'dot'
const SHAPES: Record<Shape, number> = { soft: 0, spark: 1, smoke: 2, ring: 3, star: 4, dot: 5 }

export interface BurstOptions {
  at: THREE.Vector3
  count?: number
  color?: ColorLike
  /** Second colour. Each particle picks a mix. */
  color2?: ColorLike
  /** Metres per second. */
  speed?: number
  /** Main direction. Without it particles fly everywhere. */
  dir?: THREE.Vector3
  /** 0 is a tight jet, 1 is a full sphere. */
  spread?: number
  size?: number
  /** Size at the end of life compared to the start. */
  grow?: number
  life?: number
  gravity?: number
  drag?: number
  shape?: Shape
  /** Brightness. Above 1.5 it glows. 0 is normal blending (smoke, dust). */
  glow?: number
  alpha?: number
  /** Random offset around `at`. */
  radius?: number
}

const P_VERT = /* glsl */ `
attribute vec3 aFrom, aVel, aColor; attribute vec4 aTime, aSize; attribute float aRand;
uniform float uTime; varying vec2 vP; varying vec4 vC; varying vec2 vK;
void main(){
  float age = uTime - aTime.x, t = age / aTime.y;
  if (t < 0. || t >= 1.) { gl_Position = vec4(2., 2., 2., 1.); return; }
  float g = aTime.z, k = max(aTime.w, .001);
  float e = (1. - exp(-k * age)) / k;
  vec3 p = aFrom + aVel * e + vec3(0., -.5 * g * age * age, 0.);
  vec4 mv = viewMatrix * vec4(p, 1.);
  float size = mix(aSize.x, aSize.x * aSize.y, 1. - pow(1. - t, 2.));
  float shape = floor(aSize.z + .5);
  vec2 q = position.xy;
  if (shape == 1.) {
    vec3 v = (viewMatrix * vec4(aVel * exp(-k * age) + vec3(0., -g * age, 0.), 0.)).xyz;
    vec2 d = normalize(v.xy + vec2(1e-5)); float l = 1. + min(length(v) * .16, 7.);
    mv.xy += (d * q.y * l + vec2(-d.y, d.x) * q.x * .5) * size;
  } else {
    float a = aRand * 6.2832 + (shape == 2. ? age * (aRand - .5) * 1.5 : 0.), c = cos(a), s = sin(a);
    mv.xy += mat2(c, s, -s, c) * q * size;
  }
  gl_Position = projectionMatrix * mv;
  float fade = shape == 2. ? smoothstep(0., .12, t) * (1. - smoothstep(.3, 1., t)) : 1. - t * t;
  vP = q; vC = vec4(aColor, abs(aSize.w) * fade * smoothstep(.12, .5, -mv.z)); vK = vec2(shape, aSize.w < 0. ? 1. : 0.);
}`
const P_FRAG = /* glsl */ `
varying vec2 vP; varying vec4 vC; varying vec2 vK;
void main(){
  float r = length(vP), a;
  if (vK.x < .5) { a = 1. - smoothstep(0., 1., r); a *= a; }
  else if (vK.x < 1.5) a = (1. - smoothstep(.2, 1., abs(vP.x))) * (1. - smoothstep(.3, 1., abs(vP.y)));
  else if (vK.x < 2.5) { a = 1. - smoothstep(.35, 1., r + .16 * sin(vP.x * 5. + vP.y * 3.) * cos(vP.y * 6.)); a *= .85; }
  else if (vK.x < 3.5) a = smoothstep(.62, .84, r) * (1. - smoothstep(.86, 1., r));
  else if (vK.x < 4.5) { vec2 q = abs(vP); a = clamp(1. - smoothstep(0., .22, q.x * q.y * 9. + r * .22), 0., 1.); }
  else a = 1. - smoothstep(.8, 1., r);
  a *= vC.a; if (a < .003) discard;
  gl_FragColor = vec4(vC.rgb * a, vK.y > .5 ? 0. : a);
}`
const B_VERT = /* glsl */ `
attribute vec3 aFrom, aTo, aColor; attribute vec4 aInfo; uniform float uTime; varying vec2 vP; varying vec4 vC;
void main(){
  float t = (uTime - aInfo.x) / aInfo.y;
  if (t < 0. || t >= 1.) { gl_Position = vec4(2., 2., 2., 1.); return; }
  vec3 a = aFrom, b = aTo; float len = length(b - a);
  if (aInfo.w > 0.) { float s = aInfo.w / max(len, .001), h = t * (1. + s); a = mix(aFrom, aTo, clamp(h - s, 0., 1.)); b = mix(aFrom, aTo, clamp(h, 0., 1.)); }
  vec4 va = viewMatrix * vec4(a, 1.), vb = viewMatrix * vec4(b, 1.);
  vec4 v = mix(va, vb, position.y * .5 + .5); vec3 side = normalize(cross(vb.xyz - va.xyz + vec3(1e-5), v.xyz));
  v.xyz += side * position.x * aInfo.z * (1. + max(0., -v.z) * .012); gl_Position = projectionMatrix * v; vP = position.xy; vC = vec4(aColor, aInfo.w > 0. ? 1. : 1. - t * t);
}`
const B_FRAG = /* glsl */ `varying vec2 vP; varying vec4 vC; void main(){ float a = 1. - smoothstep(0., 1., abs(vP.x)); a *= a * vC.a * smoothstep(-1., -.2, vP.y); gl_FragColor = vec4(vC.rgb * a, 0.); }`
const D_VERT = /* glsl */ `
attribute vec3 aFrom, aNormal, aColor; attribute vec4 aInfo, aLook; uniform float uTime; varying vec2 vP; varying vec4 vC; varying vec2 vK;
void main(){
  float t = (uTime - aInfo.x) / aInfo.y;
  if (t < 0. || t >= 1.) { gl_Position = vec4(2., 2., 2., 1.); return; }
  vec3 n = aNormal, u = normalize(abs(n.y) > .9 ? cross(n, vec3(1., 0., 0.)) : cross(n, vec3(0., 1., 0.))), w = cross(n, u);
  float c = cos(aInfo.w), s = sin(aInfo.w), size = aInfo.z * mix(1., aLook.x, 1. - pow(1. - t, 3.));
  vec2 q = mat2(c, s, -s, c) * position.xy * size;
  vec4 mv = viewMatrix * vec4(aFrom + n * .02 + u * q.x + w * q.y, 1.); mv.xyz *= .998;
  gl_Position = projectionMatrix * mv; vP = position.xy; vC = vec4(aColor, aLook.z * (aLook.y > .5 ? 1. - t : 1. - smoothstep(.7, 1., t))); vK = aLook.yw;
}`
const D_FRAG = /* glsl */ `
varying vec2 vP; varying vec4 vC; varying vec2 vK;
void main(){
  float r = length(vP), a;
  if (vK.x < .5) { a = 1. - smoothstep(.35, 1., r + .12 * sin(atan(vP.y, vP.x) * 7.)); }
  else if (vK.x < 1.5) { float k = (vK.x - 1.) * 2.04; a = smoothstep(mix(.55, .94, k), mix(.92, .97, k), r) * (1. - smoothstep(mix(.93, .975, k), 1., r)); }
  else a = (1. - smoothstep(.93, 1., r)) * (.22 + .78 * smoothstep(.7, .96, r));
  a *= vC.a; if (a < .003) discard; gl_FragColor = vec4(vC.rgb * a, vK.y > .5 ? 0. : a);
}`

/** A pool of instanced quads whose attributes are written in a ring. */
class Pool {
  readonly mesh: THREE.Mesh
  private at = 0
  private data: Record<string, Float32Array> = {}
  private lo = Infinity; private hi = -1
  constructor(private max: number, private layout: Record<string, number>, vert: string, frag: string) {
    // Without a graphics card every copy costs as much as a draw call, also one that nobody sees.
    if (plain.on) max = this.max = Math.max(64, max >> 3)
    const g = new THREE.InstancedBufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3])
    for (const [n, size] of Object.entries(layout)) { const a = (this.data[n] = new Float32Array(max * size)); if (n === 'aTime' || n === 'aInfo') for (let i = 0; i < max; i++) { a[i * size] = -1e6; a[i * size + 1] = 1 } g.setAttribute(n, new THREE.InstancedBufferAttribute(a, size).setUsage(THREE.DynamicDrawUsage)) }
    g.instanceCount = max
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { uTime: shared.time }, vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }))
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 10
  }
  next() { const i = this.at; this.at = (this.at + 1) % this.max; if (i < this.lo) this.lo = i; if (i > this.hi) this.hi = i; return i }
  set(name: string, i: number, a: number, b: number, c: number, d = 0) { const s = this.layout[name]!, x = this.data[name]!, k = i * s; x[k] = a; if (s > 1) x[k + 1] = b; if (s > 2) x[k + 2] = c; if (s > 3) x[k + 3] = d }
  flush() {
    if (this.hi < 0) return
    for (const [n, s] of Object.entries(this.layout)) { const a = this.mesh.geometry.getAttribute(n) as THREE.InstancedBufferAttribute; a.clearUpdateRanges(); a.addUpdateRange(this.lo * s, (this.hi - this.lo + 1) * s); a.needsUpdate = true }
    this.lo = Infinity; this.hi = -1
  }
  clear() { for (const n of ['aTime', 'aInfo']) { const a = this.data[n]; if (a) { const s = this.layout[n]!; for (let i = 0; i < this.max; i++) a[i * s] = -1e6 } } this.lo = 0; this.hi = this.max - 1 }
}

export interface Trail { /** Ends the trail for good and lets it fade. */ stop(): void; /** Switch it off and on as often as you like, for example once per swing. */ on: boolean }

class Ribbon implements Trail {
  readonly mesh: THREE.Mesh
  on = true
  /** Drawn frames since a point was added. */
  idle = 0
  private ended = false
  private pts: Float32Array; private times: Float32Array; private n = 0; private pos: Float32Array; private col: Float32Array; private geo = new THREE.BufferGeometry()
  private a = new THREE.Vector3(); private b = new THREE.Vector3()
  constructor(private from: THREE.Object3D, private to: THREE.Object3D | null, private width: number, private life: number, private color: THREE.Color, readonly steps = 26) {
    this.pts = new Float32Array(steps * 6); this.times = new Float32Array(steps); this.pos = new Float32Array(steps * 6); this.col = new Float32Array(steps * 6)
    const idx: number[] = []
    for (let i = 0; i < steps - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 3, i * 2, i * 2 + 3, i * 2 + 2)
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage)); this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage)); this.geo.setIndex(idx)
    this.mesh = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false }))
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 11
  }
  stop() { this.on = false; this.ended = true }
  /** True when it can go: ended, or what it follows has left the scene. Switched off is not enough, the next swing turns it on again. */
  get done() { if (!this.mesh.parent) return true; if (this.idle <= 40) return false; if (this.ended) return true; let o = this.from; while (o.parent) o = o.parent; return !(o as THREE.Scene).isScene }
  update(now: number, cam: THREE.Vector3) {
    if (this.on && this.from.parent) {
      this.from.updateWorldMatrix(true, false); this.a.setFromMatrixPosition(this.from.matrixWorld)
      if (this.to) { this.to.updateWorldMatrix(true, false); this.b.setFromMatrixPosition(this.to.matrixWorld) } else this.b.copy(this.a)
      // Back on after a pause: do not draw a streak from where it stopped to here.
      if (this.idle && (now - this.times[0]! > this.life || Math.hypot(this.a.x - this.pts[0]!, this.a.y - this.pts[1]!, this.a.z - this.pts[2]!) > 1.5)) this.n = 0
      this.pts.copyWithin(6, 0, (this.steps - 1) * 6); this.times.copyWithin(1, 0, this.steps - 1)
      this.pts.set([this.a.x, this.a.y, this.a.z, this.b.x, this.b.y, this.b.z]); this.times[0] = now
      this.n = Math.min(this.steps, this.n + 1); this.idle = 0
    } else this.idle++
    // Stopped before it was ever drawn: there are no points yet.
    this.mesh.visible = this.n > 0 && now - this.times[0]! <= this.life
    if (!this.mesh.visible) return
    const p = this.pts
    for (let i = 0; i < this.steps; i++) {
      const j = Math.min(i, this.n - 1), k = j * 6, age = clamp((now - this.times[j]!) / this.life), f = (1 - age) ** 1.6 * (i < this.n ? 1 : 0)
      if (this.to) for (let c = 0; c < 6; c++) this.pos[i * 6 + c] = p[k + c]!
      else {
        const k2 = Math.min(j + 1, this.n - 1) * 6, k0 = Math.max(j - 1, 0) * 6, dx = p[k2]! - p[k0]!, dy = p[k2 + 1]! - p[k0 + 1]!, dz = p[k2 + 2]! - p[k0 + 2]!, vx = cam.x - p[k]!, vy = cam.y - p[k + 1]!, vz = cam.z - p[k + 2]!
        const sx = dy * vz - dz * vy, sy = dz * vx - dx * vz, sz = dx * vy - dy * vx, l = (this.width * (1 - age * 0.7)) / (Math.hypot(sx, sy, sz) || 1)
        this.pos.set([p[k]! + sx * l, p[k + 1]! + sy * l, p[k + 2]! + sz * l, p[k]! - sx * l, p[k + 1]! - sy * l, p[k + 2]! - sz * l], i * 6)
      }
      const c = this.color, inner = this.to ? 0.25 : 1
      this.col.set([c.r * f * inner, c.g * f * inner, c.b * f * inner, c.r * f, c.g * f, c.b * f], i * 6)
    }
    this.geo.getAttribute('position').needsUpdate = true; this.geo.getAttribute('color').needsUpdate = true
  }
  dispose() { this.mesh.removeFromParent(); this.geo.dispose(); (this.mesh.material as THREE.Material).dispose() }
}

export interface ShotOptions {
  from: THREE.Vector3
  dir: THREE.Vector3
  speed?: number
  radius?: number
  color?: ColorLike
  gravity?: number
  life?: number
  /** What it can hit besides the world. */
  hits?: Layer | readonly Layer[]
  /** Never hits colliders with this owner (the shooter). */
  owner?: unknown
  /** Return true to let the shot fly on. */
  onHit?: (hit: Hit) => boolean | void
  bounce?: number
  onEnd?: (at: THREE.Vector3) => void
  trail?: boolean
}
interface Shot { on: boolean; p: THREE.Vector3; prev: THREE.Vector3; v: THREE.Vector3; r: number; g: number; life: number; c: THREE.Color; o: ShotOptions; layers: Layer[]; puff: number }

export class Effects {
  private parts = new Pool(MAX_P, { aFrom: 3, aVel: 3, aColor: 3, aTime: 4, aSize: 4, aRand: 1 }, P_VERT, P_FRAG)
  private beams = new Pool(MAX_B, { aFrom: 3, aTo: 3, aColor: 3, aInfo: 4 }, B_VERT, B_FRAG)
  private marks = new Pool(MAX_D, { aFrom: 3, aNormal: 3, aColor: 3, aInfo: 4, aLook: 4 }, D_VERT, D_FRAG)
  private chunks: THREE.InstancedMesh
  private cp = new Float32Array(MAX_C * 14); private ci = 0; private chunksLive = false
  private ribbons: Ribbon[] = []
  private shots: Shot[] = []
  private shotMesh: THREE.InstancedMesh
  private trauma = 0
  private tintColor = new THREE.Color(); private tintLeft = 0; private tintFor = 1; private tintPeak = 0; private tintHold = 0
  private light: THREE.PointLight; private lightLeft = 0; private lightFor = 1; private lightPower = 0
  /** Called for every flying damage number. The HUD draws them. */
  onNumber: ((at: THREE.Vector3, text: string, o: { color?: string; big?: boolean }) => void) | null = null
  /** Set to 0 for players who turn off screen shake. */
  shakeScale = 1

  constructor(private scene: THREE.Scene, private physics: Physics, private camera: THREE.PerspectiveCamera, private tint4: THREE.Vector4) {
    scene.add(this.marks.mesh, this.parts.mesh, this.beams.mesh)
    this.marks.mesh.renderOrder = 5
    const s = new Sculpt(); s.box([1, 1, 1], { color: '#ffffff', round: 0.24, seg: 1, shade: 0 })
    this.chunks = new THREE.InstancedMesh(s.build(), surface('plain'), MAX_C)
    this.chunks.frustumCulled = false; this.chunks.castShadow = true
    for (let i = 0; i < MAX_C; i++) { this.chunks.setMatrixAt(i, ZERO); this.chunks.setColorAt(i, WHITE) }
    const b = new Sculpt(); b.capsule(0.5, 2.6, { rot: [Math.PI / 2, 0, 0], color: '#ffffff', glow: 0, seg: 10 })
    this.shotMesh = new THREE.InstancedMesh(b.build(), new THREE.MeshBasicMaterial({ fog: false }), 200)
    this.shotMesh.frustumCulled = false; this.shotMesh.count = 0; this.shotMesh.setColorAt(0, WHITE)
    this.light = new THREE.PointLight('#ffffff', 0, 14, 1.8)
    scene.add(this.chunks, this.shotMesh, this.light)
  }

  /** The building block for every particle effect. */
  burst(o: BurstOptions) {
    const n = o.count ?? 12, c = toColor(o.color ?? '#ffffff', C1), d = toColor(o.color2 ?? o.color ?? '#ffffff', C2), sp = o.speed ?? 4, spread = o.spread ?? 1, size = o.size ?? 0.12, life = o.life ?? 0.6, glow = o.glow ?? 0, gain = Math.max(1, glow), P = this.parts, rad = o.radius ?? 0
    for (let i = 0; i < n; i++) {
      const k = P.next(), z = Math.random() * 2 - 1, a = Math.random() * 6.2832, r = Math.sqrt(1 - z * z), rx = Math.cos(a) * r, rz = Math.sin(a) * r, s = sp * (0.35 + Math.random() * 0.65)
      let x = rx, y = z, w = rz
      if (o.dir) { x = o.dir.x + rx * spread; y = o.dir.y + z * spread; w = o.dir.z + rz * spread; const l = Math.hypot(x, y, w) || 1; x /= l; y /= l; w /= l }
      P.set('aFrom', k, o.at.x + rx * rad * Math.random(), o.at.y + z * rad * Math.random(), o.at.z + rz * rad * Math.random())
      P.set('aVel', k, x * s, y * s, w * s)
      const m = Math.random(); P.set('aColor', k, (c.r + (d.r - c.r) * m) * gain, (c.g + (d.g - c.g) * m) * gain, (c.b + (d.b - c.b) * m) * gain)
      P.set('aTime', k, shared.time.value, life * (0.6 + Math.random() * 0.4), o.gravity ?? 0, o.drag ?? 2)
      P.set('aSize', k, size * (0.6 + Math.random() * 0.7), o.grow ?? 0.3, SHAPES[o.shape ?? 'soft'], (o.alpha ?? 1) * (glow > 0 ? -1 : 1)); P.set('aRand', k, Math.random(), 0, 0)
    }
  }

  /** Small solid pieces that fall and bounce: shells, splinters, robot parts. */
  debris(at: THREE.Vector3, o: { color?: ColorLike; count?: number; size?: number; speed?: number; dir?: THREE.Vector3; life?: number } = {}) {
    const c = toColor(o.color ?? '#999999', C1), n = o.count ?? 8, sp = o.speed ?? 5, D = this.cp
    for (let i = 0; i < n; i++) {
      const k = this.ci; this.ci = (this.ci + 1) % MAX_C
      const j = k * 14, a = Math.random() * 6.2832, s = sp * (0.4 + Math.random() * 0.6), dir = o.dir
      D[j] = at.x; D[j + 1] = at.y; D[j + 2] = at.z
      D[j + 3] = Math.cos(a) * s * (dir ? 0.35 : 0.8) + (dir ? dir.x * s : 0); D[j + 4] = (dir ? dir.y : 0.8) * s + Math.random() * s * 0.4; D[j + 5] = Math.sin(a) * s * (dir ? 0.35 : 0.8) + (dir ? dir.z * s : 0)
      D[j + 6] = Math.random() * 6; D[j + 7] = Math.random() * 6; D[j + 8] = (Math.random() - 0.5) * 24; D[j + 9] = (Math.random() - 0.5) * 24; D[j + 10] = D[j + 11] = (o.life ?? 1.4) * (0.7 + Math.random() * 0.5); D[j + 12] = (o.size ?? 0.12) * (0.5 + Math.random() * 0.9); D[j + 13] = this.physics.groundAt(at.x, at.z, at.y + 0.3)
      const v = 0.82 + Math.random() * 0.3; this.chunks.setColorAt(k, C3.setRGB(c.r * v, c.g * v, c.b * v))
    }
    this.chunks.instanceColor!.needsUpdate = true; this.chunksLive = true
  }

  /** Bright line from a to b. With `speed` a streak travels along it (bullet tracer). */
  beam(a: THREE.Vector3, b: THREE.Vector3, o: { color?: ColorLike; width?: number; life?: number; glow?: number; /** Metres per second. Leave out for a full-length beam. */ speed?: number; length?: number } = {}) {
    const P = this.beams, i = P.next(), c = toColor(o.color ?? '#ffd9a0', C1), g = o.glow ?? 3, len = a.distanceTo(b)
    P.set('aFrom', i, a.x, a.y, a.z); P.set('aTo', i, b.x, b.y, b.z); P.set('aColor', i, c.r * g, c.g * g, c.b * g)
    P.set('aInfo', i, shared.time.value, o.speed ? Math.max(0.035, len / o.speed) : o.life ?? 0.12, o.width ?? 0.03, o.speed ? o.length ?? 5 : 0)
  }
  tracer(a: THREE.Vector3, b: THREE.Vector3, color: ColorLike = '#ffd9a0') { this.beam(a, b, { color, speed: 190, length: 7, width: 0.028, glow: 4 }) }

  /** Mark on a surface. Fades out by itself. */
  decal(at: THREE.Vector3, normal: THREE.Vector3, o: { color?: ColorLike; size?: number; life?: number; alpha?: number } = {}) { this.mark(at, normal, 0, o.color ?? '#241f1d', o.size ?? 0.12, 1, o.life ?? 12, o.alpha ?? 0.7, false) }
  /** Expanding ring on the ground: shockwaves, landings, pickups. width is how broad the line is in metres. Small rings are broad, large ones stay a line. */
  ring(at: THREE.Vector3, o: { color?: ColorLike; radius?: number; life?: number; glow?: number; normal?: THREE.Vector3; width?: number } = {}) {
    const r = o.radius ?? 3, w = o.width ?? (r <= 4 ? r * 0.45 : 1.8 + (r - 4) * 0.12)
    // The kind of mark carries the width in its fraction: 0 is the broad band, .49 a thin line.
    this.mark(at, o.normal ?? UP, 1 + clamp(1 - w / (r * 0.45)) * 0.49, o.color ?? '#ffffff', r * 0.2, 5, o.life ?? 0.5, 1, true, o.glow ?? 1.6)
  }
  /** Warning circle on the ground, for attacks the player should dodge. */
  warn(at: THREE.Vector3, radius: number, seconds: number, color: ColorLike = '#ff5a3c') { this.mark(at, UP, 2, color, radius, 1, seconds, 0.75, true, 1.6) }
  private mark(at: THREE.Vector3, n: THREE.Vector3, kind: number, color: ColorLike, size: number, grow: number, life: number, alpha: number, add: boolean, gain = 1) {
    const P = this.marks, i = P.next(), c = toColor(color, C1)
    P.set('aFrom', i, at.x, at.y, at.z); P.set('aNormal', i, n.x, n.y, n.z); P.set('aColor', i, c.r * gain, c.g * gain, c.b * gain); P.set('aInfo', i, shared.time.value, life, size, kind === 0 ? Math.random() * 6.28 : 0); P.set('aLook', i, grow, kind, alpha, add ? 1 : 0)
  }

  /** Glowing trail behind an object. Give `to` for a wide blade trail between two objects. */
  trail(from: THREE.Object3D, o: { to?: THREE.Object3D; color?: ColorLike; width?: number; life?: number; glow?: number } = {}): Trail {
    const r = new Ribbon(from, o.to ?? null, o.width ?? 0.1, o.life ?? 0.35, toColor(o.color ?? '#ffffff').multiplyScalar(o.glow ?? 1.6))
    this.ribbons.push(r); this.scene.add(r.mesh)
    return r
  }

  // ---- Ready-made effects ---------------------------------------------------

  impact(at: THREE.Vector3, normal: THREE.Vector3, o: { color?: ColorLike; size?: number; mark?: boolean } = {}) {
    const k = o.size ?? 1
    this.burst({ at, dir: normal, spread: 0.7, count: 7, color: '#fff0c8', color2: '#ffb050', speed: 7 * k, size: 0.025 * k, shape: 'spark', glow: 3, life: 0.28, gravity: 9, drag: 3 })
    this.burst({ at, dir: normal, spread: 0.5, count: 4, color: o.color ?? '#b9ab99', speed: 1.5 * k, size: 0.16 * k, grow: 3, shape: 'smoke', life: 0.7, drag: 3, alpha: 0.4 })
    if (o.mark !== false) this.decal(at, normal, { size: 0.07 * k })
  }
  sparks(at: THREE.Vector3, color: ColorLike = '#ffc46b', count = 14, dir?: THREE.Vector3) { this.burst({ at, dir, spread: dir ? 0.6 : 1, count, color: '#fff3d6', color2: color, speed: 9, size: 0.03, shape: 'spark', glow: 3.2, life: 0.4, gravity: 12, drag: 2.5 }) }
  smoke(at: THREE.Vector3, o: { color?: ColorLike; count?: number; size?: number; life?: number; speed?: number } = {}) { this.burst({ at, count: o.count ?? 6, color: o.color ?? '#cfc6ba', speed: o.speed ?? 1.2, size: o.size ?? 0.4, grow: 2.6, shape: 'smoke', life: o.life ?? 1.2, drag: 2, gravity: -0.6, alpha: 0.45, radius: 0.2 }) }
  dust(at: THREE.Vector3, amount = 1, color: ColorLike = '#d8c3a5') { this.burst({ at, dir: UP, spread: 1.1, count: Math.round(5 * amount) + 1, color, speed: 1.6 * Math.sqrt(amount), size: 0.18 * Math.sqrt(amount), grow: 3, shape: 'smoke', life: 0.7, drag: 3.2, alpha: 0.35 }) }
  muzzle(at: THREE.Vector3, dir: THREE.Vector3, color: ColorLike = '#ffb347', size = 1) {
    this.burst({ at, count: 2, color: '#fff2cf', color2: color, speed: 0.3, size: 0.16 * size, grow: 0.5, shape: 'star', glow: 4, life: 0.055 }); this.burst({ at, dir, spread: 0.22, count: 5, color, speed: 11 * size, size: 0.022 * size, shape: 'spark', glow: 3, life: 0.09, drag: 6 }); this.flashLight(at, color, 14 * size, 0.06)
  }
  /** smoke is the colour of the cloud, false leaves it out (magic, water, sweets). */
  explosion(at: THREE.Vector3, o: { size?: number; color?: ColorLike; shake?: number; smoke?: ColorLike | false } = {}) {
    const k = o.size ?? 1, c = o.color ?? '#ff8a3c'
    this.burst({ at, count: 5, color: '#fff4d8', color2: c, speed: 1.2 * k, size: 0.95 * k, grow: 1.5, glow: 3, life: 0.2, radius: 0.2 * k }); this.burst({ at, count: 12, color: c, color2: '#ffd98a', speed: 5.5 * k, size: 0.36 * k, grow: 0.3, glow: 2.6, life: 0.38, drag: 4 }); this.burst({ at, count: 24, color: '#fff0c8', color2: c, speed: 15 * k, size: 0.045 * k, shape: 'spark', glow: 3.4, life: 0.6, gravity: 12, drag: 2 })
    if (o.smoke !== false) this.burst({ at, count: 12, color: o.smoke ?? '#5b5150', color2: o.smoke ? toColor(o.smoke).lerp(WHITE, 0.35) : '#a89b8e', speed: 3 * k, size: 0.55 * k, grow: 2.4, shape: 'smoke', life: 1.3, drag: 3, gravity: -1, alpha: 0.55, radius: 0.4 * k })
    this.ring(at, { color: c, radius: 3.4 * k, life: 0.42 }); this.flashLight(at, c, 60 * k, 0.24)
    const d = this.camera.position.distanceTo(at); this.shake((o.shake ?? 0.5) * k * clamp(1.3 - d / 26))
  }
  /** Quick light at a point. */
  /** No light around shots and blasts, for machines that cannot afford the lamp. Only while the game loads: later every shader would be built again. */
  unlit() { this.light.visible = false }
  flashLight(at: THREE.Vector3, color: ColorLike, power = 20, seconds = 0.1) { this.light.position.copy(at); toColor(color, this.light.color); this.lightPower = power; this.lightLeft = this.lightFor = seconds }
  pickup(at: THREE.Vector3, color: ColorLike = '#ffcf4a') { this.burst({ at, count: 12, color, color2: '#ffffff', speed: 3.4, size: 0.07, shape: 'star', glow: 2.4, life: 0.55, gravity: -2, drag: 3 }); this.ring(at, { color, radius: 1.2, life: 0.35 }) }
  heal(at: THREE.Vector3) { this.burst({ at, count: 16, color: '#7dffb0', color2: '#d9ffe8', speed: 1.4, dir: UP, spread: 0.6, size: 0.06, glow: 2, life: 0.9, gravity: -2.5, radius: 0.6 }) }
  /** Floating number above something that was hit. */
  number(at: THREE.Vector3, value: number | string, o: { color?: string; big?: boolean } = {}) { this.onNumber?.(at, typeof value === 'number' ? String(Math.round(value)) : value, o) }

  /** Camera shake. 0.1 is a tap, 0.4 a hit, 1 an earthquake. */
  shake(amount: number) { this.trauma = Math.min(1, Math.max(this.trauma, 0) + Math.max(0, amount)) }
  /** Colours the screen edge: red when hurt, green when healed. */
  tint(color: ColorLike, strength = 0.5, seconds = 0.5) { toColor(color, this.tintColor); this.tintPeak = strength; this.tintLeft = this.tintFor = seconds }
  /** Constant edge colour, for low health. 0 turns it off. */
  setLowHealth(k: number) { this.tintHold = clamp(k) }

  // ---- Projectiles ----------------------------------------------------------

  /** Fires something that travels and can be dodged. For instant bullets use physics.raycast and tracer. */
  shoot(o: ShotOptions) {
    let s = this.shots.find((x) => !x.on)
    if (!s) { if (this.shots.length >= 200) return; s = { on: false, p: new THREE.Vector3(), prev: new THREE.Vector3(), v: new THREE.Vector3(), r: 0.1, g: 0, life: 1, c: new THREE.Color(), o, layers: [], puff: 0 }; this.shots.push(s) }
    s.on = true; s.o = o; s.p.copy(o.from); s.prev.copy(o.from); s.v.copy(o.dir).normalize().multiplyScalar(o.speed ?? 26); s.r = o.radius ?? 0.12; s.g = o.gravity ?? 0; s.life = o.life ?? 3; toColor(o.color ?? '#ff9a2e', s.c); s.layers = ['world', 'prop', ...(typeof o.hits === 'string' ? [o.hits] : o.hits ?? [])]; s.puff = 0
  }
  clearShots() { for (const s of this.shots) s.on = false; this.shotMesh.count = 0 }

  step(dt: number) {
    for (const s of this.shots) {
      if (!s.on) continue
      s.life -= dt; s.v.y -= s.g * dt; s.prev.copy(s.p)
      const d = s.v.length() * dt, hit = this.physics.raycast(s.p, s.v, d + s.r, { layers: s.layers, ignore: s.o.owner })
      // A ray can miss a moving target's edge, so also test the ball itself.
      const near = !hit && s.o.hits ? this.physics.overlap(s.p, s.r, s.o.hits).find((c) => c.owner !== s.o.owner) : undefined
      if (hit || near) {
        let h = hit
        if (!h && near) { h = H0; h.collider = near; h.owner = near.owner; h.tag = near.tag; h.point.copy(s.p); h.normal.copy(s.v).normalize().negate(); h.distance = 0 }
        if (h!.collider.bit & 17 && s.o.bounce) { s.p.copy(h!.point).addScaledVector(h!.normal, s.r); s.v.addScaledVector(h!.normal, -(1 + s.o.bounce) * s.v.dot(h!.normal)) } else if (s.o.onHit?.(h!) !== true) { s.on = false; s.o.onEnd?.(h!.point); continue }
      }
      s.p.addScaledVector(s.v, dt)
      if (s.o.trail && (s.puff -= dt) <= 0) { s.puff = 0.03; this.burst({ at: s.p, count: 1, color: s.c, speed: 0.4, size: s.r * 1.6, grow: 0.2, glow: 1.6, life: 0.35 }) }
      if (s.life <= 0) { s.on = false; s.o.onEnd?.(s.p) }
    }
    this.chunks.visible = this.chunksLive
    if (this.chunksLive) {
      const D = this.cp; let live = false
      for (let i = 0; i < MAX_C; i++) {
        const j = i * 14
        if (D[j + 10]! <= 0) continue
        D[j + 10]! -= dt; live = true
        D[j + 4]! -= 20 * dt; D[j]! += D[j + 3]! * dt; D[j + 1]! += D[j + 4]! * dt; D[j + 2]! += D[j + 5]! * dt
        const floor = D[j + 13]! + D[j + 12]! * 0.5
        if (D[j + 1]! < floor && D[j + 4]! < 0) { D[j + 1] = floor; D[j + 4]! *= -0.38; D[j + 3]! *= 0.62; D[j + 5]! *= 0.62; D[j + 8]! *= 0.5; D[j + 9]! *= 0.5 }
        D[j + 6]! += D[j + 8]! * dt; D[j + 7]! += D[j + 9]! * dt
        const k = D[j + 12]! * Math.min(1, D[j + 10]! * 4)
        this.chunks.setMatrixAt(i, D[j + 10]! <= 0 ? ZERO : M4.compose(V1.set(D[j]!, D[j + 1]!, D[j + 2]!), Q1.setFromEuler(E1.set(D[j + 6]!, D[j + 7]!, 0)), V2.set(k, k * 0.7, k * 1.2)))
      }
      this.chunks.instanceMatrix.needsUpdate = true; this.chunksLive = live
    }
  }

  /** Per drawn frame. alpha blends between the last two fixed steps. */
  frame(dt: number, alpha: number) {
    let n = 0
    for (const s of this.shots) if (s.on && n < 200) {
      V1.lerpVectors(s.prev, s.p, alpha); Q1.setFromUnitVectors(FWD, V2.copy(s.v).normalize())
      this.shotMesh.setMatrixAt(n, M4.compose(V1, Q1, V2.set(s.r * 1.7, s.r * 1.7, s.r * 2.1))); this.shotMesh.setColorAt(n, C3.copy(s.c).multiplyScalar(3.2)); n++
    }
    this.shotMesh.count = n
    if (n) { this.shotMesh.instanceMatrix.needsUpdate = true; this.shotMesh.instanceColor!.needsUpdate = true }
    this.parts.flush(); this.beams.flush(); this.marks.flush()
    for (let i = this.ribbons.length - 1; i >= 0; i--) { const r = this.ribbons[i]!; r.update(shared.time.value, this.camera.position); if (r.done) { r.dispose(); this.ribbons.splice(i, 1) } }
    this.lightLeft = Math.max(0, this.lightLeft - dt); this.light.intensity = this.lightPower * (this.lightLeft / this.lightFor)
    this.tintLeft = Math.max(0, this.tintLeft - dt)
    const k = this.tintPeak * (this.tintLeft / this.tintFor), low = this.tintHold * (0.34 + 0.08 * Math.sin(shared.time.value * 5))
    if (k >= low) this.tint4.set(this.tintColor.r, this.tintColor.g, this.tintColor.b, k); else this.tint4.set(0.75, 0.05, 0.04, low)
    this.trauma = Math.max(0, this.trauma - dt * 1.7)
  }

  /** Applied to the camera just before drawing and undone after, so games never see it. */
  applyShake(camera: THREE.Camera, time: number) {
    const s = this.trauma * this.trauma * this.shakeScale
    if (s < 0.0005) return
    camera.rotateX(s * 0.055 * wob(time, 1)); camera.rotateY(s * 0.055 * wob(time, 2)); camera.rotateZ(s * 0.075 * wob(time, 3))
    camera.translateX(s * 0.12 * wob(time, 4)); camera.translateY(s * 0.12 * wob(time, 5))
  }

  /** Removes everything in flight. Called when a run starts. */
  clear() { this.clearShots(); this.parts.clear(); this.beams.clear(); this.marks.clear(); for (const r of this.ribbons) r.dispose(); this.ribbons.length = 0; this.trauma = 0; this.tintLeft = 0; this.tintHold = 0; for (let i = 0; i < MAX_C; i++) { this.cp[i * 14 + 10] = 0; this.chunks.setMatrixAt(i, ZERO) } this.chunks.instanceMatrix.needsUpdate = true }
}

const wob = (t: number, s: number) => Math.sin(t * 31 + s * 7.1) * 0.6 + Math.sin(t * 53 + s * 3.3) * 0.4
const UP = new THREE.Vector3(0, 1, 0), FWD = new THREE.Vector3(0, 0, 1), WHITE = new THREE.Color(1, 1, 1), ZERO = new THREE.Matrix4().makeScale(0, 0, 0)
const C1 = new THREE.Color(), C2 = new THREE.Color(), C3 = new THREE.Color(), V1 = new THREE.Vector3(), V2 = new THREE.Vector3(), Q1 = new THREE.Quaternion(), E1 = new THREE.Euler(), M4 = new THREE.Matrix4()
const H0: Hit = { collider: null as never, point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, owner: null, tag: '' }
