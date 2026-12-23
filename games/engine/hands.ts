import * as THREE from 'three'
import { clamp, lerp, shade, smooth, toColor, type ColorLike, type Vec3 } from './math'
import * as models from './models'
import { drawOnTop } from './render'
import { RigSculpt } from './rig'
import { weapon } from './weapons'

// First-person arms for everything weapon() can make. Guns use the gun rig in
// models.ts. Blades, tools, bows, fists and lights are held and swung here.

type Colors = models.WeaponColors & { sleeve?: ColorLike; glove?: ColorLike; cuff?: ColorLike; wood?: ColorLike }
export interface ViewModel extends models.ViewModel {
  /**
   * Uses the thing in hand: slash, chop, dig, throw, punch, cast or fire. onHit runs
   * when the blow lands. Returns the length in seconds. Quick calls make a combo.
   */
  attack(o?: { seconds?: number; onHit?: () => void }): number
  /** Pulls a bow or bends a rod, 0 to 1. attack() lets go. */
  draw(t: number): void
}

const SIGHT: Record<string, number> = { crossbow: 0.17, sniper: 0.205, smg: 0.188, blaster: 0.21 }

/** Where the hand sits in the view, how the thing leans in it, and its scale. In the model's axes: +X left, +Z ahead. */
interface Hold { at: Vec3; lean: Vec3; size: number; /** Off-screen elbow, in the view. */ elbow?: Vec3; other?: Vec3; /** Turns a blade about its own length to show its flat side. */ spin?: number }
const HOLDS: Record<string, Hold> = {
  melee: { at: [0.27, -0.25, -0.52], lean: [0.42, 0, -0.3], size: 0.72 }, 'two-hand': { at: [0.24, -0.32, -0.55], lean: [0.45, 0, -0.42], size: 0.66 },
  upright: { at: [0.26, -0.22, -0.56], lean: [0.1, 0, -0.06], size: 0.8 }, torch: { at: [0.3, -0.27, -0.6], lean: [0.12, 0, -0.1], size: 0.75 }, point: { at: [0.2, -0.17, -0.44], lean: [-0.08, 0.14, 0], size: 0.85 },
  rod: { at: [0.2, -0.27, -0.5], lean: [0.78, 0, -0.12], size: 0.66 }, mic: { at: [0.13, -0.2, -0.42], lean: [-0.5, 0, -0.25], size: 0.75 }, club: { at: [0.03, -0.29, -0.62], lean: [2.15, 0, -0.05], size: 0.75, elbow: [0.32, -0.62, -0.05], other: [-0.32, -0.62, -0.05] },
  fists: { at: [0.2, -0.18, -0.5], lean: [0, 0, 0], size: 0.8 }, carry: { at: [0, -0.3, -0.62], lean: [0, 0, 0], size: 0.72 }, bow: { at: [-0.1, -0.08, -0.62], lean: [0, 0, 0.32], size: 0.66, elbow: [-0.4, -0.72, -0.12], other: [0.5, -0.6, -0.02] }, shield: { at: [-0.2, -0.2, -0.55], lean: [0, 0.2, 0], size: 0.62, elbow: [-0.4, -0.72, -0.12] },
}
const OWN: Record<string, Partial<Hold>> = {
  dagger: { spin: 1.1 }, saber: { spin: 0.95 }, greatsword: { spin: 1.05 }, sickle: { spin: 0.9 }, scythe: { spin: 0.8 }, axe: { spin: 0.9 }, pickaxe: { spin: 0.9 }, hoe: { spin: 0.7 },
  staff: { at: [0.32, -0.36, -0.72], size: 0.66, lean: [0.16, 0, -0.1] }, lantern: { at: [0.24, 0.02, -0.62], size: 0.8, elbow: [0.85, -0.3, -0.1] }, wateringcan: { at: [0.2, -0.05, -0.66], size: 0.72, lean: [0.1, 0.5, 0], elbow: [0.85, -0.35, -0.1] },
}

