import { clamp, creature, defineCreature, lerp, mix, TAU, THREE } from '@coinop/engine'

// The people across the table. One drawing, varied by the `look` in ladder.js:
//   coat, shirt, skin, hair, hatColor   colours
//   hat      'cap', 'scarf', 'brim', 'high', 'hood' or 'none'
//   build    width of the shoulders, 1 is average
//   beard    length of a full beard, 1 is a hand wide
//   face     how the head differs from the average, see head.js. iris is the colour of the eyes
//   eyes     a colour makes them glow in the shadow of the hood
// Measures are metres, y = 0 is the table top, the chest is at z = 0 and looks along +Z.

const SCALE = 12.5

function draw(L) {
  return (s) => {
    const b = L.build ?? 1, coat = L.coat, edge = mix(coat, '#000000', 0.45), shine = mix(coat, '#ffffff', 0.12), skin = L.skin, shade = mix(skin, '#3a1a10', 0.45)
    s.paint({ rough: 0.92, metal: 0, shade: 0.12, bone: 'body' })
    s.joint('body', [0, -0.2, 0], null).joint('chest', [0, 0.1, 0]).joint('neck', [0, 0.36, 0], 'chest').joint('head', [0, 0.43, 0.01], 'neck')
    // Coat over the chest, open at the front.
    s.loft([{ at: [0, -0.3, 0], w: 0.18 * b, d: 0.125 }, { at: [0, -0.05, 0], w: 0.19 * b, d: 0.13, bone: [['body', 0.5], ['chest', 0.5]] }, { at: [0, 0.12, 0], w: 0.2 * b, d: 0.135, bone: 'chest' }, { at: [0, 0.25, -0.005], w: 0.205 * b, d: 0.125, bone: 'chest' }, { at: [0, 0.315, -0.015], w: 0.17 * b, d: 0.1, bone: 'chest' }, { at: [0, 0.365, -0.015], w: 0.075, d: 0.07, bone: 'chest' }], { color: coat, seg: 30 })
    // Shirt in the opening of the coat, waistcoat below it.
    s.loft([{ at: [0, 0.13, 0.066], w: 0.04, d: 0.076 }, { at: [0, 0.25, 0.05], w: 0.052, d: 0.077 }, { at: [0, 0.32, 0.025], w: 0.052, d: 0.062 }, { at: [0, 0.37, 0.004], w: 0.05, d: 0.054 }], { color: L.shirt, bone: 'chest', seg: 18, rough: 0.78 })
    s.loft([{ at: [0, -0.28, 0.006], w: 0.007, d: 0.13 }, { at: [0.002, -0.05, 0.01], w: 0.007, d: 0.129 }, { at: [0.004, 0.12, 0.01], w: 0.007, d: 0.132 }, { at: [0.005, 0.155, 0.01], w: 0.003, d: 0.128 }], { color: edge, bone: 'chest', seg: 10 })
    for (let i = 0; i < 3; i++) s.ball([0.0095, 0.0095, 0.005], { at: [-0.012, 0.105 - i * 0.075, 0.139 - i * 0.002], color: '#a37b3c', metal: 0.85, rough: 0.34, bone: 'chest', seg: 12 })
    s.mirror((k) => {
      // Lapel, collar and two folds in the cloth.
      s.loft([{ at: [k * 0.008, 0.135, 0.143], w: 0.006, d: 0.004 }, { at: [k * 0.036, 0.2, 0.134], w: 0.024, d: 0.006 }, { at: [k * 0.064, 0.262, 0.108], w: 0.034, d: 0.007 }, { at: [k * 0.074, 0.292, 0.09], w: 0.03, d: 0.008 }, { at: [k * 0.07, 0.345, 0.04], w: 0.02, d: 0.014 }], { color: edge, bone: 'chest', seg: 10 })
      s.loft([{ at: [k * 0.056, 0.318, 0.062], w: 0.01, d: 0.024 }, { at: [k * 0.08, 0.372, 0.016], w: 0.0095, d: 0.036 }, { at: [k * 0.06, 0.392, -0.055], w: 0.0095, d: 0.034 }, { at: [0, 0.4, -0.08], w: 0.0095, d: 0.034 }], { color: mix(coat, '#000000', 0.25), bone: 'chest', seg: 9 })
      // Arms lie on the table.
      const a = k > 0 ? 'al' : 'ar', f = `${a}2`, h = `${a}3`, S = [k * 0.2 * b, 0.275, -0.01], E = [k * 0.285 * b, 0.05, 0.1], W = [k * 0.125, 0.045, 0.265]
      s.joint(a, S, 'chest').joint(f, E, a).joint(h, W, f)
      const at = (p, q, t, up = 0) => [lerp(p[0], q[0], t), lerp(p[1], q[1], t) + up, lerp(p[2], q[2], t)]
      s.ball([0.066, 0.062, 0.068], { at: [S[0] - k * 0.008, S[1], S[2]], color: coat, bone: [['chest', 0.4], [a, 0.6]] })
      s.loft([{ at: at(S, E, 0, 0.01), w: 0.062 }, { at: at(S, E, 0.25), w: 0.06 }, { at: at(S, E, 0.45), w: 0.053 }, { at: at(S, E, 0.6), w: 0.058 }, { at: at(S, E, 0.82), w: 0.05 }, { at: E, w: 0.053, bone: [[a, 0.5], [f, 0.5]] }], { color: coat, bone: a, seg: 16 })
      s.ball(0.052, { at: E, color: coat, bone: f, seg: 14 })
      s.loft([{ at: E, w: 0.05 }, { at: at(E, W, 0.2), w: 0.052 }, { at: at(E, W, 0.35), w: 0.046 }, { at: at(E, W, 0.55), w: 0.048 }, { at: at(E, W, 0.8), w: 0.04 }, { at: at(E, W, 0.9), w: 0.045 }], { color: coat, bone: f, seg: 16 })
      s.loft([{ at: at(E, W, 0.8), w: 0.049 }, { at: at(E, W, 0.93), w: 0.051 }], { color: edge, bone: f, seg: 16 }); s.loft([{ at: at(E, W, 0.9), w: 0.04 }, { at: at(E, W, 1.0), w: 0.036 }], { color: L.shirt, bone: f, seg: 14 })
      // Hand: palm, four fingers, thumb.
      const palm = [W[0] - k * 0.022, 0.034, W[2] + 0.05]
      s.loft([{ at: W, w: 0.026, d: 0.02 }, { at: [palm[0], 0.036, palm[2]], w: 0.041, d: 0.018 }, { at: [palm[0] - k * 0.012, 0.03, palm[2] + 0.035], w: 0.04, d: 0.014 }], { color: skin, bone: h, seg: 14, rough: 0.6 })
      for (let i = 0; i < 4; i++) { const x = palm[0] - k * 0.012 + (i - 1.5) * 0.0195, len = [0.05, 0.06, 0.057, 0.043][k > 0 ? 3 - i : i], z = palm[2] + 0.034; s.loft([{ at: [x, 0.032, z], w: 0.0095 }, { at: [x - k * 0.004, 0.037, z + len * 0.45], w: 0.0092 }, { at: [x - k * 0.007, 0.022, z + len * 0.82], w: 0.008 }, { at: [x - k * 0.008, 0.012, z + len], w: 0.0055 }], { color: i % 2 ? skin : mix(skin, shade, 0.12), bone: h, seg: 9, rough: 0.6 }) }
      s.loft([{ at: [palm[0] - k * 0.034, 0.03, palm[2] - 0.01], w: 0.012 }, { at: [palm[0] - k * 0.056, 0.026, palm[2] + 0.018], w: 0.011 }, { at: [palm[0] - k * 0.06, 0.016, palm[2] + 0.045], w: 0.007 }], { color: skin, bone: h, seg: 9, rough: 0.6 })
    })
    face(s, L, skin, shade)
    HATS[L.hat]?.(s, L, L.hatColor)
  }
}

