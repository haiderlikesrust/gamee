import { CREATURES, drawQuad, lerp, poseQuad, shade, spot, type CreatureDef, type QuadShape } from './creatures-kit'
import type { ColorLike, Vec3 } from './math'
import type { RigSculpt } from './rig'

// Animals of the farm, the house and the forest. Friendly ones have soft dark
// eyes, hunters have lit ones.

const IVORY = '#f3e9d6', PINK = '#f0a3a0'
/** Leaf-shaped ear from root to tip, with a lighter inside. */
const ear = (s: RigSculpt, q: number, root: Vec3, tip: Vec3, w: number, color: ColorLike, inner: ColorLike, flat = 0.4) => {
  const mid: Vec3 = [(root[0] + tip[0]) / 2, (root[1] + tip[1]) / 2, (root[2] + tip[2]) / 2], at = (p: Vec3, z = 0): Vec3 => [q * p[0], p[1], p[2] + z]
  s.loft([{ at: at(root), w: w * 0.6, d: w * flat }, { at: at(mid), w, d: w * flat }, { at: at(tip), w: w * 0.2, d: w * 0.12 }], { color, seg: 10, bone: 'head' })
  s.loft([{ at: at(root, w * flat * 0.7), w: w * 0.34, d: w * flat * 0.6 }, { at: at(mid, w * flat * 0.7), w: w * 0.6, d: w * flat * 0.5 }, { at: at(tip, w * 0.1), w: w * 0.12, d: w * 0.06 }], { color: inner, seg: 8, bone: 'head' })
}

const COW: QuadShape = { y: 0.86, front: 0.42, back: -0.46, x: 0.23, body: [[-0.76, 0.1, 0.13, 0.15], [-0.64, 0.06, 0.29, 0.29], [-0.25, 0, 0.36, 0.36], [0.15, 0, 0.35, 0.36], [0.46, 0.05, 0.3, 0.33], [0.64, 0.12, 0.17, 0.21]], neck: [[0.46, 0.14, 0.2, 0.24], [0.68, 0.27, 0.15, 0.19], [0.82, 0.36, 0.13, 0.15]], neckAt: [0.14, 0.52], headAt: [0.36, 0.8], leg: [0.115, 0.075, 0.062], foot: 'hoof', footSize: 0.13, tail: [0.24, -0.74, -0.08, -0.86], claws: 0 }
CREATURES.cow = {
  colors: { main: '#f7f1e6', trim: PINK, dark: '#3a2f33', glow: '#ff9a2e' }, radius: 0.62, height: 1.5, gait: [2, 2.6], reach: 1.9,
  crest: [[0, 1.24, 0.3, 0.26, 'chest'], [0, 1.24, 0, 0.3, 'body'], [0, 1.24, -0.3, 0.26, 'body']],
  draw(s, C) {
    drawQuad(s, COW, C)
    const y = COW.y, patch = (at: Vec3, size: Vec3, b: string, rot?: Vec3) => spot(s, at, size, C.dark, b, rot)
    patch([0.21, y + 0.17, 0.16], [0.19, 0.19, 0.2], 'body', [0, 0, -0.4]); patch([-0.24, y + 0.06, -0.32], [0.14, 0.26, 0.24], 'body'); patch([0.22, y + 0.02, -0.5], [0.13, 0.17, 0.15], 'body'); patch([-0.17, y + 0.2, 0.34], [0.16, 0.15, 0.17], 'chest')
    s.ball([0.15, 0.11, 0.16], { at: [0, y - 0.33, -0.3], color: C.trim, bone: 'body' }); s.mirror((q) => s.capsule(0.022, 0.09, { at: [q * 0.06, y - 0.45, -0.3], color: shade(C.trim, -0.08), bone: 'body', seg: 8 }))
    s.tube([[0, y + 0.24, -0.72], [0, y + 0.18, -0.84], [0, y - 0.12, -0.88]], 0.026, { color: C.main, bone: 'tail', seg: 8 }); s.loft([{ at: [0, y - 0.06, -0.88], w: 0.03, bone: 'tail2' }, { at: [0, y - 0.26, -0.89], w: 0.06, bone: 'tail2' }, { at: [0, y - 0.4, -0.88], w: 0.014, bone: 'tail2' }], { color: C.dark, seg: 8 })
    s.paint({ bone: 'head' })
    s.loft([{ at: [0, 1.25, 0.72], w: 0.14, d: 0.14, n: 2.3 }, { at: [0, 1.26, 0.86], w: 0.175, d: 0.17, n: 2.4 }, { at: [0, 1.19, 1.02], w: 0.14, d: 0.145, n: 2.4 }, { at: [0, 1.12, 1.12], w: 0.12, d: 0.12, n: 2.3 }], { color: C.main, seg: 20 })
    spot(s, [0.1, 1.29, 0.9], [0.11, 0.14, 0.13], C.dark, 'head')
    s.loft([{ at: [0, 1.12, 1.06], w: 0.13, d: 0.115, n: 2.5 }, { at: [0, 1.09, 1.17], w: 0.155, d: 0.115, n: 2.5 }, { at: [0, 1.08, 1.24], w: 0.13, d: 0.09, n: 2.4 }], { color: C.trim, seg: 18, rough: 0.4 })
    s.mirror((q) => { s.ball([0.026, 0.034, 0.02], { at: [q * 0.07, 1.12, 1.272], color: shade(C.trim, -0.45) }); s.spike([q * 0.1, 1.37, 0.8], [q * 0.23, 1.55, 0.88], 0.044, { color: IVORY, bend: [q * 0.05, -0.02, -0.02], bone: 'head' }); ear(s, q, [0.13, 1.32, 0.76], [0.42, 1.27, 0.74], 0.075, q > 0 ? C.dark : C.main, C.trim) })
    s.eyes(0.152, 1.27, 0.985, 0.037, { turn: 0.75, bone: 'head', ...(C.boss && { glow: C.glow }) }); s.puff([0.18, 0.12, 0.16], { at: [0, 1.42, 0.84], color: C.dark, bone: 'head', detail: 1 })
  },
  pose(r) { poseQuad(r, { y: 0.86, graze: [0.95, 0.35], wag: 0.6 }) },
}