/** Rows of [time, x, y, z, turn x, y, z] added to the resting hand. */
type Move = { seconds: number; hit: number; side?: 1; drop?: true; keys: readonly (readonly number[])[] }
const REST = [0, 0, 0, 0, 0, 0]
const SLASH: Move = { seconds: 0.42, hit: 0.4, keys: [[0, ...REST], [0.28, -0.14, 0.2, -0.1, -0.55, -0.3, 0.75], [0.48, 0.3, 0.04, 0.2, 0.9, 0.2, -1.0], [0.66, 0.5, -0.16, 0.08, 1.2, 0.4, -1.7], [1, ...REST]] }
const BACK: Move = { seconds: 0.42, hit: 0.4, keys: [[0, ...REST], [0.28, 0.46, 0.08, -0.02, 0.5, 0.4, -1.5], [0.48, 0.18, 0.06, 0.22, 1.1, 0, -0.2], [0.66, -0.16, -0.1, 0.05, 1.0, -0.4, 1.0], [1, ...REST]] }
const CHOP: Move = { seconds: 0.62, hit: 0.48, keys: [[0, ...REST], [0.36, 0.04, 0.26, -0.14, -0.9, 0, 0.15], [0.52, 0.16, 0.0, 0.24, 1.15, 0, 0.12], [0.68, 0.16, -0.06, 0.22, 1.3, 0, 0.12], [1, ...REST]] }
const MOVES: Record<string, Move> = {
  slash: SLASH, sweep: SLASH, spin: SLASH, slash2: BACK, overhead: CHOP, chop: CHOP, hammer: CHOP,
  thrust: { seconds: 0.45, hit: 0.42, keys: [[0, ...REST], [0.3, 0.02, 0.02, -0.24, 0.75, 0, 0.2], [0.5, 0.16, 0.08, 0.42, 1.05, 0, 0.2], [0.64, 0.15, 0.07, 0.34, 1.05, 0, 0.2], [1, ...REST]] },
  stab: { seconds: 0.36, hit: 0.42, keys: [[0, ...REST], [0.3, -0.02, 0.04, -0.2, 0.8, 0, 0.1], [0.5, 0.2, 0.08, 0.36, 0.72, 0, 0.2], [0.64, 0.2, 0.07, 0.3, 0.72, 0, 0.2], [1, ...REST]] },
  jab: { seconds: 0.3, hit: 0.36, side: 1, keys: [[0, ...REST], [0.4, -0.16, 0.1, 0.42, 0, 0, 0], [0.56, -0.15, 0.09, 0.36, 0, 0, 0], [1, ...REST]] }, cross: { seconds: 0.34, hit: 0.4, keys: [[0, ...REST], [0.18, -0.03, -0.02, -0.1, 0, 0, 0], [0.45, 0.17, 0.1, 0.46, 0, 0, 0], [0.6, 0.16, 0.09, 0.4, 0, 0, 0], [1, ...REST]] },
  hook: { seconds: 0.4, hit: 0.42, side: 1, keys: [[0, ...REST], [0.24, 0.16, 0.02, -0.02, 0, 0.3, 0.2], [0.48, -0.3, 0.12, 0.3, 0, -0.9, 0.2], [0.64, -0.42, 0.08, 0.16, 0, -1.2, 0.2], [1, ...REST]] }, uppercut: { seconds: 0.46, hit: 0.46, keys: [[0, ...REST], [0.28, 0.02, -0.18, -0.08, 0.3, 0, 0], [0.52, 0.16, 0.22, 0.28, -0.8, 0, 0], [0.68, 0.15, 0.24, 0.2, -0.9, 0, 0], [1, ...REST]] },
  throw: { seconds: 0.75, hit: 0.42, drop: true, keys: [[0, ...REST], [0.28, -0.1, 0.24, -0.26, -0.7, 0, 0.3], [0.44, 0.16, 0.16, 0.4, 0.9, 0, 0], [0.62, 0.1, -0.35, 0.1, 0.6, 0, 0], [0.8, 0, -0.35, 0, 0, 0, 0], [1, ...REST]] },
  spell: { seconds: 0.55, hit: 0.48, keys: [[0, ...REST], [0.32, -0.04, 0.12, -0.12, -0.45, 0, 0.2], [0.52, 0.12, 0.08, 0.26, 0.4, 0, -0.1], [0.68, 0.11, 0.07, 0.22, 0.36, 0, -0.1], [1, ...REST]] },
  dig: { seconds: 0.9, hit: 0.32, keys: [[0, ...REST], [0.14, 0.12, 0.26, 0.02, 1.25, 0, 0.35], [0.34, 0.16, 0.1, 0.3, 1.5, 0, 0.35], [0.5, 0.14, 0.12, 0.18, 1.2, 0, 0.35], [0.76, 0.3, 0.24, 0.12, 0.7, 0.5, 0.2], [1, ...REST]] },
  water: { seconds: 1.3, hit: 0.3, keys: [[0, ...REST], [0.25, 0.1, 0.08, 0.08, 0.62, 0, 0], [0.5, 0.16, 0.08, 0.08, 0.7, 0.12, 0], [0.75, 0.1, 0.08, 0.08, 0.62, 0, 0], [1, ...REST]] },
  castline: { seconds: 0.8, hit: 0.5, keys: [[0, ...REST], [0.36, -0.06, 0.2, -0.1, -1.1, 0, 0.1], [0.55, 0.08, 0.04, 0.24, 0.5, 0, 0], [0.7, 0.06, 0.02, 0.16, 0.2, 0, 0], [1, ...REST]] },
  putt: { seconds: 0.9, hit: 0.52, keys: [[0, ...REST], [0.34, 0, 0, 0, 0, 0, 0.3], [0.58, 0, 0, 0, 0, 0, -0.18], [0.74, 0.02, 0, 0, 0, 0, -0.36], [1, ...REST]] }, swing: { seconds: 1, hit: 0.55, keys: [[0, ...REST], [0.38, -0.2, 0.3, -0.05, -0.2, 0.2, 2.2], [0.57, 0, 0, 0, 0, 0, 0], [0.75, 0.3, 0.3, 0, -0.2, -0.2, -2.2], [1, ...REST]] },
  block: { seconds: 0.5, hit: 0.2, keys: [[0, ...REST], [0.25, -0.16, 0.14, 0.06, 0, -0.2, 0], [0.7, -0.16, 0.14, 0.06, 0, -0.2, 0], [1, ...REST]] },
  point: { seconds: 0.4, hit: 0.4, keys: [[0, ...REST], [0.45, 0.04, 0.04, 0.12, 0, 0, 0], [1, ...REST]] },
}

