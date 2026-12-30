import { clamp, THREE } from '@ploot/engine'
import { STEP } from './tune.js'

// Two bikes against each other: balls along both, tested along the whole step. They lean on each other and come apart softly:
// elbows at 200 km/h cost a line, never a race. Nobody is thrown off by somebody else, and whoever lies there is air.

const V3 = () => new THREE.Vector3(), F = V3(), H = V3(), A = V3(), B = V3(), R = V3(), N = V3(), X = V3(), T = V3()
/** At most so much speed from one step of contact, so far apart in one step, and not above another in a jump. */
const MOST = 0.9, APART = 0.02, HIGH = 1.3

/** Moves only the craft that this screen rides; the other one does the same with his. Returns how hard it was in m/s, 0 for no touch. */
export function touch(a, b, moveA, moveB) {
  const ta = a.tune, tb = b.tune; if (!ta.body || !tb.body || a === b || !(ta.dials.contact > 0) || a.fall || b.fall) return 0
  const p = a.position, o = b.position; if (Math.abs(p.y - o.y) > HIGH) return 0
  const wide = ta.body.ball + tb.body.ball, near = ta.body.at[0] + tb.body.at[0] + wide; if (p.distanceToSquared(o) > (near + 3) * (near + 3)) return 0
  // The way of a as seen from b, in this step.
  R.copy(a.velocity).sub(b.velocity).multiplyScalar(STEP); F.set(Math.sin(a.yaw), 0, Math.cos(a.yaw)); H.set(Math.sin(b.yaw), 0, Math.cos(b.yaw))
  let deep = 0; const l2 = R.lengthSq()
  for (const x of ta.body.at) for (const y of tb.body.at) {
    A.copy(o).addScaledVector(H, y).sub(p).addScaledVector(F, -x); A.y = 0 // from the ball of a to the one of b, now
    // Closest place of this step: k steps back.
    const k = l2 > 1e-9 ? clamp(-(A.x * R.x + A.z * R.z) / l2, 0, 1) : 0; B.set(A.x + R.x * k, 0, A.z + R.z * k)
    const l = B.length(), over = wide - l
    if (over > deep) { deep = over; if (l > 1e-3) N.copy(B).multiplyScalar(1 / l); else N.set(F.z, 0, -F.x); X.copy(F).multiplyScalar(x).addScaledVector(N, ta.body.ball) }
  }
  if (!deep) return 0
  // Somebody who has just been put back is air, until both are clear of each other.
  if (a.ghost > 0 || b.ghost > 0) { if (a.ghost > 0) a.ghost = Math.max(a.ghost, 0.1); if (b.ghost > 0) b.ghost = Math.max(b.ghost, 0.1); return 0 }
  if (!moveA && !moveB) return 0
  const halfA = moveA ? (moveB ? 0.5 : 0.8) : 0, halfB = moveB ? (moveA ? 0.5 : 0.8) : 0, apart = Math.min(deep * 0.3, APART + deep * 0.08)
  if (moveA) p.addScaledVector(N, -apart * halfA)
  if (moveB) o.addScaledVector(N, apart * halfB)
  const into = (a.velocity.x - b.velocity.x) * N.x + (a.velocity.z - b.velocity.z) * N.z; if (into <= 0) return 0
  // From behind it is the brake that both feel, from beside a shoulder. More only when it was a real crash.
  const j = Math.min(1.05 * into, MOST + 0.5 * Math.max(0, into - 5))
  if (moveA) { a.velocity.x -= N.x * j * halfA; a.velocity.z -= N.z * j * halfA }
  if (moveB) { b.velocity.x += N.x * j * halfB; b.velocity.z += N.z * j * halfB }
  if (into > 0.4) { T.copy(p).add(X); T.y += 0.6; if (moveA) a.knock(into, -N.x, -N.z, T); if (moveB) b.knock(into, N.x, N.z, T) }
  return into
}

/** Air behind others: full 4 to 12 m behind, gone at 28 m and beside their track. Sets c.draft. */
export function slipstream(c, others) {
  let best = 0; F.set(0, 0, 1).applyQuaternion(c.q)
  for (const o of others) {
    if (o === c || o.speed < 25 || o.fall) continue
    A.copy(o.position).sub(c.position); const far = A.dot(F), side = Math.abs(A.x * F.z - A.z * F.x); if (far < 2 || far > 28 || Math.abs(A.y) > 3) continue
    best = Math.max(best, clamp((28 - far) / 16) * clamp((far - 2) / 1.5) * clamp((1.5 - side) / 0.9))
  }
  c.draft += (best - c.draft) * 0.08; return c.draft
}