const SHEEP: QuadShape = { y: 0.62, front: 0.24, back: -0.26, x: 0.16, body: [[-0.4, 0, 0.2, 0.2], [-0.1, 0, 0.3, 0.29], [0.2, 0, 0.28, 0.28], [0.38, 0.02, 0.16, 0.18]], neck: [[0.28, 0.1, 0.14, 0.16], [0.46, 0.24, 0.1, 0.12]], neckAt: [0.08, 0.32], headAt: [0.24, 0.48], leg: [0.07, 0.05, 0.042], foot: 'hoof', footSize: 0.09, tail: [0.12, -0.46, 0.02, -0.52] }
CREATURES.sheep = {
  colors: { main: '#fbf5e8', trim: '#e9c9b4', dark: '#4a3d44', glow: '#ff9a2e' }, radius: 0.45, height: 1.15, gait: [2.4, 3.6],
  crest: [[0, 0.98, 0.16, 0.2, 'chest'], [0, 1, -0.12, 0.22, 'body'], [0.24, 0.86, 0, 0.18, 'body'], [-0.24, 0.86, 0, 0.18, 'body']],
  draw(s, C) {
    drawQuad(s, { ...SHEEP, legColor: C.dark, footColor: shade(C.dark, -0.3) }, C)
    s.puff([0.8, 0.74, 1.0], { at: [0, 0.68, -0.04], color: C.main, bone: 'body', lumps: 18, detail: 3 })
    // Curls all over make it wool instead of cloud.
    for (let i = 0; i < 24; i++) { const v = 0.95 - (i / 23) * 1.65, a = i * 2.4, w = Math.sqrt(1 - v * v); s.ball(0.125 + (i % 3) * 0.014, { at: [Math.cos(a) * w * 0.3, 0.68 + v * 0.27, -0.04 + Math.sin(a) * w * 0.4], color: shade(C.main, i % 4 ? 0 : -0.03), bone: 'body', seg: 10, shade: 0.2 }) }
    s.puff([0.26, 0.24, 0.24], { at: [0, 0.76, -0.56], color: C.main, bone: 'tail', detail: 2 })
    s.paint({ bone: 'head' })
    s.loft([{ at: [0, 0.96, 0.42], w: 0.115, d: 0.12, n: 2.3 }, { at: [0, 0.95, 0.54], w: 0.125, d: 0.125, n: 2.3 }, { at: [0, 0.88, 0.68], w: 0.092, d: 0.09, n: 2.3 }, { at: [0, 0.84, 0.76], w: 0.066, d: 0.06, n: 2.2 }], { color: C.dark, seg: 18 })
    s.puff([0.36, 0.26, 0.34], { at: [0, 1.07, 0.46], color: C.main, lumps: 13, detail: 3 }); s.mirror((q) => { ear(s, q, [0.1, 0.99, 0.46], [0.32, 0.9, 0.46], 0.058, C.dark, C.trim); s.ball([0.012, 0.014, 0.01], { at: [q * 0.03, 0.855, 0.82], color: '#1d161a' }) })
    s.eyes(0.098, 0.985, 0.62, 0.03, { white: true, turn: 0.55, ...(C.boss && { glow: C.glow }) })
  },
  pose(r) { poseQuad(r, { y: 0.62, graze: [0.9, 0.3], wag: 1.4, bounce: 0.09 }) },
}