/** A fist around something upright, with the forearm and sleeve running back along -Z. */
function drawArm(side: 1 | -1, back: number, C: { sleeve: THREE.Color; glove: THREE.Color; cuff: THREE.Color }) {
  const s = new RigSculpt().paint({ rough: 0.75, shade: 0.12 }), at = (d: number): Vec3 => [0, 0, -d - (d > 0.07 ? back : 0)]
  s.ball([0.052, 0.05, 0.06], { color: C.glove })
  for (let i = 0; i < 4; i++) s.capsule(0.0175, 0.075, { at: [side * 0.012, 0.036 - i * 0.027, 0.034 - i * 0.004], rot: [0, 0, Math.PI / 2 + side * 0.15], color: shade(C.glove, 0.05), seg: 10 })
  s.capsule(0.019, 0.08, { at: [-side * 0.04, 0.034, 0.02], rot: [1.2, 0, side * 0.3], color: shade(C.glove, 0.05), seg: 10 })
  s.loft([{ at: at(0.035), w: 0.046 }, { at: at(0.08), w: 0.044 }], { color: C.glove, seg: 14 })
  s.loft([{ at: at(0.075), w: 0.058 }, { at: at(0.1), w: 0.066 }, { at: at(0.15), w: 0.068 }, { at: at(0.17), w: 0.062 }], { color: C.cuff, seg: 18 })
  s.loft([{ at: at(0.16), w: 0.057 }, { at: at(0.24), w: 0.068 }, { at: at(0.4), w: 0.08 }, { at: at(0.9), w: 0.1 }, { at: at(1.5), w: 0.11 }], { color: C.sleeve, seg: 18 })
  return s.mesh()
}
const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), M = new THREE.Matrix4()
/** Puts a hand on a point with its forearm coming from the elbow. up is the direction of the handle. */
function aimArm(arm: THREE.Object3D, hand: THREE.Vector3, elbow: THREE.Vector3, up: THREE.Vector3) {
  Z.copy(hand).sub(elbow).normalize(); Y.copy(up); Y.y += 0.3; Y.addScaledVector(Z, -Y.dot(Z)).normalize(); X.crossVectors(Y, Z)
  arm.position.copy(hand); arm.quaternion.setFromRotationMatrix(M.makeBasis(X, Y, Z))
}

