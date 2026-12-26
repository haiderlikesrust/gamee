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
/** Height of the hull of the aircraft along its length: it rises to the tail like that of every aircraft with a ramp. */
const rise = (z: number) => (z < -3 ? ((-3 - z) / 10.6) ** 1.5 * 1.75 : 0)

/** A four-engined transport, 28 m long, nose to +Z. Painted above, pale below, with a band in the colour of the game. */
function transport(props: THREE.Object3D[], accent: THREE.ColorRepresentation): THREE.Group {
  const g = new THREE.Group(), skin = surface('metal-painted', { tint: '#ffffff', wear: 0.12, dirt: 0.3, space: 'object', vertexColors: true, doubleSided: true }), band = surface('metal-painted', { tint: accent, wear: 0.2, dirt: 0.25, space: 'object', doubleSided: true }), dark = new THREE.MeshStandardMaterial({ color: '#1c2023', roughness: 0.45 }), glass = new THREE.MeshStandardMaterial({ color: '#0e1518', roughness: 0.12, metalness: 0.6 })
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, to: THREE.Object3D = g) => { const s = new THREE.Mesh(geo, m); s.position.set(x, y, z); s.castShadow = true; to.add(s); return s }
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
  for (const k of [1, -1]) { for (let i = 0; i < 7; i++) add(new THREE.CylinderGeometry(0.17, 0.17, 0.06, 12).rotateZ(Math.PI / 2), glass, k * 2.06, 0.42, 4.4 - i * 1.5 - (i > 2 ? 1.6 : 0)); add(hull([[-3, 2.12, 1.003], [-3.9, 2.07, 1.01]], k > 0 ? 1.15 : -2.1, k > 0 ? 2.1 : -1.15, 0.05, 8), dark) }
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
      // What the eye sees of six blades that turn: a thin grey disc with a yellow rim, and the blades as shadows in it.
      for (const [r0, r1, color, a] of [[0.4, 2.02, '#4a4f52', 0.2], [2.02, 2.18, '#d8b13c', 0.42]] as const) add(new THREE.RingGeometry(r0, r1, 40), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: a, side: THREE.DoubleSide, depthWrite: false }), 0, 0, 0, p).castShadow = false
      const blade = new THREE.MeshBasicMaterial({ color: '#15181a', transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false })
      for (let i = 0; i < 6; i++) { const b = add(new THREE.CircleGeometry(1, 12).scale(0.17, 0.92, 1).translate(0.05, 1.22, 0), blade, 0, 0, 0.01, p); b.castShadow = false; b.rotation.z = (i * Math.PI) / 3 }
    }
  }
  add(wing(6.1, 4.2, 2, 0.1, 1.9, 0, false), skin, 0, rise(-11) + 0.7, -10.9); add(wing(1.5, 2.62, 2.2, 0.125, 0.47, 0, false), band, 0, rise(-11) + 5, -12.24)
  // The ramp at the back stands open, there is light in the hold.
  const ramp = add(new THREE.BoxGeometry(2.5, 0.14, 4.2), dark, 0, -1.15, -8.7); ramp.rotation.x = -0.42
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
const P = new THREE.Vector3(), F = new THREE.Vector3(), Q = new THREE.Vector3()
/** What FirstPerson does in one step and in one picture. While somebody is in the air these two are his own. */
type Flown = { step(dt: number): void; frame(dt: number, alpha: number): void; prev: THREE.Vector3 }

