import * as THREE from 'three'
import { Character, humanoid } from './character'
import { Creature, creature } from './creatures'
import { CREATURES } from './creatures-kit'
import { LOOKS } from './looks-kit'
import type { ColorLike } from './math'
import type { WeaponKind } from './models'
import { VEHICLES, VehicleRig, vehicle } from './vehicles'
import { weapon } from './weapons'

// Turns one animated body into something cheap enough to draw by the hundred: a
// model of a few hundred triangles, and its movements written into a texture.

export interface BakeOptions { colors?: Record<string, ColorLike>; size?: number; weapon?: WeaponKind; detail: number }
/** Rows in the texture. stride: metres covered by one loop. hit: when an attack lands, 0 to 1. */
export interface Span { row: number; frames: number; seconds: number; stride: number; hit: number }
export type Moves = Record<'idle' | 'walk' | 'run' | 'attack' | 'die', Span>
export interface Baked { geo: THREE.BufferGeometry; tex: THREE.DataTexture; moves: Moves; radius: number; height: number; air: boolean; triangles: number }

/** Vertices as flat lists: position, normal, colour, surface, two bones and their weights. */
interface Soup { p: number[]; n: number[]; c: number[]; m: number[]; b: number[]; index: number[]; /** Vertices of things in the hands. */ held?: Set<number> }

const V = new THREE.Vector3(), N = new THREE.Vector3(), M = new THREE.Matrix4(), M2 = new THREE.Matrix4(), SW = new THREE.Vector4(), SI = new THREE.Vector4()

function collect(root: THREE.Object3D, skin: THREE.SkinnedMesh): Soup {
  const out: Soup = { p: [], n: [], c: [], m: [], b: [], index: [], held: new Set() }, bones = skin.skeleton.bones
  root.updateMatrixWorld(true)
  root.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh || !mesh.visible) return
    let bone = -1
    if (mesh !== skin) {
      // Things in the hands become part of the body. Capes hang from no bone and are left out.
      for (let q: THREE.Object3D | null = mesh; q; q = q.parent) if ((bone = bones.indexOf(q as THREE.Bone)) >= 0) break
      if (bone < 0) return
      M.copy(skin.skeleton.boneInverses[bone]!).invert().multiply(M2.copy(bones[bone]!.matrixWorld).invert()).multiply(mesh.matrixWorld)
    } else M.copy(skin.bindMatrix)
    const g = mesh.geometry, P = g.attributes.position!, Nn = g.attributes.normal!, C = g.attributes.color, A = g.attributes.aMat, base = out.p.length / 3
    for (let i = 0; i < P.count; i++) {
      V.fromBufferAttribute(P as THREE.BufferAttribute, i).applyMatrix4(M); N.fromBufferAttribute(Nn as THREE.BufferAttribute, i).transformDirection(M)
      out.p.push(V.x, V.y, V.z); out.n.push(N.x, N.y, N.z)
      out.c.push(C ? C.getX(i) : 1, C ? C.getY(i) : 1, C ? C.getZ(i) : 1); out.m.push(A ? A.getX(i) : 0.7, A ? A.getY(i) : 0, A ? A.getZ(i) : 0)
      if (bone >= 0) { out.b.push(bone, bone, 1, 0); out.held!.add(base + i); continue }
      SW.fromBufferAttribute(g.attributes.skinWeight as THREE.BufferAttribute, i); SI.fromBufferAttribute(g.attributes.skinIndex as THREE.BufferAttribute, i)
      let a = 0, b = 0
      for (let k = 1; k < 4; k++) if (SW.getComponent(k) > SW.getComponent(a)) a = k
      b = a ? 0 : 1
      for (let k = 0; k < 4; k++) if (k !== a && SW.getComponent(k) > SW.getComponent(b)) b = k
      const wa = SW.getComponent(a), wb = SW.getComponent(b), s = wa + wb || 1
      out.b.push(SI.getComponent(a), SI.getComponent(b), wa / s, wb / s)
    }
    const I = g.index
    for (let i = 0, n = I ? I.count : P.count; i < n; i++) out.index.push(base + (I ? I.getX(i) : i))
  })
  return out
}

/**
 * Edge collapse with quadric errors. Corners keep the colour and normal they had, so
 * the clay shading survives with a tenth of the triangles. `care` weighs what matters, `scrap` is the size
 * below which a part may vanish.
 */
