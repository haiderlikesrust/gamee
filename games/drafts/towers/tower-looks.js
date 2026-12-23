import { TAU } from '@coinop/engine'

// How the posts look. Every entry has a body and may have a top that turns or moves.
// pivot: height the top turns at. muzzle: where shots leave, in the space of the top.
// Surfaces carry photographs (photo.js), colours stay muted.

const STONE = { color: '#a3988a', surface: 'dungeon' }, WOOD = { color: '#866a4e', surface: 'planks' }, OAK = { color: '#5a4635', surface: 'planks' }
const IRON = { color: '#565b61', metal: 0.75, rough: 0.42 }, COPPER = { color: '#9a6a44', metal: 0.75, rough: 0.38 }, BONE = { color: '#c9bda6', rough: 0.7 }
const box = (s, x, y, z, w, h, d, o, rot) => s.box([w, h, d], { at: [x, y, z], rot, round: Math.min(w, h, d) * 0.12, ...o })
/** A beam from a to b. */
function beam(s, a, b, t, o = OAK) { const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d); s.box([t, t, l], { at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], rot: [Math.atan2(-d[1], d[2]), Math.asin(d[0] / l), 0], round: t * 0.15, ...o }) }
const four = (fn) => { for (const x of [1, -1]) for (const z of [1, -1]) fn(x, z) }

function footing(s, h = 0.55) {
  box(s, 0, h / 2 - 0.3, 0, 1.96, h + 0.6, 1.96, STONE)
  four((x, z) => box(s, x * 0.9, h * 0.42 - 0.2, z * 0.9, 0.36, h + 0.55, 0.36, { ...STONE, color: '#8f8577' }))
}
/** Timber frame with a floor and a rail at height y. */
function post(s, y, half = 0.74) {
  four((x, z) => s.cylinder(0.075, 0.1, y - 0.3, { at: [x * half, 0.4 + (y - 0.3) / 2, z * half], ...OAK, seg: 7 }))
  for (const q of [1, -1]) { box(s, q * half, y * 0.62, 0, 0.09, 0.11, half * 2.2, OAK, [0.52 * q, 0, 0]); box(s, 0, y * 0.62, q * half, half * 2.2, 0.11, 0.09, OAK, [0, 0, 0.52 * q]) }
  box(s, 0, y, 0, half * 2.5, 0.13, half * 2.5, WOOD)
  four((x, z) => box(s, x * half * 1.14, y + 0.26, z * half * 1.14, 0.09, 0.5, 0.09, OAK))
  for (const q of [1, -1]) { box(s, q * half * 1.14, y + 0.46, 0, 0.07, 0.08, half * 2.3, WOOD); box(s, 0, y + 0.46, q * half * 1.14, half * 2.3, 0.08, 0.07, WOOD) }
}
/** Round tower of stone with merlons. */
function drumOf(s, y, r) { s.cylinder(r, r * 1.08, y - 0.4, { at: [0, 0.4 + (y - 0.4) / 2, 0], ...STONE, seg: 14 }); s.cylinder(r * 1.16, r * 1.1, 0.2, { at: [0, y, 0], ...STONE, color: '#8f8577', seg: 14 }); for (let i = 0; i < 7; i++) { const a = (i / 7) * TAU; box(s, Math.sin(a) * r * 1.02, y + 0.23, Math.cos(a) * r * 1.02, 0.3, 0.32, 0.2, STONE, [0, a, 0]) } }

