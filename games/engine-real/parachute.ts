import * as THREE from 'three'
import type { Character } from '../engine/character'
import { clamp, damp, lerp, smooth, toColor, type ColorLike } from '../engine/math'
import type { FirstPerson, Player } from '../engine/players'
import type { SeatX } from '../engine/room'
import type { Ctx } from '../engine/types'
import { RealBody } from './soldier'
import { soundLoop, sound } from './sounds'
import { surface } from './surface'

// Coming down on a wide land: an aircraft that crosses it, the jump, the fall, the canopy and the landing.
// jump() takes the controls of a first-person player for as long as he is in the air and shows him from behind.
// Computers fall by the same numbers with glide(). Whoever watches needs no message for any of it: a body that
// comes down slowly and has no ground under its feet hangs under a canopy.

export interface FlightOptions {
  /** Where the aircraft comes from and where it leaves, [x, z]. */ from: readonly [number, number]; to: readonly [number, number]
  /** Metres above zero. Default 150. */ height?: number
  /** Metres a second. Default 46. */ speed?: number
  /** Match clock at which it is at `from`. Default 0. */ at?: number
  /** Colour of its bands. Default the accent of the theme. */ color?: ColorLike
}
/** Metres above the ground at which a canopy opens by itself. */
export const OPENS = 58
/** Whoever is higher than this over what is below him has come from the aircraft. No roof and no cliff is so high. */
const AGAIN = 40

/** An aircraft with everybody on board. Where it is follows from the clock alone, so it is the same on every screen. */
export class Flight {
  readonly object: THREE.Group; readonly seconds: number; readonly turn: number
  private readonly props: THREE.Object3D[] = []; private readonly d: THREE.Vector3; private readonly start: THREE.Vector3; private readonly begin: number
  private hum: ReturnType<typeof soundLoop> | null = null
  constructor(private readonly ctx: Ctx, readonly o: FlightOptions) {
    const h = o.height ?? 150, speed = o.speed ?? 46
    this.start = new THREE.Vector3(o.from[0], h, o.from[1]); this.d = new THREE.Vector3(o.to[0] - o.from[0], 0, o.to[1] - o.from[1])
    const l = this.d.length(); this.d.multiplyScalar(speed / l); this.seconds = l / speed; this.turn = Math.atan2(this.d.x, this.d.z); this.begin = o.at ?? 0
    this.object = transport(this.props, o.color ?? ctx.theme.accent); this.object.rotation.y = this.turn; this.object.visible = false; ctx.scene.add(this.object)
    this.hum = soundLoop(ctx, 'air-wind', 0)
    ctx.run.own({ dispose: () => { this.object.removeFromParent(); this.hum?.stop() } })
  }
  get velocity(): Readonly<THREE.Vector3> { return this.d }
  /** Seconds since it came over the first point. */
  get time() { return this.ctx.time.now - this.begin }
  /** It is still over the land and people can leave it. */
  get open() { return this.time < this.seconds }
  at(out: THREE.Vector3, time = this.time) { return out.copy(this.start).addScaledVector(this.d, time) }
  /** Every update. */
  update(dt: number) {
    const o = this.object, t = this.time
    o.visible = t < this.seconds + 9
    if (!o.visible) { this.hum?.volume(0); return }
    this.at(o.position); o.position.y += Math.sin(t * 0.9) * 0.4 + Math.max(0, t - this.seconds) ** 2 * 0.6; o.rotation.z = Math.sin(t * 0.6) * 0.025
    for (const p of this.props) p.rotation.z += dt * 34
    const d = o.position.distanceTo(this.ctx.camera.position); this.hum?.volume(clamp(1.6 - d / 130, 0, 1.4)); this.hum?.pitch(0.55)
  }
}
export const flight = (ctx: Ctx, o: FlightOptions) => new Flight(ctx, o)
/** Call it in setup. An aircraft that nobody sees stays in the level, so its shaders are built while the game loads and not in the first second of a match. */
export function prepareFlight(ctx: Ctx) { const o = transport([], ctx.theme.accent); o.visible = false; ctx.scene.add(o) }

/** One shape from corners, with a brightness of its own for each of them. */
function shell(at: number[], idx: number[], tone?: number[]) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(at.flatMap((_, i) => (i % 3 ? [] : [at[i]! * 0.3 + at[i + 1]! * 0.3, at[i + 2]! * 0.3])), 2)); if (tone) g.setAttribute('color', new THREE.Float32BufferAttribute(tone, 3)); g.setIndex(idx); g.computeVertexNormals(); return g }
/** Many small shapes as one, so that all of them are drawn at once. */
function one(parts: THREE.BufferGeometry[]) {
  const at: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = []
  for (const p of parts) { const n = at.length / 3; at.push(...p.attributes.position!.array); nor.push(...p.attributes.normal!.array); uv.push(...p.attributes.uv!.array); for (const i of p.index!.array) idx.push(n + i); p.dispose() }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); return g
}
/** Height of the hull of the aircraft along its length: it rises to the tail like that of every aircraft with a ramp. */
const rise = (z: number) => (z < -3 ? ((-3 - z) / 10.6) ** 1.5 * 1.75 : 0)

