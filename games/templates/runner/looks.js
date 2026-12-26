import { Rng, shade, TAU } from '@ploot/engine'

// What everything on the course looks like. Each entry draws one model once and
// the stock repeats it. The top of a platform is always at y = 0.
// Colours mean something: teal moves, orange crumbles, big flowers bounce, grass is safe.

export const colors = (theme) => ({
  grass: theme.ground, primary: theme.primary, cream: theme.secondary, accent: theme.accent,
  stone: '#e6c99b', rock: '#c98a5e', band: '#ecc894', wood: '#d39a5f', bark: '#8a5a3c', sand: '#e9a552', steel: '#b9c5d2', gold: '#ffa81c', leather: '#8c5636',
})

/** Grassy island with a flat top. r is its radius. */
function isle(s, C, r, seed) {
  const rng = new Rng(seed * 97 + 5), big = r > 5
  s.cylinder(r * 0.94, r, 0.85, { at: [0, -0.425, 0], color: C.grass, surface: 'grass', round: 0.34, seg: big ? 40 : 28, shade: 0.12 })
  // Soft turf hanging over the edge.
  const n = Math.round(8 + r * 2.4)
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + rng.range(-0.1, 0.1), k = rng.range(0.55, 0.95) * (0.75 + r * 0.05)
    s.ball([k, k * rng.range(0.55, 0.95), k * 0.55], { at: [Math.sin(a) * r * 0.95, -0.42 - rng.range(0, 0.2), Math.cos(a) * r * 0.95], rot: [0, a, 0], color: shade(C.grass, rng.range(-0.1, 0.04)), surface: 'grass', seg: 10, shade: 0.35 })
  }
  // Layered sandstone below, with one pale band.
  s.cylinder(r * 0.76, r * 0.86, r * 0.34, { at: [0, -0.7 - r * 0.15, 0], color: C.rock, round: 0.3, seg: 14, shade: 0.25 })
  s.cylinder(r * 0.8, r * 0.82, r * 0.07, { at: [0, -0.74 - r * 0.2, 0], color: C.band, round: 0.1, seg: 16, shade: 0.05 })
  for (let l = 0; l < 4; l++) {
    const t = l / 4, m = [6, 5, 3, 1][l], ring = r * [0.56, 0.4, 0.2, 0][l], y = -0.75 - r * (0.3 + t * 0.95)
    // Tall rocks of a big island must stay under the grass.
    for (let i = 0; i < m; i++) { const a = (i / m) * TAU + l * 0.8, k = r * [0.62, 0.52, 0.46, 0.4][l] * rng.range(0.9, 1.15), tall = k * rng.range(1.1, 1.5); s.rock([k, tall, k], { at: [Math.sin(a) * ring, Math.min(y, -0.7 - tall * 0.56), Math.cos(a) * ring], seed: seed + l * 11 + i, color: shade(C.rock, rng.range(-0.08, 0.05) - l * 0.035), detail: 2, shade: 0.35 }) }
  }
  // Flowers and tufts stay near the rim, away from the running line.
  const p = Math.round(r * 2.2)
  for (let i = 0; i < p; i++) {
    const a = rng.range(0, TAU), d = r * rng.range(0.68, 0.9), x = Math.sin(a) * d, z = Math.cos(a) * d
    if (rng.chance(0.45)) for (let j = 0; j < 4; j++) s.loft([{ at: [x + rng.range(-0.14, 0.14), -0.03, z + rng.range(-0.14, 0.14)], w: 0.05, d: 0.03 }, { at: [x + rng.range(-0.24, 0.24), rng.range(0.22, 0.42), z + rng.range(-0.24, 0.24)], w: 0.008, d: 0.008 }], { color: shade(C.grass, 0.1), surface: 'leaf', seg: 5, shade: 0.3 })
    else { const h = rng.range(0.16, 0.3), c = rng.pick(['#ffffff', C.primary, '#ffe08a']); s.cylinder(0.018, 0.012, h, { at: [x, h / 2, z], color: '#4f9a3d', surface: 'leaf', seg: 5 }); s.ball([0.1, 0.055, 0.1], { at: [x, h, z], color: c, surface: 'leaf', seg: 8, shade: 0 }); s.ball([0.04, 0.05, 0.04], { at: [x, h + 0.035, z], color: '#ffc83d', surface: 'leaf', seg: 6 }) }
  }
}

