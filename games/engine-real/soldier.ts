import * as THREE from 'three'
import { Character, type Clip, type PlayOptions } from '../engine/character'
import { defineLook, PERSON } from '../engine/looks-kit'
import type { ClayMaterial } from '../engine/materials'
import type { Weapon } from '../engine/models'
import { clamp, lerp, Rng } from '../engine/math'
import { BONES, frame, masses, measure, relax, skeleton, weights, type Frame, type SkinOptions } from './body'
import { Later, spare, work } from './later'
import type { Physics } from '../engine/physics'
import { Fall, type Blow } from './fall'
import { closeUp } from './guns'
import { ACTS, Motion, soften, type ActName, type GunFit, type Intent } from './motion'
import { photoMaterial, soldierOutfit, type Extent, type Role, type Side } from './outfit'
import { bareFace } from './people'
import { luck, watch } from './luck'

// A real body that behaves exactly like Character, so mobs, players and dialogue
// take it unchanged. Soldiers are at the end of this file, civilians in people.ts.

/** What a body is made of. Geometry is shared between bodies of a kind, the material belongs to one. */
export interface Kit {
  frame: Frame
  /** Geometry from fine to coarse, made when it is first needed. */
  levels: readonly Later<THREE.BufferGeometry>[]
  material: ClayMaterial
  /** Metres from the ground to the top of the head. */ height?: number
  /** How far the arms hang away from the body, radians. */ wide?: number
  /** Moves of its own, for a sport. */ motion?: typeof Motion
  /** How far a pack sticks out behind and pouches in front, metres. */ bulk?: readonly [number, number]
}

defineLook('real-frame', { ...PERSON, height: 1.8, heads: 7.4, colors: {}, ownHead: true, draw: (k) => { k.s.box([0.01, 0.01, 0.01], { color: '#000' }) } })

const OWN = new Set(['shoot', 'hit', 'death', 'reload', 'melee', 'vault', 'stagger', 'throw']), ARMED = new Set(['shoot', 'reload', 'melee', 'throw'])
const BOXING = new Set(['jab', 'cross', 'hook', 'uppercut', 'punch', 'guard', 'block', 'kick', 'roundhouse', 'smash', 'cheer', 'celebrate'])
/** Clips that move the legs too. The rest only move the upper body, so a man can walk and wave. */
const WHOLE = new Set(['roll', 'sit', 'kneel', 'sleep', 'drive', 'ride', 'swim', 'climb', 'fly', 'slide', 'dive', 'dance', 'dance2', 'dance3', 'kick', 'roundhouse', 'spin', 'row', 'cheer'])
const LEGS = new Set(['hips', 'legL', 'shinL', 'footL', 'legR', 'shinR', 'footR']), ARMS = ['armL', 'foreL', 'handL', 'armR', 'foreR', 'handR'] as const
const NAMES = ['hips', 'spine', 'chest', 'neck', 'head', ...ARMS, 'legL', 'shinL', 'footL', 'legR', 'shinR', 'footR'] as const
/** Rods that stand for the body when a bullet looks for it: bone, metres along it, bone, metres along it, radius. */
const FLESH: readonly (readonly [string, number, string, number, number])[] = [['head', 0.03, 'head', 0.13, 0.105], ['hips', 0, 'chest', 0.12, 0.165], ...['L', 'R'].flatMap((s) => [[`arm${s}`, 0, `fore${s}`, 0, 0.06], [`fore${s}`, 0, `hand${s}`, 0, 0.05], [`leg${s}`, 0, `shin${s}`, 0, 0.09], [`shin${s}`, 0, `foot${s}`, 0, 0.065]] as [string, number, string, number, number][])]
const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), Q = new THREE.Quaternion(), P = new THREE.Quaternion(), GRIP = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2 - 0.42), box = new THREE.Box3()
const NB = BONES.length, FINGER = BONES.map((n) => /^(finger|tip)/.test(n)), SOLID = { layers: ['world', 'prop'] as ('world' | 'prop')[] }
let spent = 0
/** On phones and tablets bodies count as further away, so they switch to coarser detail sooner. */
const SMALL = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 1.6 : 1

