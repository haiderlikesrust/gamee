import * as THREE from 'three'
import type { Zone } from '../engine/room'
import type { Ctx } from '../engine/types'

// The ring of "last one standing" in a realistic game: a bank of dirty yellow smoke
// that rolls in from outside. It takes its light from the sun and the haze of the level, so
// it glows toward the sun and is dark at night, and it only shows where the ring is. Whoever
// is hurt is decided in room.ts.

const VERTEX = `varying vec3 vAt; varying float vUp; varying float vLayer; varying float vCreep; attribute float layer; attribute float ground; uniform float uR; uniform float uHigh; uniform float uDeep;
void main(){ vLayer = layer; vUp = position.y; vCreep = 0.0; vec3 p = vec3(position.x * (uR + layer * 1.6), ground + position.y * uHigh - uDeep, position.z * (uR + layer * 1.6));
 // The last layer lies on the ground and creeps ahead of the bank.
 if (layer > 8.5) { float r = max(0.1, uR + 2.0 - position.y * 7.0); vCreep = 0.02 + position.y * 0.97; vUp = 0.0; p = vec3(position.x * r, ground + 0.28, position.z * r); }
 vec4 w = modelMatrix * vec4(p, 1.0); vAt = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`
const FRAGMENT = `varying vec3 vAt; varying float vUp; varying float vLayer; varying float vCreep; uniform float uTime; uniform vec3 uColor; uniform vec3 uSunC; uniform vec3 uSun; uniform float uAlpha; uniform float uOut; uniform float uCreep;
float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
 return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y), mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z); }
void main(){
 // A sheet right in front of the eye fills the picture and shows nothing. Only the first one comes close, the others end sooner, so few lie over each other there.
 float away = distance(vAt, cameraPosition), near = vLayer < 0.5 ? smoothstep(0.5, 6.0, away) : smoothstep(vLayer < 1.5 ? 9.0 : 5.0, vLayer < 1.5 ? 20.0 : 14.0, away);
 if (near < 0.01 && vCreep <= 0.0) discard;
 vec3 q = vAt * vec3(0.115, 0.15, 0.115) + vec3(uTime * 0.035, -uTime * 0.055, vLayer * 7.3 + uTime * 0.02);
 // Billows as big as a house push each other aside: without that it is a curtain and no smoke.
 float w = WOBBLE; q += vec3(w, -w * 0.7, w * 0.8) * 3.4;
 float big = noise(q), n = big * 0.56 + noise(q * 2.6 + vec3(4.0, 4.0 - uTime * 0.05, 4.0)) * 0.27 + 0.085;
 OCTAVE
 float high = 1.0 - smoothstep(0.2 + n * 0.5, 0.45 + n * 0.85, vUp);
 float foot = (1.0 - vUp) * (1.0 - vUp) * (1.0 - vUp), thick = smoothstep(0.24, 0.62, n + 0.03 + 0.42 * foot);
 float a = clamp(thick * high, 0.0, 1.0) * near * min(0.94, uAlpha * (0.86 + 0.6 * foot)) * mix(1.0, 0.34, uOut);
 if (vCreep > 0.0) a = pow(1.0 - vCreep, 1.6) * smoothstep(0.2, 0.62, n + 0.12) * smoothstep(0.3, 3.0, away) * uCreep * mix(1.0, 0.5, uOut);
 if (a < 0.008) discard;
 // A billow is light on the side of the sun and lies in the shade of the next one on the other.
 float lit = LIT;
 float to = max(0.0, dot(normalize(vAt - cameraPosition), uSun)), glow = 0.3 + 0.7 * to * to + 0.9 * to * to * to * to * to * to;
 gl_FragColor = vec4(uColor * (0.13 + 0.6 * lit + 0.22 * vUp) + uSunC * glow * (0.12 + lit * 0.88) * (0.45 + 0.55 * vUp), a);
}`

