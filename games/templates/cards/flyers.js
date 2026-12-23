import { clamp, defineCreature, lerp } from '@coinop/engine'

// Everything that hovers above its card: birds, bats, the moth, the drake's small cousins and
// the whale. The origin is the middle of the body. They look along +Z.
//
// BIRDS is a table like BEASTS in beasts.js:
//   body    rings [z, y, half width, half height] from tail to shoulders
//   neck    rings from shoulders to head, same shape
//   head    [z, y, size], beak: [length, half width, drop]
//   wing    [span of the arm, span of the hand, depth of the feathers]
//   tail    [length, half width], legs: how long they hang, eye: half width

const BIRDS = {
  raven: { body: [[-0.3, -0.02, 0.05, 0.05], [-0.16, -0.02, 0.1, 0.1], [0.06, 0, 0.13, 0.135], [0.2, 0.03, 0.1, 0.11]], neck: [[0.17, 0.04, 0.09, 0.1], [0.28, 0.09, 0.07, 0.075]], head: [0.32, 0.11, 0.078], beak: [0.17, 0.028, 0.03], wing: [0.36, 0.42, 0.2], tail: [0.34, 0.1], legs: 0.12, eye: 0.013 },
  lark: { body: [[-0.22, -0.01, 0.035, 0.035], [-0.1, -0.01, 0.075, 0.075], [0.06, 0, 0.095, 0.1], [0.16, 0.03, 0.07, 0.08]], neck: [[0.13, 0.04, 0.066, 0.075], [0.2, 0.09, 0.055, 0.058]], head: [0.22, 0.115, 0.06], beak: [0.07, 0.014, 0.012], wing: [0.24, 0.26, 0.14], tail: [0.24, 0.06], legs: 0.08, eye: 0.011, bars: true },
  owl: { body: [[-0.24, -0.06, 0.06, 0.06], [-0.12, -0.04, 0.14, 0.14], [0.04, 0, 0.17, 0.18], [0.16, 0.06, 0.13, 0.15]], neck: [[0.1, 0.08, 0.14, 0.15], [0.18, 0.13, 0.13, 0.13]], head: [0.2, 0.17, 0.135], beak: [0.05, 0.02, 0.05], wing: [0.36, 0.38, 0.25], tail: [0.2, 0.13], legs: 0.12, eye: 0.03, bars: true, face: true },
  heron: { body: [[-0.28, -0.04, 0.04, 0.04], [-0.12, -0.03, 0.09, 0.09], [0.08, 0, 0.105, 0.11], [0.2, 0.04, 0.07, 0.08]], neck: [[0.17, 0.05, 0.055, 0.07], [0.28, 0.16, 0.038, 0.042], [0.24, 0.29, 0.032, 0.034], [0.3, 0.4, 0.034, 0.036]], head: [0.33, 0.42, 0.044], beak: [0.27, 0.018, 0.03], wing: [0.42, 0.44, 0.23], tail: [0.16, 0.08], legs: 0.5, eye: 0.011, crest: true },
}

