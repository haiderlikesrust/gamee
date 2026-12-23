import type { Vec3 } from './math'
import type { RigColors, RigSculpt } from './rig'
import { drawWheel } from './rig'
import { flame, glass, hull, lamps, RED, RUBBER, shade, TAU, VEHICLES, wheels, WHITE, type Marks, type Row } from './vehicles-kit'

// Road, rail and tracked vehicles.

const DARK = '#34363f'
/** Glass house with roof and pillars. rows are the glass, from back to front. */
const cabin = (s: RigSculpt, C: RigColors, rows: Row[], roof: Row[], pillars: [Vec3, Vec3][], r = 0.045) => {
  hull(s, rows, { ...glass, n: 3, seg: 20 }); hull(s, roof, { color: C.main, n: 3, seg: 18 })
  s.mirror((q) => { for (const [a, b] of pillars) s.tube([[q * a[0], a[1], a[2]], [q * b[0], b[1], b[2]]], r, { color: C.main, seg: 7, steps: 1 }) })
}
const bumper = (s: RigSculpt, w: number, y: number, z: number, h = 0.16, d = 0.16, color: string | RigColors['main'] = DARK) => s.box([w, h, d], { at: [0, y, z], color, round: h * 0.42, seg: 2, rough: 0.6 })
const mirrors = (s: RigSculpt, x: number, y: number, z: number, color: RigColors['main'], k = 1) => s.mirror((q) => { s.ball([0.08 * k, 0.085 * k, 0.05 * k], { at: [q * x, y, z], color, seg: 10 }); s.capsule(0.018 * k, 0.12 * k, { at: [q * (x - 0.08 * k), y - 0.04 * k, z], rot: [0, 0, q * 1.1], color: DARK, seg: 6 }) })
const handles = (s: RigSculpt, x: number, y: number, zs: number[]) => s.mirror((q) => { for (const z of zs) s.capsule(0.018, 0.14, { at: [q * x, y, z], rot: [Math.PI / 2, 0, 0], color: DARK, seg: 6 }) })
const seam = (s: RigSculpt, x: number, z: number, lo: number, hi: number, color: RigColors['main']) => s.mirror((q) => s.box([0.012, hi - lo, 0.018], { at: [q * x, (lo + hi) / 2, z], color: shade(color, -0.35), round: 0.004 }))

const wheeler = (s: RigSculpt) => s.joint('body', [0, 0.3, 0], null)

VEHICLES.car = {
  colors: { main: '#f2b23a', trim: '#f6ecd9', dark: DARK, glow: '#ff9a2e' }, roll: 1, rumble: 1,
  draw(s, C): Marks {
    wheeler(s)
    hull(s, [[-1.66, 0.4, 0.72, 0.6], [-1.54, 0.27, 0.88, 0.77], [-1, 0.2, 0.96, 0.84], [0.3, 0.2, 0.94, 0.86], [1.05, 0.22, 0.88, 0.84], [1.5, 0.27, 0.76, 0.77], [1.66, 0.36, 0.62, 0.6]], { color: C.main, seg: 26 })
    cabin(s, C, [[-1.46, 0.88, 0.98, 0.6], [-1.24, 0.88, 1.4, 0.68], [-0.35, 0.88, 1.52, 0.72], [0.3, 0.88, 1.47, 0.7], [0.86, 0.86, 0.95, 0.66]], [[-1.26, 1.36, 1.46, 0.58], [-1, 1.42, 1.56, 0.66], [-0.3, 1.46, 1.62, 0.69], [0.22, 1.43, 1.56, 0.66], [0.4, 1.38, 1.46, 0.58]], [[[0.69, 0.92, 0.84], [0.64, 1.44, 0.34]], [[0.77, 0.9, -0.3], [0.69, 1.5, -0.32]], [[0.72, 0.9, -1.36], [0.63, 1.42, -1.2]]], 0.055)
    lamps(s, 0.56, 0.62, 1.55, [0.15, 0.15, 0.09], WHITE, 1.9, 0.3); lamps(s, 0.62, 0.7, -1.57, [0.1, 0.13, 0.06], RED, 1.6, -0.3)
    bumper(s, 1.42, 0.36, 1.58, 0.17, 0.2, C.trim); bumper(s, 1.42, 0.38, -1.58, 0.17, 0.2, C.trim); s.capsule(0.05, 0.42, { at: [0, 0.6, 1.63], rot: [0, 0, Math.PI / 2], color: DARK, seg: 8 }); for (const z of [1.685, -1.685]) s.box([0.36, 0.11, 0.02], { at: [0, 0.37, z], color: '#fdfaf0', round: 0.008 })
    mirrors(s, 0.95, 0.98, 0.62, C.main); handles(s, 0.862, 0.76, [-0.12, -0.86]); seam(s, 0.862, -0.42, 0.32, 0.9, C.main); seam(s, 0.862, 0.5, 0.32, 0.9, C.main)
    return { seat: [0.32, 0.25, -0.1], exhausts: [[-0.45, 0.28, -1.72]], wheels: wheels(s, C, [{ z: 1.02, r: 0.34, w: 0.26, half: 0.84, steer: 0.5 }, { z: -1.02, r: 0.34, w: 0.26, half: 0.84 }]) }
  },
}

VEHICLES.sports = {
  colors: { main: '#e2473c', trim: '#fff3e0', dark: DARK, glow: '#4fd8ff' }, roll: 0.7, rumble: 1,
  draw(s, C): Marks {
    wheeler(s)
    hull(s, [[-1.98, 0.42, 0.74, 0.74], [-1.86, 0.24, 0.86, 0.9], [-1.2, 0.16, 0.88, 0.96], [-0.3, 0.15, 0.72, 0.9], [0.5, 0.15, 0.7, 0.9], [1.2, 0.16, 0.68, 0.94], [1.75, 0.18, 0.5, 0.86], [2.02, 0.22, 0.36, 0.62]], { color: C.main, seg: 26 })
    hull(s, [[-1.3, 0.76, 0.86, 0.5], [-0.75, 0.68, 1.12, 0.64], [-0.15, 0.62, 1.18, 0.68], [0.35, 0.6, 1.0, 0.64], [0.95, 0.6, 0.7, 0.52]], { ...glass, n: 2.6, seg: 20 }); hull(s, [[-0.85, 1.06, 1.13, 0.5], [-0.5, 1.1, 1.21, 0.57], [-0.1, 1.12, 1.23, 0.57], [0.1, 1.09, 1.16, 0.5]], { color: C.main, n: 3 })
    s.mirror((q) => {
      s.tube([[q * 0.57, 0.68, 0.72], [q * 0.56, 1.13, 0.05]], 0.04, { color: C.main, seg: 7, steps: 1 }); s.tube([[q * 0.56, 1.14, -0.6], [q * 0.62, 0.84, -1.25]], 0.055, { color: C.main, seg: 7, steps: 1 })
      s.loft([{ at: [q * 0.92, 0.52, -0.62], w: 0.05, d: 0.18, n: 2.6 }, { at: [q * 0.95, 0.54, -0.42], w: 0.02, d: 0.1, n: 2.6 }], { color: DARK, seg: 10 }); s.loft([{ at: [q * 0.66, 0.5, 1.72], w: 0.17, d: 0.035, n: 2.6 }, { at: [q * 0.72, 0.58, 1.5], w: 0.12, d: 0.035, n: 2.6 }], { color: WHITE, glow: 2.2, seg: 10 })
      s.box([0.045, 0.26, 0.18], { at: [q * 0.62, 0.98, -1.78], rot: [-0.25, 0, 0], color: DARK, round: 0.018 }); s.cylinder(0.07, 0.07, 0.12, { at: [q * 0.34, 0.36, -1.97], rot: [Math.PI / 2, 0, 0], color: '#c9ced6', metal: 0.6, rough: 0.3, seg: 12 }); flame(s, q > 0 ? 'flame0' : 'flame1', [q * 0.34, 0.36, -2.02], 0.06, 0.5, C.glow)
    })
    // Twin stripes follow the bonnet, roof and tail.
    s.mirror((q) => { for (const p of [[[2, 0.352], [1.75, 0.504], [1.2, 0.684], [0.92, 0.712]], [[0.08, 1.168], [-0.1, 1.236], [-0.5, 1.216], [-0.84, 1.136]], [[-1.28, 0.886], [-1.86, 0.866]]] as [number, number][][]) s.loft(p.map(([z, y]) => ({ at: [q * 0.14, y, z] as Vec3, w: 0.075, d: 0.012, n: 4 })), { color: C.trim, seg: 8 }) })
    s.slab([[-0.86, 1.13, -1.84, 0.17, 0.022], [0, 1.15, -1.86, 0.19, 0.028], [0.86, 1.13, -1.84, 0.17, 0.022]], { color: C.main, seg: 10 }); s.box([1.36, 0.06, 0.06], { at: [0, 0.68, -1.93], color: RED, glow: 1.8, round: 0.025 }); s.box([1.2, 0.12, 0.2], { at: [0, 0.25, 1.88], color: DARK, round: 0.04 }); s.box([1.5, 0.13, 0.2], { at: [0, 0.27, -1.9], color: DARK, round: 0.04 }); mirrors(s, 0.93, 0.83, 0.42, C.main, 0.85)
    return { seat: [0.3, 0.02, -0.2], exhausts: [[0.34, 0.36, -2.05], [-0.34, 0.36, -2.05]], wheels: wheels(s, C, [{ z: 1.25, r: 0.35, w: 0.28, half: 0.935, steer: 0.45 }, { z: -1.22, r: 0.37, w: 0.34, half: 0.955 }]) }
  },
  // Only the boost lights the exhausts.
  pose(m, v) { for (const n of ['flame0', 'flame1']) { const k = Math.max(0.001, v.boost * (0.9 + Math.sin(m.t * 60) * 0.12)); m.scale(n, k, k, k) } },
}

