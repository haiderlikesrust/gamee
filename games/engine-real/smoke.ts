import * as THREE from 'three'
import { loadTexture, shared, textureLoads } from '../engine/materials'
import { clamp, toColor, toVec, type ColorLike, type Vec3 } from '../engine/math'
import { card, drawInto, onBake, unpacked } from './surface'
import { luck, soon } from './luck'
import { veil } from './veil'
import type { Ctx } from '../engine/types'

// Smoke, dust, fire and water made of photographed sprites. All of it is one
// draw call: sorted back to front every frame, lit by the sun, the sky and
// nearby flashes, and faded where it meets a surface.

export const PUFF = { smoke: 0, dirt: 1, water: 2, wisp: 3, flame: 4, muzzle: 5 } as const
export type PuffKind = keyof typeof PUFF
const SHEETS = ['fire', 'dirt', 'water', 'wisp', 'flame', 'muzzle'], PATH = '/game-assets/real/effects/'

const VERT = /* glsl */ `
attribute vec4 a0, a1, a2, a3, a4, a5;
uniform vec3 uSunV, uUpV; uniform float uClock;
varying vec2 vQ; varying vec3 vView; varying vec4 vColor; varying vec4 vLight; varying vec3 vShape; varying vec3 vWorld;
flat varying vec4 vKind; flat varying vec4 vHeat; flat varying vec4 vTurn;
void main(){
  float kind = floor(a1.y);
  vec4 mv = viewMatrix * vec4(a0.xyz, 1.);
  float c = cos(a1.x), s = sin(a1.x), wide = sign(a3.w), size = a0.w;
  vec2 q = position.xy; vShape = vec3(0.); vTurn = vec4(1., 0., wide, 0.);
  bool stands = kind > .5 && dot(a5.xyz, a5.xyz) > .25;
  if (stands) {
    vec3 up = normalize((viewMatrix * vec4(a5.xyz, 0.)).xyz), side = cross(up, normalize(mv.xyz)); float l = length(side);
    side = l > .001 ? side / l : vec3(1., 0., 0.);
    mv.xyz += side * q.x * wide * size + up * (q.y + .96) * size;
    vTurn.w = 1. - smoothstep(.05, .4, l);
  } else {
    mv.xy += mat2(c, s, -s, c) * vec2(q.x * wide, q.y) * size;
    vTurn.xy = vec2(c, s); vShape = (viewMatrix * vec4(a5.xyz, 0.)).xyz;
  }
  vQ = q * .5 + .5; vView = mv.xyz; vColor = a2; vLight = a4; vKind = vec4(kind, a1.zw, a3.z); vHeat = vec4(a3.x, a3.y, abs(a3.w), uClock + a1.z * 7.3 + a1.x);
  vWorld = vec3(dot(viewMatrix[1].xyz, mv.xyz - viewMatrix[3].xyz), a5.w, (a1.y - kind) * 2.004);
  gl_Position = projectionMatrix * mv;
  #ifdef SOLID
  if (kind > .5 || a2.a < .5 || a0.w < .4 || a0.w > -mv.z * 2.) gl_Position = vec4(2., 2., 2., 1.);
  #endif
}`

