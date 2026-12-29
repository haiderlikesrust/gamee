import * as THREE from 'three'

// The waves of the open sea. Two layers: long ones as sums of plain waves, which boats float on and the processor knows
// exactly, and everything shorter as a spectrum that the graphics card turns into a surface (wavefield, below).

/** Length in metres, height, turn from the wind, phase. Lengths and directions have no common measure, so nothing ever repeats. */
/* The third is an older swell from the side, and the others lie apart: a boat at one speed must not rise and fall like a clock. */ export const OPEN_SEA: readonly (readonly [number, number, number, number])[] = [[61, 0.17, 0.31, 0.4], [43, 0.24, -0.08, 2.1], [37.1, 0.22, 1.32, 5.2], [31.3, 0.20, -0.52, 1.3], [21.7, 0.20, 0.35, 3.9], [17.3, 0.125, -0.66, 0.9], [13.9, 0.095, 0.71, 4.4], [10.7, 0.072, -0.21, 2.8], [8.6, 0.052, 0.93, 6.0], [6.9, 0.038, -0.98, 1.7]]
/** x and z of the wave number, height, speed of the phase. The phase goes extra: seaPhases(). */
export const seaWaves = (wind: number) => { const a0 = Math.PI / 2 - wind; return OPEN_SEA.map(([len, amp, turn]) => { const k = (Math.PI * 2) / len; return new THREE.Vector4(Math.cos(a0 + turn) * k, Math.sin(a0 + turn) * k, amp, Math.sqrt(9.81 * k)) }) }
export const seaPhases = () => OPEN_SEA.map((w) => w[3])
/** How far crests lean together, the same number as in the shader. */ export const CHOP = 0.85
/** Height of the surface over a place, and how fast it rises. The picture moves its corners sideways as well, and this goes back to where the water over x, z came from. */
export function surfaceAt(waves: readonly THREE.Vector4[], phases: readonly number[], x: number, z: number, t: number, calm: number, out: Float64Array) {
  let qx = x, qz = z
  { let dx = 0, dz = 0; for (let i = 0; i < waves.length; i++) { const w = waves[i]!, k = Math.sqrt(w.x * w.x + w.y * w.y), c = (Math.cos(qx * w.x + qz * w.y - t * w.w + phases[i]!) * w.z * calm * CHOP) / k; dx += w.x * c; dz += w.y * c } qx = x - dx; qz = z - dz }
  let y = 0, up = 0; for (let i = 0; i < waves.length; i++) { const w = waves[i]!, a = qx * w.x + qz * w.y - t * w.w + phases[i]!; y += Math.sin(a) * w.z; up -= Math.cos(a) * w.z * w.w } out[0] = y * calm; out[1] = up * calm
}
/** The open sea without a picture, for tests and servers. wind as in water(), waves the dial. */
export function seaHeight(wind: number, waves: () => number) {
  const w = seaWaves(wind), p = seaPhases(), o = new Float64Array(2), f = (x: number, z: number, t: number) => { surfaceAt(w, p, x, z, t, waves(), o); return o[0]! }
  return Object.assign(f, { both: (x: number, z: number, t: number, out: Float64Array) => surfaceAt(w, p, x, z, t, waves(), out) })
}

/** Metres a side of the three pictures of short waves, the lengths they hold, and how each lies against the wind. */
const TILES = [[131, 7.5, 1.5, 0.61], [23.7, 1.5, 0.28, -1.13], [4.1, 0.28, 0.05, 2.02]] as const, N = 256, TURN = 200
export const FIELD_TILES = TILES
/** Steepness of the waves in each picture: mean of the squared slope for each e-fold of length. After Cox and Munk about 0.03 in all for a fresh breeze. */
const STEEP = [0.0062, 0.0062, 0.0066]
const HEAD = 'precision highp float; precision highp int; precision highp sampler2D; out vec4 o;'
const TIME = /* glsl */ `${HEAD} uniform sampler2D t; uniform float uT; uniform vec3 uL;
void main(){ ivec2 p = ivec2(gl_FragCoord.xy); int c = p.x / ${N}; vec4 h = texelFetch(t, p, 0); vec2 n = vec2(p.x - c * ${N}, p.y); n -= step(${N / 2}., n) * ${N}.; vec2 k = n * 6.2831853 / uL[c]; float l = length(k), w = floor(sqrt(9.81 * l + 7.4e-5 * l * l * l) * ${TURN}. / 6.2831853) * 6.2831853 / ${TURN}. * uT; vec2 e = vec2(cos(w), sin(w));
 vec2 H = vec2(h.x * e.x - h.y * e.y, h.x * e.y + h.y * e.x) + vec2(h.z * e.x - h.w * e.y, -h.z * e.y - h.w * e.x);
 // Two real pictures in each complex one: slopes along x and z, height and steepness.
 o = vec4(-k.x * H.y - k.y * H.x, k.x * H.x - k.y * H.y, H.x - l * H.y, H.y + l * H.x); }`
