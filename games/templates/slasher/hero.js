import { humanoid, sculpt, shade, THREE } from '@ploot/engine'

// How the warden looks and moves: body, bear hood, axe, animation clips and the
// table of attacks. player.js decides when they are used.

/** Shop skins 1 to 9: coat, cloth and fur. 0 is the look everybody has. */
const SKINS = [
  { main: null, cloth: '#3f4a63', fur: '#7d5a45' },
  { main: '#2f7a86', cloth: '#2b3a4d', fur: '#e6e9ee' },
  { main: '#3a3f52', cloth: '#22242f', fur: '#2f2b33' },
  { main: '#6b4fa0', cloth: '#322a4d', fur: '#cfc3dd' },
  { main: '#3f8a4f', cloth: '#2e4034', fur: '#8a6a44' },
  { main: '#d8a53a', cloth: '#5a4328', fur: '#f1e6cf' },
  { main: '#c2577f', cloth: '#4a2f45', fur: '#f3dbe2' },
  { main: '#e8e3d8', cloth: '#6d7385', fur: '#f8f8f6' },
  { main: '#26599c', cloth: '#1f2c47', fur: '#a9b4c6' },
  { main: '#8f2230', cloth: '#1d1a22', fur: '#151318' },
]

/** When the blow of a move lands and how long it lasts, in seconds. For whoever swings without a body that tells him. */
export const hitAt = (name) => { const { seconds, hit } = CLIPS[MOVES[name].clip]; return { at: seconds * hit[0], seconds } }

/** Builds the warden with the owned skin. who: his seat in a match, where everybody wears his own skin or the colour of his seat. Returns { body, axe }. */
export function createHero(ctx, who = null) {
  const { theme, coin } = ctx, skin = SKINS[Math.min(9, Math.max(0, Math.round(who && !who.me ? who.look('skin') : coin.bonus('skin'))))], gold = !(who && !who.me) && coin.unlocked('gold')
  const main = skin.main ?? (who ? shade(who.color, -0.1) : theme.primary), trim = gold ? '#f0c04a' : '#c98a4b'
  const body = humanoid({
    look: 'raider', height: 1.74, heads: 4.1, bulk: 1.42, head: 'face', hair: 'none', beard: true, cape: main,
    colors: { main, trim, dark: '#4a332b', cloth: skin.cloth, skin: '#e0a27c', hair: '#c4622d', glow: theme.accent, metal: '#c7ccd6' },
  })
  const mantle = sculpt({ rough: 0.95, shade: 0.25 })
  for (let i = 0; i < 11; i++) { const a = (i / 11) * Math.PI * 2; mantle.puff([0.27, 0.2, 0.27], { at: [Math.sin(a) * 0.235, 0.25 + Math.cos(a) * -0.02, Math.cos(a) * 0.155 - 0.02], seed: i + 1, color: shade(skin.fur, i % 2 ? 0.08 : -0.04), detail: 2 }) }
  body.bones.chest.add(mantle.mesh())
  body.bones.head.add(bearHood(skin.fur))
  for (const [name, clip] of Object.entries(CLIPS)) body.define(name, clip)
  const axe = createAxe(theme, gold)
  body.hold(axe)
  return { body, axe }
}

