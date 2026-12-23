import { clamp, defineCreature, lerp, mix, smooth } from '@coinop/engine'

// Four-legged figures. Each animal is a short list of numbers, one function draws them all,
// so a new animal is a new entry in BEASTS. Sizes are for an animal about 1 high that looks
// along +Z.
//   y              height of the middle of the body
//   body, neck     rings from back to front: [z, height above y, half width, half height]
//   head           joint [z, height above y], then rings from there: [z, height, half width, half height]
//   legs           [half distance between them, z of the front ones, z of the back ones]
//   leg            half width at hip, knee and ankle, then the size of the foot
//   hoof           true for hooves, otherwise paws
//   tail           rings [z, height above y, half width]
//   eye            [half distance, height, z, size] from the head joint
//   more(s, C, h)  horns, ears and the rest. h is the head joint in model space

const V = (q, z, dy) => [0, q.y + dy, z]
const pair = (s, fn) => s.mirror(fn)

/** Ear as a thin leaf from base to tip. */
function ear(s, h, from, to, w, color, inner) {
  pair(s, (k) => {
    const a = [k * from[0], h[1] + from[1], h[2] + from[2]], b = [k * to[0], h[1] + to[1], h[2] + to[2]], m = a.map((v, i) => lerp(v, b[i], 0.45))
    s.loft([{ at: a, w: w * 0.7, d: w * 0.35 }, { at: m, w, d: w * 0.32 }, { at: b, w: w * 0.12, d: w * 0.1 }], { color, bone: 'head', seg: 10 })
    if (inner) s.loft([{ at: [a[0], a[1], a[2] + w * 0.22], w: w * 0.4, d: w * 0.2 }, { at: [m[0], m[1], m[2] + w * 0.24], w: w * 0.6, d: w * 0.14 }, { at: [b[0], b[1] - w * 0.4, b[2] + w * 0.1], w: w * 0.08 }], { color: inner, bone: 'head', seg: 8 })
  })
}
/** Horn or antler tine through points, thinning toward the end. */
function horn(s, h, points, r, color, rough = 0.4) {
  pair(s, (k) => s.loft(points.map((p, i) => ({ at: [k * p[0], h[1] + p[1], h[2] + p[2]], w: lerp(r, r * 0.12, i / (points.length - 1)) })), { color, bone: 'head', seg: 8, rough }))
}
/** Tufts of hair along the back or neck: a mane, a crest, bristles. */
function ridge(s, points, height, r, color, bone, lean = -0.4) {
  for (const [x, y, z] of points) s.loft([{ at: [x, y - r * 0.4, z], w: r, d: r * 1.5 }, { at: [x, y + height * 0.55, z + height * lean * 0.5], w: r * 0.55, d: r }, { at: [x, y + height, z + height * lean], w: r * 0.08 }], { color, bone, seg: 6 })
}

const BONE = '#d8c8a4'