const PIG: QuadShape = { y: 0.46, front: 0.27, back: -0.28, x: 0.17, body: [[-0.5, 0.05, 0.13, 0.14], [-0.4, 0.03, 0.24, 0.24], [-0.1, 0, 0.29, 0.28], [0.2, 0.01, 0.28, 0.27], [0.42, 0.05, 0.2, 0.2]], neckAt: [0.04, 0.32], headAt: [0.08, 0.42], leg: [0.085, 0.06, 0.052], foot: 'hoof', footSize: 0.08, tail: [0.12, -0.5, 0.16, -0.6] }
CREATURES.pig = {
  colors: { main: '#f4a9a4', trim: '#fbc9bf', dark: '#7a4650', glow: '#ff9a2e' }, radius: 0.42, height: 0.85, gait: [3, 4.4],
  crest: [[0, 0.72, 0.16, 0.2, 'chest'], [0, 0.72, -0.06, 0.22, 'body'], [0, 0.7, -0.28, 0.18, 'body']],
  draw(s, C) {
    drawQuad(s, PIG, C)
    s.tube([[0, 0.58, -0.5], [0.05, 0.62, -0.56], [0.02, 0.69, -0.59], [-0.05, 0.65, -0.6], [-0.01, 0.59, -0.63], [0.05, 0.63, -0.67]], 0.02, { color: C.main, bone: 'tail', seg: 8, steps: 16 })
    s.paint({ bone: 'head' })
    s.loft([{ at: [0, 0.56, 0.32], w: 0.2, d: 0.2, n: 2.2 }, { at: [0, 0.57, 0.48], w: 0.215, d: 0.21, n: 2.2 }, { at: [0, 0.53, 0.62], w: 0.15, d: 0.145, n: 2.2 }], { color: C.main, seg: 20 })
    s.loft([{ at: [0, 0.51, 0.6], w: 0.105, d: 0.09 }, { at: [0, 0.505, 0.72], w: 0.105, d: 0.085 }, { at: [0, 0.505, 0.75], w: 0.115, d: 0.092 }], { color: C.trim, seg: 18 })
    s.mirror((q) => { s.ball([0.022, 0.034, 0.014], { at: [q * 0.042, 0.51, 0.782], color: C.dark }); s.loft([{ at: [q * 0.1, 0.72, 0.42], w: 0.085, d: 0.03 }, { at: [q * 0.15, 0.82, 0.48], w: 0.08, d: 0.026 }, { at: [q * 0.17, 0.79, 0.6], w: 0.02, d: 0.012 }], { color: shade(C.main, -0.08), seg: 10 }); s.ball([0.05, 0.03, 0.02], { at: [q * 0.155, 0.52, 0.585], rot: [0, q * 0.8, 0], color: shade(C.main, -0.1) }) })
    s.eyes(0.115, 0.625, 0.625, 0.03, { turn: 0.5, ...(C.boss && { glow: C.glow }) })
    if (C.boss) s.mirror((q) => s.spike([q * 0.09, 0.44, 0.66], [q * 0.15, 0.56, 0.78], 0.03, { color: IVORY }))
  },
  pose(r) { poseQuad(r, { y: 0.46, graze: [0.55, 0.25], wag: 2, bounce: 0.07 }) },
}

const HORSE: QuadShape = { y: 1.16, front: 0.44, back: -0.5, x: 0.17, body: [[-0.74, 0.08, 0.13, 0.17], [-0.6, 0.06, 0.25, 0.28], [-0.2, -0.02, 0.26, 0.28], [0.16, -0.02, 0.26, 0.29], [0.46, 0.05, 0.23, 0.3], [0.62, 0.1, 0.13, 0.2]], neck: [[0.42, 0.14, 0.17, 0.27], [0.68, 0.42, 0.12, 0.2], [0.84, 0.68, 0.1, 0.15], [0.9, 0.8, 0.09, 0.12]], neckAt: [0.14, 0.5], headAt: [0.76, 0.88], leg: [0.11, 0.066, 0.05], thigh: 0.17, foot: 'hoof', footSize: 0.12, tail: [0.24, -0.72, -0.12, -0.9] }
CREATURES.horse = {
  colors: { main: '#a5673f', trim: '#f7efe0', dark: '#3b2a2a', glow: '#ff9a2e' }, radius: 0.6, height: 2.1, gait: [2, 1.75], reach: 2.4,
  crest: [[0, 1.46, 0.3, 0.26, 'chest'], [0, 1.44, 0, 0.3, 'body'], [0, 1.44, -0.3, 0.3, 'body'], [0, 1.9, 0.72, 0.24, 'neck']],
  draw(s, C) {
    drawQuad(s, HORSE, C)
    // White socks, mane and a long tail.
    for (const [n, x, z] of [['fl2', 0.17, 0.44], ['fr2', -0.17, 0.44], ['bl2', 0.17, -0.5]] as const) s.loft([{ at: [x, 0.36, z], w: 0.062, bone: n }, { at: [x, 0.13, z], w: 0.057, bone: n }], { color: C.trim, seg: 12 })
    for (let i = 0; i < 7; i++) { const t = i / 6; s.loft([{ at: [0, lerp(1.98, 1.42, t), lerp(0.76, 0.3, t)], w: 0.045, d: 0.11 }, { at: [0.075, lerp(1.86, 1.3, t), lerp(0.7, 0.24, t)], w: 0.045, d: 0.1 }, { at: [0.12, lerp(1.7, 1.18, t), lerp(0.7, 0.26, t)], w: 0.016, d: 0.04 }], { color: shade(C.dark, i % 2 ? 0.05 : 0), bone: t > 0.7 ? 'chest' : 'neck', seg: 8 }) }
    s.loft([{ at: [0, 1.42, -0.7], w: 0.05, bone: 'tail' }, { at: [0, 1.36, -0.84], w: 0.08, bone: 'tail' }, { at: [0, 1.02, -0.92], w: 0.1, d: 0.09, bone: 'tail2' }, { at: [0, 0.68, -0.92], w: 0.07, bone: 'tail2' }, { at: [0, 0.5, -0.88], w: 0.012, bone: 'tail2' }], { color: C.dark, seg: 12 })
    s.paint({ bone: 'head' })
    s.loft([{ at: [0, 1.96, 0.8], w: 0.095, d: 0.12, n: 2.3 }, { at: [0, 1.95, 0.94], w: 0.115, d: 0.14, n: 2.3 }, { at: [0, 1.84, 1.1], w: 0.082, d: 0.11, n: 2.3 }, { at: [0, 1.72, 1.26], w: 0.07, d: 0.085, n: 2.4 }, { at: [0, 1.67, 1.33], w: 0.072, d: 0.07, n: 2.4 }], { color: C.main, seg: 18 })
    s.loft([{ at: [0, 1.72, 1.27], w: 0.075, d: 0.088, n: 2.4 }, { at: [0, 1.66, 1.35], w: 0.078, d: 0.076, n: 2.4 }], { color: shade(C.dark, 0.1), seg: 14 }); s.loft([{ at: [0, 2.03, 1.03], w: 0.03, d: 0.02 }, { at: [0, 1.92, 1.16], w: 0.045, d: 0.02 }, { at: [0, 1.81, 1.27], w: 0.028, d: 0.02 }], { color: C.trim, seg: 8 })
    s.mirror((q) => { s.ball([0.014, 0.018, 0.012], { at: [q * 0.04, 1.7, 1.42], color: '#1d1518' }); s.loft([{ at: [q * 0.06, 2.05, 0.84], w: 0.04, d: 0.028 }, { at: [q * 0.08, 2.14, 0.84], w: 0.042, d: 0.026 }, { at: [q * 0.075, 2.24, 0.87], w: 0.008, d: 0.008 }], { color: C.main, seg: 8 }) })
    s.puff([0.14, 0.16, 0.2], { at: [0, 2.09, 0.92], color: C.dark, detail: 1 }); s.eyes(0.1, 1.97, 1.01, 0.033, { turn: 0.95, ...(C.boss && { glow: C.glow }) })
  },
  pose(r) { poseQuad(r, { y: 1.16, swing: [0.4, 0.9], graze: [1.35, 0.1], wag: 0.7, rear: 0.7, hind: 0.5, bounce: 0.035 }) },
}

