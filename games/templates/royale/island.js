import { air, bellTower, building, car, foliage, forest, landMap, noise, prop, rocks, smooth, terrain, water, wide, wreck } from '@ploot/engine'
import { field, FIELDS, FLATS, height, HOUSES, inland, PLACES, ROADS, SEA, SIZE } from './land.js'
import { spotsOf } from './loot.js'
import { bales, kerbed, kerbs, lighthouse, mast, pier, post, tanks } from './marks.js'
import { hangPosters } from './posters.js'
import { BALES, CARS, POSTS, THINGS } from './things.js'

// Builds the island out of the numbers in land.js and things.js, once, while the game loads.

/** Faded paint of the walls. Checkpoints keep their own. */
const PAINT = {
  oldtown: ['#b5a17b', '#a7897a', '#c0bbaf', '#99a3a4', '#a5a998', '#bbaa99'],
  farm: ['#bab19c', '#aa9383', '#c1bdb5', '#a6aa9f', '#b4a486'],
  block: ['#aba599', '#9da4a7', '#b19c8c'],
  warehouse: ['#8a959a', '#9a8d80', '#838e87', '#9d9c97'],
  garage: ['#ada492', '#9ba29f', '#a79184'],
}

export async function buildIsland(ctx) {
  const on = (list, x, z, more) => list.some(([, hx, hz, , w, d]) => Math.hypot(x - hx, z - hz) < Math.max(w, d) * 0.62 + more)
  const alone = HOUSES.filter(([, x, z]) => !FLATS.some((f) => Math.hypot(x - f.at[0], z - f.at[1]) < f.radius))
  await ctx.loading('Raising the island', 0.08)
  // A house gets more level ground at its front and its back than at its sides: that is where the doors are.
  // The block on the hill stands near its edge, and the asphalt of the quay runs on under the first hall: its floor has to lie above it.
  const pads = HOUSES.map(([, x, z, turn, w, d], i) => ({ at: [x, z], size: [w + 1.8, d + 3.4], turn, edge: i === 26 ? 7 : 3, height: i === 12 ? 2.36 : undefined }))
  const land = terrain(ctx, { size: SIZE, seed: 4, height, flats: [...FLATS, ...alone.map(([, x, z, , w]) => ({ at: [x, z], radius: w * 0.72 }))], pads, roads: ROADS, water: SEA, bounds: false, horizon: false, view: 1500 })
  const y = (x, z) => land.height(x, z)
  water(ctx, { terrain: land, kind: 'sea', level: SEA, waves: 0.7, deep: '#12303a', shallow: '#48604f', clear: 2 })
  // The harbour is deep enough for a ship. Whoever falls off the quay or the pier treads water: his head stays above it, and he can walk out.
  ctx.physics.add({ kind: 'box', at: [221, -6.5, 25], size: [58, 5, 110], tag: 'water' })

  // Soil between rows of green, only a picture: people walk over it as over any other ground.
  // The green has gaps and the field frays at its edge.
  land.clear((x, z) => {
    const [k, a] = field(x, z); if (k < -1) return 0
    const green = 1 - smooth((Math.abs((((a % 4.4) + 4.4) % 4.4) - 3.65) - 0.3) / 0.8), gap = smooth((noise(x / 3.3, z / 3.3, 51) + 0.35) / 0.5)
    return smooth((k + noise(x / 2.7, z / 2.7, 52) * 1.4 + 0.6) / 1.3) * (1 - green * gap * smooth((k - 0.8) / 1.5))
  })
  land.plough(FIELDS.map(([x, z, turn, w, d]) => ({ at: [x, z], size: [w, d], turn, gap: 0.66 })))

  await ctx.loading('Building the village and the harbour', 0.3)
  // No two neighbours of a kind wear the same paint. Houses of bare brick and stone keep the colour of their stone.
  const painted = []
  const paint = ([style, x, z], i) => {
    const list = style === 'oldtown' && [3, 5].includes((7 + i * 5) % 6) ? null : PAINT[style]
    const left = list?.filter((c) => !painted.some((o) => o.c === c && Math.hypot(o.x - x, o.z - z) < 60))
    const c = left && (left.length ? left[(i * 3) % left.length] : list[i % list.length])
    painted.push({ x, z, c })
    return c ?? undefined
  }
  const houses = HOUSES.map(([style, x, z, turn, w, d, floors, enter], i) => building(ctx, { style, tint: paint(HOUSES[i], i), at: [x, y(x, z) + 0.04, z], turn, size: [w, d], floors, enter, damage: 0.12, lid: false, seed: 7 + i * 5 }))
  // Things stand level. On a slope each is let into the ground until its lowest corner nearly touches it, by 0.2 m at most.
  const HALF = { container: [3, 1.2], sandbags: [1.6, 0.3], barrier: [1.5, 0.25], cube: [0.7, 0.5], basket: [1.1, 0.55], scaffold: [1.3, 0.7] }
  const base = (kind, x, z, turn, more) => {
    const [a, b] = HALF[kind] ?? [0.5, 0.4], s = Math.sin(turn), c = Math.cos(turn), at = y(x, z)
    return more?.open ? at : at - Math.min(0.2, Math.max(0, at - 0.04 - Math.min(...[[a, b], [a, -b], [-a, b], [-a, -b]].map(([u, v]) => y(x + u * c + v * s, z - u * s + v * c)))))
  }
  THINGS.forEach(([kind, x, z, turn = 0, more], i) => prop(ctx, kind, [x, base(kind, x, z, turn, more), z], { turn, seed: i + 3, ...more }))
  for (const [i, [kind, x, z, turn, burnt]] of CARS.entries()) {
    if (burnt) { wreck(ctx, kind, [x, y(x, z), z], { turn, seed: i + 2 }); continue }
    const c = car(kind, { seed: i + 4, dirt: 0.7 }); c.object.position.set(x, y(x, z), z); c.object.rotation.y = turn; ctx.scene.add(c.object); ctx.physics.add({ kind: 'box', at: [x, y(x, z), z], size: [c.width, c.height, c.length], turn, tag: 'metal' })
  }
  bellTower(ctx, { at: [-88.4, y(-88, 24) - 0.12, 23], turn: 0.1, seed: 3, height: 23 })
  mast(ctx, 14.4, y(14.4, -5), -5); lighthouse(ctx, 131, y(131, -104) - 0.25, -104); tanks(ctx, [[-114, 166, 5, 6.4], [-126, 162, 4, 5.4]], y); bales(ctx, BALES, y)
  kerbs(ctx, land)
  const signs = hangPosters(ctx, y), quay = pier(ctx, 194.6, 18), posts = POSTS.map(([x, z, turn]) => post(ctx, x, y(x, z), z, turn))

  await ctx.loading('Planting the woods', 0.55)
  const place = (x, z, k) => PLACES.some((p) => p.id !== 'camp' && Math.hypot(x - p.at[0], z - p.at[1]) < p.radius * k)
  const busy = (x, z, r) => THINGS.some(([, tx, tz]) => Math.abs(tx - x) < r && Math.abs(tz - z) < r)
  // As many trees on every computer. They stop bullets and hide people, so fewer of them on a phone would be another
  // match: another one than the friend plays, and another one than ours when a run is played again.
  forest(ctx, { terrain: land, kinds: { oak: 3, birch: 2, timber: 2, bush: 3 }, count: 1100, seed: 5, clumps: 0.86, litter: { avoid: (x, z) => on(HOUSES, x, z, 1) }, avoid: (x, z) => inland(x, z) < 15 || field(x, z)[0] > -2.5 || on(HOUSES, x, z, 3.4) || place(x, z, 0.92) || busy(x, z, 3.4) || Math.hypot(x + 126, z + 96) < 14 })
  // Grass is only a picture.
  // Bare under a house and in front of it, then it closes in, in tongues and more at the sides than where people walk.
  const worn = (x, z) => {
    let most = kerbed(land, x, z)
    for (const [, hx, hz, turn, w, d] of HOUSES) {
      if (Math.abs(x - hx) + Math.abs(z - hz) > 26) continue
      const s = Math.sin(turn), c = Math.cos(turn), a = Math.abs((x - hx) * c - (z - hz) * s) - w / 2, b = (x - hx) * s + (z - hz) * c, out = Math.hypot(Math.max(0, a), Math.max(0, Math.abs(b) - d / 2)), wide = b > d / 2 ? 3 : 1.5
      most = Math.max(most, 1 - smooth((out - 0.7 + noise(x / 2.3, z / 2.3, 53) * 0.7) / wide))
    }
    return most
  }
  if (ctx.renderer.quality) foliage(ctx, { terrain: land, avoid: worn }); else land.clear(worn)
  const near = (list, x, z, r) => list.some(([a, b, c]) => Math.hypot((typeof a === 'string' ? b : a) - x, (typeof a === 'string' ? c : b) - z) < r)
  rocks(ctx, { terrain: land, count: 150, seed: 9, size: [0.5, 2.4], avoid: (x, z) => on(HOUSES, x, z, 1.6) || busy(x, z, 2.6) || near(CARS, x, z, 3.6) || near(POSTS, x, z, 3) })

  await ctx.loading('Drawing the map', 0.7)
  const ways = wide(ctx, { size: 470, from: [-40, 44], avoid: (x, z) => inland(x, z) < -2 })
  const trees = [...ctx.physics.colliders].filter((c) => c.kind === 'cylinder' && c.tag === 'tree').map((c) => ({ x: c.pos.x, z: c.pos.z }))
  const map = landMap(ctx, { size: SIZE - 60, water: SEA, roads: ROADS, trees, houses: HOUSES.map(([, x, z, turn, w, d]) => ({ x, z, w, d, turn })), places: PLACES.map((p) => ({ name: p.name, x: p.at[0], z: p.at[1] })) })
  const island = { land, houses, signs, ways, map, posts, quay, height: y }
  island.spots = spotsOf(island)
  for (const [x, h, z] of quay.spots) island.spots.push({ x, y: h, z, inside: true, place: 'harbour', worth: 0.7, free: false })
  roofs(ctx, houses, HOUSES)
  air(ctx, { wind: 0.55, birds: 0.5 })
  return island
}