function tree(s, C, leaf, seed) {
  const rng = new Rng(seed)
  s.tube([[0, -0.1, 0], [0.06, 0.8, 0.03], [0.2, 1.7, 0.05]], (t) => 0.19 - t * 0.09, { color: C.bark, seg: 8, steps: 5 })
  s.tube([[0.08, 0.9, 0.03], [-0.2, 1.4, 0.05], [-0.42, 1.75, 0]], 0.06, { color: C.bark, seg: 6, steps: 3 })
  for (const [x, y, z, k] of [[0.25, 2.5, 0.05, 2.1], [-0.6, 2.05, 0.1, 1.35], [0.9, 2.1, -0.2, 1.3], [0.1, 2.1, 0.7, 1.35]]) s.puff([k, k * 0.82, k], { at: [x, y, z], seed: seed + Math.round(k * 9), color: shade(leaf, rng.range(-0.05, 0.08)), surface: 'leaf', lumps: 12, detail: 3, shade: 0.42 })
}

/** Flag on its pole for a camp. The cloth is its own model so it can rise. */
function pennant(s, C) {
  s.loft([{ at: [0, 0, 0.06], w: 0.035, d: 0.42 }, { at: [0, -0.02, 0.6], w: 0.035, d: 0.34 }, { at: [0, 0.03, 1.15], w: 0.03, d: 0.2 }, { at: [0, 0, 1.6], w: 0.015, d: 0.03 }].map((r) => ({ ...r, n: 3 })), { color: C.primary, surface: 'leaf', seg: 10, shade: 0.05 })
  s.ball([0.05, 0.13, 0.13], { at: [0, 0, 0.42], color: C.cream, surface: 'leaf', seg: 12 })
}

/** Leather flying cap with goggles, made to sit on the explorer's head bone. h is the height of the head. */
export function flyingCap(s, C, h) {
  const w = h * 0.44, y = h * 0.5, L = C.leather
  s.loft([{ at: [0, y + h * 0.1, -w * 0.06], w: w * 1.12, d: w * 1.1 }, { at: [0, y + h * 0.26, -w * 0.05], w: w * 1.13, d: w * 1.12 }, { at: [0, y + h * 0.42, -w * 0.06], w: w * 0.95, d: w * 0.96 }, { at: [0, y + h * 0.54, -w * 0.08], w: w * 0.5, d: w * 0.52 }], { color: L, seg: 22, rough: 0.6 })
  s.box([w * 0.1, h * 0.04, w * 1.7], { at: [0, y + h * 0.55, -w * 0.1], color: shade(L, -0.12), round: 0.008 })
  // Fluffy lining, back flap and ear flaps with a strap.
  s.torus(w * 1.1, w * 0.13, { at: [0, y + h * 0.13, -w * 0.05], color: C.cream, seg: 24, scale: [1, 1.2, 1] })
  s.loft([{ at: [0, y + h * 0.1, -w * 0.92], w: w * 0.86, d: w * 0.24 }, { at: [0, y - h * 0.22, -w * 0.98], w: w * 0.72, d: w * 0.18 }], { color: L, seg: 12 })
  s.mirror((q) => { s.loft([{ at: [q * w * 1.05, y + h * 0.12, -w * 0.1], w: w * 0.13, d: w * 0.46 }, { at: [q * w * 1.12, y - h * 0.16, 0], w: w * 0.12, d: w * 0.36 }, { at: [q * w * 1.02, y - h * 0.34, w * 0.1], w: w * 0.08, d: w * 0.16 }], { color: shade(L, 0.04), seg: 10 }); s.ball(w * 0.09, { at: [q * w * 1.2, y - h * 0.12, w * 0.02], color: C.gold, metal: 0.4, rough: 0.35, seg: 8 }) })
  // Goggles pushed up on the forehead.
  s.torus(w * 1.14, w * 0.075, { at: [0, y + h * 0.27, -w * 0.05], color: shade(L, -0.2), seg: 24, scale: [1, 1.6, 1] })
  s.mirror((q) => s.group({ at: [q * w * 0.45, y + h * 0.3, w * 1.08], rot: [Math.PI / 2 - 0.28, 0, -q * 0.3] }, () => { s.torus(w * 0.34, w * 0.1, { color: C.gold, metal: 0.35, rough: 0.35, seg: 18 }); s.cylinder(w * 0.32, w * 0.32, w * 0.1, { color: C.accent, glow: 0.35, rough: 0.12, seg: 16 }) }))
}