const DOG: QuadShape = { y: 0.46, front: 0.2, back: -0.24, x: 0.105, body: [[-0.36, 0.03, 0.08, 0.09], [-0.27, 0.02, 0.135, 0.14], [-0.04, 0.02, 0.13, 0.13], [0.16, 0.02, 0.16, 0.17], [0.3, 0.06, 0.1, 0.12]], neck: [[0.2, 0.08, 0.12, 0.14], [0.32, 0.22, 0.095, 0.11]], neckAt: [0.08, 0.22], headAt: [0.24, 0.32], leg: [0.062, 0.043, 0.036], thigh: 0.095, foot: 'paw', footSize: 0.072, tail: [0.1, -0.34, 0.24, -0.46] }
CREATURES.dog = {
  colors: { main: '#d9995a', trim: '#fff3df', dark: '#4a3230', glow: '#e2483d' }, radius: 0.32, height: 0.95, gait: [4, 3.6],
  crest: [[0, 0.68, 0.16, 0.16, 'chest'], [0, 0.64, -0.02, 0.18, 'body'], [0, 0.64, -0.2, 0.15, 'body']],
  draw(s, C) {
    drawQuad(s, { ...DOG, footColor: C.trim }, C)
    s.loft([{ at: [0, 0.39, 0.02], w: 0.09, d: 0.07 }, { at: [0, 0.4, 0.18], w: 0.12, d: 0.11 }, { at: [0, 0.55, 0.31], w: 0.075, d: 0.09 }], { color: C.trim, bone: 'chest', seg: 12 })
    s.torus(0.105, 0.021, { at: [0, 0.62, 0.285], rot: [0.75, 0, 0], color: C.glow, bone: 'neck' }); s.ball([0.026, 0.03, 0.014], { at: [0, 0.545, 0.39], color: '#ffd25e', metal: 0.4, rough: 0.35, bone: 'neck' })
    s.loft([{ at: [0, 0.54, -0.33], w: 0.04, bone: 'tail' }, { at: [0, 0.66, -0.42], w: 0.05, bone: 'tail' }, { at: [0, 0.8, -0.42], w: 0.045, bone: 'tail2' }, { at: [0, 0.87, -0.36], w: 0.012, bone: 'tail2' }], { color: C.main, seg: 10 }); s.ball([0.035, 0.05, 0.04], { at: [0, 0.845, -0.385], color: C.trim, bone: 'tail2' })
    s.paint({ bone: 'head' }).joint('jaw', [0, 0.71, 0.44], 'head')
    s.loft([{ at: [0, 0.79, 0.27], w: 0.115, d: 0.115 }, { at: [0, 0.81, 0.36], w: 0.142, d: 0.135, n: 2.2 }, { at: [0, 0.79, 0.46], w: 0.115, d: 0.11, n: 2.2 }], { color: C.main, seg: 20 })
    s.loft([{ at: [0, 0.765, 0.44], w: 0.085, d: 0.066, n: 2.3 }, { at: [0, 0.745, 0.56], w: 0.062, d: 0.05, n: 2.3 }, { at: [0, 0.745, 0.6], w: 0.045, d: 0.036, n: 2.2 }], { color: C.trim, seg: 14 }); s.loft([{ at: [0, 0.86, 0.45], w: 0.022, d: 0.02 }, { at: [0, 0.93, 0.37], w: 0.018, d: 0.02 }], { color: C.trim, seg: 8 })
    s.ball([0.034, 0.026, 0.025], { at: [0, 0.785, 0.612], color: C.dark, rough: 0.2 }); s.loft([{ at: [0, 0.715, 0.44], w: 0.06, d: 0.022 }, { at: [0, 0.695, 0.55], w: 0.04, d: 0.018 }], { color: C.dark, bone: 'jaw', seg: 10 }); s.ball([0.024, 0.01, 0.045], { at: [0, 0.712, 0.545], color: '#ef7f86', bone: 'jaw' })
    s.mirror((q) => s.loft([{ at: [q * 0.1, 0.91, 0.34], w: 0.05, d: 0.026 }, { at: [q * 0.165, 0.87, 0.35], w: 0.058, d: 0.026 }, { at: [q * 0.18, 0.74, 0.37], w: 0.05, d: 0.022 }, { at: [q * 0.172, 0.67, 0.38], w: 0.018, d: 0.012 }], { color: C.dark, seg: 10 }))
    s.eyes(0.07, 0.835, 0.475, 0.027, { turn: 0.35, ...(C.boss && { glow: C.glow }) })
  },
  pose(r) { poseQuad(r, { y: 0.46, wag: 2.6, jaw: true, bounce: 0.08 }) },
}

