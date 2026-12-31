import * as THREE from 'three'
import type { RawBeast } from './coat'
import type { V3 } from './types'

// What is under the coat, for a carcass that wolves have eaten from: a wall of dark meat a little inside the skin, the ribs, the spine and the
// bones of the hind legs. All of it is made out of the shape of the body itself, stands in the places of the stand and bends with the same bones.

/** Shape of the trunk under the skin: how far the skin is from the middle, by the place along the body and the angle from the back (0) down to the belly (PI). */
export function trunk(r: RawBeast, line?: readonly [number, number]) {
  const Z0 = -0.46, DZ = 0.04, NZ = 25, NA = 13, R = new Float32Array(NZ * NA), mid = new Float32Array(NZ), of = new Set(r.bones.flatMap((b, i) => (/^(pelvis|loin|chest|throat|neck1)/.test(b.name) ? [i] : [])))
  const pts: V3[] = []; for (let i = 0; i < r.p.length / 3; i++) if (of.has(r.bone[i * 4]!)) pts.push([Math.abs(r.p[i * 3]!), r.p[i * 3 + 1]!, r.p[i * 3 + 2]!])
  for (let k = 0; k < NZ; k++) {
    const z = Z0 + k * DZ, near = pts.filter((p) => Math.abs(p[2] - z) < DZ); let lo = 9, hi = -9; for (const p of near) { lo = Math.min(lo, p[1]); hi = Math.max(hi, p[1]) } mid[k] = line ? line[0] + line[1] * z : near.length ? (lo + hi) / 2 : mid[k - 1] ?? 0.85
    for (let a = 0; a < NA; a++) { const want = (a / (NA - 1)) * Math.PI; let s = 0, w = 0; for (const p of near) { const ang = Math.atan2(p[0], p[1] - mid[k]!), g = Math.exp(-(((ang - want) / 0.2) ** 2)); s += g * Math.hypot(p[0], p[1] - mid[k]!); w += g } R[k * NA + a] = w > 0.01 ? s / w : 0.12 }
  }
  const pick = (z: number) => { const f = Math.min(NZ - 1.001, Math.max(0, (z - Z0) / DZ)); return [Math.floor(f), f % 1] as const }
  return (z: number, ang: number, deep: number, side: number, out = new THREE.Vector3()) => { const [k, u] = pick(z), g = Math.min(NA - 1.001, Math.max(0, (ang / Math.PI) * (NA - 1))), a = Math.floor(g), v = g % 1, at = (i: number) => R[i * NA + a]! * (1 - v) + R[i * NA + a + 1]! * v, d = at(k) * (1 - u) + at(k + 1) * u - deep, m = mid[k]! * (1 - u) + mid[k + 1]! * u; return out.set(Math.sin(ang) * d * side, m + Math.cos(ang) * d, z) }
}
const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), T = new THREE.Vector3()
interface Pile { p: number[]; n: number[]; kind: number[]; t: number[] }
/** A bone along a line: wide across, thin outwards. */
function rod(o: Pile, line: readonly THREE.Vector3[], wide: (u: number) => number, thin: (u: number) => number, sides: number, away: (p: THREE.Vector3, out: THREE.Vector3) => THREE.Vector3, kind = 1) {
  const first = o.p.length / 3, N = line.length; for (let i = 0; i < N; i++) {
    const p = line[i]!, u = i / (N - 1); T.copy(line[Math.min(N - 1, i + 1)]!).sub(line[Math.max(0, i - 1)]!).normalize(); away(p, A); A.addScaledVector(T, -A.dot(T)).normalize(); B.crossVectors(T, A)
    for (let j = 0; j < sides; j++) { const g = (j / sides) * Math.PI * 2, x = Math.cos(g), y = Math.sin(g); C.copy(A).multiplyScalar(x * thin(u)).addScaledVector(B, y * wide(u)); o.p.push(p.x + C.x, p.y + C.y, p.z + C.z); C.copy(A).multiplyScalar(x / thin(u)).addScaledVector(B, y / wide(u)).normalize(); o.n.push(C.x, C.y, C.z); o.kind.push(kind) }
    if (i) for (let j = 0; j < sides; j++) { const a = first + (i - 1) * sides + j, b = first + (i - 1) * sides + ((j + 1) % sides); o.t.push(a, b, a + sides, b, b + sides, a + sides) }
  }
}
const place = (r: RawBeast, n: string) => { const b = r.bones.find((x) => x.name === n)!.at; return new THREE.Vector3(b[0], b[1], b[2]) }
/** Ribs, spine, breastbone and long bones of the hind legs. deep: metres under the skin. No two ribs are alike: kind 1 to 1.45 says how dark one is. */
export function skeleton(r: RawBeast, deep = 0.026, shins = true): Pile {
  const o: Pile = { p: [], n: [], kind: [], t: [] }, at = trunk(r), out = (p: THREE.Vector3, v: THREE.Vector3) => v.set(p.x, p.y - 0.86, 0)
  let q = 4711; const rnd = () => (q = (q * 16807) % 2147483647) / 2147483647
  for (const side of [1, -1]) for (let i = 0; i < 11; i++) {
    const broad = 0.72 + 0.6 * rnd(), sunk = 0.011 * rnd() ** 2, lean = 0.06 + 0.05 * rnd(), z0 = 0.35 - i * 0.052 + (rnd() - 0.5) * 0.026, end = i < 8 ? 2.45 - i * 0.05 : 2 - (i - 8) * 0.28, line: THREE.Vector3[] = []; for (let k = 0; k <= 12; k++) { const u = k / 12; line.push(at(z0 - lean * Math.sin(u * 2.1), 0.16 + (end - 0.16) * u, deep + sunk + 0.006 * (1 - u), side)) }
    rod(o, line, (u) => (0.0085 + 0.004 * u) * broad, (u) => 0.0055 - 0.0015 * u, 6, out, 1 + 0.45 * rnd())
  }
  { const line: THREE.Vector3[] = []; for (let k = 0; k <= 44; k++) line.push(at(0.42 - k * 0.0195, 0, deep + 0.022, 1)); rod(o, line, (u) => 0.017 + 0.007 * Math.cos(u * 44 * Math.PI), (u) => 0.02 + 0.007 * Math.cos(u * 44 * Math.PI), 6, (_p, v) => v.set(0, 1, 0)) }
  for (const s of ['HL', 'HR']) for (const [a, b, w] of [['thigh', 'shin', 0.0165], ['shin', 'cannon', 0.0135]] as const) { if (!shins && a === 'shin') continue; const p = place(r, a + s), q = place(r, b + s), line = Array.from({ length: 9 }, (_, k) => p.clone().lerp(q, 0.02 + (k / 8) * 0.96)), g = (u: number) => w * (1 + 0.75 * (2 * Math.abs(u - 0.5)) ** 4); rod(o, line, g, g, 7, (_p, v) => v.set(1, 0, 0)) }
  return o
}
/** The shape under the coat, with the bones of the nearest skin. */
export function inside(r: RawBeast): THREE.BufferGeometry {
  const o = skeleton(r, 0.012, false), core = new Set(r.bones.flatMap((b, i) => (/^(arm|forearm|cannon|pastern|hoof|shin|neck|throat|head|jaw|ear|tail)/.test(b.name) ? [] : [i]))), t = r.levels[1]!, map = new Map<number, number>(), W: number[] = [], J: number[] = [], N = o.p.length / 3
  for (let i = 0; i < N; i++) { let best = 9, k = 0; for (let j = 0; j < r.p.length; j += 9) { const d = (r.p[j]! - o.p[i * 3]!) ** 2 + (r.p[j + 1]! - o.p[i * 3 + 1]!) ** 2 + (r.p[j + 2]! - o.p[i * 3 + 2]!) ** 2; if (d < best) { best = d; k = j / 3 } } for (let e = 0; e < 4; e++) { J.push(r.bone[k * 4 + e]!); W.push(r.weight[k * 4 + e]!) } }
  const belongs = (k: number) => { let w = 0; for (let e = 0; e < 4; e++) if (core.has(r.bone[k * 4 + e]!)) w += r.weight[k * 4 + e]!; return w > 90 }
  // The meat: the skin once more, further in, fallen in behind the last ribs, and uneven.
  const soft = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }, sink = (z: number, y: number) => soft(0.16, 0.0, z) * soft(-0.44, -0.3, z) * soft(1.04, 0.9, y)
  const point = (v: number) => { let i = map.get(v); if (i !== undefined) return i; map.set(v, (i = o.p.length / 3)); const z = r.p[v * 3 + 2]!, y = r.p[v * 3 + 1]!, near = 1 - 0.55 * soft(0.97, 1.06, y), thin = near * (z < -0.34 ? 0.03 + 0.02 * Math.min(1, (-0.34 - z) / 0.1) : 0.05 + 0.03 * Math.min(1, Math.max(0, (0.12 - z) / 0.12)) * Math.min(1, Math.max(0, (1.02 - y) / 0.2)) + 0.032 * sink(z, y) + 0.0075 * Math.sin(z * 71 + y * 23) * Math.sin(y * 57 - z * 31) + 0.006 * Math.sin(z * 131 + y * 90)); for (let k = 0; k < 3; k++) { o.p.push(r.p[v * 3 + k]! - r.n[v * 3 + k]! * thin); o.n.push(r.n[v * 3 + k]!) } o.kind.push(0); for (let e = 0; e < 4; e++) { J.push(r.bone[v * 4 + e]!); W.push(r.weight[v * 4 + e]!) } return i }
  for (let i = 0; i < t.length; i += 3) { const v = [t[i]!, t[i + 1]!, t[i + 2]!]; if (v.every((k) => r.p[k * 3 + 1]! > 0.5 && r.p[k * 3 + 2]! < 0.42 && r.p[k * 3 + 2]! > -0.66 && belongs(k))) o.t.push(...v.map(point)) }
  { // It is lit by its own shape, not by that of the skin.
    const P = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], sum = new Float32Array(o.p.length); for (let i = 0; i < o.t.length; i += 3) { if (o.t[i]! < N) continue; for (let k = 0; k < 3; k++) P[k]!.fromArray(o.p, o.t[i + k]! * 3); P[1]!.sub(P[0]!); P[2]!.sub(P[0]!); P[1]!.cross(P[2]!); for (let k = 0; k < 3; k++) for (let e = 0; e < 3; e++) sum[o.t[i + k]! * 3 + e]! += P[1]!.getComponent(e) }
    for (let i = N; i < o.p.length / 3; i++) { const l = Math.hypot(sum[i * 3]!, sum[i * 3 + 1]!, sum[i * 3 + 2]!); if (l > 1e-12) for (let e = 0; e < 3; e++) o.n[i * 3 + e] = sum[i * 3 + e]! / l }
  }
  { // Leaves that the wind has blown on it, and that stick.
    let q = 977; const rnd = () => (q = (q * 16807) % 2147483647) / 2147483647, end = o.p.length / 3, from = new THREE.Vector3(), up = new THREE.Vector3(), x = new THREE.Vector3(), y = new THREE.Vector3()
    for (let k = 0, tries = 0; k < 16 && tries < 900; tries++) {
      const v = N + Math.floor(rnd() * (end - N)); from.fromArray(o.p, v * 3); up.fromArray(o.n, v * 3); if (from.z > 0.2 || from.z < -0.5 || from.y < 0.66 || from.y > 0.98 || Math.abs(from.x) < 0.03) continue; k++
      x.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).cross(up).normalize(); y.crossVectors(up, x); const long = 0.024 + 0.018 * rnd(), wide = long * (0.42 + 0.2 * rnd()), tone = 3 + 0.9 * rnd(), first = o.p.length / 3, curl = 0.006 + 0.012 * rnd()
      for (const [a, b, h] of [[-1, 0, 0.004], [-0.3, 1, 0.004 + curl], [0.35, 0.8, 0.004 + curl], [1, 0, 0.007], [0.35, -0.8, 0.003 + curl], [-0.3, -1, 0.003 + curl * 0.6]] as const) { o.p.push(from.x + x.x * a * long + y.x * b * wide + up.x * h, from.y + x.y * a * long + y.y * b * wide + up.y * h, from.z + x.z * a * long + y.z * b * wide + up.z * h); o.n.push(up.x, up.y, up.z); o.kind.push(tone); for (let e = 0; e < 4; e++) { J.push(J[v * 4 + e]!); W.push(W[v * 4 + e]!) } }
      o.t.push(first, first + 3, first + 1, first + 1, first + 3, first + 2, first, first + 5, first + 3, first + 3, first + 5, first + 4)
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(o.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(o.n, 3)); g.setAttribute('aKind', new THREE.Float32BufferAttribute(o.kind, 1)); g.setAttribute('aBone', new THREE.BufferAttribute(Uint8Array.from(J), 4)); g.setAttribute('aWeight', new THREE.BufferAttribute(Uint8Array.from(W), 4, true)); g.setIndex(o.t); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0.1), 1.9); return g
}
/** How meat stands: long fibres, some torn. For the light on it. */
export const FIBRES = /* glsl */ `
float wetHere = 0.;
float fibres(vec2 q){ return texture2D(tStrand, q * vec2(.45, 3.2)).r * 1.1 + texture2D(tStrand, q * .9 + .4).g * 1.3 + texture2D(tStrand, q * vec2(2.2, 7.)).b * .16; }
vec2 meatAt(vec3 p){ return p.zy + vec2(p.x * .7, p.x * .4); }
`
/** In the light: bumps out of fibres(), and wet only in places. */
export const RAW = /* glsl */ `
if (vKind < .5) {
  vec2 q = meatAt(vRest), qx = dFdx(q), qy = dFdy(q); float h = fibres(q), k = .012 * smoothstep(.03, .004, length(qx) + length(qy)); vec2 d = vec2(fibres(q + qx) - h, fibres(q + qy) - h) * k;
  vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1); vec3 g = sign(det) * (d.x * r1 + d.y * r2); normal = normalize(abs(det) * normal - g);
}
`
/** Colours of meat (kind 0), fresh bone (kind 1) and leaves that stick to it (kind 3). Needs vRest, vKind, vGore and tStrand. */
export const MEAT = /* glsl */ `
{
  vec2 q = meatAt(vRest); vec4 a = texture2D(tStrand, q * vec2(.9, 5.)), b = texture2D(tStrand, q * 1.7 + .37), c = texture2D(tStrand, q * 5.3);
  vec3 meat = mix(vec3(.012, .0016, .0012), vec3(.052, .0062, .0040), smoothstep(.25, .8, a.r * .6 + b.g * .5)); meat = mix(meat, vec3(.030, .0085, .0045), smoothstep(.35, .7, texture2D(tStrand, q * .6 + .11).g) * .7); meat = mix(meat, vec3(.105, .052, .032), smoothstep(.80, 1.02, a.b * .75 + c.r * .4) * .55); meat *= .5 + .42 * fibres(q);
  // Empty under the last ribs, and in the shade of the hide all around.
  float hollow = smoothstep(.12, -.02, vRest.z) * smoothstep(-.44, -.32, vRest.z) * smoothstep(1.02, .90, vRest.y); meat *= mix(1., .34 + .3 * b.r, hollow * smoothstep(.05, .5, vGore.y)); meat *= .22 + .78 * smoothstep(.0, .30, vGore.y + (b.b - .5) * .12);
  wetHere = vKind < .5 ? smoothstep(.55, .74, b.b * .55 + texture2D(tStrand, q * .9 + .6).r * .5) : 0.;
  float own = clamp((vKind - 1.) / .45, 0., 1.); vec3 bone = mix(vec3(.25, .16, .10), vec3(.15, .058, .036), c.g) * mix(1.05, .62, own); bone = mix(bone, vec3(.045, .0040, .0032), smoothstep(.34 - .3 * own, .74 - .2 * own, b.b * .7 + c.r * .45) * .92);
  bone *= .45 + .55 * smoothstep(.04, .26, vGore.y);
  diffuseColor.rgb = vKind > 2.5 ? mix(vec3(.17, .072, .020), vec3(.075, .034, .014), clamp((vKind - 3.) / .9, 0., 1.)) * (.6 + .6 * c.g) : mix(meat, bone, step(.5, vKind));
}
`