/** The player in the air. */
export class Jump {
  state: 'aboard' | 'fall' | 'canopy' | 'down' = 'aboard'
  /** 0 to 1, how far the canopy has opened. */ open = 0
  /** Seconds in which he still moves to his own line. */ private spread = 0; private dive = 0; private lean = 0; private seen = 0; private eased = 1; /** Metres the camera stays lower, so it does not fly through the aircraft. */ private under = 0; private wind: ReturnType<typeof soundLoop>; private readonly eye = new THREE.Vector3(); private far = 30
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
    b.grounded = false; b.rise = v.y; b.move(0, 0); b.update(dt)
    b.object.rotation.set(lerp(1.25, 0.06, smooth(this.open)), p.yaw, this.lean)
    this.wind.volume(this.state === 'fall' ? clamp(-v.y / 34) * 3.4 : this.state === 'canopy' ? 0.9 : 0.2); this.wind.pitch(this.state === 'fall' ? 1.5 : 1.05)
  }
  /** He is out before he has come down, for example because he has loaded the page again. Nobody goes on falling for him. */
  private stops() {
    if (this.state === 'down') return
    const me = this.player as unknown as Partial<Flown>; this.state = 'down'; this.wind.stop(); this.o.body.object.visible = false; this.player.velocity.set(0, 0, 0); delete me.step; delete me.frame
  }
  private lands() {
    const { ctx, player: p, o } = this, hard = Math.min(12, -p.velocity.y)
    this.state = 'down'; p.grounded = true; p.velocity.multiplyScalar(0.3); p.safe = Math.max(p.safe, 2.4); this.eased = 0; this.wind.stop(); o.body.object.visible = false
    ctx.fx.dust(p.position, 1.4); sound(ctx, 'land', { volume: 1 + hard * 0.04 }); ctx.fx.shake(0.3)
    const me = p as unknown as Partial<Flown>; delete me.step
    // The picture comes closer until it is in his own eyes, then these are his again too.
    this.eye.copy(ctx.camera.position); if (p.pitch < -0.3) p.pitch = -0.3
    const own = (Object.getPrototypeOf(p) as Flown).frame
    me.frame = (dt, alpha) => { own.call(p, dt, alpha); this.eased = Math.min(1, this.eased + dt * 2.6); if (this.eased >= 1) { delete me.frame; return } ctx.camera.position.lerpVectors(this.eye, F.copy(ctx.camera.position), smooth(this.eased)) }
    o.on?.('land')
  }
  private frame(dt: number, alpha: number, prev: THREE.Vector3) {
    const { ctx, player: p, o } = this, cam = ctx.camera, b = o.body.object
    P.lerpVectors(prev, p.position, alpha); b.position.copy(P)
    // Lying in the air he turns around his middle and not around his feet.
    const flat = b.rotation.x; b.position.y += 0.95 * (1 - Math.cos(flat)); b.position.x -= Math.sin(p.yaw) * Math.sin(flat) * 0.95; b.position.z -= Math.cos(p.yaw) * Math.sin(flat) * 0.95
    this.far = damp(this.far, this.state === 'aboard' ? 34 : this.state === 'fall' ? 6.5 : 11.5, this.state === 'aboard' ? 9 : 2.4, dt)
    const pitch = clamp(p.pitch, -1.35, 0.6), c = Math.cos(pitch), up = this.state === 'canopy' ? 2.8 * this.open + 1.2 : 1.2
    P.y += up; cam.position.set(P.x - Math.sin(p.yaw) * c * this.far, P.y - Math.sin(pitch) * this.far + 0.6, P.z - Math.cos(p.yaw) * c * this.far)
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
  }
}
export const jump = (ctx: Ctx, player: FirstPerson, o: JumpOptions) => new Jump(ctx, player, o)

// ---- Canopies ---------------------------------------------------------------------------

