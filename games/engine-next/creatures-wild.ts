import { CREATURES, lerp, shade, stepLeg, TAU } from './creatures-kit'
import type { Vec3 } from './math'
import type { Motion, RigSculpt } from './rig'

// Things with other plans than four legs: hoppers, crawlers, slitherers,
// swimmers and fliers. Fliers and swimmers have their origin in the middle.

const IVORY = '#f3e9d6'

CREATURES.dinosaur = {
  colors: { main: '#5ea85c', trim: '#f0dfa6', dark: '#2f5f4a', glow: '#ffb52e' }, radius: 0.6, height: 1.95, gait: [2, 1.9], reach: 2.4,
  crest: [[0, 1.42, 0.24, 0.3, 'chest'], [0, 1.36, -0.08, 0.32, 'body'], [0, 1.26, -0.4, 0.28, 'tail1'], [0.13, 1.88, 0.72, 0.22, 'head'], [-0.13, 1.88, 0.72, 0.22, 'head']],
  draw(s, C) {
    s.joint('body', [0, 1.05, 0], null).joint('chest', [0, 1.12, 0.26]).joint('neck', [0, 1.34, 0.46], 'chest').joint('head', [0, 1.62, 0.66], 'neck').joint('jaw', [0, 1.55, 0.74], 'head').joint('tail1', [0, 1.06, -0.36]).joint('tail2', [0, 1, -0.84], 'tail1').joint('tail3', [0, 0.95, -1.28], 'tail2')
    s.loft([{ at: [0, 1.06, -0.46], w: 0.18, d: 0.2, bone: 'tail1' }, { at: [0, 1.04, -0.14], w: 0.3, d: 0.33 }, { at: [0, 1.1, 0.18], w: 0.3, d: 0.33, bone: [['body', 0.5], ['chest', 0.5]] }, { at: [0, 1.24, 0.42], w: 0.22, d: 0.25, bone: 'chest' }, { at: [0, 1.45, 0.56], w: 0.155, d: 0.18, bone: 'neck' }, { at: [0, 1.62, 0.66], w: 0.14, d: 0.15, bone: 'neck' }], { color: C.main, seg: 20, shade: 0.2 })
    s.loft([{ at: [0, 0.86, -0.3], w: 0.14, d: 0.12 }, { at: [0, 0.86, 0.02], w: 0.21, d: 0.19 }, { at: [0, 0.98, 0.3], w: 0.2, d: 0.17, bone: 'chest' }, { at: [0, 1.22, 0.52], w: 0.13, d: 0.11, bone: 'chest' }, { at: [0, 1.42, 0.64], w: 0.1, d: 0.08, bone: 'neck' }], { color: C.trim, seg: 14 })
    s.loft([{ at: [0, 1.07, -0.34], w: 0.21, d: 0.23, bone: 'tail1' }, { at: [0, 1.02, -0.84], w: 0.13, d: 0.14, bone: [['tail1', 0.5], ['tail2', 0.5]] }, { at: [0, 0.97, -1.28], w: 0.075, d: 0.08, bone: [['tail2', 0.5], ['tail3', 0.5]] }, { at: [0, 0.98, -1.75], w: 0.012, bone: 'tail3' }], { color: C.main, seg: 14 })
    // Dark saddle bars and a row of plates down the back.
    for (const [z, y, w, h, b] of [[0.26, 1.18, 0.28, 0.29, 'chest'], [0.02, 1.08, 0.31, 0.32, 'body'], [-0.22, 1.05, 0.28, 0.3, 'body'], [-0.52, 1.05, 0.185, 0.19, 'tail1'], [-0.82, 1.02, 0.135, 0.145, 'tail2'], [-1.1, 0.985, 0.1, 0.105, 'tail2']] as const) s.tube([[-w, y + h * 0.25, z], [-w * 0.74, y + h * 0.76, z - 0.02], [0, y + h * 1.03, z - 0.04], [w * 0.74, y + h * 0.76, z - 0.02], [w, y + h * 0.25, z]], (t) => 0.012 + 0.034 * Math.sin(t * Math.PI), { color: C.dark, bone: b, seg: 6, steps: 8 })
    s.paint({ bone: 'head' })
    s.loft([{ at: [0, 1.7, 0.56], w: 0.14, d: 0.13 }, { at: [0, 1.75, 0.72], w: 0.2, d: 0.17, n: 2.4 }, { at: [0, 1.7, 0.92], w: 0.17, d: 0.13, n: 2.5 }, { at: [0, 1.65, 1.16], w: 0.135, d: 0.095, n: 2.6 }, { at: [0, 1.64, 1.27], w: 0.1, d: 0.065, n: 2.4 }], { color: C.main, seg: 18 })
    s.loft([{ at: [0, 1.55, 0.7], w: 0.155, d: 0.065, n: 2.5 }, { at: [0, 1.51, 0.98], w: 0.13, d: 0.055, n: 2.5 }, { at: [0, 1.51, 1.2], w: 0.08, d: 0.038, n: 2.4 }], { color: C.trim, bone: 'jaw', seg: 14 }); s.loft([{ at: [0, 1.59, 0.76], w: 0.12, d: 0.02 }, { at: [0, 1.56, 1.12], w: 0.07, d: 0.02 }], { color: '#b4474f', bone: 'jaw', seg: 10 })
    s.mirror((q) => {
      for (let i = 0; i < 4; i++) { const z = 0.94 + i * 0.09, x = q * lerp(0.125, 0.09, i / 3); s.spike([x, 1.6, z], [x, 1.53, z + 0.01], 0.018, { color: IVORY, seg: 5 }); if (i < 3) s.spike([x * 0.86, 1.545, z + 0.04], [x * 0.86, 1.6, z + 0.05], 0.014, { color: IVORY, bone: 'jaw', seg: 5 }) }
      s.ball([0.05, 0.04, 0.09], { at: [q * 0.135, 1.86, 0.78], rot: [0.25, 0, q * -0.35], color: C.dark }); s.ball([0.018, 0.014, 0.018], { at: [q * 0.05, 1.7, 1.27], color: C.dark })
      const [L, S, A, F, W, H] = q > 0 ? ['legL', 'shinL', 'footL', 'toeL', 'armL', 'foreL'] as const : ['legR', 'shinR', 'footR', 'toeR', 'armR', 'foreR'] as const, x = q * 0.24
      s.joint(L, [x, 1, -0.02]).joint(S, [x, 0.56, 0.16], L).joint(A, [x, 0.24, -0.12], S).joint(F, [x, 0.06, -0.02], A).joint(W, [q * 0.2, 1.18, 0.44], 'chest').joint(H, [q * 0.24, 1.02, 0.5], W)
      s.loft([{ at: [q * 0.18, 1.12, -0.04], w: 0.13, d: 0.17, bone: [['body', 0.5], [L, 0.5]] }, { at: [x, 0.9, 0], w: 0.15, d: 0.2, bone: L }, { at: [x, 0.62, 0.12], w: 0.1, d: 0.115, bone: L }, { at: [x, 0.52, 0.12], w: 0.085, d: 0.09, bone: S }, { at: [x, 0.36, -0.03], w: 0.062, d: 0.07, bone: S }, { at: [x, 0.24, -0.12], w: 0.05, bone: A }, { at: [x, 0.09, -0.04], w: 0.052, bone: A }], { color: C.main, seg: 14 })
      s.loft([{ at: [x, 0.055, -0.09], w: 0.06, d: 0.05, n: 2.4 }, { at: [x, 0.06, 0.06], w: 0.1, d: 0.052, n: 2.4 }, { at: [x, 0.045, 0.16], w: 0.09, d: 0.036, n: 2.4 }], { color: C.main, bone: F, seg: 12 }); for (let i = -1; i <= 1; i++) s.spike([x + i * 0.055, 0.045, 0.17], [x + i * 0.07, 0.018, 0.29], 0.03, { color: IVORY, bone: F, seg: 6 })
      s.loft([{ at: [q * 0.19, 1.2, 0.42], w: 0.05, bone: W }, { at: [q * 0.24, 1.02, 0.5], w: 0.036, bone: W }, { at: [q * 0.22, 0.98, 0.64], w: 0.028, bone: H }], { color: C.main, seg: 10 }); for (const k of [-1, 1]) s.spike([q * 0.22 + k * 0.014, 0.975, 0.64], [q * 0.22 + k * 0.022, 0.92, 0.71], 0.013, { color: IVORY, bone: H, seg: 5 })
    })
    s.eyes(0.168, 1.81, 0.82, 0.036, { glow: C.glow, turn: 0.9 }); s.mirror((q) => s.ball([0.01, 0.026, 0.02], { at: [q * 0.192, 1.81, 0.835], color: '#1c1a1e', seg: 8 }))
  },
  pose(r) {
    const { m, run, at, t, hurt, dead: D } = r, p = r.phase, wind = Math.max(0, -at) / 0.6, up = Math.max(0, at), lean = run * 0.2 * m
    r.shift('body', 0, Math.abs(Math.sin(p)) * 0.06 * m - D * 0.78 + Math.sin(t * 1.6) * 0.012, at * 0.25).rot('body', lean + at * 0.18, -Math.sin(p) * 0.1 * m, Math.cos(p) * 0.05 * m + D * 1.45)
    r.rot('chest', -lean * 0.4 - wind * 0.2, Math.sin(p) * 0.08 * m).rot('neck', -lean * 0.5 + Math.sin(p * 2) * 0.05 * m - wind * 0.35 + up * 0.5 - hurt * 0.4, Math.sin(t * 0.8 + r.seed) * 0.3 * (1 - m)).rot('head', -Math.sin(p * 2 + 0.5) * 0.05 * m - wind * 0.25 - up * 0.2 + hurt * 0.3, Math.sin(t * 0.8 + r.seed) * 0.2 * (1 - m)).rot('jaw', 0.05 + wind * 0.75 + r.mood(6, 0.12) * 0.3 * (1 - m))
    for (let i = 1; i < 4; i++) r.rot(TAILS[i]!, 0.04 * i - run * 0.06, Math.sin(t * 1.9 + r.seed - i * 0.7) * 0.16 + Math.sin(p - i * 0.6) * 0.14 * m, 0)
    for (const [L, S, A, F, off] of [['legL', 'shinL', 'footL', 'toeL', 0], ['legR', 'shinR', 'footR', 'toeR', Math.PI]] as const) {
      const sw = Math.sin(p + off) * lerp(0.5, 0.85, run) * m, li = Math.max(0, Math.cos(p + off + 0.3)) * lerp(0.6, 1.1, run) * m
      r.rot(L, (-sw - li * 0.25 - lean) * (1 - D)).rot(S, li * 0.9).rot(A, -li * 0.5 + sw * 0.35).rot(F, sw * 0.65 + li * 0.3)
    }
    for (const [W, H, k] of [['armL', 'foreL', 1], ['armR', 'foreR', -1]] as const) r.rot(W, 0.15 + Math.sin(p + k) * 0.2 * m - up * 0.6, 0, k * 0.1).rot(H, Math.sin(t * 3 + k) * 0.12)
  },
}
const TAILS = ['', 'tail1', 'tail2', 'tail3'] as const