const FRAG = /* glsl */ `
precision highp sampler2DArray;
uniform sampler2D tPuff, tDepth; uniform sampler2DArray tSheets;
uniform vec3 uSun, uSky, uGround, uSunV, uUpV, uFog; uniform vec2 uNF, uPx; uniform float uFogK, uSoft, uFire;
varying vec2 vQ; varying vec3 vView; varying vec4 vColor; varying vec4 vLight; varying vec3 vShape; varying vec3 vWorld;
flat varying vec4 vKind; flat varying vec4 vHeat; flat varying vec4 vTurn;
vec2 cell(vec2 q, float f){ return (vec2(mod(f, 4.), 3. - floor(f * .25)) + clamp(q, .012, .988)) * .25; }
float sheet(vec2 q, float layer){ return mix(texture(tSheets, vec3(cell(q, vKind.y), layer)).r, texture(tSheets, vec3(cell(q, vKind.z), layer)).r, vHeat.y); }
// Glowing gas: deep red, orange, then pale yellow where it is hottest.
vec3 glow(float t){ t = max(t, 0.); float k = min(t, 1.3); return vec3(1., .11 + .38 * k * k, .008 + .12 * k * k * k) * smoothstep(0., .5, t) * (.18 + t * t * 1.25); }
void main(){
  float kind = vKind.x, live = clamp(vWorld.z, 0., 1.), a, z = -vView.z; vec2 q = vQ; vec3 c = vec3(0.), fire = vec3(0.);
  vec3 ray = normalize(vView); float toSun = max(dot(ray, uSunV), 0.), phase = .1 + .85 * pow(toSun, 5.);
  if (kind < .5) {
    // The folds of a neighbouring picture push this one around, so it keeps rolling.
    vec2 flow = textureLod(tPuff, cell(q * .6 + .2, vKind.z), 2.5).rg - .5;
    q += flow * (.1 * vHeat.y + .03 * sin(vHeat.w * .7));
    // Smoke that has spread loses its folds, and thin dust never had any.
    float thick = smoothstep(.2, .85, vColor.a * live), blur = vHeat.y * vHeat.y * 1.7 + (1. - thick) * 1.4;
    // The blur counts from the full picture on, or a puff in front of the eye would turn into a paper cut-out.
    vec2 gx = dFdx(q) * 256., gy = dFdy(q) * 256.; float lod = max(0., .5 * log2(max(dot(gx, gx), dot(gy, gy)))) + blur;
    vec4 t = mix(textureLod(tPuff, cell(q, vKind.y), lod), textureLod(tPuff, cell(q, vKind.z), lod), smoothstep(.15, .95, vHeat.y));
    float rim = 1. - smoothstep(mix(.1, .62, thick * (1. - vHeat.y * .6)), 1., length(vQ * 2. - 1.));
    // Old smoke is eaten from the thin edges inwards instead of fading like a slide.
    float eat = 1. - live; a = smoothstep(eat * .6, eat * .6 + .88, t.a * (.8 + .2 * t.b)) * min(1., vColor.a * 1.2) * sqrt(live) * rim;
    #ifdef SOLID
    float far = texture2D(tDepth, gl_FragCoord.xy * uPx).r; far = uNF.x * uNF.y / (uNF.y - far * (uNF.y - uNF.x));
    // Only well in front of things: a step in depth close to a wall would get a dark rim from the contact shading.
    if (a < .42 || z < .7 || far - z < 1.8 + (1. - t.a) * 2.5 + vKind.w) discard;
    gl_FragColor = vec4(1.); return;
    #endif
    vec2 m = (t.rg * 2. - 1.) * vec2(vTurn.z, 1.); m = mat2(vTurn.x, vTurn.y, -vTurn.y, vTurn.x) * m;
    vec3 n = normalize(vec3(m * 1.15, sqrt(max(.04, 1. - dot(m, m)))) + vShape * 1.25);
    float d = dot(n, uSunV), deep = mix(.62, 1., clamp(length(vShape), 0., 1.)), fold = mix(.34, 1.08, smoothstep(.3, 1., t.b));
    float side = clamp(d * .74 + .26, 0., 1.); side *= side * .35 + .65;
    // Thin dust lets light through and shows hardly any folds. Only thick smoke has a dark side.
    side = mix(.62, side, .35 + .65 * thick); fold = mix(.95, fold, .3 + .7 * thick);
    // Light bounces around inside a cloud, which makes it brighter than a card of the same colour.
    // Soot mixes with air on the way up and turns grey. Its thin edges let the sky through.
    vec3 tone = mix(vColor.rgb, vec3(dot(vColor.rgb, vec3(.33))) + .1, vHeat.y * .45);
    c = tone * 1.32 * (uSun * vLight.a * (side * fold + phase * (1. - t.a * .75)) + mix(uGround, uSky, .5 + .5 * dot(n, uUpV)) * fold * deep + vLight.rgb * fold);
    c += (uSky * (.5 + .5 * dot(n, uUpV)) + uSun * vLight.a * (.12 + phase)) * (1. - t.a) * (1. - t.a) * .14 * thick;
    if (vHeat.x > .02) {
      float h = sheet(q, 0.) * 1.25 + vHeat.x * 1.55 - 1.42, hot = clamp(h * 1.5, 0., 1.);
      fire = glow(h) * uFire + vec3(1., .24, .04) * vHeat.x * vHeat.x * vHeat.x * (.35 + .65 * t.b) * uFire * .13; c *= 1. - hot; a = max(a, hot * smoothstep(.05, .5, t.a) * min(1., vColor.a * live * 2.));
    }
  } else if (kind < 3.5) {
    float v = sheet(q, kind), full = vColor.a * live;
    if (kind < 1.5) { a = smoothstep(.02 + (1. - full) * .3, .62, v) * full; c = vColor.rgb * (.75 + .8 * v) * (uSun * vLight.a * (.62 + phase * (1. - v) * .8) + mix(uGround, uSky, .7) + vLight.rgb); }
    else if (kind < 2.5) { a = v * .75 * full; c = (uSky * 1.5 + uSun * vLight.a * (.25 + v * v * .9 + phase) + vLight.rgb) * mix(vec3(1.), vColor.rgb, .5) * (.45 + v); }
    else { a = v * full; c = vColor.rgb * (uSun * vLight.a * (.5 + phase * 1.6) + mix(uGround, uSky, .7) + vLight.rgb); }
  } else if (kind < 4.5) {
    float up = q.y; q.x += (sin(up * 7. - vHeat.w * 9.) * .05 + sin(up * 15. - vHeat.w * 14.) * .02) * up; q.y = pow(up, 1. + .16 * sin(vHeat.w * 5.));
    float v = sheet(q, 4.) * vColor.a * live; fire = glow(v * vHeat.x) * uFire * .62 * vColor.rgb; a = clamp(v * .6, 0., 1.);
  } else {
    float v = sheet(q, 5.) * vColor.a * live * vHeat.x, k = min(v, 1.2); fire = vec3(1., .3 + .64 * k, .08 + .74 * k * k) * v * (.12 + v * 2.1) * uFire * 1.3 * vColor.rgb; a = clamp(v * .5, 0., 1.);
  }
  float soft = vKind.w, near = smoothstep(.12, .3 + soft * .55, z) * (1. - vTurn.w);
  if (uSoft > .5) { float w = texture2D(tDepth, gl_FragCoord.xy * uPx).r; w = uNF.x * uNF.y / (uNF.y - w * (uNF.y - uNF.x)); near *= clamp((w - z) / soft, 0., 1.); }
  else near *= clamp((vWorld.x - vWorld.y) / soft + .06, 0., 1.);
  a *= near; if (a < .004) discard;
  float air = 1. - exp(-pow(uFogK * vHeat.z * length(vView), 2.));
  gl_FragColor = vec4(mix(c * a + fire * near * (kind < .5 ? a : 1.), uFog * a, air), a);
}`

/** One sprite to be. next() hands out the same object with its defaults restored. */
export class Puff {
  kind = 0
  x = 0; y = 0; z = 0; vx = 0; vy = 0; vz = 0
  life = 1; size = 0.3
  /** Size at the end compared to the start. */
  grow = 2
  /** 1 grows evenly, 4 bursts open and then hardly changes. */
  rush = 2
  alpha = 0.6; fadeIn = 0.06; fadeOut = 0.35
  drag = 2; lift = 0; wind = 1; swirl = 0.2
  r = 1; g = 1; b = 1
  /** 1 is burning gas, 0 is cold smoke. */
  heat = 0
  /** Seconds until most of the heat is gone. */
  cool = 0.4
  /** Direction for sprites that stand up (dirt, water, flame), or which side of a cloud this puff is on. */
  ax = 0; ay = 0; az = 0
  floor = -1e4; shade = 1; frame = -1; spin = 0.25; soft = 0.35; fog = 1; age = 0
  color(c: ColorLike, vary = 0.08) { toColor(c, TINT); const k = 1 + (luck() - 0.5) * 2 * vary; this.r = TINT.r * k; this.g = TINT.g * k; this.b = TINT.b * k; return this }
}
const FRESH = new Puff(), TINT = new THREE.Color()
// Slots of one live puff.
const X = 0, VX = 3, AGE = 6, LIFE = 7, SIZE = 8, GROW = 9, RUSH = 10, TURN = 11, SPIN = 12, DRAG = 13, LIFT = 14, ALPHA = 15, IN = 16, OUT = 17, FA = 18, FB = 19, COL = 20, HEAT = 23, COOL = 24, KIND = 25, FLOOR = 26, SHADE = 27, AX = 28, WIND = 31, SWIRL = 32, SEED = 33, FOG = 34, SOFT = 35, W = 36
const ROW = 24, BUCKETS = 512

