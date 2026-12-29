import { clamp, THREE } from '@ploot/engine'
import { STEP } from './tune.js'

// Two craft against each other: balls along both bodies, tested along the whole step, because two cars that meet head on
// come 3 m closer in one. They push apart softly: a rub at 250 km/h may cost a line, never throw a car.

const V3 = () => new THREE.Vector3(), F = V3(), H = V3(), A = V3(), B = V3(), R = V3(), N = V3(), M = V3(), X = V3(), Y = V3(), T = V3()
/** At most so much speed (a real crash gives more) and turning from one step of contact, so far apart in one step, and not above another in a jump. */
const MOST = 3, TURN = 0.35, APART = 0.05, HIGH = 1.3

/** Moves only the craft that this screen drives; the other one does the same with his. Returns how hard it was in m/s, 0 for no touch. */
export function touch(a, b, moveA, moveB) {
  const ta = a.tune, tb = b.tune; if (!ta.balls || !tb.balls || a === b || !(ta.dials.contact > 0)) return 0
  const p = a.position, o = b.position; if (Math.abs(p.y - o.y) > HIGH) return 0
  const near = ta.balls[0] + tb.balls[0] + ta.ball + tb.ball; if (p.distanceToSquared(o) > (near + 3) * (near + 3)) return 0
  // The way of a as seen from b, in this step.
  R.copy(a.velocity).sub(b.velocity).multiplyScalar(STEP); F.set(0, 0, 1).applyQuaternion(a.q); H.set(0, 0, 1).applyQuaternion(b.q)
  let deep = 0; const wide = ta.ball + tb.ball, l2 = R.lengthSq()
  for (const x of ta.balls) for (const y of tb.balls) {
    A.copy(o).addScaledVector(H, y).sub(p).addScaledVector(F, -x); A.y = 0 // from the ball of a to the one of b, now
    // Closest place of this step: k steps back.
    const k = l2 > 1e-9 ? clamp(-(A.x * R.x + A.z * R.z) / l2, 0, 1) : 0; B.set(A.x + R.x * k, 0, A.z + R.z * k)
    const l = B.length(), over = wide - l
    if (over > deep) { deep = over; if (l > 1e-3) N.copy(B).multiplyScalar(1 / l); else N.set(F.z, 0, -F.x); X.copy(F).multiplyScalar(x).addScaledVector(N, ta.ball); Y.copy(H).multiplyScalar(y).addScaledVector(N, -tb.ball) }
  }
  if (!deep) return 0
  // Somebody who has just been put back is air, until both are clear of each other.
  if (a.ghost > 0 || b.ghost > 0) { if (a.ghost > 0) a.ghost = Math.max(a.ghost, 0.1); if (b.ghost > 0) b.ghost = Math.max(b.ghost, 0.1); return 0 }
  if (!moveA && !moveB) return 0
  const halfA = moveA ? (moveB ? tb.mass / (ta.mass + tb.mass) : 0.8) : 0, halfB = moveB ? (moveA ? ta.mass / (ta.mass + tb.mass) : 0.8) : 0, apart = Math.min(deep * 0.35, APART + deep * 0.12)
  if (moveA) a.position.addScaledVector(N, -apart * halfA)
  if (moveB) b.position.addScaledVector(N, apart * halfB)
  // Speed into each other where they touch, turning included.
  M.set(a.velocity.x - b.velocity.x + a.w.y * X.z - b.w.y * Y.z, 0, a.velocity.z - b.velocity.z - a.w.y * X.x + b.w.y * Y.x)
  const into = M.dot(N); if (into <= 0) return 0
  const armA = X.z * N.x - X.x * N.z, armB = Y.z * N.x - Y.x * N.z, free = (1 / ta.mass + 1 / tb.mass + (armA * armA) / ta.spin[1] + (armB * armB) / tb.spin[1]), most = MOST + 0.6 * Math.max(0, into - 12), j = Math.min((1.1 * into) / free, (most * ta.mass) / 2 / Math.max(halfA, halfB, 0.5))
  // Paint on paint slows a little along the touch.
  T.set(-N.z, 0, N.x); const along = M.dot(T), k = clamp(along * 40, -0.12 * j, 0.12 * j)
  if (moveA) give(a, -1, j * 2 * halfA, k * 2 * halfA, armA, ta)
  if (moveB) give(b, 1, j * 2 * halfB, k * 2 * halfB, armB, tb)
  if (into > 0.4) { T.copy(p).add(X); if (moveA) a.knock(into, -N.x, -N.z, T); if (moveB) b.knock(into, N.x, N.z, T) }
  return into
}
function give(c, sign, j, k, arm, t) {
  const v = c.velocity, rub = (sign * k) / t.mass; v.x += (sign * N.x * j) / t.mass + T.x * rub; v.z += (sign * N.z * j) / t.mass + T.z * rub
  const was = c.w.y; c.w.y = clamp(was + clamp((sign * arm * j) / t.spin[1], -TURN, TURN), Math.min(was, -1), Math.max(was, 1))
}

/** Air behind others: full 6 to 12 m behind, gone at 25 m and beside their track. Sets c.draft. */
export function slipstream(c, others) {
  let best = 0; F.set(0, 0, 1).applyQuaternion(c.q)
  for (const o of others) {
    if (o === c || o.speed < 25) continue
    A.copy(o.position).sub(c.position); const far = A.dot(F), side = Math.abs(A.x * F.z - A.z * F.x); if (far < 5 || far > 25 || Math.abs(A.y) > 3) continue
    best = Math.max(best, clamp((25 - far) / 13) * clamp((far - 5) / 1.5) * clamp((2.2 - side) / 1.2))
  }
  c.draft += (best - c.draft) * 0.08; return c.draft
}
