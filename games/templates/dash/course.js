import { COVERED, DECK, LANE, laneX } from './lanes.js'
import { layRows } from './rows.js'

// The course as plain data: floors, obstacles, upper decks, walls, fuses. It
// draws nothing. place.js turns every piece into models, dasher.js runs on it.
// Forward is +Z. Lanes are -1 (left), 0 and 1 (right). Right is -X.

/** How far ahead pieces exist. Must stay longer than the view through the haze. */
const AHEAD = 175
const BEHIND = 26
/** A jet flies this high inside the hall. Obstacles end at 2.7 m, the view passes the gate at 7.8 m. */
const INDOORS = 4.2

/**
 * rng: seeded random. num: reads a tuning number.
 * kinds: the power-ups that lie on the way.
 * way: a list that gets the safe way through, { z, lane, act }. Only the test player has one.
 * onAdd(kind, piece) and onDrop(piece) are called when a piece comes and goes.
 * goal: metres of a race, 0 for a way without an end. onEnd({ z }) is called when the goal is laid.
 */
export function createCourse({ rng, num, speedScale = 1, kinds = ['magnet', 'double', 'jet', 'shield'], onAdd = () => {}, onDrop = () => {}, way = null, goal = 0, onEnd = () => {} }) {
  const c = {
    floors: [], bars: [], decks: [], walls: [], fuses: [], powers: [], sets: [],
    z: 0, lane: 0, rng, num, speedScale,
    until: { '-1': -99, 0: -99, 1: -99 },
    nextPower: 0, bag: [], set: null,
    /** Up to here the drone catches nobody. It is the end of the first roof, the same in every run. */
    ease: 0,
    goal,
    /** The goal of a race, { z }, once it is laid. */
    end: null,
    /** Places where a new player gets a hint: { z, until, id, lane }. */
    tips: [],
  }

  /** Speed at a distance, in metres per second. */
  c.speedAt = (z) => (num('startSpeed') + (num('fullSpeed') - num('startSpeed')) * (1 - Math.exp(-Math.max(0, z) / num('speedMetres'))) + Math.max(0, z) * num('speedCreep')) * speedScale
  /** 0 easy to 1 hard. */
  c.hardAt = (z) => Math.min(1, Math.max(0, z) / num('hardAtMetres'))
  /** Seconds a jump lasts. Shorter at speed, so the runner never floats past the next row. */
  c.airAt = (z) => num('airSeconds') + (num('airSecondsFast') - num('airSeconds')) * Math.min(1, Math.max(0, (c.speedAt(z) / speedScale - num('startSpeed')) / (num('fullSpeed') - num('startSpeed'))))
  /** Metres between two rows of obstacles. */
  c.rowGap = (z) => c.speedAt(z) * (num('rowSecondsEasy') + (num('rowSecondsHard') - num('rowSecondsEasy')) * c.hardAt(z))

  const bags = {}
  /**
   * Draws from a bag that holds every answer as often as it should come, and fills it again when it is empty. So every
   * course has the same amount of everything that brings points, and only the order is luck. Use it instead of rng.chance().
   */
  c.deal = (name, of) => { const b = (bags[name] ??= []); if (!b.length) b.push(...rng.shuffle([...of])); return b.pop() }

  const add = (list, piece) => { c[list].push(piece); onAdd(list, piece); return piece }
  c.floor = (z0, z1, lane = null) => add('floors', { z0, z1, lane, kind: lane === null ? c.set.kind : 'plank' })
  /** kind: low (jump), high (slide), full (another lane). */
  c.bar = (kind, lane, z, long = 1, o = {}) => {
    const b = add('bars', { kind, lane, z0: z - long / 2, z1: z + long / 2, top: kind === 'low' ? 0.92 : kind === 'high' ? 2.5 : 2.7, bottom: kind === 'high' ? 1.12 : 0, seed: Math.floor(rng.range(0, 1e6)), set: c.set, ...o })
    c.until[lane] = Math.max(c.until[lane], b.z1)
    return b
  }
  c.deck = (lane, z0, z1, o = {}) => { const d = add('decks', { lane, z0, z1, y: DECK, ramp: false, set: c.set, seed: Math.floor(rng.range(0, 1e6)), ...o }); c.until[lane] = Math.max(c.until[lane], z1); return d }
  c.wall = (side, z0, z1) => add('walls', { side, z0, z1, set: c.set })
  c.fuse = (lane, z, y = 1, o = {}) => add('fuses', { x: laneX(lane), y, z, cell: false, ...o })
  c.fuseLine = (lane, z0, z1, y = 1, step = 2.2) => { for (let z = z0; z <= z1; z += step) c.fuse(lane, z, y) }
  /** An arc of fuses that follows a jump over z. */
  c.fuseArc = (lane, z, y = 0) => { const reach = c.speedAt(z) * c.airAt(z) * 0.36; for (let i = -2; i <= 2; i++) c.fuse(lane, z + (i / 2) * reach, y + 1 + 1.25 * (1 - (i / 2) ** 2)) }
  c.go = (z, lane, act = '') => { way?.push({ z, lane, act }); c.lane = lane }

  /** Lays a power-up when the last one is far enough back. */
  c.power = (lane, z, y = 1.1, kind = null) => {
    if (!kind) {
      if (z < c.nextPower) return
      if (!c.bag.length) c.bag = rng.shuffle([...kinds])
      kind = c.bag.pop()
      // A jet indoors would start under the lamps.
      if (kind === 'jet' && COVERED.includes(c.set.kind)) { c.bag.unshift('jet'); kind = 'magnet' }
    }
    c.nextPower = z + num('powerEveryMetres') * (0.95 + rng.range(0, 0.2))
    add('powers', { kind, x: laneX(lane), y, z })
  }

  /** Opens a stretch of floor with one look: roof, yard or hall. */
  c.open = (kind, z = c.z) => { c.set = { kind, z0: z, z1: z, seed: Math.floor(rng.range(0, 1e6)), n: c.sets.length ? c.sets[c.sets.length - 1].n + 1 : 0 } ; c.slab = z; c.z = z }
  c.close = (z = c.z) => { c.set.z1 = z; c.floor(c.slab, z); add('sets', c.set); c.z = z }

  /** Closes a lane for something that already stands there, a card stand for example. It draws nothing. */
  c.block = (lane, z) => c.bars.push({ kind: 'full', lane, z0: z - 0.8, z1: z + 0.8, top: 2.7, bottom: 0, stand: true })

  layRows(c, onEnd)

  /** True when there is no floor for the three lanes between z0 and z1. */
  c.hole = (z0, z1) => { for (let z = z0; z <= z1; z += 1) if (!c.floors.some((f) => f.lane === null && z >= f.z0 && z <= f.z1)) return true; return false }

  /**
   * Height of whatever carries the feet at this place, or null over a hole.
   * y is where the feet are now: things above them do not count.
   */
  c.ground = (x, z, y) => {
    let best = null
    for (const d of c.decks) {
      if (z < d.z0 || z > d.z1 || Math.abs(x - laneX(d.lane)) > LANE * 0.56) continue
      const top = d.ramp ? d.y * ((z - d.z0) / (d.z1 - d.z0)) : d.y
      if (top <= y + 0.55 && (best === null || top > best)) best = top
    }
    if (best === null || best < 0) for (const f of c.floors) if (z >= f.z0 && z <= f.z1 && (f.lane === null || Math.abs(x - laneX(f.lane)) < LANE * 0.62) && y > -0.6) { best = Math.max(best ?? 0, 0); break }
    return best
  }

  /** Height of a jet at this place. Under a roof it goes lower, so neither the runner nor the view meets a beam. */
  c.flightAt = (z) => {
    const high = num('jetHeight')
    let k = 0
    for (const s of c.sets) if (COVERED.includes(s.kind)) k = Math.max(k, Math.min(1, Math.max(0, Math.min((z - s.z0 + 30) / 18, (s.z1 + 24 - z) / 14))))
    return high - Math.max(0, high - INDOORS) * k * k * (3 - 2 * k)
  }

  /** The wall beside this lane at this place, if there is one to run on. */
  c.wallAt = (lane, z) => c.walls.find((w) => w.side === lane && z >= w.z0 && z <= w.z1 - 1) ?? null

  /** Builds ahead of the runner and lets go of what lies behind. */
  c.step = (z) => {
    let guard = 0
    while (!c.end && c.z < z + AHEAD && guard++ < 40) c.next()
    for (const list of ['floors', 'bars', 'decks', 'walls', 'fuses', 'powers', 'sets']) {
      const l = c[list]
      let n = 0
      for (const p of l) { if ((p.z1 ?? p.z) > z - BEHIND) l[n++] = p; else onDrop(p) }
      l.length = n
    }
    while (way?.length > 2 && way[0].z < z - 4) way.shift()
    // Coming trains roll toward the runner and arrive exactly at the place the course planned.
    for (const b of c.bars) if (b.roll) { b.z0 = b.meet + (b.meet - z) * b.roll; b.z1 = b.z0 + b.long }
  }
  /** Lets go of one piece, for example a fuse that was collected. */
  c.drop = (piece) => onDrop(piece)
  /** Takes away obstacles, for a landing or a spare life. */
  c.clear = (z0, z1) => { for (const b of c.bars) if (b.z1 > z0 && b.z0 < z1 && !b.gone) { b.gone = true; onDrop(b, true) } }

  return c
}
