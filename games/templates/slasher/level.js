import { hangPosters } from './posters.js'
import { clamp, fbm, Rng, shade, smooth, TAU, THREE } from '@ploot/engine'

// The ruin: three round courts in a line along +Z, joined by two gates, with a
// great stone ring at the end. Built once in setup(). Metres, y is up.

export const COURTS = [
  { name: 'The Outer Court', at: [0, 0], radius: 14 },
  { name: 'The Pillar Hall', at: [0, 42], radius: 16.5 },
  { name: 'The Sleeping Bowl', at: [0, 91], radius: 22 },
]
/** Middle of each gate, and how far behind it the next court is safe to close. */
export const GATES = [[0, 18.8], [0, 63.6]]
export const SPAWN = [0, 0, -6.5]
const RING = [0, 7.2, 119], RING_R = 9.4
const SNOW = '#f3f7fc', WOOD = '#5a4338'

/** How far a point is outside the walkable ruin, in metres. Negative inside. */
export function outside(x, z) {
  let d = Math.max(Math.abs(x) - 3.6, 8 - z, z - 72)
  for (const c of COURTS) d = Math.min(d, Math.hypot(x - c.at[0], z - c.at[1]) - c.radius)
  return Math.min(d, Math.max(Math.abs(x) - 7, 108 - z, z - 124))
}

