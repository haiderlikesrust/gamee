import { LANES } from './lanes.js'

// What the runner meets, and in which order. Every section is one function that
// adds pieces from c.z on and moves c.z forward. c.lane is the lane of the safe
// way: a row may block any lane but that one, so there is always a way through.
// Add your own section here and put it into plan().

const ACTS = ['free', 'free', 'free', 'free', 'jump', 'jump', 'jump', 'slide', 'slide', 'slide'], HARD_ACTS = ACTS.slice(1)

export function layRows(c, onEnd) {
  const { rng, num } = c, queue = [], told = new Set()
  let planks = 2, tour = 0

  c.next = () => {
    // The way of a race ends at the house that is nearest to its goal.
    if (c.goal && c.z >= c.goal - 90) { finish(); return }
    if (!queue.length) plan(); queue.shift()()
  }

  function plan() {
    if (!c.set) { queue.push(start); return }
    // Rooftops, freight yard, rooftops, loading hall, and again.
    const roofs = Math.max(1, Math.round(num('roofBlocks')) - (tour ? 0 : 1)) // The first yard comes early.
    if (tour % 2 === 0) for (let i = 0; i < roofs; i++) queue.push(() => roof(c.deal('roof', [3, 4, 5, 0]), i === roofs - 1 ? 'gap' : i % 2 ? 'gap' : 'wall'))
    else if (tour % 4 === 1) queue.push(yard)
    else queue.push(hall)
    tour++
  }

  // ---- Sections -----------------------------------------------------------------

  /** One rooftop: n rows, or an upper route for 0, then a jump or a wall run to the next house. */
  function roof(n, exit = 'gap') {
    c.open('roof'); c.z += c.rowGap(c.z) * 0.85
    if (n) rows(n); else upper(3)
    c.z += c.rowGap(c.z) * 0.6
    if (exit === 'wall') wallGap(); else gap()
  }

  /** Only in a race: a long free roof with the goal at its start. Nothing is laid behind it. */
  function finish() {
    c.open('roof'); const z = c.z + 22
    for (const l of LANES) c.fuseLine(l, z - 12, z - 3)
    c.end = { z }; onEnd(c.end); c.z = z + 200; c.close()
  }

  /** The freight deck: rows, a track with coming trains, a string of wagons to run on. */
  function yard() {
    c.open('yard'); c.z += c.rowGap(c.z) * 0.7
    const end = c.z + num('yardMetres'), parts = [() => express(), () => upper(c.deal('wagons', [4, 5, 6])), () => rows(3)]
    rows(2)
    for (let i = 0; c.z < end; i++) parts[i % parts.length]()
    c.z += c.rowGap(c.z) * 0.6
    gap()
  }

  /** The loading hall. No sky, warm lamps, obstacles close together. */
  function hall() {
    c.open('hall'); c.z += c.rowGap(c.z) * 0.8
    const end = c.z + num('hallMetres')
    rows(4)
    upper(4)
    while (c.z < end) rows(1)
    c.z += c.rowGap(c.z) * 0.6
    gap()
  }

  /** share: how much of a jump the hole takes. */
  function gap(share = rng.range(0.4, 0.54)) {
    c.close()
    const reach = c.speedAt(c.z) * c.airAt(c.z), wide = Math.min(9.5, Math.max(3.6, reach * share))
    c.fuseArc(c.lane, c.z + wide / 2)
    c.go(c.z + wide / 2, c.lane, 'jump')
    c.z += wide
  }

  /** No floor, but a wall to run on. The first ones have a plank in the far lane too. */
  function wallGap() {
    c.close()
    const v = c.speedAt(c.z), long = v * 1.4 + 6, side = c.lane || rng.sign(), z = c.z
    c.wall(side, z - 4, z + long + 2)
    if (planks-- > 0 || c.deal('plank', [1, 1, 0, 0, 0])) c.floor(z - 1, z + long + 1, -side)
    for (let q = z + v * 0.3; q < z + long - v * 0.15; q += 2.2) c.fuse(side, q, 2.55, { wall: true })
    c.go(z + 1, side, 'wall')
    c.z += long
    tip('wall', z - v * 1.6, z + 2, side)
  }

  /**
   * An upper route in one of the outer lanes: a ramp, then a string of n roofs with
   * holes to jump. It pays much more than the ground beside it.
   */
  function upper(n) {
    c.z += c.rowGap(c.z) * 0.6
    const lane = c.lane || rng.sign(), rest = LANES.filter((l) => l !== lane), z0 = c.z, climb = c.deal('climb', [1, 1, 1, 0, 0])
    c.deck(lane, z0, z0 + 6.4, { ramp: true })
    let z = z0 + 6.4
    const holes = []
    tip('up', z0 - 24, z0 - 1, lane)
    for (let i = 0; i < n; i++) {
      const long = 12.6
      c.deck(lane, z, z + long, { car: i, last: i === n - 1 })
      for (let q = z + 1.6; q < z + long - 1; q += 3.2) c.fuse(lane, q, 3.95, { cell: true })
      z += long
      if (i < n - 1 && i % 2 === 1) { const h = Math.min(7, Math.max(3.4, c.speedAt(z) * c.airAt(z) * 0.4)); holes.push(z + h / 2); z += h }
    }
    c.until[lane] = z
    if (climb) {
      // The hints lead over the top, the ground lanes get their own safe way.
      c.go(z0 + 1, lane, 'ramp')
      for (const h of holes) c.go(h, lane, 'jump')
      const ground = { lane: rest.includes(0) ? 0 : rest[0], quiet: true }
      c.z = z0 + 2
      while (c.z + c.rowGap(c.z) * 1.1 < z) row(c.z += c.rowGap(c.z), rest, ground)
      c.go(z + 1, lane, 'down')
    } else {
      c.lane = rest.includes(0) ? 0 : rest[0]
      c.go(z0 - 2, c.lane)
      c.z = z0 + 2
      while (c.z + c.rowGap(c.z) * 1.1 < z) row(c.z += c.rowGap(c.z), rest)
    }
    c.z = z + c.speedAt(z) * 0.55
  }

  /** One lane is a live track: a train comes toward the runner. The other two have rows. */
  function express() {
    const free = c.lane, track = rng.pick(LANES.filter((l) => l !== free)), rest = LANES.filter((l) => l !== track), z0 = c.z, long = 13.4, meet = z0 + c.rowGap(z0) * 1.4
    const trains = c.hardAt(z0) > 0.35 && c.deal('trains', [1, 1, 0]) ? 2 : 1, apart = c.speedAt(z0) * 2.4, end = meet + (trains - 1) * apart + 62
    for (let i = 0; i < trains; i++) c.bar('full', track, meet + i * apart + long / 2, long, { roll: 0.55, meet: meet + i * apart, long, look: 'loco' })
    c.set.tracks = [...(c.set.tracks ?? []), { lane: track, z0: z0 - 4, z1: end }]
    while (c.z < end) row(c.z += c.rowGap(c.z), rest)
    c.until[track] = end
  }

  // ---- Rows ---------------------------------------------------------------------

  function rows(n, lanes = LANES) { for (let i = 0; i < n; i++) row(c.z += c.rowGap(c.z), lanes) }

  /** Lanes the runner can still reach before z. */
  function reachable(z, lanes, from) {
    return lanes.filter((q) => {
      if (q === from) return true
      let last = -99
      for (let l = Math.min(q, from); l <= Math.max(q, from); l++) last = Math.max(last, c.until[l])
      return z - last > c.speedAt(z) * 0.36 * Math.abs(q - from) + 1.2
    })
  }

  /** One row. who carries the safe lane: the course itself, or the ground below an upper route. */
  function row(z, lanes = LANES, who = c) {
    const hard = c.hardAt(z), can = reachable(z, lanes, who.lane), moved = can.filter((q) => q !== who.lane)
    const lane = moved.length && rng.chance(0.7) ? rng.pick(moved) : can.includes(who.lane) ? who.lane : can[0] ?? who.lane
    const act = c.deal('act', hard < 0.5 ? ACTS : HARD_ACTS), all = lanes.length === 3 && act !== 'free' && c.deal('all', [1, 0, 0, 0, 0])
    const before = c.until[lane], half = c.rowGap(z) * 0.5
    if (act === 'jump') c.bar('low', lane, z, 0.9); else if (act === 'slide') c.bar('high', lane, z, 0.9)
    let open = 0
    for (const l of lanes) {
      if (l === lane) continue
      const kind = all ? (act === 'jump' ? 'low' : 'high') : rng.weighted({ full: 5 + hard * 4, low: 2, high: 2, none: open ? 0.01 : 1.6 - hard })
      if (kind === 'none') { open++; continue }
      // Long containers only where the way to the next row stays wide.
      const long = kind !== 'full' ? 0.9 : c.set.kind === 'yard' && c.rowGap(z) > 13 && c.speedAt(z) * 0.75 + 6.1 < c.rowGap(z) ? 6.1 : 2.6
      c.bar(kind, l, kind === 'full' ? z + long / 2 - 0.45 : z, long)
    }
    if (who.quiet) { who.lane = lane; return }
    c.go(z, lane, act === 'free' ? '' : act)
    if (z - half > before + 1) c.power(lane, z - half)
    if (!c.deal('fuses', [1, 1, 0])) return
    if (act === 'jump') c.fuseArc(lane, z)
    else if (act === 'slide') for (let i = -1; i <= 1; i++) c.fuse(lane, z + i * 2, 0.6)
    else c.fuseLine(lane, Math.max(before + 2, z - 4.4), z + 4.4)
  }

  // ---- The first roof ------------------------------------------------------------

  /** Where a new player gets a hint about a move, the first time it comes. The course is the same with and without it. */
  function tip(id, z, until, lane) { if (!told.has(id)) { told.add(id); c.tips.push({ id, z, until, lane }) } }

  /**
   * The first roof is the same in every run, so every run that counts begins alike: another lane, a jump, a
   * slide and the edge, one after the other. Until its end, c.ease, the drone catches nobody.
   */
  function start() {
    c.open('roof', -46); c.set.first = true; c.z = 13
    const next = () => (c.z += Math.max(15, c.rowGap(c.z)))
    c.fuseLine(0, 9, 18); next()
    c.bar('full', 0, c.z + 0.85, 2.6); for (const l of [-1, 1]) c.fuseLine(l, c.z - 2, c.z + 5)
    c.go(c.z, -1); tip('side', c.z - 17, c.z - 1); next()
    for (const l of LANES) { c.bar('low', l, c.z, 0.9); c.fuseArc(l, c.z) }
    c.go(c.z, -1, 'jump'); tip('jump', c.z - 13, c.z - 1); next()
    for (const l of LANES) { c.bar('high', l, c.z, 0.9); for (let i = -1; i <= 1; i++) c.fuse(l, c.z + i * 2, 0.6) }
    c.go(c.z, -1, 'slide'); tip('slide', c.z - 13, c.z - 1); next()
    tip('gap', c.z - 13, c.z - 0.5); gap(0.47)
    c.ease = c.z + 4; c.nextPower = c.z
  }
}