export class Sprites {
  readonly mesh: THREE.Mesh
  /** Writes the depth of thick smoke after everything else, so haze and shadows of the wall behind do not show on it. */
  readonly solid: THREE.Mesh
  /** Air movement in metres per second. */
  readonly wind = new THREE.Vector3(0.7, 0, 0.35)
  private max: number
  private d: Float32Array; private live: Uint16Array; private free: Uint16Array; private n = 0
  private order: Uint16Array; private bucket: Uint16Array; private heads = new Uint32Array(BUCKETS + 1); private zs: Float32Array; private skip: Uint8Array
  private buffer: THREE.InstancedInterleavedBuffer; private out: Float32Array
  private p = new Puff(); private u: Record<string, THREE.IUniform>
  private depth: THREE.WebGLRenderTarget | null = null; private size = new THREE.Vector2()
  /** Screens covered by all sprites in the last frame, for tests. */
  cover = 0
  private thin = 1; private warm = 4

  constructor(private ctx: Ctx, tall: number) {
    this.max = tall; this.d = new Float32Array(tall * W); this.live = new Uint16Array(tall); this.free = new Uint16Array(tall); this.order = new Uint16Array(tall); this.bucket = new Uint16Array(tall); this.zs = new Float32Array(tall); this.skip = new Uint8Array(tall)
    for (let i = 0; i < tall; i++) this.free[i] = i
    const g = new THREE.InstancedBufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3])
    this.out = new Float32Array(tall * ROW); this.buffer = new THREE.InstancedInterleavedBuffer(this.out, ROW); this.buffer.setUsage(THREE.DynamicDrawUsage)
    for (let i = 0; i < 6; i++) g.setAttribute(`a${i}`, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4))
    this.u = { tPuff: { value: puffSheet() }, tSheets: graySheets(), tDepth: { value: null }, uSun: { value: new THREE.Color() }, uSky: { value: new THREE.Color() }, uGround: { value: new THREE.Color() }, uSunV: { value: new THREE.Vector3() }, uUpV: { value: new THREE.Vector3() }, uFog: { value: new THREE.Color() }, uFogK: { value: 0 }, uNF: { value: new THREE.Vector2(0.05, 900) }, uPx: { value: new THREE.Vector2() }, uSoft: { value: 0 }, uFire: { value: 5.2 }, uClock: shared.time }
    const both = { uniforms: this.u, vertexShader: VERT, fragmentShader: FRAG, transparent: true, side: THREE.DoubleSide, blending: THREE.CustomBlending } as const
    // The picture's alpha says how much direct light a surface gets. Smoke only weakens it.
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ ...both, depthWrite: false, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor }))
    this.solid = new THREE.Mesh(g, new THREE.ShaderMaterial({ ...both, defines: { SOLID: 1 }, depthWrite: true, blendSrc: THREE.ZeroFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.ZeroFactor }))
    this.solid.name = 'real-sprites-depth'; this.solid.frustumCulled = false; this.solid.renderOrder = 60
    this.mesh.name = 'real-sprites'; this.mesh.frustumCulled = false; this.mesh.renderOrder = 9; this.mesh.onBeforeRender = (r) => this.copyDepth(r)
  }

  /** Copies the depth drawn so far, so sprites can fade in front of walls and people. */
  private copyDepth(r: THREE.WebGLRenderer) {
    const main = r.getRenderTarget(), on = !!main?.depthTexture && this.ctx.renderer.quality === 2 && !this.ctx.renderer.touch
    this.u.uSoft!.value = on ? 1 : 0
    if (!on || !main) { this.u.tDepth!.value = null; return }
    const gl = r.getContext() as WebGL2RenderingContext, state = r.state as unknown as { bindFramebuffer(t: number, f: WebGLFramebuffer | null): void }
    // Read first: making the copy's own buffer binds another one.
    const w = main.width, h = main.height, back = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) as WebGLFramebuffer
    if (this.depth?.width !== w || this.depth.height !== h) { this.depth?.dispose(); this.depth = new THREE.WebGLRenderTarget(w, h, { depthTexture: new THREE.DepthTexture(w, h, main.depthTexture!.type), stencilBuffer: false, type: THREE.UnsignedByteType }); r.initRenderTarget(this.depth) }
    const mine = (r.properties.get(this.depth) as { __webglFramebuffer: WebGLFramebuffer }).__webglFramebuffer
    state.bindFramebuffer(gl.READ_FRAMEBUFFER, back); state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, mine)
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.DEPTH_BUFFER_BIT, gl.NEAREST)
    state.bindFramebuffer(gl.FRAMEBUFFER, back)
    this.u.tDepth!.value = this.depth.depthTexture; this.u.uPx!.value.set(1 / w, 1 / h)
  }

  /** The sprite to fill in. Call put() after setting what differs. */
  next(kind: PuffKind = 'smoke'): Puff { Object.assign(this.p, FRESH); this.p.kind = PUFF[kind]; return this.p }

  put() {
    const p = this.p, D = this.d
    let slot: number
    if (this.n < this.max) { slot = this.free[this.max - 1 - this.n]!; this.live[this.n++] = slot } else {
      // Full: the one that is closest to its end makes room.
      let worst = -1; slot = 0
      for (let i = 0; i < 12; i++) { const s = this.live[(luck() * this.n) | 0]!, k = D[s * W + AGE]! / D[s * W + LIFE]!; if (k > worst) { worst = k; slot = s } }
    }
    const o = slot * W, stands = p.kind > 0 && p.ax * p.ax + p.ay * p.ay + p.az * p.az > 0.25
    D[o] = p.x; D[o + 1] = p.y; D[o + 2] = p.z; D[o + VX] = p.vx; D[o + VX + 1] = p.vy; D[o + VX + 2] = p.vz
    D[o + AGE] = 0; D[o + LIFE] = p.life; D[o + SIZE] = p.size; D[o + GROW] = p.grow; D[o + RUSH] = p.rush
    D[o + TURN] = stands ? 0 : luck() * 6.2832; D[o + SPIN] = (luck() - 0.5) * 2 * p.spin; D[o + DRAG] = p.drag; D[o + LIFT] = p.lift
    D[o + ALPHA] = p.alpha; D[o + IN] = p.fadeIn; D[o + OUT] = p.fadeOut
    const f = p.frame >= 0 ? p.frame : (luck() * 16) | 0
    D[o + FA] = f; D[o + FB] = p.kind === 5 ? f : (f + 1 + ((luck() * 15) | 0)) % 16
    D[o + COL] = p.r; D[o + COL + 1] = p.g; D[o + COL + 2] = p.b; D[o + HEAT] = p.heat; D[o + COOL] = p.cool; D[o + KIND] = p.kind; D[o + FLOOR] = p.floor; D[o + SHADE] = p.shade
    D[o + AX] = p.ax; D[o + AX + 1] = p.ay; D[o + AX + 2] = p.az; D[o + WIND] = p.wind; D[o + SWIRL] = p.swirl; D[o + SEED] = luck() * 100; D[o + FOG] = p.fog * (luck() < 0.5 ? -1 : 1); D[o + SOFT] = p.soft
    // Standing smoke starts with its whole history.
    for (let a = p.age; a > 0; a -= 0.1) this.move(o, Math.min(a, 0.1))
  }

  private move(o: number, dt: number) {
    const D = this.d, age = (D[o + AGE]! += dt), k = Math.exp(-D[o + DRAG]! * dt), w = D[o + WIND]!, s = D[o + SWIRL]!, q = D[o + SEED]!
    let vx = D[o + VX]!, vy = D[o + VX + 1]!, vz = D[o + VX + 2]!
    const wx = this.wind.x * w, wz = this.wind.z * w
    vx = wx + (vx - wx) * k; vz = wz + (vz - wz) * k; vy = vy * k + D[o + LIFT]! * dt
    if (s) { const t = age * 1.7 + q; vx += Math.sin(t + D[o + 1]! * 0.9) * s * dt * 3; vz += Math.cos(t * 1.13 + D[o + 1]! * 0.8) * s * dt * 3; vy += Math.sin(t * 0.8 + D[o]!) * s * dt * 1.6 }
    D[o + VX] = vx; D[o + VX + 1] = vy; D[o + VX + 2] = vz
    D[o] = D[o]! + vx * dt; D[o + 1] = D[o + 1]! + vy * dt; D[o + 2] = D[o + 2]! + vz * dt
    if (D[o + 1]! < D[o + FLOOR]! && D[o + KIND]! < 0.5) { D[o + 1] = D[o + FLOOR]!; D[o + VX + 1] = Math.abs(vy) * 0.1 }
  }

  /** Big clouds climb out of the shade of a street, so a few are asked again every picture. */
  relight(sunAt: (x: number, y: number, z: number) => number) {
    for (let i = 0; i < 3 && this.n; i++) { const o = this.live[(luck() * this.n) | 0]! * W, D = this.d; if (D[o + KIND]! < 0.5 && D[o + SIZE]! * D[o + GROW]! > 0.8) D[o + SHADE]! += (sunAt(D[o]!, D[o + 1]!, D[o + 2]!) - D[o + SHADE]!) * 0.6 }
  }

  frame(dt: number, camera: THREE.PerspectiveCamera, light: Light, flashes: Flash[]) {
    const D = this.d, live = this.live, e = camera.matrixWorldInverse.elements, ex = e[2]!, ey = e[6]!, ez = e[10]!, ew = e[14]!, tan = Math.tan((camera.fov * Math.PI) / 360) / camera.zoom, wide = tan * camera.aspect
    let n = this.n, shown = 0
    this.heads.fill(0)
    for (let i = 0; i < n; i++) {
      const s = live[i]!, o = s * W
      if (dt > 0) this.move(o, dt)
      if (D[o + AGE]! >= D[o + LIFE]!) { live[i] = live[--n]!; live[n] = s; this.free[this.max - 1 - n] = s; i--; continue }
      const z = -(ex * D[o]! + ey * D[o + 1]! + ez * D[o + 2]! + ew), t = D[o + AGE]! / D[o + LIFE]!, size = D[o + SIZE]! * (1 + (D[o + GROW]! - 1) * (1 - Math.pow(1 - t, D[o + RUSH]!)))
      if (z < -size) { this.skip[s] = 1; continue }
      this.skip[s] = 0; this.zs[s] = size
      // Far ones first, in steps that get finer up close.
      const b = clamp(BUCKETS - 1 - Math.floor(Math.log2(1 + Math.max(0, z)) * 51), 0, BUCKETS - 1)
      this.bucket[s] = b; this.heads[b + 1]!++; shown++
    }
    this.n = n
    for (let b = 1; b <= BUCKETS; b++) this.heads[b]! += this.heads[b - 1]!
    for (let i = 0; i < n; i++) { const s = live[i]!; if (!this.skip[s]) this.order[this.heads[this.bucket[s]!]!++] = s }
    // Big sprites stacked in front of the camera cost the most. When there are too many, every cloud gets thinner in the same way.
    const budget = this.ctx.renderer.quality === 2 ? 6.5 : this.ctx.renderer.quality === 1 ? 4 : 2
    let cover = 0
    for (let k = 0; k < shown; k++) {
      const s = this.order[k]!, o = s * W, x = D[o]!, y = D[o + 1]!, w = D[o + 2]!, z = Math.max(0.2, -(ex * x + ey * y + ez * w + ew)), size = this.zs[s]! * (D[o + KIND]! > 0.5 ? 2 : 1)
      const sx = (e[0]! * x + e[4]! * y + e[8]! * w + e[12]!) / (z * wide), sy = (e[1]! * x + e[5]! * y + e[9]! * w + e[13]!) / (z * tan), hx = size / (z * wide), hy = size / (z * tan)
      const c = Math.max(0, Math.min(1, sx + hx) - Math.max(-1, sx - hx)) * Math.max(0, Math.min(1, sy + hy) - Math.max(-1, sy - hy)) * 0.25
      if (c <= 0) { this.skip[s] = 1; continue }
      this.skip[s] = c > 0.02 ? 2 : 0; cover += c
    }
    this.cover = cover
    if (dt > 0) this.thin += (Math.min(1, budget / Math.max(cover, 0.01)) - this.thin) * Math.min(1, dt * 5)
    const thin = this.thin, thick = Math.min(1.35, 1 / Math.sqrt(thin))
    const out = this.out; let j = 0
    for (let k = 0; k < shown; k++) {
      const s = this.order[k]!, big = this.skip[s]!; if (big === 1) continue
      const o = s * W, left = big && thin < 0.995 ? clamp((thin * 1.15 - D[o + SEED]! * 0.01) / 0.15) : 1; if (left <= 0) continue
      const age = D[o + AGE]!, t = age / D[o + LIFE]!, size = this.zs[s]!, x = D[o]!, y = D[o + 1]!, z = D[o + 2]!, kind = D[o + KIND]!
      const a = Math.min(1, t / Math.max(0.001, D[o + IN]!)) * (t > D[o + OUT]! ? 1 - ((t - D[o + OUT]!) / (1 - D[o + OUT]!)) ** 1.4 : 1)
      let lr = 0, lg = 0, lb = 0
      for (const f of flashes) { if (f.now <= 0) continue; const dx = f.at.x - x, dy = f.at.y - y, dz = f.at.z - z, q = Math.min(4, (f.now * (f.steady ? 0.4 : 1)) / (4 + 8 * (dx * dx + dy * dy + dz * dz))); if (q > 0.01) { lr += f.color.r * q; lg += f.color.g * q; lb += f.color.b * q } }
      out[j] = x; out[j + 1] = y; out[j + 2] = z; out[j + 3] = size
      out[j + 4] = D[o + TURN]! + D[o + SPIN]! * age; out[j + 5] = kind + a * 0.499; out[j + 6] = D[o + FA]!; out[j + 7] = D[o + FB]!
      out[j + 8] = D[o + COL]!; out[j + 9] = D[o + COL + 1]!; out[j + 10] = D[o + COL + 2]!; out[j + 11] = D[o + ALPHA]! * (big ? left * thick : 1)
      out[j + 12] = kind < 0.5 ? D[o + HEAT]! * Math.exp(-age / D[o + COOL]!) : D[o + HEAT]!; out[j + 13] = t; out[j + 14] = Math.max(0.03, Math.min(D[o + SOFT]!, size * 0.8)); out[j + 15] = D[o + FOG]!
      out[j + 16] = lr; out[j + 17] = lg; out[j + 18] = lb; out[j + 19] = D[o + SHADE]!
      out[j + 20] = D[o + AX]!; out[j + 21] = D[o + AX + 1]!; out[j + 22] = D[o + AX + 2]!; out[j + 23] = D[o + FLOOR]!
      j += ROW
    }
    if (this.warm > 0 && !j) { this.warm--; out.fill(0, 0, ROW); j = ROW }
    const g = this.mesh.geometry as THREE.InstancedBufferGeometry
    g.instanceCount = j / ROW; this.mesh.visible = j > 0; this.solid.visible = j > 0 && this.ctx.renderer.quality === 2 && 'shafts' in this.ctx.renderer.post
    if (j) { this.buffer.clearUpdateRanges(); this.buffer.addUpdateRange(0, j); this.buffer.needsUpdate = true }
    const u = this.u, m = camera.matrixWorldInverse
    u.uSun!.value.copy(light.sun); u.uSky!.value.copy(light.sky); u.uGround!.value.copy(light.ground)
    u.uSunV!.value.copy(light.dir).transformDirection(m); u.uUpV!.value.set(0, 1, 0).transformDirection(m)
    const f = this.ctx.scene.fog as (THREE.FogExp2 & THREE.Fog) | null
    if (f) { u.uFog!.value.copy(f.color); u.uFogK!.value = f.density ?? 1.4 / f.far } else u.uFogK!.value = 0
    u.uNF!.value.set(camera.near, camera.far)
  }
  get count() { return this.n }
  clear() { this.n = 0; for (let i = 0; i < this.max; i++) this.free[i] = i }
}