/** A four-engined transport, 28 m long, nose to +Z. Painted above, pale below, with a band in the colour of the game. */
function transport(props: THREE.Object3D[], accent: THREE.ColorRepresentation): THREE.Group {
  const g = new THREE.Group(), skin = surface('metal-painted', { tint: '#ffffff', wear: 0.12, dirt: 0.3, space: 'object', vertexColors: true, doubleSided: true }), band = surface('metal-painted', { tint: accent, wear: 0.2, dirt: 0.25, space: 'object', doubleSided: true }), dark = new THREE.MeshStandardMaterial({ color: '#1c2023', roughness: 0.45 }), glass = new THREE.MeshStandardMaterial({ color: '#0e1518', roughness: 0.12, metalness: 0.6 })
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, to: THREE.Object3D = g, order = 0) => { const s = new THREE.Mesh(geo, m); s.position.set(x, y, z); s.castShadow = !order; s.renderOrder = order; to.add(s); return s }
  const TOP = [0.105, 0.13, 0.135], LOW = [0.34, 0.37, 0.385]
  // The hull: rings of a rounded box, wide in the middle, flat at the ramp.
  const hull = (sections: readonly (readonly number[])[], from = 0, to = Math.PI * 2, out = 0, seg = 36) => {
    const at: number[] = [], idx: number[] = [], tone: number[] = []
    sections.forEach(([z, r, w = 1], j) => { for (let i = 0; i <= seg; i++) { const a = from + ((to - from) * i) / seg, k = r! + out, x = Math.sin(a) * k * w, y = Math.cos(a) * k * (Math.cos(a) < 0 ? 0.94 : 1); at.push(x, y + rise(z!), z!); tone.push(...(Math.cos(a) > -0.18 ? TOP : LOW)); if (j && i) { const c = j * (seg + 1) + i, p = c - seg - 1; idx.push(p - 1, c - 1, p, p, c - 1, c) } } })
    return shell(at, idx, tone)
  }
  const RINGS = [[13.9, 0.02], [13.75, 0.42], [13.3, 0.86], [12.5, 1.28], [11.4, 1.64], [10, 1.92], [8.2, 2.08], [6, 2.12], [2, 2.12], [-3, 2.12], [-5.5, 1.98, 1.02], [-8, 1.64, 1.05], [-10.4, 1.16, 1.05], [-12.4, 0.66, 1], [-13.7, 0.26, 1], [-13.9, 0.02]] as const
  add(hull(RINGS), skin)
  add(hull([[7.4, 2.12], [6.1, 2.12]], 0, Math.PI * 2, 0.015), band); add(hull([[5.6, 2.12], [5.25, 2.12]], 0, Math.PI * 2, 0.015), band)
  // The windows of the cockpit, small round ones along the side, the door people leave through.
  add(hull([[12.9, 1.09], [12.5, 1.28], [11.4, 1.64], [11.1, 1.7]], -1.12, 1.12, 0.045, 14), glass)
  for (const a of [-1.12, -0.66, -0.22, 0.22, 0.66, 1.12]) add(hull([[12.92, 1.08], [12.5, 1.28], [11.4, 1.64], [11.05, 1.71]], a - 0.03, a + 0.03, 0.075, 1), skin)
  add(one([1, -1].flatMap((k) => [0, 1, 2, 3, 4, 5, 6].map((i) => new THREE.CylinderGeometry(0.17, 0.17, 0.06, 12).rotateZ(Math.PI / 2).translate(k * 2.06, 0.42, 4.4 - i * 1.5 - (i > 2 ? 1.6 : 0))))), glass)
  for (const k of [1, -1]) { add(hull([[-3, 2.12, 1.003], [-3.9, 2.07, 1.01]], k > 0 ? 1.15 : -2.1, k > 0 ? 2.1 : -1.15, 0.05, 8), dark) }
  /** A wing with a round front and a sharp back: chord and thickness at the root and at the tip, and how far the tip lies back and up. */
  const wing = (span: number, root: number, tip: number, thick: number, back: number, up: number, flat = true) => {
    const at: number[] = [], idx: number[] = [], tone: number[] = [], N = 10, S = 7
    for (let j = 0; j <= S; j++) { const t = j / S, end = j === S ? 0.55 : 1, c = lerp(root, tip, t) * (j === S ? 0.86 : 1), h = thick * c * end; for (let i = 0; i <= N * 2; i++) { const u = Math.abs(i - N) / N, v = (1 - Math.cos(u * Math.PI)) / 2, y = 5 * h * (0.2969 * Math.sqrt(v) - 0.126 * v - 0.3516 * v * v + 0.2843 * v ** 3 - 0.1036 * v ** 4) * (i < N ? 1 : -0.7), x = t * span, z = c * 0.35 - v * c - back * t; if (flat) at.push(x, y + up * t, z); else at.push(y, x, z); tone.push(...(flat && i >= N ? LOW : TOP)); if (j && i) { const a = j * (N * 2 + 1) + i, p = a - N * 2 - 1; idx.push(p - 1, p, a - 1, p, a, a - 1) } } }
    return shell(at, idx, tone)
  }
  const stripe = (x0: number, x1: number, z: number, long: number, y: number, k: number) => add(new THREE.BoxGeometry(Math.abs(x1 - x0), 0.03, long), dark, (k * (x0 + x1)) / 2, y, z)
  for (const k of [1, -1]) {
    const w = add(wing(18.6, 4.5, 2, 0.15, 0.5, 0.5), skin, k * 0.4, 1.9, 1.9); w.scale.x = k
    const t = add(wing(7, 3, 1.5, 0.11, 0.9, 0.25), skin, k * 0.2, rise(-11.8) + 0.35, -11.4); t.scale.x = k
    add(wing(2.1, 2.42, 2.1, 0.17, 0.06, 0.06), band, k * 16.2, 2.325, 1.46).scale.x = k
    // Gaps of the flaps, and the walk-way over the root.
    stripe(3, 9, 0.12, 0.05, 2.17, k); stripe(9.6, 16, 0.1, 0.05, 2.28, k)
    for (const x of [5.1, 10.3]) {
      const y = 1.82 + (x / 18.6) * 0.5
      const n = add(new THREE.LatheGeometry([[0, -2.6], [0.24, -2.45], [0.5, -1.2], [0.66, 0.4], [0.68, 1.7], [0.52, 2.55], [0.34, 2.72]].map(([r, z]) => new THREE.Vector2(r!, z!)).reverse(), 18).rotateX(Math.PI / 2), dark, k * x, y - 0.12, 3.05); n.scale.y = 1.12
      add(new THREE.CylinderGeometry(0.7, 0.7, 1.5, 18, 1, true).rotateX(Math.PI / 2), band, k * x, y - 0.12, 4.0).scale.y = 1.12
      const p = new THREE.Group(); p.position.set(k * x, y - 0.12, 5.86); g.add(p); props.push(p)
      add(new THREE.SphereGeometry(0.34, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(1, 1, 1.7), band, 0, 0, -0.06, p)
      // What the eye sees of six blades that turn: a thin grey disc with a yellow rim, and the blades as shadows in it. Drawn after the water, which would cover them.
      for (const [r0, r1, color, a] of [[0.4, 2.02, '#4a4f52', 0.2], [2.02, 2.18, '#d8b13c', 0.42]] as const) add(new THREE.RingGeometry(r0, r1, 40), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: a, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false }), 0, 0, 0, p, 9)
      const blade = new THREE.MeshBasicMaterial({ color: '#15181a', transparent: true, opacity: 0.4, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false })
      add(one([0, 1, 2, 3, 4, 5].map((i) => new THREE.CircleGeometry(1, 12).scale(0.17, 0.92, 1).translate(0.05, 1.22, 0).rotateZ((i * Math.PI) / 3))), blade, 0, 0, 0.01, p, 9)
    }
  }
  add(wing(6.1, 4.2, 2, 0.1, 1.9, 0, false), skin, 0, rise(-11) + 0.7, -10.9); add(wing(1.5, 2.62, 2.2, 0.125, 0.47, 0, false), band, 0, rise(-11) + 5, -12.24)
  // The ramp at the back stands open, there is light in the hold.
  // Bare worn metal with cleats across it for the boots, a raised rim at each side and a pale edge.
  const plank: { at: number[]; idx: number[]; tone: number[] } = { at: [], idx: [], tone: [] }, slab = (w: number, h: number, d: number, x: number, y: number, z: number, t: readonly number[]) => { const b = new THREE.BoxGeometry(w, h, d).translate(x, y, z), n = plank.at.length / 3; plank.at.push(...b.attributes.position!.array); for (const i of b.index!.array) plank.idx.push(n + i); for (let i = 0; i < 24; i++) plank.tone.push(...t) }
  const BARE = [0.2, 0.205, 0.2]; slab(2.5, 0.1, 4.2, 0, -0.02, 0, BARE); for (const k of [-1, 1]) slab(0.09, 0.2, 4.2, k * 1.21, 0.02, 0, TOP); for (let i = 0; i < 9; i++) slab(2.2, 0.035, 0.07, 0, 0.045, -1.8 + i * 0.45, [0.11, 0.115, 0.115]); slab(2.5, 0.105, 0.16, 0, -0.018, -2.03, [0.62, 0.5, 0.16])
  const ramp = add(shell(plank.at, plank.idx, plank.tone), skin, 0, -1.15, -8.7); ramp.rotation.x = -0.42
  add(new THREE.PlaneGeometry(2.1, 1.5), new THREE.MeshBasicMaterial({ color: '#6b5a3e' }), 0, -0.55, -6.95).rotation.set(0.5, Math.PI, 0)
  for (const [x, y, z, c] of [[18.7, 2.4, 1.2, '#4dff8a'], [-18.7, 2.4, 1.2, '#ff4d3d'], [0, rise(-11) + 6.72, -13, '#ffffff']] as const) { const l = add(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshBasicMaterial({ color: c, toneMapped: false }), x, y, z); l.castShadow = false }
  return g
}