VEHICLES.pickup = {
  colors: { main: '#3f8f9a', trim: '#f3e6cd', dark: DARK, glow: '#ff9a2e' }, roll: 1.3, rumble: 1.2,
  draw(s, C): Marks {
    wheeler(s)
    hull(s, [[-2.2, 0.55, 0.98, 0.84], [-2.1, 0.46, 1.04, 0.9], [0.4, 0.44, 1.04, 0.93], [1.5, 0.46, 1.06, 0.92], [2.02, 0.5, 0.98, 0.86], [2.14, 0.58, 0.88, 0.76]], { color: C.main, seg: 26, n: 4 })
    // Open bed: dark floor and rails.
    s.box([1.5, 0.05, 1.72], { at: [0, 1.04, -1.24], color: '#3b3d45', round: 0.02 }); s.mirror((q) => { s.box([0.14, 0.26, 1.96], { at: [q * 0.84, 1.13, -1.2], color: C.main, round: 0.045 }); s.capsule(0.035, 1.8, { at: [q * 0.84, 1.29, -1.2], rot: [Math.PI / 2, 0, 0], color: C.trim, seg: 8 }) }); s.box([1.7, 0.26, 0.12], { at: [0, 1.13, -2.12], color: C.main, round: 0.045 }); for (let i = 0; i < 5; i++) s.box([0.05, 0.03, 1.6], { at: [-0.56 + i * 0.28, 1.075, -1.24], color: '#55575f', round: 0.01 })
    cabin(s, C, [[-0.34, 0.98, 1.72, 0.74], [-0.2, 0.98, 1.82, 0.78], [0.35, 0.98, 1.84, 0.78], [0.72, 0.98, 1.72, 0.76], [1.1, 0.98, 1.08, 0.74]], [[-0.4, 1.76, 1.86, 0.66], [-0.2, 1.78, 1.94, 0.74], [0.4, 1.78, 1.94, 0.74], [0.72, 1.72, 1.82, 0.68]], [[[0.77, 1, 1.08], [0.72, 1.76, 0.68]], [[0.84, 1, -0.3], [0.74, 1.8, -0.28]]], 0.065); hull(s, [[-0.42, 0.98, 1.3, 0.8], [-0.3, 0.98, 1.3, 0.82]], { color: C.main })
    s.mirror((q) => { s.cylinder(0.095, 0.095, 0.08, { at: [q * 0.36, 2.02, 0.46], rot: [Math.PI / 2, 0, 0], color: DARK, seg: 12 }); s.cylinder(0.075, 0.075, 0.03, { at: [q * 0.36, 2.02, 0.505], rot: [Math.PI / 2, 0, 0], color: WHITE, glow: 2, seg: 12 }) }); s.box([1.1, 0.06, 0.07], { at: [0, 1.95, 0.44], color: DARK, round: 0.025 })
    s.box([1.2, 0.26, 0.08], { at: [0, 0.76, 2.17], color: DARK, round: 0.05 }); for (let i = 0; i < 5; i++) s.box([0.035, 0.2, 0.03], { at: [-0.3 + i * 0.15, 0.76, 2.22], color: '#c9ced6', metal: 0.5, round: 0.01 }); lamps(s, 0.66, 0.8, 2.08, [0.14, 0.13, 0.07], WHITE, 1.9, 0.25); lamps(s, 0.8, 0.86, -2.17, [0.07, 0.14, 0.05], RED, 1.6); bumper(s, 1.84, 0.5, 2.14, 0.22, 0.22, C.trim); bumper(s, 1.8, 0.52, -2.2, 0.2, 0.2, C.trim)
    mirrors(s, 1.02, 1.14, 0.86, C.main, 1.2); handles(s, 0.935, 0.92, [0]); seam(s, 0.935, -0.3, 0.52, 1.02, C.main); seam(s, 0.935, 0.82, 0.52, 1.02, C.main)
    return { seat: [0.36, 0.5, 0.2], exhausts: [[-0.6, 0.4, -2.3]], wheels: wheels(s, C, [{ z: 1.4, r: 0.45, w: 0.32, half: 0.92, steer: 0.5, lugs: 14, arch: DARK }, { z: -1.3, r: 0.45, w: 0.32, half: 0.915, lugs: 14, arch: DARK }]) }
  },
}

VEHICLES.van = {
  colors: { main: '#f1e4cc', trim: '#e2703a', dark: DARK, glow: '#ff9a2e' }, roll: 1.2, rumble: 1,
  draw(s, C): Marks {
    wheeler(s)
    hull(s, [[-2.12, 0.5, 1.9, 0.8], [-2.02, 0.3, 2.08, 0.92], [-1, 0.28, 2.14, 0.96], [0.7, 0.28, 2.12, 0.96], [1.15, 0.28, 1.98, 0.94], [1.62, 0.3, 1.3, 0.92], [1.98, 0.32, 1.02, 0.86], [2.14, 0.42, 0.82, 0.72]], { color: C.main, seg: 26, n: 4.2, flat: true })
    hull(s, [[-2.13, 0.52, 0.98, 0.812, 4.2], [-2.03, 0.3, 1.0, 0.934, 4.2], [-1, 0.28, 1.0, 0.974, 4.2], [1.15, 0.28, 0.98, 0.955, 4.2], [1.64, 0.3, 0.94, 0.934, 4.2], [2, 0.32, 0.86, 0.874, 4.2], [2.155, 0.42, 0.74, 0.735, 4.2]], { color: C.trim, seg: 24, flat: true })
    s.group({ at: [0, 1.6, 1.635], rot: [-0.5, 0, 0] }, () => s.box([1.56, 0.62, 0.12], { color: glass.color, rough: 0.08, round: 0.035, seg: 2 }))
    s.mirror((q) => { s.box([0.05, 0.56, 0.78], { at: [q * 0.95, 1.52, 0.72], color: glass.color, rough: 0.08, round: 0.02 }); s.box([0.05, 0.52, 0.9], { at: [q * 0.955, 1.52, -0.36], color: glass.color, rough: 0.08, round: 0.02 }); s.box([0.05, 0.52, 0.72], { at: [q * 0.95, 1.52, -1.4], color: glass.color, rough: 0.08, round: 0.02 }); s.capsule(0.022, 1.6, { at: [q * 0.985, 1.1, -0.9], rot: [Math.PI / 2, 0, 0], color: DARK, seg: 6 }); s.box([0.6, 0.5, 0.05], { at: [q * 0.38, 1.54, -2.08], color: glass.color, rough: 0.08, round: 0.02 }) })
    lamps(s, 0.62, 0.78, 2.08, [0.17, 0.17, 0.08], WHITE, 1.9, 0.3); lamps(s, 0.8, 1.14, -2.1, [0.06, 0.18, 0.05], RED, 1.6); s.capsule(0.045, 0.6, { at: [0, 0.72, 2.15], rot: [0, 0, Math.PI / 2], color: DARK, seg: 8 }); bumper(s, 1.72, 0.4, 2.08, 0.2, 0.24); bumper(s, 1.76, 0.4, -2.08, 0.2, 0.2)
    mirrors(s, 1.08, 1.34, 1.22, C.main, 1.2); handles(s, 0.985, 1.14, [0.42]); seam(s, 0.975, 0.24, 0.5, 1.9, C.main); seam(s, 0.975, 1.2, 0.5, 1.2, C.main); seam(s, 0.975, -0.86, 0.5, 1.9, C.main)
    s.mirror((q) => s.capsule(0.028, 2.3, { at: [q * 0.62, 2.2, -0.7], rot: [Math.PI / 2, 0, 0], color: DARK, seg: 6 })); for (const z of [-1.6, -0.7, 0.2]) s.capsule(0.022, 1.2, { at: [0, 2.2, z], rot: [0, 0, Math.PI / 2], color: DARK, seg: 6 })
    return { seat: [0.4, 0.45, 0.75], exhausts: [[-0.6, 0.3, -2.2]], wheels: wheels(s, C, [{ z: 1.35, r: 0.38, w: 0.28, half: 0.955, steer: 0.5, arch: DARK }, { z: -1.3, r: 0.38, w: 0.28, half: 0.97, arch: DARK }]) }
  },
}