let packed: THREE.IUniform<THREE.Texture> | null = null
function puffSheet() { const t = loadTexture(`${PATH}smoke.webp`, { repeat: false, color: false }); t.anisotropy = 1; t.premultiplyAlpha = false; return t }
/** Six grey pictures in one texture, a byte per pixel. The graphics card packs them: read by the processor they would hold the start up for most of a second. */
function graySheets(): THREE.IUniform<THREE.Texture> {
  if (packed) return packed
  const N = 1024, none = new THREE.DataArrayTexture(new Uint8Array(SHEETS.length), 1, 1, SHEETS.length); none.format = THREE.RedFormat; none.needsUpdate = true
  const sheet = (packed = { value: none as THREE.Texture })
  let age = -1
  onBake(() => {
    if (age === card.age) return
    age = card.age
    const rt = new THREE.WebGLArrayRenderTarget(N, N, SHEETS.length, { format: THREE.RedFormat, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter })
    const all = Promise.all(SHEETS.map(async (name, layer) => {
      const i = await unpacked(`${PATH}${name}.webp`).catch(() => null)
      if (!i) { console.warn(`Effect picture ${name}.webp could not be loaded. That effect stays invisible.`); return }
      const t = new THREE.Texture(i); t.needsUpdate = true
      drawInto(rt, 'uniform sampler2D t; void main(){ o = vec4(texture(t, vUv).r); }', { t: { value: t } }, layer); t.dispose()
    })).then(() => { sheet.value = rt.texture; textureLoads.delete(all) })
    textureLoads.add(all)
  })
  return sheet
}

