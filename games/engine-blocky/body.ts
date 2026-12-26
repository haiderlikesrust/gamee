import * as THREE from 'three'
import { Character, type Clip, type JointName } from '../engine/character'
import type { Creature } from '../engine/creatures'
import { angleDelta, clamp, lerp, Rng, smooth, TAU, type ColorLike, type Vec3 } from '../engine/math'
import type { Weapon } from '../engine/models'
import { STANCES, type StancePose } from '../engine/weapons-kit'
import { asClay, blend, SkinPen, PX, reachOf, relight, skinMesh, skinOf, step, tint, type BoxPart, type Face, type LifeMaterial, type Step } from './life'

// People made of boxes. A BoxBody is a Character: every clip, weapon, camera and
// brain of the engine takes it. Only the shape and the way it moves are its own:
// stiff arms and legs that turn in the shoulder and the hip.

const J = ['hips', 'spine', 'chest', 'neck', 'head', 'armL', 'foreL', 'handL', 'armR', 'foreR', 'handR', 'legL', 'shinL', 'footL', 'legR', 'shinR', 'footR'] as const
const JI = Object.fromEntries(J.map((n, i) => [n, i * 3])) as Record<JointName, number>
const ROOT = J.length * 3

interface Dim { H: number; k: number; head: number; hipY: number; kneeY: number; ankle: number; spineY: number; chestY: number; neckY: number; headY: number; shY: number; shX: number; hipX: number; up: number; lo: number; T: number }
/** What Character keeps to itself and a box body fills in its own way. */
interface Inner {
  d: Dim; pose: Float32Array; clock: number; phase: number; vx: number; vz: number; crouch: number; grounded: boolean; rise: number; lookYaw: number; lookPitch: number; aimPitch: number
  moveMix: number; runMix: number; airMix: number; legYaw: number; drawMix: number; weapon: Weapon | null; offhand: Weapon | null; object: THREE.Group; bones: Record<JointName, THREE.Bone>
  holdPose(out: Float32Array, s: StancePose, swing: number): void
  drawPose(out: Float32Array, k: number): void
  /** Yaw of the feet, which stay behind when the body turns on the spot. */
  feet: number; turning: boolean; turnMix: number; lifts: Float32Array; liftGoal: Float32Array; half: number
}

const dims = (H: number): Dim => { const k = H / 1.8, p = PX * k; return { H, k, head: 10 * p, hipY: 13 * p, kneeY: 7 * p, ankle: p, spineY: 13 * p, chestY: 14 * p, neckY: 26 * p, headY: 26 * p, shY: 24 * p, shX: 7 * p, hipX: 2.5 * p, up: 4.4 * p, lo: 4.1 * p, T: 13 * p } }

const E = new THREE.Euler(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), DOWN = new THREE.Vector3(0, -1, 0), AX = new THREE.Vector3(1, 0, 0)
const A: Step = { angle: 0, lift: 0, down: true }, B: Step = { angle: 0, lift: 0, down: true }

/** Walking, running, jumping and turning on the spot. Takes the place of Character's own. */
function computeBase(this: Inner, out: Float32Array, dt: number) {
  // Character asks once while it is being built, before the box parts are there.
  if (!this.liftGoal) return
  const d = this.d, k = d.k, v = Math.hypot(this.vx, this.vz), ease = (a: number, b: number, r: number) => a + (b - a) * (1 - Math.exp(-r * dt))
  const m = (this.moveMix = ease(this.moveMix, clamp(v / (0.7 * k)), 13)), R = (this.runMix = ease(this.runMix, smooth((v / k - 3.2) / 2.6), 8)), yaw = this.object.rotation.y
  this.airMix = ease(this.airMix, this.grounded ? 0 : 1, this.grounded ? 18 : 10); this.clock += dt
  let ly = v > 0.3 ? Math.atan2(this.vx, this.vz) : 0, dir = 1
  if (Math.abs(ly) > Math.PI * 0.6) { ly = angleDelta(Math.PI, ly); dir = -1 }
  this.legYaw += angleDelta(this.legYaw, clamp(ly, -1.2, 1.2)) * (1 - Math.exp(-11 * dt))
  // On the spot the feet stay where they are until the body has turned far enough, then they step after it.
  if (Number.isNaN(this.feet)) this.feet = yaw
  let off = angleDelta(yaw, this.feet)
  if (v > 0.3 || !this.grounded) { this.turning = false; off *= Math.exp(-12 * dt) } else {
    if (Math.abs(off) > 0.7) this.turning = true
    if (this.turning) { off -= Math.sign(off) * Math.min(Math.abs(off), 6.5 * dt); if (Math.abs(off) < 0.03) this.turning = false }
    off = clamp(off, -1.05, 1.05)
  }
  this.feet = yaw + off
  this.turnMix = ease(this.turnMix, this.turning ? 1 : 0, 16)
  const stride = clamp(0.42 + v * 0.13 / k, 0.42, 0.96) * k, duty = lerp(0.5, 0.36, R)
  this.phase += TAU * dt * (dir * duty * v / stride + this.turnMix * 1.9)
  const cyc = this.phase / TAU, high = lerp(0.075, 0.15, R) * k, cr = this.crouch, br = Math.sin(this.clock * 1.7)
  step(cyc, duty, stride, d.hipY, this.half, high, A); step(cyc + 0.5, duty, stride, d.hipY, this.half, high, B)
  out.fill(0)
  const set = (j: JointName, a: number, b = 0, c = 0) => { const i = JI[j]; out[i] = a; out[i + 1] = b; out[i + 2] = c }
  const side = this.legYaw * 0.5, fw = Math.cos(side) * m, sw = Math.sin(side) * m
  set('legL', A.angle * fw, A.angle * sw + 0.02); set('legR', B.angle * fw, -B.angle * sw + 0.02)
  const pat = this.turnMix * (1 - m) * 0.09 * k
  this.liftGoal[0] = A.lift * m + Math.max(0, -Math.sin(this.phase)) * pat; this.liftGoal[1] = B.lift * m + Math.max(0, Math.sin(this.phase)) * pat
  // Hip height: over the standing foot when walking, a spring between two steps when running.
  const walk = Math.min(A.down ? reachOf(A.angle, d.hipY, this.half) : 9, B.down ? reachOf(B.angle, d.hipY, this.half) : 9), run = d.hipY + (0.05 * (1 - Math.cos(2 * TAU * (cyc - duty / 2))) - 0.055) * k
  const hip = lerp(walk > 5 ? run : lerp(walk, run, R), d.hipY, 1 - m)
  out[ROOT + 1] = hip - d.hipY - cr * 0.2 * k; out[ROOT + 2] = -cr * 0.12 * k
  const wave = Math.cos(this.phase) * m, lean = R * m * 0.13 * dir + cr * 0.42, stance = this.weapon?.stance, armed = stance === 'gun' || stance === 'pistol'
  set('hips', 0, side + off); set('spine', 0, -(side + off) * 0.7); set('chest', lean - br * 0.012, -(side + off) * 0.3 - wave * lerp(0.07, 0.12, R) * (armed ? 0.3 : 1), Math.sin(this.phase) * 0.025 * m)
  set('head', -lean * 0.85 + br * 0.012 - this.lookPitch, this.lookYaw + wave * 0.05, 0)
  const swing = lerp(0.6, 1.15, R), tool = stance === 'melee' || stance === 'two-hand'
  set('armL', -wave * swing + 0.02, 0.05 + br * 0.018 + R * m * 0.06); set('armR', wave * swing * (tool ? 0.55 : 1) + 0.02 + (tool ? 0.34 : 0), 0.05 + br * 0.018 + R * m * 0.06); if (tool) set('handR', 0.42)
  const held = stance ? STANCES[stance] : undefined
  if (held) this.holdPose(out, held, wave * swing)
  if (stance === 'bow') this.drawPose(out, (this.drawMix = ease(this.drawMix, this.weapon!.pull ? 1 : 0, 13)))
  if (this.offhand?.stance === 'shield') { set('armL', 0.45, 0.2, 0.2); set('foreL', 1.35) }
  if (armed) { out[JI.spine]! -= this.aimPitch * 0.25; out[JI.chest]! -= this.aimPitch * 0.75 }
  if (this.airMix > 0.01) {
    const a = this.airMix, up = clamp(this.rise / 6 + 0.4), to = (j: JointName, x: number, y: number) => { const i = JI[j]; out[i] = lerp(out[i]!, x, a); out[i + 1] = lerp(out[i + 1]!, y, a) }
    to('legL', lerp(0.25, 0.62, up), 0.04); to('legR', lerp(-0.2, -0.45, up), 0.04)
    if (!armed) { to('armL', lerp(0.5, -0.5, up), lerp(0.7, 0.25, up)); if (!stance) to('armR', lerp(0.4, 0.9, up), lerp(0.7, 0.25, up)) }
    out[ROOT + 1] = lerp(out[ROOT + 1]!, 0, a); this.liftGoal[0]! *= 1 - a; this.liftGoal[1]! *= 1 - a
  }
}

