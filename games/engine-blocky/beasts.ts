import * as THREE from 'three'
import { Creature } from '../engine/creatures'
import { angleDelta, clamp, lerp, Rng, smooth, TAU, toColor, type ColorLike, type Vec3 } from '../engine/math'
import { BODY_KINDS } from './body'
import { asClay, blend, PX, reachOf, relight, skinMesh, skinOf, step, tint, type BoxPart, type Face, type LifeMaterial, type SkinPen, type Step } from './life'

// Animals and creatures made of boxes. A BoxBeast is a Creature, so ctx.mobs takes
// it. Each kind is a list of painted boxes on a few bones, legs that step without
// sliding and a pose. blockHerd() in herd.ts gives them a mind, a place and a time.

type Paint = (p: SkinPen, face: Face) => void
type Bone = readonly [parent: string | null, x: number, y: number, z: number]
export interface BeastDef {
  /** Metres of one pixel, height and radius for collisions in metres. */
  px: number; height: number; radius: number
  /** Where each bone sits in the standing body, in pixels. 'root' stays on the ground, 'body' carries the rest. */
  bones: Record<string, Bone>
  /** Legs: bone and place in the step, 0 to 1. A leg turns at its bone and reaches the ground. */
  legs?: readonly (readonly [bone: string, phase: number])[]
  /** Length of a step in metres, share of the step a foot stands, half depth of a foot in pixels, lift in metres. */
  stride?: number; duty?: number; foot?: number; high?: number
  /** Different every seed? Then the seed is part of the skin. */
  vary?: number
  skin(rng: Rng, add: Add): void
  pose?(b: BoxBeast): void
}
type Add = (bone: string, at: Vec3, size: Vec3, paint: Paint | ColorLike, grow?: number, turn?: Vec3) => void

const E = new THREE.Euler(), V = new THREE.Vector3(), S: Step = { angle: 0, lift: 0, down: true }, blob = { kind: 'blob' as const }

export const BEASTS: Record<string, BeastDef> = {}
/** Adds a creature of your own to boxBody, boxBeast and herd. */
export function defineBeast(kind: string, def: BeastDef) { BEASTS[kind] = def; BODY_KINDS[kind] = (o) => new BoxBeast({ kind, seed: o.seed }) }

export class BoxBeast extends Creature {
  /** Seconds this body has lived. */
  time = Math.random() * 20
  /** 0 standing to 1 walking, place in the step, speed in m/s. */
  walk = 0; cycle = Math.random(); pace = 0
  /** -1 drawn back, 1 at the moment of a hit, 0 at rest. */
  strike = 0
  /** 0 to 1: how far a pose of its own has come (hiding, crouching, eating). The brain sets `mood`, the body follows. */
  mood = 0; ease = 0; easeRate = 7
  /** Seconds of this update, for poses with a clock of their own. */
  dt = 0
  /** Set by the brain while it is in the air. */
  airborne = false; rising = 0
  hurting = 0; fallen = 0
  lookX = 0; lookY = 0
  private readonly def_: BeastDef; private readonly rest: Record<string, THREE.Vector3> = {}; private readonly mat: LifeMaterial
  private swingT = 0; private swingFor = 1; private swingHit: (() => void) | null = null; private gone_ = false
  private sideways = 0; private back = 1; private watch = new THREE.Vector3(); private watching = false; private wantX = 0; private wantY = 0; private flare = 0; private flareFor = 1; private flarePeak = 0

  constructor(o: { kind: string; seed?: number }) {
    // The smallest ready creature, for ctx.mobs. Its clay never reaches the screen.
    super(blob)
    const def = BEASTS[o.kind]
    if (!def) throw new Error(`Unknown beast "${o.kind}". Kinds: ${Object.keys(BEASTS).join(', ')}`)
    const me = this as unknown as { kind: string; size: number; radius: number; height: number; mesh: THREE.SkinnedMesh; material: unknown; bones: Record<string, THREE.Bone> }
    this.mesh.skeleton.dispose(); this.material.dispose(); this.object.clear()
    this.def_ = def; me.kind = o.kind; me.radius = def.radius; me.height = def.height; me.bones = {}
    for (const [n, [parent, x, y, z]] of Object.entries(def.bones)) {
      const b = new THREE.Bone(), p = parent ? def.bones[parent]! : null
      b.name = n; b.position.set(x - (p?.[1] ?? 0), y - (p?.[2] ?? 0), z - (p?.[3] ?? 0)).multiplyScalar(def.px)
      this.rest[n] = b.position.clone(); me.bones[n] = b; if (parent) me.bones[parent]!.add(b); else this.object.add(b)
    }
    this.object.updateMatrixWorld(true)
    const seed = o.seed ?? 1, look = def.vary ? seed % def.vary : 0
    const skin = skinOf(`beast ${o.kind} ${look}`, look + 5, def.px, () => { const parts: BoxPart[] = [], add: Add = (bone, at, size, paint, grow, turn) => { parts.push({ bone, at, size, grow, turn, paint: typeof paint === 'function' ? (paint as Paint) : (p) => { p.cloth(paint, 0.08) } }) }; def.skin(new Rng(look * 97 + 3), add); return parts })
    const made = skinMesh(skin, me.bones, def.height)
    me.mesh = made.mesh; me.material = asClay(made.material); this.mat = made.material; this.object.add(made.mesh)
    this.update(0)
  }
  /** In a match its pose travels with its place, in the two bits that a person uses for his weapon: 1 it hides or crouches, 2 it is in the air. */
  get raise() { return (this.mood > 0.5 ? 1 : 0) | (this.airborne ? 2 : 0) }
  set raise(v: number) { this.mood = v & 1; this.airborne = (v & 2) !== 0; if (this.airborne) this.rising = 1 }
  /** Turns a bone: nod (forward is above 0), turn, tilt. */
  rot(bone: string, x: number, y = 0, z = 0) { this.bones[bone]!.quaternion.setFromEuler(E.set(x, y, z, 'YXZ')) }
  /** Moves a bone away from its place, in pixels. */
  shift(bone: string, x: number, y: number, z = 0) { const r = this.rest[bone]!, p = this.def_.px; this.bones[bone]!.position.set(r.x + x * p, r.y + y * p, r.z + z * p) }
  /** Turns the head to a point. null looks ahead again. */
  look(p: { x: number; y: number; z: number } | null) { this.watching = p !== null; if (p) this.watch.set(p.x, p.y, p.z) }