export const BEASTS = {
  fox: {
    y: 0.5, body: [[-0.44, 0.02, 0.06, 0.07], [-0.36, 0.02, 0.12, 0.13], [-0.12, 0.01, 0.12, 0.125], [0.12, 0, 0.125, 0.15], [0.3, 0.03, 0.11, 0.14], [0.38, 0.08, 0.07, 0.09]],
    neck: [[0.28, 0.06, 0.1, 0.13], [0.4, 0.18, 0.08, 0.1], [0.48, 0.28, 0.075, 0.085]],
    head: [0.46, 0.3], skull: [[-0.02, 0.02, 0.08, 0.08], [0.08, 0.03, 0.095, 0.085], [0.18, 0, 0.055, 0.05], [0.33, -0.035, 0.022, 0.022]],
    legs: [0.085, 0.24, -0.3], leg: [0.055, 0.032, 0.024, 0.032], tail: [[-0.4, 0.04, 0.035], [-0.58, 0.02, 0.085], [-0.8, 0.1, 0.105], [-1.02, 0.28, 0.015]], tailTip: true, eye: [0.055, 0.055, 0.13, 0.016],
    more(s, C, h) { ear(s, h, [0.05, 0.08, 0.02], [0.085, 0.24, 0], 0.05, C.main, C.dark); s.ball(0.02, { at: [0, h[1] - 0.03, h[2] + 0.34], color: C.dark, bone: 'head' }); s.loft([{ at: [0, h[1] - 0.045, h[2] + 0.06], w: 0.06, d: 0.045 }, { at: [0, h[1] - 0.06, h[2] + 0.28], w: 0.02, d: 0.016 }], { color: C.trim, bone: 'head', seg: 10 }) },
  },
  hound: {
    y: 0.62, body: [[-0.44, 0.03, 0.07, 0.08], [-0.36, 0.02, 0.13, 0.14], [-0.12, 0.03, 0.115, 0.115], [0.12, 0, 0.15, 0.19], [0.3, 0.02, 0.15, 0.19], [0.42, 0.08, 0.09, 0.11]],
    neck: [[0.3, 0.08, 0.13, 0.16], [0.44, 0.2, 0.1, 0.12], [0.53, 0.3, 0.09, 0.1]],
    head: [0.52, 0.32], skull: [[-0.03, 0.02, 0.09, 0.09], [0.07, 0.03, 0.11, 0.1], [0.18, 0, 0.075, 0.07], [0.35, -0.03, 0.05, 0.045], [0.4, -0.03, 0.03, 0.03]],
    legs: [0.11, 0.26, -0.3], leg: [0.075, 0.042, 0.032, 0.045], tail: [[-0.42, 0.06, 0.035], [-0.6, 0.02, 0.03], [-0.8, 0.12, 0.012]], eye: [0.068, 0.055, 0.13, 0.02],
    more(s, C, h) { ear(s, h, [0.075, 0.09, 0], [0.12, 0.2, -0.05], 0.045, C.dark); ridge(s, Array.from({ length: 8 }, (_, i) => [0, h[1] + 0.02 - i * 0.045, h[2] - 0.05 - i * 0.075]), 0.06, 0.022, C.glow, 'chest', -1.1); s.loft([{ at: [0, h[1] - 0.06, h[2] + 0.06], w: 0.075, d: 0.04 }, { at: [0, h[1] - 0.09, h[2] + 0.34], w: 0.035, d: 0.018 }], { color: C.dark, bone: 'jaw', seg: 10 }) }, jaw: [0.05, -0.04],
  },
  wolf: {
    y: 0.66, body: [[-0.5, 0.02, 0.07, 0.08], [-0.42, 0.02, 0.14, 0.15], [-0.14, 0.01, 0.135, 0.15], [0.12, 0.01, 0.17, 0.21], [0.32, 0.05, 0.17, 0.22], [0.46, 0.12, 0.11, 0.14]],
    neck: [[0.3, 0.1, 0.17, 0.21], [0.48, 0.18, 0.15, 0.17], [0.6, 0.25, 0.11, 0.125]],
    head: [0.58, 0.26], skull: [[-0.02, 0.02, 0.1, 0.1], [0.08, 0.03, 0.12, 0.1], [0.19, -0.01, 0.07, 0.065], [0.38, -0.045, 0.036, 0.035]],
    legs: [0.12, 0.28, -0.36], leg: [0.085, 0.046, 0.034, 0.05], tail: [[-0.46, 0.03, 0.04], [-0.62, -0.06, 0.07], [-0.8, -0.2, 0.07], [-0.92, -0.32, 0.015]], eye: [0.066, 0.05, 0.15, 0.018],
    more(s, C, h) { ear(s, h, [0.065, 0.09, 0], [0.09, 0.23, -0.02], 0.045, C.main, C.dark); ridge(s, Array.from({ length: 11 }, (_, i) => [((i % 3) - 1) * 0.06, h[1] - 0.02 + (i % 3 === 1 ? 0.03 : 0) - i * 0.012, h[2] - 0.08 - i * 0.05]), 0.05, 0.055, C.trim, 'chest', -1.3); s.loft([{ at: [0, h[1] - 0.06, h[2] + 0.06], w: 0.075, d: 0.05 }, { at: [0, h[1] - 0.09, h[2] + 0.33], w: 0.026, d: 0.018 }], { color: C.trim, bone: 'jaw', seg: 10 }); s.ball(0.024, { at: [0, h[1] - 0.04, h[2] + 0.39], color: C.dark, bone: 'head' }) }, jaw: [0.05, -0.05],
  },
  cat: {
    y: 0.44, body: [[-0.36, 0.04, 0.05, 0.06], [-0.3, 0.03, 0.095, 0.105], [-0.08, 0, 0.09, 0.095], [0.12, -0.01, 0.095, 0.11], [0.24, 0.01, 0.085, 0.1], [0.32, 0.05, 0.05, 0.06]],
    neck: [[0.24, 0.05, 0.075, 0.09], [0.33, 0.13, 0.06, 0.07], [0.39, 0.2, 0.06, 0.06]],
    head: [0.38, 0.22], skull: [[-0.03, 0.02, 0.07, 0.07], [0.05, 0.025, 0.09, 0.08], [0.12, 0, 0.06, 0.055], [0.17, -0.015, 0.03, 0.03]],
    legs: [0.07, 0.2, -0.26], leg: [0.048, 0.028, 0.021, 0.03], tail: [[-0.34, 0.06, 0.022], [-0.46, 0.18, 0.02], [-0.5, 0.36, 0.02], [-0.42, 0.52, 0.018], [-0.36, 0.54, 0.008]], eye: [0.042, 0.03, 0.115, 0.017],
    more(s, C, h) { ear(s, h, [0.05, 0.07, 0.02], [0.075, 0.17, 0], 0.038, C.main, C.dark); s.mirror((k) => { for (let i = 0; i < 3; i++) s.loft([{ at: [k * 0.03, h[1] - 0.015, h[2] + 0.15], w: 0.003 }, { at: [k * 0.14, h[1] - 0.01 + (i - 1) * 0.03, h[2] + 0.13], w: 0.001 }], { color: C.trim, bone: 'head', seg: 6 }) }) },
  },
  rat: {
    y: 0.26, body: [[-0.32, 0.02, 0.06, 0.07], [-0.22, 0.05, 0.13, 0.15], [0, 0.04, 0.13, 0.15], [0.18, 0, 0.1, 0.11], [0.28, 0.01, 0.07, 0.08]],
    neck: [[0.2, 0.01, 0.09, 0.1], [0.3, 0.02, 0.07, 0.08]],
    head: [0.29, 0.03], skull: [[-0.04, 0, 0.065, 0.07], [0.06, 0, 0.065, 0.062], [0.16, -0.02, 0.036, 0.034], [0.25, -0.03, 0.013, 0.013]],
    legs: [0.09, 0.14, -0.18], leg: [0.05, 0.024, 0.015, 0.026], tail: [[-0.3, 0, 0.022], [-0.48, -0.17, 0.017], [-0.7, -0.22, 0.012], [-0.92, -0.14, 0.004]], tailColor: '#8a6a5c', eye: [0.04, 0.022, 0.1, 0.014],
    more(s, C, h) { pair(s, (k) => s.ball([0.045, 0.05, 0.012], { at: [k * 0.06, h[1] + 0.07, h[2] + 0.01], rot: [-0.2, k * 0.5, 0], color: '#8a6a5c', bone: 'head', seg: 12 })); s.ball(0.014, { at: [0, h[1] - 0.03, h[2] + 0.26], color: '#8a6a5c', bone: 'head' }) },
  },
  hare: {
    y: 0.34, body: [[-0.28, 0.02, 0.06, 0.07], [-0.2, 0.07, 0.13, 0.16], [0, 0.05, 0.12, 0.14], [0.14, 0, 0.1, 0.12], [0.22, 0.03, 0.06, 0.08]],
    neck: [[0.14, 0.05, 0.075, 0.09], [0.2, 0.15, 0.058, 0.065], [0.24, 0.22, 0.055, 0.06]],
    head: [0.24, 0.24], skull: [[-0.05, 0.01, 0.055, 0.06], [0.03, 0.02, 0.066, 0.065], [0.11, -0.01, 0.045, 0.045], [0.16, -0.02, 0.022, 0.024]],
    legs: [0.075, 0.12, -0.16], leg: [0.05, 0.026, 0.02, 0.03], tail: [[-0.27, 0.05, 0.03], [-0.33, 0.08, 0.05], [-0.38, 0.1, 0.01]], eye: [0.05, 0.028, 0.06, 0.014],
    more(s, C, h) { ear(s, h, [0.025, 0.06, -0.03], [0.055, 0.36, -0.13], 0.034, C.main, C.dark); pair(s, (k) => s.ball([0.055, 0.1, 0.12], { at: [k * 0.1, 0.33, -0.16], color: C.main, bone: 'body' })) },
  },
  boar: {
    y: 0.5, body: [[-0.46, 0.02, 0.09, 0.1], [-0.36, 0.02, 0.17, 0.18], [-0.1, 0.03, 0.19, 0.22], [0.14, 0.08, 0.19, 0.26], [0.3, 0.06, 0.16, 0.22], [0.4, 0.02, 0.11, 0.15]],
    neck: [[0.26, 0.05, 0.16, 0.21], [0.42, 0.01, 0.13, 0.16], [0.5, -0.01, 0.11, 0.13]],
    head: [0.46, 0], skull: [[-0.04, 0.02, 0.11, 0.13], [0.08, 0.01, 0.105, 0.115], [0.22, -0.05, 0.065, 0.065], [0.36, -0.1, 0.045, 0.045], [0.38, -0.105, 0.046, 0.046]],
    legs: [0.12, 0.22, -0.3], leg: [0.08, 0.042, 0.028, 0.035], hoof: true, tail: [[-0.45, 0.06, 0.018], [-0.54, 0, 0.012], [-0.56, -0.08, 0.018]], eye: [0.075, 0.035, 0.12, 0.014],
    more(s, C, h) {
      ear(s, h, [0.08, 0.1, -0.02], [0.12, 0.2, -0.04], 0.045, C.dark)
      horn(s, h, [[0.045, -0.1, 0.26], [0.085, -0.09, 0.3], [0.1, -0.02, 0.32], [0.09, 0.05, 0.3]], 0.018, BONE)
      ridge(s, Array.from({ length: 13 }, (_, i) => [((i % 3) - 1) * 0.03, 0.5 + lerp(0.16, 0.24, Math.sin((i / 12) * Math.PI)) + 0.06 * (1 - i / 12), 0.38 - i * 0.055]), 0.13, 0.026, C.dark, 'chest', -0.7)
    },
  },
  bull: {
    y: 0.72, body: [[-0.56, 0.05, 0.1, 0.12], [-0.46, 0.04, 0.19, 0.2], [-0.16, 0, 0.2, 0.23], [0.14, 0.04, 0.22, 0.28], [0.34, 0.08, 0.2, 0.27], [0.48, 0.06, 0.13, 0.18]],
    neck: [[0.32, 0.12, 0.18, 0.24], [0.5, 0.12, 0.15, 0.2], [0.62, 0.1, 0.125, 0.15]],
    head: [0.58, 0.1], skull: [[-0.03, 0.03, 0.12, 0.12], [0.08, 0.02, 0.125, 0.115], [0.22, -0.07, 0.085, 0.08], [0.36, -0.15, 0.07, 0.062], [0.39, -0.155, 0.055, 0.05]],
    legs: [0.15, 0.3, -0.4], leg: [0.1, 0.055, 0.04, 0.05], hoof: true, tail: [[-0.54, 0.12, 0.022], [-0.64, -0.08, 0.018], [-0.66, -0.36, 0.016], [-0.65, -0.48, 0.05], [-0.65, -0.58, 0.01]], eye: [0.1, 0.03, 0.12, 0.018],
    more(s, C, h) { ear(s, h, [0.12, 0.06, 0], [0.24, 0.03, -0.05], 0.04, C.main); horn(s, h, [[0.1, 0.11, 0.02], [0.22, 0.13, 0.03], [0.31, 0.2, 0.06], [0.33, 0.34, 0.1]], 0.042, BONE); s.torus(0.036, 0.009, { at: [0, h[1] - 0.21, h[2] + 0.4], rot: [1.3, 0, 0], color: '#c79a4a', metal: 0.9, rough: 0.3, bone: 'head' }) },
  },
  bison: {
    y: 0.74, body: [[-0.6, 0, 0.09, 0.11], [-0.5, 0, 0.17, 0.19], [-0.2, 0.03, 0.21, 0.25], [0.12, 0.14, 0.25, 0.36], [0.3, 0.12, 0.23, 0.36], [0.46, 0.03, 0.17, 0.24]],
    neck: [[0.3, 0.06, 0.23, 0.32], [0.5, -0.03, 0.19, 0.25], [0.6, -0.08, 0.15, 0.19]],
    head: [0.56, -0.08], skull: [[-0.04, 0.04, 0.16, 0.17], [0.1, 0.02, 0.15, 0.15], [0.24, -0.1, 0.095, 0.095], [0.36, -0.17, 0.075, 0.065]],
    legs: [0.16, 0.26, -0.42], leg: [0.11, 0.052, 0.038, 0.05], hoof: true, tail: [[-0.58, 0.06, 0.022], [-0.66, -0.14, 0.018], [-0.66, -0.3, 0.045], [-0.66, -0.42, 0.01]], eye: [0.125, 0.02, 0.13, 0.017],
    more(s, C, h) {
      horn(s, h, [[0.13, 0.13, 0.02], [0.23, 0.15, 0.02], [0.27, 0.23, 0.04], [0.24, 0.32, 0.06]], 0.042, '#4a4034')
      for (let i = 0; i < 26; i++) { const a = i * 2.4, k = i / 26, z = 0.12 + k * 0.42, x = Math.sin(a) * lerp(0.2, 0.12, k); s.loft([{ at: [x, h[1] + lerp(0.36, 0.12, k) * Math.cos(a * 0.5) ** 2, z], w: 0.075 }, { at: [x * 1.15, h[1] - 0.12 - k * 0.1, z + 0.05], w: 0.055 }, { at: [x * 1.05, h[1] - 0.3 - k * 0.04, z + 0.06], w: 0.008 }], { color: i % 2 ? C.dark : C.trim, bone: 'chest', seg: 7 }) }
      s.loft([{ at: [0, h[1] - 0.16, h[2] + 0.18], w: 0.07 }, { at: [0, h[1] - 0.34, h[2] + 0.16], w: 0.05 }, { at: [0, h[1] - 0.44, h[2] + 0.12], w: 0.008 }], { color: C.dark, bone: 'head', seg: 8 })
    },
  },
  ram: {
    y: 0.6, body: [[-0.42, 0.04, 0.1, 0.11], [-0.34, 0.04, 0.18, 0.19], [-0.08, 0.02, 0.2, 0.22], [0.16, 0.03, 0.19, 0.21], [0.3, 0.06, 0.13, 0.16]],
    neck: [[0.22, 0.1, 0.13, 0.16], [0.34, 0.2, 0.1, 0.12], [0.42, 0.28, 0.085, 0.09]],
    head: [0.4, 0.3], skull: [[-0.03, 0.03, 0.08, 0.08], [0.06, 0.02, 0.085, 0.085], [0.17, -0.06, 0.06, 0.06], [0.28, -0.13, 0.04, 0.036]],
    legs: [0.11, 0.18, -0.28], leg: [0.075, 0.038, 0.027, 0.036], hoof: true, tail: [[-0.4, 0.06, 0.03], [-0.48, 0, 0.035], [-0.5, -0.08, 0.01]], eye: [0.068, 0.02, 0.09, 0.013], legTrim: true,
    more(s, C, h) {
      horn(s, h, Array.from({ length: 13 }, (_, i) => { const a = 0.6 + i * 0.52, r = lerp(0.15, 0.1, i / 12); return [0.075 + i * 0.012, 0.03 + Math.sin(a) * r, -0.07 - Math.cos(a) * r] }), 0.052, C.dark, 0.6)
      for (let i = 0; i < 44; i++) { const a = i * 2.39996, k = (i + 0.5) / 44, z = lerp(-0.4, 0.26, k), r = 0.17 + Math.sin(k * 3.1) * 0.04; if (Math.sin(a) > -0.75) s.ball(0.062, { at: [Math.cos(a) * r, 0.64 + Math.sin(a) * r * 1.02, z], color: i % 3 ? C.main : mix(C.main, C.trim, 0.4), bone: z > 0.1 ? 'chest' : 'body', seg: 9 }) }
    },
  },
  stag: {
    y: 0.74, body: [[-0.44, 0.06, 0.07, 0.08], [-0.36, 0.05, 0.13, 0.14], [-0.1, 0.02, 0.13, 0.145], [0.14, 0.02, 0.14, 0.18], [0.28, 0.06, 0.115, 0.155], [0.36, 0.12, 0.08, 0.11]],
    neck: [[0.26, 0.1, 0.1, 0.14], [0.36, 0.28, 0.075, 0.1], [0.42, 0.44, 0.06, 0.075]],
    head: [0.42, 0.48], skull: [[-0.04, 0.01, 0.06, 0.06], [0.05, 0.02, 0.072, 0.066], [0.16, -0.03, 0.046, 0.044], [0.27, -0.07, 0.03, 0.028]],
    legs: [0.095, 0.24, -0.3], leg: [0.062, 0.03, 0.02, 0.032], hoof: true, tail: [[-0.43, 0.09, 0.03], [-0.5, 0.04, 0.032], [-0.52, -0.04, 0.008]], eye: [0.056, 0.022, 0.08, 0.014],
    more(s, C, h) {
      ear(s, h, [0.06, 0.05, -0.02], [0.17, 0.08, -0.05], 0.032, C.main)
      const beam = [[0.04, 0.07, 0], [0.12, 0.2, -0.08], [0.25, 0.34, -0.1], [0.3, 0.52, -0.02], [0.25, 0.68, 0.06]]
      horn(s, h, beam, 0.024, BONE)
      for (const [i, to] of [[1, [0.1, 0.26, 0.12]], [2, [0.33, 0.44, 0.1]], [3, [0.42, 0.62, -0.08]], [3, [0.36, 0.68, 0.12]]]) horn(s, h, [beam[i], beam[i].map((v, k) => lerp(v, to[k], 0.55)), to], 0.015, BONE)
      for (let i = 0; i < 7; i++) pair(s, (k) => s.ball([0.03, 0.012, 0.045], { at: [k * (0.12 + i * 0.03), h[1] + 0.2 + i * 0.06, h[2] - 0.08 + (i % 3) * 0.03], rot: [i, i * 2, 0], color: C.trim, bone: 'head', seg: 8 }))
    },
  },
  horse: {
    y: 0.86, body: [[-0.54, 0.05, 0.09, 0.11], [-0.44, 0.05, 0.17, 0.18], [-0.14, 0, 0.165, 0.19], [0.14, 0, 0.17, 0.21], [0.32, 0.04, 0.15, 0.2], [0.44, 0.1, 0.1, 0.14]],
    neck: [[0.3, 0.12, 0.13, 0.2], [0.46, 0.32, 0.09, 0.15], [0.58, 0.5, 0.07, 0.1]],
    head: [0.56, 0.52], skull: [[-0.05, 0.02, 0.065, 0.085], [0.04, 0, 0.08, 0.095], [0.18, -0.1, 0.055, 0.06], [0.34, -0.22, 0.045, 0.045], [0.38, -0.245, 0.035, 0.035]],
    legs: [0.12, 0.3, -0.38], leg: [0.085, 0.042, 0.028, 0.042], hoof: true, tail: [[-0.53, 0.12, 0.03], [-0.68, 0.02, 0.06], [-0.76, -0.3, 0.06], [-0.74, -0.56, 0.01]], eye: [0.066, 0.02, 0.07, 0.016],
    more(s, C, h) { ear(s, h, [0.035, 0.09, -0.03], [0.05, 0.2, -0.02], 0.026, C.main); ridge(s, Array.from({ length: 12 }, (_, i) => [(i % 2 ? 1 : -1) * 0.012, h[1] + 0.08 - i * 0.042, h[2] - 0.07 - i * 0.027]), 0.12, 0.035, C.trim, 'neck', -1.3) },
  },
  bear: {
    y: 0.62, body: [[-0.52, 0, 0.12, 0.13], [-0.42, 0.02, 0.22, 0.23], [-0.12, 0.02, 0.24, 0.26], [0.16, 0.06, 0.23, 0.27], [0.32, 0.08, 0.2, 0.24], [0.44, 0.08, 0.14, 0.17]],
    neck: [[0.28, 0.1, 0.19, 0.22], [0.46, 0.12, 0.15, 0.17], [0.56, 0.12, 0.13, 0.14]],
    head: [0.52, 0.13], skull: [[-0.02, 0.03, 0.13, 0.13], [0.09, 0.03, 0.14, 0.125], [0.18, -0.015, 0.085, 0.08], [0.32, -0.05, 0.055, 0.055], [0.35, -0.05, 0.04, 0.04]],
    legs: [0.17, 0.26, -0.34], leg: [0.12, 0.08, 0.062, 0.075], claws: 0.05, tail: [[-0.51, 0.04, 0.04], [-0.57, 0.02, 0.03]], eye: [0.066, 0.055, 0.17, 0.014],
    more(s, C, h) {
      pair(s, (k) => s.ball([0.045, 0.045, 0.02], { at: [k * 0.105, h[1] + 0.145, h[2] + 0.02], color: C.dark, bone: 'head', seg: 12 }))
      s.ball([0.03, 0.022, 0.02], { at: [0, h[1] - 0.03, h[2] + 0.36], color: C.dark, bone: 'head' })
      s.loft([{ at: [0, h[1] - 0.07, h[2] + 0.06], w: 0.09, d: 0.05 }, { at: [0, h[1] - 0.105, h[2] + 0.3], w: 0.04, d: 0.02 }], { color: C.dark, bone: 'jaw', seg: 10 })
      // Strands of the winter coat, lying flat from the shoulders to the hips.
      for (let i = 0; i < 54; i++) { const k = i / 53, z = lerp(0.42, -0.4, k), a = (((i * 0.618) % 1) - 0.5) * 2.5, w = 0.225, d = lerp(0.245, 0.225, k), y = 0.62 + lerp(0.08, 0.02, k); s.loft([{ at: [Math.sin(a) * w * 0.98, y + Math.cos(a) * d * 0.98, z], w: 0.02, d: 0.012 }, { at: [Math.sin(a) * w * 1.05, y + Math.cos(a) * d * 1.05, z - 0.07], w: 0.022, d: 0.012 }, { at: [Math.sin(a) * w * 1.05, y + Math.cos(a) * d * 1.05, z - 0.16], w: 0.003 }], { color: mix(C.main, i % 3 ? C.dark : C.trim, 0.22), bone: z > 0.1 ? 'chest' : 'body', seg: 6 }) }
    }, jaw: [0.06, -0.06],
  },
}