const CHIN = [0, 0.436, 0.022]
function face(s, L, skin, shade) {
  const look = { bone: 'head' }, hair = L.hair, f = { jaw: 1, nose: 1, brow: 1, hollow: 1, age: 0.3, stubble: 0, ...L.face }
  s.loft([{ at: [0, 0.32, -0.012], w: 0.054, bone: 'chest' }, { at: [0, 0.39, -0.004], w: 0.047, bone: 'neck' }, { at: [0, 0.45, 0.002], w: 0.049, bone: 'head' }, { at: [0, 0.49, -0.012], w: 0.052, bone: 'head' }], { color: mix(skin, shade, 0.5), seg: 20, rough: 0.7 })
    sculptHead(s, CHIN, skin, f, look, L.hat === 'none' ? 1 : L.hat === 'scarf' ? 0.79 : 0.86)
  if (L.eyes) { s.mirror((k) => { s.ball(0.0112, { at: [k * 0.0305, CHIN[1] + 0.1215, CHIN[2] + 0.0605], color: '#0a0705', bone: 'head', seg: 12 }); s.ball([0.0055, 0.0042, 0.003], { at: [k * 0.0305, CHIN[1] + 0.1215, CHIN[2] + 0.072], color: L.eyes, glow: 4, bone: 'head', seg: 10 }) }); return }
  s.mirror((k) => {
    sculptEye(s, [k * 0.0305, CHIN[1] + 0.1215, CHIN[2] + 0.0605], skin, L.iris ?? '#3a2a1a', look, 0.55 - f.age * 0.3)
    s.loft([{ at: [k * 0.0115, CHIN[1] + 0.1365, CHIN[2] + 0.0925], w: 0.003, d: 0.003 }, { at: [k * 0.021, CHIN[1] + 0.1405, CHIN[2] + 0.092], w: 0.005, d: 0.0036 }, { at: [k * 0.035, CHIN[1] + 0.1418, CHIN[2] + 0.084], w: 0.0044, d: 0.0034 }, { at: [k * 0.05, CHIN[1] + 0.1345, CHIN[2] + 0.068], w: 0.0016, d: 0.0016 }], { color: mix(hair, '#000000', 0.2), seg: 8, ...look, rough: 0.95 })
    s.ball([0.007, 0.027, 0.017], { at: [k * 0.0705, CHIN[1] + 0.108, CHIN[2] - 0.012], rot: [0.15, k * 0.45, k * -0.12], color: mix(skin, '#7a2f20', 0.22), seg: 16, ...look, rough: 0.65 }); s.ball([0.004, 0.016, 0.009], { at: [k * 0.0755, CHIN[1] + 0.109, CHIN[2] - 0.008], rot: [0.15, k * 0.45, 0], color: shade, seg: 12, ...look })
  })
  // Hair behind the ears. Below a hat it ends at the brim, otherwise it is combed back.
  const bare = L.hat === 'none', top = bare ? 0.2 : 0.168, B = CHIN[1], wild = { color: hair, bone: 'head', rough: 0.76 }
  if (L.hat === 'scarf') return
  s.loft([{ at: [0, B + 0.045, -0.045], w: 0.05, d: 0.045 }, { at: [0, B + 0.09, -0.024], w: 0.0725, d: 0.08 }, { at: [0, B + 0.14, -0.02], w: 0.0765, d: 0.085 }, { at: [0, B + top, -0.014], w: bare ? 0.066 : 0.074, d: bare ? 0.078 : 0.082 }, { at: [0, B + top + 0.012, -0.01], w: 0.05, d: 0.06 }], { ...wild, seg: 26 })
  s.mirror((k) => { for (let i = 0; i < 12; i++) { const z = 0.056 - i * 0.0125, y = B + top - 0.03 - i * 0.003; s.loft([{ at: [k * 0.06, y + 0.04, z + 0.006], w: 0.006 }, { at: [k * 0.0705, y + 0.006, z + 0.002], w: 0.0072 }, { at: [k * 0.0722, y - 0.034, z - 0.006], w: 0.0062 }, { at: [k * 0.0685, y - 0.062 - (i % 3) * 0.007, z - 0.013], w: 0.0018 }], { ...wild, color: i % 2 ? hair : mix(hair, '#000000', 0.25), seg: 7 }) } })
  // Combed back over a round skull: high in the middle, low at the temples, no two strands alike.
  if (bare) for (let i = 0; i < 25; i++) {
    const x = -0.072 + i * 0.006, u = x / 0.078, h = Math.sqrt(1 - u * u), r = Math.sin(i * 7.3), f = Math.sin(i * 3.1 + 1)
    s.loft([
      { at: [x * 0.9 + r * 0.002, B + 0.16 + h * 0.033 + f * 0.002, 0.03 + h * 0.062], w: 0.0035 }, { at: [x * 0.97 + r * 0.003, B + 0.163 + h * 0.06 + r * 0.003, 0.026 + h * 0.046], w: 0.0085 },
      { at: [x, B + 0.164 + h * 0.074 + f * 0.003, 0.004], w: 0.0098 }, { at: [x * 0.99, B + 0.158 + h * 0.062 + r * 0.002, -0.046], w: 0.0095 }, { at: [x * 0.92, B + 0.1 + h * 0.02, -0.092 - h * 0.006], w: 0.004 },
    ], { ...wild, color: mix(hair, i % 3 ? '#000000' : '#a08868', 0.08 + Math.abs(r) * 0.14), seg: 7 })
  }
  if (L.beard) beard(s, L, f)
}