/** Eight legs: hip, high knee, pointed foot. */
CREATURES.spider = {
  colors: { main: '#4c4166', trim: '#8f7cc0', dark: '#2a2438', glow: '#b8ff4a' }, radius: 0.55, height: 0.95, gait: [3, 5.2],
  crest: [[0, 0.86, -0.3, 0.26, 'tail'], [0.18, 0.8, -0.5, 0.22, 'tail'], [-0.18, 0.8, -0.5, 0.22, 'tail'], [0, 0.8, -0.72, 0.22, 'tail']],
  draw(s, C) {
    s.joint('body', [0, 0.44, 0], null).joint('head', [0, 0.44, 0.16]).joint('tail', [0, 0.46, -0.12])
    s.loft([{ at: [0, 0.45, -0.14], w: 0.12, d: 0.1 }, { at: [0, 0.46, 0.02], w: 0.21, d: 0.16 }, { at: [0, 0.44, 0.2], w: 0.19, d: 0.14 }, { at: [0, 0.42, 0.32], w: 0.12, d: 0.1 }], { color: C.main, seg: 18 })
    s.loft([{ at: [0, 0.48, -0.16], w: 0.12, d: 0.12 }, { at: [0, 0.54, -0.34], w: 0.31, d: 0.29 }, { at: [0, 0.55, -0.58], w: 0.33, d: 0.31 }, { at: [0, 0.48, -0.82], w: 0.17, d: 0.17 }, { at: [0, 0.45, -0.94], w: 0.04 }], { color: C.main, bone: 'tail', seg: 22, rough: 0.45 })
    for (let i = 0; i < 3; i++) { const z = -0.36 - i * 0.18, h = [0.83, 0.86, 0.78][i]!; s.mirror((q) => s.ball([0.085 - i * 0.012, 0.03, 0.05], { at: [q * 0.075, h - 0.015, z], rot: [-0.15 - i * 0.18, q * 0.6, -q * 0.22], color: C.glow, glow: 1.4, bone: 'tail', seg: 10 })) }
    s.paint({ bone: 'head' })
    s.mirror((q) => { s.ball(0.045, { at: [q * 0.06, 0.5, 0.375], color: C.glow, glow: 4 }); s.ball(0.03, { at: [q * 0.13, 0.52, 0.32], color: C.glow, glow: 4 }); s.ball(0.022, { at: [q * 0.075, 0.57, 0.32], color: C.glow, glow: 4 }); s.ball([0.05, 0.045, 0.06], { at: [q * 0.055, 0.38, 0.38], color: C.trim }); s.spike([q * 0.055, 0.36, 0.42], [q * 0.03, 0.22, 0.43], 0.028, { color: IVORY, bend: [q * 0.03, 0, 0.03] }); s.loft([{ at: [q * 0.11, 0.38, 0.32], w: 0.026 }, { at: [q * 0.17, 0.36, 0.46], w: 0.024 }, { at: [q * 0.13, 0.25, 0.54], w: 0.014 }], { color: C.trim, seg: 8 }) })
    for (let i = 0; i < 8; i++) {
      const q = i % 2 ? -1 : 1, row = i >> 1, a = `leg${i}`, b = `shin${i}`, z = 0.16 - row * 0.1, out = [0.62, 0.2, -0.24, -0.66][row]!, h: Vec3 = [q * 0.16, 0.45, z], k: Vec3 = [q * 0.56, 0.86 - Math.abs(out) * 0.12, z + out * 0.5], f: Vec3 = [q * 0.92, 0, z + out * 1.05]
      s.joint(a, h).joint(b, k, a)
      s.loft([{ at: h, w: 0.05, bone: a }, { at: [lerp(h[0], k[0], 0.5), lerp(h[1], k[1], 0.56), lerp(h[2], k[2], 0.5)], w: 0.056, bone: a }, { at: k, w: 0.042, bone: a }], { color: C.main, seg: 9 }); s.ball(0.052, { at: k, color: C.trim, bone: b, seg: 8 })
      s.loft([{ at: k, w: 0.042, bone: b }, { at: [lerp(k[0], f[0], 0.5) + q * 0.04, lerp(k[1], 0, 0.45), lerp(k[2], f[2], 0.5)], w: 0.036, bone: b }, { at: f, w: 0.008, bone: b }], { color: C.dark, seg: 8 }); s.torus(0.036, 0.013, { at: [lerp(k[0], f[0], 0.5) + q * 0.04, lerp(k[1], 0, 0.45), lerp(k[2], f[2], 0.5)], rot: [0, 0, q * 0.45], color: C.trim, bone: b, seg: 8 })
    }
  },
  pose(r) {
    const { at, t, dead: D } = r, wind = Math.max(0, -at) / 0.6
    for (let i = 0; i < 8; i++) {
      const q = i % 2 ? -1 : 1, row = i >> 1, { sw, up } = stepLeg(r, (row + (i % 2)) % 2 ? Math.PI : 0, 0.34, 0.34), front = row === 0 ? wind * 0.9 : 0
      r.rot(`leg${i}`, 0, -q * sw, q * (up + front + D * 0.5 + Math.sin(t * 2 + i) * 0.015)).rot(`shin${i}`, 0, 0, q * (-up * 0.5 - front * 0.5 - D * 1.75))
    }
    r.shift('body', 0, Math.sin(t * 2.2) * 0.014 + Math.abs(Math.sin(r.phase)) * 0.02 * r.m - D * 0.18, at * 0.24).rot('body', -wind * 0.3 + Math.max(0, at) * 0.2, 0, D * Math.PI).rot('head', at * 0.25 - r.hurt * 0.3).rot('tail', Math.sin(t * 1.7) * 0.04 + wind * 0.2, Math.sin(r.phase) * 0.06 * r.m)
  },
}