/** Bones from the pose. Bent elbows and knees of clips made for other bodies become half the angle in the shoulder and hip. */
function apply(this: Inner) {
  const p = this.pose, b = this.bones, d = this.d
  for (const j of ['hips', 'spine', 'chest', 'neck', 'head'] as const) { const i = JI[j]; b[j].quaternion.setFromEuler(E.set(p[i]!, p[i + 1]!, p[i + 2]!, 'YXZ')) }
  const hipY = d.hipY + p[ROOT + 1]!, flat = smooth((Math.cos(p[0]!) * Math.cos(p[2]!) - 0.55) / 0.3) * (1 - this.airMix)
  b.hips.position.set(p[ROOT]!, hipY, p[ROOT + 2]!)
  for (const s of [1, -1] as const) {
    const L = s > 0 ? 'L' : 'R', arm = `arm${L}` as const, fore = `fore${L}` as const, hand = `hand${L}` as const, leg = `leg${L}` as const, shin = `shin${L}` as const
    let i = JI[arm]; const f = JI[fore], h = JI[hand]
    b[arm].quaternion.setFromEuler(E.set(-p[i]!, -s * p[i + 2]!, s * p[i + 1]!, 'XZY')).multiply(Q.setFromAxisAngle(AX, -p[f]! / 2)); b[fore].quaternion.identity()
    b[hand].quaternion.setFromAxisAngle(AX, -p[f]! / 2).multiply(Q.setFromEuler(E.set(-p[h]!, s * (p[h + 2]! + p[f + 1]!), s * p[h + 1]!, 'XYZ')))
    i = JI[leg]; const bend = p[JI[shin]]! / 2, a = p[i]! - bend
    b[leg].quaternion.setFromEuler(E.set(-a, -s * p[i + 2]!, s * p[i + 1]!, 'XZY')); b[shin].quaternion.identity(); b[`foot${L}`].quaternion.identity()
    // A leg that is too long for the height of the hip slides up into the coat, so soles never sink into the ground.
    b[leg].position.y = (this.lifts[s > 0 ? 0 : 1]! + Math.max(0, reachOf(a, d.hipY, this.half) - hipY)) * flat
  }
}
/** Points a stiff arm at a place in chest space. */
function solveArm(this: Inner, side: 1 | -1, target: THREE.Vector3, w: number) {
  const L = side > 0 ? 'L' : 'R', arm = this.bones[`arm${L}`]
  V.copy(target).sub(arm.position).normalize()
  arm.quaternion.slerp(Q.setFromUnitVectors(DOWN, V), w); this.bones[`hand${L}`].quaternion.slerp(Q.identity(), w)
}

// ---- Clips that need a stiff version ------------------------------------------