export interface GlideOptions { /** Where he steers, one metre long at most, in the world. */ wish: { x: number; z: number }; /** -1 slow and flat, 1 steep and fast. */ dive: number; open: boolean }
/** One step in the air for whoever falls or hangs: changes only the speed. */
export function glide(v: THREE.Vector3, o: GlideOptions, dt: number) {
  const { wish, dive, open } = o, down = open ? lerp(4.8, 9.4, clamp((dive + 1) / 2)) : lerp(30, 52, clamp((dive + 1) / 2)), flat = open ? lerp(7, 13, clamp((dive + 1) / 2)) : 17
  v.y = open ? damp(v.y, -down, 2.6, dt) : Math.max(-down, v.y - 24 * dt) + (v.y < -down ? (-down - v.y) * Math.min(1, dt) : 0)
  const k = open ? 1.5 : 1.1; v.x = damp(v.x, wish.x * flat, k, dt); v.z = damp(v.z, wish.z * flat, k, dt)
}

export interface JumpOptions {
  flight: Flight
  /** The body the player sees of himself. It is taken away when he stands. */ body: Character
  /** Called when he leaves the aircraft, when the canopy opens and when he stands. */ on?: (what: 'jump' | 'canopy' | 'land') => void
  /** Pushes whoever is over open water back to the land: a direction for a place, or null. */ home?: (x: number, z: number) => { x: number; z: number } | null
}
const P = new THREE.Vector3(), F = new THREE.Vector3(), Q = new THREE.Vector3(), E = new THREE.Vector3(), TURN = new THREE.Quaternion()
/** Bows of the picture on its way to his eyes: metres to the side and up. Rather low, because the cloth is still above him. */
const BOWS = [[0, -1.7], [0, 0], [0, 1.2], [1.8, 0.4], [-1.8, 0.4], [3.4, 0.6], [-3.4, 0.6], [0, 3]] as const
/** What FirstPerson does in one step and in one picture. While somebody is in the air these two are his own. */
type Flown = { step(dt: number): void; frame(dt: number, alpha: number): void; prev: THREE.Vector3 }

