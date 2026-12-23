import { lerp, mix, shade, TAU, type Vec3 } from './math'
import type { RigSculpt } from './rig'
import { blade, defineWeapon, haft, metalLook, pipe, pistolGrip, type WeaponPaint } from './weapons-kit'

// Bows, magic, blades, more guns, things to throw, tools and hand lights.

const P = Math.PI, dark = (c: WeaponPaint['wood'], k = -0.4) => shade(c, k)
const mid3 = (a: Vec3, b: Vec3, t: number): Vec3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
/** Straight thin rod between two points, always the same triangles. */
const rod = (s: RigSculpt, a: Vec3, b: Vec3, r: number, look: object, seg = 6) => s.loft([{ at: a, w: r }, { at: mid3(a, b, 0.5), w: r }, { at: b, w: r }], { seg, ...look })

/** Arrow or bolt along +Z with its nock at z. Nothing is drawn when hidden, but the triangles stay. */
function arrow(s: RigSculpt, C: WeaponPaint, at: Vec3, length: number, hidden: boolean) {
  s.group({ at, scale: hidden ? 0.0001 : 1 }, () => {
    rod(s, [0, 0, 0], [0, 0, length], 0.007, { color: '#d9b98a' })
    s.loft([{ at: [0, 0, length - 0.01], w: 0.02, d: 0.008, n: 1.4 }, { at: [0, 0, length + 0.02], w: 0.022, d: 0.008, n: 1.4 }, { at: [0, 0, length + 0.09], w: 0.002, d: 0.002, n: 1.4 }], { color: C.glow, glow: 1.4, seg: 8 })
    for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU + P / 6; s.group({ rot: [0, 0, a] }, () => { s.brick([0.004, 0.034, 0.11], { at: [0, 0.02, 0.075], color: i ? C.trim : C.main }) }) }
  })
}