CREATURES.crab = {
  colors: { main: '#e8613c', trim: '#ffd9a8', dark: '#a83a28', glow: '#ff9a2e' }, radius: 0.5, height: 0.62, gait: [3, 5.5],
  crest: [[0, 0.52, 0, 0.24, 'body'], [0.22, 0.48, -0.05, 0.22, 'body'], [-0.22, 0.48, -0.05, 0.22, 'body']],
  draw(s, C) {
    s.joint('body', [0, 0.3, 0], null).joint('eyes', [0, 0.42, 0.2])
    s.loft([{ at: [-0.44, 0.34, 0], w: 0.09, d: 0.07 }, { at: [-0.3, 0.36, 0.01], w: 0.24, d: 0.15 }, { at: [0, 0.37, 0.02], w: 0.29, d: 0.18 }, { at: [0.3, 0.36, 0.01], w: 0.24, d: 0.15 }, { at: [0.44, 0.34, 0], w: 0.09, d: 0.07 }], { color: C.main, seg: 18, rough: 0.45 })
    s.ball([0.36, 0.1, 0.24], { at: [0, 0.27, 0.02], color: C.trim }); for (const [x, z, k] of [[0, -0.05, 0.07], [0.17, 0, 0.05], [-0.17, 0, 0.05], [0.09, -0.16, 0.04], [-0.09, -0.16, 0.04]] as const) s.ball([k, 0.025, k], { at: [x, 0.545 - Math.abs(x) * 0.12 - Math.abs(z) * 0.12, z], color: C.dark, seg: 10 })
    s.capsule(0.013, 0.2, { at: [0, 0.32, 0.29], rot: [0, 0, Math.PI / 2], color: C.dark, seg: 6 })
    s.paint({ bone: 'eyes' }); s.mirror((q) => { s.capsule(0.024, 0.2, { at: [q * 0.1, 0.55, 0.2], rot: [0.15, 0, -q * 0.15], color: C.main, seg: 8 }); s.ball(0.058, { at: [q * 0.115, 0.66, 0.215], color: '#fffdf6', rough: 0.3 }); s.ball([0.03, 0.036, 0.024], { at: [q * 0.115, 0.665, 0.262], color: C.boss ? C.glow : '#241c22', glow: C.boss ? 5 : 0, rough: 0.1 }) })
    s.mirror((q) => {
      const n = q > 0 ? 'L' : 'R', A = `arm${n}`, W = `claw${n}`, P = `pinch${n}`
      s.joint(A, [q * 0.36, 0.34, 0.12]).joint(W, [q * 0.58, 0.36, 0.34], A).joint(P, [q * 0.55, 0.42, 0.5], W)
      s.loft([{ at: [q * 0.34, 0.34, 0.1], w: 0.06 }, { at: [q * 0.52, 0.36, 0.18], w: 0.066 }, { at: [q * 0.58, 0.36, 0.34], w: 0.055 }], { color: C.main, bone: A, seg: 10 })
      s.loft([{ at: [q * 0.585, 0.36, 0.32], w: 0.07, d: 0.07 }, { at: [q * 0.57, 0.38, 0.46], w: 0.13, d: 0.15 }, { at: [q * 0.53, 0.33, 0.62], w: 0.09, d: 0.08 }, { at: [q * 0.48, 0.31, 0.78], w: 0.015 }], { color: C.main, bone: W, seg: 14 })
      s.loft([{ at: [q * 0.56, 0.46, 0.5], w: 0.08, d: 0.08 }, { at: [q * 0.53, 0.52, 0.64], w: 0.07, d: 0.07 }, { at: [q * 0.48, 0.46, 0.8], w: 0.012 }], { color: C.dark, bone: P, seg: 12 })
      for (let i = 0; i < 3; i++) {
        const a = `leg${n}${i}`, b = `shin${n}${i}`, z = 0.02 - i * 0.12, h: Vec3 = [q * 0.32, 0.28, z], k: Vec3 = [q * 0.56, 0.36, z - 0.04 - i * 0.05], f: Vec3 = [q * 0.72, 0, z - 0.06 - i * 0.09]
        s.joint(a, h).joint(b, k, a); s.loft([{ at: h, w: 0.042 }, { at: k, w: 0.036 }], { color: C.main, bone: a, seg: 8 }); s.loft([{ at: k, w: 0.038 }, { at: f, w: 0.008 }], { color: C.dark, bone: b, seg: 8 })
      }
    })
  },
  pose(r) {
    const { at, t, dead: D } = r, wind = Math.max(0, -at) / 0.6, up = Math.max(0, at)
    r.shift('body', 0, Math.abs(Math.sin(r.phase)) * 0.025 * r.m - D * 0.1, at * 0.16).rot('body', -wind * 0.2, 0, Math.sin(r.phase) * 0.06 * r.m + D * Math.PI).rot('eyes', Math.sin(t * 1.3) * 0.08 - r.hurt * 0.6, 0, Math.sin(t * 1.9) * 0.1)
    for (const [n, q] of [['L', 1], ['R', -1]] as const) {
      const wave = r.mood(7, 0.25, q * 0.25) * (1 - r.m), snap = Math.max(0, Math.sin(t * 6)) * wave
      r.rot(`arm${n}`, -wave * 0.2 - wind * 0.4, q * (wind * 0.5 - up * 0.5), q * (0.15 + wave * 0.5 + wind * 0.4)).rot(`claw${n}`, -wave * 0.5 - wind * 0.4 + up * 0.2, -q * up * 0.5).rot(`pinch${n}`, -0.12 - snap * 0.6 - wind * 0.7 + D * 0.1)
      for (let i = 0; i < 3; i++) { const { sw, up: lift } = stepLeg(r, (i + (q > 0 ? 0 : 1)) % 2 ? Math.PI : 0, 0.35, 0.4); r.rot(`leg${n}${i}`, 0, -q * sw, q * (lift + D * 0.6)).rot(`shin${n}${i}`, 0, 0, -q * (lift * 0.6 + D * 1.6)) }
    }
  },
}

