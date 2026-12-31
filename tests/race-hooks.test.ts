import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { AudioEngine, hearing } from '../games/engine/audio'
import { Input } from '../games/engine/input'
import { Room } from '../games/engine/room'
import { CascadeShadow, extras, MoverShadows, sunMap } from '../games/engine-real/shadows'
import { terrain } from '../games/engine-real/terrain'
import { plant } from '../games/engine-real/trees'
import { water } from '../games/engine-real/water'
import { Physics } from '../games/engine/physics'

// The small hooks of the engine that racing asked for. What they look like is in pictures, what they count is here.

describe('shade of the land', () => {
  const n = 65, size = 128
  /** A wall 20 m high across the land at x = 0. */
  const wall = () => { const h = new Float32Array(n * n); for (let j = 0; j < n; j++) h[j * n + 32] = 20; return h }
  it('is as long as the wall and the sun make it, on the far side only', () => {
    // 45 degrees, light from +x: 20 m of shade towards -x.
    const out = sunMap(wall(), { n, size, to: new THREE.Vector3(1, 1, 0).normalize() }), row = 30 * n, x = (i: number) => out[row + i]!
    expect(x(36)).toBeLessThan(0); expect(x(32 - 5)).toBeCloseTo(10, 0); expect(x(32 - 9)).toBeCloseTo(2, 0); expect(x(32 - 12)).toBeLessThan(0)
  })
  it('gives the same from all four sides', () => {
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const h = new Float32Array(n * n); h[32 * n + 32] = 20
      const out = sunMap(h, { n, size, to: new THREE.Vector3(dx, 1, dz).normalize() })
      expect(out[(32 - dz * 5) * n + 32 - dx * 5]).toBeCloseTo(10, 0); expect(out[(32 + dz * 3) * n + 32 + dx * 3]).toBeLessThan(0)
    }
  })
  it('takes tables in whole numbers and writes into the same picture again', () => {
    const h = Int16Array.from(wall(), (v) => v * 100), out = new Float32Array(n * n), to = new THREE.Vector3(1, 1, 0).normalize()
    expect(sunMap(h, { n, size, unit: 0.01, to, out })).toBe(out); expect(out[30 * n + 27]).toBeCloseTo(10, 0)
  })
  it('is ready before anybody notices: 1024 a side', () => {
    const h = new Float32Array(1024 * 1024).map((_, i) => Math.sin(i / 900) * 30), t = performance.now()
    sunMap(h, { n: 1024, size: 3072, to: new THREE.Vector3(-0.86, 0.21, -0.46).normalize() }); expect(performance.now() - t).toBeLessThan(1500)
  })
})

describe('shadow of the sun', () => {
  const make = () => { const s = new CascadeShadow(); return s }
  it('keeps the reach of all other games', () => {
    const s = make(), all = ([0, 1, 2] as const).map((q) => { s.quality = q; return [...s.reach] })
    expect(all).toEqual([[8, 30, 60], [8, 30, 85], [8, 30, 115]])
  })
  it('takes another reach and scales its last map with the quality', () => {
    const s = make(); s.quality = 2; s.reach = [6, 26, 140]
    expect([...s.reach]).toEqual([6, 26, 140]); s.quality = 0; expect(s.reach[0]).toBe(6); expect(s.reach[2]).toBeLessThan(140); expect(s.reach[2]).toBeGreaterThan(60)
  })
  it('changes no shader as long as nobody asks', () => {
    expect(extras.key).toBe('')
    const s = make(), map = new THREE.DataTexture(new Float32Array(16), 4, 4, THREE.RedFormat, THREE.FloatType), was = extras.change
    s.sunMap = { map, size: 100 }; expect(extras.key).not.toBe(''); expect(extras.change).toBeGreaterThan(was)
    // The limit on highlights came with it. The lens gives it back with its next picture, unless the game asks for one itself (lens.ts).
    s.sunMap = null; expect(extras.head).not.toContain('RL_SUNMAP'); extras.ask('RL_GLINT', false); expect(extras.key).toBe('')
  })
})