/** First-person arms holding any kind of weapon, tool or light. */
export function viewModel(kind: models.WeaponKind, colors: Colors = {}): ViewModel {
  const w = weapon(kind, colors)
  if (w.stance === 'gun' || w.stance === 'pistol') {
    const vm = models.viewModel(kind, colors, w, SIGHT[kind]) as ViewModel
    let cocked = true, wait = 0
    const step = vm.update
    // A crossbow is ready again once the shot's recoil is over.
    vm.update = (dt, st) => { step(dt, st); if (!cocked && (wait -= dt) <= 0) { cocked = true; w.draw?.(1) } }
    vm.attack = (o = {}) => { vm.kick(kind === 'smg' ? 0.55 : kind === 'sniper' ? 1.8 : 1); if (w.loose) { w.loose(); cocked = false; wait = (o.seconds ?? 0.7) * 0.8 } o.onHit?.(); return o.seconds ?? 0.16 }
    vm.draw = (t) => w.draw?.(t)
    return vm
  }
  const h: Hold = { ...(HOLDS[w.stance] ?? HOLDS.melee!), ...OWN[kind] }, C = { sleeve: toColor(colors.sleeve ?? colors.main ?? '#f1dfc6'), glove: toColor(colors.glove ?? '#34363f'), cuff: toColor(colors.cuff ?? colors.trim ?? '#2f8f86') }
  const object = new THREE.Group(), pivot = new THREE.Group(), right = new THREE.Group(), left = new THREE.Group(), lean = new THREE.Group()
  const bow = w.stance === 'bow', fists = w.stance === 'fists', carry = w.stance === 'carry', side = bow || w.stance === 'shield' ? 1 : -1, two = fists || bow || carry || !!w.fore
  // From the view to the space of the model that is held.
  const local = (v: Vec3) => new THREE.Vector3((h.at[0] - v[0]) / h.size, (v[1] - h.at[1]) / h.size, (h.at[2] - v[2]) / h.size)
  const main = drawArm(side, fists ? 0.07 : 0, C), elbow = local(h.elbow ?? [side < 0 ? 0.42 : -0.42, -0.72, -0.12]), second = two ? drawArm(side < 0 ? 1 : -1, fists ? 0.07 : 0, C) : null, elbow2 = local(h.other ?? [-0.42, -0.72, -0.12])
  w.object.rotation.y = h.spin ?? 0; lean.rotation.set(...h.lean)
  if (fists) { main.add(w.object); if (w.left) second!.add(w.left); left.userData.x = (h.at[0] * 2) / h.size } else { lean.add(w.object); right.add(lean) }
  lean.updateMatrix(); w.object.updateMatrix()
  const nock = new THREE.Vector3(), hand = new THREE.Vector3(), up = new THREE.Vector3(), upright = !fists && !carry && w.stance !== 'point' && w.stance !== 'shield'
  pivot.add(right, left, main); if (second) pivot.add(second)
  pivot.rotation.y = Math.PI
  object.add(pivot); drawOnTop(object); object.scale.setScalar(h.size)

  let kick = 0, kickV = 0, sx = 0, sy = 0, phase = 0, air = 0, tilt = 0, sprint = 0, re = 0, reT = 1, drawn = 0, pulled = 0, clock = 0
  let move: Move | null = null, t = 0, seconds = 1, fired = false, onHit: (() => void) | undefined, combo = 0, last = -9
  const place = (g: THREE.Group, m: Move | null, x0: number) => {
    let k = REST as readonly number[], b = k, f = 0
    if (m) { const u = t / seconds; let i = 0; while (i < m.keys.length - 2 && u > m.keys[i + 1]![0]!) i++; k = m.keys[i]!; b = m.keys[i + 1]!; f = smooth((u - k[0]!) / (b[0]! - k[0]!)) }
    const v = (j: number) => (m ? lerp(k[j]!, b[j]!, f) : 0)
    g.position.set(x0 + v(1), v(2), v(3)); g.rotation.set(v(4), v(5), v(6))
  }
  const vm: ViewModel = {
    object, weapon: w, left,
    kick(strength = 1) { kickV += 2.4 * strength },
    reload(s) { re = reT = s },
    draw(k) { drawn = clamp(k); w.draw?.(drawn) },
    attack(o = {}) {
      const list = w.clips ?? ['slash']
      combo = clock - last < 1.4 ? combo + 1 : 0; last = clock
      if (w.loose) w.loose()
      if (bow) { pulled = 0; drawn = 0; vm.kick(1.2); wait = 0.28; o.onHit?.(); return o.seconds ?? 0.3 }
      move = MOVES[list[combo % list.length]!] ?? SLASH; t = 0; fired = false; onHit = o.onHit; seconds = o.seconds ?? move.seconds
      return seconds
    },
    update(dt, st) {
      const e = (a: number, b: number, r: number) => a + (b - a) * (1 - Math.exp(-r * dt)), free = 1 - st.aim * 0.7
      clock += dt; kickV += (-420 * kick - 32 * kickV) * dt; kick += kickV * dt
      sx = e(sx, clamp(st.lookX * 0.9, -0.06, 0.06), 12); sy = e(sy, clamp(st.lookY * 0.9, -0.05, 0.05), 12)
      const moving = st.grounded ? Math.min(1, st.speed / 6) : 0
      phase += dt * (5 + st.speed * 0.95) * (moving > 0.05 ? 1 : 0); air = e(air, st.grounded ? 0 : 1, 8); tilt = e(tilt, st.sliding ? 1 : 0, 10); sprint = e(sprint, st.sprinting && !move && !drawn ? 1 : 0, 9)
      if (move) { t += dt; if (!fired && t / seconds >= move.hit) { fired = true; if (move.drop) lean.visible = false; onHit?.() } if (move.drop && t / seconds > 0.72) lean.visible = true; if (t >= seconds) move = null }
      if (re > 0) re = Math.max(0, re - dt)
      place(right, move && !move.side ? move : null, 0)
      if (fists) place(left, move?.side ? move : null, left.userData.x as number)
      if (bow) {
        if (wait > 0 && (wait -= dt) <= 0) w.draw!(0)
        pulled = e(pulled, drawn, 20)
        nock.copy(w.nock!).applyMatrix4(lean.matrix)
        // Off the string the hand rests low, then comes up to nock.
        const on = Math.min(1, pulled * 5); left.position.set(lerp(-0.42, nock.x, on), lerp(-0.3, nock.y, on), lerp(-0.1, nock.z, on))
      }
      right.updateMatrix()
      if (upright) up.set(0, 1, 0).applyQuaternion(lean.quaternion).applyQuaternion(right.quaternion); else up.set(0, 1, 0)
      if (carry) hand.set(-w.fore!.x, w.fore!.y, 0); else hand.set(0, 0, 0)
      aimArm(main, hand.applyMatrix4(right.matrix), elbow, up)
      if (second) { if (fists || bow) hand.copy(left.position); else { hand.copy(w.fore!); if (!carry) hand.applyMatrix4(w.object.matrix).applyMatrix4(lean.matrix); hand.applyMatrix4(right.matrix) } aimArm(second, hand, elbow2, up) }
      const rl = re > 0 ? Math.sin((1 - re / reT) * Math.PI) : 0, wide = clamp(innerWidth / innerHeight / 1.4, 0.5, 1), a = bow ? Math.max(st.aim, pulled) : 0
      object.position.set(h.at[0] * wide * (1 - a * 0.35) + Math.sin(phase) * 0.014 * moving * free - sx * free, h.at[1] - Math.abs(Math.cos(phase)) * 0.018 * moving * free + sy * free + Math.sin(clock * 1.4) * 0.003 - air * 0.025 - rl * 0.3 - tilt * 0.03 - sprint * 0.04, h.at[2] + kick)
      object.rotation.set(sy * 1.4 - rl * 0.4 - sprint * 0.1, sx * 1.8 * free + sprint * (side > 0 ? -0.2 : 0.3), sx * 1.2 * free + Math.sin(phase) * 0.02 * moving + tilt * 0.28)
    },
    dispose() { object.removeFromParent(); object.traverse((o) => { if (!o.userData.sharedGeometry) (o as THREE.Mesh).geometry?.dispose() }) },
  }
  let wait = 0
  vm.update(0, { speed: 0, grounded: true, aim: 0, lookX: 0, lookY: 0 })
  return vm
}