function crossbow(s, k, o = {}) {
  const w = 0.82 * k, l = 1.05 * k
  box(s, 0, 0.12, 0.05, 0.17 * k, 0.17 * k, l * 1.35, WOOD); box(s, 0, 0.2 * k + 0.06, l * 0.2, 0.09, 0.05, l * 1.1, IRON)
  s.mirror((q) => { s.tube([[q * 0.06, 0.16, l * 0.52], [q * w * 0.55, 0.17, l * 0.5], [q * w, 0.17, l * 0.22]], (t) => 0.062 * k * (1 - t * 0.55), { ...(o.iron ? IRON : BONE), seg: 6 }); s.tube([[q * w * 0.98, 0.18, l * 0.23], [q * 0.02, 0.19, -l * 0.18]], 0.012, { color: '#e6dcc2', seg: 4, steps: 2 }) })
  s.cylinder(0.02 * k, 0.02 * k, l * 1.05, { at: [0, 0.24 * k + 0.05, l * 0.32], rot: [Math.PI / 2, 0, 0], color: '#6a5440', seg: 5 }); spike(s, [0, 0.24 * k + 0.05, l * 0.82], [0, 0.24 * k + 0.05, l * 1.08], 0.055 * k, { color: '#b9c0c6', metal: 0.7, rough: 0.3, seg: 5 })
}
/** A thin point from a to b. */
export const spike = (s, a, b, r, o) => s.loft([{ at: a, w: r }, { at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], w: r * 0.62 }, { at: b, w: r * 0.05 }], { seg: 6, ...o })
/** Clear ice standing in a ring. */
function ice(s, count, r, tall, seed) { for (let i = 0; i < count; i++) { const a = (i / count) * TAU + seed, h = tall * (0.55 + ((i * 5 + 2) % 7) * 0.075); spike(s, [Math.sin(a) * r, 0.75, Math.cos(a) * r], [Math.sin(a) * r * 1.5, 0.75 + h, Math.cos(a) * r * 1.5], 0.17, { color: i % 2 ? '#a5d3e2' : '#c4e4ee', rough: 0.15, glow: 0.05 }) } }
function basin(s, r, y = 0.95) { s.lathe([[0, y - 0.5], [r * 0.7, y - 0.46], [r * 0.95, y - 0.12], [r, y], [r * 0.88, y], [r * 0.84, y - 0.12], [0, y - 0.13]], { ...STONE, color: '#9aa0a0', seg: 16 }); s.cylinder(r * 0.84, r * 0.84, 0.04, { at: [0, y - 0.09, 0], color: '#5fb4cc', rough: 0.08, glow: 0.12, seg: 16 }) }
function brazier(s, r, y, o) { s.lathe([[0.1, y - 0.42], [r * 0.6, y - 0.36], [r, y], [r * 1.06, y + 0.05], [r * 0.9, y + 0.02], [r * 0.5, y - 0.2], [0, y - 0.24]], { ...o, seg: 14 }); for (let i = 0; i < 7; i++) { const a = i * 2.4, q = r * 0.55 * (i % 3) * 0.5; s.rock(0.24, { at: [Math.sin(a) * q, y - 0.04, Math.cos(a) * q], seed: i, detail: 1, color: '#ff7a2c', glow: 1.6 }) } for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; spike(s, [Math.sin(a) * r, y, Math.cos(a) * r], [Math.sin(a) * r * 1.15, y + 0.34, Math.cos(a) * r * 1.15], 0.05, IRON) } }
function mast(s, y, o = {}) { s.cylinder(0.09, 0.17, y - 0.4, { at: [0, 0.4 + (y - 0.4) / 2, 0], ...OAK, seg: 8 }); four((x, z) => beam(s, [x * 0.7, 0.5, z * 0.7], [x * 0.08, y * 0.52, z * 0.08], 0.1)); for (let i = 0; i < (o.coils ?? 3); i++) s.torus(0.26 - i * 0.03, 0.045, { at: [0, y * 0.6 + i * 0.24, 0], ...COPPER, seg: 14 }) }
function bigDrum(s, r, l, y) { s.group({ at: [0, y, 0], rot: [Math.PI / 2, 0, 0] }, () => { s.cylinder(r, r, l, { color: '#8a3f2a', surface: 'planks', seg: 18 }); for (const q of [1, -1]) { s.cylinder(r * 0.94, r * 0.94, 0.05, { at: [0, (q * l) / 2, 0], color: '#d9c7a2', rough: 0.8, seg: 18 }); s.torus(r * 0.99, 0.045, { at: [0, q * l * 0.44, 0], ...COPPER, seg: 18 }) } }) }
function roofOf(s, y, w, h, color = '#9b5b42') { for (const q of [1, -1]) s.box([w * 0.68, 0.1, w * 1.2], { at: [q * w * 0.29, y + h * 0.5, 0], rot: [0, 0, -q * Math.atan2(h, w * 0.58)], color, surface: 'roof', round: 0.02 }); beam(s, [0, y + h + 0.03, -w * 0.62], [0, y + h + 0.03, w * 0.62], 0.11) }
/** The arm lies along -Z at rest and swings over the top. */
function arm(s, l, k, cup) { beam(s, [0, 0, l * 0.32], [0, 0, -l * 0.72], 0.13 * k, WOOD); box(s, 0, -0.16 * k, l * 0.36, 0.42 * k, 0.46 * k, 0.36 * k, { ...STONE, color: '#7f776c' }); cup(l * 0.72) }
function frame(s, y, k) { for (const q of [1, -1]) { beam(s, [q * 0.36 * k, 0.5, 0.56 * k], [q * 0.34 * k, y, 0], 0.13); beam(s, [q * 0.36 * k, 0.5, -0.56 * k], [q * 0.34 * k, y, 0], 0.13) } s.cylinder(0.055, 0.055, 0.84 * k, { at: [0, y, 0], rot: [0, 0, Math.PI / 2], ...IRON, seg: 8 }); box(s, 0, 0.62, 0, 0.96 * k, 0.12, 1.3 * k, OAK) }