export class RealBody extends Character {
  readonly motion: Motion
  /** Height of the ground in the world, for feet on slopes and stairs. */
  ground: ((x: number, z: number) => number) | null = null
  /** Lean out of cover: -1 to the right, 1 to the left. */
  lean = 0
  /** How the gun is carried: 0 low and relaxed, 1 at the shoulder with the barrel down, 2 aimed. Shooting lifts it by itself. */
  raise = 1
  /** Slides on one leg. */
  slide = false
  /** In the air, 0 to 1: hangs under a canopy, or falls flat. Canopies in parachute.ts says it. */
  hang = 0; dive = 0
  /** Another player: he is off the ground. `grounded` does not say it, it comes from the mark one aims at, which always stands. */
  aloft = false
  /** Everything that is scaled with the size of the body. */
  readonly rig = new THREE.Group()
  private readonly all: Record<string, THREE.Bone>
  private readonly ghost: Character['bones']
  private readonly size: number; private readonly ghostHip: number
  private readonly intent: Intent = { x: 0, y: 0, z: 0, yaw: 0, vx: 0, vz: 0, grounded: true, rise: 0, crouch: 0, aimPitch: 0, lookYaw: 0, lookPitch: 0, lean: 0, raise: 1, gun: null, ground: null, armsFree: false, fist: false, slide: false, hang: 0, dive: 0 }
  private wx = 0; private wz = 0; private ox = 0; private oz = 0
  private gunFit: GunFit | null = null
  /** The gun wears its detailed model. */
  private closer = false
  private own: { name: string; t: number; seconds: number; hit: number; o: PlayOptions } | null = null
  private over = 0; private overWhole = false; private extra = new Set<string>()
  private hot = 0; private struck = 0
  private fall: Fall | null = null
  /** Lets a falling body meet walls, cars and cover. A game with the realistic look sets it for every body it adds. */
  world: Physics | null = null
  private readonly blow: Blow & { on: boolean } = { on: false, at: new THREE.Vector3(), dir: new THREE.Vector3(), power: 1 }
  private far = 5; private level = -1; private owed = 0; private since = 0; private gap = 1; private tick = Math.floor(luck() * 6); private unseen = 0
  private readonly was = new Float32Array(NB * 4 + 10); private readonly now = new Float32Array(NB * 4 + 10); private readonly from = new THREE.Vector3(); private readonly to = new THREE.Vector3(); private blended = false

