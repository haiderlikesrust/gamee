import * as THREE from 'three'
import { Ahead } from './ahead'
import { clamp } from './math'
import { setAnisotropy } from './materials'
import { Pace } from './pace'
import { drawsAlone, plain, plainPrint, usePlain } from './plain'
import { paceOf, startPicture } from './start'

// Draws the scene in HDR, then: ambient occlusion, bloom, ACES tone mapping,
// colour grade, vignette. Resolution and quality follow the frame rate.

const TRI = new THREE.BufferGeometry()
TRI.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3))
TRI.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 10)

const VERT = /* glsl */ `out vec2 vUv; void main(){ vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }`

const pass = (frag: string, uniforms: Record<string, THREE.IUniform>, blending: THREE.Blending = THREE.NoBlending) =>
  new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: `precision highp float; in vec2 vUv; out vec4 o;\n${frag}`, uniforms, blending, depthTest: false, depthWrite: false, toneMapped: false })

const AO = /* glsl */ `
uniform sampler2D tDepth; uniform vec2 uTan; uniform vec2 uNF; uniform vec2 uPx; uniform float uRadius;
float linZ(float d){ return uNF.x * uNF.y / (uNF.y - d * (uNF.y - uNF.x)); }
vec3 at(vec2 uv){ float z = linZ(textureLod(tDepth, uv, 0.).r); return vec3((uv * 2. - 1.) * uTan * z, -z); }
void main(){
  float d = textureLod(tDepth, vUv, 0.).r;
  if (d < .03 || d > .99999) { o = vec4(1.); return; }
  vec3 p = at(vUv);
  // Pick the smaller side of each derivative, so edges do not get a wrong normal.
  vec3 r = at(vUv + vec2(uPx.x, 0.)) - p, l = p - at(vUv - vec2(uPx.x, 0.));
  vec3 u = at(vUv + vec2(0., uPx.y)) - p, b = p - at(vUv - vec2(0., uPx.y));
  vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(b.z) ? u : b));
  float phi = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) * 6.2831853;
  float rad = min(uRadius / (uTan.y * -p.z) * .5, .22);
  float occ = 0.;
  for (int i = 0; i < 12; i++) {
    float k = (float(i) + .5) / 12., a = float(i) * 2.399963 + phi;
    vec2 uv = vUv + vec2(cos(a) * uTan.y / uTan.x, sin(a)) * rad * sqrt(k);
    float sd = textureLod(tDepth, uv, 0.).r;
    if (sd < .03) continue;
    vec3 v = at(uv) - p;
    float vv = dot(v, v), vn = dot(v, n) - .02 - .004 * -p.z;
    float f = max(uRadius * uRadius - vv, 0.) / (uRadius * uRadius);
    occ += f * f * max(vn / sqrt(vv + .0004), 0.);
  }
  float ao = 1. - clamp(occ / 12. * 3.2, 0., 1.);
  o = vec4(mix(ao, 1., smoothstep(35., 80., -p.z)), clamp(-p.z / 120., 0., 1.), 0., 1.);
}`
const AO_BLUR = /* glsl */ `
uniform sampler2D tAO; uniform vec2 uDir;
void main(){
  vec2 c = texture(tAO, vUv).rg; float s = c.r * .22, w = .22;
  for (int i = 1; i <= 3; i++) for (int k = -1; k <= 1; k += 2) {
    vec2 t = texture(tAO, vUv + uDir * float(i * k) * 1.4).rg;
    float g = (.2 - float(i) * .045) * exp(-abs(t.g - c.g) * 120. / (c.g * 4. + .1));
    s += t.r * g; w += g;
  }
  o = vec4(s / w, c.g, 0., 1.);
}`
const DOWN = /* glsl */ `
uniform sampler2D t; uniform vec2 uPx; uniform float uFirst; uniform float uThreshold;
vec3 s(vec2 d){ return min(texture(t, vUv + d * uPx).rgb, vec3(40.)); }
vec3 pre(vec3 c){ float b = max(c.r, max(c.g, c.b)); float k = clamp(b - uThreshold + .4, 0., .8); k = k * k / 3.2; return c * max(k, b - uThreshold) / max(b, 1e-4); }
void main(){
  vec3 a = s(vec2(-1., -1.)), b = s(vec2(1., -1.)), c = s(vec2(-1., 1.)), d = s(vec2(1., 1.)), e = s(vec2(0.));
  vec3 r = e * .25 + (a + b + c + d) * .1875 * .5 + (s(vec2(-2., 0.)) + s(vec2(2., 0.)) + s(vec2(0., -2.)) + s(vec2(0., 2.))) * .09375;
  o = vec4(uFirst > .5 ? pre(r) : r, 1.);
}`
const UP = /* glsl */ `
uniform sampler2D t; uniform vec2 uPx; uniform float uGain;
void main(){
  vec3 r = texture(t, vUv).rgb * .25;
  r += (texture(t, vUv + vec2(uPx.x, 0.)).rgb + texture(t, vUv - vec2(uPx.x, 0.)).rgb + texture(t, vUv + vec2(0., uPx.y)).rgb + texture(t, vUv - vec2(0., uPx.y)).rgb) * .125;
  r += (texture(t, vUv + uPx).rgb + texture(t, vUv - uPx).rgb + texture(t, vUv + vec2(uPx.x, -uPx.y)).rgb + texture(t, vUv + vec2(-uPx.x, uPx.y)).rgb) * .0625;
  o = vec4(r * uGain, 1.);
}`
const FINAL = /* glsl */ `
uniform sampler2D tScene, tBloom, tAO, tDepth; uniform float uBloom, uAO, uExposure, uVignette, uOutline, uSat, uContrast, uTime; uniform vec2 uPx, uNF; uniform vec4 uTint; uniform vec3 uLift;
float linZ(float d){ return uNF.x * uNF.y / (uNF.y - d * (uNF.y - uNF.x)); }
vec3 fit(vec3 v){ return (v * (v + .0245786) - .000090537) / (v * (.983729 * v + .4329510) + .238081); }
vec3 aces(vec3 c){
  const mat3 I = mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777);
  const mat3 O = mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602);
  return clamp(O * fit(I * (c * uExposure / .6)), 0., 1.);
}
void main(){
  vec3 c = texture(tScene, vUv).rgb;
  if (uAO > 0.) { float a = texture(tAO, vUv).r; c *= mix(vec3(1.), mix(vec3(a), vec3(1.), (1. - a) * vec3(.12, .06, .1)), uAO); }
  if (uOutline > 0.) {
    float z = linZ(texture(tDepth, vUv).r);
    float s = linZ(texture(tDepth, vUv + vec2(uPx.x, 0.)).r) + linZ(texture(tDepth, vUv - vec2(uPx.x, 0.)).r) + linZ(texture(tDepth, vUv + vec2(0., uPx.y)).r) + linZ(texture(tDepth, vUv - vec2(0., uPx.y)).r);
    float e = smoothstep(.04, .16, (s - 4. * z) / z) * (1. - smoothstep(25., 60., z));
    c = mix(c, c * .12, e * uOutline);
  }
  c += texture(tBloom, vUv).rgb * uBloom;
  c = aces(c);
  float l = dot(c, vec3(.2126, .7152, .0722));
  c = max(mix(vec3(l), c, uSat), 0.);
  c = mix(c, c * c * (3. - 2. * c), uContrast);
  c += uLift * (1. - l) * (1. - l) * .05;
  vec2 q = vUv - .5; float v = dot(q, q);
  c *= 1. - uVignette * smoothstep(.18, .62, v);
  c = mix(c, uTint.rgb, uTint.a * smoothstep(.02, .42, v));
  c = mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1. / 2.4)) - .055, step(.0031308, c));
  c += (fract(sin(dot(gl_FragCoord.xy + uTime, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.;
  o = vec4(c, 1.);
}`

