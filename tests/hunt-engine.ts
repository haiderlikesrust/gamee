// The engine as far as a hunt without a picture needs it.
export * from '../games/engine/index'
export { shortBody, newBody } from '../games/engine-real/wild/short'
export { readLand } from '../games/engine-real/wild/land'
import { BEAR } from '../games/engine-real/wild/bear'
import { BOAR } from '../games/engine-real/wild/boar'
import { FOX } from '../games/engine-real/wild/fox'
import { WOLF } from '../games/engine-real/wild/wolf'
export const WILD_KINDS = { red: { withers: 1.28 }, boar: BOAR, fox: FOX, wolf: WOLF, bear: BEAR }

// Hunter and animals as they move, only without a coat and without a picture: hunter.js of the game moves this one like the real one.
import { readFileSync } from 'node:fs'
import { Group, MeshStandardMaterial, Object3D, Quaternion, Vector3, Vector4 } from 'three'
import { beastFile, openBeast } from '../games/engine-real/wild/coat'
import { SKELETON } from '../games/engine-real/wild/bones'
import { Walker as Gait } from '../games/engine-real/wild/gait'
import { cutOf, Pelt, type Cut } from '../games/engine-real/wild/hide'
import { Body, Pose } from '../games/engine-real/wild/hunterbody'
import { hunterFile } from '../games/engine-real/wild/hunterfile'
import { grips } from '../games/engine-real/wild/rifle'
import { KINDS } from '../games/engine-real/wild/wild'
import { young } from '../games/engine-real/wild/young'
export { Mover as HunterMove } from '../games/engine-real/wild/huntermove'
export { Hides } from '../games/engine-real/wild/skinning'
export { angleDelta } from '../games/engine/index'
const ASSETS = 'public/game-assets/real/wild/', none = () => ({ frame() {}, fire() {} })
export const hunterFire = none, hunterTracks = (_stir: unknown, _body: unknown, move: { onStep: unknown }) => { move.onStep = () => {}; return () => {} }
export const Hunter = { async load() {
  const real = globalThis.fetch; globalThis.fetch = (async () => new Response(readFileSync(ASSETS + 'hunter.body'))) as typeof fetch; let file; try { file = await hunterFile() } finally { globalThis.fetch = real }
  const body = new Body(file, new Float32Array(file.names.length * 16)), pose = new Pose()
  return { object: new Group(), pose, hold: grips(), rifle: { loose() {} }, body: Object.assign(body, { settle() {} }), gun: { at: new Vector3(0, 1.1, 0.25), turn: new Quaternion(), open: 0, pull: 0, hung: false }, apply(_dt: number, ground: (x: number, z: number) => number) { const o = body.origin.set(pose.hips.at.x, 0, pose.hips.at.z); o.y = ground(o.x, o.z); body.limbs(pose) } }
} }
const cuts = new Map<string, Cut>()
/** The body of an animal the way wild.ts moves it: size, tempo and the ground for its size. */
export function creature(kind: keyof typeof KINDS, seed: number, q = 0.5) {
  const s = KINDS[kind]!, b = readFileSync(ASSETS + s.file), own = openBeast(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer), gait = new Gait(s.gait, beastFile(s.young ? young(own) : own).bones, seed), size = (s.scale ?? 1) * (0.94 + 0.12 * q), tempo = s.tempo ?? 1; let fresh = true
  /** Its hide, as wild.ts gives it, only that nobody paints it. */ let last: Pelt | null = null; const object = new Object3D(), hide = () => { const raw = own, b = gait.pose.bones, n = SKELETON.findIndex((q) => q.name === 'loin1') * 7, top = new Vector3(1, 0, 0).applyQuaternion(new Quaternion(b[n], b[n + 1], b[n + 2], b[n + 3])).y > 0 ? 1 : -1; if (!s.hide) return null; let cut = cuts.get(kind); if (!cut) cuts.set(kind, (cut = cutOf(raw))); return (last = new Pelt(raw, { file: beastFile(raw), loose: () => ({ skin: new MeshStandardMaterial(), fur: new MeshStandardMaterial(), uniforms: { uFur: { value: new Vector4() } } }) } as any, cut, top, size, 3)) }
  return { get pose() { return (gait as any).pose }, object, hide, get pelt() { return last }, size, gait, /** Its head in the world. */ head(a: any, ground: (x: number, z: number) => number) { const b = (gait as any).pose.bones as Float32Array, n = SKELETON.findIndex((s) => s.name === 'head') * 7 + 4; return new Vector3(b[n], b[n + 1], b[n + 2]).applyAxisAngle(new Vector3(0, 1, 0), a.yaw).multiplyScalar(size).add(new Vector3(a.x, ground(a.x, a.z), a.z)) }, held: (h: any) => gait.held(h, size), middle: (at: Vector3, turn: Quaternion) => gait.middle(at, turn, size), struck: (zone: any, from: Vector3) => gait.struck(zone, from),
    step(dt: number, a: any, ground: (x: number, z: number) => number) { const o = { ...a, x: a.x / size, z: a.z / size, speed: a.speed / size / tempo, way: a.way / size, since: a.since * tempo }; if (fresh) { fresh = false; gait.start(o) } object.position.set(a.x, ground(a.x, a.z), a.z); object.rotation.y = a.yaw; object.scale.setScalar(size); object.updateMatrixWorld(true); return gait.step(dt * tempo, o, (x, z) => ground(x * size, z * size) / size) } }
}