export function buildLevel(ctx) {
  const { world, sky, theme } = ctx, stone = theme.secondary, cold = ctx.params.foeGlow, rng = new Rng(5)
  const height = (x, z) => { const o = outside(x, z) - 2.2; return o <= 0 ? 0 : smooth(o / 26) * (7 + fbm(x * 0.03, z * 0.03, 3, 4) * 9) + smooth(o / 8) * 0.9 }
  // height() of a terrain counts from its own middle, not from the world's.
  world.terrain({ size: 230, at: [0, 0, 58], detail: 150, height: (x, z) => height(x, z + 58), surface: 'sand', color: theme.ground })

  for (const [i, c] of COURTS.entries()) { floor(world, c, stone, i); rampart(world, c, i, stone, cold) }
  for (const [z0, z1, seed] of [[14.2, 25.4, 1], [58.6, 69.4, 7]]) corridor(world, z0, z1, stone, seed)
  for (const [x, z] of GATES) {
    world.arch({ at: [x, 0, z], width: 8.4, height: 7.6, depth: 2.6, color: shade(stone, -0.05), trim: shade(stone, 0.08) })
    world.piece('gate snow', (s) => { for (const [w, y, d] of [[6.2, 7.62, 2.7], [3.4, 7.86, 2.2]]) cap(s, w, 0.5, d, [0, y, 0]); s.mirror((k) => cap(s, 1.7, 0.34, 2.9, [k * 3.5, 5.3, 0])) }, [], { at: [x, 0, z], collide: false })
  }

  // The hall keeps its columns: cover from the beast and something to look at.
  for (const [x, z, h, broken] of [[-7.4, 33, 7, false], [7.4, 33, 4.2, true], [-8.2, 42, 3.1, true], [8.2, 42, 7, false], [-7.4, 51, 6.6, false], [7.4, 51, 2.6, true]]) {
    world.pillar({ at: [x, 0, z], height: h, radius: 0.85, broken, seed: h * 10, color: stone })
    // The camera looks over a broken column, so keep it out of the snow on top.
    if (broken) world.physics.add({ kind: 'cylinder', at: [x, h - 0.1, z], radius: 1.3, height: 1, layer: 'world', solid: false })
    world.piece('drift', (s) => { s.puff([4.2, 0.8, 3.6], { at: [0.3, 0.02, -0.4], seed: 3, color: SNOW, detail: 2, shade: 0.05 }); cap(s, broken ? 1.7 : 2.5, 0.42, broken ? 1.7 : 2.5, [0, h + (broken ? 0.18 : 0.06), 0]) }, [], { at: [x, 0, z], turn: z, collide: false })
  }
  world.piece('fallen column', (s) => { for (let i = 0; i < 4; i++) s.cylinder(0.84, 0.84, 1.7, { at: [0, 0.68, i * 1.95 - 3 + (i > 1 ? 0.5 : 0)], rot: [Math.PI / 2, 0, i * 0.4], color: shade(stone, (i % 2) * 0.05 - 0.05), round: 0.12, seg: 18 }); cap(s, 1.3, 0.34, 3.6, [0, 1.42, -2]) }, [{ size: [1.6, 1.4, 7.6] }], { at: [11.6, 0, 47.4], turn: 0.5 })

  // Half buried watchers, older than the walls.
  for (const [x, y, z, turn, tilt, k] of [[-21, -0.6, 13, 2.3, 0.16, 2.9], [23.5, -1.4, 33, -1.9, -0.2, 3.6], [-31, -1, 82, 1.5, 0.12, 4.6]]) world.piece('watcher', (s) => watcher(s, stone, tilt), [{ size: [2, 3, 2] }], { at: [x, height(x, z) + y, z], turn, scale: k })

  greatRing(world, stone, cold, rng)
  hangPosters(ctx)

  // Cliffs behind the walls, so the ruin sits in a valley.
  const rock = shade(stone, -0.12), cliffs = [[[-30, -24], [-22, -31], 12, 1], [[20, -31], [31, -22], 15, 2], [[-37, 5], [-35, 30], 17, 3], [[36, 2], [38, 22], 20, 4], [[-42, 46], [-40, 66], 24, 5], [[41, 52], [43, 72], 21, 6], [[-47, 96], [-34, 122], 27, 8], [[47, 90], [36, 121], 30, 9]]
  for (const [from, to, h, seed] of cliffs) {
    world.cliff({ from, to, height: h, depth: 8, seed, layers: 2, collide: false, color: rock, y: 1 })
  }
  const inCliff = (x, z) => cliffs.some(([[ax, az], [bx, bz]]) => { const dx = bx - ax, dz = bz - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)); return Math.hypot(x - ax - dx * t, z - az - dz * t) < 8 })
  const inTheWay = (x, z) => inCliff(x, z) || outside(x, z) < 5.5 || Math.hypot(x, z - 128) < 15 || Math.abs(x) > 60
  // Few variants: each one costs a draw call for every 40 metres of forest.
  world.scatter(pine, { count: 110, area: [-62, -40, 62, 150], gap: 4.4, scale: [0.8, 1.7], seed: 6, avoid: inTheWay, collide: false, variants: 2 })
  world.scatter('rock', { count: 34, area: [-50, -30, 50, 130], gap: 6, scale: [0.8, 2.4], seed: 8, color: shade(stone, -0.05), avoid: (x, z) => outside(x, z) < 2.4, collide: false, variants: 1 })
  world.scatter((s, seed) => { s.rock([0.5, 0.34, 0.42], { at: [0, 0.1, 0], seed, color: shade(stone, -0.03), detail: 1 }); s.rock([0.24, 0.2, 0.26], { at: [0.34, 0.06, 0.16], seed: seed + 4, color: shade(stone, 0.06), detail: 1 }) }, { count: 60, area: [-62, -14, 62, 112], gap: 2.4, seed: 12, scale: [0.5, 1.2], avoid: (x, z) => { const o = outside(x, z); return o > -1 || o < -4.5 || Math.abs(x) > 22 }, collide: false, variants: 1, shadow: false })
  world.horizon({ kind: 'mountains', distance: 190, height: 62, color: '#7f8bb0', count: 20 })
  // Low sun from the front left: long blue shadows, warm edges on everybody.
  const low = theme.time === 'dusk', snowing = theme.weather === 'snow'
  sky.set({ sunTurn: 0.95, sunHeight: low ? 0.4 : undefined, sunPower: low && snowing ? 3.3 : undefined, fog: snowing ? 0.0088 : undefined })
}

const cap = (s, w, h, d, at) => s.box([w, h, d], { at, round: h * 0.46, seg: 1, color: SNOW, shade: 0.04, rough: 0.95 })