/** One of four steps along one side: four parts at once. */
const STEP4 = /* glsl */ `${HEAD} uniform sampler2D t; uniform int uS; uniform bool uUp;
vec4 mulc(vec4 a, vec2 e){ return vec4(a.x * e.x - a.y * e.y, a.x * e.y + a.y * e.x, a.z * e.x - a.w * e.y, a.z * e.y + a.w * e.x); }
void main(){ ivec2 p = ivec2(gl_FragCoord.xy); int c = p.x / ${N} * ${N}, i = uUp ? p.y : p.x - c, q = i % (uS * 4), m = q % uS, b = i / (uS * 4) * uS + m; float a = 6.2831853 * float(q) / float(uS * 4); vec4 s = vec4(0.);
 for (int r = 0; r < 4; r++) { int j = b + r * ${N / 4}; vec4 v = texelFetch(t, uUp ? ivec2(p.x, j) : ivec2(c + j, p.y), 0); float f = a * float(r); s += mulc(v, vec2(cos(f), sin(f))); }
 o = s; }`
const TAKE = /* glsl */ `${HEAD} uniform sampler2D t; uniform int uC; void main(){ o = texelFetch(t, ivec2(gl_FragCoord.xy) + ivec2(uC * ${N}, 0), 0); }`

/**
 * The short waves of the open sea, worked out anew for every picture from a spectrum: every length travels at its own speed, as on
 * real water. Three textures: red and green the slopes, blue how steep the crest is, alpha the height. Twelve small passes.
 */