VEHICLES.bus = {
  colors: { main: '#e8573f', trim: '#fff0d8', dark: DARK, glow: '#ffc64a' }, roll: 1, rumble: 1.4,
  draw(s, C): Marks {
    wheeler(s)
    hull(s, [[-3.9, 0.5, 2.5, 1.02], [-3.78, 0.34, 2.72, 1.14], [-3, 0.32, 2.8, 1.17], [3, 0.32, 2.8, 1.17], [3.72, 0.34, 2.68, 1.14], [3.88, 0.5, 2.4, 1.02]], { color: C.main, seg: 28, n: 5, flat: true })
    hull(s, [[-3.92, 2.38, 2.58, 0.94, 3], [-3.7, 2.42, 2.86, 1.08, 4], [3.6, 2.42, 2.86, 1.08, 4], [3.86, 2.44, 2.62, 0.94, 3]], { color: C.trim, seg: 20 }); s.mirror((q) => { s.box([0.03, 0.12, 7.4], { at: [q * 1.165, 1.18, 0], color: C.trim, round: 0.012 }); for (let i = 0; i < 6; i++) s.box([0.05, 0.78, 0.92], { at: [q * 1.155, 1.86, 2 - i * 1.05], color: glass.color, rough: 0.08, round: 0.022 }) })
    s.box([0.05, 1.86, 0.84], { at: [-1.165, 1.32, 3.12], color: shade(C.main, -0.12), round: 0.02 }); for (const z of [2.92, 3.32]) s.box([0.05, 1.62, 0.32], { at: [-1.18, 1.4, z], color: glass.color, rough: 0.08, round: 0.02 }); s.box([0.05, 0.78, 0.8], { at: [1.155, 1.86, 3.1], color: glass.color, rough: 0.08, round: 0.022 })
    s.box([1.9, 0.96, 0.1], { at: [0, 1.7, 3.89], color: glass.color, rough: 0.08, round: 0.036, seg: 2 }); s.box([0.05, 1.0, 0.05], { at: [0, 1.7, 3.93], color: DARK, round: 0.02 }); s.box([1.5, 0.24, 0.12], { at: [0, 2.4, 4.1], color: '#1f2028', round: 0.03 }); for (let i = 0; i < 9; i++) if (i !== 4) s.box([0.09, 0.12, 0.03], { at: [-0.56 + i * 0.14, 2.4, 4.155], color: C.glow, glow: 2.4, round: 0.01 }); s.box([1.7, 0.7, 0.08], { at: [0, 1.85, -3.86], color: glass.color, rough: 0.08, round: 0.036 })
    lamps(s, 0.82, 0.86, 3.86, [0.15, 0.15, 0.07], WHITE, 1.9, 0.2); lamps(s, 0.92, 1.0, -3.88, [0.08, 0.2, 0.05], RED, 1.6); bumper(s, 2.2, 0.46, 3.84, 0.28, 0.26); bumper(s, 2.2, 0.46, -3.84, 0.28, 0.26); s.mirror((q) => { s.tube([[q * 1.0, 2.5, 3.8], [q * 1.3, 2.42, 4.05], [q * 1.32, 2.2, 4.08]], 0.028, { color: DARK, seg: 6, steps: 5 }); s.box([0.1, 0.34, 0.16], { at: [q * 1.32, 2.06, 4.06], color: DARK, round: 0.04 }) }); s.box([1.2, 0.16, 1.4], { at: [0, 2.9, -1.6], color: shade(C.trim, -0.12), round: 0.06 })
    return { seat: [0.6, 0.72, 2.9], exhausts: [[-0.8, 0.35, -4]], wheels: wheels(s, C, [{ z: 2.15, r: 0.48, w: 0.32, half: 1.16, steer: 0.45, arch: DARK }, { z: -2.2, r: 0.48, w: 0.38, half: 1.16, arch: DARK }]) }
  },
}

VEHICLES.truck = {
  colors: { main: '#4f7fc4', trim: '#f4ead6', dark: DARK, glow: '#ff9a2e' }, roll: 1.2, rumble: 1.6,
  draw(s, C): Marks {
    wheeler(s)
    s.mirror((q) => s.box([0.16, 0.22, 6.2], { at: [q * 0.42, 0.72, -0.2], color: DARK, round: 0.04 }))
    // Cab over the engine, then a tall cargo box with ribs.
    hull(s, [[1.62, 0.6, 2.4, 1.0], [1.74, 0.5, 2.56, 1.08], [2.5, 0.46, 2.56, 1.1], [3, 0.46, 2.2, 1.08], [3.2, 0.52, 1.6, 1.04], [3.3, 0.6, 1.3, 0.94]], { color: C.main, seg: 26, n: 4.6, flat: true })
    s.group({ at: [0, 1.84, 3.5], rot: [-0.21, 0, 0] }, () => s.box([1.74, 0.54, 0.12], { color: glass.color, rough: 0.08, round: 0.04, seg: 2 })); s.mirror((q) => { s.box([0.05, 0.62, 0.74], { at: [q * 1.09, 1.98, 2.48], color: glass.color, rough: 0.08, round: 0.022 }); s.tube([[q * 1.05, 2.3, 2.96], [q * 1.3, 2.2, 3.06], [q * 1.3, 1.7, 3.06]], 0.025, { color: DARK, seg: 6, steps: 5 }); s.box([0.1, 0.42, 0.2], { at: [q * 1.31, 1.94, 3.05], color: DARK, round: 0.04 }); s.cylinder(0.075, 0.075, 1.9, { at: [q * 0.98, 1.95, 1.46], color: '#c9ced6', metal: 0.5, rough: 0.35, seg: 12 }); s.box([0.3, 0.09, 0.5], { at: [q * 0.98, 0.62, 2.0], color: DARK, round: 0.03 }) })
    handles(s, 1.11, 1.48, [2.14]); seam(s, 1.105, 2.0, 0.7, 2.4, C.main); s.box([1.5, 0.46, 0.08], { at: [0, 1.0, 3.33], color: DARK, round: 0.036 }); for (let i = 0; i < 4; i++) s.box([1.38, 0.045, 0.04], { at: [0, 0.85 + i * 0.1, 3.375], color: '#c9ced6', metal: 0.5, round: 0.015 }); lamps(s, 0.82, 0.82, 3.28, [0.15, 0.12, 0.07], WHITE, 1.9, 0.2); bumper(s, 2.2, 0.52, 3.24, 0.3, 0.26, C.trim); for (let i = -2; i <= 2; i++) s.ball([0.05, 0.035, 0.05], { at: [i * 0.4, 2.56, 2.5], color: C.glow, glow: 2, seg: 8 })
    s.box([2.28, 2.2, 4.72], { at: [0, 2.0, -1.12], color: C.trim, round: 0.09, seg: 2 }); s.mirror((q) => { for (let i = 0; i < 8; i++) s.box([0.05, 1.86, 0.09], { at: [q * 1.145, 2.02, 0.98 - i * 0.6], color: shade(C.trim, -0.1), round: 0.02 }); s.box([0.06, 0.34, 4.6], { at: [q * 1.142, 1.24, -1.12], color: C.main, round: 0.025 }); s.box([1.04, 1.96, 0.06], { at: [q * 0.54, 2, -3.49], color: shade(C.trim, -0.06), round: 0.024 }); s.capsule(0.03, 1.7, { at: [q * 0.14, 2, -3.55], color: DARK, seg: 6 }) })
    lamps(s, 0.96, 0.72, -3.42, [0.1, 0.08, 0.05], RED, 1.6); s.box([2.1, 0.14, 0.14], { at: [0, 0.58, -3.4], color: DARK, round: 0.04 }); s.mirror((q) => s.box([0.36, 0.34, 0.9], { at: [q * 0.86, 0.66, 0.55], color: DARK, round: 0.09, seg: 2 }))
    return { seat: [0.55, 1.05, 2.3], exhausts: [[0.98, 2.95, 1.46], [-0.98, 2.95, 1.46]], wheels: wheels(s, C, [{ z: 2.35, r: 0.5, w: 0.34, half: 1.09, steer: 0.45, arch: DARK }, { z: -1.75, r: 0.5, w: 0.42, half: 1.06, arch: false }, { z: -2.85, r: 0.5, w: 0.42, half: 1.06, arch: false }]) }
  },
}

