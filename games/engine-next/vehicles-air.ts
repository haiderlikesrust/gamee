import { clamp, lerp, type Vec3 } from './math'
import type { RigColors, RigSculpt } from './rig'
import { blades, flame, glass, hull, lamps, RED, RUBBER, sail, shade, TAU, VEHICLES, WHITE, type Marks } from './vehicles-kit'

// Aircraft, spaceships and boats. Flying ones rest on y = 0 too, and boats
// have the water line there.

const DARK = '#34363f'
type Wing = readonly (readonly [number, number, number, number, number])[]
/** The same wing on both sides. */
const wings = (s: RigSculpt, fn: (q: 1 | -1) => void) => s.mirror((q) => s.group({ scale: [q, 1, 1] }, () => fn(q)))
/** Upright fin: sections go up instead of out. */
const fin = (s: RigSculpt, rows: Wing, o: Parameters<RigSculpt['slab']>[1]) => s.group({ rot: [0, 0, Math.PI / 2] }, () => s.slab(rows, o))
const star = (s: RigSculpt, at: Vec3, r: number, color: RigColors['main'], rot: Vec3 = [0, 0, 0]) => s.cylinder(r, r, 0.03, { at, rot, color, seg: 18, round: 0.008 })

VEHICLES.plane = {
  colors: { main: '#e8553f', trim: '#fff0d8', dark: DARK, glow: '#ffc64a' }, roll: 0,
  draw(s, C): Marks {
    const Y = 1.35
    s.joint('body', [0, 0, 0], null)
    hull(s, [[-2.7, Y - 0.02, Y + 0.24, 0.07, 2.4], [-1.6, Y - 0.26, Y + 0.34, 0.27, 2.5], [-0.4, Y - 0.46, Y + 0.42, 0.47, 2.6], [0.9, Y - 0.5, Y + 0.4, 0.5, 2.6], [1.75, Y - 0.44, Y + 0.34, 0.45, 2.4], [1.98, Y - 0.36, Y + 0.26, 0.36, 2.2]], { color: C.main, seg: 22 }); hull(s, [[1.6, Y - 0.47, Y + 0.37, 0.48, 2.4], [2.0, Y - 0.4, Y + 0.3, 0.41, 2.2], [2.14, Y - 0.24, Y + 0.14, 0.24, 2.1]], { color: C.trim, seg: 22 }); s.torus(0.3, 0.05, { at: [0, Y - 0.05, 2.08], rot: [Math.PI / 2, 0, 0], color: C.dark, seg: 20 })
    // Open cockpit with a small windshield and a headrest.
    s.ball([0.34, 0.12, 0.5], { at: [0, Y + 0.38, -0.2], color: '#4a3226', seg: 16 }); s.torus(0.34, 0.05, { at: [0, Y + 0.43, -0.2], color: C.dark, seg: 18 }); s.group({ at: [0, Y + 0.58, 0.24], rot: [-0.5, 0, 0] }, () => { s.loft([{ at: [0, -0.16, 0], w: 0.34, d: 0.03, n: 3 }, { at: [0, 0.18, 0], w: 0.24, d: 0.025, n: 3 }], { ...glass, seg: 12 }) }); hull(s, [[-1.3, Y + 0.3, Y + 0.46, 0.1, 2.4], [-0.75, Y + 0.3, Y + 0.68, 0.19, 2.4], [-0.6, Y + 0.3, Y + 0.66, 0.17, 2.4]], { color: C.main, seg: 12 })
    wings(s, () => {
      s.slab([[0.3, Y - 0.26, 0.55, 0.66, 0.1], [1.6, Y - 0.16, 0.55, 0.62, 0.085], [2.75, Y - 0.06, 0.5, 0.5, 0.06], [3.15, Y - 0.02, 0.46, 0.3, 0.035]], { color: C.main, seg: 14 }); s.slab([[2.3, Y - 0.1, 0.52, 0.565, 0.075], [2.66, Y - 0.067, 0.505, 0.525, 0.07]], { color: C.trim, seg: 14 }); star(s, [1.5, Y - 0.075, 0.6], 0.3, C.trim, [0, 0, 0.08]); s.slab([[0.08, Y + 0.12, -2.45, 0.32, 0.045], [0.75, Y + 0.14, -2.5, 0.26, 0.035], [0.98, Y + 0.15, -2.52, 0.14, 0.02]], { color: C.trim, seg: 10 })
      s.tube([[0.4, Y - 0.35, 0.75], [0.72, 0.42, 0.95]], 0.045, { color: C.dark, seg: 7, steps: 1 }); s.capsule(0.1, 0.34, { at: [3.14, Y - 0.02, 0.46], rot: [Math.PI / 2, 0, 0], color: C.trim, seg: 8 })
    })
    s.mirror((q) => { const n = q > 0 ? 'gearL' : 'gearR', at: Vec3 = [q * 0.74, 0.3, 0.98]; s.joint(n, at); s.cylinder(0.3, 0.3, 0.16, { at, rot: [0, 0, Math.PI / 2], color: RUBBER, bone: n, seg: 16 }); s.cylinder(0.13, 0.13, 0.18, { at, rot: [0, 0, Math.PI / 2], color: C.trim, bone: n, seg: 10 }); hull(s, [[0.5, 0.3, 0.42, 0.05, 2.4], [0.8, 0.26, 0.64, 0.12, 2.4], [1.15, 0.26, 0.62, 0.12, 2.4], [1.36, 0.32, 0.46, 0.05, 2.4]], { color: C.main, seg: 12 }, q * 0.74); s.capsule(0.05, 0.36, { at: [q * 0.47, Y - 0.2, 1.72], rot: [Math.PI / 2, 0, 0], color: C.dark, seg: 7 }) })
    fin(s, [[Y + 0.12, 0, -2.34, 0.46, 0.05], [Y + 0.72, 0, -2.56, 0.32, 0.04], [Y + 1.0, 0, -2.66, 0.17, 0.02]], { color: C.main, seg: 10 }); fin(s, [[Y + 0.55, 0, -2.5, 0.37, 0.046], [Y + 0.72, 0, -2.56, 0.33, 0.043]], { color: C.trim, seg: 10 }); s.tube([[0, Y - 0.05, -2.35], [0, Y - 0.42, -2.6]], 0.03, { color: C.dark, seg: 6, steps: 1 }); s.ball([0.05, 0.1, 0.1], { at: [0, Y - 0.45, -2.62], color: RUBBER, seg: 10 })
    blades(s, 'propeller', [0, Y - 0.05, 2.26], 'z', 3, 0.98, 0.2, C.dark, { tip: C.glow, twist: 0.45 }); s.lathe([[0.19, 0], [0.18, 0.1], [0.11, 0.26], [0, 0.34]], { at: [0, Y - 0.05, 2.12], rot: [Math.PI / 2, 0, 0], color: C.glow, bone: 'propeller', seg: 16 })
    return { seat: [0, Y - 0.32, -0.28], exhausts: [[0.45, Y - 0.35, 1.5], [-0.45, Y - 0.35, 1.5]], tips: [[[1.1, Y - 0.2, 1.2], 'body'], [[-1.1, Y - 0.2, 1.2], 'body']], wheels: [['gearL', 0.3], ['gearR', 0.3]], rotors: [['propeller', 'z', 42, 0.45]] }
  },
}

