import * as THREE from 'three'
import { CREATURES, lerp, mix, shade, TAU, type CreatureColors, type CreatureDef } from './creatures-kit'
import type { Vec3 } from './math'
import type { Motion, RigSculpt } from './rig'
import type { Ring } from './sculpt'

// Fliers, spirits, slimes, plants and machines.

const IVORY = '#f3e9d6'
type Section = readonly [number, number, number, number, number]
/** The same shape on both sides. The right one is a true mirror image. */
const both = (s: RigSculpt, fn: (q: 1 | -1, n: 'L' | 'R') => void) => s.mirror((q) => s.group({ scale: [q, 1, 1] }, () => fn(q, q > 0 ? 'L' : 'R')))
/** Wing beat for a two-part wing. rest is the angle it glides at. */
const beat = (r: Motion, rate: number, reach: number, rest: number) => {
  const w = r.t * rate + r.seed, D = r.dead, f = Math.sin(w), g = Math.sin(w - 1)
  for (const [n, q] of [['L', 1], ['R', -1]] as const) r.rot(`wing${n}`, 0, q * D * 0.6, q * (rest + f * reach) * (1 - D) + q * D * 0.9).rot(`tip${n}`, 0, 0, q * (-rest * 0.7 + g * reach * 0.8) * (1 - D) - q * D * 1.4)
  return w
}

CREATURES.bird = {
  colors: { main: '#3f8fd8', trim: '#fff1dc', dark: '#24508f', glow: '#ffb52e' }, radius: 0.25, height: 0.4, gait: [4, 3], air: true, reach: 1,
  crest: [[0, 0.13, 0, 0.12, 'body'], [0, 0.1, -0.1, 0.1, 'body']],
  draw(s, C) {
    s.joint('body', [0, 0, 0], null).joint('head', [0, 0.07, 0.13]).joint('tail', [0, 0.02, -0.16])
    s.loft([{ at: [0, 0.02, -0.22], w: 0.03, d: 0.025 }, { at: [0, 0, -0.12], w: 0.085, d: 0.08 }, { at: [0, 0, 0.02], w: 0.115, d: 0.115 }, { at: [0, 0.04, 0.13], w: 0.09, d: 0.09 }], { color: C.main, seg: 18 }); s.ball([0.092, 0.09, 0.14], { at: [0, -0.035, 0.03], color: C.trim })
    s.paint({ bone: 'head' }); s.ball([0.092, 0.09, 0.092], { at: [0, 0.1, 0.17], color: C.main, seg: 18 }); s.ball([0.07, 0.05, 0.05], { at: [0, 0.07, 0.215], color: C.trim }); s.loft([{ at: [0, 0.095, 0.24], w: 0.028, d: 0.026 }, { at: [0, 0.08, 0.34], w: 0.004 }], { color: C.glow, seg: 10 }); s.spike([0, 0.175, 0.17], [0, 0.25, 0.09], 0.022, { color: C.dark, bend: [0, 0.01, 0.02] })
    s.eyes(0.062, 0.12, 0.222, 0.018, { turn: 0.75, ...(C.boss && { glow: C.glow }) })
    for (let i = -1; i <= 1; i++) s.loft([{ at: [i * 0.018, 0.02, -0.17], w: 0.025, d: 0.012 }, { at: [i * 0.055, 0.03, -0.34], w: 0.036, d: 0.01 }, { at: [i * 0.065, 0.03, -0.39], w: 0.012, d: 0.005 }], { color: i ? C.dark : C.main, bone: 'tail', seg: 8 })
    both(s, (q, n) => {
      s.joint(`wing${n}`, [q * 0.09, 0.05, 0.03]).joint(`tip${n}`, [q * 0.3, 0.06, 0.02], `wing${n}`)
      s.slab([[0.07, 0.05, 0.0, 0.1, 0.022], [0.2, 0.06, 0.0, 0.115, 0.018], [0.31, 0.06, 0.0, 0.1, 0.014]], { color: C.main, bone: `wing${n}` }); s.slab([[0.29, 0.06, 0, 0.1, 0.014], [0.43, 0.055, -0.035, 0.075, 0.01], [0.55, 0.05, -0.09, 0.03, 0.005]], { color: C.dark, bone: `tip${n}` }); s.slab([[0.1, 0.043, -0.075, 0.05, 0.012], [0.3, 0.05, -0.08, 0.045, 0.01]], { color: C.dark, bone: `wing${n}`, seg: 8 })
      s.capsule(0.01, 0.06, { at: [0.035, -0.115, -0.06], rot: [0.9, 0, 0], color: C.glow, seg: 6 })
    })
  },
  pose(r) { const fast = Math.min(1, r.speed * 0.12), w = beat(r, 15 - fast * 4, 0.75 - fast * 0.3, 0.16); r.shift('body', 0, -Math.sin(w) * 0.035, r.at * 0.2).rot('body', r.leanX * 0.6 - 0.12 + r.at * 0.3 + r.dead * 2.6, 0, r.leanZ).rot('head', 0.1 - r.leanX * 0.5, Math.sin(r.t * 0.9 + r.seed) * 0.25).rot('tail', Math.sin(w) * 0.12) },
}

CREATURES.bat = {
  colors: { main: '#5d4a7d', trim: '#9a6fb0', dark: '#2f2542', glow: '#ff5a6a' }, radius: 0.35, height: 0.5, gait: [4, 3], air: true, reach: 1.4,
  crest: [[0, 0.24, -0.04, 0.16, 'body'], [0.1, 0.2, -0.1, 0.13, 'body'], [-0.1, 0.2, -0.1, 0.13, 'body']],
  draw(s, C) {
    s.joint('body', [0, 0, 0], null); s.ball([0.2, 0.19, 0.18], { color: C.main, seg: 20 }); s.puff([0.3, 0.22, 0.22], { at: [0, -0.08, 0.08], color: shade(C.main, 0.14), detail: 2 })
    both(s, (q, n) => {
      s.loft([{ at: [0.09, 0.13, 0.04], w: 0.075, d: 0.03 }, { at: [0.15, 0.26, 0.03], w: 0.07, d: 0.026 }, { at: [0.19, 0.4, 0], w: 0.01, d: 0.008 }], { color: C.main, seg: 10 }); s.loft([{ at: [0.1, 0.15, 0.066], w: 0.045, d: 0.014 }, { at: [0.15, 0.25, 0.052], w: 0.042, d: 0.012 }, { at: [0.18, 0.34, 0.02], w: 0.008 }], { color: C.trim, seg: 8 })
      s.ball([0.042, 0.034, 0.024], { at: [0.075, 0.045, 0.165], rot: [0, 0.3, 0.4], color: C.glow, glow: 4.5 }); s.spike([0.04, -0.045, 0.17], [0.038, -0.11, 0.18], 0.013, { color: '#ffffff', seg: 6 }); s.loft([{ at: [0.05, -0.16, 0], w: 0.022 }, { at: [0.055, -0.235, 0.03], w: 0.012 }], { color: C.dark, seg: 6 })
      s.joint(`wing${n}`, [q * 0.16, 0.04, 0]).joint(`tip${n}`, [q * 0.5, 0.16, 0.02], `wing${n}`)
      // Arm bones over a thin skin with a scalloped edge.
      const W = `wing${n}`, T = `tip${n}`, skin: [Section[], string][] = [[[[0.13, 0.03, -0.07, 0.14, 0.012], [0.24, 0.07, -0.08, 0.13, 0.01], [0.33, 0.1, -0.11, 0.19, 0.009], [0.42, 0.13, -0.08, 0.14, 0.009], [0.51, 0.16, -0.1, 0.17, 0.008]], W], [[[0.49, 0.16, -0.1, 0.17, 0.008], [0.58, 0.14, -0.08, 0.12, 0.008], [0.67, 0.11, -0.13, 0.15, 0.007], [0.76, 0.08, -0.12, 0.09, 0.006], [0.88, 0.03, -0.2, 0.03, 0.005]], T]]
      for (const [k, b] of skin) s.slab(k, { color: C.trim, bone: b, seg: 8 })
      s.tube([[0.14, 0.04, 0.02], [0.32, 0.12, 0.09], [0.5, 0.165, 0.07]], 0.017, { color: C.dark, bone: W, seg: 6 }); s.tube([[0.5, 0.165, 0.07], [0.7, 0.12, 0], [0.9, 0.03, -0.2]], (t) => lerp(0.016, 0.006, t), { color: C.dark, bone: T, seg: 6 }); s.tube([[0.5, 0.165, 0.07], [0.6, 0.13, -0.1], [0.67, 0.11, -0.28]], 0.008, { color: C.dark, bone: T, seg: 5 }); s.spike([0.5, 0.17, 0.07], [0.52, 0.24, 0.12], 0.014, { color: IVORY, bone: W, seg: 5 })
    })
  },
  pose(r) { const w = beat(r, 12, 0.8, 0.1); r.shift('body', 0, -Math.sin(w) * 0.07, r.at * 0.35).rot('body', r.leanX + r.at * 0.35 - r.hurt * 0.5 + r.dead * 1.8, r.dead * 2, r.leanZ) },
}

