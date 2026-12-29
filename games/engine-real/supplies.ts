import type { Rng, Vec3 } from '../engine/math'
import type { PropOptions } from './cover'
import { dust, type Mason } from './rubble'

// What soldiers leave for each other: an open chest of ammunition and a field
// store, the case a unit is supplied from. Fronts look along +Z.

const OLIVE = '#565840', DARK = '#3d3e30', BRASS = '#9a7c45', STEEL = '#55544e'
const can = (m: Mason, at: Vec3, turn: number) => m.group({ at, rot: [0, turn, 0] }, () => {
  m.box('metal-painted', [0.29, 0.17, 0.15], { at: [0, 0.085, 0], tint: OLIVE, bevel: 0.008 }); m.box('metal-painted', [0.3, 0.022, 0.16], { at: [0, 0.178, 0], tint: DARK, bevel: 0.005 })
  m.fine(() => { m.box('paint', [0.15, 0.035, 0.002], { at: [0, 0.1, 0.076], tint: '#b7a64c', bevel: 0 }); m.tube('metal-bare', [[-0.06, 0.19, 0], [-0.05, 0.215, 0], [0.05, 0.215, 0], [0.06, 0.19, 0]], 0.006, { seg: 5 }); m.box('metal-bare', [0.03, 0.09, 0.012], { at: [0.152, 0.13, 0], bevel: 0 }) })
})
/** Chest with walls, so one looks into it. */
const chest = (m: Mason, w: number, h: number, d: number, tint: string, lid: number) => {
  const t = 0.024
  for (const k of [-1, 1]) { m.box('wood-painted', [w, h, t], { at: [0, h / 2, k * (d / 2 - t / 2)], tint, bevel: 0.004 }); m.box('wood-painted', [t, h, d - t * 2], { at: [k * (w / 2 - t / 2), h / 2, 0], tint, bevel: 0.004 }) }
  m.box('planks', [w - 0.04, 0.02, d - 0.04], { at: [0, 0.03, 0], tint: '#5a4d3c', tone: 0.5, bevel: 0 })
  m.group({ at: [0, h, -d / 2], rot: [-lid, 0, 0] }, () => { m.box('wood-painted', [w, 0.03, d], { at: [0, 0.015, d / 2], tint, bevel: 0.004 }); for (const x of [-0.32, 0.32]) m.box('planks', [0.06, 0.02, d - 0.02], { at: [x * w, -0.008, d / 2], tint: '#6d6048', bevel: 0.003 }) })
  m.fine(() => { for (const x of [-0.42, 0.42]) for (const y of [0.05, h - 0.05]) m.box('metal-rusted', [0.05, 0.05, 0.004], { at: [x * w, y, d / 2 + 0.002], bevel: 0 }); for (const x of [-1, 1]) m.tube('fabric', [[x * (w / 2 + 0.004), h * 0.7, -0.09], [x * (w / 2 + 0.045), h * 0.52, -0.05], [x * (w / 2 + 0.045), h * 0.52, 0.05], [x * (w / 2 + 0.004), h * 0.7, 0.09]], 0.01, { seg: 5, tint: '#8b7c60' }); m.box('paint', [w * 0.34, 0.05, 0.002], { at: [-w * 0.16, h * 0.5, d / 2 + 0.002], tint: '#c0b388', bevel: 0 }); m.box('paint', [w * 0.12, 0.05, 0.002], { at: [w * 0.14, h * 0.5, d / 2 + 0.002], tint: '#c0b388', bevel: 0 }) })
}
/** Loaded magazine that stands in a chest. */
const mag = (m: Mason, at: Vec3, lean: number) => m.group({ at, rot: [0, 0, lean] }, () => { m.box('metal-painted', [0.022, 0.2, 0.062], { at: [0, 0.1, 0], tint: STEEL, bevel: 0.004 }); m.box('metal-bare', [0.012, 0.016, 0.052], { at: [0, 0.205, 0], tint: BRASS, bevel: 0 }) })