VEHICLES.jet = {
  colors: { main: '#8fa3b5', trim: '#ff8a3c', dark: '#3a4350', glow: '#ff9a2e' }, roll: 0,
  draw(s, C): Marks {
    const Y = 1.1
    s.joint('body', [0, 0, 0], null)
    hull(s, [[-3.1, Y - 0.26, Y + 0.3, 0.52, 3], [-1.8, Y - 0.42, Y + 0.42, 0.72, 3], [0, Y - 0.46, Y + 0.46, 0.68, 2.8], [1.4, Y - 0.32, Y + 0.36, 0.42, 2.4], [2.7, Y - 0.2, Y + 0.2, 0.24, 2.2], [3.75, Y - 0.06, Y + 0.02, 0.04, 2]], { color: C.main, seg: 24 }); hull(s, [[3.0, Y - 0.17, Y + 0.155, 0.2, 2.1], [3.4, Y - 0.12, Y + 0.09, 0.125, 2.1], [3.8, Y - 0.06, Y + 0.02, 0.03, 2]], { color: C.trim, seg: 14 }); hull(s, [[-0.1, Y + 0.34, Y + 0.44, 0.14, 2.2], [0.5, Y + 0.3, Y + 0.76, 0.28, 2.2], [1.1, Y + 0.24, Y + 0.72, 0.26, 2.2], [1.8, Y + 0.16, Y + 0.34, 0.1, 2.2]], { ...glass, color: '#3a4d63', seg: 16 })
    wings(s, (q) => {
      s.slab([[0.55, Y, -1.1, 1.55, 0.09], [1.4, Y, -1.5, 1.05, 0.065], [2.3, Y - 0.02, -1.95, 0.56, 0.04], [2.62, Y - 0.02, -2.1, 0.36, 0.022]], { color: C.main, seg: 12 }); s.slab([[2.0, Y - 0.013, -1.81, 0.74, 0.056], [2.22, Y - 0.017, -1.92, 0.62, 0.05]], { color: C.trim, seg: 12 }); s.slab([[0.45, Y + 0.02, -3.15, 0.5, 0.05], [1.25, Y + 0.02, -3.5, 0.28, 0.03], [1.4, Y + 0.02, -3.56, 0.16, 0.015]], { color: C.dark, seg: 10 })
      // Intakes beside the cockpit.
      hull(s, [[-1, Y - 0.36, Y + 0.24, 0.24, 3.4], [0.6, Y - 0.36, Y + 0.26, 0.24, 3.4], [0.95, Y - 0.36, Y + 0.24, 0.21, 3.4]], { color: C.main, seg: 14 }, 0.62); s.box([0.32, 0.46, 0.05], { at: [0.62, Y - 0.06, 0.965], color: '#17181d', round: 0.02 })
      s.capsule(0.09, 0.9, { at: [1.75, Y - 0.2, -1.2], rot: [Math.PI / 2, 0, 0], color: C.trim, seg: 10 }); s.box([0.05, 0.16, 0.5], { at: [1.75, Y - 0.1, -1.3], color: C.dark, round: 0.02 }); s.capsule(0.07, 1.2, { at: [2.66, Y - 0.02, -1.9], rot: [Math.PI / 2, 0, 0], color: C.dark, seg: 8 })
      s.group({ at: [0.42, 0, 0], rot: [0, 0, -0.32] }, () => { fin(s, [[Y + 0.2, 0, -2.4, 0.62, 0.05], [Y + 0.95, 0, -2.85, 0.36, 0.035], [Y + 1.2, 0, -3.0, 0.2, 0.018]], { color: C.main, seg: 10 }); fin(s, [[Y + 0.78, 0, -2.74, 0.43, 0.042], [Y + 0.95, 0, -2.85, 0.37, 0.038]], { color: C.trim, seg: 10 }) })
      s.lathe([[0.27, 0], [0.3, 0.16], [0.24, 0.44], [0.2, 0.44], [0.2, 0.1]], { at: [0.3, Y, -3.0], rot: [-Math.PI / 2, 0, 0], color: C.dark, metal: 0.4, seg: 18 }); s.cylinder(0.2, 0.2, 0.02, { at: [0.3, Y, -3.32], rot: [Math.PI / 2, 0, 0], color: C.glow, glow: 2.6, seg: 14 })
      s.tube([[0.5, Y - 0.3, -0.9], [0.62, 0.24, -1.0]], 0.045, { color: '#c9ced6', seg: 7, steps: 1 }); s.cylinder(0.24, 0.24, 0.16, { at: [0.64, 0.24, -1.0], rot: [0, 0, Math.PI / 2], color: RUBBER, seg: 14 }); s.cylinder(0.11, 0.11, 0.18, { at: [0.64, 0.24, -1.0], rot: [0, 0, Math.PI / 2], color: '#c9ced6', seg: 10 })
      flame(s, q > 0 ? 'flame0' : 'flame1', [q * 0.3, Y, -3.42], 0.2, 1.7, C.glow)
    })
    s.tube([[0, Y - 0.25, 1.7], [0, 0.2, 1.78]], 0.04, { color: '#c9ced6', seg: 7, steps: 1 }); s.cylinder(0.2, 0.2, 0.14, { at: [0, 0.2, 1.78], rot: [0, 0, Math.PI / 2], color: RUBBER, seg: 14 })
    return { seat: [0, Y - 0.1, 0.7], exhausts: [[0.3, Y, -3.5], [-0.3, Y, -3.5]], tips: [[[0.62, Y - 0.25, 1.1], 'body'], [[-0.62, Y - 0.25, 1.1], 'body']], flames: ['flame0', 'flame1'] }
  },
}

