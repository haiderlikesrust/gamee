/**
 * What the parts of the hunting game agree on. Written once by the lead, then frozen: whoever needs a change asks.
 * Goes to games/engine-real/wild/types.ts. Plan: hunt-work/PLAN.md.
 */
import type { BufferGeometry, Camera, Object3D, Texture, Vector3 } from 'three'
import type { Grip } from './jaws'
import type { Maul } from './maul'
// World: x east, y up, z south, metres, seconds, radians. yaw = atan2(dx, dz). Local: x LEFT, y up, z forward. Legs: 0 left hind, 1 right hind, 2 left fore, 3 right fore.
// "Same everywhere" marks what decides something: it may use place, time and seed only, never quality, picture, sound or page time.

export type Kind = 'red' | 'hind' | 'calf' | 'roe' | 'boar' | 'moose' | 'hare' | 'fox' | 'wolf' | 'bear' | 'grouse'
export type Plan = 'hoof' | 'paw' | 'wing'
export type Act = 'graze' | 'drink' | 'lie' | 'alert' | 'walk' | 'trot' | 'run' | 'warn' | 'charge' | 'hurt' | 'fall' | 'still' | 'stalk' | 'howl' | 'tug' | 'sniff' | 'dig' // sniff: nose up in the wind. dig: a paw hooks under something and rolls it over. stalk, howl, tug (its teeth in something, braced against it): only beasts of prey
export type Zone = 'lungs' | 'neck' | 'body' | 'leg'
export type Step = 0 | 1 | 2 // quality: phone, laptop, strong PC

// ---- Land and places (E draws it, G and the rules ask it) ----
export interface Place { i: number; x: number; z: number; region: 0 | 1 | 2 | 3 | 4; kind: 'feed' | 'water' | 'bed' | 'pass'; cover: number; radius: number; to: readonly number[] } // radius: free of trunks
export interface Stage { place: number; sunYaw: number; hour: number; from: Vector3; far: boolean } // where the trail comes in; far: seen over 25 m against a light gap, else against dark wood
export interface Land { // same everywhere, runs in Node
  size: 1536; cells: 1024; edge: 700
  places: readonly Place[]; stages: readonly Stage[]; camps: readonly { x: number; z: number; yaw: number }[] // 0..3 alone, 0..7 in a match
  height(x: number, z: number): number // bilinear from the table, the same number for feet, bullets and people
  region(x: number, z: number): 0 | 1 | 2 | 3 | 4
  cover(x: number, z: number): number // share of view lost per metre
  floor(x: number, z: number): 'grass' | 'leaves' | 'needles' | 'wet' | 'rock' | 'thicket'
  trunk(from: Vector3, to: Vector3): number // way to the first trunk or rock, Infinity when free
}

// ---- One animal in the world (G writes, everybody reads) ----
export interface Stand { // written into, never allocated while playing
  x: number; z: number; yaw: number; speed: number
  way: number // metres walked since the leg began: phase of far bodies
  act: Act; since: number // seconds in this act
  fear: number // 0 calm .. 1 flight
  look: number // where head and ears turn, yaw in the world; NaN: nothing special
  side?: 1 | -1 | 0 // falling: it comes to lie on its left (1) or right side, its back on that side of it. 0 or nothing: the body decides
  grip?: Grip | null // a beast of prey that has its teeth in another animal
  pulled?: number // somebody hangs at its hind leg: how hard, plus on its left. That leg trails behind and does not step any more
  kick?: number // seconds since it began to strike out with the free hind leg. Nothing or 9: it does not
  brace?: number // a beast of prey that is dragged along by what it holds: 0 runs with it .. 1 all paws against it
  maul?: Maul | null // a beast of prey that leaps at a man, stands on him or is thrown off
  swat?: number // seconds since it struck out with a fore paw. Nothing or 9: it does not
  swing?: number // with which paw and at what: 1 the left at the ground, 2 the left at somebody before its chest, minus: the right
  tall?: number // stands up on its hind legs: 0 on all fours .. 1 upright. Told by the rules, so that a hit and the picture agree
  gore?: number // how much blood its muzzle has, 0 to 1
  wounds?: readonly Wound[] | null // where it bleeds. The last five are drawn
  eaten?: number // how much of it is gone, 0 to 1
  peel?: number // how far its hide is off, 0 to 1
}
export interface Animal { herd: number; i: number; kind: Kind; q: number; sex: 'male' | 'female' | 'young'; seed: number; giant: boolean } // q: trophy 0..1, same everywhere
export interface Herd { id: number; kind: Kind; size: number; gone: ReadonlySet<number>; rest: boolean; alarm: number }
export type Word = // everything that travels
  | { t: 'dice'; slot: number; n: number }
  | { t: 'startle'; herd: number; at: number; x: number; z: number; why: 'sense' | 'wolves' | 'call' }
  | { t: 'shot'; at: number; eye: [number, number, number]; dir: [number, number]; arm: 0 | 1; herd: number; i: number; hit: number; zone: Zone } // hit: time of impact
  | { t: 'hunt'; pack: number; herd: number; at: number }