describe('shadows of vehicles', () => {
  /** A graphics card that only writes down what it is asked for. */
  const card = () => {
    const log: string[] = [], r = {
      shadowMap: { autoUpdate: false, needsUpdate: false, render(_l: unknown, scene: THREE.Object3D) { if (!this.autoUpdate && !this.needsUpdate) return; log.push(scene.children.filter((o) => o.visible && o.name).map((o) => o.name).join('+') || 'nothing'); this.needsUpdate = false } },
      autoClear: true, clear() {}, getRenderTarget: () => null, setRenderTarget() {}, render() { log.push('copy') },
    }
    return { r, log }
  }
  const world = () => {
    const sun = new THREE.DirectionalLight(), shadow = new CascadeShadow(), scene = new THREE.Scene(), eye = new THREE.PerspectiveCamera(60, 1.6, 0.1, 500), rock = new THREE.Mesh(new THREE.BoxGeometry()), car = new THREE.Mesh(new THREE.BoxGeometry(2, 1.4, 4.4))
    sun.position.set(50, 80, 20); sun.shadow = shadow as never; shadow.quality = 2; shadow.mapSize.set(256, 256); rock.name = 'rock'; car.name = 'car'; rock.castShadow = car.castShadow = true; scene.add(sun, sun.target, rock, car); eye.position.set(0, 2, 8); scene.updateMatrixWorld(true); eye.updateMatrixWorld(true); eye.matrixWorldInverse.copy(eye.matrixWorld).invert()
    return { sun, shadow, scene, eye, car }
  }
  it('without any, everything is drawn as before', () => {
    const { r, log } = card(), w = world(), m = new MoverShadows(r as never, () => w as never); m.eye = w.eye
    r.shadowMap.needsUpdate = true; r.shadowMap.render([w.sun] as never, w.scene); expect(log).toEqual(['rock+car'])
  })
  it('go into the maps in every picture, the rest only when its turn comes', () => {
    const { r, log } = card(), w = world(), m = new MoverShadows(r as never, () => w as never), maps = r.shadowMap as unknown as { render(l: unknown, s: unknown, c: unknown): void; needsUpdate: boolean }
    m.eye = w.eye; w.shadow.movers.push(w.car)
    const picture = (due: boolean) => { log.length = 0; if (due) { w.shadow.plan(w.sun, w.eye); w.shadow.updateMatrices(w.sun as never) } maps.needsUpdate = due; maps.render([w.sun], w.scene, w.eye); return [...log] }
    expect(picture(true)).toEqual(['rock', 'copy', 'car'])
    // Not due: the still world stays, the car is taken out where it was and drawn where it is.
    w.car.position.x += 1; const next = picture(false); expect(next).not.toContain('rock'); expect(next.at(-1)).toBe('car')
    expect(w.car.visible).toBe(true); expect(w.shadow.hold).toBe(false)
    w.shadow.movers.length = 0; picture(false); expect(picture(true)).toContain('rock+car')
  })
})

describe('sound that somebody steers', () => {
  const ear = new THREE.Vector3(), right = new THREE.Vector3(1, 0, 0)
  it('gets quieter, duller and comes from its side', () => {
    const near = hearing(new THREE.Vector3(4, 0, 0), ear, right, 1), far = hearing(new THREE.Vector3(-150, 0, 0), ear, right, 1), gone = hearing(new THREE.Vector3(0, 0, 500), ear, right, 1)
    expect(near.pan).toBeGreaterThan(0.5); expect(far.pan).toBeLessThan(-0.5); expect(far.volume).toBeLessThan(near.volume); expect(far.volume).toBeGreaterThan(0); expect(far.cut).toBeLessThan(near.cut * 0.5); expect(gone.volume).toBe(0)
    expect(hearing(null, ear, right, 0.7, 900)).toEqual({ volume: 0.7, pan: 0, cut: 900 })
  })
  it('knows its names, and can be steered and stopped before there is any sound', () => {
    const a = new AudioEngine(); expect(() => a.voiceAt('nope')).toThrow(/Unknown loop "nope"/)
    const v = a.voiceAt('engine'); v.set({ volume: 0.5, rate: 1.2, at: new THREE.Vector3(1, 2, 3), cut: 800 }); v.stop()
  })
})

describe('a trigger', () => {
  const states = (s: object) => Object.assign(Object.create(Input.prototype), { state: () => ({ pulled: 0, ...s }) }) as Input
  it('is as far down as it is pulled', () => { expect(states({ pulled: 0.4 }).pull('gas')).toBe(0.4); expect(states({}).pull('gas')).toBe(0) })
})