export class Wavefield {
  readonly maps: THREE.WebGLRenderTarget[]; /** Metres a side. */ readonly sides = new THREE.Vector3(TILES[0][0], TILES[1][0], TILES[2][0])
  private readonly stage = new THREE.Scene(); private readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); private readonly quad: THREE.Mesh<THREE.BufferGeometry, THREE.Material>
  private readonly pair: THREE.WebGLRenderTarget[]; private readonly start: THREE.DataTexture; private readonly m: Record<'time' | 'step' | 'take', THREE.RawShaderMaterial>; private last = NaN
  /** Whether this graphics card can write such pictures. */
  static able(r: THREE.WebGLRenderer) { return r.extensions.has('EXT_color_buffer_float') }
  constructor() {
    const d = new Float32Array(N * N * 3 * 4); let seed = 77; const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
    TILES.forEach(([side, long, short, turn], c) => {
      const dk = (Math.PI * 2) / side, k0 = (Math.PI * 2) / long, k1 = (Math.PI * 2) / short, a = new Float32Array(N * N * 2)
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const u = Math.max(1e-9, rnd()), v = rnd() * Math.PI * 2, x = (i < N / 2 ? i : i - N) * dk, z = (j < N / 2 ? j : j - N) * dk, k = Math.hypot(x, z); if (k < k0 * 0.86 || k > k1 * 1.16) continue
        // Long ones run with the wind, short ones to all sides.
        const th = Math.atan2(z, x) - turn, s = 7 - 2.6 * c, wide = Math.abs(Math.cos(th / 2)) ** (2 * s) * (s === 7 ? 0.68 : s > 4 ? 0.54 : 0.39), S = ((STEEP[c]! / k ** 4) * (wide + 0.02)) * Math.min(1, (k - k0 * 0.86) / (k0 * 0.14)) * Math.min(1, (k1 * 1.16 - k) / (k1 * 0.16)), g = Math.sqrt(-2 * Math.log(u)) * Math.sqrt(S) * dk * 0.5
        a[(j * N + i) * 2] = Math.cos(v) * g; a[(j * N + i) * 2 + 1] = Math.sin(v) * g
      }
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const o = (j * N * 3 + c * N + i) * 4, p = (j * N + i) * 2, q = (((N - j) % N) * N + ((N - i) % N)) * 2; d[o] = a[p]!; d[o + 1] = a[p + 1]!; d[o + 2] = a[q]!; d[o + 3] = a[q + 1]! }
    })
    this.start = new THREE.DataTexture(d, N * 3, N, THREE.RGBAFormat, THREE.FloatType); this.start.needsUpdate = true
    const flat = { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, stencilBuffer: false } as const; this.pair = [0, 1].map(() => new THREE.WebGLRenderTarget(N * 3, N, flat))
    this.maps = TILES.map(() => new THREE.WebGLRenderTarget(N, N, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, anisotropy: 8, depthBuffer: false, stencilBuffer: false }))
    const make = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: 'in vec3 position; void main(){ gl_Position = vec4(position, 1.); }', fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending })
    this.m = { time: make(TIME, { t: { value: this.start }, uT: { value: 0 }, uL: { value: this.sides } }), step: make(STEP4, { t: { value: null }, uS: { value: 1 }, uUp: { value: false } }), take: make(TAKE, { t: { value: null }, uC: { value: 0 } }) }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); this.quad = new THREE.Mesh(g, this.m.time); this.quad.frustumCulled = false; this.stage.add(this.quad); this.stage.matrixWorldAutoUpdate = false
  }
  /** t: seconds of the clock of the sea. */
  update(r: THREE.WebGLRenderer, t: number) {
    if (t === this.last) return; this.last = t
    const { m, quad, pair } = this, was = r.getRenderTarget(), layer = r.getActiveCubeFace(), auto = r.autoClear, shade = r.shadowMap.autoUpdate, due = r.shadowMap.needsUpdate, go = (to: THREE.WebGLRenderTarget, k: THREE.Material) => { quad.material = k; r.setRenderTarget(to); r.render(this.stage, this.cam) }
    r.autoClear = false; r.shadowMap.autoUpdate = r.shadowMap.needsUpdate = false
    m.time.uniforms.uT!.value = ((t % TURN) + TURN) % TURN; go(pair[0]!, m.time); let a = 0
    for (const up of [false, true]) for (let s = 1; s < N; s *= 4) { const u = m.step.uniforms; u.t!.value = pair[a]!.texture; u.uS!.value = s; u.uUp!.value = up; m.step.uniformsNeedUpdate = true; a = 1 - a; go(pair[a]!, m.step) }
    for (let c = 0; c < 3; c++) { m.take.uniforms.t!.value = pair[a]!.texture; m.take.uniforms.uC!.value = c; m.take.uniformsNeedUpdate = true; go(this.maps[c]!, m.take) }
    r.setRenderTarget(was, layer); r.autoClear = auto; r.shadowMap.autoUpdate = shade; r.shadowMap.needsUpdate = due
  }
  dispose() { this.start.dispose(); for (const x of [...this.pair, ...this.maps]) x.dispose(); for (const x of Object.values(this.m)) x.dispose(); this.quad.geometry.dispose() }
}
/** Read in the shader of the water. sea(place, spread of the dot) gives slopes in the axes of the world, and adds what the dot is too big for to `lost`. */
export const FIELD_GLSL = /* glsl */ `
uniform sampler2D tSeaA, tSeaB, tSeaC; uniform vec3 uSeaL;
vec2 seaTurn(vec2 w, float a){ float c = cos(a), s = sin(a); return vec2(c * w.x - s * w.y, s * w.x + c * w.y); }
vec4 seaOne(sampler2D t, vec2 w, float side, float a){ vec4 v = texture(t, seaTurn(w, a) / side); v.xy = seaTurn(v.xy, -a); return v; }`
export const FIELD_STEEP = STEEP
