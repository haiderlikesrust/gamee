/**
 * The 44 joints of a red deer hind. Names, order and legs are those of the stag: she is drawn as tall as he is and made smaller in the game (KINDS in games/engine-real/wild/wild.ts), so hoofs, steps and fall need no numbers of their own.
 * Her own: a finer head with the eyes nearer together, long ears, no swollen throat.
 */
import { BONES as STAG, type Bone, type P3 } from '../stag/bones'
import { slim } from './shape'
const HEAD = new Set(['jaw', 'earL', 'earR', 'eyeL', 'eyeR', 'lidL', 'lidR'])
export const BONES: readonly Bone[] = STAG.map((b) => (HEAD.has(b.name) ? { ...b, at: slim(b.at) as P3 } : b.name === 'throat' ? { ...b, at: [0, 1.15, 0.765] as P3 } : b))