const still = { legL: [0, 0.03], shinL: [0], legR: [0, 0.03], shinR: [0], footL: [0], footR: [0] } as const
const seat = { spine: [0], chest: [0.02, 0], head: [0, 0], legL: [1.5, 0.12], shinL: [0], legR: [1.5, 0.12], shinR: [0], root: [0, -0.74, 0] } as const
const CLIPS: Record<string, Clip> = {
  /** Falls flat on the back, bounces once and lies still. */
  death: { seconds: 0.72, hold: true, keys: [{ t: 0, pose: { hips: [0, 0, 0], spine: [0], chest: [0], head: [0], armR: [0, 0.1], foreR: [0], armL: [0, 0.1], foreL: [0], ...still, root: [0, 0, 0] } }, { t: 0.2, pose: { hips: [-0.22, 0, 0.03], head: [0.25], armR: [0.7, 0.4], armL: [0.9, 0.4], root: [0, 0, -0.14] } }, { t: 0.62, pose: { hips: [-1.57, 0.05, 0.02], head: [-0.05], armR: [0.3, 1.1], armL: [0.2, 1.3], legL: [0.12, 0.05], root: [0, -0.76, -0.86] } }, { t: 0.78, pose: { hips: [-1.45, 0.05, 0.02], head: [0.12], armR: [0.55, 1.0], armL: [0.5, 1.2], legL: [0.2, 0.06], root: [0, -0.68, -0.86] } }, { t: 1, pose: { hips: [-1.571, 0.05, 0], head: [0], armR: [0.05, 1.05], armL: [0.05, 1.3], legL: [0.02, 0.08], root: [0, -0.765, -0.86] } }] },
  /** One stroke with a tool. Play it again and again while the button is held. */
  mine: { seconds: 0.36, hit: [0.42, 0.6], keys: [{ t: 0, pose: { chest: [0, 0], armR: [0.9, 0.05], foreR: [0], handR: [0.5] } }, { t: 0.3, pose: { chest: [-0.06, -0.22], armR: [2.35, 0.12], foreR: [0], handR: [0.75] } }, { t: 0.58, pose: { chest: [0.12, 0.2], armR: [0.95, -0.12], foreR: [0], handR: [-0.1] } }, { t: 1, pose: { chest: [0, 0], armR: [0.9, 0.05], foreR: [0], handR: [0.45] } }] },
  place: { seconds: 0.26, hit: [0.4, 0.6], keys: [{ t: 0, pose: { armR: [0.6, 0.05], foreR: [0], handR: [0.3] } }, { t: 0.45, pose: { chest: [0.05, 0.18], armR: [1.4, -0.08], foreR: [0], handR: [0] } }, { t: 1, pose: { chest: [0, 0], armR: [0.4, 0.05], foreR: [0], handR: [0.3] } }] },
  eat: { seconds: 0.9, keys: [0, 0.2, 0.4, 0.6, 0.8, 1].map((t, i) => ({ t, pose: { head: [i % 2 ? 0.12 : 0], armR: [i % 2 ? 1.75 : 1.6, -0.42], foreR: [0], handR: [0.5] } })) },
  jab: { seconds: 0.3, hit: [0.3, 0.55], keys: [{ t: 0, pose: { chest: [0, 0.1], armR: [0.6, 0.1], foreR: [0] } }, { t: 0.4, pose: { chest: [0.08, 0.45], armR: [1.6, -0.18], foreR: [0], head: [0, -0.4] } }, { t: 1, pose: { chest: [0, 0], armR: [0.1, 0.06], foreR: [0], head: [0, 0] } }] },
  cross: { seconds: 0.3, hit: [0.3, 0.55], keys: [{ t: 0, pose: { chest: [0, -0.1], armL: [0.6, 0.1], foreL: [0] } }, { t: 0.4, pose: { chest: [0.08, -0.45], armL: [1.6, -0.18], foreL: [0], head: [0, 0.4] } }, { t: 1, pose: { chest: [0, 0], armL: [0.1, 0.06], foreL: [0], head: [0, 0] } }] },
  sit: { seconds: 0.25, hold: true, keys: [{ t: 0, pose: still }, { t: 1, pose: { ...seat, armR: [0.55, 0.05], foreR: [0], armL: [0.55, 0.05], foreL: [0] } }] },
  ride: { seconds: 0.25, hold: true, keys: [{ t: 0, pose: still }, { t: 1, pose: { ...seat, legL: [1.25, 0.45], legR: [1.25, 0.45], armR: [0.95, 0.02], foreR: [0], armL: [0.95, 0.02], foreL: [0] } }] },
  drive: { seconds: 0.2, hold: true, keys: [{ t: 0, pose: still }, { t: 1, pose: { ...seat, armR: [1.3, -0.08], foreR: [0], armL: [1.3, -0.08], foreL: [0], root: [0, -0.7, 0] } }] },
  sleep: { seconds: 0.5, hold: true, keys: [{ t: 0, pose: still }, { t: 1, pose: { hips: [-1.571, 0, 0], spine: [0], chest: [0, 0], head: [0, 0], armR: [0, 0.04], foreR: [0], armL: [0, 0.04], foreL: [0], ...still, root: [0, -0.765, 0] } }] },
}
CLIPS.hook = CLIPS.jab!; CLIPS.uppercut = CLIPS.cross!

// ---- Body --------------------------------------------------------------------

export interface BoxBodyOptions {
  /** 'person', 'villager' (a different one for every seed) or an animal or creature of beasts.ts. */
  kind?: string
  /** miner, scout, smith, pilot, farmer, polar, clockwork or gold. */
  look?: string
  /** The same number always gives the same villager. */
  seed?: number
  /** Metres. Default 1.8. A child is 1.25. */
  height?: number
}
/** Kinds other files add to boxBody. */
export const BODY_KINDS: Record<string, (o: BoxBodyOptions) => Character | Creature> = {}

const OLD = ['computeBase', 'apply', 'solveArm'] as const