/** A bear's head worn as a hood. Its brow sits above the face. */
function bearHood(fur) {
  const s = sculpt({ rough: 0.95, color: fur, shade: 0.2 }), light = shade(fur, 0.14), dark = shade(fur, -0.3)
  // The back shell, open toward +Z so the face shows.
  s.ball([0.232, 0.24, 0.225], { at: [0, 0.225, -0.06], seg: 22 })
  s.ball([0.205, 0.1, 0.13], { at: [0, 0.4, 0.075], seg: 18 })
  s.ball([0.098, 0.064, 0.1], { at: [0, 0.39, 0.2], color: light, seg: 16 }); s.ball([0.036, 0.026, 0.024], { at: [0, 0.417, 0.292], color: '#1f1a1c', rough: 0.3 })
  s.mirror((k) => {
    s.ball([0.075, 0.08, 0.04], { at: [k * 0.158, 0.482, -0.01], rot: [-0.2, k * 0.3, -k * 0.35], seg: 14 }); s.ball([0.045, 0.05, 0.02], { at: [k * 0.16, 0.48, 0.026], rot: [-0.2, k * 0.3, -k * 0.35], color: dark, seg: 12 })
    s.ball([0.018, 0.022, 0.014], { at: [k * 0.088, 0.452, 0.168], color: '#1f1a1c', rough: 0.2 })
    // Cheek flaps down to the collar.
    s.loft([{ at: [k * 0.2, 0.32, 0.03], w: 0.045, d: 0.09 }, { at: [k * 0.212, 0.16, 0.05], w: 0.045, d: 0.08 }, { at: [k * 0.18, 0.02, 0.07], w: 0.034, d: 0.05 }], { seg: 12 })
  })
  return s.mesh()
}

/** One-piece axe with an ember in its heart. Same shape as an engine weapon. */
export function createAxe(theme, gold) {
  const iron = '#5d6474', trim = gold ? '#f0c04a' : '#c98a4b', s = sculpt({ rough: 0.45, shade: 0.1 })
  s.tube([[0, -0.3, 0], [0, 0.1, 0.012], [0, 0.46, 0], [0, 0.86, 0.015]], 0.026, { color: '#6a4231', seg: 10 })
  for (let i = 0; i < 6; i++) s.torus(0.03, 0.009, { at: [0, -0.18 + i * 0.05, 0.004], color: '#3c2820', seg: 14 })
  s.ball([0.046, 0.05, 0.046], { at: [0, -0.32, 0], color: trim, metal: 0.6, rough: 0.35 })
  for (const y of [0.52, 0.86]) s.cylinder(0.05, 0.05, 0.06, { at: [0, y, 0.01], color: trim, metal: 0.6, rough: 0.35, seg: 14 })
  // Broad blade that grows toward the edge, a stub at the back.
  s.loft([{ at: [0, 0.69, -0.17], w: 0.03, d: 0.075, n: 4 }, { at: [0, 0.69, -0.08], w: 0.058, d: 0.1, n: 4 }, { at: [0, 0.69, 0.08], w: 0.058, d: 0.12, n: 4 }, { at: [0, 0.685, 0.2], w: 0.04, d: 0.18, n: 4 }, { at: [0, 0.675, 0.31], w: 0.022, d: 0.285, n: 4 }, { at: [0, 0.67, 0.36], w: 0.01, d: 0.3, n: 4 }], { color: iron, metal: 0.55, rough: 0.4, seg: 18 })
  s.loft([-1, -0.6, -0.2, 0.2, 0.6, 1].map((t) => ({ at: [0, 0.67 + t * 0.315, 0.378 - t * t * 0.028], w: 0.013, d: 0.03, n: 1.6 })), { color: theme.accent, glow: 2.4, seg: 10, shade: 0 })
  s.mirror((k) => { s.ball([0.022, 0.062, 0.062], { at: [k * 0.05, 0.69, 0.03], color: theme.accent, glow: 3.2 }); s.torus(0.07, 0.014, { at: [k * 0.054, 0.69, 0.03], rot: [0, 0, Math.PI / 2], color: trim, metal: 0.6, rough: 0.35, seg: 18 }); s.box([0.012, 0.03, 0.17], { at: [k * 0.04, 0.68, 0.19], color: theme.accent, glow: 2, round: 0.005 }) })
  const object = s.mesh(), tip = new THREE.Object3D(), root = new THREE.Object3D()
  tip.position.set(0, 0.92, 0.36); root.position.set(0, 0.4, 0.12); object.add(tip, root)
  return { kind: 'axe', object, tip, root, fore: new THREE.Vector3(0, 0.26, 0), stance: 'two-hand' }
}

/**
 * Every attack. reach in metres, half is half the arc in radians, lunge is the
 * step toward the target, stop and shake are the weight of the hit. `light` and
 * `heavy` name the attack that follows, so a chain is a walk through this table.
 */