VEHICLES.patrol = {
  colors: { main: '#2f3b52', trim: '#f4efe2', dark: DARK, glow: '#4a8cff' }, roll: 1, rumble: 1,
  draw(s, C): Marks {
    wheeler(s)
    hull(s, [[-2.12, 0.42, 0.78, 0.7], [-2, 0.28, 0.92, 0.85], [-1.2, 0.22, 0.98, 0.9], [0.4, 0.22, 0.96, 0.92], [1.4, 0.24, 0.92, 0.9], [2, 0.28, 0.8, 0.84], [2.14, 0.36, 0.66, 0.68]], { color: C.main, seg: 26 })
    cabin(s, C, [[-1.6, 0.92, 1.0, 0.64], [-1.05, 0.9, 1.42, 0.72], [-0.3, 0.9, 1.5, 0.75], [0.35, 0.9, 1.44, 0.73], [1.0, 0.88, 0.97, 0.68]], [[-1.1, 1.38, 1.47, 0.58], [-0.85, 1.42, 1.56, 0.68], [-0.2, 1.44, 1.59, 0.71], [0.24, 1.42, 1.54, 0.67], [0.44, 1.38, 1.45, 0.6]], [[[0.71, 0.92, 0.96], [0.65, 1.39, 0.42]], [[0.8, 0.92, -0.3], [0.71, 1.48, -0.3]], [[0.74, 0.94, -1.5], [0.64, 1.42, -1.02]]], 0.055)
    // Light doors on a dark body, and a lamp bar.
    s.mirror((q) => { s.box([0.03, 0.56, 1.62], { at: [q * 0.918, 0.64, -0.3], color: C.trim, round: 0.012 }); s.box([0.04, 0.09, 1.62], { at: [q * 0.918, 0.6, -0.3], color: C.glow, round: 0.012 }) }); handles(s, 0.94, 0.8, [0.06, -0.78]); seam(s, 0.935, -0.3, 0.38, 0.92, C.trim)
    s.box([1.06, 0.06, 0.2], { at: [0, 1.62, -0.28], color: DARK, round: 0.025 }); s.box([0.12, 0.12, 0.22], { at: [0, 1.69, -0.28], color: C.trim, round: 0.03 })
    s.mirror((q) => { const c = q > 0 ? '#ff3b4a' : '#3f7dff', b = q > 0 ? 'lampA' : 'lampB'; s.box([0.4, 0.11, 0.2], { at: [q * 0.29, 1.69, -0.28], color: shade(c, -0.35), rough: 0.15, round: 0.045, seg: 2 }); s.joint(b, [q * 0.29, 1.69, -0.28]); s.box([0.43, 0.14, 0.23], { at: [q * 0.29, 1.69, -0.28], color: c, glow: 5, bone: b, round: 0.05, seg: 2 }) })
    lamps(s, 0.62, 0.66, 2.03, [0.15, 0.1, 0.08], WHITE, 1.9, 0.3); lamps(s, 0.68, 0.74, -2.04, [0.12, 0.09, 0.06], RED, 1.6, -0.3); bumper(s, 1.6, 0.38, 2.06, 0.18, 0.2); bumper(s, 1.6, 0.4, -2.06, 0.18, 0.2); s.mirror((q) => s.capsule(0.045, 0.42, { at: [q * 0.3, 0.6, 2.22], color: DARK, seg: 8 })); for (const y of [0.52, 0.7]) s.capsule(0.032, 0.66, { at: [0, y, 2.23], rot: [0, 0, Math.PI / 2], color: DARK, seg: 6 }); mirrors(s, 1.0, 1.0, 0.76, C.main)
    return { seat: [0.35, 0.22, -0.05], exhausts: [[-0.5, 0.3, -2.18]], wheels: wheels(s, C, [{ z: 1.35, r: 0.36, w: 0.27, half: 0.9, steer: 0.5 }, { z: -1.32, r: 0.36, w: 0.27, half: 0.895 }]) }
  },
  pose(m, v) { const a = v.siren && Math.sin(m.t * 14) > 0, b = v.siren && !a; m.scale('lampA', a ? 1 : 0.01).scale('lampB', b ? 1 : 0.01) },
}