  override move(vx: number, vz: number) {
    const y = this.object.rotation.y, s = Math.sin(y), c = Math.cos(y), ahead = vx * s + vz * c
    this.sideways = vx * c - vz * s; this.pace = Math.hypot(vx, vz); this.back = ahead < -0.1 ? -1 : 1
    return this
  }
  /** Draws back for a little more than half of the time, then hits. The body flickers while it draws back. */
  override attack(seconds = 1, onHit?: () => void) { this.swingT = this.swingFor = seconds; this.swingHit = onHit ?? null; return seconds }
  get striking() { return this.swingT > 0 }
  /** So large that a white flash would fill the picture. */
  private get large() { return this.height > 2.4 || this.radius > 0.9 }
  /** Stops an attack before it lands. */
  calm() { this.swingT = 0; this.swingHit = null }
  override flash(color: ColorLike = '#ffffff', seconds = 0.12, strength = 0.85) { const c = toColor(color); if (this.large) { strength *= quiet.on ? 0.05 : 0.12; seconds *= 0.8 } else if (quiet.on) strength *= 0.4; this.mat.flash.value.set(c.r, c.g, c.b, strength); this.flare = this.flareFor = seconds; this.flarePeak = strength; this.hurting = 1; return this }
  /** Falls on its side and folds up. */
  override die() { this.gone_ = true; this.swingT = 0; this.swingHit = null; return this }

  override update(dt: number) {
    if (!this.def_) return
    const d = this.def_, ease = (r: number) => 1 - Math.exp(-r * dt), px = d.px, v = this.pace
    this.dt = dt; this.time += dt; this.hurting -= this.hurting * ease(8); this.walk += (clamp(v / 0.45) - this.walk) * ease(11); this.ease += (this.mood - this.ease) * ease(this.easeRate)
    if (this.gone_) this.fallen = Math.min(1, this.fallen + dt * 1.15)
    this.strike = 0
    if (this.swingT > 0) {
      this.swingT = Math.max(0, this.swingT - dt); const u = 1 - this.swingT / this.swingFor
      this.strike = u < 0.5 ? -smooth(u / 0.42) : u < 0.6 ? lerp(-1, 1, smooth((u - 0.5) / 0.1)) : 1 - smooth((u - 0.68) / 0.32)
      if (u >= 0.56 && this.swingHit) { const f = this.swingHit; this.swingHit = null; f() }
    }
    if (this.flare > 0) { this.flare -= dt; this.mat.flash.value.w = Math.max(0, this.flare / this.flareFor) * this.flarePeak }
    else if (this.strike < 0) this.mat.flash.value.set(1, 0.42, 0.2, quiet.on ? 0.12 : this.large ? 0.1 * (0.5 - 0.5 * Math.cos(this.time * 10)) : 0.3 * (0.5 - 0.5 * Math.cos(this.time * 22)))
    else this.mat.flash.value.w = 0
    // Head toward what it watches, as far as a neck goes.
    let wx = 0, wy = 0
    if (this.watching && !this.gone_) { const o = this.object.position, dx = this.watch.x - o.x, dz = this.watch.z - o.z, a = angleDelta(this.object.rotation.y, Math.atan2(dx, dz)); if (Math.abs(a) < 1.9) { wy = clamp(a, -1.05, 1.05); wx = clamp(Math.atan2(o.y + this.height * 0.8 - this.watch.y, Math.hypot(dx, dz)), -0.6, 0.6) } }
    this.wantX = wx; this.wantY = wy; this.lookX += (this.wantX - this.lookX) * ease(7); this.lookY += (this.wantY - this.lookY) * ease(7)

    this.shift('body', 0, 0); this.rot('body', 0)
    if (d.legs) {
      const duty = d.duty ?? 0.55, stride = (d.stride ?? 0.5) * clamp(0.62 + 0.24 * v, 0.62, 1.5), foot = (d.foot ?? 1.5) * px, m = this.walk
      this.cycle += (this.back * duty * v * dt) / stride
      let low = 0, n = 0
      for (const [bone, phase] of d.legs) { const len = this.rest[bone]!.y; step(this.cycle + phase, duty, stride, len, foot, 0, S); if (S.down) { low += reachOf(S.angle * m, len, foot) - len; n++ } }
      low = n ? low / n : 0
      const turn = v > 0.3 ? clamp(Math.atan2(this.sideways, Math.max(0.1, Math.abs(v))), -0.8, 0.8) * this.back : 0
      for (const [bone, phase] of d.legs) {
        const len = this.rest[bone]!.y; step(this.cycle + phase, duty, stride, len, foot, d.high ?? 0.07, S)
        const a = this.airborne ? (phase % 1 < 0.5 ? 0.7 : -0.7) : S.angle * m
        this.rot(bone, -a * Math.cos(turn), 0, a * Math.sin(turn)); this.shift(bone, 0, ((reachOf(a, len, foot) - len) * (this.airborne ? 0 : 1) + S.lift * m) / px)
      }
      this.shift('body', 0, low / px + Math.sin(this.time * 2.1) * 0.12 * (1 - m))
    }
    d.pose?.(this)
    // Tips over its side, lies there and folds into the ground.
    const f = smooth(this.fallen * 2.6), out = smooth((this.fallen - 0.72) / 0.28), r = this.bones.root!
    r.rotation.set(0, 0, f * 1.5708); r.position.y = f * this.radius * 0.72; r.scale.setScalar(Math.max(0.001, 1 - out))
    relight(this.mat, V.copy(this.object.position).setY(this.object.position.y + this.height * 0.6), dt)
  }
  override dispose() { this.object.removeFromParent(); this.mesh.skeleton.dispose(); this.mat.dispose() }
}

// ---- Shared pieces -----------------------------------------------------------

