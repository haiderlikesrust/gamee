import { DEPTH, galleries } from './caves.js'

export const HALLS = [
  { id: 'forest', name: 'Root Hall', kind: 'briar', boss: 'Briar Bell', color: '#b6ff6d', stone: 'moss_cobble', trim: 'pine_wood', trap: 'Thorns', loot: { iron: 4, bread: 3, torch: 5 } },
  { id: 'desert', name: 'Sun Kiln', kind: 'kiln', boss: 'Kiln Eye', color: '#ff9945', stone: 'sandstone', trim: 'brick', trap: 'Hot coals', loot: { gold: 3, iron: 4, roast: 2 } },
  { id: 'snow', name: 'Frost Choir', kind: 'chime', boss: 'Glass Chime', color: '#83efff', stone: 'stone_brick', trim: 'ice', trap: 'Ice jets', loot: { opal: 2, gold: 3, torch: 6 } },
]

export const masonry = {
  amber_seam: { color: '#e6a34f', pattern: 'ore', light: 10, hard: 1.6, tool: 'pick', drops: 'coal' },
}
for (const h of HALLS) masonry[h.kind + '_tile'] = {
  hard: 2, tool: 'pick', sound: 'stone', drops: null, light: 8,
  paint(p) {
    p.fill('#29293c').rect(1, 1, 14, 14, '#514353').rect(2, 2, 12, 12, '#301f30')
    for (let x = 3; x <= 12; x++) {
      const y = Math.floor(Math.abs(x - 7.5))
      p.rect(x, 3 + y, 1, 2, h.color, 1).rect(x, 11 - y, 1, 2, h.color, 1)
    }
  },
}

export function carve(ctx, world, sites, ground) {
  // A land without a flat spot has no beacon, and then no hall. n stays the number of the hall in the full list.
  const halls = HALLS.map((h, n) => ({ ...h, n })).filter((h) => sites[h.id]).map((h) => {
    const [x, , z] = sites[h.id].cell, side = x < 80 ? 1 : -1, end = z < 80 ? 1 : -1
    const lx = x + side * 9, top = ground(lx, z)
    return { ...h, x, z, side, end, top, enabled: ctx.num(['briarBoss', 'kilnBoss', 'chimeBoss'][h.n]) > 0,
      entry: world.center(lx, top + 1, z), exit: [x, z + end * 8], at: world.center(x, DEPTH, z).setY(DEPTH), boxes: [] }
  })
  galleries(world, halls, Math.max(0, Math.min(8, Math.round(ctx.num('deepCaves')))))
  for (const h of halls) {
    const { x, z, side, end, top, stone, trim } = h, tile = h.kind + '_tile'
    // Local u points towards the ladder. A rear arch joins the gallery.
    const put = (u, y, v, name, state) => world.set(x + side * u, DEPTH + y, z + end * v, name, state)
    for (let u = -7; u <= 10; u++) for (let v = -7; v <= 7; v++) {
      if (u > 7 && Math.abs(v) > 2) continue
      const wall = Math.abs(v) === 7 || u === -7 || (u === 7 && Math.abs(v) > 1) || (u > 7 && (Math.abs(v) === 2 || u === 10))
      for (let y = -1; y <= 6; y++) {
        const arch = v === 7 && Math.abs(u) < 2 && y >= 0 && y < 4
        const shell = y === 6 || y < 0 || wall
        put(u, y, v, arch || !shell ? null : y === 3 || (y < 0 && Math.max(Math.abs(u), Math.abs(v)) === 5) ? trim : stone)
      }
    }
    for (const s of [-1, 1]) {
      for (const a of [-4, 4]) {
        for (let y = 0; y < 6; y++) put(a, y, s * 4, y === 3 ? 'lamp' : trim)
        for (let i = -1; i <= 1; i++) put(a + i, 5, s * 4, h.id === 'forest' ? 'leaves' : stone)
        if (h.id === 'snow') put(a, 4, s * 3, 'ice')
        if (h.id === 'desert') put(a, 0, s * 5, 'sandstone')
      }
      put(-5, 0, s * 2, 'chest', side > 0 ? 0 : 1)
      h.boxes.push([x - 5 * side, DEPTH, z + s * 2].join())
      for (const a of [-2, 2]) put(a, -1, s * 2, tile)
      put(6, -1, s, tile)
    }
    decorate(h.id, put)
    put(8, -1, 0, tile)
    // Enclose the shaft through any other caves. A lit lintel marks the way down.
    for (let y = 0; y <= top - DEPTH + 2; y++) {
      put(10, y, 0, y % 6 === 2 ? 'lamp' : trim)
      put(9, y, 0, 'ladder', side > 0 ? 1 : 0)
      for (const s of [-1, 1]) put(9, y, s, y === top - DEPTH + 2 ? 'lamp' : stone)
      if (y >= 4 && y <= top - DEPTH) put(8, y, 0, stone)
    }
    for (let y = top - DEPTH + 1; y <= top - DEPTH + 5; y++) for (let u = 7; u <= 9; u++) {
      if (u !== 9 || y > top - DEPTH + 2) put(u, y, 0, null)
    }
    // A short approach from the beacon, including a step up to the lip.
    put(7, top - DEPTH, 0, stone)
    for (let s = -1; s <= 1; s++) put(9, top - DEPTH + 3, s, s ? trim : tile)
  }
  return halls
}