function bird(q) {
  return (s, C) => {
    s.paint({ rough: 0.5, metal: 0.15, shade: 0.12, bone: 'body' })
    s.joint('body', [0, 0, 0], null).joint('neck', [0, q.neck[0][1], q.neck[0][0]]).joint('head', [0, q.head[1], q.head[0]], 'neck').joint('tail', [0, q.body[0][1], q.body[0][0]])
    const rings = (list, bone) => list.map(([z, y, w, d]) => ({ at: [0, y, z], w, d, bone }))
    s.loft(rings(q.body, 'body'), { color: C.main, seg: 22 })
    // Breast in the lighter colour.
    s.loft(q.body.slice(1).map(([z, y, w, d]) => ({ at: [0, y - d * 0.24, z + 0.02], w: w * 0.86, d: d * 0.82 })), { color: C.trim, seg: 18 })
    s.loft(rings(q.neck, 'neck'), { color: C.main, seg: 16 })
    const [hz, hy, hr] = q.head, [bl, bw, drop] = q.beak
    s.ball([hr, hr * 0.95, hr * 1.12], { at: [0, hy, hz], color: C.main, bone: 'head', seg: 18 })
    if (q.face) s.mirror((k) => { s.ball([hr * 0.6, hr * 0.62, hr * 0.2], { at: [k * hr * 0.42, hy, hz + hr * 0.86], rot: [0, k * 0.32, 0], color: C.trim, bone: 'head', seg: 16 }); s.spike([k * hr * 0.6, hy + hr * 0.72, hz + hr * 0.2], [k * hr * 0.95, hy + hr * 1.5, hz], hr * 0.2, { color: C.dark, bone: 'head' }) })
    s.loft([{ at: [0, hy - hr * 0.1, hz + hr * 0.75], w: bw * 1.25, d: bw * 1.4 }, { at: [0, hy - hr * 0.1 - drop * 0.25, hz + hr + bl * 0.5], w: bw * 0.8, d: bw * 0.9 }, { at: [0, hy - hr * 0.1 - drop, hz + hr + bl], w: 0.002 }], { color: C.dark, rough: 0.3, bone: 'head', seg: 10 })
    s.mirror((k) => { const x = q.face ? hr * 0.44 : hr * 0.82, z = q.face ? hr * 1.02 : hr * 0.42; s.ball(q.eye * 1.35, { at: [k * x, hy + hr * 0.12, hz + z], color: C.dark, rough: 0.2, bone: 'head', seg: 12 }); s.ball(q.eye, { at: [k * (x + (q.face ? 0 : q.eye * 0.55)), hy + hr * 0.12, hz + z + q.eye * (q.face ? 0.7 : 0.25)], color: C.glow, glow: 3, bone: 'head', seg: 10 }) })
    if (q.crest) s.loft([{ at: [0, hy + hr * 0.5, hz], w: 0.012 }, { at: [0, hy + 0.03, hz - 0.12], w: 0.01 }, { at: [0, hy - 0.04, hz - 0.24], w: 0.001 }], { color: C.dark, bone: 'head', seg: 6 })
    const [arm, hand, deep] = q.wing
    s.mirror((k) => {
      const a = k > 0 ? 'wl' : 'wr', b = `${a}2`, z = 0.1, y = 0.06
      s.joint(a, [k * 0.07, y, z]).joint(b, [k * (0.07 + arm), y + 0.02, z + 0.05], a)
      s.loft([{ at: [k * 0.05, y, z], w: 0.045, d: 0.035 }, { at: [k * (0.07 + arm * 0.6), y + 0.03, z + 0.055], w: 0.03, d: 0.024 }, { at: [k * (0.07 + arm), y + 0.02, z + 0.05], w: 0.024, d: 0.018 }], { color: C.main, bone: a, seg: 10 })
      s.loft([{ at: [k * (0.07 + arm), y + 0.02, z + 0.05], w: 0.022, d: 0.017 }, { at: [k * (0.07 + arm + hand * 0.6), y + 0.02, z - 0.02], w: 0.01 }], { color: C.main, bone: b, seg: 8 })
      // Feathers in two rows: long ones behind, short covers on top.
      const quills = (n, x0, x1, len, bone, fan, dy, wide, color) => { for (let i = 0; i < n; i++) { const t = i / (n - 1), x = lerp(x0, x1, t), l = len(t), sweep = fan(t); s.loft([{ at: [k * x, y + dy, z + 0.03 - t * 0.02], w: wide * 0.8, d: 0.006 }, { at: [k * (x + sweep * l * 0.5), y + dy - 0.006, z + 0.03 - l * 0.55 * Math.cos(sweep)], w: wide, d: 0.006 }, { at: [k * (x + sweep * l), y + dy - 0.012, z + 0.03 - l * Math.cos(sweep)], w: wide * 0.25, d: 0.003 }], { color: q.bars && i % 2 ? C.dark : color, bone, seg: 6, shade: 0 }) } }
      quills(8, 0.09, 0.07 + arm, () => deep * 1.02, a, (t) => 0.03 + t * 0.1, 0, 0.036, C.dark)
      quills(8, 0.07 + arm * 0.96, 0.07 + arm + hand * 0.6, (t) => deep * lerp(1.05, 1.45, t), b, (t) => 0.15 + t * 0.95, 0, 0.033, C.dark)
      quills(7, 0.1, 0.07 + arm, () => deep * 0.52, a, () => 0.05, 0.016, 0.036, C.main)
      quills(6, 0.07 + arm, 0.07 + arm + hand * 0.5, (t) => deep * lerp(0.52, 0.6, t), b, (t) => 0.2 + t * 0.7, 0.014, 0.03, C.main)
    })
    const [tl, tw] = q.tail, [tz, ty] = q.body[0]
    for (let i = -2; i <= 2; i++) s.loft([{ at: [i * 0.012, ty, tz + 0.06], w: 0.02, d: 0.008 }, { at: [i * tw * 0.35, ty - 0.005, tz - tl * 0.6], w: tw * 0.34, d: 0.006 }, { at: [i * tw * 0.5, ty - 0.01, tz - tl * (1 - Math.abs(i) * 0.06)], w: tw * 0.2, d: 0.003 }], { color: i % 2 ? C.main : C.dark, bone: 'tail', seg: 6, shade: 0 })
    s.mirror((k) => { const far = q.legs > 0.3; s.loft([{ at: [k * 0.045, -0.08, -0.04], w: 0.024 }, { at: [k * 0.05, far ? -0.16 : -0.12 - q.legs * 0.4, far ? -0.3 : -0.06], w: 0.009 }, { at: [k * 0.05, far ? -0.2 : -0.1 - q.legs, far ? -0.62 : -0.02], w: 0.007 }], { color: C.dark, bone: far ? 'tail' : 'body', seg: 7 }); if (!far) for (let i = -1; i <= 1; i++) s.spike([k * 0.05, -0.1 - q.legs, -0.02], [k * 0.05 + i * 0.025, -0.13 - q.legs, 0.035], 0.007, { color: C.dark, seg: 5 }) })
  }
}

