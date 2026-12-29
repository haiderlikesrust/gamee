import * as THREE from 'three'
import { AIR_LIGHT, airMesh, type PlaneTrail, PUFF_GLSL, puffClouds, quads, TRAIL_GLSL } from './planetrail'

// What a plane does close to the water, and what comes out of its engine: mist and drops that its wash tears off the waves, a
// ruffled lane behind it, short flames at the exhausts, and hot air behind them that makes everything behind it tremble.

/** Where the wash strikes: some way behind the plane, the farther the higher it flies. */
const STRIKE = /* glsl */ `
float late(float high){ return .05 + high * .035; }`
const MIST_VERT = /* glsl */ `${TRAIL_GLSL}${AIR_LIGHT}${STRIKE}
in vec3 position; uniform float uTan; out vec2 vQ; flat out vec4 vKind; flat out vec3 vS; flat out vec3 vU; flat out vec4 vHaze; flat out float vAhead;
void main(){
  float id = float(gl_InstanceID) + uPlane * 977.; vec4 r = h41(id + .5); gl_Position = vec4(3., 3., 0., 1.); vQ = position.xy * .5 + .5; vKind = vHaze = vec4(0.); vS = vU = vec3(0.); vAhead = 0.;
  #ifdef DROPS
  float life = mix(.35, .95, r.x);
  #else
  float life = mix(1.1, 2.6, r.x);
  #endif
  float n = floor(uT / life + r.y), born = (n - r.y) * life, s = uT - born, k = s / life; if (born < 0.) return; vec4 q = h41(id * 1.37 + n * 17.3), w = h41(id * 2.11 + n * 5.7);
  ivec2 row; float f, ok; when(s, row, f, ok); if (ok < .5) return; vec4 L = told(5, row, f); if (L.w < .01 + .3 * w.y * w.y) return; vec4 G = told(6, row, f); vec3 v0 = told(1, row, f).xyz; float V = max(length(v0), 1.); vec3 way = v0 / V, left = normalize(vec3(L.x, 0., L.z));
  // Two lanes under the wing tips and a weaker one under the propeller.
  float lane = q.x < .42 ? 1. : q.x < .84 ? -1. : 0., side = lane * (3.1 + .5 * G.w * .3) + (q.y - .5) * (1.4 + .35 * G.w); vec3 p = vec3(G.x, G.y, G.z) + left * side - way * (V * late(G.w) + (q.z - .5) * V * .02); float tall = exp(-abs(q.y - .5) * 3.);
  #ifdef DROPS
  vec3 v = left * (lane * mix(1., 5., w.x) + (w.y - .5) * 2.) + way * mix(2., 13., w.z) + vec3(0., mix(1.2, 5.2, w.w * w.w) * (.5 + .5 * L.w), 0.); float e = 1. - exp(-s / .7); p += v * .7 * e + uWind * s * .5 - vec3(0., 4.6 * s * s, 0.) + vec3(0., .1, 0.); vec3 now = v * exp(-s / .7) - vec3(0., 9.8 * s, 0.);
  float size = mix(.010, .030, q.w * q.w), al = min(1., L.w * 1.4) * smoothstep(1., .6, k) * .85;
  #else
  vec3 v = left * lane * mix(.6, 3., w.x) + way * mix(1., 7., w.z) + vec3(0., mix(.5, 2.1, w.w) * (.5 + .7 * L.w), 0.); float e = 1. - exp(-s / .8); p += v * .8 * e + uWind * s; vec3 now = way;
  float size = mix(.40, 1.0, q.w) * (1. + 2.4 * pow(k, .7)), al = min(.42, .60 * L.w) * smoothstep(0., .16, k) * pow(1. - k, 1.2);
  #endif
  
  #ifndef DROPS
  p.y += size * .55;
  #endif
  if (p.y < G.y - .4) return; vec4 e4 = viewMatrix * vec4(p, 1.); float z = -e4.z; if (z < .4) return; float least = z * uTan * 1.1; al *= min(1., size / least) * smoothstep(.5, 2.5, z / max(size, .2)); size = max(size, least);
  vec3 a = (viewMatrix * vec4(normalize(now + 1e-4), 0.)).xyz; a.xy += e4.xy * a.z / z; float flat1 = min(length(a.xy), 1.); vec2 e1 = flat1 > 1e-3 ? normalize(a.xy) : vec2(1., 0.), e2 = vec2(-e1.y, e1.x);
  #ifdef DROPS
  float len = size + length(now) * .006 * flat1;
  #else
  float len = size * mix(1., 3.6 - 2. * k, flat1);
  #endif
  e4.xy += e1 * position.x * len + e2 * position.y * size; gl_Position = projectionMatrix * e4; vKind = vec4(floor(w.y * 7.99) + 8., k, al, p.y - G.y); vec3 sv = (viewMatrix * vec4(uSunV, 0.)).xyz, uv = (viewMatrix * vec4(0., 1., 0., 0.)).xyz; vS = vec3(dot(sv.xy, e1), dot(sv.xy, e2), sv.z); vU = vec3(dot(uv.xy, e1), dot(uv.xy, e2), uv.z); vec3 ray = p - uEye; vHaze = hazeTo(ray); vAhead = .5 + .5 * dot(normalize(ray), uSunV);
}`
const MIST_FRAG = /* glsl */ `
precision highp float; precision highp sampler2D; in vec2 vQ; flat in vec4 vKind; flat in vec3 vS; flat in vec3 vU; flat in vec4 vHaze; flat in float vAhead; out vec4 o; uniform vec3 uSun, uSky;${PUFF_GLSL}
void main(){
  #ifdef DROPS
  vec2 q = vQ * 2. - 1.; float a = smoothstep(1., .3, dot(q, q)) * vKind.z; vec3 c = uSky + uSun * .3183 * (.45 + pow(vAhead, 6.) * 3.4);
  #else
  vec3 l = cloud(vKind.x, vQ, vS, vU); float a = smoothstep(.10 + vKind.y * .45, 1.0, l.z) * vKind.z; vec3 c = uSky * (.55 + .45 * l.y) + uSun * .3183 * (l.x * .9 + pow(vAhead, 6.) * 1.7);
  #endif
  if (a < .003) discard; c = mix(c, vHaze.rgb, vHaze.a); o = vec4(c * a, a);
}`
/** The lane on the water: foam in threads, laid along the way. */
const LANE_VERT = /* glsl */ `${TRAIL_GLSL}${AIR_LIGHT}${STRIKE}
in vec3 position; out vec4 vA; out vec3 vP; out vec4 vHaze;
void main(){
  float s = 4.2 * position.y * position.y; gl_Position = vec4(3., 3., 0., 1.); vA = vHaze = vec4(0.); vP = vec3(0.); ivec2 row; float f, ok; when(s, row, f, ok); if (ok < .5) return; vec4 G = told(6, row, f), L = told(5, row, f); vec3 v0 = told(1, row, f).xyz; float V = max(length(v0), 1.), x = position.x * (5.2 + 1.2 * s); vec3 way = v0 / V, left = normalize(vec3(L.x, 0., L.z));
  vec3 p = vec3(G.x, G.y + .10, G.z) + left * x - way * V * late(G.w); vA = vec4(x, s, L.w, G.w); vP = p; vHaze = hazeTo(p - uEye); vec4 e = viewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * e; e.xyz *= max(.2, 1. - 2.5 / max(length(e.xyz), 3.)); vec4 g = projectionMatrix * e; gl_Position.z = g.z / g.w * gl_Position.w;
}`
const LANE_FRAG = /* glsl */ `
precision highp float; in vec4 vA; in vec3 vP; in vec4 vHaze; out vec4 o; uniform sampler2D tFoam; uniform vec3 uSun, uSky; uniform highp vec3 uEye;
void main(){
  float s = vA.y, x = abs(vA.x), at = 3.1 + .35 * vA.w + .9 * s, wide = .8 + .5 * vA.w * .3 + .35 * s, lane = exp(-pow((x - at) / wide, 2.)) + .35 * exp(-x * x / 1.6), cover = vA.z * lane * exp(-s * .75) * smoothstep(4.2, 3., s); if (cover < .01) discard;
  float big = texture(tFoam, vP.xz / 23.).r, n = texture(tFoam, vP.xz / 4.3).r * .5 + texture(tFoam, vP.zx / 1.3 + big).r * .5, k = cover * mix(.35, 1.45, big), a = k * .22 * smoothstep(.15, .75, n) + smoothstep(1.02 - k * .62, 1.35 - k * .42, n + .12) * .45; if (a < .004) discard; vec3 c = (uSky + uSun * .3183 * .5) * .8; c = mix(c, vHaze.rgb, vHaze.a); a *= smoothstep(1., 4., distance(vP, uEye)); o = vec4(c * a, a);
}`

