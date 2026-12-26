import { clamp, damp, TAU, THREE } from '@ploot/engine'

// Moves the joints of the runner. A pose is a list of angles in degrees:
// joint: [forward, turn, out]. Arms and legs: forward swings to the front, out
// lifts sideways. shin and fore: how far the knee or elbow is bent. Spine, chest,
// head: forward leans to the front, out leans to the left.
// Leave a joint out and it goes back to the standing pose.

const RAD = Math.PI / 180
const JOINTS = ['hips', 'spine', 'chest', 'neck', 'head', 'legL', 'shinL', 'footL', 'toeL', 'armL', 'foreL', 'handL', 'legR', 'shinR', 'footR', 'toeR', 'armR', 'foreR', 'handR']
/** Which way a joint turns for a positive angle. */
const SIGN = { leg: -1, shin: 1, foot: -1, toe: -1, arm: -1, fore: -1, hand: -1 }

/** Smooth curve through [time, angle] points that repeats after 1. */
function wheel(points) {
  const n = points.length
  return (t) => {
    t -= Math.floor(t)
    let i = n - 1; for (let k = 0; k < n; k++) if (points[k][0] <= t) i = k; else break
    const at = (k) => { const w = Math.floor(k / n), p = points[((k % n) + n) % n]; return [p[0] + w, p[1]] }
    const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2), u = (t - b[0]) / (c[0] - b[0]), m1 = ((c[1] - a[1]) / (c[0] - a[0])) * (c[0] - b[0]), m2 = ((d[1] - b[1]) / (d[0] - b[0])) * (c[0] - b[0]), u2 = u * u, u3 = u2 * u
    return (2 * u3 - 3 * u2 + 1) * b[1] + (u3 - 2 * u2 + u) * m1 + (-2 * u3 + 3 * u2) * c[1] + (u3 - u2) * m2
  }
}
// One step of a sprint. 0 is the moment the foot lands, it leaves the ground at 0.36.
const THIGH = wheel([[0, 30], [0.12, 12], [0.26, -13], [0.36, -26], [0.46, -20], [0.58, 14], [0.7, 50], [0.8, 60], [0.9, 48]])
const KNEE = wheel([[0, 20], [0.1, 36], [0.24, 28], [0.36, 16], [0.47, 62], [0.59, 112], [0.7, 104], [0.82, 54], [0.92, 22]])
const ANKLE = wheel([[0, 4], [0.12, 15], [0.25, 6], [0.36, -30], [0.48, -34], [0.62, -12], [0.78, 6], [0.9, 8]])
const TOES = wheel([[0, 0], [0.18, 0], [0.3, 24], [0.37, 26], [0.45, 4], [0.7, 0], [0.9, 6]])

/** The run. p goes from 0 to 1 over two steps. effort 0 to 1 opens the stride. */
export function run(p, effort) {
  const pose = {}, open = 0.86 + 0.2 * effort
  for (const [S, q, other] of [['L', p, p + 0.5], ['R', p + 0.5, p]]) {
    const swing = (THIGH(other + 0.03) - 14) * 0.92
    pose[`leg${S}`] = [THIGH(q) * open, 0, 2]; pose[`shin${S}`] = [KNEE(q)]; pose[`foot${S}`] = [ANKLE(q)]; pose[`toe${S}`] = [TOES(q)]
    pose[`arm${S}`] = [swing - 9, swing > 0 ? -swing * 0.35 : -swing * 0.12, 9 + Math.max(0, -swing) * 0.1]; pose[`fore${S}`] = [88 + swing * 0.42]; pose[`hand${S}`] = [6]
  }
  const turn = Math.sin(p * TAU + 0.5)
  pose.hips = [7 + 4 * effort, -turn * 7, Math.cos(p * TAU) * 3]; pose.spine = [5 + 3 * effort, turn * 7, -Math.cos(p * TAU) * 2.4]; pose.chest = [4 + 2 * effort, turn * 9, 0]
  pose.neck = [-6, -turn * 5, 0]; pose.head = [-8 - 5 * effort, -turn * 4, 0]
  return pose
}

