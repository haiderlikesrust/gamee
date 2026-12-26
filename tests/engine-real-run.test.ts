import { readdirSync, readFileSync } from 'node:fs'
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { Veil, type Drift } from '../games/engine-real/veil'

// A winner is paid when the same run comes out again on our side, where nothing is drawn. In the realistic look the
// computer decides how much smoke, how many steps and which soldiers are drawn in full, so none of that may touch the run.

describe('the realistic look and a run that is played again', () => {
  /** Where chance decides something: aim, orders, cars, people and the computers of a match (rival.ts: when they look, turn, kneel and where their bullets go, contender.ts: where they land, search and go). Everything else asks luck(). A new place needs a reason. */
  const MAY = { 'cars.ts': 1, 'contender.ts': 11, 'footballer.ts': 1, 'loadout.ts': 2, 'mind.ts': 4, 'muzzle.ts': 2, 'people.ts': 1, 'recoil.ts': 6, 'rival.ts': 17, 'soldier.ts': 1, 'squad.ts': 25 }
  const files = readdirSync(new URL('../games/engine-real', import.meta.url)).filter((f) => f.endsWith('.ts') && f !== 'luck.ts')
  const code = (f: string) => readFileSync(new URL(`../games/engine-real/${f}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')

  it('takes the chance of the run only for what decides something', () => {
    expect(Object.fromEntries(files.map((f) => [f, code(f).split('Math.random').length - 1]).filter(([, n]) => n))).toEqual(MAY)
    // Hidden in the library, it is the same chance.
    expect(files.filter((f) => /randomDirection|MathUtils\.rand/.test(code(f)))).toEqual([])
  })
  it('no bullet and no sight of a soldier goes by what the last picture showed', () => {
    expect(['loadout.ts', 'squad.ts', 'mind.ts', 'grenade.ts', 'rival.ts', 'contender.ts', 'parachute.ts', 'wide.ts'].filter((f) => /camera\.(matrixWorld|quaternion)|sprites\.veil/.test(code(f)))).toEqual([])
  })
  it('sets no timer of the run for work on pictures', () => {
    expect(files.filter((f) => /setTimeout|setInterval/.test(code(f)))).toEqual([])
  })
})

describe('smoke that hides people', () => {
  const screen: Drift = { wide: 0.8, up: [0, 0.45], out: [1.04, 3.38], rise: [0.5, 1.6], drag: 0.95, lift: 0, wind: 0.35, rush: 2.6, size: [0.9, 1.4], grow: 2.5, life: [8, 14], alpha: 0.72, fadeOut: 0.55, floor: 0 }
  const game = (active = true) => { const owned: { stop(): void }[] = [], ctx = { time: { now: 0 }, run: { active, own: (x: { stop(): void }) => owned.push(x) } }; return { ctx, owned, veil: new Veil(ctx as never) } }
  const V = (x: number, z: number) => new THREE.Vector3(x, 1.5, z), at = new THREE.Vector3(0, 0, 0)
  const grenade = (g: ReturnType<typeof game>, seconds = 8) => { const end = g.ctx.time.now + seconds; g.veil.add({ at, rate: 8, running: () => g.ctx.time.now < end, drift: screen }) }

  it('comes, hides and goes away again', () => {
    const g = game(); grenade(g)
    const see = (t: number) => { g.ctx.time.now = t; return g.veil.between(V(-10, 0), V(10, 0)) }
    expect(see(0)).toBeLessThan(0.3); expect(see(5)).toBeGreaterThan(0.9); expect(see(8)).toBeGreaterThan(0.9); expect(see(24)).toBe(0)
    expect(g.veil.between(V(-10, 12), V(10, 12))).toBe(0)
  })
  it('is the same however often somebody looks', () => {
    const often = game(), once = game(); grenade(often); grenade(once)
    for (let t = 0; t < 6; t += 1 / 60) { often.ctx.time.now = t; often.veil.between(V(-9, 2), V(8, -1)) }
    for (const t of [6, 7.5, 9, 12, 15]) { often.ctx.time.now = once.ctx.time.now = t; expect(often.veil.between(V(-9, 3), V(8, 2))).toBe(once.veil.between(V(-9, 3), V(8, 2))) }
  })
  it('does not reach into the next run, but smoke of the place is always there', () => {
    const g = game(false); g.veil.add({ at, rate: 8, drift: screen })
    const first = g.veil.between(V(-10, 0), V(10, 0)); expect(first).toBeGreaterThan(0.9)
    g.ctx.run.active = true; g.ctx.time.now = 3; g.veil.add({ at: new THREE.Vector3(0, 0, 30), rate: 8, drift: screen })
    g.ctx.time.now = 9; expect(g.veil.between(V(-10, 30), V(10, 30))).toBeGreaterThan(0.9)
    for (const o of g.owned) o.stop(); g.ctx.time.now = 0
    expect(g.veil.between(V(-10, 30), V(10, 30))).toBe(0); expect(g.veil.between(V(-10, 0), V(10, 0))).toBe(first)
  })
})
