import * as THREE from 'three'
import type { Ctx } from '../../engine/types'
import { loadTexture } from '../../engine/materials'
import { realLight } from '../light'
import type { RealSky } from '../sky'
import type { PlaneMove } from './planemove'

// The way every plane went, in a table on the graphics card, one line for each step of the game. Smoke, vapour and spray hold no
// memory of their own: each bit of them is born at a moment of its own, reads what the plane did then, and drifts from there.
// So a trail looks the same at every frame rate and on every screen, and the processor writes one line in a step for all planes.

export const TRAIL_ROWS = 1024, TRAIL_HZ = 60
/** Numbers of one plane in a line: where the smoke comes out and the time; speed and how much smoke; the two wing tips and how much vapour; up and the load; left and how hard its wash hits the water; the water below and the height. */
const WIDE = 8, CYCLE = 512

export const TRAIL_GLSL = /* glsl */ `
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler3D;
uniform sampler2D tTrail; uniform float uT, uLine, uPlane; uniform vec3 uEye, uSunV, uWind; uniform mat4 viewMatrix, projectionMatrix;
vec4 h41(float p){ uint k = floatBitsToUint(p); uvec4 v = uvec4(k, k ^ 0x9e3779b9u, k + 0x7f4a7c15u, k * 3u) * 1664525u + 1013904223u; v.x += v.y * v.w; v.y += v.z * v.x; v.z += v.x * v.y; v.w += v.y * v.z; v ^= v >> 16u; v.x += v.y * v.w; v.y += v.z * v.x; v.z += v.x * v.y; v.w += v.y * v.z; return vec4(v >> 8u) / 16777216.; }
/** Two neighbours in the table for a moment s seconds ago: the lines, the way between them, 0 if nobody wrote there. */
void when(float s, out ivec2 row, out float f, out float ok){
  float r = uLine - s * ${TRAIL_HZ}.; float a = floor(r); f = r - a; row = (ivec2(int(a), int(a) + 1) + ${TRAIL_ROWS * 2}) & ${TRAIL_ROWS - 1};
  float t = mod(uT - s, ${CYCLE}.); int c = int(uPlane) * ${WIDE}; vec2 w = vec2(texelFetch(tTrail, ivec2(c, row.x), 0).w, texelFetch(tTrail, ivec2(c, row.y), 0).w), d = abs(w - t); d = min(d, ${CYCLE}. - d); ok = d.x < .035 && d.y < .035 ? 1. : 0.;
}
vec4 told(int i, ivec2 row, float f){ int c = int(uPlane) * ${WIDE} + i; return mix(texelFetch(tTrail, ivec2(c, row.x), 0), texelFetch(tTrail, ivec2(c, row.y), 0), f); }`
export const AIR_LIGHT = /* glsl */ `
uniform vec3 uSun, uSky, uLow, uRlNear, uRlFar, uRlSunC; uniform vec4 uRlAir; uniform float uDense;
/** Haze between the eye and a place: colour, and how much of it. */
vec4 hazeTo(vec3 ray){
  float l = length(ray), h = ray.y / uRlAir.z, k = abs(h) < .001 ? 1. - h * .5 : (1. - exp(-h)) / h; vec3 d = ray / max(l, 1e-3); float a = .5 + .5 * dot(normalize(d.xz + 1e-5), normalize(uSunV.xz + 1e-5)), g = max(dot(d, uSunV), 0.);
  return vec4(mix(uRlFar, uRlNear, a * a * a) + uRlSunC * (pow(g, 6.) * .035 + pow(g, 40.) * .06), uRlAir.w * (1. - exp(-uDense * uRlAir.x * exp(-max(uEye.y - uRlAir.y, 0.) / uRlAir.z) * k * l)));
}`

