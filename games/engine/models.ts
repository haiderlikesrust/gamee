import * as THREE from 'three'
import { mix, shade, TAU, toColor, type ColorLike, type Vec3 } from './math'
import { drawOnTop } from './render'
import { Sculpt } from './sculpt'

// Weapons, vehicles and pickups. Guns point along +Z. Blades point up (+Y).
// The origin is where the right hand holds it.

export type WeaponKind = 'rifle' | 'pistol' | 'shotgun' | 'launcher' | 'sword' | 'axe' | 'hammer' | 'spear' | 'shield' | (string & {})

export interface WeaponColors { main?: ColorLike; trim?: ColorLike; glow?: ColorLike; dark?: ColorLike; metal?: ColorLike }

export interface Weapon {
  kind: WeaponKind
  object: THREE.Group
  /** Empty object at the barrel end or blade tip. */
  tip: THREE.Object3D
  /** Where the left hand goes, or null for one-handed weapons. */
  fore: THREE.Vector3 | null
  stance: 'gun' | 'pistol' | 'melee' | 'two-hand' | 'shield' | 'bow' | 'upright' | 'torch' | 'point' | 'rod' | 'mic' | 'club' | 'fists' | 'carry'
  /** Middle of the blade, for swing trails. */
  root: THREE.Object3D
  /** The piece for the left hand, for pairs such as gloves. */
  left?: THREE.Object3D
  /** Clips that suit it. character.attack() plays them in turn. */
  clips?: readonly string[]
  /** Bow, crossbow and rod: 0 at rest to 1 fully drawn. loose() lets go and hides the arrow until the next draw. */
  draw?(t: number): void
  loose?(): void
  /** How far it is drawn, and where the string is held. */
  pull?: number
  nock?: THREE.Vector3
}

export function weapon(kind: WeaponKind, colors: WeaponColors = {}): Weapon {
  const w = shared(`weapon ${kind}`, colors, () => { const b = buildWeapon(kind, colors); b.object.userData.weapon = b; return b.object }), t = w.from.userData.weapon as Weapon, n = w.object.children.length
  // The template's empties come last, in this order.
  return { ...t, object: w.object, tip: w.object.children[n - 2]!, root: w.object.children[n - 1]!, fore: t.fore?.clone() ?? null }
}

/** Same kind and colours share one set of geometry, so spawning is cheap and nothing piles up run after run. */
const templates = new Map<string, THREE.Group>()
function shared(name: string, colors: WeaponColors, build: () => THREE.Group) {
  const key = `${name} ${(['main', 'trim', 'glow', 'dark', 'metal'] as const).map((k) => colors[k] === undefined ? '' : toColor(colors[k]).getHexString()).join()}`
  let from = templates.get(key)
  if (!from) { from = build(); from.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.userData.sharedGeometry = true }); templates.set(key, from) }
  const data = from.userData; from.userData = {}
  const object = from.clone(true); from.userData = data
  return { from, object }
}