export function simplify(s: Soup, target: number, scrap: number, care: (corner: number) => number): Soup {
  const ids = new Map<string, number>(), at = new Int32Array(s.p.length / 3), P: number[] = [], corners: number[][] = []
  for (let i = 0; i < at.length; i++) {
    const x = s.p[i * 3]!, y = s.p[i * 3 + 1]!, z = s.p[i * 3 + 2]!, k = `${Math.round(x * 4000)},${Math.round(y * 4000)},${Math.round(z * 4000)}`
    let id = ids.get(k)
    if (id === undefined) { id = P.length / 3; ids.set(k, id); P.push(x, y, z); corners.push([]) }
    at[i] = id; corners[id]!.push(i)
  }
  const F = Int32Array.from(s.index), nf = F.length / 3, live = new Uint8Array(nf).fill(1), np = corners.length, faces: Set<number>[] = Array.from({ length: np }, () => new Set()), Q = new Float64Array(np * 10), stamp = new Int32Array(np)
  const plane = new Float64Array(4)
  let count = 0
  const normal = (a: number, b: number, c: number) => {
    const ux = P[b * 3]! - P[a * 3]!, uy = P[b * 3 + 1]! - P[a * 3 + 1]!, uz = P[b * 3 + 2]! - P[a * 3 + 2]!, vx = P[c * 3]! - P[a * 3]!, vy = P[c * 3 + 1]! - P[a * 3 + 1]!, vz = P[c * 3 + 2]! - P[a * 3 + 2]!
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z)
    plane[0] = x / (l || 1); plane[1] = y / (l || 1); plane[2] = z / (l || 1); plane[3] = -(plane[0]! * P[a * 3]! + plane[1]! * P[a * 3 + 1]! + plane[2]! * P[a * 3 + 2]!)
    return l / 2
  }
  for (let f = 0; f < nf; f++) {
    const a = at[F[f * 3]!]!, b = at[F[f * 3 + 1]!]!, c = at[F[f * 3 + 2]!]!
    if (a === b || b === c || a === c) { live[f] = 0; continue }
    count++
    // Between counting surface and counting distance: thin legs keep their shape next to a big belly.
    const w = Math.sqrt(normal(a, b, c)) * care(F[f * 3]!), [x, y, z, d] = plane as unknown as [number, number, number, number]
    for (const v of [a, b, c]) {
      faces[v]!.add(f); const q = v * 10
      Q[q]! += w * x * x; Q[q + 1]! += w * x * y; Q[q + 2]! += w * x * z; Q[q + 3]! += w * x * d; Q[q + 4]! += w * y * y; Q[q + 5]! += w * y * z; Q[q + 6]! += w * y * d; Q[q + 7]! += w * z * z; Q[q + 8]! += w * z * d; Q[q + 9]! += w * d * d
      // A blade or a tail can shrink along itself without leaving its own surface. This makes every shift cost something.
      const e = w * 0.012, px = P[v * 3]!, py = P[v * 3 + 1]!, pz = P[v * 3 + 2]!
      Q[q]! += e; Q[q + 4]! += e; Q[q + 7]! += e; Q[q + 3]! -= e * px; Q[q + 6]! -= e * py; Q[q + 8]! -= e * pz; Q[q + 9]! += e * (px * px + py * py + pz * pz)
    }
  }
  const err = (q: number, v: number) => { const x = P[v * 3]!, y = P[v * 3 + 1]!, z = P[v * 3 + 2]!; q *= 10; return Q[q]! * x * x + 2 * Q[q + 1]! * x * y + 2 * Q[q + 2]! * x * z + 2 * Q[q + 3]! * x + Q[q + 4]! * y * y + 2 * Q[q + 5]! * y * z + 2 * Q[q + 6]! * y + Q[q + 7]! * z * z + 2 * Q[q + 8]! * z + Q[q + 9]! }
  const paint = (a: number, b: number) => { const i = corners[a]![0]! * 3, j = corners[b]![0]! * 3; return Math.abs(s.c[i]! - s.c[j]!) + Math.abs(s.c[i + 1]! - s.c[j + 1]!) + Math.abs(s.c[i + 2]! - s.c[j + 2]!) }
  // A heap of [cost, from, to, stamp of from, stamp of to]. Old entries are skipped when they come up.
  const heap: [number, number, number, number, number][] = []
  const push = (e: [number, number, number, number, number]) => { let i = heap.push(e) - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p]![0] <= e[0]) break; heap[i] = heap[p]!; i = p } heap[i] = e }
  const pop = () => { const top = heap[0]!, e = heap.pop()!; if (heap.length) { let i = 0; for (;;) { let c = i * 2 + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1]![0] < heap[c]![0]) c++; if (heap[c]![0] >= e[0]) break; heap[i] = heap[c]!; i = c } heap[i] = e } return top }
  const offer = (a: number, b: number) => {
    const len = (P[a * 3]! - P[b * 3]!) ** 2 + (P[a * 3 + 1]! - P[b * 3 + 1]!) ** 2 + (P[a * 3 + 2]! - P[b * 3 + 2]!) ** 2, extra = len * (0.0004 + paint(a, b) * 0.02), ab = err(a, b) + err(b, b), ba = err(a, a) + err(b, a)
    push(ab <= ba ? [ab + extra, a, b, stamp[a]!, stamp[b]!] : [ba + extra, b, a, stamp[b]!, stamp[a]!])
  }
  const around = (v: number, out: Set<number>) => { out.clear(); for (const f of faces[v]!) for (let k = 0; k < 3; k++) { const w = at[F[f * 3 + k]!]!; if (w !== v) out.add(w) } return out }
  const near = new Set<number>(), other = new Set<number>()
  for (let v = 0; v < np; v++) for (const w of around(v, near)) if (v < w) offer(v, w)
  const drop = (f: number) => { if (!live[f]) return; live[f] = 0; count--; for (let k = 0; k < 3; k++) faces[at[F[f * 3 + k]!]!]!.delete(f) }
  while (count > target && heap.length) {
    const [, a, b, sa, sb] = pop()
    if (sa !== stamp[a] || sb !== stamp[b] || !faces[a]!.size || !faces[b]!.size) continue
    around(a, near); around(b, other)
    let shared = 0, ok = true
    for (const v of near) if (other.has(v)) shared++
    if (shared > 2) ok = false
    if (ok) for (const f of faces[a]!) {
      const x = at[F[f * 3]!]!, y = at[F[f * 3 + 1]!]!, z = at[F[f * 3 + 2]!]!
      if (x === b || y === b || z === b) continue
      normal(x, y, z); const nx = plane[0]!, ny = plane[1]!, nz = plane[2]!
      if (normal(x === a ? b : x, y === a ? b : y, z === a ? b : z) < 1e-9 || plane[0]! * nx + plane[1]! * ny + plane[2]! * nz < 0.15) { ok = false; break }
    }
    if (!ok) {
      // The last scrap of a small part cannot shrink further, so it goes.
      let far = 0; for (const v of near) far = Math.max(far, Math.hypot(P[v * 3]! - P[a * 3]!, P[v * 3 + 1]! - P[a * 3 + 1]!, P[v * 3 + 2]! - P[a * 3 + 2]!))
      if (far < scrap && faces[a]!.size <= 4 && near.size <= 4) { const all = new Set(faces[a]); for (const v of near) for (const f of faces[v]!) all.add(f); if (all.size <= 8) for (const f of all) drop(f) }
      continue
    }
    for (const f of [...faces[a]!]) {
      if (at[F[f * 3]!] === b || at[F[f * 3 + 1]!] === b || at[F[f * 3 + 2]!] === b) { drop(f); continue }
      for (let k = 0; k < 3; k++) if (at[F[f * 3 + k]!] === a) {
        // The corner takes over the twin at b that looks most like it.
        const o = F[f * 3 + k]! * 3; let best = corners[b]![0]!, score = 1e9
        for (const j of corners[b]!) { const d = (s.c[o]! - s.c[j * 3]!) ** 2 + (s.c[o + 1]! - s.c[j * 3 + 1]!) ** 2 + (s.c[o + 2]! - s.c[j * 3 + 2]!) ** 2 + 0.3 * (1 - s.n[o]! * s.n[j * 3]! - s.n[o + 1]! * s.n[j * 3 + 1]! - s.n[o + 2]! * s.n[j * 3 + 2]!); if (d < score) { score = d; best = j } }
        F[f * 3 + k] = best
      }
      faces[b]!.add(f)
    }
    faces[a]!.clear(); stamp[a]!++; stamp[b]!++
    for (let k = 0; k < 10; k++) Q[b * 10 + k]! += Q[a * 10 + k]!
    for (const v of around(b, near)) offer(b, v)
  }
  const out: Soup = { p: [], n: [], c: [], m: [], b: [], index: [] }, renamed = new Map<number, number>()
  for (let f = 0; f < nf; f++) if (live[f]) for (let k = 0; k < 3; k++) {
    const i = F[f * 3 + k]!; let j = renamed.get(i)
    if (j === undefined) { j = out.p.length / 3; renamed.set(i, j); for (let q = 0; q < 3; q++) { out.p.push(s.p[i * 3 + q]!); out.n.push(s.n[i * 3 + q]!); out.c.push(s.c[i * 3 + q]!); out.m.push(s.m[i * 3 + q]!) } for (let q = 0; q < 4; q++) out.b.push(s.b[i * 4 + q]!) }
    out.index.push(j)
  }
  return out
}