export const MOVES = {
  cut: { clip: 'cut', damage: 1, reach: 2.5, half: 1.2, lunge: 7.5, stop: 0.045, shake: 0.1, knock: 3, light: 'back', heavy: 'rise' },
  back: { clip: 'back', damage: 1, reach: 2.5, half: 1.2, lunge: 7, stop: 0.045, shake: 0.1, knock: 3, light: 'whirl', heavy: 'slam' },
  whirl: { clip: 'whirl', damage: 1.7, reach: 2.9, half: 3.2, lunge: 5, stop: 0.09, shake: 0.24, knock: 7, stagger: 0.7, breaks: true, big: true, light: 'cut', heavy: 'slam' },
  hew: { clip: 'hew', heavyHit: true, damage: 1, reach: 2.7, half: 0.8, lunge: 6.5, stop: 0.1, shake: 0.3, knock: 5, stagger: 0.9, breaks: true, big: true, ground: true, light: 'back', heavy: 'rise' },
  rise: { clip: 'rise', heavyHit: true, damage: 1.05, reach: 2.7, half: 1.1, lunge: 6, stop: 0.1, shake: 0.28, knock: 6, stagger: 0.8, breaks: true, big: true, lift: 5.4, light: 'whirl', heavy: 'slam' },
  slam: { clip: 'slam', heavyHit: true, damage: 1.45, reach: 0, half: 3.2, lunge: 6.5, stop: 0.11, shake: 0.5, knock: 9, stagger: 1.2, breaks: true, big: true, blast: true, light: 'cut', heavy: 'hew' },
  // Fists, while the axe is away.
  jab: { clip: 'jab', damage: 0.6, reach: 2, half: 0.9, lunge: 8, stop: 0.04, shake: 0.08, knock: 3, fist: true, light: 'cross' },
  cross: { clip: 'cross', damage: 0.7, reach: 2, half: 0.9, lunge: 8, stop: 0.05, shake: 0.12, knock: 5, stagger: 0.5, fist: true, light: 'jab' },
}

// ---- Animation --------------------------------------------------------------
// Joints in radians, root in hip heights. For arms and legs positive x swings
// forward, y spreads outward. `hit` is where in the clip the blow lands.