CREATURES.dragon = {
  colors: { main: '#d0453a', trim: '#f2c97a', dark: '#6b2230', glow: '#ff9a2e' }, radius: 1, height: 1.6, gait: [2, 1.5], air: true, reach: 3.6, fine: 0.6,
  crest: [[0, 0.32, 0.3, 0.3, 'body'], [0, 0.32, -0.05, 0.32, 'body'], [0, 0.26, -0.4, 0.28, 'tail1'], [0, 1.06, 1.12, 0.26, 'head']],
  draw(s, C) {
    s.joint('body', [0, 0, 0], null).joint('neck1', [0, 0.12, 0.5]).joint('neck2', [0, 0.46, 0.82], 'neck1').joint('head', [0, 0.8, 1], 'neck2').joint('jaw', [0, 0.72, 1.08], 'head').joint('tail1', [0, 0, -0.55]).joint('tail2', [0, -0.04, -1.1], 'tail1').joint('tail3', [0, -0.02, -1.65], 'tail2')
    s.loft([{ at: [0, 0.02, -0.6], w: 0.17, d: 0.18, bone: 'tail1' }, { at: [0, 0, -0.3], w: 0.29, d: 0.29 }, { at: [0, 0, 0.1], w: 0.33, d: 0.34 }, { at: [0, 0.06, 0.42], w: 0.27, d: 0.29 }, { at: [0, 0.2, 0.62], w: 0.18, d: 0.2, bone: 'neck1' }, { at: [0, 0.46, 0.82], w: 0.135, d: 0.15, bone: [['neck1', 0.5], ['neck2', 0.5]] }, { at: [0, 0.72, 0.95], w: 0.12, d: 0.13, bone: 'neck2' }, { at: [0, 0.84, 1.02], w: 0.115, d: 0.115, bone: 'head' }], { color: C.main, seg: 20 })
    // Banded belly up to the chin.
    for (const [y, z, w, a, b] of [[-0.26, -0.3, 0.16, -0.1, 'body'], [-0.32, -0.12, 0.19, 0, 'body'], [-0.33, 0.07, 0.2, 0.05, 'body'], [-0.27, 0.26, 0.19, 0.35, 'body'], [-0.17, 0.44, 0.17, 0.6, 'body'], [0.02, 0.62, 0.14, 0.95, 'neck1'], [0.2, 0.76, 0.12, 0.95, 'neck1'], [0.4, 0.9, 0.1, 1.05, 'neck2'], [0.58, 0.99, 0.09, 1.15, 'neck2']] as const) s.ball([w, 0.05, 0.12], { at: [0, y, z], rot: [-a, 0, 0], color: C.trim, bone: b, seg: 9 })
    s.loft([{ at: [0, 0.01, -0.52], w: 0.2, d: 0.21, bone: 'tail1' }, { at: [0, -0.04, -1.1], w: 0.125, d: 0.13, bone: [['tail1', 0.5], ['tail2', 0.5]] }, { at: [0, -0.02, -1.65], w: 0.07, bone: [['tail2', 0.5], ['tail3', 0.5]] }, { at: [0, 0.03, -2.1], w: 0.03, bone: 'tail3' }], { color: C.main, seg: 11 })
    s.slab([[-0.17, 0.04, -2.22, 0.04, 0.012], [-0.08, 0.04, -2.2, 0.13, 0.024], [0, 0.04, -2.22, 0.2, 0.035], [0.08, 0.04, -2.2, 0.13, 0.024], [0.17, 0.04, -2.22, 0.04, 0.012]], { color: C.dark, bone: 'tail3', seg: 10 })
    for (let i = 0; i < 9; i++) { const [y, z, h, b] = [[0.96, 0.92, 0.12, 'neck2'], [0.76, 0.8, 0.14, 'neck2'], [0.52, 0.66, 0.16, 'neck1'], [0.36, 0.46, 0.18, 'body'], [0.33, 0.2, 0.2, 'body'], [0.31, -0.08, 0.2, 'body'], [0.24, -0.4, 0.18, 'tail1'], [0.15, -0.76, 0.15, 'tail1'], [0.08, -1.2, 0.12, 'tail2']][i] as [number, number, number, string]; s.spike([0, y - 0.05, z], [0, y + h, z - h * 0.75], h * 0.34, { color: C.dark, bone: b, seg: 6 }) }
    s.paint({ bone: 'head' })
    s.loft([{ at: [0, 0.87, 0.94], w: 0.13, d: 0.13 }, { at: [0, 0.92, 1.12], w: 0.19, d: 0.15, n: 2.4 }, { at: [0, 0.86, 1.34], w: 0.13, d: 0.1, n: 2.5 }, { at: [0, 0.83, 1.54], w: 0.115, d: 0.08, n: 2.5 }, { at: [0, 0.83, 1.62], w: 0.08, d: 0.055 }], { color: C.main, seg: 14 }); s.loft([{ at: [0, 0.74, 1.06], w: 0.14, d: 0.055, n: 2.4 }, { at: [0, 0.71, 1.32], w: 0.11, d: 0.045, n: 2.4 }, { at: [0, 0.72, 1.55], w: 0.07, d: 0.03 }], { color: C.trim, bone: 'jaw', seg: 11 }); s.ball([0.075, 0.03, 0.17], { at: [0, 0.77, 1.3], color: C.glow, glow: 1.6, bone: 'jaw', seg: 10 })
    both(s, (q, n) => {
      s.spike([0.1, 1.02, 1.0], [0.24, 1.3, 0.62], 0.055, { color: IVORY, bend: [0.05, 0.02, -0.02] }); s.spike([0.17, 0.9, 1.02], [0.34, 0.92, 0.82], 0.035, { color: C.dark }); s.ball([0.03, 0.028, 0.03], { at: [0.05, 0.89, 1.6], color: C.dark, seg: 6 }); s.ball([0.07, 0.03, 0.09], { at: [0.115, 1.03, 1.16], rot: [0.2, 0, -0.4], color: C.dark, seg: 9 }); s.ball([0.03, 0.026, 0.045], { at: [0.158, 0.965, 1.19], rot: [0, 0.35, -0.3], color: C.glow, glow: 5 })
      for (let i = 0; i < 3; i++) s.spike([0.1 - i * 0.012, 0.79, 1.36 + i * 0.09], [0.1 - i * 0.012, 0.71, 1.37 + i * 0.09], 0.016, { color: IVORY, seg: 5 })
      // Legs tucked up for flight.
      for (const [name, x, y, z, k] of [['arm', 0.22, -0.16, 0.34, 0.85], ['leg', 0.22, -0.14, -0.36, 1.1]] as const) { const b = `${name}${n}`; s.joint(b, [q * x, y, z]); s.loft([{ at: [x * 0.8, y + 0.06, z], w: 0.1 * k, d: 0.13 * k }, { at: [x + 0.1, y - 0.12, z + 0.08], w: 0.09 * k, d: 0.1 * k }, { at: [x + 0.08, y - 0.26, z - 0.05], w: 0.055 * k }, { at: [x + 0.06, y - 0.36, z + 0.04], w: 0.05 * k }], { color: C.main, bone: b, seg: 8 }); for (let i = -1; i <= 1; i++) s.spike([x + 0.06 + i * 0.035, y - 0.37, z + 0.06], [x + 0.06 + i * 0.05, y - 0.46, z + 0.13], 0.024, { color: IVORY, bone: b, seg: 6 }) }
      const W = `wing${n}`, T = `tip${n}`
      s.joint(W, [q * 0.24, 0.2, 0.2]).joint(T, [q * 1.25, 0.62, 0.3], W)
      for (const [k, b] of [[[[0.2, 0.18, -0.05, 0.3, 0.03], [0.5, 0.32, -0.08, 0.38, 0.02], [0.78, 0.45, -0.2, 0.56, 0.018], [1.0, 0.53, -0.1, 0.42, 0.018], [1.27, 0.62, -0.16, 0.5, 0.016]], W], [[[1.24, 0.62, -0.16, 0.5, 0.016], [1.5, 0.56, -0.12, 0.36, 0.016], [1.78, 0.46, -0.28, 0.46, 0.014], [2.05, 0.35, -0.28, 0.28, 0.012], [2.42, 0.18, -0.56, 0.07, 0.008]], T]] as [Section[], string][]) s.slab(k, { color: C.trim, bone: b, seg: 8 })
      s.tube([[0.22, 0.2, 0.2], [0.75, 0.52, 0.42], [1.26, 0.64, 0.34]], (t) => lerp(0.065, 0.04, t), { color: C.main, bone: W, seg: 8 }); s.tube([[1.26, 0.64, 0.34], [1.85, 0.46, 0.12], [2.46, 0.17, -0.54]], (t) => lerp(0.04, 0.014, t), { color: C.main, bone: T, seg: 8 }); s.tube([[1.26, 0.64, 0.34], [1.6, 0.54, -0.2], [1.78, 0.46, -0.74]], (t) => lerp(0.026, 0.012, t), { color: C.main, bone: T, seg: 6 }); s.tube([[1.24, 0.64, 0.3], [1.0, 0.56, -0.2], [0.78, 0.45, -0.76]], (t) => lerp(0.026, 0.012, t), { color: C.main, bone: W, seg: 6 }); s.spike([1.26, 0.66, 0.36], [1.32, 0.84, 0.5], 0.035, { color: IVORY, bone: W })
    })
  },
  pose(r) {
    const { at, t, dead: D } = r, wind = Math.max(0, -at) / 0.6, up = Math.max(0, at), w = beat(r, 5.2, 0.55, 0.12)
    r.shift('body', 0, -Math.sin(w) * 0.13, at * 0.3).rot('body', r.leanX * 0.7 + D * 1.2, 0, r.leanZ * 0.8 + D * 0.8)
    r.rot('neck1', -wind * 0.55 + up * 0.55 - r.leanX * 0.3, Math.sin(t * 0.9) * 0.14).rot('neck2', -wind * 0.3 + up * 0.4 - r.leanX * 0.3 + Math.sin(w) * 0.05, Math.sin(t * 0.9 - 0.5) * 0.14).rot('head', wind * 0.7 - up * 0.75 + 0.08 - r.hurt * 0.3, Math.sin(t * 0.7) * 0.12).rot('jaw', 0.06 + wind * 0.25 + up * 0.6)
    for (let i = 1; i < 4; i++) r.rot(`tail${i}`, Math.sin(w - i * 0.8) * 0.07, Math.sin(t * 1.5 - i * 0.7) * 0.15)
    for (const n of ['armL', 'armR', 'legL', 'legR']) r.rot(n, Math.sin(w - 0.8) * 0.12 - up * 0.3 + r.run * 0.4)
  },
}