export class BoxBody extends Character {
  private skin_!: LifeMaterial
  private readonly tail: THREE.Bone; private tailAt = 0
  constructor(o: BoxBodyOptions = {}) {
    // The smallest ready body, for its bones and hands. Its clay never reaches the screen.
    super({ look: 'skeleton', height: o.height ?? 1.8, heads: 3.6, bulk: 1 })
    const me = this as unknown as Inner & { mesh: THREE.SkinnedMesh; material: unknown; radius: number; custom: Map<string, Clip> }, d = (me.d = dims(this.height)), b = this.bones
    me.feet = NaN; me.turning = false; me.turnMix = 0; me.lifts = new Float32Array(2); me.liftGoal = new Float32Array(2); me.half = 3 * PX * d.k
    b.hips.position.y = d.hipY; b.spine.position.y = 0; b.chest.position.y = d.chestY - d.spineY; b.neck.position.y = d.neckY - d.chestY; b.head.position.y = 0
    for (const [L, s] of [['L', 1], ['R', -1]] as const) { b[`arm${L}`].position.set(s * d.shX, d.shY - d.chestY, 0); b[`fore${L}`].position.y = -d.up; b[`hand${L}`].position.y = -d.lo; b[`leg${L}`].position.set(s * d.hipX, 0, 0); b[`shin${L}`].position.y = d.kneeY - d.hipY; b[`foot${L}`].position.y = d.ankle - d.kneeY }
    this.tail = new THREE.Bone(); this.tail.position.set(0, d.shY - d.chestY + 1.6 * PX * d.k, -3.4 * PX * d.k); b.chest.add(this.tail)
    // Boxes are painted for the standing body, so bind with every bone at rest.
    b.hips.position.set(0, d.hipY, 0); for (const n of J) b[n].quaternion.identity()
    const old = this.mesh; old.removeFromParent(); old.skeleton.dispose(); (old.material as THREE.Material).dispose()
    this.object.updateMatrixWorld(true)
    this.wear(o, d)
    for (const [n, c] of Object.entries(CLIPS)) me.custom.set(n, c)
    me.pose.fill(0); this.update(0)
  }
  /** Puts on another look, for somebody who says how he looks after he was seen first. */
  dress(look: string) {
    if (!LOOKS[look]) return
    const me = this as unknown as Inner & { mesh: THREE.SkinnedMesh; material: THREE.Material }, { object: o, bones: b } = this, old = me.mesh, was = me.material, home = o.parent, at = o.position.clone(), turn = o.quaternion.clone()
    // The boxes are painted for a body that stands still at the middle of the world.
    o.removeFromParent(); o.position.set(0, 0, 0); o.quaternion.identity(); b.hips.position.set(0, me.d.hipY, 0); for (const n of J) b[n].quaternion.identity(); this.tail.quaternion.identity(); o.updateMatrixWorld(true)
    this.wear({ look }, me.d); old.removeFromParent(); old.skeleton.dispose(); was.dispose()
    o.position.copy(at); o.quaternion.copy(turn); home?.add(o); this.update(0)
  }
  private wear(o: BoxBodyOptions, d: Dim) {
    const me = this as unknown as { mesh: THREE.SkinnedMesh; material: unknown; radius: number }, b = this.bones
    const look = o.look ?? 'miner', born = o.kind === 'villager' || look === 'villager'
    if (!born && !LOOKS[look]) throw new Error(`Unknown look "${look}". Looks: ${Object.keys(LOOKS).join(', ')}, or kind 'villager' with a seed`)
    const seed = born ? Math.abs(Math.round(o.seed ?? 1)) % 64 : (o.seed ?? 1), skin = skinOf(`${born ? `villager ${seed}` : look} ${d.k}`, seed, PX * d.k, () => person(born ? villager(seed) : LOOKS[look]!))
    const made = skinMesh(skin, { ...b, tail: this.tail }, this.height)
    me.mesh = made.mesh; me.material = asClay(made.material); this.skin_ = made.material; me.radius = 0.34 * d.k
    this.object.add(made.mesh)
  }
  override hold(w: Weapon | null) { super.hold(w); this.share(w); return this }
  override holdLeft(w: Weapon | null) { super.holdLeft(w); this.share(w); return this }
  /** Things in the hand get the light of the body. */
  private share(w: Weapon | null) { w?.object.traverse((m) => { const x = (m as THREE.Mesh).material as Partial<LifeMaterial> | undefined; if (x?.lit) x.lit.value = this.skin_.lit.value }) }
  override update(dt: number) {
    const me = this as unknown as Inner, k = dt > 0 ? 1 - Math.exp(-26 * dt) : 1
    super.update(dt)
    for (const i of [0, 1]) me.lifts[i]! += (me.liftGoal[i]! - me.lifts[i]!) * k
    // Capes and scarf ends lift with speed and swing with the steps.
    const v = Math.hypot(me.vx, me.vz)
    this.tailAt += (clamp(me.vz * 0.16, -0.05, 1.05) + clamp(-me.rise * 0.05, 0, 0.7) * me.airMix + me.crouch * 0.4 - this.tailAt) * (1 - Math.exp(-7 * dt))
    this.tail.quaternion.setFromEuler(E.set(this.tailAt + 0.05 + Math.sin(me.phase * 2) * 0.05 * me.moveMix + Math.sin(me.clock * 1.3) * 0.015, 0, Math.sin(me.phase) * 0.05 * clamp(v), 'XYZ'))
    relight(this.skin_, V.copy(this.object.position).setY(this.object.position.y + this.height * 0.55), dt)
  }
}
for (const [name, value] of Object.entries({ computeBase, apply, solveArm })) {
  if (!OLD.every((n) => n in Character.prototype)) throw new Error('games/engine/character.ts changed: BoxBody needs computeBase, apply and solveArm')
  Object.defineProperty(BoxBody.prototype, name, { value, writable: true, configurable: true })
}

/**
 * A person made of boxes that works wherever a Character does:
 * ctx.thirdPerson({ body: boxBody({ look: 'miner' }) }) or ctx.mobs.add({ body: boxBody({ kind: 'villager', seed: 7 }), ... }).
 */
export function boxBody(o: BoxBodyOptions & { kind?: 'person' | 'villager' }): BoxBody
export function boxBody(o?: BoxBodyOptions): BoxBody
export function boxBody(o: BoxBodyOptions = {}): Character | Creature {
  const kind = o.kind ?? 'person'
  if (kind === 'person' || kind === 'villager') return new BoxBody(o)
  const make = BODY_KINDS[kind]
  if (!make) throw new Error(`Unknown body "${kind}". Kinds: person, villager, ${Object.keys(BODY_KINDS).join(', ')}`)
  return make(o)
}
/** Names of the ready player looks. 'gold' is meant for top holders of the coin. */
export const bodyLooks = () => Object.keys(LOOKS)

// ---- Painted people ----------------------------------------------------------

type Paint = (p: SkinPen, face: Face) => void
type HairStyle = 'short' | 'bob' | 'bun' | 'tail' | 'curly' | 'spiky' | 'parting'
interface Person {
  skin: ColorLike; eye: ColorLike; hair?: ColorLike; style?: HairStyle; beard?: 'full' | 'stubble' | 'moustache'
  shirt: ColorLike; trim: ColorLike; pattern?: 'plain' | 'stripes' | 'check' | 'buttons' | 'jacket' | 'plates' | 'knit'
  /** Rows of the arm the sleeve covers, 0 to 13. */
  sleeve: number
  pants: ColorLike; boots: ColorLike; glove?: ColorLike; belt?: ColorLike
  more?: (add: Add) => void
}
type Add = (bone: string, at: Vec3, size: Vec3, paint: Paint | ColorLike, grow?: number, turn?: Vec3) => void

const wool = (c: ColorLike, grain = 0.07): Paint => (p) => { p.cloth(c, grain) }