/** Old bones on the ground of the wood: what is left of a rib cage on its side, half sunk in, the spine in three pieces, a few loose bones and a skull. Dull, with earth and moss. kind 1 to 1.45: how dark a bone is, 2: the dark of the eyes. */
export function oldBones(r: RawBeast, seed: number): THREE.BufferGeometry {
  let q = seed * 7919 + 13; const rnd = () => (q = (q * 16807) % 2147483647) / 2147483647, o = skeleton(r, 0.02), keep: Pile = { p: [], n: [], kind: [], t: [] }, P = new THREE.Vector3(), M = new THREE.Matrix4(), R = new THREE.Matrix4(), per = 13 * 6
  const put = (from: number, to: number, m: THREE.Matrix4, bend = 0) => { const first = keep.p.length / 3, dark = 1 + 0.45 * rnd(); for (let i = from; i < to; i++) { P.fromArray(o.p, i * 3); P.y += bend * (P.z - 0.1) ** 2; P.applyMatrix4(m); keep.p.push(P.x, P.y, P.z); P.fromArray(o.n, i * 3).transformDirection(m); keep.n.push(P.x, P.y, P.z); keep.kind.push(dark) } for (let i = 0; i < o.t.length; i += 3) if (o.t[i]! >= from && o.t[i]! < to) keep.t.push(first + o.t[i]! - from, first + o.t[i + 1]! - from, first + o.t[i + 2]! - from) }
  // On its left side: what was the left goes down into the leaves.
  M.makeRotationZ(-Math.PI / 2 + 0.16).multiply(R.makeTranslation(0.05, -0.93, 0)); const lie = M.clone().premultiply(R.makeTranslation(0, 0.05, 0))
  // The spine has come apart: the breast with its ribs, the loins turned away from it, and a short piece of the neck side.
  const own = (yaw: number, x: number, z: number, down: number, at: number) => lie.clone().premultiply(new THREE.Matrix4().makeTranslation(0, 0, -at)).premultiply(new THREE.Matrix4().makeRotationY(yaw)).premultiply(new THREE.Matrix4().makeTranslation(x, down, z + at))
  const some = (a: number, b: number) => a + (b - a) * rnd(), breast = own(0, 0, 0, -0.015, 0.2), loins = own(some(0.6, 1.1) * (rnd() < 0.5 ? -1 : 1), some(-0.12, 0.12), some(-0.2, -0.1), -0.02, -0.16), front = own(some(-1.1, -0.5), some(0.04, 0.14), some(0.08, 0.16), -0.02, 0.36), spine = 22 * per, bend = some(0.35, 0.7)
  // Half of the ribs are gone. Of the others some have fallen flat, some lean, and those underneath only look out of the leaves.
  for (let k = 0; k < 22; k++) {
    const i = k % 11, top = k > 10; if (rnd() < (top ? 0.16 : 0.5) || (i > 7 && rnd() < 0.5)) continue; const m = (i > 8 ? loins : breast).clone(), z = 0.35 - i * 0.052
    if (rnd() < (top ? 0.2 : 0.15)) { let x = 0, y = 0; for (let v = k * per; v < (k + 1) * per; v++) { P.fromArray(o.p, v * 3).applyMatrix4(lie); x += P.x / per; y += P.y / per } m.copy(lie).premultiply(new THREE.Matrix4().makeTranslation(-x, -y, -z)).premultiply(new THREE.Matrix4().makeRotationZ(some(0.9, 1.4) * (top ? 1 : -1))).premultiply(new THREE.Matrix4().makeRotationY(some(-1.4, 1.4))).premultiply(new THREE.Matrix4().makeTranslation(some(0.1, 0.6), some(0.02, 0.05), z + some(-0.3, 0.25))) }
    else m.premultiply(new THREE.Matrix4().makeTranslation(0, 0, -z)).premultiply(new THREE.Matrix4().makeRotationX(some(-0.22, 0.22))).premultiply(new THREE.Matrix4().makeRotationZ(some(-0.14, 0.1))).premultiply(new THREE.Matrix4().makeTranslation(0, some(-0.02, 0.03), z))
    put(k * per, (k + 1) * per, m, bend)
  }
  put(spine, spine + 8 * 6, front, bend); put(spine + 8 * 6, spine + 28 * 6, breast, bend); put(spine + 28 * 6, spine + 45 * 6, loins, bend)
  for (let k = 0; k < 4; k++) { const a = spine + 45 * 6 + k * 63; let y = 0; for (let i = a; i < a + 63; i++) y += o.p[i * 3 + 1]! / 63; let x = 0, z = 0; for (let i = a; i < a + 63; i++) { x += o.p[i * 3]! / 63; z += o.p[i * 3 + 2]! / 63 } const g = rnd() * 6.3, d = 0.45 + rnd() * 0.4; put(a, a + 63, new THREE.Matrix4().makeTranslation(-x, -y, -z).premultiply(R.makeRotationX(Math.PI / 2 + (rnd() - 0.5) * 0.2)).premultiply(new THREE.Matrix4().makeRotationY(rnd() * 6.3)).premultiply(new THREE.Matrix4().makeTranslation(Math.cos(g) * d, 0.02, -0.35 + Math.sin(g) * d * 0.7))) }
  { // The skull, in the places of a head whose joint is at the middle of its back.
    const S = [[-0.075, 0.012, 0.012, 0.012], [-0.055, 0.02, 0.036, 0.036], [-0.01, 0.026, 0.048, 0.046], [0.045, 0.014, 0.05, 0.043], [0.095, -0.004, 0.046, 0.036], [0.14, -0.022, 0.033, 0.03], [0.21, -0.044, 0.026, 0.022], [0.29, -0.066, 0.021, 0.013], [0.325, -0.076, 0.008, 0.006]], first = keep.p.length / 3, N = 12, at = skullAt()
    S.forEach(([z, y, a, b], i) => { for (let j = 0; j < N; j++) { const g = (j / N) * Math.PI * 2; P.set(Math.cos(g) * a!, y! + Math.sin(g) * b!, z!).applyMatrix4(at); keep.p.push(P.x, P.y, P.z); P.set(Math.cos(g) / a!, Math.sin(g) / b!, 0).normalize().transformDirection(at); keep.n.push(P.x, P.y, P.z); keep.kind.push(1.1); if (i) { const c = first + (i - 1) * N + j, d = first + (i - 1) * N + ((j + 1) % N); keep.t.push(c, d, c + N, d, d + N, c + N) } } })
    for (const s of [1, -1]) { const f = keep.p.length / 3, g = new THREE.SphereGeometry(0.021, 8, 6), p = g.attributes.position!; for (let i = 0; i < p.count; i++) { P.fromBufferAttribute(p, i).multiply(new THREE.Vector3(0.5, 0.9, 1.1)).add(new THREE.Vector3(s * 0.045, 0.012, 0.075)).applyMatrix4(at); keep.p.push(P.x, P.y, P.z); P.set(s, 0, 0).transformDirection(at); keep.n.push(P.x, P.y, P.z); keep.kind.push(2) } for (const i of g.index!.array) keep.t.push(f + i); g.dispose() }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(keep.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(keep.n, 3)); g.setAttribute('aKind', new THREE.Float32BufferAttribute(keep.kind, 1)); g.setIndex(keep.t); g.computeBoundingSphere(); return g
}
/** Where the skull of old bones lies: before the neck, on its jaw, turned a little. */
export const skullAt = () => new THREE.Matrix4().compose(new THREE.Vector3(0.16, 0.075, 0.78), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.1, 0.7, 0.28)), new THREE.Vector3(1, 1, 1))
export function oldBoneMaterial(strand: THREE.Texture): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.82, side: THREE.DoubleSide }); m.onBeforeCompile = (s) => {
    s.uniforms.tStrand = { value: strand }; s.vertexShader = 'attribute float aKind; varying float vKind; varying vec3 vRest, vUp;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvKind = aKind; vRest = position; vUp = normal;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vKind; varying vec3 vRest, vUp; uniform sampler2D tStrand;').replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
{
  vec2 q = vRest.xz + vRest.yy * .6; vec4 a = texture2D(tStrand, q * .8), b = texture2D(tStrand, q * 3.1 + .2); float own = clamp((vKind - 1.) / .45, 0., 1.), moss = smoothstep(.36 - .1 * own, .72, a.b * .6 + b.g * .35 + max(0., vUp.y) * .35), earth = 1. - smoothstep(.02, .13, vRest.y + (b.r - .5) * .09);
  vec3 c = mix(vec3(.27, .24, .175), vec3(.105, .082, .052), smoothstep(.15, .85, b.b * .6 + a.r * .5)) * mix(1.1, .55, own); c = mix(c, vec3(.05, .036, .022), smoothstep(.55, .9, texture2D(tStrand, q * 6.7).b) * .7); c = mix(c, vec3(.030, .046, .010) * (.6 + b.g), moss * .9); c = mix(c, vec3(.030, .021, .013), earth * .85); diffuseColor.rgb = vKind > 1.5 ? vec3(.012, .009, .006) : c;
}`) }; m.customProgramCacheKey = () => 'old bones'; return m
}