defineWeapon('bow', {
  stance: 'bow', bends: true, tip: [0, 0.02, 0.35], root: [0, 0, 0], clips: ['release'], nock: [[0, 0, -0.1], [0, 0.0, -0.5]],
  draw(s, C, k) {
    const t = Math.max(0, k), pt = (a: Vec3, b: Vec3) => mid3(a, b, t), nock: Vec3 = [0, 0, lerp(-0.1, -0.5, t)]
    s.loft([{ at: [0, -0.15, 0.035], w: 0.02, d: 0.024 }, { at: [0, -0.07, 0.005], w: 0.022, d: 0.03 }, { at: [0, 0, -0.004], w: 0.02, d: 0.026 }, { at: [0, 0.07, 0.005], w: 0.022, d: 0.03 }, { at: [0, 0.15, 0.035], w: 0.02, d: 0.024 }], { color: C.trim, seg: 12 })
    for (let i = 0; i < 4; i++) s.torus(0.026, 0.0065, { at: [0, -0.045 + i * 0.03, 0], color: dark(C.wood), seg: 12 })
    s.mirror((q) => {
      const tip = pt([0, q * 0.66, -0.09], [0, q * 0.56, -0.25])
      s.loft([
        { at: [0, q * 0.12, 0.03], w: 0.022, d: 0.02 }, { at: pt([0, q * 0.27, 0.085], [0, q * 0.27, 0.05]), w: 0.024, d: 0.014 }, { at: pt([0, q * 0.43, 0.06], [0, q * 0.42, -0.03]), w: 0.022, d: 0.012 },
        { at: pt([0, q * 0.57, -0.03], [0, q * 0.51, -0.15]), w: 0.018, d: 0.011 }, { at: tip, w: 0.014, d: 0.011 }, { at: pt([0, q * 0.73, -0.075], [0, q * 0.625, -0.28]), w: 0.011, d: 0.011 },
      ], { color: C.wood, seg: 10 })
      s.ball([0.02, 0.03, 0.02], { at: pt([0, q * 0.745, -0.07], [0, q * 0.64, -0.285]), color: C.trim, ...metalLook, seg: 8 }); s.torus(0.024, 0.008, { at: [0, q * 0.155, 0.045], color: C.glow, glow: 1, seg: 12 })
      rod(s, tip, nock, 0.0045, { color: '#f3ead6', shade: 0 })
    })
    arrow(s, C, nock, 0.72, k < 0)
  },
})
defineWeapon('crossbow', {
  stance: 'gun', bends: true, tip: [0, 0.115, 0.5], fore: [0, 0.03, 0.27], clips: ['shoot'],
  draw(s, C, k) {
    const cock = k < 0 ? 0 : 1, nock: Vec3 = [0, 0.112, lerp(0.3, 0.06, cock)]
    s.loft([{ at: [0, 0.02, -0.36], w: 0.03, d: 0.075, n: 3 }, { at: [0, 0.055, -0.2], w: 0.03, d: 0.045, n: 3 }, { at: [0, 0.07, -0.02], w: 0.036, d: 0.042, n: 3.4 }, { at: [0, 0.075, 0.2], w: 0.036, d: 0.034, n: 3.4 }, { at: [0, 0.08, 0.4], w: 0.032, d: 0.03, n: 3 }], { color: C.wood, seg: 14 })
    s.box([0.03, 0.016, 0.42], { at: [0, 0.108, 0.18], color: dark(C.wood), round: 0.006 }); s.box([0.09, 0.075, 0.07], { at: [0, 0.085, 0.4], color: C.trim, ...metalLook, round: 0.02 }); s.torus(0.045, 0.011, { at: [0, 0.07, 0.48], rot: [0, 0, 0], color: C.metal, ...metalLook, seg: 14 })
    s.mirror((q) => {
      const tip: Vec3 = [q * lerp(0.4, 0.34, cock), 0.1, lerp(0.3, 0.2, cock)]
      s.loft([{ at: [q * 0.03, 0.09, 0.41], w: 0.02, d: 0.026 }, { at: [q * 0.18, 0.095, lerp(0.44, 0.42, cock)], w: 0.017, d: 0.025 }, { at: [q * lerp(0.32, 0.29, cock), 0.1, lerp(0.39, 0.32, cock)], w: 0.013, d: 0.022 }, { at: tip, w: 0.011, d: 0.017 }], { color: C.metal, ...metalLook, seg: 10 })
      s.ball(0.021, { at: tip, color: C.trim, ...metalLook, seg: 8 }); rod(s, tip, nock, 0.006, { color: '#f3ead6', shade: 0 }); s.box([0.014, 0.05, 0.09], { at: [q * 0.036, 0.075, 0.02], color: C.trim, round: 0.005 })
    })
    arrow(s, C, nock, 0.36, k < 0); s.box([0.02, 0.035, 0.02], { at: [0, 0.135, 0.04], color: C.dark, round: 0.006 }); pistolGrip(s, -0.07, C, 0.01)
  },
})
defineWeapon('staff', {
  stance: 'upright', tip: [0, 0.86, 0], root: [0, 0.6, 0], clips: ['spell'],
  draw(s, C) {
    s.loft([[-0.86, 0, 0, 0.02], [-0.6, 0.008, 0.01, 0.022], [-0.25, -0.006, 0, 0.022], [0.1, 0.004, -0.008, 0.023], [0.38, -0.006, 0.006, 0.025], [0.6, 0, 0, 0.032], [0.68, 0, 0, 0.036]].map(([y, x, z, w]) => ({ at: [x!, y!, z!] as Vec3, w: w! })), { color: C.wood, seg: 10 })
    for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU + 0.4, c = Math.cos(a), d = Math.sin(a); s.loft([{ at: [c * 0.022, 0.62, d * 0.022], w: 0.018 }, { at: [c * 0.085, 0.72, d * 0.085], w: 0.018 }, { at: [c * 0.108, 0.84, d * 0.108], w: 0.014 }, { at: [c * 0.066, 0.97, d * 0.066], w: 0.007 }, { at: [c * 0.03, 1.01, d * 0.03], w: 0.003 }], { color: shade(C.wood, i % 2 ? 0.06 : -0.06), seg: 8 }) }
    s.ball(0.078, { at: [0, 0.845, 0], color: C.glow, glow: 2.4, seg: 18 }); s.torus(0.04, 0.014, { at: [0, 0.6, 0], color: C.trim, ...metalLook }); s.torus(0.034, 0.011, { at: [0, 0.42, 0], color: C.trim, ...metalLook })
    for (let i = 0; i < 6; i++) s.torus(0.026, 0.0065, { at: [0, -0.09 + i * 0.036, 0], color: C.main, seg: 10 })
    s.ball([0.03, 0.04, 0.03], { at: [0, -0.87, 0], color: C.trim, ...metalLook, seg: 10 })
  },
})
defineWeapon('wand', {
  stance: 'point', tip: [0, 0.01, 0.42], clips: ['spell'],
  draw(s, C) {
    const z = (v: number, w: number, y = 0) => ({ at: [0, y, v] as Vec3, w })
    s.loft([z(-0.1, 0.018), z(-0.06, 0.026), z(0.02, 0.023), z(0.06, 0.027)], { color: C.dark, seg: 12 }); s.loft([z(0.05, 0.021), z(0.18, 0.017, 0.004), z(0.3, 0.014, 0.008), z(0.38, 0.01, 0.01)], { color: C.wood, seg: 10 })
    s.torus(0.026, 0.009, { at: [0, 0, 0.065], rot: [P / 2, 0, 0], color: C.trim, ...metalLook, seg: 14 }); s.ball(0.022, { at: [0, 0, -0.11], color: C.trim, ...metalLook, seg: 10 })
    s.group({ at: [0, 0.01, 0.42] }, () => { s.ball(0.03, { color: C.glow, glow: 3.4, seg: 12 }); for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU + P / 2; s.spike([Math.cos(a) * 0.02, Math.sin(a) * 0.02, 0], [Math.cos(a) * 0.085, Math.sin(a) * 0.085, 0], 0.021, { color: C.glow, glow: 1.8, seg: 5 }) } })
  },
})
defineWeapon('dagger', {
  stance: 'melee', tip: [0, 0.42, 0], root: [0, 0.18, 0], clips: ['stab', 'slash2'],
  draw(s, C) {
    haft(s, -0.07, 0.07, 0.019, C, { wrap: [-0.05, 0.05], knob: true })
    s.loft([{ at: [0, 0.115, -0.085], w: 0.013 }, { at: [0, 0.085, -0.05], w: 0.018 }, { at: [0, 0.08, 0], w: 0.026 }, { at: [0, 0.085, 0.05], w: 0.018 }, { at: [0, 0.115, 0.085], w: 0.013 }], { color: C.trim, ...metalLook, seg: 10 })
    blade(s, [[0.09, 0, 0.034, 0.012], [0.2, 0, 0.044, 0.013], [0.32, 0, 0.03, 0.01], [0.43, 0, 0.002, 0.002]], C.metal); blade(s, [[0.11, 0, 0.01, 0.016], [0.29, 0, 0.007, 0.0135]], C.glow, { glow: 1.6 })
  },
})
defineWeapon('saber', {
  stance: 'melee', tip: [0, 0.98, -0.19], root: [0, 0.35, -0.01], clips: ['slash', 'slash2', 'spin'],
  draw(s, C) {
    haft(s, -0.17, 0.08, 0.02, C, { wrap: [-0.15, 0.06] }); s.ball([0.026, 0.02, 0.028], { at: [0, -0.18, 0], color: C.trim, ...metalLook, seg: 10 })
    s.cylinder(0.07, 0.07, 0.018, { at: [0, 0.095, 0], scale: [0.85, 1, 1.1], color: C.trim, ...metalLook, seg: 18 })
    const rows = (w: number, t: number, off: number, a: number, b: number) => Array.from({ length: 8 }, (_, i) => { const u = lerp(a, b, i / 7); return [0.1 + u * 0.88, -0.2 * u * u + 0.02 + off, w * (u > 0.86 ? 1 - ((u - 0.86) / 0.14) ** 1.4 * 0.93 : 1), t] as const })
    blade(s, rows(0.034, 0.009, 0, 0, 1), C.metal); blade(s, rows(0.009, 0.011, 0.021, 0.02, 0.9), C.glow, { glow: 1.5 })
  },
})
defineWeapon('greatsword', {
  stance: 'two-hand', tip: [0, 1.42, 0], root: [0, 0.6, 0], fore: [0, -0.17, 0], clips: ['overhead', 'sweep', 'slash2'],
  draw(s, C) {
    haft(s, -0.28, 0.1, 0.022, C, { wrap: [-0.25, 0.08] }); s.ball([0.045, 0.045, 0.045], { at: [0, -0.32, 0], color: C.trim, ...metalLook, seg: 12 }); s.ball(0.02, { at: [0.036, -0.32, 0], color: C.glow, glow: 2, seg: 8 })
    s.loft([{ at: [0, 0.18, -0.21], w: 0.02 }, { at: [0, 0.13, -0.1], w: 0.027 }, { at: [0, 0.12, 0], w: 0.045, d: 0.04 }, { at: [0, 0.13, 0.1], w: 0.027 }, { at: [0, 0.18, 0.21], w: 0.02 }], { color: C.trim, ...metalLook, seg: 12 })
    blade(s, [[0.13, 0, 0.055, 0.018], [0.24, 0, 0.06, 0.018], [0.3, 0, 0.086, 0.018], [0.7, 0, 0.09, 0.017], [1.12, 0, 0.082, 0.015], [1.28, 0, 0.06, 0.012], [1.43, 0, 0.003, 0.003]], C.metal)
    s.mirror((q) => { for (let i = 0; i < 3; i++) s.box([0.006, 0.12, 0.022], { at: [q * 0.017, 0.42 + i * 0.2, 0], color: C.glow, glow: 1.8, round: 0.0025 }) })
  },
})
defineWeapon('mace', {
  stance: 'melee', tip: [0, 0.72, 0], root: [0, 0.4, 0], clips: ['overhead', 'slash'],
  draw(s, C) { haft(s, -0.16, 0.52, 0.021, C, { wrap: [-0.12, 0.1], knob: true }); s.ball(0.105, { at: [0, 0.6, 0], color: C.metal, metal: 0.5, rough: 0.42, seg: 16 }); s.torus(0.045, 0.016, { at: [0, 0.5, 0], color: C.trim, ...metalLook }); for (let i = 0; i < 11; i++) { const y = 0.95 - (i / 10) * 1.6, r = Math.sqrt(1 - y * y), a = i * 2.4, d: Vec3 = [Math.cos(a) * r, y, Math.sin(a) * r]; s.spike([d[0] * 0.09, 0.6 + d[1] * 0.09, d[2] * 0.09], [d[0] * 0.175, 0.6 + d[1] * 0.175, d[2] * 0.175], 0.028, { color: C.trim, ...metalLook, seg: 6 }) } },
})
defineWeapon('bat', {
  stance: 'melee', tip: [0, 0.76, 0], root: [0, 0.45, 0], clips: ['sweep', 'slash2'],
  draw(s, C) { s.lathe([[0, -0.19], [0.034, -0.185], [0.034, -0.165], [0.02, -0.14], [0.019, 0.05], [0.026, 0.2], [0.044, 0.42], [0.05, 0.6], [0.05, 0.7], [0.038, 0.755], [0, 0.77]], { color: C.wood, seg: 14 }); for (let i = 0; i < 6; i++) s.torus(0.0205, 0.006, { at: [0, -0.12 + i * 0.03, 0], color: C.main, seg: 10 }); for (const y of [0.36, 0.41]) s.torus(0.0415 + (y - 0.36) * 0.06, 0.006, { at: [0, y, 0], color: C.trim, seg: 14 }) },
})
defineWeapon('scythe', {
  stance: 'two-hand', tip: [0, 0.98, 0.66], root: [0, 0.98, 0.3], fore: [0, 0.34, 0.01], clips: ['sweep', 'overhead'],
  draw(s, C) {
    haft(s, -0.6, 1.05, 0.021, C, { wrap: [-0.1, 0.08], bow: 0.03 }); s.box([0.05, 0.09, 0.07], { at: [0, 1.03, 0], color: C.trim, ...metalLook, round: 0.018 }); s.capsule(0.017, 0.16, { at: [0, 0.34, 0.07], rot: [P / 2, 0, 0], color: dark(C.wood), seg: 8 })
    const arc = (a: number, b: number, w0: number, off: number) => Array.from({ length: 9 }, (_, i) => { const u = lerp(a, b, i / 8); return { at: [0, 1.05 - 0.42 * u * u + off * 0.6 * u, u * 0.74 - off * u] as Vec3, w: 0.009, d: w0 * (1 - u ** 2.2) + 0.003, n: 1.3 } })
    s.loft(arc(0, 1, 0.075, 0), { color: C.metal, metal: 0.7, rough: 0.28, seg: 10, shade: 0 }); s.loft(arc(0.04, 0.95, 0.012, 0.09), { color: C.glow, glow: 1.2, seg: 8 })
  },
})
defineWeapon('sickle', {
  stance: 'melee', tip: [0, 0.36, 0.2], root: [0, 0.32, 0.05], clips: ['slash', 'slash2'],
  draw(s, C) {
    haft(s, -0.1, 0.1, 0.021, C, { wrap: [-0.07, 0.06], knob: true })
    s.loft(Array.from({ length: 10 }, (_, i) => { const u = i / 9, a = -1.9 + u * 3.9; return { at: [0, 0.27 + Math.sin(a) * 0.15, 0.05 + Math.cos(a) * -0.15] as Vec3, w: 0.008, d: 0.03 * (1 - u ** 3) + 0.003, n: 1.3 } }), { color: C.metal, metal: 0.7, rough: 0.28, seg: 10, shade: 0 }); s.torus(0.026, 0.009, { at: [0, 0.105, 0], color: C.trim, ...metalLook, seg: 12 })
  },
})