/** A person from a few colours. Everything is a box with a painted skin. */
function person(o: Person): BoxPart[] {
  const parts: BoxPart[] = [], add: Add = (bone, at, size, paint, grow, turn) => { parts.push({ bone, at, size, grow, turn, paint: typeof paint === 'function' ? (paint as Paint) : wool(paint) }) }
  const skin = o.skin, hair = o.hair ?? '#3a2a20', deep = tint(skin, 0.8)
  add('head', [0, 31, 0], [10, 10, 10], (p, f) => {
    p.cloth(skin, 0.025, 0.08)
    if (f !== 'front') { if (f === 'bottom') p.cloth(deep, 0.03); return }
    const w = '#f6f1e8', k = tint(o.eye, 0.42)
    for (const [a, b, s] of [[1, 2, 1], [8, 7, -1]] as const) {
      p.dot(a, 4, w).dot(b, 4, k).dot(a, 5, blend(w, skin, 0.25)).dot(b, 5, o.eye); p.dot(a, 3, tint(hair, 0.9)).dot(b, 3, tint(hair, 0.8)).dot(b + s, 4, tint(skin, 0.86))
      p.dot(a, 6, blend(skin, '#d8604c', 0.2)).dot(a, 7, blend(skin, '#d8604c', 0.14))
    }
    p.rect(4, 8, 2, 1, blend(skin, '#7c2f28', 0.55)).dot(3, 8, blend(skin, '#7c2f28', 0.25))
    if (o.beard === 'stubble') for (let y = 7; y < 10; y++) for (let x = 0; x < 10; x++) if (y > 7 || x < 2 || x > 7) p.dot(x, y, blend(skin, hair, 0.24 + p.rng.next() * 0.16))
    p.rect(4, 8, 2, 1, blend(skin, '#7c2f28', 0.6))
  })
  add('head', [0, 29.7, 5.4], [2, 2, 1], (p) => p.cloth(tint(skin, 0.95), 0.02, 0.2), -0.15)
  const ears = o.style !== 'bob' && o.style !== 'curly'
  if (ears) for (const s of [1, -1]) add('head', [s * 5.4, 30.4, 0.6], [1, 2, 2], tint(skin, 0.93), -0.05)

  // Hair is a set of shells a little larger than the head.
  const H: Paint = (p, f) => { p.cloth(hair, 0.1, f === 'top' ? 0 : 0.16); if (f !== 'top' && f !== 'bottom') for (let x = 0; x < p.w; x++) if (p.rng.chance(0.4)) for (let y = 0; y < p.h; y++) p.mul(x, y, 1.16) }
  if (o.style) {
    const s = o.style, g = s === 'curly' ? 1.1 : 0.5
    add('head', [0, 35, -0.4], [10, 3, 10], H, g)
    if (s === 'curly') { add('head', [0, 31.5, -2.4], [10, 7, 6], H, 1.2); for (const [x, y, z] of [[3.4, 37, 2], [-3, 37.3, 1], [0.5, 37.6, -2], [-3.6, 36.8, -3.6], [3.8, 36.9, -3]] as const) add('head', [x, y, z], [4, 3, 4], H) }
    else add('head', [0, 30.6, -3.4], [10, 9, 3], H, 0.45)
    if (s === 'short' || s === 'parting') { add('head', [s === 'parting' ? 1.7 : -1.6, 33.1, 5.15], [s === 'parting' ? 7 : 6, 2, 1], H); if (s === 'parting') add('head', [-3.8, 33.6, 5.1], [2, 1, 1], H) }
    if (s === 'bob' || s === 'tail' || s === 'bun') add('head', [0, 33.4, 5.1], [9, 1, 1], H, 0.2)
    if (s === 'bob') for (const q of [1, -1]) add('head', [q * 5.1, 30.4, -0.8], [1, 9, 8], H, 0.35)
    if (s === 'bun') add('head', [0, 38, -3], [5, 4, 5], H)
    if (s === 'tail') { add('head', [0, 34.2, -6.3], [3, 3, 2], H, 0.2); add('tail', [0, 28, -5.6], [4, 9, 2], H) }
    if (s === 'spiky') for (const [x, z, h] of [[-3, 3, 3], [1, 3.4, 4], [4, 1, 3], [-1, 0, 4], [3, -3, 3], [-3.6, -3, 3]] as const) add('head', [x, 36.6 + h / 2, z], [2, h, 2], H, 0.2, [-0.18, 0, x * -0.07])
  }
  if (o.beard === 'full') { add('head', [0, 27.4, 3.9], [10, 5, 3], H, 0.45); add('head', [0, 24.6, 4.4], [6, 3, 2], H, 0.2); add('head', [0, 29.1, 5.4], [6, 1, 1], H, 0.1) }
  if (o.beard === 'moustache') add('head', [0, 28.6, 5.4], [6, 1, 1], H, 0.12)

  const cloth = (p: SkinPen, f: Face, rows: number) => {
    const c = o.shirt, t = o.trim
    if (o.pattern === 'knit') { p.cloth(c, 0.05); for (let y = 0; y < rows; y++) for (let x = 0; x < p.w; x++) if ((x + y) % 2) p.mul(x, y, 0.93); if (f !== 'top') for (let x = 0; x < p.w; x++) p.dot(x, 4, x % 2 ? t : c).dot(x, 5, t).dot(x, 6, x % 2 ? c : t) } else p.cloth(c)
    if (o.pattern === 'stripes') for (let y = 1; y < rows; y += 3) p.cloth(t, 0.06, 0, 0, y, p.w, 1)
    if (o.pattern === 'check') for (let y = 0; y < rows; y++) for (let x = 0; x < p.w; x++) { const a = x % 4 < 2, b = y % 4 < 2; if (a && b) p.dot(x, y, t); else if (a || b) p.dot(x, y, blend(c, t, 0.45)) }
  }
  add('chest', [0, 19.5, 0], [10, 13, 6], (p, f) => {
    if (f === 'top' || f === 'bottom') { p.cloth(o.shirt); return }
    cloth(p, f, 13)
    if (f === 'front') {
      if (o.pattern === 'buttons' || o.pattern === 'plain' || o.pattern === 'check') { p.rect(4, 0, 2, 1, skin).dot(4, 1, tint(skin, 0.9)); for (let y = 2; y < 11; y += 3) p.dot(5, y, o.pattern === 'buttons' ? o.trim : tint(o.shirt, 0.6)) }
      if (o.pattern === 'jacket') { p.cloth(o.trim, 0.05, 0.1, 3, 0, 4, 12); for (let y = 0; y < 12; y++) p.mul(3, y, 0.75).mul(6, y, 0.75); p.rect(4, 0, 2, 1, skin); p.dot(2, 7, tint(o.shirt, 1.4)).dot(7, 7, tint(o.shirt, 1.4)) }
    }
    if (o.pattern === 'plates') { p.edge(0.72); for (let x = 1; x < p.w - 1; x++) p.dot(x, 1, tint(o.shirt, 1.3)).dot(x, 6, tint(o.shirt, 0.62)).dot(x, 7, tint(o.shirt, 1.22)); if (f === 'front') for (let y = 1; y < 11; y++) p.mul(4, y, 0.85).mul(5, y, 1.12) }
    if (o.belt) { p.cloth(o.belt, 0.05, 0, 0, 11, p.w, 2); if (f === 'front') p.rect(4, 11, 2, 2, '#e3b54a').dot(4, 12, '#a87a26') } else p.cloth(o.pants, 0.06, 0, 0, 12, p.w, 1)
  })
  // Keeps the waist closed when the coat leans over the legs.
  add('hips', [0, 13, 0], [9, 4, 5], o.pants, 0.3)
  for (const s of [1, -1]) {
    const L = s > 0 ? 'L' : 'R'
    add(`arm${L}`, [s * 7, 19.5, 0], [4, 13, 5], (p, f) => {
      if (f === 'top') { p.cloth(o.sleeve ? o.shirt : skin); return }
      if (f === 'bottom') { p.cloth(o.glove ?? tint(skin, 0.94), 0.05); return }
      p.cloth(skin, 0.03)
      if (o.sleeve) {
        const keep = Math.min(13, o.sleeve), q = new SkinPen(p.data, p.stride, p.ox, p.oy, p.w, keep, p.rng)
        cloth(q, f, keep); if (o.pattern === 'plates') q.edge(0.75)
        for (let x = 0; x < 4 + 1; x++) p.mul(x, keep - 1, 0.8)
      }
      if (o.glove) { p.cloth(o.glove, 0.06, 0.1, 0, 10, p.w, 3); for (let x = 0; x < p.w; x++) p.mul(x, 10, 1.18) } else for (let x = 0; x < p.w; x++) p.mul(x, 12, 0.92)
    })
    add(`leg${L}`, [s * 2.5, 6.5, 0], [5, 13, 6], (p, f) => {
      p.cloth(o.pants, 0.07, 0.16)
      if (f === 'front' || f === 'back') for (let y = 0; y < 13; y++) p.mul(s > 0 ? 0 : 4, y, 0.82)
      if (f === 'front') { p.mul(1, 6, 0.85); p.mul(2, 7, 0.85); p.mul(3, 6, 0.85) }
    }, -0.06)
    add(`leg${L}`, [s * 2.5, 2, 0.35], [5, 4, 7], (p, f) => { p.cloth(o.boots, 0.07, 0.14); if (f === 'bottom') p.cloth(tint(o.boots, 0.5)); else if (f !== 'top') { p.cloth(tint(o.boots, 0.55), 0.05, 0, 0, 3, p.w, 1); for (let x = 0; x < p.w; x++) p.mul(x, 0, 1.25) } }, 0.12)
  }
  o.more?.(add)
  return parts
}

