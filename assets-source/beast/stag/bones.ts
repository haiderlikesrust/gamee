/**
 * The 44 joints of the red deer stag as the finished skin has them. Names and order are those of games/engine-real/wild/bones.ts (SKELETON); eyes, ears, jaw, tail and throat are moved to where they are in this body.
 * Metres; x to his left, y up from the ground, z forward; the square stand, every bone without a turn.
 */
export type P3 = readonly [number, number, number]
export type Bone = { name: string; parent: number; at: P3 }
type Row = readonly [string, string, number, number, number]
const MIDDLE: readonly Row[] = [
  ['pelvis', '', 0, 1.03, -0.455], ['loin1', 'pelvis', 0, 1.13, -0.24], ['loin2', 'loin1', 0, 1.13, -0.0771], ['chest1', 'loin2', 0, 1.115, 0.0979], ['chest2', 'chest1', 0, 1.085, 0.3],
  ['neck1', 'chest2', 0, 1.02, 0.58], ['neck2', 'neck1', 0, 1.115, 0.7], ['neck3', 'neck2', 0, 1.25, 0.767], ['neck4', 'neck3', 0, 1.393, 0.805], ['head', 'neck4', 0, 1.53, 0.84], ['jaw', 'head', 0, 1.478, 0.888],
  ['earL', 'head', 0.072, 1.554, 0.807], ['earR', 'head', -0.072, 1.554, 0.807], ['eyeL', 'head', 0.0715, 1.512, 0.940], ['eyeR', 'head', -0.0715, 1.512, 0.940], ['lidL', 'head', 0.0715, 1.512, 0.940], ['lidR', 'head', -0.0715, 1.512, 0.940],
  ['tail1', 'pelvis', 0, 1.13, -0.625], ['tail2', 'tail1', 0, 1.075, -0.665], ['tail3', 'tail2', 0, 1.01, -0.676], ['belly', 'loin2', 0, 0.74, -0.0379], ['throat', 'neck2', 0, 1.13, 0.80],
]
const HIND: readonly Row[] = [['thigh', 'pelvis', 0.1, 1.03, -0.455], ['shin', 'thigh', 0.122, 0.733, -0.335], ['cannon', 'shin', 0.098, 0.465, -0.59], ['pastern', 'cannon', 0.09, 0.11, -0.595], ['hoof', 'pastern', 0.09, 0.045, -0.555]]
const FORE: readonly Row[] = [['blade', 'chest2', 0.07, 1.17, 0.47], ['arm', 'blade', 0.115, 0.914, 0.645], ['forearm', 'arm', 0.105, 0.709, 0.485], ['cannon', 'forearm', 0.092, 0.409, 0.488], ['pastern', 'cannon', 0.085, 0.109, 0.478], ['hoof', 'pastern', 0.085, 0.045, 0.52]]
export const BONES: readonly Bone[] = (() => {
  const all: Row[] = [...MIDDLE]; ['HL', 'HR', 'FL', 'FR'].forEach((p, i) => { for (const [n, q, x, y, z] of i < 2 ? HIND : FORE) all.push([n + p, q === 'pelvis' || q === 'chest2' ? q : q + p, i % 2 ? -x : x, y, z]) })
  return all.map(([name, parent, x, y, z]) => ({ name, parent: all.findIndex((b) => b[0] === parent), at: [x, y, z] as const }))
})()