/** Flames: a blue cone with an orange tip at each stub, that jumps with the strokes of the engine. */
const FLAME_VERT = /* glsl */ `precision highp float; in vec3 position; in vec4 aAt; uniform mat4 modelMatrix, viewMatrix, projectionMatrix; uniform vec4 uFire; out vec3 vQ;
float h(float p){ p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
void main(){
  float i = float(gl_InstanceID), a = h(i * 7.1 + floor(uFire.x * 47. + i * .37) * 3.3), b = h(i * 3.7 + floor(uFire.x * 23. + i * .61) * 5.1), st = uFire.y * (.35 + .95 * a * a) + uFire.z * smoothstep(.62, .95, b) * (.5 + a); vQ = vec3(position.xy, st); float len = .03 + .10 * st, w = .018 + .020 * st;
  vec3 dir = normalize(vec3(aAt.w * .22, -.06, -1.)), p = aAt.xyz + vec3(aAt.w * .012, -.004, -.01), e = (viewMatrix * modelMatrix * vec4(p, 1.)).xyz, d = (viewMatrix * modelMatrix * vec4(dir, 0.)).xyz, x = normalize(cross(d, e)); e += d * (position.y * .5 + .5) * len + x * position.x * w; gl_Position = st < .02 ? vec4(3., 3., 0., 1.) : projectionMatrix * vec4(e, 1.);
}`
const FLAME_FRAG = /* glsl */ `precision highp float; in vec3 vQ; out vec4 o; uniform vec4 uFire; void main(){ float y = vQ.y * .5 + .5, r = abs(vQ.x) / max(.12, mix(1., .35, y)), a = exp(-r * r * 2.6) * smoothstep(1., .35, y) * smoothstep(0., .08, y) * min(vQ.z, 1.6); vec3 c = mix(vec3(.10, .20, 1.), vec3(1., .42, .10), smoothstep(.18, .75, y) * smoothstep(.2, 1., vQ.z)); o = vec4(c * a * uFire.w, 0.); }`