const GOLD = '#f2b632', brass = '#c98f3c'
const brim = (add: Add, y: number, wide: number, c: ColorLike, tall: number, band?: ColorLike) => {
  add('head', [0, y, 0], [wide, 1, wide], (p, f) => { p.cloth(c, 0.09); if (f === 'top' || f === 'bottom') for (let x = 0; x < p.w; x++) for (let j = 0; j < p.h; j++) if ((x + j) % 3 === 0) p.mul(x, j, 0.9) })
  add('head', [0, y + 0.5 + tall / 2, 0], [10, tall, 10], (p, f) => { p.cloth(c, 0.08); if (band && f !== 'top' && f !== 'bottom') p.cloth(band, 0.05, 0, 0, tall - 1, p.w, 1) }, 0.3)
}
const cape = (add: Add, c: ColorLike, edge: ColorLike, long = 15) => add('tail', [0, 25.4 - long / 2, -3.9], [10, long, 1], (p, f) => { p.cloth(c, 0.06, 0.2); if (f === 'front' || f === 'back') { for (let y = 0; y < p.h; y++) p.dot(0, y, edge).dot(p.w - 1, y, edge); p.rect(0, p.h - 1, p.w, 1, edge); for (const x of [3, 6]) for (let y = 3; y < p.h - 1; y++) p.mul(x, y, 0.86) } }, 0)