/** Skirt of cloth that flares into soft points and drags behind. */
const drape = (s: RigSculpt, look: object) => {
  const n = 42, rows = 7, pos: number[] = [], idx: number[] = []
  for (let j = 0; j <= rows; j++) for (let i = 0; i < n; i++) { const v = j / rows, a = (i / n) * TAU, wave = Math.cos(a * 7), r = 0.36 + v * v * 0.1 + wave * 0.022 * v; pos.push(Math.sin(a) * r, 0.74 - v * (0.5 + wave * 0.11 * v), Math.cos(a) * r - v * v * 0.1) }
  for (let i = 0; i < n; i++) pos.push(Math.sin((i / n) * TAU) * 0.3, 0.42, Math.cos((i / n) * TAU) * 0.3 - 0.05)
  for (let j = 0; j <= rows; j++) for (let i = 0; i < n; i++) { const p = j * n + i, q = j * n + ((i + 1) % n); idx.push(p, p + n, q + n, p, q + n, q) }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals()
  s.geometry(g, { ...look, bone: 'low' }); g.dispose()
}
CREATURES.ghost = {
  colors: { main: '#cfe4f6', trim: '#8fc0ea', dark: '#2c3450', glow: '#7fd4ff' }, radius: 0.42, height: 1.5, gait: [3, 1.5],
  crest: [[0, 1.5, 0, 0.26, 'top'], [0.18, 1.44, 0, 0.22, 'top'], [-0.18, 1.44, 0, 0.22, 'top']],
  draw(s, C) {
    s.joint('body', [0, 0.3, 0], null).joint('top', [0, 1, 0]).joint('low', [0, 0.55, 0]).joint('armL', [0.32, 0.95, 0.1], 'top').joint('armR', [-0.32, 0.95, 0.1], 'top')
    const look = { color: C.main, rough: 0.6, glow: 0.1, seg: 22, shade: 0.2 }
    s.loft([{ at: [0, 0.62, -0.01], w: 0.365, d: 0.355, bone: [['low', 0.5], ['body', 0.5]] }, { at: [0, 0.85, 0], w: 0.37, d: 0.36, bone: [['body', 0.5], ['top', 0.5]] }, { at: [0, 1.08, 0], w: 0.39, d: 0.38, bone: 'top' }, { at: [0, 1.24, 0], w: 0.365, d: 0.355, bone: 'top' }, { at: [0, 1.37, 0], w: 0.29, d: 0.28, bone: 'top' }, { at: [0, 1.46, 0], w: 0.17, d: 0.16, bone: 'top' }], look)
    drape(s, look)
    s.mirror((q) => { s.loft([{ at: [q * 0.3, 0.97, 0.08], w: 0.1 }, { at: [q * 0.44, 0.93, 0.24], w: 0.085 }, { at: [q * 0.46, 0.96, 0.4], w: 0.06 }, { at: [q * 0.45, 0.94, 0.47], w: 0.02 }], { ...look, seg: 12, bone: q > 0 ? 'armL' : 'armR' }); s.ball([0.08, C.boss ? 0.07 : 0.12, 0.05], { at: [q * 0.13, 1.16, 0.355], rot: [-0.05, q * 0.32, q * (C.boss ? 0.5 : 0)], color: C.boss ? C.glow : C.dark, glow: C.boss ? 5 : 0, rough: 0.2, bone: 'top' }); s.ball([0.055, 0.03, 0.02], { at: [q * 0.24, 1.04, 0.315], rot: [0, q * 0.65, 0], color: '#f4b8c4', bone: 'top' }) })
    s.ball([0.07, 0.085, 0.035], { at: [0, 0.96, 0.378], color: C.dark, bone: 'top' })
  },
  pose(r) {
    const { at, t, dead: D } = r, up = Math.max(0, at), wind = Math.max(0, -at)
    r.shift('body', Math.sin(t * 0.9) * 0.04, Math.sin(t * 1.9) * 0.07 + 0.08 + D * 0.7, at * 0.3).rot('body', r.leanX * 0.8 + up * 0.3 - wind * 0.4 - r.hurt * 0.4, D * 6, r.leanZ * 0.6).scale('body', 1 - D * 0.85, 1 - D * 0.6, 1 - D * 0.85)
    r.rot('top', Math.sin(t * 1.3) * 0.05 + r.leanX * 0.3, Math.sin(t * 0.8) * 0.12).rot('low', -r.leanX * 1.6 - r.run * 0.3 + Math.sin(t * 2.4) * 0.07, 0, Math.sin(t * 1.7) * 0.09)
    r.rot('armL', -wind * 2.2 - up * 0.5 + Math.sin(t * 2) * 0.15, -up * 0.3, 0.1).rot('armR', -wind * 2.2 - up * 0.5 + Math.sin(t * 2 + 1) * 0.15, up * 0.3, -0.1)
  },
}