function buildWeapon(kind: WeaponKind, colors: WeaponColors): Weapon {
  const main = toColor(colors.main ?? '#f1dfc6'), trim = toColor(colors.trim ?? '#2f8f86'), glow = toColor(colors.glow ?? '#ff9a2e'), dark = toColor(colors.dark ?? '#34363f'), metal = toColor(colors.metal ?? '#c9ced6')
  const s = new Sculpt().paint({ rough: 0.5, shade: 0.1 })
  let tip: Vec3 = [0, 0, 0.8], root: Vec3 = [0, 0.3, 0], fore: Vec3 | null = null, stance: Weapon['stance'] = 'gun'
  const grip = (at: Vec3 = [0, 0, 0]) => s.box([0.045, 0.15, 0.065], { at: [at[0], at[1] - 0.03, at[2]], rot: [0.25, 0, 0], color: dark, round: 0.02 })
  if (kind === 'rifle') {
    // Chunky blaster: a soft shell over a dark core, with a lit window.
    s.loft([{ at: [0, 0.075, -0.3], w: 0.045, d: 0.06, n: 3 }, { at: [0, 0.085, -0.2], w: 0.062, d: 0.085, n: 3.4 }, { at: [0, 0.095, -0.02], w: 0.066, d: 0.09, n: 3.6 }, { at: [0, 0.1, 0.14], w: 0.07, d: 0.086, n: 3.4 }, { at: [0, 0.1, 0.26], w: 0.066, d: 0.072, n: 3 }], { color: main, seg: 20 })
    s.loft([{ at: [0, 0.055, -0.36], w: 0.04, d: 0.08, n: 3.4 }, { at: [0, 0.06, -0.27], w: 0.052, d: 0.09, n: 3.4 }], { color: trim, seg: 16 })
    s.loft([{ at: [0, 0.1, 0.24], w: 0.052, d: 0.056 }, { at: [0, 0.1, 0.42], w: 0.05, d: 0.054 }], { color: dark, seg: 16 })
    s.loft([{ at: [0, 0.1, 0.38], w: 0.07, d: 0.07 }, { at: [0, 0.1, 0.42], w: 0.08, d: 0.08 }, { at: [0, 0.1, 0.52], w: 0.078, d: 0.078 }, { at: [0, 0.1, 0.56], w: 0.066, d: 0.066 }], { color: main, seg: 20 })
    s.loft([{ at: [0, 0.1, 0.545], w: 0.07, d: 0.07 }, { at: [0, 0.1, 0.6], w: 0.074, d: 0.074 }], { color: trim, seg: 20 })
    s.cylinder(0.042, 0.042, 0.03, { at: [0, 0.1, 0.606], rot: [Math.PI / 2, 0, 0], color: glow, glow: 2.2, seg: 16 })
    s.mirror((k) => { s.box([0.012, 0.075, 0.14], { at: [k * 0.068, 0.095, 0.05], color: dark, round: 0.005 }); for (let i = 0; i < 3; i++) s.capsule(0.011, 0.06, { at: [k * 0.075, 0.095, 0.01 + i * 0.04], color: glow, glow: 3, seg: 8 }) })
    s.box([0.05, 0.03, 0.26], { at: [0, 0.18, -0.02], color: trim, round: 0.013 })
    s.box([0.03, 0.045, 0.026], { at: [0, 0.2, 0.075], color: trim, round: 0.01 }); s.box([0.03, 0.045, 0.026], { at: [0, 0.2, -0.115], color: trim, round: 0.01 }); s.box([0.034, 0.022, 0.21], { at: [0, 0.228, -0.02], color: trim, round: 0.01 })
    s.loft([{ at: [0, 0.03, 0.07], w: 0.03, d: 0.042, n: 3 }, { at: [0, -0.1, 0.1], w: 0.029, d: 0.042, n: 3 }], { color: trim, seg: 12 })
    s.loft([{ at: [0, 0.028, 0.27], w: 0.034, d: 0.03, n: 3 }, { at: [0, 0.018, 0.38], w: 0.034, d: 0.03, n: 3 }], { color: trim, seg: 12 })
    grip([0, 0.02, -0.06]); tip = [0, 0.1, 0.64]; fore = [0, 0.01, 0.32]
  } else if (kind === 'pistol') {
    s.loft([{ at: [0, 0.075, -0.09], w: 0.026, d: 0.034, n: 3.4 }, { at: [0, 0.08, 0], w: 0.032, d: 0.042, n: 3.6 }, { at: [0, 0.08, 0.16], w: 0.032, d: 0.04, n: 3.4 }, { at: [0, 0.08, 0.22], w: 0.027, d: 0.033, n: 3 }], { color: main, seg: 16 })
    s.loft([{ at: [0, 0.08, 0.2], w: 0.031, d: 0.036, n: 3 }, { at: [0, 0.08, 0.245], w: 0.031, d: 0.036, n: 3 }], { color: trim, seg: 16 })
    s.cylinder(0.016, 0.016, 0.02, { at: [0, 0.085, 0.262], rot: [Math.PI / 2, 0, 0], color: glow, glow: 2.5, seg: 12 })
    s.mirror((k) => s.capsule(0.009, 0.08, { at: [k * 0.034, 0.082, 0.05], rot: [Math.PI / 2, 0, 0], color: glow, glow: 3, seg: 8 }))
    s.box([0.014, 0.016, 0.14], { at: [0, 0.124, 0.05], color: trim, round: 0.006 })
    grip([0, 0.005, -0.03]); s.box([0.034, 0.018, 0.075], { at: [0, 0.03, 0.045], color: dark, round: 0.008 })
    tip = [0, 0.085, 0.28]; stance = 'pistol'; fore = [0, -0.03, -0.01]
  } else if (kind === 'shotgun') {
    s.loft([{ at: [0, 0.03, -0.36], w: 0.034, d: 0.07, n: 3 }, { at: [0, 0.06, -0.16], w: 0.036, d: 0.05, n: 3 }], { color: trim, seg: 14 })
    s.loft([{ at: [0, 0.085, -0.17], w: 0.046, d: 0.058, n: 3.6 }, { at: [0, 0.09, 0.14], w: 0.05, d: 0.06, n: 3.6 }], { color: main, seg: 18 })
    s.mirror((k) => { s.cylinder(0.026, 0.026, 0.42, { at: [k * 0.027, 0.105, 0.34], rot: [Math.PI / 2, 0, 0], color: dark, metal: 0.4, seg: 14 }); s.cylinder(0.019, 0.019, 0.01, { at: [k * 0.027, 0.105, 0.555], rot: [Math.PI / 2, 0, 0], color: glow, glow: 1.5, seg: 12 }) })
    s.loft([{ at: [0, 0.055, 0.2], w: 0.044, d: 0.034, n: 3 }, { at: [0, 0.055, 0.38], w: 0.044, d: 0.034, n: 3 }], { color: trim, seg: 14 })
    grip([0, 0.02, -0.08]); tip = [0, 0.105, 0.58]; fore = [0, 0.03, 0.29]
  } else if (kind === 'launcher') {
    s.loft([{ at: [0, 0.12, -0.36], w: 0.1, d: 0.1 }, { at: [0, 0.12, -0.3], w: 0.085, d: 0.085 }, { at: [0, 0.12, 0.3], w: 0.085, d: 0.085 }, { at: [0, 0.12, 0.34], w: 0.11, d: 0.11 }, { at: [0, 0.12, 0.46], w: 0.115, d: 0.115 }], { color: main, seg: 22 })
    s.torus(0.112, 0.02, { at: [0, 0.12, 0.45], rot: [Math.PI / 2, 0, 0], color: trim }); s.torus(0.088, 0.02, { at: [0, 0.12, -0.05], rot: [Math.PI / 2, 0, 0], color: trim })
    s.cylinder(0.085, 0.085, 0.02, { at: [0, 0.12, 0.466], rot: [Math.PI / 2, 0, 0], color: glow, glow: 1.6 })
    grip([0, 0.01, -0.06]); s.box([0.045, 0.12, 0.055], { at: [0, 0.01, 0.24], color: dark, round: 0.02 }); tip = [0, 0.12, 0.5]; fore = [0, -0.01, 0.24]
  } else if (kind === 'sword') {
    s.cylinder(0.02, 0.022, 0.17, { at: [0, 0, 0], color: '#6b4430', seg: 10 }); for (let i = 0; i < 4; i++) s.torus(0.022, 0.006, { at: [0, -0.06 + i * 0.04, 0], color: '#4c2f20' })
    s.ball([0.036, 0.034, 0.03], { at: [0, -0.11, 0], color: trim, metal: 0.7, rough: 0.35 })
    s.loft([{ at: [-0.14, 0.115, 0], w: 0.018, d: 0.02 }, { at: [-0.07, 0.1, 0], w: 0.022, d: 0.024 }, { at: [0, 0.095, 0], w: 0.034, d: 0.034 }, { at: [0.07, 0.1, 0], w: 0.022, d: 0.024 }, { at: [0.14, 0.115, 0], w: 0.018, d: 0.02 }], { color: trim, metal: 0.7, rough: 0.35, seg: 12 })
    s.loft([{ at: [0, 0.11, 0], w: 0.046, d: 0.013, n: 1.2 }, { at: [0, 0.3, 0], w: 0.05, d: 0.013, n: 1.2 }, { at: [0, 0.66, 0], w: 0.046, d: 0.011, n: 1.2 }, { at: [0, 0.82, 0], w: 0.034, d: 0.009, n: 1.2 }, { at: [0, 0.92, 0], w: 0.004, d: 0.003, n: 1.2 }], { color: metal, metal: 0.75, rough: 0.28, seg: 12, shade: 0 })
    s.box([0.016, 0.44, 0.03], { at: [0, 0.36, 0], color: glow, glow: 1.6, round: 0.007 })
    tip = [0, 0.92, 0]; root = [0, 0.25, 0]; stance = 'melee'
  } else if (kind === 'axe') {
    s.tube([[0, -0.24, 0], [0, 0.1, 0.01], [0, 0.42, 0], [0, 0.74, 0.015]], 0.022, { color: '#7a4f34', seg: 10 }); for (let i = 0; i < 5; i++) s.torus(0.026, 0.008, { at: [0, -0.14 + i * 0.05, 0.002], color: '#54331f' })
    s.ball([0.036, 0.04, 0.036], { at: [0, -0.26, 0], color: trim, metal: 0.6, rough: 0.4 })
    s.box([0.07, 0.17, 0.09], { at: [0, 0.6, 0.01], color: trim, metal: 0.6, rough: 0.4, round: 0.025 })
    // Crescent blade: rings run along the edge from the bottom horn to the top horn.
    const edge = [-1, -0.8, -0.5, -0.2, 0.1, 0.4, 0.7, 0.92, 1.1], blade = (inner: number, outer: number, w: number, look: object) => s.loft(edge.map((t) => { const a = t * 0.95, ro = outer * (1 - 0.12 * t * t), ri = inner + Math.abs(t) ** 3 * (ro - inner) * 0.86, mid = (ro + ri) / 2; return { at: [0, 0.6 + Math.sin(a) * mid * 1.08, 0.02 + Math.cos(a) * mid] as Vec3, w, d: Math.max(0.006, (ro - ri) / 2), n: 1.5 } }), { seg: 12, ...look })
    blade(0.06, 0.3, 0.02, { color: mix(metal, glow, 0.18), metal: 0.7, rough: 0.3 }); blade(0.24, 0.315, 0.011, { color: glow, glow: 1.1, metal: 0.3 })
    s.loft([{ at: [0, 0.6, -0.03], w: 0.022, d: 0.05, n: 1.4 }, { at: [0, 0.6, -0.17], w: 0.004, d: 0.008, n: 1.4 }], { color: metal, metal: 0.7, rough: 0.3 })
    tip = [0, 0.82, 0.24]; root = [0, 0.38, 0.1]; stance = 'two-hand'; fore = [0, 0.26, 0]
  } else if (kind === 'hammer') {
    s.tube([[0, -0.26, 0], [0, 0.3, 0], [0, 0.78, 0]], 0.026, { color: '#7a4f34', seg: 10 })
    s.box([0.22, 0.24, 0.4], { at: [0, 0.74, 0], color: metal, metal: 0.45, rough: 0.45, round: 0.05 }); for (const z of [-0.15, 0.15]) s.box([0.25, 0.27, 0.07], { at: [0, 0.74, z], color: trim, metal: 0.6, rough: 0.4, round: 0.03 })
    s.mirror((k) => s.cylinder(0.05, 0.05, 0.02, { at: [k * 0.112, 0.74, 0], rot: [0, 0, Math.PI / 2], color: glow, glow: 2.2 }))
    tip = [0, 0.9, 0.1]; root = [0, 0.5, 0]; stance = 'two-hand'; fore = [0, 0.26, 0]
  } else if (kind === 'spear') {
    s.cylinder(0.02, 0.02, 1.7, { at: [0, 0.35, 0], color: '#7a4f34', seg: 10 }); s.torus(0.028, 0.012, { at: [0, 1.17, 0], color: trim })
    s.loft([{ at: [0, 1.18, 0], w: 0.02, d: 0.014, n: 1.3 }, { at: [0, 1.27, 0], w: 0.06, d: 0.014, n: 1.3 }, { at: [0, 1.5, 0], w: 0.004, d: 0.003, n: 1.3 }], { color: metal, metal: 0.75, rough: 0.28, seg: 10 })
    tip = [0, 1.5, 0]; root = [0, 0.9, 0]; stance = 'two-hand'; fore = [0, 0.4, 0]
  } else {
    // Round shield, facing +Z.
    s.lathe([[0, -0.02], [0.42, -0.05], [0.46, -0.03], [0.46, 0], [0.42, 0.03], [0.2, 0.08], [0, 0.09]], { rot: [Math.PI / 2, 0, 0], color: main, seg: 32 }); s.torus(0.44, 0.032, { rot: [Math.PI / 2, 0, 0], color: trim, metal: 0.6, rough: 0.4 })
    s.ball([0.11, 0.11, 0.06], { at: [0, 0, 0.09], color: trim, metal: 0.6, rough: 0.4 }); for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; s.ball(0.028, { at: [Math.cos(a) * 0.33, Math.sin(a) * 0.33, 0.055], color: glow, glow: 0.8 }) }
    tip = [0, 0, 0.12]; stance = 'shield'
  }
  const object = s.mesh(), t = new THREE.Object3D(), r = new THREE.Object3D()
  t.position.set(...tip); r.position.set(...root)
  object.add(t, r)
  return { kind, object, tip: t, root: r, fore: fore ? new THREE.Vector3(...fore) : null, stance }
}