const LOOKS: Record<string, Person> = {
  miner: { skin: '#c98d63', eye: '#4d7fae', hair: '#4a3021', beard: 'stubble', shirt: '#5f7488', trim: '#465867', sleeve: 9, pants: '#d9772f', boots: '#4a3a30', glove: '#5a4636', more(add) {
    add('chest', [0, 18, 0], [10, 10, 6], (p, f) => { p.cloth('#d9772f', 0.07); if (f === 'front') { p.rect(3, 2, 4, 3, tint('#d9772f', 0.84)); p.dot(3, 2, tint('#d9772f', 0.65)).dot(6, 2, tint('#d9772f', 0.65)) } if (f !== 'top' && f !== 'bottom') { p.cloth('#6a4a30', 0.05, 0, 0, 8, p.w, 2); if (f === 'front') p.rect(4, 8, 2, 2, '#cfd3d8') } }, 0.25)
    for (const s of [1, -1]) add('chest', [s * 3, 24.4, 0], [2, 4, 6], '#d9772f', 0.28)
    add('head', [0, 35.4, 0], [10, 4, 10], (p, f) => { p.cloth('#f0c02f', 0.05); if (f === 'top') for (let y = 0; y < p.h; y++) p.mul(4, y, 1.14).mul(5, y, 1.14) }, 0.6)
    add('head', [0, 33.4, 1], [12, 1, 13], '#d9a520', 0.05); add('head', [0, 38, -0.6], [2, 1, 8], '#f7d35c')
    add('head', [0, 35.7, 6], [4, 3, 1], (p, f) => { p.cloth('#50565f'); if (f === 'front') p.rect(1, 0, 2, 3, '#fff3c4', 1).dot(0, 1, '#ffd98a', 0.7).dot(3, 1, '#ffd98a', 0.7) })
  } },
  scout: { skin: '#e9b48b', eye: '#4f8a4e', hair: '#8a4b26', style: 'parting', shirt: '#4d7a45', trim: '#3a5f36', pattern: 'plain', sleeve: 13, pants: '#6b5138', boots: '#3f3026', belt: '#4b3625', more(add) {
    const C = '#3f6a3b'
    add('head', [0, 32.6, -3], [11, 11, 6], C, 0.7); add('head', [0, 37, 0.4], [11, 1, 12], C, 0.7); for (const s of [1, -1]) add('head', [s * 5.9, 31.8, 2.6], [1, 11, 5], C, 0.4)
    add('chest', [0, 25.7, 0], [12, 2, 7], C, 0.5); cape(add, C, '#c79a4a', 12)
    add('chest', [-5.6, 15.4, 0.6], [2, 5, 5], (p, f) => { p.cloth('#8a5f38'); if (f !== 'top') p.cloth('#6e4a2a', 0.05, 0, 0, 0, p.w, 2); if (f === 'right') p.dot(2, 2, '#e3b54a') }, 0.1)
    add('chest', [0, 19.6, 0], [2, 15, 6], '#6e4a2a', 0.3, [0, 0, -0.62])
  } },
  smith: { skin: '#a8694a', eye: '#6b4a2c', hair: '#b4511f', beard: 'full', shirt: '#8c8f98', trim: '#6c6f78', pattern: 'plain', sleeve: 3, pants: '#3b3f4b', boots: '#2d2724', glove: '#6e5136', more(add) {
    add('chest', [0, 18.4, 3.2], [8, 11, 1], (p, f) => { p.cloth('#7a4f30', 0.08); if (f === 'front') { p.edge(0.75); p.rect(2, 6, 4, 3, tint('#7a4f30', 0.82)); p.dot(5, 5, '#c9ced6').dot(5, 6, '#8b5a33') } }, 0.05)
    add('hips', [0, 10.4, 3.3], [8, 6, 1], (p) => p.cloth('#7a4f30', 0.08).edge(0.8)); for (const s of [1, -1]) add('chest', [s * 3, 25, 0], [1, 2, 6], '#5c3a22', 0.35)
    add('head', [0, 35.2, 0], [10, 2, 10], (p) => p.cloth('#c23f34', 0.06), 0.25); add('head', [3.2, 34.6, -6.2], [2, 4, 1], '#a8332a', 0, [0.3, 0, 0.3])
  } },
  pilot: { skin: '#f0c39c', eye: '#5a4a86', hair: '#2f2623', style: 'bob', shirt: '#7b4a2c', trim: '#e6dcc4', pattern: 'jacket', sleeve: 13, pants: '#4a566b', boots: '#33291f', glove: '#3c2a1e', more(add) {
    add('head', [0, 35.2, -0.4], [10, 3, 10], '#6b3f25', 0.85); add('head', [0, 31, -3.8], [10, 9, 3], '#6b3f25', 0.75); for (const s of [1, -1]) add('head', [s * 5.5, 30.2, 0.2], [1, 6, 4], '#5c351f', 0.3)
    add('head', [0, 34.6, 5.7], [9, 3, 1], (p, f) => { p.cloth('#3a3330'); if (f === 'front') { for (const x of [1, 5]) p.rect(x, 0, 3, 3, '#7fd0e6').dot(x, 0, '#e9fbff').dot(x + 1, 0, '#c4eefa').dot(x + 2, 2, '#3f91ad') } }, 0.2)
    add('chest', [0, 25.6, 0], [11, 2, 7], (p) => p.cloth('#e9dfc8', 0.16), 0.5); add('chest', [0, 24.8, 3.9], [6, 2, 1], '#c8362f', 0.25); add('tail', [2.2, 20, -4.2], [3, 11, 1], (p, f) => { p.cloth('#c8362f', 0.06); if (f !== 'top') p.cloth('#f2e6cf', 0.04, 0, 0, p.h - 2, p.w, 1) })
  } },
  farmer: { skin: '#8a5638', eye: '#3a2a20', hair: '#231a18', style: 'tail', shirt: '#c8453b', trim: '#8e2c2b', pattern: 'check', sleeve: 8, pants: '#4467a0', boots: '#7a5a34', more(add) {
    const D = '#4467a0'
    add('chest', [0, 17.4, 0], [10, 8, 6], (p, f) => { p.cloth(D, 0.07); if (f === 'front') { p.rect(3, 1, 4, 3, tint(D, 0.86)); for (let x = 3; x < 7; x++) p.dot(x, 1, '#e8c169') } }, 0.22)
    for (const s of [1, -1]) add('chest', [s * 3, 23.6, 0], [1, 6, 6], (p, f) => { p.cloth(D); if (f === 'front') p.dot(0, 5, '#e8c169') }, 0.26)
    brim(add, 35, 18, '#e4c069', 3, '#b9473b')
  } },
  polar: { skin: '#d9a27c', eye: '#3f6f8f', hair: '#e8dcc2', style: 'parting', shirt: '#5fa8c4', trim: '#e9f2f4', pattern: 'knit', sleeve: 13, pants: '#2f4a68', boots: '#b98f63', glove: '#c9503c', more(add) {
    const F: Paint = (p) => p.cloth('#f3efe4', 0.14), S = '#5fa8c4'
    add('head', [0, 32.5, -3.2], [11, 11, 6], S, 0.6); add('head', [0, 37.1, 0], [11, 1, 11], S, 0.6); for (const s of [1, -1]) { add('head', [s * 6, 31.6, 0.6], [1, 11, 8], S, 0.2); add('head', [s * 6.2, 31.4, 5], [2, 12, 2], F, 0.1) }
    add('head', [0, 37.6, 5], [12, 2, 2], F, 0.2); add('chest', [0, 26, 0.2], [11, 2, 7], F, 0.5); add('hips', [0, 12.4, 0], [10, 2, 6], F, 0.5)
    add('chest', [0, 20, -5], [8, 9, 4], (p, f) => { p.cloth('#c98a3e', 0.07); if (f === 'back') { p.rect(1, 5, 6, 3, tint('#c98a3e', 0.8)); p.rect(3, 4, 2, 2, '#e9dfc8') } }); add('chest', [0, 25.4, -5], [9, 2, 3], '#4d7a58', 0.2)
  } },
  clockwork: { skin: brass, eye: '#7ff0e0', shirt: '#b5763a', trim: '#6d4526', pattern: 'plates', sleeve: 13, pants: '#5a4636', boots: '#c98f3c', glove: '#8f5b2d', more(add) {
    add('head', [0, 31, 0], [10, 10, 10], (p, f) => {
      p.cloth(brass, 0.05).edge(0.72)
      for (const [x, y] of [[1, 1], [p.w - 2, 1], [1, p.h - 2], [p.w - 2, p.h - 2]] as const) p.dot(x, y, '#f6dc9a')
      if (f === 'front') { p.rect(1, 3, 8, 4, '#20302f'); p.rect(2, 4, 2, 2, '#86f5e4', 0.9).rect(6, 4, 2, 2, '#86f5e4', 0.9); for (let x = 2; x < 8; x++) p.dot(x, 8, x % 2 ? '#6d4526' : '#f6dc9a') }
    }, 0.12)
    add('head', [0, 37.6, 0], [4, 2, 4], '#6d4526'); add('head', [0, 40, 0], [1, 3, 1], '#d9dde2'); add('head', [0, 42, 0], [2, 2, 2], (p) => p.rect(0, 0, 2, 2, '#ff7b4a', 0.9)); for (const s of [1, -1]) add('head', [s * 5.9, 31, 0], [1, 4, 4], '#6d4526')
    add('chest', [0, 21, 3.2], [6, 6, 1], (p, f) => { p.cloth('#6d4526'); if (f === 'front') { p.rect(1, 1, 4, 4, '#efe3c0'); p.dot(3, 2, '#3a2a20').dot(3, 1, '#3a2a20').dot(2, 3, '#c8453b') } }); add('chest', [0, 20, -4], [5, 5, 2], brass); add('tail', [0, 21, -6.2], [1, 5, 2], '#d9dde2')
  } },
  gold: { skin: '#c98d63', eye: '#3d6fc0', hair: '#3a2a20', style: 'short', shirt: GOLD, trim: '#b4801c', pattern: 'plates', sleeve: 13, pants: '#2c3a66', boots: GOLD, glove: '#d99a22', belt: '#2c3a66', more(add) {
    const G: Paint = (p, f) => { p.cloth(GOLD, 0.05); if (f !== 'top') p.edge(0.74); p.dot(1, 0, '#fff0b0').dot(2, 0, '#ffe58a') }
    for (const s of [1, -1]) { add(s > 0 ? 'armL' : 'armR', [s * 7.4, 25, 0], [5, 3, 6], G, 0.45); add(s > 0 ? 'legL' : 'legR', [s * 2.5, 7, 2.9], [4, 3, 1], G, 0.1) }
    add('head', [0, 36, 0], [10, 2, 10], (p, f) => { p.cloth(GOLD, 0.05); if (f !== 'top' && f !== 'bottom') p.rect(4, 0, 2, 2, f === 'front' ? '#e2413f' : '#3d7fd0').dot(4, 0, '#ffb3a8') }, 0.85)
    for (const [x, z] of [[-5, 5], [0, 5.3], [5, 5], [-5, -5], [0, -5.3], [5, -5], [5.3, 0], [-5.3, 0]] as const) add('head', [x, 39, z], [2, 3, 2], (p) => p.cloth(GOLD, 0.05, 0.3), -0.25)
    // The coin on the chest.
    add('chest', [0, 21.4, 3.3], [6, 6, 1], (p, f) => { p.cloth('#c98a1e'); if (f === 'front') p.art(['.dddd.', 'dyyyyd', 'dywwyd', 'dywyyd', 'dyyyyd', '.dddd.'], { d: '#b4801c', y: '#ffd95e', w: '#fff4c2', '.': GOLD }) }); cape(add, '#24356e', GOLD, 20)
  } },
}

