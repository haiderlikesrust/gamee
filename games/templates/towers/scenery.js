import { PERSON, THREE, TAU, Rng, defineLook, humanoid, noise } from '@ploot/engine'
import { GATE, WAGON, height } from './map.js'
import { hangPosters } from './posters.js'

// Everything people have built: the wall with its gate, the town behind it, the bridge,
// the barrow the army comes out of, and the merchant's wagon.

const STONE = { color: '#a39a8c', surface: 'dungeon' }, OAK = { color: '#5a4635', surface: 'planks' }, WOOD = { color: '#836850', surface: 'planks' }
const TILE = { color: '#99593f', surface: 'roof' }, IRON = { color: '#4a4e53', metal: 0.7, rough: 0.45 }
const WALL_X = 24.6, TOP = 4.2
const box = (s, at, size, o, rot) => s.box(size, { at, rot, round: Math.min(...size) * 0.1, ...o })

/** Wall along Z with a walkway and merlons. */
function wall(s, from, to) {
  const l = to - from, z = (from + to) / 2
  box(s, [0, TOP / 2 - 1, z], [1.5, TOP + 2, l], STONE)
  box(s, [-0.12, 0.2, z], [1.9, 1.4, l], { ...STONE, color: '#8c8377' })
  box(s, [0, TOP + 0.08, z], [2, 0.22, l], { ...STONE, color: '#b0a698' })
  for (let i = 0; i < l / 1.15; i++) box(s, [-0.78, TOP + 0.55, from + 0.55 + i * 1.15], [0.36, 0.8, 0.68], STONE)
  for (let i = 0; i < l / 4.6; i++) box(s, [-0.95, 1.2, from + 2 + i * 4.6], [0.7, 3.4, 0.9], { ...STONE, color: '#948a7d' }, [0, 0, -0.1])
}
/** Round tower with a tiled roof and a lit window. */
function roundTower(s, z, h, r) {
  s.cylinder(r, r * 1.12, h + 1.5, { at: [0, h / 2 - 0.75, z], ...STONE, seg: 20 })
  s.cylinder(r * 1.18, r * 1.02, 0.5, { at: [0, h + 0.1, z], ...STONE, color: '#8c8377', seg: 20 })
  s.cylinder(r * 1.12, r * 1.12, 0.9, { at: [0, h + 0.75, z], ...OAK, seg: 20 })
  s.lathe([[r * 1.42, 0], [r * 1.36, 0.1], [r * 0.72, 1.35], [r * 0.2, 2.75], [0, 3.1]], { at: [0, h + 1.15, z], ...TILE, seg: 20 })
  s.cylinder(0.04, 0.05, 1.3, { at: [0, h + 4.7, z], ...IRON, seg: 6 })
  for (const [a, y] of [[-Math.PI / 2, 0.62], [-0.3, 0.4], [-2.4, 0.5]]) { s.box([0.34, 0.72, 0.16], { at: [Math.sin(a) * r * 1.04, h * y, z + Math.cos(a) * r * 1.04], rot: [0, a, 0], color: '#ffc476', glow: 1.7 }); box(s, [Math.sin(a) * r * 1.04, h * y - 0.44, z + Math.cos(a) * r * 1.04], [0.56, 0.14, 0.34], { ...STONE, color: '#b0a698' }, [0, a, 0]) }
}
function gatehouse(s) {
  roundTower(s, -2.75, 5.6, 1.35); roundTower(s, 2.75, 5.6, 1.35)
  box(s, [0, 4.35, 0], [2, 1.7, 3.4], STONE); box(s, [0, 5.25, 0], [2.4, 0.24, 3.6], { ...STONE, color: '#b0a698' })
  for (const z of [-1, 0, 1]) box(s, [-0.95, 5.75, z], [0.36, 0.8, 0.62], STONE)
  // The arch over the road, out of single stones.
  for (let i = 0; i <= 10; i++) { const a = (i / 10) * Math.PI; box(s, [-0.98, 2.35 + Math.sin(a) * 1.32, Math.cos(a) * 1.42], [0.42, 0.46, 0.52], { ...STONE, color: i % 2 ? '#b6ac9d' : '#9a9083' }, [-a + Math.PI / 2, 0, 0]) }
  box(s, [0.1, 1.5, 0], [0.5, 3.8, 2.7], { color: '#1a1512', rough: 1 })
  for (const q of [1, -1]) { box(s, [-1.5, 3.3, q * 1.95], [0.5, 0.1, 0.1], IRON); s.ball([0.15, 0.2, 0.15], { at: [-1.75, 3.05, q * 1.95], color: '#ffb45a', glow: 3.4, seg: 8 }); s.cylinder(0.06, 0.18, 0.12, { at: [-1.75, 3.3, q * 1.95], ...IRON, seg: 8 }) }
}
/** One door of oak with iron bands. It stands on its lower edge, so it can fall. */
function door(s) {
  for (let i = 0; i < 4; i++) box(s, [0, 1.55, -0.48 + i * 0.32], [0.16, 3.1, 0.3], { ...WOOD, color: i % 2 ? '#7a5d43' : '#8a6b4e' })
  for (const y of [0.75, 1.7, 2.6]) for (const x of [-0.12, 0.12]) box(s, [x, y, 0], [0.07, 0.16, 1.25], IRON)
  s.torus(0.13, 0.03, { at: [-0.2, 1.4, 0], rot: [0, Math.PI / 2, 0], ...IRON, seg: 12 })
}
/** A house with timber framing. w along X, d along Z. */
function house(s, x, z, turn, w, d, h, tile) {
  s.group({ at: [x, height(x, z) - 0.3, z], rot: [0, turn, 0] }, () => {
    const roof = w * 0.55, slope = Math.hypot(w / 2 + 0.35, roof), a = Math.atan2(roof, w / 2 + 0.35)
    box(s, [0, 0.6, 0], [w + 0.1, 1.8, d + 0.1], STONE); box(s, [0, 1.5 + h / 2, 0], [w, h, d], { color: '#cbbd9f', surface: 'plaster' })
    for (const [px, pz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) box(s, [px * w / 2, 1.5 + h / 2, pz * d / 2], [0.2, h, 0.2], OAK)
    for (const q of [1, -1]) { box(s, [q * w / 2, 1.55, 0], [0.18, 0.2, d], OAK); box(s, [q * w / 2, 1.5 + h * 0.96, 0], [0.2, 0.2, d], OAK); box(s, [q * w / 2, 1.5 + h * 0.5, d * 0.17], [0.14, h * 1.02, 0.15], OAK, [0.5 * q, 0, 0]); box(s, [0, 1.55, q * d / 2], [w, 0.2, 0.18], OAK); box(s, [0, 1.5 + h * 0.96, q * d / 2], [w, 0.2, 0.2], OAK) }
    for (const q of [1, -1]) s.loft([{ at: [0, 1.5 + h, q * (d / 2 - 0.12)], w: w / 2, d: 0.1, n: 5 }, { at: [0, 1.5 + h + roof - 0.1, q * (d / 2 - 0.12)], w: 0.05, d: 0.1, n: 5 }], { color: '#cbbd9f', surface: 'plaster', seg: 8 })
    for (const q of [1, -1]) box(s, [q * (w / 4 + 0.17), 1.5 + h + roof / 2 + 0.02, 0], [slope, 0.16, d + 0.9], { ...TILE, color: tile }, [0, 0, -q * a])
    box(s, [0, 1.52 + h + roof, 0], [0.26, 0.18, d + 0.95], { ...TILE, color: '#7d4632' }); box(s, [w * 0.26, 1.7 + h + roof * 0.8, -d * 0.22], [0.6, 1.5, 0.6], STONE)
    for (const q of [1, -1]) for (const wz of [-0.25, 0.25]) { s.box([0.08, 0.72, 0.56], { at: [q * (w / 2 + 0.03), 1.5 + h * 0.55, wz * d], color: '#ffc06a', glow: 1.3 }); box(s, [q * (w / 2 + 0.07), 1.5 + h * 0.55, wz * d], [0.08, 0.76, 0.06], OAK) }
  })
}
const TOWN = [[31, -7.5, 0.1, 4.6, 6.4, 2.5, '#9b5b42'], [30.4, 7.8, -0.12, 4.4, 5.8, 2.2, '#8d5a45'], [37.5, -3.4, 0.35, 4.8, 6, 2.9, '#a2623f'], [36.6, 4.6, 1.4, 4.4, 6.6, 2.4, '#94563d'], [38, 11.6, 0.2, 4.6, 6, 2.6, '#9e6048'], [33.4, -13.4, 0.7, 4.4, 5.6, 2.2, '#8f543c']]

/** Stone bridge over the stream. The colliders carry the walkers over it. */
function bridge(ctx) {
  const y0 = height(-25.4, -7.1), y1 = height(-17.6, -7.2), L = 7.4, shapes = [], deck = (t) => y0 + (y1 - y0) * t + Math.sin(t * Math.PI) * 0.55
  const steps = 14
  for (let i = 0; i < steps; i++) { const t = (i + 0.5) / steps; shapes.push({ size: [L / steps + 0.02, 0.4, 2.9], at: [(t - 0.5) * L, deck(t) - 0.2, 0] }) }
  ctx.world.piece('stone bridge', (s) => {
    for (let i = 0; i < 18; i++) {
      const t = (i + 0.5) / 18, x = (t - 0.5) * L, lean = Math.atan2(deck(t + 0.02) - deck(t - 0.02), 0.04 * L)
      box(s, [x, deck(t) - 0.17, 0], [L / 18 + 0.03, 0.34, 2.9], { ...STONE, color: i % 2 ? '#a89e8f' : '#9a9082' }, [0, 0, lean])
      for (const q of [1, -1]) { box(s, [x, deck(t) + 0.2, q * 1.42], [L / 18 + 0.03, 0.5, 0.28], { ...STONE, color: i % 3 ? '#a0968a' : '#8f8579' }, [0, 0, lean]); if (Math.abs(x) > 1.75) box(s, [x, deck(t) - 1.1, q * 1.28], [L / 18 + 0.03, 1.8, 0.4], STONE) }
      for (const q of [1, -1]) if (Math.abs(x) <= 1.75) box(s, [x, deck(t) - 0.42 - (1 - Math.sqrt(Math.max(0, 1 - (x / 2) ** 2))) * 0.8, q * 1.28], [0.44, 0.44, 0.44], { ...STONE, color: '#b0a698' }, [0, 0, -x * 0.5])
    }
    for (const x of [-L / 2, L / 2]) for (const q of [1, -1]) box(s, [x, deck(x < 0 ? 0 : 1) + 0.45, q * 1.5], [0.5, 1.2, 0.5], STONE)
  }, shapes, { at: [-21.5, 0, -7.15] })
}
/** The mouth in the hill where the army comes from: old stones around a pale light. */
function barrow(ctx) {
  const y = height(-28.6, -7)
  ctx.world.piece('barrow', (s) => {
    const rock = { color: '#7b776f', surface: 'rock' }
    for (const q of [1, -1]) { s.rock([1.2, 3.8, 1.3], { at: [0, 1.5, q * 1.95], seed: 3 + q, detail: 2, ...rock }); s.rock([1, 2.6, 1.1], { at: [-0.6, 1, q * 3.1], seed: 8 + q, detail: 2, ...rock }) }
    s.rock([1.5, 1, 5.4], { at: [0, 3.75, 0], seed: 5, detail: 2, ...rock }); s.rock([4, 3, 9], { at: [-3.4, 3.6, 0], seed: 11, detail: 2, ...rock })
    box(s, [-1.1, 1.5, 0], [0.4, 3.6, 3.2], { color: '#0b1114', rough: 1 })
    for (let i = 0; i < 7; i++) { const a = (i / 6) * Math.PI; s.ball([0.05, 0.13, 0.09], { at: [0.72, 0.9 + Math.sin(a) * 2.1, Math.cos(a) * 1.75], color: '#9fe0ec', glow: 3, seg: 6 }) }
  }, [], { at: [-28.9, y, -7.05] })
}
defineLook('valley merchant', { ...PERSON, height: 1.86, heads: 6.6, bulk: 1.08, head: 'face', hair: 'short', beard: true, colors: { main: '#6b4a35', trim: '#b58a45', cloth: '#8a7a60', dark: '#2b211a', skin: '#c79a78', hair: '#8c8377', glow: '#ffc36e', metal: '#a9a294' }, draw(k) {
  const { C } = k; k.torso(C.cloth, { belly: 0.03 }).arms({ sleeve: C.main, glove: C.skin, wide: 0.4 }).legs(C.dark, { baggy: 0.3 }).boots(C.dark, { high: 0.5 }).skirt(C.main, 0.7, { flare: 0.04, open: true }).belt(C.trim, { buckle: C.metal })
  k.onHead((s, h, w) => { s.lathe([[w * 1.9, h * 0.2], [w * 1.86, h * 0.25], [w * 1.05, h * 0.3], [w * 0.98, h * 0.5], [w * 0.7, h * 0.66], [0, h * 0.68]], { color: C.main, seg: 20 }); s.torus(w * 1.04, h * 0.03, { at: [0, h * 0.33, 0], color: C.trim, seg: 18 }) })
} })
/** The merchant's wagon. The shop between waves. */
function wagon(ctx) {
  const y = height(WAGON.x, WAGON.z)
  const p = ctx.world.piece('merchant wagon', (s) => {
    box(s, [0, 0.95, 0], [1.7, 0.16, 3], WOOD)
    for (const q of [1, -1]) { box(s, [q * 0.86, 1.25, 0], [0.08, 0.5, 3], WOOD); for (const z of [-1, 1]) s.group({ at: [q * 1.02, 0.58, z], rot: [0, 0, Math.PI / 2] }, () => { s.torus(0.52, 0.07, { rot: [Math.PI / 2, 0, 0], ...OAK, seg: 18 }); s.cylinder(0.12, 0.12, 0.2, { ...IRON, seg: 8 }); for (let i = 0; i < 4; i++) s.box([0.06, 0.05, 1], { rot: [0, (i / 4) * Math.PI, 0], ...OAK }) }) }
    // Canvas over four hoops.
    s.group({ rot: [Math.PI / 2, 0, 0], at: [0, 1.55, 0] }, () => s.loft([{ at: [0, -1.55, 0], w: 1.02, d: 1.12, n: 2.4 }, { at: [0, -0.8, 0], w: 0.96, d: 1.05, n: 2.4 }, { at: [0, 0, 0], w: 1, d: 1.1, n: 2.4 }, { at: [0, 0.8, 0], w: 0.96, d: 1.05, n: 2.4 }, { at: [0, 1.55, 0], w: 1.02, d: 1.12, n: 2.4 }], { color: '#cfc0a0', surface: 'fabric', seg: 18 }))
    box(s, [0, 1.62, 1.56], [1.3, 1.1, 0.06], { color: '#2a2019', rough: 1 }); s.ball([0.12, 0.17, 0.12], { at: [0.75, 2.1, 1.85], color: '#ffc36e', glow: 3.2, seg: 8 }); box(s, [0.75, 2.35, 1.72], [0.05, 0.05, 0.4], IRON)
    // Goods: chests, a barrel, a rack of banners.
    box(s, [1.55, 0.3, 1.3], [0.8, 0.6, 0.6], WOOD, [0, 0.3, 0]); box(s, [1.55, 0.62, 1.3], [0.84, 0.12, 0.64], IRON, [0, 0.3, 0]); s.cylinder(0.34, 0.34, 0.85, { at: [1.6, 0.42, 0.2], ...WOOD, seg: 14 }); for (const h of [0.2, 0.65]) s.torus(0.35, 0.025, { at: [1.6, h, 0.2], ...IRON, seg: 14 })
    for (const [i, c] of ['#8e3b2c', '#2f5d86', '#c08a2e'].entries()) { s.cylinder(0.025, 0.03, 2.4, { at: [-1.5, 1.2, -0.7 + i * 0.6], ...OAK, seg: 6 }); s.box([0.02, 0.9, 0.42], { at: [-1.5, 1.85, -0.46 + i * 0.6], color: c, surface: 'fabric' }) }
  }, [{ size: [2.4, 2.6, 3.2] }], { at: [WAGON.x, y, WAGON.z], turn: WAGON.turn })
  const a = WAGON.turn, mx = WAGON.x + Math.sin(a) * 2.5 + Math.cos(a) * 0.4, mz = WAGON.z + Math.cos(a) * 2.5 - Math.sin(a) * 0.4
  const man = ctx.add(humanoid({ look: 'valley merchant' }), { at: [mx, height(mx, mz), mz], turn: a + 0.2 })
  return { wagon: p, man }
}

export function makeScenery(ctx) {
  const { world } = ctx, foot = height(WALL_X, GATE.z)
  world.piece('wall', (s) => { wall(s, -14.5, GATE.z - 3.2); wall(s, GATE.z + 3.2, 15.5) }, [{ size: [2, TOP, 30], at: [0, TOP / 2, 0.8] }], { at: [WALL_X, foot, 0] })
  world.piece('gatehouse', gatehouse, [], { at: [WALL_X, foot, GATE.z] })
  world.piece('town', (s) => { for (const h of TOWN) house(s, ...h) }, [], { at: [0, 0, 0] })
  bridge(ctx); barrow(ctx); hangPosters(ctx, WALL_X, foot)
  const shop = wagon(ctx)
  // Watch posts of old timber on the slopes.
  world.piece('watch posts', (s) => {
    for (const [x, z, h] of [[-14.5, -13.2, 5], [6.5, -14, 5.6], [-33, 5, 4.6]]) {
      const y = height(x, z)
      for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { box(s, [x + a * 0.8, y + h / 2 - 0.5, z + b * 0.8], [0.2, h + 1, 0.2], OAK); box(s, [x + a * 0.9, y + h + 0.75, z + b * 0.9], [0.12, 1.5, 0.12], OAK) }
      for (const q of [1, -1]) { box(s, [x + q * 0.82, y + h * 0.5, z], [0.1, 0.12, h * 0.9], OAK, [0.95 * q, 0, 0]); box(s, [x, y + h * 0.5, z + q * 0.82], [h * 0.9, 0.12, 0.1], OAK, [0, 0, 0.95 * q]) }
      box(s, [x, y + h, z], [2.5, 0.16, 2.5], WOOD); for (const q of [1, -1]) { box(s, [x + q * 1.15, y + h + 0.55, z], [0.08, 0.7, 2.4], WOOD); box(s, [x, y + h + 0.55, z + q * 1.15], [2.4, 0.7, 0.08], WOOD); s.box([1.75, 0.12, 2.9], { at: [x + q * 0.72, y + h + 1.85, z], rot: [0, 0, -q * 0.62], ...TILE }) }
      s.ball([0.1, 0.14, 0.1], { at: [x, y + h + 1.2, z], color: '#ffbb62', glow: 3, seg: 8 })
    }
  }, [], { at: [0, 0, 0] })
  // The banner over the gate shows the look bought in the shop.
  const flags = ctx.copies((s) => { s.box([0.03, 2.3, 1.1], { color: '#ffffff', surface: 'fabric', round: 0.005 }); s.box([0.05, 0.1, 1.25], { at: [0, 1.18, 0], color: '#6a5a44' }) }, { max: 4 })
  const banners = [-2.75, 2.75].map((q) => flags.add({ at: [WALL_X - 1.52, foot + 3.6, GATE.z + q], scale: 0.9 }))
  const leaves = ctx.copies(door, { max: 2 }), doors = [-1, 1].map((q) => leaves.add({ at: [WALL_X - 0.3, foot - 0.2, GATE.z + q * 0.66] }))
  let jolt = 0, broken = -1
  const smoke = TOWN.slice(0, 4).map(([x, z, , w, , h]) => new THREE.Vector3(x + w * 0.26, height(x, z) + 1.9 + h + w * 0.55, z))
  const r = new Rng(6); let wait = 0
  return {
    ...shop, banners,
    /** A blow against the gate, the end of the gate, and a new one. */
    knock() { jolt = 1 },
    fall() { broken = 0 },
    mend() { broken = -1; jolt = 0 },
    /** Doors and banners move, smoke rises from the town, mist lies in the barrow. */
    step(dt, seconds) {
      for (const b of banners) b.rotation.z = Math.sin(seconds * 1.3 + b.position.z) * 0.05
      jolt = Math.max(0, jolt - dt * 3); if (broken >= 0) broken = Math.min(1, broken + dt * 1.7)
      doors.forEach((d, i) => { const q = i ? 1 : -1, k = Math.max(0, broken) ** 2; d.rotation.set(0, k * q * 0.16, Math.sin(jolt * 14 + i) * jolt * 0.07 + k * 1.5); d.position.y = foot - 0.2 + k * 0.3 })
      if ((wait -= dt) > 0) return
      wait = 0.35
      const at = r.pick(smoke); ctx.fx.burst({ at, dir: UP, spread: 0.2, count: 1, color: '#b8b2aa', color2: '#9a958f', speed: 0.9, size: 0.7, grow: 3.4, life: 4, gravity: -0.18, drag: 0.4, shape: 'smoke', alpha: 0.22 })
      const a = noise(seconds, 2) * TAU; ctx.fx.burst({ at: MIST.set(-27.6, height(-27.6, -7) + 0.5, -7 + Math.sin(a) * 1.2), count: 1, color: '#bfe6ee', color2: '#8fb8c4', speed: 0.4, size: 1.1, grow: 2.2, life: 2.6, gravity: -0.05, shape: 'smoke', alpha: 0.2 })
    },
  }
}
const UP = new THREE.Vector3(0, 1, 0), MIST = new THREE.Vector3()