// ---- Slimes -----------------------------------------------------------------

/** One jelly body. Each kind adds its own thing on top. */
const slime = (colors: CreatureDef['colors'], extra: (s: RigSculpt, C: CreatureColors) => void, o: { angry?: boolean; w?: number; h?: number; size?: number } = {}): CreatureDef => {
  const W = o.w ?? 1, H = o.h ?? 1
  return {
    colors, radius: 0.48 * W, height: 0.75 * H, gait: [4, 2], crest: [[0, 0.7 * H, 0, 0.24, 'top'], [0.2, 0.64 * H, 0, 0.2, 'top'], [-0.2, 0.64 * H, 0, 0.2, 'top']],
    draw(s, C) {
      s.joint('body', [0, 0, 0], null).joint('top', [0, 0.4 * H, 0])
      const R = (y: number, w: number, t: number): Ring => ({ at: [0, y * H, 0], w: w * W, d: w * W * 0.96, n: 2.8, bone: t <= 0 ? 'body' : t >= 1 ? 'top' : [['body', 1 - t], ['top', t]] })
      s.loft([R(0.02, 0.4, 0), R(0.06, 0.465, 0), R(0.14, 0.49, 0), R(0.3, 0.475, 0.3), R(0.44, 0.45, 0.65), R(0.56, 0.41, 0.9), R(0.64, 0.35, 1), R(0.7, 0.26, 1), R(0.725, 0.15, 1)], { color: C.main, rough: 0.18, seg: 28, shade: 0.34 })
      s.paint({ bone: 'top' }); s.ball([0.14 * W, 0.05, 0.07], { at: [-0.16 * W, 0.67 * H, 0.17], rot: [-0.55, 0, 0.35], color: C.trim, rough: 0.1, shade: 0 }); s.ball([0.035, 0.03, 0.03], { at: [0.06, 0.69 * H, 0.2], color: C.trim, rough: 0.1, shade: 0 })
      if (o.angry || C.boss) { s.eyes(0.17 * W, 0.4 * H, 0.42 * W, 0.075, { glow: C.glow, slant: 0.45, turn: 0.3 }); s.loft([-1, -0.5, 0, 0.5, 1].map((k) => ({ at: [k * 0.13, (0.25 + k * k * -0.03) * H, 0.46 * W - k * k * 0.015] as Vec3, w: 0.022, d: 0.02 })), { color: C.dark, seg: 8 }) }
      else { s.eyes(0.16 * W, 0.4 * H, 0.435 * W, 0.058, { turn: 0.25 }); s.loft([-1, -0.5, 0, 0.5, 1].map((k) => ({ at: [k * 0.065, (0.29 + k * k * 0.035) * H, 0.462 * W - k * k * 0.005] as Vec3, w: 0.013, d: 0.013 })), { color: C.dark, seg: 7 }); s.mirror((q) => s.ball([0.05, 0.028, 0.02], { at: [q * 0.27 * W, 0.3 * H, 0.405 * W], rot: [0, q * 0.55, 0], color: mix(C.main, '#ff6f8a', 0.55), rough: 0.3 })) }
      extra(s, C)
    },
    pose(r) {
      const { m, at, t, dead: D } = r, c = r.phase, hop = Math.max(0, Math.sin(c)) * m, sq = 1 + Math.sin(c - 0.3) * 0.2 * m + Math.sin(t * 2.6) * 0.035 + at * 0.28 - r.hurt * 0.25, flat = 1 / Math.sqrt(Math.max(0.3, sq))
      r.shift('body', 0, hop * 0.34, at * 0.2).scale('body', flat * (1 + D * 0.5), sq * (1 - D * 0.92), flat * (1 + D * 0.5)).rot('top', r.leanX * 0.5 + at * 0.3 + Math.cos(c) * 0.14 * m, Math.sin(t * 0.9) * 0.08, Math.sin(t * 1.9) * 0.06)
    },
  }
}
CREATURES.slime = slime({ main: '#4fc0e8', trim: '#d8f6ff', dark: '#1f4f6e', glow: '#fff3a8' }, (s, C) => { s.tube([[0, 0.7, 0], [0.02, 0.8, -0.02], [0.09, 0.86, -0.02]], 0.022, { color: shade(C.main, -0.2), seg: 7 }); s.ball([0.05, 0.05, 0.05], { at: [0.11, 0.875, -0.02], color: C.trim, rough: 0.2 }) })
CREATURES.spikeslime = slime({ main: '#c25fd0', trim: '#f3c9f7', dark: '#4c1f58', glow: '#fff05a' }, (s, C) => { for (let i = 0; i < 15; i++) { const v = 0.95 - (i / 14) * 0.85, a = i * 2.4 + 0.4, w = Math.sqrt(1 - v * v); if (Math.cos(a) * w > 0.55 && v < 0.55) continue; const p: Vec3 = [Math.sin(a) * w * 0.42, 0.24 + v * 0.42, Math.cos(a) * w * 0.4]; s.spike(p, [p[0] + Math.sin(a) * w * 0.22, p[1] + 0.05 + v * 0.2, p[2] + Math.cos(a) * w * 0.22], 0.055, { color: C.dark, bone: v > 0.4 ? 'top' : 'body', rough: 0.3 }) } }, { angry: true })
CREATURES.magmaslime = slime({ main: '#ff7a2a', trim: '#ffe08a', dark: '#3a2a30', glow: '#ffe25a' }, (s, C) => {
  // Cooled crust floats on glowing rock.
  for (let i = 0; i < 13; i++) { const v = 0.98 - (i / 12) * 1.0, a = i * 2.4 + 0.9, w = Math.sqrt(1 - v * v); if (Math.cos(a) * w > 0.5 && v < 0.7) continue; s.rock([0.4, 0.2, 0.38], { at: [Math.sin(a) * w * 0.5, 0.29 + v * 0.42, Math.cos(a) * w * 0.48], rot: [Math.cos(a) * w * 1.35, 0, -Math.sin(a) * w * 1.35], seed: i + 3, color: shade(C.dark, (i % 3) * 0.05), bone: v > 0.4 ? 'top' : 'body', detail: 1 }) }
  s.ball([0.38, 0.05, 0.38], { at: [0, 0.03, 0], color: C.glow, glow: 1.4, bone: 'body' })
}, { angry: true })
CREATURES.kingslime = slime({ main: '#5fd08a', trim: '#e2ffe6', dark: '#1f5a3c', glow: '#ffcf4a' }, (s, C) => {
  s.group({ at: [0, 0.99, 0], rot: [0.06, 0, -0.08] }, () => {
    const gold = { color: '#ffc93f', metal: 0.45, rough: 0.32, bone: 'top' as const }
    s.lathe([[0.25, -0.06], [0.29, -0.06], [0.3, 0.06], [0.26, 0.06]], { ...gold, seg: 20 }); s.torus(0.292, 0.022, { at: [0, -0.05, 0], ...gold, seg: 20 }); s.ball([0.255, 0.05, 0.255], { at: [0, -0.02, 0], color: '#c23a4c', bone: 'top' })
    for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; s.loft([{ at: [Math.sin(a) * 0.275, 0.03, Math.cos(a) * 0.275], w: 0.085, d: 0.03 }, { at: [Math.sin(a) * 0.32, 0.22, Math.cos(a) * 0.32], w: 0.012, d: 0.01 }], { ...gold, seg: 8 }); s.ball(0.035, { at: [Math.sin(a) * 0.325, 0.235, Math.cos(a) * 0.325], ...gold, seg: 8 }); s.ball([0.03, 0.036, 0.018], { at: [Math.sin(a + 0.52) * 0.302, 0, Math.cos(a + 0.52) * 0.302], rot: [0, a + 0.52, 0], color: i % 2 ? '#4fd0ff' : '#ff5a6a', glow: 1.2, bone: 'top', seg: 8 }) }
  })
}, { w: 1.35, h: 1.25 })

