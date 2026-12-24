import * as THREE from 'three'
import type { Loop } from '../engine/audio'
import { shared } from '../engine/materials'
import { plain } from '../engine/plain'
import { clamp, toVec, type ColorLike, type Vec3 } from '../engine/math'
import type { Ctx } from '../engine/types'
import { streaks } from './impacts'
import { already, effects, standing, type Standing } from './smoke'
import { soundLoop, sounds, type Place } from './sounds'
import { luck } from './luck'
import { veil } from './veil'

// What goes on while nobody shoots: burning wrecks, smoke on the horizon,
// embers, dust, rain, ash, and the sound of the place.

export interface FireOptions {
  at: Vec3 | THREE.Vector3
  /** Radius of the burning patch in metres: 0.4 a barrel, 1.2 an engine bay, 2 a whole car. */
  size?: number
  /** Black smoke above it. Default 1, 0 for none. */
  smoke?: number
  light?: boolean
  sound?: boolean
  seconds?: number
}
/** A fire with smoke, light, sparks and crackle: wrecks, barrels, rubble. */
export function burning(ctx: Ctx, o: FireOptions): Standing {
  const f = effects(ctx), S = f.sprites, size = o.size ?? 1, thick = o.smoke ?? 1, tall = 0.62 + size * 0.5
  sounds(ctx)
  let flames = 0, bed = 0, soot = 0, spark = 0, seen = 0, left = o.seconds ?? Infinity, sun = 1, volume = 0, loop: Loop | null = null
  const lamp = new THREE.Vector3()
  const puff = (s: Standing, age: number) => {
    const p = S.next(), a = luck() * 6.2832, r = Math.sqrt(luck()) * size * 0.6
    p.x = s.at.x + Math.cos(a) * r; p.z = s.at.z + Math.sin(a) * r; p.y = s.at.y + tall * (0.75 + luck() * 0.4); p.vy = 1.7 + size * 0.35 + luck() * 0.8; p.vx = Math.cos(a) * 0.32; p.vz = Math.sin(a) * 0.32; p.drag = 0.3; p.lift = 0.45; p.wind = 0.75 + luck() * 0.45; p.swirl = 0.35
    p.size = size * (0.36 + luck() * 0.24) + 0.1; p.grow = 5.2; p.rush = 1.35; p.life = (4.2 + size * 1.6) * (0.7 + luck() * 0.6); p.alpha = 0.82 * Math.min(1, 0.45 + thick * 0.45); p.fadeIn = 0.05; p.fadeOut = 0.13; p.heat = age ? 0 : 0.62; p.cool = 0.32; p.shade = sun; p.soft = size * 0.8; p.spin = 0.35; p.ax = Math.cos(a) * r / size * 1.4; p.az = Math.sin(a) * r / size * 1.4; p.ay = 0.1; p.age = age; p.color('#38332e', 0.3); S.put()
  }
  const st = standing(ctx, o.at, (dt, s) => {
    if ((left -= dt) <= 0) { s.stop(); return }
    const d = s.at.distanceTo(f.eye), k = f.share(s.at.x, s.at.y, s.at.z) * s.strength
    if ((seen -= dt) <= 0) {
      seen = 0.2; sun = f.sunAt(s.at.x, s.at.y + tall * 2.5, s.at.z)
      if (o.sound !== false) { const v = d < 38 ? Math.min(1, 5 / (4 + d)) * clamp((38 - d) / 10) * Math.min(1.3, 0.6 + size * 0.35) * s.strength : 0; if (v > 0.02 && !loop) loop = soundLoop(ctx, 'air-fire', v); if (loop && Math.abs(v - volume) > 0.01) loop.volume(v); volume = v }
    }
    if (d > 260) return
    flames += dt * k * (20 + size * 22)
    while (flames > 1) {
      flames--
      const p = S.next('flame'), a = luck() * 6.2832, r = Math.sqrt(luck()) * size, edge = 1 - (r / size) * 0.55
      p.x = s.at.x + Math.cos(a) * r; p.z = s.at.z + Math.sin(a) * r; p.vy = 0.55 + luck() * 0.5; p.vx = -Math.cos(a) * r * 0.3; p.vz = -Math.sin(a) * r * 0.3; p.drag = 0.4; p.wind = 0.25; p.swirl = 0.15
      p.ax = S.wind.x * 0.14 - Math.cos(a) * r * 0.16 + (luck() - 0.5) * 0.24; p.az = S.wind.z * 0.14 - Math.sin(a) * r * 0.16 + (luck() - 0.5) * 0.24; p.ay = 1
      p.size = tall * 0.6 * edge * (0.55 + luck() * 0.8); p.y = s.at.y - p.size * (0.2 + luck() * 0.25); p.grow = 1.35; p.life = 0.42 + luck() * 0.45; p.heat = 0.95 + luck() * 0.45; p.alpha = 1; p.fadeIn = 0.2; p.fadeOut = 0.35; p.soft = 0.16; Object.assign(p, WHITE); S.put()
    }
    // A low bed of burning gas joins the tongues together.
    bed += dt * k * (5 + size * 5)
    while (bed > 1) { bed--; const p = S.next(), a = luck() * 6.2832, r = Math.sqrt(luck()) * size * 0.75; p.x = s.at.x + Math.cos(a) * r; p.z = s.at.z + Math.sin(a) * r; p.y = s.at.y + 0.02; p.vy = 0.8; p.drag = 0.5; p.wind = 0.3; p.size = 0.1 + tall * 0.16; p.grow = 2; p.life = 0.45 + luck() * 0.3; p.heat = 1.25; p.cool = 0.5; p.alpha = 0.5; p.fadeIn = 0.15; p.fadeOut = 0.3; p.soft = 0.12; p.shade = sun; p.color('#2c2723', 0.2); S.put() }
    if (thick > 0) { soot += dt * k * (3.4 + thick * 3.2) / Math.sqrt(size); while (soot > 1) { soot--; puff(s, 0) } }
    spark += dt * k * 7 * size
    while (spark > 1) { spark--; streaks(ctx).add(s.at.x + (luck() - 0.5) * size, s.at.y + tall * 0.6, s.at.z + (luck() - 0.5) * size, S.wind.x + (luck() - 0.5) * 1.2, 1.6 + luck() * 1.8, S.wind.z + (luck() - 0.5) * 1.2, 0.8 + luck() * 1.8, 0.004 + luck() * 0.005, 14, 0.7, -0.5, -1e4) }
    if (o.light !== false) { const t = shared.time.value; lamp.copy(s.at); lamp.y += tall * 0.8; lamp.x += Math.sin(t * 11) * 0.06 * size; f.glow(lamp, '#ffb56c', (16 + size * 20) * s.strength * (0.82 + 0.11 * Math.sin(t * 13.7) + 0.09 * Math.sin(t * 29.3 + 2) + 0.06 * Math.sin(t * 7.1))) }
  }, () => { loop?.stop(); loop = null })
  if (thick > 0) veil(ctx).add({ at: st.at, rate: (3.4 + thick * 3.2) / Math.sqrt(size), running: () => st.running, strength: () => Math.min(1, st.strength), drift: { wide: size * 0.6, up: [tall * 0.75, tall * 1.15], out: [0.32, 0.32], rise: [1.7 + size * 0.35, 2.5 + size * 0.35], drag: 0.3, lift: 0.45, wind: 0.97, size: [size * 0.36 + 0.1, size * 0.6 + 0.1], grow: 5.2, rush: 1.35, life: [(4.2 + size * 1.6) * 0.7, (4.2 + size * 1.6) * 1.3], alpha: 0.82 * Math.min(1, 0.45 + thick * 0.45), fadeOut: 0.13 } })
  if (thick > 0) already(ctx, st, () => { for (let i = 0; i < 26; i++) puff(st, 0.3 + luck() * 4.5) })
  return st
}
const WHITE = { r: 1, g: 1, b: 1 }, UP = new THREE.Vector3(0, 1, 0)