/** Rows of locks from ear to ear. Each one starts on the jaw and hangs down. */
function beard(s, L, f) {
  for (let row = 0; row < 4; row++) for (let i = 0; i <= 22; i++) {
    const a = lerp(-1.42, 1.42, (i + (row % 2) * 0.5) / 22), long = (0.022 + 0.026 * Math.cos(a) ** 2) * L.beard * (1 + Math.sin(i * 5 + row * 3) * 0.16), wide = 0.056 * (1 + (f.jaw - 1) * 0.5), low = row * 0.011
    if (row === 3 && Math.abs(a) < 0.34) continue
    const x = Math.sin(a) * wide, y = CHIN[1] + 0.006 + low + (1 - Math.cos(a)) * 0.062, z = CHIN[2] + Math.cos(a) * (0.074 + row * 0.0025) - 0.004
    s.loft([{ at: [x, y + 0.01, z - 0.004], w: 0.0075 }, { at: [x * 1.06, y - long * 0.35, z + 0.006], w: 0.0072 }, { at: [x * 0.97, y - long * 0.8, z + 0.007], w: 0.0048 }, { at: [x * 0.86, y - long * 1.1, z + 0.001], w: 0.001 }], { color: mix(L.hair, i % 3 ? '#000000' : '#b8a080', 0.14), bone: 'head', seg: 6, rough: 0.77 })
  }
  s.mirror((k) => { for (let i = 0; i < 6; i++) { const x = 0.003 + i * 0.0058; s.loft([{ at: [k * x, CHIN[1] + 0.0625 - i * 0.0008, CHIN[2] + 0.0965 - i * 0.0014], w: 0.0042 }, { at: [k * (x + 0.005), CHIN[1] + 0.054 - i * 0.0022, CHIN[2] + 0.0975 - i * 0.002], w: 0.0044 }, { at: [k * (x + 0.012), CHIN[1] + 0.044 - i * 0.0035, CHIN[2] + 0.0915 - i * 0.0034], w: 0.0012 }], { color: mix(L.hair, i % 2 ? '#000000' : '#b8a080', 0.12), bone: 'head', seg: 6, rough: 0.77 }) } })
}