/** Pieces of the circle. */
const N = 96
export class Haze {
  private mesh: THREE.Mesh | null = null; private u = { uR: { value: 50 }, uTime: { value: 0 }, uColor: { value: new THREE.Color() }, uSunC: { value: new THREE.Color() }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uAlpha: { value: 0.62 }, uOut: { value: 0 }, uHigh: { value: 24 }, uDeep: { value: 3 }, uCreep: { value: 0.8 } }
  private lay = { r: -1, x: NaN, z: NaN }; private hills = false
  /** Height the smoke stands on. */ floor = 0
  constructor(private ctx: Ctx) {}
  /** Makes it before it is needed, so that nobody waits for its shader in the middle of a match. */
  ready() {
    if (this.mesh) return this.mesh
    const low = this.ctx.renderer.quality === 0, best = this.ctx.renderer.quality > 1, layers = low ? 1 : 3, n = N, at: number[] = [], layer: number[] = [], index: number[] = []
    for (let l = 0; l < layers; l++) for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI * 2, b = at.length / 3; at.push(Math.sin(a), 0, Math.cos(a), Math.sin(a), 1, Math.cos(a)); layer.push(l, l); if (i < n) index.push(b, b + 1, b + 2, b + 2, b + 1, b + 3) }
    for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI * 2, b = at.length / 3; at.push(Math.sin(a), 0, Math.cos(a), Math.sin(a), 1, Math.cos(a)); layer.push(9, 9); if (i < n) index.push(b, b + 1, b + 2, b + 2, b + 1, b + 3) }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setAttribute('layer', new THREE.Float32BufferAttribute(layer, 1)); g.setAttribute('ground', new THREE.Float32BufferAttribute(new Float32Array(layer.length), 1)); g.setIndex(index)
    this.u.uAlpha.value = low ? 0.86 : 0.58
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: VERTEX, fragmentShader: FRAGMENT.replace('WOBBLE', best ? 'noise(q * 0.6 + vec3(3.1, uTime * 0.02, 8.7)) - 0.5' : 'sin(q.x * 1.3 + 2.0 * sin(q.z * 0.9 + uTime * 0.05)) * sin(q.y * 1.7 + q.z * 0.8) * 0.3')
      // Small curls, only where they are bigger than a dot.
      .replace('OCTAVE', best ? 'if (away < 80.0) n += (noise(q * 6.3 + vec3(9.0, 9.0 - uTime * 0.12, 9.0)) - 0.5) * 0.17 * smoothstep(80.0, 50.0, away);' : '').replace('LIT', low ? 'smoothstep(0.3, 0.72, n)' : 'smoothstep(-0.16, 0.2, big - noise(q + uSun * vec3(0.5, 0.65, 0.5)) + (n - 0.5) * 0.7)'), transparent: true, depthWrite: false, side: THREE.DoubleSide }))
    m.frustumCulled = false; m.renderOrder = 8; m.visible = false; m.name = 'ring-haze'
    this.ctx.scene.add(m)
    return (this.mesh = m)
  }
  show(z: Zone | null, dt: number) {
    // A ring around a whole island that hurts nobody yet would only be a wall in the sea.
    if (!z || (z.hurt <= 0 && z.r > 120)) { if (this.mesh) this.mesh.visible = false; return }
    const m = this.ready(), fog = this.ctx.scene.fog as { color: THREE.Color } | null, c = this.u.uColor.value
    this.u.uTime.value += dt; this.u.uR.value = Math.max(0.3, z.r)
    // The haze of the level gives the light, the poison gives the color.
    if (fog) c.copy(fog.color); else c.set('#8f8a72')
    const light = 0.3 * c.r + 0.55 * c.g + 0.15 * c.b, { sky } = this.ctx, sun = (sky as { sunLight?: THREE.Color }).sunLight
    c.setRGB(light * 1.1, light, light * 0.7); this.u.uSun.value.copy(sky.sunDirection); this.u.uSunC.value.setRGB(0.052, 0.042, 0.024); if (sun) this.u.uSunC.value.multiply(sun); else this.u.uSunC.value.multiplyScalar(light)
    // From the inside it is a wall. Whoever stands in it sees through to where he has to go.
    const cam = this.ctx.camera.position, out = Math.hypot(cam.x - z.x, cam.z - z.z) > z.r ? 1 : 0; this.u.uOut.value += (out - this.u.uOut.value) * Math.min(1, dt * 4)
    const { physics } = this.ctx
    if (!m.visible) { this.hills = Number.isFinite(physics.fieldAt(z.x, z.z)); this.floor = this.hills ? 0 : Math.max(-20, physics.groundAt(z.x, z.z, 2)); this.lay.r = -1 }
    m.position.set(z.x, this.floor, z.z); m.visible = true
    if (this.hills) this.follow(z, m)
  }
  /** On open land the bank goes up and down with the hills, and a wide one is higher, so that it stands over the woods. */
  private follow(z: Zone, m: THREE.Mesh) {
    const { lay, u } = this, wide = Math.min(1, Math.max(0, (z.r - 30) / 90)); u.uHigh.value = 24 + wide * 20; u.uDeep.value = 3 + wide * 6; u.uCreep.value = 0.8 * (1 - Math.min(1, wide * 2.5))
    if (Math.abs(lay.r - z.r) < 0.15 && lay.x === z.x && lay.z === z.z) return
    lay.r = z.r; lay.x = z.x; lay.z = z.z
    const g = m.geometry.getAttribute('ground') as THREE.BufferAttribute, rows = g.count / ((N + 1) * 2)
    for (let i = 0; i <= N; i++) { const a = ((i % N) / N) * Math.PI * 2, h = this.ctx.physics.fieldAt(z.x + Math.sin(a) * z.r, z.z + Math.cos(a) * z.r), y = Number.isFinite(h) ? Math.max(-1, h) : -1; for (let l = 0; l < rows; l++) { const b = (l * (N + 1) + i) * 2; g.setX(b, y); g.setX(b + 1, y) } }
    g.needsUpdate = true
  }
}