const eyes = (p: SkinPen, x: number, y: number, c: ColorLike, dark: ColorLike = '#1d1719', shine = 0) => { p.dot(x, y, dark).dot(p.w - 1 - x, y, dark).dot(x, y + 1, c, shine).dot(p.w - 1 - x, y + 1, c, shine) }
const fur = (c: ColorLike, grain = 0.12): Paint => (p, f) => { p.cloth(c, grain, f === 'top' ? 0 : 0.18); if (f !== 'top' && f !== 'bottom') for (let x = 0; x < p.w; x++) if (p.rng.chance(0.45)) p.mul(x, p.h - 1, 0.8).mul(x, p.h - 2, 0.9) }
/** Fewer and softer flashes, for people who asked their system or the game for less movement. blockHerd keeps it up to date. */
export const quiet = { on: typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches }
/** Legs of a four-legged animal: front pair, back pair. */
const four = (x: number, front: number, back: number, len: number): Record<string, Bone> => ({ fl: ['root', x, len, front], fr: ['root', -x, len, front], bl: ['root', x, len, back], br: ['root', -x, len, back] })
const TROT = [['fl', 0], ['br', 0.04], ['fr', 0.5], ['bl', 0.54]] as const

// ---- By day ------------------------------------------------------------------

const WOOLS = ['#ece2cd', '#9c8a78', '#c98f62', '#6e665f'] as const
defineBeast('woolly', {
  px: PX, height: 1.3, radius: 0.46, vary: 4, stride: 0.5, duty: 0.6, foot: 1.5, high: 0.06,
  bones: { root: [null, 0, 0, 0], body: ['root', 0, 13, 0], head: ['body', 0, 17, 8], ...four(4, 6, -6, 9) }, legs: TROT,
  skin(r, add) {
    const w = WOOLS[r.int(0, 3)]!, face = '#4a382f'
    const fleece: Paint = (p, f) => { p.cloth(w, 0.07, 0.2); for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) { const c = (x + Math.floor(y / 2) * 2) % 4; if (y % 2 && c === 0) p.mul(x, y, 0.82); else if (!(y % 2) && c === 1) p.mul(x, y, 1.1) } if (f !== 'top' && f !== 'bottom') for (let x = 0; x < p.w; x++) if ((x >> 1) % 2) p.mul(x, p.h - 1, 0.7) }
    add('body', [0, 14, -1], [13, 10, 17], fleece); add('body', [0, 19.4, -1], [10, 2, 13], fleece, 0.2); add('body', [0, 12, -9.8], [4, 5, 2], fleece)
    add('head', [0, 18, 11], [7, 8, 7], (p, f) => { p.cloth(face, 0.08); if (f === 'front') { eyes(p, 1, 3, '#d99a3c'); p.rect(2, 6, 3, 2, tint(face, 1.35)).dot(2, 6, tint(face, 0.5)).dot(4, 6, tint(face, 0.5)) } })
    // The fringe hangs into the eyes.
    add('head', [0, 21.6, 11.4], [8, 3, 7], (p, f) => { fleece(p, f) }, 0.15); add('head', [-1.4, 19.6, 14.9], [2, 2, 1], w)
    for (const s of [1, -1]) { add('head', [s * 5, 19.6, 10], [3, 2, 2], '#d8c39a', 0.05); add('head', [s * 6.2, 17.6, 10.8], [2, 4, 2], '#c7ae80'); add('head', [s * 6.2, 16, 12.6], [2, 2, 2], '#e6d6b2', -0.1); add(s > 0 ? 'fl' : 'fr', [s * 4, 5, 6], [3, 10, 3], face); add(s > 0 ? 'bl' : 'br', [s * 4, 5, -6], [3, 10, 3], face) }
  },
  pose(b) { b.rot('head', b.lookX * 0.8 + b.ease * 1.05 + b.hurting * -0.3 + Math.sin(b.time * 7) * 0.08 * b.ease, b.lookY * (1 - b.ease), Math.sin(b.time * 0.8) * 0.03); b.shift('head', 0, -b.ease * 4.5 + Math.sin(b.cycle * TAU * 2) * 0.3 * b.walk, b.ease * 1.5) },
})

defineBeast('rootling', {
  px: PX, height: 0.95, radius: 0.36, vary: 3, stride: 0.38, duty: 0.55, foot: 1.5, high: 0.05,
  bones: { root: [null, 0, 0, 0], body: ['root', 0, 9, 0], head: ['body', 0, 11, 7], tail: ['body', 0, 13, -7], ...four(2.8, 4.6, -5, 6) }, legs: TROT,
  skin(r, add) {
    const c = ['#96552f', '#7a5a48', '#a86a35'][r.int(0, 2)]!, line = blend(c, '#f0d3a0', 0.72), dark = tint(c, 0.55)
    add('body', [0, 10.5, -1], [9, 9, 15], (p, f) => { p.cloth(c, 0.1, 0.22); if (f === 'left' || f === 'right') for (const y of [2, 5]) for (let x = 1; x < p.w - 2; x++) if ((x + y) % 6 !== 5) p.dot(x, y, tint(line, 0.94 + p.rng.next() * 0.12)); if (f === 'top') for (const x of [1, 7]) for (let y = 1; y < p.h - 1; y++) if (y % 5) p.dot(x, y, line) })
    add('body', [0, 15.4, 0], [3, 2, 13], (p, f) => { p.cloth(dark, 0.14); if (f === 'left' || f === 'right') for (let x = 0; x < p.w; x += 2) p.dot(x, 0, tint(dark, 1.5)) })
    add('head', [0, 11, 9.6], [7, 7, 6], (p, f) => { p.cloth(c, 0.09, 0.15); if (f === 'front') { eyes(p, 0, 1, '#2a1c18', '#f4ead8'); p.rect(3, 0, 1, 3, dark) } })
    add('head', [0, 9.4, 13.6], [4, 3, 3], (p, f) => { p.cloth(tint(c, 1.15), 0.06); if (f === 'front') p.cloth('#d99a86', 0.04).dot(0, 1, '#6b3b33').dot(3, 1, '#6b3b33') })
    for (const s of [1, -1]) { add('head', [s * 2.7, 8.6, 13], [1, 2, 1], '#f4ead2'); add('head', [s * 3.4, 15, 8.4], [2, 3, 1], dark, 0, [0, 0, s * -0.35]); add(s > 0 ? 'fl' : 'fr', [s * 2.8, 3.5, 4.6], [3, 7, 3], dark); add(s > 0 ? 'bl' : 'br', [s * 2.8, 3.5, -5], [3, 7, 3], dark) }
    add('tail', [0, 13, -9.4], [1, 1, 4], c); add('tail', [0, 12.6, -11.6], [2, 2, 1], dark)
  },
  pose(b) { b.rot('head', b.lookX * 0.7 + b.ease * 0.75 + Math.sin(b.time * 9) * 0.1 * b.ease - b.hurting * 0.3, b.lookY * (1 - b.ease) + Math.sin(b.time * 5) * 0.12 * b.ease); b.shift('head', 0, -b.ease * 2.5); b.rot('tail', 0.3, Math.sin(b.time * (4 + b.walk * 8)) * 0.5) },
})

