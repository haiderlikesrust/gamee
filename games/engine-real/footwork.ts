import * as THREE from 'three'
import { clamp, lerp, smooth } from '../engine/math'
import { Motion, type Intent } from './motion'

// What a footballer does besides running: kick, head, tackle, slide, fall, dive and
// cheer. Running goes on underneath. A move bends hips, chest and head, takes the
// feet and hands it needs, and the leg that kicks reaches for the real ball, so
// boot and ball meet wherever the ball is. Only looks: nothing of a game may
// depend on it.

export type Move = 'pass' | 'shot' | 'chip' | 'volley' | 'header' | 'touch' | 'trap' | 'tackle' | 'slide' | 'trip' | 'knock' | 'dive' | 'catch' | 'throw' | 'roll' | 'wide' | 'fists' | 'sky' | 'knees' | 'sad' | 'plead' | 'point'
export interface MoveOptions {
  /** Where the ball is in the world. The boot, head or gloves go for it until they have met it. */ ball?: THREE.Vector3
  /** Seconds until boot and ball meet. */ hit?: number
  /** Seconds the whole move takes. */ seconds?: number
  /** Dives and slides: 1 to his left, -1 to his right. */ side?: number
  /** Dives: how high the ball is, metres. */ high?: number
  /** 0 a soft tap, 1 with everything. */ power?: number
}
type P3 = readonly [number, number, number]
/** Times are shares of the move, with the hit at 0.4. Feet: x, y, z of the ankle, how far the heel is up, how far the toes point out. Hands: seen from the chest. */
interface Pose { t: number; hips?: P3; tilt?: P3; chest?: P3; head?: P3; R?: readonly number[]; L?: readonly number[]; r?: P3; l?: P3 }
interface Plan { hit: number; seconds: number; poses: readonly Pose[]; /** The whole body leaves the ground: feet are seen from the hips. */ whole?: boolean; /** Where boot and ball meet in the plan. */ ball?: P3; by?: 'foot' | 'hands' | 'head'; /** Runs on underneath, only the arms and the chest join in. */ over?: boolean }

