import { defineCreature, lerp, mix, smooth, TAU } from '@coinop/engine'

// Figures that keep close to the card: adder, eel, beetle, snail, hedgehog, tortoise, and the
// oak that walks. They stand at y = 0 and look along +Z.

const eyes = (s, C, x, y, z, r, bone) => s.mirror((k) => { s.ball(r * 1.5, { at: [k * x, y, z], color: C.dark, rough: 0.2, bone, seg: 10 }); s.ball(r, { at: [k * (x + r * 0.6), y + r * 0.2, z + r * 0.6], color: C.glow, glow: 3.2, bone, seg: 8 }) })

// ---- Adder: a coil with a raised neck ---------------------------------------

function adder(s, C) {
  s.paint({ rough: 0.34, metal: 0.2, bone: 'body', shade: 0.1 })
  s.joint('body', [0, 0, 0], null).joint('neck', [0, 0.16, 0.12]).joint('neck2', [0, 0.42, 0.1], 'neck').joint('head', [0, 0.62, 0.2], 'neck2')
  const coil = [], turns = 2.35, n = 34
  for (let i = 0; i <= n; i++) { const t = i / n, a = t * turns * TAU + 0.9, r = lerp(0.36, 0.12, t); coil.push({ at: [Math.sin(a) * r, 0.055 + t * 0.1, Math.cos(a) * r - 0.04], w: 0.06 * smooth(t * 5) + 0.006, color: i % 4 < 2 ? C.main : C.trim }) }
  s.loft(coil, { seg: 12 })
  const e = coil[n].at
  s.loft([{ at: e, w: 0.066, bone: 'body' }, { at: [0.02, 0.24, 0.13], w: 0.064, bone: 'neck' }, { at: [0, 0.36, 0.08], w: 0.058, bone: 'neck', color: C.trim }, { at: [0, 0.48, 0.09], w: 0.054, bone: 'neck2' }, { at: [0, 0.6, 0.16], w: 0.05, bone: 'neck2', color: C.trim }, { at: [0, 0.645, 0.23], w: 0.05, bone: 'head' }], { color: C.main, seg: 14 })
  s.loft([{ at: [0, 0.64, 0.2], w: 0.046, d: 0.04 }, { at: [0, 0.655, 0.28], w: 0.078, d: 0.046 }, { at: [0, 0.635, 0.38], w: 0.05, d: 0.034 }, { at: [0, 0.62, 0.44], w: 0.024, d: 0.02 }], { color: C.main, bone: 'head', seg: 14, })
  eyes(s, C, 0.056, 0.672, 0.34, 0.011, 'head')
  s.mirror((k) => s.loft([{ at: [0, 0.608, 0.44], w: 0.005 }, { at: [0, 0.6, 0.51], w: 0.004 }, { at: [k * 0.02, 0.61, 0.56], w: 0.001 }], { color: '#8c2f28', bone: 'head', seg: 5 }))
}
const adderPose = (r) => {
  const { t, at, hurt, seed } = r, D = r.dead, up = Math.max(0, at), wind = Math.max(0, -at) / 0.6, w = Math.sin(t * 1.2 + seed)
  r.shift('body', 0, 0, 0).rot('neck', wind * -0.4 + up * 0.75 + D * 1.3, w * 0.22, Math.sin(t * 0.9 + seed) * 0.08).rot('neck2', wind * -0.45 + up * 0.5 - hurt * 0.4 + w * 0.05, w * 0.15).rot('head', 0.05 + wind * 0.7 - up * 1.1 + hurt * 0.3, Math.sin(t * 0.7 + seed) * 0.3)
}

// ---- Eel: rises out of the card like out of water ---------------------------

