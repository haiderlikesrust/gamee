import { sizes, SKELETON } from './bones'
import type { GaitDials, Species, V3 } from './types'

// The grey wolf: long legs under a narrow chest, big paws, a heavy collar. On its way it trots, for hours: the head level with a back that
// hardly moves, both feet of a side nearly on one line, the hind foot in the print of the fore foot. Only in the gallop the back bends, more than a deer's.
// Drawn as tall as a deer and made small in the game. The living animal: withers 0.78 m, 1.25 m from nose to rump, 0.4 m of tail.

const D = 1.64, m = (x: number, y: number, z: number): V3 => [x * D, y * D, z * D]
const ENDLESS: GaitDials = {
  spring: 240, stride: 1, bounce: 0.3, walk: 1.3, trot: 2, run: 6.2, order: 'wolf', horns: false, steps: [0.86, 1.08, 1.06], ground: 0.8, track: 0.52, prints: true, flex: 1.45, hop: 0.4, curl: [0.5, 0.45], wrist: 1.05,
  build: {
    nose: m(0, -0.0955, 0.24), mouth: m(0, -0.119, 0.222), face: -0.387, carry: [0, 0.7, 0.5, 0], side: 1.3, sag: 0.75, tail: [-0.04, 0.3], prey: true,
    heads: { still: [0.5, -0.38], walk: [0.05, -0.42], trot: [0.0, -0.4], run: [0.16, -0.3], alert: [0.78, -0.33], warn: [-0.12, -0.36], charge: [0.05, -0.28], stalk: [-0.22, -0.28], howl: [0.98, 0.62], hurt: [0.1, -0.5] },
    points: [
      [0, 0, 0, 0.12], [0, 0, 0, 0.12], [0, 0, 0, 0.18], [0, 0, 0, 0.08], [0, 0, 0, 0.16], [0, 0, 0, 0.16], [...m(0, 0.46, 0.24), 0.15], [0, 0, 0, 0.21], [...m(0, 0.5, -0.04), 0.19], [0, 0, 0, 0.18],
      [0, 0, 0, 0.13], [0, 0, 0, 0.12], [...m(0, 0.757, 0.755), 0.045], [...m(0.09, 0.92, 0.53), 0.05], [...m(-0.09, 0.92, 0.53), 0.05],
    ],
    hind: [0.085, 0.045, 0.045, 0.03], fore: [0.1, 0.06, 0.045, 0.045, 0.03],
  },
}
export const WOLF: Species = {
  kind: 'wolf', plan: 'paw', file: 'wolf.beast', withers: 0.78 * D, scale: 1 / D, tempo: 1.28, legs: sizes(SKELETON), gait: ENDLESS, plain: true,
  coat: { layers: [6, 12, 24], density: 1.7, clump: 1.25, sheen: 0.65, glow: 0.65, hackles: 1, maps: { colour: 'wolf-colour.webp', comb: 'wolf-comb.webp' } },
  eye: { iris: ['#191209', '#6a5530'], pupil: [0.0052, 0.0052], radius: 0.0168, lashes: 6, lids: [0.4, 0.8, 0.17] },
  zones: { heart: m(0, 0.55, 0.19), half: m(0.075, 0.085, 0.11), trunk: [m(0, 0.62, -0.36), m(0, 0.6, 0.2), 0.14 * D], neck: [m(0, 0.68, 0.3), m(0, 0.8, 0.55), 0.09 * D], low: m(0, 0.2, 0.55), lies: 0.62, legs: 0.42 * D },
}