// ---- Plants -----------------------------------------------------------------

CREATURES.plant = {
  colors: { main: '#6fb04a', trim: '#e2527f', dark: '#3f6b35', glow: '#ffe25a' }, radius: 0.5, height: 1.5, gait: [2, 1],
  crest: [[0, 1.56, -0.1, 0.24, 'head'], [0.2, 1.5, -0.16, 0.2, 'head'], [-0.2, 1.5, -0.16, 0.2, 'head']],
  draw(s, C) {
    // A trap that opens like a book on a bent stalk, with two feelers and a skirt of leaves.
    s.joint('body', [0, 0.05, 0], null).joint('stem', [0, 0.5, -0.12]).joint('head', [0, 1, 0], 'stem').joint('lid', [0, 1.12, -0.12], 'head').joint('vineL', [0.12, 0.2, 0.06]).joint('vineR', [-0.12, 0.2, 0.06]).joint('gripL', [0.55, 0.62, 0.2], 'vineL').joint('gripR', [-0.55, 0.62, 0.2], 'vineR')
    s.ball([0.36, 0.13, 0.36], { at: [0, 0.04, 0], color: '#6b4a38', rough: 0.95 })
    s.loft([{ at: [0, 0.06, 0], w: 0.12, bone: 'body' }, { at: [0, 0.3, -0.1], w: 0.085, bone: [['body', 0.6], ['stem', 0.4]] }, { at: [0, 0.6, -0.14], w: 0.075, bone: 'stem' }, { at: [0, 0.88, -0.06], w: 0.085, bone: 'stem' }, { at: [0, 1.02, 0.02], w: 0.12, bone: 'head' }], { color: C.main, seg: 12 })
    for (let i = 0; i < 7; i++) { const a = (i / 7) * TAU + 0.25; s.group({ at: [0, 0.08, 0], rot: [0, a, 0] }, () => s.loft([{ at: [0, 0, 0.12], w: 0.05, d: 0.02 }, { at: [0, 0.14, 0.34], w: 0.14, d: 0.022 }, { at: [0, 0.12, 0.54], w: 0.11, d: 0.018 }, { at: [0, 0, 0.74], w: 0.012, d: 0.008 }], { color: i % 2 ? C.main : C.dark, bone: 'body', seg: 10 })) }
    for (const [y, z, k, b] of [[0.42, -0.1, 0.08, 'stem'], [0.66, -0.12, -0.08, 'stem']] as const) s.spike([k * 0.8, y, z], [k * 2.4, y + 0.06, z], 0.026, { color: IVORY, bone: b, seg: 6 })
    const jaw = (b: string, up: 1 | -1) => s.group({ at: [0, 1.1, -0.1] }, () => {
      const R: [number, number, number][] = [[0, 0.16, 0.06], [0.12, 0.31, 0.11], [0.32, 0.38, 0.13], [0.5, 0.34, 0.11], [0.64, 0.2, 0.07]]
      s.loft(R.map(([z, w, h]) => ({ at: [0, up * (0.05 + h * 0.75) + (up > 0 ? z * 0.12 : -z * 0.08), z] as Vec3, w, d: h, n: 2.2 })), { color: C.main, bone: b, seg: 20 }); s.loft(R.map(([z, w, h]) => ({ at: [0, up * (0.03 + h * 0.34) + (up > 0 ? z * 0.12 : -z * 0.08), z] as Vec3, w: w * 0.88, d: h * 0.72, n: 2.2 })), { color: C.trim, bone: b, seg: 18, rough: 0.35 })
      for (let i = 0; i < 11; i++) { const a = -1.75 + (i / 10) * 3.5, x = Math.sin(a) * 0.35, z = 0.3 + Math.cos(a) * 0.33, y = up > 0 ? z * 0.12 + 0.03 : -z * 0.08 - 0.03; s.spike([x, y, z], [x * 1.16, y - up * 0.17, z + 0.05 * Math.cos(a)], 0.028, { color: IVORY, bone: b, seg: 6 }) }
    })
    jaw('head', -1); jaw('lid', 1)
    for (const [x, y, z, k] of [[0.16, 1.42, 0.04, 0.05], [-0.18, 1.42, 0.12, 0.045], [0.02, 1.45, 0.2, 0.055], [-0.05, 1.4, -0.04, 0.04]] as const) s.ball([k, 0.022, k], { at: [x, y - 0.015, z], color: C.trim, bone: 'lid', seg: 10 })
    s.eyes(0.16, 1.37, 0.4, 0.062, { glow: C.glow, slant: 0.4, bone: 'lid' }); s.loft([{ at: [0, 1.03, 0.1], w: 0.08, d: 0.03 }, { at: [0, 1.02, 0.34], w: 0.07, d: 0.026 }, { at: [0, 1.03, 0.5], w: 0.025, d: 0.02 }], { color: shade(C.trim, 0.2), bone: 'head', seg: 10 })
    s.mirror((q) => { const n = q > 0 ? 'L' : 'R'; s.tube([[q * 0.1, 0.14, 0.05], [q * 0.4, 0.28, 0.14], [q * 0.55, 0.62, 0.2]], (t) => lerp(0.05, 0.038, t), { color: C.dark, bone: `vine${n}`, seg: 8 }); s.tube([[q * 0.55, 0.62, 0.2], [q * 0.56, 0.86, 0.26], [q * 0.44, 0.96, 0.36]], (t) => lerp(0.038, 0.02, t), { color: C.dark, bone: `grip${n}`, seg: 8 }); s.loft([{ at: [q * 0.44, 0.94, 0.34], w: 0.04, d: 0.02 }, { at: [q * 0.38, 0.99, 0.44], w: 0.085, d: 0.024 }, { at: [q * 0.3, 0.95, 0.56], w: 0.01 }], { color: C.main, bone: `grip${n}`, seg: 10 }) })
  },
  pose(r) {
    const { at, t, dead: D, m } = r, wind = Math.max(0, -at) / 0.6, up = Math.max(0, at), sway = Math.sin(t * 1.3 + r.seed)
    r.shift('body', 0, Math.abs(Math.sin(r.phase)) * 0.04 * m, 0).rot('body', 0, 0, Math.sin(r.phase) * 0.08 * m).rot('stem', sway * 0.06 - wind * 0.45 + up * 0.75 + D * 1.5 - r.hurt * 0.3, 0, Math.cos(t * 0.9) * 0.08).rot('head', -sway * 0.08 + wind * 0.25 - up * 0.55 - D * 0.3, Math.sin(t * 0.7) * 0.2).rot('lid', (-0.24 - Math.max(0, Math.sin(t * 1.9)) * 0.12) * (1 - up) - wind * 0.75 + D * 0.2)
    for (const [n, q] of [['L', 1], ['R', -1]] as const) r.rot(`vine${n}`, Math.sin(t * 1.6 + q) * 0.1 - wind * 0.3 + up * 0.6, 0, q * (Math.sin(t * 1.4 + q) * 0.1 - D * 0.7)).rot(`grip${n}`, Math.sin(t * 2.2 + q) * 0.18 - wind * 0.6 + up * 0.9)
  },
}