export function addLooks(stock, theme) {
  const C = colors(theme), add = (name, max, draw, o) => stock.model(name, max, draw, { fine: 0.8, ...o })

  add('isle3a', 36, (s) => isle(s, C, 3, 3)); add('isle3b', 36, (s) => isle(s, C, 3.4, 8))
  add('isle5a', 30, (s) => isle(s, C, 4.6, 4)); add('isle5b', 30, (s) => isle(s, C, 5.4, 12))
  add('isle7', 16, (s) => isle(s, C, 7, 21))

  // Safe stepping stone, radius 1.
  add('pad', 60, (s) => {
    s.cylinder(0.88, 0.98, 0.36, { at: [0, -0.18, 0], color: C.stone, surface: 'rock', round: 0.1, seg: 24, shade: 0.2 })
    s.torus(0.7, 0.045, { at: [0, 0, 0], color: shade(C.stone, -0.2), seg: 28, scale: [1, 0.45, 1] })
    s.cylinder(0.5, 0.52, 0.05, { at: [0, 0.0, 0], color: C.grass, surface: 'grass', seg: 18 })
    s.rock([1.5, 0.9, 1.5], { at: [0, -0.62, 0], seed: 5, color: C.rock, detail: 2 }); s.rock([0.8, 1, 0.8], { at: [0.1, -1.1, 0.05], seed: 9, color: shade(C.rock, -0.08), detail: 2 })
    for (let i = 0; i < 5; i++) { const a = i * 1.26 + 0.4; s.ball([0.24, 0.12, 0.16], { at: [Math.sin(a) * 0.93, -0.1, Math.cos(a) * 0.93], rot: [0, a, 0], color: C.grass, surface: 'grass', seg: 8 }) }
  })

  // Moving raft, radius 1, with a teal rim. Its rotor spins below.
  add('raft', 40, (s) => {
    for (let i = -3; i <= 3; i++) { const x = i * 0.27, w = Math.sqrt(Math.max(0, 0.86 - x * x)) * 2; s.box([0.25, 0.13, w], { at: [x, -0.065, 0], color: shade(C.wood, (i % 2) * 0.06), surface: 'wood', round: 0.03 }) }
    s.torus(0.98, 0.09, { at: [0, -0.07, 0], color: C.accent, seg: 32 })
    s.cylinder(0.3, 0.6, 0.3, { at: [0, -0.28, 0], color: C.cream, seg: 16 }); s.cylinder(0.07, 0.07, 0.4, { at: [0, -0.55, 0], color: C.steel, metal: 0.5, seg: 8 })
    for (let i = 0; i < 4; i++) s.group({ rot: [0, (i / 4) * TAU, 0] }, () => s.ball([0.1, 0.06, 0.1], { at: [0, 0.01, 0.98], color: C.gold, metal: 0.3, rough: 0.35, seg: 10 }))
  })
  add('rotor', 40, (s) => { s.ball(0.12, { color: C.cream, seg: 10 }); for (let i = 0; i < 3; i++) s.group({ rot: [0, (i / 3) * TAU, 0] }, () => s.ball([0.15, 0.025, 0.42], { at: [0, 0, 0.46], rot: [0, 0, 0.3], color: C.accent, seg: 12 })) })

  // Crumbling slab, 2 m wide. Cracks show before anyone steps on it.
  add('crumble', 60, (s) => {
    const g = [[-0.52, -0.5, 0.96, 0.92], [0.5, -0.56, 0.9, 0.82], [-0.58, 0.48, 0.8, 0.96], [0.42, 0.42, 1.06, 1.04]]
    for (const [i, [x, z, w, d]] of g.entries()) s.box([w, 0.3 + (i % 2) * 0.05, d], { at: [x, -0.15 - (i % 2) * 0.025, z], rot: [0, (i - 1.5) * 0.03, 0], color: shade(C.sand, (i % 3) * 0.05 - 0.05), surface: 'rock', round: 0.08, shade: 0.25 })
    for (const [x, z, k] of [[-0.4, -0.3, 0.6], [0.45, 0.35, 0.7], [0.3, -0.5, 0.45]]) s.rock([k, k * 0.9, k], { at: [x, -0.42, z], seed: Math.round(k * 20), color: shade(C.sand, -0.14), detail: 1 })
  })

  // Springy flower that faces the sky, radius 1.5. Its cushion throws the explorer up.
  add('bloom', 40, (s) => {
    for (let ring = 0; ring < 2; ring++) for (let i = 0; i < 9; i++) s.group({ rot: [0, ((i + ring * 0.5) / 9) * TAU, 0] }, () => s.ball([0.36, 0.07, 0.56], { at: [0, -0.14 - ring * 0.1, 1.02 + ring * 0.12], rot: [-0.3 + ring * 0.2, 0, 0], color: shade(C.primary, ring ? -0.1 : 0.1), rough: 0.55, seg: 14, shade: 0.05 }))
    s.lathe([[0, -0.4], [0.7, -0.36], [0.86, -0.2], [0.8, -0.06], [0.5, 0.02], [0, 0.04]], { color: '#ffba3d', seg: 24, shade: 0.25 })
    for (let i = 0; i < 16; i++) { const d = 0.17 * Math.sqrt(i + 0.6), a = i * 2.4; s.ball(0.06, { at: [Math.sin(a) * d, 0.035 - d * d * 0.09, Math.cos(a) * d], color: '#e79a2f', seg: 7 }) }
    s.tube([[0, -0.35, 0], [0.1, -1, 0.05], [-0.06, -1.6, 0], [0, -2.2, 0]], (t) => 0.17 - t * 0.03, { color: shade(C.grass, -0.2), seg: 9, steps: 6 })
    s.mirror((q) => s.loft([{ at: [q * 0.1, -1.7, 0], w: 0.05, d: 0.04 }, { at: [q * 0.5, -1.35, 0.05], w: 0.26, d: 0.04 }, { at: [q * 1.0, -1.45, 0.1], w: 0.03, d: 0.02 }], { color: shade(C.grass, -0.1), seg: 8 }))
    s.rock([1.3, 0.9, 1.3], { at: [0, -2.5, 0], seed: 4, color: C.rock, detail: 2 }); for (let i = 0; i < 5; i++) s.ball([0.3, 0.15, 0.24], { at: [Math.sin(i * 1.3) * 0.42, -2.14, Math.cos(i * 1.3) * 0.42], color: C.grass, surface: 'grass', seg: 8 })
  })

  // Turning wheel: a safe hub and four arms, 4.6 m long.
  add('wheel', 20, (s) => {
    s.cylinder(1.35, 1.55, 0.5, { at: [0, -0.25, 0], color: C.stone, surface: 'rock', round: 0.14, seg: 28 }); s.torus(1.2, 0.07, { at: [0, 0, 0], color: C.accent, scale: [1, 0.5, 1] })
    s.rock([1.8, 1.6, 1.8], { at: [0, -1, 0], seed: 8, color: C.rock, detail: 2 }); s.rock([0.9, 1.4, 0.9], { at: [0, -1.9, 0], seed: 3, color: shade(C.rock, -0.08), detail: 2 })
    for (let i = 0; i < 4; i++) s.group({ rot: [0, (i / 4) * TAU, 0] }, () => {
      for (let k = 0; k < 5; k++) s.box([1.42, 0.2, 0.54], { at: [0, -0.13, 1.8 + k * 0.58], color: shade(C.wood, (k % 2) * 0.07), surface: 'wood', round: 0.05 })
      s.mirror((q) => s.box([0.12, 0.2, 3.1], { at: [q * 0.7, -0.24, 2.95], color: C.accent, round: 0.05 })); s.box([1.55, 0.26, 0.18], { at: [0, -0.13, 4.5], color: C.accent, round: 0.07 })
    })
  })

  // Two metres of bridge, 3.2 m wide.
  add('plank', 90, (s) => {
    for (let k = 0; k < 4; k++) s.box([3.2, 0.17, 0.46], { at: [0, -0.085, -0.75 + k * 0.5], color: shade(C.wood, ((k * 7) % 3) * 0.045 - 0.04), surface: 'wood', round: 0.04 })
    s.mirror((q) => { s.box([0.16, 0.2, 2], { at: [q * 1.35, -0.26, 0], color: C.bark, round: 0.05 }); s.cylinder(0.07, 0.06, 0.55, { at: [q * 1.52, 0.2, 0], color: C.cream, seg: 8 }); s.ball(0.085, { at: [q * 1.52, 0.5, 0], color: C.primary, seg: 8 }) })
  })
  add('slot', 24, (s) => { s.box([3.05, 0.04, 0.24], { at: [0, 0.005, 0], color: '#4a3b3f', round: 0.015 }); s.mirror((q) => s.box([3.1, 0.06, 0.07], { at: [0, 0.012, q * 0.15], color: C.steel, metal: 0.5, rough: 0.4, round: 0.02 })) })
  add('saw', 24, (s) => {
    s.group({ rot: [Math.PI / 2, 0, 0] }, () => {
      s.cylinder(0.74, 0.74, 0.1, { color: C.steel, metal: 0.65, rough: 0.32, seg: 28, round: 0.03 }); s.cylinder(0.3, 0.3, 0.2, { color: C.primary, seg: 18, round: 0.04 }); s.cylinder(0.1, 0.1, 0.26, { color: C.cream, seg: 10 })
      for (let i = 0; i < 14; i++) s.group({ rot: [0, (i / 14) * TAU, 0] }, () => s.loft([{ at: [-0.05, 0, 0.68], w: 0.13, d: 0.045 }, { at: [0.12, 0, 0.98], w: 0.012, d: 0.012 }], { color: shade(C.steel, 0.12), metal: 0.6, rough: 0.3, seg: 6 }))
    })
  })

  // Wall to kick off, 6.6 m tall, with arrows that say so. Its wide faces look to the sides.
  add('kick', 20, (s) => {
    for (let i = 0; i < 3; i++) s.box([1.1 - i * 0.05, 2.2, 4.4 - i * 0.12], { at: [0, 1.1 + i * 2.2, 0], color: shade(C.stone, -0.02 - (i % 2) * 0.05), surface: 'rock', round: 0.16, shade: 0.12 })
    s.box([1.3, 0.3, 4.6], { at: [0, 6.6, 0], color: C.grass, surface: 'grass', round: 0.14 })
    s.mirror((q) => { for (let i = 0; i < 3; i++) for (const f of [1, -1]) s.box([0.09, 0.2, 0.95], { at: [q * 0.54, 1.5 + i * 1.9, f * 0.32], rot: [f * 0.75, 0, 0], color: C.primary, round: 0.04 }) })
  })
  // Rock step, 5.4 m tall with a grass top, 5 m wide and 3.6 m deep. The front looks to -Z.
  add('cliff', 12, (s) => {
    for (let i = 0; i < 3; i++) s.box([4.9 - i * 0.1, 1.85, 3.5 - i * 0.05], { at: [0, -4.6 + i * 1.75, 0], color: shade(C.rock, i * 0.03 - 0.05), round: 0.35, shade: 0.2 })
    s.box([4.94, 0.22, 3.52], { at: [0, -2.05, 0], color: C.band, round: 0.1 }); s.box([5.05, 0.55, 3.65], { at: [0, -0.275, 0], color: C.grass, surface: 'grass', round: 0.2 })
    s.rock([3.6, 3, 2.8], { at: [0, -6.4, 0.1], seed: 6, color: shade(C.rock, -0.08), detail: 2 })
  })
  add('ledge', 12, (s) => { s.box([1.9, 0.3, 1.2], { at: [0, -0.15, 0], color: C.stone, surface: 'rock', round: 0.1 }); s.box([1.2, 0.35, 0.7], { at: [0, -0.4, 0.2], color: C.rock, round: 0.12 }) })

  // Base of an updraft and its turning petals.
  add('fan', 24, (s) => { s.rock([3.4, 2.6, 3.4], { at: [0, -1.5, 0], seed: 14, color: C.rock, detail: 2 }); s.cylinder(1.5, 1.7, 0.4, { at: [0, -0.3, 0], color: C.stone, seg: 26, round: 0.12 }); s.torus(1.5, 0.14, { at: [0, -0.05, 0], color: C.accent }) })
  add('petals', 24, (s) => { s.ball([0.3, 0.2, 0.3], { color: C.primary, seg: 14 }); for (let i = 0; i < 5; i++) s.group({ rot: [0, (i / 5) * TAU, 0] }, () => s.ball([0.34, 0.05, 0.62], { at: [0, 0.02, 0.78], rot: [0, 0, 0.4], color: shade(C.cream, 0.1), seg: 12 })) })

  add('pole', 30, (s) => { s.cylinder(0.55, 0.62, 0.25, { at: [0, 0.1, 0], color: C.cream, seg: 18, round: 0.08 }); s.cylinder(0.075, 0.055, 4.4, { at: [0, 2.3, 0], color: C.wood, seg: 10 }); s.ball(0.15, { at: [0, 4.6, 0], color: C.gold, metal: 0.4, rough: 0.3, seg: 14 }) })
  add('flag', 30, (s) => pennant(s, C))

  add('tree', 60, (s) => tree(s, C, shade(C.grass, -0.12), 5)); add('blossom', 40, (s) => tree(s, C, '#ffb3b8', 9))
  add('bush', 60, (s) => { for (const [x, z, k] of [[0, 0, 1.1], [0.55, 0.2, 0.75], [-0.45, 0.25, 0.7]]) s.puff([k, k * 0.8, k], { at: [x, k * 0.3, z], seed: Math.round(k * 10), color: shade(C.grass, -0.06), surface: 'leaf', lumps: 10, detail: 2, shade: 0.45 }); for (const [x, y, z] of [[0.2, 0.7, 0.3], [-0.3, 0.55, 0.35], [0.6, 0.5, 0.35]]) s.ball(0.07, { at: [x, y, z], color: C.primary, seg: 8 }) })
  add('stone', 60, (s) => { s.rock([1.1, 0.9, 1], { at: [0, 0.22, 0], seed: 3, color: shade(C.band, -0.08), detail: 2 }); s.rock([0.55, 0.45, 0.5], { at: [0.65, 0.1, 0.25], seed: 7, color: shade(C.band, -0.12), detail: 1 }) })

  add('coin', 260, (s) => s.group({ rot: [Math.PI / 2, 0, 0] }, () => { s.lathe([[0, -0.05], [0.25, -0.05], [0.27, -0.08], [0.32, -0.075], [0.34, 0], [0.32, 0.075], [0.27, 0.08], [0.25, 0.05], [0, 0.05]], { color: C.gold, metal: 0.12, rough: 0.35, glow: 0.55, shade: 0, seg: 20 }); s.box([0.085, 0.17, 0.3], { color: '#a8620f', round: 0.03, shade: 0 }) }))
  add('gem', 30, (s) => { s.lathe([[0, -0.55], [0.42, 0.05], [0.42, 0.05], [0.26, 0.34], [0.26, 0.34], [0, 0.34]], { color: C.accent, glow: 0.9, rough: 0.12, seg: 6, shade: 0 }); s.torus(0.62, 0.035, { color: C.gold, glow: 0.6, seg: 24 }) })
  return C
}