VEHICLES.motorbike = {
  colors: { main: '#d8442f', trim: '#f4ead6', dark: '#2c2e36', glow: '#ffb52e' }, roll: -6, rumble: 1.4,
  draw(s, C): Marks {
    s.joint('body', [0, 0, 0], null).joint('fork', [0, 0.86, 0.46]).joint('front', [0, 0.36, 0.86], 'fork').joint('rear', [0, 0.36, -0.7])
    const w = { hub: C.trim, spokes: C.dark }
    drawWheel(s, [0, 0.36, 0.86], 0.36, 0.15, { ...w, bone: 'front' }); drawWheel(s, [0, 0.36, -0.7], 0.36, 0.2, { ...w, bone: 'rear' })
    // Engine, frame, tank and a kicked-up tail.
    s.box([0.24, 0.3, 0.42], { at: [0, 0.42, 0.06], color: '#8f959e', metal: 0.5, rough: 0.4, round: 0.07, seg: 2 }); s.cylinder(0.13, 0.13, 0.3, { at: [0, 0.38, -0.12], rot: [0, 0, Math.PI / 2], color: C.dark, seg: 14 }); for (let i = 0; i < 4; i++) s.box([0.28, 0.022, 0.24], { at: [0, 0.5 + i * 0.045, 0.14], color: '#6e737c', metal: 0.4, round: 0.008 })
    hull(s, [[-0.18, 0.66, 0.82, 0.12, 2.6], [0, 0.64, 0.95, 0.17, 2.6], [0.28, 0.66, 0.99, 0.19, 2.5], [0.46, 0.72, 0.92, 0.12, 2.4]], { color: C.main, seg: 18 }); hull(s, [[-0.98, 0.88, 0.97, 0.07, 2.6], [-0.7, 0.8, 0.93, 0.13, 2.8], [-0.4, 0.72, 0.84, 0.16, 3], [-0.12, 0.72, 0.84, 0.13, 3]], { color: C.dark, seg: 14 }); hull(s, [[-1.02, 0.84, 0.93, 0.06, 2.6], [-0.72, 0.72, 0.86, 0.12, 2.8], [-0.3, 0.64, 0.78, 0.13, 2.8]], { color: C.main, seg: 14 })
    s.mirror((q) => { s.tube([[q * 0.13, 0.36, -0.7], [q * 0.13, 0.42, -0.3], [q * 0.12, 0.62, -0.1]], 0.035, { color: C.dark, seg: 8, steps: 4 }); s.tube([[q * 0.13, 0.34, 0.2], [q * 0.19, 0.24, -0.05], [q * 0.2, 0.3, -0.5], [q * 0.2, 0.4, -0.86]], (t) => (t > 0.55 ? 0.06 : 0.04), { color: '#c9ced6', metal: 0.6, rough: 0.3, seg: 9, steps: 10 }); s.capsule(0.025, 0.14, { at: [q * 0.2, 0.32, -0.1], rot: [0, 0, Math.PI / 2], color: C.dark, seg: 6 }) })
    s.paint({ bone: 'fork' }); s.mirror((q) => { s.tube([[q * 0.11, 0.36, 0.86], [q * 0.1, 0.98, 0.48]], 0.03, { color: '#c9ced6', metal: 0.5, rough: 0.35, seg: 8, steps: 1 }); s.tube([[q * 0.06, 1.02, 0.44], [q * 0.26, 1.08, 0.36], [q * 0.4, 1.04, 0.24]], 0.02, { color: C.dark, seg: 7, steps: 5 }); s.capsule(0.032, 0.13, { at: [q * 0.37, 1.05, 0.27], rot: [0.75, 0, q * 1.3], color: RUBBER, seg: 8 }); s.ball([0.055, 0.04, 0.02], { at: [q * 0.3, 1.2, 0.36], color: C.dark, seg: 8 }) })
    s.loft([{ at: [0, 0.94, 0.66], w: 0.11, d: 0.12 }, { at: [0, 0.96, 0.56], w: 0.14, d: 0.15 }, { at: [0, 0.98, 0.44], w: 0.09, d: 0.1 }], { color: C.main, seg: 14 }); s.ball([0.09, 0.09, 0.04], { at: [0, 0.94, 0.665], color: WHITE, glow: 2.2, seg: 12 }); s.loft([{ at: [0, 1.06, 0.56], w: 0.1, d: 0.02, n: 3 }, { at: [0, 1.2, 0.46], w: 0.085, d: 0.018, n: 3 }], { ...glass, seg: 10 }); s.group({ at: [0, 0.36, 0.86] }, () => s.loft([-0.5, 0, 0.5, 1].map((a) => ({ at: [0, Math.cos(a - 0.35) * 0.42, Math.sin(a - 0.35) * 0.42] as Vec3, w: 0.09, d: 0.02, n: 3 })), { color: C.main, seg: 8 }))
    s.paint({ bone: 'body' }); s.ball([0.07, 0.03, 0.03], { at: [0, 0.9, -1.02], color: RED, glow: 2, seg: 10 })
    return { seat: [0, 0.38, -0.34], pose: 'ride', exhausts: [[0.2, 0.42, -0.95], [-0.2, 0.42, -0.95]], wheels: [['front', 0.36], ['rear', 0.36]] }
  },
  pose(m, v) { m.rot('fork', 0, v.steer * 0.35 * (1 - Math.min(0.7, Math.abs(v.speed) / 30)), 0) },
}

/** Track links slide by one gap and jump back, so a short strip looks endless. */
const LINK = 0.22
VEHICLES.tank = {
  colors: { main: '#8f9a5c', trim: '#e6dbbd', dark: DARK, glow: '#ff9a2e' }, roll: 0.4, rumble: 2,
  draw(s, C): Marks {
    s.joint('body', [0, 0.4, 0], null).joint('turret', [0, 1.28, -0.15]).joint('barrel', [0, 1.6, 0.6], 'turret')
    hull(s, [[-2.1, 0.62, 1.1, 0.7], [-1.9, 0.4, 1.24, 0.82], [1.0, 0.36, 1.28, 0.84], [1.7, 0.4, 1.1, 0.82], [2.2, 0.62, 0.84, 0.72]], { color: C.main, seg: 22, n: 4.5 }); s.box([2.5, 0.09, 4.1], { at: [0, 1.12, 0], color: shade(C.main, -0.06), round: 0.035 }); s.group({ at: [0, 1.0, 1.72], rot: [0.62, 0, 0] }, () => s.box([1.5, 0.07, 0.9], { color: shade(C.main, 0.06), round: 0.03 }))
    const R = 0.42, L = 1.48, wheelNames: [string, number][] = []
    s.mirror((q) => {
      const n = q > 0 ? 'L' : 'R', x = q * 1.0, path: Vec3[] = []
      for (let i = 0; i <= 8; i++) { const a = (i / 8) * Math.PI; path.push([x, R + 0.02 + Math.cos(a) * (R - 0.05), L + Math.sin(a) * (R - 0.05)]) }
      for (let i = 0; i <= 8; i++) { const a = Math.PI + (i / 8) * Math.PI; path.push([x, R + 0.02 + Math.cos(a) * (R - 0.05), -L + Math.sin(a) * (R - 0.05)]) }
      path.push(path[0]!); s.loft(path.map((at) => ({ at, w: 0.24, d: 0.05, n: 4 })), { color: RUBBER, rough: 0.9, seg: 8, shade: 0 }); s.box([0.3, 0.46, 3.0], { at: [x - q * 0.04, 0.46, 0], color: '#1c1d23', round: 0.05 })
      for (const [name, y] of [['top', R * 2 + 0.0], ['low', 0.03]] as const) { s.joint(name + n, [x, y, 0], null); for (let i = 0; i < 14; i++) s.brick([0.52, 0.06, 0.11], { at: [x, y, -L + 0.03 + i * LINK], color: '#3a3c44', rough: 0.8, bone: name + n }) }
      for (const [name, z] of [['fore', L], ['aft', -L]] as const) {
        s.joint(name + n, [x, R + 0.01, z], null); wheelNames.push([name + n, R])
        for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; s.brick([0.52, 0.06, 0.11], { at: [x, R + 0.01 + Math.cos(a) * 0.4, z + Math.sin(a) * 0.4], rot: [a, 0, 0], color: '#3a3c44', rough: 0.8, bone: name + n }) }
        s.cylinder(0.3, 0.3, 0.5, { at: [x, R + 0.01, z], rot: [0, 0, Math.PI / 2], color: C.main, bone: name + n, seg: 14 }); for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU; s.brick([0.54, 0.09, 0.09], { at: [x, R + 0.01 + Math.cos(a) * 0.18, z + Math.sin(a) * 0.18], rot: [a, 0, 0], color: C.dark, bone: name + n }) }
      }
      for (let i = 0; i < 4; i++) { const z = -0.87 + i * 0.58, b = `road${i}${n}`; s.joint(b, [x, 0.34, z], null); wheelNames.push([b, 0.27]); s.cylinder(0.27, 0.27, 0.46, { at: [x, 0.34, z], rot: [0, 0, Math.PI / 2], color: shade(C.main, -0.12), bone: b, seg: 14 }); s.cylinder(0.12, 0.12, 0.5, { at: [x, 0.34, z], rot: [0, 0, Math.PI / 2], color: C.trim, bone: b, seg: 8 }); s.ball(0.035, { at: [q * 1.24, 0.34 + 0.18, z], color: C.dark, bone: b, seg: 6 }) }
      s.box([0.03, 0.16, 3.7], { at: [q * 1.25, 1.03, 0], color: C.main, round: 0.012 }); s.capsule(0.09, 0.5, { at: [q * 0.5, 1.05, -2.12], rot: [0, 0, Math.PI / 2], color: C.dark, seg: 10 }); s.ball([0.1, 0.09, 0.07], { at: [q * 0.86, 1.22, 1.96], color: WHITE, glow: 2, seg: 10 }); s.box([0.36, 0.2, 0.7], { at: [q * 0.98, 1.24, -1.4], color: C.trim, round: 0.05 })
    })
    s.paint({ bone: 'turret' }); hull(s, [[-1.2, 1.36, 1.74, 0.56, 3], [-0.95, 1.28, 1.86, 0.82, 3], [-0.1, 1.26, 1.92, 0.88, 3], [0.45, 1.3, 1.84, 0.7, 2.8], [0.72, 1.4, 1.74, 0.4, 2.6]], { color: C.main, seg: 24 }); s.cylinder(0.68, 0.68, 0.12, { at: [0, 1.25, -0.2], color: C.dark, seg: 24 }); s.cylinder(0.3, 0.28, 0.14, { at: [0.3, 1.95, -0.35], color: shade(C.main, 0.08), seg: 16 }); s.ball([0.24, 0.06, 0.24], { at: [0.3, 2.02, -0.35], color: C.trim, seg: 14 }); s.capsule(0.014, 1.0, { at: [-0.5, 2.3, -0.8], rot: [-0.15, 0, 0], color: C.dark, seg: 5 }); s.ball(0.04, { at: [-0.5, 2.8, -0.88], color: C.glow, glow: 3, seg: 8 }); s.box([0.95, 0.26, 0.3], { at: [0, 1.6, -1.24], color: C.trim, round: 0.07, seg: 2 })
    s.mirror((q) => { s.box([0.03, 0.2, 0.62], { at: [q * 0.86, 1.58, -0.2], color: C.trim, round: 0.012 }); for (let i = 0; i < 3; i++) s.cylinder(0.05, 0.05, 0.2, { at: [q * (0.74 - i * 0.02), 1.72, 0.32 + i * 0.09], rot: [0.9, 0, q * -0.5], color: C.dark, seg: 8 }) })
    s.paint({ bone: 'barrel' }); s.ball([0.3, 0.24, 0.26], { at: [0, 1.6, 0.62], color: C.dark, seg: 14 }); s.cylinder(0.13, 0.11, 0.7, { at: [0, 1.6, 1.05], rot: [Math.PI / 2, 0, 0], color: C.main, seg: 14 }); s.cylinder(0.095, 0.085, 1.4, { at: [0, 1.6, 1.9], rot: [Math.PI / 2, 0, 0], color: shade(C.main, -0.06), seg: 12 }); s.cylinder(0.14, 0.14, 0.34, { at: [0, 1.6, 2.66], rot: [Math.PI / 2, 0, 0], color: C.dark, seg: 14 }); s.cylinder(0.075, 0.075, 0.02, { at: [0, 1.6, 2.835], rot: [Math.PI / 2, 0, 0], color: '#121318', seg: 12 })
    return { seat: [0.3, 1.35, -0.35], pose: 'sit', exhausts: [[0.5, 1.05, -2.3], [-0.5, 1.05, -2.3]], tips: [[[0, 1.6, 2.86], 'barrel']], wheels: wheelNames }
  },
  pose(m, v) {
    // Tracks run against each other when it turns on the spot.
    const d = m.dt * v.speed, turn = v.steer * m.dt * 1.4
    for (const [n, q] of [['L', -1], ['R', 1]] as const) {
      const b = v.bones[`top${n}`]!, z = (((b.userData.run = ((b.userData.run as number) ?? 0) + d + q * turn) % LINK) + LINK) % LINK
      m.shift(`top${n}`, 0, 0, z).shift(`low${n}`, 0, 0, LINK - z)
      const a = (b.userData.run as number) / 0.42
      for (const w of n === 'L' ? ROLL_L : ROLL_R) v.bones[w]!.rotation.x = w.startsWith('road') ? a * 1.55 : a
    }
  },
}
const ROLL_L = ['foreL', 'aftL', 'road0L', 'road1L', 'road2L', 'road3L'], ROLL_R = ['foreR', 'aftR', 'road0R', 'road1R', 'road2R', 'road3R']