/** Tall smoke far away, the sign that something burns behind the houses. Put it 80 to 300 m out. */
export function smokeColumn(ctx: Ctx, o: { at: Vec3 | THREE.Vector3; height?: number; width?: number; color?: ColorLike; density?: number }): Standing {
  const f = effects(ctx), S = f.sprites, tall = o.height ?? 85, wide = o.width ?? tall * 0.2, life = 46, rise = (tall / life) * 1.25, count = f.ctx.renderer.touch ? 20 : 44
  let due = 0
  const puff = (at: THREE.Vector3, age: number) => {
    const p = S.next(), a = luck() * 6.2832, r = luck() * wide * 0.16
    p.x = at.x + Math.cos(a) * r; p.y = at.y + wide * 0.1; p.z = at.z + Math.sin(a) * r; p.vy = rise * (1.45 + luck() * 0.35); p.vx = Math.cos(a) * rise * 0.16 * luck(); p.vz = Math.sin(a) * rise * 0.16 * luck(); p.lift = rise * 0.05; p.drag = 0.045; p.wind = 0.75 + luck() * 0.5; p.swirl = 0.03
    p.size = wide * (0.17 + luck() * 0.08); p.grow = 5; p.rush = 1.25; p.life = life * (0.8 + luck() * 0.4); p.alpha = 0.72 * (o.density ?? 1); p.fadeIn = 0.03; p.fadeOut = 0.12; p.soft = wide * 0.2; p.spin = 0.03; p.fog = 0.55; p.ax = Math.cos(a) * 0.7; p.az = Math.sin(a) * 0.7; p.ay = 0.1; p.age = age; p.color(o.color ?? '#3b3631', 0.22); S.put()
  }
  const s = standing(ctx, o.at, (dt, me) => { due += (dt * count * me.strength) / life; while (due > 1) { due--; puff(me.at, 0) } })
  const fill = () => { for (let i = 0; i < count; i++) puff(s.at, (i / count) * life * 0.98) }
  if (ctx.run.active) fill(); else already(ctx, s, fill)
  return s
}