function draw(q) {
  return (s, C) => {
    s.paint({ rough: 0.5, metal: 0.18, shade: 0.2 })
    const h = [0, q.y + q.head[1], q.head[0]], [lx, zf, zb] = q.legs, mid = (zf + zb) / 2
    s.joint('body', [0, q.y, 0], null).joint('chest', [0, q.y, zf * 0.4]).joint('neck', V(q, q.neck[0][0], q.neck[0][1]), 'chest').joint('head', h, 'neck')
    if (q.jaw) s.joint('jaw', [0, h[1] + q.jaw[1], h[2] + q.jaw[0]], 'head')
    const t0 = q.tail[0], t1 = q.tail[Math.floor(q.tail.length / 2)]
    s.joint('tail', V(q, t0[0], t0[1])).joint('tail2', V(q, t1[0], t1[1]), 'tail')
    const skin = (z) => { const t = smooth((z - mid) / (zf - mid) + 0.1); return t <= 0 ? 'body' : t >= 1 ? 'chest' : [['body', 1 - t], ['chest', t]] }
    s.loft(q.body.map(([z, dy, w, d]) => ({ at: V(q, z, dy), w, d, n: 2.2, bone: skin(z) })), { color: C.main, seg: 26 })
    s.loft(q.neck.map(([z, dy, w, d], i) => ({ at: V(q, z, dy), w, d, bone: i === 0 ? 'chest' : i === 1 ? [['chest', 0.3], ['neck', 0.7]] : 'head' })), { color: C.main, seg: 20 })
    s.loft(q.skull.map(([z, dy, w, d], i) => ({ at: [0, h[1] + dy, h[2] + z], w, d, n: 2.3, color: i > q.skull.length - 3 ? C.trim : C.main })), { bone: 'head', seg: 20 })
    const n = q.tail.length
    s.loft(q.tail.map(([z, dy, w], i) => ({ at: V(q, z, dy), w, bone: i < n / 2 ? 'tail' : 'tail2', color: q.tailColor ?? (q.tailTip && i > n - 3 ? C.trim : C.main) })), { seg: 12 })
    const [ex, ey, ez, er] = q.eye
    s.mirror((k) => { s.ball([er * 1.7, er * 1.15, er], { at: [k * ex, h[1] + ey, h[2] + ez], rot: [0, k * 0.7, k * 0.35], color: C.dark, rough: 0.2, bone: 'head', seg: 12 }); s.ball([er * 0.85, er * 0.62, er], { at: [k * (ex + er * 0.28), h[1] + ey, h[2] + ez + er * 0.42], rot: [0, k * 0.7, k * 0.35], color: C.glow, glow: 3.4, bone: 'head', seg: 10 }) })
    const [a, b, c, f] = q.leg, coat = q.legTrim ? C.trim : C.main
    for (const back of [false, true]) s.mirror((k) => {
      const id = (back ? 'b' : 'f') + (k > 0 ? 'l' : 'r'), low = `${id}2`, x = k * lx, z = back ? zb : zf, top = q.y - 0.02, p = back ? 'body' : 'chest'
      s.joint(id, [x, top, z], p).joint(low, [x, top * 0.5, back ? z + 0.03 : z - 0.02], id)
      const legs = back
        ? [[x * 0.72, top + 0.05, z - 0.01, a * 1.2, a * 1.9, [[p, 0.7], [id, 0.3]]], [x, top * 0.72, z + 0.04, a * 0.95, a * 1.45, id], [x, top * 0.5, z + 0.03, b * 1.15, b * 1.4, [[id, 0.6], [low, 0.4]]], [x, top * 0.32, z - 0.07, b * 0.78, b * 0.95, low], [x, f * 1.1, z - 0.035, c, c, low]]
        : [[x * 0.76, top + 0.05, z, a * 1.15, a * 1.6, [[p, 0.7], [id, 0.3]]], [x, top * 0.74, z - 0.01, a * 0.86, a * 1.1, id], [x, top * 0.5, z - 0.02, b, b * 1.1, [[id, 0.6], [low, 0.4]]], [x, top * 0.28, z, b * 0.8, b * 0.85, low], [x, f * 1.1, z - 0.005, c, c, low]]
      s.loft(legs.map(([px, py, pz, w, d, bone]) => ({ at: [px, py, pz], w, d, bone })), { color: coat, seg: 14 })
      const fz = back ? z - 0.03 : z
      if (q.hoof) s.loft([{ at: [x, 0.006, fz + f * 0.4], w: f * 1.05, d: f * 1.25, n: 2.5 }, { at: [x, f * 0.8, fz + f * 0.2], w: f * 0.85, d: f }, { at: [x, f * 1.25, fz], w: c * 1.1 }], { color: C.dark, bone: low, seg: 12, rough: 0.35 })
      else {
        s.loft([{ at: [x, f * 0.55, fz - f * 0.5], w: f * 0.6, d: f * 0.5 }, { at: [x, f * 0.55, fz + f * 0.5], w: f * 0.95, d: f * 0.55, n: 2.4 }, { at: [x, f * 0.4, fz + f * 1.4], w: f * 0.7, d: f * 0.36, n: 2.4 }], { color: C.dark, bone: low, seg: 12 })
        for (let i = -1; i <= 1; i++) s.spike([x + i * f * 0.45, f * 0.36, fz + f * 1.4], [x + i * f * 0.5, 0.004, fz + f * 1.4 + (q.claws ?? f * 0.6)], f * 0.16, { color: BONE, bone: low, seg: 6 })
      }
    })
    q.more?.(s, C, h)
  }
}