const HATS = {
  cap(s, L, c) {
    s.lathe([[0.072, 0], [0.092, 0.012], [0.1, 0.032], [0.086, 0.054], [0.045, 0.066], [0, 0.068]], { at: [0, 0.614, 0.004], rot: [0.1, 0, 0.04], scale: [0.94, 1.18, 1.14], color: c, bone: 'head', seg: 26 })
    s.loft([{ at: [0, 0.628, 0.07], w: 0.066, d: 0.01 }, { at: [0, 0.622, 0.118], w: 0.058, d: 0.007 }, { at: [0, 0.611, 0.146], w: 0.032, d: 0.004 }], { color: mix(c, '#000000', 0.25), bone: 'head', seg: 14 })
    s.ball([0.008, 0.005, 0.008], { at: [0, 0.696, 0], color: c, bone: 'head', seg: 10 })
  },
  scarf(s, L, c) {
    s.loft([{ at: [0, 0.455, -0.05], w: 0.058, d: 0.045 }, { at: [0, 0.51, -0.045], w: 0.08, d: 0.068 }, { at: [0, 0.57, -0.024], w: 0.084, d: 0.088 }, { at: [0, 0.622, 0.002], w: 0.084, d: 0.106 }, { at: [0, 0.662, 0.004], w: 0.068, d: 0.086 }, { at: [0, 0.69, 0.002], w: 0.026, d: 0.034 }], { color: c, bone: 'head', seg: 28 })
    // Folds from the forehead to the knot.
    for (let i = 0; i < 5; i++) { const h = 0.632 + i * 0.011, z = 0.098 - i * 0.016; s.loft([{ at: [-0.03, 0.5, -0.1], w: 0.003 }, { at: [-0.083 + i * 0.004, 0.565 + i * 0.012, -0.02], w: 0.005 }, { at: [-0.06 + i * 0.004, h - 0.006, z - 0.036], w: 0.005 }, { at: [0, h + 0.004, z + 0.01], w: 0.0062 }, { at: [0.06 - i * 0.004, h - 0.006, z - 0.036], w: 0.005 }, { at: [0.083 - i * 0.004, 0.565 + i * 0.012, -0.02], w: 0.005 }, { at: [0.03, 0.5, -0.1], w: 0.003 }], { color: mix(c, '#000000', i % 2 ? 0.28 : 0.06), bone: 'head', seg: 7 }) }
    // Grey hair at the temples.
    s.mirror((k) => { for (let i = 0; i < 9; i++) s.loft([{ at: [k * (0.046 + i * 0.0032), 0.612 - i * 0.0012, 0.086 - i * 0.0065], w: 0.003 }, { at: [k * (0.06 + i * 0.0017), 0.592 - i * 0.001, 0.071 - i * 0.0068], w: 0.0036 }, { at: [k * (0.0665 + i * 0.0009), 0.566 - (i % 3) * 0.004, 0.052 - i * 0.0062], w: 0.0008 }], { color: i % 2 ? L.hair : mix(L.hair, '#000000', 0.25), bone: 'head', seg: 6, rough: 0.8 }) })
    s.ball([0.026, 0.022, 0.024], { at: [0, 0.47, -0.1], color: c, bone: 'head', seg: 12 }); s.mirror((k) => s.loft([{ at: [0, 0.47, -0.1], w: 0.014 }, { at: [k * 0.03, 0.41, -0.12], w: 0.022, d: 0.008 }, { at: [k * 0.05, 0.34, -0.115], w: 0.012, d: 0.004 }], { color: c, bone: 'head', seg: 9 }))
    // A shawl over the shoulders.
    s.loft([{ at: [0, 0.2, 0.006], w: 0.215 * (L.build ?? 1), d: 0.158 }, { at: [0, 0.29, 0.002], w: 0.2 * (L.build ?? 1), d: 0.142 }, { at: [0, 0.35, -0.006], w: 0.11, d: 0.098 }, { at: [0, 0.372, -0.012], w: 0.075, d: 0.07 }], { color: mix(c, L.coat, 0.6), bone: 'chest', seg: 26 })
  },
  brim(s, L, c) {
    s.lathe([[0.066, -0.004], [0.135, 0.0], [0.172, 0.012], [0.176, 0.018], [0.135, 0.01], [0.083, 0.013], [0.08, 0.05], [0.074, 0.088], [0.05, 0.1], [0, 0.092]], { at: [0, 0.618, 0.008], rot: [0.1, 0, -0.05], scale: [0.98, 1, 1.05], color: c, bone: 'head', seg: 34 })
    s.lathe([[0.084, 0.012], [0.0835, 0.03]], { at: [0, 0.618, 0.008], rot: [0.1, 0, -0.05], scale: [1, 1, 1.07], color: '#4a2f22', bone: 'head', seg: 30 })
  },
  high(s, L, c) {
    s.lathe([[0.07, 0], [0.108, 0.002], [0.126, 0.01], [0.127, 0.015], [0.1, 0.01], [0.079, 0.014], [0.077, 0.08], [0.081, 0.145], [0.076, 0.152], [0, 0.15]], { at: [0, 0.622, 0.006], rot: [0.03, 0, 0], scale: [0.96, 1, 1.08], color: c, bone: 'head', seg: 32, rough: 0.6 })
    s.lathe([[0.081, 0.014], [0.08, 0.036]], { at: [0, 0.622, 0.006], rot: [0.03, 0, 0], scale: [0.97, 1, 1.09], color: '#5a1f28', bone: 'head', seg: 28 })
    for (let i = 0; i < 5; i++) s.loft([{ at: [-0.03 + i * 0.002, 0.358 - i * 0.026, 0.066 + i * 0.0145], w: 0.007, d: 0.005 }, { at: [0, 0.346 - i * 0.026, 0.084 + i * 0.0145], w: 0.015, d: 0.007 }, { at: [0.03 - i * 0.002, 0.358 - i * 0.026, 0.066 + i * 0.0145], w: 0.006, d: 0.004 }], { color: '#d2c7b0', bone: 'chest', seg: 8 })
  },
  hood(s, L, c) {
    // An open shell: rings from the edge of the opening to the tip at the back, seen from both sides.
    const rings = [[0.083, 0.118, 0.548, 0.112, 0.034], [0.094, 0.128, 0.55, 0.09, 0.03], [0.102, 0.138, 0.552, 0.02, 0.012], [0.1, 0.136, 0.548, -0.05, 0], [0.074, 0.1, 0.535, -0.105, 0], [0.03, 0.04, 0.515, -0.14, 0], [0.002, 0.002, 0.505, -0.15, 0]], n = 40, pos = [], idx = []
    for (const [w, h, y, z, lean] of rings) for (let i = 0; i <= n; i++) { const a = (i / n) * TAU, up = Math.cos(a), fold = 1 + Math.sin(a * 9) * 0.012 * (z < 0.05 ? 1 : 0); pos.push(Math.sin(a) * w * fold * (1 - 0.16 * Math.max(0, up) ** 2), y + up * h * fold, z + up * lean) }
    for (let r = 0; r < rings.length - 1; r++) for (let i = 0; i < n; i++) { const p = r * (n + 1) + i; idx.push(p, p + 1, p + n + 1, p + 1, p + n + 2, p + n + 1) }
    for (const side of [0, 1]) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(side ? pos.map((v, i) => (i % 3 === 0 ? v * 0.97 : v)) : pos, 3)); g.setIndex(side ? idx : [...idx].reverse()); g.computeVertexNormals(); s.geometry(g, { color: side ? mix(c, '#000000', 0.5) : c, bone: 'head', rough: 0.95 }); g.dispose() }
    const edge = []; for (let i = 0; i <= 30; i++) { const a = (i / 30) * TAU, up = Math.cos(a); edge.push({ at: [Math.sin(a) * 0.084 * (1 - 0.16 * Math.max(0, up) ** 2), 0.548 + up * 0.119, 0.112 + up * 0.034], w: 0.0055 }) }
    s.loft(edge, { color: mix(c, '#ffffff', 0.1), bone: 'head', seg: 8 })
    s.loft([{ at: [0, 0.2, 0], w: 0.222 * (L.build ?? 1), d: 0.148 }, { at: [0, 0.31, -0.012], w: 0.2 * (L.build ?? 1), d: 0.13 }, { at: [0, 0.375, -0.012], w: 0.12, d: 0.1 }, { at: [0, 0.415, -0.01], w: 0.098, d: 0.092 }, { at: [0, 0.44, -0.01], w: 0.09, d: 0.088 }], { color: c, bone: 'chest', seg: 30 })
  },
}

