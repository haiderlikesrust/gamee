import * as THREE from 'three'
import type { Zone } from '../engine/room'
import type { Ctx } from '../engine/types'

// The ring of "last one standing" in a realistic game: a bank of dirty yellow smoke
// that rolls in from outside. It takes its light from the haze of the level, so it is
// dark at night, and it only shows where the ring is. Whoever is hurt is decided in room.ts.

const VERTEX = `varying vec3 vAt; varying float vUp; varying float vLayer; varying float vCreep; attribute float layer; attribute float ground; uniform float uR; uniform float uHigh; uniform float uDeep;
void main(){ vLayer = layer; vUp = position.y; vCreep = 0.0; vec3 p = vec3(position.x * (uR + layer * 1.6), ground + position.y * uHigh - uDeep, position.z * (uR + layer * 1.6));
 // The last layer lies on the ground and creeps ahead of the bank.
 if (layer > 8.5) { float r = max(0.1, uR + 2.0 - position.y * 7.0); vCreep = 0.02 + position.y * 0.97; vUp = 0.0; p = vec3(position.x * r, ground + 0.28, position.z * r); }
 vec4 w = modelMatrix * vec4(p, 1.0); vAt = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`
const FRAGMENT = `varying vec3 vAt; varying float vUp; varying float vLayer; varying float vCreep; uniform float uTime; uniform vec3 uColor; uniform float uAlpha; uniform float uOut; uniform float uCreep;
float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
 return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y), mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z); }
void main(){
 vec3 q = vAt * vec3(0.22, 0.3, 0.22) + vec3(uTime * 0.11, -uTime * 0.16, vLayer * 7.3 + uTime * 0.05);
 // Billows push each other aside: without that it is a curtain and no smoke.
 q += (noise(q * 0.55 + vec3(3.1, uTime * 0.05, 8.7)) - 0.5) * 2.4;
 float n = noise(q) * 0.55 + noise(q * 2.3 + 4.0) * 0.3 OCTAVE;
 float lit = smoothstep(0.3, 0.72, n);
 float high = 1.0 - smoothstep(0.12 + n * 0.55, 0.42 + n * 0.75, vUp);
 float near = smoothstep(0.5, 6.0, distance(vAt, cameraPosition));
 float thick = smoothstep(0.26, 0.66, n + 0.02 + 0.2 * (1.0 - vUp) * (1.0 - vUp));
 float a = clamp(thick * high, 0.0, 1.0) * near * uAlpha * mix(1.0, 0.34, uOut);
 if (vCreep > 0.0) a = pow(1.0 - vCreep, 1.6) * smoothstep(0.2, 0.7, n + 0.12) * smoothstep(0.3, 3.0, distance(vAt, cameraPosition)) * uCreep * mix(1.0, 0.5, uOut);
 if (a < 0.004) discard;
 gl_FragColor = vec4(uColor * (0.26 + lit * 0.52 + 0.2 * vUp), a);
}`

/** Pieces of the circle. */
const N = 96
export class Haze {
  private mesh: THREE.Mesh | null = null; private u = { uR: { value: 50 }, uTime: { value: 0 }, uColor: { value: new THREE.Color() }, uAlpha: { value: 0.62 }, uOut: { value: 0 }, uHigh: { value: 24 }, uDeep: { value: 3 }, uCreep: { value: 0.8 } }
  private lay = { r: -1, x: NaN, z: NaN }; private hills = false
  /** Height the smoke stands on. */ floor = 0
  constructor(private ctx: Ctx) {}
  /** Makes it before it is needed, so that nobody waits for its shader in the middle of a match. */
  ready() {
    if (this.mesh) return this.mesh
    const low = this.ctx.renderer.quality === 0, layers = low ? 1 : 3, n = N, at: number[] = [], layer: number[] = [], index: number[] = []
    for (let l = 0; l < layers; l++) for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI * 2, b = at.length / 3; at.push(Math.sin(a), 0, Math.cos(a), Math.sin(a), 1, Math.cos(a)); layer.push(l, l); if (i < n) index.push(b, b + 1, b + 2, b + 2, b + 1, b + 3) }
    for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI * 2, b = at.length / 3; at.push(Math.sin(a), 0, Math.cos(a), Math.sin(a), 1, Math.cos(a)); layer.push(9, 9); if (i < n) index.push(b, b + 1, b + 2, b + 2, b + 1, b + 3) }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setAttribute('layer', new THREE.Float32BufferAttribute(layer, 1)); g.setAttribute('ground', new THREE.Float32BufferAttribute(new Float32Array(layer.length), 1)); g.setIndex(index)
    this.u.uAlpha.value = low ? 0.86 : 0.58
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: VERTEX, fragmentShader: FRAGMENT.replace('OCTAVE', low ? '+ 0.08' : '+ noise(q * 5.1 + 9.0) * 0.15'), transparent: true, depthWrite: false, side: THREE.DoubleSide }))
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
    c.r *= 0.98; c.g *= 0.92; c.b *= 0.5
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