  constructor(readonly kit: Kit) {
    super({ look: 'real-frame', height: kit.height ?? kit.frame.height })
    const f = kit.frame, me = this as { -readonly [K in 'bones' | 'mesh' | 'material' | 'radius']: Character[K] }
    this.size = this.height / f.height; this.ghost = this.bones; this.ghostHip = this.ghost.hips.position.y; this.ghost.hips.removeFromParent(); this.mesh.removeFromParent(); this.mesh.skeleton.dispose(); this.material.dispose()
    this.all = skeleton(f)
    const mesh = new THREE.SkinnedMesh(kit.levels[kit.levels.length - 1]!.now(), kit.material)
    me.bones = this.all as unknown as Character['bones']; me.material = kit.material; me.mesh = mesh; me.radius = 0.32 * this.size
    mesh.castShadow = mesh.receiveShadow = true; mesh.userData.sharedGeometry = true; mesh.userData.ownMaterial = true
    this.rig.scale.setScalar(this.size); this.rig.add(this.all.hips!, mesh); this.object.add(this.rig)
    mesh.bind(new THREE.Skeleton(BONES.map((n) => this.all[n]!), f.inverse as THREE.Matrix4[]), new THREE.Matrix4())
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, f.height * 0.5, 0), f.height * 1.05)
    mesh.onBeforeRender = (_r, _s, cam) => { const c = cam as THREE.PerspectiveCamera; this.far = A.setFromMatrixPosition(c.matrixWorld).distanceTo(B.setFromMatrixPosition(mesh.matrixWorld)) * (c.isPerspectiveCamera ? Math.min(1, c.fov / 60) : 1) * SMALL; this.unseen = 0 }
    // Shadows are drawn from the coarser copy at the end of the geometry.
    mesh.onBeforeShadow = (_r, _o, _c, _s, g) => { const e = g.userData.extent as Extent | undefined; if (e?.count) g.setDrawRange(e.from, e.count) }
    mesh.onAfterShadow = (_r, _o, _c, _s, g) => { const e = g.userData.extent as Extent | undefined; if (e?.count) g.setDrawRange(0, e.from) }
    this.motion = new (kit.motion ?? Motion)(f, this.all, { wide: kit.wide }); this.motion.onStep = () => { if (this.grounded) this.onStep?.() }
    // Bodies made while a game loads get their middle detail at once, as long as that stays short. During play it would hold the picture for 60 ms a man.
    if (spent < 1500 && spare.now !== spare.play) { const t = watch(); kit.levels[Math.min(1, kit.levels.length - 1)]!.now(); spent += watch() - t }
    this.pick(1)
    const o = this.object, up = THREE.Object3D.prototype.updateMatrixWorld
    // The engine draws bodies between two steps of the game. The pose has to follow, or planted feet would tremble.
    o.updateMatrixWorld = (force?: boolean) => { this.between(); up.call(o, force) }
    this.motion.step(1 / 60, this.read(1 / 60)); soften(this.all); this.keep(); this.keep()
  }
  /** Takes the wanted detail, or the next best that is finished, and has the missing one made in the background. */
  private pick(level: number) {
    const all = this.kit.levels, last = all.length - 1
    let n = Math.min(level, last)
    if (all[n]!.done === null) { all[n]!.ask(last - n); while (n < last && all[n]!.done === null) n++; all[n]!.now() }
    if (n === this.level) return
    this.level = n; this.mesh.geometry = all[n]!.done!
  }
  /** Makes its detail now instead of during play. finest 1 leaves the closest view for later. */
  ready(finest = 0) { for (let i = this.kit.levels.length - 1; i >= finest; i--) this.kit.levels[i]!.now(); for (let i = finest - 1; i >= 0; i--) this.kit.levels[i]?.ask(3); return this }

  override move(vx: number, vz: number) { this.wx = vx; this.wz = vz; return super.move(vx, vz) }
  override define(name: string, clip: Clip) { this.extra.add(name); return super.define(name, clip) }

  override play(name: string, o: PlayOptions = {}): number {
    if (this.fall && name !== 'death') { this.fall = null; this.motion.settle() }
    if (!OWN.has(name) || this.extra.has(name) || (ARMED.has(name) && !this.gunFit)) {
      if (name === 'melee' && !this.extra.has(name)) name = this.weapon ? 'stab' : 'punch'
      if (name === 'reload' && !this.extra.has(name)) return 0
      const s = super.play(name, o)
      if (super.isPlaying()) { this.overWhole = WHOLE.has(name); this.intent.fist = BOXING.has(name) }
      return s
    }
    const speed = o.speed ?? 1
    if (name === 'shoot') { this.motion.recoil(this.weapon!.kind === 'sniper' || this.weapon!.kind === 'shotgun' ? 2 : 1); this.hot = 1.1; o.onHit?.(); o.onEnd?.(); return (o.seconds ?? 0.12) / speed }
    if (name === 'hit') { this.struck = 1; o.onHit?.(); o.onEnd?.(); return (o.seconds ?? 0.35) / speed }
    const seconds = (o.seconds ?? (name === 'death' ? 1.6 : ACTS[name as ActName])) / speed
    super.stop()
    this.own?.o.onEnd?.()
    this.own = { name, t: 0, seconds, hit: name === 'melee' ? 0.42 : name === 'reload' ? 0.78 : name === 'throw' ? 0.5 : 0.3, o }
    if (name === 'death') { this.fall ??= new Fall(this.kit.frame, this.all, this.kit.bulk); this.fall.wait = true } else this.motion.start(name as ActName, seconds)
    return seconds
  }
  override stop() { super.stop(); this.own = null; this.motion.act = null; if (this.fall) { this.fall = null; this.motion.settle(); if (this.gunFit && this.weapon) this.rig.add(this.weapon.object) } return this }
  override isPlaying(name?: string) { return (this.own !== null && (name === undefined || this.own.name === name)) || super.isPlaying(name) }
  override get striking() { const o = this.own; return (o?.name === 'melee' && o.t / o.seconds > 0.34 && o.t / o.seconds < 0.56) || super.striking }

  override hold(w: Weapon | null) {
    const before = this.weapon; super.hold(null); this.gunFit = null; this.closer = false
    if (!w || (w.stance !== 'gun' && w.stance !== 'pistol')) return super.hold(w)
    this.weapon = w
    const o = w.object; o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.scale.setScalar(1); o.updateMatrixWorld(true); box.setFromObject(o)
    this.gunFit = { object: o, fore: w.fore, mag: new THREE.Vector3(0, -0.06, w.kind === 'pistol' ? 0 : 0.1), butt: Math.max(0.1, -box.min.z), tip: Math.max(0.15, box.max.z), sight: Math.max(0.05, box.max.y - 0.016), small: w.stance === 'pistol' }
    // Until the next pose it is where the last one was, never at his feet. The pose before this one had another gun in it, or none.
    this.motion.puts(o); this.place(this.was); this.place(this.now)
    // Whoever takes another one than he had reaches down for it.
    if (before && before.kind !== w.kind && this.person && this.grounded && !this.motion.act) this.motion.start('fetch', ACTS.fetch)
    this.rig.add(o); o.traverse((m) => { if ((m as THREE.Mesh).isMesh) m.castShadow = true }); closeUp(w, false)
    return this
  }
  /** Tells where the next hit lands and which way it pushes, both in the world. 1 is a rifle bullet, 3 a grenade close by. Call it before hurt(). */
  wound(at: THREE.Vector3, dir: THREE.Vector3, power = 1) { const b = this.blow; if (b.on) return; b.on = true; b.dir.copy(dir).normalize(); this.surface(at, b.dir, b.at); b.power = power }
  /** Where a bullet meets the body itself. What the engine reports is the edge of a much wider upright cylinder. */
  surface(at: THREE.Vector3, dir: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    let first = 9, near = 9, side = 0
    for (const [a, up, b, top, wide] of FLESH) {
      A.set(0, up, 0).applyMatrix4(this.all[a]!.matrixWorld); B.set(0, top, 0).applyMatrix4(this.all[b]!.matrixWorld); const r = wide * this.size
      for (let i = 0; i < 5; i++) {
        C.lerpVectors(A, B, i / 4).sub(at); const t = C.dot(dir), off = Math.sqrt(Math.max(0, C.lengthSq() - t * t))
        if (off < r) first = Math.min(first, t - Math.sqrt(r * r - off * off)); else if (off - r < near) { near = off - r; side = t }
      }
    }
    return out.copy(at).addScaledVector(dir, clamp(first < 9 ? first : side, -0.4, 0.9))
  }
  /** The same blow as the body feels it, in its own space. */
  private felt(): Blow | null {
    const b = this.blow, o = this.object, y = o.rotation.y, s = Math.sin(y), c = Math.cos(y), k = 1 / this.size
    if (!b.on) return null
    b.on = false; const p = b.at.sub(o.position), d = b.dir; p.set((p.x * c - p.z * s) * k, p.y * k, (p.x * s + p.z * c) * k); d.set(d.x * c - d.z * s, d.y, d.x * s + d.z * c)
    return b
  }
  /** People do not light up when they are hit. The dust, the jolt and the mark on the screen tell it. */
  override flash() { return this }

  private readonly under = (x: number, z: number) => this.ground!(x * this.size, z * this.size) / this.size
  /** The same, in the space of the body itself. */
  private readonly floor = (x: number, z: number) => { const p = this.object.position, y = this.object.rotation.y, s = Math.sin(y), c = Math.cos(y), k = this.size; return (this.ground!(p.x + (x * c + z * s) * k, p.z + (z * c - x * s) * k) - p.y - this.lift) / k }
  private read(dt: number) {
    const i = this.intent, o = this.object, k = 1 / this.size
    i.x = o.position.x * k; i.y = (o.position.y + this.lift) * k; i.z = o.position.z * k; i.yaw = o.rotation.y; i.vx = this.wx * k; i.vz = this.wz * k
    i.grounded = this.grounded && !this.aloft; i.rise = this.rise * k; i.crouch = this.crouch; i.aimPitch = this.aimPitch; i.lookYaw = this.lookYaw; i.lookPitch = this.lookPitch; i.lean = this.lean; i.slide = this.slide; i.hang = this.hang; i.dive = this.dive
    this.hot = Math.max(0, this.hot - dt); i.raise = this.hot > 0 ? 2 : this.raise; i.gun = this.gunFit; i.ground = this.ground ? this.under : null
    return i
  }

  /** Metres the picture is over the place the game has him at, now and one step before. On a kerb or a pallet that place jumps by a hand or two, a man takes a moment. */
  private lift = 0; private lifted = 0; private stood = false; private climb = 0
  private settle(dt: number) {
    const { from, to } = this, dy = to.y - from.y, way = Math.hypot(to.x - from.x, to.z - from.z), on = this.grounded && !this.aloft && this.object.visible
    this.lifted = this.lift
    // A slope is no step: there the height changes as he goes, and on a steep one it does so in every step and not once.
    const jump = Math.abs(dy) > 0.02 + way * 0.75 ? Math.sign(dy) : 0, steep = jump !== 0 && jump === this.climb, holds = on && this.stood && !this.fall && !steep && way < 0.5 && Math.abs(dy) < 0.75
    if (holds && jump) this.lift -= dy
    this.stood = on; this.climb = jump
    if (this.lift) { const v = Math.min(Math.abs(this.lift) * (this.lift < 0 ? 15 : 11), 3.8) * dt; this.lift = Math.abs(this.lift) - v < 0.002 ? 0 : this.lift - Math.sign(this.lift) * v }
    // With both feet on something nobody rises or sinks faster than this, whatever adds up.
    if (holds) this.lift = clamp(this.lifted - dy + clamp(dy + this.lift - this.lifted, -4.6 * dt, 4.6 * dt), -0.75, 0.75)
  }

  /** Another player: aimed at from far away too, so his feet stay where he put them at every distance. */
  person = false
  override update(dt: number) {
    work()
    const o = this.own
    if (o) {
      const before = o.t / o.seconds; o.t += dt; const u = o.t / o.seconds
      if (before < o.hit && u >= o.hit) o.o.onHit?.()
      if (u >= 1 && before < 1) { o.o.onEnd?.(); if (this.own === o && o.name !== 'death') this.own = null }
    }
    const blow = this.struck && !this.fall ? this.felt() : null
    if (blow) { this.motion.struck(blow.at, blow.dir, blow.power); this.struck = 0 }
    if (this.struck) {
      // A blow arrives as a sudden change of speed. Without one, it came from the front.
      let x = this.wx - this.ox, z = this.wz - this.oz; const l = Math.hypot(x, z), y = this.object.rotation.y
      if (l > 0.6) { x /= l; z /= l } else { x = -Math.sin(y); z = -Math.cos(y) }
      this.motion.kick(x * Math.cos(y) - z * Math.sin(y), x * Math.sin(y) + z * Math.cos(y), clamp(0.7 + l * 0.12, 0.7, 1.7)); this.struck = 0
    }
    // On a wide land most people are far away or behind the player. Ten or fifteen poses a second are enough there.
    const step = this.unseen > 0.4 ? (this.unseen > 2 ? 6 : 3) : this.person ? (this.far > 90 ? 4 : this.far > 45 ? 2 : 1) : this.far > 34 ? 3 : this.far > 20 ? 2 : 1
    this.unseen += dt; this.owed += dt; this.tick++; this.since++
    this.from.copy(this.to); this.to.copy(this.object.position); this.settle(dt)
    if (dt > 0 && this.tick % step) return
    dt = Math.min(0.1, this.owed); this.owed = 0
    const near = this.level === 0 ? 5.5 : 4.5, mid = this.level <= 1 ? 13 : 11.5, off = this.level <= 2 ? 34 : 31
    this.pick(this.far < near ? 0 : this.far < mid ? 1 : this.far < off ? 2 : 3)
    const nearby = this.far < (this.closer ? 9.5 : 8.5); if (nearby !== this.closer && this.gunFit && this.weapon) closeUp(this.weapon, (this.closer = nearby))
    if (this.fall) this.collapse(dt); else {
      const i = this.read(dt), w = this.weapon, small = (w?.kind === 'grenade' || w?.kind === 'knife') && this.offhand === null, held = !this.gunFit && !small && (w !== null || this.offhand !== null), clip = super.isPlaying()
      if (!clip) i.fist = small
      this.over = clamp(this.over + (clip ? dt / 0.1 : -dt / 0.16)); i.armsFree = held && !clip
      this.motion.step(dt, i)
      if (this.over > 0 || held) this.borrow(dt, held)
      soften(this.all)
    }
    this.ox = this.wx; this.oz = this.wz; if (!this.fall) { this.lay.copy(this.object.position); this.lay.y += this.lift }
    this.keep()
  }
  /** Runs the engine's own clips on a second skeleton and lays them over the pose. */
  private borrow(dt: number, held: boolean) {
    const me = this as { bones: Character['bones'] }, real = this.bones, w = this.weapon, k = this.over * this.over * (3 - 2 * this.over)
    me.bones = this.ghost; if (this.gunFit) this.weapon = null
    super.update(dt)
    me.bones = real; this.weapon = w
    if (held) for (const n of ARMS) this.all[n]!.quaternion.copy(this.ghost[n].quaternion)
    if (k > 0) {
      for (const n of NAMES) if (this.overWhole || !LEGS.has(n)) this.all[n]!.quaternion.slerp(this.ghost[n].quaternion, k)
      if (this.overWhole) { const h = this.all.hips!.position, g = this.ghost.hips.position, s = this.kit.frame.hipY / this.ghostHip; h.x = lerp(h.x, g.x * s, k); h.y = lerp(h.y, g.y * s, k); h.z = lerp(h.z, g.z * s, k); h.y += this.sunk() * k }
      if (this.gunFit) this.follow(k)
    }
    if (held && w?.stance !== 'shield') this.motion.fists(dt)
  }
  /** How deep a foot or knee is below the ground. */
  private sunk() {
    let deep = 0
    const hips = this.all.hips!
    for (const S of ['L', 'R']) { const leg = this.all[`leg${S}`]!, shin = this.all[`shin${S}`]!, foot = this.all[`foot${S}`]!; A.copy(leg.position).applyQuaternion(hips.quaternion).add(hips.position); Q.multiplyQuaternions(hips.quaternion, leg.quaternion); A.add(B.copy(shin.position).applyQuaternion(Q)); deep = Math.max(deep, 0.065 - A.y); Q.multiply(shin.quaternion); A.add(B.copy(foot.position).applyQuaternion(Q)); deep = Math.max(deep, this.kit.frame.ankle - A.y) }
    return deep
  }
  /** Moves the gun with the right hand instead of the hand with the gun. */
  private follow(k: number) {
    A.set(0, 0, 0); Q.identity()
    for (const n of ['hips', 'spine', 'chest', 'armR', 'foreR', 'handR'] as const) { const b = this.all[n]!; A.add(B.copy(b.position).applyQuaternion(Q)); Q.multiply(b.quaternion) }
    A.add(B.set(0.022, -0.083, 0.012).applyQuaternion(Q)); Q.multiply(GRIP)
    const o = this.gunFit!.object; o.position.lerp(A, k); o.quaternion.slerp(Q, k)
  }
  private collapse(dt: number) {
    const f = this.fall!, p = this.object.position, y = this.object.rotation.y, s = Math.sin(y), c = Math.cos(y), k = 1 / this.size
    if (f.wait) { const x = (this.ox + this.wx) * 0.5 * k, z = (this.oz + this.wz) * 0.5 * k; f.begin(x * c - z * s, this.grounded ? 0 : this.rise * k, x * s + z * c, this.gunFit?.object ?? null, this.felt(), this.gunFit ? [this.gunFit.butt, this.gunFit.tip] : undefined); this.sent = 0; this.touchAt = 0 }
    if (this.world && !f.still && f.age >= this.touchAt) { this.touchAt = f.age + 0.3; this.touch(f) }
    // The engine slides the body along when it is knocked over. Here that push goes into the chest, and the rest stays where it lies.
    const dx = (p.x - this.lay.x) * k, dy = (p.y + this.lift - this.lay.y) * k, dz = (p.z - this.lay.z) * k, lx = dx * c - dz * s, lz = dx * s + dz * c, l = Math.hypot(dx, dz)
    if (l < 1 && Math.abs(dy) < 1) { f.shift(-lx, -dy, -lz); if (this.sent < 0.12 && l > 0) { const v = Math.min(3.4, l / dt) * (dt / 0.12) / l; f.shove(lx * v, 0, lz * v) } }
    this.sent += dt; this.lay.copy(p); this.lay.y += this.lift
    f.step(dt, this.ground ? this.floor : null)
    this.motion.loose(dt, f.holding); soften(this.all)
  }
  private touchAt = 0
  /** Finds the walls, cars and sandbags a falling body can lean on or slide down. */
  private touch(f: Fall) {
    const w = this.world!, o = this.object, y = o.rotation.y, s = Math.sin(y), c = Math.cos(y), k = 1 / this.size, h = this.all.hips!.position, hx = o.position.x + (h.x * c + h.z * s) * this.size, hz = o.position.z + (h.z * c - h.x * s) * this.size
    f.walls.length = 0
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2; B.set(Math.sin(a), 0, Math.cos(a))
      const hit = w.raycast(A.set(hx, o.position.y + 0.3, hz), B, 1.9, SOLID)
      if (!hit || Math.abs(hit.normal.y) > 0.4) continue
      const n = hit.normal, l = Math.hypot(n.x, n.z), nx = n.x / l, nz = n.z / l, px = hit.point.x, pz = hit.point.z, dx = (px - o.position.x) * k, dz = (pz - o.position.z) * k
      const x = dx * c - dz * s, z = dx * s + dz * c, lx = nx * c - nz * s, lz = nx * s + nz * c
      if (f.walls.some((v) => v.nx * lx + v.nz * lz > 0.98 && Math.abs((x - v.x) * v.nx + (z - v.z) * v.nz) < 0.05 && Math.hypot(x - v.x, z - v.z) < 0.5)) continue
      const tall = w.raycast(A.set(hx, o.position.y + 1.25, hz), B, hit.distance + 0.35, SOLID), top = tall ? 3 : (w.groundAt(px - nx * 0.12, pz - nz * 0.12, o.position.y + 1.3) - o.position.y) * k
      if (top > 0.1) f.walls.push({ x, z, nx: lx, nz: lz, top })
    }
  }
  private sent = 0; private readonly lay = new THREE.Vector3()
  /** Remembers this pose and the one before it. */
  private keep() {
    const { was, now, all } = this
    if (this.blended) this.blended = false
    was.set(now); this.gap = Math.max(1, this.since); this.since = 0
    let o = 0
    for (let i = 0; i < NB; i++) { const q = all[BONES[i]!]!.quaternion; now[o++] = q.x; now[o++] = q.y; now[o++] = q.z; now[o++] = q.w }
    const h = all.hips!.position; now[o++] = h.x; now[o++] = h.y; now[o++] = h.z
    this.place(now)
  }
  /** The gun, behind the bones and the hips. */
  private place(to: Float32Array) { const g = this.gunFit?.object; let o = NB * 4 + 3; if (g) { to[o++] = g.position.x; to[o++] = g.position.y; to[o++] = g.position.z; to[o++] = g.quaternion.x; to[o++] = g.quaternion.y; to[o++] = g.quaternion.z; to[o++] = g.quaternion.w } }
  private mix(q: THREE.Quaternion, o: number, t: number) { const { was, now } = this; P.set(was[o]!, was[o + 1]!, was[o + 2]!, was[o + 3]!); q.set(now[o]!, now[o + 1]!, now[o + 2]!, now[o + 3]!); const s = P.dot(q) < 0 ? -1 : 1; q.set(lerp(P.x * s, q.x, t), lerp(P.y * s, q.y, t), lerp(P.z * s, q.z, t), lerp(P.w * s, q.w, t)).normalize() }
  /**
   * The pose for the moment that is drawn. The way since the last step tells how far that moment is, and where a pose is made
   * only every few steps it goes over evenly from one to the next, always the same bit behind. That is what keeps a planted
   * foot in its place at every distance: a pose that stands still under a body that glides trembles.
   */
  private between() {
    const d = this.from.distanceToSquared(this.to)
    let t = 1
    if (d > 1e-7 && d < 4) { A.subVectors(this.to, this.from); t = clamp(B.subVectors(this.object.position, this.from).dot(A) / d) }
    this.rig.position.y = lerp(this.lifted, this.lift, t)
    t = d < 4 && this.unseen < 0.4 ? Math.min(1, (this.since + t) / this.gap) : 1
    if (t > 0.995 && !this.blended) return
    this.blended = t <= 0.995
    const { was, now, all } = this
    let o = 0
    // Nobody sees fingers from far away.
    const all_ = this.far < 18
    for (let i = 0; i < NB; i++, o += 4) if (all_ || !FINGER[i]) this.mix(all[BONES[i]!]!.quaternion, o, t)
    all.hips!.position.set(lerp(was[o]!, now[o]!, t), lerp(was[o + 1]!, now[o + 1]!, t), lerp(was[o + 2]!, now[o + 2]!, t)); o += 3
    const g = this.gunFit?.object; if (g && !this.fall) { g.position.set(lerp(was[o]!, now[o]!, t), lerp(was[o + 1]!, now[o + 1]!, t), lerp(was[o + 2]!, now[o + 2]!, t)); this.mix(g.quaternion, o + 3, t) }
  }
}