/** A different neighbour for every seed: skin, hair, clothes and trade. */
function villager(seed: number): Person {
  const r = new Rng(seed * 2654435761), skin = r.pick(['#f3cba6', '#e5b28a', '#c98d63', '#a8694a', '#8a5638', '#62402c']), hair = r.pick(['#231a18', '#4a3021', '#8a4b26', '#c08a48', '#d9c08a', '#8d8a88', '#6b2f22'])
  const c = r.pick(['#5d7f9e', '#8a5a8c', '#4f8a78', '#c08a3c', '#a8504a', '#6f7f45', '#d0c3a4', '#546070']), t = r.pick(['#e8dcc0', '#3c3a44', '#d9a441', '#7c4a34']), trade = r.int(0, 6)
  return { skin, hair, eye: r.pick(['#4d7fae', '#5b7a3e', '#6b4a2c', '#3a2a20', '#5a5f86']), style: trade === 1 ? undefined : r.pick(['short', 'bob', 'bun', 'tail', 'curly', 'spiky', 'parting'] as const), beard: r.chance(0.32) ? r.pick(['full', 'moustache', 'stubble'] as const) : undefined,
    shirt: c, trim: t, pattern: r.pick(['plain', 'stripes', 'check', 'buttons', 'jacket', 'knit'] as const), sleeve: r.pick([4, 9, 13, 13]), pants: r.pick(['#4a566b', '#6b5138', '#3b3f4b', '#7a6a4e', '#56463c']), boots: r.pick(['#4a3a30', '#2d2724', '#7a5a34']), belt: r.chance(0.5) ? '#4b3625' : undefined,
    more(add) {
      const a = r.pick(['#b9473b', '#4f7f9c', '#d9a441', '#5f8a55'])
      if (trade === 0) add('chest', [0, 17.4, 3.2], [8, 9, 1], (p) => p.cloth('#e9e2d2', 0.05).edge(0.85))
      if (trade === 1) brim(add, 34.4, 14, r.pick(['#7a5a3a', '#e4c069', '#4c5560']), 3, a)
      if (trade === 2) { add('chest', [0, 25.6, 0], [11, 2, 7], a, 0.4); add('tail', [-2.4, 21, -4], [3, 8, 1], a) }
      if (trade === 3) { add('head', [0, 36, -0.4], [10, 3, 10], a, 0.9); add('head', [0, 38.6, -0.4], [3, 2, 3], '#f0e6d0') }
      if (trade === 4) for (const s of [1, -1]) add('head', [s * 2.4, 31, 5.45], [4, 3, 1], (p, f) => { p.cloth('#2f2a2c'); if (f === 'front') p.rect(1, 1, 2, 1, '#bfe4ef') }, -0.2)
      if (trade === 5) add('chest', [0, 20, -4.6], [8, 9, 3], (p) => p.cloth('#8a6a44', 0.08).edge(0.8))
    } }
}