/** Every pitched roof carries whoever comes down on it: two slopes over the house, with air below them, and the two gables. Without them he would fall through a hall and stand in the tiles of a farm up to his belt. */
function roofs(ctx, houses, list) {
  list.forEach(([style, x, z, turn, w, d], i) => {
    if (style !== 'farm' && style !== 'warehouse') return
    const hall = style === 'warehouse', H = houses[i].size[1], rise = d * (hall ? 0.17 : 0.3), over = 0.4, run = d / 2 + over, low = H - (rise / (d / 2)) * over, y = houses[i].at[1]
    for (const k of [1, -1]) ctx.physics.add({ kind: 'ramp', at: [x + Math.sin(turn) * k * run / 2, y + low, z + Math.cos(turn) * k * run / 2], size: [w + over * 1.2, H + rise - low + 0.05, run], turn: k > 0 ? turn + Math.PI : turn, thick: 0.12, tag: hall ? 'metal' : 'concrete' })
    for (const k of [1, -1]) for (const e of [1, -1]) { const a = e * (w / 2 - 0.1), b = (k * d) / 4; ctx.physics.add({ kind: 'ramp', at: [x + Math.cos(turn) * a + Math.sin(turn) * b, y + H, z - Math.sin(turn) * a + Math.cos(turn) * b], size: [0.2, rise, d / 2], turn: k > 0 ? turn + Math.PI : turn, tag: hall ? 'metal' : 'concrete' }) }
  })
}
