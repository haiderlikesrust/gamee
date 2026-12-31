import { readFileSync } from 'node:fs'
import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { bone } from '../games/engine-real/wild/bones'
import { beastFile, openBeast } from '../games/engine-real/wild/coat'
import { Walker } from '../games/engine-real/wild/gait'
import { fenceOf, Held, onSkin, SPOTS, spotOf } from '../games/engine-real/wild/jaws'
import type { Pose, Stand } from '../games/engine-real/wild/types'
import { KINDS } from '../games/engine-real/wild/wild'

vi.mock('@ploot/engine', async () => await import('./hunt-engine'))

// A wolf has a running hind by the leg until she lies. The same way as wild.ts does it, only without a picture.
const Y = new THREE.Vector3(0, 1, 0), hills = (x: number, z: number) => 0.12 * (Math.sin(z * 0.31) + Math.sin(x * 0.4 + 1)), dt = 1 / 60
function body(kind: 'hind' | 'wolf', seed: number) {
  const s = KINDS[kind]!, raw = openBeast(new Uint8Array(readFileSync(`public/game-assets/real/wild/${s.file}`))), bones = beastFile(raw).bones, size = s.scale ?? 1, tempo = s.tempo ?? 1, walker = new Walker(s.gait, bones, seed), at = { x: 0, z: 0, yaw: 0 } as Stand; let fresh = true
  const world = (v: THREE.Vector3) => { v.multiplyScalar(size).applyAxisAngle(Y, at.yaw); v.x += at.x; v.y += hills(at.x, at.z); v.z += at.z; return v }
  const me = { raw, size, walker, at, world, pose: null as Pose | null, step(a: Stand) { Object.assign(at, a); const o: Stand = { ...a, x: a.x / size, z: a.z / size, speed: a.speed / size / tempo, way: a.way / size, since: a.since * tempo }; if (fresh) { fresh = false; walker.start(o) } me.pose = walker.step(dt * tempo, o, (x, z) => hills(x * size, z * size) / size) }, skin(v: number, out: THREE.Vector3) { onSkin(raw, bones, me.pose!, v, out, new THREE.Vector3()); world(out) } }
  return me
}
const mouth = KINDS.wolf!.gait.build!.mouth!
async function grab(side: 1 | -1, seed: number) {
  const { takedown } = await import('../games/templates/hunt/pack.js'), hind = body('hind', seed), wolf = body('wolf', 5), stand = (x: number, z: number, speed: number) => ({ x, z, yaw: 0, speed, way: 0, act: 'run', since: 3, fear: 0.9, look: NaN }) as Stand
  const make = (kind: string, id: number, size: number, at: Stand) => ({ kind, i: 0, size, at, old: { ...at }, herd: { id } }), d = make('hind', 1, hind.size, stand(0, 0, 7.4)), w = make('wolf', 2, wolf.size, stand(side * 1.3, -4.2, 8.5)), said: string[] = []
  const run = takedown({ land: { height: hills, near: () => [] }, deer: d, wolves: [w], side, say: (s: string) => said.push(s) }), spot = spotOf(hind.raw, SPOTS.leg, side), skin = new THREE.Vector3(), teeth = new THREE.Vector3(), r = { said, gap: 0, slip: 0, rise: 0, left: 0, down: 0, low: 9, ahead: 0, back: 0 }; let held: Held | null = null, last: number[] | null = null, low = 9
  for (let i = 0; i < 60 * 7.6; i++) {
    run.step(dt); hind.step(d.at); const g = w.at.grip, a = { ...w.at }
    if (g) { hind.skin(spot, skin); held ??= new Held(); const [root, neck] = wolf.walker.arm; held.place(dt, g, skin, d.at.x, d.at.z, a.yaw, neck * wolf.size * 0.97, root * wolf.size, a); held.floor = hills(skin.x, skin.z); wolf.walker.bite = held.aim(dt, g, skin, wolf.size, a.brace); if (wolf.pose) hind.walker.fences.set(0, fenceOf(wolf.pose, wolf.size, wolf.world, hind.size, hind.walker.fences.get(0) ?? null)) }
    wolf.step(a); const o = wolf.pose!.bones, h = [...wolf.pose!.hoofs]
    if (g && g.k >= 1) { teeth.set(mouth[0], mouth[1] - wolf.walker.frame.jaw * 0.09, mouth[2]).applyQuaternion(new THREE.Quaternion(o[63], o[64], o[65], o[66])); teeth.x += o[67]!; teeth.y += o[68]!; teeth.z += o[69]!; r.gap = Math.max(r.gap, wolf.world(teeth).distanceTo(skin)) }
    if (run.on > 1 && d.at.act !== 'fall') { r.low = Math.min(r.low, o[bone('chest1') * 7 + 5]! - o[bone('pelvis') * 7 + 5]!); const z = (l: number) => Math.sin(w.at.yaw) * (h[l * 4]! - a.x / wolf.size) + Math.cos(w.at.yaw) * (h[l * 4 + 2]! - a.z / wolf.size); r.ahead += Math.min(z(2), z(3)) / 100; r.back = Math.min(r.back, z(0), z(1)) }
    if (last) for (let l = 0; l < 4; l++) if (h[l * 4 + 3] && last[l * 4 + 3]) r.slip = Math.max(r.slip, Math.hypot(h[l * 4]! - last[l * 4]!, h[l * 4 + 2]! - last[l * 4 + 2]!) * wolf.size); last = h
    if (d.at.act === 'fall') { const y = hind.pose!.bones[bone('pelvis') * 7 + 5]! * hind.size; low = Math.min(low, y); r.rise = Math.max(r.rise, y - low) }
  }
  const b = hind.pose!.bones, x = (n: string) => b[bone(n) * 7 + 4]!; r.left = (x('hoofHL') + x('hoofHR') + x('hoofFL') + x('hoofFR')) / 4 - x('loin1'); r.down = b[bone('pelvis') * 7 + 5]! * hind.size; return r
}
describe('a wolf that holds a hind', () => {
  for (const [side, seed] of [[1, 3], [-1, 4], [1, 8], [-1, 11]] as const) it(`has its teeth in the skin until she lies, on its ${side > 0 ? 'left' : 'right'} (${seed})`, async () => {
    const r = await grab(side, seed); if (process.env.SAY) console.log(side, seed, JSON.stringify(r)); expect(r.said).toEqual(['grips', 'down', 'still']); expect(r.gap).toBeLessThan(0.005); expect(r.slip).toBeLessThan(0.002)
    // Dragged along: its hips lower than its shoulders, its fore paws against the pull, no leg left far behind.
    expect(r.low).toBeGreaterThan(0.05); expect(r.ahead).toBeGreaterThan(0.45); expect(r.back).toBeGreaterThan(-1)
    // She sinks and lies, away from the wolf with her legs towards it, and her hips do not come up again.
    expect(r.down).toBeLessThan(0.25); expect(r.rise).toBeLessThan(0.08); expect(r.left * side).toBeGreaterThan(0.3)
  })
})