export interface Herds {
  list: readonly Herd[]
  step(time: number): void // same everywhere, catches up by itself
  tell(w: Word, by: number): void // also words up to 0.5 s old
  one(herd: number, i: number, time: number, out: Stand): Stand
  about(herd: number, i: number): Animal
  near(x: number, z: number, radius: number, out: number[]): number[] // herd ids
  save(): Uint8Array; load(b: Uint8Array): void
}

// ---- Senses and shots (G and H) ----
export interface Hunter { x: number; y: number; z: number; pace: 0 | 1 | 2 | 3; low: 0 | 1 | 2; seat: number }
export interface Air { wx: number; wz: number; wind: number; rain: number; fog: number; light: number; hour: number } // wx, wz: where the wind blows to
export interface Sensed { sight: number; hear: number; smell: number; all: number }
export interface Body { heart: Vector3; half: [number, number, number]; neck: [Vector3, Vector3, number]; trunk: [Vector3, Vector3, number]; legs: number } // the short form: from Stand and Land alone, same everywhere
export interface Verdict { ok: boolean; zone: Zone; share: number; first: number } // share: 1, or 0.5 for two at once. first: seat

// ---- Bodies (A, B, C, D) ----
export interface LegSizes { hip: V3; femur: number; tibia: number; meta: number; blade: V3; scap: number; scapRest: number; humer: number; radius: number; cannon: number; past: number; h: number }
export interface GaitDials { spring: number; stride: number; bounce: number; walk: number; trot: number; run: number; order: 'deer' | 'heavy' | 'wolf' | 'bound' | 'roll'; /** false: a dead head has nothing to rest on but its cheek. */ horns?: boolean; /** Longer or shorter strides than `stride` in walk, trot and gallop. */ steps?: readonly [number, number, number]; /** How near the line under its middle the feet come down (1: as wide as in the stand; a deer 0.62). */ track?: number; /** The hind foot comes down in the print of the fore foot. */ prints?: boolean; /** What lies lower than this it steps over on its way instead of jumping; in flight everything is jumped. */ hop?: number; /** Share of a deer's time on the ground in the gallop: longer strides are flown, not walked. */ ground?: number; /** How far a lifted foot folds beside a hoof (1). A paw hangs loosely: it bends at the wrist, not over the toes. */ curl?: readonly [number, number]; /** How far the wrist bends at most (radians). */ wrist?: number; /** How much the back bends in the gallop beside a deer. */ flex?: number; /** Goes on its whole sole: hock and wrist are heels that lie on the ground, the leg above them is two bones. How far before hip and shoulder its toes stand on average, [hind, fore]. */ sole?: readonly [number, number]; /** How much hips and shoulders roll and swing in the walk beside a deer. */ sway?: number; /** For bodies that are no deer. */ build?: Build } // speeds in m/s
/** Measures of a body that is no deer, in metres of the drawn body (as tall as a deer; `scale` in Species makes it small). */
export interface Build {
  /** Tip of the nose from the joint of the head, and its angle over the horizon in the stand. */ nose: V3; face: number
  /** How it carries its head, out of what a deer would do: height angle of the neck = [0] + [1] * deer, nose = stand + [2] * (deer + 0.42) + [3], and how far it turns its head. */ carry: readonly [number, number, number, number]; side: number
  /** For the fall: places and thickness of the points of trunk and head (order and names as in fall.ts), thickness of the joints of hind and fore legs. */ points: readonly (readonly [x: number, y: number, z: number, thick: number])[]; hind: readonly number[]; fore: readonly number[]
  /** How far a carried trunk bends over his shoulders, beside a deer. */ sag: number
  /** A light body: its own legs do not spin it round while it falls. */ light?: boolean
  /** How much higher it carries its tail than a deer: standing and walking, in trot and gallop. */ tail?: readonly [number, number]
  /** Neck (its angle over the horizon) and nose (-0.35: as the body is drawn) by what it does, instead of `carry`: for one that goes with its head level with its back and only lifts it to look. */ heads?: Readonly<Record<'still' | 'walk' | 'trot' | 'run' | 'alert' | 'warn' | 'charge' | 'stalk' | 'howl' | 'hurt', readonly [neck: number, nose: number]>>
  /** Its nose in the wind, and at work with a paw (neck, nose). */ sniff?: readonly [number, number]; dig?: readonly [number, number]; /** How high over the ground grows what it eats (m). */ food?: number
  /** Between its front teeth, from the joint of the head. */ mouth?: V3
  /** Eats no grass: does not chew, stamp or scrape, growls when it warns. */ prey?: boolean
}
export type V3 = readonly [number, number, number]
export interface CoatDials { layers: readonly [number, number, number]; density: number; clump: number; sheen: number; glow: number; /** How far the hair on neck and back stands up when it threatens, 0 to 1. */ hackles?: number; maps: { colour: string; comb: string } } // colour: rgb + length; comb: direction, clump, wetness
export interface Species { kind: Kind; plan: Plan; file: string; withers: number; /** How much more earth flies under its feet than under a deer's. */ heavy?: number; legs: LegSizes; gait: GaitDials; coat: CoatDials; /** Its hide can be taken. */ hide?: boolean; antlers?: 'red' | 'roe' | 'moose'; /** How large it is beside the size its body is drawn in. */ scale?: number; /** Without mane and heavy neck. */ plain?: boolean; /** Made out of the grown body in the same file. */ young?: boolean; /** Small animals move quicker: time in its body runs so much faster (1 / root of scale). */ tempo?: number; eye?: { iris: readonly [string, string]; pupil: readonly [wide: number, high: number]; radius: number; lashes: number; lids?: readonly [upper: number, lower: number, slant: number] }; /** Where it can be hit, metres of the drawn body, when it is no deer. */ zones?: { /** Its hips, for one that stands up. */ hip?: V3; heart: V3; half: V3; trunk: readonly [V3, V3, number]; neck: readonly [V3, V3, number]; /** End of the neck zone with the nose on the ground. */ low: V3; /** How far all of it sinks when it lies. */ lies: number; legs: number } }
/** Blood in the coat: a place in the stand in metres of the body as it is drawn (a hit: seen from the animal, divided by its size), how far it spreads and how many seconds ago. */
export interface Wound { x: number; y: number; z: number; r: number; age: number }
/** Local to the animal, y from the ground. One array of numbers per bone: quaternion and place. */
export interface Pose { bones: Float32Array; hoofs: Float32Array; down: number } // hoofs: 4 x (x, y, z, 1 = on the ground), world. down: bits of feet that landed in this step
export interface Gait { // C. For bodies near the eye only: decides nothing
  start(at: Stand): void
  step(dt: number, at: Stand, ground: (x: number, z: number) => number): Pose
  sample(at: Stand, out: Pose): Pose // no memory: for baking and for far bodies
}
export interface BeastFile { levels: readonly BufferGeometry[]; shell: BufferGeometry; strips: BufferGeometry; shadow: BufferGeometry; bones: readonly { name: string; parent: number; at: V3 }[]; coat: { colour: Texture; comb: Texture } } // levels: 12,000 / 6,000 / 1,500 / 350 triangles
export interface Beast { // D
  object: Object3D; caster: Object3D // caster goes into renderer.shadow.movers
  level: 'hero' | 'near' | 'middle' | 'far' | 'dot'
  struck(zone: Zone, from: Vector3): void // flinch, uneven run, quiet fall
}
export interface Wild { // D. Draws everybody, is asked by nobody who decides
  load(kinds: readonly Kind[], progress?: (share: number) => void): Promise<void>
  frame(dt: number, time: number, eye: Camera): void // chooses versions by height on the screen
  beast(herd: number, i: number): Beast | null // null when nobody draws it
  budget: { triangles: number; hero: number; near: number; layers: number } // set by quality, then obeyed
  onStep?: (kind: Kind, x: number, z: number, speed: number) => void // twigs, hoofs, splashes
  dispose(): void
}