/** The player in the air. */
export class Jump {
  state: 'aboard' | 'fall' | 'canopy' | 'down' = 'aboard'
  /** 0 to 1, how far the canopy has opened. */ open = 0
  /** Seconds in which he still moves to his own line. */ private spread = 0; private dive = 0; private lean = 0; private seen = 0; private eased = 1; /** Metres the camera stays lower, so it does not fly through the aircraft. */ private under = 0; private wind: ReturnType<typeof soundLoop>; private readonly eye = new THREE.Vector3(); private far = 30; private room = 30
  /** The picture has not reached his own eyes yet: his body is still to be seen, his hands are not. Only for what is drawn. */ apart = true
  private readonly turned = new THREE.Quaternion(); private round: { x: number; y: number; z: number } | null = null; /** Where the picture was last time, how it was turned, and whether it hurries. */ private readonly last = new THREE.Vector3(); private readonly now = new THREE.Quaternion(); private haste = false
  constructor(private readonly ctx: Ctx, readonly player: FirstPerson, private readonly o: JumpOptions) {
    const me = player as unknown as Flown, b = o.body
    b.object.rotation.order = 'YXZ'; b.object.visible = false; ctx.scene.add(b.object)
    this.wind = soundLoop(ctx, 'air-wind', 0)
    ctx.run.own({ dispose: () => { b.object.removeFromParent(); b.dispose(); this.wind.stop() } })
    player.yaw = o.flight.turn; player.pitch = -0.34; player.grounded = false
    me.step = (dt) => this.step(dt); me.frame = (dt, alpha) => this.frame(dt, alpha, me.prev)
  }
  /** Metres above what is below him. */
  get above() { const p = this.player.position; return p.y - Math.max(0, this.ctx.physics.groundAt(p.x, p.z, p.y + 0.5)) }
  private step(dt: number) {
    if (this.ctx.room.me.out) { this.stops(); return }
    const { ctx, player: p, o } = this, { input } = ctx, v = p.velocity, on = p.enabled && !p.dead, press = on && input.pressed('jump')
    p.safe = Math.max(p.safe, 0.3); p.crouching = p.sliding = p.sprinting = false; p.aim = 0; this.seen += dt
    F.set(Math.sin(p.yaw), 0, Math.cos(p.yaw))
    if (this.state === 'aboard') {
      o.flight.at(p.position); p.position.y -= 1.2; v.copy(o.flight.velocity); p.grounded = false
      if ((press && this.seen > 0.6) || !o.flight.open) { this.state = 'fall'; v.multiplyScalar(0.55); v.y = -3; p.position.y -= 1.5; this.far = 16; this.under = -1; this.spread = ctx.room.together ? 2 : 0; ctx.audio.play('dash', { volume: 0.7 }); o.on?.('jump') }
    } else {
      const mv = on ? input.move : { x: 0, y: 0 }, open = this.state === 'canopy'
      Q.set(-F.z * mv.x + F.x * mv.y, 0, F.x * mv.x + F.z * mv.y); if (Q.lengthSq() > 1) Q.normalize()
      // Whoever steers nowhere glides on where he looks.
      if (open && Q.lengthSq() < 0.05) Q.copy(F).multiplyScalar(0.45)
      const home = o.home?.(p.position.x, p.position.z); if (home) Q.set(home.x, 0, home.z)
      this.dive = damp(this.dive, open ? clamp(mv.y + (input.down('sprint') ? 0.6 : 0), -1, 1) : clamp(-p.pitch * 1.6 - 0.35, -1, 1), 3, dt)
      glide(v, { wish: Q, dive: this.dive, open }, dt)
      if (!open && (this.above < OPENS || (press && this.above < 130))) { this.state = 'canopy'; v.y *= 0.55; sound(ctx, 'cloth', { volume: 1.6, pitch: 0.55 }); ctx.audio.play('land', { volume: 0.5 }); ctx.fx.shake(0.35); o.on?.('canopy') }
      // Whoever jumps in the same moment and steers nowhere would come down in the same place, one inside the other. So every seat has its own line beside the way of the aircraft.
      if (this.spread > 0) { const { x, z } = o.flight.velocity, l = Math.hypot(x, z) || 1, n = ctx.room.me.n, wide = (((n * 5) % 12) - 5.5) * 2, long = n < 12 ? 0 : -4, k = Math.min(dt, this.spread) / 2; this.spread -= dt; p.position.x += ((z * wide + x * long) / l) * k; p.position.z += ((-x * wide + z * long) / l) * k }
      const r = ctx.physics.moveCharacter(p.position, v, dt, { radius: p.radius, height: p.height, step: 0.3, grounded: false })
      if (r.grounded || p.position.y < -0.6) this.lands()
    }
    this.open = damp(this.open, this.state === 'canopy' ? 1 : 0, 3.4, dt)
    p.eye.copy(p.position).setY(p.position.y + p.height - 0.14); p.forward.set(Math.sin(p.yaw) * Math.cos(p.pitch), Math.sin(p.pitch), Math.cos(p.yaw) * Math.cos(p.pitch))
    const b = o.body, side = v.x * F.z - v.z * F.x
    this.lean = damp(this.lean, clamp(side * 0.03, -0.35, 0.35), 4, dt)
    b.object.visible = this.state === 'fall' || this.state === 'canopy'
    b.grounded = false; b.rise = v.y; b.move(0, 0)
    if (b instanceof RealBody) { b.hang = this.state === 'canopy' ? smooth(this.open * 1.5 - 0.35) : 0; b.dive = this.state === 'fall' ? 1 : 1 - smooth(this.open * 1.5) }
    b.update(dt)
    b.object.rotation.set(lerp(1.25, 0.06, smooth(this.open)), p.yaw, this.lean)
    this.wind.volume(this.state === 'fall' ? clamp(-v.y / 34) * 3.4 : this.state === 'canopy' ? 0.9 : 0.2); this.wind.pitch(this.state === 'fall' ? 1.5 : 1.05)
  }
  /** He is out before he has come down, for example because he has loaded the page again. Nobody goes on falling for him. */
  private stops() {
    if (this.state === 'down') return
    const me = this.player as unknown as Partial<Flown>; this.state = 'down'; this.apart = false; this.wind.stop(); this.o.body.object.visible = false; this.player.velocity.set(0, 0, 0); delete me.step; delete me.frame
  }
  private lands() {
    const { ctx, player: p, o } = this, hard = Math.min(12, -p.velocity.y)
    this.state = 'down'; p.grounded = true; p.velocity.multiplyScalar(0.3); p.safe = Math.max(p.safe, 2.4); this.eased = 0; this.wind.stop()
    ctx.fx.dust(p.position, 1.4); sound(ctx, 'land', { volume: 1 + hard * 0.04 }); ctx.fx.shake(0.3)
    const me = p as unknown as Partial<Flown>; delete me.step
    // The picture comes closer until it is in his own eyes, then these are his again too.
    this.round = null; this.haste = false; if (p.pitch < -0.3) p.pitch = -0.3
    const own = (Object.getPrototypeOf(p) as Flown).frame
    me.frame = (dt, alpha) => { own.call(p, dt, alpha); this.comes(dt, alpha, me.prev!) }
    o.on?.('land')
  }
  /** From behind him into his own eyes, in a little more than half a second. He stands there and is seen until the picture is almost in his head. */
  private comes(dt: number, alpha: number, prev: THREE.Vector3) {
    const { ctx, player: p, o } = this, cam = ctx.camera, b = o.body, B = b.object, v = p.velocity
    P.copy(cam.position); TURN.copy(cam.quaternion)
    if (!this.round) { this.round = this.way(P); this.last.copy(this.eye); this.now.copy(this.turned); if (!this.round) { this.round = { x: 0, y: 0, z: 0 }; this.eased = 1 } }
    let k = this.along(dt, P)
    // He runs on meanwhile. Before a wall or a roof comes between him and the picture, it goes the rest of the way at once, as long as the way is still free.
    if (k < 1 && !this.haste) {
      F.set(P.x + v.x * 0.14, P.y, P.z + v.z * 0.14)
      if (this.free(F, E, 0.3) < 1 || ctx.physics.ceilingAt(F.x, F.z, P.y, 0.3) < E.y) { this.haste = true; this.eye.copy(this.last); this.turned.copy(this.now); this.round = { x: 0, y: 0, z: 0 }; this.eased = 0; k = this.along(dt, P) }
    }
    // It never stands behind a wall: from his eyes it goes out as far as nothing is in between. Where even the step to there leads through something, it is in his eyes with one cut.
    if (k < 1) { const f = this.free(P, E, 0.3); if (f < 1) E.lerpVectors(P, E, f); if (E.distanceTo(P) < 0.4 || this.free(this.last, E, 0) < 1) k = this.eased = 1 }
    if (k >= 1) E.copy(P)
    cam.position.copy(E); this.last.copy(E)
    this.apart = k < 1 && E.distanceTo(P) > 1
    cam.quaternion.slerpQuaternions(this.turned, TURN, k >= 1 ? 1 : smooth(this.eased * 1.5)); this.now.copy(cam.quaternion)
    B.visible = this.apart; if (!this.apart) { if (this.eased >= 1) delete (p as unknown as Partial<Flown>).frame; return }
    // On his feet again: he gets up under the cloth and takes his first steps.
    B.position.lerpVectors(prev, p.position, alpha); B.rotation.set(damp(B.rotation.x, 0, 14, dt), p.yaw, damp(B.rotation.z, 0, 14, dt))
    if (b instanceof RealBody) { b.hang = b.dive = 0; b.raise = 0; b.world ??= ctx.physics; b.ground ??= (x, z) => { const y = ctx.physics.groundAt(x, z, p.position.y + 0.5); return y > p.position.y - 0.6 ? y : p.position.y } }
    b.grounded = true; b.rise = 0; b.move(v.x, v.z); b.update(dt)
  }
  /** One step on the way to his eyes. Leaves the place in E and says how far along it is, 0 to 1. */
  private along(dt: number, to: THREE.Vector3) {
    const k = smooth(this.eased = Math.min(1, this.eased + dt / (this.haste ? 0.12 : 0.62))), bow = Math.sin(Math.PI * k), r = this.round!
    E.lerpVectors(this.eye, to, k); E.x += r.x * bow; E.y += r.y * bow; E.z += r.z * bow
    const low = this.ctx.physics.groundAt(E.x, E.z, to.y + 2) + 0.3; if (E.y < low && k < 1) E.y = low
    return k
  }
  /** How much of the way from a to b is free, 0 to 1, and `gap` metres less where something is hit. */
  private free(a: THREE.Vector3, b: THREE.Vector3, gap: number) {
    Q.subVectors(b, a); const d = Q.length(); if (d < 0.01) return 1
    const hit = this.ctx.physics.raycast(a, Q.divideScalar(d), d + gap, { layers: ['world', 'prop'] }); return hit ? clamp((hit.distance - gap) / d) : 1
  }
  /** Which way round the picture can come without going through a tree or a wall: straight, else in a bow to a side or from above. Null: there is none. */
  private way(to: THREE.Vector3) {
    const { physics } = this.ctx, x = to.x - this.eye.x, z = to.z - this.eye.z, l = Math.hypot(x, z) || 1
    for (const [side, up] of BOWS) {
      const w = { x: (-z / l) * side, y: up, z: (x / l) * side }; let ok = true
      F.copy(to)
      for (let i = 7; i >= 0 && ok; i--) { const k = i / 8, s = Math.sin(Math.PI * k); E.lerpVectors(this.eye, to, k); E.x += w.x * s; E.y += w.y * s; E.z += w.z * s; Q.subVectors(E, F); const d = Q.length(); if (d > 0.01) ok = !physics.raycast(F, Q.divideScalar(d), d + 0.2, { layers: ['world', 'prop'] }); F.copy(E) }
      if (ok) return w
    }
    return null
  }
  private frame(dt: number, alpha: number, prev: THREE.Vector3) {
    const { ctx, player: p, o } = this, cam = ctx.camera, b = o.body.object
    P.lerpVectors(prev, p.position, alpha); b.position.copy(P)
    // Lying in the air he turns around his middle and not around his feet.
    const flat = b.rotation.x; b.position.y += 0.95 * (1 - Math.cos(flat)); b.position.x -= Math.sin(p.yaw) * Math.sin(flat) * 0.95; b.position.z -= Math.cos(p.yaw) * Math.sin(flat) * 0.95
    this.far = damp(this.far, this.state === 'aboard' ? 34 : this.state === 'fall' ? 6.5 : 11.5, this.state === 'aboard' ? 9 : 2.4, dt)
    const pitch = clamp(p.pitch, -1.35, 0.6), c = Math.cos(pitch), up = this.state === 'canopy' ? 2.8 * this.open + 1.2 : 1.2
    P.y += up
    // Between houses and trees it comes closer to him, before a wall gets between them.
    if (this.state === 'canopy' && this.above < 30) { E.set(-Math.sin(p.yaw) * c, -Math.sin(pitch), -Math.cos(p.yaw) * c); const hit = ctx.physics.raycast(P, E, this.far + 0.6, { layers: ['world'] }), free = hit ? Math.max(2.4, hit.distance - 0.6) : this.far; this.room = damp(Math.min(this.room, this.far), free, free < this.room ? 12 : 2.5, dt) } else this.room = this.far
    const far = this.room; cam.position.set(P.x - Math.sin(p.yaw) * c * far, P.y - Math.sin(pitch) * far + 0.6, P.z - Math.cos(p.yaw) * c * far)
    if (this.state === 'fall') {
      const { object: a, turn } = o.flight, s = Math.sin(turn), k = Math.cos(turn), x = cam.position.x - a.position.x, z = cam.position.z - a.position.z
      const deep = Math.abs(x * s + z * k) < 17 && Math.abs(x * k - z * s) < 20 ? Math.max(0, cam.position.y - a.position.y + 3.6) : 0
      this.under = this.under < 0 ? deep : damp(this.under, deep, deep > this.under ? 14 : 3, dt)
    } else this.under = damp(Math.max(0, this.under), 0, 3, dt)
    cam.position.y -= this.under
    const low = Math.max(0, ctx.physics.groundAt(cam.position.x, cam.position.z, P.y + 3)) + 0.7; if (cam.position.y < low) cam.position.y = low
    cam.up.set(0, 1, 0); cam.lookAt(P); cam.rotation.z += this.lean * 0.25
    // Fast air pulls the picture wide.
    const wide = (p as unknown as { fov: number }).fov * (1 + (this.state === 'fall' ? clamp(-p.velocity.y / 50) * 0.14 : 0)); if (Math.abs(cam.fov - wide) > 0.05) { cam.fov = damp(cam.fov, wide, 4, dt); cam.updateProjectionMatrix() }
    // From here the picture comes to his eyes when he stands.
    this.eye.copy(cam.position); this.turned.copy(cam.quaternion)
  }
}
export const jump = (ctx: Ctx, player: FirstPerson, o: JumpOptions) => new Jump(ctx, player, o)