function eel(s, C) {
  s.paint({ rough: 0.24, metal: 0.25, bone: 'body', shade: 0.1 })
  s.joint('body', [0, 0, 0], null).joint('neck', [0, 0.2, -0.16]).joint('neck2', [0, 0.55, -0.06], 'neck').joint('head', [0, 0.72, 0.16], 'neck2').joint('jaw', [0, 0.69, 0.2], 'head')
  s.loft([{ at: [0, -0.12, -0.22], w: 0.13, d: 0.13 }, { at: [0, 0.14, -0.2], w: 0.13, d: 0.14, bone: 'neck' }, { at: [0, 0.4, -0.16], w: 0.12, d: 0.135, bone: 'neck' }, { at: [0, 0.62, -0.05], w: 0.11, d: 0.12, bone: 'neck2' }, { at: [0, 0.73, 0.1], w: 0.1, d: 0.1, bone: 'neck2' }, { at: [0, 0.74, 0.24], w: 0.09, d: 0.075, bone: 'head' }, { at: [0, 0.72, 0.4], w: 0.055, d: 0.045, bone: 'head' }, { at: [0, 0.71, 0.45], w: 0.03, d: 0.025, bone: 'head' }], { color: C.main, seg: 20 })
  s.loft([{ at: [0, 0.68, 0.18], w: 0.075, d: 0.035 }, { at: [0, 0.665, 0.34], w: 0.05, d: 0.022 }, { at: [0, 0.665, 0.42], w: 0.025, d: 0.014 }], { color: C.trim, bone: 'jaw', seg: 12 })
  for (let i = 0; i < 6; i++) s.mirror((k) => { s.spike([k * (0.05 - i * 0.004), 0.695, 0.26 + i * 0.03], [k * (0.05 - i * 0.004), 0.665, 0.265 + i * 0.03], 0.007, { color: '#e8dcc0', bone: 'head', seg: 5 }) })
  for (let i = 0; i < 9; i++) { const t = i / 8, y = lerp(0.08, 0.86, t), z = -0.32 + Math.max(0, t - 0.55) * 0.75; s.loft([{ at: [0, y - 0.02, z + 0.05], w: 0.012, d: 0.05 }, { at: [0, y + 0.05, z - 0.06], w: 0.004, d: 0.02 }], { color: C.trim, bone: t < 0.6 ? 'neck' : 'neck2', seg: 7 }) }
  // The tail comes up again behind it.
  s.loft([{ at: [0.24, -0.1, -0.1], w: 0.085 }, { at: [0.3, 0.1, 0.02], w: 0.08 }, { at: [0.33, 0.13, 0.16], w: 0.062 }, { at: [0.34, -0.06, 0.28], w: 0.05 }], { color: C.main, seg: 14 })
  eyes(s, C, 0.078, 0.77, 0.28, 0.016, 'head')
  s.torus(0.2, 0.012, { at: [0, 0.012, -0.21], color: C.trim, seg: 28, rough: 0.1 }); s.torus(0.13, 0.009, { at: [0.29, 0.01, -0.04], color: C.trim, seg: 24, rough: 0.1 })
}
const eelPose = (r) => {
  const { t, at, hurt, seed } = r, D = r.dead, up = Math.max(0, at), wind = Math.max(0, -at) / 0.6, w = Math.sin(t * 1.4 + seed)
  r.shift('body', 0, -D * 0.6, 0).rot('neck', wind * -0.3 + up * 0.6 + D * 0.9, 0, w * 0.1).rot('neck2', wind * -0.3 + up * 0.35 - hurt * 0.3, w * 0.15, Math.sin(t * 1.4 - 0.8 + seed) * 0.1).rot('head', up * -0.5 + wind * 0.4, Math.sin(t * 0.6 + seed) * 0.2).rot('jaw', 0.12 + wind * 0.6 + D * 0.3)
}

// ---- Things with a shell ----------------------------------------------------

/** Six or four short legs: name, side, z. */
const stubs = (s, C, list, x, y, r, foot) => list.forEach(([id, k, z, out]) => { s.joint(id, [k * x, y, z]); s.loft([{ at: [k * x * 0.8, y + 0.02, z], w: r }, { at: [k * (x + out * 0.5), y * 0.95, z], w: r * 0.85 }, { at: [k * (x + out), foot, z + 0.02], w: r * 0.6 }, { at: [k * (x + out * 1.05), 0.008, z + 0.05], w: r * 0.55 }], { color: C.dark, bone: id, seg: 9 }) })
const crawl = (ids, o = {}) => (r) => {
  const { t, at, hurt, seed, m } = r, D = r.dead, up = Math.max(0, at), wind = Math.max(0, -at) / 0.6
  ids.forEach((id, i) => { const q = r.phase + (i % 2 ? Math.PI : 0) + Math.floor(i / 2); r.rot(id, 0, Math.sin(q) * 0.4 * m, Math.max(0, Math.cos(q)) * 0.3 * m * (i % 2 ? 1 : -1)) })
  r.shift('body', 0, Math.sin(t * 1.5 + seed) * 0.006 - D * 0.1, at * 0.22).rot('body', wind * -0.22 + up * 0.28 - hurt * 0.12, 0, D * 2.7)
  r.rot('head', Math.sin(t * 0.9 + seed) * 0.08 - up * 0.2 + wind * 0.2, Math.sin(t * 0.5 + seed) * 0.3 * (1 - m)).shift('head', 0, 0, -hurt * (o.hide ?? 0.05))
  o.more?.(r)
}