defineBeast('clucker', {
  px: PX, height: 0.8, radius: 0.26, vary: 3, stride: 0.22, duty: 0.6, foot: 1.2, high: 0.05,
  bones: { root: [null, 0, 0, 0], body: ['root', 0, 7, 0], head: ['body', 0, 10, 3], wingL: ['body', 3.5, 11, 0], wingR: ['body', -3.5, 11, 0], tail: ['body', 0, 11, -4], legL: ['root', 1.6, 5, 0.4], legR: ['root', -1.6, 5, 0.4] }, legs: [['legL', 0], ['legR', 0.5]],
  skin(r, add) {
    const c = ['#4d6f8a', '#8a5f7c', '#6d7f4a'][r.int(0, 2)]!, dots = '#e8edf0', crest = '#e8643c', gold = '#e9b13c'
    const speckle: Paint = (p) => { p.cloth(c, 0.08, 0.16); for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if ((x * 2 + y * 3) % 7 === 0) p.dot(x, y, blend(c, dots, 0.75)) }
    add('body', [0, 8.5, 0], [7, 7, 8], (p, f) => { speckle(p, f); if (f === 'front') p.cloth('#efe6d2', 0.05, 0.1, 1, 2, 5, 5) }); add('body', [0, 11.9, 2.6], [5, 2, 3], c, 0.1)
    add('head', [0, 13.5, 4], [4, 7, 4], (p, f) => { p.cloth(tint(c, 0.82), 0.06); if (f !== 'top' && f !== 'bottom') p.cloth('#efe6d2', 0.05, 0, 0, 1, p.w, 3); if (f === 'left' || f === 'right') p.rect(f === 'left' ? 1 : p.w - 2, 2, 1, 1, '#1d1719') })
    add('head', [0, 14.4, 7], [2, 2, 2], (p, f) => { p.cloth(gold, 0.05); if (f === 'front' || f === 'left' || f === 'right') p.rect(0, 1, p.w, 1, tint(gold, 0.72)) }); add('head', [0, 12.6, 6.3], [2, 2, 1], crest, -0.1)
    for (const [z, h] of [[5.4, 3], [4, 5], [2.4, 4]] as const) add('head', [0, 16.8 + h / 2, z], [1, h, 1], crest, 0.15, [-0.25, 0, 0])
    for (const s of [1, -1]) { add(s > 0 ? 'wingL' : 'wingR', [s * 4, 9, -0.4], [1, 5, 6], (p, f) => { speckle(p, f); for (let x = 0; x < p.w; x++) p.mul(x, p.h - 1, 0.7) }); add(s > 0 ? 'legL' : 'legR', [s * 1.6, 3, 0.4], [1, 6, 1], gold); add(s > 0 ? 'legL' : 'legR', [s * 1.6, 0.5, 1], [3, 1, 3], tint(gold, 0.88)) }
    for (const x of [-2, 0, 2]) add('tail', [x, 14 - Math.abs(x) * 0.4, -5.4], [2, 7, 1], (p) => { p.cloth(x ? c : tint(c, 0.8), 0.07); p.rect(0, 0, 2, 1, dots) }, 0, [-0.5, 0, x * -0.16])
  },
  pose(b) {
    const bob = Math.sin(b.cycle * TAU * 2) * b.walk, flap = b.airborne ? Math.sin(b.time * 38) * 0.7 + 0.8 : Math.max(0, Math.sin(b.time * 0.7) - 0.96) * 14 * (0.5 + 0.5 * Math.sin(b.time * 30)) + b.hurting * 0.9
    b.rot('head', b.lookX * 0.6 + b.ease * (1.5 + Math.max(0, Math.sin(b.time * 11)) * 0.35), b.lookY * (1 - b.ease), Math.sin(b.time * 1.1) > 0.55 ? 0.3 : 0); b.shift('head', 0, -b.ease * 1.5, bob * 0.9 + b.ease * 1)
    b.rot('wingL', 0, 0, flap); b.rot('wingR', 0, 0, -flap); b.rot('tail', bob * 0.12, Math.sin(b.time * 2) * 0.05)
  },
})

defineBeast('longear', {
  px: PX, height: 0.9, radius: 0.28, vary: 3,
  bones: { root: [null, 0, 0, 0], body: ['root', 0, 4, -3], head: ['body', 0, 9.5, 4], earL: ['head', 1.6, 15, 3.4], earR: ['head', -1.6, 15, 3.4], front: ['body', 0, 6, 3.6], hindL: ['root', 2.8, 5, -4], hindR: ['root', -2.8, 5, -4] },
  skin(r, add) {
    const c = ['#c2a06f', '#a39688', '#e4dccb'][r.int(0, 2)]!, belly = '#f3ead8', tip = tint(c, 0.5)
    add('body', [0, 7, -1], [6, 6, 11], (p, f) => { fur(c)(p, f); if (f === 'bottom') p.cloth(belly); if (f === 'left' || f === 'right') p.cloth(belly, 0.06, 0, 0, 5, p.w, 1) }); add('body', [0, 8.6, -6.9], [3, 3, 2], belly, 0.2)
    add('head', [0, 12, 5.6], [5, 6, 6], (p, f) => { p.cloth(c, 0.08, 0.1); if (f === 'front') { p.rect(1, 3, 3, 3, belly).dot(2, 3, '#c9705f').dot(2, 5, '#8a5a4a'); p.dot(0, 1, '#1d1719').dot(4, 1, '#1d1719').dot(0, 2, '#7a4630').dot(4, 2, '#7a4630') } })
    for (const s of [1, -1]) {
      add(s > 0 ? 'earL' : 'earR', [s * 1.6, 19.5, 3.4], [2, 9, 1], (p, f) => { p.cloth(c, 0.06); p.rect(0, 0, p.w, 2, tip); if (f === 'front') p.rect(0, 3, 2, 5, '#dba48f') }); add('front', [s * 1.8, 2.8, 4.4], [2, 6, 2], c)
      add(s > 0 ? 'hindL' : 'hindR', [s * 3, 4, -3.6], [2, 5, 5], fur(tint(c, 0.94))); add(s > 0 ? 'hindL' : 'hindR', [s * 3, 0.9, -2], [2, 2, 7], belly)
    }
  },
  pose(b) {
    // Hops: the body flies an arc and the long feet push and tuck.
    const v = b.pace; b.cycle += (0.7 + v * 0.62) * b.walk * b.dt
    const u = b.cycle % 1, fly = b.airborne ? 0.5 : u < 0.62 ? u / 0.62 : 0, up = Math.sin(fly * Math.PI) * b.walk, tilt = b.airborne ? -0.25 : Math.cos(fly * Math.PI) * (fly > 0 ? 1 : 0) * b.walk
    b.shift('body', 0, up * 4.2 + Math.sin(b.time * 3) * 0.1); b.rot('body', -tilt * 0.34 - (1 - b.walk) * 0.12 + b.ease * 0.2)
    for (const h of ['hindL', 'hindR']) { b.shift(h, 0, up * 3.6); b.rot(h, up * 0.95 - tilt * 0.25) }
    b.rot('front', -up * 0.9 + tilt * 0.5); b.rot('head', b.lookX * 0.7 + tilt * 0.25 + b.ease * 0.7, b.lookY); const twitch = Math.sin(b.time * 1.9) > 0.93 ? Math.sin(b.time * 40) * 0.2 : 0
    b.rot('earL', -0.12 - up * 0.75 - b.hurting * 0.8, 0, -0.1 + twitch); b.rot('earR', -0.05 - up * 0.7 - b.hurting * 0.8, 0, 0.14)
  },
})