/** Worn paving under the snow. Looks only: the ground does the colliding, and flat slabs need no shadow. */
function paving(world, at, draw) { const p = world.piece('paving', draw, [], { at: [at[0], 0, at[1]], collide: false, dynamic: true }); p.object.traverse((m) => { m.castShadow = false }) }
/** A flat stone, w0 wide on its near side and w1 on its far side. Paler than the walls, so dark enemies stand out. */
function slab(s, stone, rng, w0, w1, d, at, turn) {
  const h = 0.05, e = 0.07, g = new THREE.BufferGeometry(), z = d / 2, a = w0 / 2, b = w1 / 2
  const top = [[-a + e, h, -z + e], [a - e, h, -z + e], [b - e, h, z - e], [-b + e, h, z - e]], low = [[-a, h - 0.05, -z], [a, h - 0.05, -z], [b, h - 0.05, z], [-b, h - 0.05, z]], v = []
  const quad = (p, q, r, t) => v.push(...p, ...q, ...r, ...p, ...r, ...t)
  quad(top[0], top[3], top[2], top[1])
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; quad(top[i], top[j], low[j], low[i]) }
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals()
  s.geometry(g, { at: [at[0], rng.range(-0.014, 0.012), at[1]], rot: [rng.range(-0.006, 0.006), turn, rng.range(-0.006, 0.006)], color: shade(stone, rng.range(0.03, 0.14)), shade: 0 })
}
function floor(world, { at, radius }, stone, seed) {
  paving(world, at, (s) => {
    const rng = new Rng(seed + 20)
    for (let r = 1.75; r < radius - 1.4; r += 1.46) {
      const n = Math.max(6, Math.round((r * TAU) / 1.75)), off = rng.range(0, 1)
      for (let i = 0; i < n; i++) {
        const a = ((i + off) / n) * TAU, x = Math.sin(a) * r, z = Math.cos(a) * r
        // Snow lies over it in patches, more toward the walls.
        if (fbm(x * 0.19 + seed * 9, z * 0.19, 2, 3) + (r / radius) * 0.42 > 0.36 || rng.chance(0.05)) continue
        slab(s, stone, rng, ((r - 0.69) * TAU) / n - 0.08, ((r + 0.69) * TAU) / n - 0.08, 1.38, [x, z], a)
      }
    }
    for (const [r, c] of [[0.92, 0.02], [0.62, 0.12], [0.3, -0.04]]) s.cylinder(r, r, 0.12, { at: [0, -0.018 + (0.92 - r) * 0.02, 0], color: shade(stone, c), seg: 22, round: 0.03 })
  })
}

