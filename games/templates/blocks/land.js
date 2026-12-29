import { blockSky, blockWorld, paintItem, ramp } from '@ploot/engine'

import { hearth } from './farm.js'
import { settle } from './villages.js'
import { carve, masonry } from './vaults.js'

// The place: the island, the camp with the old beacon, the four beacon sites, the
// chests and the trees. Also what is saved of it.

/** The four lands that have a beacon, in the order a player can light them. need is what the fire takes. */
export const LANDS = [
  { id: 'forest', name: 'Forest', color: '#8fe36a', need: { cobble: 'forestStone', coal: 'forestCoal' } },
  { id: 'desert', name: 'Desert', color: '#ffb347', need: { copper: 'desertCopper', coal: 'desertCoal' } },
  { id: 'snow', name: 'Snow', color: '#7fd8ff', need: { iron: 'snowIron', copper: 'snowCopper' } },
  { id: 'peak', name: 'Mountain', color: '#ff7f9e', need: { gold: 'peakGold', opal: 'peakOpal' } },
]
const SKIN = { home: 'grass', forest: 'grass', desert: 'sand', snow: 'snowy_grass', peak: 'snow' }
/** What lies in the chests. The first one stands in the camp. */
const LOOT = { camp: { bread: 2, apple: 2, torch: 3, seeds: 4, meat: 1 }, forest: { copper: 4, torch: 6, bread: 2 }, desert: { iron: 4, gold: 1, bread: 3 }, other: { iron: 2, coal: 4, apple: 3 } }

const SIGNS = {
  forest: ['...##...', '..####..', '.######.', '..####..', '.######.', '########', '...##...', '...##...'],
  desert: ['#..##..#', '.#....#.', '..####..', '#.####.#', '#.####.#', '..####..', '.#....#.', '#..##..#'],
  snow: ['#..##..#', '.#.##.#.', '..####..', '########', '########', '..####..', '.#.##.#.', '#..##..#'],
  peak: ['...##...', '...##...', '..####..', '..#..#..', '.##..##.', '.#....#.', '##.##.##', '########'],
  home: ['...##...', '..####..', '.##..##.', '##.##.##', '##.##.##', '.##..##.', '..####..', '...##...'],
}
/** Stone with a sign on it. Dark while the beacon is cold, shining when it burns. */
const sign = (id, color, lit) => (p) => {
  p.grain(ramp(lit ? '#6d6f7c' : '#474b57', 5, 0.045), { sx: 3, rough: 0.5 })
  for (let i = 0; i < 16; i++) for (const [x, y] of [[i, 0], [0, i], [i, 15], [15, i]]) p.tone(x, y, 0.62)
  SIGNS[id].forEach((row, y) => { for (let x = 0; x < 8; x++) if (row[x] === '#') { p.px(4 + x, 4 + y, lit ? color : '#6b7080'); if (lit) p.glow(4 + x, 4 + y, 1) } })
}
const old = (p) => { const t = ramp('#8b8f9a', 6, 0.04), d = ramp('#8b8f9a', 3, 0.15)[0]; for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const r = y >> 3, q = x + r * 5; p.px(x, y, y % 8 === 7 || q % 11 === 10 ? d : t[1 + Math.floor(p.cloud(x, y, 3) * 4)]) } }

/** Blocks of this game. Add your own here. */
export const PALETTE = { old_stone: { paint: old, hard: Infinity, tool: 'pick', sound: 'stone', drops: null } }
for (const l of [...LANDS, { id: 'home', color: '#ffe08a' }]) for (const lit of [false, true]) PALETTE[`${l.id}_${lit ? 'fire' : 'cold'}`] = { paint: sign(l.id, l.color, lit), hard: Infinity, sound: 'stone', drops: null, light: lit ? 15 : 0 }

Object.assign(PALETTE, masonry, { campfire: hearth })