const CAT: QuadShape = { y: 0.34, front: 0.17, back: -0.2, x: 0.08, body: [[-0.3, 0.02, 0.065, 0.075], [-0.22, 0.01, 0.105, 0.11], [0, 0.01, 0.1, 0.1], [0.16, 0.015, 0.105, 0.115], [0.25, 0.04, 0.07, 0.085]], neck: [[0.17, 0.05, 0.085, 0.1], [0.26, 0.15, 0.075, 0.085]], neckAt: [0.05, 0.18], headAt: [0.18, 0.26], leg: [0.045, 0.032, 0.028], thigh: 0.072, foot: 'paw', footSize: 0.055, tail: [0.06, -0.28, 0.24, -0.36] }
CREATURES.cat = {
  colors: { main: '#e98f4a', trim: '#fff1dc', dark: '#b85f2c', glow: '#8fdc5a' }, radius: 0.26, height: 0.75, gait: [4, 4.4],
  crest: [[0, 0.5, 0.14, 0.14, 'chest'], [0, 0.48, 0, 0.16, 'body'], [0, 0.48, -0.16, 0.13, 'body']],
  draw(s, C) {
    drawQuad(s, { ...CAT, footColor: C.trim }, C)
    s.loft([{ at: [0, 0.3, 0.06], w: 0.06, d: 0.05 }, { at: [0, 0.31, 0.17], w: 0.08, d: 0.08 }, { at: [0, 0.41, 0.255], w: 0.05, d: 0.06 }], { color: C.trim, bone: 'chest', seg: 10 })
    for (let i = 0; i < 4; i++) { const z = -0.22 + i * 0.11, k = i < 3 ? 'body' : 'chest', w = [0.1, 0.1, 0.1, 0.105][i]!; s.tube([[-w, 0.36, z], [-w * 0.72, 0.432, z], [0, 0.458, z], [w * 0.72, 0.432, z], [w, 0.36, z]], (t) => 0.006 + 0.012 * Math.sin(t * Math.PI), { color: C.dark, bone: k, seg: 6, steps: 10 }) }
    s.tube([[0, 0.4, -0.27], [0, 0.44, -0.37], [0, 0.58, -0.41]], 0.027, { color: C.main, bone: 'tail', seg: 8 }); s.tube([[0, 0.58, -0.41], [0, 0.72, -0.39], [0, 0.8, -0.32]], (t) => lerp(0.028, 0.02, t), { color: C.main, bone: 'tail2', seg: 8 }); s.ball([0.027, 0.036, 0.03], { at: [0, 0.8, -0.32], color: C.dark, bone: 'tail2' })
    s.paint({ bone: 'head' })
    s.loft([{ at: [0, 0.6, 0.2], w: 0.1, d: 0.1 }, { at: [0, 0.61, 0.29], w: 0.14, d: 0.118, n: 2.2 }, { at: [0, 0.595, 0.37], w: 0.118, d: 0.098, n: 2.2 }, { at: [0, 0.585, 0.41], w: 0.07, d: 0.06 }], { color: C.main, seg: 20 })
    s.mirror((q) => { s.ball([0.042, 0.032, 0.03], { at: [q * 0.03, 0.558, 0.412], color: C.trim }); ear(s, q, [0.085, 0.69, 0.28], [0.105, 0.815, 0.275], 0.05, C.main, PINK, 0.34); for (let i = 0; i < 2; i++) s.capsule(0.003, 0.11, { at: [q * 0.1, 0.562 - i * 0.018, 0.415], rot: [0, q * 0.35, Math.PI / 2 + q * (0.12 - i * 0.24)], color: '#fffaf0', seg: 5 }); s.capsule(0.009, 0.05, { at: [q * 0.035, 0.712, 0.33], rot: [-0.9, 0, q * 0.25], color: C.dark, seg: 6 }) })
    s.ball([0.016, 0.011, 0.011], { at: [0, 0.58, 0.44], color: '#e5737a' })
    // Big green eyes with a slit.
    s.mirror((q) => { s.ball([0.034, 0.034, 0.02], { at: [q * 0.058, 0.625, 0.388], rot: [-0.1, q * 0.35, 0], color: C.glow, glow: C.boss ? 4 : 0.25, rough: 0.15, shade: 0 }); s.ball([0.011, 0.027, 0.01], { at: [q * 0.059, 0.625, 0.405], rot: [0, q * 0.35, 0], color: '#1d1a20' }) })
  },
  pose(r) { poseQuad(r, { y: 0.34, wag: 0.8, bounce: 0.05 }); r.rot('tail2', -0.2, Math.sin(r.t * 1.6) * 0.5, Math.sin(r.t * 2.1) * 0.4) },
}

