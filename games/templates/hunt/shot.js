import { newBody, shortBody, THREE, WILD_KINDS } from '@ploot/engine'
import { KIND, RIFLE } from './tune.js'

// The bullet really flies: 820 metres a second, and it falls on its way. The rifle is sighted in at fifty metres, so at a hundred it strikes a
// hand's breadth lower than nothing at all, and a stag that runs has gone a step when it arrives. What it meets first counts: a trunk, the ground,
// or the animal, and there lungs, neck, body or legs.

const A = new THREE.Vector3(), B = new THREE.Vector3(), D = new THREE.Vector3(), P = new THREE.Vector3(), Q = new THREE.Vector3(), E = new THREE.Vector3(), body = newBody()
/** Way along a ray (from, unit way) into a capsule, or Infinity: the nearest approach of two lines is enough for something this thin. */
function capsule(o, d, [a, b, r]) {
  P.subVectors(b, a); Q.subVectors(o, a); const e = P.dot(P), f = P.dot(Q), c = d.dot(Q), g = d.dot(P), den = e - g * g; let s = den > 1e-6 ? (g * f - c * e) / den : 0; s = Math.max(0, s); let t = (g * s + f) / e; if (t < 0) { t = 0; s = Math.max(0, -c) } else if (t > 1) { t = 1; s = Math.max(0, g - c) }
  E.copy(Q).addScaledVector(d, s).addScaledVector(P, -t); const q = E.length(); return q > r ? Infinity : Math.max(0, s - Math.sqrt(r * r - q * q))
}
/** The same for an ellipsoid that is turned by yaw. */
function ball(o, d, at, half, yaw) {
  const s = Math.sin(yaw), c = Math.cos(yaw), lx = (v) => (v.x * c - v.z * s) / half[0], lz = (v) => (v.x * s + v.z * c) / half[2]; P.subVectors(o, at); const ox = lx(P), oy = P.y / half[1], oz = lz(P), dx = lx(d), dy = d.y / half[1], dz = lz(d), a = dx * dx + dy * dy + dz * dz, b = ox * dx + oy * dy + oz * dz, q = b * b - a * (ox * ox + oy * oy + oz * oz - 1); if (q < 0) return Infinity
  const t = (-b - Math.sqrt(q)) / a; return t < 0 ? Infinity : t
}
const LEGS = [new THREE.Vector3(), new THREE.Vector3(), 0.09], STANDS = [0.52, -0.55, 0.13]
/** What a straight line meets of one animal: { zone, far } or null. */
export function meets(land, m, from, dir) {
  const s = m.at; if (s.act === 'fall') return null; const [fore, hind, wide] = KIND[m.kind]?.legs ?? STANDS, k = shortBody(KIND[m.kind]?.legs ? WILD_KINDS[m.kind] : WILD_KINDS.red, s, land, body, m.size), lungs = ball(from, dir, k.heart, k.half, s.yaw), neck = capsule(from, dir, k.neck), trunk = capsule(from, dir, k.trunk); let leg = Infinity
  for (const z of s.tall > 0.25 ? [hind] : [fore, hind]) for (const x of [wide, -wide]) { const c = Math.cos(s.yaw), n = Math.sin(s.yaw), px = s.x + (x * c + z * n) * m.size, pz = s.z + (z * c - x * n) * m.size, y = land.height(px, pz); LEGS[0].set(px, y, pz); LEGS[1].set(px, y + Math.max(0.05, k.legs), pz); leg = Math.min(leg, capsule(from, dir, LEGS)) }
  if (lungs < Infinity) return { zone: 'lungs', far: Math.min(lungs, trunk) }
  if (neck < Infinity) return { zone: 'neck', far: neck }
  if (trunk < Infinity) return { zone: 'body', far: trunk }
  return leg < Infinity ? { zone: 'leg', far: leg } : null
}
/** hit(member, zone, metres, at, dir), miss(what, at, dir) with what: 'wood', 'ground' or 'air'. */
export function createShots({ land, herds, hit = () => {}, miss = () => {} }) {
  const flying = [], drop = (RIFLE.gravity * RIFLE.zero) / (2 * RIFLE.speed * RIFLE.speed)
  return {
    flying,
    /** Leaves the barrel along the line of the glass, a hair higher, so that it is on it at the distance it was sighted in. */
    fire(eye, dir) { D.copy(dir); D.y += drop; D.normalize(); flying.push({ at: eye.clone(), v: D.clone().multiplyScalar(RIFLE.speed), far: 0, from: eye.clone() }) },
    step(dt) {
      for (let i = flying.length - 1; i >= 0; i--) {
        const b = flying[i]; A.copy(b.at); b.v.y -= RIFLE.gravity * dt; D.copy(b.v).normalize(); const long = b.v.length() * dt; B.copy(A).addScaledVector(D, long); let first = Infinity, what = null, who = null, zone = ''
        for (const m of herds.all) { if (Math.hypot(m.at.x - (A.x + B.x) / 2, m.at.z - (A.z + B.z) / 2) > long / 2 + 3) continue; const q = meets(land, m, A, D); if (q && q.far <= long && q.far < first) { first = q.far; what = 'beast'; who = m; zone = q.zone } }
        const wood = land.trunk(A, B); if (wood < first) { first = wood; what = 'wood' }
        for (let k = 1; k <= 10; k++) { const f = (long * k) / 10; if (f > first) break; if (A.y + D.y * f < land.height(A.x + D.x * f, A.z + D.z * f)) { first = f - long / 20; what = 'ground'; break } }
        if (what) { flying.splice(i, 1); P.copy(A).addScaledVector(D, first); const at = P.clone(), way = D.clone(); if (what === 'beast') hit(who, zone, b.far + first, at, way, b.from); else miss(what, at, way); continue }
        b.at.copy(B); b.far += long; if (b.far > RIFLE.far) { flying.splice(i, 1); miss('air', B.clone(), D.clone()) }
      }
    },
  }
}