/** Still poses. t is the time in the pose in seconds. */
export const POSES = {
  stand: (t) => ({ hips: [0, -9, 2.4], spine: [2 + Math.sin(t * 1.5) * 0.8, 3, -2], chest: [2 + Math.sin(t * 1.5) * 1.2, 5, -1], neck: [4, 6, 0], head: [2, 10 + Math.sin(t * 0.37) * 9, 0], legL: [3, 14, 5], shinL: [3], footL: [0, 0, -5], legR: [9, -10, 8], shinR: [17], footR: [8, 0, -8], armL: [-4, 10, 9], foreL: [18], handL: [4], armR: [20, -30, 14], foreR: [104], handR: [10] }),
  ready: (t) => ({ hips: [24, 0, 0], spine: [14, 0, 0], chest: [8, 0, 0], neck: [-12], head: [-20], legL: [44, 0, 4], shinL: [52], footL: [8], legR: [-6, 0, 4], shinR: [38], footR: [-22], toeR: [24], armR: [38, 0, 10], foreR: [80], armL: [-40, 0, 14], foreL: [70 + Math.sin(t * 3) * 2] }),
  rise: () => ({ hips: [8, 6, 0], spine: [2], chest: [0, -10, 0], head: [-4], legL: [78, 0, 4], shinL: [82], footL: [6], legR: [-30, 0, 4], shinR: [48], footR: [-32], armR: [92, -20, 14], foreR: [56], armL: [-42, 0, 22], foreL: [52] }),
  fall: () => ({ hips: [6, 0, 0], spine: [8], chest: [6], head: [4], legL: [44, 0, 5], shinL: [44], footL: [4], legR: [8, 0, 6], shinR: [32], footR: [-14], armR: [40, 0, 58], foreR: [42], armL: [14, 0, 68], foreL: [38] }),
  slide: () => ({ hips: [-54, -16, 8], spine: [22, 6, 0], chest: [22, 8, 0], neck: [12], head: [10, 4, 0], legL: [66, 10, 6], shinL: [104], footL: [-10], legR: [24, 0, 6], shinR: [9], footR: [18], armL: [-34, 0, 38], foreL: [22], handL: [-30], armR: [52, 0, 24], foreR: [62] }),
  jet: (t) => ({ hips: [30 + Math.sin(t * 2.2) * 3, 0, Math.sin(t * 1.7) * 3], spine: [4], chest: [-4], neck: [-10], head: [-22], legL: [-8 + Math.sin(t * 2.1) * 5, 0, 5], shinL: [34], footL: [-34], legR: [8 + Math.sin(t * 2.6 + 1) * 5, 0, 7], shinR: [52], footR: [-30], armL: [12, 0, 30], foreL: [58], armR: [12, 0, 30], foreR: [58] }),
  climb: (t) => { const k = clamp(t / 0.45); return { hips: [26 - 8 * k], spine: [18], chest: [10], head: [-24], legL: [92 - 40 * k, 0, 12], shinL: [112 - 50 * k], legR: [-6 + 30 * k, 0, 4], shinR: [30 + 30 * k], footR: [-24], armL: [128 - 150 * k, 0, 16], foreL: [64 - 40 * k], armR: [134 - 150 * k, 0, 16], foreR: [58 - 40 * k] } },
  /** Behind the goal of a race: both fists up. */
  cheer: (t) => { const k = Math.abs(Math.sin(t * 4.2)); return { hips: [2, 8, 2], spine: [-3], chest: [-6, 4, 0], head: [-8, 0, 0], legL: [4 + k * 8, 6, 8], shinL: [6 + k * 14], legR: [2 + k * 8, -6, 8], shinR: [8 + k * 14], armL: [158, 0, 24 + k * 6], foreL: [34 - k * 22], armR: [158, 0, 24 + k * 6], foreR: [34 - k * 22] } },
  caught: (t) => ({ hips: [6, 24, 0], spine: [8 + Math.sin(t * 7) * 1.5, 14, 0], chest: [4 + Math.sin(t * 7) * 2, 12, 0], neck: [6, 10, 0], head: [12, 12, 0], legL: [30, 8, 8], shinL: [40], footL: [6], legR: [-6, -6, 8], shinR: [26], footR: [2], armR: [96, 34, 18], foreR: [108], handR: [20], armL: [18, 0, 26], foreL: [34] }),
}