const WOLF: QuadShape = { y: 0.74, front: 0.3, back: -0.38, x: 0.14, body: [[-0.56, 0.04, 0.1, 0.12], [-0.44, 0.02, 0.17, 0.18], [-0.1, 0.02, 0.165, 0.17], [0.2, 0.03, 0.22, 0.25], [0.42, 0.08, 0.17, 0.2]], neck: [[0.28, 0.1, 0.2, 0.24], [0.46, 0.24, 0.17, 0.2], [0.58, 0.33, 0.12, 0.14]], neckAt: [0.1, 0.34], headAt: [0.34, 0.54], leg: [0.082, 0.052, 0.04], thigh: 0.13, foot: 'paw', footSize: 0.09, claws: 0.045, tail: [0.1, -0.54, 0.02, -0.76] }
CREATURES.wolf = {
  colors: { main: '#77839a', trim: '#e9e6df', dark: '#38404f', glow: '#ffc23c' }, radius: 0.42, height: 1.3, gait: [4, 2.1], reach: 1.8,
  crest: [[0, 1.1, 0.3, 0.24, 'chest'], [0, 1.0, 0.04, 0.24, 'body'], [0, 0.96, -0.22, 0.22, 'body']],
  draw(s, C) {
    drawQuad(s, { ...WOLF, footColor: C.trim }, C)
    // Dark saddle, pale chest and a thick ruff.
    s.loft([{ at: [0, 0.84, -0.44], w: 0.11, d: 0.09 }, { at: [0, 0.86, -0.08], w: 0.12, d: 0.09 }, { at: [0, 0.95, 0.24], w: 0.15, d: 0.1 }, { at: [0, 1.08, 0.46], w: 0.11, d: 0.09 }], { color: C.dark, bone: [['body', 0.5], ['chest', 0.5]], seg: 12 })
    s.loft([{ at: [0, 0.6, 0.12], w: 0.13, d: 0.08 }, { at: [0, 0.68, 0.34], w: 0.16, d: 0.14 }, { at: [0, 0.88, 0.52], w: 0.12, d: 0.12 }], { color: C.trim, bone: 'chest', seg: 12 })
    for (let i = 0; i < 8; i++) { const a = -1.9 + (i / 7) * 3.8; s.loft([{ at: [Math.sin(a) * 0.15, 0.98 + Math.cos(a) * 0.12, 0.5], w: 0.075, d: 0.05 }, { at: [Math.sin(a) * 0.23, 0.94 + Math.cos(a) * 0.19, 0.3], w: 0.01 }], { color: Math.abs(a) > 1.5 ? C.trim : C.main, bone: 'neck', seg: 8 }) }
    s.loft([{ at: [0, 0.82, -0.5], w: 0.06, bone: 'tail' }, { at: [0, 0.78, -0.68], w: 0.1, bone: 'tail' }, { at: [0, 0.7, -0.88], w: 0.105, bone: 'tail2' }, { at: [0, 0.6, -1.02], w: 0.06, bone: 'tail2' }], { color: C.main, seg: 12 }); s.loft([{ at: [0, 0.65, -0.96], w: 0.078 }, { at: [0, 0.56, -1.1], w: 0.01 }], { color: C.dark, bone: 'tail2', seg: 10 })
    s.paint({ bone: 'head' }).joint('jaw', [0, 1.0, 0.7], 'head')
    s.loft([{ at: [0, 1.08, 0.5], w: 0.13, d: 0.13 }, { at: [0, 1.11, 0.62], w: 0.155, d: 0.135, n: 2.2 }, { at: [0, 1.07, 0.74], w: 0.11, d: 0.1, n: 2.2 }], { color: C.main, seg: 18 })
    s.loft([{ at: [0, 1.06, 0.7], w: 0.09, d: 0.07, n: 2.4 }, { at: [0, 1.03, 0.86], w: 0.062, d: 0.05, n: 2.4 }, { at: [0, 1.02, 0.95], w: 0.045, d: 0.036, n: 2.3 }], { color: C.main, seg: 14 }); s.ball([0.035, 0.028, 0.026], { at: [0, 1.045, 0.965], color: '#1e1c24', rough: 0.25 })
    s.mirror((q) => { s.loft([{ at: [q * 0.1, 1.05, 0.7], w: 0.06, d: 0.07 }, { at: [q * 0.17, 1.0, 0.6], w: 0.04, d: 0.06 }, { at: [q * 0.2, 0.95, 0.5], w: 0.006 }], { color: C.trim, seg: 8 }); ear(s, q, [0.085, 1.2, 0.56], [0.125, 1.4, 0.54], 0.062, C.main, C.dark, 0.36); s.spike([q * 0.035, 0.995, 0.92], [q * 0.036, 0.94, 0.925], 0.012, { color: IVORY, seg: 6 }) })
    s.loft([{ at: [0, 1.0, 0.7], w: 0.075, d: 0.03 }, { at: [0, 0.975, 0.9], w: 0.045, d: 0.022 }], { color: C.trim, bone: 'jaw', seg: 10 })
    s.eyes(0.08, 1.125, 0.735, 0.026, { glow: C.glow, slant: 0.45 })
  },
  pose(r) { poseQuad(r, { y: 0.74, wag: 0.8, jaw: true }) },
}