CREATURES.mushroom = {
  colors: { main: '#8f6fd6', trim: '#f6ead2', dark: '#54407f', glow: '#8dffd2' }, radius: 0.36, height: 1.05, gait: [3, 5],
  crest: [[0, 1.02, 0, 0.24, 'cap'], [0.24, 0.94, 0, 0.2, 'cap'], [-0.24, 0.94, 0, 0.2, 'cap']],
  draw(s, C) {
    s.joint('body', [0, 0.2, 0], null).joint('cap', [0, 0.6, 0]).joint('legL', [0.11, 0.18, 0]).joint('legR', [-0.11, 0.18, 0]).joint('armL', [0.2, 0.42, 0.03]).joint('armR', [-0.2, 0.42, 0.03])
    s.loft([{ at: [0, 0.14, 0], w: 0.17, d: 0.16 }, { at: [0, 0.26, 0.01], w: 0.225, d: 0.21 }, { at: [0, 0.44, 0.01], w: 0.2, d: 0.19 }, { at: [0, 0.64, 0], w: 0.16, d: 0.155 }], { color: C.trim, seg: 18 })
    s.paint({ bone: 'cap' }); s.lathe([[0, 0.98], [0.02, 0.978], [0.24, 0.93], [0.4, 0.79], [0.455, 0.66], [0.44, 0.61], [0.4, 0.595]].reverse() as [number, number][], { color: C.main, seg: 26, rough: 0.5, shade: 0.25 }); s.lathe([[0.12, 0.66], [0.41, 0.6], [0.41, 0.6]].reverse() as [number, number][], { color: shade(C.trim, -0.1), seg: 24 })
    s.lathe([[0.41, 0.6], [0.13, 0.63]].reverse() as [number, number][], { color: shade(C.trim, -0.12), seg: 24 }); for (let i = 0; i < 14; i++) { const a = (i / 14) * TAU; s.box([0.012, 0.03, 0.25], { at: [Math.sin(a) * 0.27, 0.605, Math.cos(a) * 0.27], rot: [0, a, 0], color: C.trim, round: 0.004 }) }
    for (let i = 0; i < 8; i++) { const v = [0.98, 0.72, 0.68, 0.74, 0.66, 0.4, 0.36, 0.42][i]!, a = i * 2.5 + 0.5, w = Math.sqrt(1 - v * v), k = 0.075 - (i % 3) * 0.014; s.ball([k, 0.024, k], { at: [Math.sin(a) * w * 0.44, 0.6 + v * 0.375, Math.cos(a) * w * 0.44], rot: [Math.cos(a) * w * 1.15, 0, -Math.sin(a) * w * 1.15], color: C.glow, glow: 0.9, seg: 10 }) }
    s.eyes(0.085, 0.44, 0.178, C.boss ? 0.045 : 0.036, { bone: 'body', turn: 0.35, ...(C.boss && { glow: C.glow, slant: 0.4 }) }); s.mirror((q) => s.capsule(0.012, 0.075, { at: [q * 0.088, 0.505, 0.18], rot: [0, q * 0.4, Math.PI / 2 - q * 0.22], color: C.dark, bone: 'body', seg: 6 })); s.ball([0.03, 0.02, 0.012], { at: [0, 0.35, 0.215], color: C.dark, bone: 'body' })
    s.mirror((q) => { const n = q > 0 ? 'L' : 'R'; s.loft([{ at: [q * 0.11, 0.18, 0], w: 0.065 }, { at: [q * 0.115, 0.07, 0.01], w: 0.055 }], { color: C.trim, bone: `leg${n}`, seg: 10 }); s.ball([0.085, 0.05, 0.12], { at: [q * 0.12, 0.048, 0.04], color: C.dark, bone: `leg${n}` }); s.loft([{ at: [q * 0.18, 0.43, 0.03], w: 0.045 }, { at: [q * 0.29, 0.32, 0.06], w: 0.04 }, { at: [q * 0.31, 0.24, 0.1], w: 0.058 }, { at: [q * 0.31, 0.2, 0.11], w: 0.04 }], { color: C.trim, bone: `arm${n}`, seg: 10 }) })
  },
  pose(r) {
    const { m, at, t, dead: D } = r, p = r.phase, wind = Math.max(0, -at) / 0.6, up = Math.max(0, at)
    r.shift('body', 0, Math.abs(Math.sin(p)) * 0.07 * m - D * 0.02, at * 0.25).rot('body', -wind * 0.35 + up * 0.55, 0, Math.sin(p) * 0.13 * m + D * 1.5).rot('cap', Math.sin(t * 1.7) * 0.03 - up * 0.1, 0, -Math.sin(p) * 0.09 * m).scale('cap', 1 + Math.sin(t * 2.3) * 0.012 + r.hurt * 0.08, 1 - r.hurt * 0.15, 1 + Math.sin(t * 2.3) * 0.012 + r.hurt * 0.08)
    for (const [n, q] of [['L', 1], ['R', -1]] as const) r.rot(`leg${n}`, -Math.sin(p + (q > 0 ? 0 : Math.PI)) * 0.8 * m).rot(`arm${n}`, Math.sin(p + (q > 0 ? 0 : Math.PI)) * 0.6 * m - wind * 1.6 - up * 0.8, 0, q * (0.15 + wind * 0.4))
  },
}

