import { damp, sculpt, THREE } from '@coinop/engine'
import { TALL } from './layout.js'

// The things that lie on the table and are made of paper, wax and light: a card's body, the
// glow around things you can use, the candles, the line from a card to its target.

const R = 0.05, THICK = 0.016

/** Rounded card. Front faces +Z. Group 0 is the front, group 1 the back and the edge. */
export const CARD_BODY = (() => {
  const w = 0.5, h = TALL / 2, pts = []
  for (const [cx, cy, a0] of [[w - R, h - R, 0], [-w + R, h - R, 1], [-w + R, -h + R, 2], [w - R, -h + R, 3]]) for (let i = 0; i <= 5; i++) { const a = (a0 + i / 5) * Math.PI / 2; pts.push([cx + Math.cos(a) * R, cy + Math.sin(a) * R]) }
  const pos = [], nor = [], uv = [], idx = [], n = pts.length, g = new THREE.BufferGeometry()
  const face = (z, nz, flip) => { const b = pos.length / 3; pos.push(0, 0, z); nor.push(0, 0, nz); uv.push(0.5, 0.5); for (const [x, y] of pts) { pos.push(x, y, z); nor.push(0, 0, nz); uv.push(flip ? 0.5 - x : x + 0.5, y / TALL + 0.5) } for (let i = 0; i < n; i++) { const p = b + 1 + i, q = b + 1 + ((i + 1) % n); if (flip) idx.push(b, q, p); else idx.push(b, p, q) } }
  face(THICK / 2, 1, false); const front = idx.length
  face(-THICK / 2, -1, true)
  const b = pos.length / 3
  for (let i = 0; i <= n; i++) { const [x, y] = pts[i % n], l = Math.hypot(x, y); for (const z of [THICK / 2, -THICK / 2]) { pos.push(x, y, z); nor.push(x / l, y / l, 0); uv.push(0.02, 0.5) } }
  for (let i = 0; i < n; i++) { const p = b + i * 2; idx.push(p, p + 1, p + 3, p, p + 3, p + 2) }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx)
  g.addGroup(0, front, 0); g.addGroup(front, idx.length - front, 1)
  return g
})()

export function cardMesh(front, back, shadow = true) {
  const m = new THREE.Mesh(CARD_BODY, [front, back])
  m.castShadow = shadow; m.receiveShadow = shadow
  return m
}

/** Printed paper. It gives off a little of its own light so that text stays readable in the dark. */
export function paperMaterial(map, own = 0.55) { return new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: '#ffffff', emissiveIntensity: own, roughness: 0.62, metalness: 0 }) }