/** Leans in, looks about, reaches out to play a card (attack) and flinches (flash). D is how far
 * someone who lost has slumped, 0 to 1. */
function pose(r, D) {
  const t = r.t * Math.sqrt(SCALE), at = r.at, up = Math.max(0, at), wind = Math.max(0, -at) / 0.6, h = r.hurt, b = Math.sin(t * 1.3 + r.seed)
  r.shift('body', 0, 0, 0).rot('body', 0.05 + up * 0.1 + D * 0.05, 0, Math.sin(t * 0.31 + r.seed) * 0.015).rot('chest', b * 0.012 - h * 0.09 + D * 0.08)
  const look = Math.sin(t * 0.37 + r.seed) * Math.sin(t * 0.13 + r.seed)
  r.shift('neck', 0, -0.036, 0).rot('neck', 0.1 + b * 0.008 + D * 0.1, look * 0.14).rot('head', 0.1 + Math.max(0, Math.sin(t * 0.21 + r.seed)) * 0.13 - h * 0.12 + D * 0.14 - wind * 0.08, look * 0.2, Math.sin(t * 0.29 + r.seed) * 0.05)
  r.rot('al', 0, 0, 0).rot('al2', 0, Math.sin(t * 0.4 + r.seed) * 0.02).rot('al3', 0, 0)
  r.rot('ar', -wind * 0.18 - up * 0.42, 0, 0).rot('ar2', -wind * 0.12 + up * 0.34, up * 0.25).rot('ar3', wind * 0.2, 0).rot('al3', Math.max(0, Math.sin(t * 2.2)) * clamp(Math.sin(t * 0.19 + r.seed) * 4 - 3) * 0.12, 0)
}