CREATURES.frog = {
  colors: { main: '#7cc24a', trim: '#f4f2b8', dark: '#3f7a35', glow: '#ff9a2e' }, radius: 0.32, height: 0.55, gait: [2, 3.4],
  crest: [[0, 0.44, -0.08, 0.18, 'body'], [0, 0.34, -0.26, 0.16, 'body']],
  draw(s, C) {
    s.joint('body', [0, 0.2, -0.05], null).joint('head', [0, 0.34, 0.1]).joint('throat', [0, 0.24, 0.24], 'head')
    s.loft([{ at: [0, 0.18, -0.36], w: 0.08, d: 0.07 }, { at: [0, 0.23, -0.22], w: 0.2, d: 0.16 }, { at: [0, 0.29, 0], w: 0.25, d: 0.21 }, { at: [0, 0.33, 0.16], w: 0.24, d: 0.17 }], { color: C.main, seg: 20 }); s.ball([0.2, 0.15, 0.24], { at: [0, 0.2, 0.02], color: C.trim })
    for (const [x, y, z, k] of [[0.1, 0.41, -0.12, 0.05], [-0.08, 0.43, -0.04, 0.045], [0.02, 0.36, -0.26, 0.05], [-0.13, 0.36, -0.2, 0.04]] as const) s.ball([k, 0.022, k], { at: [x, y, z], rot: [-0.5, 0, -x * 2], color: C.dark, seg: 10 })
    s.paint({ bone: 'head' })
    s.loft([{ at: [0, 0.37, 0.04], w: 0.23, d: 0.14 }, { at: [0, 0.38, 0.18], w: 0.255, d: 0.14, n: 2.3 }, { at: [0, 0.36, 0.3], w: 0.2, d: 0.1, n: 2.2 }, { at: [0, 0.35, 0.37], w: 0.11, d: 0.055 }], { color: C.main, seg: 20 }); s.loft([{ at: [0, 0.29, 0.1], w: 0.22, d: 0.07 }, { at: [0, 0.29, 0.25], w: 0.2, d: 0.06 }, { at: [0, 0.3, 0.35], w: 0.1, d: 0.04 }], { color: C.trim, seg: 16 })
    s.tube([[-0.225, 0.36, 0.2], [-0.15, 0.325, 0.33], [0, 0.32, 0.395], [0.15, 0.325, 0.33], [0.225, 0.36, 0.2]], 0.009, { color: C.dark, seg: 6 }); s.ball([0.13, 0.06, 0.09], { at: [0, 0.25, 0.24], color: C.trim, bone: 'throat' })
    s.mirror((q) => { s.ball(0.082, { at: [q * 0.135, 0.5, 0.16], color: C.main }); s.ball([0.062, 0.062, 0.04], { at: [q * 0.15, 0.51, 0.205], rot: [0, q * 0.4, 0], color: '#ffe08a', rough: 0.2, shade: 0, ...(C.boss && { color: C.glow, glow: 4 }) }); s.ball([0.044, 0.026, 0.02], { at: [q * 0.158, 0.51, 0.237], rot: [0, q * 0.4, 0], color: '#1f1a20', rough: 0.1 }); s.ball(0.012, { at: [q * 0.158 + 0.014, 0.525, 0.258], color: '#ffffff', glow: 0.8, seg: 8 }); s.ball(0.009, { at: [q * 0.035, 0.39, 0.385], color: C.dark, seg: 8 }) })
    s.mirror((q) => {
      const n = q > 0 ? 'L' : 'R', T = `leg${n}`, S = `shin${n}`, F = `foot${n}`, A = `arm${n}`
      s.joint(T, [q * 0.17, 0.2, -0.22]).joint(S, [q * 0.32, 0.22, 0.02], T).joint(F, [q * 0.28, 0.05, -0.22], S).joint(A, [q * 0.17, 0.22, 0.12])
      s.loft([{ at: [q * 0.15, 0.2, -0.24], w: 0.08, d: 0.1 }, { at: [q * 0.26, 0.24, -0.1], w: 0.09, d: 0.09 }, { at: [q * 0.32, 0.22, 0.02], w: 0.055 }], { color: C.main, bone: T, seg: 12 }); s.loft([{ at: [q * 0.32, 0.2, 0.03], w: 0.055 }, { at: [q * 0.3, 0.1, -0.12], w: 0.045 }, { at: [q * 0.28, 0.05, -0.22], w: 0.035 }], { color: C.main, bone: S, seg: 10 })
      s.loft([{ at: [q * 0.28, 0.035, -0.24], w: 0.035, d: 0.025 }, { at: [q * 0.31, 0.022, -0.06], w: 0.055, d: 0.02 }], { color: C.main, bone: F, seg: 10 }); for (let i = -1; i <= 1; i++) { s.capsule(0.015, 0.13, { at: [q * 0.32 + i * 0.04, 0.018, 0], rot: [Math.PI / 2, i * 0.4, 0], color: C.main, bone: F, seg: 6 }); s.ball(0.02, { at: [q * 0.32 + i * 0.065, 0.018, 0.058], color: C.trim, bone: F, seg: 6 }) }
      s.loft([{ at: [q * 0.17, 0.24, 0.1], w: 0.055 }, { at: [q * 0.24, 0.13, 0.16], w: 0.038 }, { at: [q * 0.22, 0.03, 0.22], w: 0.03 }], { color: C.main, bone: A, seg: 10 }); for (let i = -1; i <= 1; i++) { s.capsule(0.013, 0.08, { at: [q * 0.22 + i * 0.03, 0.018, 0.255], rot: [Math.PI / 2, i * 0.45, 0], color: C.main, bone: A, seg: 6 }); s.ball(0.017, { at: [q * 0.22 + i * 0.045, 0.018, 0.288], color: C.trim, bone: A, seg: 6 }) }
    })
  },
  pose(r) {
    // Leaps while moving: crouch, stretch, land.
    const { m, at, t, dead: D } = r, c = r.phase % TAU, air = Math.max(0, Math.sin(c)) * m, squat = Math.max(0, -Math.sin(c)) * m + Math.max(0, -at), stretch = air + Math.max(0, at) * 0.8
    r.shift('body', 0, air * 0.34 - squat * 0.05 - D * 0.02, at * 0.3).rot('body', (Math.cos(c) * -0.45 * m - squat * 0.1) * (1 - D), 0, D * Math.PI * 0.98).rot('head', 0.1 * squat - r.hurt * 0.3, Math.sin(t * 0.6 + r.seed) * 0.12 * (1 - m)).scale('throat', 1 + Math.max(0, Math.sin(t * 2.6)) * 0.5 * (1 - m))
    for (const [n, q] of [['L', 1], ['R', -1]] as const) r.rot(`leg${n}`, stretch * 1.3, -q * stretch * 1.2, 0).rot(`shin${n}`, -stretch * 0.7 - stretch * 0.6, -q * stretch * 0.5).rot(`foot${n}`, stretch * 1.2).rot(`arm${n}`, -stretch * 1.1 + squat * 0.3, 0, q * D * 0.6)
  },
}

