import { SKELETON } from '../../../games/engine-real/wild/bones'
/**
 * The 44 joints of a wild boar. Names and order are those of the stag, the places are his own: long low trunk, the root of the neck as high as the skull, short legs.
 * Written in metres of the living animal (withers 0.90 m, 1.60 m from nose to rump) and made as tall as a deer (`SIZE`), so that everything in the engine that is told in metres of a deer fits; the game makes him small again (KINDS in games/engine-real/wild/wild.ts).
 */
export const SIZE = 1.75
type P3 = readonly [number, number, number]
const MIDDLE: Record<string, P3> = {
  pelvis: [0, 0.571, -0.4547], loin1: [0, 0.645, -0.258], loin2: [0, 0.66, -0.087], chest1: [0, 0.675, 0.085], chest2: [0, 0.67, 0.215], neck1: [0, 0.64, 0.345], neck2: [0, 0.632, 0.408], neck3: [0, 0.622, 0.468], neck4: [0, 0.612, 0.527], head: [0, 0.6, 0.588], jaw: [0, 0.47, 0.665],
  tail1: [0, 0.628, -0.605], tail2: [0, 0.526, -0.676], tail3: [0, 0.408, -0.698], belly: [0, 0.36, -0.055], throat: [0, 0.4205, 0.469],
}
const LEFT: Record<string, P3> = {
  ear: [0.1036, 0.7517, 0.5664], eye: [0.0649, 0.6236, 0.6703], lid: [0.0649, 0.6236, 0.6703],
  thighH: [0.1016, 0.571, -0.4547], shinH: [0.1178, 0.3474, -0.3817], cannonH: [0.0995, 0.2072, -0.611], pasternH: [0.0935, 0.08, -0.6215], hoofH: [0.0935, 0.0257, -0.591],
  bladeF: [0.1, 0.665, 0.2], armF: [0.128, 0.455, 0.335], forearmF: [0.1097, 0.3271, 0.1888], cannonF: [0.0914, 0.158, 0.204], pasternF: [0.0914, 0.08, 0.215], hoofF: [0.0914, 0.0257, 0.2706],
}
export const BONES = SKELETON.map((b) => { const side = b.name.slice(-1), p = MIDDLE[b.name] ?? LEFT[b.name.slice(0, -1)]!; return { name: b.name, parent: b.parent, at: [p[0] * (side === 'R' && !MIDDLE[b.name] ? -1 : 1) * SIZE, p[1] * SIZE, p[2] * SIZE] as P3 } })
/** Where the small parts of the model go in the atlas of the skin: four corners it leaves free. */
export const PLACES = { nose: { u: 0.2495, v: 0.0295, w: 0.231, h: 0.083 }, hoof: { u: 0.7165, v: 0.0295, w: 0.2145, h: 0.083 }, mouth: { u: 0.2495, v: 0.4065, w: 0.231, h: 0.083, of: [0, 0, 1, 0.5] }, tusk: { u: 0.7165, v: 0.4065, w: 0.1, h: 0.083 }, lid_edge: { u: 0.825, v: 0.4065, w: 0.1, h: 0.083 } }