VEHICLES.helicopter = {
  colors: { main: '#f2a83a', trim: '#fff0d8', dark: DARK, glow: '#ff9a2e' }, roll: 0,
  draw(s, C): Marks {
    const Y = 1.35
    s.joint('body', [0, 0, 0], null)
    hull(s, [[-1.5, Y - 0.1, Y + 0.56, 0.3, 2.5], [-0.9, Y - 0.6, Y + 0.72, 0.68, 2.7], [0.1, Y - 0.72, Y + 0.76, 0.82, 2.7], [1.0, Y - 0.68, Y + 0.6, 0.74, 2.5], [1.55, Y - 0.56, Y + 0.1, 0.5, 2.3], [1.75, Y - 0.44, Y - 0.14, 0.26, 2.2]], { color: C.main, seg: 24 }); hull(s, [[0.32, Y - 0.12, Y + 0.7, 0.8, 2.6], [1.02, Y - 0.16, Y + 0.64, 0.775, 2.5], [1.5, Y - 0.2, Y + 0.28, 0.58, 2.3], [1.7, Y - 0.2, Y, 0.34, 2.2]], { ...glass, seg: 22 }); s.tube([[0, Y + 0.68, 0.98], [0, Y + 0.3, 1.52], [0, Y - 0.2, 1.75]], 0.035, { color: C.main, seg: 7, steps: 6 }); s.mirror((q) => s.tube([[q * 0.79, Y + 0.25, 0.34], [q * 0.77, Y - 0.14, 1.04], [q * 0.4, Y - 0.2, 1.66]], 0.035, { color: C.main, seg: 7, steps: 6 }))
    // Tail boom, fin and engine hump.
    hull(s, [[-4.0, Y + 0.3, Y + 0.5, 0.08, 2.4], [-2.6, Y + 0.16, Y + 0.5, 0.16, 2.4], [-1.2, Y - 0.06, Y + 0.56, 0.3, 2.4]], { color: C.main, seg: 14 }); hull(s, [[-3.02, Y + 0.19, Y + 0.51, 0.148, 2.4], [-2.72, Y + 0.165, Y + 0.515, 0.17, 2.4]], { color: C.trim, seg: 14 }); fin(s, [[Y + 0.2, 0, -4.0, 0.3, 0.05], [Y + 1.05, 0, -4.4, 0.2, 0.035], [Y + 1.16, 0, -4.45, 0.12, 0.018]], { color: C.trim, seg: 10 }); wings(s, () => s.slab([[0.05, Y + 0.4, -3.5, 0.2, 0.03], [0.62, Y + 0.4, -3.58, 0.13, 0.02]], { color: C.trim, seg: 8 })); hull(s, [[-1.2, Y + 0.6, Y + 0.84, 0.24, 2.8], [-0.7, Y + 0.6, Y + 1.0, 0.42, 2.8], [0.3, Y + 0.6, Y + 0.96, 0.38, 2.8], [0.55, Y + 0.6, Y + 0.82, 0.24, 2.6]], { color: C.trim, seg: 16 }); s.mirror((q) => s.cylinder(0.1, 0.12, 0.26, { at: [q * 0.3, Y + 0.8, -1.15], rot: [-Math.PI / 2, 0, 0], color: C.dark, seg: 10 })); s.cylinder(0.07, 0.07, 0.4, { at: [0, Y + 1.1, 0], color: C.dark, seg: 10 })
    s.mirror((q) => { s.capsule(0.055, 2.5, { at: [q * 0.78, 0.06, 0.15], rot: [Math.PI / 2, 0, 0], color: C.dark, seg: 8 }); s.tube([[q * 0.78, 0.06, 1.35], [q * 0.78, 0.1, 1.56], [q * 0.78, 0.24, 1.68]], 0.055, { color: C.dark, seg: 8, steps: 4 }); for (const z of [0.8, -0.5]) s.tube([[q * 0.5, Y - 0.62, z], [q * 0.78, 0.08, z]], 0.04, { color: C.dark, seg: 7, steps: 1 }); s.box([0.03, 0.88, 0.76], { at: [q * 0.815, Y + 0.02, -0.28], color: shade(C.main, -0.1), round: 0.012 }); s.box([0.04, 0.42, 0.52], { at: [q * 0.82, Y + 0.24, -0.28], ...glass, round: 0.016 }); star(s, [q * 0.71, Y - 0.24, -0.9], 0.18, C.trim, [0, q * 0.2, Math.PI / 2]) })
    s.ball([0.14, 0.09, 0.1], { at: [0, Y - 0.66, 1.2], color: WHITE, glow: 2.4, seg: 10 }); s.ball(0.06, { at: [0, Y + 1.2, -4.47], color: RED, glow: 3, seg: 8 })
    blades(s, 'rotor', [0, Y + 1.32, 0], 'y', 4, 2.9, 0.26, C.dark, { tip: C.trim, twist: 0.1, hub: 0.12 }); s.cylinder(0.2, 0.14, 0.14, { at: [0, Y + 1.32, 0], color: C.trim, bone: 'rotor', seg: 14 }); blades(s, 'tailrotor', [0.12, Y + 0.72, -4.3], 'x', 4, 0.5, 0.12, C.dark, { tip: C.glow, twist: 0.3 }); s.cylinder(0.06, 0.06, 0.12, { at: [0.12, Y + 0.72, -4.3], rot: [0, 0, Math.PI / 2], color: C.trim, bone: 'tailrotor', seg: 8 })
    return { seat: [0.3, Y - 0.5, 0.75], pose: 'sit', exhausts: [[0, Y + 0.8, -1.4]], tips: [[[0.5, Y - 0.6, 1.6], 'body'], [[-0.5, Y - 0.6, 1.6], 'body']], rotors: [['rotor', 'y', 26, 0.7], ['tailrotor', 'x', 38, 0.7]] }
  },
}

