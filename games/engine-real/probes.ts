import * as THREE from 'three'
import type { RealSky } from './sky'

// Bounce light. The level is turned into small coloured blocks, once. Then the
// graphics card stands in every cell of a grid, looks around through those
// blocks and remembers how much light arrives from where: from the sky, from
// sunlit ground, from a red wall, from a lamp. Every material reads that grid,
// moving bodies too, so rooms are darker than streets and nothing is evenly lit.

/** Blocks per probe along one side. */
const PER = 2
const LAMPS = 8

export interface BounceOptions {
  /** Side of the lit square in metres. Bigger is coarser. Follows the camera in larger levels. Default 64. */ size?: number
  /** Height covered, in metres. Default 14. */ height?: number
  /** Height of the lowest floor. Default: found by itself. */ floor?: number
}

const FULL = /* glsl */ `out vec2 vUv; void main(){ vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }`
const TRI = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))

/** Reads the grid at p, moved by off cells into the open. h holds the mean light and its direction, the result is how far the grid counts here. */
export const PROBE_READ = /* glsl */ `
#ifndef RL_PROBES
#define RL_PROBES
uniform highp sampler3D uRlProbes; uniform vec4 uRlMin; uniform vec3 uRlSize, uRlRes; uniform vec4 uRlFill;
/** The eye sees more in the dark than a screen can show, so dark places are lifted, the darkest most. x is where lifting starts, y how much, z the light that is left in a closed box. */
float rlFill(mat4 h){ return clamp(pow(uRlFill.x / max(dot(h[0].rgb, vec3(.3, .6, .1)), 1e-5), uRlFill.y), 1., 24.); }
vec4 rlPale(vec4 c, float k){ return vec4(mix(c.rgb, vec3(dot(c.rgb, vec3(.3, .6, .1))), k), c.a); }
mat4 rlPale(mat4 h, float k){ return mat4(rlPale(h[0], k), rlPale(h[1], k), rlPale(h[2], k), rlPale(h[3], k)); }
float rlProbe(vec3 p, vec3 off, out mat4 h){
  h = mat4(0.);
  if (uRlMin.w <= 0.) return 0.;
  vec3 q = (p + off * uRlSize / uRlRes - uRlMin.xyz) / uRlSize;
  float inside = clamp(min(min(q.x, 1. - q.x), min(q.z, 1. - q.z)) * 14., 0., 1.) * clamp((1. - q.y) * 7., 0., 1.) * uRlMin.w;
  if (inside <= 0.) return 0.;
  float y = clamp(q.y * uRlRes.y, .5, uRlRes.y - .5), d = 1. / (4. * uRlRes.y);
  float under = texelFetch(uRlProbes, ivec3(vec3(q.xz, y / uRlRes.y) * uRlRes.xzy), 0).a;
  if (under > .8 && under < .97) y = min(y, floor(y) + .5);
  // In a corner, every cell around may hold a wall. What is missing comes from further into the open, or the corner of a dark room would get the whole sky.
  float need = 1.;
  for (int k = 0; k < 4 && need > .01; k++) {
    vec3 e = q + off * float(k) / uRlRes; float v = k == 0 ? y : clamp(e.y * uRlRes.y, .5, uRlRes.y - .5);
    for (int i = 0; i < 4; i++) h[i] += textureLod(uRlProbes, vec3(e.xz, (v + float(i) * uRlRes.y) * d), 0.) * need;
    need *= 1. - smoothstep(0., .2, h[0].a);
  }
  float ok = h[0].a;
  h /= max(ok, .0004);
  return inside * smoothstep(0., .0012, ok);
}
/** Light on a surface that faces n, times 1 / pi. Strongly directed light stays directed. */
vec3 rlLight(mat4 h, vec3 n){
  vec3 a = max(h[0].rgb, vec3(1e-5)), l = sqrt(h[1].rgb * h[1].rgb + h[2].rgb * h[2].rgb + h[3].rgb * h[3].rgb) + 1e-6;
  vec3 r = min(l / a, vec3(.96)), q = clamp(.5 + .5 * (h[1].rgb * n.x + h[2].rgb * n.y + h[3].rgb * n.z) / l, 0., 1.), p = 1. + 2. * r, k = (1. - r) / (1. + r);
  return a * (k + (1. - k) * (p + 1.) * pow(q, p));
}
#endif
`