export interface Post {
  /** Strength of the glow around bright things. Default 0.55. */
  bloom: number
  bloomThreshold: number
  /** Soft contact shading, 0 to 1. */
  ao: number
  /** Dark outline around objects, 0 (off) to 1. */
  outline: number
  vignette: number
  exposure: number
  saturation: number
  contrast: number
  /** Coloured screen edge. Set by fx.tint. */
  tint: THREE.Vector4
  lift: THREE.Color
}

const BLOOM_LEVELS = 5

export class Renderer {
  /** The three.js renderer, for the rare case you need it. */
  readonly three: THREE.WebGLRenderer
  readonly canvas: HTMLCanvasElement
  readonly post: Post = { bloom: 0.55, bloomThreshold: 1.35, ao: 0.9, outline: 0, vignette: 0.3, exposure: 0.82, saturation: 1.12, contrast: 0.22, tint: new THREE.Vector4(0, 0, 0, 0), lift: new THREE.Color(0.2, 0.25, 0.4) }
  /** 2 high, 1 medium, 0 low. Chosen from the frame rate. */
  quality = 2
  /** Share of full resolution being drawn, 0.5 to 1. */
  scale = 1
  readonly touch: boolean
  /** True when the browser draws without a graphics card. */
  readonly software: boolean = false
  /** True when there is no graphics card and only the plain look is drawn. A game may then leave out its own heavy shaders. */
  get plain() { return this.short !== null }
  private shadowIn = 0
  width = 1; height = 1
  drawCalls = 0
  triangles = 0
  /** Set by the sky so shadows follow quality. */
  onQuality: ((q: number) => void) | null = null
  onLost: (() => void) | null = null
  onRestored: (() => void) | null = null