/** Wings beat with the clock, faster when it moves, and sweep back for a strike. */
function fly(rate, lift = 0.05) {
  return (r) => {
    const { t, m, at, hurt, seed } = r, D = r.dead, up = Math.max(0, at), wind = Math.max(0, -at) / 0.6, q = t * rate * (1 + m * 0.8 + wind) + seed, beat = Math.sin(q), a = beat * 0.42 + 0.12 + wind * 0.4 - up * 0.5
    r.shift('body', 0, -beat * lift + Math.sin(t * 0.9 + seed) * 0.03 - D * 0.35, at * 0.2).rot('body', r.leanX + up * 0.35 - wind * 0.35 - hurt * 0.3 + D, 0, r.leanZ + D * 0.9)
    r.rot('wl', 0, -up * 0.5 - D * 0.6, a * (1 - D)).rot('wr', 0, up * 0.5 + D * 0.6, -a * (1 - D))
    r.rot('wl2', 0, -up * 0.3, Math.sin(q - 0.9) * 0.35 - 0.12 - D * 0.9).rot('wr2', 0, up * 0.3, -Math.sin(q - 0.9) * 0.35 + 0.12 + D * 0.9)
    r.rot('neck', up * 0.2, Math.sin(t * 0.6 + seed) * 0.2 * (1 - m)).rot('head', -r.leanX * 0.6 + 0.05, Math.sin(t * 0.6 + seed) * 0.2 * (1 - m)).rot('tail', Math.sin(q * 0.5) * 0.08 + 0.05)
  }
}

/** Skin stretched between finger bones: bats and the drake. */
function membrane(s, C, k, a, b, tips, y) {
  const deck = (list, bone) => s.slab(list, { color: C.trim, bone, rough: 0.6, seg: 8, shade: 0 })
  deck([[k * 0.05, y, -0.02, 0.12, 0.007], [k * 0.2, y + 0.02, -0.02, 0.15, 0.006], [k * 0.36, y + 0.03, 0, 0.16, 0.005]], a)
  deck([[k * 0.35, y + 0.03, 0, 0.16, 0.005], [k * 0.52, y + 0.02, -0.04, 0.13, 0.005], [k * 0.7, y, -0.12, 0.05, 0.004]], b)
  s.loft([{ at: [k * 0.05, y, 0.07], w: 0.028 }, { at: [k * 0.22, y + 0.045, 0.15], w: 0.019 }, { at: [k * 0.36, y + 0.035, 0.16], w: 0.016 }], { color: C.main, bone: a, seg: 8 })
  for (const [x, z] of tips) s.loft([{ at: [k * 0.36, y + 0.035, 0.16], w: 0.012 }, { at: [k * lerp(0.36, x, 0.55), y + 0.04, lerp(0.16, z, 0.5)], w: 0.008 }, { at: [k * x, y, z], w: 0.002 }], { color: C.main, bone: b, seg: 6 })
  s.spike([k * 0.36, y + 0.04, 0.17], [k * 0.39, y + 0.06, 0.25], 0.01, { color: '#d8c8a4', bone: b, seg: 5 })
}