const BEAR: QuadShape = { y: 0.86, front: 0.42, back: -0.46, x: 0.25, body: [[-0.74, 0, 0.14, 0.16], [-0.6, 0, 0.32, 0.32], [-0.2, 0, 0.37, 0.36], [0.18, 0.05, 0.38, 0.4], [0.46, 0.08, 0.31, 0.34], [0.62, 0.1, 0.2, 0.22]], neck: [[0.4, 0.16, 0.27, 0.3], [0.64, 0.24, 0.22, 0.24], [0.76, 0.26, 0.18, 0.19]], neckAt: [0.14, 0.48], headAt: [0.26, 0.74], leg: [0.16, 0.115, 0.1], thigh: 0.2, foot: 'paw', footSize: 0.16, claws: 0.09, tail: [0.12, -0.74, 0.1, -0.82] }
CREATURES.bear = {
  colors: { main: '#8a5a3c', trim: '#d9ab7c', dark: '#4a2f26', glow: '#ff9a2e' }, radius: 0.7, height: 1.55, gait: [2, 2.2], reach: 2.2,
  crest: [[0, 1.3, 0.26, 0.32, 'chest'], [0, 1.24, -0.06, 0.32, 'body'], [0, 1.18, -0.36, 0.28, 'body'], [0.26, 1.18, 0.2, 0.26, 'chest'], [-0.26, 1.18, 0.2, 0.26, 'chest']],
  draw(s, C) {
    drawQuad(s, BEAR, C)
    s.ball([0.27, 0.19, 0.27], { at: [0, 1.2, 0.26], color: C.main, bone: 'chest' }); s.ball(0.1, { at: [0, 0.98, -0.78], color: C.main, bone: 'tail' })
    s.paint({ bone: 'head' }).joint('jaw', [0, 1.02, 0.94], 'head')
    s.loft([{ at: [0, 1.14, 0.7], w: 0.21, d: 0.2 }, { at: [0, 1.17, 0.84], w: 0.25, d: 0.225, n: 2.2 }, { at: [0, 1.12, 1.0], w: 0.18, d: 0.165, n: 2.2 }], { color: C.main, seg: 20 })
    s.loft([{ at: [0, 1.09, 0.98], w: 0.13, d: 0.1, n: 2.3 }, { at: [0, 1.07, 1.12], w: 0.11, d: 0.082, n: 2.3 }, { at: [0, 1.07, 1.18], w: 0.08, d: 0.055 }], { color: C.trim, seg: 16 }); s.ball([0.06, 0.042, 0.035], { at: [0, 1.115, 1.2], color: '#241b20', rough: 0.25 })
    s.loft([{ at: [0, 1.0, 0.96], w: 0.105, d: 0.04 }, { at: [0, 0.975, 1.13], w: 0.075, d: 0.032 }], { color: C.dark, bone: 'jaw', seg: 12 }); s.mirror((q) => { s.spike([q * 0.05, 1.02, 1.15], [q * 0.052, 0.95, 1.155], 0.017, { color: IVORY, seg: 6 }); s.ball([0.085, 0.085, 0.05], { at: [q * 0.19, 1.36, 0.8], color: C.main }); s.ball([0.052, 0.052, 0.03], { at: [q * 0.19, 1.36, 0.838], color: C.trim }) })
    s.eyes(0.1, 1.2, 1.045, 0.028, { turn: 0.4, ...(C.boss && { glow: C.glow, slant: 0.4 }) })
  },
  pose(r) { poseQuad(r, { y: 0.86, graze: [0.5, 0.3], wag: 0.5, rear: 0.95, jaw: true, bounce: 0.05 }) },
}