// ---- Soldiers ---------------------------------------------------------------

export const SIDES = ['desert', 'urban', 'winter', 'night'] as const
export const ROLES = ['rifleman', 'heavy', 'scout', 'marksman', 'officer'] as const
export interface SoldierOptions {
  /** desert, urban, winter or night. Tell the two teams of a game apart with two of them. */ side?: Side
  /** rifleman, heavy, scout, marksman, officer. */ role?: Role
  /** 0 to 7 shows a face under the helmet instead of a mask. Officers always show one. */ face?: number
  /** 0 clean to 1 caked in dust. */ dirt?: number
  height?: number
  /** Same seed, same man. */ seed?: number
}

/** A soldier in full gear. Give it a gun with body.hold(gun('rifle')). */
export function soldier(o: SoldierOptions = {}): RealBody {
  const { side, r, bare, k } = dressed(o)
  const m = photoMaterial(k.body, k.head, bare?.url), shade = lerp(0.9, 1.06, r.next()), warm = (r.next() - 0.5) * 0.05, [t0, t1, , t3] = m.tint.value
  t0!.set(shade * (1 + warm), shade, shade * (1 - warm)); t1!.copy(t0!).multiplyScalar(lerp(0.94, 1.05, r.next())); t3!.set(...k.gloveTint)
  const g = m.grime.value; g.set(...DUST[side], (o.dirt ?? lerp(0.35, 0.75, r.next())) * 1.0)
  return new RealBody({ frame: k.frame, levels: k.levels, material: m, height: o.height ?? 1.8 * lerp(0.965, 1.035, r.next()), wide: 0.2, bulk: k.bulk })
}
const OFFICERS = [6, 2, 7, 0]
/** Faces of officers that are ready, by side. Whoever comes later wears one of them, so no face has to be made during play. */
const readyFaces = new Map<Side, number[]>()
const oneOf = (list: readonly number[], r: Rng) => list[Math.floor(r.next() * list.length)] ?? 0
function dressed(o: SoldierOptions) {
  const side = o.side ?? 'desert', role = o.role ?? 'rifleman', r = new Rng(o.seed ?? Math.floor(Math.random() * 1e6)), who = o.face ?? (role === 'officer' ? oneOf(readyFaces.get(side) ?? OFFICERS, r) : null), bare = who === null ? null : bareFace(who)
  return { side, r, bare, who, k: soldierOutfit(side, role, role === 'rifleman' || role === 'heavy', bare) }
}
const DUST: Record<Side, [number, number, number]> = { desert: [0.42, 0.33, 0.22], urban: [0.24, 0.22, 0.2], winter: [0.2, 0.17, 0.14], night: [0.17, 0.15, 0.12] }

