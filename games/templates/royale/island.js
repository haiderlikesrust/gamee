import { air, bellTower, building, car, foliage, forest, landMap, prop, rocks, terrain, water, wide, wreck } from '@ploot/engine'
import { field, FLATS, height, HOUSES, inland, PLACES, ROADS, SEA, SIZE } from './land.js'
import { spotsOf } from './loot.js'
import { bales, lighthouse, mast, pier, post, tanks } from './marks.js'
import { hangPosters } from './posters.js'
import { BALES, CARS, POSTS, THINGS } from './things.js'

// Builds the island out of the numbers in land.js and things.js, once, while the game loads.

export async function buildIsland(ctx) {
  const on = (list, x, z, more) => list.some(([, hx, hz, , w, d]) => Math.hypot(x - hx, z - hz) < Math.max(w, d) * 0.62 + more)
  const alone = HOUSES.filter(([, x, z]) => !FLATS.some((f) => Math.hypot(x - f.at[0], z - f.at[1]) < f.radius))
  await ctx.loading('Raising the island', 0.08)
  const land = terrain(ctx, { size: SIZE, seed: 4, height, flats: [...FLATS, ...alone.map(([, x, z, , w]) => ({ at: [x, z], radius: w * 0.72 }))], roads: ROADS, water: SEA, bounds: false, horizon: false, view: 1500 })
  const y = (x, z) => land.height(x, z)
  water(ctx, { terrain: land, kind: 'sea', level: SEA, waves: 0.7, deep: '#0c3446', shallow: '#3f8078', clear: 4 })

  // Soil between rows of green, only a picture: people walk over it as over any other ground.
  land.clear((x, z) => { const [k, a] = field(x, z); return k > 0 && (k < 1.6 || (((a % 4.4) + 4.4) % 4.4) < 2.9) && !on(HOUSES, x, z, 2) })

  await ctx.loading('Building the village and the harbour', 0.3)
  const houses = HOUSES.map(([style, x, z, turn, w, d, floors, enter], i) => building(ctx, { style, at: [x, y(x, z) + 0.04, z], turn, size: [w, d], floors, enter, damage: 0.12, seed: 7 + i * 5 }))
  THINGS.forEach(([kind, x, z, turn = 0, more], i) => prop(ctx, kind, [x, y(x, z), z], { turn, seed: i + 3, ...more }))
  for (const [i, [kind, x, z, turn, burnt]] of CARS.entries()) {
    if (burnt) { wreck(ctx, kind, [x, y(x, z), z], { turn, seed: i + 2 }); continue }
    const c = car(kind, { seed: i + 4, dirt: 0.7 }); c.object.position.set(x, y(x, z), z); c.object.rotation.y = turn; ctx.scene.add(c.object); ctx.physics.add({ kind: 'box', at: [x, y(x, z), z], size: [c.width, c.height, c.length], turn, tag: 'metal' })
  }
  bellTower(ctx, { at: [-86, y(-86, 24), 23], turn: 0.1, seed: 3, height: 23 })
  mast(ctx, 16, y(16, -6), -6); lighthouse(ctx, 131, y(131, -104), -104); tanks(ctx, [[-114, 166, 5, 6.4], [-126, 162, 4, 5.4]], y); bales(ctx, BALES, y)
  const signs = hangPosters(ctx, y), quay = pier(ctx, 184, 18), posts = POSTS.map(([x, z, turn]) => post(ctx, x, y(x, z), z, turn))

  await ctx.loading('Planting the woods', 0.55)
  const place = (x, z, k) => PLACES.some((p) => p.id !== 'camp' && Math.hypot(x - p.at[0], z - p.at[1]) < p.radius * k)
  const busy = (x, z, r) => THINGS.some(([, tx, tz]) => Math.abs(tx - x) < r && Math.abs(tz - z) < r)
  // As many trees on every computer. They stop bullets and hide people, so fewer of them on a phone would be another
  // match: another one than the friend plays, and another one than ours when a run is played again.
  forest(ctx, { terrain: land, kinds: { oak: 3, birch: 2, timber: 2, bush: 3 }, count: 1100, seed: 5, clumps: 0.86, avoid: (x, z) => inland(x, z) < 15 || field(x, z)[0] > -2.5 || on(HOUSES, x, z, 3.4) || place(x, z, 0.92) || busy(x, z, 3.4) || Math.hypot(x + 126, z + 96) < 14 })
  // Grass is only a picture.
  if (ctx.renderer.quality) foliage(ctx, { terrain: land, avoid: (x, z) => on(HOUSES, x, z, 0.2) })
  rocks(ctx, { terrain: land, count: 150, seed: 9, size: [0.5, 2.4] })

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

/** Every pitched roof carries whoever comes down on it: two slopes over the house. Without them he would fall through a hall and stand in the tiles of a farm up to his belt. */
function roofs(ctx, houses, list) {
  list.forEach(([style, x, z, turn, w, d], i) => {
    if (style !== 'farm' && style !== 'warehouse') return
    const hall = style === 'warehouse', H = houses[i].size[1], rise = d * (hall ? 0.17 : 0.3), over = 0.4, run = d / 2 + over, low = H - (rise / (d / 2)) * over, y = houses[i].at[1]
    for (const k of [1, -1]) ctx.physics.add({ kind: 'ramp', at: [x + Math.sin(turn) * k * run / 2, y + low, z + Math.cos(turn) * k * run / 2], size: [w + over * 1.2, H + rise - low + 0.05, run], turn: k > 0 ? turn + Math.PI : turn, tag: hall ? 'metal' : 'concrete' })
  })
}