let noise: THREE.Data3DTexture | null = null
/** Soft noise that repeats, four of them in one, each with finer steps than the one before. */
export function airNoise() {
  if (noise) return noise
  const n = 32, d = new Uint8Array(n * n * n * 4); let seed = 9; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
  for (let c = 0; c < 4; c++) {
    const sum = new Float32Array(n ** 3); let amp = 1, all = 0
    for (let k = c === 0 ? 4 : c === 1 ? 4 : c === 2 ? 8 : 8; k <= 16; k *= 2, amp *= 0.5) {
      all += amp; const g = Float32Array.from({ length: k ** 3 }, rnd), at = (x: number, y: number, z: number) => g[(x % k) + ((y % k) + (z % k) * k) * k]!, r = n / k
      for (let z = 0, i = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++, i++) { const a = Math.floor(x / r), b = Math.floor(y / r), e = Math.floor(z / r), s = (f: number) => f * f * (3 - 2 * f), u = s(x / r - a), v = s(y / r - b), w = s(z / r - e), l = (p: number, q: number, t: number) => p + (q - p) * t; sum[i]! += amp * l(l(l(at(a, b, e), at(a + 1, b, e), u), l(at(a, b + 1, e), at(a + 1, b + 1, e), u), v), l(l(at(a, b, e + 1), at(a + 1, b, e + 1), u), l(at(a, b + 1, e + 1), at(a + 1, b + 1, e + 1), u), v), w) }
    }
    for (let i = 0; i < sum.length; i++) d[i * 4 + c] = Math.max(0, Math.min(255, ((sum[i]! / all - 0.5) * 1.5 + 0.5) * 255))
  }
  noise = new THREE.Data3DTexture(d, n, n, n); noise.format = THREE.RGBAFormat; noise.wrapS = noise.wrapT = noise.wrapR = THREE.RepeatWrapping; noise.minFilter = noise.magFilter = THREE.LinearFilter; noise.needsUpdate = true; return noise
}
/** The sixteen clouds of assets-source/plane/smoke.mjs. */
export function puffClouds() { const t = loadTexture('/game-assets/real/race/planesmoke.webp', { color: false, repeat: false }); if (t.flipY) { t.flipY = false; if (t.image) t.needsUpdate = true } return t }
export const PUFF_GLSL = /* glsl */ `
uniform sampler2D tPuff;
/** Light that gets through a cloud to its card. n: which cloud, q: place 0 to 1, sun and up in the axes of the card. Returns sun, sky from above, cover. */
vec3 cloud(float n, vec2 q, vec3 sun, vec3 up){
  vec2 u = (vec2(mod(n, 4.), floor(n * .25)) + clamp(vec2(q.x, 1. - q.y), .008, .992)) * .25; u.y /= 3.; vec3 a = texture(tPuff, u).rgb, b = texture(tPuff, u + vec2(0., 1. / 3.)).rgb; float c = texture(tPuff, u + vec2(0., 2. / 3.)).r; vec3 s2 = sun * sun, p2 = up * up;
  return vec3(dot(s2, vec3(sun.x > 0. ? a.r : a.g, sun.y > 0. ? a.b : b.r, sun.z > 0. ? b.g : b.b)), dot(p2, vec3(up.x > 0. ? a.r : a.g, up.y > 0. ? a.b : b.r, up.z > 0. ? b.g : b.b)), c); }`