VEHICLES.starfighter = {
  colors: { main: '#ece6da', trim: '#e2553f', dark: '#3a3f4c', glow: '#5fd8ff' }, roll: 0,
  draw(s, C): Marks {
    // Two long prongs around a round pod, with drooping rear wings.
    const Y = 0.95
    s.joint('body', [0, 0, 0], null); s.joint('gear', [0, Y - 0.1, 0])
    hull(s, [[-2.0, Y - 0.2, Y + 0.28, 0.5, 2.8], [-1.2, Y - 0.32, Y + 0.42, 0.66, 2.7], [-0.2, Y - 0.34, Y + 0.4, 0.62, 2.5], [0.7, Y - 0.26, Y + 0.24, 0.42, 2.3], [1.3, Y - 0.14, Y + 0.08, 0.16, 2.1]], { color: C.main, seg: 24 }); hull(s, [[-0.7, Y + 0.32, Y + 0.46, 0.18, 2.2], [-0.15, Y + 0.22, Y + 0.7, 0.36, 2.2], [0.45, Y + 0.14, Y + 0.56, 0.32, 2.2], [0.95, Y + 0.06, Y + 0.2, 0.12, 2.2]], { ...glass, color: '#2f4663', seg: 18 }); s.torus(0.4, 0.035, { at: [0, Y + 0.27, 0.05], color: C.trim, seg: 18 }); hull(s, [[-2.02, Y + 0.2, Y + 0.46, 0.14], [-1.2, Y + 0.3, Y + 0.6, 0.2], [-0.7, Y + 0.3, Y + 0.5, 0.12]], { color: C.trim, seg: 12 })
    wings(s, (q) => {
      s.slab([[0.45, Y, -0.9, 0.72, 0.13], [1.0, Y - 0.04, -0.85, 0.8, 0.12], [1.25, Y - 0.08, -0.7, 0.9, 0.12]], { color: C.main, seg: 12 }); hull(s, [[-1.75, Y - 0.24, Y + 0.12, 0.18, 2.8], [-1, Y - 0.28, Y + 0.18, 0.24, 2.8], [0.8, Y - 0.22, Y + 0.08, 0.17, 2.8], [2.3, Y - 0.14, Y - 0.02, 0.07, 2.6], [2.6, Y - 0.1, Y - 0.05, 0.03, 2.4]], { color: C.main, seg: 16 }, 1.35); hull(s, [[0.9, Y - 0.22, Y + 0.08, 0.17, 2.8], [1.25, Y - 0.2, Y + 0.05, 0.152, 2.8]], { color: C.trim, seg: 16 }, 1.35)
      s.slab([[1.45, Y - 0.06, -1.05, 0.62, 0.07], [2.2, Y - 0.36, -1.5, 0.42, 0.05], [2.75, Y - 0.62, -1.85, 0.2, 0.025]], { color: C.main, seg: 10 }); s.slab([[1.9, Y - 0.24, -1.32, 0.51, 0.062], [2.12, Y - 0.33, -1.45, 0.45, 0.056]], { color: C.trim, seg: 10 }); fin(s, [[Y + 0.05, -1.35, -1.2, 0.5, 0.045], [Y + 0.72, -1.42, -1.72, 0.24, 0.025]], { color: C.trim, seg: 10 }); s.box([0.02, 0.035, 1.3], { at: [1.57, Y - 0.02, 0], color: C.glow, glow: 3, round: 0.008 })
      s.capsule(0.035, 0.6, { at: [1.35, Y - 0.24, 1.7], rot: [Math.PI / 2, 0, 0], color: C.dark, seg: 7 }); s.ball(0.05, { at: [1.35, Y - 0.24, 2.05], color: C.glow, glow: 4, seg: 8 }); s.lathe([[0.16, 0], [0.2, 0.1], [0.17, 0.34], [0.13, 0.34], [0.12, 0.08]], { at: [1.35, Y - 0.06, -1.62], rot: [-Math.PI / 2, 0, 0], color: C.dark, metal: 0.4, seg: 14 }); s.lathe([[0.2, 0], [0.24, 0.1], [0.2, 0.36], [0.16, 0.36], [0.15, 0.08]], { at: [0.26, Y + 0.04, -1.86], rot: [-Math.PI / 2, 0, 0], color: C.dark, metal: 0.4, seg: 14 })
      flame(s, q > 0 ? 'flame0' : 'flame1', [q * 1.35, Y - 0.06, -1.9], 0.13, 1.2, C.glow); flame(s, q > 0 ? 'flame2' : 'flame3', [q * 0.26, Y + 0.04, -2.14], 0.16, 1.6, C.glow)
      s.tube([[0.5, Y - 0.25, -0.8], [0.62, 0.08, -0.8]], 0.05, { color: C.dark, seg: 6, steps: 1, bone: 'gear' }); s.ball([0.2, 0.05, 0.26], { at: [0.62, 0.05, -0.8], color: C.dark, seg: 10, bone: 'gear' })
    }); s.tube([[0, Y - 0.2, 0.7], [0, 0.08, 0.8]], 0.05, { color: C.dark, seg: 6, steps: 1, bone: 'gear' }); s.ball([0.18, 0.05, 0.24], { at: [0, 0.05, 0.82], color: C.dark, seg: 10, bone: 'gear' })
    return { seat: [0, Y - 0.15, 0], exhausts: [[1.35, Y - 0.06, -2], [-1.35, Y - 0.06, -2]], tips: [[[1.35, Y - 0.24, 2.1], 'body'], [[-1.35, Y - 0.24, 2.1], 'body']], flames: ['flame0', 'flame1', 'flame2', 'flame3'] }
  },
  // The legs fold into the hull once it moves.
  pose(m, v) { m.scale('gear', Math.max(0.001, 1 - clamp((Math.abs(v.speed) - 4) / 8))) },
}

