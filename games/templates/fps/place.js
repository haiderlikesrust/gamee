import { air, burning, car, driftDust, quarter, smoke, townLamps, way } from '@ploot/engine'
import { hangPosters } from './posters.js'

// Where it all happens. Everything is plain data: [x, z] in metres, turn is the
// way a front looks (0 = +Z, Math.PI = -Z, Math.PI / 2 = +X). The player starts in
// the south at z = 45 and looks to -Z.

const N = Math.PI, E = Math.PI / 2, W = -Math.PI / 2

export const QUARTER = {
  seed: 6, damage: 0.55, area: [-50, -59, 20, 53], start: { at: [0.8, 45], turn: N },
  streets: [
    { at: [0, -3], length: 112, width: 8, pavement: 2.4, crossings: [36], cuts: [[-1, 3, 4.4], [-1, -35, 6]] },
    { at: [-28.4, -38], length: 43.4, turn: E, width: 4.8, pavement: 1.2, lamps: true },
  ],
  rows: [
    // East side, west side in two halves with the way into the yard between them, the north corner.
    { from: [6.55, -60], turn: W, length: 113, enter: 4, floors: [2, 4], collapse: 0.25, gaps: 4 },
    // Behind the east side, so that no alley ends in an empty field.
    { from: [19.6, -60], turn: W, length: 113, floors: [2, 3], width: [12, 16], back: true, damage: 0.35 },
    { from: [-6.55, 52], turn: E, length: 49.8, enter: 1, floors: [2, 4], collapse: 0.3 },
    { from: [-6.55, -2.2], turn: E, length: 31.4, floors: [3, 4], width: [9, 11] },
    { from: [-6.55, -42.6], turn: E, length: 18, floors: [2, 3] },
    // Around the yard: south, west.
    { from: [-16.4, 11.4], turn: N, length: 24, floors: [2, 4], depth: 9 },
    { from: [-39.8, 12], turn: E, length: 45.6, floors: [3, 5], depth: 9, width: [11, 15], back: true },
    // The far side of the back lane, and the two ends of the street.
    { from: [-51, -42.3], turn: 0, length: 44, floors: [2, 4], depth: 9, back: true },
    { from: [10, 54], turn: N, length: 20, floors: [3, 4], depth: 9, back: true, damage: 0.3 },
    { from: [-10, -61], turn: 0, length: 20, floors: [3, 5], depth: 9, back: true },
  ],
  houses: [{ name: 'house', at: [-28, -27], size: [17, 11], turn: 0, style: 'oldtown', floors: 3, enter: 2, damage: 0.45, seed: 12, shops: false, balconies: false }],
  yards: [[-39.8, -21.4, -16.4, 11.4, 'cobble'], [-16.6, -2.2, -6.4, 2.2, 'cobble']],
  walls: [{ from: [-39.8, -22.4], to: [-36.6, -22.4], gaps: [[1.5, 1.5]] }, { from: [-19.4, -22.4], to: [-16.2, -22.4], gaps: [[1.6, 1.5]] },
    // Where rows of houses do not quite meet: nobody leaves the quarter here.
    { from: [-7.4, 51.4], to: [-7.4, 54.6], height: 2.8 }, { from: [6.4, 53.3], to: [20.4, 53.3], height: 2.8 }, { from: [6.4, -60.3], to: [20.4, -60.3], height: 2.8 }, { from: [-13, -60.6], to: [-6.4, -60.6], height: 2.8 }, { from: [-48, -42.6], to: [-48, -33], height: 2.8 }],
  props: [
    // The way in, and what the unit brought along.
    { kind: 'supply', at: [-3.9, 41.2], turn: 0.55 }, { kind: 'tent', at: [-4.1, 48.2], turn: E }, { kind: 'basket', at: [4.4, 47.6], turn: 0.1, count: 2 },
    // The street, from cover to cover.
    { kind: 'sandbags', at: [2.4, 36.6], turn: 0.06, length: 3 }, { kind: 'barrier', at: [-2.6, 32], turn: 0.1 }, { kind: 'cube', at: [3.6, 28.6], turn: 0.3 },
    { kind: 'sandbags', at: [-2.9, 21.4], turn: -0.08, length: 3.4 }, { kind: 'crate', at: [3.9, 18.2], turn: 0.2, count: 2 }, { kind: 'barrier', at: [0.6, 14.6], turn: -0.12 },
    { kind: 'sandbags', at: [-3.1, 9.2], turn: 0.1, length: 3 }, { kind: 'barricade', at: [3, 8.4], turn: -0.1 }, { kind: 'dumpster', at: [5.5, 1.2], turn: W, y: 0.12 },
    { kind: 'sandbags', at: [0.4, -3.4], turn: 0.05, length: 3.6, bend: 0.7 }, { kind: 'barrier', at: [3, -9.4], turn: 0.2 }, { kind: 'cube', at: [-3.2, -10.6], turn: -0.2 },
    // The road block that nobody passes.
    { kind: 'container', at: [-3.2, -17.4], turn: 0.05 }, { kind: 'container', at: [3.4, -17.8], turn: -0.04 }, { kind: 'razor', at: [0, -14.9], turn: 0, length: 9 }, { kind: 'hedgehog', at: [-1.8, -13.3], turn: 0.4 }, { kind: 'hedgehog', at: [2.3, -13], turn: 1.1 },
    // The yard: a market that nobody packed up.
    { kind: 'sandbags', at: [-22.6, 0.6], turn: E, length: 3.4, bend: 0.8 }, { kind: 'stall', at: [-19.4, 6.6], turn: 3.9 }, { kind: 'stall', at: [-23.4, 9], turn: 3.2 }, { kind: 'stall', at: [-34.6, 8.6], turn: 2.8 }, { kind: 'crate', at: [-21.4, 4.6], turn: 0.4, count: 2 },
    { kind: 'barrier', at: [-27.6, 4.4], turn: 0.5 }, { kind: 'generator', at: [-38, 3.4], turn: 1.4 }, { kind: 'cube', at: [-34.4, 1.2], turn: 0.4 }, { kind: 'sandbags', at: [-28.4, -5.8], turn: -0.1, length: 3.4, bend: 0.5 }, { kind: 'crate', at: [-36.6, -5.2], turn: 0.1, count: 2 },
    { kind: 'barrier', at: [-21.4, -8], turn: -0.5 }, { kind: 'barricade', at: [-34.2, -11.2], turn: 0.2 }, { kind: 'sandbags', at: [-25.2, -14.4], turn: 0.1, length: 3 }, { kind: 'rubble', at: [-18.8, -13.4], turn: 0.3, area: [1.8, 1.4], height: 1 }, { kind: 'tarp', at: [-38.2, -15.6], turn: E }, { kind: 'spool', at: [-30.6, -16.6], turn: 0.8 },
    // The lane and the way out.
    { kind: 'dumpster', at: [-19.6, -35], turn: 0, y: 0.12 }, { kind: 'barrier', at: [-15.4, -38.4], turn: E }, { kind: 'crate', at: [-10.6, -40], turn: 0.2, count: 2 }, { kind: 'container', at: [-46.6, -38], turn: E, open: true }, { kind: 'barrier', at: [-37.6, -39.6], turn: 1.4 },
    { kind: 'sandbags', at: [-1.4, -39.6], turn: 0.4, length: 3 }, { kind: 'cube', at: [3.4, -36.4], turn: 0.2 }, { kind: 'basket', at: [3.6, -45], turn: 0.05, count: 2 }, { kind: 'barrier', at: [-3, -47.4], turn: 0.1 }, { kind: 'drum', at: [5.1, -28.4], turn: 0, count: 3 }, { kind: 'crate', at: [-3.4, -26], turn: 0.3, count: 2 },
  ],
  wrecks: [[1.9, 23.6, 1.15], [-1.7, 2.6, 0.45], [-30.4, -0.4, 1.9], [1.2, -31, 2.5]],
  trees: [[-29.4, 8.6], [-37.6, -8.8], [-18.6, -4.4], [-6, 30], [6, -8]],
  litter: [[-2.6, 38, 1.4, 3.3], [2.8, 31, 1.4, 3], [-3, 25, 1.3, 3], [2.4, 12, 1.4, 3.2], [-2.8, 14, 1.4, 3], [-26, 1, 3, 3], [-23, -11, 2.6, 2.6], [-34, 4.6, 2.6, 2.6], [-28, -38, 3.2, 1.8], [-14, -38, 3, 1.8], [0, -44, 3, 3]],
  wires: [[[-6.5, 6.2, 36], [6.5, 6.8, 34]], [[-6.5, 5.4, 27], [6.5, 5.1, 29.5]], [[-6.5, 6.6, 19], [6.5, 6.1, 15]], [[-6.5, 5.7, 11], [6.5, 6.4, 7]], [[-6.5, 6.9, -8], [6.5, 6, -5]], [[-16.4, 6, 8], [-39.8, 6.8, 2]], [[-24, 7, 11.4], [-26, 6.6, -21.4]], [[-16.4, 5.6, -6], [-39.8, 6.2, -9]], [[-30, 5.6, -32.6], [-28, 6.4, -42.2]]],
  clutter: [
    { x: 5.9, z: [-54, 46], turn: W, kinds: ['bin', 'crate', 'pallet', 'drum', 'bench', 'bricks', 'tyres', 'sandbags'], step: [6, 11] },
    { x: -5.9, z: [6, 38], turn: E, kinds: ['bin', 'pallet', 'crate', 'bricks', 'bench', 'drum'], step: [6, 11] },
    { x: -39, z: [-20, 10], turn: E, y: 0.04, kinds: ['pallet', 'crate', 'tyres', 'drum', 'spool'], step: [6, 10] },
  ],
  tower: { at: [-1.4, -57.6], height: 22 },
  skyline: { turns: [N - 0.3, N + 0.35, N + 1, 0.4], far: 112 },
}