const COOL = new THREE.Color()
export type Uniforms = Record<string, THREE.IUniform>
export class PlaneTrail {
  readonly data: Float32Array; readonly table: THREE.DataTexture; readonly uniforms: Uniforms; private readonly sky: RealSky; private whole = true
  /** Wind that carries smoke, m/s. */ readonly wind = new THREE.Vector3(1.4, 0, 1.6)
  constructor(private readonly ctx: Ctx, readonly planes = 8) {
    this.sky = realLight(ctx).sky; this.data = new Float32Array(WIDE * 4 * planes * TRAIL_ROWS); this.data.fill(-1e4)
    this.table = new THREE.DataTexture(this.data, WIDE * planes, TRAIL_ROWS, THREE.RGBAFormat, THREE.FloatType); this.table.needsUpdate = true; this.table.onUpdate = () => { this.whole = false }
    const h = this.sky.haze; this.uniforms = { tTrail: { value: this.table }, uT: { value: 0 }, uLine: { value: 0 }, uEye: { value: new THREE.Vector3() }, uSunV: { value: this.sky.sunDirection }, uWind: { value: this.wind }, uSun: { value: new THREE.Color() }, uSky: { value: new THREE.Color() }, uLow: { value: new THREE.Color() }, uRlNear: h.uRlNear, uRlFar: h.uRlFar, uRlSunC: h.uRlSunC, uRlAir: h.uRlAir, uDense: { value: 0 }, tNoise: { value: airNoise() } }
  }
  /** Once each step of the game, with the state after it. smoke 0 to 1; tip: place of the left wing tip and of the nozzle in the axes of the plane. */
  write(i: number, m: PlaneMove, o: { smoke: number; vapour: number; wash: number; water: number; tip: readonly number[]; nozzle: readonly number[] }) {
    const D = this.data, wide = WIDE * 4 * this.planes, line = ((Math.round(m.clock * TRAIL_HZ) % TRAIL_ROWS) + TRAIL_ROWS) % TRAIL_ROWS, a = line * wide + i * WIDE * 4, L = m.axis(0), U = m.axis(1), F = m.axis(2), [tx, ty, tz] = o.tip as [number, number, number], [nx, ny, nz] = o.nozzle as [number, number, number], y1 = ty + m.flex
    D[a] = m.x + L[0] * nx + U[0] * ny + F[0] * nz; D[a + 1] = m.y + L[1] * nx + U[1] * ny + F[1] * nz; D[a + 2] = m.z + L[2] * nx + U[2] * ny + F[2] * nz; D[a + 3] = m.clock % CYCLE
    D[a + 4] = m.vx; D[a + 5] = m.vy; D[a + 6] = m.vz; D[a + 7] = o.smoke
    for (const s of [0, 1]) { const b = a + 8 + s * 4, k = s ? -tx : tx; D[b] = m.x + L[0] * k + U[0] * y1 + F[0] * tz; D[b + 1] = m.y + L[1] * k + U[1] * y1 + F[1] * tz; D[b + 2] = m.z + L[2] * k + U[2] * y1 + F[2] * tz; D[b + 3] = o.vapour }
    D[a + 16] = U[0]; D[a + 17] = U[1]; D[a + 18] = U[2]; D[a + 19] = m.load; D[a + 20] = L[0]; D[a + 21] = L[1]; D[a + 22] = L[2]; D[a + 23] = o.wash; D[a + 24] = m.x; D[a + 25] = o.water; D[a + 26] = m.z; D[a + 27] = m.height
    if (!this.whole) this.table.addUpdateRange(a, WIDE * 4); this.table.needsUpdate = true
  }
  /** Where plane i was s seconds before t, for the processor. */
  at(i: number, t: number, s: number, out: THREE.Vector3) { const line = ((Math.floor((t - s) * TRAIL_HZ + 1e-3) % TRAIL_ROWS) + TRAIL_ROWS) % TRAIL_ROWS, a = (line * this.planes + i) * WIDE * 4, D = this.data; return out.set(D[a]!, D[a + 1]!, D[a + 2]!) }
  /** The plane was put somewhere else: what hung behind it is gone. */
  lift(i: number) { for (let r = 0; r < TRAIL_ROWS; r++) this.data[(r * this.planes + i) * WIDE * 4 + 3] = -1e4; this.table.clearUpdateRanges(); this.whole = true; this.table.needsUpdate = true }
  /** Once a picture. t: clock of the planes. */
  update(t: number, camera: THREE.Camera) {
    const u = this.uniforms, s = this.sky; u.uT!.value = t % CYCLE; u.uLine!.value = (t * TRAIL_HZ) % TRAIL_ROWS; (u.uEye!.value as THREE.Vector3).setFromMatrixPosition(camera.matrixWorld); (u.uSun!.value as THREE.Color).copy(s.sunLight)
    // Light of the sky from above, and of land and sea from below.
    const near = s.haze.uRlNear.value, far = s.haze.uRlFar.value; { // What hangs in the air is lit by the whole sky, not by the red band at its foot: nearly white, a little cool.
      const c = (u.uSky!.value as THREE.Color).copy(far).lerp(near, 0.45), l = c.r * 0.25 + c.g * 0.65 + c.b * 0.1; c.lerp(COOL.setRGB(l * 0.98, l, l * 1.06), 0.62) } 
    ;(u.uLow!.value as THREE.Color).copy(far).multiplyScalar(0.42); u.uDense!.value = (this.ctx.scene.fog as THREE.FogExp2 | null)?.density ?? 0
  }
  dispose() { this.table.dispose() }
}
/** Adds light to the picture and takes some away. Alpha tells the lens how much of a dot is direct light: what hangs in the air counts as that, or the lens would lay the dark corners of the land behind on it. */
export const OVER = { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor } as const
export const quads = (n: number) => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = n; return g }
export function airMesh(g: THREE.BufferGeometry, vertexShader: string, fragmentShader: string, uniforms: Uniforms, order: number, defines: Record<string, string | number> = {}) {
  const x = new THREE.Mesh(g, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader, fragmentShader, uniforms, defines, ...OVER })); x.frustumCulled = false; x.matrixAutoUpdate = false; x.renderOrder = order; x.userData.noBounce = x.userData.noMirror = true; x.visible = false; return x
}