const PLANS: Record<Move, Plan> = {
  pass: { hit: 0.12, seconds: 0.44, by: 'foot', ball: [-0.05, 0.13, 0.42], poses: [
    { t: 0.16, hips: [0.02, -0.02, 0], tilt: [0.04, -0.2, 0.03], chest: [0.06, 0.12, 0], head: [0.4, 0, 0], R: [-0.15, 0.3, -0.26, 0.6, 0.5], l: [0.42, -0.12, 0.2], r: [-0.4, -0.2, -0.12] },
    { t: 0.4, hips: [0.03, -0.03, 0.03], tilt: [-0.02, 0.1, 0.05], chest: [0.12, -0.1, 0], head: [0.45, 0, 0], R: [-0.06, 0.13, 0.27, -0.05, 1.15], l: [0.4, -0.16, -0.05], r: [-0.42, -0.14, 0.08] },
    { t: 0.62, hips: [0.02, -0.01, 0.04], tilt: [-0.06, 0.2, 0.04], chest: [0.06, -0.15, 0], head: [0.1, 0, 0], R: [-0.02, 0.27, 0.46, -0.15, 0.9], l: [0.36, -0.2, -0.12], r: [-0.42, -0.12, 0.16] }] },
  shot: { hit: 0.16, seconds: 0.66, by: 'foot', ball: [-0.06, 0.13, 0.44], poses: [
    { t: 0.2, hips: [0.05, -0.03, -0.02], tilt: [-0.08, -0.42, 0.1], chest: [-0.1, 0.32, -0.12], head: [0.45, 0, 0], R: [-0.16, 0.56, -0.5, 1.15, 0.2], l: [0.5, 0.12, 0.16], r: [-0.42, -0.1, -0.26] },
    { t: 0.4, hips: [0.07, -0.05, 0.05], tilt: [-0.12, 0.12, 0.14], chest: [0.16, -0.18, -0.1], head: [0.5, 0, 0], R: [-0.05, 0.16, 0.24, 0.75, 0.12], l: [0.48, 0.02, -0.08], r: [-0.44, -0.02, 0.1] },
    { t: 0.62, hips: [0.05, 0.02, 0.09], tilt: [-0.24, 0.46, 0.12], chest: [0.1, -0.36, -0.08], head: [0.1, -0.1, 0], R: [0.06, 0.78, 0.66, 0.5, 0], l: [0.4, -0.1, -0.24], r: [-0.4, 0.05, 0.3] },
    { t: 0.8, hips: [0.02, 0, 0.05], tilt: [-0.08, 0.22, 0.04], chest: [0.05, -0.15, 0], R: [-0.02, 0.4, 0.4, 0.3, 0], l: [0.38, -0.2, -0.1], r: [-0.38, -0.16, 0.14] }] },
  chip: { hit: 0.18, seconds: 0.7, by: 'foot', ball: [-0.06, 0.13, 0.46], poses: [
    { t: 0.2, hips: [0.06, -0.03, -0.03], tilt: [-0.12, -0.45, 0.14], chest: [-0.12, 0.35, -0.16], head: [0.45, 0, 0], R: [-0.2, 0.5, -0.5, 1.1, 0.35], l: [0.52, 0.2, 0.1], r: [-0.42, -0.12, -0.24] },
    { t: 0.4, hips: [0.09, -0.05, 0.02], tilt: [-0.24, 0.12, 0.2], chest: [-0.06, -0.15, -0.16], head: [0.5, 0, 0], R: [-0.05, 0.12, 0.27, 0.3, 0.45], l: [0.52, 0.12, -0.05], r: [-0.42, -0.1, 0.12] },
    { t: 0.65, hips: [0.07, 0.03, 0.05], tilt: [-0.34, 0.5, 0.16], chest: [-0.08, -0.35, -0.12], head: [-0.15, 0, 0], R: [0.12, 0.95, 0.6, 0.35, 0], l: [0.45, 0.04, -0.2], r: [-0.4, 0.02, 0.26] }] },
  volley: { hit: 0.16, seconds: 0.66, by: 'foot', ball: [-0.1, 0.55, 0.5], poses: [
    { t: 0.2, hips: [0.08, -0.02, -0.02], tilt: [-0.1, -0.4, 0.26], chest: [-0.05, 0.3, -0.3], head: [0.35, 0, 0], R: [-0.3, 0.6, -0.42, 1.2, 0.4], l: [0.52, 0.16, 0.1], r: [-0.42, 0, -0.25] },
    { t: 0.4, hips: [0.12, -0.03, 0.03], tilt: [-0.22, 0.15, 0.4], chest: [0, -0.2, -0.36], head: [0.4, 0, 0], R: [-0.09, 0.58, 0.32, 0.9, 0.1], l: [0.5, 0.1, -0.08], r: [-0.42, 0.05, 0.12] },
    { t: 0.65, hips: [0.08, 0, 0.05], tilt: [-0.25, 0.5, 0.25], chest: [0.05, -0.36, -0.2], head: [0.1, 0, 0], R: [0.12, 0.8, 0.55, 0.6, 0], l: [0.4, -0.05, -0.2], r: [-0.4, 0.04, 0.28] }] },
  header: { hit: 0.2, seconds: 0.62, by: 'head', ball: [0, 1.95, 0.2], whole: true, poses: [
    { t: 0.12, hips: [0, -0.16, -0.03], tilt: [0.12, 0, 0], chest: [0.05, 0, 0], head: [-0.35, 0, 0], R: [-0.11, -0.74, -0.06, 0.4, 0.1], L: [0.11, -0.74, 0.06, 0.2, 0.1], r: [-0.36, -0.2, -0.3], l: [0.36, -0.2, -0.3] },
    { t: 0.3, hips: [0, 0.22, 0], tilt: [-0.16, 0, 0], chest: [-0.42, 0, 0], head: [-0.4, 0, 0], R: [-0.12, -0.7, -0.36, 1.1, 0.1], L: [0.12, -0.76, -0.24, 1, 0.1], r: [-0.46, 0.06, 0.06], l: [0.46, 0.06, 0.06] },
    { t: 0.42, hips: [0, 0.28, 0], tilt: [0.1, 0, 0], chest: [0.42, 0, 0], head: [0.3, 0, 0], R: [-0.12, -0.84, 0.12, 0.7, 0.1], L: [0.12, -0.84, 0.06, 0.7, 0.1], r: [-0.44, -0.05, -0.25], l: [0.44, -0.05, -0.25] },
    { t: 0.62, hips: [0, 0.03, 0], tilt: [0.1, 0, 0], chest: [0.24, 0, 0], head: [0, 0, 0], R: [-0.12, -0.86, 0.02, 0.5, 0.1], L: [0.12, -0.86, 0.04, 0.4, 0.1], r: [-0.42, -0.12, 0], l: [0.42, -0.12, 0] },
    { t: 0.76, hips: [0, -0.14, 0], tilt: [0.18, 0, 0], chest: [0.2, 0, 0], R: [-0.13, -0.72, 0, 0, 0.1], L: [0.13, -0.72, 0.04, 0, 0.1], r: [-0.4, -0.2, 0.1], l: [0.4, -0.2, 0.1] }] },
  touch: { hit: 0.07, seconds: 0.24, by: 'foot', ball: [-0.08, 0.13, 0.4], poses: [{ t: 0.4, chest: [0.05, 0, 0], head: [0.3, 0, 0], R: [-0.09, 0.14, 0.23, 0.35, 0.25] }] },
  trap: { hit: 0.1, seconds: 0.42, by: 'foot', ball: [-0.06, 0.18, 0.44], poses: [
    { t: 0.4, hips: [0.03, -0.03, -0.02], tilt: [-0.02, 0.05, 0.05], chest: [0.1, 0, 0], head: [0.45, 0, 0], R: [-0.07, 0.2, 0.34, -0.3, 0.9], l: [0.46, 0, 0.1], r: [-0.44, -0.04, 0.02] },
    { t: 0.62, hips: [0.02, -0.03, -0.01], chest: [0.1, 0, 0], head: [0.4, 0, 0], R: [-0.08, 0.13, 0.12, 0, 0.6], l: [0.42, -0.1, 0.08], r: [-0.42, -0.1, 0.04] }] },
  tackle: { hit: 0.14, seconds: 0.56, by: 'foot', ball: [-0.02, 0.13, 0.86], poses: [
    { t: 0.4, hips: [0, -0.2, 0.2], tilt: [-0.1, 0.25, 0], chest: [0.24, -0.2, 0], head: [0.2, 0, 0], R: [-0.04, 0.12, 0.7, -0.15, 0.6], l: [0.48, 0.02, 0.12], r: [-0.46, 0, -0.14] },
    { t: 0.62, hips: [0, -0.16, 0.18], tilt: [0, 0.15, 0], chest: [0.24, -0.1, 0], R: [-0.05, 0.1, 0.6, 0, 0.3], l: [0.42, -0.08, 0.1], r: [-0.42, -0.08, -0.05] }] },
  slide: { hit: 0.2, seconds: 1.15, by: 'foot', ball: [-0.05, 0.13, 1.2], whole: true, poses: [
    { t: 0.1, hips: [0, -0.32, 0.05], tilt: [-0.35, 0, 0.1], chest: [0.1, 0, 0], head: [0.2, 0, 0], R: [-0.08, -0.55, 0.42, 0, 0], L: [0.12, -0.5, -0.1, 0.6, 0], l: [0.5, -0.1, -0.05], r: [-0.46, 0.1, 0.1] },
    { t: 0.26, hips: [0, -0.76, 0.12], tilt: [-0.95, 0.15, 0.22], chest: [0.32, -0.1, 0], head: [0.5, 0, 0], R: [-0.08, -0.84, -0.02, -0.25, 0], L: [0.24, -0.42, 0.22, 0.7, 0.9], l: [0.42, -0.36, -0.22], r: [-0.5, 0.14, 0.1] },
    { t: 0.55, hips: [0, -0.78, 0.12], tilt: [-0.9, 0.15, 0.22], chest: [0.36, -0.1, 0], head: [0.45, 0, 0], R: [-0.08, -0.83, -0.02, -0.2, 0], L: [0.26, -0.4, 0.2, 0.7, 0.9], l: [0.42, -0.36, -0.22], r: [-0.46, 0.06, 0.16] },
    { t: 0.76, hips: [0.02, -0.46, 0.2], tilt: [0.15, 0, 0.1], chest: [0.4, 0, 0], head: [-0.1, 0, 0], R: [-0.1, -0.4, 0.26, 0, 0], L: [0.12, -0.36, -0.42, 1.2, 0], l: [0.34, -0.4, 0.2], r: [-0.4, -0.1, 0.25] }] },
  trip: { hit: 0.16, seconds: 1.5, whole: true, poses: [
    { t: 0.08, hips: [0, -0.08, 0.1], tilt: [0.35, 0.1, 0.08], chest: [0.3, 0, 0], head: [-0.2, 0, 0], R: [-0.1, -0.74, -0.46, 1.2, 0], L: [0.1, -0.8, 0.08, 0.6, 0], l: [0.36, 0.16, 0.36], r: [-0.4, 0.1, 0.3] },
    { t: 0.22, hips: [0, -0.62, 0.3], tilt: [1.15, 0.1, 0.1], chest: [0.2, 0, 0], head: [-0.6, 0, 0], R: [-0.12, -0.78, -0.3, 1.2, 0], L: [0.12, -0.84, -0.06, 1.1, 0], l: [0.26, 0.3, 0.3], r: [-0.28, 0.32, 0.28] },
    { t: 0.32, hips: [0, -0.82, 0.34], tilt: [1.5, 0.2, 0.25], chest: [0, 0, 0.1], head: [-0.4, 0.3, 0], R: [-0.14, -0.8, -0.16, 1.2, 0.2], L: [0.14, -0.84, 0, 1.2, 0.2], l: [0.36, 0.3, 0.12], r: [-0.34, 0.22, 0.18] },
    { t: 0.6, hips: [0, -0.82, 0.34], tilt: [1.45, 0.3, 0.3], chest: [-0.05, 0, 0.1], head: [-0.3, 0.3, 0], R: [-0.16, -0.62, -0.1, 1.2, 0.2], L: [0.14, -0.83, 0, 1.2, 0.2], l: [0.32, 0.16, 0.24], r: [-0.32, 0.16, 0.26] },
    { t: 0.78, hips: [0, -0.5, 0.22], tilt: [0.62, 0, 0.06], chest: [0.35, 0, 0], head: [-0.4, 0, 0], R: [-0.12, -0.46, 0.24, 0.1, 0], L: [0.12, -0.46, -0.3, 1.2, 0], l: [0.3, -0.36, 0.3], r: [-0.34, -0.3, 0.3] }] },
  // Knocked over backwards onto the seat.
  knock: { hit: 0.16, seconds: 1.5, whole: true, poses: [
    { t: 0.1, hips: [0, -0.2, -0.1], tilt: [-0.4, 0, 0.1], chest: [0.4, 0, 0], head: [0.4, 0, 0], R: [-0.12, -0.6, 0.45, -0.2, 0], L: [0.12, -0.72, 0.2, 0, 0], l: [0.5, 0.1, 0.2], r: [-0.5, 0.1, 0.2] },
    { t: 0.28, hips: [0, -0.8, -0.2], tilt: [-0.95, 0, 0.1], chest: [0.35, 0, 0], head: [0.5, 0, 0], R: [-0.14, -0.6, 0.45, 0, 0.2], L: [0.14, -0.72, 0.3, 0, 0.2], l: [0.42, -0.2, -0.3], r: [-0.42, -0.2, -0.3] },
    { t: 0.6, hips: [0, -0.8, -0.2], tilt: [-0.7, 0, 0.05], chest: [0.4, 0, 0], head: [0.3, 0, 0], R: [-0.16, -0.5, 0.52, 0, 0.2], L: [0.16, -0.66, 0.36, 0, 0.2], l: [0.4, -0.3, -0.26], r: [-0.2, -0.26, 0.4] },
    { t: 0.8, hips: [0, -0.44, 0.05], tilt: [0.35, 0, 0.08], chest: [0.35, 0, 0], head: [-0.2, 0, 0], R: [-0.12, -0.48, 0.14, 0, 0], L: [0.12, -0.46, -0.2, 0.8, 0], l: [0.34, -0.36, 0.15], r: [-0.3, -0.24, 0.34] }] },
  // Written to his left. high lifts the flight.
  dive: { hit: 0.34, seconds: 1.35, by: 'hands', whole: true, poses: [
    { t: 0.1, hips: [0.12, -0.26, 0.02], tilt: [0.12, 0, -0.35], chest: [0.16, 0, -0.2], head: [0, 0, 0], R: [-0.36, -0.68, 0, 0.5, 0.2], L: [0.2, -0.58, 0.05, 0.1, 0.3], l: [0.36, 0.22, 0.32], r: [-0.14, 0.12, 0.42] },
    { t: 0.26, hips: [0.1, 0, 0], tilt: [0.04, 0, -1.25], chest: [0.02, 0, -0.2], head: [0, 0.2, 0.2], R: [-0.16, -0.86, -0.12, 1.2, 0], L: [0.14, -0.62, 0.22, 0.9, 0.2], l: [0.17, 0.82, 0.12], r: [-0.05, 0.84, 0.15] },
    { t: 0.4, hips: [0, -0.4, 0], tilt: [0, 0, -1.5], chest: [0, 0, -0.1], head: [0, 0.2, 0.2], R: [-0.14, -0.86, -0.1, 1.2, 0], L: [0.14, -0.78, 0.1, 1, 0.2], l: [0.16, 0.82, 0.12], r: [-0.06, 0.84, 0.14] },
    { t: 0.66, hips: [0, -0.8, 0], tilt: [0.2, 0.2, -1.5], chest: [0.25, 0, 0], head: [0.2, 0.2, 0.1], R: [-0.1, -0.62, 0.3, 0.6, 0], L: [0.14, -0.6, 0.36, 0.5, 0.2], l: [0.16, 0.16, 0.36], r: [-0.08, 0.16, 0.38] },
    { t: 0.84, hips: [0, -0.46, 0.02], tilt: [0.4, 0, -0.35], chest: [0.35, 0, 0], head: [-0.3, 0, 0], R: [-0.12, -0.46, 0.2, 0, 0], L: [0.16, -0.46, -0.1, 0.8, 0], l: [0.2, -0.02, 0.38], r: [-0.12, 0, 0.4] }] },
  catch: { hit: 0.14, seconds: 0.5, by: 'hands', poses: [{ t: 0.4, hips: [0, -0.06, 0], chest: [0.16, 0, 0], l: [0.12, 0.05, 0.46], r: [-0.12, 0.05, 0.46] }, { t: 0.7, chest: [0.12, 0, 0], l: [0.13, -0.06, 0.32], r: [-0.13, -0.06, 0.32] }] },
  throw: { hit: 0.3, seconds: 0.9, poses: [
    { t: 0.2, hips: [0, -0.02, -0.06], tilt: [-0.08, -0.4, 0], chest: [-0.1, -0.7, 0.06], head: [0, 0.6, 0], R: [-0.18, 0.1, -0.3, 0.3, 0.5], l: [0.3, 0.2, 0.42], r: [-0.48, 0.34, -0.34] },
    { t: 0.4, hips: [0, -0.05, 0.1], tilt: [0.08, 0.1, 0], chest: [0.24, 0.35, -0.12], head: [0, -0.3, 0], R: [-0.14, 0.16, -0.36, 0.9, 0.2], l: [0.36, -0.12, 0.1], r: [-0.24, 0.56, 0.3] },
    { t: 0.62, hips: [0, -0.04, 0.1], tilt: [0.1, 0.25, 0], chest: [0.34, 0.5, -0.06], head: [-0.2, -0.4, 0], R: [-0.1, 0.12, 0.2, 0.2, 0.1], l: [0.4, -0.2, -0.1], r: [0.02, 0.05, 0.5] }] },
  roll: { hit: 0.3, seconds: 0.9, poses: [
    { t: 0.2, hips: [0, -0.2, -0.02], tilt: [0.2, -0.3, 0], chest: [0.4, -0.3, 0], L: [0.12, 0.09, 0.36, 0, 0.1], R: [-0.14, 0.16, -0.4, 0.9, 0.1], l: [0.3, 0, 0.36], r: [-0.4, -0.3, -0.4] },
    { t: 0.4, hips: [0, -0.34, 0.06], tilt: [0.3, 0.1, 0], chest: [0.6, 0.15, 0], L: [0.12, 0.09, 0.4, 0, 0.1], R: [-0.14, 0.17, -0.42, 1, 0.1], l: [0.4, -0.02, 0.1], r: [-0.16, -0.42, 0.44] }] },
  // Cheers and grief. They repeat until something else begins.
  wide: { hit: 1, seconds: 3.4, over: true, poses: [{ t: 0.15, chest: [-0.1, 0, 0.12], head: [-0.2, 0, 0], l: [0.62, 0.2, 0.02], r: [-0.62, 0.2, 0.02] }, { t: 0.5, chest: [-0.1, 0, -0.12], head: [-0.2, 0.2, 0], l: [0.6, 0.34, 0.02], r: [-0.62, 0.1, 0.02] }, { t: 0.8, chest: [-0.1, 0, 0.12], head: [-0.2, -0.2, 0], l: [0.62, 0.12, 0.02], r: [-0.6, 0.34, 0.02] }] },
  fists: { hit: 0.5, seconds: 1.5, over: true, poses: [{ t: 0.15, hips: [0, -0.08, 0], chest: [-0.05, 0.1, 0], head: [-0.1, 0, 0], l: [0.3, 0.02, 0.24], r: [-0.3, 0.52, 0.16] }, { t: 0.4, hips: [0, -0.16, 0], chest: [0.26, 0.2, 0], head: [-0.2, 0, 0], l: [0.34, -0.1, 0.2], r: [-0.24, -0.02, 0.3] }, { t: 0.65, hips: [0, -0.02, 0], chest: [-0.1, 0, 0], head: [-0.3, 0, 0], l: [0.3, 0.02, 0.24], r: [-0.28, 0.56, 0.14] }, { t: 0.85, hips: [0, -0.1, 0], chest: [0.16, 0.1, 0], l: [0.32, -0.06, 0.2], r: [-0.26, 0.1, 0.28] }] },
  sky: { hit: 0.6, seconds: 2.2, over: true, poses: [{ t: 0.2, chest: [-0.22, 0, 0], head: [-0.35, 0, 0], l: [0.32, 0.62, 0.05], r: [-0.32, 0.62, 0.05] }, { t: 0.5, hips: [0, 0.03, 0], chest: [-0.16, 0, 0], head: [-0.35, 0, 0], l: [0.24, 0.66, 0.12], r: [-0.24, 0.66, 0.12] }, { t: 0.8, chest: [-0.22, 0, 0], head: [-0.35, 0, 0], l: [0.36, 0.6, 0.04], r: [-0.36, 0.6, 0.04] }] },
  knees: { hit: 0.4, seconds: 2.4, whole: true, poses: [
    { t: 0.1, hips: [0, -0.3, 0.1], tilt: [-0.15, 0, 0], chest: [0, 0, 0], R: [-0.14, -0.5, -0.3, 1.2, 0], L: [0.14, -0.5, -0.3, 1.2, 0], l: [0.5, 0, 0.1], r: [-0.5, 0, 0.1] },
    { t: 0.2, hips: [0, -0.52, 0.1], tilt: [-0.28, 0, 0], chest: [-0.12, 0, 0], head: [-0.3, 0, 0], R: [-0.16, -0.26, -0.52, 1.2, 0], L: [0.16, -0.26, -0.52, 1.2, 0], l: [0.52, 0.36, 0.1], r: [-0.52, 0.36, 0.1] },
    { t: 0.7, hips: [0, -0.52, 0.1], tilt: [-0.22, 0, 0], chest: [-0.1, 0, 0], head: [-0.35, 0, 0], R: [-0.16, -0.26, -0.52, 1.2, 0], L: [0.16, -0.26, -0.52, 1.2, 0], l: [0.36, 0.58, 0.1], r: [-0.36, 0.58, 0.1] },
    { t: 0.86, hips: [0, -0.36, 0.1], tilt: [0.2, 0, 0], chest: [0.1, 0, 0], R: [-0.12, -0.52, 0.2, 0, 0], L: [0.12, -0.42, -0.4, 1.2, 0], l: [0.4, -0.1, 0.1], r: [-0.4, -0.1, 0.1] }] },
  sad: { hit: 0.5, seconds: 2.6, over: true, poses: [{ t: 0.18, hips: [0, -0.02, 0], chest: [0.1, 0, 0], head: [0.42, 0, 0], l: [0.15, 0.52, 0.04], r: [-0.15, 0.52, 0.04] }, { t: 0.75, hips: [0, -0.03, 0], chest: [0.18, 0, 0], head: [0.5, 0.15, 0], l: [0.14, 0.5, 0.06], r: [-0.14, 0.5, 0.06] }] },
  plead: { hit: 0.5, seconds: 1.6, over: true, poses: [{ t: 0.25, chest: [-0.05, 0.1, 0], head: [-0.1, 0.2, 0], l: [0.46, -0.02, 0.32], r: [-0.46, -0.02, 0.32] }, { t: 0.7, chest: [0, -0.1, 0], head: [0.05, -0.2, 0], l: [0.48, -0.06, 0.3], r: [-0.48, -0.06, 0.3] }] },
  point: { hit: 0.5, seconds: 1.3, over: true, poses: [{ t: 0.25, head: [0, -0.2, 0], r: [-0.3, 0.26, 0.5] }, { t: 0.7, head: [0, -0.2, 0], r: [-0.32, 0.22, 0.5] }] },
}
export const MOVES = Object.keys(PLANS) as Move[]