export interface Flash { at: THREE.Vector3; color: THREE.Color; now: number; /** A fire, not a shot. Its own smoke takes less of the light, or it hangs over the flames like a bright cloth at night. */ steady?: boolean }
interface Light { sun: THREE.Color; sky: THREE.Color; ground: THREE.Color; dir: THREE.Vector3 }
interface Lamp extends Flash { light: THREE.PointLight; power: number; left: number; total: number; hold: number }

/** Everything the effects of one game share. effects(ctx) returns it. */
export class RealFx {
  readonly sprites: Sprites
  readonly light: Light = { sun: new THREE.Color(), sky: new THREE.Color(), ground: new THREE.Color(), dir: new THREE.Vector3(0, 1, 0) }
  readonly eye = new THREE.Vector3()
  private lamps: Lamp[] = []; private ticks = new Set<(dt: number) => void>(); private ends = new Set<() => void>()
  private clock = 0; private runAt = 0; private look = 0; private weak: boolean; private root = new THREE.Object3D()

  constructor(readonly ctx: Ctx, lamps = 3) {
    const small = ctx.renderer.touch || ctx.renderer.software
    this.weak = small || ctx.renderer.quality === 0
    if (this.weak) ctx.fx.unlit()
    this.sprites = new Sprites(ctx, small ? 700 : 1500)
    this.lampsFor(lamps)
    this.root.name = 'real-effects'; ctx.scene.add(this.root, this.sprites.mesh, this.sprites.solid)
    this.clock = shared.time.value
    // The scene updates its matrices once per picture, before anything is sorted for drawing.
    this.root.updateMatrixWorld = () => this.frame()
    this.readLight()
  }
  /**
   * At least so many lamps, to be asked for while the game loads. Every lamp is worked out in every shader, also while it is dark,
   * so a game has as many as its files ask for, and weak machines get by with one.
   */
  lampsFor(n: number) {
    while (this.lamps.length < Math.min(n, this.weak ? 1 : 3)) { const l = new THREE.PointLight('#ffffff', 0, 26, 2); this.lamps.push({ light: l, at: l.position, color: l.color, now: 0, power: 0, left: 0, total: 1, hold: 0 }); this.ctx.scene.add(l) }
  }
  /** Runs before every picture until the returned function is called. */
  tick(fn: (dt: number) => void) { this.ticks.add(fn); return () => { this.ticks.delete(fn) } }
  /** Runs when a new run starts, to clear what the last one left behind. */
  onReset(fn: () => void) { this.ends.add(fn) }
  add(o: THREE.Object3D) { o.userData.noBounce = true; this.ctx.scene.add(o); return o }

