import { SKELETON } from '../../../games/engine-real/wild/bones'
/**
 * The 44 joints of a brown bear. Names and order are those of the stag, the places are its own: a hump of muscle over the shoulders, short thick legs, and feet that lie flat on the ground from heel to claws (hock and wrist are heels here).
 * Written in metres of the living animal (withers 1.10 m, 2.00 m from nose to rump) and made as tall as a deer (`SIZE`), so that everything in the engine that is told in metres of a deer fits; the game makes it small again (KINDS in games/engine-real/wild/wild.ts).
 */
export const SIZE = 1.5
type P3 = readonly [number, number, number]
const MIDDLE: Record<string, P3> = { pelvis: [0, 0.6912, -0.5078], loin1: [0, 0.7496, -0.2687], loin2: [0, 0.7788, -0.0641], chest1: [0, 0.8177, 0.1504], chest2: [0, 0.8956, 0.4067], neck1: [0, 0.8688, 0.4955], neck2: [0, 0.8469, 0.6236], neck3: [0, 0.8445, 0.7469], neck4: [0, 0.8566, 0.8159], head: [0, 0.8761, 0.8899], jaw: [0, 0.7033, 0.9959], tail1: [0, 0.6254, -0.7444], tail2: [0, 0.5792, -0.7814], tail3: [0, 0.5403, -0.7937], belly: [0, 0.4259, -0.0173], throat: [0, 0.6352, 0.6557] }
const LEFT: Record<string, P3> = { ear: [0.1385, 0.972, 0.843], eye: [0.0649, 0.8448, 0.9996], lid: [0.0649, 0.8448, 0.9996], thighH: [0.1314, 0.6449, -0.5201], shinH: [0.1412, 0.3383, -0.4807], cannonH: [0.1339, 0.1217, -0.7148], pasternH: [0.1339, 0.0555, -0.6113], hoofH: [0.1339, 0.03, -0.5546], bladeF: [0.1387, 0.8785, 0.3106], armF: [0.1436, 0.6303, 0.5004], forearmF: [0.1436, 0.3797, 0.2712], cannonF: [0.1387, 0.146, 0.2859], pasternF: [0.1387, 0.072, 0.355], hoofF: [0.1387, 0.03, 0.4166] }
export const BONES = SKELETON.map((b) => { const side = b.name.slice(-1), p = MIDDLE[b.name] ?? LEFT[b.name.slice(0, -1)]!; return { name: b.name, parent: b.parent, at: [p[0] * (side === 'R' && !MIDDLE[b.name] ? -1 : 1) * SIZE, p[1] * SIZE, p[2] * SIZE] as P3 } })
/** Where the small parts of the model go in the atlas of the skin: four corners it leaves free. */
export const PLACES = { nose: { u: 0.258, v: 0.034, w: 0.179, h: 0.075 }, claw: { u: 0.7, v: 0.034, w: 0.24, h: 0.075 }, mouth: { u: 0.258, v: 0.412, w: 0.179, h: 0.075, of: [0, 0, 1, 0.5] as [number, number, number, number] }, lid_edge: { u: 0.7, v: 0.412, w: 0.1, h: 0.075 } }