/** A smooth way through the points of one channel. */
interface Track { t: number[]; v: number[][] }
const CHANNELS = ['hips', 'tilt', 'chest', 'head', 'R', 'L', 'r', 'l'] as const
type Channel = (typeof CHANNELS)[number]
const tracks = new Map<Move, Partial<Record<Channel, Track>>>()
function tracksOf(name: Move) {
  let k = tracks.get(name)
  if (!k) { k = {}; for (const c of CHANNELS) { const p = PLANS[name].poses.filter((q) => q[c]); if (p.length) k[c] = { t: p.map((q) => q.t), v: p.map((q) => [...q[c]!]) } } tracks.set(name, k) }
  return k
}
const OUT = [0, 0, 0, 0, 0]
function sample(k: Track, u: number) {
  const n = k.t.length
  let i = 0; while (i < n - 2 && u > k.t[i + 1]!) i++
  if (n === 1) { for (let c = 0; c < 5; c++) OUT[c] = k.v[0]![c] ?? 0; return OUT }
  const w = k.t[i + 1]! - k.t[i]!, s = clamp((u - k.t[i]!) / w), s2 = s * s, s3 = s2 * s
  for (let c = 0; c < 5; c++) {
    const p = (j: number) => k.v[clamp(j, 0, n - 1)]![c] ?? 0, T = (j: number) => k.t[clamp(j, 0, n - 1)]!, slope = (j: number) => (j <= 0 || j >= n - 1 ? 0 : (p(j + 1) - p(j - 1)) / (T(j + 1) - T(j - 1))) * w
    OUT[c] = p(i) * (2 * s3 - 3 * s2 + 1) + slope(i) * (s3 - 2 * s2 + s) + p(i + 1) * (3 * s2 - 2 * s3) + slope(i + 1) * (s3 - s2)
  }
  return OUT
}