  /** Clears what the last run left behind. The first effect of a new run asks for it, so nothing made in startRun is swept away. */
  sync() {
    const now = this.ctx.time.now, over = now < this.runAt
    this.runAt = now
    if (over) { this.sprites.clear(); for (const l of this.lamps) l.left = l.hold = l.now = 0; for (const f of this.ends) f() }
  }
  private frame() {
    const now = shared.time.value, dt = clamp(now - this.clock, 0, 0.1); this.clock = now
    this.sync()
    this.eye.setFromMatrixPosition(this.ctx.camera.matrixWorld)
    if ((this.look -= dt) <= 0) { this.look = 0.5; this.readLight() }
    // Pictures between two steps of the game change nothing, so a fire keeps the light it asked for.
    if (dt > 0) for (const l of this.lamps) l.hold = 0
    for (const f of this.ticks) f(dt)
    for (const l of this.lamps) { l.left = Math.max(0, l.left - dt); l.now = l.power * (l.left / l.total) ** 2 + l.hold; l.steady = l.left <= 0; l.light.intensity = l.now }
    if (dt > 0) this.sprites.relight(this.shadeOf)
    this.sprites.frame(dt, this.ctx.camera, this.light, this.lamps)
  }

  /** Reads sun and sky from the scene, so sprites match whatever lights the world. */
  private readLight() {
    const L = this.light, s = this.ctx.scene; let best = 0
    L.sky.setRGB(0, 0, 0); L.ground.setRGB(0, 0, 0)
    const see = (o: THREE.Object3D) => {
      const l = o as THREE.HemisphereLight & THREE.DirectionalLight & { isAmbientLight?: boolean; isPointLight?: boolean; isSpotLight?: boolean }
      if (!l.isLight || !o.visible || l.isPointLight || l.isSpotLight) return
      if (l.isHemisphereLight) { L.sky.add(C.copy(l.color).multiplyScalar(l.intensity / Math.PI)); L.ground.add(C.copy(l.groundColor).multiplyScalar(l.intensity / Math.PI)) } else if (l.isAmbientLight) { C.copy(l.color).multiplyScalar(l.intensity / Math.PI); L.sky.add(C); L.ground.add(C) } else if (l.intensity > best) { best = l.intensity; L.sun.copy(l.color).multiplyScalar(l.intensity / Math.PI); L.dir.copy(l.position); if (l.target) L.dir.sub(l.target.position); L.dir.normalize() }
    }
    for (const o of s.children) { see(o); if (o.children.length && o.children.length < 30) for (const k of o.children) see(k) }
    if (!best) L.sun.setRGB(0, 0, 0)
    // The sky lights walls through scene.environment, so ask that same picture. Until it answers the haze colour stands in.
    if (s.environment) {
      if (this.env.of !== s.environment) { this.env.of = s.environment; this.askSky(s.environment) }
      if (this.env.known) { L.sky.add(C.copy(this.env.up).multiplyScalar(s.environmentIntensity)); L.ground.add(C.copy(this.env.down).multiplyScalar(s.environmentIntensity)) } else { C.set(0.4, 0.45, 0.5); if (s.fog) C.copy(s.fog.color); C.multiplyScalar(s.environmentIntensity); L.sky.add(C); L.ground.add(C.multiplyScalar(0.55)) }
    }
  }