export interface ViewModel {
  /** Add this to the camera. */
  object: THREE.Group
  weapon: Weapon
  left: THREE.Group
  /** Recoil. strength 1 is a rifle shot. */
  kick(strength?: number): void
  /** Starts the reload animation. */
  reload(seconds: number): void
  /** Lowers the weapon and calls swap at the bottom, for changing weapons. */
  update(dt: number, state: { speed: number; grounded: boolean; aim: number; lookX: number; lookY: number; sliding?: boolean; sprinting?: boolean }): void
  dispose(): void
}

/** First-person arms and gun. Handles sway, bob, recoil, aiming and reload motion. */
export function viewModel(kind: WeaponKind, colors: WeaponColors & { sleeve?: ColorLike; glove?: ColorLike; cuff?: ColorLike } = {}, made?: Weapon, line?: number): ViewModel {
  const w = made ?? weapon(kind, colors), object = new THREE.Group(), pivot = new THREE.Group(), left = new THREE.Group()
  const sleeve = toColor(colors.sleeve ?? colors.main ?? '#f1dfc6'), glove = toColor(colors.glove ?? '#34363f'), cuff = toColor(colors.cuff ?? colors.trim ?? '#2f8f86')
  const small = w.stance === 'pistol'
  // Hands are drawn around the grips, with the forearms running back out of view.
  const arm = (side: 1 | -1, hand: Vec3, elbow: Vec3) => {
    const s = new Sculpt().paint({ rough: 0.75, shade: 0.12 }), dir = new THREE.Vector3(...elbow).sub(new THREE.Vector3(...hand)).normalize(), at = (d: number): Vec3 => [hand[0] + dir.x * d, hand[1] + dir.y * d, hand[2] + dir.z * d]
    s.ball([0.052, 0.05, 0.06], { at: hand, color: glove })
    for (let i = 0; i < 4; i++) s.capsule(0.0175, 0.075, { at: [hand[0] + side * 0.012, hand[1] + 0.036 - i * 0.027, hand[2] + 0.034 - i * 0.004], rot: [0, 0, Math.PI / 2 + side * 0.15], color: shade(glove, 0.05), seg: 10 })
    s.capsule(0.019, 0.08, { at: [hand[0] - side * 0.04, hand[1] + 0.034, hand[2] + 0.02], rot: [1.2, 0, side * 0.3], color: shade(glove, 0.05), seg: 10 })
    s.loft([{ at: at(0.035), w: 0.046 }, { at: at(0.08), w: 0.044 }], { color: glove, seg: 14 })
    s.loft([{ at: at(0.075), w: 0.058 }, { at: at(0.1), w: 0.066 }, { at: at(0.15), w: 0.068 }, { at: at(0.17), w: 0.062 }], { color: cuff, seg: 18 })
    s.loft([{ at: at(0.16), w: 0.057 }, { at: at(0.24), w: 0.068 }, { at: at(0.36), w: 0.078 }, { at: at(0.6), w: 0.088 }], { color: sleeve, seg: 18 })
    return s.mesh()
  }
  const f = w.fore ?? new THREE.Vector3(0, -0.02, 0)
  pivot.add(w.object, arm(-1, [0.004, -0.035, small ? -0.035 : -0.065], [0.16, -0.34, -0.75]))
  left.add(arm(1, small ? [-0.022, -0.05, -0.012] : [f.x - 0.004, f.y - 0.038, f.z], [-0.34, -0.36, -0.42]))
  pivot.add(left)
  object.add(pivot)
  // Models face +Z and cameras look along -Z.
  pivot.rotation.y = Math.PI
  drawOnTop(object)
  // Drawn smaller and closer than life, so the gun never fills the picture or meets the near plane.
  const size = small ? 0.82 : 0.62
  object.scale.setScalar(size)
  const sight: Partial<Record<WeaponKind, number>> = { rifle: 0.252, pistol: 0.142, shotgun: 0.15, launcher: 0.26 }
  const hip: Vec3 = small ? [0.17, -0.19, -0.46] : [0.2, -0.2, -0.46], ads: Vec3 = [0, -(line ?? sight[kind] ?? 0.2) * size, small ? -0.42 : -0.38]
  let kick = 0, kickV = 0, rise = 0, riseV = 0, sx = 0, sy = 0, phase = 0, re = 0, reT = 0, air = 0, tilt = 0, sprint = 0, roll = 0
  const vm: ViewModel = {
    object, weapon: w, left,
    kick(strength = 1) { kickV += 2.4 * strength; riseV += 9 * strength; roll = (Math.random() - 0.5) * 0.05 * strength },
    reload(seconds) { re = reT = seconds },
    update(dt, st) {
      const spring = (x: number, v: number, k: number, c: number): [number, number] => { v += (-k * x - c * v) * dt; return [x + v * dt, v] }
      ;[kick, kickV] = spring(kick, kickV, 420, 32); [rise, riseV] = spring(rise, riseV, 260, 22)
      const e = (from: number, to: number, r: number) => from + (to - from) * (1 - Math.exp(-r * dt)), a = st.aim, free = 1 - a * 0.85
      sx = e(sx, THREE.MathUtils.clamp(st.lookX * 0.9, -0.06, 0.06), 12); sy = e(sy, THREE.MathUtils.clamp(st.lookY * 0.9, -0.05, 0.05), 12)
      const moving = st.grounded ? Math.min(1, st.speed / 6) : 0
      phase += dt * (5 + st.speed * 0.95) * (moving > 0.05 ? 1 : 0); air = e(air, st.grounded ? 0 : 1, 8); tilt = e(tilt, st.sliding ? 1 : 0, 10); sprint = e(sprint, st.sprinting && a < 0.1 ? 1 : 0, 9); roll = e(roll, 0, 10)
      const breathe = performance.now() / 1000, bob = moving * free
      let rl = 0
      if (re > 0) { re = Math.max(0, re - dt); const t = 1 - re / reT; rl = Math.sin(Math.min(1, t * 1.15) * Math.PI) ** 0.8; left.position.set(-0.02 * rl, -0.2 * Math.sin(Math.min(1, t * 1.6) * Math.PI) ** 2, -0.12 * Math.sin(Math.min(1, t * 1.6) * Math.PI) ** 2) } else left.position.set(0, 0, 0)
      const x = hip[0] * THREE.MathUtils.clamp(innerWidth / innerHeight / 1.4, 0.5, 1)
      object.position.set(
        x + (ads[0] - x) * a + Math.sin(phase) * 0.014 * bob - sx * free + sprint * 0.02,
        hip[1] + (ads[1] - hip[1]) * a - Math.abs(Math.cos(phase)) * 0.016 * bob + sy * free + Math.sin(breathe * 1.4) * 0.0025 * free - air * 0.025 - rl * 0.07 - tilt * 0.03 - sprint * 0.03,
        hip[2] + (ads[2] - hip[2]) * a + kick * (1 - a * 0.35),
      )
      object.rotation.set(rise * 0.05 * (1 - a * 0.6) + sy * 1.4 - rl * 0.45 - sprint * 0.18, sx * 1.8 * free + 0.03 * (1 - a) + sprint * 0.55, roll + sx * 1.2 * free + Math.sin(phase) * 0.02 * bob - rl * 0.5 + tilt * 0.28)
    },
    dispose() { object.removeFromParent(); object.traverse((o) => { if (!o.userData.sharedGeometry) (o as THREE.Mesh).geometry?.dispose() }) },
  }
  // In place from the first frame, even before the game calls update.
  vm.update(0, { speed: 0, grounded: true, aim: 0, lookX: 0, lookY: 0 })
  return vm
}

