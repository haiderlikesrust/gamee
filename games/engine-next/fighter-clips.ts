import type { Clip } from './character'

// Poses for one-on-one fighting. Seen from the side, so every blow is a long,
// clear line. hit marks when a blow can land, as a fraction of the clip.

const GUARD = { spine: [0.08, -0.12], chest: [0.1, -0.34], head: [0.02, 0.36], armR: [0.62, 0.32], foreR: [2.15], armL: [1.02, 0.2], foreL: [1.75] } as const
const STAND = { legL: [0.5, 0.06], shinL: [0.62], footL: [0.1], legR: [-0.3, 0.12], shinR: [0.55], footR: [0.12], root: [0, -0.1, 0] } as const
const LOW = { legL: [1.62, 0.12], shinL: [2.0], footL: [0.36], legR: [0.42, 0.28], shinR: [2.05], footR: [0.75], root: [0, -0.44, -0.04] } as const
const CROUCH = { hips: [0.16, 0], spine: [0.22, -0.1], chest: [0.16, -0.25], head: [-0.3, 0.3], armR: [0.85, 0.3], foreR: [2.2], armL: [1.15, 0.2], foreL: [1.95], ...LOW } as const

export const FIGHT_CLIPS: Record<string, Clip> = {
  'f-guard': { seconds: 1.2, loop: true, keys: [{ t: 0, pose: GUARD }, { t: 0.5, pose: { ...GUARD, armR: [0.7, 0.3], armL: [1.1, 0.2], chest: [0.13, -0.34] } }, { t: 1, pose: GUARD }] },
  'f-stance': { seconds: 1.1, loop: true, keys: [{ t: 0, pose: { ...GUARD, ...STAND, hips: [0, -0.2] } }, { t: 0.5, pose: { ...GUARD, ...STAND, hips: [0, -0.2], chest: [0.14, -0.34], armR: [0.72, 0.3], armL: [1.12, 0.2], legL: [0.58, 0.06], shinL: [0.78], legR: [-0.24, 0.12], shinR: [0.72], root: [0, -0.14, 0] } }, { t: 1, pose: { ...GUARD, ...STAND, hips: [0, -0.2] } }] },
  'f-crouch': { seconds: 0.14, hold: true, keys: [{ t: 0, pose: { hips: [0.05, 0], root: [0, -0.1, 0] } }, { t: 1, pose: CROUCH }] },
  'f-block': { seconds: 0.1, hold: true, keys: [{ t: 0, pose: { ...GUARD, ...STAND, hips: [0, -0.2] } }, { t: 1, pose: { ...STAND, hips: [-0.1, -0.25], spine: [-0.04, -0.1], chest: [0.16, -0.2], head: [0.22, 0.2], armR: [1.5, 0.06], foreR: [2.05, -0.3], armL: [1.72, 0.02], foreL: [1.95, -0.3], root: [0, -0.13, -0.06] } }] },
  'f-blocklow': { seconds: 0.1, hold: true, keys: [{ t: 0, pose: CROUCH }, { t: 1, pose: { ...CROUCH, chest: [0.26, -0.1], head: [-0.05, 0.2], armR: [1.15, 0.05], foreR: [1.7, -0.3], armL: [1.35, 0.02], foreL: [1.6, -0.3] } }] },

  'f-jab': { seconds: 0.3, hit: [0.26, 0.52], keys: [
    { t: 0, pose: { ...STAND, hips: [0, -0.2], spine: [0.05, 0], chest: [0.08, -0.1], head: [0, 0.2], armL: [0.95, 0.15], foreL: [1.9], armR: [0.7, 0.3], foreR: [2.2] } },
    { t: 0.34, pose: { ...STAND, hips: [0.08, -0.35], spine: [0.14, -0.2], chest: [0.14, -0.45], head: [-0.06, 0.75], armL: [2.08, 0.98], foreL: [0.02], handL: [0], armR: [0.6, 0.3], foreR: [2.35], legL: [0.72, 0.05], shinL: [0.55], root: [0, -0.12, 0.09] } },
    { t: 0.52, pose: { ...STAND, hips: [0.08, -0.35], spine: [0.14, -0.2], chest: [0.14, -0.42], head: [-0.06, 0.75], armL: [1.9, 0.96], foreL: [0.12], armR: [0.6, 0.3], foreR: [2.35], legL: [0.72, 0.05], shinL: [0.55], root: [0, -0.12, 0.08] } },
    { t: 1, pose: { ...GUARD, ...STAND, hips: [0, -0.2] } }] },
  'f-cross': { seconds: 0.38, hit: [0.3, 0.54], keys: [
    { t: 0, pose: { ...STAND, hips: [0, -0.35], spine: [0.05, -0.15], chest: [0.05, -0.5], head: [0, 0.6], armR: [0.4, 0.4], foreR: [2.3], armL: [1.0, 0.2], foreL: [1.8] } },
    { t: 0.38, pose: { hips: [0.16, 0.32], spine: [0.18, 0.18], chest: [0.18, 0.4], head: [-0.16, -0.6], armR: [2.25, 0.86], foreR: [0.02], handR: [0], armL: [0.75, 0.35], foreL: [2.3], legL: [0.86, 0.1], shinL: [0.85], footL: [0], legR: [-0.62, 0.1], shinR: [0.3], footR: [0.62], root: [0, -0.16, 0.16] } },
    { t: 0.56, pose: { hips: [0.16, 0.32], spine: [0.18, 0.18], chest: [0.18, 0.36], head: [-0.16, -0.6], armR: [2.07, 0.83], foreR: [0.14], armL: [0.75, 0.35], foreL: [2.3], legL: [0.86, 0.1], shinL: [0.85], footL: [0], legR: [-0.62, 0.1], shinR: [0.3], footR: [0.62], root: [0, -0.16, 0.15] } },
    { t: 1, pose: { ...GUARD, ...STAND, hips: [0, -0.2] } }] },
  // Turning side kick, the hips roll over so the leg is one straight line.
  'f-kick': { seconds: 0.62, hit: [0.36, 0.56], keys: [
    { t: 0, pose: { hips: [0, -0.2, 0], spine: [0.05], chest: [0.05, -0.2], head: [0, 0.2], armR: [0.6, 0.5], foreR: [1.8], armL: [0.9, 0.5], foreL: [1.7], legR: [0.2, 0.1], shinR: [0.9], footR: [0], legL: [0.3, 0.05], shinL: [0.5], footL: [0.1], root: [0, -0.08, 0] } },
    { t: 0.24, pose: { hips: [-0.12, 0.25, 0.05], spine: [0.05, 0.1], chest: [0.1, 0.1], head: [0.1, -0.2], armR: [0.4, 0.8], foreR: [1.6], armL: [0.9, 0.5], foreL: [1.8], legR: [1.75, 0.15], shinR: [2.1], footR: [0.1], legL: [0.12, 0.05], shinL: [0.35], footL: [0.12], root: [0, -0.04, 0.02] } },
    { t: 0.42, pose: { hips: [-0.62, 0.45, 0], spine: [0.1, 0.1], chest: [0.16, 0.1], head: [0.36, -0.4], armR: [-0.5, 0.6], foreR: [0.5], armL: [0.8, 0.7], foreL: [1.6], legR: [1.42, 0.42], shinR: [0.02], footR: [-0.5], legL: [-0.42, 0.05], shinL: [0.24], footL: [0.12], root: [0, -0.02, 0.1] } },
    { t: 0.58, pose: { hips: [-0.6, 0.45, 0], spine: [0.1, 0.1], chest: [0.16, 0.1], head: [0.34, -0.4], armR: [-0.4, 0.6], foreR: [0.6], armL: [0.8, 0.7], foreL: [1.6], legR: [1.4, 0.4], shinR: [0.12], footR: [-0.4], legL: [-0.42, 0.05], shinL: [0.26], footL: [0.12], root: [0, -0.02, 0.1] } },
    { t: 1, pose: { ...GUARD, ...STAND, hips: [0, -0.2, 0], footR: [0.12] } }] },
  'f-lowkick': { seconds: 0.34, hit: [0.28, 0.54], keys: [
    { t: 0, pose: CROUCH },
    { t: 0.36, pose: { ...CROUCH, hips: [-0.3, -0.2], spine: [0.1, 0], chest: [0.2, 0], head: [0.1, 0.1], legL: [1.6, 0.05], shinL: [0.08], footL: [-0.3], legR: [0.9, 0.3], shinR: [2.3], footR: [0.6], root: [0, -0.52, 0.02] } },
    { t: 0.56, pose: { ...CROUCH, hips: [-0.3, -0.2], spine: [0.1, 0], chest: [0.2, 0], head: [0.1, 0.1], legL: [1.55, 0.05], shinL: [0.2], footL: [-0.25], legR: [0.9, 0.3], shinR: [2.3], footR: [0.6], root: [0, -0.52, 0.02] } },
    { t: 1, pose: CROUCH }] },
  'f-sweep': { seconds: 0.62, hit: [0.34, 0.6], keys: [
    { t: 0, pose: CROUCH },
    { t: 0.24, pose: { ...CROUCH, hips: [0.2, 0.55], spine: [0.3, 0.2], chest: [0.25, 0.3], head: [-0.2, -0.6], armR: [0.8, 0.9], foreR: [0.6], armL: [0.2, 0.9], foreL: [0.6], root: [0, -0.52, 0] } },
    { t: 0.44, pose: { hips: [0.1, -0.45], spine: [0.3, -0.15], chest: [0.25, -0.25], head: [-0.25, 0.6], armL: [-0.6, 1.0], foreL: [0.3], armR: [1.0, 0.9], foreR: [0.5], legL: [1.36, 0.45], shinL: [0.02], footL: [-0.3], legR: [1.2, 0.2], shinR: [2.4], footR: [0.7], root: [0, -0.58, 0.04] } },
    { t: 0.64, pose: { hips: [0.1, -0.7], spine: [0.3, -0.15], chest: [0.25, -0.25], head: [-0.25, 0.8], armL: [-0.6, 1.0], foreL: [0.3], armR: [1.0, 0.9], foreR: [0.5], legL: [1.34, 0.6], shinL: [0.12], footL: [-0.3], legR: [1.2, 0.2], shinR: [2.4], footR: [0.7], root: [0, -0.58, 0.04] } },
    { t: 1, pose: CROUCH }] },
  'f-airkick': { seconds: 0.42, hit: [0.2, 0.85], hold: true, keys: [
    { t: 0, pose: { hips: [0, 0], legR: [0.9], shinR: [1.7], legL: [0.9], shinL: [1.8], armR: [0.6, 0.5], foreR: [1.6], armL: [0.8, 0.5], foreL: [1.6] } },
    { t: 0.3, pose: { hips: [-0.2, 0.4], spine: [0.15, 0], chest: [0.2, 0], head: [0.1, -0.3], legR: [0.97, 0.37], shinR: [0.05], footR: [-0.4], legL: [1.5, 0.1], shinL: [2.3], armR: [-0.7, 0.6], foreR: [0.6], armL: [0.9, 0.6], foreL: [1.4] } },
    { t: 1, pose: { hips: [-0.2, 0.4], spine: [0.15, 0], chest: [0.2, 0], head: [0.1, -0.3], legR: [0.94, 0.37], shinR: [0.1], footR: [-0.4], legL: [1.5, 0.1], shinL: [2.3], armR: [-0.7, 0.6], foreR: [0.6], armL: [0.9, 0.6], foreL: [1.4] } }] },
  'f-airpunch': { seconds: 0.36, hit: [0.2, 0.7], hold: true, keys: [
    { t: 0, pose: { spine: [-0.1], chest: [-0.2, -0.4], armR: [2.6, 0.3], foreR: [1.4], armL: [0.9, 0.5], foreL: [1.5], legL: [1.1], shinL: [1.6], legR: [0.4], shinR: [1.6] } },
    { t: 0.34, pose: { spine: [0.3, 0.1], chest: [0.4, 0.4], head: [-0.3, -0.35], armR: [1.55, 0.45], foreR: [0.06], armL: [0.2, 0.7], foreL: [1.4], legL: [1.2], shinL: [1.9], legR: [0.2], shinR: [1.7] } },
    { t: 1, pose: { spine: [0.3, 0.1], chest: [0.4, 0.4], head: [-0.3, -0.35], armR: [1.43, 0.44], foreR: [0.16], armL: [0.2, 0.7], foreL: [1.4], legL: [1.2], shinL: [1.9], legR: [0.2], shinR: [1.7] } }] },
  // Low dash, then a straight shoulder and fist.
  'f-rush': { seconds: 0.62, hit: [0.22, 0.72], keys: [
    { t: 0, pose: { hips: [0.1, -0.4], spine: [0.1, -0.3], chest: [0.1, -0.6], armR: [-0.4, 0.4], foreR: [2.2], armL: [1.1, 0.2], foreL: [1.4], legL: [0.9], shinL: [1.3], legR: [-0.1], shinR: [1.1], root: [0, -0.2, -0.05] } },
    { t: 0.24, pose: { hips: [0.5, 0.2], spine: [0.2, 0.15], chest: [0.15, 0.4], head: [-0.6, -0.5], armR: [2.63, 0.59], foreR: [0.02], armL: [-0.5, 0.5], foreL: [0.9], legL: [1.5, 0.05], shinL: [1.25], footL: [0], legR: [-0.75, 0.05], shinR: [0.25], footR: [0.7], root: [0, -0.24, 0.2] } },
    { t: 0.72, pose: { hips: [0.5, 0.2], spine: [0.2, 0.15], chest: [0.15, 0.4], head: [-0.6, -0.5], armR: [2.58, 0.6], foreR: [0.04], armL: [-0.55, 0.5], foreL: [0.9], legL: [1.5, 0.05], shinL: [1.3], footL: [0], legR: [-0.8, 0.05], shinR: [0.25], footR: [0.7], root: [0, -0.25, 0.2] } },
    { t: 1, pose: { ...GUARD, ...STAND, hips: [0, -0.2] } }] },
  'f-rise': { seconds: 0.85, hit: [0.16, 0.46], keys: [
    { t: 0, pose: { ...CROUCH, chest: [0.3, -0.7], armR: [-0.2, 0.3], foreR: [1.7] } },
    { t: 0.12, pose: { ...CROUCH, chest: [0.35, -0.8], armR: [-0.3, 0.3], foreR: [1.6] } },
    { t: 0.28, pose: { hips: [-0.1, 0.25], spine: [-0.12, 0.15], chest: [-0.15, 0.35], head: [-0.4, -0.45], armR: [2.3, 0.4], foreR: [0.25], armL: [-0.2, 0.4], foreL: [1.2], legL: [1.3, 0.05], shinL: [1.8], footL: [0.4], legR: [-0.15, 0.05], shinR: [0.2], footR: [0.9], root: [0, 0, 0.08] } },
    { t: 0.6, pose: { hips: [-0.1, 0.4], spine: [-0.1, 0.15], chest: [-0.12, 0.35], head: [-0.4, -0.55], armR: [2.45, 0.4], foreR: [0.2], armL: [-0.2, 0.4], foreL: [1.2], legL: [1.1, 0.05], shinL: [1.7], footL: [0.4], legR: [-0.1, 0.05], shinR: [0.4], footR: [0.9], root: [0, 0, 0.08] } },
    { t: 1, pose: { ...GUARD, ...STAND, hips: [0, -0.2] } }] },
  'f-bolt': { seconds: 0.7, hit: [0.4, 0.5], keys: [
    { t: 0, pose: { ...STAND, hips: [0, -0.3], chest: [0.05, -0.4], armR: [0.5, 0.3], foreR: [1.8], armL: [0.6, 0.3], foreL: [1.7] } },
    { t: 0.3, pose: { ...STAND, hips: [-0.05, -0.75], spine: [0, -0.3], chest: [0, -0.7], head: [0, 1.0], armR: [-0.15, 0.35], foreR: [1.75], armL: [0.75, -0.5], foreL: [1.6], root: [0, -0.2, -0.1] } },
    { t: 0.44, pose: { hips: [0.2, 0.1], spine: [0.18, 0], chest: [0.16, 0.05], head: [-0.2, 0], armR: [2.1, 0.25], foreR: [0.1], armL: [2.1, 0], foreL: [0.1], legL: [1.0, 0.08], shinL: [1.0], footL: [0], legR: [-0.6, 0.1], shinR: [0.3], footR: [0.6], root: [0, -0.2, 0.14] } },
    { t: 0.68, pose: { hips: [0.2, 0.1], spine: [0.18, 0], chest: [0.14, 0.05], head: [-0.2, 0], armR: [1.98, 0.25], foreR: [0.2], armL: [1.98, 0], foreL: [0.2], legL: [1.0, 0.08], shinL: [1.0], footL: [0], legR: [-0.6, 0.1], shinR: [0.3], footR: [0.6], root: [0, -0.2, 0.13] } },
    { t: 1, pose: { ...GUARD, ...STAND, hips: [0, -0.2] } }] },

  'f-grab': { seconds: 0.44, hit: [0.28, 0.46], keys: [
    { t: 0, pose: { ...GUARD, ...STAND, hips: [0, -0.2] } },
    { t: 0.34, pose: { hips: [0.24, 0], spine: [0.2, 0], chest: [0.16, 0], head: [-0.3, 0], armR: [1.6, 0.18], foreR: [0.35], armL: [1.6, 0.18], foreL: [0.35], legL: [0.95, 0.08], shinL: [0.9], footL: [0], legR: [-0.5, 0.1], shinR: [0.35], footR: [0.5], root: [0, -0.16, 0.14] } },
    { t: 0.55, pose: { hips: [0.24, 0], spine: [0.2, 0], chest: [0.16, 0], head: [-0.3, 0], armR: [1.4, -0.05], foreR: [0.7], armL: [1.4, -0.05], foreL: [0.7], legL: [0.95, 0.08], shinL: [0.9], footL: [0], legR: [-0.5, 0.1], shinR: [0.35], footR: [0.5], root: [0, -0.16, 0.12] } },
    { t: 1, pose: { ...GUARD, ...STAND, hips: [0, -0.2] } }] },
  // Lifts and hurls over the shoulder, half a turn.
  'f-toss': { seconds: 0.72, keys: [
    { t: 0, pose: { ...STAND, hips: [0.2, 0], chest: [0.16, 0], armR: [1.4, 0], foreR: [0.6], armL: [1.4, 0], foreL: [0.6], root: [0, -0.16, 0.1] } },
    { t: 0.32, pose: { ...STAND, hips: [-0.15, 0.5], spine: [-0.15, 0.2], chest: [-0.2, 0.2], head: [-0.1, -0.4], armR: [2.6, 0.1], foreR: [0.6], armL: [2.6, 0.1], foreL: [0.6], root: [0, -0.06, 0] } },
    { t: 0.55, pose: { ...STAND, hips: [0.3, -0.5], spine: [0.35, -0.3], chest: [0.4, -0.3], head: [-0.2, 0.4], armR: [1.2, 0], foreR: [0.1], armL: [1.2, 0], foreL: [0.1], legL: [0.9, 0.08], shinL: [0.9], root: [0, -0.18, 0.1] } },
    { t: 1, pose: { ...GUARD, ...STAND, hips: [0, -0.2] } }] },

  'f-hurt': { seconds: 0.36, keys: [
    { t: 0, pose: { ...STAND, hips: [0, -0.2], chest: [0, -0.2] } },
    { t: 0.22, pose: { ...STAND, hips: [-0.16, -0.1], spine: [-0.22, 0.1], chest: [-0.34, 0.35], head: [-0.55, 0.25], armR: [0.1, 0.9], foreR: [1.1], armL: [0.3, 0.9], foreL: [1.0], legL: [0.62, 0.05], shinL: [0.5], root: [0, -0.1, -0.12] } },
    { t: 0.6, pose: { ...STAND, hips: [-0.1, -0.1], spine: [-0.12, 0.05], chest: [-0.18, 0.2], head: [-0.25, 0.2], armR: [0.3, 0.7], foreR: [1.4], armL: [0.5, 0.7], foreL: [1.3], root: [0, -0.12, -0.08] } },
    { t: 1, pose: { ...GUARD, ...STAND, hips: [0, -0.2] } }] },
  'f-gut': { seconds: 0.42, keys: [
    { t: 0, pose: { ...STAND, hips: [0, -0.2] } },
    { t: 0.22, pose: { ...STAND, hips: [0.3, 0], spine: [0.55, 0], chest: [0.5, 0], head: [0.2, 0], armR: [0.5, 0.1], foreR: [1.7], armL: [0.5, 0.1], foreL: [1.7], legL: [0.7, 0.05], shinL: [0.8], legR: [0.1, 0.1], shinR: [0.9], root: [0, -0.18, -0.12] } },
    { t: 0.6, pose: { ...STAND, hips: [0.25, 0], spine: [0.45, 0], chest: [0.4, 0], head: [0.1, 0], armR: [0.5, 0.1], foreR: [1.7], armL: [0.5, 0.1], foreL: [1.7], legL: [0.7, 0.05], shinL: [0.8], legR: [0.1, 0.1], shinR: [0.9], root: [0, -0.18, -0.1] } },
    { t: 1, pose: { ...GUARD, ...STAND, hips: [0, -0.2] } }] },
  'f-launch': { seconds: 0.5, hold: true, keys: [
    { t: 0, pose: { hips: [-0.3], chest: [-0.3], root: [0, 0, 0] } },
    { t: 0.4, pose: { hips: [-1.15, 0.1], spine: [0.15], chest: [0.3], head: [0.4], armR: [1.5, 0.7], foreR: [0.4], armL: [1.7, 0.6], foreL: [0.3], legL: [1.0, 0.1], shinL: [0.4], legR: [0.7, 0.15], shinR: [0.6], root: [0, -0.1, 0] } },
    { t: 1, pose: { hips: [-1.5, 0.1], spine: [0.1], chest: [0.2], head: [0.3], armR: [2.0, 0.7], foreR: [0.4], armL: [2.2, 0.6], foreL: [0.3], legL: [0.8, 0.1], shinL: [0.6], legR: [0.5, 0.15], shinR: [0.8], root: [0, -0.25, 0] } }] },
  'f-down': { seconds: 0.22, hold: true, keys: [
    { t: 0, pose: { hips: [-1.45, 0.1], chest: [0.15], head: [0.3], armR: [1.4, 1.0], foreR: [0.5], armL: [1.4, 0.9], foreL: [0.5], legL: [1.0, 0.1], shinL: [0.9], legR: [0.7, 0.15], shinR: [0.9], root: [0, -0.86, -0.2] } },
    { t: 1, pose: { hips: [-1.54, 0.1], spine: [0], chest: [0.02], head: [0.05], armR: [0.35, 1.3], foreR: [0.4], armL: [0.4, 1.2], foreL: [0.5], legL: [0.75, 0.15], shinL: [1.35], footL: [0.3], legR: [0.06, 0.15], shinR: [0.12], footR: [0.4], root: [0, -0.9, -0.2] } }] },
  'f-getup': { seconds: 0.46, keys: [
    { t: 0, pose: { hips: [-1.5, 0.1], spine: [0], chest: [0.1], head: [0.2], armR: [0.4, 1.2], foreR: [0.4], armL: [0.4, 1.1], foreL: [0.5], legL: [0.9, 0.15], shinL: [1.5], legR: [0.2, 0.15], shinR: [0.4], root: [0, -0.9, -0.2] } },
    { t: 0.45, pose: { hips: [-0.25, 0], spine: [0.4, 0], chest: [0.35, 0], head: [-0.1, 0], armR: [-0.5, 0.5], foreR: [0.3], armL: [0.9, 0.3], foreL: [1.2], legL: [1.7, 0.1], shinL: [2.0], footL: [0.3], legR: [0.9, 0.2], shinR: [2.2], footR: [0.6], root: [0, -0.6, -0.1] } },
    { t: 1, pose: { ...GUARD, ...STAND, hips: [0, -0.2] } }] },
  'f-win': { seconds: 1.2, loop: true, keys: [{ t: 0, pose: { ...STAND, hips: [0, 0], spine: [-0.05, 0.1], chest: [-0.12, 0.2], head: [-0.1, 0], armR: [2.7, 0.35], foreR: [0.3], armL: [0.2, 0.75], foreL: [1.9, -0.6], root: [0, -0.02, 0], shinL: [0.2], legL: [0.2, 0.1], legR: [-0.1, 0.12], shinR: [0.1] } }, { t: 0.5, pose: { chest: [-0.18, 0.2], armR: [2.85, 0.3], foreR: [0.12], root: [0, 0, 0] } }, { t: 1, pose: { chest: [-0.12, 0.2], armR: [2.7, 0.35], foreR: [0.3], root: [0, -0.02, 0] } }] },
}
