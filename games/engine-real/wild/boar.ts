import { sizes, SKELETON } from './bones'
import type { GaitDials, Species, V3 } from './types'

// The wild boar: heavy before, light behind, a wedge of a head on hardly any neck, short legs. His body is drawn as tall as a deer's and made
// small in the game (scale); so everything that is told in metres of a deer still fits, and time runs quicker in him, as in every small animal.
// The living animal: withers 0.90 m, 1.60 m from nose to rump.

const D = 1.75, m = (x: number, y: number, z: number): V3 => [x * D, y * D, z * D]
const TROT: GaitDials = {
  // A short quick trot is what one sees of him; the gallop comes only when he flees or attacks.
  spring: 260, stride: 0.86, bounce: 0.8, walk: 1.2, trot: 2.1, run: 5.6, order: 'heavy', horns: false,
  build: {
    nose: m(0, -0.205, 0.358), face: -0.52, carry: [-0.92, 0.66, 0.55, -0.02], side: 0.85, sag: 0.55,
    points: [
      [0, 0, 0, 0.17], [0, 0, 0, 0.17], [0, 0, 0, 0.33], [0, 0, 0, 0.15], [0, 0, 0, 0.235], [0, 0, 0, 0.235], [...m(0, 0.45, 0.2), 0.25], [0, 0, 0, 0.37], [...m(0, 0.47, -0.06), 0.33], [0, 0, 0, 0.31],
      [0, 0, 0, 0.25], [0, 0, 0, 0.2], [...m(0, 0.4, 0.9), 0.085], [...m(0.1, 0.72, 0.57), 0.09], [...m(-0.1, 0.72, 0.57), 0.09],
    ],
    hind: [0.13, 0.075, 0.055, 0.02], fore: [0.15, 0.1, 0.065, 0.055, 0.02],
  },
}
export const BOAR: Species = {
  kind: 'boar', plan: 'hoof', file: 'boar.beast', withers: 0.9 * D, scale: 1 / D, tempo: 1.3, legs: sizes(SKELETON), gait: TROT, plain: true,
  coat: { layers: [6, 12, 24], density: 1.45, clump: 1.35, sheen: 1, glow: 0.7, maps: { colour: 'boar-colour.webp', comb: 'boar-comb.webp' } },
  eye: { iris: ['#120a05', '#2e1a0c'], pupil: [0.0085, 0.0085], radius: 0.02, lashes: 16 },
  zones: { heart: m(0, 0.45, 0.17), half: m(0.105, 0.11, 0.14), trunk: [m(0, 0.6, -0.48), m(0, 0.57, 0.22), 0.215 * D], neck: [m(0, 0.62, 0.36), m(0, 0.52, 0.72), 0.13 * D], low: m(0, 0.2, 0.68), lies: 0.5, legs: 0.36 * D },
}