// ---- Machines ---------------------------------------------------------------

CREATURES.walker = {
  colors: { main: '#e9d3b4', trim: '#c8553d', dark: '#34363f', glow: '#5fe0ff' }, radius: 0.75, height: 2.2, gait: [2, 2], reach: 2.4,
  crest: [[0.24, 2.02, -0.2, 0.3, 'top'], [-0.24, 2.02, -0.2, 0.3, 'top'], [0, 2.1, 0.05, 0.3, 'top']],
  draw(s, C) {
    s.joint('body', [0, 1.05, 0], null).joint('top', [0, 1.2, 0]).joint('gunL', [0.62, 1.5, 0.1], 'top').joint('gunR', [-0.62, 1.5, 0.1], 'top')
    s.cylinder(0.24, 0.28, 0.2, { at: [0, 1.08, 0], color: C.dark, seg: 18 }); s.cylinder(0.14, 0.14, 0.66, { at: [0, 1.02, 0], rot: [0, 0, Math.PI / 2], color: C.dark, seg: 14 })
    s.paint({ bone: 'top' })
    // An egg on legs with one wide window.
    s.loft([{ at: [0, 1.5, -0.56], w: 0.22, d: 0.2 }, { at: [0, 1.54, -0.42], w: 0.42, d: 0.36, n: 2.5 }, { at: [0, 1.56, 0], w: 0.52, d: 0.45, n: 2.6 }, { at: [0, 1.54, 0.34], w: 0.43, d: 0.36, n: 2.5 }, { at: [0, 1.52, 0.46], w: 0.28, d: 0.22, n: 2.4 }], { color: C.main, seg: 20, rough: 0.5 })
    s.loft([{ at: [0, 1.3, -0.3], w: 0.34, d: 0.16, n: 2.8 }, { at: [0, 1.28, 0.1], w: 0.4, d: 0.17, n: 2.8 }, { at: [0, 1.32, 0.42], w: 0.28, d: 0.14, n: 2.8 }], { color: C.trim, seg: 18, rough: 0.5 }); s.ball([0.4, 0.2, 0.27], { at: [0, 1.63, 0.36], color: C.dark, rough: 0.2, seg: 18 }); s.ball([0.3, 0.085, 0.14], { at: [0, 1.645, 0.505], color: C.glow, glow: 2.2, seg: 16 })
    for (const x of [-0.17, 0, 0.17]) s.box([0.1, 0.03, 0.4], { at: [x, 1.985 - Math.abs(x) * 0.16, -0.08], rot: [0, 0, -x * 0.5], color: C.trim, round: 0.012 }); s.capsule(0.013, 0.46, { at: [-0.2, 2.16, -0.32], rot: [-0.2, 0, 0], color: C.dark, seg: 6 }); s.ball(0.034, { at: [-0.2, 2.4, -0.365], color: C.glow, glow: 4, seg: 8 })
    s.mirror((q) => {
      const n = q > 0 ? 'L' : 'R', G = `gun${n}`, L = `leg${n}`, S = `shin${n}`, A = `ank${n}`, F = `foot${n}`, x = q * 0.4
      s.cylinder(0.1, 0.1, 0.2, { at: [q * 0.54, 1.52, 0.02], rot: [0, 0, Math.PI / 2], color: C.dark, seg: 14 }); s.loft([{ at: [q * 0.68, 1.5, -0.26], w: 0.08, d: 0.1, n: 2.8 }, { at: [q * 0.69, 1.5, -0.12], w: 0.13, d: 0.16, n: 2.8 }, { at: [q * 0.69, 1.5, 0.2], w: 0.13, d: 0.16, n: 2.8 }, { at: [q * 0.68, 1.5, 0.3], w: 0.09, d: 0.11, n: 2.6 }], { color: C.trim, bone: G, seg: 16, rough: 0.5 })
      for (const y of [1.555, 1.445]) { s.cylinder(0.042, 0.042, 0.44, { at: [q * 0.69, y, 0.46], rot: [Math.PI / 2, 0, 0], color: C.dark, bone: G, seg: 8, round: 0 }); s.cylinder(0.052, 0.052, 0.08, { at: [q * 0.69, y, 0.67], rot: [Math.PI / 2, 0, 0], color: C.main, bone: G, seg: 8, round: 0 }); s.cylinder(0.03, 0.03, 0.02, { at: [q * 0.69, y, 0.715], rot: [Math.PI / 2, 0, 0], color: C.glow, glow: 3, bone: G, seg: 8 }) }
      s.joint(L, [x, 1.02, 0]).joint(S, [x, 0.72, 0.28], L).joint(A, [x, 0.28, -0.14], S).joint(F, [x, 0.08, 0.02], A)
      s.cylinder(0.17, 0.17, 0.14, { at: [x, 1.02, 0], rot: [0, 0, Math.PI / 2], color: C.trim, bone: L, seg: 16 }); s.loft([{ at: [x, 1.02, 0], w: 0.11, d: 0.13, n: 2.6 }, { at: [x, 0.74, 0.26], w: 0.09, d: 0.1, n: 2.6 }], { color: C.main, bone: L, seg: 12, rough: 0.5 }); s.cylinder(0.1, 0.1, 0.22, { at: [x, 0.72, 0.28], rot: [0, 0, Math.PI / 2], color: C.dark, bone: S, seg: 12 })
      s.loft([{ at: [x, 0.7, 0.26], w: 0.08, d: 0.09, n: 2.6 }, { at: [x, 0.5, 0.07], w: 0.1, d: 0.11, n: 2.6 }, { at: [x, 0.3, -0.12], w: 0.065, d: 0.07, n: 2.6 }], { color: C.main, bone: S, seg: 12, rough: 0.5 }); s.cylinder(0.08, 0.08, 0.18, { at: [x, 0.28, -0.14], rot: [0, 0, Math.PI / 2], color: C.dark, bone: A, seg: 12 }); s.loft([{ at: [x, 0.28, -0.14], w: 0.06 }, { at: [x, 0.1, 0.02], w: 0.055 }], { color: C.dark, bone: A, seg: 10 })
      s.loft([{ at: [x, 0.06, -0.2], w: 0.12, d: 0.045, n: 3 }, { at: [x, 0.075, 0.02], w: 0.17, d: 0.07, n: 3 }, { at: [x, 0.055, 0.28], w: 0.15, d: 0.045, n: 3 }], { color: C.trim, bone: F, seg: 14, rough: 0.5 }); s.mirror((k) => s.box([0.07, 0.07, 0.14], { at: [x + k * 0.085, 0.045, 0.32], color: C.dark, bone: F, round: 0.025 }))
    })
  },
  pose(r) {
    const { m, at, t, dead: D } = r, p = r.phase, wind = Math.max(0, -at) / 0.6, up = Math.max(0, at)
    r.shift('body', Math.sin(p) * 0.05 * m, Math.abs(Math.sin(p)) * 0.07 * m - D * 0.72 - wind * 0.06, 0).rot('body', 0.02, 0, -Math.sin(p) * 0.05 * m).rot('top', Math.sin(p * 2) * 0.03 * m - wind * 0.12 - up * 0.16 - r.hurt * 0.2 + D * 0.7, Math.sin(t * 0.6 + r.seed) * 0.3 * (1 - m) * (1 - Math.min(1, Math.abs(at) * 4)), Math.sin(p) * 0.03 * m + D * 0.35)
    for (const [n, q] of [['L', 1], ['R', -1]] as const) {
      const o = q > 0 ? 0 : Math.PI, sw = Math.sin(p + o) * 0.5 * m, li = Math.max(0, Math.cos(p + o + 0.3)) * 0.7 * m, crouch = D * 0.9 + wind * 0.08
      r.rot(`gun${n}`, D * 0.6 - up * 0.1).shift(`gun${n}`, 0, 0, -up * 0.14).rot(`leg${n}`, -sw - li * 0.45 - crouch).rot(`shin${n}`, li * 0.75 + crouch * 1.9).rot(`ank${n}`, -li * 0.6 - crouch * 1.1 + sw * 0.4).rot(`foot${n}`, sw * 0.6 + li * 0.3 + crouch * 0.1)
    }
  },
}