/** Broken wall around a court, with standing stones and drifts at its foot. */
function rampart(world, { at, radius }, index, stone, cold) {
  const n = Math.round((radius * TAU) / 5.2), open = 4.6 / radius, first = index === 0, last = index === 2
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * TAU, x = at[0] + Math.sin(a) * radius, z = at[1] + Math.cos(a) * radius, fromNorth = Math.min(a, TAU - a), fromSouth = Math.abs(Math.PI - a), len = (radius * TAU) / n
    if (fromNorth < open * (last ? 1.75 : 1) || (!first && fromSouth < open)) continue
    const tall = 2.5 + ((i * 7 + index * 3) % 5) * 0.55
    world.piece('rampart', (s) => {
      const rng = new Rng(i * 13 + index * 101 + 1)
      s.box([len + 0.5, 0.7, 2], { at: [0, 0.32, 0], color: shade(stone, -0.12), round: 0.16, seg: 1 })
      for (let c = 0; c < 3; c++) {
        const w = len / 3, cx = (c - 1) * w, h = Math.max(1.4, tall + rng.range(-1.2, 1.1)), rows = Math.max(1, Math.round((h - 0.6) / 1.15)), bh = (h - 0.6) / rows
        for (let r = 0; r < rows; r++) s.box([w + 0.06, bh + 0.03, 1.5 + rng.range(-0.12, 0.12)], { at: [cx + rng.range(-0.07, 0.07), 0.6 + (r + 0.5) * bh, rng.range(-0.08, 0.08)], rot: [0, rng.range(-0.03, 0.03), 0], color: shade(stone, rng.range(-0.09, 0.07)), round: 0.17, seg: 1, shade: 0.12 })
        cap(s, w + 0.12, 0.42, 1.72, [cx, h + 0.1, 0])
      }
      s.puff([len * 1.05, rng.range(0.9, 1.5), 2.3], { at: [rng.range(-0.6, 0.6), 0, -0.95], seed: i % 5 + 1, color: SNOW, detail: 2, shade: 0.06 })
    }, [{ size: [len + 0.4, 8, 1.7] }], { at: [x, 0, z], turn: a })
    // A standing stone at every other joint, marked by the winter.
    if (i % 2) continue
    const b = (i / n) * TAU
    if (Math.min(b, TAU - b) < open * (last ? 2 : 1.25) || (!first && Math.abs(Math.PI - b) < open * 1.25)) continue
    const h = 4.6 + (i % 3) * 0.9
    world.piece('standing stone', (s) => {
      s.loft([{ at: [0, -0.2, 0], w: 0.86, d: 0.62, n: 4 }, { at: [0, h * 0.6, 0.02], w: 0.76, d: 0.52, n: 4 }, { at: [0.06, h, 0], w: 0.56, d: 0.4, n: 3.4 }], { color: shade(stone, -0.03), seg: 14, shade: 0.2 })
      cap(s, 1.15, 0.36, 0.9, [0.06, h + 0.16, 0])
      for (const [x0, y0, x1, y1] of RUNES[i % RUNES.length]) s.box([0.075, Math.hypot(x1 - x0, y1 - y0) + 0.07, 0.05], { at: [(x0 + x1) / 2, h * 0.52 + (y0 + y1) / 2, -0.565], rot: [-0.02, 0, -Math.atan2(x1 - x0, y1 - y0)], color: cold, glow: 1.9, round: 0.02, seg: 1 })
    }, [{ size: [1.6, h, 1.2] }], { at: [at[0] + Math.sin(b) * (radius - 0.7), 0, at[1] + Math.cos(b) * (radius - 0.7)], turn: b })
  }
}
/** Marks cut into the stones: lines from x0, y0 to x1, y1. */
const RUNES = [
  [[0, -0.6, 0, 0.6], [0, 0.6, 0.32, 0.24], [0, 0.1, -0.32, 0.42]],
  [[-0.24, -0.5, 0, 0], [0.24, -0.5, 0, 0], [0, 0, 0, 0.6]],
  [[0, -0.6, 0, 0.6], [-0.3, -0.1, 0.3, 0.3], [-0.3, 0.3, 0.3, -0.1]],
]

function corridor(world, z0, z1, stone, seed) {
  for (const k of [1, -1]) world.piece('passage wall', (s) => {
    const rng = new Rng(seed + k), len = z1 - z0, n = 4
    for (let i = 0; i < n; i++) { const w = len / n, h = rng.range(3.2, 4.8), z = -len / 2 + (i + 0.5) * w; for (let r = 0; r < 3; r++) s.box([1.5, h / 3 + 0.03, w + 0.05], { at: [rng.range(-0.06, 0.06), (r + 0.5) * (h / 3), z], color: shade(stone, rng.range(-0.1, 0.06)), round: 0.16, seg: 1 }); cap(s, 1.75, 0.4, w + 0.1, [0, h + 0.1, z]) }
    s.puff([1.6, 0.9, len], { at: [-k * 0.8, 0, 0], seed: 2, color: SNOW, detail: 2, shade: 0.06 })
  }, [{ size: [1.6, 8, z1 - z0] }], { at: [k * 4.5, 0, (z0 + z1) / 2] })
  paving(world, [0, 0], (s) => { const rng = new Rng(seed + 9); for (let z = z0 - 1; z < z1 + 1; z += 1.46) for (let i = 0; i < 4; i++) if (!rng.chance(0.3)) slab(s, stone, rng, 1.62, 1.62, 1.38, [(i - 1.5) * 1.7, z], 0) })
}