const TRACE = /* glsl */ `
precision highp float; precision highp sampler3D;
in vec2 vUv; layout(location=0) out vec4 o0; layout(location=1) out vec4 o1; layout(location=2) out vec4 o2; layout(location=3) out vec4 o3;
uniform sampler3D tVox; uniform sampler2D tSky; uniform vec3 uVoxN, uAt, uSun, uSunC; uniform float uCell, uRays, uBounce; uniform mat3 uRot; uniform ivec2 uTiles; uniform vec4 uLampP[${LAMPS}], uLampC[${LAMPS}]; uniform int uLamps;
${PROBE_READ}
bool inside(ivec3 c){ return all(greaterThanEqual(c, ivec3(0))) && all(lessThan(c, ivec3(uVoxN))); }
vec4 vox(ivec3 c){ return texelFetch(tVox, c.xzy, 0); }
/** Walks from block to block. True when it meets one, with the side it came through. */
bool walk(vec3 o, vec3 d, float far, out ivec3 c, out vec3 n, out vec4 hit, out float t){
  c = ivec3(floor(o)); ivec3 s = ivec3(sign(d)); vec3 inv = 1. / max(abs(d), vec3(1e-6)), m = (step(0., d) - fract(o) * sign(d) ) ;
  m = vec3(d.x > 0. ? 1. - fract(o.x) : fract(o.x), d.y > 0. ? 1. - fract(o.y) : fract(o.y), d.z > 0. ? 1. - fract(o.z) : fract(o.z)) * inv;
  n = vec3(0.); hit = vec4(0.); t = 0.;
  for (int i = 0; i < 220; i++) {
    if (m.x < m.y && m.x < m.z) { t = m.x; m.x += inv.x; c.x += s.x; n = vec3(-float(s.x), 0., 0.); }
    else if (m.y < m.z) { t = m.y; m.y += inv.y; c.y += s.y; n = vec3(0., -float(s.y), 0.); }
    else { t = m.z; m.z += inv.z; c.z += s.z; n = vec3(0., 0., -float(s.z)); }
    if (t > far || !inside(c)) return false;
    hit = vox(c);
    if (hit.a > .1) return true;
  }
  return false;
}
vec3 sky(vec3 d){ return textureLod(tSky, vec2(atan(d.x, d.z) * .15915494 + .5, asin(clamp(d.y, -1., 1.)) * .31830989 + .5), 0.).rgb; }
void main(){
  ivec2 px = ivec2(gl_FragCoord.xy), res = ivec2(uRlRes.xz), tile = px / res;
  ivec3 id = ivec3(px.x % res.x, tile.x + tile.y * uTiles.x, px.y % res.y);
  o0 = o1 = o2 = o3 = vec4(0.);
  if (id.y >= int(uRlRes.y)) return;
  // Stand in a free block of the cell, not inside a wall.
  ivec3 b = id * ${PER}; vec3 from = vec3(-1.);
  for (int i = 0; i < ${PER * PER * PER}; i++) { ivec3 c = b + ivec3(i & 1, 1 - ((i >> 2) & 1), (i >> 1) & 1); if (vox(c).a < .1) { from = vec3(c) + .5; break; } }
  if (from.x < 0.) return;
  // A cell with a wall in it belongs to one side only, and nobody knows which. It counts when there is nothing better.
  float full = 1.; for (int i = 0; i < ${PER * PER * PER}; i++) { ivec3 c = b + ivec3(i & 1, (i >> 2) & 1, (i >> 1) & 1); if ((c.y > 0) && vox(c).a > .1) full = .012; }
  for (float i = 0.; i < uRays; i++) {
    float z = 1. - (2. * i + 1.) / uRays, a = i * 2.39996323, r = sqrt(1. - z * z); vec3 d = uRot * vec3(cos(a) * r, z, sin(a) * r);
    ivec3 c; vec3 n; vec4 hit; float t; vec3 l;
    if (!walk(from, d, 1e4, c, n, hit, t)) l = sky(d);
    else {
      vec3 p = from + d * t + n * .02, w = uAt + p * uCell, e = vec3(0.);
      ivec3 c2; vec3 n2; vec4 h2; float t2;
      // Glowing things are blocks whose fourth number says how strongly.
      if (hit.a < .9) l = hit.rgb * (hit.a - .2) * 40.;
      else {
        float s = dot(n, uSun);
        if (s > .02 && !walk(p + n * .5, uSun, 1e4, c2, n2, h2, t2)) e += uSunC * s;
        for (int k = 0; k < uLamps; k++) {
          vec3 q = uLampP[k].xyz - w; float dist = length(q), f = max(dot(q, n) / dist, 0.) / max(dist * dist, .04) * pow(clamp(1. - pow(dist / uLampP[k].w, 4.), 0., 1.), 2.);
          if (f * max(uLampC[k].r, uLampC[k].g) < .002) continue;
          if (!walk(p + n * .5, q / dist, dist / uCell - 1.2, c2, n2, h2, t2)) e += uLampC[k].rgb * f;
        }
        if (uBounce > .5) { mat4 h; float k = rlProbe(w, n * .5 - d * .3, h); if (k > 0.) e += rlLight(h, n) * k; }
        l = e * hit.rgb;
      }
    }
    o0.rgb += l; o1.rgb += l * d.x; o2.rgb += l * d.y; o3.rgb += l * d.z;
  }
  // Under a ceiling the cell belongs to the room below. A closed hollow, like the inside of a hill, belongs to nobody.
  bool roof = true; for (int i = 0; i < 4; i++) { ivec3 c = b + ivec3(i & 1, 0, i >> 1); if (vox(c).a > .1 || vox(c + ivec3(0, 1, 0)).a < .1) roof = false; }
  if (dot(o0.rgb, vec3(.3, .6, .1)) < uRays * uRlFill.x * 1e-4) full = .002; else if (roof) full = .9;
  float k = full / uRays; o0 *= k; o1 *= k; o2 *= k; o3 *= k;
  o0.a = full;
}`

