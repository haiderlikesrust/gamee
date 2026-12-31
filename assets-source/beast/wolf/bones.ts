import { SKELETON } from '../../../games/engine-real/wild/bones'
/**
 * The 44 joints of a grey wolf. Names and order are those of the stag, the places are its own: long legs under a narrow chest, big paws, a long neck that it carries level with its back.
 * Written in metres of the living animal (withers 0.78 m, 1.25 m from nose to rump) and made as tall as a deer (`SIZE`), so that everything in the engine that is told in metres of a deer fits; the game makes it small again (KINDS in games/engine-real/wild/wild.ts).
 */
export const SIZE = 1.64
type P3 = readonly [number, number, number]
const MIDDLE: Record<string, P3> = { pelvis: [0, 0.6418, -0.3389], loin1: [0, 0.6545, -0.1939], loin2: [0, 0.6636, -0.0437], chest1: [0, 0.6764, 0.0908], chest2: [0, 0.7055, 0.2358], neck1: [0, 0.7109, 0.2952], neck2: [0, 0.7364, 0.3686], neck3: [0, 0.7727, 0.4332], neck4: [0, 0.8218, 0.4786], head: [0, 0.8527, 0.5205], jaw: [0, 0.7618, 0.6149], tail1: [0, 0.6509, -0.4315], tail2: [0, 0.5382, -0.5118], tail3: [0, 0.3836, -0.5415], belly: [0, 0.4927, 0.021], throat: [0, 0.62, 0.4297] }
const LEFT: Record<string, P3> = { ear: [0.0691, 0.8891, 0.531], eye: [0.0387, 0.8361, 0.6111], lid: [0.0387, 0.8361, 0.6111], thighH: [0.0818, 0.6382, -0.3354], shinH: [0.0691, 0.4364, -0.2812], cannonH: [0.0673, 0.2473, -0.4909], pasternH: [0.0782, 0.0836, -0.5101], hoofH: [0.0782, 0.0275, -0.4699], bladeF: [0.0818, 0.7164, 0.2096], armF: [0.0818, 0.5764, 0.3266], forearmF: [0.0654, 0.4291, 0.2166], cannonF: [0.0654, 0.1527, 0.2306], pasternF: [0.0654, 0.0746, 0.2445], hoofF: [0.0654, 0.0275, 0.2795] }
export const BONES = SKELETON.map((b) => { const side = b.name.slice(-1), p = MIDDLE[b.name] ?? LEFT[b.name.slice(0, -1)]!; return { name: b.name, parent: b.parent, at: [p[0] * (side === 'R' && !MIDDLE[b.name] ? -1 : 1) * SIZE, p[1] * SIZE, p[2] * SIZE] as P3 } })
/** Where the small parts of the model go in the atlas of the skin: four corners it leaves free. */
export const PLACES = { nose: { u: 0.247, v: 0.033, w: 0.179, h: 0.075 }, claw: { u: 0.74, v: 0.033, w: 0.21, h: 0.075 }, mouth: { u: 0.247, v: 0.41, w: 0.179, h: 0.075, of: [0, 0, 1, 0.5] as [number, number, number, number] }, lid_edge: { u: 0.74, v: 0.41, w: 0.1, h: 0.075 } }