// ---- By night ----------------------------------------------------------------

/** A heap of mud and moss with fists down to the ground and one amber eye. Slow. */
defineBeast('trudger', {
  px: PX, height: 1.95, radius: 0.42, vary: 2, stride: 0.62, duty: 0.62, foot: 3, high: 0.07,
  bones: { root: [null, 0, 0, 0], body: ['root', 0, 12, 0], head: ['body', 0, 27, 4], armL: ['body', 9.5, 27, 1], armR: ['body', -9.5, 27, 1], legL: ['root', 4, 11, 0], legR: ['root', -4, 11, 0] }, legs: [['legL', 0], ['legR', 0.5]],
  skin(r, add) {
    const mud = '#5d4a3b', moss = r.int(0, 1) ? '#6f8a3d' : '#4f7a4a', eye = '#ffb52e'
    const clod: Paint = (p, f) => { p.cloth(mud, 0.13, 0.25); p.specks(tint(mud, 0.68), 0.1).specks('#8b7f72', 0.05); if (f === 'top') p.cloth(moss, 0.12); else if (f !== 'bottom') for (let x = 0; x < p.w; x++) { const n = 1 + p.rng.int(0, 3); for (let y = 0; y < n; y++) p.dot(x, y, tint(moss, 1.08 - y * 0.1 + p.rng.next() * 0.1)) } }
    add('body', [0, 21, 0], [15, 13, 10], clod); add('body', [0, 13.5, 0], [11, 5, 8], (p) => p.cloth(mud, 0.13, 0.2).specks(tint(mud, 0.68), 0.12)); add('body', [0, 28.4, -1.6], [11, 3, 8], clod)
    add('head', [0, 26.6, 7], [9, 7, 6], (p, f) => { clod(p, f); if (f === 'front') { p.rect(2, 2, 5, 3, '#1b1411'); p.rect(3, 2, 3, 3, eye, 0.75).dot(4, 3, '#fff1bf', 1); p.rect(2, 6, 5, 1, tint(mud, 0.5)) } })
    add('head', [0, 30.4, 6.6], [10, 1, 7], (p) => p.cloth(moss, 0.14))
    for (const s of [1, -1]) {
      const L = s > 0 ? 'L' : 'R'
      add(`arm${L}`, [s * 9.6, 19.5, 1], [5, 17, 6], clod); add(`arm${L}`, [s * 9.7, 9.6, 1.4], [6, 6, 7], (p) => p.cloth(tint(mud, 0.9), 0.14).specks('#8b7f72', 0.16).edge(0.8), 0.3)
      add(`leg${L}`, [s * 4, 6, 0], [6, 12, 6], (p) => p.cloth(tint(mud, 0.84), 0.13, 0.2))
    }
    // Mushrooms on the left shoulder and roots under the coat.
    for (const [x, z, h] of [[7, -1, 3], [5, -3.4, 4], [8, -3.6, 2]] as const) { add('body', [x, 29 + h / 2, z], [1, h, 1], '#e8dcc6'); add('body', [x, 29.6 + h, z], [3, 2, 3], (p, f) => { p.cloth('#b9523f', 0.08); if (f !== 'bottom') p.dot(1, 0, '#f3e6d2').dot(2, 1, '#f3e6d2') }) }
  },
  pose(b) {
    const s = Math.sin(b.cycle * TAU) * b.walk, up = Math.max(0, -b.strike), hit = Math.max(0, b.strike)
    b.rot('body', 0.14 - up * 0.3 + hit * 0.5 - b.hurting * 0.25, s * 0.12, Math.cos(b.cycle * TAU) * 0.07 * b.walk)
    b.rot('head', b.lookX * 0.6 - 0.1 - hit * 0.3, b.lookY * 0.8 - s * 0.1, Math.sin(b.time * 0.9) * 0.05)
    b.rot('armL', -0.12 - s * 0.35 - up * 2.7 - hit * 0.9, 0, 0.06 + up * 0.2); b.rot('armR', -0.12 + s * 0.35 - up * 2.7 - hit * 0.9, 0, -0.06 - up * 0.2)
  },
})