function beetle(s, C) {
  s.paint({ rough: 0.26, metal: 0.55, bone: 'body', shade: 0.15 })
  s.joint('body', [0, 0.2, 0], null).joint('head', [0, 0.22, 0.26])
  s.loft([{ at: [0, 0.2, -0.42], w: 0.05, d: 0.04 }, { at: [0, 0.24, -0.32], w: 0.19, d: 0.15 }, { at: [0, 0.27, -0.12], w: 0.27, d: 0.2 }, { at: [0, 0.25, 0.08], w: 0.25, d: 0.17 }, { at: [0, 0.23, 0.14], w: 0.2, d: 0.13 }], { color: C.main, seg: 28 })
  s.loft([{ at: [0, 0.45, -0.3], w: 0.006, d: 0.01 }, { at: [0, 0.475, -0.12], w: 0.007, d: 0.012 }, { at: [0, 0.42, 0.1], w: 0.006, d: 0.01 }], { color: C.glow, glow: 1.4, seg: 6 })
  s.loft([{ at: [0, 0.24, 0.12], w: 0.21, d: 0.14 }, { at: [0, 0.25, 0.22], w: 0.19, d: 0.13 }, { at: [0, 0.23, 0.3], w: 0.12, d: 0.09 }], { color: C.trim, seg: 24 })
  s.ball([0.1, 0.07, 0.08], { at: [0, 0.21, 0.35], color: C.dark, bone: 'head', seg: 14 })
  s.loft([{ at: [0, 0.25, 0.36], w: 0.036 }, { at: [0, 0.37, 0.5], w: 0.026 }, { at: [0, 0.53, 0.53], w: 0.018 }, { at: [0, 0.62, 0.48], w: 0.004 }], { color: C.dark, bone: 'head', seg: 10 })
  s.mirror((k) => { for (let i = 0; i < 5; i++) s.loft([{ at: [k * (0.05 + i * 0.045), 0.465 - i * i * 0.0085, -0.26], w: 0.004 }, { at: [k * (0.055 + i * 0.05), 0.47 - i * i * 0.0105, -0.08], w: 0.005 }, { at: [k * (0.05 + i * 0.046), 0.42 - i * i * 0.009, 0.08], w: 0.004 }], { color: C.dark, seg: 5 }) })
  eyes(s, C, 0.08, 0.22, 0.39, 0.012, 'head')
  stubs(s, C, [['l1', 1, 0.16, 0.2], ['r1', -1, 0.16, 0.2], ['l2', 1, -0.04, 0.24], ['r2', -1, -0.04, 0.24], ['l3', 1, -0.24, 0.2], ['r3', -1, -0.24, 0.2]], 0.2, 0.2, 0.03, 0.05)
}

function snail(s, C) {
  s.paint({ rough: 0.4, metal: 0.12, bone: 'body', shade: 0.18 })
  s.joint('body', [0, 0, 0], null).joint('head', [0, 0.1, 0.28])
  s.loft([{ at: [0, 0.015, -0.52], w: 0.03, d: 0.012 }, { at: [0, 0.05, -0.32], w: 0.12, d: 0.05 }, { at: [0, 0.07, 0], w: 0.15, d: 0.075 }, { at: [0, 0.09, 0.26], w: 0.115, d: 0.085, bone: [['body', 0.5], ['head', 0.5]] }, { at: [0, 0.2, 0.38], w: 0.08, d: 0.08, bone: 'head' }, { at: [0, 0.27, 0.46], w: 0.055, d: 0.05, bone: 'head' }], { color: C.trim, seg: 20 })
  s.mirror((k) => { s.loft([{ at: [k * 0.03, 0.3, 0.45], w: 0.014 }, { at: [k * 0.07, 0.46, 0.5], w: 0.009 }], { color: C.trim, bone: 'head', seg: 7 }); s.ball(0.02, { at: [k * 0.072, 0.47, 0.502], color: C.glow, glow: 2.6, bone: 'head', seg: 9 }); s.loft([{ at: [k * 0.03, 0.24, 0.49], w: 0.01 }, { at: [k * 0.05, 0.22, 0.56], w: 0.005 }], { color: C.trim, bone: 'head', seg: 6 }) })
  // The shell winds inward on both sides.
  const ring = [], n = 44
  for (let i = 0; i <= n; i++) { const t = i / n, a = -0.5 + t * TAU * 2.6, r = 0.3 * (1 - t) ** 1.15 + 0.015; ring.push({ at: [0.02 + t * 0.1, 0.4 + Math.sin(a) * r, -0.12 + Math.cos(a) * r], w: 0.17 * (1 - t) ** 0.9 + 0.014, d: 0.13 * (1 - t) + 0.01, color: i % 6 < 3 ? C.main : mix(C.main, C.dark, 0.45) }) }
  s.loft(ring, { seg: 18 })
  s.mirror((k) => { const side = []; for (let i = 0; i <= 26; i++) { const t = i / 26, a = -0.4 + t * TAU * 2.1, r = 0.25 * (1 - t) + 0.01; side.push({ at: [k * (0.13 + t * 0.09), 0.4 + Math.sin(a) * r, -0.12 + Math.cos(a) * r], w: 0.055 * (1 - t) + 0.008 }) } s.loft(side, { color: k > 0 ? C.main : C.main, seg: 9 }) })
}