/** Breathing, a slow look around, a trot when it moves, a lunge when it strikes. */
function pose(q) {
  return (r) => {
    const { m, at, t, hurt, seed } = r, D = r.dead, p = r.phase, up = Math.max(0, at), wind = Math.max(0, -at) / 0.6, breath = Math.sin(t * 1.7 + seed)
    for (const [id, off, back] of [['fl', 0, 0], ['fr', Math.PI, 0], ['bl', Math.PI, 1], ['br', 0, 1]]) {
      const sw = Math.sin(p + off) * 0.55 * m, li = Math.max(0, Math.cos(p + off + 0.4)) * 0.8 * m
      r.rot(id, -sw - (back ? -0.2 : 0.55) * up + (back ? 0.15 : -0.12) * wind + D * (back ? 0.5 : -0.6)).rot(`${id}2`, li * (back ? 1 : -0.6) + (back ? 0 : -0.35 * up) + D * (back ? -0.6 : 0.8))
    }
    r.shift('body', 0, (breath * 0.006 + Math.abs(Math.sin(p)) * 0.05 * m) * q.y - wind * 0.07 * q.y - D * q.y * 0.55, at * 0.16)
    r.rot('body', wind * 0.08 - up * 0.2, 0, D * 1.35).rot('chest', breath * 0.012 - up * 0.1)
    const look = Math.sin(t * 0.55 + seed) * 0.3 * (1 - m) * (1 - clamp(Math.abs(at) * 3))
    r.rot('neck', Math.sin(t * 0.8 + seed) * 0.05 + wind * 0.25 + up * 0.35 - hurt * 0.35 + D * 0.5, look).rot('head', up * 0.2 + hurt * 0.3 + Math.sin(t * 0.43 + seed) * 0.05, look * 0.6, Math.sin(t * 0.37 + seed) * 0.07)
    if (q.jaw) r.rot('jaw', 0.05 + (wind + up * 0.4) * 0.55 + D * 0.3)
    r.rot('tail', 0, Math.sin(t * 1.9 + seed) * 0.2 + Math.sin(p) * 0.2 * m).rot('tail2', 0, Math.sin(t * 1.9 - 0.8 + seed) * 0.3)
  }
}

export function defineBeasts() {
  for (const [name, q] of Object.entries(BEASTS)) defineCreature(`card-${name}`, { colors: { main: '#777', trim: '#999', dark: '#222', glow: '#fff' }, radius: 0.4, height: q.y + Math.max(0.25, q.head[1] + 0.2), gait: [0, 3.2], reach: 1.6, draw: draw(q), pose: pose(q) })
}