/** Hot air behind the tail: bends the picture behind it, by a centimetre, never a dot of the plane itself. Reads what is drawn so far, only the part it covers. */
const HEAT_VERT = /* glsl */ `precision highp float; in vec3 position; uniform mat4 modelMatrix, viewMatrix, projectionMatrix; out vec3 vQ; out vec3 vIn; void main(){ float y = position.y * .5 + .5; vec3 b = vec3(0., .02 + .10 * y, -3.7 - y * 6.4), a = (viewMatrix * modelMatrix * vec4(b, 1.)).xyz, d = (viewMatrix * modelMatrix * vec4(0., 0., -1., 0.)).xyz, x = normalize(cross(d, a)); float wide = position.x * (.30 + .55 * y); a += x * wide; vIn = b + (transpose(mat3(viewMatrix * modelMatrix)) * x) * wide; vQ = vec3(position.x, y, projectionMatrix[1][1] * .5 / max(-a.z, .5)); gl_Position = projectionMatrix * vec4(a, 1.); }`
const HEAT_FRAG = /* glsl */ `precision highp float; precision highp sampler3D; in vec3 vQ; in vec3 vIn; out vec4 o; uniform sampler2D tBack; uniform sampler3D tNoise; uniform vec2 uPx; uniform vec3 uEyeB; uniform vec4 uFire; uniform float uHot;
void main(){ float k = smoothstep(1., .2, abs(vQ.x)) * smoothstep(0., .10, vQ.y) * smoothstep(1., .25, vQ.y) * uHot;
  // Where the look goes on into the plane, the air stays still.
  vec3 c = vec3(0., .3, -.6), r = vec3(4.3, 1.35, 3.9), E = (uEyeB - c) / r, D = (vIn - uEyeB) / r; float t = -dot(E, D) / max(dot(D, D), 1e-4); k *= smoothstep(1., 1.25, length(E + D * max(t, 1.))); if (k < .01) discard;
  vec4 n = texture(tNoise, vec3(vQ.x * .35, vQ.y * 1.3 + uFire.x * 6.1, uFire.x * 1.7)), m = texture(tNoise, vec3(vQ.x * .9, vQ.y * 3.7 + uFire.x * 9.3, .4)); vec2 q = gl_FragCoord.xy * uPx + (vec2(n.r, n.g) + .5 * vec2(m.b, m.a) - .75) * vec2(uPx.x / uPx.y, 1.) * min(.030 * vQ.z, .004) * k; o = vec4(texture(tBack, q).rgb, k > .03 ? 1. : 0.); }`