const SEGS = 7
CREATURES.snake = {
  colors: { main: '#d9a03f', trim: '#fbe6b0', dark: '#7a3d2c', glow: '#ff5a3c' }, radius: 0.35, height: 0.85, gait: [2.2, 3.4], reach: 2.1,
  crest: [[0, 0.66, 0.06, 0.2, 'neck2'], [0, 0.42, -0.06, 0.18, 'neck1']],
  draw(s, C) {
    s.joint('body', [0, 0.1, 0], null)
    for (let i = 1; i <= SEGS; i++) s.joint(`t${i}`, [0, 0.1, -0.08 - (i - 1) * 0.27], i > 1 ? `t${i - 1}` : 'body')
    s.joint('neck1', [0, 0.14, 0.06]).joint('neck2', [0, 0.42, 0.14], 'neck1').joint('head', [0, 0.72, 0.12], 'neck2').joint('jaw', [0, 0.72, 0.2], 'head')
    // One skin from tail to head, banded by colouring its rings.
    const rings: Parameters<RigSculpt['loft']>[0][number][] = [], n = 30
    for (let i = 0; i <= n; i++) { const u = i / n, z = lerp(-2, 0, u), seg = Math.min(SEGS, Math.max(1, Math.floor((-0.08 - z) / 0.27) + 1)), w = 0.115 * Math.min(1, 0.06 + u * 1.9); rings.push({ at: [0, Math.max(w * 0.9, 0.02), z], w, d: w * 0.88, bone: z > -0.08 ? 'body' : `t${seg}`, color: Math.floor(i / 2) % 3 === 0 ? C.dark : C.main }) }
    for (const [y, z, w, b, c] of [[0.13, 0.1, 0.115, 'body', C.main], [0.24, 0.17, 0.108, 'neck1', C.dark], [0.38, 0.17, 0.105, 'neck1', C.main], [0.54, 0.13, 0.1, 'neck2', C.main], [0.68, 0.1, 0.09, 'neck2', C.main], [0.76, 0.12, 0.08, 'head', C.main]] as const) rings.push({ at: [0, y, z], w, d: w * 0.9, bone: b, color: c })
    s.loft(rings, { seg: 14, color: C.main })
    // Hood, belly plates and head.
    s.slab([[-0.21, 0, 0, 0.09, 0.02], [-0.13, 0, 0, 0.19, 0.035], [0, 0, 0, 0.22, 0.05], [0.13, 0, 0, 0.19, 0.035], [0.21, 0, 0, 0.09, 0.02]], { at: [0, 0.56, 0.1], rot: [-Math.PI / 2 - 0.1, 0, 0], color: C.main, bone: 'neck2', seg: 14 }); s.slab([[-0.14, 0, 0, 0.1, 0.012], [0, 0, 0, 0.17, 0.03], [0.14, 0, 0, 0.1, 0.012]], { at: [0, 0.56, 0.15], rot: [-Math.PI / 2 - 0.1, 0, 0], color: C.trim, bone: 'neck2', seg: 12 })
    s.mirror((q) => s.ball([0.03, 0.05, 0.012], { at: [q * 0.12, 0.6, 0.048], color: C.dark, bone: 'neck2', seg: 10 })); s.loft([{ at: [0, 0.22, 0.24], w: 0.07, d: 0.03, bone: 'neck1' }, { at: [0, 0.42, 0.235], w: 0.075, d: 0.03, bone: 'neck1' }, { at: [0, 0.5, 0.2], w: 0.07, d: 0.03, bone: 'neck2' }], { color: C.trim, seg: 10 })
    s.paint({ bone: 'head' }); s.loft([{ at: [0, 0.77, 0.06], w: 0.075, d: 0.06 }, { at: [0, 0.79, 0.16], w: 0.125, d: 0.078, n: 2.3 }, { at: [0, 0.77, 0.3], w: 0.09, d: 0.058, n: 2.4 }, { at: [0, 0.765, 0.38], w: 0.055, d: 0.036 }], { color: C.main, seg: 16 }); s.loft([{ at: [0, 0.72, 0.14], w: 0.1, d: 0.025 }, { at: [0, 0.715, 0.35], w: 0.055, d: 0.018 }], { color: C.trim, bone: 'jaw', seg: 12 })
    s.eyes(0.088, 0.815, 0.235, 0.026, { glow: C.glow, turn: 0.7, slant: 0.4 }); s.mirror((q) => { s.spike([q * 0.032, 0.735, 0.34], [q * 0.034, 0.66, 0.35], 0.01, { color: IVORY, seg: 5 }); s.tube([[0, 0.728, 0.34], [0, 0.72, 0.44], [q * 0.022, 0.715, 0.5]], 0.006, { color: '#e2483d', bone: 'jaw', seg: 5 }) })
  },
  pose(r) {
    const { m, at, t, dead: D } = r, wind = Math.max(0, -at) / 0.6, up = Math.max(0, at), p = r.phase
    r.shift('body', Math.sin(p) * 0.05 * m, 0, at * 0.12).rot('body', 0, Math.cos(p) * 0.18 * m)
    for (let i = 1; i <= SEGS; i++) r.rot(`t${i}`, 0, Math.cos(p - i * 0.95 + (1 - m) * i * 0.5) * lerp(0.42, 0.62, m) * (i === 1 ? 0.6 : 1), D * 0.12)
    const sway = Math.sin(t * 1.4) * 0.12
    r.rot('neck1', -wind * 0.35 + up * 0.75 + D * 1.35 + m * 0.12, sway - Math.cos(p) * 0.12 * m, sway * 0.5).rot('neck2', wind * 0.5 + up * 0.25 + D * 0.2 - r.hurt * 0.4, -sway * 0.7).rot('head', -up * 0.9 - wind * 0.15 - D * 0.9 - m * 0.1, -sway * 0.6 + Math.sin(t * 0.7) * 0.15).rot('jaw', wind * 0.8 + r.mood(3, 0.2) * 0.18)
  },
}

