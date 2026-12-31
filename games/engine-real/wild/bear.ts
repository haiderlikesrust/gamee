import { sizes, SKELETON } from './bones'
import type { GaitDials, Species, V3 } from './types'

// The brown bear: heavy, a hump of muscle over the shoulders, a head that swings low before him. He goes on the whole sole of his feet, both
// feet of a side nearly together, so his weight rolls from side to side; he does not trot. When he runs it is a round, rocking gallop, quicker than
// any man. He stands up on his hind legs to look. Drawn as tall as a deer and made small in the game. The living animal: withers 1.10 m, 2.00 m long.

const D = 1.5, m = (x: number, y: number, z: number): V3 => [x * D, y * D, z * D]
const ROLLS: GaitDials = {
  spring: 190, stride: 1, bounce: 0.75, walk: 1.5, trot: 3, run: 4.3, order: 'roll', horns: false, steps: [1.16, 1.05, 1.02], ground: 1.05, track: 0.86, flex: 1.15, hop: 0.3, curl: [0.85, 0.6], sole: [0.13, 0.2], sway: 1.5,
  build: {
    nose: m(0, -0.146, 0.275), mouth: m(0, -0.2, 0.24), face: -0.488, carry: [0, 0.7, 0.5, 0], side: 1.15, sag: 0.4, prey: true, tail: [0, 0.1], food: 0.2, sniff: [0.3, 0.12], dig: [-0.62, -0.85],
    heads: { still: [-0.02, -0.4], walk: [-0.26, -0.56], trot: [-0.2, -0.48], run: [-0.1, -0.42], alert: [0.34, -0.3], warn: [-0.12, -0.42], charge: [-0.16, -0.46], stalk: [-0.2, -0.4], howl: [0.2, 0], hurt: [-0.25, -0.6] },
    points: [
      [0, 0, 0, 0.21], [0, 0, 0, 0.21], [0, 0, 0, 0.36], [0, 0, 0, 0.14], [0, 0, 0, 0.21], [0, 0, 0, 0.21], [...m(0, 0.5, 0.36), 0.33], [0, 0, 0, 0.38], [...m(0, 0.52, -0.06), 0.36], [0, 0, 0, 0.31],
      [0, 0, 0, 0.26], [0, 0, 0, 0.21], [...m(0, 0.72, 1.15), 0.07], [...m(0.14, 1.02, 0.84), 0.07], [...m(-0.14, 1.02, 0.84), 0.07],
    ],
    hind: [0.17, 0.09, 0.07, 0.03], fore: [0.2, 0.14, 0.09, 0.07, 0.03],
  },
}
export const BEAR: Species = {
  kind: 'bear', plan: 'paw', file: 'bear.beast', withers: 1.1 * D, scale: 1 / D, tempo: 1.22, legs: sizes(SKELETON), gait: ROLLS, plain: true, heavy: 2,
  coat: { layers: [6, 12, 24], density: 1.25, clump: 1.9, sheen: 0.7, glow: 0.8, maps: { colour: 'bear-colour.webp', comb: 'bear-comb.webp' } },
  eye: { iris: ['#1a0d06', '#5a3417'], pupil: [0.0075, 0.0075], radius: 0.0225, lashes: 6, lids: [0.32, 0.7, 0.06] },
  zones: { hip: m(0, 0.6449, -0.5201), heart: m(0, 0.56, 0.3), half: m(0.17, 0.15, 0.18), trunk: [m(0, 0.68, -0.5), m(0, 0.7, 0.35), 0.3 * D], neck: [m(0, 0.8, 0.5), m(0, 0.8, 0.98), 0.17 * D], low: m(0, 0.32, 0.95), lies: 0.6, legs: 0.36 * D },
}