/** Rough parts look woven and worn, skin gets a little uneven. */
function weave(m) {
  const base = m.onBeforeCompile
  m.onBeforeCompile = (s, r) => {
    base(s, r)
    s.vertexShader = s.vertexShader.replace('void main() {', 'varying vec3 vRest;\nvoid main() {\n vRest = position;')
    s.fragmentShader = s.fragmentShader.replace('void main() {', 'varying vec3 vRest;\nfloat rh(vec3 p){ p = fract(p * .3183 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }\nfloat rn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f); return mix(mix(mix(rh(i), rh(i + vec3(1,0,0)), f.x), mix(rh(i + vec3(0,1,0)), rh(i + vec3(1,1,0)), f.x), f.y), mix(mix(rh(i + vec3(0,0,1)), rh(i + vec3(1,0,1)), f.x), mix(rh(i + vec3(0,1,1)), rh(i + vec3(1,1,1)), f.x), f.y), f.z); }\nvoid main() {')
      .replace('float roughnessFactor = vMat.x;', `float cloth = step(.8, vMat.x), around = atan(vRest.x, vRest.z + .06) * .16, zig = abs(fract(around * 46.) - .5) * 2.;
        float twill = sin((vRest.y * 1. + zig * .0075) * 900.), wear = rn(vRest * 26.) * .6 + rn(vRest * 90.) * .4;
        diffuseColor.rgb *= mix(.93 + .14 * rn(vRest * 420.), (.86 + .13 * twill) * (.74 + .5 * wear), cloth);
        float roughnessFactor = clamp(vMat.x + (wear - .5) * .16, .05, 1.);`)
  }
  m.customProgramCacheKey = () => 'patron-cloth'
}

/** Someone from ladder.js, sitting behind the far edge of the table. mood.lost lets the head sink. */
export function makePatron(rival) {
  const kind = `patron-${rival.id}`, mood = { lost: false, k: 0 }
  defineCreature(kind, { colors: { main: '#777', trim: '#999', dark: '#222', glow: '#fff' }, radius: 0.3, height: 0.7, gait: [0, 0], reach: 0.8, fine: 1, draw: draw(rival.look), pose: (r) => { mood.k += ((mood.lost ? 1 : 0) - mood.k) * (1 - Math.exp(-2.2 * r.dt)); pose(r, mood.k) } })
  const p = creature({ kind, size: SCALE })
  p.object.position.set(0, 0, -8)
  p.mesh.castShadow = false
  weave(p.material)
  return Object.assign(p, { mood })
}

// A human head as one smooth surface. SKULL gives width and depth at every height, bumps() adds
// brow, nose, cheekbones, lips and chin, all in metres. `f` holds the differences between people:
//   jaw, nose, brow, hollow   1 is average, bigger is stronger
//   age      0 to 1, lines and bags
//   stubble  0 to 1, a darker jaw