export type VehicleKind = 'kart' | 'hover' | 'buggy'
export interface VehicleModel {
  object: THREE.Group
  body: THREE.Group
  wheels: THREE.Object3D[]
  /** Where a driver sits: put a humanoid here with pose 'drive'. */
  seat: THREE.Object3D
  exhausts: THREE.Object3D[]
  /** Spins and steers the wheels, leans the body. */
  update(dt: number, state: { speed: number; steer: number; lean?: number }): void
}

/** Racing machine, about 2.6 m long, facing +Z, wheels on y = 0. */
export function vehicle(kind: VehicleKind = 'kart', colors: WeaponColors = {}): VehicleModel {
  const main = toColor(colors.main ?? '#f6b52c'), trim = toColor(colors.trim ?? '#fbf3e4'), glow = toColor(colors.glow ?? '#39d5f0'), dark = toColor(colors.dark ?? '#2c2e36')
  const object = new THREE.Group(), body = new THREE.Group(), s = new Sculpt().paint({ rough: 0.35, shade: 0.12 })
  const hull = (dx: number, grow: number, from: number, to: number, col: ColorLike, lift = 0) => {
    const R: [number, number, number, number][] = [[-1.18, 0.42, 0.3, 0.2], [-0.95, 0.45, 0.46, 0.27], [-0.5, 0.44, 0.52, 0.26], [0, 0.39, 0.5, 0.2], [0.45, 0.4, 0.44, 0.21], [0.9, 0.37, 0.36, 0.18], [1.25, 0.33, 0.27, 0.13], [1.42, 0.3, 0.17, 0.08]]
    s.loft(R.filter((r) => r[0] >= from && r[0] <= to).map(([z, y, w, d]) => ({ at: [0, y + lift, z] as Vec3, w: w * dx + grow, d: d + grow, n: 2.6 })), { color: col, seg: 24 })
  }
  hull(1, 0, -2, 2, main); hull(0.32, 0.014, -2, 2, trim, 0.004)
  s.mirror((k) => {
    s.loft([{ at: [k * 0.5, 0.34, -0.85], w: 0.15, d: 0.15, n: 2.4 }, { at: [k * 0.62, 0.34, -0.45], w: 0.2, d: 0.17, n: 2.4 }, { at: [k * 0.6, 0.33, 0.2], w: 0.17, d: 0.14, n: 2.4 }, { at: [k * 0.5, 0.32, 0.55], w: 0.08, d: 0.08, n: 2.4 }], { color: main, seg: 18 })
    for (let i = 0; i < 3; i++) s.box([0.03, 0.03, 0.26], { at: [k * 0.79, 0.4 - i * 0.055, -0.1], rot: [0, k * 0.06, 0], color: dark, round: 0.012 })
    s.capsule(0.045, 0.2, { at: [k * 0.21, 0.39, 1.27], rot: [0.5, 0, Math.PI / 2 - k * 0.35], color: '#fff6da', glow: 3, seg: 10 })
    s.capsule(0.03, 0.2, { at: [k * 0.25, 0.5, -1.2], rot: [0, 0, Math.PI / 2], color: '#ff5044', glow: 2.6, seg: 10 })
    s.lathe([[0.075, 0], [0.1, 0.05], [0.12, 0.3], [0.1, 0.36], [0.07, 0.36], [0.065, 0.3]], { at: [k * 0.28, 0.42, -1.12], rot: [-Math.PI / 2 - 0.12, 0, 0], color: dark, metal: 0.5, rough: 0.35 })
    s.cylinder(0.068, 0.068, 0.02, { at: [k * 0.28, 0.455, -1.42], rot: [Math.PI / 2, 0, 0], color: glow, glow: 3.4, seg: 14 })
    s.loft([{ at: [k * 0.42, 0.6, -0.95], w: 0.03, d: 0.07 }, { at: [k * 0.46, 0.82, -1.12], w: 0.026, d: 0.06 }], { color: dark, seg: 8 })
  })
  s.loft([{ at: [-0.66, 0.84, -1.14], w: 0.035, d: 0.13, n: 3 }, { at: [0, 0.87, -1.16], w: 0.032, d: 0.14, n: 3 }, { at: [0.66, 0.84, -1.14], w: 0.035, d: 0.13, n: 3 }], { color: main, seg: 12 })
  s.box([0.5, 0.09, 0.2], { at: [0, 0.27, 1.34], color: dark, round: 0.035 })
  s.ball([0.3, 0.16, 0.42], { at: [0, 0.57, -0.24], color: dark, seg: 18 })
  s.loft([{ at: [0, 0.6, -0.52], w: 0.23, d: 0.08, n: 3 }, { at: [0, 0.84, -0.62], w: 0.21, d: 0.075, n: 3 }, { at: [0, 1.0, -0.66], w: 0.15, d: 0.06, n: 3 }], { color: dark, seg: 14 })
  s.group({ at: [0, 0.74, 0.17], rot: [0.95, 0, 0] }, () => { s.torus(0.135, 0.022, { color: dark, rot: [0, 0, 0] }); s.cylinder(0.02, 0.02, 0.26, { at: [0, -0.13, 0], color: dark, seg: 8 }) })
  body.add(s.mesh())
  const wheels: THREE.Object3D[] = []
  const wheel = (r: number, w: number) => {
    const q = new Sculpt()
    if (kind === 'hover') {
      q.lathe([[r * 0.62, -w * 0.5], [r * 0.95, -w * 0.5], [r, -w * 0.3], [r, w * 0.3], [r * 0.95, w * 0.5], [r * 0.62, w * 0.5]], { color: dark, rough: 0.4, seg: 28 })
      q.lathe([[r * 0.5, -w * 0.36], [r * 0.66, -w * 0.36], [r * 0.66, w * 0.36], [r * 0.5, w * 0.36]], { color: glow, glow: 3, seg: 28 }); q.cylinder(r * 0.5, r * 0.5, w * 0.7, { color: main, rough: 0.35 })
    } else {
      q.lathe([[r * 0.55, -w / 2], [r * 0.86, -w / 2], [r, -w * 0.3], [r, w * 0.3], [r * 0.86, w / 2], [r * 0.55, w / 2]], { color: '#26272d', rough: 0.92, seg: 28, shade: 0 })
      if (kind === 'buggy') for (let i = 0; i < 14; i++) { const a = (i / 14) * TAU; q.box([w * 0.03 + 0.09, w * 0.9, 0.07], { at: [Math.sin(a) * r, 0, Math.cos(a) * r], rot: [0, a, 0], color: '#26272d', round: 0.02 }) }
      q.lathe([[0, -w * 0.34], [r * 0.5, -w * 0.34], [r * 0.58, -w * 0.42], [r * 0.58, w * 0.42], [r * 0.5, w * 0.34], [0, w * 0.34]], { color: trim, rough: 0.35, seg: 24 })
      for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU; q.box([r * 0.13, w * 0.8, r * 0.46], { at: [Math.sin(a) * r * 0.28, 0, Math.cos(a) * r * 0.28], rot: [0, a, 0], color: main, round: 0.015 }) }
      q.cylinder(r * 0.15, r * 0.15, w * 0.9, { color: glow, glow: 1.4 })
    }
    const g = new THREE.Group(), m = q.mesh()
    m.rotation.z = Math.PI / 2
    g.add(m)
    return g
  }
  const big = kind === 'buggy' ? 0.42 : 0.33
  for (const [x, z, r, w] of [[0.66, 0.92, big * 0.9, 0.24], [-0.66, 0.92, big * 0.9, 0.24], [0.7, -0.82, big, 0.32], [-0.7, -0.82, big, 0.32]] as const) {
    const pivot = new THREE.Group(), q = wheel(r, w)
    pivot.position.set(x, r, z)
    pivot.add(q); wheels.push(pivot); object.add(pivot)
  }
  if (kind === 'buggy') body.position.y = 0.16
  const seat = new THREE.Object3D()
  seat.position.set(0, 0.06, -0.3)
  body.add(seat)
  const exhausts = [1, -1].map((k) => { const e = new THREE.Object3D(); e.position.set(k * 0.28, 0.46, -1.45); body.add(e); return e })
  object.add(body)
  object.userData.smooth = true
  const baseY = body.position.y
  let spin = 0, st = 0, lean = 0, t = 0
  return {
    object, body, wheels, seat, exhausts,
    update(dt, o) {
      const k = 1 - Math.exp(-12 * dt)
      t += dt; spin += (o.speed * dt) / 0.33; st += (o.steer * 0.42 - st) * k; lean += ((o.lean ?? o.steer * Math.min(1, Math.abs(o.speed) / 20)) - lean) * k * 0.6
      wheels.forEach((w, i) => { w.rotation.y = i < 2 ? st : 0; w.children[0]!.rotation.x = kind === 'hover' ? 0 : spin; if (kind === 'hover') w.rotation.z = (i % 2 ? 1 : -1) * 0.25 })
      body.rotation.z = lean * 0.09; body.rotation.x = -Math.min(0.05, Math.abs(o.speed) * 0.0012)
      body.position.y = baseY + (kind === 'hover' ? 0.05 + Math.sin(t * 3) * 0.02 : Math.sin(t * 31) * 0.004 * Math.min(1, Math.abs(o.speed) / 8))
    },
  }
}

