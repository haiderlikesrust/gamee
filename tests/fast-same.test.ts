import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { bed, bedAt } from '../games/engine-real/race/beds'
import { Ahead } from '../games/engine/ahead'
import { hypot } from '../games/engine/sure'

// What was made faster has to give the very same numbers: runs are played again by them.

/** The length as it was worked out before, for any count of numbers. */
const slow = (...v: number[]) => { let s = 0; if (v.length === 2) s = v[0]! * v[0]! + v[1]! * v[1]!; else for (const a of v) s += a * a; return Math.sqrt(s) }

describe('faster, and still the same', () => {
  it('works out the same lengths', () => {
    let seed = 1; const next = () => { seed = (seed * 48271) % 2147483647; return (seed / 2147483647 - 0.5) * 10 ** ((seed % 9) - 3) }
    for (let i = 0; i < 20000; i++) { const a = next(), b = next(), c = next(), d = next(); expect(Object.is(hypot(a, b), slow(a, b)) && Object.is(hypot(a, b, c), slow(a, b, c)) && Object.is(hypot(a, b, c, d), slow(a, b, c, d))).toBe(true) }
  })
  it('keeps the rare lengths of the browser', () => {
    expect([hypot(), hypot(-3), hypot(0, 0), hypot(3e200, 4e200) / 1e200 > 4.99999, hypot(3e-200, 4e-200, 0), hypot(Infinity, NaN), hypot(1, NaN), hypot(1, 2, NaN)]).toEqual([0, 3, 0, true, 5e-200, Infinity, NaN, NaN])
  })
  it('finds the bed that holds a height', () => {
    for (let v = -600; v < 900; v += 0.0371) { const k = bedAt(v), b = bed(k); expect(b.from <= v + 1e-9 && v < b.to + 1e-9).toBe(true); expect(bedAt(b.from + 1e-6)).toBe(k) }
  })
  it('asks only once for a shader, and again after a change', () => {
    const asked: number[] = [], r = { compile(o: THREE.Object3D) { let n = 0; o.traverse(() => { n++ }); asked.push(n) } } as unknown as THREE.WebGLRenderer
    const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(), m = new THREE.MeshStandardMaterial(), g = new THREE.BoxGeometry(), a = new Ahead(), go = () => { const n = asked.length; a.go(r, scene, cam); return asked[n] ?? 0 }
    scene.add(new THREE.Mesh(g, m), new THREE.Mesh(g, m)); expect(go()).toBe(1); expect(go()).toBe(0)
    scene.add(new THREE.InstancedMesh(g, m, 3)); expect(go()).toBe(1); expect(go()).toBe(0)
    m.needsUpdate = true; expect(go()).toBe(2)
    scene.add(new THREE.PointLight()); expect(go()).toBe(2); expect(go()).toBe(0)
  })
})