/** Giant carved head, sunk to the beard. About 3 units tall before scaling. */
function watcher(s, stone, tilt) {
  s.group({ rot: [0.06, 0, tilt] }, () => {
    s.paint({ color: stone, shade: 0.22, rough: 0.9 })
    s.loft([{ at: [0, -0.4, 0.05], w: 0.8, d: 0.78, n: 3 }, { at: [0, 0.7, 0], w: 1, d: 0.96, n: 3 }, { at: [0, 1.7, -0.04], w: 1.02, d: 0.98, n: 2.8 }, { at: [0, 2.35, -0.08], w: 0.72, d: 0.74, n: 2.4 }], { seg: 22 })
    s.box([1.86, 0.34, 0.5], { at: [0, 1.62, 0.82], round: 0.13, color: shade(stone, 0.07) })
    s.loft([{ at: [0, 1.55, 0.94], w: 0.15, d: 0.13, n: 3 }, { at: [0, 0.96, 1.16], w: 0.24, d: 0.2, n: 3 }], { seg: 10, color: shade(stone, 0.05) })
    s.mirror((k) => { s.ball([0.27, 0.15, 0.12], { at: [k * 0.46, 1.32, 0.9], color: shade(stone, -0.28) }); s.box([0.22, 1.5, 0.7], { at: [k * 1.02, 0.95, 0.1], round: 0.09, color: shade(stone, -0.05) }) })
    s.box([0.72, 0.13, 0.2], { at: [0, 0.66, 0.98], round: 0.05, color: shade(stone, -0.2) })
    for (let i = 0; i < 5; i++) s.box([0.3, 1.0 - Math.abs(i - 2) * 0.14, 0.36], { at: [(i - 2) * 0.33, 0.08, 0.92 - Math.abs(i - 2) * 0.1], round: 0.11, color: shade(stone, i % 2 ? 0.05 : -0.03) })
    s.torus(1.02, 0.12, { at: [0, 1.98, -0.05], color: shade(stone, 0.08), scale: [0.98, 1.4, 0.96] })
  })
  s.group({ rot: [0.06, 0, tilt] }, () => { s.puff([1.7, 0.62, 1.6], { at: [0, 2.44, -0.08], color: SNOW, detail: 2, seed: 4, shade: 0.05 }); cap(s, 1.7, 0.13, 0.42, [0, 1.83, 0.86]) })
}