export type PickupKind = 'health' | 'ammo' | 'shield' | 'power' | 'coin' | 'star' | 'gem'
/** Small floating reward, about half a metre across, centred on its origin. */
export function pickupModel(kind: PickupKind, colors: WeaponColors = {}): THREE.Group {
  return shared(`pickup ${kind}`, colors, () => buildPickup(kind, colors)).object
}
function buildPickup(kind: PickupKind, colors: WeaponColors): THREE.Group {
  const glow = toColor(colors.glow ?? '#ff9a2e'), main = toColor(colors.main ?? '#f1dfc6'), trim = toColor(colors.trim ?? '#2f8f86'), s = new Sculpt()
  if (kind === 'health') { s.box([0.44, 0.34, 0.24], { color: '#fdfbf5', round: 0.08 }); for (const z of [0.12, -0.12]) { s.box([0.2, 0.07, 0.03], { at: [0, 0, z], color: '#ff5a52', glow: 0.9, round: 0.012 }); s.box([0.07, 0.2, 0.03], { at: [0, 0, z], color: '#ff5a52', glow: 0.9, round: 0.012 }) } s.torus(0.07, 0.018, { at: [0, 0.18, 0], rot: [Math.PI / 2, 0, 0], arc: 0.5, color: '#d9d4c8' }) }
  else if (kind === 'ammo') { s.box([0.42, 0.28, 0.26], { color: trim, round: 0.06 }); s.box([0.45, 0.07, 0.29], { at: [0, 0.14, 0], color: main, round: 0.03 }); for (let i = 0; i < 3; i++) s.capsule(0.03, 0.15, { at: [-0.1 + i * 0.1, -0.02, 0.13], color: glow, glow: 2.2, seg: 10 }) }
  else if (kind === 'shield') s.loft([{ at: [0, -0.26, 0], w: 0.03, d: 0.03 }, { at: [0, -0.1, 0], w: 0.16, d: 0.06, n: 3 }, { at: [0, 0.12, 0], w: 0.2, d: 0.07, n: 3 }, { at: [0, 0.2, 0], w: 0.18, d: 0.05, n: 3 }], { color: '#58b7ff', glow: 1.1, seg: 18 })
  else if (kind === 'star') for (let i = 0; i < 5; i++) s.group({ rot: [0, 0, (i / 5) * TAU] }, () => s.loft([{ at: [0, 0, 0], w: 0.12, d: 0.08, n: 1.5 }, { at: [0, 0.3, 0], w: 0.015, d: 0.02, n: 1.5 }], { color: '#ffcf4a', glow: 0.7, seg: 8 }))
  else if (kind === 'gem') s.lathe([[0, -0.28], [0.22, 0.02], [0.22, 0.02], [0.14, 0.18], [0.14, 0.18], [0, 0.18]], { color: glow, glow: 0.8, rough: 0.1, seg: 6 })
  else if (kind === 'power') { s.ball(0.17, { color: glow, glow: 2.4 }); s.torus(0.26, 0.03, { color: main }); s.torus(0.26, 0.03, { rot: [Math.PI / 2, 0, 0], color: trim }) }
  else { const c = '#ffcf4a'; s.group({ rot: [Math.PI / 2, 0, 0] }, () => { s.lathe([[0, -0.04], [0.23, -0.04], [0.25, -0.065], [0.28, -0.06], [0.29, 0], [0.28, 0.06], [0.25, 0.065], [0.23, 0.04], [0, 0.04]], { color: c, metal: 0.35, rough: 0.32, glow: 0.16, shade: 0 }); s.box([0.07, 0.11, 0.27], { color: shade(c, -0.35), round: 0.03, shade: 0 }) }) }
  return s.mesh()
}
