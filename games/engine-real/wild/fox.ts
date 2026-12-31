import { sizes, SKELETON } from './bones'
import type { GaitDials, Species, V3 } from './types'

// The red fox: light, long legged, low in front, with a brush as long as its trunk. It trots wherever it goes, in one line and without a sound,
// the brush straight behind it, and it is gone in a few leaps. Drawn as tall as a deer and made small in the game like the boar.
// The living animal: withers 0.40 m, 0.72 m from nose to rump, 0.35 m of brush.

const D = 3.2, m = (x: number, y: number, z: number): V3 => [x * D, y * D, z * D]
const LIGHT: GaitDials = {
  spring: 230, stride: 1.02, bounce: 1.1, walk: 1.2, trot: 2, run: 6.2, order: 'bound', horns: false,
  build: {
    nose: m(0, -0.0575, 0.1375), face: -0.396, carry: [-0.3, 0.93, 0.5, 0], side: 1.25, sag: 0.8, light: true, tail: [0.1, 0.62],
    points: [
      [0, 0, 0, 0.13], [0, 0, 0, 0.13], [0, 0, 0, 0.19], [0, 0, 0, 0.1], [0, 0, 0, 0.16], [0, 0, 0, 0.16], [...m(0, 0.29, 0.15), 0.16], [0, 0, 0, 0.2], [...m(0, 0.31, -0.02), 0.2], [0, 0, 0, 0.17],
      [0, 0, 0, 0.13], [0, 0, 0, 0.12], [...m(0, 0.4, 0.425), 0.045], [...m(0.05, 0.5, 0.29), 0.05], [...m(-0.05, 0.5, 0.29), 0.05],
    ],
    hind: [0.085, 0.05, 0.045, 0.03], fore: [0.09, 0.06, 0.045, 0.045, 0.03],
  },
}
export const FOX: Species = {
  kind: 'fox', plan: 'paw', file: 'fox.beast', withers: 0.4 * D, scale: 1 / D, tempo: 1.9, legs: sizes(SKELETON), gait: LIGHT, plain: true,
  coat: { layers: [6, 12, 24], density: 1.05, clump: 1.7, sheen: 0.7, glow: 0.7, maps: { colour: 'fox-colour.webp', comb: 'fox-comb.webp' } },
  eye: { iris: ['#1d1007', '#5c3c18'], pupil: [0.0046, 0.0125], radius: 0.021, lashes: 6 },
  zones: { heart: m(0, 0.3, 0.09), half: m(0.045, 0.045, 0.065), trunk: [m(0, 0.33, -0.2), m(0, 0.32, 0.13), 0.075 * D], neck: [m(0, 0.36, 0.17), m(0, 0.42, 0.36), 0.05 * D], low: m(0, 0.11, 0.3), lies: 0.72, legs: 0.23 * D },
}