/** Four fast blades seen from the side of their circle. A flat dish has no thickness there, but twisted blades sweep through a slice as deep as a hand is long: this is the slice. */
const EDGE_VERT = /* glsl */ `precision highp float; in vec3 position; uniform mat4 modelMatrix, viewMatrix, projectionMatrix; uniform vec3 uEyeB; out vec3 vQ; out vec3 vN;
void main(){ vec3 hub = vec3(0., .12783, 2.3435), e = normalize(uEyeB - hub), y = normalize(cross(vec3(0., 0., 1.), e)); vQ = vec3(position.x * .15, position.y * 1.12, abs(e.z)); vN = y; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(hub + y * vQ.y + vec3(0., 0., vQ.x), 1.); }`
const EDGE_FRAG = /* glsl */ `precision highp float; in vec3 vQ; in vec3 vN; out vec4 o; uniform vec3 uSun, uSky, uSunB; uniform vec4 uBlade;
void main(){
  float px = max(fwidth(vQ.x), 1e-4), sum = 0., tip = 0., a0 = atan(vN.y, vN.x);
  // Eight moments while the shutter is open; at each one the four blades stand somewhere and reach so far to this side.
  for (float i = 0.; i < 8.; i++) { float on = 0., g = 0.; for (float k = 0.; k < 4.; k++) { float c = cos(uBlade.x - uBlade.y * (i + .5) / 8. + k * 1.5707963 - a0) * sign(vQ.y); if (c < .05) continue; float r = abs(vQ.y) / c; if (r > 1.09 || r < .16) continue; float h = mix(.062, .017, smoothstep(.2, 1.02, r)), a = smoothstep(h + px, h - px * .3, abs(vQ.x)); if (a > on) { on = a; g = smoothstep(.95, 1., r); } } sum += on; tip += on * g; }
  // Seen along the slice the look meets blade behind blade: even where none stood just now it is never clear air.
  float ry = abs(vQ.y), hs = mix(.066, .020, smoothstep(.2, 1.02, ry)), rest = smoothstep(hs + px, hs * .2, abs(vQ.x)) * smoothstep(1.09, 1.03, ry) * smoothstep(.13, .19, ry) * .46, own = sum / 8.; tip = tip / max(sum, 1e-3) * own + smoothstep(.95, 1., ry) * rest * (1. - own); own += rest * (1. - own); tip /= max(own, 1e-3);
  float al = own * uBlade.z * smoothstep(.40, .14, vQ.z) * .94; if (al < CUT) discard; vec3 lit = uSky + uSun * .3183 * (.25 + .5 * abs(uSunB.x)); vec3 c = mix(vec3(.018, .019, .021), vec3(.62, .385, .043), tip) * lit + uSky * .03; o = vec4(c * al, al);
}`
interface Hot { flame: THREE.Mesh; heat: THREE.Mesh | null; edge: THREE.Mesh; fire: THREE.Vector4; blade: THREE.Vector4; eye: THREE.Vector3; sun: THREE.Vector3; k: { value: number } }
const M = new THREE.Matrix4()
interface One { mist: THREE.Mesh; drops: THREE.Mesh; lane: THREE.Mesh; last: number }
export class PlaneWash {
  readonly object = new THREE.Group(); private readonly list: One[] = []; private readonly tan = { value: 0.001 }; private readonly hot: Hot[] = []; private back: THREE.WebGLRenderTarget | null = null; private readonly u = { tBack: { value: null as THREE.Texture | null }, uPx: { value: new THREE.Vector2() } }
  constructor(private readonly trail: PlaneTrail, foam: THREE.Texture, quality: number, exhausts: readonly (readonly number[])[]) {
    const puff = { value: puffClouds() }, many = [[70, 260, 24], [180, 1000, 40], [420, 3000, 64]][quality]!, strip = new THREE.BufferGeometry(), p: number[] = [], ix: number[] = [], n = many[2]!; for (let j = 0; j <= n; j++) for (let k = 0; k < 5; k++) { p.push(k / 2 - 1, j / n, 0); if (j < n && k < 4) { const a = j * 5 + k; ix.push(a, a + 1, a + 5, a + 1, a + 6, a + 5) } } strip.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); strip.setIndex(ix)
    const at = new THREE.InstancedBufferAttribute(new Float32Array(exhausts.flatMap((e) => [e[0]!, e[1]!, e[2]!, Math.sign(e[0]!)])), 4)
    for (let i = 0; i < trail.planes; i++) {
      const u = { ...trail.uniforms, uPlane: { value: i }, uTan: this.tan, tPuff: puff, tFoam: { value: foam } }, one = { mist: airMesh(quads(many[0]!), MIST_VERT, MIST_FRAG, u, 10), drops: airMesh(quads(many[1]!), MIST_VERT, MIST_FRAG, u, 10, { DROPS: '' }), lane: airMesh(strip, LANE_VERT, LANE_FRAG, u, 8), last: -1e9 }; this.object.add(one.lane, one.mist, one.drops); this.list.push(one)
      const fire = new THREE.Vector4(), g = quads(exhausts.length); g.setAttribute('aAt', at); const flame = airMesh(g, FLAME_VERT, FLAME_FRAG, { uFire: { value: fire } }, 9), k = { value: 0 }, eye = new THREE.Vector3(), sun = new THREE.Vector3(), blade = new THREE.Vector4(), edge = airMesh(quads(1), EDGE_VERT, EDGE_FRAG, { uEyeB: { value: eye }, uSunB: { value: sun }, uBlade: { value: blade }, uSun: trail.uniforms.uSun!, uSky: trail.uniforms.uSky! }, 9, { CUT: '.004' }); this.object.add(flame, edge); if (quality > 0) { const e = edge.material as THREE.RawShaderMaterial, deep = airMesh(edge.geometry, EDGE_VERT, EDGE_FRAG, e.uniforms, 20, { CUT: 'mix(.20, .42, fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453))' }); (deep.material as THREE.Material).colorWrite = false; (deep.material as THREE.Material).depthWrite = true; deep.visible = true; edge.add(deep) } let heat: THREE.Mesh | null = null
      if (quality === 2) { heat = airMesh(quads(1), HEAT_VERT, HEAT_FRAG, { ...this.u, tNoise: trail.uniforms.tNoise!, uFire: { value: fire }, uEyeB: { value: eye }, uHot: k }, 8); const m = heat.material as THREE.Material; m.blendSrc = THREE.SrcAlphaFactor; m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneFactor; heat.onBeforeRender = (r) => this.copy(r); this.object.add(heat) }
      this.hot.push({ flame, heat, edge, fire, blade, eye, sun, k })
    }
  }
  private stamp = -1; /** Counts pictures, so that the picture is copied once in each. */ private count = 0
  /** Copies the colours drawn so far. */
  private copy(r: THREE.WebGLRenderer) {
    const main = r.getRenderTarget(); if (!main) return; if (this.stamp === this.count) return; this.stamp = this.count
    const gl = r.getContext() as WebGL2RenderingContext, state = r.state as unknown as { bindFramebuffer(t: number, f: WebGLFramebuffer | null): void }, w = main.width, h = main.height, from = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) as WebGLFramebuffer
    if (this.back?.width !== w || this.back.height !== h) { this.back?.dispose(); this.back = new THREE.WebGLRenderTarget(w, h, { type: main.texture.type, format: main.texture.format as THREE.PixelFormat, depthBuffer: false }); r.initRenderTarget(this.back) }
    const mine = (r.properties.get(this.back) as { __webglFramebuffer: WebGLFramebuffer }).__webglFramebuffer; state.bindFramebuffer(gl.READ_FRAMEBUFFER, from); state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, mine); gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST); state.bindFramebuffer(gl.FRAMEBUFFER, from); this.u.tBack.value = this.back.texture; this.u.uPx.value.set(1 / w, 1 / h)
  }
  follow(i: number, clock: number, wash: number) { if (wash > 0.01) this.list[i]!.last = clock }
  lift(i: number) { this.list[i]!.last = -1e9 }
  /** turn and smear of the propeller, rad, and how much of a dish it is, 0 to 1; fire 0 to 1, pops 0 to 1 when the gas is cut, hot 0 to 1, bright: how much a flame shows in this light. */
  place(i: number, t: number, body: THREE.Object3D, eye: THREE.Vector3, o: { turn: number; smear: number; dish: number; fire: number; pops: number; hot: number; bright: number }) {
    const l = this.list[i]!, d = body.position.distanceTo(eye), on = t - l.last; l.mist.visible = on < 2.8 && d < 900; l.drops.visible = on < 1.2 && d < 260; l.lane.visible = on < 4.4 && d < 900
    const h = this.hot[i]!; h.fire.set(t % 97, o.fire, o.pops, o.bright); h.k.value = o.hot; h.flame.visible = body.visible && d < 60 && o.fire + o.pops > 0.02; if (h.heat) h.heat.visible = body.visible && d < 24 && o.hot > 0.05; h.edge.visible = body.visible && d < 160 && o.dish > 0.02; if (h.edge.visible || h.heat?.visible) { M.copy(body.matrixWorld).invert(); h.eye.copy(eye).applyMatrix4(M); h.sun.copy(this.trail.uniforms.uSunV!.value as THREE.Vector3).transformDirection(M); h.blade.set(o.turn, o.smear, o.dish, 0) } for (const m of [h.flame, h.heat, h.edge]) if (m?.visible) { m.matrix.copy(body.matrixWorld); m.matrixWorldNeedsUpdate = true }
  }
  update(camera: THREE.PerspectiveCamera, high: number) { this.count++; this.tan.value = Math.tan((camera.fov * Math.PI) / 360) / Math.max(1, high) }
  dispose() { this.object.removeFromParent(); this.back?.dispose(); this.object.traverse((x) => { const m = x as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose() } }) }
}