VEHICLES.hovertank = {
  colors: { main: '#e9d9bd', trim: '#2f8f86', dark: DARK, glow: '#4fe0ff' }, roll: -1, rumble: 0,
  draw(s, C): Marks {
    s.joint('body', [0, 0.6, 0], null).joint('turret', [0, 1.36, -0.25]).joint('barrel', [0, 1.62, 0.3], 'turret')
    hull(s, [[-2.0, 0.72, 1.16, 0.6, 2.8], [-1.7, 0.56, 1.32, 0.86, 3], [0, 0.5, 1.36, 0.92, 3], [1.2, 0.54, 1.16, 0.72, 2.8], [2.1, 0.66, 0.86, 0.34, 2.6]], { color: C.main, seg: 24 })
    s.mirror((q) => {
      // Side pods glide on light.
      hull(s, [[-1.9, 0.6, 0.98, 0.18, 2.8], [-1.6, 0.4, 1.1, 0.33, 2.9], [0.6, 0.38, 1.0, 0.33, 2.9], [1.6, 0.44, 0.84, 0.22, 2.8], [2.2, 0.56, 0.72, 0.06, 2.6]], { color: C.trim, seg: 18 }, q * 1.12); hull(s, [[-1.4, 0.34, 0.42, 0.22], [0.5, 0.32, 0.42, 0.22], [1.3, 0.4, 0.46, 0.12]], { color: C.glow, glow: 3, seg: 12 }, q * 1.12); s.box([0.02, 0.05, 1.9], { at: [q * 1.455, 0.74, -0.3], color: C.glow, glow: 2.6, round: 0.008 }); s.cylinder(0.22, 0.26, 0.3, { at: [q * 1.12, 0.78, -1.9], rot: [-Math.PI / 2, 0, 0], color: C.dark, seg: 16 }); flame(s, q > 0 ? 'flame0' : 'flame1', [q * 1.12, 0.78, -2.06], 0.17, 1.1, C.glow); s.ball([0.1, 0.05, 0.12], { at: [q * 0.34, 0.86, 1.86], color: WHITE, glow: 2.2, seg: 10 }); s.slab([[0.3, 1.24, -1.5, 0.3, 0.03], [0.5, 1.6, -1.8, 0.2, 0.025], [0.62, 1.82, -1.98, 0.1, 0.012]].map(([x, y, z, c, t]) => [q * x!, y!, z!, c!, t!] as const), { color: C.trim, seg: 8 })
    })
    s.paint({ bone: 'turret' }); hull(s, [[-0.95, 1.42, 1.72, 0.44, 2.6], [-0.6, 1.36, 1.92, 0.66, 2.8], [0, 1.34, 1.96, 0.7, 2.8], [0.4, 1.4, 1.84, 0.52, 2.6]], { color: C.main, seg: 22 }); s.cylinder(0.56, 0.56, 0.08, { at: [0, 1.36, -0.25], color: C.glow, glow: 2, seg: 22 }); hull(s, [[-0.3, 1.86, 1.98, 0.24], [0.1, 1.8, 2.04, 0.32], [0.38, 1.76, 1.9, 0.26]], { ...glass, seg: 14 }); s.box([0.5, 0.05, 0.02], { at: [0, 1.88, 0.42], color: C.glow, glow: 3, round: 0.01 })
    s.paint({ bone: 'barrel' }); s.mirror((q) => { s.box([0.24, 0.26, 0.7], { at: [q * 0.36, 1.62, 0.5], color: C.trim, round: 0.08, seg: 2 }); s.cylinder(0.075, 0.075, 1.3, { at: [q * 0.36, 1.62, 1.35], rot: [Math.PI / 2, 0, 0], color: C.dark, seg: 12 }); for (let i = 0; i < 3; i++) s.torus(0.09, 0.022, { at: [q * 0.36, 1.62, 1.1 + i * 0.22], rot: [Math.PI / 2, 0, 0], color: C.glow, glow: 1.8, seg: 12 }); s.cylinder(0.1, 0.1, 0.18, { at: [q * 0.36, 1.62, 1.98], rot: [Math.PI / 2, 0, 0], color: C.main, seg: 12 }); s.cylinder(0.055, 0.055, 0.02, { at: [q * 0.36, 1.62, 2.08], rot: [Math.PI / 2, 0, 0], color: C.glow, glow: 4, seg: 10 }) })
    return { seat: [0, 1.4, -0.2], pose: 'sit', exhausts: [[1.12, 0.78, -2.1], [-1.12, 0.78, -2.1]], tips: [[[0.36, 1.62, 2.12], 'barrel'], [[-0.36, 1.62, 2.12], 'barrel']], flames: ['flame0', 'flame1'] }
  },
  pose(m, v) { v.bones.body!.position.y += Math.sin(m.t * 2.1) * 0.05 },
}