/** Joints added on top while the runner stumbles. k goes from 1 to 0. */
const stumble = (pose, k, t) => {
  const add = (j, x, z = 0) => { const p = pose[j] ??= [0, 0, 0]; pose[j] = [(p[0] ?? 0) + x * k, p[1] ?? 0, (p[2] ?? 0) + z * k] }
  add('hips', 16); add('spine', 20); add('chest', 12); add('head', -26); add('armL', 40 + Math.sin(t * 22) * 40, 46); add('armR', 40 + Math.sin(t * 22 + 2) * 40, 46); add('foreL', -50); add('foreR', -50); add('legL', 10); add('legR', 10); add('shinL', 14); add('shinR', 14)
}

/** Drives a runner built by body.js. */
export class Mover {
  constructor(body) {
    this.body = body; this.now = {}; this.goal = {}; this.phase = 0; this.t = 0; this.name = 'stand'; this.lift = 0; this.trip = 0; this.y = body.home.y; this.lean = 0
    for (const j of JOINTS) this.now[j] = [0, 0, 0]
    this.soles = [['footL', new THREE.Vector3(0, -0.088, -0.09)], ['toeL', new THREE.Vector3(0, -0.028, 0.05)], ['footR', new THREE.Vector3(0, -0.088, -0.09)], ['toeR', new THREE.Vector3(0, -0.028, 0.05)], ['hips', new THREE.Vector3(0, -0.12, -0.13)], ['handL', new THREE.Vector3(0, -0.1, 0)]]
  }
  /** Starts a still pose, or 'run'. */
  go(name) { if (name !== this.name) { this.name = name; this.t = 0 } }
  /** Two steps take this many seconds at a speed. */
  static cycle(speed) { return 0.62 - 0.16 * clamp((speed - 8) / 16) }

  /** dt in seconds. speed in metres per second. effort 0 to 1. rate: how fast poses blend. */
  update(dt, speed = 0, effort = 0.5, rate = 18) {
    this.t += dt
    if (this.name === 'run') this.phase = (this.phase + dt / Mover.cycle(speed)) % 1
    const pose = this.name === 'run' ? run(this.phase, effort) : POSES[this.name](this.t)
    if (this.trip > 0) { this.trip = Math.max(0, this.trip - dt); stumble(pose, Math.min(1, this.trip / 0.3), this.t) }
    const k = 1 - Math.exp(-(this.name === 'run' ? 34 : rate) * dt), { bones } = this.body
    for (const j of JOINTS) {
      const a = this.now[j], g = pose[j], kind = j.replace(/[LR]$/, ''), s = SIGN[kind] ?? 1, side = j.endsWith('R') && SIGN[kind] ? -1 : 1
      for (let i = 0; i < 3; i++) a[i] += ((g?.[i] ?? 0) - a[i]) * k
      bones[j].rotation.set(a[0] * RAD * s, a[1] * RAD * side, a[2] * RAD * side * (SIGN[kind] ? 1 : -1))
    }
    this.stand(dt)
  }

  /** Puts the lowest part of the body on the floor. A sprinter leaves it for a moment between two steps. */
  stand(dt) {
    const { bones, root, home } = this.body, p = this.phase * 2, hop = this.name === 'run' ? Math.max(0, Math.sin(((p % 1) - 0.62) / 0.5 * Math.PI)) * ((p % 1) > 0.62 ? 1 : 0) : 0
    bones.hips.position.set(home.x, 0, home.z); bones.hips.updateWorldMatrix(true, true)
    root.updateWorldMatrix(true, false)
    let low = Infinity
    for (const [name, at] of this.soles) { if (name === 'hips' || name === 'handL') { if (this.name !== 'slide') continue } V.copy(at).applyMatrix4(bones[name].matrixWorld); root.worldToLocal(V); low = Math.min(low, V.y) }
    const want = -low + hop * 0.035
    // A run may not sag between two steps: the hips keep most of their height.
    const y = this.name === 'run' ? Math.max(want, 0.84 + hop * 0.02) : want
    this.y = dt ? damp(this.y, y, this.name === 'run' ? 30 : 22, dt) : y
    bones.hips.position.y = this.y
  }
}
const V = new THREE.Vector3()