/** Long, low and quick, with quills and a mouth full of light. It leaps. */
defineBeast('springer', {
  px: PX, height: 0.85, radius: 0.42, stride: 0.62, duty: 0.45, foot: 1.5, high: 0.12,
  bones: { root: [null, 0, 0, 0], body: ['root', 0, 9, 0], head: ['body', 0, 12, 8], jaw: ['head', 0, 10, 9], quills: ['body', 0, 14, -3], tail: ['body', 0, 12, -10], tip: ['tail', 0, 12, -18], ...four(4.4, 6, -7, 8) }, legs: [['fl', 0], ['fr', 0.14], ['bl', 0.52], ['br', 0.62]],
  skin(_, add) {
    const c = '#a65a3a', back = '#5e3527', lit = '#ffe6a6'
    const hide: Paint = (p, f) => { p.cloth(c, 0.1, 0.2); if (f === 'top') { p.cloth(back, 0.12); for (let y = 1; y < p.h; y += 3) p.dot(p.w >> 1, y, lit, 0.5).dot((p.w >> 1) - 1, y, lit, 0.5) } else if (f !== 'bottom') for (let x = 0; x < p.w; x++) if (x % 3 === 0) p.dot(x, 1, back).dot(x, 2, back) }
    add('body', [0, 11, 1], [8, 6, 12], hide); add('body', [0, 11.4, -7.4], [7, 5, 6], hide)
    add('head', [0, 13, 12], [9, 4, 8], (p, f) => { hide(p, f); if (f === 'front') { p.rect(1, 1, 2, 2, lit, 0.9).rect(6, 1, 2, 2, lit, 0.9).dot(2, 2, '#2b1512').dot(6, 2, '#2b1512') } if (f === 'bottom') p.cloth('#6b1f24') })
    for (const x of [-3, -1, 1, 3]) add('head', [x, 10.6, 15.6], [1, 1, 1], '#f2ead8', 0.1)
    add('jaw', [0, 10.2, 12.4], [8, 2, 7], (p, f) => { p.cloth(c, 0.1); if (f === 'top') p.cloth('#b8433c', 0.05).rect(1, 1, 6, 4, '#d8605a', 0.12) }); for (const s of [1, -1]) add('head', [s * 4.8, 16.4, 9], [1, 5, 3], back, 0, [-0.5, 0, s * -0.4])
    for (let i = 0; i < 5; i++) for (const s of [1, -1]) add('quills', [s * (1.6 + (i % 2)), 16.5 - i * 0.35, 3 - i * 3], [1, 7 - (i >> 1), 1], (p) => { p.cloth(back, 0.1); p.dot(0, 0, lit, 0.7).dot(0, 1, lit, 0.3) }, 0.05, [-0.75, 0, s * -0.3])
    add('tail', [0, 12, -14], [3, 3, 8], hide); add('tip', [0, 12, -20.5], [2, 2, 6], hide); add('tip', [0, 12, -24], [4, 4, 2], (p) => p.rect(0, 0, 4, 4, lit, 0.7))
    for (const [n, x, z] of [['fl', 4.4, 6], ['fr', -4.4, 6], ['bl', 4.4, -7], ['br', -4.4, -7]] as const) { const hind = n[0] === 'b'; add(n, [x, 6, z], [3, 8, hind ? 5 : 3], c, 0.1); add(n, [x, 1, z + 1], [3, 2, 5], (p, f) => { p.cloth(back, 0.08); if (f === 'front') p.dot(0, 1, '#f2ead8').dot(2, 1, '#f2ead8') }) }
  },
  pose(b) {
    const w = b.walk, g = Math.sin(b.cycle * TAU), low = Math.max(b.ease, Math.max(0, -b.strike)), hit = Math.max(0, b.strike)
    b.shift('body', 0, g * 0.8 * w - low * 3.4 + (b.airborne ? 1 : 0), -low * 1.5); b.rot('body', b.airborne ? -clamp(b.rising * 0.09, -0.6, 0.6) : low * 0.18 + Math.cos(b.cycle * TAU) * 0.08 * w, 0, 0)
    b.rot('head', b.lookX - low * 0.35 - hit * 0.3, b.lookY); b.rot('jaw', 0.12 + low * 0.75 + (b.airborne ? 0.8 : 0) + hit * 0.7 + Math.max(0, Math.sin(b.time * 1.3)) * 0.06)
    b.rot('quills', -low * 0.45 + Math.sin(b.time * 30) * 0.05 * low, 0, 0); b.rot('tail', low * 0.7 + 0.15 - (b.airborne ? 0.4 : 0), Math.sin(b.time * 2.6 + b.cycle * 6) * 0.35); b.rot('tip', low * 0.6, Math.sin(b.time * 2.6 - 0.8 + b.cycle * 6) * 0.4)
  },
})