const HIGH = 0.236
/** Height 0 to 1, half width, depth to the front, depth to the back. */
const SKULL = [
  [0, 0.01, 0.052, 0.0], [0.035, 0.028, 0.07, 0.012], [0.09, 0.043, 0.077, 0.03], [0.18, 0.055, 0.078, 0.052], [0.28, 0.062, 0.079, 0.072], [0.4, 0.0665, 0.081, 0.088], [0.5, 0.069, 0.08, 0.097],
  [0.6, 0.071, 0.0845, 0.101], [0.72, 0.0725, 0.084, 0.1], [0.83, 0.068, 0.074, 0.089], [0.92, 0.054, 0.054, 0.066], [0.975, 0.033, 0.03, 0.038], [1, 0.002, 0.002, 0.002],
]
function skull(t, k) {
  let i = 0
  while (i < SKULL.length - 2 && SKULL[i + 1][0] < t) i++
  const at = (j) => SKULL[clamp(j, 0, SKULL.length - 1)], a = at(i), b = at(i + 1), u = clamp((t - a[0]) / (b[0] - a[0])), p = at(i - 1)[k], q = at(i + 2)[k]
  // Catmull-Rom, so there are no edges between the rows.
  return Math.max(0.001, 0.5 * (2 * a[k] + (b[k] - p) * u + (2 * p - 5 * a[k] + 4 * b[k] - q) * u * u + (3 * a[k] - p - 3 * b[k] + q) * u * u * u))
}
const g = (d, s) => Math.exp(-((d / s) ** 2))
const step = (a, b, x) => { const u = clamp((x - a) / (b - a)); return u * u * (3 - 2 * u) }

/** How far the face stands out at x, y. x is the distance from the middle, y the height above the chin. */
function bumps(x, y, f) {
  const ax = Math.abs(x); let d = 0
  d -= 0.0125 * g(ax - 0.03, 0.0165) * g(y - 0.1215, 0.0105)
  d += 0.0075 * f.brow * g(ax - 0.027, 0.021) * g(y - 0.139, 0.0075) + 0.003 * g(ax, 0.012) * g(y - 0.138, 0.01)
  // Nose: rises from the bridge to the tip and falls off sharply below it.
  const up = clamp((0.13 - y) / 0.052), under = step(0.0655, 0.0745, y), ridge = (0.006 + 0.0195 * up ** 1.35 * f.nose) * under * step(0.142, 0.122, y)
  d += ridge * g(ax, 0.0072 + 0.0045 * up) * (1 - step(0.017, 0.022, ax)) + 0.0085 * f.nose * g(ax - 0.0125, 0.0062) * g(y - 0.0765, 0.0062)
  d += 0.0068 * g(ax - 0.046, 0.017) * g(y - 0.0985, 0.0115) - 0.0062 * f.hollow * g(ax - 0.043, 0.014) * g(y - 0.064, 0.017)
  d += 0.0065 * g(ax, 0.025) * g(y - 0.049, 0.019)
  d += 0.0034 * g(ax, 0.017) * g(y - 0.0532, 0.0036) * (1 - 0.35 * g(ax, 0.003)) + 0.0042 * g(ax, 0.0145) * g(y - 0.0418, 0.0044) - 0.005 * g(ax, 0.0195) * g(y - 0.0474, 0.0019) - 0.002 * g(ax - 0.0225, 0.004) * g(y - 0.0465, 0.004)
  d += 0.0075 * f.jaw * g(ax, 0.016) * g(y - 0.015, 0.011) - 0.0036 * g(ax, 0.017) * g(y - 0.031, 0.0055)
  // The line from the nose to the corner of the mouth, bags and lines on the forehead.
  const fold = ax - (0.0165 + (0.074 - y) * 0.42)
  d -= (0.0008 + 0.002 * f.age) * g(fold, 0.0032) * step(0.044, 0.052, y) * step(0.077, 0.07, y)
  d += (0.0008 + 0.0022 * f.age) * g(ax - 0.029, 0.0125) * g(y - 0.1085, 0.0036) - 0.0014 * f.age * g(ax - 0.03, 0.013) * g(y - 0.1025, 0.0022)
  d -= f.age * 0.0011 * (g(y - 0.163, 0.0018) + g(y - 0.1725, 0.0018) + g(y - 0.182, 0.0018)) * g(ax, 0.036)
  return d
}