/** Open chest full of magazines, a belt over its edge, cans beside it. */
export const ammo = (m: Mason, r: Rng, o: PropOptions) => {
  chest(m, 0.92, 0.36, 0.46, (o.tint as string) ?? OLIVE, 1.92)
  m.fine(() => { for (let i = 0; i < 15; i++) mag(m, [-0.4 + i * 0.038, 0.06, 0.09 + r.range(-0.01, 0.01)], r.range(-0.08, 0.08)) }, true)
  for (const [x, w] of [[-0.29, 0.24], [0, 0.26], [0.29, 0.24]] as const) m.box('canvas', [w, 0.17, 0.17], { at: [x, 0.16, -0.1], rot: [0, r.range(-0.06, 0.06), 0], tint: '#8a7550', bevel: 0.005 })
  m.fine(() => { for (let i = 0; i < 26; i++) { const k = i / 25, x = 0.28 + Math.sin(i * 0.3) * 0.015, y = k < 0.35 ? 0.24 + k * 0.42 : Math.max(0.012, 0.388 - (k - 0.35) * 0.62), z = 0.1 + (k < 0.35 ? k * 0.45 : 0.165 + Math.max(0, k - 0.93) * 0.9); m.tube('metal-bare', [[x - 0.03, y, z], [x + 0.03, y, z]], (t) => 0.0062 - t * 0.0027, { seg: 5, tint: BRASS, caps: true }) } })
  can(m, [0.66, 0, 0.1], 0.35); can(m, [0.68, 0.19, 0.09], 0.12); can(m, [-0.66, 0, -0.05], -0.5)
  dust(m, 0, 0.1, 0.9, 0.6, { alpha: 0.5, seed: r.int(1, 99) }); m.hit({ size: [0.95, 0.42, 0.5], tag: 'wood' }); m.hit({ size: [0.92, 0.79, 0.16], at: [0, 0, -0.31], tag: 'wood' }); m.hit({ size: [0.34, 0.36, 0.2], at: [0.67, 0, 0.1], tag: 'metal' })
}
/** The field store: a long case on crates with a rifle rack in its lid, a radio with a whip aerial and a lamp that is on. */
export const supply = (m: Mason, r: Rng, o: PropOptions) => {
  const tint = (o.tint as string) ?? OLIVE
  for (const x of [-0.42, 0.42]) m.box('planks', [0.68, 0.4, 0.62], { at: [x, 0.2, 0], tint: '#75684f', tone: r.range(0.85, 1), bevel: 0.006 })
  for (const x of [-0.42, 0.42]) for (const y of [0.1, 0.3]) m.box('planks', [0.72, 0.09, 0.66], { at: [x, y, 0], tint: '#81715d', bevel: 0.004 })
  m.group({ at: [0, 0.41, 0] }, () => {
    chest(m, 1.34, 0.32, 0.62, tint, 1.75)
    m.box('canvas', [1.26, 0.1, 0.54], { at: [0, 0.14, 0], tint: '#2f302a', tone: 0.6, bevel: 0.01 })
    m.fine(() => { for (let i = 0; i < 6; i++) mag(m, [-0.56 + i * 0.045, 0.16, 0.12], 0) ; for (const x of [-0.18, -0.06, 0.06]) m.lathe('metal-painted', [[0, 0], [0.034, 0.012], [0.038, 0.06], [0.024, 0.1], [0.012, 0.115], [0, 0.118]], { at: [x, 0.19, 0.12], seg: 12, tint: DARK }); m.box('canvas', [0.36, 0.12, 0.2], { at: [0.4, 0.24, 0.12], rot: [0, 0.1, 0], tint: '#6d6a52', bevel: 0.02 }); m.box('paint', [0.09, 0.09, 0.002], { at: [0.4, 0.302, 0.12], rot: [-Math.PI / 2, 0, 0.1], tint: '#b8b2a0', bevel: 0 }) }, true)
    // Two carbines strapped into the lid.
    m.group({ at: [0, 0.32, -0.31], rot: [-0.18, 0, 0] }, () => m.fine(() => { for (const y of [0.18, 0.42]) { m.box('metal-painted', [0.52, 0.055, 0.035], { at: [0.02, y, 0.045], tint: '#35352f', bevel: 0.008 }); m.tube('metal-bare', [[0.28, y + 0.006, 0.045], [0.56, y + 0.006, 0.045]], 0.0095, { seg: 7, tint: '#3c3c38', caps: true }); m.box('metal-painted', [0.2, 0.075, 0.03], { at: [-0.34, y - 0.012, 0.045], tint: '#3f3f36', bevel: 0.01 }); m.box('metal-painted', [0.04, 0.13, 0.024], { at: [0.02, y - 0.08, 0.045], rot: [0, 0, 0.18], tint: '#33332d', bevel: 0.004 }); for (const x of [-0.2, 0.2]) m.box('fabric', [0.035, 0.12, 0.06], { at: [x, y, 0.036], tint: '#7a6f55', bevel: 0.004 }) } }, true))
  })
  m.group({ at: [0.98, 0, 0.02], rot: [0, -0.3, 0] }, () => {
    m.box('metal-painted', [0.42, 0.3, 0.34], { at: [0, 0.15, 0], tint: DARK, bevel: 0.012 }); m.box('metal-painted', [0.36, 0.2, 0.012], { at: [0, 0.16, 0.172], tint: '#4d4e42', bevel: 0.003 })
    m.fine(() => { for (const x of [-0.12, -0.04, 0.05]) m.lathe('metal-bare', [[0.018, 0], [0.018, 0.018], [0, 0.02]], { at: [x, 0.1, 0.178], rot: [Math.PI / 2, 0, 0], seg: 10, tint: '#23231f' }); m.box('plastic', [0.12, 0.04, 0.004], { at: [-0.07, 0.2, 0.179], tint: '#c7a552', bevel: 0 }) })
    m.tube('metal-bare', [[0.17, 0.3, -0.12], [0.18, 1.3, -0.12], [0.24, 2.2, -0.12]], (t) => 0.007 - t * 0.004, { seg: 5, tint: '#3d3d38' })
  })
  dust(m, 0.2, 0.1, 1.5, 0.8, { alpha: 0.5, seed: r.int(1, 99) }); m.hit({ size: [1.46, 0.75, 0.66], tag: 'wood' }); m.hit({ size: [1.34, 1.33, 0.14], at: [0, 0, -0.38], tag: 'wood' }); m.hit({ size: [0.46, 0.32, 0.38], at: [0.98, 0, 0.02], tag: 'metal' })
}