function bat(s, C) {
  s.paint({ rough: 0.55, metal: 0.12, bone: 'body' })
  s.joint('body', [0, 0, 0], null).joint('neck', [0, 0.05, 0.12]).joint('head', [0, 0.08, 0.17], 'neck').joint('tail', [0, -0.05, -0.16])
  s.loft([{ at: [0, -0.06, -0.2], w: 0.02 }, { at: [0, -0.04, -0.1], w: 0.075, d: 0.075 }, { at: [0, 0, 0.05], w: 0.095, d: 0.1 }, { at: [0, 0.05, 0.14], w: 0.06, d: 0.07 }], { color: C.main, seg: 16 })
  s.ball([0.065, 0.06, 0.075], { at: [0, 0.085, 0.19], color: C.main, bone: 'head', seg: 14 })
  s.loft([{ at: [0, 0.07, 0.23], w: 0.034, d: 0.03 }, { at: [0, 0.062, 0.285], w: 0.02, d: 0.018 }], { color: C.dark, bone: 'head', seg: 10 })
  s.mirror((k) => {
    s.loft([{ at: [k * 0.035, 0.12, 0.17], w: 0.03, d: 0.014 }, { at: [k * 0.065, 0.2, 0.155], w: 0.034, d: 0.01 }, { at: [k * 0.085, 0.27, 0.13], w: 0.003 }], { color: C.trim, bone: 'head', seg: 8 })
    s.ball(0.011, { at: [k * 0.036, 0.098, 0.25], color: C.glow, glow: 3.6, bone: 'head', seg: 8 })
    s.spike([k * 0.012, 0.05, 0.28], [k * 0.012, 0.02, 0.285], 0.005, { color: '#e8dcc0', bone: 'head', seg: 5 })
    const a = k > 0 ? 'wl' : 'wr', b = `${a}2`
    s.joint(a, [k * 0.06, 0.04, 0.04]).joint(b, [k * 0.36, 0.07, 0.12], a)
    membrane(s, C, k, a, b, [[0.76, -0.06], [0.62, -0.2], [0.44, -0.2]], 0.04)
    s.loft([{ at: [k * 0.03, -0.07, -0.12], w: 0.016 }, { at: [k * 0.045, -0.14, -0.17], w: 0.006 }], { color: C.dark, seg: 6 })
  })
}