/** Bytes of something in the save, with every escaped quote. */
function weigh(v) {
  let bytes = 0
  for (const ch of JSON.stringify(v)) { const n = ch.codePointAt(0); bytes += n < 128 ? 1 : n < 2048 ? 2 : n < 65536 ? 3 : 4 }
  return bytes
}
/** What a save may weigh, and the part of it that belongs to each world. Neither can take the room of the other. */
const MOST = 32768, SHARE = { peace: 18000, island: MOST - 18000 - weigh({ start: {}, keep: { peace: '', island: '' } }) }
/** How the player knows them. */
export const WORLDS = { peace: 'Build in peace', island: 'My world' }

export function createLand(ctx) {
  const world = blockWorld(ctx, { seed: ctx.num('worldSeed'), palette: PALETTE, keep: true })
  for (const [id, b] of Object.entries(PALETTE)) paintItem(id, b.paint ?? ((p) => p.fill(b.color)))
  const sky = blockSky(ctx, { minutes: 0, start: 17.2, cover: 0.28, view: ctx.num('viewDistance') })
  const { yaw } = world.start, [sx, sy, sz] = world.cellAt(world.start.at), Y = sy - 1, fx = Math.sin(yaw), fz = Math.cos(yaw)
  /** Cell that is so many blocks ahead of the start and to the right of it. */
  const from = (ahead, right) => [sx + Math.round(fx * ahead - fz * right), sz + Math.round(fz * ahead + fx * right)]
  const toCamp = (x, z) => (Math.abs(sx - x) > Math.abs(sz - z) ? (sx > x ? 0 : 1) : sz > z ? 2 : 3)

  const ground = (x, z) => world.cellAt(world.top(world.center(x, 0, z).x, world.center(x, 0, z).z))[1] - 1
  /** Level ground around a cell with steps of one block down or up to the land around it. Trees near it are taken away. leave(x, z) keeps what stands there. */
  function level(cx, cz, r, y, skin, leave) {
    for (let x = cx - r - 5; x <= cx + r + 5; x++) for (let z = cz - r - 5; z <= cz + r + 5; z++) {
      const far = Math.max(0, Math.ceil(Math.hypot(x - cx, z - cz) - r - 0.4))
      if (far > 5) continue
      const now = ground(x, z)
      if (leave?.(x - cx, z - cz)) { for (let v = now + 14; v > now; v--) if (/wood$|leaves$/.test(world.get(x, v, z) ?? '')) world.set(x, v, z, null); continue }
      const want = Math.max(y - far, Math.min(y + far, now)), under = world.get(x, now, z), top = under === 'dirt' && far ? 'grass' : under
      for (let v = Math.max(now, want) + 14; v > want; v--) if (v > now ? /wood$|leaves$|grass$|flower$|cactus$|snow$|bush$/.test(world.get(x, v, z) ?? '') : world.get(x, v, z)) world.set(x, v, z, null)
      if (far && want === now && under === top) continue
      const face = far ? top : skin
      if (world.get(x, want, z) !== face) world.set(x, want, z, face)
      for (let v = want - 1; v > want - 12 && !world.solid(x, v, z); v--) world.set(x, v, z, /grass/.test(face) ? 'dirt' : 'stone')
    }
  }
  function oak(x, z, tall) {
    const y = world.cellAt(world.top(world.center(x, 0, z).x, world.center(x, 0, z).z))[1]
    for (let v = tall - 1; v <= tall + 2; v++) { const r = v < tall + 1 ? 2 : 1; for (let i = -r; i <= r; i++) for (let k = -r; k <= r; k++) if (!(Math.abs(i) === r && Math.abs(k) === r && (v + i) % 2) && !world.get(x + i, y + v, z + k)) world.set(x + i, y + v, z + k, 'leaves') }
    for (let v = 0; v <= tall; v++) world.set(x, y + v, z, 'wood')
  }
  /** A floor, a step, a pillar with a sign on it and four posts around. Some posts are broken until the fire burns. */
  function beacon(id, cx, cz, y, posts, leave) {
    level(cx, cz, 5, y, SKIN[id], leave)
    world.fill([cx - 3, y, cz - 3], [cx + 3, y, cz + 3], 'old_stone').fill([cx - 1, y + 1, cz - 1], [cx + 1, y + 1, cz + 1], 'old_stone').fill([cx, y + 2, cz], [cx, y + 2, cz], 'old_stone').set(cx, y + 3, cz, `${id}_cold`)
    const site = { id, cell: [cx, y + 3, cz], at: world.center(cx, y + 3, cz).clone(), sockets: [], posts: [[-3, -3], [3, -3], [3, 3], [-3, 3]].map(([i, k], n) => [cx + i, y + 1, cz + k, posts[n]]) }
    for (const [x, v, z, tall] of site.posts) for (let j = 0; j < tall; j++) world.set(x, v + j, z, 'old_stone')
    // The old beacon shows which of the four burn.
    if (id === 'home') LANDS.forEach((l, n) => { const cell = [cx + [-2, 2, 0, 0][n], y + 1, cz + [0, 0, -2, 2][n]]; world.set(...cell, `${l.id}_cold`); site.sockets.push({ id: l.id, cell }) })
    return site
  }

  // ---- The camp: level grass, wood close by, a chest, and room for a card stand at the left.
  level(sx, sz, 10, Y, 'grass')
  const [hx, hz] = from(11, 5), sites = {}
  sites.home = beacon('home', hx, hz, Y, [2, 1, 3, 1])
  for (const [a, r, n] of [[4, -10, 4], [-3, 9, 5], [13, -7, 4]]) oak(...from(a, r), n)
  const [lx, lz] = from(7, -4)
  for (let i = 0; i < 4; i++) world.set(lx + (Math.abs(fx) > 0.7 ? 0 : i), Y + 1, lz + (Math.abs(fx) > 0.7 ? i : 0), 'wood', Math.abs(fx) > 0.7 ? 2 : 1)
  const [fireX, fireZ] = from(4, 4)
  world.set(fireX, Y + 1, fireZ, 'campfire')
  const [cx, cz] = from(7, 1)
  world.set(cx, Y + 1, cz, 'chest', toCamp(cx, cz))
  for (const [a, r, b] of [[6, 2.4, 'cobble'], [15, 9, 'moss_cobble'], [6, 7, 'moss_cobble'], [14, 0.4, 'cobble']]) { const [x, z] = from(a, r); if (!world.get(x, Y + 1, z)) world.set(x, Y + 1, z, b) }

  // ---- The four sites. Tower, gate and ring come with the land, the last one is the summit.
  const place = (id, name, dz, dy, posts, leave) => { const p = world.places[name] ?? world.spawnSpots({ biome: id, min: 30, max: 75, near: world.start.at })[0]; if (!p) return; const [x, y, z] = world.cellAt(p); sites[id] = beacon(id, x, z + dz, world.places[name] ? y + dy : y - 1, posts, leave) }
  place('forest', 'tower', -4, -1, [3, 1, 2, 1], (x, z) => Math.abs(x) < 6 && z > 4); place('desert', 'gate', -4, -2, [1, 3, 1, 2], (x, z) => Math.abs(x) < 7 && z > 5)
  if (world.places.ring) { const [x, , z] = world.cellAt(world.places.ring); for (let v = ground(x, z + 4), k = 0; k < 3; k++) world.set(x, v - k, z + 4, null) }
  place('snow', 'ring', 4, -1, [1, 2, 1, 3], (x, z) => Math.abs(Math.hypot(x, z) - 6.1) < 0.8)
  let top = [0, 0, 0]
  for (let x = 8; x < world.size[0] - 8; x += 2) for (let z = 8; z < world.size[2] - 8; z += 2) { const y = ground(x, z); if (y > top[1]) top = [x, y, z] }
  sites.peak = beacon('peak', top[0], top[2], Math.min(top[1], world.size[1] - 7), [2, 1, 1, 3])

  const halls = carve(ctx, world, sites, ground)
  const towns = ctx.num('villages') ? settle(world, sites, ground, level) : []
  // ---- Making room for all this cut some trees. Leaves that no trunk holds any more go, and the snow on them.
  const leaf = (x, y, z) => world.get(x, y, z)?.endsWith('leaves'), held = new Set(), loose = []
  let edge = []
  for (let x = 0; x < world.size[0]; x++) for (let z = 0; z < world.size[2]; z++) for (let y = 20; y < world.size[1]; y++) if (leaf(x, y, z)) loose.push([x, y, z]); else if (world.get(x, y, z)?.endsWith('wood')) edge.push([x, y, z])
  for (let step = 0; step < 5; step++) edge = edge.flatMap(([x, y, z]) => [[x + 1, y, z], [x - 1, y, z], [x, y + 1, z], [x, y - 1, z], [x, y, z + 1], [x, y, z - 1]].filter((c) => leaf(...c) && !held.has(`${c}`) && held.add(`${c}`)))
  for (const [x, y, z] of loose) if (!held.has(`${[x, y, z]}`)) { world.set(x, y, z, null); if (world.get(x, y + 1, z) === 'snow') world.set(x, y + 1, z, null) }
  // ---- Trees, ores and chests, looked up once.
  const trunks = [], chests = new Map(), ores = {}
  for (let x = 1; x < world.size[0] - 1; x++) for (let z = 1; z < world.size[2] - 1; z++) for (let y = 1; y < world.size[1] - 2; y++) {
    const n = world.get(x, y, z)
    if (!n) continue
    if (n.endsWith('_ore')) (ores[n] ??= []).push([x, y, z])
    else if (y > 19 && n.endsWith('wood') && !n.startsWith('pine') && !world.get(x, y - 1, z)?.endsWith('wood')) trunks.push([x, y, z])
    else if (n === 'chest') chests.set(`${x},${y},${z}`, x === cx && z === cz ? LOOT.camp : LOOT[world.biomeAt(world.center(x, y, z).x, world.center(x, y, z).z)] ?? LOOT.other)
  }

  for (const h of halls) for (const key of h.boxes) chests.set(key, h.loot)

  // ---- What stays. Every run for points gets the untouched island, so all begin at the same place. What somebody built in
  // peace is his: it is saved for him and there again next time.
  const save = ctx.save({ keep: { peace: '', island: '' } }, () => land.saving?.())
  const land = {
    world, sky, sites, chests, halls, towns, start: world.start,
    /** Free floor for a pack stand: ctx.spot(id, { at: land.stand, turn: land.standTurn }). */
    stand: world.center(...((c) => [c[0], Y + 1, c[1]])(from(3, -4))).setY(world.start.at.y).clone(), standTurn: yaw + Math.PI * 0.75,
    /** Puts the world of a mode in place: 'calm' is what this player has built, everything else is untouched. */
    open(mode) { const had = mode === 'calm' && save.keep.peace; land.opened = !had || world.unpack(had); if (!had) world.load() },
    /** False when what was built in peace could not be put into this island. */
    opened: true,
    /** Where the player begins. Somebody may have built there in peace. Then it is on top of that. */
    get begin() { const at = world.start.at.clone(); if (world.solid(sx, sy, sz) || world.solid(sx, sy + 1, sz)) at.y = world.top(at.x, at.z).y; return at },
    /** calm.js puts a function here while somebody builds in peace. It is called right before the game is saved. */
    saving: null,
    saved: (id) => save.keep[id],
    share: SHARE,
    /**
     * Saves a world in place of what was saved of it. Returns null, or why not, and then the old text stays: 'own' when it is larger than its
     * share, 'other' when the other world takes its room, which only a save from before there were shares can do. grew: false lets such an old one stay as large as it is.
     */
    keep(id, text, grew = text.length > save.keep[id].length) {
      if (grew && weigh(text) - 2 > SHARE[id]) return 'own'
      if (weigh({ ...save, keep: { ...save.keep, [id]: text } }) > MOST) return weigh(text) - 2 > SHARE[id] ? 'own' : 'other'
      save.keep[id] = text
      return null
    },
    /** What helps when keep() said no. */
    advice: (id, why) => (why === 'own' ? 'Take down something you built to make room.' : `${WORLDS[id === 'peace' ? 'island' : 'peace']} takes its room. Take down something you built there.`),
    /**
     * A saved world that cannot be opened here is never written over without a word. Asks whether to begin a new one in its place. fresh() runs when the
     * player wants that. Otherwise this visit is not saved and the old text stays. The other world has nothing to do with it.
     */
    ask(id, elsewhere, fresh) {
      const name = WORLDS[id], other = WORLDS[id === 'peace' ? 'island' : 'peace']
      // The run has to be going before something can stop it.
      ctx.time.after(0, () => ctx.hud.choose({
        title: elsewhere ? `${name} was saved on another island` : `Your save of ${name} cannot be read`,
        sub: elsewhere ? 'It does not fit on this one. Begin a new one here?' : 'Begin a new one, or keep the old save and try again after the next update of the game.',
        cards: [
          { name: 'Begin a new one', text: `Replaces your saved ${name}. ${other} stays as it is.`, icon: 'plus' },
          { name: 'Keep the old save', text: 'Look around here. Nothing from this visit is saved.', icon: 'lock' },
        ],
        onPick: (_, i) => { if (!i) fresh() },
      }))
    },
    /** Was this text of world.pack() made on another island? */
    elsewhere(text) { const [v, size, seed] = String(text).split(';'); return v === '1' && /^\d+x\d+x\d+$/.test(size) && /^-?\d+$/.test(seed) && (size !== world.size.join('x') || seed !== String(world.seed)) },
    /** Middle of the nearest trunk that still stands, or null. not("x,y,z") leaves some out. */
    tree(p, not = null) {
      let best = null, near = 1e9
      for (const [x, y, z] of trunks) for (let j = 0; j < 3; j++) if (world.get(x, y + j, z)?.endsWith('wood') && !not?.(`${x},${y + j},${z}`)) { const q = (x + world.origin.x - p.x) ** 2 + (z + world.origin.z - p.z) ** 2 + (y + world.origin.y - p.y) ** 2 * 2; if (q < near) { near = q; best = [x, y + j, z] } break }
      return best && world.center(...best)
    },
    /** Middle of the nearest ore of a kind that is still there, or null. not("x,y,z") leaves some out. */
    ore(name, p, not = null) {
      let best = null, near = 1e9
      for (const c of ores[name] ?? []) { const q = (c[0] + world.origin.x - p.x) ** 2 + (c[2] + world.origin.z - p.z) ** 2 + (c[1] + world.origin.y - p.y) ** 2 * 2.5; if (q < near && world.get(...c) === name && !not?.(c.join())) { near = q; best = c } }
      return best && world.center(...best)
    },
    /** Middle of the nearest block of a kind within some blocks around, above and below, or null. not("x,y,z") leaves cells out. */
    find(name, p, r = 10, up = 5, down = up, not = null) {
      const [x, y, z] = world.cellAt(p); let best = null, near = 1e9
      for (let j = -down; j <= up; j++) for (let k = -r; k <= r; k++) for (let i = -r; i <= r; i++) { const q = i * i + j * j * 1.5 + k * k; if (q < near && world.get(x + i, y + j, z + k) === name && !not?.(`${x + i},${y + j},${z + k}`)) { near = q; best = [x + i, y + j, z + k] } }
      return best && world.center(...best)
    },
    /** Is the player below the ground? The bottom of a lake is dark too, but it has no roof. */
    inCave(p) {
      if (world.lightAt(p).sky >= 0.4 || world.inLiquid(p)) return false
      const [x, y, z] = world.cellAt(p)
      for (let v = y + 1; v < y + 40; v++) { const b = world.block(x, v, z); if (b?.liquid) return false; if (b?.opaque) return true }
      return false
    },
    /** Is the player below the ground or at the mouth of the old mine? */
    inMine: (p) => land.inCave(p) || (!!world.places.cave && Math.hypot(p.x - world.places.cave.x, p.z - world.places.cave.z) < 5),
  }
  return land
}