  private main!: THREE.WebGLRenderTarget
  private aoA!: THREE.WebGLRenderTarget
  private aoB!: THREE.WebGLRenderTarget
  private chain: THREE.WebGLRenderTarget[] = []
  private quad = new THREE.Mesh(TRI)
  private quadScene = new THREE.Scene()
  private quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private mAO; private mBlur; private mDown; private mUp; private mFinal
  private pace!: Pace
  /** The one step to the screen without a graphics card. */
  private short: THREE.ShaderMaterial | null = null

  constructor(parent: HTMLElement) {
    this.canvas = document.createElement('canvas')
    this.canvas.className = 'cg-canvas'
    this.canvas.tabIndex = -1
    parent.appendChild(this.canvas)
    try {
      this.three = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: false })
    } catch {
      throw new Error('This browser could not start 3D graphics (WebGL 2). Turn on hardware acceleration or try another browser.')
    }
    const r = this.three
    r.shadowMap.enabled = true
    r.shadowMap.type = THREE.PCFShadowMap
    r.toneMapping = THREE.NoToneMapping
    r.info.autoReset = false
    setAnisotropy(Math.min(8, r.capabilities.getMaxAnisotropy()))
    this.touch = matchMedia('(pointer: coarse)').matches
    // Drawing in software: half the pixels each way for the whole picture, and the plain look on top.
    if (drawsAlone(r.getContext())) { this.software = true; this.quality = 0; this.scale = 0.5; if (usePlain(r)) { this.scale = 1; this.short = plainPrint(this.post.tint) } } else { const p = startPicture(r.getContext(), this.touch); this.quality = p.quality; this.scale = p.scale }
    this.pace = paceOf(this)

    this.mAO = pass(AO, { tDepth: { value: null }, uTan: { value: new THREE.Vector2() }, uNF: { value: new THREE.Vector2() }, uPx: { value: new THREE.Vector2() }, uRadius: { value: 0.75 } })
    this.mBlur = pass(AO_BLUR, { tAO: { value: null }, uDir: { value: new THREE.Vector2() } })
    this.mDown = pass(DOWN, { t: { value: null }, uPx: { value: new THREE.Vector2() }, uFirst: { value: 0 }, uThreshold: { value: 1 } })
    this.mUp = pass(UP, { t: { value: null }, uPx: { value: new THREE.Vector2() }, uGain: { value: 1 } }, THREE.AdditiveBlending)
    this.mFinal = pass(FINAL, {
      tScene: { value: null }, tBloom: { value: null }, tAO: { value: null }, tDepth: { value: null }, uBloom: { value: 0 }, uAO: { value: 0 }, uExposure: { value: 1 }, uVignette: { value: 0 }, uOutline: { value: 0 },
      uSat: { value: 1 }, uContrast: { value: 0 }, uTime: { value: 0 }, uPx: { value: new THREE.Vector2() }, uNF: { value: new THREE.Vector2() }, uTint: { value: this.post.tint }, uLift: { value: this.post.lift },
    })
    this.quad.frustumCulled = false
    this.quadScene.add(this.quad)
    this.quadScene.matrixAutoUpdate = false
    this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.onLost?.() })
    this.canvas.addEventListener('webglcontextrestored', () => { this.allocate(); this.onRestored?.() })
    this.resize()
    addEventListener('resize', () => this.resize())
  }

  resize() {
    this.width = Math.max(1, innerWidth); this.height = Math.max(1, innerHeight)
    this.three.setSize(this.width, this.height)
    this.allocate()
  }

  /** Dots of the screen for every dot of the page. A sharp laptop screen has four times the pixels, and the lowest quality cannot pay for them. Phones keep theirs: their screens are small. */
  private get dots() { return plain.on ? 0.5 : Math.min(devicePixelRatio || 1, this.touch ? 1.5 : [1, 1.5, 2][this.quality] ?? 2) }

  private allocate() {
    if (this.three.getPixelRatio() !== this.dots) this.three.setPixelRatio(this.dots)
    for (const t of [this.main, this.aoA, this.aoB, ...this.chain]) t?.dispose()
    const pr = this.three.getPixelRatio() * this.scale
    const w = Math.max(2, Math.round(this.width * pr)), h = Math.max(2, Math.round(this.height * pr))
    const depth = new THREE.DepthTexture(w, h, THREE.UnsignedIntType)
    this.main = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.quality === 2 ? 4 : this.quality === 1 ? 2 : 0, depthTexture: depth, stencilBuffer: false })
    const small = (sw: number, sh: number, type: THREE.TextureDataType) => new THREE.WebGLRenderTarget(Math.max(1, sw | 0), Math.max(1, sh | 0), { type, depthBuffer: false, stencilBuffer: false })
    this.aoA = small(w / 2, h / 2, THREE.UnsignedByteType)
    this.aoB = small(w / 2, h / 2, THREE.UnsignedByteType)
    this.chain = []
    for (let i = 1; i <= BLOOM_LEVELS; i++) this.chain.push(small(w / 2 ** i, h / 2 ** i, THREE.HalfFloatType))
  }

  private draw(material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
    this.quad.material = material
    this.three.setRenderTarget(target)
    this.three.render(this.quadScene, this.quadCam)
  }

  /** Builds the shaders for the picture that render() draws into. For the screen itself they would be different ones. */
  compile(scene: THREE.Scene, camera: THREE.Camera) { const r = this.three; r.setRenderTarget(this.main); r.compile(scene, camera); r.setRenderTarget(null) }

  /** The same ahead of time, for what is in the level so far. The graphics card builds on the side while the rest is made. */
  begin(scene: THREE.Scene, camera: THREE.Camera) { const r = this.three; r.setRenderTarget(this.main); this.ahead.go(r, scene, camera); r.setRenderTarget(null) }
  private ahead = new Ahead()

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, time: number) {
    const r = this.three, p = this.post
    r.info.reset()
    if (this.short) {
      r.setRenderTarget(this.main); r.autoClear = true; r.render(scene, camera); r.autoClear = false
      this.drawCalls = r.info.render.calls; this.triangles = r.info.render.triangles
      const s = this.short.uniforms; s.t!.value = this.main.texture; s.uExposure!.value = p.exposure * 1.15; s.uVignette!.value = p.vignette; s.uSat!.value = p.saturation
      return this.draw(this.short, null)
    }
    // Slow machines redraw shadows every second or third frame. Nobody sees it, and it is half the triangles.
    const every = this.quality > 0 ? 1 : this.software ? 3 : 2, shadows = --this.shadowIn <= 0
    if (shadows) this.shadowIn = every
    r.shadowMap.autoUpdate = every === 1; r.shadowMap.needsUpdate = shadows
    r.setRenderTarget(this.main)
    r.autoClear = true
    r.render(scene, camera)
    if (shadows) { this.drawCalls = r.info.render.calls; this.triangles = r.info.render.triangles }
    r.autoClear = false

    const u = (m: THREE.ShaderMaterial) => m.uniforms as Record<string, THREE.IUniform>
    const ao = this.quality === 2 && p.ao > 0
    if (ao) {
      const tan = Math.tan((camera.fov * Math.PI) / 360) / camera.zoom, a = u(this.mAO)
      a.tDepth!.value = this.main.depthTexture
      a.uTan!.value.set(tan * camera.aspect, tan); a.uNF!.value.set(camera.near, camera.far)
      a.uPx!.value.set(1 / this.aoA.width, 1 / this.aoA.height)
      this.draw(this.mAO, this.aoA)
      const b = u(this.mBlur)
      b.tAO!.value = this.aoA.texture; b.uDir!.value.set(1 / this.aoA.width, 0); this.draw(this.mBlur, this.aoB)
      b.tAO!.value = this.aoB.texture; b.uDir!.value.set(0, 1 / this.aoA.height); this.draw(this.mBlur, this.aoA)
    }
    const bloom = this.quality > 0 && p.bloom > 0
    if (bloom) {
      const d = u(this.mDown)
      let src = this.main
      for (let i = 0; i < this.chain.length; i++) {
        const dst = this.chain[i]!
        d.t!.value = src.texture; d.uPx!.value.set(1 / src.width, 1 / src.height)
        d.uFirst!.value = i === 0 ? 1 : 0; d.uThreshold!.value = p.bloomThreshold
        this.draw(this.mDown, dst)
        src = dst
      }
      const up = u(this.mUp)
      for (let i = this.chain.length - 1; i > 0; i--) {
        const s = this.chain[i]!
        up.t!.value = s.texture; up.uPx!.value.set(1 / s.width, 1 / s.height); up.uGain!.value = 0.85
        this.draw(this.mUp, this.chain[i - 1]!)
      }
    }
    const f = u(this.mFinal)
    f.tScene!.value = this.main.texture; f.tBloom!.value = this.chain[0]!.texture; f.tAO!.value = this.aoA.texture; f.tDepth!.value = this.main.depthTexture
    f.uBloom!.value = bloom ? p.bloom : 0; f.uAO!.value = ao ? p.ao : 0; f.uExposure!.value = p.exposure; f.uVignette!.value = p.vignette
    f.uOutline!.value = p.outline; f.uSat!.value = p.saturation; f.uContrast!.value = p.contrast; f.uTime!.value = time % 10
    f.uPx!.value.set(1.2 / this.main.width, 1.2 / this.main.height); f.uNF!.value.set(camera.near, camera.far)
    this.draw(this.mFinal, null)
  }

  /** Called once per frame with the real frame time and the time spent in scripts, in milliseconds. */
  adapt(frame: number, script: number, calm = true) {
    const p = this.pace, what = p.step(frame, script, calm)
    if (!what) return
    this.scale = p.scale
    if (what === 'quality') this.setQuality(p.quality); else this.allocate()
  }

  /** The player picks the quality. Null leaves it to the computer again. */
  choose(q: number | null) { this.pace.hold(q); if (q !== null) { this.scale = this.pace.scale = 1; this.setQuality(q) } }
  /** What to start with next time. */
  get picture() { const p = this.pace; return { quality: this.quality, scale: this.scale, ...(p.most < 2 && { most: p.most }), ...(p.held && { chosen: true }) } }

  setQuality(q: number) {
    this.quality = this.pace.quality = clamp(Math.round(q), 0, 2)
    this.shadowIn = 0
    this.onQuality?.(this.quality)
    this.allocate()
  }

  /** Low-resolution copy of the current frame, for tests: mean and spread of brightness. */
  sample(): { mean: number; spread: number } {
    const w = 32, h = 18, t = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false })
    this.draw(this.short ?? this.mFinal, t)
    const px = new Uint8Array(w * h * 4)
    this.three.readRenderTargetPixels(t, 0, 0, w, h, px)
    this.three.setRenderTarget(null)
    t.dispose()
    let sum = 0, sq = 0
    for (let i = 0; i < px.length; i += 4) { const l = (px[i]! + px[i + 1]! + px[i + 2]!) / 3; sum += l; sq += l * l }
    const n = w * h, mean = sum / n
    return { mean, spread: Math.sqrt(Math.max(0, sq / n - mean * mean)) }
  }
}

/** Draws an object in front of everything, so a first-person weapon never pokes through walls. */
export function drawOnTop(root: THREE.Object3D) {
  root.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    m.frustumCulled = false
    m.castShadow = false
    m.onBeforeRender = (r) => { r.getContext().depthRange(0, 0.03) }
    m.onAfterRender = (r) => { r.getContext().depthRange(0, 1) }
  })
  return root
}