/** Paper that burns away from the bottom when burn.value goes from 0 to 1. */
export function burningMaterial() {
  const m = paperMaterial(new THREE.Texture(), 0.3)
  m.burn = { value: 0 }
  m.onBeforeCompile = (s) => {
    s.uniforms.uBurn = m.burn
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      uniform float uBurn; float hb(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float nb(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hb(i), hb(i + vec2(1., 0.)), f.x), mix(hb(i + vec2(0., 1.)), hb(i + vec2(1.)), f.x), f.y); }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      float left = vMapUv.y * .55 + nb(vMapUv * vec2(9., 13.)) * .32 + nb(vMapUv * vec2(27., 38.)) * .13 - uBurn * 1.08 + .04;
      if (left < 0.) discard; float rim = smoothstep(.09, 0., left) * step(.001, uBurn); diffuseColor.rgb *= 1. - rim; totalEmissiveRadiance = mix(totalEmissiveRadiance, vec3(6., 1.7, .3) * smoothstep(.045, 0., left), rim);`)
  }
  m.customProgramCacheKey = () => 'burning-paper'
  return m
}

const GLOW = { vert: 'varying vec2 v; void main(){ v = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', frag: `varying vec2 v; uniform vec3 uColor; uniform float uPower, uTime;
  void main(){ vec2 d = abs(v) - vec2(.45, ${(TALL / 2 - 0.05).toFixed(3)}); float r = length(max(d, 0.)) + min(max(d.x, d.y), 0.) - .05; float a = exp(-max(r, 0.) * 17.) * smoothstep(-.06, .0, r); a += exp(-max(r, 0.) * 60.) * .8 * smoothstep(-.05, 0., r); a *= smoothstep(.2, .1, r); gl_FragColor = vec4(uColor * a * uPower * (.86 + .14 * sin(uTime * 4.)), 1.); }` }
const glowPlane = new THREE.PlaneGeometry(1.42, TALL + 0.42)
/** A rim of light around a card. set(null) turns it off, colours fade into each other. */
export class Glow {
  constructor(parent, z = -0.012) {
    this.m = new THREE.ShaderMaterial({ uniforms: { uColor: { value: new THREE.Color() }, uPower: { value: 0 }, uTime: { value: 0 } }, vertexShader: GLOW.vert, fragmentShader: GLOW.frag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
    this.mesh = new THREE.Mesh(glowPlane, this.m); this.mesh.position.z = z; this.mesh.renderOrder = 2; parent.add(this.mesh)
    this.goal = 0
  }
  set(color, power = 1) { if (color) { if (this.goal === 0) this.m.uniforms.uPower.value = 0; this.m.uniforms.uColor.value.set(color) } this.goal = color ? power : 0 }
  update(dt) { const u = this.m.uniforms; u.uTime.value += dt; u.uPower.value += (this.goal - u.uPower.value) * Math.min(1, dt * 12); this.mesh.visible = u.uPower.value > 0.01 }
}

/** One wax candle for every point you can spend. Lit ones are yours to use. */
export class Candles {
  constructor(ctx, max) {
    this.ctx = ctx; this.root = new THREE.Group(); ctx.scene.add(this.root); this.list = []; this.lit = 0; this.count = 0
    for (let i = 0; i < max; i++) {
      const s = sculpt(), h = 0.34 + ((i * 7) % 5) * 0.045, r = 0.088
      s.lathe([[0, 0], [0.15, 0], [0.16, 0.02], [0.13, 0.03], [0, 0.03]], { color: '#38322c', metal: 0.7, rough: 0.45, seg: 18 })
      s.lathe([[r + 0.012, 0.02], [r, 0.07], [r * 0.98, h * 0.7], [r, h - 0.015], [r * 0.8, h], [r * 0.4, h - 0.02], [0, h - 0.024]], { color: '#d8c79c', rough: 0.45, seg: 18 })
      for (let k = 0; k < 4; k++) { const a = k * 1.9 + i, l = h * (0.25 + ((i + k) % 3) * 0.16); s.capsule(0.014, l, { at: [Math.sin(a) * r, h - l / 2 - 0.005, Math.cos(a) * r], color: '#dccca2', rough: 0.4, seg: 7 }) }
      s.capsule(0.007, 0.05, { at: [0, h + 0.005, 0], color: '#17110d', seg: 6 })
      const body = s.mesh(), f = sculpt().loft([{ at: [0, 0, 0], w: 0.012 }, { at: [0, 0.045, 0], w: 0.034 }, { at: [0, 0.1, 0], w: 0.022 }, { at: [0, 0.17, 0], w: 0.001 }], { color: '#ffb961', glow: 8, seg: 10 }).mesh()
      f.position.y = h + 0.02; f.traverse((o) => { o.castShadow = false }); body.add(f); this.root.add(body)
      this.list.push({ body, flame: f, k: 0, top: h })
    }
  }
  place(at, step) { this.root.position.copy(at); this.list.forEach((c, i) => c.body.position.set(i * step, 0, (i % 2) * 0.07 - 0.03)) }
  /** count candles stand there, the first `lit` of them burn. */
  set(lit, count) {
    for (let i = 0; i < this.list.length; i++) if (i < this.lit && i >= lit) { const c = this.list[i]; c.body.getWorldPosition(P); P.y += c.top + 0.08; this.ctx.fx.smoke(P, { count: 2, size: 0.1, life: 0.9, speed: 0.35, color: '#8a8378' }) }
    this.lit = lit; this.count = count
  }
  update(dt, t) {
    this.list.forEach((c, i) => {
      const there = i < this.count; c.body.visible = there
      c.k += ((i < this.lit && there ? 1 : 0) - c.k) * Math.min(1, dt * 11)
      c.flame.visible = c.k > 0.03
      const w = 1 + Math.sin(t * 13 + i * 2.1) * 0.07 + Math.sin(t * 7.3 + i) * 0.06
      c.flame.scale.set(c.k, c.k * w, c.k); c.flame.rotation.set(Math.sin(t * 3 + i) * 0.09, 0, Math.sin(t * 2.6 + i * 2) * 0.1)
    })
  }
}
const P = new THREE.Vector3()

const PLAIN_VERT = 'varying vec2 v; void main(){ v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }'
/** Dashes that run toward an arrow head. */
const LINE_FRAG = `varying vec2 v; uniform vec3 uColor; uniform float uTime, uK;
void main(){
  float d = abs(v.x - .5) * 2., head = smoothstep(.86, .88, v.y), w = mix(.34, (1. - v.y) / .13, head);
  float a = smoothstep(w, w - .16, d) * smoothstep(0., .08, v.y);
  float dash = mix(.45 + .55 * smoothstep(.35, .6, fract(v.y * 9. - uTime * 1.6)), 1., head);
  gl_FragColor = vec4(uColor * a * dash * 2.2 * uK, a * uK);
}`

/** The curved line from a card or creature to what it points at. */
export class Aim {
  constructor(ctx) {
    this.ctx = ctx; this.n = 24
    const g = new THREE.BufferGeometry(); this.pos = new Float32Array((this.n + 1) * 2 * 3); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3))
    const uv = [], idx = []; for (let i = 0; i <= this.n; i++) uv.push(0, i / this.n, 1, i / this.n); for (let i = 0; i < this.n; i++) { const a = i * 2; idx.push(a, a + 1, a + 3, a, a + 3, a + 2) }
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx)
    this.m = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color('#ffb45a') }, uTime: { value: 0 }, uK: { value: 0 } },
      vertexShader: PLAIN_VERT, fragmentShader: LINE_FRAG, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    })
    this.mesh = new THREE.Mesh(g, this.m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 20; this.mesh.visible = false; ctx.scene.add(this.mesh)
  }
  show(from, to, color) {
    const { n, pos } = this, cam = this.ctx.camera, side = new THREE.Vector3(), dir = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), lift = Math.min(0.55, from.distanceTo(to) * 0.13)
    const at = (t, o) => { o.lerpVectors(from, to, t); o.y += Math.sin(t * Math.PI) * lift; return o }
    for (let i = 0; i <= n; i++) { const t = i / n; at(t, a); at(Math.min(1, t + 0.02), b); at(Math.max(0, t - 0.02), dir); dir.subVectors(b, dir).normalize(); side.subVectors(cam.position, a).cross(dir).normalize().multiplyScalar(0.2); pos.set([a.x - side.x, a.y - side.y, a.z - side.z, a.x + side.x, a.y + side.y, a.z + side.z], i * 6) }
    this.mesh.geometry.attributes.position.needsUpdate = true
    this.m.uniforms.uColor.value.set(color); this.mesh.visible = true
  }
  hide() { this.mesh.visible = false; this.m.uniforms.uK.value = 0 }
  update(dt) { if (!this.mesh.visible) return; this.m.uniforms.uTime.value += dt; this.m.uniforms.uK.value = Math.min(1, this.m.uniforms.uK.value + dt * 8) }
}

// Cards seen from behind: the two decks and the fan in the rival's hand.

const X = new THREE.Vector3(1, 0, 0)

/** A deck. Its height shows how many cards are left. */
export class Deck {
  constructor(ctx, material) {
    this.root = new THREE.Group(); ctx.scene.add(this.root); this.cards = []
    // Seven sheets stand for up to twenty cards.
    for (let i = 0; i < 7; i++) { const m = cardMesh(material, material); m.rotation.x = Math.PI / 2; m.rotation.z = Math.sin(i * 9.1) * 0.035; m.position.set(Math.sin(i * 5) * 0.012, 0, Math.cos(i * 7) * 0.012); this.root.add(m); this.cards.push(m) }
    this.left = 0
  }
  place(p) { this.root.position.copy(p.at); this.root.rotation.y = p.turn }
  set(n) { this.left = n; const shown = Math.min(7, Math.ceil(n / 3)); this.cards.forEach((m, i) => { m.visible = i < shown; m.position.y = 0.02 + (i / 7) * n * 0.016 * (7 / Math.max(1, shown)) * (shown / 7) }) }
  top(out) { return out.copy(this.root.position).setY(0.15 + this.left * 0.016) }
}

/** The rival's cards, seen from the back. Only their number is known, here and to the rival's rules. */
export class Fan {
  constructor(ctx, material) { this.ctx = ctx; this.material = material; this.root = new THREE.Group(); ctx.scene.add(this.root); this.cards = []; this.n = 0 }
  place(at) { this.root.position.copy(at); this.root.rotation.set(-0.5, 0.1, 0) }
  set(n) {
    while (this.cards.length < n) { const m = cardMesh(this.material, this.material); m.scale.setScalar(0.72); m.position.set(0, 0.8, -0.4); this.root.add(m); this.ctx.smooth(m); this.cards.push(m) }
    this.n = n
  }
  /** Where a card leaves the fan. */
  tip(out) { return out.copy(this.root.position).add(X.set(0.2, 0.35, 0.2)) }
  update(dt, t) {
    this.cards.forEach((m, i) => {
      m.visible = i < this.n
      if (!m.visible) { m.position.y = 0.8; return }
      const off = i - (this.n - 1) / 2, a = -off * Math.min(0.17, 0.95 / Math.max(1, this.n)), r = 1.9
      m.position.x = damp(m.position.x, -Math.sin(a) * r, 9, dt); m.position.y = damp(m.position.y, (Math.cos(a) - 1) * r + Math.sin(t * 1.1 + i * 0.4) * 0.012, 9, dt); m.position.z = damp(m.position.z, i * 0.022, 9, dt); m.rotation.z = damp(m.rotation.z, a, 9, dt)
    })
  }
}