VEHICLES.tractor = {
  colors: { main: '#2f8f86', trim: '#fbe3b0', dark: DARK, glow: '#ff9a2e' }, roll: 0.5, rumble: 2.4,
  draw(s, C): Marks {
    wheeler(s)
    hull(s, [[0.1, 0.78, 1.38, 0.34, 4], [0.3, 0.74, 1.42, 0.36, 4], [1.5, 0.76, 1.34, 0.33, 4], [1.68, 0.84, 1.26, 0.27, 3.4]], { color: C.main, seg: 18 }); s.box([0.44, 0.4, 0.06], { at: [0, 1.04, 1.67], color: C.dark, round: 0.028 }); for (let i = 0; i < 4; i++) s.box([0.4, 0.03, 0.03], { at: [0, 0.92 + i * 0.08, 1.7], color: C.trim, round: 0.01 }); s.mirror((q) => { s.box([0.02, 0.1, 1.1], { at: [q * 0.36, 1.2, 0.95], color: C.trim, round: 0.008 }); for (let i = 0; i < 4; i++) s.box([0.02, 0.2, 0.05], { at: [q * 0.357, 0.98, 0.7 + i * 0.14], color: C.dark, round: 0.008 }) })
    s.box([0.5, 0.42, 2.3], { at: [0, 0.72, 0.1], color: C.dark, round: 0.08, seg: 2 }); s.cylinder(0.055, 0.05, 0.62, { at: [0.2, 1.68, 1.15], color: '#8f959e', metal: 0.4, seg: 10 }); s.cylinder(0.075, 0.075, 0.2, { at: [0.2, 1.62, 1.15], color: C.dark, seg: 10 })
    // Seat, wheel, fenders over the big tyres and a little roof.
    s.box([0.62, 0.12, 0.5], { at: [0, 1.06, -0.68], color: '#6b4430', round: 0.05, seg: 2 }); s.box([0.6, 0.5, 0.1], { at: [0, 1.34, -0.92], rot: [-0.15, 0, 0], color: '#6b4430', round: 0.045, seg: 2 }); s.group({ at: [0, 1.42, -0.08], rot: [0.5, 0, 0] }, () => { s.torus(0.2, 0.025, { color: C.dark, seg: 16 }); s.cylinder(0.024, 0.024, 0.36, { at: [0, -0.18, 0], color: C.dark, seg: 7 }); s.box([0.36, 0.02, 0.04], { color: C.dark, round: 0.008 }) })
    s.mirror((q) => {
      s.loft([-1.0, -0.6, -0.2, 0.25, 0.7, 1.1].map((a) => ({ at: [q * 0.72, 0.78 + Math.cos(a) * 0.9, -0.62 + Math.sin(a) * 0.9] as Vec3, w: 0.27, d: 0.035, n: 4 })), { color: C.main, seg: 10 }); s.ball([0.08, 0.08, 0.06], { at: [q * 0.24, 1.34, 1.66], color: WHITE, glow: 2, seg: 10 }); s.ball([0.05, 0.05, 0.04], { at: [q * 0.86, 1.52, -1.24], color: RED, glow: 1.6, seg: 8 })
      for (const z of [0.05, -1.12]) s.tube([[q * 0.52, 1.2, z], [q * 0.56, 2.52, z * 0.92 - 0.02]], 0.035, { color: C.dark, seg: 7, steps: 1 })
    }); hull(s, [[-1.3, 2.5, 2.6, 0.6], [-1.1, 2.51, 2.66, 0.72], [0, 2.51, 2.66, 0.72], [0.24, 2.5, 2.6, 0.6]], { color: C.trim, seg: 16 }); s.cylinder(0.08, 0.08, 1.3, { at: [0, 0.46, 1.32], rot: [0, 0, Math.PI / 2], color: C.dark, seg: 10 })
    return { seat: [0, 0.8, -0.6], exhausts: [[0.2, 2.02, 1.15]], wheels: wheels(s, C, [{ z: 1.32, r: 0.44, w: 0.24, half: 0.72, steer: 0.6, arch: false, hub: C.trim, lugs: 10 }, { z: -0.62, r: 0.78, w: 0.44, half: 0.92, arch: false, hub: C.trim, lugs: 16 }]) }
  },
}

/** Two small wheel sets under each end, with their frames. */
const bogies = (s: RigSculpt, C: RigColors, zs: number[], half = 0.76, r = 0.34) => {
  s.mirror((q) => { for (const z of zs) { s.box([0.1, 0.2, 1.5], { at: [q * (half + 0.04), r + 0.08, z], color: C.dark, round: 0.045 }); for (const k of [-0.45, 0.45]) s.cylinder(0.08, 0.08, 0.12, { at: [q * (half + 0.08), r, z + k], rot: [0, 0, Math.PI / 2], color: C.trim, seg: 8 }) } })
  const out: [string, number][] = []
  for (const [i, z] of zs.flatMap((z) => [z - 0.45, z + 0.45]).entries()) { const n = `axle${i}`; s.joint(n, [0, r, z], null); out.push([n, r]); s.cylinder(0.06, 0.06, half * 2, { at: [0, r, z], rot: [0, 0, Math.PI / 2], color: C.dark, bone: n, seg: 8, round: 0 }); s.mirror((q) => { s.cylinder(r, r, 0.12, { at: [q * (half - 0.08), r, z], rot: [0, 0, Math.PI / 2], color: '#5d616b', metal: 0.4, bone: n, seg: 18 }); for (let k = 0; k < 4; k++) s.brick([0.14, r * 0.5, 0.07], { at: [q * (half - 0.07), r + Math.cos(k * Math.PI / 2) * r * 0.5, z + Math.sin(k * Math.PI / 2) * r * 0.5], rot: [k * Math.PI / 2, 0, 0], color: C.dark, bone: n }) }) }
  return out
}
const coupler = (s: RigSculpt, C: RigColors, z: number) => { const q = Math.sign(z); s.box([0.16, 0.14, 0.5], { at: [0, 0.62, z + q * 0.2], color: C.dark, round: 0.04 }); s.mirror((k) => { s.cylinder(0.05, 0.05, 0.3, { at: [k * 0.6, 0.72, z + q * 0.1], rot: [Math.PI / 2, 0, 0], color: C.dark, seg: 8 }); s.cylinder(0.14, 0.14, 0.06, { at: [k * 0.6, 0.72, z + q * 0.27], rot: [Math.PI / 2, 0, 0], color: '#8f959e', seg: 14 }) }) }

VEHICLES.wagon = {
  colors: { main: '#b8443a', trim: '#fbe9c8', dark: DARK, glow: '#ffd98a' }, roll: 0.3, rumble: 0.6,
  draw(s, C): Marks {
    s.joint('body', [0, 0.5, 0], null); s.box([2.0, 0.2, 6.5], { at: [0, 0.76, 0], color: C.dark, round: 0.06 }); s.box([2.12, 1.86, 5.9], { at: [0, 1.76, 0], color: C.main, round: 0.1, seg: 2 }); s.box([2.16, 0.14, 5.94], { at: [0, 1.36, 0], color: C.trim, round: 0.04 }); hull(s, [[-3.3, 2.62, 2.86, 0.98, 2.6], [-3.1, 2.58, 3.0, 1.14, 2.6], [3.1, 2.58, 3.0, 1.14, 2.6], [3.3, 2.62, 2.86, 0.98, 2.6]], { color: shade(C.trim, -0.08), seg: 20 }); for (const z of [-1.8, 0, 1.8]) s.box([0.5, 0.16, 0.7], { at: [0, 3.04, z], color: C.dark, round: 0.05 })
    s.mirror((q) => { for (let i = 0; i < 5; i++) { const z = -2.1 + i * 1.05; s.box([0.05, 0.8, 0.78], { at: [q * 1.06, 2.0, z], color: C.trim, round: 0.022 }); s.box([0.06, 0.64, 0.62], { at: [q * 1.065, 2.0, z], color: C.glow, glow: 0.7, round: 0.026 }); s.box([0.07, 0.66, 0.04], { at: [q * 1.066, 2.0, z], color: C.trim, round: 0.012 }) } })
    for (const q of [1, -1]) { s.box([0.8, 1.5, 0.06], { at: [0, 1.64, q * 2.96], color: shade(C.main, -0.12), round: 0.025 }); s.box([0.5, 0.56, 0.05], { at: [0, 2.02, q * 2.99], color: C.glow, glow: 0.7, round: 0.02 }); s.mirror((k) => { s.capsule(0.025, 1.2, { at: [k * 0.72, 1.5, q * 3.18], color: C.trim, seg: 6 }); s.ball([0.07, 0.07, 0.05], { at: [k * 0.82, 1.1, q * 2.98], color: q > 0 ? WHITE : RED, glow: 1.6, seg: 8 }) }); coupler(s, C, q * 3.2) }
    return { seat: [0, 0.9, 0], pose: 'sit', wheels: bogies(s, C, [2.0, -2.0]) }
  },
}