function hedgehog(s, C) {
  s.paint({ rough: 0.55, metal: 0.12, bone: 'body', shade: 0.2 })
  s.joint('body', [0, 0.18, 0], null).joint('head', [0, 0.19, 0.24])
  s.loft([{ at: [0, 0.16, -0.34], w: 0.06, d: 0.06 }, { at: [0, 0.21, -0.22], w: 0.2, d: 0.17 }, { at: [0, 0.24, 0], w: 0.25, d: 0.21 }, { at: [0, 0.21, 0.2], w: 0.17, d: 0.16 }, { at: [0, 0.18, 0.3], w: 0.11, d: 0.11 }], { color: C.dark, seg: 20 })
  s.loft([{ at: [0, 0.19, 0.24], w: 0.13, d: 0.12 }, { at: [0, 0.175, 0.35], w: 0.085, d: 0.075 }, { at: [0, 0.165, 0.47], w: 0.03, d: 0.028 }], { color: C.trim, bone: 'head', seg: 16 })
  s.ball(0.025, { at: [0, 0.172, 0.49], color: C.dark, bone: 'head', seg: 10 })
  eyes(s, C, 0.062, 0.215, 0.37, 0.012, 'head')
  s.mirror((k) => s.ball([0.035, 0.035, 0.014], { at: [k * 0.095, 0.27, 0.29], color: C.trim, bone: 'head', seg: 10 }))
  const n = 190
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n, z = lerp(-0.94, 0.86, t), a = i * 2.39996, r = Math.sqrt(1 - z * z), x = Math.cos(a) * r, y = Math.sin(a) * r
    if (y < -0.25) continue
    const p = [x * 0.24, 0.23 + y * 0.2, z * 0.3 - 0.03], l = 0.13
    s.spike(p, [p[0] + x * l, p[1] + (y * 0.8 + 0.28) * l, p[2] + (z * 0.6 - 0.75) * l], 0.011, { color: i % 3 ? C.main : C.trim, seg: 5 })
  }
  stubs(s, C, [['l1', 1, 0.15, 0.04], ['r1', -1, 0.15, 0.04], ['l2', 1, -0.17, 0.04], ['r2', -1, -0.17, 0.04]], 0.13, 0.12, 0.034, 0.03)
}

