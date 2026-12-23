import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { AudioEngine } from '../games/engine/audio'
import { creature } from '../games/engine/creatures'
import { icon } from '../games/engine/hud2'
import { Physics } from '../games/engine/physics'
import { RigSculpt } from '../games/engine/rig'
import { Sculpt } from '../games/engine/sculpt'

const triangles = (s: Sculpt) => { let n = 0; s.mesh().traverse((m) => { const g = (m as THREE.Mesh).geometry; if (g) n += (g.index ? g.index.count : g.getAttribute('position').count) / 3 }); return n }

describe('shapes', () => {
  it('draws a box without rounding from 12 triangles and a rounded one as before', () => {
    expect(triangles(new Sculpt().box([1, 2, 3], { round: 0 }))).toBe(12)
    expect(triangles(new Sculpt().box([1, 2, 3], { round: 0.1 }))).toBeGreaterThanOrEqual(108)
    expect(triangles(new Sculpt().box([1, 2, 3]))).toBeGreaterThanOrEqual(108)
  })
  it('keeps the size of a plain box', () => {
    const b = new THREE.Box3().setFromObject(new Sculpt().box([1, 2, 3], { at: [0, 1, 0], round: 0 }).mesh())
    expect(b.min.toArray().map((v) => +v.toFixed(3))).toEqual([-0.5, 0, -1.5]); expect(b.max.toArray().map((v) => +v.toFixed(3))).toEqual([0.5, 2, 1.5])
  })
  it('has spikes for things as well as for figures', () => {
    for (const s of [new Sculpt(), new RigSculpt(1)]) { if (s instanceof RigSculpt) s.joint('body', [0, 0, 0], null).paint({ bone: 'body' }); expect(() => s.spike([0, 0, 0], [0, 1, 0], 0.2)).not.toThrow() }
    expect(new THREE.Box3().setFromObject(new Sculpt().spike([0, 0, 0], [0, 1, 0], 0.2).mesh()).max.y).toBeCloseTo(1)
  })
})

describe('figures', () => {
  it('stand up again', () => {
    const c = creature({ kind: 'blob' }), dead = () => (c as unknown as { dead: number }).dead
    c.die(); for (let i = 0; i < 90; i++) c.update(1 / 60)
    const lying = dead(); c.revive()
    expect(lying).toBe(1); expect(dead()).toBe(0)
    for (let i = 0; i < 30; i++) c.update(1 / 60)
    expect(dead()).toBe(0)
  })
})

describe('rays', () => {
  it('go past what is narrow when they are asked to, never past a wall', () => {
    const p = new Physics(), from = new THREE.Vector3(0, 1, 0), to = new THREE.Vector3(0, 0, 1)
    p.add({ kind: 'cylinder', at: [0, 0, 2], radius: 0.16, height: 3 }); p.add({ at: [0, 0, 3], size: [0.4, 3, 0.4] })
    const wall = p.add({ at: [0, 0, 5], size: [6, 3, 0.2] })
    expect(p.raycast(from, to, 10)!.distance).toBeCloseTo(1.84)
    const h = p.raycast(from, to, 10, { thicker: 0.75 })!
    expect(h.collider).toBe(wall); expect(h.distance).toBeCloseTo(4.9)
  })
})

describe('sounds ahead of time', () => {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'AudioBuffer')
  class Fake { d: Float32Array; length: number; sampleRate: number; constructor(o: { length: number; sampleRate: number }) { this.length = o.length; this.sampleRate = o.sampleRate; this.d = new Float32Array(o.length) } getChannelData() { return this.d } }
  beforeEach(() => { Object.defineProperty(globalThis, 'AudioBuffer', { value: Fake, configurable: true, writable: true }) })
  afterEach(() => { if (had) Object.defineProperty(globalThis, 'AudioBuffer', had); else delete (globalThis as { AudioBuffer?: unknown }).AudioBuffer })
  const made = (a: AudioEngine) => (a as unknown as { buffers: Map<string, Fake> }).buffers
  const run = (a: AudioEngine, frames: number) => { const cam = new THREE.PerspectiveCamera(); for (let i = 0; i < frames; i++) a.frame(1 / 60, cam) }

  it('makes the named ones over some frames, and those a game defines by itself', () => {
    const a = new AudioEngine()
    a.define('bell', 1.2, () => (t) => Math.sin(t * 2000) * Math.exp(-t * 4))
    a.prepare(['explosion', 'rain', 'bell'])
    expect(made(a).size).toBe(0)
    run(a, 400)
    expect([...made(a).keys()].sort()).toEqual(expect.arrayContaining(['bell', 'explosion']))
    expect(made(a).size).toBe(3)
    for (const b of made(a).values()) { let top = 0; for (const v of b.d) { expect(Number.isFinite(v)).toBe(true); top = Math.max(top, Math.abs(v)) } expect(top).toBeGreaterThan(0.01) }
  })
  it('gives the same samples in slices as in one go', () => {
    const wave = () => (t: number) => Math.sin(t * 900) * 0.5, a = new AudioEngine(), b = new AudioEngine()
    a.define('x', 2, wave); run(a, 600)
    b.define('x', 2, wave); const whole = (b as unknown as { buffer(n: string): Fake }).buffer('x')
    expect(made(a).get('x')!.d).toEqual(whole.d)
  })
  it('says which sounds exist when a name is wrong', () => { expect(() => new AudioEngine().prepare(['nope'])).toThrow(/Unknown sound "nope"/) })
})

describe('pictures as icons', () => {
  it('takes a drawn picture and nothing else that looks like an address', () => {
    expect(icon('data:image/png;base64,iVBORw0KGgo=')).toContain('<img')
    for (const bad of ['data:text/html;base64,PHN2Zz4=', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:image/png;base64,abc" onerror="x', 'https://example.com/a.png']) expect(() => icon(bad)).toThrow(/Unknown icon/)
  })
})