// Fills one layer of the grid. Later passes are averaged with the ones before.
const PACK = /* glsl */ `
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D t0, t1, t2, t3; uniform ivec2 uTiles; uniform ivec3 uAtl; uniform int uY, uPart;
ivec2 at(ivec3 c){ return c.xz + ivec2(c.y % uTiles.x, c.y / uTiles.x) * uAtl.xz; }
vec4 part(ivec2 p){ return uPart == 0 ? texelFetch(t0, p, 0) : uPart == 1 ? texelFetch(t1, p, 0) : uPart == 2 ? texelFetch(t2, p, 0) : texelFetch(t3, p, 0); }
void main(){
  ivec3 c = ivec3(ivec2(gl_FragCoord.xy), uY).xzy; ivec2 p = at(c); float ok = texelFetch(t0, p, 0).a; o = part(p);
  if (ok < .5) return;
  // Averages with the open cells next door. A wall between two cells always lies in one of them, so nothing leaks.
  float w = ok;
  for (int i = 0; i < 6; i++) { ivec3 q = c; q[i / 2] += (i & 1) * 2 - 1; if (q[i / 2] < 0 || q[i / 2] >= uAtl[i / 2]) continue; ivec2 k = at(q); float v = texelFetch(t0, k, 0).a; if (v < .5 || (i == 3 && ok < .95) || (i == 2 && v < .95)) continue; o += part(k) * .75; w += v * .75; }
  o *= ok / w;
}`

const TURN = new THREE.Euler(), V = [0, 1, 2].map(() => new THREE.Vector3()), M = new THREE.Matrix4(), M2 = new THREE.Matrix4(), COL = new THREE.Color(), BOX = new THREE.Box3(), BOX2 = new THREE.Box3()

interface Look { color: THREE.Color; glow: THREE.Color; clay: boolean; vertex: boolean; side: number }
interface Clay { flash?: unknown; real?: Record<string, THREE.IUniform>; map?: THREE.Texture | null; color?: THREE.Color; emissive?: THREE.Color; emissiveIntensity?: number; vertexColors?: boolean }
const means = new WeakMap<object, THREE.Color>()
/** Average colour of a picture, in linear light. */
function meanOf(t: THREE.Texture): THREE.Color {
  const image = t.image as CanvasImageSource | undefined
  if (!image) return new THREE.Color(0.4, 0.4, 0.4)
  const known = means.get(image as object); if (known) return known
  const c = document.createElement('canvas'), out = new THREE.Color(0.4, 0.4, 0.4); c.width = c.height = 8
  try { const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(image, 0, 0, 8, 8); const d = g.getImageData(0, 0, 8, 8).data; let r = 0, gg = 0, b = 0; for (let i = 0; i < 256; i += 4) { COL.setRGB(d[i]! / 255, d[i + 1]! / 255, d[i + 2]! / 255, THREE.SRGBColorSpace); r += COL.r; gg += COL.g; b += COL.b } out.setRGB(r / 64, gg / 64, b / 64) } catch { /* A picture the page may not read keeps the grey. */ }
  means.set(image as object, out)
  return out
}
function lookOf(m: THREE.Material): Look {
  const x = m as THREE.Material & Clay, color = new THREE.Color(1, 1, 1), glow = new THREE.Color(0, 0, 0), own = m.userData.albedo as THREE.Color | undefined, real = x.real
  if (own) color.copy(own)
  else if (real?.uTintC) {
    const t = real.uTintC.value as THREE.Vector4, mean = real.uMean?.value as { x?: number; y?: number; z?: number; r?: number; g?: number; b?: number } | undefined
    if (t.w > 0.5) color.setRGB(t.x, t.y, t.z); else if (mean) color.setRGB(mean.x ?? mean.r ?? 0.4, mean.y ?? mean.g ?? 0.4, mean.z ?? mean.b ?? 0.4)
  } else { if (x.color) color.copy(x.color); if (x.map) color.multiply(meanOf(x.map)) }
  if (x.emissive) glow.copy(x.emissive).multiplyScalar(x.emissiveIntensity ?? 1)
  if ((m as THREE.MeshBasicMaterial).isMeshBasicMaterial) { glow.copy(color); color.setRGB(0, 0, 0) }
  return { color, glow, clay: !!x.flash && !real, vertex: !!x.vertexColors && !own, side: m.side === THREE.BackSide ? -1 : 1 }
}

