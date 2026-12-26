import { blockSky, blockWorld, ramp, THREE } from '@ploot/engine'
import { PALETTE } from './land.js'

// The place where people play against each other: a lake with eight pieces of land around an island in the middle. Every
// side gets one of the eight with a heart on it. All eight are built the same way, so nobody begins with more.

export const SIZE = [104, 44, 104], SEA = 16, GROUND = 18
/** Pieces of land, how far from the middle, their radius, and that of the island in the middle. */
export const PLOTS = 8, RING = 36, WIDE = 8.4, MIDDLE = 12.5
const C = SIZE[0] / 2, TOPS = ['grass', 'sand', 'snowy_grass', 'grass']
/** Coal, copper and iron that stands on every piece, as [out, right, up]: seen from the heart, out is away from the middle. */
const ROCK = [[6, -1, 0, 'coal_ore'], [6, 0, 0, 'iron_ore'], [6, 1, 0, 'copper_ore'], [5, -1, 0, 'stone'], [6, 0, 1, 'coal_ore'], [6, -1, 1, 'copper_ore'], [5, 0, 0, 'coal_ore'], [6, 1, 1, 'stone'], [7, 0, 0, 'iron_ore'], [7, 0, 1, 'stone'], [7, -1, 0, 'stone'], [7, 1, 0, 'coal_ore'], [6, 0, 2, 'stone']]
const TREES = [[1, 6], [2, -6]]

/** Stone around a stone that shines. The more it has taken, the darker it is and the more cracks it has. */
const heart = (step) => (p) => {
  p.grain(ramp('#3d4150', 5, 0.05), { sx: 2, rough: 0.4 })
  for (let y = 2; y < 14; y++) for (let x = 2; x < 14; x++) {
    const a = Math.abs(x - 7.5) + Math.abs(y - 7.5)
    if (a > 7) continue
    const crack = step && (x * 7 + y * 13 + step) % (step > 1 ? 4 : 7) === 0
    p.px(x, y, crack ? '#2a1420' : a < 2.5 ? '#ffffff' : a < 5 ? ['#ffe3ea', '#ffb9c4', '#e88796'][step] : ['#ff8fa3', '#e0607a', '#a83a52'][step]); if (!crack) p.glow(x, y, [1, 0.8, 0.5][step])
  }
}
export const HEARTS = Object.fromEntries([0, 1, 2].map((n) => [`heart_${n}`, { paint: heart(n), hard: Infinity, sound: 'glass', drops: null, light: 13 - n * 2 }]))

