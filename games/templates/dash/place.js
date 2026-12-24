import { Rng, TAU } from '@ploot/engine'
import { LAMP } from './colors.js'
import { EDGE, LANE, laneX } from './lanes.js'
import { POWERS } from './gear.js'
import { PAINTS } from './looks-yard.js'
import { createPosters } from './posters.js'

// Turns the plain course into models. Pieces are shown when the runner comes near
// and freed behind him, so a section may be as long as you like.

const VIEW = 165, BEHIND = 26
/** Which models stand for a kind of obstacle in each district. The seed of the piece picks one. */
const LOOKS = {
  roof: { low: ['duct', 'condenser'], high: ['bridge'], full: ['stairhead', 'chiller'], deck: 'plant' },
  yard: { low: ['barrier', 'sleepers'], high: ['gauge'], full: ['halfbox'], deck: 'wagon' },
  hall: { low: ['crates', 'barrier'], high: ['conveyor'], full: ['press', 'halfbox'], deck: 'plant' },
}
const WIDE = { roof: EDGE * 2 + 0.3, yard: 27, hall: 13.6 }

export function createPlace(ctx, stock, floor, city, lights) {
  /** piece or tile: everything that was made for it. */
  const made = new Map(), waiting = [], open = [], rolling = [], posters = createPosters(ctx)
  let tiles = [], sides = null

  const bag = () => ({ copies: [], lamps: [], floors: [], houses: [] })
  const free = (b) => { for (const c of b.copies) c.free(); for (const l of b.lamps) lights.drop(l); for (const f of b.floors) floor.drop(f); for (const h of b.houses) city.drop(h) }

  /** Called by the course. */
  function add(kind, piece) { waiting.push({ kind, piece }) }
  function drop(piece, broken) {
    const b = made.get(piece)
    if (broken && b) for (const c of b.copies) c.show(false)
    if (b) { free(b); made.delete(piece) }
    const i = waiting.findIndex((w) => w.piece === piece); if (i >= 0) waiting.splice(i, 1)
    const r = rolling.indexOf(piece); if (r >= 0) rolling.splice(r, 1)
  }

  const show = {
    floors(p, b) { b.floors.push(p.lane === null ? floor.add(p.kind, p.z0, p.z1, 0, WIDE[p.kind]) : floor.add('plank', p.z0, p.z1, laneX(p.lane), LANE * 0.86)) },
    sets(p) { open.push({ set: p, z: p.z0, rng: new Rng(p.seed + 1), n: 0 }) },
    bars(p, b) {
      const look = LOOKS[p.set.kind][p.kind], name = p.look ?? (p.long === 6.1 || p.z1 - p.z0 > 5 ? 'container' : look[p.seed % look.length]), x = laneX(p.lane), z = (p.z0 + p.z1) / 2
      const c = stock.take(name, x, 0, z, 0, PAINTS[(p.seed >> 3) % PAINTS.length]); b.copies.push(c); p.copy = c
      if (p.kind === 'full') for (const k of [-1, 1]) b.copies.push(p.halo = stock.take('halo', x + k * 0.98, 2.42, p.z0 - 0.1, 0, '#ff3a24').size(p.roll ? 0.01 : 0.7))
      if (name === 'stairhead') b.copies.push(stock.take('halo', x, 2.2, p.z0 - 0.14, 0, LAMP).size(1.5))
      if (p.roll) {
        rolling.push(p); p.lights = [-1, 1].map((k) => { const h = stock.take('halo', x + k * 0.68, 2.05, p.z0 - 0.2, 0, '#fff0d8').size(3.4); b.copies.push(h); return h })
        p.lamp = lights.lamp(x, 2, p.z0 - 2.5, '#ffe8c6', 46, true); b.lamps.push(p.lamp)
      }
    },
    decks(p, b) { b.copies.push(stock.take(p.ramp ? 'ramp' : LOOKS[p.set.kind].deck, laneX(p.lane), 0, (p.z0 + p.z1) / 2 - (p.ramp ? 0 : 0.1), 0, PAINTS[(p.seed >> 3) % PAINTS.length])) },
    walls(p, b) {
      const x = -p.side * (Math.abs(laneX(1)) + 1.12)
      for (let z = p.z0 + 2; z < p.z1; z += 4) { b.copies.push(stock.take('hoarding', x, 0, z, p.side < 0 ? 0 : Math.PI)); b.copies.push(stock.take('halo', x + p.side * 0.8, 4.3, z + (p.side < 0 ? 0.9 : -0.9), 0, LAMP).size(1.1)) }
      for (let z = p.z0 + 4; z < p.z1; z += 12) b.lamps.push(lights.lamp(x + p.side * 1.6, 3.7, z, LAMP, 26))
    },
    fuses(p, b) { p.copy = stock.take(p.cell ? 'cell' : 'fuse', p.x, p.y, p.z, p.z % TAU); p.halo = stock.take('halo', p.x, p.y, p.z, 0, p.cell ? '#6fdcff' : LAMP).size(p.cell ? 1.15 : 0.8); b.copies.push(p.copy, p.halo) },
    powers(p, b) { const { color } = POWERS[p.kind]; p.copy = stock.take(p.kind, p.x, p.y, p.z); p.halo = stock.take('halo', p.x, p.y, p.z, 0, color).size(2.2); p.beam = stock.take('beam', p.x, 5.6, p.z, 0, color); b.copies.push(p.copy, p.halo, p.beam) },
  }

  // ---- What stands beside the way ---------------------------------------------------

  function street(b, x, z, color = LAMP, power = 44, y = 5.35) { b.lamps.push(lights.lamp(x, y - 0.2, z, color, power)); b.copies.push(stock.take('halo', x, y, z, 0, color).size(2.4), stock.take('cone', x, y, z, 0, color)) }

  const lay = {
    /** 4 m of roof edge. */
    roof(t, z, b) {
      const { rng, n, set } = t, last = z + 4 >= set.z1, mid = z + 2
      if (!last || set.z1 - z > 2) for (const k of [-1, 1]) b.copies.push(stock.take('parapet', k * EDGE, 0, Math.min(mid, set.z1 - 2.1), k > 0 ? 0 : Math.PI))
      if (n === 0 && !set.first) b.copies.push(stock.take('lip', 0, 0, set.z0 + 0.25, Math.PI))
      if (last) b.copies.push(stock.take('lip', 0, 0, set.z1 - 0.25))
      if (n % 5 === 2) { const k = (n / 5 | 0) % 2 ? 1 : -1; b.copies.push(stock.take('floodlight', k * 5.15, 0, mid, k > 0 ? 0 : Math.PI)); street(b, k * 3.85, mid); return }
      if (set.first && z > -8 && z < 12) return // The place in front of the start stays free.
      const k = rng.sign(), what = rng.weighted({ mushroom: 4, skylight: 1.6, mast: 0.8, steam: 1.4, none: 3 })
      if (what === 'steam') { b.copies.push(stock.take('mushroom', k * 4.7, 0, mid)); b.copies.push(stock.take('steam', k * 4.7, 2.4, mid).size(2.1, 3.4, 1)) } else if (what !== 'none') b.copies.push(stock.take(what, k * (what === 'skylight' ? 4.55 : 4.8), 0, mid, what === 'mast' ? rng.range(-0.4, 0.4) : 0))
    },
    /** 6 m of freight deck: tracks, railings, stacked containers, a gantry now and then. */
    yard(t, z, b) {
      const { rng, n, set } = t, mid = z + 3
      if (n === 0) b.copies.push(stock.take('lip', 0, 0, set.z0 + 0.25, Math.PI))
      if (z + 6 >= set.z1) { b.copies.push(stock.take('lip', 0, 0, set.z1 - 0.25)); if (set.z1 - z < 5.8) return }
      b.copies.push(stock.take('tracks', 0, 0, mid)); for (const k of [-1, 1]) b.copies.push(stock.take('railing', k * EDGE, 0, z + 2, k > 0 ? 0 : Math.PI))
      if (n % 9 === 4) { b.copies.push(stock.take('gantry', 0, 0, mid)); posters.gantry(b, mid); for (const x of [-4.4, 0, 4.4]) b.copies.push(stock.take('halo', x, 8.68, mid - 1.25, 0, LAMP).size(2.6)); b.copies.push(stock.take('cone', 0, 8.68, mid - 1.25, 0, LAMP).size(1.5, 1.5, 1.5)); b.lamps.push(lights.lamp(0, 7.6, mid - 1.6, LAMP, 88)); return }
      if (n % 9 === 0 || n % 9 === 7) { const k = n % 2 ? 1 : -1; b.copies.push(stock.take('floodlight', k * 5.15, 0, mid, k > 0 ? 0 : Math.PI)); street(b, k * 3.85, mid) }
      if (n % 9 === 2) b.copies.push(stock.take('signal', rng.sign() * 4.7, 0, mid))
      for (const k of [-1, 1]) { const high = rng.weighted({ 0: 2.4, 1: 3, 2: 3, 3: 1.4 }); for (let i = 0; i < high; i++) b.copies.push(stock.take('stacked', k * (8.1 + (i ? 0.06 * (i % 2) : 0)), i * 2.72, mid, i % 2 ? Math.PI : 0, rng.pick(PAINTS))) }
    },
    /** One bay of the hall. */
    hall(t, z, b) {
      const { n, set } = t
      if (n === 0) b.copies.push(stock.take('gate', 0, 0, set.z0 + 0.3))
      if (z + 8 >= set.z1) { b.copies.push(stock.take('gate', 0, 0, set.z1 - 0.3)); if (set.z1 - z < 7.6) return }
      b.copies.push(stock.take('bay', 0, 0, z)); const k = n % 2 ? 1 : -1
      for (const q of [-1, 1]) b.copies.push(stock.take('halo', q * 4.5, 7, z + 4, 0, LAMP).size(2), stock.take('cone', q * 4.5, 7.05, z + 4, 0, LAMP).size(0.85, 1.05, 0.85))
      if (n % 2 === 0) b.lamps.push(lights.lamp(k * 2.2, 6.4, z + 4, LAMP, 58, true))
    },
  }
  const STEP = { roof: 4, yard: 6, hall: 8 }

  /** Houses on both sides. They do not care about the roofs in the middle. */
  function neighbours(z) {
    for (const k of [-1, 1]) while (sides.at[k] < z + VIEW + 30) {
      const { rng } = sides, long = rng.range(14, 27), wide = rng.range(13, 21), near = rng.range(8.6, 12.5) + (rng.chance(0.25) ? 6 : 0), x = k * (near + wide / 2 + EDGE - 1.2), mid = sides.at[k] + long / 2
      const top = rng.weighted({ low: 5, same: 3.4, high: 2.2 }), y = top === 'low' ? rng.range(-9, -2.5) : top === 'same' ? rng.range(1.5, 6) : rng.range(8, 17), front = rng.pick([0, 0, 1, 2, 2, 3])
      const h = city.house(x, mid, wide, long, y, { front, seed: rng.next(), shade: rng.range(0.25, 0.75), lit: rng.range(0.14, 0.42) })
      if (h) {
        const on = (name, dx, dz, turn = 0) => h.parts.push(stock.take(name, x + dx, y, mid + dz, turn))
        if (rng.chance(0.3)) on('watertank', -k * rng.range(1, 4), rng.range(-4, 4)); if (rng.chance(0.14)) on('chimney', k * rng.range(0, 3), rng.range(-4, 4))
        if (y < 3) for (let i = rng.int(1, 3); i > 0; i--) on(rng.pick(['mushroom', 'skylight', 'mast']), -k * rng.range(1, wide / 2 - 1), rng.range(-long / 2 + 2, long / 2 - 2))
        posters.house(h, k, x - k * wide / 2, y, mid); h.z1 = mid + long / 2; sides.list.push(h)
      }
      sides.at[k] += long + rng.range(1.5, 7)
    }
    while (sides.list.length && sides.list[0].z1 < z - BEHIND - 8) city.drop(sides.list.shift())
  }

  return {
    add, drop,
    begin(seed) {
      waiting.length = open.length = rolling.length = 0; for (const b of made.values()) free(b); made.clear(); for (const t of tiles) free(t.bag); tiles = []
      if (sides) for (const h of sides.list) city.drop(h)
      posters.begin(); sides = { rng: new Rng(seed), at: { '-1': -56, 1: -48 }, list: [] }
    },
    step(z) {
      for (let i = 0; i < waiting.length; i++) { const w = waiting[i]; if ((w.piece.z0 ?? w.piece.z) > z + VIEW) continue; waiting.splice(i--, 1); if (w.piece.gone) continue; const b = bag(); made.set(w.piece, b); show[w.kind](w.piece, b) }
      for (let i = 0; i < open.length; i++) {
        const t = open[i], step = STEP[t.set.kind]
        if (t.n === 0 && !t.house) { t.house = true; const b = bag(), mid = (t.set.z0 + t.set.z1) / 2; b.houses.push(city.house(0, mid, WIDE[t.set.kind] - 0.2, t.set.z1 - t.set.z0 - 0.1, -0.34, { front: t.set.kind === 'roof' ? t.set.seed % 4 : 4, seed: t.rng.next(), shade: 0.55 })); tiles.push({ z1: t.set.z1, bag: b }) }
        while (t.z < t.set.z1 && t.z < z + VIEW) { const b = bag(); lay[t.set.kind](t, t.z, b); tiles.push({ z1: t.z + step, bag: b }); t.z += step; t.n++ }
        if (t.z >= t.set.z1) open.splice(i--, 1)
      }
      for (let i = 0; i < tiles.length; i++) if (tiles[i].z1 < z - BEHIND) { free(tiles[i].bag); tiles[i] = tiles[tiles.length - 1]; tiles.pop(); i-- }
      for (const p of rolling) { const x = laneX(p.lane); p.copy.set(x, 0, (p.z0 + p.z1) / 2); p.lights.forEach((h, i) => h.set(x + (i * 2 - 1) * 0.68, 2.05, p.z0 - 0.2)); p.lamp.z = p.z0 - 2.5 }
      neighbours(z)
    },
  }
}