const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion(), E = new THREE.Euler()
const A = V(), B = V(), P = V(), D = V(), q1 = Q(), q2 = Q()
const turned = (q: THREE.Quaternion, x: number, y: number, z: number) => q.setFromEuler(E.set(x, y, z, 'YXZ'))
const ARMS = [['armL', 'foreL', 'handL'], ['armR', 'foreR', 'handR']] as const

export class Footwork extends Motion {
  /** What he is doing, or null when he only runs. */
  move: Move | null = null
  /** Seconds since it began. */ t = 0
  /** Which foot kicks: 1 the left one. */ left = false
  /** 0 to 1: knees bent, hands ready. A keeper who waits for a shot, or somebody who marks. */ ready = 0
  /** Carries the ball in both hands. */ holding = false
  private o: MoveOptions = {}; private total = 1; private hitAt = 0.1; private shift = 0
  private w = 0; private u = 0; private set = 0; private carried = 0
  private readonly off = V()

  /** Begins a move. A kick takes the foot that suits the step he is in. */
  begin(name: Move, o: MoveOptions = {}, at?: { x: number; z: number }) {
    const p = PLANS[name]
    this.move = name; this.o = o; this.t = 0; this.hitAt = o.hit ?? p.hit; this.total = Math.max(o.seconds ?? p.seconds, this.hitAt + 0.12); this.shift = 0; this.off.set(0, 0, 0)
    this.left = o.side ? (name === 'dive' || name === 'slide' || name === 'trip' || name === 'knock' ? o.side < 0 : false) : false
    if (p.by === 'foot' && name !== 'slide') {
      // On the run the leg that swings forward just now can take the ball. Standing it is the one nearer to it.
      const side = at ? at.x : 0
      if (!this.moving) this.left = side > 0.02 || (Math.abs(side) <= 0.02 && this.phase > 0.5)
      else {
        const need = (i: number) => { const now = (((this.phase + i * 0.5) % 1) + 1) % 1; let d = 0.78 - now; d -= Math.round(d); return d }, ahead = this.hitAt / 0.55, L = need(0) - ahead, R = need(1) - ahead, fit = (d: number, q: number) => Math.abs(d - Math.round(d)) - q * side * 0.6
        this.left = fit(L, 1) < fit(R, -1); const d = this.left ? L : R; this.shift = clamp(d - Math.round(d), -0.3, 0.3)
      }
    }
  }
  /** Ends what he does. */
  rest() { this.move = null; this.w = 0 }
  /** Seconds the move takes. */
  get lasts() { return this.total }
  /** True while he is on the ground or in the air, and cannot run. */
  get busy() { return this.move !== null && !!PLANS[this.move].whole }