type Body = Creature | Character | VehicleRig
const BASE = ['drone', 'hound', 'crawler', 'blob']
function make(kind: string, o: BakeOptions): Body {
  if (CREATURES[kind] || BASE.includes(kind)) return creature({ kind, colors: o.colors, size: o.size })
  if (VEHICLES[kind]) return vehicle(kind, o.colors) as VehicleRig
  try { const c = humanoid({ look: kind as 'trooper', colors: o.colors, ...(o.size ? { height: o.size } : {}) }); if (o.weapon) c.hold(weapon(o.weapon)); return c } catch (e) {
    if (!/look/.test(String(e))) throw e
    throw new Error(`Unknown crowd kind "${kind}". Animals: ${[...BASE, ...Object.keys(CREATURES)].join(', ')}. People: ${Object.keys(LOOKS).join(', ')} and the basic looks. Vehicles: ${Object.keys(VEHICLES).join(', ')}`)
  }
}

const STEP = 1 / 60, cache = new Map<string, Baked>()
/** Prepares a kind once. The result is shared by every crowd of that kind. */
export function bake(kind: string, o: BakeOptions): Baked {
  const key = JSON.stringify([kind, o]), known = cache.get(key)
  if (known) return known
  const body = make(kind, o), skin = (body as { mesh?: THREE.SkinnedMesh }).mesh ?? (body.object.getObjectByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh)
  body.object.position.set(0, 0, 0); body.object.rotation.set(0, 0, 0)
  const bones = skin.skeleton.bones, size = bones.length * 12, rig = body instanceof VehicleRig, unit = body instanceof Character ? body.height / 1.8 : body instanceof Creature ? body.size : 3
  const step = (speed: number) => { if (body instanceof VehicleRig) body.update(STEP, { speed, throttle: speed ? 0.6 : 0 }); else { body.move(0, speed); body.update(STEP) } }
  const shot = () => {
    const a = new Float32Array(size)
    body.object.updateMatrixWorld(true)
    for (let i = 0; i < bones.length; i++) { const e = M.multiplyMatrices(bones[i]!.matrixWorld, skin.skeleton.boneInverses[i]!).elements; for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) a[i * 12 + r * 4 + c] = e[c * 4 + r]! }
    return a
  }
  const film = (speed: number, warm: number, take: number) => { for (let i = 0; i < warm; i++) step(speed); const s: Float32Array[] = []; for (let i = 0; i < take; i++) { step(speed); s.push(shot()) } return s }
  const rows: Float32Array[] = [], moves = {} as Moves
  const at = (s: Float32Array[], t: number) => { const i = Math.min(s.length - 1, Math.max(0, Math.floor(t))), j = Math.min(s.length - 1, i + 1), f = t - i, a = s[i]!, b = s[j]!, out = new Float32Array(size); for (let k = 0; k < size; k++) out[k] = a[k]! + (b[k]! - a[k]!) * f; return out }
  /** Writes one loop. Its end melts into what came before its start, so it closes without a jump. */
  const loop = (name: keyof Moves, s: Float32Array[], period: number, stride: number) => {
    const frames = Math.max(8, Math.min(28, Math.round(period / 3))), lead = Math.floor(period * 0.25)
    moves[name] = { row: rows.length, frames, seconds: period * STEP, stride, hit: 0 }
    for (let f = 0; f < frames; f++) { const u = f / frames, a = at(s, lead + u * period), w = Math.max(0, (u - 0.75) / 0.25); if (w > 0) { const b = at(s, lead + (u - 1) * period); for (let k = 0; k < size; k++) a[k]! += (b[k]! - a[k]!) * w } rows.push(a) }
  }
  /** The step rhythm differs per kind, so it is measured: the shortest time after which the pose repeats. */
  const rhythm = (s: Float32Array[]) => {
    const errs: number[] = []; let low = 1e9, high = 0
    for (let p = 14; p <= 110; p++) { let e = 0; for (let i = 0; i < 48; i += 6) { const a = s[i]!, b = s[i + p]!; for (let k = 0; k < size; k++) e += (a[k]! - b[k]!) ** 2 } errs.push(e); low = Math.min(low, e); high = Math.max(high, e) }
    const near = low + (high - low) * 0.06
    let i = errs.findIndex((e) => e <= near)
    while (i + 1 < errs.length && errs[i + 1]! < errs[i]!) i++
    return i + 14
  }
  loop('idle', film(0, 40, 190), 144, 0)
  for (const [name, v] of [['walk', unit * (rig ? 2 : 1.35)], ['run', unit * (rig ? 5 : 4.4)]] as const) { const s = film(v, 70, 175), p = rhythm(s); loop(name, s, p, p * STEP * v) }
  const once = (name: 'attack' | 'die', seconds: number, hit: () => number) => {
    const n = Math.round(seconds / STEP), s = film(0, 0, n), frames = 16
    moves[name] = { row: rows.length, frames, seconds, stride: 0, hit: hit() }
    for (let f = 0; f < frames; f++) rows.push(at(s, (f / (frames - 1)) * (n - 1)))
  }
  if (body instanceof VehicleRig) { moves.attack = moves.die = { ...moves.idle, frames: 1 } }
  else {
    film(0, 45, 0)
    let time = 0, hit = 0.5
    const seconds = body instanceof Character ? body.attack({ onHit: () => { hit = time } }) : body.attack(0.6, () => {})
    if (body instanceof Character) { const u = body.update.bind(body); body.update = (dt) => { time += dt / seconds; u(dt) } }
    once('attack', seconds, () => hit)
    film(0, 40, 0)
    if (body instanceof Character) body.play('death', { fade: 0.08 }); else body.die()
    once('die', body instanceof Character ? 1 : 0.7, () => 0)
  }
  const soup = collect(body.object, skin), head = new Set(bones.flatMap((b, i) => (/head|jaw|eye|snout/.test(b.name) ? [i] : [])))
  // Lights, faces and what is held say who somebody is. Eyes are the dark parts of a head.
  const care = (i: number) => (soup.held!.has(i) ? 3 : soup.m[i * 3 + 2]! > 0.05 ? 7 : 1) * (!head.has(soup.b[i * 4]!) ? 1 : soup.c[i * 3]! + soup.c[i * 3 + 1]! + soup.c[i * 3 + 2]! < 0.2 ? 9 : 2.5)
  const small = simplify(soup, o.detail, body.height * 0.06, care)
  const geo = new THREE.BufferGeometry(), put = (n: string, a: number[], k: number) => geo.setAttribute(n, new THREE.BufferAttribute(new Float32Array(a), k))
  put('position', small.p, 3); put('normal', small.n, 3); put('color', small.c, 3); put('aMat', small.m, 3); put('aSkin', small.b, 4); geo.setIndex(small.index)
  const data = new Float32Array(rows.length * size); rows.forEach((r, i) => data.set(r, i * size))
  const tex = new THREE.DataTexture(data, bones.length * 3, rows.length, THREE.RGBAFormat, THREE.FloatType); tex.needsUpdate = true
  const out: Baked = { geo, tex, moves, radius: body.radius, height: body.height, air: body instanceof Creature && (kind === 'drone' || !!CREATURES[kind]?.air), triangles: small.index.length / 3 }
  body.dispose(); cache.set(key, out)
  return out
}