const plots = Array.from({ length: PLOTS }, (_, n) => { const a = (n / PLOTS) * Math.PI * 2; return { n, sin: Math.sin(a), cos: Math.cos(a), x: Math.round(C + Math.sin(a) * RING), z: Math.round(C + Math.cos(a) * RING), top: TOPS[n % 4] } })
/** A number between 0 and 1 for a cell, always the same one. */
const dice = (x, y, z) => { let h = Math.imul(x * 374761393 + y * 668265263 + z * 2147483647, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296 }
const wave = (x, z) => Math.sin(x * 0.31 + z * 0.17) * 0.9 + Math.sin(z * 0.43 - x * 0.11) * 0.7

/** What the land is made of, cell by cell. */
function land(x, y, z) {
  if (y === 0) return 'core'
  const mid = Math.hypot(x + 0.5 - C, z + 0.5 - C) + wave(x, z) * 0.8
  let p = null, d = 1e9
  for (const q of plots) { const e = Math.hypot(x - q.x, z - q.z); if (e < d) { d = e; p = q } }
  const edge = d + wave(x + 9, z) * 0.6, bed = 7 + Math.round(wave(x, z))
  if (edge < WIDE + 4) {
    const high = edge < WIDE ? GROUND : Math.round(GROUND - (edge - WIDE) * 1.15)
    if (y < high && high > bed) return y === high - 1 ? (edge < WIDE ? p.top : 'sand') : y > high - 4 ? (p.top === 'sand' || edge >= WIDE ? 'sand' : 'dirt') : ore(x, y, z, 1)
    if (y >= GROUND && edge < WIDE + 1) return stands(p, x - p.x, y - GROUND, z - p.z)
  } else if (mid < MIDDLE + 4) {
    const hill = Math.max(0, 6.5 - mid) * 0.75, high = mid < MIDDLE ? GROUND + Math.round(hill) : Math.round(GROUND - (mid - MIDDLE) * 1.15)
    if (y < high && high > bed) return y === high - 1 ? (hill > 1.5 ? 'stone' : mid < MIDDLE ? 'grass' : 'sand') : y > high - 3 && hill <= 1.5 ? 'dirt' : ore(x, y, z, 2.4)
    // Broken pillars around the hill: something to hide behind.
    const a = Math.round((Math.atan2(x + 0.5 - C, z + 0.5 - C) / Math.PI) * 4), r = Math.hypot(x + 0.5 - C, z + 0.5 - C), px = Math.floor(C + Math.sin((a / 4) * Math.PI) * 9.5), pz = Math.floor(C + Math.cos((a / 4) * Math.PI) * 9.5)
    if (r < MIDDLE && x === px && z === pz && y >= GROUND && y < GROUND + 2 + ((a + 8) % 3)) return 'moss_cobble'
  }
  return y < bed ? (y === bed - 1 ? 'sand' : 'stone') : y < SEA ? 'water' : null
}
/** The rock with ores in it. In the middle there is more of it, and only there gold and opal. */
function ore(x, y, z, much) {
  const v = dice(x, y, z) / much
  if (v < 0.012) return 'iron_ore'
  if (v < 0.026) return 'copper_ore'
  if (v < 0.044) return 'coal_ore'
  if (much > 1 && y > 9) { if (v > 0.41) return 'opal_ore'; if (v > 0.395) return 'gold_ore' }
  return 'stone'
}
/** What stands on a piece of land: the rock at the back, two trees, a few flowers. */
function stands(p, dx, y, dz) {
  const at = (out, right) => [Math.round(p.sin * out + p.cos * right), Math.round(p.cos * out - p.sin * right)]
  for (const [out, right, up, name] of ROCK) { const [i, k] = at(out, right); if (up === y && i === dx && k === dz) return name }
  for (const [out, right] of TREES) {
    const [i, k] = at(out, right), q = Math.max(Math.abs(dx - i), Math.abs(dz - k)), far = Math.abs(dx - i) + Math.abs(dz - k)
    if (q === 0 && y < 5) return 'wood'
    if (y >= 3 && y <= 4 ? q <= 2 && far < 4 : y >= 5 && y <= 6 && q <= 1 && far < (y === 6 ? 2 : 3)) return 'leaves'
  }
  if (y === 0 && p.top === 'grass' && Math.hypot(dx, dz) > 2.5 && Math.hypot(dx, dz) < WIDE - 1) { const v = dice(dx + 40, p.n, dz + 40); if (v < 0.1) return 'tall_grass'; if (v < 0.13) return 'yellow_flower' }
  return null
}

export function createArena(ctx) {
  const world = blockWorld(ctx, { size: SIZE, sea: SEA, generate: land, palette: { ...PALETTE, ...HEARTS }, keep: true })
  const sky = blockSky(ctx, { minutes: 0, start: 9.5, cover: 0.3, view: ctx.num('viewDistance') }), middle = world.center(C, GROUND, C).clone()
  const list = plots.map((p) => {
    const cell = [p.x, GROUND, p.z], at = world.center(...cell).clone(), yaw = Math.atan2(-p.sin, -p.cos)
    /** Where the people of this side stand, between the heart and the rock, looking at the middle. */
    const spot = (n) => { const right = [0, 1.6, -1.6, 3.2][n % 4], x = at.x + p.sin * 3 + p.cos * right, z = at.z + p.cos * 3 - p.sin * right; return world.top(x, z).clone() }
    return { ...p, cell, at, yaw, spot }
  })
  return {
    world, sky, middle, plots: list,
    get begin() { return list[0].spot(0) }, start: { at: list[0].at, yaw: list[0].yaw },
    /** Middle of the nearest block of a kind near a point, or null. */
    find(name, p, r = 4, up = 3) {
      const [x, y, z] = world.cellAt(p); let best = null, near = 1e9
      for (let j = -up; j <= up; j++) for (let k = -r; k <= r; k++) for (let i = -r; i <= r; i++) { const q = i * i + j * j + k * k; if (q < near && world.get(x + i, y + j, z + k) === name) { near = q; best = [x + i, y + j, z + k] } }
      return best && world.center(...best).clone()
    },
  }
}

/** Light in the colour of a side: a beam over its heart, and the wall around its land that falls when the time to build is over. */
export function createLights(ctx, arena) {
  const { scene } = ctx, list = [], glow = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, fog: false, blending: THREE.AdditiveBlending })
  const beam = new THREE.BoxGeometry(0.34, 1, 0.34).translate(0, 0.5, 0), wall = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true, Math.PI / 8).translate(0, 0.5, 0), cube = new THREE.BoxGeometry(1.1, 1.1, 1.1)
  return {
    add(plot, color, radius) {
      const g = new THREE.Group(), b = new THREE.Mesh(beam, glow(color, 0.5)), w = new THREE.Mesh(wall, glow(color, 0.2)), c = new THREE.Mesh(cube, glow(color, 0.35))
      b.scale.y = 46; w.scale.set(radius, 15, radius); w.position.y = -3; g.position.copy(plot.at); g.add(b, w, c); scene.add(g)
      const l = { g, b, w, c, up: 1, open: false, life: 1 }; list.push(l)
      return l
    },
    /** falls: how far the walls are down, 0 to 1. */
    update(dt) {
      const t = ctx.time.real
      for (const l of list) {
        l.up = Math.max(0, l.up - (l.open ? dt * 0.7 : 0)); l.w.visible = l.up > 0; l.w.scale.y = 15 * l.up; l.w.material.opacity = 0.17 + Math.sin(t * 2) * 0.03
        l.b.visible = l.c.visible = l.life > 0; l.b.material.opacity = 0.3 + l.life * 0.25; l.c.scale.setScalar(1 + Math.sin(t * 3) * 0.02)
      }
    },
    clear() { for (const l of list.splice(0)) { l.g.removeFromParent(); for (const m of [l.b, l.w, l.c]) m.material.dispose() } },
  }
}