// ---- Guns ---------------------------------------------------------------------

defineWeapon('sniper', {
  stance: 'gun', tip: [0, 0.1, 0.98], fore: [0, 0.035, 0.32], clips: ['shoot'],
  draw(s, C) {
    s.loft([{ at: [0, 0.03, -0.42], w: 0.034, d: 0.08, n: 3 }, { at: [0, 0.05, -0.3], w: 0.034, d: 0.062, n: 3 }, { at: [0, 0.065, -0.14], w: 0.03, d: 0.04, n: 3 }], { color: C.main, seg: 14 }); s.box([0.05, 0.034, 0.16], { at: [0, 0.125, -0.3], color: C.trim, round: 0.014 }); s.box([0.072, 0.15, 0.028], { at: [0, 0.03, -0.43], color: C.dark, round: 0.012 })
    s.loft([{ at: [0, 0.08, -0.18], w: 0.036, d: 0.05, n: 3.4 }, { at: [0, 0.09, 0.02], w: 0.042, d: 0.054, n: 3.6 }, { at: [0, 0.09, 0.22], w: 0.04, d: 0.046, n: 3.4 }, { at: [0, 0.085, 0.42], w: 0.032, d: 0.036, n: 3 }], { color: C.main, seg: 16 })
    pipe(s, 0.1, 0.38, 0.9, 0.0165, { color: C.dark, metal: 0.45, rough: 0.4 }, 12); pipe(s, 0.1, 0.88, 0.98, 0.032, { color: C.trim, metal: 0.4 }, 14); for (const z of [0.905, 0.94]) s.torus(0.032, 0.007, { at: [0, 0.1, z], rot: [P / 2, 0, 0], color: C.dark, seg: 14 })
    // Scope: big enough to be the first thing you see.
    pipe(s, 0.205, -0.13, 0.17, 0.026, { color: C.dark, rough: 0.4 }); pipe(s, 0.205, 0.13, 0.22, 0.042, { color: C.dark, rough: 0.4 }, 16); pipe(s, 0.205, -0.18, -0.11, 0.036, { color: C.dark, rough: 0.4 }, 16); pipe(s, 0.205, 0.218, 0.226, 0.034, { color: C.glow, glow: 2.2 }, 16); pipe(s, 0.205, -0.188, -0.178, 0.029, { color: '#223042', rough: 0.1 }, 16)
    for (const z of [-0.06, 0.09]) s.box([0.03, 0.07, 0.03], { at: [0, 0.155, z], color: C.trim, round: 0.008 }); s.cylinder(0.016, 0.016, 0.04, { at: [0, 0.236, 0.02], color: C.trim, seg: 10 })
    s.box([0.036, 0.1, 0.09], { at: [0, 0.0, 0.1], color: C.trim, round: 0.012 }); s.mirror((q) => { rod(s, [q * 0.022, 0.06, 0.4], [q * 0.05, 0.035, 0.68], 0.009, { color: C.dark }); s.ball(0.014, { at: [q * 0.05, 0.035, 0.68], color: C.trim, seg: 8 }) })
    s.capsule(0.009, 0.075, { at: [-0.06, 0.1, -0.03], rot: [0, 0, 1.3], color: C.metal, ...metalLook, seg: 8 }); s.ball(0.017, { at: [-0.095, 0.092, -0.03], color: C.metal, ...metalLook, seg: 10 }); pistolGrip(s, -0.075, C, 0.012)
  },
})
defineWeapon('smg', {
  stance: 'gun', tip: [0, 0.095, 0.42], fore: [0, 0.0, 0.2], clips: ['shoot'],
  draw(s, C) {
    s.loft([{ at: [0, 0.09, -0.14], w: 0.036, d: 0.046, n: 3.6 }, { at: [0, 0.095, 0.06], w: 0.041, d: 0.052, n: 3.8 }, { at: [0, 0.095, 0.24], w: 0.038, d: 0.045, n: 3.6 }], { color: C.main, seg: 16 }); pipe(s, 0.095, 0.22, 0.36, 0.03, { color: C.dark, metal: 0.3, rough: 0.45 }); pipe(s, 0.095, 0.35, 0.41, 0.023, { color: C.trim }); pipe(s, 0.095, 0.408, 0.416, 0.013, { color: C.glow, glow: 2 }, 10)
    for (let i = 0; i < 3; i++) s.torus(0.0305, 0.005, { at: [0, 0.095, 0.255 + i * 0.034], rot: [P / 2, 0, 0], color: C.trim, seg: 14 })
    s.loft([{ at: [0, 0.05, 0.075], w: 0.021, d: 0.036, n: 3.4 }, { at: [0, -0.05, 0.088], w: 0.021, d: 0.036, n: 3.4 }, { at: [0, -0.16, 0.125], w: 0.021, d: 0.036, n: 3.4 }], { color: C.trim, seg: 12 }); s.box([0.05, 0.02, 0.085], { at: [0, -0.165, 0.127], rot: [0.3, 0, 0], color: C.dark, round: 0.008 })
    s.capsule(0.018, 0.13, { at: [0, 0.0, 0.215], color: C.dark, seg: 10 }); s.box([0.036, 0.024, 0.22], { at: [0, 0.153, 0.04], color: C.dark, round: 0.009 }); s.box([0.026, 0.034, 0.018], { at: [0, 0.172, 0.13], color: C.trim, round: 0.006 }); s.box([0.032, 0.036, 0.02], { at: [0, 0.172, -0.05], color: C.trim, round: 0.006 })
    s.mirror((q) => { rod(s, [q * 0.026, 0.105, -0.13], [q * 0.026, 0.095, -0.31], 0.008, { color: C.metal, ...metalLook }); s.capsule(0.009, 0.09, { at: [q * 0.042, 0.1, 0.02], rot: [P / 2, 0, 0], color: C.glow, glow: 2.6, seg: 8 }) }); s.box([0.07, 0.12, 0.024], { at: [0, 0.065, -0.315], color: C.dark, round: 0.01 }); pistolGrip(s, -0.06, C, 0.015)
  },
})
defineWeapon('blaster', {
  stance: 'pistol', tip: [0, 0.1, 0.4], fore: [0, -0.02, -0.01], clips: ['shoot'],
  draw(s, C) {
    const z = (v: number, w: number, d = w) => ({ at: [0, 0.1, v] as Vec3, w, d })
    s.loft([z(-0.13, 0.02), z(-0.1, 0.05), z(-0.02, 0.066), z(0.06, 0.06), z(0.13, 0.038), z(0.18, 0.028)], { color: C.main, seg: 18, rough: 0.35 }); pipe(s, 0.1, 0.16, 0.33, 0.017, { color: C.dark }, 12)
    for (const [v, r] of [[0.19, 0.062], [0.235, 0.05], [0.28, 0.038]] as const) s.torus(r, 0.0105, { at: [0, 0.1, v], rot: [P / 2, 0, 0], color: C.trim, rough: 0.35, seg: 18 })
    s.ball(0.034, { at: [0, 0.1, 0.355], color: C.glow, glow: 3, seg: 12 });
    // Seen from behind it needs a flat back and a sight. Round lamps up there look like a face.
    s.cylinder(0.046, 0.052, 0.03, { at: [0, 0.1, -0.115], rot: [P / 2, 0, 0], color: C.dark, round: 0.01, seg: 16 }); s.torus(0.05, 0.008, { at: [0, 0.1, -0.1], rot: [P / 2, 0, 0], color: C.trim, seg: 16 }); s.mirror((q) => { s.box([0.014, 0.026, 0.13], { at: [q * 0.062, 0.112, 0.005], color: C.glow, glow: 1.6, round: 0.006 }); s.box([0.012, 0.03, 0.02], { at: [q * 0.016, 0.172, -0.075], color: C.dark, round: 0.004 }) }); s.box([0.048, 0.016, 0.03], { at: [0, 0.158, -0.075], color: C.dark, round: 0.005 })
    s.group({ at: [0, 0.1, 0.075], rot: [0, 0, P / 2] }, () => s.slab([[0.04, 0, 0.02, 0.055, 0.007], [0.115, 0, -0.045, 0.02, 0.005]], { color: C.trim }))
    s.box([0.04, 0.13, 0.058], { at: [0, -0.02, -0.03], rot: [0.28, 0, 0], color: C.dark, round: 0.018 }); s.torus(0.03, 0.007, { at: [0, 0.03, 0.04], rot: [0, 0, P / 2], color: C.trim, seg: 12 })
  },
})