function moth(s, C) {
  s.paint({ rough: 0.7, metal: 0.05, bone: 'body', shade: 0.05 })
  s.joint('body', [0, 0, 0], null).joint('neck', [0, 0.02, 0.1]).joint('head', [0, 0.03, 0.13], 'neck').joint('tail', [0, -0.01, -0.08])
  s.loft([{ at: [0, -0.03, -0.26], w: 0.015 }, { at: [0, -0.02, -0.16], w: 0.042 }, { at: [0, -0.01, -0.06], w: 0.046 }], { color: C.trim, bone: 'tail', seg: 12 })
  for (let i = 0; i < 4; i++) s.torus(0.042 - i * 0.005, 0.007, { at: [0, -0.02, -0.08 - i * 0.045], rot: [Math.PI / 2, 0, 0], color: C.dark, bone: 'tail', seg: 12 })
  s.ball([0.062, 0.058, 0.085], { at: [0, 0.005, 0.02], color: C.main, seg: 14 })
  s.ball([0.04, 0.036, 0.034], { at: [0, 0.02, 0.12], color: C.dark, bone: 'head', seg: 12 })
  s.mirror((k) => {
    s.ball(0.015, { at: [k * 0.03, 0.026, 0.135], color: C.glow, glow: 2.6, bone: 'head', seg: 8 })
    for (let i = 0; i < 6; i++) s.loft([{ at: [k * (0.02 + i * 0.016), 0.05 + i * 0.012, 0.14 + i * 0.024], w: 0.004 }, { at: [k * (0.045 + i * 0.018), 0.05 + i * 0.012, 0.135 + i * 0.024], w: 0.001 }], { color: C.trim, bone: 'head', seg: 5 })
    s.loft([{ at: [k * 0.015, 0.045, 0.13], w: 0.005 }, { at: [k * 0.1, 0.12, 0.27], w: 0.002 }], { color: C.trim, bone: 'head', seg: 5 })
    const a = k > 0 ? 'wl' : 'wr', b = `${a}2`
    s.joint(a, [k * 0.04, 0.03, 0.03]).joint(b, [k * 0.05, 0.02, -0.04], a)
    const wing = (bone, list, c) => s.slab(list, { color: c, bone, seg: 14, shade: 0 })
    wing(a, [[k * 0.03, 0.03, 0.03, 0.05, 0.007], [k * 0.2, 0.05, 0.08, 0.12, 0.006], [k * 0.4, 0.06, 0.1, 0.17, 0.005], [k * 0.5, 0.06, 0.06, 0.12, 0.004]], C.main)
    wing(a, [[k * 0.18, 0.057, 0.045, 0.03, 0.005], [k * 0.36, 0.068, 0.02, 0.055, 0.004], [k * 0.47, 0.068, -0.01, 0.03, 0.003]], C.dark)
    wing(b, [[k * 0.03, 0.015, -0.05, 0.05, 0.006], [k * 0.18, 0.02, -0.13, 0.13, 0.005], [k * 0.32, 0.02, -0.18, 0.11, 0.004]], C.trim)
    s.ball([0.042, 0.006, 0.042], { at: [k * 0.36, 0.072, 0.13], color: C.dark, bone: a, seg: 14 }); s.ball([0.024, 0.008, 0.024], { at: [k * 0.36, 0.074, 0.13], color: C.glow, glow: 1.6, bone: a, seg: 12 })
    s.ball([0.03, 0.006, 0.03], { at: [k * 0.2, 0.03, -0.16], color: C.dark, bone: b, seg: 12 })
  })
}