  private env = { of: null as THREE.Texture | null, known: false, up: new THREE.Color(), down: new THREE.Color() }
  /** Renders two pixels: the light that arrives from above and from below. The last step of the reflection picture holds it. */
  private askSky(t: THREE.Texture) {
    const steps = t.mipmaps?.length ?? 0
    if (!(t as THREE.CubeTexture).isCubeTexture || steps < 2) return
    // Between two pictures, never in the middle of one, and not while the level loads: the answer would hold everything up until all shaders are built.
    const ask = async () => {
      if (!this.ctx.renderer.drawCalls) { soon(ask, 250); return }
      const r = this.ctx.renderer.three, out = new THREE.WebGLRenderTarget(2, 1, { type: THREE.HalfFloatType, depthBuffer: false }), scene = new THREE.Scene(), px = new Uint16Array(8), main = r.getRenderTarget()
      const m = new THREE.ShaderMaterial({ uniforms: { t: { value: t } }, depthTest: false, vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: `uniform samplerCube t; void main(){ gl_FragColor = vec4(textureLod(t, vec3(0., gl_FragCoord.x < 1. ? 1. : -1., 0.), ${steps - 1}.).rgb, 1.); }` })
      const card = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m); card.frustumCulled = false; scene.add(card)
      try {
        r.setRenderTarget(out); r.render(scene, new THREE.Camera()); r.setRenderTarget(main)
        await r.readRenderTargetPixelsAsync(out, 0, 0, 2, 1, px)
        const v = Array.from(px, THREE.DataUtils.fromHalfFloat), E = this.env
        if (E.of === t && v.every(Number.isFinite) && v[0]! + v[1]! + v[2]! > 0) { E.up.setRGB(v[0]!, v[1]!, v[2]!); E.down.setRGB(v[4]!, v[5]!, v[6]!); E.known = true; this.look = 0 }
      } catch { this.env.known = false } finally { out.dispose(); m.dispose(); card.geometry.dispose() }
    }
    soon(ask)
  }

  private shadeOf = (x: number, y: number, z: number) => this.sunAt(x, y, z)
  /** 1 in the sun, less in the shade of something. */
  sunAt(x: number, y: number, z: number) { const d = this.light.dir; if (d.y < 0.02) return 0.3; V.set(x, y, z).addScaledVector(d, 0.12); return this.ctx.physics.raycast(V, d, 60) ? 0.1 : 1 }
  floorAt(x: number, y: number, z: number, reach = 6) { const g = this.ctx.physics.groundAt(x, z, y + 0.3); return g > y - reach ? g : -1e4 }

  /** Lights the surroundings for a blink. Only the strongest near the camera win. Daylight drowns a part of it. */
  flash(at: THREE.Vector3, color: ColorLike, power: number, seconds: number) {
    const { sky, sun } = this.light; power /= 1 + 3 * (sky.g + sun.g * 0.25)
    let pick: Lamp | null = null, low = Infinity
    for (const l of this.lamps) { const k = (l.power * (l.left / l.total) ** 2 + l.hold) / (4 + l.at.distanceTo(this.eye)); if (k < low) { low = k; pick = l } }
    if (!pick || power / (4 + at.distanceTo(this.eye)) < low) return
    pick.at.copy(at); toColor(color, pick.color); pick.power = power; pick.left = pick.total = seconds; pick.hold = 0
  }
  /** Steady light such as a fire. Call it every tick with its power at night: daylight drowns most of it. */
  glow(at: THREE.Vector3, color: ColorLike, power: number) {
    const { sky, sun } = this.light; power /= 1 + 6 * (sky.g + sun.g * 0.25)
    if (at.distanceToSquared(this.eye) > 4900) return
    // The first lamp stays free for shots when there are several.
    let pick: Lamp | null = null, low = Infinity
    for (let i = this.lamps.length > 1 ? 1 : 0; i < this.lamps.length; i++) { const l = this.lamps[i]!; if (l.left > 0) continue; const k = l.hold / (4 + l.at.distanceTo(this.eye)); if (k < low) { low = k; pick = l } }
    if (!pick || power / (4 + at.distanceTo(this.eye)) < low) return
    pick.at.copy(at); toColor(color, pick.color); pick.hold = power
  }
  /** Share of sprites to make: fewer on weak machines and far away. */
  share(x: number, y: number, z: number) { const q = this.ctx.renderer.quality, d = Math.hypot(x - this.eye.x, y - this.eye.y, z - this.eye.z); return (q === 2 ? 1 : q === 1 ? 0.65 : 0.4) * clamp(1.25 - d / 130, 0.3, 1) }
}
const C = new THREE.Color(), V = new THREE.Vector3()

const made = new WeakMap<Ctx, RealFx>(), alsoReady: ((ctx: Ctx, guns: boolean) => void)[] = []
/** The other effect files get their meshes and sounds ready together with this one. */
export function onEffects(fn: (ctx: Ctx, guns: boolean) => void) { alsoReady.push(fn) }
/** Gets the effects ready. Call it once in setup, so nothing has to load or compile in the middle of a fight. guns: false in the first call: a game without fights does not work out their sounds. */
export function effects(ctx: Ctx, o: { wind?: Vec3; guns?: boolean; /** Lamps for shots, blasts and fires, 0 to 3. A game without them says 0 in its first call, and every picture gets cheaper. A later call can ask for more, while the game loads. */ lamps?: number } = {}): RealFx {
  let f = made.get(ctx)
  if (!f) { f = new RealFx(ctx, o.lamps); made.set(ctx, f); for (const fn of alsoReady) fn(ctx, o.guns !== false) } else { f.sync(); if (o.lamps) f.lampsFor(o.lamps) }
  if (o.wind) { f.sprites.wind.set(...o.wind); veil(ctx).wind.set(...o.wind) }
  return f
}

