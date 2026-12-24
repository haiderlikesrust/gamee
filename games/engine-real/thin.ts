import * as THREE from 'three'
import type { Slices } from './later'

// Coarse copies of finished shapes, for the distance and for shadows.

/**
 * Points that lie closer together than `cell` become one. The point nearest to the middle of its group stands for all of
 * them, so its colours, its picture and its bones stay whole. split names an attribute whose first number keeps groups apart.
 */
export function* thin(from: THREE.BufferGeometry, cell: number, o: { points?: number; count?: number; split?: string } = {}): Slices<THREE.BufferGeometry> {
  const P = from.attributes.position!.array, n = o.points ?? from.attributes.position!.count, idx = from.index?.array ?? Uint32Array.from({ length: n }, (_, i) => i), count = o.count ?? idx.length, code = o.split ? (from.attributes[o.split] as THREE.BufferAttribute) : null
  const group = new Int32Array(n), cells = new Map<string, number>(), sum: number[] = []
  for (let i = 0; i < n; i++) {
    const x = P[i * 3]!, y = P[i * 3 + 1]!, z = P[i * 3 + 2]!, key = `${Math.round(x / cell)} ${Math.round(y / cell)} ${Math.round(z / cell)} ${code ? code.array[i * code.itemSize] : 0}`
    let c = cells.get(key); if (c === undefined) { cells.set(key, (c = cells.size)); sum.push(0, 0, 0, 0) }
    group[i] = c; sum[c * 4]! += x; sum[c * 4 + 1]! += y; sum[c * 4 + 2]! += z; sum[c * 4 + 3]! += 1
    if (i % 4096 === 0) yield
  }
  const best = new Int32Array(cells.size).fill(-1), gap = new Float32Array(cells.size).fill(Infinity)
  for (let i = 0; i < n; i++) { const c = group[i]!, k = sum[c * 4 + 3]!, d = (P[i * 3]! - sum[c * 4]! / k) ** 2 + (P[i * 3 + 1]! - sum[c * 4 + 1]! / k) ** 2 + (P[i * 3 + 2]! - sum[c * 4 + 2]! / k) ** 2; if (d < gap[c]!) { gap[c] = d; best[c] = i } }
  yield
  const g = new THREE.BufferGeometry(), out: number[] = [], seen = new Set<string>()
  for (let i = 0; i < count; i += 3) {
    const a = group[idx[i]!]!, b = group[idx[i + 1]!]!, c = group[idx[i + 2]!]!; if (a === b || b === c || a === c) continue
    const low = Math.min(a, b, c), key = a === low ? `${a} ${b} ${c}` : b === low ? `${b} ${c} ${a}` : `${c} ${a} ${b}`; if (seen.has(key)) continue
    seen.add(key); out.push(a, b, c)
  }
  for (const k of Object.keys(from.attributes)) {
    const like = from.attributes[k] as THREE.BufferAttribute, s = like.itemSize, to = new (like.array.constructor as { new (n: number): THREE.TypedArray })(best.length * s)
    best.forEach((i, c) => { for (let q = 0; q < s; q++) to[c * s + q] = like.array[i * s + q]! })
    g.setAttribute(k, new THREE.BufferAttribute(to, s, like.normalized))
  }
  g.setIndex(new THREE.BufferAttribute(best.length > 65535 ? new Uint32Array(out) : new Uint16Array(out), 1)); g.boundingSphere = (from.boundingSphere ?? new THREE.Sphere(new THREE.Vector3(), Infinity)).clone()
  return g
}
/** The same at once, for small shapes. */
export function thinNow(from: THREE.BufferGeometry, cell: number) { const it = thin(from, cell); for (;;) { const s = it.next(); if (s.done) return s.value } }