/** The stone ring at the far end. It is the way into the next winter. */
function greatRing(world, stone, cold, rng) {
  world.piece('great ring', (s) => {
    const n = 26
    for (let i = 0; i < n; i++) {
      // Three stones are gone from the upper right.
      if (i >= 3 && i <= 5) continue
      const a = ((i + 0.5) / n) * TAU, big = i % 4 === 0
      s.box([(TAU * RING_R) / n - 0.1, big ? 2.7 : 2.2, big ? 2.9 : 2.4], { at: [-Math.sin(a) * RING_R, RING[1] + Math.cos(a) * RING_R, 0], rot: [0, 0, a], color: shade(stone, rng.range(-0.1, 0.06)), round: 0.26, seg: 1, shade: 0.12 })
      if (big) for (const [x0, y0, x1, y1] of RUNES[(i / 4) % 3]) { const L = Math.hypot(x1 - x0, y1 - y0); s.group({ at: [-Math.sin(a) * RING_R, RING[1] + Math.cos(a) * RING_R, -1.48], rot: [0, 0, a] }, () => s.box([0.13, L + 0.12, 0.06], { at: [(x0 + x1) / 2, (y0 + y1) / 2, 0], rot: [0, 0, -Math.atan2(x1 - x0, y1 - y0)], color: cold, glow: 2.2, round: 0.03, seg: 1 })) }
      if (Math.cos(a) > 0.25) s.group({ at: [-Math.sin(a) * RING_R, RING[1] + Math.cos(a) * RING_R, 0], rot: [0, 0, a] }, () => cap(s, 2.1, 0.4, 2.5, [0, 1.16, 0]))
    }
    for (const [x, z, r] of [[7.6, -4.6, 0.3], [10.4, -2.4, 1.1], [8.9, 1.8, 2]]) s.box([2.2, 2.1, 2.3], { at: [x, 0.7, z], rot: [r * 0.3, r, 0.2], color: shade(stone, -0.03), round: 0.26, seg: 1 })
    for (let i = 0; i < 3; i++) s.box([10 - i * 1.6, 0.34, 3.4 - i * 0.9], { at: [0, 0.1 + i * 0.2, -3.4 + i * 1.3], color: shade(stone, 0.02 - i * 0.03), round: 0.1, seg: 1 })
  }, [{ size: [4, 14, 3], at: [-9.4, 0, 0] }, { size: [4, 14, 3], at: [9.4, 0, 0] }, { kind: 'ramp', size: [9.6, 0.66, 3.9], at: [0, 0, -3.15] }, { size: [9.6, 0.66, 2], at: [0, 0, -0.2] }], { at: [RING[0], 0, RING[2]] })
  // Nobody walks past the ring or around it.
  for (const [x, z, w, d] of [[0, RING[2] + 3, 24, 1], [-10, 114, 1, 11], [10, 114, 1, 11]]) world.physics.add({ kind: 'box', at: [x, 0, z], size: [w, 12, d], layer: 'world', solid: true })
}

function pine(s, seed) {
  const n = 3 + (seed % 2), dark = ['#3d6470', '#46707a', '#375a68'][seed % 3]
  s.lathe([[0.24, -0.1], [0.16, 1.4]], { color: WOOD, seg: 6 })
  for (let i = 0; i < n; i++) {
    const r = 1.65 * (1 - i / (n + 0.6)), y = 0.9 + i * 1.12
    s.lathe([[0, 0.12], [r * 0.9, 0], [r, 0.1], [r * 0.16, 1.75]], { at: [0, y, 0], color: dark, seg: 9, shade: 0.25 })
    s.lathe([[r * 0.8, 0.42], [r * 0.97, 0.36], [r * 0.9, 0.52], [0.04, 1.86]], { at: [0, y, 0.02], color: SNOW, seg: 9, shade: 0.04 })
  }
}

// ---- Things that change during a run ----------------------------------------