/** Glowing specks that drift through the air around the camera. */
export function embers(ctx: Ctx, o: { amount?: number } = {}): Standing {
  const f = effects(ctx); let due = 0
  return standing(ctx, [0, 0, 0], (dt, s) => {
    due += dt * 42 * (o.amount ?? 1) * s.strength
    while (due > 1) { due--; const a = luck() * 6.2832, r = 1.5 + luck() ** 1.5 * 15; const w = f.sprites.wind; streaks(ctx).add(f.eye.x + Math.cos(a) * r, f.eye.y - 1.4 + luck() * 3.2, f.eye.z + Math.sin(a) * r, w.x * 1.4 + (luck() - 0.5), 0.2 + luck() * 0.8, w.z * 1.4 + (luck() - 0.5), 2 + luck() * 3.5, 0.0035 + luck() * 0.0045, 14, 0.15, -0.12, -1e4) }
  })
}

/** Thin veils of dust that the wind pushes along the ground, and specks in the light. */
export function driftDust(ctx: Ctx, o: { amount?: number; color?: ColorLike } = {}): Standing {
  const f = effects(ctx), S = f.sprites, amount = o.amount ?? 1; let due = 0
  const motes = new Falling(ctx, { n: 700, box: [15, 7, 15], fall: [0.16, -0.05, 0.1], size: 0.0022, kind: 2, alpha: 0.42 * Math.min(1.3, amount) })
  const veil = (age: number) => {
    const p = S.next(), a = luck() * 6.2832, r = 7 + luck() * 24, x = f.eye.x + Math.cos(a) * r - S.wind.x * 4, z = f.eye.z + Math.sin(a) * r - S.wind.z * 4, y = f.floorAt(x, f.eye.y + 1, z, 12)
    if (y < -1e3) return
    p.x = x; p.z = z; p.y = y + 0.35; p.floor = y; p.vy = 0.04; p.drag = 0.4; p.wind = 1.7; p.swirl = 0.12; p.size = 1.4 + luck() * 1.8; p.grow = 2.2; p.life = 7 + luck() * 5; p.alpha = 0.13 * Math.min(1.6, amount); p.fadeIn = 0.35; p.fadeOut = 0.45; p.soft = 2.6; p.spin = 0.12; p.shade = f.sunAt(x, y + 1, z); p.ay = 0.3; p.age = age; p.color(o.color ?? '#9b9285'); S.put()
  }
  // It has been blowing for a while.
  const fill = () => { for (let i = 0; i < 24 * amount; i++) veil(1 + luck() * 6) }
  const st = standing(ctx, [0, 0, 0], (dt, s) => { motes.on(s.strength); due += dt * 3 * amount * s.strength; while (due > 1) { due--; veil(0) } }, () => motes.dispose())
  if (ctx.run.active) fill(); else already(ctx, st, fill)
  return st
}