/** The goal of a race: two striped posts, a checkered banner between them and a row of pennants. Only made where people play together. */
export function addGate(stock, theme) {
  const C = colors(theme)
  stock.model('gate', 2, (s) => {
    s.mirror((q) => {
      s.cylinder(0.42, 0.5, 0.3, { at: [q * 2.6, 0.12, 0], color: C.stone, surface: 'rock', seg: 16, round: 0.08 })
      for (let i = 0; i < 8; i++) s.cylinder(0.15, 0.15, 0.52, { at: [q * 2.6, 0.5 + i * 0.5, 0], color: i % 2 ? C.cream : C.primary, seg: 12 })
      s.ball(0.27, { at: [q * 2.6, 4.45, 0], color: C.gold, metal: 0.4, rough: 0.3, seg: 14 })
    })
    for (let i = 0; i < 12; i++) for (let k = 0; k < 3; k++) { const x = -2.29 + i * 0.416, bow = (1 - (x / 2.5) ** 2) * 0.22; s.box([0.42, 0.34, 0.07], { at: [x, 3.95 - k * 0.33 - bow, 0], color: (i + k) % 2 ? '#2f3340' : '#fbf6ea', round: 0.012, shade: 0 }) }
    s.tube([[-2.6, 4.25, 0], [0, 4.02, 0], [2.6, 4.25, 0]], 0.05, { color: C.gold, seg: 8, steps: 8 })
    for (let i = 0; i < 9; i++) { const x = -2.1 + i * 0.525, y = 2.94 - (1 - (x / 2.5) ** 2) * 0.22; s.loft([{ at: [x, y, 0], w: 0.2, d: 0.02 }, { at: [x, y - 0.42, 0], w: 0.015, d: 0.015 }], { color: [C.primary, C.gold, C.accent][i % 3], surface: 'leaf', seg: 4, shade: 0 }) }
  }, { fine: 0.8 })
}