/** Parts of the quarter that missions talk about: [x0, z0, x1, z1]. */
export const ZONES = {
  street: [-16, -13, 16, 34], yard: [-39.6, -21.8, -16.6, 11], lane: [-46, -42, -7, -33.8], north: [-6, -56, 6, -21], south: [-8, 14, 16, 50],
}
/** Fires that burn and things that smoke: [x, z, how big]. A game pays for every one of them. */
const FIRES = [[1.9, 23.6, 1], [-30.4, -0.4, 0.8]], SMOKE = [{ at: [-3.4, 2, -24], look: 'black', size: 1.5, density: 0.9 }, { at: [30, 6, -40], look: 'grey', size: 2.4, density: 0.7 }]
/** Boxes of ammunition: x, z, turn. One is in the house, that is where it runs short. */
export const AMMO = [[-5.4, 16.8, E], [-17.2, 3.6, W], [-29.4, -20.4, 0], [-12.8, -34.9, 0]]
/** The field store at the tent, where the coin is spent. reach: metres. */
export const STORE = { at: [-3.9, 41.2], reach: 2.6 }
/** The pickup that takes the player home. */
export const EXIT = { at: [1.2, -50.4], turn: 0.35 }

export function buildPlace(ctx) {
  const place = quarter(ctx, { ...QUARTER, props: [...QUARTER.props, ...AMMO.map(([x, z, turn]) => ({ kind: 'ammo', at: [x, z], turn, hide: false }))] })
  ctx.nav(place.nav)
  place.fires = FIRES.map(([x, z, size]) => burning(ctx, { at: [x, 0.5, z], size }))
  for (const s of SMOKE) smoke(ctx, s)
  // Made for the dark, off by day: a lamp that is added during a run would build every shader again.
  place.lights = townLamps(ctx, place, { count: ctx.renderer.quality ? 6 : 3, indoor: ctx.renderer.quality ? 3 : 1, day: true })
  lampsFollow(ctx, place)
  place.truck = car('pickup', { seed: 4, dirt: 0.8, color: '#5f6350' })
  place.truck.object.position.set(EXIT.at[0], 0, EXIT.at[1]); place.truck.object.rotation.y = EXIT.turn
  ctx.scene.add(place.truck.object)
  ctx.physics.add({ kind: 'box', at: [EXIT.at[0], 0, EXIT.at[1]], size: [1.9, 1.7, 5], turn: EXIT.turn, tag: 'metal' })
  hangPosters(ctx)
  driftDust(ctx, { amount: 0.8 })
  air(ctx, { battle: 0.7 })
  // Looks at every step a man could take. That is a tenth of a second of work, so it belongs here and not on the click on Play.
  way(ctx)
  return place
}
/** Time of day: see MISSIONS. What the creator picked, and his rules, stand above it. */
export const setMood = (ctx, mood) => { ctx.light.set({ mood }) }

/** How strongly the lamps burn in a light, 0 is off. */
const LAMPS = { night: 1.25, dusk: 0.45, dawn: 0.45, storm: 0.3 }
/** Lamps follow the light, whoever changed it: a mission, the creator or a rule. */
function lampsFollow(ctx, place) {
  const { sky, renderer } = ctx.light, power = place.lights.map((l) => l.intensity)
  sky.onChange = () => {
    const low = sky.mood === 'dusk' || sky.mood === 'dawn'
    // A low sun would fill the street with so much lit dust that nobody is seen in it.
    renderer.post.shafts = low ? 0.55 : 1
    place.lights.forEach((l, i) => { l.intensity = power[i] * (LAMPS[sky.mood] ?? 0) })
  }
  sky.onChange()
}