// ---- Thrown -------------------------------------------------------------------

defineWeapon('grenade', {
  stance: 'upright', colors: { main: '#6f8a52' }, tip: [0, 0.12, 0], clips: ['throw'],
  draw(s, C) { s.group({ scale: 1.35 }, () => {
    s.ball([0.064, 0.078, 0.064], { color: C.main, seg: 16 }); for (const y of [-0.035, 0, 0.035]) s.torus(0.0625 * Math.sqrt(1 - (y / 0.08) ** 2), 0.006, { at: [0, y, 0], color: dark(C.main), seg: 16 }); for (let i = 0; i < 3; i++) s.torus(1, 0.09, { rot: [P / 2, 0, (i / 3) * P], scale: [0.0625, 0.06, 0.077], color: dark(C.main), seg: 16 })
    s.cylinder(0.026, 0.022, 0.045, { at: [0, 0.092, 0], color: C.metal, ...metalLook, seg: 12 }); s.loft([{ at: [0, 0.118, -0.012], w: 0.013, d: 0.006, n: 3 }, { at: [0, 0.115, 0.045], w: 0.013, d: 0.006, n: 3 }, { at: [0, 0.05, 0.08], w: 0.012, d: 0.005, n: 3 }], { color: C.metal, ...metalLook, seg: 8 }); s.torus(0.026, 0.0055, { at: [-0.045, 0.1, 0], rot: [0.5, 0, P / 2], color: C.trim, ...metalLook, seg: 14 }); s.ball(0.014, { at: [0, 0.03, 0.062], color: C.glow, glow: 3, seg: 8 })
  }) },
})
defineWeapon('bomb', {
  stance: 'carry', colors: { main: '#2f3444' }, tip: [0.09, 0.32, 0], fore: [0.17, -0.02, 0], clips: ['throw'],
  draw(s, C) {
    s.ball(0.19, { color: C.main, rough: 0.3, seg: 22 }); s.ball([0.05, 0.03, 0.03], { at: [0.075, 0.1, 0.125], rot: [-0.6, 0.5, 0], color: '#ffffff', rough: 0.2, shade: 0, seg: 10 }); s.cylinder(0.058, 0.055, 0.055, { at: [0, 0.195, 0], color: C.trim, rough: 0.45, seg: 14 })
    s.tube([[0, 0.21, 0], [0.01, 0.26, 0], [0.05, 0.3, 0.01], [0.09, 0.315, 0]], 0.012, { color: '#e8dcc2', seg: 8, steps: 8 }); s.ball(0.026, { at: [0.095, 0.32, 0], color: C.glow, glow: 5, seg: 8 }); for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; s.spike([0.095 + Math.cos(a) * 0.018, 0.32 + Math.sin(a) * 0.018, 0], [0.095 + Math.cos(a) * 0.062, 0.32 + Math.sin(a) * 0.062, 0], 0.011, { color: C.glow, glow: 4, seg: 5 }) }
  },
})
const wrap = (s: RigSculpt, C: WeaponPaint) => {
  for (const [z, x, y] of [[-0.075, 0.048, 0.05], [-0.05, 0.052, 0.058], [-0.022, 0.055, 0.068], [0.008, 0.054, 0.072], [0.038, 0.05, 0.07]] as const) s.torus(1, 0.24, { at: [0, 0, z], rot: [P / 2, 0, 0.12], scale: [x, y, 0.062], color: z > 0 ? C.main : shade(C.main, -0.05), seg: 14 })
  s.box([0.03, 0.12, 0.034], { at: [-0.05, 0.0, 0.03], color: C.main, round: 0.012 }); s.loft([{ at: [0.045, -0.02, -0.08], w: 0.014, d: 0.004, n: 3 }, { at: [0.07, -0.035, -0.13], w: 0.013, d: 0.004, n: 3 }, { at: [0.06, -0.06, -0.18], w: 0.011, d: 0.004, n: 3 }], { color: C.trim, seg: 8 }); s.torus(1, 0.26, { at: [0, 0, -0.088], rot: [P / 2, 0, 0], scale: [0.047, 0.049, 0.05], color: C.trim, seg: 14 })
}
defineWeapon('wraps', { stance: 'fists', colors: { main: '#f2e6cf', trim: '#c8452f' }, tip: [0, 0, 0.1], clips: ['jab', 'cross', 'hook', 'uppercut'], draw: (s, C) => wrap(s, C), left: (s, C) => { s.group({ scale: [-1, 1, 1] }, () => wrap(s, C)) } })
const glove = (s: RigSculpt, C: WeaponPaint) => {
  s.loft([{ at: [0, 0, -0.07], w: 0.06, d: 0.062 }, { at: [0, 0, -0.03], w: 0.078, d: 0.082 }, { at: [0, 0, 0.03], w: 0.09, d: 0.1 }, { at: [0, 0, 0.085], w: 0.078, d: 0.092 }, { at: [0, 0, 0.115], w: 0.05, d: 0.062 }], { color: C.main, rough: 0.35, seg: 16 }); s.ball([0.034, 0.036, 0.062], { at: [0.055, 0.072, 0.02], rot: [0.25, -0.2, 0], color: shade(C.main, 0.06), rough: 0.35, seg: 12 })
  s.loft([{ at: [0, 0, -0.15], w: 0.066, d: 0.068 }, { at: [0, 0, -0.07], w: 0.063, d: 0.066 }], { color: C.trim, seg: 16 }); s.torus(0.066, 0.012, { at: [0, 0, -0.15], rot: [P / 2, 0, 0], color: shade(C.trim, -0.1), seg: 16 })
}
defineWeapon('gloves', { stance: 'fists', colors: { main: '#cf3f34', trim: '#f4ead6' }, tip: [0, 0, 0.13], clips: ['jab', 'cross', 'hook', 'uppercut'], draw: (s, C) => { s.group({ scale: [-1, 1, 1] }, () => glove(s, C)) }, left: (s, C) => glove(s, C) })