/** A thin robe with a lantern for a head. It keeps away and throws burning coal. */
defineBeast('lampling', {
  px: PX, height: 2.05, radius: 0.34,
  bones: { root: [null, 0, 0, 0], body: ['root', 0, 4, 0], hem: ['body', 0, 14, 0], neck: ['body', 0, 27, 0], head: ['neck', 0, 35, 4], armL: ['body', 5, 25, 0], armR: ['body', -5, 25, 0] },
  skin(_, add) {
    const robe = '#26454d', dark = '#182c34', brassy = '#b98a3f', fire = '#ff9b2e'
    const drape: Paint = (p, f) => { p.cloth(robe, 0.08, 0.35); if (f !== 'top' && f !== 'bottom') { for (let x = 1; x < p.w; x += 2) for (let y = 0; y < p.h; y++) p.mul(x, y, 0.84); for (let x = 0; x < p.w; x++) if (p.rng.chance(0.4)) p.dot(x, p.h - 1, dark) } }
    add('body', [0, 21, 0], [8, 11, 6], drape); add('hem', [0, 12, 0], [9, 8, 7], drape, 0.3); add('hem', [0, 5.6, 0], [11, 6, 9], drape, 0.3); for (const [x, z] of [[-4, 2], [3, -3], [0, 4], [4.4, 1]] as const) add('hem', [x, 1.6, z], [2, 3, 2], dark)
    add('body', [0, 26.6, 0], [10, 2, 7], (p) => p.cloth(brassy, 0.08), 0.1); add('neck', [0, 30, -1.4], [2, 8, 2], '#3c3029', 0, [0.1, 0, 0]); add('neck', [0, 34.2, 1.6], [2, 2, 8], '#3c3029')
    // The lantern hangs from the crook in front of the chest.
    add('head', [0, 32.6, 5], [1, 3, 1], brassy); add('head', [0, 30.6, 5], [8, 1, 8], brassy, 0.3); add('head', [0, 31.8, 5], [5, 1, 5], brassy)
    add('head', [0, 26.4, 5], [6, 7, 6], (p, f) => { if (f === 'top' || f === 'bottom') { p.cloth(fire); return } for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) p.dot(x, y, blend('#ffe9a8', fire, clamp(Math.abs(x - 2.5) / 3 + (6 - y) * 0.09)), 0.9); if (f === 'front') { p.rect(1, 2, 1, 2, '#3a1a10').rect(4, 2, 1, 2, '#3a1a10').rect(2, 5, 2, 1, '#3a1a10') } })
    for (const x of [1, -1]) for (const z of [1, -1]) add('head', [x * 3.2, 26.4, 5 + z * 3.2], [1, 7, 1], brassy, 0.1); add('head', [0, 22.4, 5], [8, 1, 8], brassy, 0.3)
    for (const s of [1, -1]) { const L = s > 0 ? 'armL' : 'armR'; add(L, [s * 5.6, 20, 0], [3, 10, 4], drape, 0.15); add(L, [s * 5.6, 14, 0], [2, 3, 2], '#cdb591') }
  },
  pose(b) {
    const up = Math.max(0, -b.strike), hit = Math.max(0, b.strike), t = b.time, v = clamp(b.pace * 0.12, 0, 0.3)
    b.shift('body', 0, 1 + Math.sin(t * 1.8) * 0.8); b.rot('body', v - up * 0.16 + hit * 0.25 - b.hurting * 0.3, 0, Math.sin(t * 1.1) * 0.03); b.rot('hem', v * 0.9 + Math.sin(t * 2.3) * 0.05, 0, Math.sin(t * 1.7) * 0.06)
    b.rot('neck', b.lookX * 0.3 - up * 0.2, b.lookY * 0.7); b.rot('head', -v * 0.8 + Math.sin(t * 2.7) * 0.1 + hit * 0.5, b.lookY * 0.2, Math.sin(t * 1.9) * 0.12); b.bones.head!.scale.setScalar(1 + up * 0.22)
    b.rot('armL', -0.5 - v - up * 0.5, 0, 0.18); b.rot('armR', -0.3 - up * 2.5 - hit * 1.3, 0, -0.14 - up * 0.2)
  },
})

// ---- In the dark ---------------------------------------------------------------

/** Looks like a rock with a vein in it until somebody comes near in the dark. */
defineBeast('lurker', {
  px: 1 / 16, height: 1.05, radius: 0.46, stride: 0.42, duty: 0.55, foot: 1, high: 0.1,
  bones: { root: [null, 0, 0, 0], body: ['root', 0, 4, 0], lid: ['body', 0, 10, -6], legA: ['root', 6, 6, 4.4], legB: ['root', -6, 6, 4.4], legC: ['root', 6.6, 6, 0], legD: ['root', -6.6, 6, 0], legE: ['root', 6, 6, -4.4], legF: ['root', -6, 6, -4.4] },
  legs: [['legA', 0], ['legB', 0.5], ['legC', 0.5], ['legD', 0], ['legE', 0.06], ['legF', 0.56]],
  skin(_, add) {
    const rock = '#8b8d93', vein = '#54e0d4'
    const stone: Paint = (p, f) => { p.cloth(rock, 0.07, 0.06); for (let n = 0; n < p.w * p.h * 0.05; n++) { const x = p.rng.int(0, p.w - 3), y = p.rng.int(0, p.h - 1), k = p.rng.chance(0.6) ? 0.8 : 1.14, l = p.rng.int(2, 4); for (let i = 0; i < l; i++) p.mul(x + i, y, k) } if (f !== 'bottom') for (let n = 0; n < p.w * p.h * 0.022; n++) { const x = p.rng.int(1, p.w - 3), y = p.rng.int(0, p.h - 2); p.rect(x, y, 2, 1, vein, 0.55).dot(x + 1, y + 1, tint(vein, 0.7), 0.4) } }
    const maw = (p: SkinPen) => { p.cloth('#57222e', 0.1, -0.2) }
    add('body', [0, 6.6, 0], [14, 6, 14], (p, f) => { if (f === 'top') { maw(p); return } stone(p, f) }); add('lid', [0, 12.1, 0], [14, 5, 14], (p, f) => { if (f === 'bottom') maw(p); else stone(p, f) }, 0.05)
    // Teeth and eyes are inside and only show when the lid is up.
    for (const x of [-5, -2.6, 0, 2.6, 5]) { add('body', [x, 9.8, 6], [1, 2, 1], '#efe8d6', 0.1); add('lid', [x + 1.2, 9.2, 6.2], [1, 2, 1], '#efe8d6', 0) }
    for (const s of [1, -1]) add('body', [s * 3, 10.4, 1], [3, 3, 3], (p, f) => { p.rect(0, 0, 3, 3, '#d9fff7', 0.9); if (f === 'front') p.dot(1, 1, '#10302f').dot(1, 2, '#10302f') })
    for (const [n, x, z] of [['legA', 6, 4.4], ['legB', -6, 4.4], ['legC', 6.6, 0], ['legD', -6.6, 0], ['legE', 6, -4.4], ['legF', -6, -4.4]] as const) { const s = Math.sign(x); add(n, [x + s * 1.6, 5.4, z], [4, 2, 2], '#5e6067'); add(n, [x + s * 3.2, 2.8, z], [2, 6, 2], (p) => { p.cloth('#6d6f77', 0.08); p.rect(0, 4, p.w, 2, '#3f4046') }) }
  },
  pose(b) {
    // mood 1 is closed: legs folded in, lid down, on the ground.
    const o = 1 - b.ease, up = Math.max(0, -b.strike), hit = Math.max(0, b.strike), chew = (0.24 + Math.sin(b.time * 5) * 0.05 + up * 0.75 - hit * 0.3 + b.hurting * 0.3) * o
    b.shift('body', 0, -3.6 * b.ease + Math.sin(b.cycle * TAU * 2) * 0.35 * b.walk * o + hit * 1.5, hit * 5 - up * 3); b.rot('body', -up * 0.25 + hit * 0.1, b.lookY * 0.5 * o); b.rot('lid', -Math.max(0, chew))
    for (const n of ['legA', 'legB', 'legC', 'legD', 'legE', 'legF']) b.bones[n]!.scale.setScalar(Math.max(0.02, smooth(o * 1.4 - 0.2)))
  },
})

