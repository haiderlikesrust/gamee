import { clamp, effects, Rng, smooth, sparks, THREE } from '@ploot/engine'
import { CAR } from './tune.js'

// What the tyres, the pipes and the rails do to the air and the road: smoke, dust, black marks, flames and sparks.
// All of it starts where the car is drawn. How much comes from what each tyre is asked for, never from a clock.

const V3 = () => new THREE.Vector3(), W = V3(), D = V3(), E = V3(), AT = V3(), UP = V3()
const step = (a, b, x) => smooth(clamp((x - a) / (b - a)))
// Chance of its own, because Math.random() belongs to the run: our server plays it again without any smoke.
const own = new Rng(1), r = () => own.next()
/** 0 to 1: how hard a car pushes off from standing. The back tyres work at the edge of their grip then, with or without help: they smoke a little, draw thin lines and chirp. */
export const kick = (craft) => (craft.enabled && craft.gear === 1 && craft.speed > 0.05 ? step(0.35, 0.9, craft.throttle) * (1 - step(1.6, 7, craft.speed)) * (craft.launch > 0 ? 1 : 0.8) : 0)

export function createEffects(ctx, scene, cars) {
  const fx = effects(ctx, { wind: [0.9, 0, 0.5], lamps: 0 }), S = fx.sprites, marks = new Marks(ctx)
  /** For each car: where its wheels stood a picture ago, what is still owed, and how hot its pipes are. */
  let list = []
  const fresh = (c) => ({ c, last: [V3(), V3(), V3(), V3()], first: true, owed: [0, 0, 0, 0], dust: [0, 0, 0, 0], pop: 0, hot: 0, gas: 0, flame: [0, 0], next: 0, sun: 1 })
  const light = (s, x, y, z) => scene.sunny(x, y, z) * (scene.course.dim(s) < 0.5 ? 0.1 : 1)

  const api = {
    /** heard(c, power): a crackle of this car, for the sound. */ onPop: null,
    begin() { list = cars.on.map(fresh); marks.clear(); fx.sync() },
    /** Off the road and back on it: nothing is drawn between the two places. */
    cut(craft) { for (const k of list) if (k.c.craft === craft) k.first = true },
    /** Metal on metal. at: where, away: out of the wall or the other car. */
    knock(at, nx, nz, strength, craft) {
      const v = craft.velocity, n = Math.min(26, (strength * 2.2 + Math.hypot(v.x, v.z) * 0.12) * fx.share(at.x, at.y, at.z)); if (n < 1) return
      AT.set(at.x, at.y - 0.05 + r() * 0.12, at.z); D.set(v.x * 0.035 + nx * 0.35, 0.35, v.z * 0.035 + nz * 0.35); sparks(ctx, AT, D, n, 0.75 + Math.min(0.6, strength * 0.06))
      if (strength > 3) { const s = S.next('smoke'); s.x = at.x; s.y = at.y; s.z = at.z; s.vx = v.x * 0.3 + nx; s.vz = v.z * 0.3 + nz; s.vy = 0.5; s.size = 0.3; s.grow = 4; s.life = 1.1; s.alpha = 0.22; s.color('#9d9488'); s.shade = light(craft.spot.s, at.x, at.y, at.z); S.put() }
    },
    /** Once a picture. eye: the camera. */
    frame(dt, eye) {
      if (dt <= 0) return
      for (const k of list) {
        const { c } = k, craft = c.craft; if (!craft) continue; const far = c.far; if (far > 170) { k.first = true; continue }
        const o = craft.model.object, v = craft.velocity, share = fx.share(o.position.x, o.position.y, o.position.z), fast = Math.hypot(v.x, v.z), sun = far < 90 ? light(craft.spot.s, o.position.x, o.position.y, o.position.z) : 1, dark = craft.spot.s > 0 && scene.course.dim(craft.spot.s) < 0.5, off = kick(craft); k.sun = k.first ? sun : k.sun + (sun - k.sun) * (1 - Math.exp(-dt * 5))
        // Turning round on the spot, the cloud would stand between the player and his own car.
        const thin = c.own ? 0.4 + 0.6 * step(7, 20, fast) : 1
        for (let i = 0; i < 4; i++) {
          const e = i >> 1, w = craft.wheels[i], held = craft.loads[i] > 200
          // The foot of the tyre on the road under the drawn car.
          W.set((i & 1 ? -1 : 1) * CAR.tracks[e], -CAR.high + (craft.travel?.[i] > -0.2 ? 0 : 0), CAR.axles[e]).applyQuaternion(o.quaternion).add(o.position)
          const before = k.last[i], way = k.first ? 0 : before.distanceTo(W), spin = Math.abs((craft.treads?.[i] ?? fast) - (craft.ground?.[i] ?? fast)), rub = craft.skid[i], loose = w.ground === 2 || w.ground === 3
          const moving = step(0.8, 6, fast + spin), push = i > 1 && held && !loose ? off : 0, slide = Math.max(held && !loose ? (craft.smoke?.[i] ?? step(1.4, 2.6, rub)) * moving : 0, push * 0.4)
          marks.lay(c, i, W, e ? 0.165 : 0.13, !k.first && held && !loose && far < 120 ? Math.max(Math.max(craft.smoke?.[i] ?? 0, step(1.25, 2.4, rub) * 0.4) * step(0.6, 4, fast + spin), push * 0.45) : 0)
          if (slide > 0.02) {
            k.owed[i] += dt * share * slide * (e ? 34 : 24) * (0.5 + Math.min(1, (fast + spin) / 22) + push) * thin
            while (k.owed[i] >= 1) { k.owed[i]--; const t = r(); AT.lerpVectors(W, before, k.first ? 0 : t); smoke(AT, v, slide, spin + push * 4, k.sun, dark, o.quaternion, i, push, thin) }
          }
          if (loose && held && fast > 3) {
            k.dust[i] += dt * share * Math.min(1, fast / 18) * (w.ground === 2 ? 30 : 15)
            while (k.dust[i] >= 1) { k.dust[i]--; AT.lerpVectors(W, before, k.first ? 0 : r()); dust(AT, v, w.ground === 2, Math.min(1, fast / 26), sun) }
          }
          before.copy(W)
        }
        flames(k, craft, dt, far); k.first = false
      }
      marks.show()
    },
  }

  function smoke(p, v, power, spin, sun, dark, q, i, push = 0, thin = 1) {
    const s = S.next('smoke'), a = r() * 6.283, back = Math.min(5, spin * 0.35)
    E.set((i & 1 ? -1 : 1) * 0.5, 0, -back).applyQuaternion(q)
    s.x = p.x + (r() - 0.5) * 0.2; s.y = p.y + 0.06 + r() * 0.1; s.z = p.z + (r() - 0.5) * 0.2
    s.vx = v.x * 0.28 + E.x + Math.cos(a) * 0.6; s.vz = v.z * 0.28 + E.z + Math.sin(a) * 0.6; s.vy = 0.35 + r() * 0.75
    s.size = 0.2 + r() * 0.16; s.grow = (6.5 + r() * 3.5) * (1 - 0.35 * push); s.rush = 1.9; s.life = (1.1 + r() * 1.5) * (1 - 0.45 * push); s.alpha = (0.1 + 0.22 * power) * (0.7 + r() * 0.5) * thin; s.fadeIn = 0.05; s.fadeOut = 0.22; s.drag = 1.7; s.lift = 0.22; s.wind = 0.9; s.swirl = 0.3; s.floor = p.y + 0.05; s.shade = dark ? 0.1 : sun; s.soft = 0.4; s.spin = 0.5; s.color('#dfe6f2', 0.05); S.put()
  }
  function dust(p, v, gravel, power, sun) {
    const s = S.next('smoke'), a = r() * 6.283
    s.x = p.x; s.y = p.y + 0.08; s.z = p.z; s.vx = v.x * 0.2 + Math.cos(a) * 0.9; s.vz = v.z * 0.2 + Math.sin(a) * 0.9; s.vy = 0.6 + r() * 1.1; s.size = 0.24 + r() * 0.2; s.grow = 6 + r() * 4; s.rush = 1.7; s.life = 1.3 + r() * 1.6; s.alpha = (gravel ? 0.24 : 0.12) * (0.5 + power * 0.5); s.fadeOut = 0.2; s.drag = 1.5; s.lift = 0.1; s.wind = 0.9; s.floor = p.y; s.shade = sun * 0.6; s.color(gravel ? '#a29a8c' : '#8f8872', 0.1); S.put()
    if (r() < (gravel ? 0.4 : 0.25)) { const d = S.next('dirt'); d.x = p.x; d.y = p.y; d.z = p.z; d.vx = v.x * 0.3 + (r() - 0.5) * 2; d.vz = v.z * 0.3 + (r() - 0.5) * 2; d.vy = 0.8 + r() * 1.6; d.ay = 1; d.size = 0.1 + 0.12 * r(); d.grow = 1.6; d.life = 0.35 + r() * 0.25; d.alpha = 0.55; d.drag = 1; d.lift = -6; d.floor = p.y; d.shade = sun * 0.4; d.color(gravel ? '#6a645a' : '#64593f', 0.15); S.put() }
  }
  /** The throttle closes at high revs: what is left burns in the pipes, in bunches. */
  function flames(k, craft, dt, far) {
    const { c } = k, gas = craft.throttle, revs = craft.rpm; k.hot = gas > 0.5 ? Math.min(1, k.hot + dt * 2.2 * revs) : Math.max(0, k.hot - dt * 0.9); k.next -= dt
    if (gas < 0.15 && revs > 0.5 && k.hot > 0.3 && k.next <= 0) { k.pop = 0.5 + 0.5 * r(); k.next = 0.09 + 0.34 * r() ** 1.5; if (r() < 0.6) k.flame[(r() * 2) | 0] = 0.075; else k.flame[0] = k.flame[1] = 0.085; if (r() < 0.45 || k.gas > 0.5) api.onPop?.(c, k.pop) }
    k.gas = gas
    for (const i of [0, 1]) {
      if (k.flame[i] <= 0) continue; k.flame[i] -= dt; if (far > 70) continue
      cars.point(c, i ? 'exhaust right' : 'exhaust left', AT); cars.nose(c, D).negate(); const v = craft.velocity
      const s = S.next('flame'); s.x = AT.x + D.x * 0.1; s.y = AT.y; s.z = AT.z + D.z * 0.1; s.vx = v.x + D.x * 2.2; s.vy = v.y; s.vz = v.z + D.z * 2.2; s.ax = D.x; s.ay = D.y + 0.05; s.az = D.z; s.size = 0.13 + 0.12 * k.pop * r(); s.grow = 1.5; s.life = 0.05 + r() * 0.03; s.alpha = 0.95; s.fadeIn = 0.01; s.fadeOut = 0.3; s.drag = 0; s.wind = 0; s.swirl = 0; s.heat = 1; s.color(r() < 0.35 ? '#8fb4ff' : '#ffb566', 0.1); S.put()
      if (c.own && r() < 0.3) fx.flash(AT, '#ff9a4a', 5, 0.08)
    }
  }
  /** Between two gears it spits once. */
  api.shift = (craft, up) => { const k = list.find((q) => q.c.craft === craft); if (!k || !up || craft.rpm < 0.7) return; k.pop = 0.8; k.flame[0] = 0.06; if (r() < 0.6) k.flame[1] = 0.06 }
  return api
}