// ---- Tools --------------------------------------------------------------------

defineWeapon('pickaxe', {
  stance: 'two-hand', tip: [0, 0.6, 0.34], root: [0, 0.4, 0.1], fore: [0, 0.24, 0], clips: ['chop'],
  draw(s, C) {
    haft(s, -0.24, 0.7, 0.022, C, { wrap: [-0.16, 0.06], knob: true }); s.box([0.075, 0.12, 0.09], { at: [0, 0.63, 0], color: C.trim, ...metalLook, round: 0.022 })
    s.loft([[-0.36, 0.5, 0.004, 0.006], [-0.26, 0.585, 0.017, 0.022], [-0.13, 0.635, 0.024, 0.034], [0, 0.65, 0.028, 0.042], [0.13, 0.635, 0.024, 0.034], [0.26, 0.585, 0.017, 0.022], [0.36, 0.5, 0.004, 0.006]].map(([z, y, w, d]) => ({ at: [0, y!, z!] as Vec3, w: w!, d: d!, n: 2.8 })), { color: C.metal, metal: 0.6, rough: 0.35, seg: 12 })
    s.mirror((q) => { s.ball(0.02, { at: [q * 0.036, 0.63, 0], color: C.glow, glow: 1.6, seg: 8 }) })
  },
})
defineWeapon('shovel', {
  stance: 'two-hand', tip: [0, 0.98, 0.03], root: [0, 0.7, 0], fore: [0, 0.3, 0], clips: ['dig'],
  draw(s, C) {
    haft(s, -0.26, 0.62, 0.02, C); s.torus(0.055, 0.015, { at: [0, -0.31, 0], rot: [P / 2, 0, 0], scale: [1, 1, 0.9], color: C.trim, seg: 14 }); s.box([0.09, 0.03, 0.03], { at: [0, -0.355, 0], color: dark(C.wood), round: 0.012 }); s.cylinder(0.03, 0.024, 0.13, { at: [0, 0.6, 0], color: C.metal, ...metalLook, seg: 12 })
    s.loft([{ at: [0, 0.65, 0], w: 0.05, d: 0.018, n: 3 }, { at: [0, 0.68, -0.006], w: 0.105, d: 0.014, n: 3 }, { at: [0, 0.8, -0.014], w: 0.112, d: 0.012, n: 2.8 }, { at: [0, 0.9, -0.004], w: 0.094, d: 0.01, n: 2.4 }, { at: [0, 0.99, 0.024], w: 0.02, d: 0.006 }], { color: C.metal, metal: 0.6, rough: 0.35, seg: 14 }); s.box([0.026, 0.16, 0.026], { at: [0, 0.75, 0.004], color: shade(C.metal, -0.12), metal: 0.6, rough: 0.35, round: 0.012 })
  },
})
defineWeapon('hoe', {
  stance: 'two-hand', tip: [0, 0.72, 0.2], root: [0, 0.6, 0.1], fore: [0, 0.3, 0], clips: ['chop'],
  draw(s, C) {
    haft(s, -0.34, 0.78, 0.02, C, { knob: true }); s.cylinder(0.03, 0.027, 0.09, { at: [0, 0.78, 0], color: C.trim, ...metalLook, seg: 12 }); s.tube([[0, 0.8, 0], [0, 0.835, 0.05], [0, 0.82, 0.12], [0, 0.78, 0.16]], 0.013, { color: C.metal, ...metalLook, seg: 8 })
    s.loft([{ at: [0, 0.79, 0.155], w: 0.06, d: 0.011, n: 4 }, { at: [0, 0.74, 0.175], w: 0.105, d: 0.011, n: 4 }, { at: [0, 0.65, 0.19], w: 0.12, d: 0.008, n: 4 }, { at: [0, 0.625, 0.193], w: 0.12, d: 0.003, n: 4 }], { color: C.metal, metal: 0.6, rough: 0.35, seg: 14 })
  },
})
defineWeapon('wateringcan', {
  stance: 'upright', colors: { main: '#5fa8a0', trim: '#e9b44c' }, tip: [0, -0.02, 0.36], clips: ['water'],
  draw(s, C) {
    s.lathe([[0, -0.37], [0.115, -0.37], [0.125, -0.35], [0.118, -0.24], [0.105, -0.15], [0.085, -0.13], [0, -0.13]], { color: C.main, rough: 0.4, seg: 20 }); s.torus(0.12, 0.013, { at: [0, -0.345, 0], color: C.trim }); s.torus(0.104, 0.012, { at: [0, -0.15, 0], color: C.trim })
    s.tube([[0, -0.16, -0.075], [0, -0.03, -0.1], [0, 0.005, -0.04], [0, 0.005, 0.03], [0, -0.05, 0.085], [0, -0.15, 0.08]], 0.0165, { color: C.trim, seg: 10 })
    s.tube([[0, -0.3, 0.1], [0, -0.24, 0.17], [0, -0.13, 0.25], [0, -0.04, 0.32]], (t) => 0.034 - 0.014 * t, { color: C.main, rough: 0.4, seg: 10 }); s.group({ at: [0, -0.02, 0.335], rot: [0.75, 0, 0] }, () => { s.cylinder(0.022, 0.056, 0.045, { color: C.trim, seg: 14 }); s.cylinder(0.05, 0.05, 0.008, { at: [0, 0.024, 0], color: C.dark, seg: 14 }); for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; s.ball(0.007, { at: [Math.cos(a) * 0.03, 0.029, Math.sin(a) * 0.03], color: '#9fe0ff', glow: 1, seg: 8 }) } })
  },
})
defineWeapon('rod', {
  stance: 'rod', bends: true, colors: { main: '#c8452f' }, tip: [0, 1.62, 0.02], root: [0, 0.6, 0], clips: ['castline'],
  draw(s, C, k) {
    const t = Math.max(0, k), y = [0.16, 0.5, 0.85, 1.2, 1.45, 1.62], bend = (v: number): Vec3 => { const u = v / 1.62; return [0, v - t * u ** 4 * 0.32, 0.02 + t * u ** 2.6 * 0.62] }
    s.loft([{ at: [0, -0.24, 0], w: 0.024 }, { at: [0, -0.1, 0], w: 0.021 }, { at: [0, 0.06, 0], w: 0.022 }], { color: '#d9a866', rough: 0.9, seg: 10 }); s.ball(0.03, { at: [0, -0.25, 0], color: C.trim, seg: 10 }); s.loft([{ at: [0, 0.05, 0], w: 0.0175 }, { at: [0, 0.18, 0], w: 0.016 }], { color: C.dark, seg: 10 })
    s.loft([{ at: [0, 0.15, 0], w: 0.0135 }, ...y.map((v) => ({ at: bend(v), w: 0.0135 - (v / 1.62) * 0.0085 }))], { color: C.main, seg: 8 })
    for (const v of [0.5, 0.85, 1.2, 1.6]) { const p = bend(v); s.torus(0.019 - v * 0.005, 0.0042, { at: [p[0], p[1], p[2] - 0.025], rot: [0.3, 0, 0], color: C.metal, ...metalLook, seg: 10 }) }
    // Reel hangs under the rod.
    s.group({ at: [0, 0.13, -0.07], rot: [0, 0, P / 2] }, () => { s.cylinder(0.048, 0.048, 0.02, { at: [0, 0.028, 0], color: C.trim, seg: 16 }); s.cylinder(0.048, 0.048, 0.02, { at: [0, -0.028, 0], color: C.trim, seg: 16 }); s.cylinder(0.034, 0.034, 0.04, { color: '#efe6d2', seg: 14 }); s.box([0.014, 0.012, 0.085], { at: [0, 0.05, 0.02], color: C.metal, ...metalLook, round: 0.005 }); s.ball(0.0165, { at: [0, 0.066, 0.055], color: C.dark, seg: 8 }) }); s.box([0.012, 0.05, 0.03], { at: [0, 0.13, -0.025], color: C.metal, round: 0.004 })
  },
})
const clubShaft = (s: RigSculpt, C: WeaponPaint, to: number) => { s.loft([{ at: [0, -0.18, 0], w: 0.017 }, { at: [0, 0.12, 0], w: 0.014 }], { color: C.dark, seg: 10 }); s.loft([{ at: [0, 0.11, 0], w: 0.0095 }, { at: [0, to, 0], w: 0.0075 }], { color: C.metal, ...metalLook, seg: 8 }) }
defineWeapon('putter', {
  stance: 'club', tip: [0, 0.84, 0.04], root: [0, 0.8, 0.04], fore: [0, -0.1, 0], clips: ['putt'],
  draw(s, C) { clubShaft(s, C, 0.8); s.box([0.045, 0.05, 0.17], { at: [0, 0.835, 0.045], color: C.trim, ...metalLook, round: 0.014 }); s.box([0.012, 0.036, 0.13], { at: [0.022, 0.835, 0.045], color: C.main, round: 0.005 }); s.box([0.02, 0.012, 0.02], { at: [0, 0.807, 0.045], color: C.glow, glow: 1.6, round: 0.004 }) },
})
defineWeapon('club', {
  stance: 'club', tip: [0, 0.98, 0.06], root: [0, 0.92, 0.05], fore: [0, -0.1, 0], clips: ['swing'],
  draw(s, C) { clubShaft(s, C, 0.93); s.loft([{ at: [0, 0.93, -0.01], w: 0.02, d: 0.02 }, { at: [0, 0.955, 0.04], w: 0.052, d: 0.032 }, { at: [0, 0.965, 0.1], w: 0.056, d: 0.034 }, { at: [0, 0.96, 0.15], w: 0.03, d: 0.022 }], { color: C.trim, rough: 0.3, seg: 14 }); s.box([0.014, 0.042, 0.08], { at: [0.05, 0.962, 0.08], color: C.main, round: 0.006 }) },
})
defineWeapon('net', {
  stance: 'two-hand', tip: [0, 1.1, 0], root: [0, 0.9, 0], fore: [0, 0.26, 0], clips: ['sweep'],
  draw(s, C) {
    haft(s, -0.3, 0.72, 0.019, C, { wrap: [-0.12, 0.06], knob: true }); s.group({ at: [0, 0.92, 0], rot: [0, 0, P / 2] }, () => { s.torus(0.2, 0.013, { color: C.trim, seg: 22 }) })
    // Mesh bag: thin hoops and cords, sagging to the back.
    const at = (u: number, a: number): Vec3 => { const r = 0.19 * Math.sqrt(1 - u ** 2.2) + 0.012; return [-u * 0.34, 0.92 + Math.cos(a) * r - u * u * 0.08, Math.sin(a) * r] }
    for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU; s.loft([0, 0.3, 0.6, 0.85, 1].map((u) => ({ at: at(u, a), w: 0.0045 })), { color: C.main, seg: 5, shade: 0 }) }
    for (const u of [0.25, 0.5, 0.75]) s.tube(Array.from({ length: 11 }, (_, i) => at(u, (i / 10) * TAU)), 0.0045, { color: C.main, seg: 5, steps: 20, shade: 0 })
  },
})
defineWeapon('mic', {
  stance: 'mic', tip: [0, 0.15, 0], clips: ['point'],
  draw(s, C) { s.loft([{ at: [0, -0.15, 0], w: 0.018 }, { at: [0, 0.02, 0], w: 0.022 }, { at: [0, 0.09, 0], w: 0.03 }], { color: C.dark, seg: 12 }); s.torus(0.036, 0.0095, { at: [0, 0.1, 0], color: C.trim, ...metalLook, seg: 14 }); s.ball([0.047, 0.05, 0.047], { at: [0, 0.14, 0], color: C.metal, metal: 0.5, rough: 0.5, seg: 14 }); for (let i = 0; i < 3; i++) s.torus(0.047 * Math.sqrt(1 - ((i - 1) * 0.45) ** 2), 0.004, { at: [0, 0.14 + (i - 1) * 0.022, 0], color: C.dark, seg: 14 }); s.box([0.012, 0.024, 0.01], { at: [0, 0.01, 0.022], color: C.glow, glow: 2, round: 0.003 }) },
})