// ---- The finale -----------------------------------------------------------------

/** As tall as a house. Old rock with a small tree, moss and crystals on its back. */
defineBeast('mossback', {
  px: 0.12, height: 4.1, radius: 1.35, stride: 1.7, duty: 0.6, foot: 3.5, high: 0.24,
  bones: { root: [null, 0, 0, 0], body: ['root', 0, 11, 0], head: ['body', 0, 24, 8], jaw: ['head', 0, 21.5, 9], armL: ['body', 10.5, 25, 3], armR: ['body', -10.5, 25, 3], legL: ['root', 5, 10, -2], legR: ['root', -5, 10, -2], tree: ['body', -2, 29, -5] }, legs: [['legL', 0], ['legR', 0.5]],
  skin(_, add) {
    const rock = '#6f6c6a', moss = '#5f8a3c', lit = '#ffb347', gem = '#ff8f3a', bark = '#5e4430'
    const slab: Paint = (p, f) => { p.cloth(rock, 0.09, 0.28); for (let n = 0; n < p.w * p.h * 0.05; n++) { const x = p.rng.int(0, p.w - 2), y = p.rng.int(0, p.h - 1), k = p.rng.chance(0.65) ? 0.74 : 1.15, l = p.rng.int(2, 5); for (let i = 0; i < l; i++) p.mul(x + (i % 3), y + Math.floor(i / 3), k) } if (f === 'top') p.cloth(moss, 0.13); else if (f !== 'bottom') for (let x = 0; x < p.w; x++) { const n = p.rng.int(0, 3); for (let y = 0; y < n; y++) p.dot(x, y, tint(moss, 1.05 - y * 0.12)) } }
    add('body', [0, 22, 1], [18, 11, 14], slab); add('body', [0, 14, -1], [13, 7, 11], slab); add('body', [0, 28, -3], [13, 3, 10], slab)
    add('body', [0, 21, 8.2], [6, 6, 1], (p, f) => { p.cloth(tint(rock, 0.55), 0.06); if (f === 'front') for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) { const d = Math.abs(x - 2.5) + Math.abs(y - 2.5); if (d < 3.1) p.dot(x, y, blend('#fff0b8', lit, d / 3), 0.95) } })
    add('head', [0, 24, 11.4], [10, 6, 8], (p, f) => { slab(p, f); if (f === 'front') { p.rect(1, 2, 2, 2, lit, 0.95).rect(7, 2, 2, 2, lit, 0.95); p.dot(4, 1, lit, 0.7).dot(5, 1, lit, 0.7); p.rect(1, 1, 2, 1, tint(rock, 0.5)).rect(7, 1, 2, 1, tint(rock, 0.5)) } }); add('jaw', [0, 20, 12], [9, 3, 8], (p, f) => { slab(p, f); if (f === 'top') p.cloth('#5a2c22') })
    for (const s of [1, -1]) { add('jaw', [s * 3.4, 22.4, 15.2], [2, 3, 1], '#e8dcc0'); add('head', [s * 5.8, 26.8, 9], [3, 3, 3], tint(rock, 0.85), 0, [0, 0, s * 0.4]) }
    for (const s of [1, -1]) {
      const L = s > 0 ? 'L' : 'R'
      add(`arm${L}`, [s * 11.6, 18.5, 3], [6, 15, 7], slab, 0.1); add(`arm${L}`, [s * 12, 7.6, 3.6], [8, 8, 9], (p, f) => { slab(p, f); p.edge(0.78) }, 0.2); add(`arm${L}`, [s * 12, 25.6, 3], [8, 4, 9], slab, 0.2)
      add(`leg${L}`, [s * 5, 5.6, -2], [7, 11, 7], (p) => p.cloth(tint(rock, 0.86), 0.12, 0.25).specks(tint(rock, 0.6), 0.1)); add(`leg${L}`, [s * 5, 1.4, -0.6], [8, 3, 10], slab)
    }
    for (const [x, z, h, t] of [[4.6, -4, 9, -0.35], [7, -6.6, 6, -0.6], [2.6, -8, 7, -0.1]] as const) add('body', [x, 29 + h / 2 - 1, z], [3, h, 3], (p) => { for (let y = 0; y < p.h; y++) for (let i = 0; i < p.w; i++) p.dot(i, y, blend('#ffe2a6', gem, clamp(y / p.h + (i === 0 ? 0.25 : 0))), 0.62 - (y / p.h) * 0.45) }, 0, [-0.35, 0, t])
    add('tree', [-2, 32, -5], [2, 8, 2], bark); for (const [y, w, c] of [[36.5, 11, '#3f6f38'], [40, 8, '#4a7f3e'], [43, 5, '#5a9147']] as const) add('tree', [-2, y, -5], [w, 3, w], (p) => p.cloth(c, 0.2, 0.2).specks(tint(c, 0.6), 0.14))
  },
  pose(b) {
    const s = Math.sin(b.cycle * TAU) * b.walk, up = Math.max(0, -b.strike), hit = Math.max(0, b.strike), breath = Math.sin(b.time * 1.4) * 0.02
    b.rot('body', 0.1 + breath - up * 0.32 + hit * 0.5, s * 0.08, Math.cos(b.cycle * TAU) * 0.05 * b.walk); b.shift('body', 0, -hit * 2 + up * 0.8)
    b.rot('head', b.lookX * 0.8 - 0.06 + up * 0.15 - hit * 0.35, b.lookY * 0.8, 0); b.rot('jaw', 0.05 + up * 0.55 + b.hurting * 0.3 + Math.max(0, breath) * 2); b.rot('tree', -s * 0.05 + b.hurting * 0.15 + up * 0.1, 0, Math.sin(b.time * 1.1) * 0.03)
    // mood 1 throws with one arm, mood 0 comes down with both.
    const one = b.ease
    b.rot('armL', -0.1 - s * 0.32 - (up * 2.75 + hit * 0.75) * (1 - one), 0, 0.05 + up * 0.15); b.rot('armR', -0.1 + s * 0.32 - up * 2.75 - hit * (0.75 + one * 0.6), 0, -0.05 - up * 0.15)
  },
})

/** Only the body, for a game with a brain of its own: ctx.mobs.add({ body: boxBeast('woolly'), at, think }). */
export const boxBeast = (kind: string, seed = 1) => new BoxBeast({ kind, seed })