/** Rain: streaks, drops that burst on the ground, haze over it. Nothing falls under a roof. Pairs with realLight 'storm'. */
export function rain(ctx: Ctx, o: { amount?: number; sound?: boolean } = {}): Standing {
  const f = effects(ctx), S = f.sprites, amount = o.amount ?? 1, w = S.wind
  const drops = new Falling(ctx, { n: Math.round(5200 * Math.min(1.6, amount)), box: [26, 15, 26], fall: [w.x * 2.2, -11, w.z * 2.2], size: 0.0019, kind: 0, alpha: 0.42 })
  sounds(ctx)
  let hit = 0, mist = 0, ear = 0, cover = 0, loop: Loop | null = o.sound === false ? null : soundLoop(ctx, 'air-rain', amount)
  return standing(ctx, [0, 0, 0], (dt, s) => {
    drops.on(s.strength)
    if (loop && (ear -= dt) <= 0) { ear = 0.3; const under = ctx.physics.raycast(f.eye, UP, 12) ? 1 : 0; if (under !== cover) { cover = under; loop.volume(amount * s.strength * (under ? 0.4 : 1)); loop.pitch(under ? 0.72 : 1) } }
    hit += dt * 560 * amount * s.strength * (ctx.renderer.quality === 2 ? 1 : 0.4)
    while (hit > 1) {
      hit--
      const a = luck() * 6.2832, r = 0.7 + luck() ** 0.8 * 8, x = f.eye.x + Math.cos(a) * r, z = f.eye.z + Math.sin(a) * r, y = drops.top(x, z)
      if (y < -1e3 || y > f.eye.y + 3) continue
      const p = S.next('water'); p.x = x; p.y = y; p.z = z; p.ay = 1; p.size = 0.018 + luck() ** 2 * 0.04; p.grow = 1.7; p.rush = 2; p.life = 0.12 + luck() * 0.1; p.alpha = 1; p.fadeIn = 0.05; p.fadeOut = 0.3; p.wind = p.swirl = 0; p.soft = 0.02; p.color('#c6ced2'); S.put()
    }
    mist += dt * 1.6 * amount * s.strength
    while (mist > 1) { mist--; const a = luck() * 6.2832, r = 5 + luck() * 16, x = f.eye.x + Math.cos(a) * r, z = f.eye.z + Math.sin(a) * r, y = f.floorAt(x, f.eye.y, z, 10); if (y < -1e3) continue; const p = S.next(); p.x = x; p.y = y + 0.1; p.z = z; p.floor = y; p.size = 1.2; p.grow = 1.7; p.life = 3.4; p.alpha = 0.13; p.fadeIn = 0.35; p.fadeOut = 0.4; p.wind = 1.4; p.soft = 0.9; p.ay = 0.4; p.color('#a9b1b5'); S.put() }
  }, () => { drops.dispose(); loop?.stop(); loop = null })
}

/** Grey flakes of ash sailing down, after a big fire. */
export function ash(ctx: Ctx, o: { amount?: number } = {}): Standing {
  const w = effects(ctx).sprites.wind, flakes = new Falling(ctx, { n: Math.round(1500 * (o.amount ?? 1)), box: [24, 11, 24], fall: [w.x * 0.45, -0.42, w.z * 0.45], size: 0.011, kind: 1, alpha: 0.95 })
  return standing(ctx, [0, 0, 0], (_, s) => flakes.on(s.strength), () => flakes.dispose())
}

