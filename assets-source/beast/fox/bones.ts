import { SKELETON } from '../../../games/engine-real/wild/bones'
/**
 * The 44 joints of a red fox. Names and order are those of the stag, the places are its own: a long light trunk, long thin legs, a neck carried low, and a tail as long as the trunk.
 * Written in metres of the living animal (withers 0.40 m, 0.72 m from nose to rump) and made as tall as a deer (`SIZE`), so that everything in the engine that is told in metres of a deer fits; the game makes it small again (KINDS in games/engine-real/wild/wild.ts).
 */
export const SIZE = 3.2
type P3 = readonly [number, number, number]
const MIDDLE: Record<string, P3> = { pelvis: [0, 0.3509, -0.1993], loin1: [0, 0.3557, -0.1172], loin2: [0, 0.3569, -0.0364], chest1: [0, 0.3593, 0.0434], chest2: [0, 0.3629, 0.1231], neck1: [0, 0.3653, 0.1653], neck2: [0, 0.3784, 0.204], neck3: [0, 0.4048, 0.2439], neck4: [0, 0.4347, 0.2779], head: [0, 0.4575, 0.3095], jaw: [0, 0.3988, 0.3517], tail1: [0, 0.3365, -0.2497], tail2: [0, 0.2802, -0.3248], tail3: [0, 0.1784, -0.4057], belly: [0, 0.2599, 0.0176], throat: [0, 0.3054, 0.2169] }
const LEFT: Record<string, P3> = { ear: [0.0431, 0.4826, 0.2966], eye: [0.0265, 0.4417, 0.3494], lid: [0.0265, 0.4417, 0.3494], thighH: [0.0407, 0.3377, -0.2005], shinH: [0.0455, 0.2347, -0.1653], cannonH: [0.0383, 0.1258, -0.2884], pasternH: [0.0383, 0.0407, -0.2931], hoofH: [0.0383, 0.018, -0.2732], bladeF: [0.0431, 0.3689, 0.1137], armF: [0.0467, 0.297, 0.1794], forearmF: [0.0383, 0.2192, 0.109], cannonF: [0.0299, 0.0778, 0.1149], pasternF: [0.0299, 0.0407, 0.1196], hoofF: [0.0299, 0.018, 0.1384] }
export const BONES = SKELETON.map((b) => { const side = b.name.slice(-1), p = MIDDLE[b.name] ?? LEFT[b.name.slice(0, -1)]!; return { name: b.name, parent: b.parent, at: [p[0] * (side === 'R' && !MIDDLE[b.name] ? -1 : 1) * SIZE, p[1] * SIZE, p[2] * SIZE] as P3 } })
/** Where the small parts of the model go in the atlas of the skin: four corners it leaves free. */
export const PLACES = { nose: { u: 0.2605, v: 0.0295, w: 0.203, h: 0.083 }, claw: { u: 0.739, v: 0.0295, w: 0.225, h: 0.083 }, mouth: { u: 0.2605, v: 0.4065, w: 0.203, h: 0.083, of: [0, 0, 1, 0.5] as [number, number, number, number] }, lid_edge: { u: 0.739, v: 0.4065, w: 0.1, h: 0.083 } }