/** Rubber on the road: one ribbon for all tyres. The oldest marks make room for new ones. */
class Marks {
  constructor(ctx) {
    this.n = ctx.renderer.touch ? 1400 : 4200; this.next = 0; this.open = new Map(); this.low = 1e9; this.high = -1; this.full = false
    const g = (this.g = new THREE.BufferGeometry()), idx = new Uint32Array(this.n * 6); for (let i = 0; i < this.n; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3], i * 6)
    this.p = new THREE.BufferAttribute(new Float32Array(this.n * 12), 3).setUsage(THREE.DynamicDrawUsage); this.m = new THREE.BufferAttribute(new Float32Array(this.n * 12), 3).setUsage(THREE.DynamicDrawUsage)
    g.setAttribute('position', this.p); g.setAttribute('aMark', this.m); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.setDrawRange(0, 0)
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      vertexShader: 'attribute vec3 aMark; varying vec3 vMark; void main(){ vMark = aMark; vec4 v = viewMatrix * vec4(position, 1.); v.xyz *= 1. - .02 / max(1., length(v.xyz)); gl_Position = projectionMatrix * v; }',
      fragmentShader: `varying vec3 vMark; float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); } float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1., 0.)), f.x), mix(h(i + vec2(0., 1.)), h(i + 1.), f.x), f.y); }
        void main(){ float x = abs(vMark.x), rib = .72 + .28 * smoothstep(.2, .5, n(vec2(vMark.x * 9., vMark.y * .35))), torn = .7 + .3 * n(vec2(vMark.x * 14., vMark.y * 6.)); float a = vMark.z * smoothstep(1., .82, x) * mix(.8, 1., smoothstep(.2, .85, x)) * rib * torn; gl_FragColor = vec4(0., 0., 0., clamp(a, 0., .8)); }`,
    }))
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 3; this.mesh.userData.noBounce = true; this.mesh.name = 'marks'; this.mesh.visible = false; ctx.scene.add(this.mesh)
  }
  clear() { this.next = 0; this.full = false; this.open.clear(); this.g.setDrawRange(0, 0); this.mesh.visible = false }
  /** power 0 ends the mark of this tyre. */
  lay(car, i, at, wide, power) {
    let own = this.open.get(car); if (!own) this.open.set(car, (own = [0, 1, 2, 3].map(() => ({ on: false, at: V3(), way: V3(), far: 0, a: 0, l: V3(), r: V3() }))))
    const k = own[i]; power = Math.max(power, k.a * 0.6 - 0.02); if (power < 0.02) { k.on = false; k.a = 0; k.at.copy(at); return }
    D.subVectors(at, k.at); const long = D.length(); if (!k.on) { k.on = true; k.a = 0; k.at.copy(at); k.way.set(0, 0, 0); k.fresh = true; return } if (long < 0.09) return
    if (long > 6) { k.at.copy(at); k.fresh = true; return }
    k.way.copy(D).multiplyScalar(1 / long); UP.set(k.way.z, 0, -k.way.x).normalize().multiplyScalar(wide)
    if (k.fresh) { k.l.copy(k.at).sub(UP); k.r.copy(k.at).add(UP); k.fresh = false }
    const q = this.next * 12, p = this.p.array, m = this.m.array, lx = at.x - UP.x, lz = at.z - UP.z, rx = at.x + UP.x, rz = at.z + UP.z, y = at.y + 0.006, a = power * 0.72
    p.set([k.l.x, k.l.y + 0.006, k.l.z, k.r.x, k.r.y + 0.006, k.r.z, lx, y, lz, rx, y, rz], q); m.set([-1, k.far, k.a, 1, k.far, k.a, -1, k.far + long, a, 1, k.far + long, a], q)
    this.low = Math.min(this.low, this.next); this.high = Math.max(this.high, this.next); this.next++; if (this.next === this.n) { this.next = 0; this.full = true }
    k.l.set(lx, at.y, lz); k.r.set(rx, at.y, rz); k.far += long; k.a = a; k.at.copy(at)
  }
  show() {
    if (this.high < 0) return
    for (const b of [this.p, this.m]) { b.clearUpdateRanges(); b.addUpdateRange(this.low * 12, (this.high - this.low + 1) * 12); b.needsUpdate = true }
    this.low = 1e9; this.high = -1; this.g.setDrawRange(0, (this.full ? this.n : this.next) * 6); this.mesh.visible = true
  }
}
