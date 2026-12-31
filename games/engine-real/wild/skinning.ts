import * as THREE from 'three'
import type { Ctx } from '../../engine/types'
import { clamp, lerp, smooth } from '../../engine/math'
import { Pelt, stage, type Peel } from './hide'
import type { Hunter } from './hunter'
import type { Mover } from './huntermove'
import type { Pose } from './types'

// The hunter takes a hide: what his hands do, the knife, the hide on its way from the animal to his pack, on the pack and in the camp. The game
// says how far he is (clock and share), everything else follows from that and from where the hide is in this picture. Looks only.

/** An animal as far as its hide needs it: a body of wild.ts. */
export interface Hided { readonly object: THREE.Object3D; readonly pose: Pose | undefined; hide(layers: number): Pelt | null }
/** What he is at. c: seconds since his knee was down, those he saved by an earlier start counted in. peel: how far the hide is off, 0 to 1. */
export interface Taking { job: 'skin' | 'hang'; key: object; body: Hided | null; c: number; peel: number; /** Where it goes in the camp. */ to?: { x: number; z: number } }
export interface Times { knife: number; frees: number; rolled: number; hang: number }
/** For the mover: where his hands are, and what they do. */
export interface Handling { /** After the trunk stands: works out the two hands. */ place(): void; readonly hands: [Touch, Touch]; /** How far he bends down to it beyond kneeling. */ bow: number }
export interface Touch { /** Middle of the fist, in the world. */ at: THREE.Vector3; turn: THREE.Quaternion; /** 0 open, 1 closed. */ grip: number }

const touch = (): Touch => ({ at: new THREE.Vector3(), turn: new THREE.Quaternion(), grip: 0.3 }), E = new THREE.Euler(), A = new THREE.Vector3(), B = new THREE.Vector3(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), M = new THREE.Matrix4()
/** Middle of the fist, and the way the knife points in it, seen from the hand. */
export const PALM = new THREE.Vector3(0, -0.034, 0.088); const BLADE = new THREE.Vector3(0.36, -0.22, 0.9).normalize(), TIP = 0.135
/** On his pack: on the bedroll, above that one, and in the notch behind both. How far it lies askew, radians. As the pack lies when he stands at rest. */
const SLOTS = [[0, 1.165, -0.355, 0.03], [0.015, 1.33, -0.325, -0.05], [-0.02, 1.235, -0.49, 0.07]] as const
interface Kept { pelt: Pelt; /** Where on the pack, -1 nowhere. */ slot: number; held: number; home: boolean; /** What the points were worked out for. */ was: number }