function tortoise(s, C) {
  s.paint({ rough: 0.5, metal: 0.15, bone: 'body', shade: 0.2 })
  s.joint('body', [0, 0.2, 0], null).joint('head', [0, 0.24, 0.36])
  s.lathe([[0.38, 0], [0.46, 0.03], [0.47, 0.08], [0.42, 0.17], [0.34, 0.27], [0.2, 0.36], [0, 0.39]], { at: [0, 0.18, -0.04], scale: [0.86, 1, 1], color: C.main, seg: 28 })
  s.lathe([[0, -0.03], [0.34, -0.02], [0.43, 0.02], [0.45, 0.05]], { at: [0, 0.16, -0.04], scale: [0.86, 1, 1], color: C.trim, seg: 26 })
  const plate = (x, z, r, y, tilt) => s.lathe([[r, 0], [r * 0.72, 0.035], [r * 0.3, 0.05], [0, 0.052]], { at: [x, y, z], rot: tilt, color: C.dark, seg: 6 })
  plate(0, -0.04, 0.15, 0.555, [0, 0.52, 0])
  for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + 0.52; plate(Math.sin(a) * 0.235, -0.04 + Math.cos(a) * 0.27, 0.12, 0.465, [Math.cos(a) * 0.62, 0, -Math.sin(a) * 0.62]) }
  for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; s.ball([0.05, 0.022, 0.05], { at: [Math.sin(a) * 0.38, 0.27, -0.04 + Math.cos(a) * 0.44], rot: [0, a, 0], color: i % 2 ? C.trim : C.dark, seg: 8 }) }
  for (let i = 0; i < 26; i++) { const a = i * 2.4, r = 0.1 + (i % 7) * 0.045; s.ball([0.045, 0.02, 0.045], { at: [Math.sin(a) * r, 0.59 - r * r * 1.35, -0.04 + Math.cos(a) * r], color: '#6d7a34', rough: 0.9, metal: 0, seg: 8 }) }
  s.loft([{ at: [0, 0.22, 0.32], w: 0.085, d: 0.08, bone: 'body' }, { at: [0, 0.29, 0.46], w: 0.07, d: 0.07 }, { at: [0, 0.38, 0.56], w: 0.085, d: 0.08 }, { at: [0, 0.37, 0.67], w: 0.06, d: 0.055 }, { at: [0, 0.35, 0.71], w: 0.025, d: 0.03 }], { color: C.trim, bone: 'head', seg: 16 })
  eyes(s, C, 0.07, 0.405, 0.61, 0.013, 'head')
  stubs(s, C, [['l1', 1, 0.24, 0.07], ['r1', -1, 0.24, 0.07], ['l2', 1, -0.3, 0.07], ['r2', -1, -0.3, 0.07]], 0.3, 0.19, 0.085, 0.05)
}

// ---- The oak that walks -----------------------------------------------------