VEHICLES.freighter = {
  colors: { main: '#c9b48c', trim: '#d8663a', dark: '#3b3f4b', glow: '#6fe0ff' }, roll: 0,
  draw(s, C): Marks {
    // A spine with cargo boxes, a blunt head and four big engines.
    const Y = 2.4
    s.joint('body', [0, 0, 0], null).joint('turret', [0, Y + 1.72, 2.4]).joint('barrel', [0, Y + 2.0, 2.7], 'turret'); s.box([1.5, 1.4, 10], { at: [0, Y, -0.6], color: C.dark, round: 0.2, seg: 2 })
    hull(s, [[2.6, Y - 1.2, Y + 1.3, 1.5, 4], [3.4, Y - 1.35, Y + 1.5, 1.75, 4], [5.2, Y - 1.2, Y + 1.2, 1.6, 4], [6.6, Y - 0.85, Y + 0.45, 1.15, 3.6], [7.1, Y - 0.6, Y + 0.1, 0.8, 3.2]], { color: C.main, seg: 24 }); hull(s, [[4.1, Y + 1.0, Y + 1.8, 0.9, 3], [4.5, Y + 0.9, Y + 2.05, 1.0, 3.2], [5.3, Y + 0.8, Y + 1.85, 0.9, 3.2], [5.8, Y + 0.8, Y + 1.2, 0.7, 3]], { color: C.main, seg: 18 }); s.group({ at: [0, Y + 1.5, 5.68], rot: [-0.59, 0, 0] }, () => s.box([1.36, 0.42, 0.12], { color: C.glow, glow: 1.3, round: 0.05 })); s.box([1.5, 0.14, 0.12], { at: [0, Y - 0.2, 7.19], color: C.glow, glow: 2, round: 0.05 }); s.box([3.36, 0.42, 1.0], { at: [0, Y + 0.3, 3.9], color: C.trim, round: 0.08 })
    s.mirror((q) => {
      for (let i = 0; i < 3; i++) { const z = 1.3 - i * 2.1, c = i === 1 ? C.trim : i ? shade(C.main, -0.14) : '#5b8a8f'; s.box([1.42, 1.9, 1.92], { at: [q * 1.36, Y, z], color: c, round: 0.12, seg: 2 }); for (const k of [-0.6, 0, 0.6]) s.box([0.08, 1.7, 0.12], { at: [q * 2.06, Y, z + k], color: shade(c, -0.18), round: 0.03 }); s.box([1.2, 0.08, 0.3], { at: [q * 1.36, Y + 0.96, z], color: C.dark, round: 0.03 }) }
      for (const y of [0.78, -0.78]) { const n = `flame${(q > 0 ? 0 : 1) + (y > 0 ? 0 : 2)}`; s.lathe([[0.4, 0], [0.62, 0.1], [0.66, 0.9], [0.5, 1.5], [0.68, 2.1], [0.56, 2.1], [0.4, 1.6]], { at: [q * 0.98, Y + y, -4.6], rot: [-Math.PI / 2, 0, 0], color: y > 0 ? C.main : shade(C.main, -0.08), seg: 20 }); s.torus(0.64, 0.08, { at: [q * 0.98, Y + y, -6.6], rot: [Math.PI / 2, 0, 0], color: C.dark, seg: 20 }); s.cylinder(0.5, 0.5, 0.04, { at: [q * 0.98, Y + y, -6.35], rot: [Math.PI / 2, 0, 0], color: C.glow, glow: 3, seg: 18 }); flame(s, n, [q * 0.98, Y + y, -6.5], 0.46, 2.6, C.glow) }
      s.slab([[0.7, Y + 0.6, -4.9, 0.9, 0.16], [2.4, Y + 1.0, -5.3, 0.6, 0.1], [2.9, Y + 1.1, -5.4, 0.3, 0.05]].map(([x, y, z, c, t]) => [q * x!, y!, z!, c!, t!] as const), { color: C.trim, seg: 10 }); s.ball(0.12, { at: [q * 3.0, Y + 1.12, -5.4], color: q > 0 ? RED : '#6fe88a', glow: 3, seg: 8 }); s.cylinder(0.16, 0.16, 2.0, { at: [q * 1.78, Y - 0.7, 5.6], rot: [Math.PI / 2, 0, 0], color: C.dark, seg: 12 }); s.ball(0.12, { at: [q * 1.78, Y - 0.7, 6.62], color: C.glow, glow: 3, seg: 8 }); for (const z of [3.6, -3.4]) { s.tube([[q * 1.1, Y - 1.0, z], [q * 1.6, 0.3, z]], 0.14, { color: C.dark, seg: 8, steps: 1 }); s.box([0.8, 0.2, 1.1], { at: [q * 1.64, 0.12, z], color: C.dark, round: 0.08 }) }
    })
    s.paint({ bone: 'turret' }); s.cylinder(0.6, 0.5, 0.3, { at: [0, Y + 1.62, 2.4], color: C.dark, seg: 18 }); s.ball([0.52, 0.42, 0.56], { at: [0, Y + 1.86, 2.4], color: C.trim, seg: 18 }); s.mirror((q) => { s.cylinder(0.09, 0.08, 1.4, { at: [q * 0.24, Y + 2.0, 3.3], rot: [Math.PI / 2, 0, 0], color: C.dark, bone: 'barrel', seg: 10 }); s.cylinder(0.12, 0.12, 0.22, { at: [q * 0.24, Y + 2.0, 4.0], rot: [Math.PI / 2, 0, 0], color: C.main, bone: 'barrel', seg: 10 }) })
    return { seat: [0, Y + 0.9, 5], pose: 'sit', exhausts: [[0.98, Y, -6.7], [-0.98, Y, -6.7]], tips: [[[0.24, Y + 2, 4.15], 'barrel'], [[-0.24, Y + 2, 4.15], 'barrel']], flames: ['flame0', 'flame1', 'flame2', 'flame3'] }
  },
}

VEHICLES.airship = {
  colors: { main: '#e9a13c', trim: '#fff0d8', dark: '#6b4430', glow: '#ffc64a' }, roll: 0,
  draw(s, C): Marks {
    const Y = 4.35
    s.joint('body', [0, 0, 0], null)
    // Striped envelope: rings coloured in pairs.
    const R: [number, number][] = [[-5.6, 0.2], [-5.1, 0.72], [-4.2, 1.22], [-3, 1.62], [-1.5, 1.88], [0, 1.95], [1.5, 1.88], [3, 1.62], [4.2, 1.18], [5.0, 0.68], [5.45, 0.18]]
    for (let k = 0; k < 8; k++) { const m = ((k + 0.5) / 8) * TAU; s.loft(R.map(([z, r]) => { const w = r * 0.415; return { at: [Math.cos(m) * r * 0.62, Y + Math.sin(m) * r * 0.62, z] as Vec3, w: Math.max(0.05, w), d: Math.max(0.05, w) } }), { color: k % 2 ? C.main : C.trim, seg: 12, rough: 0.55 }) }
    s.ball([0.5, 0.5, 0.4], { at: [0, Y, 5.25], color: C.dark, seg: 14 }); s.torus(2.03, 0.05, { at: [0, Y, 0], rot: [Math.PI / 2, 0, 0], color: C.dark, seg: 28 }); for (const z of [-2.6, 2.6]) s.torus(1.8, 0.045, { at: [0, Y, z], rot: [Math.PI / 2, 0, 0], color: C.dark, seg: 28 })
    for (let i = 0; i < 4; i++) s.group({ at: [0, Y, 0], rot: [0, 0, (i / 4) * TAU] }, () => { s.slab([[0.7, 0, -4.4, 0.95, 0.07], [1.7, 0, -4.9, 0.78, 0.05], [2.25, 0, -5.2, 0.44, 0.03]], { color: C.main, seg: 10 }); s.slab([[1.85, 0, -4.98, 0.73, 0.056], [2.1, 0, -5.12, 0.56, 0.046]], { color: C.trim, seg: 10 }) })
    // Wooden gondola with windows, ropes and two engines.
    hull(s, [[-2.1, 0.5, 1.5, 0.45, 2.8], [-1.7, 0.2, 1.62, 0.72, 3], [0, 0, 1.66, 0.86, 3], [1.5, 0.12, 1.62, 0.74, 2.9], [2.3, 0.6, 1.4, 0.3, 2.5]], { color: C.dark, seg: 20 }); hull(s, [[-2.0, 1.5, 1.72, 0.6, 3], [0, 1.6, 1.86, 0.98, 3], [2.1, 1.5, 1.72, 0.56, 3]], { color: C.trim, seg: 16 }); hull(s, [[-1.6, 0.68, 0.8, 0.78, 3], [0, 0.6, 0.74, 0.9, 3], [1.5, 0.64, 0.76, 0.76, 3]], { color: C.main, seg: 14 })
    s.mirror((q) => {
      for (let i = 0; i < 5; i++) s.ball([0.05, 0.2, 0.18], { at: [q * lerp(0.86, 0.72, Math.abs(i - 2) / 2) * 0.99, 1.18, -1.1 + i * 0.55], color: C.glow, glow: 1.4, seg: 12 }); for (const z of [-1.5, 0, 1.5]) s.tube([[q * 0.7, 1.7, z], [q * 1.05, Y - 1.45, z * 1.3]], 0.03, { color: '#4a3226', seg: 5, steps: 1 })
      s.box([0.7, 0.1, 0.24], { at: [q * 1.12, 0.95, -0.7], color: C.dark, round: 0.04 }); hull(s, [[-1.3, 0.76, 1.14, 0.14, 2.4], [-0.9, 0.7, 1.2, 0.25, 2.4], [-0.3, 0.72, 1.18, 0.23, 2.4], [0, 0.84, 1.06, 0.1, 2.2]], { color: C.main, seg: 14 }, q * 1.52); blades(s, q > 0 ? 'propL' : 'propR', [q * 1.52, 0.95, -1.36], 'z', 3, 0.6, 0.18, C.trim, { twist: 0.45 }); s.ball([0.1, 0.1, 0.13], { at: [q * 1.52, 0.95, -1.4], color: C.glow, bone: q > 0 ? 'propL' : 'propR', seg: 10 })
    }); s.ball([0.14, 0.14, 0.1], { at: [0, 0.98, 2.24], color: WHITE, glow: 2.4, seg: 10 })
    return { seat: [0, 0.6, 1.2], pose: 'sit', exhausts: [[1.52, 0.95, -1.6], [-1.52, 0.95, -1.6]], tips: [[[0.7, 0.8, 1.4], 'body'], [[-0.7, 0.8, 1.4], 'body']], rotors: [['propL', 'z', 22, 0.4], ['propR', 'z', -22, 0.4]] }
  },
}