function whale(s, C) {
  s.paint({ rough: 0.36, metal: 0.2, bone: 'body', shade: 0.1 })
  s.joint('body', [0, 0, 0], null).joint('neck', [0, 0, 0.24]).joint('head', [0, 0, 0.3], 'neck').joint('tail', [0, 0.02, -0.34]).joint('tail2', [0, 0.05, -0.66], 'tail')
  s.loft([{ at: [0, 0.06, -0.84], w: 0.03, d: 0.03, bone: 'tail2' }, { at: [0, 0.05, -0.64], w: 0.055, d: 0.07, bone: [['tail', 0.5], ['tail2', 0.5]] }, { at: [0, 0.02, -0.38], w: 0.13, d: 0.14, bone: [['body', 0.5], ['tail', 0.5]] }, { at: [0, 0, -0.08], w: 0.22, d: 0.22 }, { at: [0, 0, 0.22], w: 0.25, d: 0.24 }, { at: [0, 0, 0.48], w: 0.22, d: 0.2 }, { at: [0, 0.01, 0.68], w: 0.13, d: 0.13 }, { at: [0, 0.01, 0.76], w: 0.05, d: 0.06 }], { color: C.main, seg: 28 })
  s.loft([{ at: [0, -0.07, -0.2], w: 0.09, d: 0.09 }, { at: [0, -0.06, 0.12], w: 0.21, d: 0.19 }, { at: [0, -0.055, 0.46], w: 0.19, d: 0.16 }, { at: [0, -0.02, 0.7], w: 0.08, d: 0.075 }], { color: C.trim, seg: 24 })
  for (let i = -5; i <= 5; i++) s.loft([{ at: [i * 0.034, -0.235 + Math.abs(i) * 0.012, 0.02], w: 0.004 }, { at: [i * 0.036, -0.24 + Math.abs(i) * 0.014, 0.28], w: 0.006 }, { at: [i * 0.026, -0.16 + Math.abs(i) * 0.012, 0.6], w: 0.004 }], { color: C.dark, seg: 5 })
  s.mirror((k) => {
    s.ball([0.02, 0.017, 0.024], { at: [k * 0.215, -0.005, 0.46], color: C.dark, seg: 10 }); s.ball(0.011, { at: [k * 0.232, 0, 0.468], color: C.glow, glow: 2.6, seg: 8 })
    const a = k > 0 ? 'wl' : 'wr', b = `${a}2`
    s.joint(a, [k * 0.2, -0.1, 0.2]).joint(b, [k * 0.42, -0.14, 0.12], a)
    s.slab([[k * 0.17, -0.09, 0.2, 0.075, 0.026], [k * 0.4, -0.13, 0.12, 0.066, 0.018]], { color: C.main, bone: a, seg: 12 }); s.slab([[k * 0.39, -0.13, 0.125, 0.066, 0.018], [k * 0.56, -0.17, 0.02, 0.045, 0.012], [k * 0.66, -0.2, -0.08, 0.012, 0.006]], { color: C.dark, bone: b, seg: 12 })
    s.slab([[k * 0.01, 0.06, -0.82, 0.05, 0.018], [k * 0.16, 0.07, -0.9, 0.05, 0.012], [k * 0.3, 0.09, -1.0, 0.014, 0.005]], { color: C.dark, bone: 'tail2', seg: 10 })
  })
  s.loft([{ at: [0, 0.18, -0.3], w: 0.012, d: 0.07 }, { at: [0, 0.24, -0.38], w: 0.006, d: 0.03 }], { color: C.dark, seg: 8 })
  for (let i = 0; i < 14; i++) s.ball(0.01 + (i % 3) * 0.004, { at: [Math.sin(i * 2.4) * 0.12, 0.2 - Math.abs(Math.sin(i * 2.4)) * 0.04, 0.5 - i * 0.05], color: C.glow, glow: 0.7, seg: 7 })
}
function swim(r) {
  const { t, at, hurt, seed, m } = r, D = r.dead, up = Math.max(0, at), wind = Math.max(0, -at) / 0.6, q = t * (1.1 + m) + seed, w = Math.sin(q)
  r.shift('body', 0, Math.sin(q * 0.7) * 0.05 - D * 0.5, at * 0.25).rot('body', Math.sin(q - 0.5) * 0.05 + up * 0.2 - wind * 0.3 - hurt * 0.15 + D * 0.4, Math.sin(t * 0.4 + seed) * 0.12, D * 1.2)
  r.rot('tail', w * 0.16 - wind * 0.3).rot('tail2', Math.sin(q - 0.9) * 0.3 - wind * 0.3).rot('neck', 0).rot('head', 0)
  r.rot('wl', 0, 0, -0.2 + w * 0.16).rot('wr', 0, 0, 0.2 - w * 0.16).rot('wl2', 0, 0, Math.sin(q - 0.7) * 0.2).rot('wr2', 0, 0, -Math.sin(q - 0.7) * 0.2)
}

export function defineFlyers() {
  const base = { colors: { main: '#777', trim: '#999', dark: '#222', glow: '#fff' }, radius: 0.4, height: 0.5, gait: [0, 1], air: true, reach: 1.7 }
  for (const [name, q] of Object.entries(BIRDS)) defineCreature(`card-${name}`, { ...base, draw: bird(q), pose: fly({ raven: 5.2, lark: 9, owl: 3.8, heron: 3.2 }[name]) })
  defineCreature('card-bat', { ...base, draw: bat, pose: fly(8.5, 0.04) })
  const flap = fly(10, 0.03)
  defineCreature('card-moth', { ...base, draw: moth, pose: (r) => { flap(r); const a = Math.sin(r.t * 10 + r.seed) * 0.55 * (1 - clamp(r.dead)); r.rot('wl', 0, 0, a + 0.25).rot('wr', 0, 0, -a - 0.25).rot('wl2', 0, 0, -a * 0.15).rot('wr2', 0, 0, a * 0.15) } })
  defineCreature('card-whale', { ...base, draw: whale, pose: swim })
}