CREATURES.turret = {
  colors: { main: '#f1dfc6', trim: '#2f8f86', dark: '#34363f', glow: '#ff5a3c' }, radius: 0.5, height: 1.35, gait: [1, 1],
  crest: [[0.2, 1.38, -0.2, 0.26, 'head'], [-0.2, 1.38, -0.2, 0.26, 'head'], [0, 1.44, 0, 0.26, 'head']],
  draw(s, C) {
    s.joint('body', [0, 0, 0], null).joint('head', [0, 0.86, 0]).joint('gun', [0, 1.06, 0.1], 'head')
    for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU + Math.PI / 4; s.group({ rot: [0, a, 0] }, () => { s.loft([{ at: [0, 0.34, 0.1], w: 0.07, d: 0.08, n: 2.8 }, { at: [0, 0.24, 0.34], w: 0.07, d: 0.07, n: 2.8 }, { at: [0, 0.06, 0.5], w: 0.055, d: 0.055, n: 2.8 }], { color: C.trim, seg: 10, rough: 0.5 }); s.cylinder(0.12, 0.1, 0.07, { at: [0, 0.035, 0.52], color: C.dark, seg: 12 }) }) }
    s.cylinder(0.24, 0.17, 0.3, { at: [0, 0.38, 0], color: C.main, seg: 18, rough: 0.5 }); s.cylinder(0.12, 0.12, 0.34, { at: [0, 0.66, 0], color: C.dark, seg: 14 }); s.torus(0.13, 0.03, { at: [0, 0.6, 0], color: C.glow, glow: 1.8, seg: 18 }); s.cylinder(0.24, 0.26, 0.09, { at: [0, 0.84, 0], color: C.dark, seg: 20 })
    s.paint({ bone: 'head' })
    s.loft([{ at: [0, 1.08, -0.38], w: 0.2, d: 0.16, n: 2.8 }, { at: [0, 1.1, -0.24], w: 0.31, d: 0.24, n: 2.8 }, { at: [0, 1.1, 0.12], w: 0.3, d: 0.24, n: 2.8 }, { at: [0, 1.08, 0.28], w: 0.21, d: 0.17, n: 2.6 }], { color: C.main, seg: 20, rough: 0.5 }); s.loft([{ at: [0, 1.3, -0.26], w: 0.16, d: 0.05, n: 3 }, { at: [0, 1.345, 0], w: 0.18, d: 0.05, n: 3 }, { at: [0, 1.28, 0.2], w: 0.13, d: 0.05, n: 3 }], { color: C.trim, seg: 14, rough: 0.5 })
    s.cylinder(0.12, 0.12, 0.14, { at: [0, 1.15, 0.27], rot: [Math.PI / 2, 0, 0], color: C.dark, seg: 16 }); s.cylinder(0.08, 0.08, 0.04, { at: [0, 1.15, 0.345], rot: [Math.PI / 2, 0, 0], color: C.glow, glow: 4, seg: 14 })
    s.mirror((q) => { s.cylinder(0.13, 0.13, 0.08, { at: [q * 0.33, 1.08, 0], rot: [0, 0, Math.PI / 2], color: C.trim, seg: 16 }); s.paint({ bone: 'gun' }); s.box([0.13, 0.17, 0.34], { at: [q * 0.42, 1.06, 0.06], color: C.trim, round: 0.05, seg: 2, rough: 0.5 }); s.cylinder(0.045, 0.045, 0.5, { at: [q * 0.42, 1.07, 0.42], rot: [Math.PI / 2, 0, 0], color: C.dark, seg: 12 }); s.cylinder(0.062, 0.062, 0.12, { at: [q * 0.42, 1.07, 0.64], rot: [Math.PI / 2, 0, 0], color: C.main, seg: 12 }); s.cylinder(0.034, 0.034, 0.02, { at: [q * 0.42, 1.07, 0.705], rot: [Math.PI / 2, 0, 0], color: C.glow, glow: 2.6, seg: 10 }); s.paint({ bone: 'head' }) })
  },
  pose(r) {
    // The foot stays put while the head turns with the mob. attack(0.2) fires.
    const up = Math.max(0, r.at), idle = 1 - Math.min(1, Math.abs(r.at) * 4)
    r.rot('body', 0, -r.yaw, 0).rot('head', r.dead * 0.55 - r.hurt * 0.12, r.yaw + Math.sin(r.t * 0.8 + r.seed) * 0.12 * idle, r.dead * 0.3).shift('head', 0, -r.dead * 0.14, 0).rot('gun', r.dead * 0.5 + Math.sin(r.t * 1.1) * 0.03 * idle).shift('gun', 0, 0, -up * 0.16)
  },
}