export const TOWER_LOOKS = {
  bolt: {
    base: { pivot: 1.72, muzzle: [0, 0.25, 0.9], body: (s) => { footing(s); post(s, 1.6) }, top: (s) => crossbow(s, 0.95) },
    a: { pivot: 1.95, muzzle: [0.36, 0.35, 0.9], body: (s) => { footing(s, 0.7); post(s, 1.8, 0.8); box(s, 0, 1.9, 0, 0.5, 0.16, 0.5, IRON) }, top: (s) => { box(s, 0, 0.1, -0.05, 0.95, 0.12, 0.24, OAK); for (const q of [1, -1]) s.group({ at: [q * 0.42, 0.12, 0], rot: [0, q * -0.04, 0] }, () => crossbow(s, 0.82)) } },
    b: { pivot: 2.1, muzzle: [0, 0.35, 1.5], body: (s) => { footing(s, 0.6); drumOf(s, 1.95, 0.82) }, top: (s) => { crossbow(s, 1.45, { iron: true }); box(s, 0, 0.1, -0.72, 0.36, 0.34, 0.3, IRON); s.mirror((q) => box(s, q * 0.3, 0.42, 0.35, 0.05, 0.55, 0.7, WOOD, [0, q * 0.12, q * -0.18])) } },
  },
  stone: {
    base: { pivot: 1.62, muzzle: [0, 1, -0.3], swing: true, body: (s) => { footing(s); frame(s, 1.62, 1); for (const [x, z, k] of [[0.72, 0.7, 0.34], [0.8, 0.36, 0.26], [-0.76, 0.72, 0.3]]) s.rock(k, { at: [x, 0.66, z], seed: x * 9, detail: 1, color: '#8d867b', surface: 'rock' }) }, top: (s) => arm(s, 1.5, 1, (l) => s.lathe([[0, -0.06], [0.2, 0], [0.24, 0.1], [0.2, 0.1], [0, 0.03]], { at: [0, 0.06, -l], ...IRON, seg: 10 })) },
    a: { pivot: 1.72, muzzle: [0, 1.1, -0.3], swing: true, body: (s) => { footing(s, 0.65); frame(s, 1.72, 1.05); for (const [x, z] of [[0.72, 0.68], [0.76, 0.2], [-0.74, 0.66]]) { s.lathe([[0, 0.6], [0.14, 0.62], [0.19, 0.78], [0.12, 0.93], [0.14, 0.98], [0, 0.96]], { at: [x, 0.05, z], color: '#a4633f', rough: 0.6, seg: 10 }); s.ball(0.075, { at: [x, 1.04, z], color: '#ff8a34', glow: 4, seg: 8 }) } }, top: (s) => arm(s, 1.6, 1.05, (l) => { s.lathe([[0, -0.08], [0.2, 0], [0.27, 0.16], [0.21, 0.16], [0, 0.02]], { at: [0, 0.06, -l], ...COPPER, seg: 12 }); s.ball([0.17, 0.1, 0.17], { at: [0, 0.18, -l], color: '#ff8a34', glow: 3, seg: 10 }) }) },
    b: { pivot: 2.02, muzzle: [0, 1.4, -0.4], swing: true, body: (s) => { footing(s, 0.75); frame(s, 2.02, 1.22); for (const [x, z, k] of [[0.8, 0.76, 0.5], [0.84, 0.22, 0.38], [-0.82, 0.74, 0.46], [-0.86, 0.2, 0.32]]) s.rock(k, { at: [x, 0.9, z], seed: x * 9 + z, detail: 1, color: '#8d867b', surface: 'rock' }) }, top: (s) => { arm(s, 1.95, 1.3, (l) => s.rock(0.5, { at: [0, 0.22, -l], seed: 4, detail: 1, color: '#8d867b', surface: 'rock' })); for (const z of [0.1, -0.5, -0.95]) box(s, 0, 0, z, 0.22, 0.22, 0.08, IRON) } },
  },
  spring: {
    base: { muzzle: [0, 1.2, 0], body: (s) => { footing(s, 0.45); basin(s, 0.78); four((x, z) => { if (x + z) s.rock([0.34, 1.5, 0.3], { at: [x * 0.8, 0.95, z * 0.8], seed: x + 3, detail: 1, color: '#8d9292', surface: 'rock' }) }) } },
    a: { muzzle: [0, 1.7, 0], body: (s) => { footing(s, 0.6); basin(s, 0.86, 1.05); ice(s, 9, 0.52, 1.35, 0.3); ice(s, 5, 0.2, 1.95, 1.1) } },
    b: { muzzle: [0, 1.5, 0], body: (s) => { footing(s, 0.5); basin(s, 0.92, 0.9); basin(s, 0.5, 1.45); s.cylinder(0.12, 0.2, 0.9, { at: [0, 0.95, 0], ...STONE, seg: 8 }); for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU; s.tube([[Math.sin(a) * 0.86, 0.75, Math.cos(a) * 0.86], [Math.sin(a) * 1.02, 1.25, Math.cos(a) * 1.02], [Math.sin(a) * 0.8, 1.42, Math.cos(a) * 0.8]], 0.05, { ...COPPER, seg: 6 }) } } },
  },
  ember: {
    base: { muzzle: [0, 1.75, 0], flame: 0.5, body: (s) => { footing(s); s.cylinder(0.26, 0.4, 0.95, { at: [0, 0.9, 0], ...STONE, seg: 10 }); brazier(s, 0.58, 1.6, IRON) } },
    a: { muzzle: [0, 2.05, 0], flame: 0.55, pale: true, body: (s) => { footing(s, 0.7); s.cylinder(0.3, 0.5, 1.2, { at: [0, 1.1, 0], ...STONE, seg: 6 }); brazier(s, 0.56, 1.95, COPPER); for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU + 0.5; s.tube([[Math.sin(a) * 0.62, 0.7, Math.cos(a) * 0.62], [Math.sin(a) * 0.95, 1.7, Math.cos(a) * 0.95], [Math.sin(a) * 0.55, 2.7, Math.cos(a) * 0.55]], (t) => 0.085 * (1.1 - t * 0.7), { ...IRON, seg: 7 }) } } },
    b: { pivot: 1.85, muzzle: [0, 0.1, 0], flame: 0.25, spin: 1.6, body: (s) => { footing(s, 0.65); s.cylinder(0.24, 0.42, 1.25, { at: [0, 1.05, 0], ...STONE, seg: 10 }); s.cylinder(0.34, 0.3, 0.14, { at: [0, 1.7, 0], ...IRON, seg: 12 }) }, top: (s) => { s.torus(0.72, 0.05, { at: [0, 0.02, 0], ...IRON, seg: 20 }); for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU, x = Math.sin(a) * 0.76, z = Math.cos(a) * 0.76; beam(s, [0, 0, 0], [x, 0, z], 0.07, IRON); s.lathe([[0, -0.12], [0.16, -0.06], [0.23, 0.1], [0.17, 0.09], [0, 0]], { at: [x, 0.04, z], ...COPPER, seg: 9 }); s.ball([0.15, 0.09, 0.15], { at: [x, 0.13, z], color: '#ff7a2c', glow: 3, seg: 8 }) } } },
  },
  storm: {
    base: { muzzle: [0, 3.05, 0], body: (s) => { footing(s); mast(s, 2.7); s.ball(0.17, { at: [0, 2.95, 0], color: '#cdbcff', glow: 3, seg: 12 }); for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU; spike(s, [Math.sin(a) * 0.12, 2.68, Math.cos(a) * 0.12], [Math.sin(a) * 0.36, 3.2, Math.cos(a) * 0.36], 0.045, COPPER) } } },
    a: { muzzle: [0, 3.35, 0], body: (s) => { footing(s, 0.65); mast(s, 3, { coils: 5 }); s.ball(0.17, { at: [0, 3.3, 0], color: '#cdbcff', glow: 3.4, seg: 12 }); for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU + 0.4, x = Math.sin(a) * 0.62, z = Math.cos(a) * 0.62; beam(s, [0, 2.6, 0], [x, 2.75, z], 0.06, IRON); s.ball(0.1, { at: [x, 2.88, z], color: '#cdbcff', glow: 2.6, seg: 9 }) } } },
    b: { muzzle: [0, 3.7, 0], body: (s) => { footing(s, 0.75); four((x, z) => beam(s, [x * 0.76, 0.6, z * 0.76], [x * 0.34, 3, z * 0.34], 0.13)); for (const y of [1.35, 2.1, 2.8]) { const w = 0.86 - y * 0.16; s.torus(w * 1.12, 0.05, { at: [0, y, 0], ...COPPER, seg: 16 }) } box(s, 0, 3.02, 0, 0.86, 0.12, 0.86, IRON); s.rock([0.5, 0.86, 0.5], { at: [0, 3.55, 0], seed: 12, detail: 1, color: '#b49cff', glow: 1.2, rough: 0.15 }); four((x, z) => spike(s, [x * 0.38, 3.05, z * 0.38], [x * 0.3, 4, z * 0.3], 0.055, IRON)) } },
  },
  drum: {
    base: { pivot: 1.35, muzzle: [0, 0, 0], beat: true, body: (s) => { footing(s); four((x, z) => s.cylinder(0.08, 0.1, 1.75, { at: [x * 0.74, 1.3, z * 0.74], ...OAK, seg: 7 })); roofOf(s, 2.1, 1.75, 0.62) }, top: (s) => bigDrum(s, 0.52, 0.75, 0) },
    a: { pivot: 1.5, muzzle: [0, 0, 0], beat: true, body: (s) => { footing(s, 0.7); four((x, z) => { s.cylinder(0.09, 0.11, 1.95, { at: [x * 0.8, 1.45, z * 0.8], ...OAK, seg: 7 }); spike(s, [x * 0.86, 2.3, z * 0.86], [x * 1.12, 2.95, z * 1.12], 0.06, BONE) }); roofOf(s, 2.4, 1.6, 0.8, '#7d3b2e') }, top: (s) => { bigDrum(s, 0.66, 0.85, 0); for (const q of [1, -1]) s.ball([0.13, 0.13, 0.05], { at: [0, 0, q * 0.45], ...COPPER, seg: 10 }) } },
    b: { pivot: 2.05, muzzle: [0, -0.3, 0], beat: true, body: (s) => { footing(s, 0.7); drumOf(s, 1.1, 0.8); four((x, z) => s.cylinder(0.07, 0.09, 1.5, { at: [x * 0.56, 1.85, z * 0.56], ...OAK, seg: 7 })); roofOf(s, 2.55, 1.5, 0.7, '#6a6f58') }, top: (s) => s.lathe([[0, 0.3], [0.14, 0.28], [0.2, 0.14], [0.24, -0.14], [0.37, -0.36], [0.32, -0.38], [0.18, -0.14], [0, 0.1]], { ...COPPER, color: '#b98a4a', seg: 16 }) },
  },
}
// Shared by all posts: the band around the foot, the banner and the marks of a step.
export const trim = (s) => { const y = 0.42, w = 1.02; for (const q of [1, -1]) { s.box([0.09, 0.13, w * 2.08], { at: [q * w, y, 0], color: '#ffffff', metal: 0.85, rough: 0.32 }); s.box([w * 2.08, 0.13, 0.09], { at: [0, y, q * w], color: '#ffffff', metal: 0.85, rough: 0.32 }) } s.ball(0.075, { at: [-0.92, 2.74, -0.92], color: '#ffffff', metal: 0.85, rough: 0.3, seg: 8 }) }
export const pole = (s) => { s.cylinder(0.026, 0.034, 2.4, { at: [-0.92, 1.5, -0.92], color: '#5b4a3a', seg: 6 }) }
/** Drawn around the pole, so it can swing. */
export const cloth = (s) => { s.box([0.8, 0.46, 0.02], { at: [0.42, 0, 0], color: '#ffffff', rough: 0.85, surface: 'fabric', round: 0.004 }); spike(s, [0.78, 0.12, 0], [1.16, 0.2, 0], 0.09, { color: '#ffffff', rough: 0.85, surface: 'fabric', seg: 4 }) }
export const pip = (s) => { s.cylinder(0.12, 0.12, 0.06, { rot: [Math.PI / 2, 0, 0], color: '#3a2c1c', seg: 12 }); s.ball([0.085, 0.085, 0.05], { at: [0, 0, 0.03], color: '#ffc65a', glow: 2.2, seg: 10 }) }
export const SKINS = ['#2f5d86', '#a63a26', '#5c7a35', '#6d4590', '#c08a2e', '#2f7d74', '#b0483c', '#3d4350', '#9a6b45', '#d2c3a2']