// ---- Swimmers ---------------------------------------------------------------

const swim = (r: Motion, amp: number, rate: number) => {
  const w = r.t * (2.4 + r.speed * rate) + r.seed * 3, a = amp * (0.55 + Math.min(1, r.speed * 0.4)), D = r.dead
  r.shift('body', 0, Math.sin(r.t * 1.3 + r.seed) * 0.03 - D * 0.1, r.at * 0.35).rot('body', -r.at * 0.1, Math.sin(w) * a * 0.35, D * Math.PI * 0.9 + r.leanZ * 0.8)
  r.rot('mid', 0, Math.sin(w - 0.9) * a * 0.8).rot('tail', 0, Math.sin(w - 1.8) * a * 1.35)
  return w
}
CREATURES.fish = {
  colors: { main: '#2f9fd8', trim: '#ffd24a', dark: '#1f5f9a', glow: '#ff9a2e' }, radius: 0.25, height: 0.4, gait: [3, 4], air: true, reach: 1,
  crest: [[0, 0.17, 0.02, 0.12, 'body'], [0, 0.15, -0.1, 0.1, 'body']],
  draw(s, C) {
    s.joint('body', [0, 0, 0], null).joint('mid', [0, 0, -0.12]).joint('tail', [0, 0, -0.26], 'mid').joint('finL', [0.075, -0.03, 0.08]).joint('finR', [-0.075, -0.03, 0.08])
    s.loft([{ at: [0, 0, 0.3], w: 0.03, d: 0.035 }, { at: [0, 0.005, 0.22], w: 0.07, d: 0.105 }, { at: [0, 0.005, 0.08], w: 0.095, d: 0.165 }, { at: [0, 0, -0.08], w: 0.08, d: 0.14, bone: [['body', 0.6], ['mid', 0.4]] }, { at: [0, 0, -0.2], w: 0.045, d: 0.07, bone: 'mid' }, { at: [0, 0, -0.28], w: 0.026, d: 0.04, bone: 'tail' }], { color: C.main, seg: 18, rough: 0.35 })
    // Two bright bands wrap the body.
    for (const [z, w, h, b] of [[0.11, 0.098, 0.168, 'body'], [-0.08, 0.083, 0.145, 'mid']] as const) s.loft([{ at: [0, 0.004, z + 0.025], w: w * 0.99, d: h * 0.99 }, { at: [0, 0.004, z], w: w * 1.05, d: h * 1.03 }, { at: [0, 0.002, z - 0.025], w: w * 0.98, d: h * 0.98 }], { color: C.trim, bone: b, seg: 18, rough: 0.35 })
    const fin = (pts: [number, number, number, number][], b: string, c = C.trim) => s.group({ rot: [0, 0, Math.PI / 2] }, () => s.slab(pts.map(([x, z, k, w]) => [x, 0, z, k, w] as const), { color: c, bone: b, seg: 8, rough: 0.4 }))
    fin([[0.12, 0.02, 0.13, 0.014], [0.2, -0.02, 0.1, 0.01], [0.26, -0.07, 0.04, 0.005]], 'body'); fin([[-0.12, -0.02, 0.07, 0.012], [-0.2, -0.07, 0.03, 0.005]], 'body')
    fin([[-0.17, -0.42, 0.03, 0.006], [-0.1, -0.37, 0.075, 0.012], [0, -0.3, 0.055, 0.016], [0.1, -0.37, 0.075, 0.012], [0.17, -0.42, 0.03, 0.006]], 'tail')
    s.mirror((q) => s.group({ scale: [q, 1, 1] }, () => s.slab([[0.07, -0.02, 0.07, 0.045, 0.012], [0.14, -0.05, 0.03, 0.055, 0.008], [0.19, -0.07, -0.01, 0.025, 0.004]], { color: C.trim, bone: q > 0 ? 'finL' : 'finR', seg: 8 })))
    s.eyes(0.066, 0.045, 0.2, 0.026, { white: true, turn: 0.95, ...(C.boss && { glow: C.glow }) }); s.torus(0.02, 0.009, { at: [0, -0.012, 0.312], rot: [Math.PI / 2, 0, 0], color: shade(C.trim, -0.1), seg: 10 })
  },
  pose(r) { const w = swim(r, 0.55, 1.6); for (const [n, q] of [['finL', 1], ['finR', -1]] as const) r.rot(n, Math.sin(w * 0.6) * 0.4, 0, q * (Math.sin(w * 0.8 + q) * 0.35 - 0.1)) },
}
CREATURES.shark = {
  colors: { main: '#6d8aa3', trim: '#f3f1ea', dark: '#3f566b', glow: '#ff6a4a' }, radius: 0.6, height: 0.9, gait: [2, 2], air: true, reach: 2.2,
  crest: [[0, 0.34, 0.5, 0.26, 'body'], [0, 0.34, -0.36, 0.24, 'mid']],
  draw(s, C) {
    s.joint('body', [0, 0, 0], null).joint('jaw', [0, -0.12, 0.72]).joint('mid', [0, 0, -0.42]).joint('tail', [0, 0.02, -1.02], 'mid').joint('finL', [0.26, -0.12, 0.3]).joint('finR', [-0.26, -0.12, 0.3])
    s.loft([{ at: [0, 0.06, 1.28], w: 0.05, d: 0.035 }, { at: [0, 0.05, 1.12], w: 0.16, d: 0.12 }, { at: [0, 0.02, 0.8], w: 0.27, d: 0.24 }, { at: [0, 0, 0.3], w: 0.33, d: 0.34 }, { at: [0, 0, -0.2], w: 0.27, d: 0.29, bone: [['body', 0.6], ['mid', 0.4]] }, { at: [0, 0.01, -0.7], w: 0.14, d: 0.16, bone: 'mid' }, { at: [0, 0.03, -1.08], w: 0.06, d: 0.075, bone: 'tail' }], { color: C.main, seg: 22, rough: 0.4 })
    s.loft([{ at: [0, -0.1, 0.62], w: 0.2, d: 0.14 }, { at: [0, -0.13, 0.25], w: 0.26, d: 0.235 }, { at: [0, -0.1, -0.2], w: 0.21, d: 0.21, bone: [['body', 0.6], ['mid', 0.4]] }, { at: [0, -0.06, -0.72], w: 0.09, d: 0.105, bone: 'mid' }], { color: C.trim, seg: 18, rough: 0.4 })
    // Open mouth under the nose, with two rows of teeth.
    s.ball([0.17, 0.09, 0.2], { at: [0, -0.1, 0.92], color: '#8f3340', seg: 14 }); s.loft([{ at: [0, -0.2, 0.68], w: 0.18, d: 0.06 }, { at: [0, -0.22, 0.88], w: 0.15, d: 0.05 }, { at: [0, -0.2, 1.02], w: 0.08, d: 0.03 }], { color: C.trim, bone: 'jaw', seg: 14 })
    for (let i = 0; i < 9; i++) { const a = -1.25 + (i / 8) * 2.5, x = Math.sin(a) * 0.155, z = 0.88 + Math.cos(a) * 0.2; s.spike([x, -0.045, z], [x, -0.125, z + 0.008], 0.022, { color: '#ffffff', seg: 5 }); if (i % 2) s.spike([x * 0.82, -0.19, z - 0.05], [x * 0.82, -0.12, z - 0.045], 0.018, { color: '#ffffff', bone: 'jaw', seg: 5 }) }
    const fin = (pts: [number, number, number, number][], b: string) => s.group({ rot: [0, 0, Math.PI / 2] }, () => s.slab(pts.map(([x, z, k, w]) => [x, 0, z, k, w] as const), { color: C.main, bone: b, seg: 10, rough: 0.4 }))
    fin([[0.28, 0.08, 0.26, 0.045], [0.5, -0.08, 0.16, 0.03], [0.7, -0.24, 0.05, 0.012]], 'body'); fin([[0.12, -0.72, 0.09, 0.02], [0.22, -0.8, 0.03, 0.008]], 'mid'); fin([[-0.32, -1.36, 0.04, 0.012], [-0.14, -1.2, 0.11, 0.024], [0.04, -1.1, 0.1, 0.04], [0.26, -1.28, 0.12, 0.024], [0.52, -1.5, 0.045, 0.01]], 'tail')
    s.mirror((q) => { s.group({ scale: [q, 1, 1] }, () => s.slab([[0.22, -0.12, 0.3, 0.2, 0.045], [0.5, -0.24, 0.16, 0.14, 0.03], [0.82, -0.38, -0.04, 0.045, 0.01]], { color: C.main, bone: q > 0 ? 'finL' : 'finR', seg: 10, rough: 0.4 })); for (let i = 0; i < 3; i++) s.capsule(0.01, 0.19, { at: [q * (0.302 + i * 0.006), 0.02, 0.6 - i * 0.075], rot: [0.12, 0, q * 0.1], color: C.dark, seg: 6 }) })
    s.eyes(0.225, 0.1, 0.92, 0.036, { turn: 1.05, slant: 0.3, ...(C.boss && { glow: C.glow }) })
  },
  pose(r) { swim(r, 0.4, 0.9); const wind = Math.max(0, -r.at) / 0.6; r.rot('jaw', 0.08 + wind * 0.6 + r.dead * 0.3).rot('finL', 0, 0, -r.leanZ * 0.5 + Math.sin(r.t * 1.2) * 0.06).rot('finR', 0, 0, -r.leanZ * 0.5 - Math.sin(r.t * 1.2) * 0.06) },
}