  /** One channel of the move at this moment, mirrored when the other side does it. */
  private at(c: Channel) { const m = this.move; if (!m) return null; const k = tracksOf(m), n: Channel = this.left ? (c === 'R' ? 'L' : c === 'L' ? 'R' : c === 'r' ? 'l' : c === 'l' ? 'r' : c) : c, tr = k[n]; return tr ? sample(tr, this.u) : null }

  protected override bend(dt: number, o: Intent) {
    const m = this.move ? PLANS[this.move] : null, q = this.left ? -1 : 1
    this.set += (this.ready - this.set) * (1 - Math.exp(-9 * dt)); this.carried += ((this.holding ? 1 : 0) - this.carried) * (1 - Math.exp(-14 * dt))
    if (this.set > 0.01 && !(m && m.whole)) { this.pelvis.y -= 0.13 * this.set; this.pelvis.z -= 0.05 * this.set; this.Qp.multiply(turned(q1, 0.2 * this.set, 0, 0)); this.Qc.multiply(turned(q1, 0.3 * this.set, 0, 0)); this.Qh.multiply(turned(q1, -0.16 * this.set, 0, 0)) }
    if (!m) { this.w = 0; return }
    this.t += dt
    if (this.t >= this.total) { this.rest(); return }
    const h = this.hitAt, t = this.t
    if (t <= h && this.shift) { const d = (this.shift * dt) / h; this.phase = (((this.phase + d) % 1) + 1) % 1 }
    this.u = m.over ? t / this.total : t < h ? (t / h) * 0.4 : 0.4 + ((t - h) / (this.total - h)) * 0.6
    const w = this.w = smooth(this.u / (m.whole ? 0.1 : 0.16)) * smooth((1 - this.u) / (m.whole ? 0.16 : 0.24)), soft = this.move === 'pass' || this.move === 'touch' ? 1 : lerp(0.75, 1.05, this.o.power ?? 1)
    // How far the ball is from where the plan has it.
    if (m.ball && this.o.ball && t <= h + 0.02) {
      const s = Math.sin(o.yaw), c = Math.cos(o.yaw), k = this.scale, dx = this.o.ball.x * k - o.x, dz = this.o.ball.z * k - o.z
      A.set(dx * c - dz * s, this.o.ball.y * k - o.y, dx * s + dz * c); this.off.set(A.x - q * m.ball[0], A.y - m.ball[1], A.z - m.ball[2])
      const far = this.off.length(), most = m.by === 'hands' ? 9 : m.by === 'head' ? 0.35 : 0.46; if (far > most) this.off.multiplyScalar(most / far)
    }
    let k = this.at('hips'); if (k) { this.pelvis.x += k[0]! * q * w; this.pelvis.z += k[2]! * w; const up = m.whole ? this.f.stand.hips[1] : this.pelvis.y; this.pelvis.y = lerp(this.pelvis.y, up + k[1]!, w) }
    if (this.move === 'dive') { const fly = smooth(this.u / 0.2) * (1 - smooth((this.u - 0.36) / 0.16)); this.pelvis.y += clamp((this.o.high ?? 0.6) - 0.75, -0.42, 0.75) * fly * w; this.pelvis.y = Math.max(0.17, this.pelvis.y) }
    if (m.by === 'head') this.pelvis.y += clamp(this.off.y, -0.3, 0.4) * smooth(this.u / 0.3) * (1 - smooth((this.u - 0.5) / 0.25)) * w
    if (m.whole) { this.pelvis.y = Math.max(0.15, this.pelvis.y); this.Qp.slerp(q2.identity(), w); this.Qc.slerp(q2, w); this.Qh.slerp(q2, w) }
    k = this.at('tilt'); if (k) { turned(q1, k[0]! * w * soft, k[1]! * q * w * soft, k[2]! * q * w); this.Qp.multiply(q1); this.Qc.multiply(q1); if (m.whole) this.Qh.multiply(q1); else this.Qh.multiply(turned(q1, k[0]! * w * 0.4, 0, 0)) }
    k = this.at('chest'); if (k) { turned(q1, k[0]! * w, k[1]! * q * w * soft, k[2]! * q * w); this.Qc.multiply(q1); if (m.whole) this.Qh.multiply(q1) }
    k = this.at('head'); if (k) { this.Qh.multiply(turned(q1, k[0]! * w, k[1]! * q * w, k[2]! * q * w)) }
  }
  /** One divided by the size of the body. */
  scale = 1