// ---- Hand lights. Put a light at weapon.tip to make them shine. ---------------

defineWeapon('torch', {
  stance: 'torch', tip: [0, 0.5, 0], root: [0, 0.3, 0], clips: ['slash', 'slash2'],
  draw(s, C) {
    haft(s, -0.22, 0.3, 0.021, C, { wrap: [-0.09, 0.05] }); s.loft([{ at: [0, 0.22, 0], w: 0.026 }, { at: [0, 0.29, 0], w: 0.046 }, { at: [0, 0.35, 0], w: 0.05 }], { color: '#4c3526', seg: 12 }); for (const y of [0.25, 0.33]) s.torus(0.036 + (y - 0.25) * 0.2, 0.0085, { at: [0, y, 0], color: C.trim, ...metalLook, seg: 14 })
    const f = (x: number, z: number, h: number, w: number, color: object | string, glow: number) => s.loft([{ at: [x * 0.5, 0.33, z * 0.5], w: w * 0.55 }, { at: [x, 0.33 + h * 0.3, z], w }, { at: [x * 0.7 + 0.008, 0.33 + h * 0.62, z * 0.7], w: w * 0.6 }, { at: [x * 0.2 + 0.02, 0.33 + h, z * 0.2], w: 0.004 }], { color: color as string, glow, seg: 9 })
    const hot = mix(C.glow, '#fff1b0', 0.65); f(0, 0, 0.33, 0.066, C.glow, 1.5); for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU + 0.5; f(Math.cos(a) * 0.056, Math.sin(a) * 0.056, i % 2 ? 0.2 : 0.25, 0.036, i % 2 ? hot : C.glow, i % 2 ? 2.4 : 1.5) }
  },
})
defineWeapon('lantern', {
  stance: 'upright', tip: [0, -0.2, 0], clips: ['point'],
  draw(s, C) {
    s.torus(0.045, 0.0095, { at: [0, -0.012, 0], rot: [P / 2, 0, 0], color: C.metal, ...metalLook, seg: 16 }); s.cylinder(0.06, 0.018, 0.055, { at: [0, -0.085, 0], color: C.trim, ...metalLook, seg: 14 }); s.cylinder(0.085, 0.07, 0.024, { at: [0, -0.115, 0], color: C.trim, ...metalLook, seg: 16 }); s.cylinder(0.08, 0.088, 0.04, { at: [0, -0.3, 0], color: C.trim, ...metalLook, seg: 16 })
    s.lathe([[0, -0.28], [0.045, -0.28], [0.063, -0.22], [0.06, -0.17], [0.04, -0.128], [0, -0.128]], { color: mix(C.glow, '#fff1b0', 0.45), glow: 2.6, seg: 14 }); for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU + P / 4; rod(s, [Math.cos(a) * 0.072, -0.12, Math.sin(a) * 0.072], [Math.cos(a) * 0.074, -0.29, Math.sin(a) * 0.074], 0.0075, { color: C.dark }) } s.torus(0.071, 0.0055, { at: [0, -0.205, 0], color: C.dark, seg: 16 })
  },
})
defineWeapon('flashlight', {
  stance: 'point', colors: { main: '#e9b44c', glow: '#fff3c4' }, tip: [0, 0, 0.27], clips: ['point'],
  draw(s, C) { s.group({ scale: 1.3 }, () => {
    pipe(s, 0, -0.11, 0.09, 0.027, { color: C.main, rough: 0.45 }); for (let i = 0; i < 4; i++) s.torus(0.0275, 0.0045, { at: [0, 0, -0.05 + i * 0.028], rot: [P / 2, 0, 0], color: C.dark, seg: 14 }); pipe(s, 0, -0.13, -0.1, 0.03, { color: C.dark })
    s.loft([{ at: [0, 0, 0.08], w: 0.028 }, { at: [0, 0, 0.13], w: 0.05 }, { at: [0, 0, 0.185], w: 0.054 }], { color: C.dark, seg: 16 }); s.torus(0.052, 0.009, { at: [0, 0, 0.187], rot: [P / 2, 0, 0], color: C.main, seg: 18 }); pipe(s, 0, 0.186, 0.198, 0.046, { color: C.glow, glow: 4 }, 16); s.box([0.018, 0.012, 0.034], { at: [0, 0.03, 0.045], color: C.trim, round: 0.005 })
  }) },
})