export class Probes {
  /** Uniforms every material shares. */
  readonly uniforms = { uRlProbes: { value: null as THREE.Data3DTexture | null }, uRlMin: { value: new THREE.Vector4(0, 0, 0, 0) }, uRlSize: { value: new THREE.Vector3(1, 1, 1) }, uRlRes: { value: new THREE.Vector3(1, 1, 1) }, uRlFill: { value: new THREE.Vector4(0.5, 0.5, 0, 0) } }
  options: BounceOptions = {}
  /** 0 to 1, how much of the bounce light shows. For comparing. */
  strength = 1
  /** Milliseconds the last pass over the level took on the processor. */
  cost = 0
  private grid: THREE.WebGL3DRenderTarget | null = null
  private work: THREE.WebGLRenderTarget | null = null
  private vox: THREE.Data3DTexture | null = null
  private cells = new Float32Array(0); private data = new Uint8Array(0)
  private nx = 0; private ny = 0; private cell = 0.5
  private min = new THREE.Vector3(); private next = new THREE.Vector3()
  private follow = false
  private job: Generator<void, void> | null = null
  private pass = 0; private tile = 0; private warm = false; private cut = false; private tiles = new THREE.Vector2(1, 1)
  private trace: THREE.RawShaderMaterial; private pack: THREE.RawShaderMaterial
  private quad = new THREE.Mesh(TRI); private stage = new THREE.Scene(); private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)

  constructor(private r: THREE.WebGLRenderer, private quality: () => number) {
    const own = { uRlProbes: { value: null }, uRlMin: { value: new THREE.Vector4() }, uRlSize: { value: new THREE.Vector3() }, uRlRes: { value: new THREE.Vector3() }, uRlFill: { value: new THREE.Vector4(1, 0, 0, 0) } }
    this.trace = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: `in vec3 position; ${FULL}`, fragmentShader: TRACE, depthTest: false, depthWrite: false, uniforms: { ...own, tVox: { value: null }, tSky: { value: null }, uVoxN: { value: new THREE.Vector3() }, uAt: { value: new THREE.Vector3() }, uSun: { value: new THREE.Vector3() }, uSunC: { value: new THREE.Color() }, uCell: { value: 0.5 }, uRays: { value: 48 }, uBounce: { value: 0 }, uRot: { value: new THREE.Matrix3() }, uTiles: { value: new THREE.Vector2() }, uLampP: { value: Array.from({ length: LAMPS }, () => new THREE.Vector4()) }, uLampC: { value: Array.from({ length: LAMPS }, () => new THREE.Vector4()) }, uLamps: { value: 0 } } })
    this.pack = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: `in vec3 position; ${FULL}`, fragmentShader: PACK, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.ConstantAlphaFactor, blendDst: THREE.OneMinusConstantAlphaFactor, uniforms: { t0: { value: null }, t1: { value: null }, t2: { value: null }, t3: { value: null }, uTiles: { value: new THREE.Vector2() }, uAtl: { value: new THREE.Vector3() }, uY: { value: 0 }, uPart: { value: 0 } } })
    this.quad.frustumCulled = false; this.stage.add(this.quad)
    // A sampler without a texture is an error on some machines, so there is always one.
    const t = new THREE.Data3DTexture(new Uint8Array(4), 1, 1, 1); t.needsUpdate = true
    this.uniforms.uRlProbes.value = t
  }

  /** The shaders that work out the light, so the lens can have them built early. */
  get shaders(): THREE.Material[] { return [this.trace, this.pack] }

  /** Everything that stands still and is solid. */
  private solids(scene: THREE.Scene): THREE.Mesh[] {
    const out: THREE.Mesh[] = []
    const visit = (o: THREE.Object3D) => {
      if (!o.visible || o.userData.noBounce || (o as THREE.Camera).isCamera) return
      const m = o as THREE.Mesh
      if (m.isMesh && !(m as THREE.SkinnedMesh).isSkinnedMesh && m.geometry?.getAttribute('position')) {
        const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.Material | undefined
        const drawn = mat && !mat.transparent && mat.depthWrite && mat.visible && (!(mat as THREE.ShaderMaterial).isShaderMaterial || m.name === 'blocks')
        const count = (m as THREE.InstancedMesh).isInstancedMesh ? (m as THREE.InstancedMesh).count : 1
        if (drawn && count > 0 && (m.frustumCulled || count === 1 || m.castShadow)) out.push(m)
      }
      for (const c of o.children) visit(c)
    }
    visit(scene)
    return out
  }

  /** Lights the whole level now. Called once while the game loads. */
  bake(scene: THREE.Scene, sky: RealSky, eye: THREE.Vector3) {
    const t = performance.now()
    this.plan(scene, eye)
    this.job = this.fill(scene, this.next.clone())
    while (!this.job.next().done);
    this.job = null; this.warm = false
    this.cost = performance.now() - t
    this.light(scene, sky, this.ny * 3)
  }

  /** The sun or the sky changed. The blocks stay, only the light is worked out again. */
  relight() { if (this.vox) { this.pass = 1; this.tile = 0; this.warm = false; this.cut = true } }
  /** The level changed: something big was added, opened or destroyed. Spread over many frames. */
  refresh(scene: THREE.Scene) { if (this.vox) { this.next.copy(this.min); this.job = this.fill(scene, this.next.clone()) } }

  private plan(scene: THREE.Scene, eye: THREE.Vector3) {
    // Level size without its floor plates: those are often far larger than the place itself.
    BOX.makeEmpty()
    for (const m of this.solids(scene)) { if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); if ((m as THREE.InstancedMesh).isInstancedMesh) (m as THREE.InstancedMesh).computeBoundingBox(); BOX2.copy((m as THREE.InstancedMesh).boundingBox ?? m.geometry.boundingBox!).applyMatrix4(m.matrixWorld); if (BOX2.max.y - BOX2.min.y > 0.6 && Number.isFinite(BOX2.max.x - BOX2.min.x + BOX2.max.z - BOX2.min.z)) BOX.union(BOX2) }
    if (BOX.isEmpty()) BOX.set(new THREE.Vector3(-20, 0, -20), new THREE.Vector3(20, 6, 20))
    const low = this.quality() < 2, size = this.options.size ?? 64, height = this.options.height ?? 14, side = low ? 48 : 64, cell = size / side / PER, wide = Math.max(BOX.max.x - BOX.min.x, BOX.max.z - BOX.min.z)
    this.cell = cell; this.nx = side; this.ny = Math.max(4, Math.round(height / cell / PER))
    this.follow = wide > size * 0.96
    const step = cell * PER * 4, floor = this.options.floor ?? Math.max(BOX.min.y, Math.min(0, eye.y) - 3)
    const x = this.follow ? eye.x : (BOX.min.x + BOX.max.x) / 2, z = this.follow ? eye.z : (BOX.min.z + BOX.max.z) / 2
    // Three quarters of a block down: faces are moved a little inward, so a floor at zero ends up well inside a block.
    this.next.set(Math.round(x / step) * step - size / 2 + cell * 0.25, floor - cell * 0.75, Math.round(z / step) * step - size / 2 + cell * 0.25)
    const n = this.nx * PER, h = this.ny * PER
    if (this.data.length !== n * n * h * 4) {
      this.cells = new Float32Array(n * n * h * 7); this.data = new Uint8Array(n * n * h * 4)
      this.vox?.dispose(); this.grid?.dispose(); this.work?.dispose()
      this.vox = new THREE.Data3DTexture(this.data, n, n, h); this.vox.needsUpdate = true
      this.tiles.set(Math.ceil(Math.sqrt(this.ny)), 0); this.tiles.y = Math.ceil(this.ny / this.tiles.x)
      const o = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, generateMipmaps: false } as const
      this.work = new THREE.WebGLRenderTarget(side * this.tiles.x, side * this.tiles.y, { ...o, count: 4, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })
      this.grid = new THREE.WebGL3DRenderTarget(side, side, this.ny * 4, { ...o, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter })
    }
  }

  /** Turns the triangles of the level into coloured blocks. */
  private *fill(scene: THREE.Scene, min: THREE.Vector3): Generator<void, void> {
    const n = this.nx * PER, h = this.ny * PER, A = this.cells, inv = 1 / this.cell, max = [n, h, n], p = [0, 0, 0, 0, 0, 0, 0, 0, 0]
    A.fill(0)
    const put = (x: number, y: number, z: number, r: number, g: number, b: number, w: number, er: number, eg: number, eb: number) => { const i = (y * n * n + z * n + x) * 7; A[i]! += r * w; A[i + 1]! += g * w; A[i + 2]! += b * w; A[i + 3]! += w; A[i + 4]! += er * w; A[i + 5]! += eg * w; A[i + 6]! += eb * w }
    let done = 0
    yield
    for (const m of this.solids(scene)) {
      const g = m.geometry, pos = g.getAttribute('position') as THREE.BufferAttribute, idx = g.index, tris = (idx ? idx.count : pos.count) / 3, many = m as THREE.InstancedMesh, copies = many.isInstancedMesh ? many.count : 1
      const look = lookOf((Array.isArray(m.material) ? m.material[0] : m.material) as THREE.Material), col = look.vertex ? (g.getAttribute('color') as THREE.BufferAttribute | undefined) : undefined, mat = look.clay ? (g.getAttribute('aMat') as THREE.BufferAttribute | undefined) : undefined
      if (!g.boundingSphere) g.computeBoundingSphere()
      m.updateWorldMatrix(true, false)
      // Reading the plain arrays takes half the time.
      const P = pos.array instanceof Float32Array && pos.itemSize === 3 && !(pos as unknown as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute ? pos.array : null, I = idx?.array
      for (let k = 0; k < copies; k++) {
        M.copy(m.matrixWorld)
        if (many.isInstancedMesh) { many.getMatrixAt(k, M2); M.multiply(M2) }
        const s = V[0]!.copy(g.boundingSphere!.center).applyMatrix4(M).sub(min).multiplyScalar(inv), rad = g.boundingSphere!.radius * M.getMaxScaleOnAxis() * inv
        if (s.x + rad < 0 || s.y + rad < 0 || s.z + rad < 0 || s.x - rad > n || s.y - rad > h || s.z - rad > n) continue
        // Fine meshes have many triangles per block. A few of them are enough.
        const step = Math.max(1, Math.min(24, Math.floor((tris / Math.max(1, rad * rad * 12)) * 0.6)))
        const out = (M.determinant() < 0 ? -1 : 1) * look.side
        COL.copy(look.color); if (many.isInstancedMesh && many.instanceColor) COL.multiply(V3C(many.instanceColor, k))
        const e = M.elements
        for (let t = 0; t < tris; t += step) {
          if ((++done & 4095) === 0) yield
          const a = t * 3, i0 = I ? I[a]! : a
          for (let v = 0; v < 3; v++) { const i = I ? I[a + v]! : a + v, x = P ? P[i * 3]! : pos.getX(i), y = P ? P[i * 3 + 1]! : pos.getY(i), z = P ? P[i * 3 + 2]! : pos.getZ(i); p[v * 3] = (e[0]! * x + e[4]! * y + e[8]! * z + e[12]! - min.x) * inv; p[v * 3 + 1] = (e[1]! * x + e[5]! * y + e[9]! * z + e[13]! - min.y) * inv; p[v * 3 + 2] = (e[2]! * x + e[6]! * y + e[10]! * z + e[14]! - min.z) * inv }
          let r = COL.r, gg = COL.g, b = COL.b, er = look.glow.r, eg = look.glow.g, eb = look.glow.b
          if (col) { r *= col.getX(i0); gg *= col.getY(i0); b *= col.getZ(i0) }
          if (mat) { const q = mat.getZ(i0) * 10; if (q > 0) { er = r * q; eg = gg * q; eb = b * q } }
          raster(p, max, step, out, (x, y, z, w) => put(x, y, z, r, gg, b, w, er, eg, eb))
        }
      }
    }
    const D = this.data
    for (let i = 0, j = 0; i < D.length; i += 4, j += 7) {
      if ((i & 0x3ffff) === 0) yield
      const w = A[j + 3]!
      if (w <= 0.004) { D[i] = D[i + 1] = D[i + 2] = D[i + 3] = 0; continue }
      // A bulb is much smaller than its block, so it only gives as much light as it has surface.
      const f = Math.min(1, w) / w, er = A[j + 4]! * f, eg = A[j + 5]! * f, eb = A[j + 6]! * f, top = Math.max(er, eg, eb)
      if (top > 0.25) { D[i] = (er / top) * 255; D[i + 1] = (eg / top) * 255; D[i + 2] = (eb / top) * 255; D[i + 3] = (0.2 + Math.min(0.62, top / 40)) * 255 } else { D[i] = Math.min(0.9, A[j]! / w) * 255; D[i + 1] = Math.min(0.9, A[j + 1]! / w) * 255; D[i + 2] = Math.min(0.9, A[j + 2]! / w) * 255; D[i + 3] = 255 }
    }
    this.vox!.needsUpdate = true
    this.min.copy(min); this.pass = 1; this.tile = 0
  }

  /** Works on the light for this frame. budget is how many layers it may do. */
  private light(scene: THREE.Scene, sky: RealSky, budget: number) {
    const q = this.quality(), last = q === 0 ? 4 : 9, r = this.r
    if (!this.pass || !this.work || !this.grid) return
    const u = this.trace.uniforms, side = this.nx, size = side * PER * this.cell, U = this.uniforms
    const target = r.getRenderTarget(), auto = r.autoClear, shadows = r.shadowMap.autoUpdate, wants = r.shadowMap.needsUpdate
    r.autoClear = false; r.shadowMap.autoUpdate = false; r.shadowMap.needsUpdate = false
    u.tVox!.value = this.vox; u.tSky!.value = sky.small.texture; u.uVoxN!.value.set(side * PER, this.ny * PER, side * PER); u.uSun!.value.copy(sky.sunDirection); u.uSunC!.value.copy(sky.sunLight)
    u.uCell!.value = this.cell; u.uRays!.value = q === 2 ? 112 : 56; u.uTiles!.value.copy(this.tiles)
    u.uRlSize!.value.set(size, this.ny * PER * this.cell, size); u.uRlRes!.value.set(side, this.ny, side)
    this.lamps(scene, u)
    while (budget-- > 0 && this.pass) {
      // The first pass starts from the light of before when only the place moved. Without that, rooms would dim for a moment.
      const keep = this.pass > 1 || this.warm
      u.uAt!.value.copy(this.min); if (this.pass > 1) u.uRlMin!.value.set(this.min.x, this.min.y, this.min.z, 1); else u.uRlMin!.value.copy(U.uRlMin.value).setW(this.warm ? 1 : 0)
      u.uBounce!.value = keep ? 1 : 0; (u.uRlFill!.value as THREE.Vector4).x = U.uRlFill.value.x; u.uRlProbes!.value = keep ? this.grid.texture : U.uRlProbes.value
      this.quad.material = this.trace; if (!this.tile) { M.makeRotationFromEuler(TURN.set(this.pass * 2.1, this.pass * 1.3, this.pass * 0.7)); u.uRot!.value.setFromMatrix4(M) }
      const tx = this.tile % this.tiles.x, ty = Math.floor(this.tile / this.tiles.x)
      this.work.viewport.set(tx * side, ty * side, side, side); this.work.scissor.copy(this.work.viewport); this.work.scissorTest = true
      r.setRenderTarget(this.work); r.render(this.stage, this.cam)
      if (++this.tile < this.ny) continue
      this.tile = 0
      const k = this.pack.uniforms
      this.work.textures.forEach((t, i) => { k[`t${i}`]!.value = t }); k.uTiles!.value.copy(this.tiles); k.uAtl!.value.set(side, this.ny, side)
      this.quad.material = this.pack; this.pack.blendAlpha = this.pass < 3 ? 1 : 1 / (this.pass - 1)
      for (let part = 0; part < 4; part++) for (let y = 0; y < this.ny; y++) { k.uY!.value = y; k.uPart!.value = part; this.pack.uniformsNeedUpdate = true; r.setRenderTarget(this.grid, part * this.ny + y); r.render(this.stage, this.cam) }
      U.uRlProbes.value = this.grid.texture as unknown as THREE.Data3DTexture; U.uRlMin.value.set(this.min.x, this.min.y, this.min.z, this.strength); U.uRlSize.value.copy(u.uRlSize!.value); U.uRlRes.value.copy(u.uRlRes!.value)
      this.pass = this.pass >= last ? 0 : this.pass + 1; this.warm = true
    }
    r.setRenderTarget(target); r.autoClear = auto; r.shadowMap.autoUpdate = shadows; r.shadowMap.needsUpdate = wants
  }

  /** Lamps that stay where they are also bounce. */
  private lamps(scene: THREE.Scene, u: Record<string, THREE.IUniform>) {
    let n = 0
    const p = u.uLampP!.value as THREE.Vector4[], c = u.uLampC!.value as THREE.Vector4[], size = this.nx * PER * this.cell
    scene.traverseVisible((o) => {
      const l = o as THREE.PointLight
      if (!l.isPointLight || l.intensity <= 0 || n >= LAMPS) return
      V[1]!.setFromMatrixPosition(l.matrixWorld)
      if (V[1]!.x < this.min.x || V[1]!.z < this.min.z || V[1]!.x > this.min.x + size || V[1]!.z > this.min.z + size) return
      p[n]!.set(V[1]!.x, V[1]!.y, V[1]!.z, l.distance || 40); c[n]!.set(l.color.r, l.color.g, l.color.b, 0).multiplyScalar(l.intensity / Math.PI); n++
    })
    u.uLamps!.value = n
  }

  /** Once per frame. Follows the camera through large levels, a little work at a time. */
  frame(scene: THREE.Scene, sky: RealSky, eye: THREE.Vector3) {
    if (!this.vox) return
    this.uniforms.uRlMin.value.w = this.uniforms.uRlSize.value.x > 1 ? this.strength : 0
    if (this.job) { const end = performance.now() + (this.quality() === 2 ? 2 : 1.2); while (performance.now() < end) if (this.job.next().done) { this.job = null; break } return }
    if (this.pass) { this.light(scene, sky, this.cut ? this.ny * 3 : this.quality() === 2 ? 2 : 1); this.cut = false; return }
    if (!this.follow) return
    const size = this.nx * PER * this.cell, dx = eye.x - this.min.x - size / 2, dz = eye.z - this.min.z - size / 2
    if (Math.max(Math.abs(dx), Math.abs(dz)) < size * 0.2) return
    const step = this.cell * PER * 4
    this.next.set(this.min.x + Math.round(dx / step) * step, this.min.y, this.min.z + Math.round(dz / step) * step)
    this.job = this.fill(scene, this.next.clone())
  }

  /** Frees everything, for example after a lost graphics card. bake() builds it again. */
  dispose() { this.vox?.dispose(); this.grid?.dispose(); this.work?.dispose(); this.vox = null; this.grid = this.work = null; this.data = new Uint8Array(0); this.job = null; this.pass = 0; this.warm = false; this.uniforms.uRlMin.value.w = 0; this.uniforms.uRlSize.value.set(1, 1, 1) }
}