function oak(s, C) {
  s.paint({ rough: 0.8, metal: 0, bone: 'body', shade: 0.25 })
  s.joint('body', [0, 0.3, 0], null).joint('top', [0, 0.62, 0]).joint('al', [0.14, 0.66, 0.02]).joint('ar', [-0.14, 0.66, 0.02]).joint('ll', [0.1, 0.28, 0]).joint('lr', [-0.1, 0.28, 0])
  const bark = (t) => (t % 2 ? C.main : C.dark)
  s.loft([{ at: [0, 0.24, 0], w: 0.19, d: 0.16 }, { at: [0, 0.4, 0.01], w: 0.155, d: 0.14 }, { at: [0, 0.6, 0], w: 0.15, d: 0.13 }, { at: [0, 0.74, -0.01], w: 0.17, d: 0.14, bone: 'top' }, { at: [0, 0.86, -0.02], w: 0.08, d: 0.08, bone: 'top' }], { color: C.main, seg: 14 })
  for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU, w = Math.sin(i * 7.1) * 0.03; s.loft([{ at: [Math.sin(a) * 0.185, 0.2, Math.cos(a) * 0.155], w: 0.022 }, { at: [Math.sin(a + w) * 0.158, 0.45, Math.cos(a + w) * 0.14], w: 0.026 }, { at: [Math.sin(a) * 0.155, 0.72, Math.cos(a) * 0.135], w: 0.016 }], { color: bark(i), seg: 6 }) }
  // A face of knots and hollows.
  s.mirror((k) => { s.ball([0.036, 0.026, 0.02], { at: [k * 0.06, 0.59, 0.132], rot: [0, k * 0.3, k * 0.35], color: C.dark, seg: 10 }); s.ball([0.016, 0.012, 0.012], { at: [k * 0.06, 0.588, 0.148], color: C.glow, glow: 3, seg: 8 }); s.loft([{ at: [k * 0.02, 0.625, 0.14], w: 0.014 }, { at: [k * 0.1, 0.645, 0.118], w: 0.018 }], { color: C.main, seg: 7 }) })
  s.loft([{ at: [0, 0.6, 0.13], w: 0.02 }, { at: [0, 0.53, 0.165], w: 0.024 }, { at: [0, 0.5, 0.145], w: 0.012 }], { color: C.main, seg: 8 }); s.ball([0.055, 0.016, 0.02], { at: [0, 0.455, 0.135], color: C.dark, seg: 10 })
  s.mirror((k) => {
    const leg = k > 0 ? 'll' : 'lr', arm = k > 0 ? 'al' : 'ar'
    s.loft([{ at: [k * 0.08, 0.3, 0], w: 0.1 }, { at: [k * 0.13, 0.14, 0.01], w: 0.075 }, { at: [k * 0.17, 0.03, 0.03], w: 0.08, d: 0.07 }], { color: C.main, bone: leg, seg: 10 })
    for (let i = 0; i < 5; i++) { const a = i * 1.2 - 0.9 + (k > 0 ? 0 : 0.7); s.loft([{ at: [k * 0.16, 0.05, 0.03], w: 0.035 }, { at: [k * 0.16 + Math.sin(a) * 0.12, 0.028, 0.03 + Math.cos(a) * 0.12], w: 0.022 }, { at: [k * 0.16 + Math.sin(a) * 0.2, 0.006, 0.03 + Math.cos(a) * 0.2], w: 0.005 }], { color: bark(i), bone: leg, seg: 7 }) }
    s.loft([{ at: [k * 0.12, 0.67, 0.02], w: 0.055 }, { at: [k * 0.3, 0.68, 0.06], w: 0.042 }, { at: [k * 0.4, 0.52, 0.14], w: 0.034 }, { at: [k * 0.42, 0.38, 0.22], w: 0.028 }], { color: C.main, bone: arm, seg: 9 })
    for (let i = -1; i <= 1; i++) s.loft([{ at: [k * 0.42, 0.39, 0.215], w: 0.018 }, { at: [k * (0.42 + i * 0.05), 0.3, 0.27], w: 0.012 }, { at: [k * (0.42 + i * 0.06), 0.22, 0.27], w: 0.003 }], { color: C.dark, bone: arm, seg: 6 })
  })
  for (const [x, y, z] of [[0.2, 0.98, -0.02], [-0.2, 1, -0.04], [0, 1.08, -0.08], [0.1, 0.94, 0.12]]) s.loft([{ at: [x * 0.3, 0.8, z * 0.3], w: 0.045 }, { at: [x, y, z], w: 0.016 }], { color: C.main, bone: 'top', seg: 7 })
  const n = 120
  for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, y = 1 - t * 1.55, a = i * 2.39996, r = Math.sqrt(Math.max(0, 1 - y * y)), g = 0.9 + Math.sin(i * 5.3) * 0.16; s.ball([0.085, 0.045, 0.075], { at: [Math.cos(a) * r * 0.4 * g, 1.02 + y * 0.2 * g, -0.03 + Math.sin(a) * r * 0.36 * g], rot: [Math.sin(a) * 0.6, a, Math.cos(a) * 0.6], color: mix(C.trim, i % 3 ? C.dark : C.glow, i % 3 ? 0.3 : 0.22), bone: 'top', seg: 8, shade: 0.35, rough: 0.9 }) }
}
const oakPose = (r) => {
  const { t, at, hurt, seed, m } = r, D = r.dead, up = Math.max(0, at), wind = Math.max(0, -at) / 0.6, w = Math.sin(t * 0.8 + seed), p = r.phase
  r.shift('body', 0, Math.abs(Math.sin(p)) * 0.03 * m - D * 0.12, at * 0.14).rot('body', wind * -0.18 + up * 0.32 - hurt * 0.12 + D * 1.35, 0, w * 0.015 + Math.sin(p) * 0.06 * m).rot('top', w * 0.03, Math.sin(t * 0.4 + seed) * 0.14, w * 0.04)
  r.rot('ll', Math.sin(p) * 0.45 * m).rot('lr', -Math.sin(p) * 0.45 * m).rot('al', wind * -1.3 + up * 0.7 + w * 0.06, 0, w * 0.04 + wind * 0.4).rot('ar', wind * -1.3 + up * 0.7 - w * 0.06, 0, -w * 0.04 - wind * 0.4)
}

export function defineCrawlers() {
  const base = { colors: { main: '#777', trim: '#999', dark: '#222', glow: '#fff' }, radius: 0.4, gait: [0, 6], reach: 1.5 }
  const six = ['l1', 'r1', 'l2', 'r2', 'l3', 'r3'], four = six.slice(0, 4)
  for (const [name, height, draw, pose] of [['adder', 0.7, adder, adderPose], ['eel', 0.85, eel, eelPose], ['beetle', 0.6, beetle, crawl(six)], ['snail', 0.65, snail, crawl([], { hide: 0.1 })], ['hedgehog', 0.45, hedgehog, crawl(four, { hide: 0.1 })], ['tortoise', 0.6, tortoise, crawl(four, { hide: 0.16 })], ['oak', 1.25, oak, oakPose]]) defineCreature(`card-${name}`, { ...base, height, draw, pose })
}