/**
 * Call in setup with one body of every kind that will turn up later. Their shapes and shaders are built while the game loads,
 * so nobody causes a hitch by walking in. The bodies stay hidden. Real ones are still made with soldier() and person().
 */
export function prepareBodies(ctx: { scene: THREE.Scene }, bodies: readonly RealBody[]) {
  for (const b of bodies) { b.ready(1).object.visible = false; ctx.scene.add(b.object) }
}
/**
 * The same for soldiers that nobody sees before the run: pictures and shaders are ready with the menu, the shapes are made while it is open.
 * Whoever is needed earlier is made at once. after(i) runs when number i is there.
 */
export function prepareSoldiers(ctx: { scene: THREE.Scene }, list: readonly SoldierOptions[], after?: (i: number) => void) {
  list.forEach((o, i) => {
    const { bare, who, side, k } = dressed(o), key = `${k.body} ${k.head} ${bare?.url ?? ''}`
    if (who !== null && o.role === 'officer') { const f = readyFaces.get(side) ?? []; if (!f.includes(who)) readyFaces.set(side, [...f, who]) }
    // An empty shape in the same clothes brings the shader and the pictures to the graphics card.
    if (!standIns.has(key)) {
      standIns.add(key)
      const m = new THREE.SkinnedMesh(NOTHING, photoMaterial(k.body, k.head, bare?.url)); m.bind(new THREE.Skeleton([new THREE.Bone()]), new THREE.Matrix4()); m.castShadow = m.receiveShadow = true; m.visible = false
      m.userData.sharedGeometry = true; ctx.scene.add(m)
    }
    // The rough shape of everybody first, then the finer ones: whoever clicks at once still meets men, only less detailed ones for a second.
    const last = k.levels.length - 1
    for (let l = last; l > 0; l--) k.levels[l]!.ask(3 + last - l)
    new Later(function* () { yield* k.levels[Math.min(1, last)]!.wait(); after?.(i); return true }).ask(3 + last)
  })
}
/** Bends with bones and has no size. Stands in for bodies and arms that are still being made. It has normals, because without them the graphics card gets another shader, and the right one would be made in the middle of a fight. */
export const NOTHING = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(9, 3)).setAttribute('normal', new THREE.Float32BufferAttribute(9, 3)).setAttribute('skinIndex', new THREE.Uint8BufferAttribute(12, 4)).setAttribute('skinWeight', new THREE.Float32BufferAttribute(12, 4)), standIns = new Set<string>()