describe('fast things in a room', () => {
  type Put = (s: object, p: object, f: object, ago: number) => void
  const put = (Room.prototype as unknown as { set: Put }).set
  const fly = (speed: number, jump: number) => {
    const placed = vi.fn(), object = new THREE.Object3D(), seat = { n: 1, also: [], off: new THREE.Vector3(), turn: new THREE.Quaternion(), shift: 0 }
    // The craft has flown on by itself: it is drawn `jump` metres away from where the packet puts it.
    object.position.set(0, 0, jump)
    const thing = { model: { object }, position: new THREE.Vector3(), velocity: new THREE.Vector3(), yaw: 0, grounded: true, health: 1, maxHealth: 1, tick() {}, placed() { object.position.set(0, 0, 0); placed(...arguments) } }
    const room = Object.assign(Object.create(Room.prototype), { ctx: { time: { now: 20 } }, quiet: false, balls: [], seat: 0, drawn() {} })
    put.call(room, seat, thing, { p: new THREE.Vector3(), v: new THREE.Vector3(0, 0, speed), yaw: 0, flags: 0, a: 255, b: 0, c: 100, d: 100, also: [] }, 0.1)
    return { seat, placed }
  }
  it('are told how old the packet is', () => { const { placed } = fly(90, 1); expect(placed).toHaveBeenCalledTimes(1); expect(placed.mock.calls[0]![0]).toBeCloseTo(0.1); expect(placed.mock.calls[0]![1]).toBeCloseTo(19.9) })
  it('slide back to their place where a car would jump', () => {
    expect(fly(90, 9).seat.shift).toBe(1); expect(fly(90, 12).seat.shift).toBe(0)
    expect(fly(20, 5).seat.shift).toBe(1); expect(fly(20, 7).seat.shift).toBe(0)
  })
})

describe('land, woods and sea', () => {
  // Pictures never arrive here.
  vi.stubGlobal('document', { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, style: {} }) })
  const N = 512, SIZE = 600, unit = 0.05
  const table = () => { const heights = new Int16Array(N * N); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) heights[j * N + i] = Math.round((i - 200) * 0.2 / unit); return { heights, unit } }
  const ctx = () => ({ scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), sky: { set() {} }, physics: new Physics(), renderer: { quality: 2, onQuality: null, three: null }, onQuality: () => {}, time: { now: 0 }, run: { active: false, own() {} } }) as never
  it('stands on heights that were worked out before', () => {
    const t = terrain(ctx(), { size: SIZE, table: table(), horizon: false, bounds: false }), cell = SIZE / N
    for (const i of [10, 200, 400]) expect(t.height(i * cell - SIZE / 2, 33)).toBeCloseTo((i - 200) * 0.2, 1)
    expect(() => terrain(ctx(), { size: SIZE, table: { heights: new Int16Array(100), unit } })).toThrow(/table/)
  })
  it('has waves that go by the clock of the match and are the same for everybody', () => {
    let now = 5; const sea = () => { const c = ctx(); return water(c, { terrain: terrain(c, { size: SIZE, table: table(), water: 0, horizon: false, bounds: false }), kind: 'sea', clock: () => now, wind: 0.6, mirror: false }) }, a = sea(), b = sea(), x = -280, z = 12
    const first = a.height(x, z); expect(b.height(x, z)).toBe(first); now = 6.5; expect(a.height(x, z)).not.toBe(first); expect(a.height(x, z, 5)).toBe(first)
  })
  it('plants wide woods in areas and leaves nobody out', () => {
    const list = Array.from({ length: 3000 }, (_, i) => ({ kind: i % 3 ? 'pine' : 'bush', x: (i * 37) % 2000 - 1000, z: (i * 91) % 3000 - 1500 })) as never
    const w = plant(ctx(), list, { solid: false, ground: () => 0, wide: true }) as unknown as { areas: { list: number[] }[]; cards: THREE.InstancedMesh[] }
    expect(new Set(w.areas.flatMap((a) => a.list)).size).toBe(3000); expect(w.cards.reduce((n, c) => n + c.count, 0)).toBe(3000)
  })
})

describe('depth', () => {
  it('leaves everything of a race outside the part that belongs to a held weapon', () => {
    // lens.ts takes raw depth under 0.03 for a weapon in the hand.
    const c = new THREE.PerspectiveCamera(60, 1.7, 0.4, 10000); c.updateProjectionMatrix()
    const raw = (d: number) => new THREE.Vector3(0, 0, -d).applyMatrix4(c.projectionMatrix).z / 2 + 0.5
    expect(raw(0.42)).toBeGreaterThan(0.03); 
    // And from 0.99999 on it is the sky: nothing that wants haze may stand farther away than this.
    expect(raw(7900)).toBeLessThan(0.99999); expect(raw(8200)).toBeGreaterThan(0.99999)
  })
})