// ---- Boats ------------------------------------------------------------------

VEHICLES.speedboat = {
  colors: { main: '#f4ecdc', trim: '#e2553f', dark: DARK, glow: '#4fd8ff' }, roll: -2.4, rumble: 1.4,
  draw(s, C): Marks {
    s.joint('body', [0, 0, 0], null).joint('motor', [0, 0.62, -2.42]).joint('propeller', [0, -0.36, -2.72], 'motor')
    hull(s, [[-2.3, -0.24, 0.66, 0.82, 3.4], [-1, -0.34, 0.68, 0.98, 3], [0.6, -0.34, 0.74, 0.94, 2.6], [1.8, -0.2, 0.86, 0.62, 2.2], [2.6, 0.16, 0.96, 0.24, 2], [2.95, 0.62, 0.98, 0.04, 2]], { color: C.main, seg: 24, rough: 0.25 }); hull(s, [[-2.32, 0.3, 0.52, 0.846, 6], [-1, 0.3, 0.54, 1.005, 6], [0.6, 0.34, 0.6, 0.965, 5], [1.8, 0.46, 0.7, 0.64, 4], [2.62, 0.6, 0.82, 0.25, 3]], { color: C.trim, seg: 20, rough: 0.25 })
    // Cockpit well, foredeck stripe, windscreen, seats.
    hull(s, [[-1.9, 0.5, 0.715, 0.62], [-0.6, 0.5, 0.735, 0.72], [0.45, 0.5, 0.775, 0.66]], { color: '#5a4436', seg: 14 }); s.loft([[0.95, 0.776], [1.8, 0.872], [2.55, 0.96]].map(([z, y]) => ({ at: [0, y!, z!] as Vec3, w: 0.12, d: 0.014, n: 4 })), { color: C.trim, seg: 8 }); s.loft([[-0.7, 0.96, 0.1], [-0.56, 1.0, 0.55], [0, 1.03, 0.8], [0.56, 1.0, 0.55], [0.7, 0.96, 0.1]].map(([x, y, z]) => ({ at: [x!, y!, z!] as Vec3, w: 0.03, d: 0.2, n: 3 })), { ...glass, seg: 8 }); s.mirror((q) => { for (const z of [-0.45, -1.35]) { s.box([0.5, 0.18, 0.46], { at: [q * 0.36, 0.76, z], color: C.trim, round: 0.07, seg: 2 }); s.box([0.5, 0.42, 0.14], { at: [q * 0.36, 1.0, z - 0.26], rot: [-0.18, 0, 0], color: C.trim, round: 0.06, seg: 2 }) } s.tube([[q * 0.62, 0.9, 1.0], [q * 0.5, 1.12, 1.5], [q * 0.18, 1.2, 2.3], [0, 1.2, 2.6]], 0.022, { color: '#c9ced6', metal: 0.6, rough: 0.3, seg: 6, steps: 10 }); s.capsule(0.03, 0.2, { at: [q * 0.72, 0.8, -2.0], rot: [Math.PI / 2, 0, 0], color: '#c9ced6', metal: 0.6, seg: 6 }) }); s.group({ at: [0.36, 0.98, 0.2], rot: [0.9, 0, 0] }, () => s.torus(0.15, 0.022, { color: C.dark, seg: 14 })); s.ball([0.05, 0.05, 0.05], { at: [0.1, 1.24, 2.6], color: '#6fe88a', glow: 2.4, seg: 8 }); s.ball([0.05, 0.05, 0.05], { at: [-0.1, 1.24, 2.6], color: RED, glow: 2.4, seg: 8 })
    s.paint({ bone: 'motor' }); hull(s, [[-2.86, 0.66, 1.1, 0.16, 2.8], [-2.6, 0.6, 1.24, 0.24, 2.8], [-2.36, 0.62, 1.16, 0.2, 2.8]], { color: C.dark, seg: 16 }); hull(s, [[-2.8, 0.86, 0.96, 0.21], [-2.4, 0.86, 0.96, 0.235]], { color: C.trim, seg: 12 }); s.loft([{ at: [0, 0.62, -2.6], w: 0.1, d: 0.16, n: 2.6 }, { at: [0, -0.2, -2.62], w: 0.06, d: 0.13, n: 2.4 }, { at: [0, -0.56, -2.58], w: 0.03, d: 0.1, n: 2.4 }], { color: C.dark, seg: 10 }); s.capsule(0.08, 0.24, { at: [0, -0.36, -2.6], rot: [Math.PI / 2, 0, 0], color: C.dark, seg: 8 }); for (let i = 0; i < 3; i++) s.group({ at: [0, -0.36, -2.78], rot: [0, 0, (i / 3) * TAU] }, () => s.ball([0.05, 0.13, 0.025], { at: [0, 0.12, 0], rot: [0, 0.6, 0], color: C.glow, bone: 'propeller', seg: 8 }))
    return { seat: [0.36, 0.55, -0.45], exhausts: [[0, -0.1, -2.9]], tips: [[[0, 1.1, 2.6], 'body']], rotors: [['propeller', 'z', 40, 0.2]] }
  },
  pose(m, v) { const fast = Math.min(1, Math.abs(v.speed) / 16); m.rot('motor', 0, -v.steer * 0.5, 0); m.shift('body', 0, Math.sin(m.t * 1.7) * 0.05 + fast * 0.12, 0); v.bones.body!.rotation.x -= fast * 0.09 + Math.sin(m.t * 1.3) * 0.02 - Math.sin(m.t * 9) * 0.012 * fast },
}