// ---- Canopies ---------------------------------------------------------------------------

/** A wing of nine cells over a man, with its lines. The cloth takes the colour of whoever hangs under it. */
export function sail(): THREE.BufferGeometry {
  const at: number[] = [], col: number[] = [], idx: number[] = [], R = 6.4, wide = 1.24, chord = 2.7
  // Where the cloth is sewn it lies double: narrow dark lines between the cells, and across them three bands that carry the lines.
  const us = Array.from({ length: 36 }, (_, i) => (Math.floor(i / 4) + [0.045, 0.3, 0.7, 0.955][i % 4]!) / 9), vs = [0, 0.04, 0.17, 0.33, 0.36, 0.68, 0.71, 1], C = us.length, dark = (v: number) => (v === 0.36 || v === 0.71 ? 0.8 : 1)
  us.unshift(0); us.push(1)
  const top = (u: number, v: number, lift: number): [number, number, number] => { const a = (u - 0.5) * wide, puff = Math.abs(Math.sin(u * Math.PI * 9)) * 0.16 * lift, r = R + lift * (0.42 * Math.sin(Math.PI * Math.min(1, v * 1.15 + 0.06)) ** 0.6 + puff); return [Math.sin(a) * r, Math.cos(a) * r - 0.1, (0.42 - v) * chord] }
  for (const lift of [1, 0]) {
    const base = at.length / 3, W = us.length
    for (const v of vs) us.forEach((u, i) => {
      at.push(...top(u, v, lift))
      // Between two cells there are two corners, so the seam stays as narrow as it is on real cloth. The outer half of a cell is a shade darker.
      const cell = clamp(Math.floor((i - 1) / 4), 0, 8), edge = i === 0 || i > C || i % 4 < 2, fold = 0.94 + 0.06 * Math.sin(cell * 2.4 + v * 5), k = lift ? (edge ? 0.6 : 1) * (cell % 2 ? 1 : 0.88) * dark(v) * fold : (edge ? 0.42 : 0.6) * dark(v)
      col.push(k, k * (lift ? 1 : 0.98), k * (lift ? 1 : 0.95))
    })
    for (let j = 0; j < vs.length - 1; j++) for (let i = 0; i < W - 1; i++) { const a = base + j * W + i, b = a + 1, c = a + W, d = c + 1; if (lift) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d) }
  }
  // Lines: thin strips from the cloth to the shoulders, dark whatever the colour of the cloth.
  for (const side of [1, -1]) for (let i = 0; i <= 4; i++) for (const v of [0.08, 0.5, 0.9]) {
    const u = 0.5 + side * (0.06 + i * 0.105), [x, y, z] = top(u, v, 0), b = at.length / 3, w = 0.012
    at.push(x - w, y, z, x + w, y, z, side * 0.24, 1.5, 0.02); for (let k = 0; k < 3; k++) col.push(0.08, 0.08, 0.08); idx.push(b, b + 1, b + 2, b, b + 2, b + 1)
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals()
  return g
}
const M = new THREE.Matrix4(), R = new THREE.Quaternion(), S = new THREE.Vector3(), EU = new THREE.Euler(0, 0, 0, 'YXZ'), WHITE = new THREE.Color('#ffffff')