// ---- Forest (E) ----
export interface Grove {
  object: Object3D
  frame(eye: Camera): void
  fade: Vector3 | null // leaves nearer than 0.6 m to this eye vanish
  hour(h: number): void; season(s: 'autumn' | 'winter' | 'spring' | 'summer'): void
  dispose(): void
}
export interface Track { x: number; z: number; yaw: number; kind: Kind; age: number; depth: number }

// ---- Small hooks in shared engine files (F alone). Without them the other games look as before. ----
export interface EngineHooks {
  /** trees.ts, option of forest() and plant(): near and middle trees only when they or their shadow are in the picture; own ranges per step. */
  trees: { inView?: boolean; ranges?: readonly [near: number, middle: number][] }
  /** lens.ts and light.ts: cut-out leaves and fur write a fixed share of sunlight, so that the contact shade leaves no black dots. */
  share: (m: object, value?: number) => void
  /** lens.ts: how clear the air is, 0 today .. 1 clear. Goes up while somebody looks through a glass. */
  post: { glass: number }
  /** shadows.ts: the finest map lies round this ball instead of at the camera. For a glass. */
  shadow: { focus: { at: Vector3; radius: number } | null }
}

// ---- Exports of games/engine-real/wild ----
export interface WildParts {
  loadLand(o: { url: string }): Promise<Land>
  grove(ctx: unknown, land: Land, o: { season: 'autumn' | 'winter' | 'spring' | 'summer' }): Grove
  wild(ctx: unknown, land: Land, herds: Herds): Wild
  gait(s: Species): Gait
  shortBody(s: Species, at: Stand, land: Pick<Land, 'height'>, out: Body): Body
  antlers(kind: 'red' | 'roe' | 'moose', q: number, seed: number, level: 0 | 1 | 2): BufferGeometry
  tracks(ctx: unknown, land: Land): { show(list: readonly Track[]): void }
  rifle(ctx: unknown): { object: Object3D; bolt(share: number): void; kick(): void }
  bow(ctx: unknown): { object: Object3D; draw(share: number): void; loose(): void }
}