  protected override reach(i: number, at: THREE.Vector3, turn: THREE.Quaternion) {
    const m = this.move ? PLANS[this.move] : null, s = i ? -1 : 1
    if (this.set > 0.01 && !this.moving && !m?.whole) at.x += s * 0.1 * this.set
    if (!m || !this.w) return
    const k = this.at(i ? 'R' : 'L'); if (!k) return
    const q = this.left ? -1 : 1, kicks = m.by === 'foot' && (i === 1) !== this.left
    P.set(k[0]! * q, k[1]!, k[2]!)
    turned(q1, k[3]!, s * k[4]!, 0)
    if (m.whole) { P.applyQuaternion(this.Qp).add(this.pelvis); P.y = Math.max(P.y, 0.085); q1.premultiply(this.Qp) }
    if (kicks) { const near = this.t < this.hitAt ? smooth(this.t / this.hitAt) : 1 - smooth((this.t - this.hitAt) / 0.13); P.addScaledVector(this.off, near); P.y = Math.max(P.y, 0.09) }
    const w = kicks ? smooth(this.w * 1.6) : this.w
    at.lerp(P, w); turn.slerp(q1, w)
  }

  protected override hands(_dt: number, o: Intent) {
    const m = this.move ? PLANS[this.move] : null, b = this.b
    for (let i = 0; i < 2; i++) {
      const S = i ? 'R' : 'L', s = i ? -1 : 1, k = m && this.w ? this.at(i ? 'r' : 'l') : null
      let w = k ? this.w : 0
      if (k) P.set(k[0]! * (this.left ? -1 : 1), k[1]!, k[2]!)
      else if (this.carried > 0.02 && !m?.whole) { P.set(s * 0.115, -0.05, 0.33); w = this.carried } else if (this.set > 0.02) { P.set(s * 0.3, -0.1, 0.36); w = this.set * 0.9 } else continue
      P.applyQuaternion(this.Qc).add(this.chest)
      if (m?.by === 'hands' && this.o.ball && k) {
        // Gloves to the ball, one on each side of it, from the moment he sees it coming until he has it.
        const y = o.yaw, sn = Math.sin(y), cs = Math.cos(y), z = this.scale, dx = this.o.ball.x * z - o.x, dz = this.o.ball.z * z - o.z
        D.set(dx * cs - dz * sn, this.o.ball.y * z - o.y, dx * sn + dz * cs); B.set(s * 0.1, 0, -0.03).applyQuaternion(this.Qc); D.add(B)
        const near = smooth(this.t / this.hitAt) * (this.holding ? 1 : 1 - smooth((this.t - this.hitAt) / 0.16)), far = D.distanceTo(P)
        if (far < 1.1) P.lerp(D, near * (1 - smooth((far - 0.7) / 0.4)))
      }
      const [a, f, h] = ARMS[i]!, was = [q1.copy(b[a]!.quaternion).clone(), b[f]!.quaternion.clone(), b[h]!.quaternion.clone()]
      const lying = m?.whole && (this.move === 'slide' || this.move === 'knock')
      A.set(s * 0.75, lying ? 0.2 : -0.75, lying ? -0.9 : -0.35).applyQuaternion(this.Qc); this.arm(S, P, null, A)
      if (w < 1) { b[a]!.quaternion.slerp(was[0]!, 1 - w); b[f]!.quaternion.slerp(was[1]!, 1 - w); b[h]!.quaternion.slerp(was[2]!, 1 - w) }
    }
  }
}