/** What is known about one seat: how far his cloth is open, whether he has fallen fast in this jump, whether he has come down, and where. */
interface Jumped { open: number; fast: boolean; down: boolean; tilt: number; /** Seconds since his cloth began to fall, -1: it does not. */ since: number; x: number; y: number; z: number; yaw: number; slope: number }
/** Seconds until a cloth lies on the ground, and until it is gone. */
const LIES = 1.15, GONE = 1.9

/**
 * The canopies of everybody in a match, in one piece. Bodies in the air lie down while they fall and hang upright under the cloth.
 * That is so once for every jump from the aircraft: whoever has come down is somebody on foot, and a drop from a roof is only a drop.
 */
export class Canopies {
  private readonly mesh: THREE.InstancedMesh; private readonly all = new Map<number, Jumped>(); private readonly colors = new Map<number, THREE.Color>()
  constructor(private readonly ctx: Ctx, private readonly jump: Jump | null, o: { color?: ColorLike } = {}) {
    const m = (this.mesh = new THREE.InstancedMesh(sail(), Canopies.cloth(), 24)); m.frustumCulled = false; m.castShadow = true; m.count = 0; m.name = 'canopies'
    for (const s of ctx.room.seats) this.colors.set(s.n, new THREE.Color().copy(toColor(s.me && o.color ? o.color : s.color)).multiplyScalar(0.8)); m.setColorAt(0, WHITE); ctx.scene.add(m)
    ctx.run.own({ dispose: () => { m.removeFromParent(); m.geometry.dispose(); (m.material as THREE.Material).dispose(); m.dispose() } })
  }
  /** Thin cloth: against the sun its light comes through. */
  static cloth(color: ColorLike = '#ffffff') {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, color: toColor(color), roughness: 0.82, side: THREE.DoubleSide })
    m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', `#if NUM_DIR_LIGHTS > 0
  reflectedLight.directDiffuse += BRDF_Lambert(diffuseColor.rgb) * directionalLights[0].color * max(0., -dot(normal, directionalLights[0].direction)) * .55;