const FALL_VERT = /* glsl */ `
attribute vec4 seed; uniform vec3 uCam, uFall, uBox; uniform float uTime, uSize, uKind; uniform sampler2D tRoof; uniform float uSpan;
varying vec2 vP; varying float vA; varying float vS;
void main(){
  vec3 vel = uFall * (.75 + .5 * seed.w), sway = uKind < .5 ? vec3(0.) : vec3(sin(uTime * .9 + seed.x * 40.), .3 * sin(uTime * 1.7 + seed.y * 30.), cos(uTime * .8 + seed.z * 40.)) * (uKind < 1.5 ? .45 : .2);
  // Half of them stay close, where they can be seen one by one.
  vec3 box = seed.w * 2. - floor(seed.w * 2.) < .5 ? uBox * .45 : uBox, p = mod(seed.xyz * box + vel * uTime + sway - uCam, box) - box * .5 + uCam;
  vec4 mv = viewMatrix * vec4(p, 1.); float size = uSize * (.55 + .9 * seed.w), z = -mv.z, thin = 1.; vec2 q = position.xy;
  // Thinner than a pixel would flicker, so it gets wider and fainter instead.
  float px = z * .0011; if (size < px) { thin = size / px; size = px; }
  if (uKind < .5) { vec3 dir = normalize((viewMatrix * vec4(vel, 0.)).xyz), side = normalize(cross(dir, mv.xyz)); mv.xyz += side * q.x * size + dir * q.y * .09 * (.6 + .8 * seed.w); }
  else { float a = uTime * (1. + seed.w * 3.) * (uKind < 1.5 ? 1. : 0.) + seed.x * 50., flip = uKind < 1.5 ? .35 + .65 * abs(sin(a * .7 + seed.y * 9.)) : 1.; mv.xy += mat2(cos(a), sin(a), -sin(a), cos(a)) * vec2(q.x, q.y * flip) * size; }
  float d = length(p - uCam), roof = texture2D(tRoof, p.xz / uSpan).r;
  vP = q; vS = seed.x; vA = thin * smoothstep(box.x * .5, box.x * .32, d) * smoothstep(.35, 1.4, d) * step(roof - .05, p.y);
  gl_Position = projectionMatrix * mv;
}`
const FALL_FRAG = /* glsl */ `
uniform vec3 uColor; uniform float uAlpha, uKind; varying vec2 vP; varying float vA; varying float vS;
void main(){
  float a, r = length(vP);
  if (uKind < .5) a = (1. - vP.x * vP.x) * (1. - vP.y * vP.y);
  else if (uKind < 1.5) { float k = atan(vP.y, vP.x); a = 1. - smoothstep(.42, .62, r + .13 * sin(k * 2. + vS * 30.) + .1 * sin(k * 5. + vS * 70.) + .07 * sin(k * 9. + vS * 110.) - .1 * vP.x); }
  else { a = 1. - r; a = max(a, 0.) * 1.4; }
  a *= vA * uAlpha; if (a < .004) discard;
  gl_FragColor = vec4(uColor * (uKind > .5 && uKind < 1.5 ? .45 + .6 * fract(vS * 77.) : 1.), a);
}`
const CELLS = 24, SPAN = 36
interface FallOptions { n: number; box: Vec3; fall: Vec3; size: number; /** 0 rain, 1 ash, 2 dust. */ kind: number; alpha: number }
/** Many small things that fall around the camera. The graphics card moves them; a small height map keeps them out of buildings. */
class Falling {
  private mesh: THREE.Mesh; private u: Record<string, THREE.IUniform>; private map: THREE.DataTexture; private keys = new Int32Array(CELLS * CELLS).fill(-1e9); private at = 0; private off: () => void; private left = 0; private warm = 4
  constructor(private ctx: Ctx, private o: FallOptions) {
    const f = effects(ctx), g = new THREE.InstancedBufferGeometry(), n = plain.on ? o.n >> 3 : ctx.renderer.touch ? o.n >> 1 : o.n, seeds = new Float32Array(n * 4).map(() => luck())
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4)); g.instanceCount = n
    this.map = new THREE.DataTexture(new Float32Array(CELLS * CELLS).fill(-1e4), CELLS, CELLS, THREE.RedFormat, THREE.FloatType); this.map.wrapS = this.map.wrapT = THREE.RepeatWrapping; this.map.needsUpdate = true
    this.u = { uCam: { value: new THREE.Vector3() }, uFall: { value: new THREE.Vector3(...o.fall) }, uBox: { value: new THREE.Vector3(...o.box) }, uTime: shared.time, uSize: { value: o.size }, uKind: { value: o.kind }, uColor: { value: new THREE.Color() }, uAlpha: { value: o.alpha }, tRoof: { value: this.map }, uSpan: { value: SPAN } }
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: FALL_VERT, fragmentShader: FALL_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor })); this.mesh.frustumCulled = false; this.mesh.renderOrder = 8; f.add(this.mesh)
    this.off = f.tick((dt) => {
      this.mesh.visible = this.left > 0 || --this.warm > 0; this.left -= dt
      this.u.uCam!.value.copy(f.eye)
      const L = f.light, c = this.u.uColor!.value as THREE.Color
      if (o.kind === 0) c.copy(L.sky).multiplyScalar(1.5).add(C.copy(L.sun).multiplyScalar(0.25)); else if (o.kind === 1) { c.copy(L.sky).add(C.copy(L.sun).multiplyScalar(0.3)).multiplyScalar(0.34); c.lerp(C.setScalar(c.r * 0.3 + c.g * 0.6 + c.b * 0.1), 0.65) } else c.copy(L.sun).multiplyScalar(0.8).add(C.copy(L.sky).multiplyScalar(0.5))
      const D = this.map.image.data as Float32Array
      for (let i = 0; i < 26; i++) {
        const k = (this.at = (this.at + 1) % (CELLS * CELLS)), S = SPAN / CELLS, wrap = (cell: number, eye: number) => { const mid = Math.floor(eye / S); return mid + ((((cell - mid) % CELLS) + CELLS + CELLS / 2) % CELLS) - CELLS / 2 }
        const cx = wrap(k % CELLS, f.eye.x), cz = wrap((k / CELLS) | 0, f.eye.z), y = ctx.physics.groundAt((cx + 0.5) * S, (cz + 0.5) * S)
        this.keys[k] = cx * 8192 + cz; D[k] = Number.isFinite(y) ? y : -1e4
      }
      this.map.needsUpdate = true
    })
  }
  on(strength: number) { this.left = 0.2; this.u.uAlpha!.value = this.o.alpha * strength }
  /** Height of whatever is on top at a place near the camera. */
  top(x: number, z: number) { const y = this.ctx.physics.groundAt(x, z); return Number.isFinite(y) ? y : -1e4 }
  dispose() { this.off(); this.mesh.removeFromParent(); this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); this.map.dispose() }
}
const C = new THREE.Color()

export interface AirOptions { wind?: number; /** Gunfire and thuds from far away. */ battle?: number; city?: number; birds?: number; /** A voice on the radio, without words. */ radio?: number; /** Keep one kind of echo for shots. */ place?: Place }
/** The sound of a place, in layers from 0 to 1. Call set() to change it while playing. */
export function air(ctx: Ctx, o: AirOptions = { wind: 0.6 }) {
  sounds(ctx, o.place ? { place: o.place } : {})
  const on = new Map<string, Loop>()
  const me = {
    set(p: AirOptions) { for (const k of ['wind', 'battle', 'city', 'birds', 'radio'] as const) { const v = p[k]; if (v === undefined) continue; const l = on.get(k); if (l) l.volume(v); else if (v > 0) on.set(k, soundLoop(ctx, `air-${k}`, v)) } return me },
    stop() { for (const l of on.values()) l.stop(); on.clear() },
  }
  me.set(o)
  if (ctx.run.active) ctx.run.own(me)
  return me
}