/** Gates that sink into the ground, fires that light up, and the ring's door. */
export function createWorks(ctx) {
  const { world, theme, fx, audio } = ctx, stone = theme.secondary, cold = ctx.params.foeGlow
  const gates = GATES.map(([x, z]) => {
    const prop = world.piece('gate', (s) => {
      s.box([5.7, 5.2, 0.7], { at: [0, 2.6, 0], color: shade(stone, -0.14), round: 0.12, seg: 1 })
      for (let i = 0; i < 4; i++) s.box([1.18, 4.7, 0.9], { at: [(i - 1.5) * 1.36, 2.55, 0], color: shade(stone, i % 2 ? -0.02 : 0.03), round: 0.15, seg: 1 })
      for (const y of [1.1, 4.1]) s.box([5.8, 0.42, 1.02], { at: [0, y, 0], color: shade(stone, -0.2), round: 0.1, seg: 1 })
      for (const f of [-1, 1]) { s.torus(0.92, 0.1, { at: [0, 2.6, f * 0.5], rot: [Math.PI / 2, 0, 0], color: cold, glow: 1.9, seg: 28 }); for (const [x0, y0, x1, y1] of RUNES[0]) s.box([0.1, Math.hypot(x1 - x0, y1 - y0) + 0.08, 0.1], { at: [(x0 + x1) / 2, 2.6 + (y0 + y1) / 2, f * 0.5], rot: [0, 0, -Math.atan2(x1 - x0, y1 - y0)], color: cold, glow: 2.2, round: 0.03, seg: 1 }) }
    }, [{ size: [6, 5.6, 0.9] }], { at: [x, 0, z], dynamic: true })
    return { prop, x, z, y: 0, to: 0 }
  })
  const SHUT = 0, SUNK = -5.7

  // Two fire bowls before each gate and before the ring.
  const spots = [[-4.9, 11.6], [4.9, 11.6], [-5.4, 55.6], [5.4, 55.6], [-8.6, 108.4], [8.6, 108.4]]
  for (const [x, z] of spots) world.piece('fire bowl', (s) => {
    s.box([1.1, 0.4, 1.1], { at: [0, 0.18, 0], color: shade(stone, -0.12), round: 0.12, seg: 1 })
    s.lathe([[0.42, 0.3], [0.26, 0.55], [0.22, 0.95], [0.34, 1.12], [0.72, 1.3], [0.84, 1.52], [0.8, 1.6], [0.66, 1.5], [0.2, 1.36], [0, 1.34]], { color: shade(stone, -0.24), seg: 18 })
    s.torus(0.82, 0.075, { at: [0, 1.56, 0], color: '#8d6a4e', metal: 0.5, rough: 0.45 })
  }, [{ kind: 'cylinder', radius: 0.7, height: 1.7 }], { at: [x, 0, z] })
  const flames = spots.map(([x, z], i) => {
    const o = world.piece('flame', (s) => {
      s.loft([{ at: [0, 0, 0], w: 0.5 }, { at: [0.04, 0.35, 0], w: 0.44 }, { at: [-0.06, 0.8, 0.02], w: 0.24 }, { at: [0.05, 1.25, 0], w: 0.03 }], { color: theme.accent, glow: 1.5, seg: 9, shade: 0 })
      s.loft([{ at: [0.05, 0, 0.1], w: 0.3 }, { at: [0, 0.4, 0.12], w: 0.24 }, { at: [0.05, 0.82, 0.08], w: 0.03 }], { color: '#ffe2a0', glow: 2.6, seg: 8, shade: 0 })
    }, [], { at: [x, 1.42, z], dynamic: true, collide: false })
    o.object.traverse((m) => { m.castShadow = false })
    return { o, at: new THREE.Vector3(x, 1.7, z), on: false, k: 0, i }
  })
  const lights = [0, 1].map(() => { const l = new THREE.PointLight(theme.accent, 0, 19, 1.7); ctx.scene.add(l); return l })

  const door = world.piece('ring light', (s) => { s.cylinder(8.2, 8.2, 0.1, { rot: [Math.PI / 2, 0, 0], color: '#cf7a34', glow: 0.32, seg: 40, round: 0, shade: 0 }); for (const [r, w, g] of [[7.9, 0.16, 1.9], [5.7, 0.1, 1.5], [3.6, 0.08, 1.3]]) s.torus(r, w, { rot: [Math.PI / 2, 0, 0], at: [0, 0, -0.1], color: theme.accent, glow: g, seg: 48 }); for (let i = 0; i < 12; i++) s.group({ rot: [0, 0, (i / 12) * TAU] }, () => s.loft([{ at: [0, 3.9, -0.1], w: 0.16, d: 0.06 }, { at: [0, i % 2 ? 5.3 : 7.4, -0.1], w: 0.02, d: 0.02 }], { color: '#ffd98a', glow: 1.5, seg: 6, shade: 0 })) }, [], { at: [RING[0], RING[1], RING[2]], dynamic: true, collide: false })
  door.object.traverse((m) => { m.castShadow = m.receiveShadow = false })
  const at = new THREE.Vector3()
  let t = 0, ringOpen = false

  const light = (n, on, quiet) => { const f = flames[n]; if (f.on === on) return; f.on = on; if (!on || quiet) return; fx.burst({ at: f.at, count: 26, color: theme.accent, color2: '#ffe7a8', speed: 4.6, dir: UP, spread: 0.7, size: 0.2, life: 0.8, gravity: -3, glow: 2.4 }); fx.flashLight(f.at, theme.accent, 60, 0.4); audio.play('boost', { at: f.at, pitch: 0.7 }) }
  return {
    /** Puts everything back for a new run or a new winter. */
    reset() { for (const g of gates) { g.y = g.to = SHUT; g.prop.move(g.x, SHUT, g.z) } flames.forEach((_, i) => light(i, false, true)); ringOpen = false; door.object.visible = false },
    /** All gates down, for building the walking grid. */
    clear() { for (const g of gates) g.prop.move(g.x, SUNK, g.z) },
    gate(n, open, quiet) {
      const g = gates[n]
      if (!g || g.to === (open ? SUNK : SHUT)) return
      g.to = open ? SUNK : SHUT
      if (quiet) { g.y = g.to; g.prop.move(g.x, g.y, g.z) } else audio.play('explosion', { at: at.set(g.x, 1, g.z), pitch: 0.55, volume: 0.6 })
    },
    /** Lights the two fires of a court. */
    fires(n, on = true) { light(n * 2, on); light(n * 2 + 1, on) },
    openRing() { ringOpen = true; door.object.visible = true; door.object.scale.setScalar(0.01); audio.play('powerup', { pitch: 0.7 }); at.set(...RING); fx.flashLight(at, theme.accent, 120, 0.8) },
    ringAt: new THREE.Vector3(RING[0], 0, RING[2] - 1.2),
    update(dt, focus) {
      t += dt
      for (const g of gates) if (g.y !== g.to) {
        const d = g.to - g.y; g.y = Math.abs(d) < 0.02 ? g.to : g.y + Math.sign(d) * Math.min(Math.abs(d), dt * (d < 0 ? 2.6 : 9))
        g.prop.move(g.x + Math.sin(t * 70) * 0.02, g.y, g.z)
        if (Math.random() < 0.4) fx.dust(at.set(g.x + (Math.random() - 0.5) * 5.4, 0.1, g.z - 0.6), 2, '#e9eef6')
        if (g.y === g.to && g.to === SHUT) { fx.shake(0.4); audio.play('land', { at: at.set(g.x, 0, g.z) }) } else if (d < 0) fx.shake(0.02)
      }
      for (const f of flames) {
        f.k = clamp(f.k + (f.on ? dt * 2.4 : -dt * 4)); const o = f.o.object; o.visible = f.k > 0.02
        if (!o.visible) continue
        o.scale.set(f.k * (1 + Math.sin(t * 13 + f.i) * 0.08), f.k * (1 + Math.sin(t * 17 + f.i * 2) * 0.16), f.k); o.rotation.y = t * 1.6 + f.i
        if (Math.random() < 0.16 && focus && Math.abs(focus.z - f.at.z) < 26) fx.burst({ at: f.at, count: 1, color: theme.accent, color2: '#ffe7a8', speed: 1.4, dir: UP, spread: 0.5, size: 0.07, life: 1.5, gravity: -1.2, glow: 2.4, radius: 0.4, shape: 'dot' })
      }
      // Two real lights serve all six fires: they stand at the lit pair closest to the player.
      let best = 0
      for (let i = 0; i < 3; i++) if (focus && Math.abs(spots[i * 2][1] - focus.z) < Math.abs(spots[best * 2][1] - focus.z)) best = i
      lights.forEach((l, i) => { const f = flames[best * 2 + i]; l.position.copy(f.at).setY(2.3); l.intensity = f.k * (34 + Math.sin(t * 11 + i * 2) * 5) })
      if (ringOpen) { const o = door.object, k = Math.min(1, o.scale.x + dt * 1.1); o.scale.set(k, k, 1); o.rotation.z = t * 0.2; if (Math.random() < 0.5) { const a = Math.random() * TAU; fx.burst({ at: at.set(RING[0] + Math.sin(a) * 7.4, RING[1] + Math.cos(a) * 7.4, RING[2] - 0.5), count: 1, color: theme.accent, color2: '#fff0c8', speed: 1.6, size: 0.16, life: 1.2, glow: 2.4 }) } }
    },
  }
}
const UP = new THREE.Vector3(0, 1, 0)
