import { angleDelta, clamp, lerp, Rng, TAU, THREE } from '@ploot/engine'
import { peak, reach, readMoves } from './moves.js'
import { opening, SECTIONS } from './sections.js'

// Lays the course ahead of the explorer, clears it behind, and knows the way.
// Gap sizes come from moves.js, so whatever a recipe asks for can be jumped.

const AHEAD = 105

export function createCourse(ctx, stock, pieces, critters) {
  const n = ctx.num, m = readMoves(ctx), list = [], coins = [], at = new THREE.Vector3()
  let fresh = true, rng = new Rng(1), order = 0, sections = 0, heading = 0, recent = [], hopFrom = null, standing = null, goal = 0, from = 0

  const course = {
    list, coins, sections: 0,
    /** Highest piece reached so far, and the piece the explorer stands on or left last. */
    best: 0, current: null,
    /** Last island reached. A fall brings the explorer back here. */
    safe: null,
    /** Only in a race: the island with the gate. Nothing is laid behind it. */
    end: null,
    /** Set by main.js. */
    onCamp: null, onCoin: null,
    get(o) { return list[o - (list[0]?.order ?? 0)] ?? null },
  }

  // ---- Builder ----------------------------------------------------------------
  const b = {
    get rng() { return rng }, get last() { return last() }, get heading() { return heading }, d: 0,
    ease: (easy, hard) => lerp(easy, hard, b.d), can: (how, dy) => reach(m, how, dy), peak: (how) => peak(m, how),

    /** Where the next piece goes. Returns its middle and leaves room for its size r. */
    next(o, r) {
      if (o.at) return o.at
      const from = last(), e = from.exit ?? from, how = o.how ?? 'hop'
      const dy = Math.min(o.dy ?? (o.rise ? peak(m, how) * rng.range(o.rise[0], o.rise[1]) : o.up ? rng.range(o.up[0], o.up[1]) : 0.4), peak(m, how) * 0.68)
      const most = reach(m, how, dy), dir = heading + (o.side ?? 0)
      const gap = o.joined ? -0.5 : Math.min(o.gap ?? most * rng.range(lerp(n('gapEasy'), n('gapHard'), b.d) * 0.8, lerp(n('gapEasy'), n('gapHard'), b.d)), most * 0.8)
      const dist = (o.far !== undefined ? o.far : (o.joined ? 0 : from.r) + gap) + r
      return [e.x + Math.sin(dir) * dist, e.y + (o.joined ? 0 : dy), e.z + Math.cos(dir) * dist]
    },
    isle(o = {}) { const r = o.r ?? 3.6, [x, y, z] = b.next(o, r); return put(pieces.isle(rng, x, y, z, r, heading, o.deco ?? 1)) },
    /** Small island after a section. It is where a fall brings you back. */
    rest(o = {}) { const p = b.isle({ r: rng.range(3, 4.4), up: [0.3, 1.4], ...o }); if (sections > 2 && rng.chance(0.25 + b.d * 0.4)) b.critters(1); return p },
    pad(o = {}) { const r = o.r ?? 1.5, [x, y, z] = b.next(o, r); return put(pieces.pad(x, y, z, r)) },
    crumble(o = {}) { const [x, y, z] = b.next(o, 1); return put(pieces.crumble(x, y, z, heading, o.hold ?? 0.8)) },
    bloom(o = {}) { const [x, y, z] = b.next(o, 1.35); return put(pieces.bloom(x, y, z, rng.range(0, TAU), m.bounce)) },
    /** move is [forward, up, sideways] in metres. */
    raft(o = {}) {
      const r = o.r ?? 1.7, [f, u, s] = o.move, [x, y, z] = b.next(o, r), sn = Math.sin(heading), cs = Math.cos(heading), x0 = x - cs * s / 2, z0 = z + sn * s / 2
      const p = put(pieces.raft(x0, y, z0, r, [sn * f + cs * s, u, cs * f - sn * s], o.seconds ?? 5, o.phase ?? 0))
      p.exit = { x: x + sn * f, y: y + u, z: z + cs * f }; p.entry = { x, y, z }
      return p
    },
    wheel(o = {}) { const [x, y, z] = b.next({ ...o, far: last().kind === 'wheel' ? 9.6 - 1.4 : last().r + 3.9 }, 1.4); const p = put(pieces.wheel(x, y, z, o.speed)); for (let i = 0; i < 6; i++) b.coin(x + Math.sin(i * TAU / 6) * 3.2, y + 0.9, z + Math.cos(i * TAU / 6) * 3.2); return p },
    bridge(o) {
      const f = last(), sn = Math.sin(heading), cs = Math.cos(heading), d = f.r - 0.5, p = put(pieces.bridge(f.x + sn * d, f.y - 0.05, f.z + cs * d, heading, o.length, o.saws))
      p.exit = { x: p.x + sn * p.length / 2, y: f.y, z: p.z + cs * p.length / 2 }
      for (let i = 1; i < p.length / 1.6; i++) b.coin(f.x + sn * (d + i * 1.6), f.y + 0.9, f.z + cs * (d + i * 1.6))
      return p
    },
    draft(o) {
      const f = last(), r = 2.1, x0 = f.exit ?? f, dist = o.far ?? f.r + r + 1.1, x = x0.x + Math.sin(heading) * dist, z = x0.z + Math.cos(heading) * dist, y = o.far ? x0.y - 2 : f.y, h = o.height, p = put(pieces.draft(x, y, z, r, h))
      p.exit = { x, y: y + h - 1.8, z }
      for (let i = 0; i < 7; i++) b.coin(x + Math.sin(i * 1.1) * 0.9, y + 0.6 + (i / 6) * (h - 1.6), z + Math.cos(i * 1.1) * 0.9)
      return p
    },
    /** Two walls to kick between, a step half way and a cliff to stand on. Needs an island of 5 m or more. */
    chimney() {
      const f = last(), sn = Math.sin(heading), cs = Math.cos(heading), to = (fw, side) => [f.x + sn * fw + cs * side, f.z + cs * fw - sn * side]
      for (const s of [1.95, -1.95]) { const [x, z] = to(1.2, s); pieces.kickWall(f, x, f.y, z, heading) }
      const [lx, lz] = to(3.05, 0), [cx, cz] = to(5.4, 0)
      put(pieces.ledge(lx, f.y + 2.5, lz, heading))
      const top = put(pieces.cliff(cx, f.y + 5.4, cz, heading))
      for (let i = 0; i < 5; i++) { const [x, z] = to(0.6, i % 2 ? 0.8 : -0.8); b.coin(x, f.y + 1.6 + i * 1.15, z) }
      const [gx, gz] = to(1.2, 1.95); b.coin(gx, f.y + 7.8, gz, 'gem')
      return top
    },
    camp(o = {}) {
      const p = b.isle({ r: 4.8, up: [0.3, 1], deco: 0.5, ...o }), s = rng.sign(), a = heading + s * 1.35
      pieces.camp(p, p.x + Math.sin(a) * 2.6, p.y, p.z + Math.cos(a) * 2.6, heading + 0.5)
      return p
    },
    critters(count) { const p = last(); for (let i = 0; i < count; i++) critters.add(p, (i / count) * TAU + rng.range(0, 0.8), b.d) },

    // ---- Coins ----
    coin(x, y, z, kind = 'coin') { const copy = stock.take(kind, x, y, z, x + z, 1); if (!fresh) copy.grow(); coins.push({ x, y, z, kind, order, copy, taken: false }) },
    coins(points) { for (const [x, y, z] of points) b.coin(x, y, z) },
    /** Coins along the jump from the piece before to this one. */
    trail(count, high) {
      const p = last(), q = hopFrom, from = q.exit ?? q, to = p.entry ?? p, dx = to.x - from.x, dz = to.z - from.z, l = Math.hypot(dx, dz) || 1, a = Math.min(q.r * 0.8, l * 0.3), z = l - Math.min(p.r * 0.7, l * 0.3), h = high ?? 1.1
      for (let i = 0; i < count; i++) { const t = (i + 0.5) / count, s = (a + (z - a) * t) / l; b.coin(from.x + dx * s, lerp(from.y, to.y, t) + 0.95 + h * 4 * t * (1 - t), from.z + dz * s) }
    },
    /** Coins along the way of the raft that was laid last. */
    along(count) { const p = last(), a = p.entry, z = p.exit; for (let i = 0; i < count; i++) { const t = (i + 0.5) / count; b.coin(lerp(a.x, z.x, t), lerp(a.y, z.y, t) + 1.5, lerp(a.z, z.z, t)) } },
    ring(count, r) { const p = last(); for (let i = 0; i < count; i++) b.coin(p.x + Math.sin((i / count) * TAU) * r, p.y + 0.9, p.z + Math.cos((i / count) * TAU) * r) },
  }
  const last = () => list[list.length - 1]
  function put(p) { hopFrom = last() ?? null; p.order = order++; list.push(p); if (!fresh) for (const c of p.copies) c.grow(); return p }

  function section() {
    if (goal && last().z >= goal) { const p = b.isle({ r: 6.4, how: 'double', up: [0.4, 1.2], deco: 0 }); b.trail(3); pieces.gate(p, heading); course.end = p; return }
    sections++; course.sections = sections; b.d = clamp((sections - 1) / n('rampSections'))
    heading += angleDelta(heading, rng.range(-0.6, 0.6)) * 0.7
    if (sections % Math.round(n('campEvery')) === 0) { b.camp({ how: 'double', up: [0.4, 1.4] }); b.trail(3); return }
    const table = {}
    for (const [id, s] of Object.entries(SECTIONS)) if (sections > s.from && !recent.includes(id) && (!s.ok || s.ok(b))) table[id] = s.weight
    const id = rng.weighted(table)
    recent = [id, ...recent].slice(0, 3)
    SECTIONS[id].build(b)
  }

  // ---- Life of the course -----------------------------------------------------
  function clear() { for (const p of list) pieces.remove(p); for (const c of coins) c.copy.free(); list.length = coins.length = 0; critters.clear(); order = sections = 0; heading = 0; recent = []; hopFrom = standing = null; Object.assign(course, { sections: 0, best: 0, current: null, safe: null, end: null }) }
  /** Starts a new course. The opening is always the same, the rest follows the seed. metres: how far it is to the gate of a race, 0 for a course without an end. */
  function begin(seed, ahead = AHEAD, metres = 0) { clear(); goal = metres; from = seed; fresh = true; critters.seed?.(seed); rng = new Rng(7); b.d = 0; opening(b); rng.seed(seed); course.current = course.safe = list[0]; while (!course.end && span() < ahead) section(); fresh = false }
  const span = () => { const p = last(), q = course.current ?? list[0]; return Math.hypot(p.x - q.x, p.z - q.z) }

  function drop(p) { pieces.remove(p); critters.leave(p) }
  function trim() {
    // Keep the way back to the last safe island.
    const keep = Math.min(course.safe.order, course.best - 6)
    while (list.length && list[0].order < keep) drop(list.shift())
    for (let i = coins.length - 1; i >= 0; i--) if (coins[i].taken || coins[i].order < keep) { coins[i].copy.free(); coins.splice(i, 1) }
  }

  /** Moves the platforms. Used alone on the title screen. */
  function animate(dt, t) {
    for (const q of list) q.step?.(t, dt)
    for (const c of coins) if (!c.taken) c.copy.set(c.x, c.y + Math.sin(t * 2.4 + c.x + c.z) * 0.07, c.z, c.copy.turn + dt * 3)
  }

  function step(dt, player) {
    const p = player.position
    animate(dt, ctx.time.now)
    // Touching down on something new.
    const owner = player.grounded ? player.ground?.owner ?? null : null
    if (owner !== standing || player.touchdown) {
      standing = owner; player.touchdown = false
      if (owner?.kind) {
        owner.land?.(player); course.current = owner
        if (owner.order > course.best) course.best = owner.order
        if (owner.kind === 'isle' && owner.order >= course.safe.order) course.safe = owner
        if (owner.camp && !owner.camp.done) { owner.camp.raise(); course.onCamp?.(owner) }
        trim()
      }
    }
    // Coins count from the middle of the body.
    const pull = n('coinReach')
    for (const c of coins) {
      if (c.taken) continue
      const dx = p.x - c.x, dy = p.y + 0.7 - c.y, dz = p.z - c.z, d = dx * dx + dy * dy + dz * dz
      if (d < pull * pull) { c.taken = true; c.copy.show(false); course.onCoin?.(c, at.set(c.x, c.y, c.z)) }
    }
    if (!course.end && span() < AHEAD) section()
  }

  /**
   * Only with others: lays the course where somebody else is, so that whoever watches him or comes late sees it too. Piece
   * after piece from the same dice, so it is the same course. Gives back the last island before that place.
   */
  function look(z) {
    if (list[0].z > z) begin(from, AHEAD, goal)
    for (;;) {
      const p = list.findLast((q) => q.kind === 'isle' && q.z <= z + 0.5) ?? list[0]
      course.current = course.safe = p; course.best = Math.max(course.best, p.order); trim()
      if (course.end || last().z > z + AHEAD * 0.9) return p
      section()
    }
  }

  /** Yaw toward the next piece or two, for the camera. */
  function guide(p) {
    const cur = course.current, a = course.get(cur.order + 1), c = course.get(cur.order + 2) ?? a
    if (!a) return heading
    const x = (a.x * 1.3 + c.x) / 2.3 - p.x, z = (a.z * 1.3 + c.z) / 2.3 - p.z
    return Math.atan2(x, z)
  }
  /** Lowest height that still counts as being on the course here. */
  function floor() { const o = course.current.order; let y = course.current.y; for (let i = 0; i <= 2; i++) { const q = course.get(o + i); if (q) y = Math.min(y, q.y) } return y }

  return Object.assign(course, { begin, clear, step, animate, look, more: section, guide, floor, moves: m })
}