/** Which of the skin tones belongs to a place on the face, 0 to 1 dark to light, or 'lip'. */
function tone(x, y, front, f) {
  const ax = Math.abs(x)
  if (front > 0 && ax < 0.0215 - Math.abs(y - 0.0475) * 0.9 && y > 0.0375 && y < 0.0562 - Math.max(0, 0.0035 - ax) * 0.5) return 'lip'
  const socket = g(ax - 0.03, 0.019) * g(y - 0.1215, 0.011), jaw = step(0.066, 0.05, y - ax * 0.22) * step(-0.045, -0.01, front)
  return clamp(0.86 - 0.4 * socket - 0.62 * f.stubble * jaw + 0.12 * g(ax, 0.009) * step(0.07, 0.085, y) - 0.1 * step(0.17, 0.2, y))
}

/** Adds the head to a sculpt. at is the point below the chin, in the middle of the neck. A hat hides everything above `top`. */
export function sculptHead(s, at, skin, f, look, top = 1) {
  const rows = 104, cols = 88, pos = [], idx = [], val = [], n = cols + 1
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) {
    // Columns lie closer together in front, where the detail is.
    const v = (c / cols) * 2 - 1, a = Math.PI * Math.sign(v) * (Math.abs(v) * 0.45 + 0.55 * Math.abs(v) ** 2.6), t = r / rows, y = t * HIGH
    const w = skull(t, 1) * (1 + (f.jaw - 1) * 0.55 * g(t - 0.12, 0.16)), sa = Math.sin(a), ca = Math.cos(a), deep = ca >= 0 ? skull(t, 2) : skull(t, 3)
    const x = w * Math.sign(sa) * Math.abs(sa) ** 0.86; let z = deep * Math.sign(ca) * Math.abs(ca) ** 0.92
    if (ca > 0) z += bumps(x, y, f) * step(0, 0.35, ca)
    pos.push(at[0] + x, at[1] + y, at[2] + z); val.push(tone(x, y, z, f))
  }
  const SHADES = 9, parts = {}
  for (let r = 0; r < rows * top; r++) for (let c = 0; c < cols; c++) {
    const p = r * n + c, q = [p, p + 1, p + n, p + n + 1].map((i) => val[i]), lips = q.filter((k) => k === 'lip').length, mean = q.reduce((m, k) => m + (k === 'lip' ? 0.5 : k), 0) / 4
    ;(parts[lips > 1 ? 'lip' : Math.round(mean * SHADES)] ??= []).push(p, p + 1, p + n + 1, p, p + n + 1, p + n)
  }
  for (const list of Object.values(parts)) idx.push(...list)
  const whole = new THREE.BufferGeometry(); whole.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); whole.setIndex(idx); whole.computeVertexNormals()
  // The seam at the back of the head shares its normals.
  const nor = whole.attributes.normal; for (let r = 0; r <= rows; r++) { const a = r * n, b = a + cols, x = nor.getX(a) + nor.getX(b), y = nor.getY(a) + nor.getY(b), z = nor.getZ(a) + nor.getZ(b), l = Math.hypot(x, y, z) || 1; for (const i of [a, b]) nor.setXYZ(i, x / l, y / l, z / l) }
  const dark = mix(skin, '#2a120a', 0.62), light = mix(skin, '#ffd9b0', 0.12)
  for (const [k, list] of Object.entries(parts)) {
    // Only the points this shade uses, with the normals of the whole face, so no edge shows.
    const map = new Map(), P = [], N = [], I = []
    for (const i of list) { if (!map.has(i)) { map.set(i, P.length / 3); P.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); N.push(nor.getX(i), nor.getY(i), nor.getZ(i)) } I.push(map.get(i)) }
    const part = new THREE.BufferGeometry(); part.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); part.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); part.setIndex(I)
    s.geometry(part, { ...look, color: k === 'lip' ? mix(skin, '#7c2f28', 0.42) : mix(dark, light, +k / SHADES), rough: k === 'lip' ? 0.45 : 0.6 }); part.dispose()
  }
  whole.dispose()
}

/** One eye with its lids. */
export function sculptEye(s, at, skin, iris, look, open = 0.5) {
  const r = 0.0118, [x, y, z] = at, lid = mix(skin, '#2a120a', 0.3)
  s.ball(r, { ...look, at, color: '#b3a48e', rough: 0.22, seg: 20 })
  s.ball([0.0056, 0.0056, 0.0024], { ...look, at: [x, y, z + r - 0.0016], color: iris, rough: 0.12, seg: 14 }); s.ball([0.0027, 0.0027, 0.0014], { ...look, at: [x, y, z + r - 0.0002], color: '#050303', rough: 0.08, seg: 10 })
  const cap = (size, tilt, color) => { const c = new THREE.SphereGeometry(r + 0.0012, 26, 12, 0, Math.PI * 2, 0, size); s.geometry(c, { ...look, at, rot: [tilt, 0, 0], color, rough: 0.6 }); c.dispose() }
  cap(1.46 - open * 0.42, 0.04, lid); cap(1.16, Math.PI, lid)
}
