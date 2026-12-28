/**
 * What the parts of the realistic race agree on. Written once, then frozen: whoever needs a change asks the lead.
 * The plan behind it: PLAN.md of the racing work, part 6.
 */
import type { BufferGeometry, Object3D, Quaternion, Scene, Texture, Vector3, CubeTexture } from 'three'
// World: x east, y up, z south, metres, seconds, radians. yaw = atan2(dx, dz). Local: x LEFT, y up, z forward.
// side > 0 is LEFT of the direction of travel. bend > 0 turns left. turn input: +1 = RIGHT.
export type Kind = 'car' | 'bike' | 'boat' | 'plane'
export const Ground = { asphalt: 0, kerb: 1, gravel: 2, grass: 3, water: 4, air: 5 } as const
export type Ground = (typeof Ground)[keyof typeof Ground]

export interface Spot { // reused by the caller, never allocated by at()
  i: number // last sample; -1 = search everything
  s: number; side: number; y: number // metres along 0..length; metres left; height of the surface
  yaw: number; bend: number // heading of the course; 1/metres
  nx: number; ny: number; nz: number // unit normal of the surface
  ground: Ground; grip: number
}
export interface Gate { s: number; at: Vector3; yaw: number; half: number; low: number; high: number }  // low, high: heights in the world
export interface Wall { depth: number; nx: number; ny: number; nz: number; s: number } // depth > 0: so far inside; normal points out

export interface Course { // B, no three.js scene, runs in Node
  kind: 'road' | 'boat' | 'air'; length: number; step: number; count: number
  xs: Float32Array; ys: Float32Array; zs: Float32Array; yaws: Float32Array; bends: Float32Array
  at(x: number, z: number, out: Spot): Spot
  point(s: number, side: number, out: Vector3): Vector3
  half(s: number): number // asphalt from the middle: 5, 6 at the start
  gates: readonly Gate[]
  grid(place: number): { s: number; side: number; at: Vector3; yaw: number } // 0..7
  touch(from: Vector3, to: Vector3, radius: number, out: Wall): boolean // swept: rails, parapets, tunnel, arch, pylons
  dim(s: number): number // share of the sky: 1 open, 0.05 tunnel
  stretch(s: number): 'open' | 'bridge' | 'tunnel' | 'wood' | 'town'
}

export interface CoastData { size: 3072; cells: 1024; heights: Int16Array; unit: 0.02; kinds: Uint8Array; far: Int16Array }  // row by row, z then x, from -1536
export interface Coast { // A
  data: CoastData; object: Object3D
  height(x: number, z: number): number // bilinear, the same number that physics uses
  kind(x: number, z: number): number; depth(x: number, z: number): number
  sun: Texture // R32F 1024: lowest height in metres that sees the sun
  bakeSun(direction: Vector3): void; dispose(): void
}

export interface HeroData { levels: BufferGeometry[]; far: BufferGeometry; shadow: BufferGeometry; sockets: Record<string, [number, number, number]> }
export interface HeroState { // written every step by the template
  speed: number; steer: number; gas: number; brake: number; rpm: number // m/s; rad; 0..1; 0..1; 0..1 of the red line
  travel: ArrayLike<number>; spin: ArrayLike<number> // m up; rad turned. Order: front left, front right, rear left, rear right
  lean: number; dirt: number; body: number; wet: number; flaps: readonly [number, number, number] // aileron, elevator, rudder -1..1
}
export interface Livery { base: number; second: number; band: number; number: number; logo?: Texture; gold?: boolean }
export interface Hero { // D
  object: Object3D; caster: Object3D; half: Vector3; middle: Vector3 // box for blur and contact, local
  level(n: 0 | 1 | 2 | 3): void; paint(o: Livery): void; update(dt: number, s: HeroState): void
  dent(at: Vector3, strength: number): void; mend(): void; dispose(): void
}

export interface Mirror { // E
  scene: Scene; cube: CubeTexture; size: number
  add(g: BufferGeometry, place?: Object3D): Object3D // needs a colour attribute with finished light
  boxes(list: readonly { object: Object3D; half: Vector3; color: number }[]): void
  follow(at: Vector3, dim: number): void // once a picture
  dispose(): void
}
export interface BlurBox { object: Object3D; half: Vector3; middle: Vector3; own: boolean } // F: renderer.post.boxes: BlurBox[] (at most 9)
export interface ContactShade { set(i: number, object: Object3D, half: Vector3, wheels: readonly Vector3[], up: number): void; count: number }

export interface Wake { stamp(x: number, z: number, yaw: number, width: number, power: number): void; update(dt: number, at: Vector3): void; map: Texture; area: { x: number; z: number; size: 128 } }
export interface VoiceState { rpm: number; load: number; slip: number; speed: number; wind: number; ground: Ground; dim: number; at: Vector3; velocity: Vector3 }
export interface EngineVoice { set(s: VoiceState): void; shift(up: boolean): void; hit(strength: number): void; stop(): void }
