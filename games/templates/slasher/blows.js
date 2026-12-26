import { MOVES } from './hero.js'

// How a blow was struck, in one short word, because with others every screen has to know it: whether it staggers, breaks a
// shield or throws somebody into the air. "slam-r-g2" is a slam in rage against crystal 2, "cut-s" a cut that met a shield.

const HOW = { ...MOVES, axe: { stagger: 0.9, axe: true }, rage: { stagger: 1.4, breaks: true }, up: { stagger: 1.6, breaks: true } }

/** o: { name, raged, shield, gem }. */
export const say = (o) => `${HOW[o.name] ? o.name : 'cut'}${o.raged ? '-r' : ''}${o.shield ? '-s' : ''}${o.gem >= 0 ? `-g${o.gem}` : ''}`

/** Back into { name, stagger, breaks, lift, axe, shield, gem }. gem is -1 without a crystal. */
export function read(word) {
  const [name, ...more] = String(word ?? 'cut').split('-'), { stagger, breaks, lift, axe } = HOW[name] ?? {}, raged = more.includes('r')
  return { name, stagger: raged ? Math.max(0.5, stagger ?? 0) : stagger, breaks: !!breaks, lift, axe: !!axe, shield: more.includes('s'), gem: Number(more.find((x) => x[0] === 'g')?.slice(1) ?? -1) }
}