CREATURES.chicken = {
  colors: { main: '#fdf6e8', trim: '#e2483d', dark: '#e0a13a', glow: '#ff9a2e' }, radius: 0.22, height: 0.62, gait: [3, 9],
  crest: [[0, 0.44, 0.02, 0.12, 'body'], [0, 0.44, -0.12, 0.12, 'body']],
  draw(s, C) {
    s.joint('body', [0, 0.32, 0], null).joint('neck', [0, 0.38, 0.12]).joint('head', [0, 0.52, 0.18], 'neck').joint('tail', [0, 0.38, -0.16]).joint('wingL', [0.13, 0.36, 0.04]).joint('wingR', [-0.13, 0.36, 0.04])
    s.loft([{ at: [0, 0.4, -0.24], w: 0.05, d: 0.06 }, { at: [0, 0.34, -0.14], w: 0.135, d: 0.13 }, { at: [0, 0.3, 0.02], w: 0.155, d: 0.15 }, { at: [0, 0.34, 0.14], w: 0.115, d: 0.12 }], { color: C.main, seg: 20 })
    s.loft([{ at: [0, 0.32, 0.1], w: 0.11, d: 0.11 }, { at: [0, 0.45, 0.17], w: 0.078, d: 0.08 }, { at: [0, 0.54, 0.18], w: 0.068, d: 0.07 }], { color: C.main, bone: 'neck', seg: 14 })
    for (let i = -2; i <= 2; i++) s.loft([{ at: [i * 0.022, 0.39, -0.2], w: 0.03, d: 0.02 }, { at: [i * 0.06, 0.52 - Math.abs(i) * 0.02, -0.3], w: 0.042, d: 0.02 }, { at: [i * 0.075, 0.56 - Math.abs(i) * 0.03, -0.37], w: 0.012, d: 0.01 }], { color: i % 2 ? shade(C.main, -0.12) : C.main, bone: 'tail', seg: 8 })
    s.paint({ bone: 'head' }); s.ball([0.072, 0.075, 0.075], { at: [0, 0.57, 0.19], color: C.main, seg: 16 })
    for (let i = 0; i < 3; i++) s.ball([0.016, 0.036 - Math.abs(i - 1) * 0.008, 0.03], { at: [0, 0.65 - Math.abs(i - 0.8) * 0.01, 0.235 - i * 0.045], color: C.trim, seg: 10 })
    s.loft([{ at: [0, 0.565, 0.25], w: 0.03, d: 0.026 }, { at: [0, 0.55, 0.325], w: 0.005 }], { color: C.dark, seg: 10 }); s.mirror((q) => s.ball([0.013, 0.03, 0.013], { at: [q * 0.014, 0.505, 0.255], color: C.trim, seg: 8 })); s.eyes(0.056, 0.587, 0.232, 0.018, { turn: 0.9, ...(C.boss && { glow: C.glow }) })
    s.mirror((q) => {
      const W = q > 0 ? 'wingL' : 'wingR', L = q > 0 ? 'legL' : 'legR', F = q > 0 ? 'footL' : 'footR', x = q * 0.07
      s.loft([{ at: [q * 0.13, 0.37, 0.08], w: 0.03, d: 0.05 }, { at: [q * 0.16, 0.33, -0.02], w: 0.032, d: 0.085 }, { at: [q * 0.145, 0.33, -0.15], w: 0.01, d: 0.02 }], { color: shade(C.main, -0.1), bone: W, seg: 12 })
      s.joint(L, [x, 0.22, 0.01]).joint(F, [x, 0.03, 0.01], L)
      s.capsule(0.013, 0.2, { at: [x, 0.12, 0.01], color: C.dark, bone: L, seg: 8 }); for (let i = -1; i <= 1; i++) s.capsule(0.011, 0.085, { at: [x + i * 0.022, 0.014, 0.045], rot: [Math.PI / 2, i * 0.45, 0], color: C.dark, bone: F, seg: 6 }); s.capsule(0.01, 0.05, { at: [x, 0.014, -0.012], rot: [Math.PI / 2, 0, 0], color: C.dark, bone: F, seg: 6 })
    })
  },
  pose(r) {
    const { m, at, t, dead: D } = r, p = r.phase, peck = r.mood(5, 0.3) * (1 - m) * (1 - D), flap = Math.max(r.run, r.hurt, Math.abs(at)) * (1 - D)
    r.shift('body', 0, Math.abs(Math.sin(p)) * 0.02 * m - D * 0.2, at * 0.1).rot('body', peck * 0.3 + at * 0.25, 0, D * 1.5 + Math.sin(p) * 0.09 * m)
    const nod = Math.sin(p * 2) * 0.16 * m
    r.rot('neck', peck * (1.25 + Math.sin(t * 13) * 0.16) + nod + at * 0.5, Math.sin(t * 0.8 + r.seed) * 0.4 * (1 - m) * (1 - peck)).rot('head', -nod + peck * 0.2, 0).rot('tail', Math.sin(t * 2) * 0.06)
    for (const [w, l, f, q] of [['wingL', 'legL', 'footL', 1], ['wingR', 'legR', 'footR', -1]] as const) {
      const sw = Math.sin(p + (q > 0 ? 0 : Math.PI)) * 0.75 * m
      r.rot(w, 0, 0, q * (0.08 + flap * (0.7 + Math.sin(t * 34) * 0.6))).rot(l, -sw * (1 - D) + (at > 0 ? 0 : 0)).rot(f, sw * 0.7 + Math.max(0, sw) * 0.4)
    }
  },
} satisfies CreatureDef