export class Hides implements Handling {
  readonly hands: [Touch, Touch] = [touch(), touch()]; bow = 0; /** 'cut', 'pull', 'roll', 'stow', each as it begins. For what one hears. */ onDo: ((what: string) => void) | null = null; private doing = ''
  private does(what: string) { if (what !== this.doing) { this.doing = what; if (what) this.onDo?.(what.replace(/\d/, '')) } } /** Without blood nothing of it is shown, only the rolled hide. */ bare = false
  private readonly all = new Map<object, Kept>(); private now: Taking | null = null; private readonly knife = blade(); private readonly from = { at: new THREE.Vector3(), yaw: 0, on: null as object | null }; private readonly path = [0, 1, 2, 3].map(() => new THREE.Vector3()); private readonly peel: Peel = { k: 0, cut: 0.5, held: 0, over: 1, rolled: 0, hand: 0.16 }; private armed = 0
  constructor(private readonly ctx: Ctx, private readonly body: Hunter, private readonly move: Mover, private readonly times: Times, private readonly ground: (x: number, z: number) => number) { body.object.add(this.knife); this.knife.visible = false }
  private get lists() { const r = this.ctx.renderer as unknown as { shadow?: { movers: THREE.Object3D[] }; trails?: THREE.Object3D[] }; return [r.trails, r.shadow?.movers] as const }
  begin() { for (const k of [...this.all.keys()]) this.drop(k); this.now = null; this.from.on = null; this.knife.visible = false; this.move.want.skin = null }
  private drop(key: object) { const k = this.all.get(key); if (!k) return; const [trails, movers] = this.lists; for (const [l, o] of [[trails, k.pelt.trail], [movers, k.pelt.object]] as [THREE.Object3D[] | undefined, THREE.Object3D][]) { const i = l?.indexOf(o) ?? -1; if (i >= 0) l!.splice(i, 1) } k.pelt.dispose(); this.all.delete(key) }
  /** The hide of this animal, made when it is needed for the first time. */
  private of(key: object, body: Hided | null) { let k = this.all.get(key); if (k || !body?.pose) return k ?? null; const pelt = body.hide([3, 6, 9][this.ctx.renderer.quality] ?? 6); if (!pelt) return null; const [trails, movers] = this.lists; this.ctx.scene.add(pelt.object); pelt.object.userData.ball = new THREE.Sphere(new THREE.Vector3(0, 0.4, 0), 1.3); trails?.push(pelt.trail); movers?.push(pelt.object); k = { pelt, slot: -1, held: 0, home: false, was: -1 }; this.all.set(key, k); return k }
  /** Before the hunter moves. pack: what hangs there, in the order he took it. half: animals whose hide is partly off. */
  frame(dt: number, act: Taking | null, pack: readonly object[], half: readonly { key: object; body: Hided | null; peel: number }[] = []) {
    this.now = act; this.move.want.skin = act ? this : null; const T = this.times
    for (const h of half) if (h.key !== act?.key) this.lies(dt, h.key, h.body, h.peel, 0, 0)
    if (act?.job === 'skin' && act.c < T.rolled) this.lies(dt, act.key, act.body, act.peel, act.c > T.knife && act.c < T.frees ? 1 : 0, smooth(clamp((act.c - T.frees - 0.12) / (T.rolled - T.frees - 0.12))))
    for (const key of pack) { const k = this.all.get(key); if (k && k.slot < 0) { let s = 0; while ([...this.all.values()].some((o) => o.slot === s)) s++; k.slot = Math.min(s, 2) } }
  }
  private lies(dt: number, key: object, body: Hided | null, share: number, holds: number, rolled: number) {
    if (!body?.pose) return; const k = this.of(key, body); if (!k) return; const s = stage(share), p = this.peel, goal = holds && s.k > 0.01 ? 1 : 0; k.held += (goal - k.held) * (1 - Math.exp(-dt * (goal ? 9 : 6))); if (Math.abs(goal - k.held) < 0.004) k.held = goal
    const is = share + k.held * 7 + rolled * 31; if (is === k.was) return; k.was = is; p.k = s.k; p.cut = s.cut; p.held = k.held; p.over = lerp(1, -1, smooth(clamp((s.k - 0.3) / 0.6))); p.rolled = rolled; p.hand = s.hand; p.lean = lerp(0.12, -0.5, 1 - s.stroke); k.pelt.object.visible = !this.bare && s.k > 0.004; k.pelt.frame(body.pose, body.object, p)
  }
  /** Where he has to kneel to have the belly of this body under his hands: the middle of his hips and the way he faces. on: metres further ahead along it. The rules know only where it was hit; how it came to lie is different every time. */
  where(key: object, body: Hided | null, on: number, out: { x: number; z: number; yaw: number }) {
    const k = this.of(key, body); if (!k || !body?.pose) return false; if (k.was < 0) this.lies(0, key, body, 0, 0, 0); if (k.pelt.loose) return false
    k.pelt.belly(A, B); out.x = A.x + B.x * 0.5 + B.z * on * k.pelt.side; out.z = A.z + B.z * 0.5 - B.x * on * k.pelt.side; out.yaw = Math.atan2(-B.x, -B.z); return true
  }
  /** His hands in this picture. */
  place() {
    const a = this.now, T = this.times, b = this.body.body, face = this.move.face, [l, r] = this.hands; if (!a) return; const c = a.c, k = this.all.get(a.key), on = (x: number, y: number, z: number, out: THREE.Vector3) => b.on('chest', A.set(x, y, z), out)
    // Nothing to do yet: before his chest.
    on(0.17, 1.13, 0.3, l.at); on(-0.17, 1.13, 0.3, r.at); l.turn.setFromEuler(E.set(0.55, face - 0.3, 0.1, 'YXZ')); r.turn.setFromEuler(E.set(0.55, face + 0.45, -0.25, 'YXZ')); l.grip = r.grip = 0.35; this.bow = 0.05; this.armed = 0; if (!k) return
    if (a.job === 'skin' && c < T.rolled) {
      const s = stage(a.peel), p = this.peel; this.does(c < T.knife ? '' : c >= T.frees ? 'roll' : s.pull > 0.02 ? `pull${Math.floor(s.k * 2.99)}` : `cut${Math.floor(s.k * 3.01)}`); const S = (x: number, y: number) => smooth(clamp((c - x) / (y - x))), out = S(0, 0.24) * (1 - S(T.frees, T.frees + 0.22)), work = S(0.2, T.knife) * (1 - S(T.frees - 0.05, T.frees + 0.15))
      // The knife hangs at his right hip. Along the belly in one long cut, then short strokes behind the hand that pulls.
      const hip = b.on('hips', A.set(-0.21, 0.98, 0.1), B); this.armed = out > 0.5 ? 1 : 0; r.grip = 0.35 + 0.6 * Math.max(out, work); r.at.lerp(hip, bump(clamp(c / 0.48)) + bump(clamp((c - T.frees + 0.1) / 0.5)))
      if (work > 0) { const cutting = s.cut > -0.49, to = cutting ? clamp(s.cut, Math.max(-0.36, -0.17 * k.pelt.side - 0.37), Math.min(0.33, 0.37 - 0.17 * k.pelt.side)) : clamp(s.hand + 0.04 - 0.13 * s.stroke * Math.sin(s.wave), -0.4, 0.4); if (cutting !== this.cuts) { this.cuts = cutting; this.gap = c < T.knife + 0.1 ? 0 : this.zed - to; this.gone = c } const z = (this.zed = to + this.gap * (1 - smooth(clamp((c - this.gone) / 0.28)))); k.pelt.edge(z, p, B, 0.012); const off = cutting ? 0 : 1 - s.stroke; this.tip(r, B, work); if (off > 0) r.at.lerp(on(-0.33, 0.98, 0.2, B), off * work) }
      // The left hand spreads the coat ahead of the knife, then holds the flap.
      const holds = S(0.15, T.knife) * (1 - S(T.frees, T.frees + 0.2)); if (holds > 0) { k.pelt.edge(clamp(s.cut + 0.17, -0.3, 0.36), p, B, 0.05); if (s.k > 0) B.lerp(k.pelt.grip, k.held); l.grip = lerp(0.2, 0.95, k.held); l.at.lerp(B, holds) }
      this.bow = 0.27 * Math.max(work, holds) + (s.k > 0.01 ? 0.12 * s.stroke - 0.2 * s.pull + 0.3 * s.k * (1 - s.pull) * work : 0.06)
      const roll = S(T.frees + 0.08, T.frees + 0.34); if (roll > 0) { const e = k.pelt.ends, first = A.set(Math.cos(face), 0, -Math.sin(face)).dot(B.subVectors(e[0], e[1])) > 0 ? 0 : 1, lift = k.pelt.thick * 0.6; l.at.lerp(B.copy(e[first]!).addScaledVector(UP, lift), roll); r.at.lerp(B.copy(e[1 - first]!).addScaledVector(UP, lift), roll); l.grip = r.grip = lerp(0.3, 0.6, roll); this.bow = lerp(this.bow, 0.34, roll) }
      return
    }
    // The roll goes from the ground before his chest and round his left side to the pack, or the other way.
    const P = this.path, way = a.job === 'skin' ? clamp((c - T.rolled) / 1.3) : 1 - clamp((c % T.hang) / (T.hang * 0.94)), from = this.from, i = Math.max(0, k.slot)
    if (a.job === 'skin') { if (from.on !== a.key) { from.on = a.key; if (k.pelt.object.visible || !this.bare) { from.at.copy(k.pelt.mid); const x = k.pelt.axis; from.yaw = Math.atan2(-x.z, x.x); if (Math.cos(from.yaw - face) < 0) from.yaw += Math.PI } else { from.at.set(this.move.root.x + Math.sin(face) * 0.6, 0, this.move.root.z + Math.cos(face) * 0.6); from.at.y = this.ground(from.at.x, from.at.z) + 0.3; from.yaw = face } } P[0]!.copy(from.at) } else { from.on = null; from.yaw = face; const t = a.to!; P[0]!.set(t.x, this.ground(t.x, t.z) + k.pelt.thick - 0.01, t.z) }
    on(0.02, 1.2, 0.33, P[1]!); on(0.44, 1.2, 0.02, P[2]!); this.slot(i, P[3]!, Q); const u = 3 * smooth(way), n = Math.min(2, Math.floor(u)), t = u - n, p0 = n ? P[n - 1]! : A.copy(P[0]!).multiplyScalar(2).sub(P[1]!), p1 = P[n]!, p2 = P[n + 1]!, p3 = n < 2 ? P[n + 2]! : B.copy(P[3]!).multiplyScalar(2).sub(P[2]!), at = this.at, h = k.pelt
    for (const e of [0, 1, 2] as const) { const x = p0.getComponent(e), y = p1.getComponent(e), z = p2.getComponent(e), w = p3.getComponent(e); at.setComponent(e, 0.5 * (2 * y + (z - x) * t + (2 * x - 5 * y + 4 * z - w) * t * t + (3 * y - x - 3 * z + w) * t * t * t)) }
    const round = Math.PI * smooth(clamp((u - 0.7) / 2.3)), yaw = lerp(from.yaw + wrap(from.yaw, face), face, smooth(clamp(u))) + round; this.turn.setFromAxisAngle(UP, yaw); const last = smooth(clamp((u - 2.5) / 0.5)); if (last) this.turn.slerp(Q.multiply(HALF), last)
    h.object.visible = true; h.rigid(at, this.turn, a.job === 'hang' || way > 0.3); k.home = false
    // The left hand goes with it, the right one lets go when it passes his side.
    const grab = (x: number, o: Touch) => { o.at.set(x, h.thick * 0.55, 0).applyQuaternion(this.turn).add(at); o.grip = 0.62 }; grab(0.2 * Math.cos(round), l); l.turn.setFromEuler(E.set(0.35 + 0.35 * smooth(clamp(u - 1)), face - 0.25 - 1.2 * smooth(clamp((u - 1.6) / 1.2)), 0.15 - 0.9 * smooth(clamp((u - 1.4) / 1.2)), 'YXZ'))
    const off = smooth(clamp((u - 1) / 0.6)); B.copy(r.at); grab(-0.2 * Math.cos(round), r); r.at.lerp(B, off); r.grip = lerp(0.62, 0.35, off); this.bow = 0.42 * (1 - smooth(clamp(u * 1.4)))
    this.does(way > 0.8 ? 'stow' : ''); if (a.job === 'hang' && way <= 0) k.home = true
  }
  /** Where along the body the knife is, and its way from the long cut back to the flap. */ private zed = 0; private gap = 0; private gone = 0; private cuts = true
  private readonly at = new THREE.Vector3(); private readonly turn = new THREE.Quaternion()
  /** The tip of the knife is there. */
  private tip(o: Touch, p: THREE.Vector3, k: number) { const f = this.move.face; Q.setFromEuler(E.set(0.42, f + 0.35, -0.35, 'YXZ')); o.turn.slerp(Q, k); A.copy(BLADE).applyQuaternion(o.turn).multiplyScalar(-TIP).add(p); o.at.lerp(A, k) }
  private slot(i: number, at: THREE.Vector3, turn: THREE.Quaternion) { const b = this.body.body, s = SLOTS[i]!; b.on('pack', A.set(s[0], s[1], s[2]), at); return turn.setFromRotationMatrix(M.extractRotation(b.now[b.names.pack!]!)).multiply(TILT.setFromAxisAngle(FORE, s[3])) }
  /** After his body stands: what hangs on him, and the knife in his hand. */
  after(home: readonly { key: object; to: { x: number; z: number } }[]) {
    const busy = this.now && (this.now.job === 'hang' || this.now.c >= this.times.rolled) ? this.now.key : null
    for (const [key, k] of this.all) if (k.slot >= 0 && key !== busy) { if (home.some((h) => h.key === key)) { k.slot = -1; k.home = true } else { this.slot(k.slot, B, Q); k.pelt.object.visible = this.body.object.visible; k.pelt.rigid(B, Q, true) } }
    for (const h of home) { const k = this.all.get(h.key); if (k && h.key !== busy && k.home) { k.home = false; k.pelt.object.visible = true; k.pelt.rigid(A.set(h.to.x, this.ground(h.to.x, h.to.z) + k.pelt.thick - 0.01, h.to.z), Q.identity(), true) } }
    const n = this.knife, h = this.body.pose.hands[1]; n.visible = !!this.now && this.armed > 0; if (n.visible) { n.quaternion.copy(h.turn).multiply(HOLD); n.position.copy(PALM).applyQuaternion(h.turn).add(h.at).sub(this.body.object.position) }
  }
  dispose() { this.begin(); this.knife.removeFromParent(); this.knife.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose() } }) }
}
const TILT = new THREE.Quaternion(), FORE = new THREE.Vector3(0, 0, 1), HALF = new THREE.Quaternion(0, 1, 0, 0), HOLD = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), BLADE)
const bump = (t: number) => 16 * t * t * (1 - t) * (1 - t)
/** Whole turns between two angles. */
const wrap = (a: number, b: number) => Math.PI * 2 * Math.round((b - a) / (Math.PI * 2))
/** A small knife with a fixed blade: 9.5 cm of steel, a handle of wood. Its middle lies in the fist, z is the way of the blade. */
function blade() {
  const g = new THREE.Group(), s = new THREE.Shape(); s.moveTo(-0.010, 0); s.lineTo(-0.011, 0.055); s.quadraticCurveTo(-0.008, 0.083, 0.006, 0.096); s.lineTo(0.010, 0.07); s.lineTo(0.010, 0)
  const steel = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.0022, bevelEnabled: true, bevelSize: 0.0011, bevelThickness: 0.0008, bevelSegments: 1, curveSegments: 6 }).rotateX(Math.PI / 2).rotateZ(Math.PI / 2).translate(0, 0, 0.045), new THREE.MeshStandardMaterial({ color: new THREE.Color(0.42, 0.43, 0.44), metalness: 0.9, roughness: 0.34 }))
  const wood = new THREE.Mesh(new THREE.CapsuleGeometry(0.0115, 0.082, 4, 10).scale(0.8, 1, 1.25).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: new THREE.Color(0.085, 0.042, 0.02), roughness: 0.6 })); steel.castShadow = wood.castShadow = steel.receiveShadow = wood.receiveShadow = true; g.add(steel, wood); g.name = 'knife'; g.traverse((o) => { o.userData.noBounce = true }); return g
}