VEHICLES.train = {
  colors: { main: '#2f7f74', trim: '#ffcf6a', dark: '#2c2e36', glow: '#ff9a2e' }, roll: 0.3, rumble: 2,
  draw(s, C): Marks {
    // Little steam engine: boiler, cab, stack and coupled wheels.
    s.joint('body', [0, 0.5, 0], null); s.box([1.7, 0.2, 5.9], { at: [0, 0.94, 0], color: C.dark, round: 0.06 }); s.cylinder(0.72, 0.72, 3.5, { at: [0, 1.76, 0.95], rot: [Math.PI / 2, 0, 0], color: C.main, seg: 24, round: 0.05 }); for (const z of [-0.5, 0.5, 1.5]) s.torus(0.725, 0.035, { at: [0, 1.76, z], rot: [Math.PI / 2, 0, 0], color: C.trim, metal: 0.4, seg: 24 }); s.cylinder(0.76, 0.7, 0.32, { at: [0, 1.76, 2.78], rot: [Math.PI / 2, 0, 0], color: C.dark, seg: 24 }); s.ball([0.5, 0.5, 0.1], { at: [0, 1.76, 2.94], color: shade(C.dark, 0.06), seg: 18 }); s.cylinder(0.1, 0.1, 0.08, { at: [0, 1.76, 3.04], rot: [Math.PI / 2, 0, 0], color: C.trim, metal: 0.4, seg: 12 })
    s.lathe([[0, 0], [0.2, 0], [0.17, 0.5], [0.34, 0.86], [0.34, 0.94], [0.26, 0.94], [0.2, 0.82], [0, 0.82]], { at: [0, 2.38, 2.35], color: C.dark, seg: 18 }); s.torus(0.335, 0.03, { at: [0, 3.27, 2.35], color: C.trim, metal: 0.4, seg: 18 }); s.lathe([[0.26, 0], [0.26, 0.2], [0.18, 0.36], [0, 0.4]], { at: [0, 2.42, 1.2], color: C.trim, metal: 0.5, rough: 0.3, seg: 18 }); s.lathe([[0.2, 0], [0.2, 0.14], [0.12, 0.26], [0, 0.28]], { at: [0, 2.44, 0.3], color: C.main, seg: 16 })
    s.box([1.9, 1.0, 1.7], { at: [0, 1.56, -1.6], color: C.main, round: 0.08, seg: 2 }); s.mirror((q) => { s.box([0.14, 1.1, 0.16], { at: [q * 0.86, 2.4, -0.86], color: C.main, round: 0.05 }); s.box([0.14, 1.1, 0.16], { at: [q * 0.86, 2.4, -2.34], color: C.main, round: 0.05 }) }); s.box([1.86, 0.5, 0.1], { at: [0, 2.3, -0.82], color: C.main, round: 0.04 }); s.mirror((q) => s.cylinder(0.18, 0.18, 0.04, { at: [q * 0.5, 2.4, -0.76], rot: [Math.PI / 2, 0, 0], color: C.glow, glow: 0.9, seg: 14 })); hull(s, [[-2.7, 2.86, 3.0, 0.92, 2.6], [-2.5, 2.84, 3.14, 1.08, 2.6], [-0.7, 2.84, 3.14, 1.08, 2.6], [-0.52, 2.86, 3.0, 0.92, 2.6]], { color: C.dark, seg: 18 }); s.box([1.7, 0.7, 0.5], { at: [0, 1.35, -2.72], color: C.dark, round: 0.06 }); s.box([1.2, 0.9, 0.05], { at: [0, 1.5, -0.7], color: C.glow, glow: 1, round: 0.02 })
    s.cylinder(0.17, 0.17, 0.16, { at: [0, 2.62, 2.92], rot: [Math.PI / 2, 0, 0], color: C.trim, metal: 0.4, seg: 14 }); s.cylinder(0.135, 0.135, 0.03, { at: [0, 2.62, 3.01], rot: [Math.PI / 2, 0, 0], color: WHITE, glow: 2.6, seg: 14 }); for (let i = -3; i <= 3; i++) s.tube([[i * 0.13, 0.84, 3.0], [i * 0.26, 0.16, 3.45 - Math.abs(i) * 0.11]], 0.045, { color: C.trim, seg: 6, steps: 1 }); s.box([1.7, 0.16, 0.14], { at: [0, 0.86, 3.0], color: '#c2453a', round: 0.05 }); coupler(s, C, -2.92)
    const out: [string, number][] = []
    for (const [i, z] of [-1.5, -0.35, 0.8].entries()) { const n = `drive${i}`; s.joint(n, [0, 0.52, z], null); out.push([n, 0.52]); s.mirror((q) => { s.group({ at: [q * 0.74, 0.52, z], rot: [0, 0, Math.PI / 2] }, () => { s.torus(0.46, 0.075, { color: '#c2453a', bone: n, seg: 22 }); for (let k = 0; k < 8; k++) s.group({ rot: [0, (k / 8) * TAU, 0] }, () => s.brick([0.05, 0.06, 0.42], { at: [0, 0, 0.22], color: '#c2453a', bone: n })); s.cylinder(0.12, 0.12, 0.16, { color: C.trim, bone: n, seg: 12 }) }) }) }
    for (const [i, z] of [1.85, 2.45].entries()) { const n = `lead${i}`; s.joint(n, [0, 0.3, z], null); out.push([n, 0.3]); s.mirror((q) => { s.cylinder(0.3, 0.3, 0.12, { at: [q * 0.74, 0.3, z], rot: [0, 0, Math.PI / 2], color: '#c2453a', bone: n, seg: 16 }); s.box([0.14, 0.42, 0.06], { at: [q * 0.745, 0.3, z], color: C.trim, bone: n, round: 0.02 }) }) }
    s.mirror((q) => { const n = q > 0 ? 'rodL' : 'rodR'; s.joint(n, [q * 0.9, 0.52, -0.35], null); s.box([0.06, 0.12, 2.5], { at: [q * 0.9, 0.52, -0.35], color: '#c9ced6', metal: 0.6, rough: 0.3, bone: n, round: 0.028 }); for (const z of [-1.5, -0.35, 0.8]) s.cylinder(0.08, 0.08, 0.1, { at: [q * 0.92, 0.52, z], rot: [0, 0, Math.PI / 2], color: C.trim, bone: n, seg: 10 }); s.box([0.3, 0.42, 0.72], { at: [q * 0.86, 0.72, 2.1], color: C.dark, round: 0.08, seg: 2 }); s.tube([[q * 0.86, 0.72, 1.7], [q * 0.9, 0.6, 0.9]], 0.035, { color: '#c9ced6', metal: 0.6, seg: 6, steps: 1 }) })
    return { seat: [0.4, 1.2, -1.6], exhausts: [[0, 3.35, 2.35]], wheels: out }
  },
  // The rods ride on the drive wheels, half a turn apart left and right.
  pose(m, v) { const a = v.spin(0); m.shift('rodL', 0, -Math.sin(a) * 0.22, -Math.cos(a) * 0.22 + 0.0).shift('rodR', 0, Math.cos(a) * 0.22, -Math.sin(a) * 0.22) },
}