const wide = { legL: [0.75, 0.12], shinL: [0.75], legR: [-0.42, 0.14], shinR: [0.42] }, wideR = { legR: [0.75, 0.12], shinR: [0.75], legL: [-0.42, 0.14], shinL: [0.42] }
const CLIPS = {
  cut: { seconds: 0.5, hit: [0.32, 0.54], keys: [
    { t: 0, pose: { hips: [0, -0.2], spine: [0, -0.15], chest: [0, -0.3], armR: [0.9, 0.9], foreR: [1.2], handR: [0.2], armL: [0.5, 0.5], foreL: [1], legL: [0.2, 0.1], shinL: [0.4], legR: [0, 0.1], shinR: [0.4], root: [0, -0.02, 0] } },
    { t: 0.22, pose: { hips: [0, -0.5], spine: [0, -0.35], chest: [-0.06, -0.8], armR: [1.3, 1.6, 0.3], foreR: [0.95, -0.9], handR: [-0.5], armL: [0.9, 0.3], foreL: [1], legL: [0.65, 0.1], shinL: [0.9], legR: [-0.15, 0.14], shinR: [0.5], root: [0, -0.05, -0.03] } },
    { t: 0.48, pose: { hips: [0.06, 0.4], spine: [0.12, 0.35], chest: [0.18, 0.75], armR: [1.35, -0.55], foreR: [0.18, -1.4], handR: [-1.2], armL: [-0.5, 0.7], foreL: [0.7], ...wide, root: [0, -0.13, 0.08] } },
    { t: 0.7, pose: { hips: [0.06, 0.5], spine: [0.1, 0.4], chest: [0.12, 0.95], armR: [1.05, -0.85], foreR: [0.6, -1.3], handR: [-1.1], armL: [-0.5, 0.6], foreL: [0.7], ...wide, root: [0, -0.13, 0.08] } },
    { t: 1, pose: { hips: [0, 0.1], spine: [0, 0.1], chest: [0, 0.3], armR: [0.6, 0.1], foreR: [1], handR: [0.1], armL: [0, 0.3], foreL: [0.6], legL: [0.15, 0.1], shinL: [0.2], legR: [-0.1, 0.1], shinR: [0.2], root: [0, -0.02, 0] } }] },
  back: { seconds: 0.46, hit: [0.3, 0.54], keys: [
    { t: 0, pose: { hips: [0, 0.3], spine: [0, 0.3], chest: [0.05, 0.7], armR: [1.05, -0.8], foreR: [1.2], handR: [0.2], armL: [-0.2, 0.6], foreL: [0.8], legR: [0.2, 0.1], shinR: [0.4], legL: [0, 0.1], shinL: [0.3], root: [0, -0.06, 0] } },
    { t: 0.2, pose: { hips: [0, 0.5], spine: [0, 0.35], chest: [0, 0.95], armR: [1.2, -1, -0.4], foreR: [1.55, 0.8], handR: [-0.6], armL: [-0.4, 0.6], foreL: [0.8], legR: [0.6, 0.1], shinR: [0.9], legL: [-0.15, 0.1], shinL: [0.4], root: [0, -0.06, 0] } },
    { t: 0.48, pose: { hips: [0.05, -0.4], spine: [0.06, -0.3], chest: [0.12, -0.7], armR: [1.45, 1.1], foreR: [0.12, 1.4], handR: [-1.2], armL: [0.7, 0.2], foreL: [1.1], ...wideR, root: [0, -0.13, 0.08] } },
    { t: 0.72, pose: { hips: [0.05, -0.5], spine: [0, -0.35], chest: [0.05, -0.9], armR: [1, 1.4], foreR: [0.4, 1.2], handR: [-1], armL: [0.6, 0.2], foreL: [1.1], ...wideR, root: [0, -0.13, 0.08] } },
    { t: 1, pose: { hips: [0, -0.1], spine: [0, -0.1], chest: [0, -0.2], armR: [0.6, 0.4], foreR: [1], handR: [0.1], armL: [0.2, 0.3], foreL: [0.7], legR: [0.15, 0.1], shinR: [0.2], legL: [-0.1, 0.1], shinL: [0.2], root: [0, -0.02, 0] } }] },
  whirl: { seconds: 0.72, hit: [0.3, 0.72], keys: [
    { t: 0, pose: { hips: [0, -0.6], armR: [1.3, 1.3], foreR: [0.4], handR: [0.3], armL: [0.8, 0.9], foreL: [0.6], root: [0, -0.05, 0] } },
    { t: 0.22, pose: { hips: [0.05, -1.1], chest: [0, -0.4], armR: [1.45, 1.5], foreR: [0.2, -1.4], handR: [-1.2], armL: [1, 1], foreL: [0.6], legL: [0.5, 0.2], shinL: [0.8], legR: [-0.3, 0.2], shinR: [0.7], root: [0, -0.14, 0] } },
    { t: 0.74, pose: { hips: [0.08, 5.6], chest: [0.05, 0.3], armR: [1.5, 1.2], foreR: [0.08, -1.4], handR: [-1.2], armL: [1, 1.1], foreL: [0.5], legL: [0.5, 0.3], shinL: [0.6], legR: [-0.4, 0.3], shinR: [0.6], root: [0, -0.16, 0] } },
    { t: 1, pose: { hips: [0, Math.PI * 2], chest: [0, 0], armR: [0.6, 0.4], foreR: [0.9], handR: [0.1], armL: [0.2, 0.3], foreL: [0.6], legL: [0.1, 0.1], shinL: [0.2], legR: [-0.1, 0.1], shinR: [0.2], root: [0, -0.02, 0] } }] },
  hew: { seconds: 0.74, hit: [0.46, 0.62], keys: [
    { t: 0, pose: { chest: [-0.05, -0.1], spine: [0], armR: [1.6, 0.3], foreR: [1.2], handR: [0], armL: [1.4, 0.2], foreL: [1.3], root: [0, 0, 0] } },
    { t: 0.34, pose: { hips: [-0.08, -0.15], spine: [-0.28], chest: [-0.42, -0.15], head: [0.15], armR: [2.95, 0.05], foreR: [1.35], handR: [-0.4], armL: [2.75, -0.05], foreL: [1.4], legL: [0.9, 0.08], shinL: [1.1], legR: [-0.1, 0.1], shinR: [0.15], root: [0, 0.05, -0.04] } },
    { t: 0.54, pose: { hips: [0.12, 0.1], spine: [0.45], chest: [0.6, 0.1], head: [-0.3], armR: [1.15, -0.1], foreR: [0.1], handR: [-1], armL: [1.05, -0.25], foreL: [0.2], ...wide, root: [0, -0.2, 0.1] } },
    { t: 0.78, pose: { hips: [0.12, 0.1], spine: [0.47], chest: [0.55, 0.1], head: [-0.3], armR: [1, -0.1], foreR: [0.2], handR: [-1], armL: [0.9, -0.2], foreL: [0.3], ...wide, root: [0, -0.2, 0.1] } },
    { t: 1, pose: { hips: [0, 0], spine: [0.05], chest: [0.05], head: [0], armR: [0.5, 0.15], foreR: [0.9], handR: [0.1], armL: [0.3, 0.2], foreL: [0.8], legL: [0.15, 0.1], shinL: [0.2], legR: [-0.1, 0.1], shinR: [0.2], root: [0, -0.02, 0] } }] },
  rise: { seconds: 0.66, hit: [0.38, 0.58], keys: [
    { t: 0, pose: { spine: [0.2], chest: [0.3, -0.3], armR: [0.4, 0.3], foreR: [0.4], handR: [0.2], armL: [0.3, 0.3], foreL: [0.6], root: [0, -0.1, 0] } },
    { t: 0.28, pose: { hips: [0.15, -0.5], spine: [0.35, -0.3], chest: [0.4, -0.7], head: [-0.3], armR: [-0.2, 0.75], foreR: [0.2, 2.6], handR: [-0.9], armL: [0.6, 0.2], foreL: [0.8], legL: [0.95, 0.12], shinL: [1.35], legR: [-0.1, 0.16], shinR: [0.9], root: [0, -0.26, 0] } },
    { t: 0.52, pose: { hips: [-0.05, 0.5], spine: [-0.18, 0.3], chest: [-0.25, 0.7], head: [0.1], armR: [2.2, -0.1], foreR: [0.15, 2.9], handR: [-1.1], armL: [-0.4, 0.8], foreL: [0.5], legL: [0.25, 0.1], shinL: [0.2], legR: [-0.55, 0.1], shinR: [0.5], root: [0, 0.08, 0.08] } },
    { t: 0.72, pose: { hips: [-0.05, 0.6], spine: [-0.2, 0.3], chest: [-0.25, 0.8], head: [0.1], armR: [2.7, -0.2], foreR: [0.5, 2.6], handR: [-0.9], armL: [-0.4, 0.8], foreL: [0.5], legL: [0.25, 0.1], shinL: [0.2], legR: [-0.5, 0.1], shinR: [0.5], root: [0, 0.05, 0.08] } },
    { t: 1, pose: { hips: [0, 0], spine: [0], chest: [0], head: [0], armR: [0.6, 0.2], foreR: [0.9], handR: [0.1], armL: [0.1, 0.3], foreL: [0.6], legL: [0.1, 0.1], shinL: [0.2], legR: [-0.1, 0.1], shinR: [0.2], root: [0, -0.02, 0] } }] },
  slam: { seconds: 0.86, hit: [0.52, 0.66], keys: [
    { t: 0, pose: { spine: [0.2], chest: [0.2], armR: [0.8, 0.3], foreR: [1], armL: [0.8, 0.3], foreL: [1], legL: [0.6, 0.1], shinL: [1.1], legR: [0.5, 0.1], shinR: [1.1], root: [0, -0.24, 0] } },
    { t: 0.3, pose: { hips: [-0.12], spine: [-0.3], chest: [-0.45], head: [0.1], armR: [3, 0.05], foreR: [1], handR: [-0.4], armL: [2.9, -0.05], foreL: [1.1], legL: [0.9, 0.1], shinL: [1.5], legR: [0.2, 0.1], shinR: [1.2], root: [0, 0.75, 0] } },
    { t: 0.42, pose: { hips: [0], spine: [-0.3], chest: [-0.45], head: [0], armR: [3.05, 0.05], foreR: [1], handR: [-0.4], armL: [2.95, -0.05], foreL: [1.1], legL: [1, 0.1], shinL: [1.4], legR: [0.3, 0.1], shinR: [1.2], root: [0, 0.72, 0] } },
    { t: 0.56, pose: { hips: [0.2], spine: [0.5], chest: [0.7], head: [-0.4], armR: [1.1, -0.1], foreR: [0.1], handR: [-1], armL: [1, -0.25], foreL: [0.2], legL: [1.2, 0.2], shinL: [1.5], legR: [-0.2, 0.2], shinR: [1.3], root: [0, -0.36, 0.06] } },
    { t: 0.8, pose: { hips: [0.2], spine: [0.5], chest: [0.62], head: [-0.4], armR: [1, -0.1], foreR: [0.2], handR: [-1], armL: [0.9, -0.2], foreL: [0.3], legL: [1.2, 0.2], shinL: [1.5], legR: [-0.2, 0.2], shinR: [1.3], root: [0, -0.36, 0.06] } },
    { t: 1, pose: { hips: [0], spine: [0.05], chest: [0.05], head: [0], armR: [0.5, 0.15], foreR: [0.9], handR: [0.1], armL: [0.3, 0.2], foreL: [0.8], legL: [0.15, 0.1], shinL: [0.25], legR: [-0.1, 0.1], shinR: [0.25], root: [0, -0.02, 0] } }] },
  jab: { seconds: 0.36, hit: [0.34, 0.6], keys: [
    { t: 0, pose: { chest: [0, -0.2], armR: [0.7, 0.3], foreR: [2], armL: [0.9, 0.2], foreL: [1.9] } }, { t: 0.24, pose: { chest: [-0.05, -0.75], spine: [0, -0.3], armR: [0.2, 0.6], foreR: [2.3], armL: [1.1, 0.1], foreL: [1.8] } },
    { t: 0.48, pose: { chest: [0.2, 0.75], spine: [0.1, 0.35], armR: [1.55, -0.25], foreR: [0.05], armL: [0.4, 0.4], foreL: [2.1], ...wide } }, { t: 1, pose: { chest: [0, 0], spine: [0], armR: [0.7, 0.3], foreR: [1.8], armL: [0.8, 0.2], foreL: [1.8], legL: [0.1, 0.1], shinL: [0.2], legR: [-0.1, 0.1], shinR: [0.2] } }] },
  cross: { seconds: 0.4, hit: [0.36, 0.62], keys: [
    { t: 0, pose: { chest: [0, 0.2], armL: [0.7, 0.3], foreL: [2], armR: [0.9, 0.2], foreR: [1.9] } }, { t: 0.26, pose: { chest: [-0.05, 0.8], spine: [0, 0.3], armL: [0.2, 0.8], foreL: [2], armR: [1.1, 0.1], foreR: [1.8] } },
    { t: 0.5, pose: { chest: [0.2, -0.8], spine: [0.1, -0.35], armL: [1.6, -0.3], foreL: [0.3], armR: [0.4, 0.4], foreR: [2.1], ...wideR } }, { t: 1, pose: { chest: [0, 0], spine: [0], armL: [0.8, 0.2], foreL: [1.8], armR: [0.7, 0.3], foreR: [1.8], legL: [0.1, 0.1], shinL: [0.2], legR: [-0.1, 0.1], shinR: [0.2] } }] },
  // The axe held across the body.
  parry: { seconds: 0.16, hold: true, keys: [{ t: 0, pose: { armR: [0.9, 0.2], foreR: [1.6] } }, { t: 1, pose: { hips: [0, -0.25], spine: [0.12], chest: [0.1, -0.2], head: [-0.1, 0.4], armR: [1.2, 0.1], foreR: [1.05, -1.1], handR: [-0.75], armL: [1.3, 0.15], foreL: [1.35], legL: [0.45, 0.14], shinL: [0.65], legR: [-0.25, 0.16], shinR: [0.5], root: [0, -0.09, 0] } }] },
  // Down on one knee with a hand out, to get somebody up.
  help: { seconds: 0.35, hold: true, keys: [{ t: 0, pose: { spine: [0.1], armL: [0.6, 0.2], foreL: [0.8], root: [0, -0.05, 0] } }, { t: 1, pose: { hips: [0.1], spine: [0.35], chest: [0.35, 0.3], head: [0.2], armL: [1.15, 0.05], foreL: [0.25], armR: [0.2, 0.5], foreR: [1.2], legL: [1.45, 0.14], shinL: [1.75], legR: [0.1, 0.12], shinR: [1.75], root: [0, -0.44, 0] } }] },
  // Arm out, waiting for the axe to come home.
  call: { seconds: 0.3, hold: true, keys: [{ t: 0, pose: { armR: [0.6, 0.6], foreR: [1] } }, { t: 1, pose: { chest: [0, 0.35], spine: [0, 0.15], armR: [1.55, 0.5], foreR: [0.15], handR: [-0.3], armL: [-0.3, 0.4], foreL: [0.8] } }] },
  caught: { seconds: 0.34, keys: [{ t: 0, pose: { chest: [0, 0.35], armR: [1.55, 0.5], foreR: [0.15] } }, { t: 0.3, pose: { chest: [-0.12, -0.6], spine: [0, -0.3], armR: [0.6, 1.1], foreR: [0.9], armL: [0.6, 0.3], foreL: [0.8] } }, { t: 1, pose: { chest: [0, 0], spine: [0], armR: [0.5, 0.3], foreR: [0.9], armL: [0.2, 0.3], foreL: [0.6] } }] },
  roar: { seconds: 0.8, hit: [0.42, 0.6], keys: [{ t: 0, pose: { root: [0, 0, 0], armR: [0.6, 0.3], foreR: [1], armL: [0.6, 0.3], foreL: [1] } }, { t: 0.32, pose: { spine: [0.4], chest: [0.5], head: [0.3], armR: [0.9, 0.2], foreR: [1.9], armL: [0.9, 0.2], foreL: [1.9], legL: [0.7, 0.2], shinL: [1.2], legR: [0.4, 0.2], shinR: [1.2], root: [0, -0.22, 0] } }, { t: 0.5, pose: { spine: [-0.25], chest: [-0.45], head: [-0.35], armR: [0.7, 1.35], foreR: [0.5], armL: [0.7, 1.35], foreL: [0.5], legL: [0.3, 0.3], shinL: [0.4], legR: [-0.1, 0.3], shinR: [0.4], root: [0, -0.04, 0] } }, { t: 0.82, pose: { spine: [-0.25], chest: [-0.42], head: [-0.35], armR: [0.7, 1.35], foreR: [0.5], armL: [0.7, 1.35], foreL: [0.5], legL: [0.3, 0.3], shinL: [0.4], legR: [-0.1, 0.3], shinR: [0.4], root: [0, -0.04, 0] } }, { t: 1, pose: { spine: [0], chest: [0], head: [0], armR: [0.5, 0.2], foreR: [0.9], armL: [0.2, 0.2], foreL: [0.6], legL: [0.1, 0.1], shinL: [0.2], legR: [-0.1, 0.1], shinR: [0.2], root: [0, -0.02, 0] } }] },
}