/** A lasting effect. stop() lets it run out, strength changes it while it runs. */
export interface Standing { readonly at: THREE.Vector3; strength: number; readonly running: boolean; stop(): void }
/** Runs step until stop(). Made during a run, it also stops when the next run starts. */
export function standing(ctx: Ctx, at: Vec3 | THREE.Vector3, step: (dt: number, s: Standing) => void, end?: () => void): Standing {
  const f = effects(ctx); let off = () => {}
  let running = true
  const s: Standing = { at: toVec(at).clone(), strength: 1, get running() { return running }, stop() { running = false; off(); end?.(); end = undefined } }
  off = f.tick((dt) => { if (dt > 0 && s.strength > 0) step(dt, s) })
  if (ctx.run.active) ctx.run.own(s)
  return s
}

/** Smoke made in setup has been there for a while, and it is again at the start of every run. */
export function already(ctx: Ctx, s: Standing, fill: () => void) { if (ctx.run.active) return; fill(); effects(ctx).onReset(() => { if (s.running && s.strength > 0) fill() }) }

const LOOKS = {
  white: { color: '#d3d2cd', life: 5, rise: 0.7, alpha: 0.42, thick: 1 },
  grey: { color: '#86847f', life: 6, rise: 0.9, alpha: 0.45, thick: 1 },
  black: { color: '#332f2b', life: 7, rise: 1.6, alpha: 0.75, thick: 1.3 },
  dust: { color: '#a08c70', life: 5, rise: 0.12, alpha: 0.3, thick: 0.9 },
  screen: { color: '#c9c9c4', life: 11, rise: 0.1, alpha: 0.72, thick: 1.7 },
} as const
export type SmokeLook = keyof typeof LOOKS
export interface SmokeOptions {
  at: Vec3 | THREE.Vector3
  /** white (steam, vents), grey, black (oil, tyres), dust, screen (smoke grenade). */
  look?: SmokeLook
  color?: ColorLike
  /** Radius at the source in metres. */
  size?: number
  /** How fast it climbs, in metres per second. */
  rise?: number
  /** 0 to 2. */
  density?: number
  /** Leave out for smoke that never stops. */
  seconds?: number
}
/** Smoke that keeps coming from a place. */
export function smoke(ctx: Ctx, o: SmokeOptions): Standing {
  const f = effects(ctx), L = LOOKS[o.look ?? 'grey'], S = f.sprites, size = o.size ?? (o.look === 'screen' ? 1.5 : 0.5), rise = o.rise ?? L.rise * (0.7 + size * 0.6), life = L.life * (o.look === 'screen' ? 1 : 0.7 + size * 0.45), color = o.color ?? L.color, dense = o.density ?? 1, screen = o.look === 'screen'
  const rate = ((3.1 * L.thick) / Math.sqrt(size)) * Math.min(1.6, Math.max(0.4, dense)) * (screen ? 1.9 : 1)
  let due = 0, sun = 1, floor = 0, seen = 0, left = o.seconds ?? Infinity
  const puff = (p: THREE.Vector3, k: number, age: number) => {
    const s = S.next(), a = luck() * 6.2832, r = Math.sqrt(luck())
    s.x = p.x + Math.cos(a) * r * size * 0.55; s.z = p.z + Math.sin(a) * r * size * 0.55; s.y = p.y + luck() * size * 0.3
    if (screen) { const v = 2.6 * (0.4 + luck() * 0.9); s.vx = Math.cos(a) * v; s.vz = Math.sin(a) * v; s.vy = 0.5 + luck() * 1.1; s.drag = 0.95; s.wind = 0.35; s.rush = 2.6 } else { s.vx = Math.cos(a) * r * 0.25; s.vz = Math.sin(a) * r * 0.25; s.vy = rise * (0.8 + luck() * 0.5); s.drag = 0.35; s.lift = rise * 0.16; s.wind = 0.9; s.rush = 1.5 }
    s.size = size * (0.6 + luck() * 0.35); s.grow = screen ? 2.5 : 3.6; s.life = life * (0.75 + luck() * 0.5); s.alpha = L.alpha * Math.min(1.25, 0.4 + dense * 0.6) * k; s.fadeIn = 0.07; s.fadeOut = screen ? 0.55 : 0.2; s.swirl = 0.22 + size * 0.1
    s.ax = Math.cos(a) * r; s.az = Math.sin(a) * r; s.ay = screen ? 0.35 : 0.1; s.floor = floor; s.shade = sun; s.soft = size; s.spin = 0.22; s.age = age; s.color(color, 0.1); S.put()
  }
  floor = f.floorAt(toVec(o.at).x, toVec(o.at).y, toVec(o.at).z)
  const st = standing(ctx, o.at, (dt, s) => {
    if ((left -= dt) <= 0) { s.stop(); return }
    if ((seen -= dt) <= 0) { seen = 1; sun = f.sunAt(s.at.x, s.at.y + size * 2, s.at.z); floor = f.floorAt(s.at.x, s.at.y, s.at.z) }
    due += dt * rate * s.strength * f.share(s.at.x, s.at.y, s.at.z)
    while (due > 1) { due--; puff(s.at, 1, 0) }
  })
  veil(ctx).add({ at: st.at, rate, running: () => st.running, strength: () => st.strength, drift: { wide: size * 0.55, up: [0, size * 0.3], ...(screen ? { out: [1.04, 3.38], rise: [0.5, 1.6], drag: 0.95, lift: 0, wind: 0.35, rush: 2.6 } : { out: [0, 0.25], rise: [rise * 0.8, rise * 1.3], drag: 0.35, lift: rise * 0.16, wind: 0.9, rush: 1.5 }), size: [size * 0.6, size * 0.95], grow: screen ? 2.5 : 3.6, life: [life * 0.75, life * 1.25], alpha: L.alpha * Math.min(1.25, 0.4 + dense * 0.6), fadeOut: screen ? 0.55 : 0.2, floor } })
  if (!o.seconds) already(ctx, st, () => { for (let i = 0, n = Math.round(rate * life * 0.9); i < n; i++) puff(st.at, 1, luck() * life * 0.85) })
  return st
}