// Keep the central crossing, the rear arch and both chest approaches clear.
function decorate(id, put) {
  for (const s of [-1, 1]) {
    if (id === 'forest') {
      // Buttress roots split as the canopy runs across the ceiling.
      for (const u of [-4, 4]) {
        for (let j = 0; j < 3; j++) {
          put(u, 0, (5 - j) * s, 'pine_wood')
          put(u - Math.sign(u), 0, 4 * s, 'moss_cobble')
          put(u, 4, (3 - j) * s, 'leaves')
          put(u + 1, 5, (3 - j) * s, 'leaves')
        }
        put(u, 1, s * 5, 'pine_wood')
        put(u, 3, s * 2, 'birch_leaves')
        put(u - 1, 4, s * 2, 'leaves')
        put(u + 1, 1, s * 4, 'mushroom')
      }
      for (let i = -5; i <= 5; i++) {
        put(i, 4, s * 6, 'leaves')
        put(i, 5, s * 5, 'leaves')
        if (i % 3 === 0) put(i, 3, s * 6, 'leaves')
        if (i % 2 === 0) put(i, 0, s * 6, 'moss_cobble')
      }
      put(-6, 1, s, 'pine_wood'); put(-6, 2, s, 'pine_wood')
      put(-6, 3, s * 2, 'leaves'); put(-6, 4, s, 'leaves')
    } else if (id === 'desert') {
      // A stepped kiln and a sun disc of fire behind the two chests.
      for (let u = -6; u <= 5; u++) {
        put(u, 0, s * 6, 'brick')
        if (Math.abs(u) > 1) put(u, 1, s * 6, 'sandstone')
        if (u % 3 === 0) put(u, 2, s * 6, 'campfire')
      }
      for (let i = 0; i <= 4; i++) for (let y = 0; y < 6; y++) {
        const r = Math.hypot(i, y - 3)
        if (r < 3.6) put(-7, y, i * s, r < 1.5 ? 'lamp' : r < 2.5 ? 'campfire' : 'brick')
      }
      for (let i = 0; i <= 3; i++) {
        put(-6, 0, s * i, 'brick')
        put(-6, 5, s * i, 'sandstone')
        if (i < 2) put(-6, 1, s * i, 'sandstone')
      }
      for (const u of [-4, 4]) {
        put(u, 1, s * 4, 'yellow_wool')
        put(u, 4, s * 4, 'yellow_wool')
        put(u, 5, s * 3, 'brick')
      }
    } else {
      // High pipes and hanging ice with a broken blue edge.
      for (let i = 0; i <= 5; i++) {
        const height = [5, 4, 2, 3, 5, 2][i]
        for (let y = 0; y <= height; y++) put(-6, y, i * s, y === height ? 'snow' : 'ice')
        put(-6, height - 1, i * s, i % 2 ? 'blue_wool' : 'lamp')
        for (let k = 0; k <= i % 3; k++) put(i - 3, 5 - k, 5 * s, 'ice')
      }
      for (let u = -5; u <= 5; u++) put(u, -1, 5 * s, 'snow')
      for (const u of [-4, 4]) {
        put(u, 0, s * 3, 'ice'); put(u, 1, s * 3, 'snow')
        put(u, 5, s * 2, 'ice')
      }
    }
  }
}