VEHICLES.boat = {
  colors: { main: '#3f7fa8', trim: '#fff0d8', dark: '#6b4430', glow: '#ffc64a' }, roll: 0.8, rumble: 1.6,
  draw(s, C): Marks {
    s.joint('body', [0, 0, 0], null).joint('flag', [0, 3.1, -0.4])
    hull(s, [[-2.4, -0.3, 0.72, 0.86, 3], [-1, -0.5, 0.7, 1.12, 2.8], [0.8, -0.5, 0.8, 1.1, 2.6], [2, -0.36, 1.05, 0.68, 2.2], [2.75, 0.0, 1.3, 0.16, 2]], { color: C.main, seg: 24 }); hull(s, [[-2.43, 0.62, 0.78, 0.9, 4], [-1, 0.6, 0.76, 1.17, 4], [0.8, 0.7, 0.86, 1.15, 4], [2, 0.95, 1.11, 0.73, 3], [2.8, 1.2, 1.36, 0.18, 2.4]], { color: C.trim, seg: 18 }); hull(s, [[-2.25, 0.5, 0.79, 0.74], [-1, 0.5, 0.775, 1.0], [0.8, 0.5, 0.88, 0.98], [1.9, 0.6, 1.1, 0.6]], { color: C.dark, seg: 16 }); hull(s, [[-2.41, -0.1, 0.08, 0.875, 4], [-1, -0.1, 0.08, 1.13, 4], [0.8, -0.1, 0.08, 1.1, 4], [2.02, -0.06, 0.1, 0.62, 3], [2.62, 0.02, 0.14, 0.2, 2.4]], { color: '#d9583f', seg: 18 })
    // Wheelhouse, chimney, mast, net drum, tyres on the side.
    s.box([1.3, 1.25, 1.35], { at: [0, 1.42, 0.35], color: C.trim, round: 0.1, seg: 2 }); s.box([1.56, 0.12, 1.7], { at: [0, 2.1, 0.38], color: C.main, round: 0.05 }); s.box([1.06, 0.5, 0.06], { at: [0, 1.66, 1.03], ...glass, round: 0.025 }); s.box([0.06, 0.5, 0.05], { at: [0, 1.66, 1.06], color: C.trim, round: 0.015 }); s.mirror((q) => { s.box([0.06, 0.46, 0.44], { at: [q * 0.65, 1.68, 0.58], ...glass, round: 0.025 }); for (const z of [-1.3, 0, 1.0]) s.torus(0.2, 0.075, { at: [q * (z === 1 ? 1.12 : 1.18), 0.42, z], rot: [0, 0, Math.PI / 2], color: RUBBER, seg: 14 }) }); s.cylinder(0.13, 0.11, 0.7, { at: [0.32, 2.45, 0], color: C.dark, seg: 12 }); s.cylinder(0.15, 0.15, 0.16, { at: [0.32, 2.62, 0], color: '#d9583f', seg: 12 }); s.cylinder(0.05, 0.035, 2.4, { at: [0, 2.0, -0.5], color: C.dark, seg: 8 }); s.tube([[0, 2.0, -0.5], [0, 2.7, -2.0]], 0.035, { color: C.dark, seg: 7, steps: 1 }); s.capsule(0.01, 1.6, { at: [0, 1.85, -2.0], color: '#e9dfc9', seg: 5 }); s.cylinder(0.24, 0.24, 0.9, { at: [0, 0.98, -1.85], rot: [0, 0, Math.PI / 2], color: '#c9a45e', seg: 14 }); s.mirror((q) => s.cylinder(0.32, 0.32, 0.07, { at: [q * 0.46, 0.98, -1.85], rot: [0, 0, Math.PI / 2], color: C.main, seg: 14 })); s.box([0.5, 0.36, 0.4], { at: [0.55, 0.96, -1.05], color: '#b5814b', round: 0.04 }); s.torus(0.17, 0.05, { at: [-0.67, 1.3, 0], rot: [0, 0, Math.PI / 2], color: '#ff8a3c', seg: 14 })
    s.ball([0.08, 0.1, 0.08], { at: [0, 3.24, -0.5], color: WHITE, glow: 3, seg: 8 }); lamps(s, 0.5, 2.22, 1.1, [0.08, 0.08, 0.06], WHITE, 2.2); s.group({ at: [-0.02, 3.12, -0.5], rot: [0, Math.PI / 2, 0] }, () => { s.group({ at: [0.28, 0, 0] }, () => sail(s, 0.5, 0.32, 0.06, { color: '#d9583f', bone: 'flag' })) })
    return { seat: [0, 0.5, 0.35], pose: 'sit', exhausts: [[0.32, 2.85, 0]], tips: [[[0, 1.4, 2.8], 'body']] }
  },
  pose(m, v) { m.shift('body', 0, Math.sin(m.t * 1.5) * 0.05, 0); v.bones.body!.rotation.x += Math.sin(m.t * 1.15) * 0.035; v.bones.body!.rotation.z += Math.sin(m.t * 0.9) * 0.04; m.rot('flag', 0, Math.sin(m.t * 3.2) * 0.3, 0) },
}