const C2 = new THREE.Color()
const V3C = (a: THREE.InstancedBufferAttribute, i: number) => C2.setRGB(a.getX(i), a.getY(i), a.getZ(i))

/** Marks the blocks at and just behind a triangle, so solid things keep their size. p is nine numbers in block units, weight is area in block sides. */
function raster(p: number[], max: number[], times: number, out: number, put: (x: number, y: number, z: number, w: number) => void) {
  const ux = p[3]! - p[0]!, uy = p[4]! - p[1]!, uz = p[5]! - p[2]!, vx = p[6]! - p[0]!, vy = p[7]! - p[1]!, vz = p[8]! - p[2]!
  const nx = (uy * vz - uz * vy) * out, ny = (uz * vx - ux * vz) * out, nz = (ux * vy - uy * vx) * out, ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz), area = Math.sqrt(nx * nx + ny * ny + nz * nz) / 2
  if (!(area > 1e-9)) return
  const c = ax > ay && ax > az ? 0 : ay > az ? 1 : 2, a = (c + 1) % 3, b = (c + 2) % 3
  const N = [nx, ny, nz], in_ = N[c]! > 0 ? -0.3 : 0.3
  const lo = (i: number) => Math.min(p[i]!, p[i + 3]!, p[i + 6]!), hi = (i: number) => Math.max(p[i]!, p[i + 3]!, p[i + 6]!)
  const a0 = Math.floor(lo(a)), a1 = Math.floor(hi(a)), b0 = Math.floor(lo(b)), b1 = Math.floor(hi(b)), c0 = Math.floor(lo(c) + in_), c1 = Math.floor(hi(c) + in_)
  if (a1 < 0 || b1 < 0 || c1 < 0 || a0 >= max[a]! || b0 >= max[b]! || c0 >= max[c]!) return
  const at = [0, 0, 0]
  const mark = (i: number, j: number, k: number, w: number) => { if (i < 0 || j < 0 || k < 0 || i >= max[a]! || j >= max[b]! || k >= max[c]!) return; at[a] = i; at[b] = j; at[c] = k; put(at[0]!, at[1]!, at[2]!, w) }
  if (a0 === a1 && b0 === b1 && c0 === c1) { mark(a0, b0, c0, area * times); return }
  // Faces larger than a block count where they cover the middle of it, so openings keep their size. Thin ones always count.
  const wa = hi(a) - lo(a) < 1.2 ? 0.5 : 0.02, wb = hi(b) - lo(b) < 1.2 ? 0.5 : 0.02
  const da = -N[a]! / N[c]!, db = -N[b]! / N[c]!, spread = (Math.abs(da) + Math.abs(db)) / 2
  // Signed distance to the three sides in the plane of the two smaller axes.
  const E: number[] = []
  for (let i = 0; i < 3; i++) { const q = i * 3, s = ((i + 1) % 3) * 3; let ea = p[q + b]! - p[s + b]!, eb = p[s + a]! - p[q + a]!; if (N[c]! * out < 0) { ea = -ea; eb = -eb } E.push(ea, eb, -(ea * p[q + a]! + eb * p[q + b]!) + Math.abs(ea) * wa + Math.abs(eb) * wb) }
  for (let j = Math.max(0, b0), je = Math.min(max[b]! - 1, b1); j <= je; j++) for (let i = Math.max(0, a0), ie = Math.min(max[a]! - 1, a1); i <= ie; i++) {
    const x = i + 0.5, y = j + 0.5
    if (E[0]! * x + E[1]! * y + E[2]! < 0 || E[3]! * x + E[4]! * y + E[5]! < 0 || E[6]! * x + E[7]! * y + E[8]! < 0) continue
    const m = p[c]! + in_ + (x - p[a]!) * da + (y - p[b]!) * db, k0 = Math.max(c0, Math.floor(m - spread * 0.98)), k1 = Math.min(c1, Math.floor(m + spread * 0.98)), w = Math.min(1, area) * times / (k1 - k0 + 1)
    for (let k = k0; k <= k1; k++) mark(i, j, k, w)
  }
}