// ---- Models from outside ----------------------------------------------------

interface Skinned { frame: Frame; level: Later<THREE.BufferGeometry> }
const skinned = new WeakMap<THREE.BufferGeometry, Skinned>()

/** Lets a material light up when the body is hit, whatever it is made of. */
function flashing(material: THREE.Material): ClayMaterial {
  const m = material.clone() as ClayMaterial, before = material.onBeforeCompile, key = material.customProgramCacheKey.bind(material)
  m.flash = { value: new THREE.Vector4(0, 0, 0, 0) }
  m.onBeforeCompile = (s, r) => { before.call(m, s, r); s.uniforms.uSkinFlash = m.flash; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec4 uSkinFlash;').replace('#include <opaque_fragment>', 'outgoingLight = mix(outgoingLight, uSkinFlash.rgb, uSkinFlash.a);\n#include <opaque_fragment>') }
  m.customProgramCacheKey = () => `${key()} real-skin`
  return m
}

/**
 * Gives a finished model a skeleton. The model stands upright with its arms held away from its body, like a tailor's
 * dummy. The result moves, fights and falls like every other body. Call it again with the same geometry for more of them.
 */
export function skinModel(geometry: THREE.BufferGeometry, material: THREE.Material, o: SkinOptions = {}): RealBody {
  let k = skinned.get(geometry)
  if (!k) {
    const g = geometry.clone(); if (o.turn) g.rotateY(o.turn)
    if (!g.attributes.normal) g.computeVertexNormals()
    g.computeBoundingBox(); const b = g.boundingBox!, tall = b.max.y - b.min.y
    if (!(tall > 0)) throw new Error('skinModel: the geometry is empty')
    // Bones are placed in a body of ordinary height. Its real height is a scale on top.
    const K = 1.8 / tall, feet = middle(g.attributes.position as THREE.BufferAttribute, b.min.y, tall)
    g.translate(-feet.x, -b.min.y, -feet.y).scale(K, K, K)
    const pos = new Float32Array(g.attributes.position!.count * 3), p = g.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < p.count; i++) { pos[i * 3] = p.getX(i); pos[i * 3 + 1] = p.getY(i); pos[i * 3 + 2] = p.getZ(i) }
    const f = frame({ ...measure(pos, 1.8), ...o.joints }, 1.8), index = g.index?.array ?? Uint32Array.from({ length: p.count }, (_, i) => i), w = relax(weights(pos, f, 'body', masses(f)), pos, index, 3)
    g.setAttribute('skinIndex', new THREE.BufferAttribute(w.index, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(w.weight, 4, true))
    k = { frame: f, level: Later.of(g) }; skinned.set(geometry, k); geometry.userData.height = tall
  }
  return new RealBody({ frame: k.frame, levels: [k.level], material: flashing(material), height: o.height ?? (geometry.userData.height as number), wide: 0.14 })
}
/** Middle of the feet, seen from above. */
function middle(p: THREE.BufferAttribute, low: number, tall: number) {
  const b = new THREE.Box2()
  for (let i = 0; i < p.count; i++) if (p.getY(i) < low + tall * 0.12) b.expandByPoint(new THREE.Vector2(p.getX(i), p.getZ(i)))
  const c = b.getCenter(new THREE.Vector2()); c.y -= tall * 0.028
  return c
}