/** A wing of nine cells over a man, with its lines. The cloth takes the colour of whoever hangs under it. */
export function sail(): THREE.BufferGeometry {
  const at: number[] = [], col: number[] = [], idx: number[] = [], R = 6.4, wide = 1.24, chord = 2.7, C = 27
  const top = (u: number, v: number, lift: number): [number, number, number] => { const a = (u - 0.5) * wide, puff = Math.abs(Math.sin(u * Math.PI * 9)) * 0.16 * lift, r = R + lift * (0.42 * Math.sin(Math.PI * Math.min(1, v * 1.15 + 0.06)) ** 0.6 + puff); return [Math.sin(a) * r, Math.cos(a) * r - 0.1, (0.42 - v) * chord] }
  for (const lift of [1, 0]) {
    const base = at.length / 3
    for (let j = 0; j <= 6; j++) for (let i = 0; i <= C; i++) { at.push(...top(i / C, j / 6, lift)); const seam = i % 3 === 0 ? 0.72 : 1, k = lift ? seam * (Math.floor(i / 3) % 2 ? 1 : 0.86) : 0.5; col.push(k, k, k) }
    for (let j = 0; j < 6; j++) for (let i = 0; i < C; i++) { const a = base + j * (C + 1) + i, b = a + 1, c = a + C + 1, d = c + 1; if (lift) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d) }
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

/** The canopies of everybody in a match, in one piece. Bodies in the air lie down while they fall and hang upright under the cloth. */
export class Canopies {
  private readonly mesh: THREE.InstancedMesh; private readonly how = new Map<number, number>(); /** Who has fallen fast in this jump. */ private readonly fast = new Set<number>(); private readonly colors = new Map<number, THREE.Color>()
  constructor(private readonly ctx: Ctx, private readonly jump: Jump | null, o: { color?: ColorLike } = {}) {
    const m = (this.mesh = new THREE.InstancedMesh(sail(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }), 24)); m.frustumCulled = false; m.castShadow = true; m.count = 0; m.name = 'canopies'
    for (const s of ctx.room.seats) this.colors.set(s.n, new THREE.Color().copy(toColor(s.me && o.color ? o.color : s.color)).multiplyScalar(0.8)); m.setColorAt(0, WHITE); ctx.scene.add(m)
    ctx.run.own({ dispose: () => { m.removeFromParent(); m.geometry.dispose(); (m.material as THREE.Material).dispose(); m.dispose() } })
  }
  /** Whether somebody is still in the air. */
  static flies(p: Player) { return !p.grounded && !p.dead && Math.abs(p.velocity.y) > 1.5 }
  /** Every update, after everybody has moved. */
  update(dt: number) {
    const { ctx, mesh, how } = this, { physics, time } = ctx, t = time.now; let n = 0
    for (const s of ctx.room.seats as readonly SeatX[]) {
      const p = s.player; if (!p) continue
      const own = s.me ? this.jump : null, was = how.get(s.n) ?? 0
      // Once he stands his own cloth sinks down behind him like that of the others.
      if (own?.state === 'down' && own.open > 0) own.open = own.open < 0.02 ? 0 : damp(own.open, 0, 3.4, dt)
      let k = own ? own.open : 0
      const high = own ? 0 : p.position.y - physics.groundAt(p.position.x, p.position.z, p.position.y + 0.5), air = own ? own.state === 'canopy' : Canopies.flies(p) && high > 1
      if (!own) {
        // Whoever has just left the aircraft is slow too, but has nothing open yet.
        if (!air) this.fast.delete(s.n); else if (p.velocity.y < -13) this.fast.add(s.n)
        k = damp(was, air && p.velocity.y > -13 && (this.fast.has(s.n) || high < OPENS + 12) ? 1 : 0, 3.4, dt); if (!air && k < 0.02) k = 0; how.set(s.n, k)
        const o = p.body?.object; if (o) { if (air && p.body instanceof RealBody) { o.rotation.order = 'YXZ'; o.rotation.x = lerp(1.2, 0.05, smooth(k)) } else if (o.rotation.x) o.rotation.x = 0 }
      }
      if (k < 0.02) continue
      const slip = Math.sin(t * 1.3 + s.n) * 0.05, flat = 1 - smooth(k), down = air ? 0 : 1 - k
      EU.set(flat * 0.5 - 0.1 + down * 1.1, p.yaw, slip); R.setFromEuler(EU); S.set(lerp(0.2, 1, smooth(k)), lerp(0.45, 1, k) * (air ? 1 : k), lerp(0.4, 1, k))
      M.compose(P.copy(p.position), R, S); mesh.setMatrixAt(n, M); mesh.setColorAt(n, this.colors.get(s.n) ?? WHITE); n++
    }
    mesh.count = n; mesh.visible = n > 0; if (n) mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = true
  }
}