#endif
#include <lights_fragment_end>`) }
    m.customProgramCacheKey = () => 'sailcloth'
    return m
  }
  /** Whether somebody is still in the air. */
  static flies(p: Player) { return !p.grounded && !p.dead && Math.abs(p.velocity.y) > 1.5 }
  /** Every update, after everybody has moved. */
  update(dt: number) {
    const { ctx, mesh } = this, { physics, time } = ctx, t = time.now; let n = 0
    for (const s of ctx.room.seats as readonly SeatX[]) {
      const p = s.player; if (!p) continue
      let j = this.all.get(s.n); if (!j) this.all.set(s.n, (j = { open: 0, fast: false, down: false, tilt: 0, since: -1, x: 0, y: 0, z: 0, yaw: 0, slope: 0 }))
      const own = s.me ? this.jump : null, high = own ? 0 : p.position.y - physics.groundAt(p.position.x, p.position.z, p.position.y + 0.5), flies = own ? own.state === 'canopy' || own.state === 'fall' : Canopies.flies(p)
      // Nobody gets this high without the aircraft, so this is a new jump, also when he has come back into the match.
      if (own ? own.state === 'aboard' : !p.grounded && high > AGAIN) { j.down = false; j.since = -1 }
      const air = flies && !j.down && (own !== null || high > 1)
      if (own) { if (air) j.open = own.state === 'canopy' ? own.open : 0; if (own.state === 'down') own.open = 0 } else {
        // Whoever has just left the aircraft is slow too, but has nothing open yet.
        if (!air) j.fast = false; else if (p.velocity.y < -13) j.fast = true
        if (air) j.open = damp(j.open, p.velocity.y > -13 && (j.fast || high < OPENS + 12) ? 1 : 0, 3.4, dt)
        // Going flat and getting up again take a moment.
        const b = p.body, lies = air ? lerp(1.2, 0.05, smooth(j.open)) : 0; j.tilt += clamp(lies - j.tilt, -4.8 * dt, 4.8 * dt)
        if (b instanceof RealBody) { b.hang = air ? smooth(j.open * 1.5 - 0.35) : 0; b.dive = air ? 1 - smooth(j.open * 1.5) : 0; b.object.rotation.order = 'YXZ'; b.object.rotation.x = j.tilt }
      }
      if (!air && !j.down && (own ? own.state === 'down' : p.grounded || high < 0.6)) {
        // He has come down. The cloth stays behind at this place, whatever he does next.
        j.down = true
        if (j.open > 0.3) { const sx = Math.sin(p.yaw), sz = Math.cos(p.yaw), y = p.position.y, back = physics.groundAt(p.position.x - sx * 5.5, p.position.z - sz * 5.5, y + 2.2); j.since = 0; j.x = p.position.x; j.y = y; j.z = p.position.z; j.yaw = p.yaw; j.slope = Math.abs(back - y) < 2.2 ? (back - y) / 5.5 : 0 }
      }
      const k = j.open
      if (j.since >= 0) {
        // It tips over backwards, gives up its air and lies down as a heap that sinks into the grass.
        j.since += dt; if (j.since > GONE) { j.since = -1; j.open = 0; continue }
        const u = clamp(j.since / LIES), over = smooth(u * 1.15), flat = smooth((u - 0.12) / 0.88), e = M.elements
        EU.set(-0.1 - over * 1.22, j.yaw, Math.sin(t * 2.1 + s.n) * 0.06 * (1 - u)); R.setFromEuler(EU); S.set(lerp(1, 0.62, flat), lerp(1, 0.86, flat), lerp(1, 0.8, flat)).multiplyScalar(smooth(k)); M.compose(P.set(0, 0, 0), R, S)
        // Pressed flat from above, along the slope of the ground.
        const low = lerp(1, 0.075, flat), sx = -Math.sin(j.yaw) * j.slope * flat, sz = -Math.cos(j.yaw) * j.slope * flat
        for (let c = 0; c < 12; c += 4) e[c + 1] = e[c + 1]! * low + e[c]! * sx + e[c + 2]! * sz
        e[12] = j.x; e[13] = j.y + 0.05 * flat - smooth((j.since - LIES) / (GONE - LIES)) * 0.42; e[14] = j.z
      } else {
        if (!air || k < 0.02) continue
        const wide = smooth(k); EU.set((1 - wide) * 0.5 - 0.1, p.yaw, Math.sin(t * 1.3 + s.n) * 0.05); R.setFromEuler(EU); S.set(lerp(0.2, 1, wide), lerp(0.45, 1, k), lerp(0.4, 1, k)); M.compose(P.copy(p.position), R, S)
      }
      mesh.setMatrixAt(n, M); mesh.setColorAt(n, this.colors.get(s.n) ?? WHITE); n++
    }
    mesh.count = n; mesh.visible = n > 0; if (n) mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = true
  }
}