VEHICLES.sailship = {
  colors: { main: '#8a5a38', trim: '#fff3dc', dark: '#5a3a28', glow: '#ffc64a' }, roll: 1.4,
  draw(s, C): Marks {
    s.joint('body', [0, 0, 0], null).joint('flag', [0, 7.5, -0.3]).joint('main', [0, 6.6, -0.2]).joint('fore', [0, 5.6, 2.0])
    hull(s, [[-3.3, 0.1, 2.1, 0.9, 3.4], [-2.6, -0.4, 1.9, 1.18, 3], [-0.6, -0.75, 1.28, 1.4, 2.6], [1.4, -0.65, 1.3, 1.2, 2.4], [2.9, -0.2, 1.62, 0.62, 2.1], [3.7, 0.7, 1.86, 0.12, 2]], { color: C.main, seg: 26 }); hull(s, [[-3.34, 1.98, 2.16, 0.95, 4], [-2.6, 1.8, 1.98, 1.24, 4], [-0.6, 1.18, 1.36, 1.46, 4], [1.4, 1.2, 1.38, 1.26, 4], [2.9, 1.52, 1.7, 0.67, 3], [3.75, 1.78, 1.94, 0.14, 2.4]], { color: C.trim, seg: 18 }); hull(s, [[-3.32, 1.0, 1.16, 0.94, 5], [-2.6, 0.82, 0.98, 1.215, 5], [-0.6, 0.42, 0.58, 1.415, 5], [1.4, 0.46, 0.62, 1.2, 4], [2.9, 0.86, 1.0, 0.6, 3], [3.5, 1.16, 1.28, 0.22, 2.6]], { color: C.dark, seg: 18 }); hull(s, [[-1.5, 1.2, 1.405, 1.2], [0.8, 1.2, 1.42, 1.18], [2.4, 1.4, 1.6, 0.74]], { color: '#c79a66', seg: 14 }); hull(s, [[-3.2, 1.9, 2.19, 0.82], [-1.75, 1.6, 2.19, 1.14]], { color: '#c79a66', seg: 14 }); s.mirror((q) => { for (let i = 0; i < 4; i++) s.capsule(0.035, 0.34, { at: [q * 1.12, 2.35, -3.1 + i * 0.44], color: C.trim, seg: 6 }); s.capsule(0.04, 1.4, { at: [q * 1.12, 2.52, -2.44], rot: [Math.PI / 2, 0, 0], color: C.trim, seg: 6 }); for (let i = 0; i < 3; i++) { const z = -1.3 + i * 1.05, x = 1.38 - Math.abs(i - 0.6) * 0.06; s.box([0.06, 0.34, 0.36], { at: [q * x, 0.86, z], color: C.dark, round: 0.025 }); s.cylinder(0.1, 0.09, 0.4, { at: [q * (x + 0.12), 0.86, z], rot: [0, 0, q * -Math.PI / 2], color: '#2c2e36', seg: 10 }) } for (let i = 0; i < 2; i++) s.box([0.36, 0.34, 0.06], { at: [q * 0.36, 1.5, -3.34], color: C.glow, glow: 1.5, round: 0.026 }) })
    // Two masts with bellied sails, a bowsprit and lines.
    for (const [z, top, r] of [[-0.4, 7.4, 0.13], [1.8, 6.2, 0.11]] as const) { s.cylinder(r, r * 0.6, top - 1.2, { at: [0, (top + 1.2) / 2, z], color: C.dark, seg: 10, round: 0 }); s.cylinder(0.3, 0.36, 0.34, { at: [0, top * 0.74, z], color: C.main, seg: 12 }) }
    const cloth = (bone: string, z: number, y: number, w: number, h: number, c = C.trim) => { s.capsule(0.05, w * 0.94, { at: [0, y, z + 0.13], rot: [0, 0, Math.PI / 2], color: C.dark, bone, seg: 7 }); s.group({ at: [0, y - 0.03, z + 0.15] }, () => sail(s, w, h, h * 0.3, { color: c, bone, top: 0.86, rough: 0.85, shade: 0.08 })) }
    cloth('main', -0.4, 6.95, 2.2, 1.5); cloth('main', -0.4, 5.2, 3.2, 2.6); s.group({ at: [0, 3.95, 0.63] }, () => s.cylinder(0.42, 0.42, 0.03, { rot: [Math.PI / 2 - 0.05, 0, 0], color: '#d9583f', bone: 'main', seg: 20 })); cloth('fore', 1.8, 5.9, 1.9, 1.3); cloth('fore', 1.8, 4.4, 2.6, 2.1); s.tube([[0, 1.75, 3.3], [0, 2.7, 5.1]], (t) => lerp(0.11, 0.05, t), { color: C.dark, seg: 8, steps: 2 })
    s.group({ at: [0.02, 5.5, 2.1], rot: [0, Math.PI / 2, 0] }, () => { const g: Vec3[] = [[0, 0, 0], [-2.7, -2.75, 0], [-0.7, -3.2, 0]]; s.loft([{ at: g[0]!, w: 0.03, d: 0.02 }, { at: [-1.15, -1.95, 0.12], w: 0.42, d: 0.03, n: 2.4 }, { at: [-1.7, -2.95, 0.06], w: 0.92, d: 0.03, n: 2.4 }], { color: C.trim, bone: 'fore', seg: 10, rough: 0.85 }) })
    for (const [a, b] of [[[0, 7.3, -0.4], [0, 2.3, -3.2]], [[0, 6.1, 1.8], [0, 2.7, 5.0]]] as [Vec3, Vec3][]) s.tube([a, b], 0.018, { color: '#e9dfc9', seg: 4, steps: 1 }); s.mirror((q) => { for (const [z, y] of [[-0.4, 5.3], [1.8, 4.4]] as const) for (const k of [-0.45, 0]) s.tube([[q * 0.12, y, z], [q * 1.24, 1.4, z + k - 0.1]], 0.018, { color: '#e9dfc9', seg: 4, steps: 1 }) }); s.group({ at: [0, 7.68, -0.42], rot: [0, Math.PI / 2, 0] }, () => s.group({ at: [0.42, 0, 0] }, () => sail(s, 0.8, 0.44, 0.1, { color: '#d9583f', bone: 'flag' }))); s.ball([0.14, 0.18, 0.14], { at: [0, 2.62, -3.3], color: C.glow, glow: 3, seg: 10 }); s.group({ at: [0, 2.72, -2.0] }, () => { s.torus(0.26, 0.03, { rot: [Math.PI / 2, 0, 0], color: C.dark, seg: 16 }); for (let i = 0; i < 4; i++) s.box([0.62, 0.03, 0.03], { rot: [0, 0, (i / 4) * Math.PI], color: C.dark, round: 0.01 }); s.box([0.1, 0.5, 0.1], { at: [0, -0.32, -0.08], color: C.dark, round: 0.03 }) })
    return { seat: [0, 2.19, -2.4], pose: 'sit', tips: [[[1.75, 0.86, -0.25], 'body'], [[-1.75, 0.86, -0.25], 'body']] }
  },
  pose(m, v) {
    const p = Math.sin(m.t * 0.9) * 0.035, full = 0.86 + Math.min(1, Math.abs(v.speed) / 8) * 0.2 + Math.sin(m.t * 1.3) * 0.03
    m.shift('body', 0, Math.sin(m.t * 1.1) * 0.09, 0); v.bones.body!.rotation.x += p; v.bones.body!.rotation.z += Math.sin(m.t * 0.7) * 0.05
    m.rot('main', 0, v.steer * 0.25, 0).rot('fore', 0, v.steer * 0.25, 0).scale('main', 1, 1, full).scale('fore', 1, 1, full).rot('flag', 0, Math.sin(m.t * 3) * 0.35, 0)
  },
}
